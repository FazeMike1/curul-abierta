"""Genera dist/coverage.js: directorio del Congreso con asistencias y votos nominales.

Uso:
    python scripts/build-coverage.py <carpeta_entradas> dist/coverage.js [--descargar]

Con ``--descargar`` baja las fuentes oficiales a la carpeta de entradas (listado de
senadores y representantes, API del Senado, hoja de asistencia de la Cámara, descubierta
desde la página de datos abiertos, y acta 17). Sin ``--descargar`` usa lo que ya haya allí.
Las fuentes se guardan aparte para que su procedencia y fecha de consulta sean explícitas.

Reglas de calidad (ver también scripts/congreso_comun.py):
* Los nombres se emparejan entre fuentes con ``emparejar`` (tildes, apóstrofos, segundo
  nombre/apodo, errata de una letra) más una tabla explícita de alias. El Senado se
  empareja por ``senator_id`` cuando la API lo trae.
* Una sesión del Senado sin registro confiable (filas de otro período, todo «No») no se
  publica como ausencias; se lista en ``sessionsNoData``.
* La asistencia de la Cámara conserva todos los estados de la hoja y los clasifica en
  asistió / ausencia justificada / ausencia sin excusa.
* Si algún congresista del directorio queda sin ningún registro de asistencia el build
  falla (``--permitir-huecos`` lo convierte en advertencia).
* La fecha de corte (``updated``) es la fecha máxima de los datos publicados, no una constante.
"""

import argparse
import collections
import datetime
import json
import re
import sys
import unicodedata
from pathlib import Path
from urllib.parse import urljoin

import openpyxl
import fitz
from bs4 import BeautifulSoup

sys.path.insert(0, str(Path(__file__).resolve().parent))
import congreso_comun as comun  # noqa: E402

SENATE = "https://www.senado.gov.co/index.php/el-senado/senadores"
CHAMBER = "https://www.camara.gov.co/representantes/"
# Respaldo si no se puede descubrir la hoja en la página de datos abiertos de la Cámara.
ATTENDANCE = "https://www.camara.gov.co/wp-content/uploads/2026/11/ASISTENCIAS-PLENARIAS-2026-2030-1.xlsx"
VOTE_PDF = "https://www.camara.gov.co/wp-content/uploads/2026/11/actas/243213/ACTA-No.-17-DEL-27-DE-OCTUBRE-DE-2026.pdf"
VOTE = VOTE_PDF + "#page=47"
VOTE_MANUAL = VOTE_PDF + "#page=48"
VOTE_BODY = "Comisión Primera Constitucional Permanente de la Cámara de Representantes"
VOTE_TITLE = "Informe de ponencia para primer debate del derecho al cuidado"
ROOM = "https://www.camara.gov.co/salon-eliptico-3/"
SENATE_API = "https://app.senado.gov.co/backend/api/public/v1/"
PERIOD_START = "2026-07-20"
ELECCION_SENADO = Path(__file__).resolve().parent / "senado-eleccion.json"


def hoy():
    """Fecha de Colombia (UTC-5); ningún registro puede ser posterior."""
    return datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=-5))).date()


def normalize(value):
    value = unicodedata.normalize("NFKD", str(value).upper())
    value = value.encode("ascii", "ignore").decode("ascii")
    return tuple(sorted(re.findall(r"[A-Z]+", value)))


def slug(value):
    value = unicodedata.normalize("NFKD", value).encode("ascii", "ignore").decode("ascii")
    return re.sub(r"[^a-z0-9]+", "-", value.lower()).strip("-")


def chamber_people(path):
    document = BeautifulSoup(path.read_bytes(), "html.parser")
    script = next(tag.string for tag in document.find_all("script")
                  if tag.string and "const departamentosInfo" in tag.string)
    match = re.search(r"const departamentosInfo\s*=\s*(\{.*?\});", script, re.S)
    groups = json.loads(match.group(1))
    people = []
    for region, representatives in groups.items():
        for entry in representatives:
            name = entry["Nombre"].strip()
            person = {
                "id": "camara-" + slug(name),
                "name": name,
                "chamber": "camara",
                "party": entry.get("Partido", "").strip(),
                "region": region.title(),
                "photo": entry.get("Imagen", "").strip(),
                "source": entry.get("Perfil", "").strip() or CHAMBER,
            }
            if entry.get("Comision"):
                person["role"] = entry["Comision"]
            people.append(person)
    return people


# --- Partido y lista de elección (C1) ------------------------------------------------
# Regla: ``party`` conserva el partido propio tal como lo publica senado.gov.co. Si la
# lista por la que fue elegido pertenece a otra familia política (Avella, de la Unión
# Patriótica, fue elegida en la lista del Pacto Histórico), se agrega « · elegido en la
# lista X» y partidos.js agrupa por esa lista. ``list`` guarda la lista oficial del
# escrutinio (Registraduría) cuando difiere del partido propio. Las listas de coalición
# «Alianza por Colombia» (Alianza Verde, ASI, En Marcha) cuentan como la familia verde.
FAMILIAS = [
    ("pacto", r"pacto hist|colombia humana"),
    ("cd", r"centro democr"),
    ("liberal", r"(^|partido )liberal(?! *ismo)"),
    ("conservador", r"conservador"),
    ("cambio", r"cambio radical"),
    ("u", r"partido de la u\b|^la u$|union por la gente"),
    ("verde", r"alianza verdes?\b|alianza por colombia"),
]
MINUSCULAS = {"de", "del", "la", "las", "los", "el", "y", "por"}


def familia(texto):
    plano = unicodedata.normalize("NFD", str(texto or "")).encode("ascii", "ignore").decode().lower().strip()
    for nombre, patron in FAMILIAS:
        if re.search(patron, plano):
            return nombre
    return None


def nombre_lista(texto):
    texto = re.sub(r"\s+SENADO$", "", str(texto).strip())
    palabras = texto.title().split()
    return " ".join(p.lower() if i and p.lower() in MINUSCULAS else p for i, p in enumerate(palabras))


def eleccion_senado():
    """Candidatos al Senado 2026 {name, list, circ, ...}. Lee el escrutinio local si existe
    (y renueva la copia versionada senado-eleccion.json); si no, usa la copia."""
    try:
        import votos_territorio
        filas = votos_territorio.candidatos_senado()
        if filas:
            ELECCION_SENADO.write_text(json.dumps(sorted(filas, key=lambda f: f["name"]), ensure_ascii=False, indent=0) + "\n", encoding="utf-8")
            return filas, "escrutinio local"
    except Exception as error:  # sin parquet local o sin duckdb
        print(f"Aviso: escrutinio local no disponible ({type(error).__name__}); se usa senado-eleccion.json")
    if ELECCION_SENADO.exists():
        return json.loads(ELECCION_SENADO.read_text(encoding="utf-8")), "senado-eleccion.json"
    return [], "sin datos"


# Curul del Senado por el Estatuto de la Oposición (Ley 1909 de 2018, art. 24): la ocupa quien
# quedó segundo en la elección presidencial, así que no sale del escrutinio de Senado.
# Período 2026-2030: Iván Cepeda Castro aceptó la curul ante el CNE el 24 de junio de 2026
# (su fórmula, Aida Quilcué, ocupa la de la Cámara, que la Cámara ya publica como «Oposición»).
CURULES_OPOSICION_SENADO = {comun.clave("Cepeda Castro Iván")}


def aplicar_eleccion_senado(senate):
    filas, origen = eleccion_senado()
    if not filas:
        # Sin la fuente (scripts/senado-eleccion.json o el Parquet local) se publicaría
        # «No figura en el escrutinio» para los 103: mejor no escribir nada.
        raise SystemExit("ERROR: no hay datos del escrutinio de Senado 2026 (falta scripts/senado-eleccion.json); no se escribe coverage.js")
    ambiguos = []
    pares = comun.emparejar(senate, filas, lambda p: p["name"], lambda f: f["name"], ambiguos=ambiguos)
    sin = []
    for i, persona in enumerate(senate):
        if comun.clave(persona["name"]) in CURULES_OPOSICION_SENADO:
            persona["region"] = "Oposición"
            continue
        if i not in pares:
            sin.append(persona["name"])
            persona["region"] = "No figura en el escrutinio de Senado 2026 (por verificar)"
            continue
        fila = filas[pares[i]]
        persona["region"] = "Especial indígena" if fila["circ"] == "4" else "Nacional"
        lista = nombre_lista(fila["list"])
        if familia(lista) and familia(lista) != familia(persona["party"]):
            persona["list"] = lista
            persona["party"] = f"{persona['party']} · elegido en la lista {lista}"
        elif comun.clave(lista) != comun.clave(persona["party"]) and not (
                comun.plegar(lista) in comun.plegar(persona["party"]) or comun.plegar(persona["party"]) in comun.plegar(lista)):
            persona["list"] = lista
    print(f"Senado: circunscripción de {len(pares)} de {len(senate)} ({origen}); sin escrutinio: {sin or 'ninguno'}; ambiguos: {len(ambiguos)}")
    return sin


# Cámara: lista de elección distinta del partido propio, verificada en el escrutinio
# (circunscripción territorial de Córdoba: lista «PR1MERO CÓRDOBA»; el partido propio
# publicado por la Cámara es Colombia Renaciente).
LISTA_CAMARA = {comun.clave("Juan David Rangel Yánez"): "PR1MERO Córdoba"}


def senate_people(path):
    document = BeautifulSoup(path.read_bytes(), "html.parser")
    people = []
    seen = set()
    for heading in document.select(".modazdirectory__result h3"):
        name = heading.get_text(" ", strip=True)
        key = normalize(name)
        if key in seen:
            continue
        seen.add(key)
        details = heading.parent
        paragraph = details.find("p")
        card = heading.find_parent(class_="modazdirectory__result")
        image = card.find("img")
        people.append({
            "id": "senado-" + slug(name),
            "name": name,
            "chamber": "senado",
            "party": paragraph.get_text(" ", strip=True) if paragraph else "",
            "region": "Circunscripción por verificar",
            "photo": urljoin(SENATE, image.get("src", "")) if image else "",
            "source": SENATE,
        })
    return people


def fechas_encabezado(header, limite):
    """Fecha de cada columna de sesión de la hoja de la Cámara.

    La hoja oficial trae erratas de año (p. ej. «20-10-2027», «27-10-2028» y «28-10-2029»
    entre columnas de octubre de 2026). Si una fecha cae después de ``limite`` o salta
    más de 120 días respecto de la columna anterior, se prueba con el año de la columna
    anterior y se acepta solo si queda entre ambas fechas. Cada corrección se devuelve
    para registrarla; lo que no se puede reparar se descarta.
    """
    fechas, correcciones = {}, []
    anterior = None
    for indice, titulo in enumerate(header):
        if indice < 3:
            continue
        match = re.search(r"(\d{2})-(\d{2})-(\d{4})", str(titulo))
        if not match:
            continue
        dia, mes, anio = map(int, match.groups())
        try:
            fecha = datetime.date(anio, mes, dia)
        except ValueError:
            continue
        if fecha > limite or (anterior and (fecha - anterior).days > 120):
            try:
                alternativa = datetime.date(anterior.year if anterior else limite.year, mes, dia)
            except ValueError:
                continue
            if anterior and anterior <= alternativa <= limite:
                correcciones.append({"column": " ".join(str(titulo).split()), "from": fecha.isoformat(), "to": alternativa.isoformat()})
                fecha = alternativa
            else:
                continue
        fechas[indice] = fecha
        anterior = fecha
    return fechas, correcciones


def add_attendance(people, path, source):
    """Asistencia de la Cámara con todos los estados de la hoja, clasificados.

    Cada registro guarda ``status`` (etiqueta de la fuente: Asistió, Incapacidad médica,
    Resolución, Fuerza mayor, Comunicado de no asistencia, Con excusa, Sin excusa...),
    ``category`` (presente / justificada / sin_excusa) y, si aporta, ``detail`` con el
    texto original (n.º de resolución, causa). Una fecha con estados contradictorios para
    la misma persona se descarta; una fecha repetida con el mismo estado se colapsa.
    """
    workbook = openpyxl.load_workbook(path, data_only=True, read_only=True)
    rows = iter(workbook.active.iter_rows(values_only=True))
    header = next(rows)
    rows = [row for row in rows if row and row[0]]
    fechas, correcciones = fechas_encabezado(header, hoy())
    ambiguos = []
    pares = comun.emparejar(people, rows, lambda p: p["name"], lambda r: r[0], alias=comun.ALIAS_CAMARA, ambiguos=ambiguos)
    estados = collections.Counter()
    for i, j in pares.items():
        row = rows[j]
        dated = collections.defaultdict(set)
        for indice, fecha in fechas.items():
            if indice >= len(row) or not row[indice]:
                continue
            clasificado = comun.clasificar_asistencia_camara(row[indice])
            if clasificado is None:
                estados["(sin clasificar) " + " ".join(str(row[indice]).split())] += 1
                continue
            dated[fecha.isoformat()].add(clasificado)
        records = []
        for fecha, opciones in sorted(dated.items()):
            if len(opciones) != 1:
                continue
            estado, categoria, detalle = next(iter(opciones))
            registro = {"date": fecha, "status": estado, "category": categoria, "source": source}
            if detalle:
                registro["detail"] = detalle
            records.append(registro)
            estados[(estado, categoria)] += 1
        if records:
            people[i]["attendance"] = records
    return len(pares), estados, correcciones


def add_votes(people, path):
    """Votación nominal del acta 17 (27-oct-2026, pp. 47-48): Comisión Primera, no la plenaria.

    La p. 47 lista a los 39 integrantes con SI / NO / EXCUSA / NO VOTO. La p. 48 declara el
    resultado de la secretaría (26 «Sí» de plataforma + 1 manual de Landínez = 27 «Sí»,
    5 «No», 32 votantes de 39) y el voto manual. Se publica a cada integrante, incluidos
    quienes tuvieron excusa o no votaron, y el conteo declarado con la diferencia que el
    propio acta tiene. Quien no figura en la lista no es de la comisión.
    """
    document = fitz.open(path)
    pagina = [line.strip() for line in document[46].get_text().splitlines() if line.strip()]
    votos, nombre = [], None
    for line in pagina:
        if line in {"SI", "NO", "EXCUSA", "NO VOTO"}:
            if nombre:
                votos.append((nombre, line))
            nombre = None
        elif line.isupper() and not line.startswith(("ACTA", "PÁGINA")) and "PRESIDENTE" not in line:
            nombre = line
    texto48 = " ".join(document[47].get_text().split())
    manual = re.search(r"Doctor (\w+) (\w+) ¿Cómo vota\? Vota (SI|NO)", texto48)
    numero = r"[^()]+? \((\d+)\)"
    resultado = re.search(
        rf"Por el SI {numero} votos, más uno \((\d+)\) manual.*?para un total de {numero} votos y por el NO {numero} votos\. "
        rf"Han votado en total en total {numero} Honorables Representantes, de los {numero} que integran", texto48)
    if len(votos) < 30 or not manual or not resultado:
        raise ValueError("El acta 17 no tiene el formato esperado en las páginas 47 y 48")
    plataforma_si, manual_si, total_si, total_no, votantes, integrantes = map(int, resultado.groups())
    pares = comun.emparejar(people, votos, lambda p: p["name"], lambda v: v[0], alias=comun.ALIAS_CAMARA)
    if len(pares) != len(votos):
        faltan = [v[0] for j, v in enumerate(votos) if j not in pares.values()]
        raise ValueError(f"Integrantes de la comisión sin emparejar con el directorio: {faltan}")
    fichas_manual = set(comun.fichas(f"{manual[1]} {manual[2]}"))
    eleccion = {"SI": "Sí", "NO": "No", "EXCUSA": "Excusa", "NO VOTO": "No votó"}
    listados = collections.Counter(v for _, v in votos)
    manuales = 0
    for i, j in pares.items():
        nombre, voto = votos[j]
        registro = {"date": "2026-10-27", "title": VOTE_TITLE, "choice": eleccion[voto], "source": VOTE, "body": VOTE_BODY}
        if voto == "NO VOTO" and fichas_manual <= set(comun.fichas(nombre)):
            registro.update({"choice": eleccion[manual[3]], "source": VOTE_MANUAL,
                             "note": "Voto manual declarado en la p. 48 del acta; en la lista de la p. 47 figura como «No votó»."})
            manuales += 1
        people[i]["votes"] = [registro]
    listado_si = listados["SI"] + manuales
    nota = (f"La lista de la p. 47 muestra {listados['SI']} «Sí» y {listados['NO']} «No» de plataforma. La secretaría declaró en la p. 48 "
            f"{plataforma_si} «Sí» de plataforma más {manual_si} manual = {total_si} «Sí» y {total_no} «No» ({votantes} votantes de {integrantes}). "
            f"Con el voto manual la lista suma {listado_si} «Sí» frente a los {total_si} declarados: el propio acta tiene una diferencia de {total_si - listado_si} voto. "
            "Se publican los votos de la lista y del voto manual; el voto declarado y no listado no se atribuye a nadie.")
    votacion = {"date": "2026-10-27", "title": VOTE_TITLE, "body": VOTE_BODY, "bodyMembers": integrantes, "source": VOTE,
                "declared": {"si": total_si, "siPlatform": plataforma_si, "siManual": manual_si, "no": total_no, "voted": votantes},
                "listed": {"si": listados["SI"], "siManual": manuales, "no": listados["NO"], "excusa": listados["EXCUSA"], "noVoto": listados["NO VOTO"] - manuales},
                "note": nota}
    return len(pares), votacion


def add_room_positions(people, map_path, geometry_path):
    document = BeautifulSoup(map_path.read_bytes(), "html.parser")
    script = next(tag.string for tag in document.find_all("script")
                  if tag.string and re.search(r"window\.representantes\s*=\s*", tag.string))
    start = re.search(r"window\.representantes\s*=\s*", script).end()
    assignments, _ = json.JSONDecoder().raw_decode(script[start:])
    geometry = json.loads(geometry_path.read_text(encoding="utf-8"))["features"]
    longitudes = [feature["geometry"]["coordinates"][0] for feature in geometry]
    latitudes = [feature["geometry"]["coordinates"][1] for feature in geometry]
    min_lon, max_lon = min(longitudes), max(longitudes)
    min_lat, max_lat = min(latitudes), max(latitudes)
    room_seats = []
    by_seat = {}
    for feature in geometry:
        longitude, latitude = feature["geometry"]["coordinates"]
        seat = {
            "id": str(feature["properties"]["Id"]),
            "x": round((longitude - min_lon) / (max_lon - min_lon) * 100, 3),
            "y": round((max_lat - latitude) / (max_lat - min_lat) * 100, 3),
        }
        room_seats.append(seat)
        by_seat[seat["id"]] = seat
    profile_assignments = collections.defaultdict(list)
    for seat_id, entry in assignments.items():
        profile = entry.get("url_perfil", "").rstrip("/")
        if not entry.get("es_secretaria") and "/representantes/" in profile and seat_id in by_seat:
            profile_assignments[profile].append(seat_id)
    count = 0
    for person in people:
        matches = profile_assignments.get(person["source"].rstrip("/"), [])
        # The official map lists some members more than once, including on the
        # dais. Leave ambiguous individual positions unmapped.
        if len(matches) == 1:
            person["seat"] = by_seat[matches[0]]
            person["seatSource"] = ROOM
            count += 1
    return room_seats, count


def add_senate_data(people, inputs):
    """Asistencia y votos del Senado, emparejados por ``senator_id`` de la API.

    Cada senador del directorio se empareja con la API (nombre robusto + alias) y de ahí
    sale su id. Las filas se asignan por id; solo si el id no es de un senador actual se
    intenta por nombre exacto. Una sesión sin registro confiable se descarta (A2).
    """
    registry = json.loads((inputs / "senado-senators.json").read_text(encoding="utf-8"))
    # Esta persona figura en la API del período actual pero no en el directorio
    # publicado por separado. No se fusionan grafías parecidas.
    addition = next((entry for entry in registry if entry["id"] == 1294
                     and normalize(entry["name"]) == normalize("Manzur Imbett Wadith Alberto")), None)
    if addition and all(normalize(person["name"]) != normalize(addition["name"]) for person in people):
        people.append({
            "id": "senado-" + slug(addition["name"]),
            "name": addition["name"],
            "chamber": "senado",
            "party": addition.get("party_name", ""),
            "region": "Circunscripción por verificar",
            "photo": addition.get("image", ""),
            "source": SENATE_API + "senators?format=json",
        })
    ambiguos = []
    pares = comun.emparejar(people, registry, lambda p: p["name"], lambda r: r["name"], alias=comun.ALIAS_SENADO, ambiguos=ambiguos)
    por_id = {str(registry[j]["id"]): people[i] for i, j in pares.items()}
    sin_api = [p["name"] for i, p in enumerate(people) if i not in pares]
    sin_directorio = [r["name"] for j, r in enumerate(registry) if j not in pares.values()]
    print(f"Senado: {len(pares)} emparejados con la API; sin API: {sin_api or 'ninguno'}; API sin directorio: {sin_directorio or 'ninguno'}")
    por_nombre = {comun.clave(p["name"]): p for p in people}
    ids_actuales = set(por_id)
    attendances = json.loads((inputs / "senado-assistances.json").read_text(encoding="utf-8"))
    votes = json.loads((inputs / "senado-votes.json").read_text(encoding="utf-8"))
    limite = hoy().isoformat()

    def persona(row, name_field):
        # Si la fila trae un senator_id que no es de un senador actual, es otra persona
        # (p. ej. un homónimo del período anterior): no se asigna por nombre.
        sid = str(row.get("senator_id") or "")
        if sid:
            return por_id.get(sid)
        return por_nombre.get(comun.clave(row.get(name_field, "")))

    sesiones = collections.defaultdict(list)
    for row in attendances:
        day = row.get("plenary_created_at", "")
        if PERIOD_START <= day <= limite:
            sesiones[(day, str(row.get("plenary_id", "")))].append(row)
    sin_datos = []
    attendance_groups = collections.defaultdict(set)
    for (day, session), filas in sorted(sesiones.items()):
        confiable, motivo = comun.sesion_senado_confiable(filas, ids_actuales, lambda f: persona(f, "senator") is not None)
        if not confiable:
            sin_datos.append({"chamber": "senado", "date": day, "session": session, "rows": len(filas), "reason": motivo})
            continue
        for row in filas:
            status = " ".join(normalize(row.get("attended", "")))
            owner = persona(row, "senator")
            if owner is not None and status in {"SI", "NO"}:
                attendance_groups[(owner["id"], session, day)].add(status)
    by_id = {p["id"]: p for p in people}
    for (pid, session, day), statuses in attendance_groups.items():
        if len(statuses) != 1:
            continue
        status = next(iter(statuses))
        by_id[pid].setdefault("attendance", []).append({
            "date": day,
            "status": "Asistió" if status == "SI" else "No asistió",
            "category": comun.PRESENTE if status == "SI" else comun.SIN_DATO,
            "source": f"{SENATE_API}assistances?format=json&start_at={day}&end_at={day}",
            "session": session,
        })
    vote_groups = collections.defaultdict(set)
    for row in votes:
        day = row.get("created_at", "")
        choice = " ".join(normalize(row.get("vote", "")))
        project = str(row.get("project_id", ""))
        title = row.get("project_name", "").strip()
        owner = persona(row, "senator_name")
        if PERIOD_START <= day <= limite and owner is not None and choice in {"SI", "NO"} and project and title:
            vote_groups[(owner["id"], str(row.get("plenary_id", "")), day, project, title)].add(choice)
    ambiguous = 0
    for (pid, session, day, project, title), choices in vote_groups.items():
        # The export omits vote IDs. Different choices for the same project
        # and session cannot be assigned to their respective propositions.
        if len(choices) != 1:
            ambiguous += 1
            continue
        choice = next(iter(choices))
        by_id[pid].setdefault("votes", []).append({
            "date": day,
            "title": title,
            "choice": "Sí" if choice == "SI" else "No",
            "source": f"{SENATE_API}votes?format=json&start_at={day}&end_at={day}",
            "session": session,
            "project": project,
        })
    for person in people:
        for field in ("attendance", "votes"):
            if field in person:
                person[field].sort(key=lambda item: item["date"], reverse=True)
    # id del sitio -> senator_id de la API: el navegador empareja las cargas en vivo por este id.
    ids_api = {p["id"]: api_id for api_id, p in por_id.items()}
    return len(attendance_groups), len(vote_groups), ambiguous, sin_datos, ids_api


def descargar(inputs):
    """Descarga las fuentes oficiales a ``inputs`` (TLS verificado, tamaño y tiempo acotados)."""
    import requests
    from curul_asistencia import INDEX, WorkbookLinks

    inputs.mkdir(parents=True, exist_ok=True)

    def traer(url, nombre, limite=60_000_000):
        respuesta = requests.get(url, timeout=60, headers={"User-Agent": "CurulAbierta/1.0"})
        respuesta.raise_for_status()
        if len(respuesta.content) > limite:
            raise ValueError(f"{url} excede el tamaño permitido")
        (inputs / nombre).write_bytes(respuesta.content)
        print(f"  {nombre}: {len(respuesta.content):,} bytes")
        return respuesta

    traer(CHAMBER, "camara.html")
    traer(SENATE, "senado.html")
    traer(VOTE_PDF, "acta-17.pdf")
    for nombre in ("senators", "assistances", "votes"):
        sufijo = "" if nombre == "senators" else f"&start_at={PERIOD_START}&end_at={hoy().isoformat()}"
        traer(f"{SENATE_API}{nombre}?format=json{sufijo}", f"senado-{nombre}.json")
    indice = requests.get(INDEX, timeout=60, headers={"User-Agent": "CurulAbierta/1.0"})
    indice.raise_for_status()
    enlaces = WorkbookLinks()
    enlaces.feed(indice.text)
    # El período 2026-2030 se publica en un archivo propio; si no está, el primero (más reciente).
    xlsx = next((url for url in enlaces.links if "2026-2030" in url), enlaces.links[0] if enlaces.links else ATTENDANCE)
    traer(xlsx, "asistencias.xlsx")
    (inputs / "fuentes.json").write_text(json.dumps({
        "attendance": xlsx,
        "retrievedAt": datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds"),
    }, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"Hoja de asistencia descubierta: {xlsx}")


def preservar_salon(people, output):
    """Sin los archivos del salón (no se descubren automáticamente), reutiliza las posiciones
    de la publicación anterior en lugar de perderlas."""
    try:
        texto = output.read_text(encoding="utf-8")
        previo = json.loads(texto[texto.index("({\"s\":") + 1: texto.rindex(");")])["d"]
    except (OSError, ValueError):
        return [], 0
    asientos = {p["id"]: p for p in previo["people"] if "seat" in p}
    cuenta = 0
    for person in people:
        if person["id"] in asientos:
            person["seat"] = asientos[person["id"]]["seat"]
            person["seatSource"] = asientos[person["id"]].get("seatSource", ROOM)
            cuenta += 1
    return previo.get("roomSeats", []), cuenta


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("inputs", type=Path, help="Directorio con los documentos oficiales descargados")
    parser.add_argument("output", type=Path, help="Archivo JavaScript de destino")
    parser.add_argument("--descargar", action="store_true", help="Descarga las fuentes oficiales a la carpeta de entradas")
    parser.add_argument("--permitir-huecos", action="store_true",
                        help="Solo advertir (en vez de fallar) si alguien del directorio queda sin asistencia")
    args = parser.parse_args()
    if args.descargar:
        descargar(args.inputs)
    fuentes_path = args.inputs / "fuentes.json"
    fuentes = json.loads(fuentes_path.read_text(encoding="utf-8")) if fuentes_path.exists() else {}
    attendance_source = fuentes.get("attendance", ATTENDANCE)
    chamber = chamber_people(args.inputs / "camara.html")
    senate = senate_people(args.inputs / "senado.html")
    senate_attendance, senate_votes, ambiguous_votes, sessions_no_data, senator_ids = add_senate_data(senate, args.inputs)
    sin_escrutinio = aplicar_eleccion_senado(senate)
    for person in chamber:
        lista = LISTA_CAMARA.get(comun.clave(person["name"]))
        if lista and comun.plegar(lista) not in comun.plegar(person["party"]):
            person["list"] = lista
            person["party"] = f"{person['party']} · elegido en la lista {lista}"
    matched, states, corrections, = add_attendance(chamber, args.inputs / "asistencias.xlsx", attendance_source)[0:3]
    vote_count, voting = add_votes(chamber, args.inputs / "acta-17.pdf")
    salon_map, salon_geo = args.inputs / "salon-mapa.html", args.inputs / "salon.geojson"
    if salon_map.exists() and salon_geo.exists():
        room_seats, positions = add_room_positions(chamber, salon_map, salon_geo)
    else:
        room_seats, positions = preservar_salon(chamber, args.output)
        print("Aviso: sin salon-mapa.html/salon.geojson; se conservan las posiciones de la publicación anterior")
    people = senate + chamber
    assert len({person["id"] for person in people}) == len(people)

    # Corte real: fecha máxima de los datos publicados por cámara.
    through = {}
    for person in people:
        for item in person.get("attendance", []):
            through[person["chamber"]] = max(through.get(person["chamber"], ""), item["date"])
    updated = max(through.values())
    payload = {"people": people, "roomSeats": room_seats, "seatSource": ROOM, "updated": updated,
               "checkedAt": hoy().isoformat(), "through": through, "votings": [voting],
               "sessionsNoData": sessions_no_data, "dateCorrections": corrections,
               # Para las cargas en vivo del navegador (dist/congreso-fuentes.js): mismas reglas de emparejamiento.
               "senatorIds": senator_ids,
               "aliases": {"senado": comun.ALIAS_SENADO, "camara": comun.ALIAS_CAMARA}}

    huecos = [person["name"] for person in people if not person.get("attendance")]
    print(f"Senado: {len(senate)}; Cámara: {len(chamber)}; emparejados con la hoja de asistencia: {matched}; "
          f"registros de asistencia (Cámara): {sum(len(person.get('attendance', [])) for person in chamber)}; "
          f"integrantes de la comisión con voto: {vote_count}; posiciones unívocas: {positions}; puntos: {len(room_seats)}")
    print(f"Senado: {senate_attendance} grupos de asistencia, {senate_votes} grupos de voto, {ambiguous_votes} grupos de voto con opciones contradictorias excluidos")
    print("Estados de la Cámara:", {(k if isinstance(k, str) else f"{k[0]} [{k[1]}]"): v for k, v in sorted(states.items(), key=lambda kv: -kv[1])})
    print("Sesiones del Senado sin registro confiable (no se publican como ausencias):", [(s["date"], s["session"], s["reason"]) for s in sessions_no_data] or "ninguna")
    print("Fechas corregidas en la hoja de la Cámara:", corrections or "ninguna")
    print(f"Corte real de los datos: {updated} (por cámara: {through}); senadores sin escrutinio: {sin_escrutinio or 'ninguno'}")
    if huecos:
        aviso = f"{len(huecos)} congresistas del directorio SIN ningún registro de asistencia: {huecos}"
        if not args.permitir_huecos:
            print("ERROR: " + aviso, file=sys.stderr)
            print("No se escribió el archivo. Corrija el emparejamiento (alias en congreso_comun.py) o use --permitir-huecos.", file=sys.stderr)
            sys.exit(1)
        print("ADVERTENCIA: " + aviso)
    # Formato empaquetado (diccionario de textos): ~85 % menos peso, mismo objeto en el navegador.
    from coverage_pack import render
    args.output.write_text(render(payload), encoding="utf-8")
    from actualizacion import registrar
    registrar("asistencia", updated)


if __name__ == "__main__":
    main()
