"""Votaciones electrónicas verificadas de las actas oficiales de plenaria."""
from datetime import date, datetime, timezone
from io import BytesIO
import re
from urllib.parse import urljoin
from zipfile import ZipFile, BadZipFile

import pymupdf
import requests

BASE = "https://www.camara.gov.co"
SOURCE = BASE + "/secretaria-general/actas-votaciones-y-otros/"


def votaciones(text, day, source):
    for part in re.split(r"(?m)^VOTACI[ÓO]N\s+(?=\d+)", text)[1:]:
        head = re.search(
            r"^(\d+)\s+Nombre de la votación:\s*(.*?)\s+Inicio de la votación:\s*(\d+/\d+/\d+)",
            part, re.DOTALL,
        )
        total = re.search(r"Total\s+(\d+)\s+Nombres Apellidos\s+Respuesta", part)
        if not head or not total or datetime.strptime(head[3], "%d/%m/%Y").date().isoformat() != day:
            continue
        matches = re.findall(r"(?m)^(\d+)\.\s+([^\n]+?)\s+(Sí|No)\s*$", part[total.end():])
        if [int(number) for number, _, _ in matches] != list(range(1, int(total[1]) + 1)):
            continue
        choices = {name.strip(): choice for _, name, choice in matches}
        if not choices or len(choices) != len(matches):
            continue
        summary = dict(re.findall(r"(?m)^(Sí|No)\s+(\d+)\s+", part[:total.start()]))
        if any(list(choices.values()).count(choice) != int(summary.get(choice, 0)) for choice in ("Sí", "No")):
            continue
        yield {"date": day, "title": " ".join(head[2].split()), "project": head[1],
               "choices": choices, "source": source}


def sesion(item):
    day, source = item
    try:
        with requests.get(source, timeout=8, stream=True) as response:
            response.raise_for_status()
            raw = BytesIO()
            for chunk in response.iter_content(65536):
                raw.write(chunk)
                if raw.tell() > 20_000_000:
                    return []
        with ZipFile(raw) as archive:
            for file in archive.infolist():
                name = file.filename.lower()
                if name.endswith(".pdf") and "electr" in name and file.file_size < 20_000_000:
                    with pymupdf.open(stream=archive.read(file), filetype="pdf") as document:
                        text = "\n".join(page.get_text() for page in document)
                    return list(votaciones(text, day, source))
    except (requests.RequestException, BadZipFile, ValueError, RuntimeError):
        return []
    return []


def votos_camara():
    page = requests.get(SOURCE, timeout=8)
    page.raise_for_status()
    token = re.search(r'AY_NONCE\s*:\s*"([^"]+)"', page.text)
    if not token:
        raise ValueError("No se pudo consultar el listado de plenarias")
    result = requests.post(BASE + "/wp-admin/admin-ajax.php", data={
        "action": "get_actas_y_otros_page", "_ajax_nonce": token[1],
        "page": 1, "per_page": 15, "term": "", "tipo": 7, "comision": "Secretaría General",
        "fecha_desde": "", "fecha_hasta": "",
    }, timeout=8)
    result.raise_for_status()
    sessions = []
    for item in result.json()["data"]["items"]:
        source = urljoin(BASE, item.get("enlace") or "")
        day = item.get("fecha_iso") or ""
        if (source.startswith(BASE + "/wp-content/uploads/") and source.lower().endswith(".zip")
                and "votaci" in source.lower() and "2026-07-20" <= day <= date.today().isoformat()):
            sessions.append((day, source))
    rows = []
    for session in sessions[:3]:
        rows.extend(sesion(session))
    if not rows:
        raise ValueError("Sin votaciones electrónicas verificables")
    return {"items": rows, "source": SOURCE, "latestAt": max(row["date"] for row in rows),
            "checkedAt": datetime.now(timezone.utc).isoformat()}
