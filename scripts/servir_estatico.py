#!/usr/bin/env python3
"""Servidor local que emula Cloudflare Pages para probar dist/ antes de publicar.

- Sirve dist/ en 127.0.0.1 (puerto por argumento, 8791 por defecto).
- Aplica las reglas de dist/_headers (rutas exactas y comodín *).
- Devuelve dist/404.html con estado 404 para rutas inexistentes y para /api/*.

Uso: python scripts/servir_estatico.py [puerto]
"""
import http.server
import mimetypes
import os
import re
import socketserver
import sys
from urllib.parse import unquote, urlsplit

RAIZ = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "dist"))


def cargar_reglas():
    """Lee _headers: devuelve [(regex, [(cabecera, valor), ...])] en orden de aparición."""
    reglas = []
    ruta = os.path.join(RAIZ, "_headers")
    if not os.path.isfile(ruta):
        return reglas
    actual = None
    with open(ruta, encoding="utf-8") as f:
        for linea in f:
            if not linea.strip() or linea.lstrip().startswith("#"):
                continue
            if not linea[0].isspace():
                patron = re.escape(linea.strip()).replace(r"\*", ".*")
                actual = (re.compile("^" + patron + "$"), [])
                reglas.append(actual)
            elif actual is not None and linea.strip().startswith("!"):
                # "! Nombre" quita una cabecera puesta por una regla anterior (como en Cloudflare Pages).
                actual[1].append(("!", linea.strip()[1:].strip()))
            elif actual is not None and ":" in linea:
                nombre, valor = linea.strip().split(":", 1)
                actual[1].append((nombre.strip(), valor.strip()))
    return reglas


def resolver(ruta_url):
    """Devuelve la ruta de archivo en dist/ o None si no existe (o intenta salir de dist/)."""
    if ruta_url.startswith("/api/") or ruta_url == "/api":
        return None
    rel = ruta_url.lstrip("/")
    candidato = os.path.abspath(os.path.join(RAIZ, rel))
    if candidato != RAIZ and not candidato.startswith(RAIZ + os.sep):
        return None
    if os.path.isdir(candidato):
        candidato = os.path.join(candidato, "index.html")
    return candidato if os.path.isfile(candidato) else None


class Manejador(http.server.BaseHTTPRequestHandler):
    reglas = []

    def _responder(self, enviar_cuerpo):
        ruta_url = unquote(urlsplit(self.path).path)
        archivo = resolver(ruta_url)
        estado = 200
        if archivo is None:
            estado = 404
            archivo = os.path.join(RAIZ, "404.html")
        try:
            with open(archivo, "rb") as f:
                cuerpo = f.read()
        except OSError:
            estado, cuerpo, archivo = 404, b"404", "404.txt"
        tipo = mimetypes.guess_type(archivo)[0] or "application/octet-stream"
        if tipo.startswith("text/") or tipo in ("application/javascript", "application/json"):
            tipo += "; charset=utf-8"
        self.send_response(estado)
        self.send_header("Content-Type", tipo)
        self.send_header("Content-Length", str(len(cuerpo)))
        if estado == 200:
            # Se combinan todas las reglas que coinciden, en orden; "!" quita lo anterior.
            finales = []
            for patron, cabeceras in self.reglas:
                if patron.match(ruta_url):
                    for nombre, valor in cabeceras:
                        if nombre == "!":
                            finales = [(n, v) for n, v in finales if n.lower() != valor.lower()]
                        else:
                            finales.append((nombre, valor))
            for nombre, valor in finales:
                self.send_header(nombre, valor)
        else:
            # Las cabeceras globales (/*) también aplican a las respuestas 404.
            for patron, cabeceras in self.reglas:
                if patron.pattern == "^/.*$":
                    for nombre, valor in cabeceras:
                        self.send_header(nombre, valor)
        self.end_headers()
        if enviar_cuerpo:
            self.wfile.write(cuerpo)

    def do_GET(self):
        self._responder(True)

    def do_HEAD(self):
        self._responder(False)

    def log_message(self, formato, *args):
        sys.stderr.write("[%s] %s\n" % (self.log_date_time_string(), formato % args))


def main():
    puerto = int(sys.argv[1]) if len(sys.argv) > 1 else 8791
    Manejador.reglas = cargar_reglas()
    socketserver.ThreadingTCPServer.allow_reuse_address = True
    with socketserver.ThreadingTCPServer(("127.0.0.1", puerto), Manejador) as srv:
        print(f"Sirviendo {RAIZ} en http://127.0.0.1:{puerto}/ (Ctrl+C para detener)", flush=True)
        try:
            srv.serve_forever()
        except KeyboardInterrupt:
            print("Detenido.")


if __name__ == "__main__":
    main()
