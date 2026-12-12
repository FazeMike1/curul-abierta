"""Build a dated public-directory snapshot from downloaded official documents.

Run with a directory containing senado.html, camara.html and asistencias.xlsx.
The inputs are downloaded separately so their provenance and retrieval are explicit.
"""

import argparse
import collections
import datetime
import json
import re
import unicodedata
from pathlib import Path
from urllib.parse import urljoin

import openpyxl
import fitz
from bs4 import BeautifulSoup


CUTOFF = datetime.date(2026, 12, 4)
SENATE = "https://www.senado.gov.co/index.php/el-senado/senadores"
CHAMBER = "https://www.camara.gov.co/representantes/"
ATTENDANCE = "https://www.camara.gov.co/wp-content/uploads/2026/11/ASISTENCIAS-PLENARIAS-2026-2030-1.xlsx"
VOTE = "https://www.camara.gov.co/wp-content/uploads/2026/11/actas/243213/ACTA-No.-17-DEL-27-DE-OCTUBRE-DE-2026.pdf#page=47"
ROOM = "https://www.camara.gov.co/salon-eliptico-3/"
SENATE_API = "https://app.senado.gov.co/backend/api/public/v1/"
PERIOD_START = "2026-07-20"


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


def add_attendance(people, path):
    workbook = openpyxl.load_workbook(path, data_only=True, read_only=True)
    rows = iter(workbook.active.iter_rows(values_only=True))
    header = next(rows)
    rows = list(rows)
    name_counts = collections.Counter(normalize(person["name"]) for person in people)
    row_counts = collections.Counter(normalize(row[0]) for row in rows if row[0])
    by_name = {normalize(person["name"]): person for person in people
               if name_counts[normalize(person["name"])] == 1}
    matched = 0
    for row in rows:
        if not row[0]:
            continue
        name = normalize(row[0])
        if row_counts[name] != 1 or name not in by_name:
            continue
        matched += 1
        # A repeated date may represent distinct sittings. Only collapse identical
        # statuses, and discard a date if the source gives contradictory statuses.
        dated = collections.defaultdict(set)
        for title, value in zip(header[3:], row[3:]):
            match = re.search(r"(\d{2})-(\d{2})-(\d{4})", str(title))
            if not match or not value:
                continue
            day, month, year = map(int, match.groups())
            try:
                date = datetime.date(year, month, day)
            except ValueError:
                continue
            if date > CUTOFF:
                continue
            status = " ".join(str(value).strip().split())
            canonical = " ".join(normalize(status))
            # Accept only cells that explicitly state a presence or excuse.
            if canonical == "ASISTIO":
                display = "Asistió"
            elif canonical == "EXCUSA SIN":
                display = "Sin excusa"
            elif {"CON", "EXCUSA"}.issubset(set(canonical.split())) and "SIN" not in canonical.split():
                display = "Con excusa"
            else:
                continue
            dated[date.isoformat()].add(display)
        records = [{"date": date, "status": next(iter(statuses)), "source": ATTENDANCE}
                   for date, statuses in sorted(dated.items()) if len(statuses) == 1]
        if records:
            by_name[name]["attendance"] = records
    return matched


def add_votes(people, path):
    name_counts = collections.Counter(normalize(person["name"]) for person in people)
    by_name = {normalize(person["name"]): person for person in people
               if name_counts[normalize(person["name"])] == 1}
    document = fitz.open(path)
    lines = [line.strip() for line in document[46].get_text().splitlines() if line.strip()]
    count = 0
    for name, vote in zip(lines, lines[1:]):
        if vote not in {"SI", "NO"}:
            continue
        person = by_name.get(normalize(name))
        if person is None:
            continue
        person["votes"] = [{
            "date": "2026-10-27",
            "title": "Informe de ponencia para primer debate del derecho al cuidado",
            "choice": "Sí" if vote == "SI" else "No",
            "source": VOTE,
        }]
        count += 1
    return count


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
    registry = json.loads((inputs / "senado-senators.json").read_text(encoding="utf-8"))
    # This person appears in the current-period API but is absent from the
    # separately published directory. Similar spellings are not merged.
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
    names = collections.Counter(normalize(person["name"]) for person in people)
    by_name = {normalize(person["name"]): person for person in people
               if names[normalize(person["name"])] == 1}
    attendances = json.loads((inputs / "senado-assistances.json").read_text(encoding="utf-8"))
    votes = json.loads((inputs / "senado-votes.json").read_text(encoding="utf-8"))
    attendance_groups = collections.defaultdict(set)
    vote_groups = collections.defaultdict(set)
    for row in attendances:
        day = row.get("plenary_created_at", "")
        name = normalize(row.get("senator", ""))
        status = " ".join(normalize(row.get("attended", "")))
        if PERIOD_START <= day <= CUTOFF.isoformat() and name in by_name and status in {"SI", "NO"}:
            attendance_groups[(name, str(row.get("plenary_id", "")), day)].add(status)
    for (name, session, day), statuses in attendance_groups.items():
        if len(statuses) != 1:
            continue
        status = next(iter(statuses))
        by_name[name].setdefault("attendance", []).append({
            "date": day,
            "status": "Asistió" if status == "SI" else "No asistió",
            "source": f"{SENATE_API}assistances?format=json&start_at={day}&end_at={day}",
            "session": session,
        })
    for row in votes:
        day = row.get("created_at", "")
        name = normalize(row.get("senator_name", ""))
        choice = " ".join(normalize(row.get("vote", "")))
        project = str(row.get("project_id", ""))
        title = row.get("project_name", "").strip()
        if PERIOD_START <= day <= CUTOFF.isoformat() and name in by_name and choice in {"SI", "NO"} and project and title:
            group = (name, str(row.get("plenary_id", "")), day, project, title)
            vote_groups[group].add(choice)
    ambiguous = 0
    for (name, session, day, project, title), choices in vote_groups.items():
        # The export omits vote IDs. Different choices for the same project
        # and session cannot be assigned to their respective propositions.
        if len(choices) != 1:
            ambiguous += 1
            continue
        choice = next(iter(choices))
        by_name[name].setdefault("votes", []).append({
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
    return len(attendance_groups), len(vote_groups), ambiguous


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("inputs", type=Path, help="Directory with previously downloaded official documents")
    parser.add_argument("output", type=Path, help="Destination JavaScript file")
    args = parser.parse_args()
    chamber = chamber_people(args.inputs / "camara.html")
    senate = senate_people(args.inputs / "senado.html")
    senate_attendance, senate_votes, ambiguous_votes = add_senate_data(senate, args.inputs)
    matched = add_attendance(chamber, args.inputs / "asistencias.xlsx")
    vote_count = add_votes(chamber, args.inputs / "acta-17.pdf")
    room_seats, positions = add_room_positions(chamber, args.inputs / "salon-mapa.html", args.inputs / "salon.geojson")
    people = senate + chamber
    assert len({person["id"] for person in people}) == len(people)
    payload = {"people": people, "roomSeats": room_seats, "seatSource": ROOM, "updated": CUTOFF.isoformat()}
    # Formato empaquetado (diccionario de textos): ~85 % menos peso, mismo objeto en el navegador.
    from coverage_pack import render
    args.output.write_text(render(payload), encoding="utf-8")
    print(f"Senado: {len(senate)}; Cámara: {len(chamber)}; coincidencias exactas: {matched}; registros de asistencia: {sum(len(person.get('attendance', [])) for person in chamber)}; votos nominales: {vote_count}; posiciones unívocas: {positions}; puntos: {len(room_seats)}")
    print(f"Senado: {senate_attendance} grupos de asistencia, {senate_votes} grupos de voto, {ambiguous_votes} grupos de voto con opciones contradictorias excluidos")


if __name__ == "__main__":
    main()
