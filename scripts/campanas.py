#!/usr/bin/env python3
"""Financiación de campaña 2026 x contratos SECOP II  ->  dist/campanas-data.json

Fuentes públicas:
  * CNE, Fondo Nacional de Financiación Política (informes de campaña Congreso 2026):
      formatos 6.1B (aportes del candidato/familia), 6.2B (donaciones y créditos de
      particulares) y consolidado 6B. No se descargan anexos de gastos.
  * SECOP II - Contratos Electrónicos (datos.gov.co, dataset jbjy-vk9h).

Uso (los PDF se leen con el intérprete aislado):
    python scripts/campanas.py                # pipeline completo (usa caché)
    python scripts/campanas.py --refresh-enum # vuelve a enumerar candidatos del CNE
    python scripts/campanas.py --no-secop     # omite el cruce con SECOP
    python scripts/campanas.py --no-download  # solo usa PDFs ya en caché

Reglas: TLS siempre verificado (truststore), máx. 2 peticiones simultáneas, pausa breve,
reintentos con backoff, User-Agent genérico. La cédula completa solo vive en memoria.
"""
import argparse
import concurrent.futures as cf
import datetime as dt
import hashlib
import io
import json
import os
import re
import sys
import threading
import time
import unicodedata
import urllib.parse

import subprocess

try:
    import requests
except ImportError:  # modo aislado (-I): solo el trabajador de parseo, que no usa red
    requests = None
import truststore
import pypdf

truststore.inject_into_ssl()

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
RAW = os.path.join(ROOT, "data", "raw", "cne")
ROSTER = os.path.join(ROOT, "data", "roster.json")
OUT = os.path.join(ROOT, "dist", "campanas-data.json")
ENUM = os.path.join(RAW, "enum.json")
MANIFEST = os.path.join(RAW, "manifest.json")
SECOP_CACHE = os.path.join(RAW, "secop-cache.json")

B = "https://app_cng_2026.cne.gov.co/fondo_cng_2026/public"
SECOP = "https://www.datos.gov.co/resource/jbjy-vk9h.json"
ELECTION = "2026-03-08"
UA = "Mozilla/5.0 (compatible; veeduria-ciudadana-curul-abierta)"
PAUSE = 0.25
WORKERS = 2
FORMATS = {"6.1B": ("informesAnexos", 1), "6.2B": ("informesAnexos", 2), "6B": ("archivoConsolidado", 43)}

_t0 = time.time()


def log(msg):
    print(f"[{time.time() - _t0:7.1f}s] {msg}", flush=True)


# --------------------------------------------------------------------------- texto
STOP = {"de", "del", "la", "las", "los", "y", "e", "el"}


def norm(value):
    s = unicodedata.normalize("NFD", str(value or ""))
    s = "".join(c for c in s if not unicodedata.combining(c)).lower()
    s = re.sub(r"[^a-z0-9ñ ]", " ", s.replace("ñ", "n"))
    return re.sub(r"\s+", " ", s).strip()


def tokens(value):
    return [t for t in norm(value).split(" ") if t and t not in STOP]


def money(text):
    """'$177.961.969,00' -> 177961969.0"""
    t = re.sub(r"[^\d,.\-]", "", text or "")
    if not t:
        return 0.0
    t = t.replace(".", "").replace(",", ".")
    try:
        return float(t)
    except ValueError:
        return 0.0


# --------------------------------------------------------------------------- HTTP CNE
class Cne:
    """Una sesión por hilo: cookies + XSRF propios, reintentos y pausa."""

    _local = threading.local()

    @classmethod
    def get(cls):
        c = getattr(cls._local, "c", None)
        if c is None:
            c = cls._local.c = cls()
        return c

    def __init__(self):
        self.s = requests.Session()
        self.s.headers["User-Agent"] = UA
        self._boot()

    def _boot(self):
        self.s.get(B + "/informes/cne", timeout=45).raise_for_status()

    def _headers(self, write):
        h = {"X-Requested-With": "XMLHttpRequest", "Accept": "application/json"}
        if write:
            tok = urllib.parse.unquote(self.s.cookies.get("XSRF-TOKEN") or "")
            h["X-XSRF-TOKEN"] = tok
            h["Content-Type"] = "application/json"
        return h

    def req(self, method, path, body=None, binary=False, tries=5):
        last = None
        for i in range(tries):
            try:
                time.sleep(PAUSE)
                r = self.s.request(method, B + path, headers=self._headers(method != "GET"),
                                   json=body if method != "GET" else None, timeout=90)
                if r.status_code in (419, 401):
                    self._boot()
                    last = f"HTTP {r.status_code}"
                    continue
                if r.status_code in (429, 500, 502, 503, 504):
                    last = f"HTTP {r.status_code}"
                    time.sleep(2 ** i)
                    continue
                r.raise_for_status()
                return r.content if binary else r.json()
            except (requests.ConnectionError, requests.Timeout) as e:
                last = repr(e)
                time.sleep(2 ** i)
        raise RuntimeError(f"{method} {path}: {last}")


def pmap(fn, items, label):
    out = []
    done = 0
    with cf.ThreadPoolExecutor(WORKERS) as ex:
        futs = [ex.submit(fn, it) for it in items]
        for f in cf.as_completed(futs):
            done += 1
            out.append(f.result())
            if done % 100 == 0 or done == len(futs):
                log(f"{label}: {done}/{len(futs)}")
    return out


# --------------------------------------------------------------------------- enumeración
def enumerate_cne(refresh):
    if os.path.exists(ENUM) and not refresh:
        with open(ENUM, encoding="utf-8") as f:
            return json.load(f)
    c = Cne.get()
    depts = c.req("GET", "/departamentoPublic/selectDepartamento")["departamentos"]
    dmap = {d["id"]: d["nombre"] for d in depts}
    combos = [
        dict(corp=4, circ=13, dept="", deptName=""),
        dict(corp=4, circ=1936, dept="", deptName=""),
    ]
    for d in depts:
        if d["id"] in (88, 89):
            continue
        combos.append(dict(corp=1, circ=3, dept=d["id"], deptName=d["nombre"]))
    for circ in (4, 5, 6, 7):
        combos.append(dict(corp=1, circ=circ, dept="", deptName=""))
        for did in (88, 89):
            combos.append(dict(corp=1, circ=circ, dept=did, deptName=dmap.get(did, "")))

    def orgs_of(cb):
        body = {"idProceso": 1, "idTipo_proceso": 2, "idCorporacion": cb["corp"],
                "idCircunscripcion": cb["circ"], "idDepartamento": cb["dept"], "idMunicipio": ""}
        try:
            lst = Cne.get().req("PUT", "/getOrganizacionesPublic/procesoElectoral", body)
        except Exception as e:  # circunscripción sin organizaciones o error
            return cb, [], str(e)
        seen, res = set(), []
        for o in lst if isinstance(lst, list) else []:
            k = (o["id_tipo_organizacion"], o["id_organizacion"], o.get("id"))
            if k not in seen:
                seen.add(k)
                res.append(o)
        return cb, res, None

    log(f"enumerando organizaciones en {len(combos)} circunscripciones")
    res = pmap(orgs_of, combos, "organizaciones")
    # Reintenta solo las circunscripciones que fallaron (una vez más).
    if any(e for _, _, e in res):
        failed = [cb for cb, _, e in res if e]
        log(f"reintentando {len(failed)} circunscripciones con error")
        retried = {id(cb): (cb, o, e) for cb, o, e in pmap(orgs_of, failed, "reintento organizaciones")}
        res = [retried.get(id(cb), (cb, o, e)) for cb, o, e in res]
    enum_errors = [f"circunscripción {cb['corp']}/{cb['circ']}/{cb['dept']}: {e}" for cb, _, e in res if e]
    tasks = []
    for cb, orgs, err in res:
        for o in orgs:
            tasks.append((cb, o))
    log(f"{len(tasks)} listas; consultando candidatos")

    def cands_of(t):
        cb, o = t
        body = {"idProceso": 1, "idTipo_proceso": 2, "idCorporacion": cb["corp"],
                "idCircunscripcion": cb["circ"], "idDepartamento": cb["dept"], "idMunicipio": "",
                # El portal usa el campo "id" de la organización solo en esta consulta;
                # en coaliciones (tipo 3) difiere de id_organizacion (Pacto Histórico: 33846 vs 65).
                "idTipoOrg": o["id_tipo_organizacion"], "idOrganizacion": o.get("id", o["id_organizacion"])}
        try:
            lst = Cne.get().req("PUT", "/candidatos/getcandidatos", body)
        except Exception as e:
            log(f"  fallo candidatos {cb['circ']}/{cb['dept']}/{o['nombre']}: {e}")
            return t, None, str(e)
        return t, [dict(cid=x["id_candidato"], name=re.sub(r"\s+", " ", x["nombre"]).strip(),
                     corp=cb["corp"], circ=cb["circ"], dept=cb["dept"], deptName=cb["deptName"],
                     tipoOrg=o["id_tipo_organizacion"], org=o["id_organizacion"], orgName=o["nombre"])
                for x in (lst if isinstance(lst, list) else [])], None

    cres = pmap(cands_of, tasks, "candidatos")
    failed_t = [t for t, _, e in cres if e]
    if failed_t:
        log(f"reintentando {len(failed_t)} listas con error de candidatos")
        retried_c = {id(t): (t, sub, e) for t, sub, e in pmap(cands_of, failed_t, "reintento candidatos")}
        cres = [retried_c.get(id(t), (t, sub, e)) for t, sub, e in cres]
    for t, _, e in cres:
        if e:
            enum_errors.append(f"candidatos {t[0]['circ']}/{t[0]['dept']}/{t[1]['nombre']}: {e}")
    cands = [x for _, sub, _ in cres for x in (sub or [])]
    seen, uniq = set(), []
    for x in cands:
        k = (x["cid"], x["corp"], x["circ"], x["dept"], x["org"])
        if k not in seen:
            seen.add(k)
            uniq.append(x)
    data = {"retrievedAt": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
            "combos": [dict(cb, orgs=len(o), error=e) for cb, o, e in res], "candidates": uniq}
    if enum_errors:
        # Una enumeración incompleta no se guarda: la próxima ejecución volvería a leerla como completa.
        log(f"ATENCIÓN: {len(enum_errors)} errores al enumerar; NO se escribe {ENUM} (se usa solo en memoria)")
        for line in enum_errors[:50]:
            log(f"  {line}")
        data["incomplete"] = True
    else:
        os.makedirs(RAW, exist_ok=True)
        tmp = ENUM + ".part"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False)
        os.replace(tmp, ENUM)
    log(f"{len(uniq)} candidatos CNE enumerados")
    return data


# --------------------------------------------------------------------------- emparejamiento
def match_roster(roster, cands):
    by_chamber = {"senado": [], "camara": []}
    for c in cands:
        by_chamber["senado" if c["corp"] == 4 else "camara"].append(c)
    for lst in by_chamber.values():
        for c in lst:
            c["_t"] = tokens(c["name"])
            c["_set"] = frozenset(c["_t"])

    def party_score(p, c):
        a, b = set(tokens(p.get("party"))), set(tokens(c["orgName"]))
        return len(a & b) / (len(a) or 1)

    def dept_ok(p, c):
        a, b = norm(p.get("region")), norm(c["deptName"])
        return bool(a and b and (a == b or a in b or b in a))

    matched, unmatched = {}, []
    used = set()
    for p in roster:
        pt = tokens(p["name"])
        ps = frozenset(pt)
        pool = by_chamber[p["chamber"]]
        exact = [c for c in pool if c["_set"] == ps]
        method = "exacto"
        cand = exact
        if not cand and len(ps) >= 3:
            cand = [c for c in pool if len(c["_set"]) >= 3 and (ps <= c["_set"] or c["_set"] <= ps)]
            method = "subconjunto"
        if not cand and len(ps) >= 3:
            fz = []
            for c in pool:
                shared = len(ps & c["_set"])
                if shared >= 3 and shared / max(len(ps), len(c["_set"])) >= 0.6:
                    fz.append(c)
            cand = [c for c in fz if party_score(p, c) > 0 or dept_ok(p, c)]
            method = "aproximado"
        if not cand:
            unmatched.append(dict(id=p["id"], name=p["name"], chamber=p["chamber"], party=p["party"],
                                  region=p["region"], reason="sin candidato homónimo en el CNE"))
            continue
        cand.sort(key=lambda c: (dept_ok(p, c), party_score(p, c)), reverse=True)
        if len(cand) > 1:
            s0 = (dept_ok(p, cand[0]), party_score(p, cand[0]))
            s1 = (dept_ok(p, cand[1]), party_score(p, cand[1]))
            if s0 == s1 and method != "exacto":
                unmatched.append(dict(id=p["id"], name=p["name"], chamber=p["chamber"], party=p["party"],
                                      region=p["region"], reason="varios candidatos ambiguos en el CNE"))
                continue
        best = cand[0]
        key = (best["cid"], best["corp"], best["circ"], best["dept"])
        if key in used:
            unmatched.append(dict(id=p["id"], name=p["name"], chamber=p["chamber"], party=p["party"],
                                  region=p["region"], reason="candidato CNE ya asignado a otra persona"))
            continue
        used.add(key)
        matched[p["id"]] = dict(cand=best, method=method)
    return matched, unmatched


# --------------------------------------------------------------------------- descarga PDF
def sha256(b):
    return hashlib.sha256(b).hexdigest()


def pdf_path(c, fmt):
    return os.path.join(RAW, f"c{c['cid']}-{c['corp']}-{c['circ']}-{c['dept'] or 0}_{fmt.replace('.', '')}.pdf")


def pdf_url(c, fmt):
    kind, fid = FORMATS[fmt]
    if kind == "informesAnexos":
        return (f"/descargar/informesAnexos?id={fid}&cand={c['cid']}&id_proceso=1&tipo_organi={c['tipoOrg']}"
                f"&organi={c['org']}&rol=candidato&idCorporacion={c['corp']}&idCircunscripcion={c['circ']}"
                f"&idDepartamento={c['dept']}&idMunicipio=")
    return (f"/descargar/archivoConsolidado?id={fid}&cand={c['cid']}&tipo_organi={c['tipoOrg']}"
            f"&organi={c['org']}&rol=candidato&idProceso=1&idCorporacion={c['corp']}"
            f"&idCircunscripcion={c['circ']}&idDepartamento={c['dept']}&idMunicipio=")


def pdf_ok(path):
    """Un PDF en caché es válido si existe, no está vacío y empieza por %PDF."""
    try:
        if os.path.getsize(path) <= 0:
            return False
        with open(path, "rb") as f:
            return f.read(4) == b"%PDF"
    except OSError:
        return False


def download_all(cands, manifest, allow):
    jobs = [(c, f) for c in cands for f in FORMATS if not pdf_ok(pdf_path(c, f))]
    if not allow:
        return 0, 0
    log(f"{len(jobs)} PDF por descargar ({len(cands) * len(FORMATS) - len(jobs)} en caché)")

    def one(job):
        c, fmt = job
        try:
            blob = Cne.get().req("GET", pdf_url(c, fmt), binary=True)
        except Exception as e:
            return fmt, c, f"error: {e}"
        if not blob or not blob.startswith(b"%PDF"):
            return fmt, c, "respuesta vacía o no es PDF"
        dest = pdf_path(c, fmt)
        tmp = dest + ".part"
        try:
            with open(tmp, "wb") as f:
                f.write(blob)
            if os.path.getsize(tmp) != len(blob):
                raise OSError("tamaño escrito distinto al descargado")
            os.replace(tmp, dest)
        except OSError as e:
            try:
                os.remove(tmp)
            except OSError:
                pass
            return fmt, c, f"error al escribir: {e}"
        manifest[os.path.basename(pdf_path(c, fmt))] = dict(
            sha256=sha256(blob), bytes=len(blob), retrievedAt=dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
            candidate=c["cid"], format=fmt)
        return fmt, c, None

    errs = 0
    for fmt, c, err in pmap(one, jobs, "pdf"):
        if err:
            errs += 1
            log(f"  {fmt} cand {c['cid']}: {err}")
    return len(jobs), errs


# --------------------------------------------------------------------------- parseo PDF
JURIDICA = re.compile(r"\b(SAS|S ?A ?S|S\.A\.S|LTDA|LIMITADA|S\.A|SA|ESP|E\.S\.P|PARTIDO|MOVIMIENTO|FUNDACION|CORPORACION|"
                      r"ASOCIACION|COOPERATIVA|COMPANIA|INVERSIONES|GRUPO|EMPRESA|UNION|COALICION|FEDERACION|CIA)\b")
PARTY = re.compile(r"^(PARTIDO|MOVIMIENTO|COALICION|ALIANZA|PARTIDO POLITICO)\b|\bPARTIDO\b|\bMOVIMIENTO (POLITICO|SIGNIFICATIVO|SOCIAL)")


def layout_text(path):
    r = pypdf.PdfReader(path)
    return [p.extract_text(extraction_mode="layout") or "" for p in r.pages]


def plain_text(path):
    r = pypdf.PdfReader(path)
    return "\n".join(p.extract_text() or "" for p in r.pages)


CONT_SKIP = ("No.", "Candidato")
CONT_END = ("Total", "TOTAL", "Las cifras", "Firma", "Fecha", "Informaci")
ROW = re.compile(r"^\s{0,8}(\d{1,5})\s{2,}(\S.*)$")
VAL = re.compile(r"\$\s?(-?[\d.]+,\d{2})")


# Los PDF del CNE declaran mal su codificación: las tildes llegan como U+FFFD.
KIND_FIX = {"donaci\ufffdn en especie": "donación en especie", "donaci\ufffdn": "donación",
            "cr\ufffddito": "crédito", "contribuci\ufffdn": "contribución"}


def fix_kind(kind):
    return KIND_FIX.get(kind, kind.replace("\ufffd", ""))


def parse_annex(path, default_kind=None):
    """Devuelve lista de filas {name, value, rawDoc, receipt, kind} de un anexo 6.1B/6.2B."""
    rows = []
    try:
        pages = layout_text(path)
    except Exception as e:
        return None, f"pdf ilegible: {e}"
    last_cols = None
    for text in pages:
        lines = text.split("\n")
        hdr = next((l for l in lines if "Contribuci" in l and "Cr" in l and "Valor" in l), None)
        cols = last_cols
        if hdr:
            i1 = hdr.find("Contribuci")
            i2 = hdr.find("Donaci", i1 + 5)
            i3 = hdr.find("Cr", i2 + 5)
            i4 = hdr.rfind("Donaci")
            if min(i1, i2, i3, i4) >= 0:
                cols = last_cols = [("contribucion", i1), ("donacion", i2), ("credito", i3), ("especie", i4)]
        block = None
        blocks = []
        for l in lines:
            if not l.strip():
                continue
            if ROW.match(l):
                block = [l]
                blocks.append(block)
            elif block is not None and l.lstrip().startswith(CONT_END):
                block = None  # fin de la tabla: totales, pie y firmas (traen cedulas ajenas a la fila)
            elif block is not None and not l.lstrip().startswith(CONT_SKIP):
                block.append(l)
        for blk in blocks:
            first = blk[0]
            m = ROW.match(first)
            v1 = VAL.search(first)
            if m and v1:
                # El valor esta en la primera linea: lo que queda a la izquierda de "$" en las lineas de
                # continuacion es el resto del nombre; lo que queda a la derecha es resto de comprobante.
                cut = first.find("$")
                name_parts = [re.sub(r"^\s*\d{1,5}\s+", "", first[:cut], count=1).strip()]
                tail_parts = [first[v1.end():].strip()]
                for l in blk[1:]:
                    if l.lstrip().startswith(CONT_SKIP):
                        continue
                    left, right = l[:cut], l[cut:]
                    if left.strip():
                        name_parts.append(left.strip())
                    if right.strip():
                        tail_parts.append(right.strip())
                name = " ".join(name_parts)
                rest = " ".join(tail_parts)
                v = v1
            else:
                joined = " ".join(x.strip() for x in blk)
                v = VAL.search(joined)
                if not m or not v:
                    continue
                body = re.sub(r"^\s*\d{1,5}\s+", "", joined, count=1)
                name = body[:body.find("$")].strip() if "$" in body else ""
                rest = joined[v.end():].strip()
            toks = rest.split()
            rawdoc = toks[0] if toks else ""
            # kind por posición de la marca "x"
            kind = default_kind
            if cols:
                for l in blk:
                    for mm in re.finditer(r"(?<=\s)[xX](?=\s|$)", l):
                        if mm.start() > cols[0][1] - 10:
                            pos = mm.start()
                            kind = min(cols, key=lambda c: abs(c[1] + 3 - pos))[0]
            rest_toks = toks[1:]
            if default_kind == "propio":  # 6.1B: Parentesco + montos Crédito/Aporte/Especie
                cut = next((i for i, t in enumerate(rest_toks) if re.fullmatch(r"-?[\d.]*\d,\d{2}", t)), len(rest_toks))
                rest_toks = rest_toks[:cut]
            comp = re.sub(r"(?<=\s)[xX](?=\s|$)", "", " ".join(rest_toks)).strip()
            comp = re.split(r"\s*Las cifras registradas", comp)[0]  # pie del anexo pegado a la última fila
            comp = re.sub(r"\s+", " ", comp)[:60]
            rows.append(dict(name=re.sub(r"\s+", " ", name), value=money(v.group(1)), rawDoc=rawdoc,
                             receipt=comp, kind=fix_kind(kind or "otro")))
    return rows, None


def classify_doc(name, rawdoc):
    """-> (docType, base_digits, display_doc, is_party)  base = para cruzar (sin DV en NIT)."""
    digits = re.sub(r"\D", "", rawdoc or "")
    hyphen = re.search(r"-\s*\d$", rawdoc or "")
    nname = norm(name).upper()
    base = digits
    if hyphen and len(digits) >= 2:
        base = digits[:-1]
    juridica = bool(JURIDICA.search(nname)) or (len(base) == 9 and base[:1] in "89")
    is_party = bool(PARTY.search(nname))
    # NIT solo si tiene 9 dígitos de base empezando por 8 o 9, o si es una organización política;
    # cualquier otro número se trata como persona natural y se enmascara.
    nit_valido = len(base) == 9 and base[:1] in ("8", "9")
    if juridica and (nit_valido or is_party):
        dv = digits[-1] if hyphen else ""
        disp = f"{base}-{dv}" if dv else base
        return "NIT", base, disp, is_party, bool(hyphen)
    if hyphen:  # NIT de persona natural: cédula + DV -> se trata como persona natural
        return "CC", base, "***" + base[-3:], False, True
    return ("CC" if digits else "otro"), digits, ("***" + digits[-3:] if digits else ""), False, False


def parse_6b(path):
    try:
        text = plain_text(path)
    except Exception:
        return None
    tot = {}
    for m in re.finditer(r"(?:^|\n)\s*(100|10[1-7]|200)\s+[\s\S]*?\$\s*(-?[\d.]+,\d{2})", text):
        tot.setdefault(m.group(1), money(m.group(2)))
    party = re.search(r"que inscribi[óo] la lista:\s*(.+?)\s{2,}", text)
    return dict(ingresos=tot.get("100"), aportesPropios=tot.get("101"), particulares=tot.get("102"), creditosFinancieros=tot.get("103"),
                gastos=tot.get("200"), partido=(party.group(1).strip() if party else None))


# --------------------------------------------------------------------------- SECOP
def secop_get(params, tries=4):
    last = None
    for i in range(tries):
        try:
            time.sleep(0.15)
            r = requests.get(SECOP, params=params, headers={"User-Agent": UA, "Accept": "application/json"}, timeout=120)
            if r.status_code in (429, 500, 502, 503, 504):
                last = f"HTTP {r.status_code}"
                time.sleep(2 ** i)
                continue
            r.raise_for_status()
            return r.json()
        except (requests.ConnectionError, requests.Timeout) as e:
            last = repr(e)
            time.sleep(2 ** i)
    raise RuntimeError(f"SECOP: {last}")


def in_list(docs):
    return "(" + ",".join("'" + d + "'" for d in docs) + ")"


def secop_lookup(docs):
    """docs: set de documentos. -> {doc: {tipo: {n, total, nSince, totalSince, entities, recent}}}"""
    docs = sorted(docs)
    res = {}
    batches = [docs[i:i + 40] for i in range(0, len(docs), 40)]
    since = ELECTION + "T00:00:00"

    def agg(batch, extra=""):
        where = f"documento_proveedor in{in_list(batch)}{extra}"
        return secop_get({"$select": "documento_proveedor,tipodocproveedor,count(*) as n,sum(valor_del_contrato) as total",
                          "$where": where, "$group": "documento_proveedor,tipodocproveedor", "$limit": 5000})

    def work(batch):
        out = []
        for x in agg(batch):
            out.append(("all", x))
        for x in agg(batch, f" AND fecha_de_firma >= '{since}'"):
            out.append(("since", x))
        hit = sorted({x["documento_proveedor"] for k, x in out if k == "all"})
        for sub in [hit[i:i + 10] for i in range(0, len(hit), 10)]:
            rows = secop_get({"$select": "documento_proveedor,tipodocproveedor,nombre_entidad,count(*) as n,sum(valor_del_contrato) as total",
                              "$where": f"documento_proveedor in{in_list(sub)}",
                              "$group": "documento_proveedor,tipodocproveedor,nombre_entidad",
                              "$order": "total DESC", "$limit": 50000})
            for x in rows:
                out.append(("ent", x))
        return out

    for out in pmap(work, batches, "secop lotes"):
        for kind, x in out:
            d = res.setdefault(x["documento_proveedor"], {}).setdefault(x.get("tipodocproveedor") or "", dict(
                n=0, total=0.0, nSince=0, totalSince=0.0, entities=[], recent=[]))
            if kind == "all":
                d["n"] = int(x["n"])
                d["total"] = float(x.get("total") or 0)
            elif kind == "since":
                d["nSince"] = int(x["n"])
                d["totalSince"] = float(x.get("total") or 0)
            else:
                d["entities"].append((x.get("nombre_entidad") or "", float(x.get("total") or 0), int(x["n"])))

    def recents(item):
        doc, tipo = item
        rows = secop_get({"$select": "proveedor_adjudicado,nombre_entidad,valor_del_contrato,fecha_de_firma,id_contrato,urlproceso",
                          "$where": f"documento_proveedor='{doc}' AND tipodocproveedor='{tipo}' AND fecha_de_firma IS NOT NULL",
                          "$order": "fecha_de_firma DESC", "$limit": 5})
        return doc, tipo, rows

    items = [(doc, t) for doc, ts in res.items() for t in ts]
    log(f"SECOP: {len(items)} documentos con contratos; consultando recientes")
    for doc, tipo, rows in pmap(recents, items, "secop recientes"):
        res[doc][tipo]["recent"] = rows
    return res


def secop_url(row):
    u = row.get("urlproceso")
    u = u.get("url") if isinstance(u, dict) else u
    try:
        p = urllib.parse.urlparse(u or "")
    except ValueError:
        return None
    if p.scheme == "https" and p.hostname == "community.secop.gov.co" and not p.username and not p.password:
        return u
    return None


_NAME_NOISE = {"sas", "s", "a", "ltda", "sa", "e", "u", "cia", "y", "de", "la", "el", "los", "las", "del", "es", "p", "ese", "compania"}


def name_tokens(value):
    """Tokens significativos: sin palabras societarias/artículos ni tokens de 1-2 letras."""
    return {t for t in norm(value).split(" ") if len(t) > 2 and t not in _NAME_NOISE}


def names_match(dn, nt):
    """Nombre aportante vs. proveedor: igualdad normalizada o al menos 2 tokens significativos en común."""
    return bool(dn) and bool(nt) and (dn == nt or len(dn & nt) >= 2)


def build_secop(info, hit_types, donor_name=""):
    """Convierte la agregación a la estructura publicada, filtrando por tipos aceptables."""
    parts = [info[t] for t in info if t in hit_types]
    if not parts:
        return None
    n = sum(p["n"] for p in parts)
    if n == 0:
        return None
    ents = {}
    for p in parts:
        for name, total, cnt in p["entities"]:
            e = ents.setdefault(name, [0.0, 0])
            e[0] += total
            e[1] += cnt
    top = sorted(ents.items(), key=lambda kv: kv[1][0], reverse=True)[:3]
    recent = []
    for p in parts:
        recent.extend(p["recent"])
    # Verificación de nombre: el documento coincide, pero el nombre del proveedor debe parecerse al del aportante
    # (descarta choques de numeración entre tipos de documento).
    dn = name_tokens(donor_name)
    names = [name_tokens(r.get("proveedor_adjudicado")) for r in recent if r.get("proveedor_adjudicado")]
    names = [nt for nt in names if nt]
    verified = bool(dn and names)
    if verified and not any(names_match(dn, nt) for nt in names):
        return "mismatch"
    recent.sort(key=lambda r: r.get("fecha_de_firma") or "", reverse=True)
    out = dict(verified=verified, count=n, total=round(sum(p["total"] for p in parts)),
               sinceElection=dict(count=sum(p["nSince"] for p in parts), total=round(sum(p["totalSince"] for p in parts))),
               entities=[dict(name=k, total=round(v[0]), count=v[1]) for k, v in top],
               recent=[])
    for r in recent[:5]:
        item = dict(entity=r.get("nombre_entidad", ""), value=round(float(r.get("valor_del_contrato") or 0)),
                    date=(r.get("fecha_de_firma") or "")[:10], id=r.get("id_contrato", ""))
        u = secop_url(r)
        if u:
            item["url"] = u
        out["recent"].append(item)
    return out


# --------------------------------------------------------------------------- principal
def parse_worker():
    """Lee rutas (JSON por stdin) y devuelve el parseo de cada PDF. Corre con python -I: los PDF son datos no confiables."""
    jobs = json.load(sys.stdin)
    out = {}
    for path, kind in jobs:
        if kind == "6B":
            out[path] = parse_6b(path)
        else:
            rows, err = parse_annex(path, "propio" if kind == "6.1B" else None)
            out[path] = dict(rows=rows, err=err)
    json.dump(out, sys.stdout)


def parse_isolated(jobs):
    r = subprocess.run([sys.executable, "-I", os.path.abspath(__file__), "--parse-worker"], input=json.dumps(jobs),
                       capture_output=True, text=True, encoding="utf-8", timeout=1800)
    if r.returncode != 0:
        raise RuntimeError("parseo aislado falló: " + r.stderr[-500:])
    return json.loads(r.stdout)


# Números de documento escritos seguidos (79123456) o con separadores (79.123.456 / 79 123 456).
NUM_DOC = re.compile(r"\d{6,}|\d{1,3}(?:[.\s]\d{3}){2,}")


def mask_numbers(text):
    """Deja solo los 3 últimos dígitos de cualquier número largo (cuentas, cédulas)."""
    return NUM_DOC.sub(lambda m: "***" + re.sub(r"\D", "", m.group(0))[-3:], text)


def privacy_problems(out):
    """Verifica que ninguna cédula ni número largo quede en el JSON publicado."""
    bad = []
    for pid, entry in out.get("people", {}).items():
        for d in entry.get("donors", []):
            doc = str(d.get("doc") or "")
            digits = re.sub(r"\D", "", doc)
            if d.get("docType") != "NIT":
                if len(digits) > 3:
                    bad.append(f"{pid}: donante no-NIT con {len(digits)} dígitos visibles")
            elif not d.get("party"):
                base = re.sub(r"\D", "", doc.split("-")[0])
                if len(base) != 9:
                    bad.append(f"{pid}: NIT no-partido con base de {len(base)} dígitos")
            if NUM_DOC.search(str(d.get("receipt") or "")):
                bad.append(f"{pid}: comprobante con un número largo visible")
            if NUM_DOC.search(str(d.get("name") or "")):
                bad.append(f"{pid}: nombre de aportante con un número largo visible")
    return bad


def main():
    if "--parse-worker" in sys.argv:
        return parse_worker()
    ap = argparse.ArgumentParser()
    ap.add_argument("--refresh-enum", action="store_true")
    ap.add_argument("--no-secop", action="store_true")
    ap.add_argument("--no-download", action="store_true")
    ap.add_argument("--reuse-secop", action="store_true", help="reutiliza data/raw/cne/secop-cache.json y consulta solo documentos nuevos")
    ap.add_argument("--max-donors", type=int, default=80, help="aportantes publicados por persona (los de mayor valor)")
    args = ap.parse_args()

    os.makedirs(RAW, exist_ok=True)
    with open(ROSTER, encoding="utf-8") as f:
        roster = json.load(f)["people"]
    enum = enumerate_cne(args.refresh_enum)
    cands = enum["candidates"]
    log(f"roster {len(roster)}; candidatos CNE {len(cands)}")
    matched, unmatched = match_roster(roster, cands)
    log(f"emparejados {len(matched)}; sin emparejar {len(unmatched)}")

    manifest = {}
    if os.path.exists(MANIFEST):
        with open(MANIFEST, encoding="utf-8") as f:
            manifest = json.load(f)
    todo = [m["cand"] for m in matched.values()]
    ndl, nerr = download_all(todo, manifest, not args.no_download)
    with open(MANIFEST, "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=0)
    log(f"descargas nuevas {ndl}; errores {nerr}")

    # ---- parseo
    raw_people = {}
    rosterById = {p["id"]: p for p in roster}
    with_pdf = 0
    parse_errors = []
    jobs = []
    for m in matched.values():
        for fmt in FORMATS:
            if pdf_ok(pdf_path(m["cand"], fmt)):
                jobs.append((pdf_path(m["cand"], fmt), fmt))
    log(f"parseando {len(jobs)} PDF en proceso aislado")
    parsed = parse_isolated(jobs)
    for pid, m in matched.items():
        c = m["cand"]
        p61, p62, p6b = pdf_path(c, "6.1B"), pdf_path(c, "6.2B"), pdf_path(c, "6B")
        if not (pdf_ok(p62) or pdf_ok(p6b)):
            unmatched.append(dict(id=pid, name=rosterById[pid]["name"], chamber=rosterById[pid]["chamber"],
                                  party=rosterById[pid]["party"], region=rosterById[pid]["region"],
                                  reason="emparejado pero sin PDF disponible en el CNE"))
            continue
        rows = []
        unreadable = False
        for path, kind in ((p61, "propio"), (p62, None)):
            if pdf_ok(path):
                pr = parsed.get(path) or {"rows": [], "err": "sin resultado de parseo"}
                r, err = pr["rows"], pr["err"]
                if err:
                    # Un informe ilegible NO equivale a "sin aportantes": la persona va a unmatched.
                    parse_errors.append((pid, path, err))
                    unreadable = True
                    continue
                for x in r:
                    if kind == "propio":
                        x["kind"] = "propio"
                rows.extend(r)
        if unreadable:
            unmatched.append(dict(id=pid, name=rosterById[pid]["name"], chamber=rosterById[pid]["chamber"],
                                  party=rosterById[pid]["party"], region=rosterById[pid]["region"],
                                  reason="Informe PDF ilegible"))
            continue
        with_pdf += 1
        tot = parsed.get(p6b) if pdf_ok(p6b) else None
        raw_people[pid] = dict(cand=c, method=m["method"], rows=rows, tot=tot)
    log(f"PDF parseados: {with_pdf}; errores de parseo {len(parse_errors)}")

    # ---- donantes agregados (cédula completa solo en memoria)
    all_docs = set()
    agg_by_person = {}
    for pid, rp in raw_people.items():
        agg = {}
        for r in rp["rows"]:
            dtype, base, disp, is_party, nitlike = classify_doc(r["name"], r["rawDoc"])
            key = (base or norm(r["name"]), r["kind"] == "propio")
            a = agg.get(key)
            if a is None:
                a = agg[key] = dict(name=r["name"], docType=dtype, doc=disp, base=base, party=is_party, nitlike=nitlike,
                                    value=0.0, n=0, kinds={}, receipt=r["receipt"], propio=r["kind"] == "propio")
            a["value"] += r["value"]
            a["n"] += 1
            a["kinds"][r["kind"]] = a["kinds"].get(r["kind"], 0) + r["value"]
        agg_by_person[pid] = agg
        for a in agg.values():
            if a["base"] and not a["party"] and len(a["base"]) >= 5:
                all_docs.add(a["base"])
    log(f"{len(all_docs)} documentos distintos de aportantes (no partidos)")

    secop = {}
    secop_note = None
    if args.no_secop:
        secop_note = "cruce omitido (--no-secop)"
    elif all_docs:
        try:
            queried, secop = set(), {}
            if args.reuse_secop and os.path.exists(SECOP_CACHE):
                with open(SECOP_CACHE, encoding="utf-8") as f:
                    cache = json.load(f)
                queried = set(cache["queried"])
                secop = {d: {t: dict(v, entities=[tuple(e) for e in v["entities"]]) for t, v in ts.items()} for d, ts in cache["res"].items()}
                log(f"caché SECOP: {len(queried)} documentos ya consultados")
            fresh = secop_lookup(all_docs - queried) if all_docs - queried else {}
            secop.update(fresh)
            with open(SECOP_CACHE, "w", encoding="utf-8") as f:
                json.dump(dict(queried=sorted(queried | all_docs), res=secop,
                               retrievedAt=dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")), f, ensure_ascii=False)
        except Exception as e:
            secop_note = f"cruce SECOP falló: {e}"
            log(secop_note)
    log(f"SECOP: {len(secop)} documentos con al menos un contrato")

    # ---- salida
    people_out = {}
    stats = dict(donors=0, donorsWithSecop=0, peopleWithSecop=0, rows=0, nameMismatch=0, unverified=0)
    for pid, rp in raw_people.items():
        agg = agg_by_person[pid]
        donations = credits = own = 0.0
        donors = []
        for a in agg.values():
            main_kind = max(a["kinds"], key=a["kinds"].get)
            if a["propio"]:
                own += a["value"]
            elif main_kind == "credito":
                credits += a["value"]
            else:
                donations += a["value"]
            item = dict(name=mask_numbers(a["name"]), docType=a["docType"], doc=a["doc"], value=round(a["value"]),
                        kind="aporte propio o familiar" if a["propio"] else
                        {"contribucion": "contribución", "donacion": "donación", "credito": "crédito",
                         "especie": "donación en especie"}.get(main_kind, "otro"))
            if a["n"] > 1:
                item["n"] = a["n"]
            elif a["receipt"]:
                # el comprobante puede traer números largos (cuentas, cédulas): se truncan a los últimos 3 dígitos
                item["receipt"] = mask_numbers(a["receipt"])
            if a["party"]:
                item["party"] = True
            elif a["base"] in secop:
                hit_types = {"NIT"} if a["docType"] == "NIT" else (set(secop[a["base"]]) if a["nitlike"] else set(secop[a["base"]]) - {"NIT"})
                s = build_secop(secop[a["base"]], hit_types, a["name"])
                if s == "mismatch":
                    stats["nameMismatch"] += 1
                elif s:
                    if not s.pop("verified", True):
                        item["verified"] = False  # coincidencia de documento sin nombres de proveedor para comparar
                        stats["unverified"] += 1
                    item["secop"] = s
                    stats["donorsWithSecop"] += 1
            donors.append(item)
        donors.sort(key=lambda d: (d.get("secop") is not None, d["value"]), reverse=True)
        tot = rp["tot"] or {}
        stats["donors"] += len(donors)
        stats["rows"] += len(rp["rows"])
        total_all = sum(d["value"] for d in donors)
        keep = donors[:args.max_donors]
        # los demás se resumen para no inflar el archivo
        keep_sorted = sorted(keep, key=lambda d: d["value"], reverse=True)
        rest = donors[args.max_donors:]
        ing = tot.get("ingresos")
        cred_fin = tot.get("creditosFinancieros") or 0  # código 103 del 6B (anexo 6.3B, no se descarga)
        otros = (ing - (own if own else (tot.get("aportesPropios") or 0)) - donations - credits - cred_fin) if ing is not None else 0
        entry = dict(
            name=rosterById[pid]["name"], chamber=rosterById[pid]["chamber"], rosterParty=rosterById[pid]["party"],
            cneId=rp["cand"]["cid"], party=rp["cand"]["orgName"],
            circ=("Nacional" if rp["cand"]["circ"] == 13 else "Indígena" if rp["cand"]["circ"] == 1936 else rp["cand"]["deptName"] or "Especial"),
            match=rp["method"],
            totals={k: v for k, v in dict(
                ingresos=round(tot["ingresos"]) if tot.get("ingresos") is not None else None,
                gastos=round(tot["gastos"]) if tot.get("gastos") is not None else None,
                aportesPropios=round(own if own else (tot.get("aportesPropios") or 0)),
                donaciones=round(donations), creditos=round(credits),
                creditosEntidades=round(cred_fin) if cred_fin > 1000 else None,
                otros=round(otros) if otros > 1000 else None).items() if v is not None},
            donorCount=len(donors),
            donors=keep_sorted)
        if rest:
            entry["omitted"] = dict(count=len(rest), value=round(sum(d["value"] for d in rest)))
        if any(d.get("secop") for d in donors):
            stats["peopleWithSecop"] += 1
        # donantes contratistas fuera del top: conservarlos siempre
        extra = [d for d in rest if d.get("secop")]
        if extra:
            entry["donors"].extend(extra)
            entry["omitted"]["count"] -= len(extra)
            entry["omitted"]["value"] -= sum(d["value"] for d in extra)
        people_out[pid] = entry

    now = dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")
    out = dict(
        generatedAt=now, election=ELECTION,
        sources=[
            dict(label="CNE — Fondo Nacional de Financiación Política, informes de campaña Congreso 2026 (formatos 6.1B, 6.2B y 6B)",
                 url="https://app_cng_2026.cne.gov.co/fondo_cng_2026/public/informes/cne", retrievedAt=enum.get("retrievedAt", now)),
            dict(label="Cuentas Claras (CNE)", url="https://www.cnecuentasclaras.gov.co/", retrievedAt=now),
            dict(label="SECOP II — Contratos Electrónicos (datos.gov.co, jbjy-vk9h)",
                 url="https://www.datos.gov.co/d/jbjy-vk9h", retrievedAt=now),
        ],
        coverage=dict(roster=len(roster), matched=len(matched), withPdf=len(raw_people),
                      donors=stats["donors"], donorsWithSecop=stats["donorsWithSecop"], peopleWithSecop=stats["peopleWithSecop"], secopDiscardedNameMismatch=stats["nameMismatch"], secopUnverifiedName=stats["unverified"],
                      cneCandidates=len(cands), secopNote=secop_note),
        people=people_out, unmatched=unmatched)
    problems = privacy_problems(out)
    if problems:
        log(f"ERROR de privacidad: {len(problems)} problemas; NO se escribe {OUT}")
        for line in problems[:30]:
            log(f"  {line}")
        return 1
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    tmp_out = OUT + ".part"
    with open(tmp_out, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(tmp_out, OUT)
    size = os.path.getsize(OUT)
    log(f"escrito {OUT} ({size / 1024:.0f} KB)")
    if size > 1.5 * 1024 * 1024:
        log("AVISO: supera 1,5 MB; reduzca --max-donors")
    for pid, path, err in parse_errors[:10]:
        log(f"  parseo {pid} {os.path.basename(path)}: {err}")
    log("resumen: " + json.dumps(out["coverage"], ensure_ascii=False))
    # Fecha visible en la portada ("Última actualización de datos").
    try:
        sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
        from actualizacion import registrar
        registrar("campanas")
    except Exception as exc:  # nunca debe tumbar la generación
        log(f"AVISO: no se pudo registrar la fecha en actualizacion.json: {exc}")


if __name__ == "__main__":
    sys.exit(main())
