"""Read the Cámara's published plenary attendance workbook."""

import collections
import datetime as dt
import io
import re
import unicodedata
from html.parser import HTMLParser
from urllib.parse import urljoin, urlsplit
from urllib.request import Request, urlopen

import openpyxl


INDEX = ("https://www.camara.gov.co/transparencia/datos-abiertos/seccion-de-datos-abiertos/"
         "asistencia-honorables-representantes-a-las-sesiones-plenarias/")
MAX_BYTES = 5_000_000


def download(url):
    request = Request(url, headers={"User-Agent": "CurulAbierta/1.0"})
    with urlopen(request, timeout=10) as response:
        data = response.read(MAX_BYTES + 1)
    if len(data) > MAX_BYTES:
        raise ValueError("El archivo oficial excede el tamaño permitido")
    return data


class WorkbookLinks(HTMLParser):
    def __init__(self):
        super().__init__()
        self.links = []

    def handle_starttag(self, tag, attrs):
        if tag.lower() != "a":
            return
        href = dict(attrs).get("href", "")
        url = urljoin(INDEX, href)
        parsed = urlsplit(url)
        if (parsed.scheme == "https" and parsed.hostname == "www.camara.gov.co"
                and parsed.path.startswith("/wp-content/uploads/")
                and parsed.path.lower().endswith(".xlsx")
                and "asisten" in parsed.path.lower()):
            self.links.append(url)


def normalized(value):
    return " ".join("".join(c for c in unicodedata.normalize("NFD", str(value).upper())
                            if not unicodedata.combining(c)).split())


def load_attendance():
    parser = WorkbookLinks()
    parser.feed(download(INDEX).decode("utf-8", "replace"))
    if not parser.links:
        raise ValueError("El índice oficial no contiene una hoja de asistencia")
    source = parser.links[0]
    workbook = openpyxl.load_workbook(io.BytesIO(download(source)), data_only=True, read_only=True)
    try:
        rows = iter(workbook.active.iter_rows(values_only=True))
        header = next(rows)
        people = list(rows)
    finally:
        workbook.close()
    if not header or not normalized(header[0]).startswith("NOMBRES"):
        raise ValueError("La hoja oficial tiene encabezados desconocidos")
    names = collections.Counter(normalized(row[0]) for row in people if row and row[0])
    today = dt.datetime.now(dt.timezone(dt.timedelta(hours=-5))).date()
    result = []
    for row in people:
        if not row or not row[0] or names[normalized(row[0])] != 1:
            continue
        name = " ".join(str(row[0]).split())
        dated = collections.defaultdict(set)
        for title, value in zip(header[3:], row[3:]):
            match = re.search(r"(\d{2})-(\d{2})-(\d{4})", str(title))
            if not match or not value:
                continue
            try:
                day = dt.date(int(match[3]), int(match[2]), int(match[1]))
            except ValueError:
                continue
            if day > today:
                continue
            status = normalized(value)
            if status == "ASISTIO":
                display = "Asistió"
            elif status == "EXCUSA SIN":
                display = "Sin excusa"
            elif {"CON", "EXCUSA"}.issubset(status.split()) and "SIN" not in status.split():
                display = "Con excusa"
            else:
                continue
            dated[day.isoformat()].add(display)
        for day, statuses in sorted(dated.items()):
            if len(statuses) == 1:
                result.append({"name": name, "date": day, "status": next(iter(statuses))})
    if not result:
        raise ValueError("La hoja oficial no contiene registros reconocibles")
    return {"rows": result, "latestAt": max(item["date"] for item in result),
            "checkedAt": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z"),
            "source": source}
