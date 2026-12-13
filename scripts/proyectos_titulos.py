#!/usr/bin/env python3
"""Resuelve los votos "Proyecto de Ley número N de AAAA Senado/Cámara" a su título oficial.

Reúne los títulos distintos de votos (dist/coverage.js y dist/data.js, ejecutados en
node vm), extrae (número, año, cámara) y los busca en los catálogos oficiales que ya usa
scripts/serve-curul.py (Cámara: camara.gov.co; Senado: leyes.senado.gov.co), importando
sus funciones: chamber_catalogue() y senate_catalogue(). Verificación TLS normal.
Si una fuente falla (certificado, red), se omite y se informa; nunca se desactiva TLS.
No consulta funcionpublica.gov.co.

Uso:
  python scripts/proyectos_titulos.py --dry-run     solo lista los números extraídos (sin red)
  python scripts/proyectos_titulos.py               consulta catálogos y escribe dist/proyectos-titulos.json
Salida: {generatedAt, sources, items: {"290/2026/senado": {title, url}}}
Las legislaturas (que empiezan el 20 de julio) se derivan de la fecha, desde 2022-2023 hasta la actual.
No escribe (y sale con código 1) si falla por completo la fuente de una cámara, si se resuelve menos
del 90 % de los números pedidos o si resuelve menos del 90 % de los que ya tenía el archivo anterior.
Al escribir, registra la fecha en dist/actualizacion.json (clave "titulos").
La clasificación por sector sigue haciéndose en el cliente (sectores.js).
"""
import argparse
import datetime as dt
import importlib.util
import json
import re
import subprocess
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from actualizacion import registrar as registrar_actualizacion  # noqa: E402

RAIZ = Path(__file__).resolve().parent.parent
DIST = RAIZ / "dist"
SALIDA = DIST / "proyectos-titulos.json"
PRIMERA_LEGISLATURA = 2022
MINIMO_RESUELTOS = 0.90  # fracción mínima de números pedidos (y de los ya publicados) que debe resolverse
TOLERANCIA_ABSOLUTA = 4  # con pocos números, se toleran hasta 4 sin resolver aunque baje del 90 %


def _insuficiente(obtenidos, esperados):
    return obtenidos < min(MINIMO_RESUELTOS * esperados, esperados - TOLERANCIA_ABSOLUTA)


def legislaturas(hoy=None):
    """Legislaturas "AAAA-AAAA+1" desde 2022-2023 hasta la vigente (empiezan el 20 de julio)."""
    hoy = hoy or dt.datetime.now(dt.timezone(dt.timedelta(hours=-5))).date()
    actual = hoy.year if (hoy.month, hoy.day) >= (7, 20) else hoy.year - 1
    return [f"{a}-{a + 1}" for a in range(PRIMERA_LEGISLATURA, actual + 1)]


LEGISLATURAS = legislaturas()
NUM = re.compile(r"(\d{1,4})\s*(?:/|de)\s*(20\d{2})\s*(senado|c[aá]mara)", re.I)

JS_EXTRAER = r"""
const vm = require('vm'), fs = require('fs');
const w = {}; const ctx = { window: w, console: { log() {}, warn() {}, error() {} } };
vm.createContext(ctx);
const titulos = new Set();
for (const f of process.argv.slice(2)) {
  try { vm.runInContext(fs.readFileSync(f, 'utf8'), ctx, { timeout: 20000 }); } catch (e) {}
}
const vistos = new Set();
(function recorre(o, d) {
  if (!o || typeof o !== 'object' || vistos.has(o) || d > 8) return;
  vistos.add(o);
  if (typeof o.title === 'string' && typeof o.choice === 'string') titulos.add(o.title);
  for (const k of Object.keys(o)) recorre(o[k], d + 1);
})(w, 0);
process.stdout.write(JSON.stringify([...titulos]));
"""


def titulos_de_votos():
    with tempfile.NamedTemporaryFile("w", suffix=".js", delete=False, encoding="utf-8") as f:
        f.write(JS_EXTRAER)
        script = f.name
    try:
        salida = subprocess.run(["node", script, str(DIST / "coverage.js"), str(DIST / "data.js")],
                                capture_output=True, text=True, encoding="utf-8", check=True).stdout
    finally:
        Path(script).unlink(missing_ok=True)
    return json.loads(salida)


def clave(numero, anio, camara):
    c = "camara" if camara.lower().startswith("c") else "senado"
    return f"{int(numero)}/{anio}/{c}"


def numeros_de(titulo):
    return {clave(*m.groups()) for m in NUM.finditer(titulo)}


def cargar_servidor():
    spec = importlib.util.spec_from_file_location("serve_curul", Path(__file__).with_name("serve-curul.py"))
    modulo = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(modulo)
    return modulo


def indexar(items, propia, otra, indice, url_base=None):
    """Registra cada proyecto por su número en su cámara y, si lo trae, en la otra."""
    for it in items:
        titulo = (it.get("title") or "").strip()
        url = it.get("url") or url_base
        if not titulo or not isinstance(url, str) or not url.startswith("https://"):
            continue
        for campo, camara in (("number", propia), ("otherNumber", otra)):
            m = re.search(r"(\d{1,4})\s*(?:/|de)\s*(20\d{2})", it.get(campo) or "")
            if m:
                indice.setdefault(clave(m[1], m[2], camara), {"title": titulo, "url": url})


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--dry-run", action="store_true", help="solo lista los números extraídos; sin red")
    args = ap.parse_args()
    for flujo in (sys.stdout, sys.stderr):
        if hasattr(flujo, "reconfigure"):
            flujo.reconfigure(encoding="utf-8")
    titulos = titulos_de_votos()
    pedidos = set()
    for t in titulos:
        pedidos |= numeros_de(t)
    sin_numero = [t for t in titulos if not numeros_de(t)]
    print(f"{len(titulos)} títulos distintos; {len(pedidos)} números de proyecto; {len(sin_numero)} sin número (temáticos).")
    if args.dry_run:
        for k in sorted(pedidos):
            print(" ", k)
        return 0

    srv = cargar_servidor()
    indice, fuentes, fallos = {}, [], []
    ok_por_camara = {"camara": 0, "senado": 0}
    for leg in LEGISLATURAS:
        try:
            cat = srv.chamber_catalogue(leg)
            indexar(cat["items"], "camara", "senado", indice)
            fuentes.append(f"{srv.CAMARA}/proyectos-de-ley/ ({leg})")
            ok_por_camara["camara"] += 1
        except Exception as e:  # TLS, red o legislatura no publicada: se omite y se informa
            fallos.append(f"camara {leg}: {type(e).__name__}: {e}")
        try:
            srv.senate_term = lambda leg=leg: leg
            cat = srv.senate_catalogue()
            cat = cat[0] if isinstance(cat, tuple) else cat
            indexar(cat["items"], "senado", "camara", indice)
            fuentes.append(f"{srv.SENADO}/ ({leg})")
            ok_por_camara["senado"] += 1
        except Exception as e:
            fallos.append(f"senado {leg}: {type(e).__name__}: {e}")

    items = {k: indice[k] for k in sorted(pedidos) if k in indice}
    # Un título "N Senado - M Cámara" queda resuelto si al menos uno de sus números se halló.
    resueltos = sum(1 for t in titulos if numeros_de(t) and any(k in items for k in numeros_de(t)))
    con_numero = sum(1 for t in titulos if numeros_de(t))
    for f in fallos:
        print("FUENTE OMITIDA:", f, file=sys.stderr)
    errores = []
    for camara, ok in ok_por_camara.items():
        if not ok:
            errores.append(f"falló por completo la fuente de {camara} (ninguna legislatura respondió)")
    if not items:
        errores.append("no se resolvió ningún proyecto")
    elif _insuficiente(len(items), len(pedidos)):
        errores.append(f"solo se resolvieron {len(items)} de {len(pedidos)} números pedidos (mínimo {MINIMO_RESUELTOS:.0%})")
    try:
        previos = len(json.loads(SALIDA.read_text(encoding="utf-8")).get("items", {}))
    except (OSError, ValueError, AttributeError):
        previos = 0
    if previos and _insuficiente(len(items), previos):
        errores.append(f"el archivo anterior tenía {previos} claves y ahora hay {len(items)} (mínimo {MINIMO_RESUELTOS:.0%})")
    if errores:
        # No se sobrescribe una salida previa buena con un resultado parcial.
        for e in errores:
            print("ERROR:", e, file=sys.stderr)
        print("La salida existente no se modifica.", file=sys.stderr)
        return 1
    generado = dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")
    SALIDA.write_text(json.dumps({
        "generatedAt": generado,
        "sources": fuentes, "items": items}, ensure_ascii=False, indent=1), encoding="utf-8")
    registrar_actualizacion("titulos", generado)
    print(f"Títulos con número resueltos: {resueltos}/{con_numero}; claves resueltas: {len(items)}/{len(pedidos)}.")
    for k in sorted(pedidos - set(items)):
        print("sin resolver:", k)
    return 0


if __name__ == "__main__":
    sys.exit(main())
