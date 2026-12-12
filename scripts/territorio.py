"""Regional public investment and contracts published on Datos Abiertos Colombia."""

import datetime as dt
import json
import math
import threading
import time
from functools import lru_cache
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import Request, urlopen


GEO = Path(__file__).resolve().parent.parent / "dist" / "geo"
PORTAL = "https://www.datos.gov.co"
DNP = "u3qu-swda"
SECOP = "jbjy-vk9h"
COLOMBIA = dt.timezone(dt.timedelta(hours=-5))
PAGE_SIZE = 15
_dates = {}
_metadata_lock = threading.Lock()


@lru_cache(maxsize=1)
def _catalogue(stamps):
    result = {}
    for path, _ in stamps:
        with path.open(encoding="utf-8-sig") as source:
            for feature in json.load(source)["features"]:
                props = feature["properties"]
                result[props["codigo"]] = props["nombre"]
    return result


def names():
    paths = (GEO / "departamentos.geojson", GEO / "municipios.geojson")
    return _catalogue(tuple((path, path.stat().st_mtime_ns) for path in paths))


def _read(url, timeout=22):
    request = Request(url, headers={"User-Agent": "CurulAbierta/1.0", "Accept": "application/json"})
    with urlopen(request, timeout=timeout) as response:
        return json.loads(response.read(3_000_000))


def _updated(dataset):
    with _metadata_lock:
        previous = _dates.get(dataset)
        if previous and time.monotonic() - previous[0] < 1800:
            return previous[1]
        try:
            timestamp = _read(f"{PORTAL}/api/views/{dataset}.json", 5)["rowsUpdatedAt"]
            day = dt.datetime.fromtimestamp(timestamp, COLOMBIA).date().isoformat()
        except (OSError, ValueError, KeyError, TypeError):
            return None
        _dates[dataset] = (time.monotonic(), day)
        return day


def _query(dataset, statement):
    url = f"{PORTAL}/resource/{dataset}.json?" + urlencode({"$query": statement})
    rows = _read(url)
    if not isinstance(rows, list):
        raise ValueError("Respuesta oficial inesperada")
    return rows


def _money(value):
    if value is None:
        return None
    amount = float(value)
    return amount if math.isfinite(amount) else None


def _sum(records, key):
    amounts = [record[key] for record in records if record[key] is not None]
    return math.fsum(amounts) if amounts else None


def _investment(code, year):
    field = "codigodepartamento" if len(code) == 2 else "codigomunicipio"
    rows = _query(DNP, (
        "select vigencia,sectorproyecto,sum(valorvigente::number) as budget,"
        "sum(valorpagado::number) as paid "
        f"where {field}='{code}' and vigencia in ('{year}','{year-1}','{year-2}') "
        "group by vigencia,sectorproyecto order by vigencia desc, paid desc limit 1000"
    ))
    period = rows[0]["vigencia"] if rows else None
    records = [
        {"titulo": row.get("sectorproyecto") or "Sin sector publicado",
         "valor": _money(row.get("budget")), "pagado": _money(row.get("paid"))}
        for row in rows if row["vigencia"] == period
    ]
    scope = (f"DNP · Vigencia {period}. Presupuesto vigente y pagos regionalizados por sector."
             if period else f"DNP · Sin registros regionalizados de {year-2} a {year}.")
    if len(code) == 2:
        scope += " Incluye las partidas departamentales sin municipio específico."
    return {"registros": records, "total": len(records), "vigencia": period,
            "presupuesto": _sum(records, "valor"), "pagado": _sum(records, "pagado"),
            "alcance": scope}


def _place(name):
    return " ".join(part if part in ("de", "del", "y", "la", "las", "los", "el") and index
                    else part.title() for index, part in enumerate(name.lower().split()))


def _location(code):
    catalogue = names()
    special = {"11": "Distrito Capital de Bogotá", "11001": "Bogotá",
               "88": "San Andrés, Providencia y Santa Catalina", "13001": "Cartagena",
               "76001": "Cali", "05001": "Medellín"}
    clauses = []
    for field, key in (("departamento", code[:2]), ("ciudad", code)):
        value = special.get(key, _place(catalogue[key])).replace("'", "''")
        clauses.append(f"{field}='{value}'")
        if len(code) == 2:
            break
    return " and ".join(clauses)


def _contracts(kind, code, year, page):
    works = kind == "obras"
    first_year = year - 2 if works else year
    condition = _location(code)
    if works:
        condition += " and tipo_de_contrato='Obra'"
    rows = _query(SECOP, (
        "select id_contrato,referencia_del_contrato,fecha_de_firma,nombre_entidad,"
        "objeto_del_contrato,descripcion_del_proceso,proveedor_adjudicado,valor_del_contrato,"
        "valor_pagado,estado_contrato,urlproceso,fecha_de_fin_del_contrato "
        f"where {condition} and fecha_de_firma >= '{first_year}-01-01' "
        f"and fecha_de_firma < '{year+1}-01-01' order by fecha_de_firma desc,id_contrato "
        f"limit {PAGE_SIZE+1} offset {(page-1)*PAGE_SIZE}"
    ))
    records = []
    for row in rows[:PAGE_SIZE]:
        link = row.get("urlproceso")
        records.append({
            "titulo": row.get("objeto_del_contrato") or row.get("descripcion_del_proceso") or row["id_contrato"],
            "entidad": row.get("nombre_entidad"), "referencia": row.get("referencia_del_contrato"),
            "proveedor": row.get("proveedor_adjudicado"), "valor": _money(row.get("valor_del_contrato")),
            "pagado": _money(row.get("valor_pagado")), "estado": row.get("estado_contrato"),
            "fecha": row["fecha_de_firma"][:10], "fin": row.get("fecha_de_fin_del_contrato", "")[:10],
            "url": link.get("url") if isinstance(link, dict) else link
        })
    period = f"Obras firmadas entre {first_year} y {year}" if works else f"Contratos firmados en {year}"
    scope = f"SECOP II · {period}, por sede de la entidad contratante. La ejecución puede corresponder a otro lugar."
    if works:
        scope += " Los pagos reflejan ejecución financiera."
    return {"registros": records, "total": len(records), "hasMore": len(rows) > PAGE_SIZE,
            "page": page, "alcance": scope}


def load_territory(kind, code, page):
    if kind == "avance":
        from avance_territorial import avance_territorial
        return avance_territorial(code)
    year = dt.datetime.now(COLOMBIA).year
    if kind == "inversion":
        dataset = DNP
        data = _investment(code, year)
    else:
        dataset = SECOP
        data = _contracts(kind, code, year, page)
    return {"codigo": code, "tipo": kind, "fuente": f"{PORTAL}/d/{dataset}",
            "fuenteFecha": _updated(dataset), **data}
