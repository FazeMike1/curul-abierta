"""Download a verifiable snapshot of congressional SECOP II contracts.

Run from the repository with ``python scripts/build-contracts.py``. The output
is replaced only after all contract and modification batches pass validation
and a sanity comparison against the previous file (see ``sanity_problems``).

Year window: the snapshot ends in the current year (Colombia time). During
January-March it also keeps the previous year, because the new year has few
contracts; from April only the current year is published. The browser module
(contracts-fuentes.js) queries from ``year`` (start) to the clock year, so both
sides agree. Use ``--year`` / ``--year-end`` to override.
"""

import argparse
import json
import math
import os
import re
import sys
import tempfile
import time
import unicodedata
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import urlparse

import requests

sys.path.insert(0, str(Path(__file__).resolve().parent))
from actualizacion import registrar as registrar_actualizacion  # noqa: E402


FIRST_YEAR = 2026
YEAR = FIRST_YEAR  # inicio del rango; se fija en configure_years()
YEAR_END = FIRST_YEAR  # fin del rango (inclusive)
CONTRACTS_DATASET = "jbjy-vk9h"
MODIFICATIONS_DATASET = "u8cx-r425"
ADDITIONS_DATASET = "cb9c-h8sn"
API = "https://www.datos.gov.co/resource/{dataset}.json"
METADATA = "https://www.datos.gov.co/api/views/{dataset}.json"
CONTRACTS_SOURCE = "https://www.datos.gov.co/d/jbjy-vk9h"
MODIFICATIONS_SOURCE = "https://www.datos.gov.co/d/u8cx-r425"
ADDITIONS_SOURCE = "https://www.datos.gov.co/d/cb9c-h8sn"
OUTPUT = Path(__file__).resolve().parents[1] / "dist" / "contracts-data.json"
CHAMBERS = {"senado": 899999103, "camara": 899999098}
COMPANIES = {"senado": 701428641, "camara": 701337164}
PAGE_SIZE = 1000
MAX_DROP = 0.20  # caída máxima tolerada frente al archivo anterior
MAX_JUMP = 0.50  # salto máximo tolerado en un día
JUMP_WINDOW_DAYS = 7
JUMP_MIN_PREVIOUS = 500
ID_BATCH_SIZE = 50
REQUIRED_CONTRACT_FIELDS = {
    "id_contrato", "nit_entidad", "fecha_de_firma", "referencia_del_contrato",
    "objeto_del_contrato", "descripcion_del_proceso", "proveedor_adjudicado",
    "valor_del_contrato", "dias_adicionados", "urlproceso", "estado_contrato",
    "fecha_de_fin_del_contrato", "codigo_proveedor",
}
REQUIRED_MODIFICATION_FIELDS = {
    "id_contrato", "identificador_modificacion", "fecha_de_aprobacion",
    "estado_modificacion", "proposito_modificacion", "valor_modificacion",
    "dias_extendidos", "codigo_empresa_creadora", "codigo_empresa_de_version",
    "version_anterior_del_contrato",
}
REQUIRED_ADDITION_FIELDS = {"identificador", "id_contrato", "tipo", "fecharegistro"}


def colombia_today():
    """Fecha de hoy en Colombia (UTC-5 todo el año, sin horario de verano)."""
    return (datetime.now(timezone.utc) + timedelta(hours=-5)).date()


def default_years(today=None):
    """(inicio, fin) del rango: año actual; en ene-mar conserva también el anterior."""
    today = today or colombia_today()
    end = max(today.year, FIRST_YEAR)
    start = end - 1 if today.month <= 3 and end - 1 >= FIRST_YEAR else end
    return start, end


def configure_years(start, end):
    global YEAR, YEAR_END
    if not FIRST_YEAR <= start <= end <= 2100:
        raise ValueError(f"Rango de años inválido: {start}-{end}")
    YEAR, YEAR_END = start, end


def previous_snapshot(path):
    """Resumen del archivo publicado antes de sobrescribir, o None si no es utilizable."""
    try:
        old = json.loads(Path(path).read_text(encoding="utf-8"))
        counts = old["sources"]["contracts"].get("countByChamber") or {}
        if not counts:
            counts = dict(Counter(row.get("chamber") for row in old["contracts"]))
        total = len(old["contracts"])
        start = int(old.get("year") or FIRST_YEAR)
        return {"total": total, "counts": {k: int(v) for k, v in counts.items()}, "start": start,
                "end": int(old.get("yearEnd") or start), "retrievedAt": old.get("retrievedAt")}
    except (OSError, ValueError, KeyError, TypeError, AttributeError):
        return None


def sanity_problems(previous, total, counts, start, end, now=None):
    """Motivos para no sobrescribir: caídas >20 %, saltos >50 % o rango recortado sin datos.

    Se omite la comparación solo cuando el rango nuevo descarta años del anterior
    (p. ej. en abril, cuando deja de publicarse el año previo). Si el rango nuevo
    contiene al anterior (incluida la transición de año), el total no puede caer.
    """
    if not previous:
        return []
    if start > previous["start"]:
        print(f"Rango {previous['start']}-{previous['end']} -> {start}-{end}: se omite la comparación con el archivo anterior.", flush=True)
        return []
    problems = []

    def check(label, old, new):
        if old and new < old * (1 - MAX_DROP):
            problems.append(f"{label}: {old} -> {new} ({(new - old) / old:+.0%}); la caída supera {MAX_DROP:.0%}")

    check("total de contratos", previous["total"], total)
    for chamber, old in previous["counts"].items():
        check(f"contratos de {chamber}", old, counts.get(chamber, 0))
    if (previous["start"], previous["end"]) == (start, end) and previous["total"] >= JUMP_MIN_PREVIOUS:
        try:
            age = (now or datetime.now(timezone.utc)) - datetime.fromisoformat(previous["retrievedAt"].replace("Z", "+00:00"))
            recent = age <= timedelta(days=JUMP_WINDOW_DAYS)
        except (AttributeError, ValueError, TypeError):
            recent = False
        if recent and total > previous["total"] * (1 + MAX_JUMP):
            problems.append(f"total de contratos: {previous['total']} -> {total} ({(total - previous['total']) / previous['total']:+.0%}); "
                            f"el salto supera {MAX_JUMP:.0%} en menos de {JUMP_WINDOW_DAYS} días")
    return problems


def fetch_json(session, url, params=None):
    for attempt in range(5):
        try:
            response = session.get(url, params=params, timeout=(15, 90))
            response.raise_for_status()
            return response.json()
        except (requests.RequestException, ValueError):
            if attempt == 4:
                raise
            time.sleep(1 + 2 ** attempt)


def metadata(session, dataset, required):
    data = fetch_json(session, METADATA.format(dataset=dataset))
    fields = {column.get("fieldName") for column in data.get("columns", [])}
    missing = sorted(required - fields)
    if missing:
        raise ValueError(f"{dataset}: columnas requeridas ausentes: {missing}")
    if not data.get("rowsUpdatedAt"):
        raise ValueError(f"{dataset}: falta la fecha de actualización de los registros")
    return data


def query(session, dataset, where, select, *, offset=0, limit=PAGE_SIZE):
    params = {
        "$where": where,
        "$select": select,
        "$order": ":id ASC",
        "$limit": limit,
        "$offset": offset,
    }
    result = fetch_json(session, API.format(dataset=dataset), params)
    if not isinstance(result, list):
        raise ValueError(f"{dataset}: respuesta inesperada")
    return result


def count_rows(session, dataset, where):
    result = fetch_json(session, API.format(dataset=dataset), {
        "$select": "count(*) AS total", "$where": where,
    })
    return int(result[0]["total"])


def fetch_all(session, dataset, where, fields):
    expected = count_rows(session, dataset, where)
    rows = []
    select = ", ".join(sorted(fields)) + ", :id AS source_row_id"
    while len(rows) < expected:
        batch = query(session, dataset, where, select, offset=len(rows))
        if not batch:
            raise ValueError(f"{dataset}: descarga incompleta ({len(rows)}/{expected})")
        rows.extend(batch)
    if len(rows) != expected or count_rows(session, dataset, where) != expected:
        raise ValueError(f"{dataset}: cambiaron los registros durante la descarga")
    row_ids = [row.get("source_row_id") for row in rows]
    if None in row_ids or len(set(row_ids)) != len(row_ids):
        raise ValueError(f"{dataset}: filas duplicadas o sin identificador")
    return rows


def number(value):
    if value is None or value == "":
        return None
    result = float(value)
    if not math.isfinite(result):
        raise ValueError("Importe o duración inválidos")
    return int(result) if result.is_integer() else result


def date_only(value):
    return value[:10] if isinstance(value, str) and value else None


def secop_url(value):
    if isinstance(value, dict):
        value = value.get("url")
    if not isinstance(value, str):
        return None
    parsed = urlparse(value)
    if (parsed.scheme != "https" or parsed.hostname != "community.secop.gov.co"
            or parsed.username is not None or parsed.password is not None):
        return None
    return value


def contract_row(row, chamber):
    contract_id = row.get("id_contrato")
    if not contract_id:
        raise ValueError(f"Contrato sin identificador en {chamber}")
    signed_on = date_only(row.get("fecha_de_firma"))
    if not signed_on or not YEAR <= int(signed_on[:4]) <= YEAR_END:
        raise ValueError(f"Fecha de firma inesperada en {contract_id}")
    return {
        "id": contract_id,
        "chamber": chamber,
        "reference": row.get("referencia_del_contrato") or None,
        "object": row.get("objeto_del_contrato") or row.get("descripcion_del_proceso") or None,
        "supplier": row.get("proveedor_adjudicado") or None,
        "supplierId": str(row["codigo_proveedor"]) if str(row.get("codigo_proveedor", "")).isdigit() and int(row["codigo_proveedor"]) > 0 else None,
        "value": number(row.get("valor_del_contrato")),
        "signedOn": signed_on,
        "endOn": date_only(row.get("fecha_de_fin_del_contrato")),
        "url": secop_url(row.get("urlproceso")),
        "status": row.get("estado_contrato") or None,
        "addedDays": number(row.get("dias_adicionados")),
        "additions": [],
        "extensions": [],
        "modificationsStatus": "complete",
    }


def soql_string(value):
    return "'" + value.replace("'", "''") + "'"


def update_time(data):
    timestamp = data.get("rowsUpdatedAt")
    if not timestamp:
        return None
    return datetime.fromtimestamp(timestamp, timezone.utc).isoformat().replace("+00:00", "Z")


def write_atomically(path, result):
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = None
    try:
        with tempfile.NamedTemporaryFile("w", encoding="utf-8", dir=path.parent,
                                         prefix="contracts-", suffix=".tmp",
                                         delete=False) as handle:
            temporary = handle.name
            json.dump(result, handle, ensure_ascii=False, separators=(",", ":"))
            handle.write("\n")
        os.replace(temporary, path)
    finally:
        if temporary and os.path.exists(temporary):
            os.unlink(temporary)


def mentions_addition(purpose):
    """Conservatively detect an addition mentioned in a published purpose."""
    if not isinstance(purpose, str):
        return False
    text = unicodedata.normalize("NFKD", purpose).encode("ascii", "ignore").decode("ascii").lower()
    for match in re.finditer(r"\badicion(?:es|ar|ado|ada)?\b", text):
        preceding = text[max(0, match.start() - 30):match.start()]
        if not re.search(r"\b(?:sin|no|ninguna|ningun)\s+(?:\w+\s+){0,3}$", preceding):
            return True
    return False


def fetch_modifications(session, contracts):
    by_id = {contract["id"]: contract for contract in contracts}
    total_matches = 0
    total_published_additions = 0
    published = {}
    seen = set()
    for chamber, company in COMPANIES.items():
        where = (f"(codigo_empresa_creadora = '{company}' OR codigo_empresa_de_version = '{company}') "
                 f"AND fecha_de_aprobacion >= '{YEAR}-01-01T00:00:00' "
                 "AND estado_modificacion = 'Publicado'")
        rows = fetch_all(session, MODIFICATIONS_DATASET, where, REQUIRED_MODIFICATION_FIELDS)
        for row in rows:
            row_id = row["source_row_id"]
            if row_id in seen:
                continue
            seen.add(row_id)
            contract = by_id.get(row.get("id_contrato"))
            if contract is None:
                continue
            total_matches += 1
            modification_id = row.get("identificador_modificacion")
            if modification_id:
                key = (str(modification_id), contract["id"])
                if key in published:
                    raise ValueError("Identificador de modificación repetido para un contrato")
                published[key] = row
            if not mentions_addition(row.get("proposito_modificacion")):
                continue
            contract["additions"].append({
                "id": str(modification_id) if modification_id else None,
                "date": date_only(row.get("fecha_de_aprobacion")),
                "amount": None,
                "type": "mencion_en_proposito",
                "basis": "purpose",
            })
            total_published_additions += 1
        print(f"Modificaciones publicadas consultadas para {chamber}: {len(rows)}", flush=True)
    return total_matches, total_published_additions, published


def fetch_typed_additions(contracts, published):
    """Join explicit addition types to published changes by both SECOP IDs."""
    by_id = {contract["id"]: contract for contract in contracts}
    modification_ids = sorted({key[0] for key in published})
    groups = [modification_ids[i:i + ID_BATCH_SIZE]
              for i in range(0, len(modification_ids), ID_BATCH_SIZE)]

    def fetch_group(group):
        session = requests.Session()
        session.headers.update({"User-Agent": "CurulAbierta/1.0 (consulta de datos publicos)"})
        where = "identificador in (" + ",".join(map(soql_string, group)) + ")"
        where += " AND tipo in ('Adicion en el valor','Extension')"
        try:
            return fetch_all(session, ADDITIONS_DATASET, where, REQUIRED_ADDITION_FIELDS)
        finally:
            session.close()

    confirmed = set()
    extended = set()
    with ThreadPoolExecutor(max_workers=3) as executor:
        for index, rows in enumerate(executor.map(fetch_group, groups), 1):
            for row in rows:
                key = (str(row.get("identificador")), row.get("id_contrato"))
                change = published.get(key)
                if change is None:
                    continue
                contract = by_id[key[1]]
                if row["tipo"] == "Extension":
                    if key not in extended:
                        contract["extensions"].append({
                            "id": key[0], "date": date_only(change["fecha_de_aprobacion"]), "basis": "type",
                        })
                        extended.add(key)
                    continue
                confirmed.add(key)
                existing = next((entry for entry in contract["additions"]
                                 if entry.get("id") == key[0]), None)
                if existing is None:
                    contract["additions"].append({
                        "id": key[0], "date": date_only(change.get("fecha_de_aprobacion")),
                        "amount": None, "type": "adicion_en_valor", "basis": "type",
                    })
                else:
                    existing["type"] = "adicion_en_valor"
                    existing["basis"] = "type"
            print(f"Tipos de adición: {index}/{len(groups)} lotes", flush=True)
    return len(confirmed)


def explicit_increase(purpose, total):
    """Accept only an explicit delta followed by a matching new total."""
    text = unicodedata.normalize("NFKD", purpose or "").encode("ascii", "ignore").decode().lower()
    text = " ".join(text.split())
    amounts = re.findall(r"\$\s*(\d{1,3}(?:\.\d{3})+)(?![\d.]|,\d)", text)
    if len(amounts) != 2 or not re.search(r"\badicionar la suma de [a-z /()]{1,180}\$", text):
        return None
    if not re.search(r"\belevando el valor total del contrato [a-z /()]{1,220}\$", text):
        return None
    delta, final = (int(value.replace(".", "")) for value in amounts)
    if final == total and 0 < delta < final and not re.search(r"\b(?:no|sin) adicionar\b", text):
        return delta
    return None


def enrich_changes(contracts, published):
    by_contract = {}
    for (change_id, contract_id), row in published.items():
        by_contract.setdefault(contract_id, []).append(row)
    for contract in contracts:
        rows = by_contract.get(contract["id"], [])
        versions = Counter(row.get("version_anterior_del_contrato") for row in rows)
        previous = None
        for row in sorted(rows, key=lambda item: item["fecha_de_aprobacion"]):
            change_id = str(row["identificador_modificacion"])
            version = row.get("version_anterior_del_contrato")
            prior_version = previous.get("version_anterior_del_contrato") if previous else None
            adjacent = (previous and version and prior_version and versions[version] == versions[prior_version] == 1
                        and int(version) == int(prior_version) + 1
                        and row["fecha_de_aprobacion"] > previous["fecha_de_aprobacion"])
            event = {"id": change_id, "date": date_only(row["fecha_de_aprobacion"]),
                     "source": API.format(dataset=MODIFICATIONS_DATASET) + "?identificador_modificacion=" + change_id}
            days = number(row.get("dias_extendidos"))
            prior_days = number(previous.get("dias_extendidos")) if adjacent else None
            if not previous and version == "2" and versions[version] == 1:
                prior_days = 0
            if days is not None and prior_days is not None and days > prior_days >= 0:
                if not any(entry["id"] == change_id for entry in contract["extensions"]):
                    contract["extensions"].append({**event, "basis": "days", "days": days - prior_days})
            total = number(row.get("valor_modificacion"))
            before = number(previous.get("valor_modificacion")) if adjacent else None
            previous = row
            if not total or total < 0:
                continue
            explicit = explicit_increase(row.get("proposito_modificacion"), total)
            if before and before > 0:
                if before >= total or (explicit and total - before != explicit):
                    continue
            elif explicit:
                before = total - explicit
            else:
                continue
            existing = next((entry for entry in contract["additions"] if entry["id"] == change_id), None)
            if existing is None:
                existing = {"basis": "version", "type": "incremento_entre_versiones"}
                contract["additions"].append(existing)
            existing.update(event, amount=total - before, previousValue=before, newValue=total,
                            amountBasis="explicit" if explicit else "versions")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--contracts-only", action="store_true",
                        help="Conservar la lista de contratos cuando no se consulten modificaciones")
    parser.add_argument("--mentions-only", action="store_true",
                        help="Consultar propósitos de cambios sin cruzar el conjunto de tipos de adiciones")
    parser.add_argument("--year", type=int, help="Año inicial del rango (por defecto: automático, ver docstring)")
    parser.add_argument("--year-end", type=int, help="Año final del rango (por defecto: el año actual, o --year si se indica)")
    parser.add_argument("--output", type=Path, default=OUTPUT,
                        help="Archivo de salida (por defecto dist/contracts-data.json; útil para pruebas)")
    parser.add_argument("--forzar", action="store_true",
                        help="Escribir aunque los controles de sanidad frente al archivo anterior fallen")
    args = parser.parse_args()
    if args.contracts_only and args.mentions_only:
        parser.error("Use solo una de las opciones de alcance")
    start, end = default_years()
    if args.year is not None:
        start = args.year
        end = max(start, end)
    if args.year_end is not None:
        end = args.year_end
    try:
        configure_years(start, end)
    except ValueError as error:
        parser.error(str(error))
    print(f"Rango de años: {YEAR}-{YEAR_END}", flush=True)
    previous = previous_snapshot(args.output)

    session = requests.Session()
    session.headers.update({"User-Agent": "CurulAbierta/1.0 (consulta de datos publicos)"})
    contract_meta = metadata(session, CONTRACTS_DATASET, REQUIRED_CONTRACT_FIELDS)
    contracts = []
    counts = {}
    where_by_chamber = {}
    for chamber, nit in CHAMBERS.items():
        where = (f"nit_entidad = {nit} AND fecha_de_firma >= '{YEAR}-01-01T00:00:00' "
                 f"AND fecha_de_firma < '{YEAR_END + 1}-01-01T00:00:00'")
        where_by_chamber[chamber] = where
        rows = fetch_all(session, CONTRACTS_DATASET, where, REQUIRED_CONTRACT_FIELDS)
        if not rows:
            raise ValueError(f"No se encontraron contratos de {chamber}; verificar filtros")
        contracts.extend(contract_row(row, chamber) for row in rows)
        counts[chamber] = len(rows)
        print(f"Contratos {chamber}: {len(rows)}", flush=True)

    duplicates = [key for key, count in Counter(row["id"] for row in contracts).items() if count > 1]
    if duplicates:
        raise ValueError(f"Hay {len(duplicates)} identificadores de contrato repetidos")
    problems = sanity_problems(previous, len(contracts), counts, YEAR, YEAR_END)
    if problems:
        detail = "; ".join(problems)
        if not args.forzar:
            raise ValueError("control de sanidad fallido frente al archivo anterior (use --forzar para ignorarlo): " + detail)
        print(f"AVISO (--forzar): {detail}", file=sys.stderr, flush=True)
    modifications_meta = None
    additions_meta = None
    typed_additions = None
    matches = additions = None
    if args.contracts_only:
        for contract in contracts:
            contract["modificationsStatus"] = "unavailable"
    else:
        modifications_meta = metadata(session, MODIFICATIONS_DATASET, REQUIRED_MODIFICATION_FIELDS)
        matches, additions, published = fetch_modifications(session, contracts)
        if not args.mentions_only:
            additions_meta = metadata(session, ADDITIONS_DATASET, REQUIRED_ADDITION_FIELDS)
            typed_additions = fetch_typed_additions(contracts, published)
        enrich_changes(contracts, published)
        additions = sum(len(contract["additions"]) for contract in contracts)
    for chamber, where in where_by_chamber.items():
        if count_rows(session, CONTRACTS_DATASET, where) != counts[chamber]:
            raise ValueError(f"El total de contratos de {chamber} cambió durante la consulta")
    datasets = [(CONTRACTS_DATASET, REQUIRED_CONTRACT_FIELDS, contract_meta)]
    if modifications_meta:
        datasets.append((MODIFICATIONS_DATASET, REQUIRED_MODIFICATION_FIELDS, modifications_meta))
    if additions_meta:
        datasets.append((ADDITIONS_DATASET, REQUIRED_ADDITION_FIELDS, additions_meta))
    for dataset, fields, initial_meta in datasets:
        final_meta = metadata(session, dataset, fields)
        if final_meta["rowsUpdatedAt"] != initial_meta["rowsUpdatedAt"]:
            raise ValueError(f"{dataset}: la fuente cambió durante la descarga; volver a intentar")
    contracts.sort(key=lambda row: (row["signedOn"], row["id"]), reverse=True)
    result = {
        "year": YEAR,
        "yearEnd": YEAR_END,
        "retrievedAt": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        "sources": {
            "contracts": {"url": CONTRACTS_SOURCE, "updatedAt": update_time(contract_meta),
                          "countByChamber": counts},
            "modifications": {"url": MODIFICATIONS_SOURCE,
                              "updatedAt": update_time(modifications_meta) if modifications_meta else None,
                              "status": "complete" if modifications_meta else "unavailable",
                              "coverage": "company" if modifications_meta else "unavailable",
                              "publishedRecords": matches, "identifiedAdditions": additions},
            "additions": {"url": ADDITIONS_SOURCE,
                          "updatedAt": update_time(additions_meta) if additions_meta else None,
                          "status": "complete" if additions_meta else "unavailable",
                          "confirmedRecords": typed_additions},
        },
        "contracts": contracts,
    }
    write_atomically(args.output, result)
    if args.output == OUTPUT:
        registrar_actualizacion("contratos", result["retrievedAt"])
    print(f"Guardados {len(contracts)} contratos en {args.output}", flush=True)


if __name__ == "__main__":
    try:
        main()
    except (ValueError, KeyError, requests.RequestException) as error:
        print(f"No se actualizó el archivo: {error}", file=sys.stderr)
        sys.exit(1)

