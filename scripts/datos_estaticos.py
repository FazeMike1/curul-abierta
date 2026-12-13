#!/usr/bin/env python3
"""Guarda como archivos estáticos lo que en el PC sirve el servidor local (scripts/serve-curul.py).

En el sitio publicado (Cloudflare Pages) no existe /api/curul/*: la actualización nocturna
deja estas copias en dist/ y las vistas las leen cuando el servidor local no responde.

  dist/proyectos-catalogo.json  catálogo de proyectos de la legislatura vigente (Cámara y Senado)
  dist/costos-pte.json          último informe mensual de ejecución presupuestal (PTE)

Uso:  python scripts/datos_estaticos.py [--solo proyectos|costos]

Cada parte es independiente: si una fuente falla, se conserva el archivo anterior de esa parte
y el script termina con código 1 (el workflow lo marca, pero publica lo demás).
"""

import argparse
import datetime as dt
import importlib.util
import json
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DIST = ROOT / "dist"
sys.path.insert(0, str(Path(__file__).resolve().parent))

MINIMO_PROYECTOS = 20  # por cámara: menos que esto indica una respuesta incompleta


def servidor():
    spec = importlib.util.spec_from_file_location("serve_curul", Path(__file__).with_name("serve-curul.py"))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def escribir(path, data):
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    os.replace(tmp, path)


def proyectos():
    srv = servidor()
    legislatura = srv.senate_term()
    camara = srv.chamber_catalogue(legislatura)
    senado, _ = srv.senate_catalogue()
    previo = {}
    try:
        previo = json.loads((DIST / "proyectos-catalogo.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        pass
    for nombre, datos in (("camara", camara), ("senado", senado)):
        n = len(datos.get("items") or [])
        anterior = len((previo.get(nombre) or {}).get("items") or [])
        if n < MINIMO_PROYECTOS:
            raise ValueError(f"{nombre}: solo {n} proyectos")
        # Mismo control que los demás datos: una caída fuerte indica una respuesta truncada,
        # salvo al empezar una legislatura nueva (el 20 de julio el catálogo vuelve a cero).
        if previo.get("legislature") == legislatura and anterior and n < 0.8 * anterior:
            raise ValueError(f"{nombre}: {n} proyectos frente a {anterior} en la versión anterior")
    escribir(DIST / "proyectos-catalogo.json", {
        "generatedAt": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z"),
        "legislature": legislatura,
        "camara": camara,
        "senado": senado,
    })
    return f"Cámara {len(camara['items'])}, Senado {len(senado['items'])} (legislatura {legislatura})"


def costos():
    from curul_pte import load_budget
    data = load_budget()
    if data.get("state") != "live":
        raise ValueError("PTE no devolvió un informe nuevo")
    escribir(DIST / "costos-pte.json", data)
    return f"informe {data['month']:02d}/{data['year']}"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--solo", choices=("proyectos", "costos"))
    args = ap.parse_args()
    partes = {"proyectos": proyectos, "costos": costos}
    fallos = 0
    for nombre, funcion in partes.items():
        if args.solo and nombre != args.solo:
            continue
        try:
            print(f"{nombre}: {funcion()}")
            try:
                from actualizacion import registrar
                registrar(nombre)
            except Exception:
                pass
        except Exception as error:  # noqa: BLE001 - cada fuente falla por su cuenta
            fallos += 1
            print(f"ERROR {nombre}: {type(error).__name__}: {error}; se conserva el archivo anterior", file=sys.stderr)
    return 1 if fallos else 0


if __name__ == "__main__":
    sys.exit(main())
