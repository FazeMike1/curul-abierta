"""Cruce de localización y seguimiento de proyectos de inversión del DNP."""

import json
import re
import unicodedata
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from urllib.parse import urlencode
from urllib.request import urlopen


PORTAL = "https://www.datos.gov.co"
LOCALIZACION = "xikz-44ja"
SEGUIMIENTO = "7mxf-bp6x"
INTERVENCION = re.compile(
    r"\b(construccion|ampliacion|renovacion|adecuacion|pavimentacion|"
    r"mejoramiento|rehabilitacion|mantenimiento|reposicion|reconstruccion)\b"
)
INFRAESTRUCTURA = re.compile(
    r"\b(vias?|vial(?:es)?|puentes?|pavimentos?|carreteras?|calles?|"
    r"acueductos?|alcantarillado|hospital(?:es)?|escuelas?|colegios?|"
    r"sedes? educativas?|parques?|canchas?|escenarios deportivos|viviendas?|"
    r"placa huella|andenes|polideportivos?|metrocable|tuneles?|tunel|"
    r"infraestructura (?:fisica|de transporte|educativa|deportiva|hospitalaria))\b"
)


def _consultar(url):
    with urlopen(url, timeout=10) as response:
        return json.load(response)


def _corte():
    try:
        metadata = _consultar(f"{PORTAL}/api/views/{SEGUIMIENTO}.json")
        bogota = timezone(timedelta(hours=-5))
        return datetime.fromtimestamp(metadata["rowsUpdatedAt"], bogota).date().isoformat()
    except (OSError, ValueError, TypeError, KeyError):
        return None


def _es_obra(nombre):
    texto = unicodedata.normalize("NFKD", nombre).encode("ascii", "ignore").decode().lower()
    if re.search(r"\b(estudios?|disenos?|consultoria|interventoria|prefactibilidad)\b", texto):
        return False
    return INTERVENCION.search(texto) and INFRAESTRUCTURA.search(texto)


def _porcentaje(valor):
    try:
        numero = float(valor)
    except (ValueError, TypeError):
        return None
    return round(numero, 2) if 0 <= numero <= 100 else None


def _proyectos(codigo):
    campo = "codigomunicipio" if len(codigo) == 5 else "codigodepartamento"
    periodo = datetime.now(timezone(timedelta(hours=-5))).year - 3
    parametros = urlencode({
        "$select": "bpin,nombreproyecto",
        "$where": f"{campo}='{codigo}' and bpin >= '{periodo}'",
        "$order": "bpin desc, codigomunicipio",
        "$limit": 1200,
    })
    localizados = _consultar(f"{PORTAL}/resource/{LOCALIZACION}.json?{parametros}")
    candidatos = set()
    for registro in localizados:
        bpin = registro.get("bpin", "")
        if re.fullmatch(r"[0-9A-Za-z]{6,30}", bpin) and _es_obra(registro.get("nombreproyecto", "")):
            candidatos.add(f"'{bpin}'")
            if len(candidatos) == 60:
                break
    if not candidatos:
        return []

    consulta = urlencode({
        "$select": "bpin,nombreproyecto,horizonte,avancefisico,avancefinanciero",
        "$where": f"bpin in ({','.join(sorted(candidatos))})",
        "$order": "bpin desc",
    })
    registros = _consultar(f"{PORTAL}/resource/{SEGUIMIENTO}.json?{consulta}")
    proyectos = {}
    for registro in registros:
        bpin = registro["bpin"]
        fisico = _porcentaje(registro.get("avancefisico"))
        if fisico is None or bpin in proyectos:
            continue
        proyectos[bpin] = {
            "bpin": bpin,
            "nombre": registro["nombreproyecto"],
            "horizonte": registro.get("horizonte"),
            "fisico": fisico,
            "financiero": _porcentaje(registro.get("avancefinanciero")),
            "url": f"{PORTAL}/resource/{SEGUIMIENTO}.json?bpin={bpin}",
        }
    return sorted(proyectos.values(), key=lambda obra: not 0 < obra["fisico"] < 100)[:10]


def avance_territorial(codigo):
    if not re.fullmatch(r"[0-9]{2}(?:[0-9]{3})?", codigo):
        raise ValueError("Código territorial inválido")
    with ThreadPoolExecutor(max_workers=2) as executor:
        corte = executor.submit(_corte)
        proyectos = _proyectos(codigo)
    return {
        "proyectos": proyectos,
        "fuente": f"{PORTAL}/d/{SEGUIMIENTO}",
        "localizacion": f"{PORTAL}/d/{LOCALIZACION}",
        "corte": corte.result(),
        "nota": (
            "Selección de hasta 10 proyectos recientes del DNP por nombre y localización, "
            "con prioridad a los que reportan avance parcial. El avance corresponde "
            "al proyecto completo, no a un tramo municipal ni a un contrato de SECOP. "
            "La fecha indica la actualización del conjunto de seguimiento."
        ),
    }
