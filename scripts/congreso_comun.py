"""Reglas compartidas por los generadores de datos del Congreso.

Reúne en un solo lugar lo que antes estaba duplicado (o ausente):

* ``emparejar``: emparejamiento robusto de nombres entre fuentes que escriben el
  mismo nombre de forma distinta (orden, tildes, apóstrofos, segundo nombre,
  apodos, erratas de una letra).
* ``ALIAS_*``: tabla explícita de alias para los casos que ninguna regla
  automática debe adivinar. Cada entrada se verificó contra las dos fuentes.
* ``clasificar_asistencia_camara``: estados de la hoja oficial de la Cámara y su
  categoría (asistió / ausencia justificada / ausencia sin excusa).
* ``sesion_senado_confiable``: regla que descarta sesiones del Senado cuyo
  registro de asistencia no se capturó.

Solo usa la biblioteca estándar.
"""

import re
import unicodedata

# ---------------------------------------------------------------------------
# Normalización y emparejamiento de nombres
# ---------------------------------------------------------------------------

# Conectores que no identifican a una persona ("Mayusa de Cruz" / "Mayusa Cruz").
CONECTORES = {"DE", "DEL", "LA", "LAS", "LOS", "Y", "E"}


def plegar(valor):
    """Mayúsculas ASCII; los apóstrofos (D'Haro, D’Haro, D´Haro) se eliminan, no separan."""
    texto = unicodedata.normalize("NFKD", str(valor or "").upper())
    texto = "".join(c for c in texto if not unicodedata.combining(c))
    texto = re.sub(r"['‘’´``]", "", texto)
    return re.sub(r"[^A-Z0-9]+", " ", texto).strip()


def fichas(valor):
    """Tokens significativos del nombre (sin conectores)."""
    return [t for t in plegar(valor).split() if t not in CONECTORES]


def clave(valor):
    """Clave de igualdad exacta: tokens ordenados (el orden apellidos/nombres varía por fuente)."""
    return " ".join(sorted(fichas(valor)))


def distancia(a, b):
    if a == b:
        return 0
    if abs(len(a) - len(b)) > 3:
        return 99
    previa = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        actual = [i]
        for j, cb in enumerate(b, 1):
            actual.append(min(previa[j] + 1, actual[j - 1] + 1, previa[j - 1] + (ca != cb)))
        previa = actual
    return previa[-1]


def _tolerancia(token):
    return 0 if len(token) <= 3 else 1


def _costo(a, b):
    """Costo de ver ``a`` como el mismo nombre que ``b`` (o ``None`` si no corresponde).

    Los tokens del nombre más corto deben aparecer, cada uno, en el más largo con a lo
    sumo una errata de una letra (Scaf/Scaff, Nadya/Nadia, Daruin/Darwin, Renso/Renzo).
    Un nombre más largo puede traer segundo nombre o apodo de más ("Jota Pe"). Exige
    al menos 3 tokens coincidentes cuando los largos difieren y 2 cuando son iguales,
    y un máximo de 3 erratas (2 si son del mismo largo) para no emparejar a ciegas.
    """
    corto, largo = (a, b) if len(a) <= len(b) else (b, a)
    minimo = 2 if len(corto) == len(largo) else 3
    if len(corto) < minimo:
        return None
    libres = list(largo)
    total = 0
    for token in sorted(corto, key=len, reverse=True):
        mejor, mejor_d = None, 99
        for candidato in libres:
            d = distancia(token, candidato)
            if d < mejor_d:
                mejor, mejor_d = candidato, d
        if mejor is None or mejor_d > _tolerancia(token) or mejor_d > _tolerancia(mejor):
            return None
        total += mejor_d
        libres.remove(mejor)
    if total > (2 if len(corto) == len(largo) else 3):
        return None
    return total + 0.25 * (len(largo) - len(corto))


def emparejar(personas, registros, nombre_persona=lambda p: p, nombre_registro=lambda r: r,
              alias=None, ambiguos=None):
    """Empareja ``personas`` con ``registros`` por nombre. Devuelve ``{indice_persona: indice_registro}``.

    Pasos, de más a menos estricto, siempre uno a uno y solo cuando no hay duda:
      1. alias explícito (``alias``: clave de la persona -> clave del registro);
      2. mismo conjunto de tokens;
      3. coincidencia aproximada (ver ``_costo``) donde el mejor candidato es único
         para ambos lados.
    Los homónimos exactos (varias personas o varios registros con la misma clave) no
    se emparejan solos. Si ``ambiguos`` es una lista, recibe ``(persona, candidatos)``
    de lo que quedó sin decidir.
    """
    alias = alias or {}
    claves_p = [clave(nombre_persona(p)) for p in personas]
    claves_r = [clave(nombre_registro(r)) for r in registros]
    por_persona = {}
    por_registro = {}
    libres_p = set(range(len(personas)))
    libres_r = set(range(len(registros)))

    def unir(i, j):
        por_persona[i] = j
        por_registro[j] = i
        libres_p.discard(i)
        libres_r.discard(j)

    # 1) alias explícitos
    indice_r = {}
    for j in libres_r:
        indice_r.setdefault(claves_r[j], []).append(j)
    for i in sorted(libres_p):
        destino = alias.get(claves_p[i])
        candidatos = [j for j in indice_r.get(destino, []) if j in libres_r] if destino else []
        if len(candidatos) == 1:
            unir(i, candidatos[0])
    # 2) misma clave, única en ambos lados
    cuenta_p, cuenta_r = {}, {}
    for i in libres_p:
        cuenta_p[claves_p[i]] = cuenta_p.get(claves_p[i], 0) + 1
    for j in libres_r:
        cuenta_r[claves_r[j]] = cuenta_r.get(claves_r[j], 0) + 1
    indice_r = {}
    for j in libres_r:
        indice_r.setdefault(claves_r[j], []).append(j)
    for i in sorted(libres_p):
        if cuenta_p.get(claves_p[i]) == 1 and cuenta_r.get(claves_p[i]) == 1:
            unir(i, indice_r[claves_p[i]][0])
    # 3) aproximado, mejor candidato único en ambos sentidos
    toks_p = {i: fichas(nombre_persona(personas[i])) for i in libres_p}
    toks_r = {j: fichas(nombre_registro(registros[j])) for j in libres_r}
    cand_p, cand_r = {}, {}
    for i in libres_p:
        for j in libres_r:
            costo = _costo(toks_p[i], toks_r[j])
            if costo is not None:
                cand_p.setdefault(i, {})[j] = costo
                cand_r.setdefault(j, {})[i] = costo

    def mejor(opciones):
        orden = sorted(opciones.items(), key=lambda item: item[1])
        if len(orden) == 1 or orden[0][1] < orden[1][1]:
            return orden[0][0]
        return None

    for i in sorted(cand_p):
        j = mejor(cand_p[i])
        if j is not None and j in libres_r and mejor(cand_r[j]) == i:
            unir(i, j)
    if ambiguos is not None:
        for i in sorted(libres_p):
            if i in cand_p:
                ambiguos.append((personas[i], [registros[j] for j in cand_p[i] if j in libres_r or j in por_registro]))
    return por_persona


def tabla_alias(pares):
    """Convierte pares ``(nombre_en_el_sitio, nombre_en_la_fuente)`` en claves de alias."""
    return {clave(a): clave(b) for a, b in pares}


# Alias explícitos. Se usan solo cuando el emparejamiento automático podría dudar o
# cuando la grafía difiere demasiado. Cada par se comprobó en las dos fuentes.
# Senado: sitio senado.gov.co -> API app.senado.gov.co (v1/senators).
ALIAS_SENADO = tabla_alias([
    ("Blel Scaf Nadya Georgette", "Blel Scaff Nadia Georgette"),
    ("Hernández Silva Yuly Esmeralda", "Hernández Silva Esmeralda"),
    ("Pulido Hernández Jonathan Ferney", "Pulido Hernández Jonathan Ferney “Jota Pe”"),
])
# Cámara: listado camara.gov.co/representantes -> hoja oficial de asistencia (xlsx) y actas.
ALIAS_CAMARA = tabla_alias([
    ("Manuel Alexander Pérez", "PEREZ RUEDA MANUEL ALEXANDER"),
    ("Edinson Rodríguez Canchimbo", "RODRIGUEZ BELTRAN CANCHIMBO EDISON"),
    ("Maria Janeth Sabogal Robles", "SABOGAL ROBLES MARIA YANETH"),
    ("Mello Castro Gonzalez", "CASTRO GONZALES MELLO"),
    ("Luis Fernando Ballesteros", "BALLESTEROS MESA LUIS FERNANDO"),
    ("Maritza Álvarez Barrera", "ALVAREZ BARRERA DANIA MARITZA"),
    ("Daruin Castellanos Romero", "CASTELLANOS ROMERO DARWIN"),
    ("Maria del Carmen Mayusa de Cruz", "MAYUSA CRUZ MARIA DEL CARMEN"),
    ("Winsner Nessir Sandoval Ibañez", "SANDOVAL IBAÑEZ WISNER NESSIR"),
    ("Renso Alexander García", "GARCIA PARRA RENZO ALEXANDER"),
    ("Paola Andrea Quiñones D’Haro", "QUIÑONES D'HARO PAOLA ANDREA"),
])

# ---------------------------------------------------------------------------
# Asistencia de la Cámara: estados de la hoja oficial
# ---------------------------------------------------------------------------

PRESENTE = "presente"
JUSTIFICADA = "justificada"
SIN_EXCUSA = "sin_excusa"
SIN_DATO = "ausente"   # Senado: la API solo dice "No"; no informa si hubo excusa.

CATEGORIAS = {
    PRESENTE: "Asistió",
    JUSTIFICADA: "Ausencia justificada",
    SIN_EXCUSA: "Ausencia sin excusa",
    SIN_DATO: "Ausencia sin dato de excusa",
}


def categoria_de_estado(estado):
    """Categoría de un estado ya publicado (también para registros sin ``category``)."""
    return {
        "Asistió": PRESENTE,
        "Sin excusa": SIN_EXCUSA,
        "No asistió": SIN_DATO,
    }.get(estado, JUSTIFICADA if estado else None)


def clasificar_asistencia_camara(valor):
    """Clasifica una celda de la hoja de asistencia de la Cámara.

    Devuelve ``(estado, categoria, detalle)`` o ``None`` si la celda está vacía. El
    ``estado`` es la etiqueta legible de lo que dice la fuente; ``detalle`` conserva el
    texto original (con número de resolución, causa, etc.) cuando aporta algo. No se
    inventa ningún estado: lo que la fuente no permite clasificar queda como ausencia
    justificada solo si el propio texto habla de excusa, permiso, incapacidad,
    resolución, comunicado o fuerza mayor; de lo contrario se descarta (``None``).
    """
    original = " ".join(str(valor or "").split())
    if not original:
        return None
    plano = plegar(original)
    palabras = set(plano.split())
    detalle = None
    if plano == "ASISTIO":
        return "Asistió", PRESENTE, None
    if "SIN" in palabras and "EXCUSA" in palabras:
        return "Sin excusa", SIN_EXCUSA, None
    if plano.startswith("RESOLUCION"):
        numero = re.search(r"(\d{3,4})\s*DE\s*(\d{4})", plano)
        detalle = f"Resolución N° {numero[1]} de {numero[2]}" if numero else original.capitalize()
        return "Resolución", JUSTIFICADA, detalle
    if plano.startswith("INCAP") and "MEDICA" in palabras:   # incluye la errata "INCAPCIDAD"
        return "Incapacidad médica", JUSTIFICADA, None
    if "CON" in palabras and "EXCUSA" in palabras:
        resto = re.sub(r"^CON EXCUSA\s*", "", plano)
        if "INCAPACIDAD" in resto or "INCAPCIDAD" in resto:
            detalle = "Con excusa (incapacidad médica)"
        elif "FUERZA MAYOR" in resto:
            detalle = "Con excusa (fuerza mayor)"
        elif resto:
            detalle = original.capitalize()
        return "Con excusa", JUSTIFICADA, detalle
    if "FUERZA" in palabras and "MAYOR" in palabras:
        return "Fuerza mayor", JUSTIFICADA, None
    if "COMUNICADO" in palabras:
        return "Comunicado de no asistencia", JUSTIFICADA, None
    if "SIN" in palabras and ("PERMISO" in palabras or "EXCUSA" in palabras):
        return "Sin excusa", SIN_EXCUSA, original.capitalize()
    if "PERMISO" in palabras and "MESA" in palabras:
        return "Permiso de la Mesa Directiva", JUSTIFICADA, None
    if "EXCUSA" in palabras or "PERMISO" in palabras:
        return "Excusa o permiso", JUSTIFICADA, original.capitalize() if plano not in ("EXCUSA PERMISO", "EXCUSA") else None
    return None


# ---------------------------------------------------------------------------
# Asistencia del Senado: sesiones sin registro confiable
# ---------------------------------------------------------------------------

def sesion_senado_confiable(filas, ids_actuales, identificar=None, minimo_actuales=0.5):
    """Decide si el registro de asistencia de una sesión del Senado es confiable.

    La API devuelve, para algunas sesiones, una lista sin capturar: todas las filas
    dicen "No" y los identificadores/nombres pertenecen al período anterior. Eso no
    son ausencias, es ausencia de registro. Una sesión se descarta cuando:

    * menos de la mitad de sus filas corresponde a senadores del Congreso actual
      (por ``senator_id`` o, si se da ``identificar``, por nombre), o
    * ninguna fila dice "Sí" (el 100 % "No" no ocurre en una sesión real con quórum).

    Devuelve ``(confiable, motivo)``.
    """
    if not filas:
        return False, "sin filas"
    actuales = 0
    for fila in filas:
        if str(fila.get("senator_id", "")) in ids_actuales or (identificar and identificar(fila)):
            actuales += 1
    if actuales / len(filas) < minimo_actuales:
        return False, (f"solo {actuales} de {len(filas)} filas corresponden a senadores del período actual")
    if not any(plegar(fila.get("attended", "")) == "SI" for fila in filas):
        return False, f"las {len(filas)} filas dicen «No» (registro sin capturar)"
    return True, ""
