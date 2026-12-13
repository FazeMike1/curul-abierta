"""Genera dist/assets/og-curul.jpg (1200x630, <300 KB para que WhatsApp la muestre), la imagen de vista previa al compartir el sitio.

Usa la fuente y la foto del Capitolio del propio sitio y la renderiza con Chromium (Playwright).
Uso: python scripts/og_imagen.py
"""
from pathlib import Path

from PIL import Image
from playwright.sync_api import sync_playwright

RAIZ = Path(__file__).resolve().parent.parent
DIST = RAIZ / "dist"
SALIDA = DIST / "assets" / "og-curul.jpg"
PNG = DIST / "assets" / "_og-curul.png"

HTML = """<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><style>
@font-face { font-family: S; src: url('fonts/schibsted-grotesk-latin.woff2') format('woff2'); font-weight: 400 900; }
@font-face { font-family: S; src: url('fonts/schibsted-grotesk-latin-ext.woff2') format('woff2'); font-weight: 400 900; }
* { margin: 0; box-sizing: border-box; }
body { width: 1200px; height: 630px; font-family: S, system-ui, sans-serif; color: #fff; overflow: hidden;
  background: #0c1422 url('assets/capitolio.jpg') right center / auto 100% no-repeat; position: relative; }
.velo { position: absolute; inset: 0; background: linear-gradient(90deg, #0c1422 0%, #0c1422 46%, rgba(12,20,34,.82) 62%, rgba(12,20,34,.25) 100%); }
.franja { position: absolute; top: 0; left: 0; right: 0; height: 10px; display: flex; }
.franja i { flex: 2; background: #f2b705; } .franja i + i { flex: 1; background: #1f4fd8; } .franja i + i + i { background: #d7263d; }
.c { position: absolute; left: 72px; top: 70px; right: 470px; }
.marca { display: flex; align-items: center; gap: 14px; font-size: 34px; font-weight: 800; letter-spacing: -.5px; }
.marca b { font-weight: 400; color: #c9d4e6; }
.icono { display: flex; align-items: flex-end; gap: 5px; width: 44px; height: 44px; border-bottom: 4px solid #fff; padding-bottom: 4px; }
.icono i { width: 10px; border-radius: 8px 8px 2px 2px; }
.icono i:nth-child(1) { height: 18px; background: #f2b705; } .icono i:nth-child(2) { height: 32px; background: #1f4fd8; } .icono i:nth-child(3) { height: 24px; background: #d7263d; }
h1 { margin-top: 64px; font-size: 76px; line-height: .98; font-weight: 850; letter-spacing: -2.5px; }
h1 span { color: #8fb0ff; }
p { margin-top: 26px; font-size: 27px; line-height: 1.35; color: #d4dceb; max-width: 640px; }
.pie { position: absolute; left: 72px; bottom: 54px; display: flex; gap: 14px; }
.pie span { padding: 10px 18px; border: 1.5px solid rgba(255,255,255,.28); border-radius: 999px; font-size: 21px; color: #e7ecf5; background: rgba(12,20,34,.55); }
</style></head><body>
<div class="velo"></div><div class="franja"><i></i><i></i><i></i></div>
<div class="c">
  <div class="marca"><span class="icono"><i></i><i></i><i></i></span><span>curul<b>abierta</b></span></div>
  <h1>El Congreso,<br><span>curul por curul.</span></h1>
  <p>Cómo votan, cuánto cuestan, quién financió sus campañas y en qué se gasta el dinero público.</p>
</div>
<div class="pie"><span>Votos y asistencia</span><span>Contratos</span><span>Campañas</span><span>Territorio</span></div>
</body></html>"""


def main():
    tmp = DIST / "_og_tmp.html"
    tmp.write_text(HTML, encoding="utf-8")
    try:
        with sync_playwright() as p:
            navegador = p.chromium.launch()
            pagina = navegador.new_page(viewport={"width": 1200, "height": 630}, device_scale_factor=1)
            pagina.goto(tmp.as_uri())
            pagina.wait_for_load_state("networkidle")
            pagina.evaluate("document.fonts.ready")
            pagina.screenshot(path=str(PNG), type="png")
            navegador.close()
        Image.open(PNG).convert("RGB").save(SALIDA, "JPEG", quality=84, optimize=True, progressive=True)
    finally:
        tmp.unlink(missing_ok=True)
        PNG.unlink(missing_ok=True)
    print(f"Escrito {SALIDA.relative_to(RAIZ)} ({SALIDA.stat().st_size // 1024} KB)")


if __name__ == "__main__":
    main()
