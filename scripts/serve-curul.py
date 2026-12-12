#!/usr/bin/env python3
"""Serve the site and its read-only official legislative catalogues locally."""

import argparse
import datetime as dt
import html
import json
import re
import threading
import time
import unicodedata
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, quote, urlencode, urlsplit
from urllib.request import Request, urlopen


ROOT = Path(__file__).resolve().parent.parent / "dist"
CAMARA = "https://www.camara.gov.co"
SENADO = "https://leyes.senado.gov.co"
PAGE_SIZE = 10
LIFETIME = 30 * 60
_cache = {}
_lock = threading.Lock()
_source_locks = {"camara": threading.Lock(), "senado": threading.Lock(), "costos": threading.Lock()}
_source_locks["asistencia"] = threading.Lock()
_source_locks["votos_camara"] = threading.Lock()
_source_locks.update({("territorio", index): threading.Lock() for index in range(64)})


def now_iso():
    return dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def get_bytes(url, data=None, headers=None, timeout=6):
    request = Request(url, data=data, headers={"User-Agent": "CurulAbierta/1.0", **(headers or {})})
    with urlopen(request, timeout=timeout) as response:
        return response.read(5_000_001)


def get_json(url, data=None, headers=None):
    payload = get_bytes(url, data, headers)
    if len(payload) > 5_000_000:
        raise ValueError("La respuesta oficial excede el tamaño permitido")
    return json.loads(payload.decode("utf-8-sig"))


def cached(key, loader, include_stale=False):
    # Each source serializes its own loads, while the two chambers remain independent.
    with _source_locks[key[0]]:
        with _lock:
            previous = _cache.get(key)
        if previous and time.monotonic() - previous[0] < LIFETIME:
            result = (previous[1], "cached", False)
            return result if include_stale else result[:2]
        try:
            value = loader()
        except Exception:
            if previous:
                result = (previous[1], "cached", True)
                return result if include_stale else result[:2]
            raise
        with _lock:
            if key not in _cache and len(_cache) >= 200:
                del _cache[next(iter(_cache))]
            _cache[key] = (time.monotonic(), value)
        result = (value, "live", False)
        return result if include_stale else result[:2]


def clean(value):
    if value is None:
        return ""
    return " ".join(html.unescape(str(value)).split())


def normalize(value):
    return "".join(c for c in unicodedata.normalize("NFD", clean(value).casefold()) if not unicodedata.combining(c))


def parse_date(value):
    iso_match = re.search(r"\b(\d{4})[/-](\d{1,2})[/-](\d{1,2})\b", value)
    if iso_match:
        try:
            return dt.date(int(iso_match[1]), int(iso_match[2]), int(iso_match[3])).isoformat()
        except ValueError:
            return None
    match = re.search(r"\b(\d{1,2})[/-](\d{1,2})[/-](\d{4})\b", value)
    if not match:
        return None
    try:
        return dt.date(int(match[3]), int(match[2]), int(match[1])).isoformat()
    except ValueError:
        return None


def detail_date(url, marker):
    try:
        document = get_bytes(url, timeout=3).decode("utf-8", "replace")
        text = clean(re.sub(r"<[^>]+>", " ", document))
        match = re.search(marker + r"\s*:?\s*(?:C[aá]mara\s*)?([^\n]{0,100})", text, re.I)
        return parse_date(match.group(1)) if match else None
    except (OSError, ValueError):
        return None


def chamber_form():
    document = get_bytes(CAMARA + "/proyectos-de-ley/").decode("utf-8", "replace")
    match = re.search(r"[\"']?PL_NONCE[\"']?\s*:\s*[\"']([^\"']+)[\"']", document)
    if not match:
        raise ValueError("La Cámara no publicó el identificador de consulta")
    return document, match.group(1)


def chamber_query(nonce, page, query, page_size, legislature_id=""):
    params = {"action": "get_proyectos_ley_page", "_ajax_nonce": nonce, "page": page,
              "per_page": page_size, "term": query, "comision": "", "tipo": "", "estado": "",
              "origen": "", "legislatura": legislature_id, "ley_numero": "", "ley_fecha": "", "comision_adv": ""}
    response = get_json(CAMARA + "/wp-admin/admin-ajax.php", data=urlencode(params).encode("ascii"))
    if not response.get("success") or not isinstance(response.get("data"), dict):
        raise ValueError("Respuesta inesperada de la Cámara")
    data = response["data"]
    if not isinstance(data.get("items"), list):
        raise ValueError("Catálogo de la Cámara incompleto")
    items = []
    for row in data["items"]:
        if not isinstance(row, dict):
            continue
        title = clean(row.get("titulo") or row.get("proyecto"))
        slug = clean(row.get("link_web")).strip("/")
        if not title or not re.fullmatch(r"[\w-]+", slug):
            continue
        authors = []
        for entry in clean(row.get("autores_pack")).split("::"):
            fields = entry.split("||")
            if len(fields) > 1 and fields[1].strip():
                authors.append(fields[1].strip())
        if row.get("otros_autores"):
            authors.append(clean(row["otros_autores"]))
        number = clean(row.get("nro_camara"))
        items.append({"id": number or slug, "title": title, "number": number,
                      "otherNumber": clean(row.get("nro_senado")), "state": clean(row.get("estado")),
                      "author": ", ".join(authors), "legislature": clean(row.get("vigencia")),
                      "type": clean(row.get("tipo")), "url": CAMARA + "/" + quote(slug) + "/", "date": None})
    return items, int(data["total"]), int(data["total_pages"])


def camara_page(page, query):
    def load():
        _, nonce = chamber_form()
        items, total, pages = chamber_query(nonce, page, query, PAGE_SIZE)
        if items:
            items[0]["date"] = detail_date(items[0]["url"], r"Fecha\s+de\s+Radicaci[oó]n")
        return {"items": items, "total": total, "hasMore": page < pages, "checkedAt": now_iso(),
                "source": CAMARA + "/proyectos-de-ley/",
                "latestAt": max((x["date"] for x in items if x["date"]), default=None),
                "coverage": "Catálogo oficial de la Cámara. La fecha de cada ficha corresponde a la radicación publicada."}
    return cached(("camara", page, query), load)


def senate_term():
    today = dt.datetime.now(dt.timezone(dt.timedelta(hours=-5))).date()
    start = today.year if (today.month, today.day) >= (7, 20) else today.year - 1
    return f"{start}-{start + 1}"


def senate_catalogue(include_stale=False):
    legislature = senate_term()

    def load():
        boundary = "CurulAbiertaBoundary"
        body = (f"--{boundary}\r\nContent-Disposition: form-data; name=\"legislatura\"\r\n\r\n"
                f"{legislature}\r\n--{boundary}--\r\n").encode("utf-8")
        response = get_json(SENADO + "/api/search_pdly.php", data=body,
                            headers={"Content-Type": f"multipart/form-data; boundary={boundary}",
                                     "Origin": SENADO, "Referer": SENADO + "/"})
        if not response.get("success") or not isinstance(response.get("data"), list):
            raise ValueError("Respuesta inesperada del Senado")
        items = []
        for row in response["data"]:
            if not isinstance(row, dict):
                continue
            identifier, title = clean(row.get("id")), clean(row.get("titulo"))
            if not identifier.isdigit() or not title:
                continue
            items.append({"id": identifier, "title": title, "number": clean(row.get("numero_senado")),
                          "otherNumber": clean(row.get("numero_camara")), "state": clean(row.get("estado")),
                          "author": clean(row.get("autor")), "legislature": legislature,
                          "type": clean(row.get("type")),
                          "url": SENADO + "/api/get_detalle_pdly.php?id=" + identifier, "date": None})
        if items:
            items[0]["date"] = detail_date(items[0]["url"], r"Fecha\s+de\s+Presentaci[oó]n")
        return {"items": items, "checkedAt": now_iso(), "source": SENADO + "/",
                "coverage": f"Catálogo oficial del Senado para la legislatura {legislature}."}
    return cached(("senado", legislature), load, include_stale)


def senate_page(page, query):
    catalogue, state = senate_catalogue()
    term = normalize(query)
    items = [item for item in catalogue["items"] if not term or term in normalize(" ".join(
        (item["title"], item["number"], item["otherNumber"], item["author"])))]
    start = (page - 1) * PAGE_SIZE
    visible = items[start:start + PAGE_SIZE]
    return {"items": visible, "total": len(items), "hasMore": start + PAGE_SIZE < len(items),
            "checkedAt": catalogue["checkedAt"], "source": catalogue["source"],
            # The first catalogue entry is ordered by bill number, not filing date.
            "latestAt": None,
            "coverage": catalogue["coverage"]}, state


def chamber_catalogue(legislature):
    document, nonce = chamber_form()
    option = re.search(r"""<option\s+value=["'](\d+)["']\s*>\s*""" + re.escape(legislature) + r"\s*</option>", document)
    if not option:
        raise ValueError("Legislatura aún no publicada por la Cámara")
    # The public form accepts at most 100 entries per POST. GET ignores the filter.
    rows, total, pages = chamber_query(nonce, 1, "", 100, option[1])
    if pages > 50:
        raise ValueError("La Cámara no aplicó el filtro de legislatura")
    for page in range(2, pages + 1):
        batch, count, _ = chamber_query(nonce, page, "", 100, option[1])
        if count != total:
            raise ValueError("El catálogo cambió durante la consulta")
        rows.extend(batch)
    distinct = {item["url"]: item for item in rows if item["legislature"] == legislature}
    if total and not distinct:
        raise ValueError("La Cámara no devolvió proyectos de esta legislatura")
    return {"items": list(distinct.values()), "total": total, "checkedAt": now_iso(),
            "source": CAMARA + "/proyectos-de-ley/",
            "coverage": f"Catálogo oficial de la Cámara para la legislatura {legislature}."}


def comparison_catalogue(chamber):
    legislature = senate_term()
    if chamber == "camara":
        result, state, stale = cached(("camara", legislature), lambda: chamber_catalogue(legislature), True)
    else:
        result, state, stale = senate_catalogue(include_stale=True)
    size = len(result["items"])
    total = result.get("total", size)
    return {**result, "total": total, "hasMore": size < total, "legislature": legislature,
            "latestAt": None, "state": state, "stale": stale}


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def end_headers(self):
        if urlsplit(self.path).path in ("/", "/index.html"):
            self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def do_GET(self):
        parsed = urlsplit(self.path)
        if parsed.path == "/api/curul/historial":
            from historial import query
            params = parse_qs(parsed.query)
            try:
                result = query(kind=params.get("tipo", [""])[0], entity=params.get("id", [""])[0],
                               term=params.get("q", [""])[0], page=int(params.get("page", ["1"])[0]),
                               initial=params.get("inicial", [""])[0] == "1")
                self.send_json(200, result)
            except (ValueError, OverflowError):
                self.send_json(400, {"error": "Parámetros inválidos"})
            return
        territory = re.fullmatch(r"/api/curul/territorio/(inversion|contratos|obras|avance)/([0-9]{2}(?:[0-9]{3})?)", parsed.path)
        comparison = re.fullmatch(r"/api/curul/comparar/proyectos/(camara|senado)", parsed.path)
        if not comparison and not territory and parsed.path not in (
            "/api/curul/proyectos/camara", "/api/curul/proyectos/senado",
            "/api/curul/costos", "/api/curul/asistencia/camara", "/api/curul/comparar/votos/camara",
        ):
            if parsed.path.startswith("/api/"):
                self.send_error(404)
                return
            return super().do_GET()
        params = parse_qs(parsed.query)
        try:
            if parsed.path == "/api/curul/comparar/votos/camara":
                from votos_camara import votos_camara
                result, state, stale = cached(("votos_camara",), votos_camara, include_stale=True)
                self.send_json(200, {**result, "state": state, "stale": stale})
                return
            if comparison:
                self.send_json(200, comparison_catalogue(comparison[1]))
                return
            if territory:
                from territorio import load_territory, names
                kind, code = territory.groups()
                page_text = params.get("page", ["1"])[0]
                if code not in names() or not re.fullmatch("[1-9][0-9]{0,5}", page_text):
                    self.send_json(400, {"error": "Territorio o página desconocidos"})
                    return
                page = int(page_text) if kind in ("contratos", "obras") else 1
                slot = ("territorio", hash((kind, code, page)) % 64)
                def load():
                    return {**load_territory(kind, code, page), "consulta": now_iso()}
                result, state, stale = cached((slot, kind, code, page), load, include_stale=True)
                self.send_json(200, {**result, "state": state, "stale": stale})
                return
            if parsed.path == "/api/curul/asistencia/camara":
                def load_attendance():
                    from curul_asistencia import load_attendance as load_official_attendance
                    return load_official_attendance()
                result, state = cached(("asistencia",), load_attendance)
                self.send_json(200, {**result, "state": state})
                return
            if parsed.path == "/api/curul/costos":
                def load_budget():
                    from curul_pte import load_budget as load_official_budget
                    return load_official_budget()
                result, state, stale = cached(("costos",), load_budget, include_stale=True)
                if result.get("state") == "cached":
                    state = "cached"
                    stale = True
                self.send_json(200, {**result, "state": state, "stale": stale})
                return
            page = max(1, min(1000, int(params.get("page", ["1"])[0])))
            query = re.sub(r"[\x00-\x1f]", " ", params.get("q", [""])[0]).strip()[:100]
            result, state = (camara_page(page, query) if parsed.path.endswith("/camara")
                             else senate_page(page, query))
            self.send_json(200, {**result, "state": state})
        except Exception as error:
            self.log_error("No se pudo consultar el catálogo oficial: %s", type(error).__name__)
            self.send_json(503, {"error": "Fuente oficial temporalmente no disponible"})

    def do_POST(self):
        if urlsplit(self.path).path != "/api/curul/historial":
            self.send_error(404)
            return
        origin = self.headers.get("Origin", "")
        expected = "http://" + self.headers.get("Host", "")
        if origin != expected or self.headers.get("Content-Type", "").split(";")[0].strip().lower() != "application/json":
            self.send_json(403, {"error": "Origen no autorizado"})
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if length <= 0 or length > 10_000_000:
                raise ValueError("Tamaño inválido")
            body = json.loads(self.rfile.read(length))
            from historial import save, save_events
            inserted = save(body.get("items", []))
            inserted += save_events(body.get("eventos", []))
            self.send_json(200, {"insertados": inserted})
        except (ValueError, TypeError, json.JSONDecodeError):
            self.send_json(400, {"error": "Datos inválidos"})

    def send_json(self, status, data):
        content = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(content)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(content)


def main():
    parser = argparse.ArgumentParser(description="Vista local de Curul Abierta")
    parser.add_argument("--port", type=int, default=8765)
    args = parser.parse_args()
    server = ThreadingHTTPServer(("127.0.0.1", args.port), Handler)
    if args.port == 8765:
        from historial_auto import run
        threading.Thread(target=run, daemon=True, name="historial").start()
    try:
        from geo_auto import actualizar
    except ImportError:
        pass
    else:
        threading.Thread(target=actualizar, daemon=True).start()
    print(f"Curul Abierta disponible en http://127.0.0.1:{args.port}/", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
