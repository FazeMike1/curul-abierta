"""Refresh the same official feeds used by the UI while the local site is closed."""

import datetime as dt
import logging
import sqlite3
import time
from contextlib import closing

from historial import connect


INTERVAL = 30 * 60


def recent():
    cutoff = (dt.datetime.now(dt.timezone.utc) - dt.timedelta(seconds=INTERVAL)).isoformat()
    with closing(connect()) as connection:
        rows = connection.execute("""
            SELECT DISTINCT CASE
                WHEN tipo = 'contrato' THEN 'contratos'
                WHEN tipo = 'obra' AND entidad NOT LIKE 'territorio-%' THEN 'obras'
                WHEN tipo = 'presupuesto' AND entidad LIKE 'inversion-%' THEN 'inversion'
                WHEN tipo = 'presupuesto' AND entidad LIKE 'senado-%' THEN 'costos'
            END AS grupo
            FROM heads WHERE captura >= ?
        """, (cutoff,))
        return {row[0] for row in rows if row[0]} == {'contratos', 'obras', 'inversion', 'costos'}


def collect(playwright):
    """Use a fresh, headless context and wait for the asynchronous writes to finish."""
    browser = playwright.chromium.launch(channel="chrome", headless=True, timeout=15000)
    try:
        page = browser.new_page()
        pending = set()
        last_activity = time.monotonic()

        def started(request):
            if request.resource_type in {"fetch", "xhr"}:
                pending.add(request)

        def finished(request):
            nonlocal last_activity
            if request in pending:
                pending.remove(request)
                last_activity = time.monotonic()

        page.on("request", started)
        page.on("requestfinished", finished)
        page.on("requestfailed", finished)
        page.goto("http://127.0.0.1:8765/#historial", wait_until="domcontentloaded", timeout=15000)
        deadline = time.monotonic() + 90
        # The UI starts the feeds after 1.5 s and serializes the resulting batches.
        page.wait_for_timeout(2500)
        while time.monotonic() < deadline:
            if not pending and time.monotonic() - last_activity >= 3:
                return
            page.wait_for_timeout(500)
        logging.warning("Se agotó el tiempo de la captura automática del historial.")
    finally:
        browser.close()


def run():
    try:
        from playwright.sync_api import Error, sync_playwright
    except ImportError:
        logging.warning("El historial en segundo plano requiere Playwright.")
        return
    time.sleep(30)
    while True:
        try:
            if recent():
                time.sleep(60)
                continue
            with sync_playwright() as playwright:
                collect(playwright)
        except Error as error:
            if "not found" in str(error).lower() or "doesn't exist" in str(error).lower():
                logging.warning("El historial en segundo plano requiere Google Chrome.")
                return
            logging.exception("No se pudo actualizar el historial en segundo plano.")
        except (OSError, sqlite3.Error):
            logging.exception("No se pudo acceder al historial local.")
        time.sleep(INTERVAL)
