"""Refresh local map boundaries in a background thread."""

import json
import logging
import shutil
import tempfile
import time
from datetime import datetime, timezone
from pathlib import Path
from urllib.request import urlopen

from geo_colombia import SOURCES, convert


ROOT = Path(__file__).resolve().parents[1] / "dist" / "geo"
WEEK = 7 * 86400


def refresh(root):
    metadata = root / "fuente.json"
    info = json.loads(metadata.read_text(encoding="utf-8"))
    with tempfile.TemporaryDirectory(dir=root) as directory:
        stage = Path(directory)
        counts = {}
        files = []
        for level, url in SOURCES.items():
            raw = stage / f"{level}.json"
            with urlopen(url, timeout=30) as response:
                raw.write_bytes(response.read(16 * 1024 * 1024))
            target = root / f"{level}.geojson"
            candidate = stage / target.name
            counts[level] = convert(raw, candidate, level)
            if counts[level] < info["registros"][level]:
                raise ValueError("Cartografía incompleta")
            files.append(target)
        departments = json.loads((stage / "departamentos.geojson").read_text(encoding="utf-8"))
        municipalities = json.loads((stage / "municipios.geojson").read_text(encoding="utf-8"))
        if {item["properties"]["codigo"] for item in departments["features"]} != {
            item["properties"]["cod_departamento"] for item in municipalities["features"]
        }:
            raise ValueError("Cobertura territorial inconsistente")
        info.update(registros=counts, archivos=SOURCES, consulta=datetime.now(timezone.utc).isoformat())
        (stage / metadata.name).write_text(json.dumps(info, ensure_ascii=False, indent=2), encoding="utf-8")
        files.append(metadata)
        backups = stage / "backups"
        backups.mkdir()
        for target in files:
            shutil.copy2(target, backups / target.name)
        replaced = []
        try:
            for target in files:
                (stage / target.name).replace(target)
                replaced.append(target)
        except OSError:
            for target in reversed(replaced):
                (backups / target.name).replace(target)
            raise


def actualizar():
    while True:
        try:
            remaining = (ROOT / "fuente.json").stat().st_mtime + WEEK - time.time()
            if remaining <= 0:
                refresh(ROOT)
                remaining = WEEK
            time.sleep(min(remaining, WEEK))
        except Exception:
            logging.exception("No se pudo actualizar la cartografía. Reintento en seis horas.")
            time.sleep(21600)
