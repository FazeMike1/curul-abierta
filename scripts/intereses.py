#!/usr/bin/env python3
"""Valida dist/intereses-data.json (registro curado de declaraciones, Ley 2013 de 2019).

Uso:
  python scripts/intereses.py              valida el registro
  python scripts/intereses.py --plantilla <id-roster>   imprime una entrada de ejemplo

Comprueba: ids de persona en data/roster.json, sectores válidos (extraídos de
dist/sectores.js y contrastados con la lista "sectors" del JSON), URLs https sin
credenciales en dominios .gov.co, fechas ISO reales y tipos permitidos.
No accede a la red. Sale con código 1 si hay errores.
"""
import argparse
import datetime
import json
import re
import sys
from pathlib import Path
from urllib.parse import urlsplit

RAIZ = Path(__file__).resolve().parent.parent
DATOS = RAIZ / "dist" / "intereses-data.json"
SECTORES_JS = RAIZ / "dist" / "sectores.js"
ROSTER = RAIZ / "data" / "roster.json"
TIPOS = {"conflictos", "bienes-renta", "registro-intereses"}
DOMINIOS_PREFERIDOS = ("funcionpublica.gov.co", "camara.gov.co", "senado.gov.co")
CAMPOS = {"type", "url", "publishedAt", "checkedAt", "sectors", "note"}


def sectores_de_js():
    """Extrae los ids de la lista `list` de sectores.js."""
    texto = SECTORES_JS.read_text(encoding="utf-8")
    bloque = re.search(r"const list = \[(.*?)\n  \];", texto, re.S)
    if not bloque:
        raise SystemExit("No se pudo leer la lista de sectores en dist/sectores.js")
    return re.findall(r'\{ id: "([a-z0-9-]+)"', bloque.group(1))


def fecha_valida(valor):
    if not isinstance(valor, str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", valor):
        return False
    try:
        datetime.date.fromisoformat(valor)
        return True
    except ValueError:
        return False


def url_valida(valor):
    """Devuelve None si es válida o el motivo del rechazo."""
    if not isinstance(valor, str):
        return "no es texto"
    partes = urlsplit(valor)
    if partes.scheme != "https":
        return "debe usar https"
    if partes.username or partes.password:
        return "no puede incluir credenciales"
    host = (partes.hostname or "").lower()
    if not host or not (host == "gov.co" or host.endswith(".gov.co")):
        return f"dominio no oficial ({host or 'vacío'}); solo *.gov.co"
    return None


def validar(datos, roster_ids, sectores_js):
    errores, avisos = [], []
    if not isinstance(datos, dict):
        return ["La raíz del JSON debe ser un objeto"], avisos
    if not fecha_valida(datos.get("updatedAt")):
        errores.append("updatedAt debe ser una fecha ISO AAAA-MM-DD válida")
    sectores = datos.get("sectors")
    if not isinstance(sectores, list) or any(not isinstance(s, str) for s in sectores):
        errores.append("sectors debe ser una lista de ids")
        sectores = []
    if set(sectores) != set(sectores_js):
        falta = sorted(set(sectores_js) - set(sectores))
        sobra = sorted(set(sectores) - set(sectores_js))
        errores.append(f"sectors no coincide con dist/sectores.js (faltan: {falta}; sobran: {sobra})")
    personas = datos.get("people")
    if not isinstance(personas, dict):
        return errores + ["people debe ser un objeto"], avisos
    for pid, entrada in personas.items():
        ctx = f"people[{pid}]"
        if pid not in roster_ids:
            errores.append(f"{ctx}: id inexistente en data/roster.json")
        decls = entrada.get("declarations") if isinstance(entrada, dict) else None
        if not isinstance(decls, list) or not decls:
            errores.append(f"{ctx}: declarations debe ser una lista no vacía")
            continue
        for i, d in enumerate(decls):
            c = f"{ctx}.declarations[{i}]"
            if not isinstance(d, dict):
                errores.append(f"{c}: debe ser un objeto")
                continue
            extra = set(d) - CAMPOS
            if extra:
                errores.append(f"{c}: campos desconocidos {sorted(extra)}")
            if d.get("type") not in TIPOS:
                errores.append(f"{c}.type debe ser uno de {sorted(TIPOS)}")
            motivo = url_valida(d.get("url"))
            if motivo:
                errores.append(f"{c}.url inválida: {motivo}")
            elif not any((urlsplit(d["url"]).hostname or "").lower().endswith(x) for x in DOMINIOS_PREFERIDOS):
                avisos.append(f"{c}.url: dominio .gov.co fuera de Función Pública, Cámara y Senado; confirme que es oficial")
            if not fecha_valida(d.get("checkedAt")):
                errores.append(f"{c}.checkedAt obligatoria, fecha ISO AAAA-MM-DD")
            if "publishedAt" in d and not fecha_valida(d["publishedAt"]):
                errores.append(f"{c}.publishedAt debe ser fecha ISO AAAA-MM-DD")
            secs = d.get("sectors")
            if not isinstance(secs, list) or any(not isinstance(s, str) for s in secs):
                errores.append(f"{c}.sectors debe ser una lista de ids")
            else:
                malos = [s for s in secs if s not in sectores_js]
                if malos:
                    errores.append(f"{c}.sectors con ids no válidos: {malos}")
            if not isinstance(d.get("note"), str) or not d["note"].strip():
                errores.append(f"{c}.note obligatoria (texto breve y neutral)")
    return errores, avisos


def plantilla(pid):
    hoy = datetime.date.today().isoformat()
    return {pid: {"declarations": [{
        "type": "conflictos",
        "url": "https://www.funcionpublica.gov.co/...  (enlace exacto de la declaración)",
        "publishedAt": hoy,
        "checkedAt": hoy,
        "sectors": ["salud"],
        "note": "Declara participación o vínculo en el sector indicado (copiar sin interpretar)."}]}}


def main():
    for flujo in (sys.stdout, sys.stderr):
        if hasattr(flujo, "reconfigure"):
            flujo.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--plantilla", metavar="ID", help="imprime una entrada de ejemplo para esa persona")
    args = ap.parse_args()
    roster = json.loads(ROSTER.read_text(encoding="utf-8"))
    ids = {p["id"] for p in roster["people"]}
    if args.plantilla:
        if args.plantilla not in ids:
            print(f"ERROR: '{args.plantilla}' no existe en data/roster.json", file=sys.stderr)
            return 1
        print(json.dumps(plantilla(args.plantilla), ensure_ascii=False, indent=2))
        return 0
    try:
        datos = json.loads(DATOS.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as e:
        print(f"ERROR: no se pudo leer {DATOS}: {e}", file=sys.stderr)
        return 1
    errores, avisos = validar(datos, ids, sectores_de_js())
    for a in avisos:
        print(f"AVISO: {a}")
    for e in errores:
        print(f"ERROR: {e}", file=sys.stderr)
    if errores:
        print(f"{len(errores)} error(es).", file=sys.stderr)
        return 1
    print(f"OK: {len(datos['people'])} persona(s) con declaraciones curadas.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
