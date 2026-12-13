#!/usr/bin/env python3
"""Capa "De dónde salen los votos" (Congreso 8-mar-2026) para Curul Abierta.

Uso:  python scripts/votos_territorio.py [--no-download]
Descarga (si falta) el escrutinio de terceros a data/raw/rnec/, lo procesa con DuckDB
y escribe dist/votos/{indice.json, municipios.json, p/<id>.json}.
Las descargas se leen solo como datos (parquet), nunca se ejecutan.
La cédula se usa únicamente para agregar y no se publica.
"""
import argparse, hashlib, json, os, re, shutil, socket, sys, time, unicodedata, urllib.error, urllib.parse, urllib.request, datetime, collections
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import congreso_comun as comun

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "data" / "raw" / "rnec"
OUT = ROOT / "dist" / "votos"
DS = "ahenaor/colombia-congreso-2026-escrutinio"
SOURCE = {
    "label": "Escrutinio de la Registraduría (archivo MMV del Observatorio), procesado por un tercero (dataset ahenaor en Hugging Face, CC-BY-4.0)",
    "url": f"https://huggingface.co/datasets/{DS}",
    "license": "CC-BY-4.0",
    "note": "Cifras de escrutinio de las elecciones de Congreso del 8 de marzo de 2026. Dataset de terceros derivado de MMV_9999.csv; no es publicación oficial de la Registraduría. Los códigos de municipio RNEC se cruzaron con DIVIPOLA por nombre (ver scripts/votos_territorio.py).",
}

def norm(s):
    s = unicodedata.normalize("NFD", str(s or "")).encode("ascii", "ignore").decode()
    s = re.sub(r"[^a-z0-9 ]", " ", s.lower())
    return re.sub(r"\s+", " ", s).strip()

def titulo(s):
    """Mayúsculas iniciales respetando preposiciones y artículos ('Santiago de Cali')."""
    small = {"de", "del", "la", "las", "los", "el", "y", "e"}
    return " ".join(w if i and w in small else w.capitalize() for i, w in enumerate(str(s).lower().split()))

def norm_loose(s):
    """Normaliza tolerando caracteres rotos (U+FFFD o '?') eliminándolos antes."""
    s = str(s or "").replace("�", "").replace("?", "")
    return norm(s)

# ---------------- descarga ----------------
# Revisión del dataset a descargar. Por defecto sigue "main" (cambia con el tiempo); para reproducibilidad
# fije aquí un hash de commit de Hugging Face (p. ej. "a1b2c3...") y se usará tanto en el listado como en la descarga.
REVISION = "main"
TREE = f"https://huggingface.co/api/datasets/{DS}/tree/{urllib.parse.quote(REVISION, safe='')}/data?recursive=1"
RESOLVE = f"https://huggingface.co/datasets/{DS}/resolve/{urllib.parse.quote(REVISION, safe='')}/"
TIMEOUT = 60
INTENTOS = 3

def _sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for bloque in iter(lambda: f.read(1 << 20), b""):
            h.update(bloque)
    return h.hexdigest()

def _bajar(url, tmp):
    """Descarga a tmp con timeout y reintentos acotados."""
    ultimo = None
    for intento in range(1, INTENTOS + 1):
        try:
            with urllib.request.urlopen(url, timeout=TIMEOUT) as r, open(tmp, "wb") as f:
                shutil.copyfileobj(r, f, 1 << 20)
            return
        except (OSError, urllib.error.URLError) as e:  # incluye timeouts de socket
            ultimo = e
            print(f"  intento {intento}/{INTENTOS} falló: {e}", flush=True)
            time.sleep(2 * intento)
    raise RuntimeError(f"descarga fallida tras {INTENTOS} intentos: {ultimo}")

def download():
    socket.setdefaulttimeout(TIMEOUT)
    with urllib.request.urlopen(TREE, timeout=TIMEOUT) as r:
        tree = json.load(r)
    files = [t for t in tree if t["type"] == "file" and t["path"].endswith(".parquet")]
    raw_root = RAW.resolve()
    for t in files:
        rel = t["path"][len("data/"):]
        dest = (RAW / rel).resolve()
        # Rechaza rutas del listado remoto que escapen de data/raw/rnec (p. ej. con "..").
        if raw_root != dest and raw_root not in dest.parents:
            raise RuntimeError(f"ruta fuera de {raw_root}: {rel}")
        size = t.get("lfs", {}).get("size", t["size"])
        oid = (t.get("lfs") or {}).get("oid")
        if dest.exists() and dest.stat().st_size == size and (not oid or _sha256(dest) == oid):
            continue
        dest.parent.mkdir(parents=True, exist_ok=True)
        print("descargando", rel, size, flush=True)
        tmp = dest.with_suffix(".part")
        _bajar(RESOLVE + urllib.parse.quote(t["path"]), tmp)
        if tmp.stat().st_size != size:
            tmp.unlink(missing_ok=True)
            raise RuntimeError(f"tamaño incorrecto en {rel}")
        if oid and _sha256(tmp) != oid:
            tmp.unlink(missing_ok=True)
            raise RuntimeError(f"sha256 no coincide con lfs.oid en {rel}")
        tmp.replace(dest)
    return len(files)

# ---------------- departamentos ----------------
# Códigos Registraduría (NO DANE) -> código DANE de 2 dígitos. Se verifica por nombre al ejecutar.
DEPT_ALIAS = {  # nombre RNEC normalizado -> nombre DANE normalizado
    "bogota d c": "bogota d c", "bogota": "bogota d c", "distrito capital": "bogota d c",
    "san andres": "archipielago de san andres providencia y santa catalina",
    "san andres providencia y santa catalina": "archipielago de san andres providencia y santa catalina",
    "san andres y providencia": "archipielago de san andres providencia y santa catalina",
    "valle": "valle del cauca", "guajira": "la guajira",
}
# Código de departamento Registraduría -> DANE (verificado contra los nombres del archivo; 88 = consulados).
RNEC_TO_DANE = {"01": "05", "03": "08", "05": "13", "07": "15", "09": "17", "11": "19", "12": "20", "13": "23", "15": "25",
    "16": "11", "17": "27", "19": "41", "21": "47", "23": "52", "24": "66", "25": "54", "26": "63", "27": "68", "28": "70",
    "29": "73", "31": "76", "40": "81", "44": "18", "46": "85", "48": "44", "50": "94", "52": "50", "54": "95", "56": "88",
    "60": "91", "64": "86", "68": "97", "72": "99"}
# Alias manuales de municipio (dep DANE normalizado, municipio RNEC normalizado) -> nombre DANE normalizado.
MUN_ALIAS = {  # (código DANE de departamento, nombre RNEC normalizado) -> nombre DANE normalizado
    ("05", "antioquia"): "santa fe de antioquia", ("05", "bolivar"): "ciudad bolivar", ("05", "don matias"): "donmatias",
    ("05", "san andres"): "san andres de cuerquia", ("05", "san pedro"): "san pedro de los milagros",
    ("05", "san vicente"): "san vicente ferrer", ("13", "arroyo hondo"): "arroyohondo", ("13", "cartagena"): "cartagena de indias",
    ("13", "mompos"): "santa cruz de mompox", ("13", "rioviejo"): "rio viejo", ("15", "guican"): "guican de la sierra",
    ("15", "villa de leiva"): "villa de leyva", ("19", "lopez micay"): "lopez de micay", ("19", "piendamo"): "piendamo tunia",
    ("27", "el carmen"): "el carmen de atrato", ("23", "purisima"): "purisima de la concepcion",
    ("25", "ubate"): "villa de san diego de ubate", ("50", "san martin de los llanos"): "san martin",
    ("50", "vista hermosa"): "vistahermosa", ("52", "el tablon"): "el tablon de gomez", ("52", "tumaco"): "san andres de tumaco",
    ("54", "cucuta"): "san jose de cucuta", ("68", "el carmen"): "el carmen de chucuri", ("70", "since"): "san luis de since",
    ("70", "tolu"): "santiago de tolu", ("70", "toluviejo"): "san jose de toluviejo", ("73", "mariquita"): "san sebastian de mariquita",
    ("76", "buga"): "guadalajara de buga", ("76", "cali"): "santiago de cali", ("97", "buenos aires pacoa"): "pacoa",
    ("97", "morichal papunagua"): "papunahua",
}

ARTICLES = ("el ", "la ", "los ", "las ")

def match_mun(dane, mname, dane_mun):
    """Casa un municipio RNEC con DIVIPOLA. Estrategias, en orden:
    1) alias manual; 2) nombre normalizado exacto; 3) sin el texto entre paréntesis (corregimientos);
    4) cada lado de un nombre con guion; 5) sin artículo inicial; 6) nombre truncado a 30 caracteres (prefijo único)."""
    cands = {nm: c for (d, nm), c in dane_mun.items() if d == dane}
    raw = norm_loose(mname)
    forms = [raw]
    sin_par = norm_loose(re.sub(r"\(.*?(\)|$)", " ", str(mname)))
    forms.append(sin_par)
    forms += [norm_loose(x) for x in str(mname).split("-")]
    forms += [norm_loose(re.sub(r"\(.*", "", x)) for x in str(mname).split("-")]
    for f in list(forms):
        for a in ARTICLES:
            forms.append(a + f)
            if f.startswith(a): forms.append(f[len(a):])
    for f in [MUN_ALIAS.get((dane, raw))] + forms:
        if f and f in cands: return cands[f]
    # prefijo único (nombres truncados por el archivo)
    base = sin_par or raw
    if len(raw) >= 18:
        hits = {c for nm, c in cands.items() if nm.startswith(raw) or nm.startswith(base)}
        if len(hits) == 1: return hits.pop()
    return None


def candidatos_senado():
    """Candidatos al Senado 2026 del escrutinio (lista, circunscripción, votos preferentes).

    Devuelve dicts {name, list, circ, circName, votos}. No incluye cédulas. Lo usa
    build-coverage.py para la circunscripción y la lista de elección de cada senador.
    """
    import duckdb
    glob = (RAW / "cod_corporacion=001" / "cod_departamento=*" / "*.parquet").as_posix()
    con = duckdb.connect()
    rows = con.execute(f"""select cast(circunscripcion as varchar), min(circunscripcion_nombre), partido,
        candidato_nombre, candidato_apellido, sum(votos)
        from read_parquet('{glob}', hive_partitioning=true, union_by_name=true)
        where tipo_registro = 'CANDIDATO' group by 3, 4, 5, 1""").fetchall()
    return [{"name": f"{nom or ''} {ape or ''}".strip(), "list": partido, "circ": circ, "circName": cname, "votos": int(v or 0)}
            for circ, cname, partido, nom, ape, v in rows]

def main():
    ap = argparse.ArgumentParser(); ap.add_argument("--no-download", action="store_true")
    args = ap.parse_args()
    if not args.no_download:
        n = download(); print("archivos parquet:", n)
    import duckdb
    OUT.mkdir(parents=True, exist_ok=True); (OUT / "p").mkdir(exist_ok=True)

    # --- geografía DANE ---
    mg = json.load(open(ROOT / "dist/geo/municipios.geojson", encoding="utf8"))["features"]
    dane_dep = {}   # nombre norm -> cod
    dane_mun = {}   # (cod_dep, nombre norm) -> divipola
    mun_name = {}
    for f in mg:
        p = f["properties"]
        dane_dep[norm(p["departamento"])] = p["cod_departamento"]
        dane_mun[(p["cod_departamento"], norm(p["nombre"]))] = p["codigo"]
        mun_name[p["codigo"]] = p["nombre"]

    def dep_to_dane(rnec_name):
        n = norm_loose(rnec_name)
        if n.startswith("norte de san"): n = "norte de santander"   # el archivo trunca a 12 caracteres
        n = DEPT_ALIAS.get(n, n)
        if n in dane_dep: return dane_dep[n]
        for k, v in dane_dep.items():
            if norm_loose(k) == n: return v
        return None

    con = duckdb.connect()
    glob = (RAW / "cod_corporacion=*" / "cod_departamento=*" / "*.parquet").as_posix()
    con.execute(f"""create view v as select * from read_parquet('{glob}', hive_partitioning=true, union_by_name=true)""")
    cols = [r[0] for r in con.execute("describe v").fetchall()]
    print("columnas:", cols)

    # --- municipios RNEC distintos ---
    rows = con.execute("""select cast(cod_corporacion as varchar), cast(cod_departamento as varchar), min(departamento), cod_municipio, min(municipio)
        from v group by 1,2,4 """).fetchall()
    # una sola tabla (dep_rnec, mun_rnec) -> divipola
    muni_map = {}; dep_rnec_name = {}; unmatched_mun = set()
    for corp, dcod, dname, mcod, mname in rows:
        dep_rnec_name[dcod] = dname
        if dcod == "88" or dcod.lstrip("0") == "88": continue
        key = (dcod, str(mcod))
        if key in muni_map: continue
        dane = RNEC_TO_DANE.get(str(dcod).zfill(2))
        if not dane: unmatched_mun.add((dname, mname, "departamento")); continue
        code = match_mun(dane, mname, dane_mun)
        if not code: unmatched_mun.add((dname, mname, "municipio", dane)); continue
        muni_map[key] = code
    print("municipios RNEC casados:", len(muni_map), "sin casar:", len(unmatched_mun))
    import difflib
    for u in sorted(unmatched_mun):
        sug = difflib.get_close_matches(norm_loose(u[1]), [nm for (d, nm) in dane_mun if d == u[3]], 3, 0.4) if len(u) > 3 else []
        print("  SIN CASAR", u[:3], "sugerencias DANE:", sug)
    # --- agregación ---
    con.execute("create temp table mm(dep varchar, mun varchar, code varchar)")
    con.executemany("insert into mm values (?,?,?)", [(k[0], k[1], v) for k, v in muni_map.items()])
    agg = con.execute("""
      select cast(v.cod_corporacion as varchar) corp, cast(v.cod_departamento as varchar) dep, coalesce(mm.code,'') code,
             v.circunscripcion circ, v.tipo_registro tr, v.cod_partido, v.partido, v.candidato_nombre, v.candidato_apellido,
             v.candidato_cedula ced, v.cod_candidato cc, sum(v.votos) votos
      from v left join mm on mm.dep=cast(v.cod_departamento as varchar) and mm.mun=cast(v.cod_municipio as varchar)
      group by all""").fetchall()
    print("filas agregadas:", len(agg))
    build(agg, dep_rnec_name, dep_to_dane, unmatched_mun, mun_name, len(muni_map))

def build(agg, dep_rnec_name, dep_to_dane, unmatched_mun, mun_name, n_mun):
    roster = json.load(open(ROOT / "data/roster.json", encoding="utf8"))["people"]
    # Totales de votos válidos (candidatos + solo partido) por corporación/municipio y por corporación/circunscripción
    tot_mun = collections.defaultdict(int)       # (corp, code) -> válidos
    tot_circ = collections.defaultdict(int)      # (corp, circ, dep_si_camara) -> válidos
    cand = {}                                    # clave candidato -> info
    for corp, dep, code, circ, tr, cp, party, nom, ape, ced, cc, votos in agg:
        votos = int(votos or 0)
        if tr == "ESPECIAL": continue
        dk = dep if (corp.endswith("2") and str(circ) == "1") else ""   # solo la circunscripción territorial de Cámara es departamental
        ckey = (corp, str(circ), dk)
        tot_circ[ckey] += votos
        if code: tot_mun[(corp, code)] += votos
        if tr != "CANDIDATO": continue
        k = (corp, dk, str(circ), str(party), str(cc), str(ced))
        c = cand.setdefault(k, dict(corp=corp, dep=dk, circ=str(circ), party=party, nom=f"{nom or ''} {ape or ''}".strip(),
                                    mun=collections.Counter(), exterior=0, total=0, dep_votes=collections.Counter()))
        c["total"] += votos
        if dep == "88" or dep.lstrip("0") == "88": c["exterior"] += votos
        elif code: c["mun"][code] += votos; c["dep_votes"][code[:2]] += votos
        else: c.setdefault("sin_casar", 0); c["sin_casar"] += votos
    # --- emparejar ---
    def toks(s): return frozenset(t for t in norm_loose(s).split() if len(t) > 1)
    by_tokens = collections.defaultdict(list)
    for k, c in cand.items():
        c["toks"] = toks(c["nom"]); c["dane_dep"] = RNEC_TO_DANE.get(c["dep"])
        by_tokens[c["toks"]].append(k)
    CAMARA_SPECIAL = {"citrep": "CITREP", "negritudes": "CNEG", "indigenas": "CIND"}
    matched, unmatched, used = {}, [], set()
    SPECIAL_REGIONS = ("c i t r e p", "citrep", "negritudes", "indigenas", "oposicion", "colombianos en el exterior")
    def region_ok(p, c):
        if p["chamber"] != "camara": return True
        reg = norm_loose(p["region"])
        if reg in SPECIAL_REGIONS: return True  # circunscripciones especiales/transitorias: no se ligan a un departamento
        return dep_to_dane(p["region"]) == RNEC_TO_DANE.get(c["dep"])
    # Motivos explícitos para quienes no pueden estar en esta fuente (se publican en el índice).
    def motivo_sin_datos(p):
        reg = norm_loose(p["region"])
        if reg in ("c i t r e p", "citrep"):
            return ("Circunscripción Transitoria Especial de Paz (CITREP): el escrutinio de terceros solo trae las circunscripciones "
                    "territorial, indígena y afro; no incluye las de paz")
        if reg == "oposicion":
            return "Curul del Estatuto de la Oposición: no sale de la votación preferente de una lista"
        if p["chamber"] == "senado":
            return "No figura como candidato en el escrutinio de Senado 2026 (curul que no sale de la votación de lista, por verificar)"
        return "sin coincidencia en el escrutinio"
    for p in roster:
        want = "001" if p["chamber"] == "senado" else "002"
        ptoks = toks(p["name"])
        mine = [(k, c) for k, c in cand.items() if c["corp"] == want]
        # 1) mismo conjunto de nombres; 2) regla laxa histórica; 3) emparejamiento aproximado (erratas, segundo nombre)
        # Se usa el primer nivel que dé algún candidato, para que un homónimo parcial no oculte al exacto
        # (p. ej. «Agudelo García Ana Paola» frente a «García Soto Ana Paola»).
        niveles = [
            lambda ct: ct == ptoks,
            lambda ct: len(ptoks & ct) >= 3 and len(ptoks & ct) / max(len(ptoks), len(ct)) >= 0.75 and len(ptoks ^ ct) <= 2,
            lambda ct: comun._costo(comun.fichas(p["name"]), comun.fichas(" ".join(sorted(ct)))) is not None,
        ]
        cands = []
        for nivel in niveles:
            cands = [(k, c) for k, c in mine if nivel(c["toks"]) and region_ok(p, c)]
            if cands:
                break
        if len(cands) > 1:  # desempate por partido (propio o lista de elección)
            pn = norm_loose(p["party"])
            f = [(k, c) for k, c in cands if norm_loose(c["party"]) and (norm_loose(c["party"]) in pn or pn in norm_loose(c["party"]))]
            if len(f) >= 1: cands = f
        if len(cands) > 1:  # desempate por circunscripción / departamento
            f = [(k, c) for k, c in cands if region_ok(p, c) and norm_loose(p["region"]) not in SPECIAL_REGIONS and dep_to_dane(p["region"]) == RNEC_TO_DANE.get(c["dep"])]
            if len(f) >= 1: cands = f
        if len(cands) > 1 and all(c["total"] == 0 for _, c in cands) and len({(c["corp"], c["circ"], c["party"], c["toks"]) for _, c in cands}) == 1:
            cands = cands[:1]   # inscripción duplicada de la misma persona en lista cerrada: no hay votos que repartir
        if len(cands) > 1: print("AMBIGUO", p["name"], [(c["party"], c["dep"], c["circ"], c["total"]) for _, c in cands])
        if len(cands) > 1:  # varias filas de la misma persona (p. ej. departamentos distintos): elegir la de más votos solo si es una
            top = sorted(cands, key=lambda kc: -kc[1]["total"])
            cands = top[:1] if top[0][1]["total"] > 2 * top[1][1]["total"] else cands
        if len(cands) == 1:
            matched[p["id"]] = cands[0]
        else:
            unmatched.append({"id": p["id"], "name": p["name"], "chamber": p["chamber"], "candidatos": len(cands),
                              "motivo": motivo_sin_datos(p) if not cands else "homónimos ambiguos"})
    print("emparejados:", len(matched), "de", len(roster), "sin emparejar:", len(unmatched))
    # --- salidas ---
    now = datetime.date.today().isoformat()
    indice = {"generatedAt": datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds"), "retrievedAt": RETRIEVED,
              "source": SOURCE, "corporations": {"001": "Senado", "002": "Cámara de Representantes"},
              "municipiosCasados": n_mun, "municipiosSinCasar": [list(u[:2]) for u in sorted(unmatched_mun)],
              "matched": len(matched), "unmatched": unmatched, "people": {}}
    ros = {p["id"]: p for p in roster}
    dep_names = {}
    for f in json.load(open(ROOT / "dist/geo/municipios.geojson", encoding="utf8"))["features"]:
        dep_names[f["properties"]["cod_departamento"]] = f["properties"]["departamento"]
    munic_out = collections.defaultdict(lambda: {"v": {}, "e": []})
    closed = []
    for pid, (k, c) in matched.items():
        corp = c["corp"]; muni = {}
        if c["total"] == 0:   # lista cerrada: se vota por el partido, no hay voto preferente por persona
            closed.append(pid)
            indice["people"][pid] = {"name": ros[pid]["name"], "chamber": ros[pid]["chamber"], "party": ros[pid]["party"], "total": 0, "closedList": True}
            continue
        for code, v in c["mun"].items():
            t = tot_mun[(corp, code)]
            muni[code] = [v, round(v / t * 100, 2) if t else 0]
        d = {"id": pid, "total": c["total"], "exterior": c["exterior"], "municipios": muni}
        (OUT / "p" / f"{pid}.json").write_text(json.dumps(d, ensure_ascii=False, separators=(",", ":")), encoding="utf8")
        circ_total = tot_circ[(corp, c["circ"], c["dep"])]
        top = sorted(c["mun"].items(), key=lambda kv: -kv[1])
        nat = sum(c["mun"].values()) or 1
        topdep = c["dep_votes"].most_common(1)
        info = ros[pid]
        indice["people"][pid] = {
            "name": info["name"], "chamber": info["chamber"], "party": info["party"],
            "total": c["total"], "share": round(c["total"] / circ_total * 100, 2) if circ_total else None,
            "topDepartment": {"codigo": topdep[0][0], "nombre": titulo(dep_names.get(topdep[0][0], "")), "votos": topdep[0][1], "pct": round(topdep[0][1] / nat * 100, 1)} if topdep else None,
            "top5Pct": round(sum(v for _, v in top[:5]) / nat * 100, 1),
            "topMunicipios": [{"codigo": cd, "nombre": titulo(mun_name.get(cd, cd)), "votos": v, "pct": muni[cd][1]} for cd, v in top[:5]],
            "file": f"votos/p/{pid}.json"}
        for code, v in c["mun"].items():
            munic_out[code]["e"].append((v, pid, corp))
    (OUT / "nombres.json").write_text(json.dumps({c: f"{titulo(n)}, {titulo(dep_names.get(c[:2], ''))}" for c, n in mun_name.items()}, ensure_ascii=False, separators=(",", ":")), encoding="utf8")
    indice["matched"] = len(matched) - len(closed)
    indice["closedList"] = closed
    print("con votos por persona:", indice["matched"], "| lista cerrada (0 votos preferentes):", len(closed))
    mun_json = {}
    for code, m in munic_out.items():
        ent = {"t": {"001": tot_mun.get(("001", code), 0), "002": tot_mun.get(("002", code), 0)}}
        for corp in ("001", "002"):
            lst = sorted((v, pid) for v, pid, cc in m["e"] if cc == corp)[::-1][:10]
            ent["s" if corp == "001" else "c"] = [[pid, v] for v, pid in lst]
        mun_json[code] = ent
    for code in set(c for (_, c) in tot_mun):
        mun_json.setdefault(code, {"t": {"001": tot_mun.get(("001", code), 0), "002": tot_mun.get(("002", code), 0)}, "s": [], "c": []})
    (OUT / "municipios.json").write_text(json.dumps({"retrievedAt": RETRIEVED, "municipios": mun_json}, ensure_ascii=False, separators=(",", ":")), encoding="utf8")
    (OUT / "indice.json").write_text(json.dumps(indice, ensure_ascii=False, separators=(",", ":")), encoding="utf8")
    tot = sum(f.stat().st_size for f in OUT.rglob("*.json"))
    print("tamaño total dist/votos:", round(tot / 1024), "KB;", "municipios.json", round((OUT / "municipios.json").stat().st_size / 1024), "KB")

RETRIEVED = datetime.date.today().isoformat()
if __name__ == "__main__":
    main()
