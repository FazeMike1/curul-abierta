"""Persistent, locally observed versions of public records."""
import datetime as dt
import json
import sqlite3
from pathlib import Path

DATABASE = Path(__file__).resolve().parent.parent / "data" / "historial.sqlite3"
KINDS = {"presupuesto", "contrato", "obra"}


def connect(database=None):
    path = Path(database or DATABASE)
    path.parent.mkdir(parents=True, exist_ok=True)
    connection = sqlite3.connect(path, timeout=30)
    connection.execute("PRAGMA busy_timeout=30000")
    connection.execute("""CREATE TABLE IF NOT EXISTS versions (
        seq INTEGER PRIMARY KEY, tipo TEXT NOT NULL, entidad TEXT NOT NULL,
        titulo TEXT NOT NULL, datos TEXT NOT NULL, anterior TEXT,
        fuente TEXT, fecha_fuente TEXT, observado TEXT NOT NULL)""")
    connection.execute("CREATE INDEX IF NOT EXISTS versions_entity ON versions(tipo, entidad, seq DESC)")
    connection.execute("CREATE TABLE IF NOT EXISTS events (tipo TEXT, entidad TEXT, evento TEXT, titulo TEXT, anterior TEXT, datos TEXT, fuente TEXT, fecha_fuente TEXT, observado TEXT, PRIMARY KEY(tipo, entidad, evento))")
    connection.execute("CREATE TABLE IF NOT EXISTS heads (tipo TEXT, entidad TEXT, captura TEXT NOT NULL, PRIMARY KEY(tipo, entidad))")
    return connection


def capture_time(value):
    if not isinstance(value, str) or not value:
        return None
    try:
        stamp = dt.datetime.fromisoformat(value.replace("Z", "+00:00"))
        if stamp.tzinfo is None:
            return None
        return stamp.astimezone(dt.timezone.utc).isoformat(timespec="microseconds")
    except (ValueError, OverflowError):
        return None


def save(items, database=None):
    if not isinstance(items, list) or len(items) > 10000:
        raise ValueError("Lote inválido")
    observed = dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")
    inserted = 0
    with connect(database) as connection:
        connection.execute("BEGIN IMMEDIATE")
        for item in items:
            if not isinstance(item, dict):
                raise ValueError("Registro inválido")
            kind, entity, data = item.get("tipo"), item.get("id"), item.get("datos")
            if kind not in KINDS or not isinstance(entity, str) or not entity.strip() or len(entity) > 250 or not isinstance(data, dict) or not data:
                raise ValueError("Registro inválido")
            encoded = json.dumps(data, sort_keys=True, ensure_ascii=False, separators=(",", ":"))
            if len(encoded) > 100000:
                raise ValueError("Registro demasiado grande")
            title = str(item.get("titulo") or entity)[:500]
            source = str(item.get("fuente") or "")[:2000]
            if source and not source.startswith(("https://", "http://")):
                source = ""
            source_date = str(item.get("fechaFuente") or "")[:50]
            previous = connection.execute("SELECT datos, fecha_fuente, observado FROM versions WHERE tipo=? AND entidad=? ORDER BY seq DESC LIMIT 1", (kind, entity)).fetchone()
            stamp = capture_time(item.get("observadoEn"))
            if item.get("observadoEn") and not stamp:
                raise ValueError("Fecha de consulta inválida")
            stamp = stamp or capture_time(observed)
            head = connection.execute("SELECT captura FROM heads WHERE tipo=? AND entidad=?", (kind, entity)).fetchone()
            last_capture = head[0] if head else capture_time(previous[2]) if previous else None
            if previous and (item.get("respaldo") is True or (last_capture and stamp <= last_capture) or (source_date and previous[1] and source_date[:10] < previous[1][:10])):
                continue
            connection.execute("INSERT INTO heads(tipo, entidad, captura) VALUES(?,?,?) ON CONFLICT(tipo, entidad) DO UPDATE SET captura=excluded.captura", (kind, entity, stamp))
            if previous and previous[0] == encoded:
                continue
            connection.execute("INSERT INTO versions(tipo,entidad,titulo,datos,anterior,fuente,fecha_fuente,observado) VALUES(?,?,?,?,?,?,?,?)", (kind, entity, title, encoded, previous[0] if previous else None, source, source_date, observed))
            inserted += 1
    return inserted


def save_events(items, database=None):
    if not isinstance(items, list) or len(items) > 10000:
        raise ValueError("Lote inválido")
    observed = dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")
    inserted = 0
    with connect(database) as connection:
        for item in items:
            kind, entity, event = item.get("tipo"), item.get("id"), item.get("evento")
            before, after = item.get("antes"), item.get("despues")
            if kind not in KINDS or not isinstance(entity, str) or not entity or not isinstance(event, str) or not event or not isinstance(before, dict) or not isinstance(after, dict):
                raise ValueError("Evento inválido")
            source = str(item.get("fuente") or "")[:2000]
            if source and not source.startswith(("http://", "https://")):
                source = ""
            row = (kind, entity[:250], event[:250], str(item.get("titulo") or entity)[:500], json.dumps(before, ensure_ascii=False), json.dumps(after, ensure_ascii=False), source, str(item.get("fechaFuente") or "")[:50], observed)
            cursor = connection.execute("INSERT OR IGNORE INTO events VALUES(?,?,?,?,?,?,?,?,?)", row)
            inserted += cursor.rowcount
    return inserted


def query(kind="", entity="", term="", page=1, initial=False, database=None):
    clauses, values = [], []
    if kind in KINDS:
        clauses.append("tipo=?")
        values.append(kind)
    if entity:
        clauses.append("entidad=?")
        values.append(entity[:250])
    if term:
        clauses.append("(titulo LIKE ? ESCAPE '!' OR entidad LIKE ? ESCAPE '!')")
        pattern = "%" + term[:100].replace("!", "!!").replace("%", "!%").replace("_", "!_") + "%"
        values.extend([pattern, pattern])
    if not initial:
        clauses.append("anterior IS NOT NULL")
    where = " WHERE " + " AND ".join(clauses) if clauses else ""
    page = max(1, min(int(page), 100000))
    combined = "(SELECT tipo, entidad, titulo, datos, anterior, fuente, fecha_fuente, observado FROM versions UNION ALL SELECT tipo, entidad, titulo, datos, anterior, fuente, fecha_fuente, observado FROM events)"
    with connect(database) as connection:
        total = connection.execute("SELECT COUNT(*) FROM " + combined + where, values).fetchone()[0]
        rows = connection.execute("SELECT tipo, entidad, titulo, datos, anterior, fuente, fecha_fuente, observado FROM " + combined + where + " ORDER BY COALESCE(NULLIF(fecha_fuente,''), observado) DESC LIMIT 20 OFFSET ?", [*values, (page - 1) * 20]).fetchall()
        totals = dict(connection.execute("SELECT tipo, COUNT(*) FROM " + combined + " WHERE anterior IS NOT NULL GROUP BY tipo").fetchall())
    items = []
    for kind, entity, title, encoded, prior, source, source_date, observed in rows:
        after, before = json.loads(encoded), json.loads(prior) if prior else None
        fields = sorted(key for key in set(after) | set(before or {}) if (before or {}).get(key) != after.get(key))
        items.append({"tipo": kind, "id": entity, "titulo": title, "antes": before, "despues": after, "campos": fields, "fuente": source, "fechaFuente": source_date, "observadoEn": observed})
    return {"items": items, "total": total, "totales": {kind: totals.get(kind, 0) for kind in sorted(KINDS)}, "page": page, "hasMore": page * 20 < total}
