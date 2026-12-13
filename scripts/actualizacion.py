#!/usr/bin/env python3
"""Registro de la fecha de última actualización de cada fuente en dist/actualizacion.json.

Archivo pequeño que lee la portada ("Última actualización de datos") sin descargar
los JSON pesados. Formato: un objeto plano {clave: fecha}, con la fecha en ISO 8601 UTC
("2026-12-12T23:16:06Z") o solo día ("2026-12-12"). Claves en uso:
  contratos   build-contracts.py
  titulos     proyectos_titulos.py
  campanas    campanas.py        (debe llamar a registrar("campanas"))
  asistencia  build-coverage.py  (debe llamar a registrar("asistencia"))

Uso desde otro script de scripts/:
    from actualizacion import registrar
    registrar("campanas")                      # fecha de ahora
    registrar("campanas", "2026-12-12T23:18:33Z")
Uso por línea de comandos:
    python scripts/actualizacion.py campanas [fecha]
La clave se fusiona con las demás; la escritura es atómica y nunca lanza excepción
(un fallo al registrar la fecha no debe tumbar la actualización de datos).
"""
import datetime as dt
import json
import os
import sys
import tempfile
from pathlib import Path

SALIDA = Path(__file__).resolve().parents[1] / "dist" / "actualizacion.json"


def ahora_utc():
    return dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def registrar(clave, fecha=None, salida=SALIDA):
    """Fusiona {clave: fecha} en actualizacion.json. Devuelve True si se escribió."""
    salida = Path(salida)
    try:
        try:
            actual = json.loads(salida.read_text(encoding="utf-8"))
            if not isinstance(actual, dict):
                actual = {}
        except (OSError, ValueError):
            actual = {}
        actual[str(clave)] = fecha or ahora_utc()
        salida.parent.mkdir(parents=True, exist_ok=True)
        temporal = None
        try:
            with tempfile.NamedTemporaryFile("w", encoding="utf-8", dir=salida.parent, prefix="actualizacion-",
                                             suffix=".tmp", delete=False) as f:
                temporal = f.name
                json.dump(dict(sorted(actual.items())), f, ensure_ascii=False, indent=1)
                f.write("\n")
            os.replace(temporal, salida)
        finally:
            if temporal and os.path.exists(temporal):
                os.unlink(temporal)
        return True
    except Exception as error:  # nunca tumba el generador que la llama
        print(f"Aviso: no se pudo registrar la fecha de '{clave}': {error}", file=sys.stderr)
        return False


if __name__ == "__main__":
    if len(sys.argv) < 2:
        print(__doc__)
        sys.exit(2)
    sys.exit(0 if registrar(sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else None) else 1)
