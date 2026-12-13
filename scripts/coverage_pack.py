"""Empaqueta el directorio del Congreso (coverage.js) con un diccionario de textos.

Las asistencias y votos repiten miles de veces las mismas URL, títulos y estados.
Se guardan una sola vez en una tabla y cada registro pasa a ser una tupla de
índices. Un decodificador de pocas líneas reconstruye en el navegador el mismo
objeto ``window.CURUL_COVERAGE`` de siempre, así que el resto del sitio no cambia.

Uso para reempaquetar un archivo existente:
    python scripts/coverage_pack.py dist/coverage.js
"""

import json
import re
import sys
from pathlib import Path

ATTENDANCE = ("date", "status", "source", "session", "category", "detail")
VOTES = ("date", "title", "choice", "source", "session", "project", "body", "note")

DECODER = (
    "(function(p){var S=p.s,d=function(r,k){var o={};for(var i=0;i<k.length;i++){var v=r[i];"
    "if(v===undefined||v===null)continue;o[k[i]]=typeof v==='number'?S[v]:v}return o};"
    "p.d.people.forEach(function(x){if(x.a)x.attendance=x.a.map(function(r){return d(r,p.ka)});"
    "if(x.v)x.votes=x.v.map(function(r){return d(r,p.kv)});delete x.a;delete x.v});"
    "window.CURUL_COVERAGE=p.d})"
)


def pack(payload):
    strings, index = [], {}

    def ref(value):
        if value is None:
            return None
        if value not in index:
            index[value] = len(strings)
            strings.append(value)
        return index[value]

    def row(item, keys):
        if set(item) - set(keys):
            raise ValueError(f"Campo no previsto en el registro: {sorted(set(item) - set(keys))}")
        values = [ref(item[key]) if key in item else None for key in keys]
        while values and values[-1] is None:
            values.pop()
        return values

    people = []
    for person in payload["people"]:
        compact = {key: value for key, value in person.items() if key not in ("attendance", "votes")}
        if "attendance" in person:
            compact["a"] = [row(item, ATTENDANCE) for item in person["attendance"]]
        if "votes" in person:
            compact["v"] = [row(item, VOTES) for item in person["votes"]]
        people.append(compact)
    data = {**payload, "people": people}
    return {"s": strings, "ka": ATTENDANCE, "kv": VOTES, "d": data}


def render(payload):
    packed = json.dumps(pack(payload), ensure_ascii=False, separators=(",", ":"))
    return f"{DECODER}({packed});\n"


def read_legacy(path):
    text = Path(path).read_text(encoding="utf-8")
    match = re.fullmatch(r"\s*window\.CURUL_COVERAGE\s*=\s*(\{.*\});?\s*", text, re.S)
    if not match:
        raise ValueError("coverage.js ya está empaquetado o tiene un formato desconocido")
    return json.loads(match.group(1))


if __name__ == "__main__":
    target = Path(sys.argv[1] if len(sys.argv) > 1 else Path(__file__).resolve().parents[1] / "dist" / "coverage.js")
    payload = read_legacy(target)
    before = target.stat().st_size
    target.write_text(render(payload), encoding="utf-8")
    print(f"{target.name}: {before:,} → {target.stat().st_size:,} bytes")
