"""Convert local Colombia boundary files into the map's compact GeoJSON format."""

import argparse
import json
from pathlib import Path

SOURCES = {
    level: f"https://raw.githubusercontent.com/ytolosa/mapas-colombia/main/output/geojson/col_{level}_inset_nacional.geojson"
    for level in ("departamentos", "municipios")
}


def validate_geometry(geometry):
    polygons = geometry["coordinates"]
    if geometry["type"] == "Polygon":
        polygons = [polygons]
    elif geometry["type"] != "MultiPolygon" or not polygons:
        raise ValueError("Geometría no poligonal")
    for polygon in polygons:
        if not polygon:
            raise ValueError("Polígono vacío")
        for ring in polygon:
            if len(ring) < 4 or ring[0] != ring[-1]:
                raise ValueError("Anillo incompleto")
            if any(not (-85 < lon < -65 and -6 < lat < 17) for lon, lat in ring):
                raise ValueError("Coordenadas fuera de rango")


def convert(source, destination, level):
    with source.open(encoding="utf-8") as stream:
        collection = json.load(stream)
    features = []
    seen = set()
    for feature in collection["features"]:
        original = feature["properties"]
        department = str(original["divipola_dep"]).zfill(2)
        code = str(original["divipola_mun"]).zfill(5) if level == "municipios" else department
        if code in seen or not feature.get("geometry"):
            raise ValueError(f"Código duplicado o geometría ausente: {code}")
        validate_geometry(feature["geometry"])
        if not code.isdigit() or len(code) != (5 if level == "municipios" else 2) or not code.startswith(department):
            raise ValueError(f"Código inválido: {code}")
        seen.add(code)
        properties = {"codigo": code, "nombre": original["mpio_nombre"] if level == "municipios" else original["dpto_nombre"]}
        if not isinstance(properties["nombre"], str) or not properties["nombre"].strip():
            raise ValueError("Nombre geográfico ausente")
        if level == "municipios":
            properties.update(cod_departamento=department, departamento=original["dpto_nombre"])
        features.append({"type": "Feature", "properties": properties, "geometry": feature["geometry"]})
    destination.write_text(json.dumps({"type": "FeatureCollection", "features": features}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    return len(features)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("municipios", type=Path)
    parser.add_argument("departamentos", type=Path)
    parser.add_argument("--output", type=Path, default=Path(__file__).resolve().parents[1] / "dist" / "geo")
    arguments = parser.parse_args()
    arguments.output.mkdir(parents=True, exist_ok=True)
    counts = {level: convert(getattr(arguments, level), arguments.output / f"{level}.geojson", level) for level in ("departamentos", "municipios")}
    metadata = {"fuente": "Mapas Colombia, ytolosa", "url": "https://github.com/ytolosa/mapas-colombia", "archivos": SOURCES, "registros": counts}
    (arguments.output / "fuente.json").write_text(json.dumps(metadata, ensure_ascii=False, indent=2), encoding="utf-8")
    print(counts)


if __name__ == "__main__":
    main()
