#!/usr/bin/env python3
"""Chequeo previo a la publicación de dist/ en Cloudflare Pages. Sale con código 1 si algo falla.

Uso: python scripts/verificar_publicacion.py
"""
import base64
import hashlib
import json
import os
import re
import sys

RAIZ = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "dist"))
EXT_PROHIBIDAS = {".pdf", ".parquet", ".sqlite", ".sqlite3", ".db", ".py", ".part", ".log"}
MAX_BYTES = 25 * 1024 * 1024
MAX_ARCHIVOS = 20000
CLAVES_CEDULA = {"cedula", "cédula", "cc", "documento", "numerodocumento", "numero_documento", "identificacion", "identificación"}

resultados = []  # (nombre, ok, [detalles])


def registrar(nombre, problemas, extra=None):
    resultados.append((nombre, not problemas, problemas + (extra or [])))


def leer(ruta):
    with open(ruta, encoding="utf-8", errors="replace", newline="") as f:
        return f.read()


def chequeo_archivos():
    problemas, total = [], 0
    for base, carpetas, archivos in os.walk(RAIZ):
        for c in list(carpetas):
            if c.lower() == "raw":
                problemas.append("carpeta prohibida: " + os.path.relpath(os.path.join(base, c), RAIZ))
        for a in archivos:
            total += 1
            ruta = os.path.join(base, a)
            rel = os.path.relpath(ruta, RAIZ)
            if os.path.splitext(a)[1].lower() in EXT_PROHIBIDAS:
                problemas.append("extensión prohibida: " + rel)
            if os.path.getsize(ruta) > MAX_BYTES:
                problemas.append("supera 25 MiB: " + rel)
    if total >= MAX_ARCHIVOS:
        problemas.append(f"demasiados archivos: {total} (límite {MAX_ARCHIVOS})")
    registrar(f"Archivos publicables ({total} archivos)", problemas)


def recorrer(obj):
    """Genera todos los diccionarios anidados."""
    if isinstance(obj, dict):
        yield obj
        for v in obj.values():
            yield from recorrer(v)
    elif isinstance(obj, list):
        for v in obj:
            yield from recorrer(v)


def chequeo_privacidad():
    problemas = []
    ruta = os.path.join(RAIZ, "campanas-data.json")
    if os.path.isfile(ruta):
        datos = json.loads(leer(ruta))
        for d in recorrer(datos):
            if "docType" in d and d.get("docType") != "NIT":
                digitos = len(re.findall(r"\d", str(d.get("doc", ""))))
                if digitos > 3:
                    problemas.append(f"donante {d.get('name', '?')!r}: doc con {digitos} dígitos")
            if re.search(r"\d{6,}", str(d.get("receipt", ""))):
                problemas.append(f"receipt con 6+ dígitos: {d.get('receipt')!r}")
    else:
        problemas.append("falta dist/campanas-data.json")
    carpeta = os.path.join(RAIZ, "votos")
    for base, _, archivos in os.walk(carpeta):
        for a in archivos:
            if not a.endswith(".json"):
                continue
            rel = os.path.relpath(os.path.join(base, a), RAIZ)
            try:
                datos = json.loads(leer(os.path.join(base, a)))
            except ValueError:
                problemas.append("JSON inválido: " + rel)
                continue
            for d in recorrer(datos):
                if any(str(k).lower() in CLAVES_CEDULA for k in d):
                    problemas.append("campo de cédula en " + rel)
                    break
    registrar("Privacidad (donantes, recibos, votos)", problemas[:20], [f"... y {len(problemas) - 20} más"] if len(problemas) > 20 else [])


def chequeo_manejadores():
    problemas = []
    patron = re.compile(r"""\son[a-z]+\s*=\s*\\?["']""", re.I)
    for a in sorted(os.listdir(RAIZ)):
        if a.endswith((".html", ".js")):
            for n, linea in enumerate(leer(os.path.join(RAIZ, a)).splitlines(), 1):
                m = patron.search(linea)
                if m:
                    problemas.append(f"{a}:{n}: manejador en línea {m.group(0).strip()}")
    registrar("Sin manejadores en línea (CSP)", problemas)


def hash_script():
    html = leer(os.path.join(RAIZ, "index.html"))
    scripts = re.findall(r"<script>(.*?)</script>", html, re.S)
    if len(scripts) != 1:
        return None, f"se esperaba 1 <script> en línea sin atributos y hay {len(scripts)}"
    return "sha256-" + base64.b64encode(hashlib.sha256(scripts[0].encode("utf-8")).digest()).decode(), None


def chequeo_hash():
    problemas = []
    actual, error = hash_script()
    if error:
        problemas.append(error)
    else:
        ruta = os.path.join(RAIZ, "_headers")
        if not os.path.isfile(ruta):
            problemas.append("falta dist/_headers")
        else:
            en_headers = re.findall(r"'(sha256-[A-Za-z0-9+/=]+)'", leer(ruta))
            if actual not in en_headers:
                problemas.append(f"el hash de _headers ({', '.join(en_headers) or 'ninguno'}) no coincide.")
                problemas.append(f"Valor correcto para pegar: 'sha256-{actual[7:]}'")
    registrar("Hash CSP del <script> en línea", problemas, [] if problemas else [actual])


def chequeo_contacto():
    problemas = []
    html = leer(os.path.join(RAIZ, "index.html"))
    etiquetas = re.findall(r"<[a-zA-Z][^>]*\bdata-contacto\b[^>]*>", html)
    if not etiquetas:
        problemas.append("index.html no tiene ningún elemento con data-contacto (añádelo en la sección #metodologia)")
    else:
        for e in etiquetas:
            m = re.search(r"""\bhref\s*=\s*["']([^"']*)["']""", e)
            if not m or not m.group(1).strip():
                problemas.append("data-contacto sin href: " + e[:100])
            elif "PENDIENTE" in m.group(1).upper():
                problemas.append("el contacto aún dice PENDIENTE: " + m.group(1))
    registrar("Contacto configurado", problemas)


def main():
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    if not os.path.isdir(RAIZ):
        print("No existe " + RAIZ)
        return 1
    # --solo-datos: comprueba lo necesario para guardar datos en el repositorio (archivos,
    # privacidad, CSP) sin exigir el contacto, que solo es requisito para publicar el sitio.
    chequeos = [chequeo_archivos, chequeo_privacidad, chequeo_manejadores, chequeo_hash]
    if "--solo-datos" not in sys.argv[1:]:
        chequeos.append(chequeo_contacto)
    for f in chequeos:
        f()
    print("Verificación previa a la publicación\n" + "=" * 40)
    fallos = 0
    for nombre, ok, detalles in resultados:
        print(("[OK]    " if ok else "[FALLA] ") + nombre)
        fallos += 0 if ok else 1
        for d in detalles:
            print("          " + d)
    print("=" * 40)
    ok_msg = "Datos en orden (sin revisar el contacto)." if "--solo-datos" in sys.argv[1:] else "Todo en orden: puedes publicar."
    print(ok_msg if not fallos else f"{fallos} comprobación(es) fallida(s): corrige antes de publicar.")
    return 1 if fallos else 0


if __name__ == "__main__":
    sys.exit(main())
