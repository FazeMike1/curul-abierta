/* Curul Abierta - clasificación de votaciones por sector.
   Expone window.CURUL_SECTORES = { list, classify(texto), classifyVote(voto), ayuda }.

   Método (solo cliente, sin paso de build; sirve también para votos en vivo):
   1. El texto se normaliza: minúsculas, sin tildes ni signos, espacios simples.
   2. Cada sector tiene una lista de términos. Un término es una palabra o frase
      COMPLETA ("salud" no coincide con "saludo"). Si termina en "*" es un prefijo
      de palabra ("hospital*" coincide con hospital, hospitales, hospitalario).
   3. classify() devuelve los ids de todos los sectores con al menos un término.
      Sin coincidencia devuelve [] ("sin sector"): nunca se inventa un sector.
   Límite conocido: la mayoría de las votaciones solo trae "Proyecto de ley número N"
   sin tema; esas quedan sin sector salvo que se pase un texto de contexto adicional
   (p. ej. el título del proyecto en proyectos-data.json) como segundo argumento. */
(function () {
  "use strict";

  const list = [
    { id: "salud", label: "Salud" },
    { id: "educacion", label: "Educación" },
    { id: "minero-energetico", label: "Minero-energético" },
    { id: "hidrocarburos", label: "Hidrocarburos" },
    { id: "financiero", label: "Financiero y seguros" },
    { id: "agro-tierras", label: "Agro y tierras" },
    { id: "transporte-infraestructura", label: "Transporte e infraestructura" },
    { id: "tic-medios", label: "TIC y medios" },
    { id: "justicia-seguridad", label: "Justicia y seguridad" },
    { id: "trabajo-pensiones", label: "Trabajo y pensiones" },
    { id: "ambiente", label: "Ambiente" },
    { id: "vivienda", label: "Vivienda" },
    { id: "comercio-industria", label: "Comercio e industria" },
    { id: "cultura-deporte", label: "Cultura y deporte" },
    { id: "hacienda-tributario", label: "Hacienda y tributario" },
    { id: "paz-victimas", label: "Paz y víctimas" },
    { id: "electoral-politico", label: "Electoral y político" }
  ];

  const reglas = {
    "salud": ["salud", "sanitari*", "hospital*", "medic*", "farmac*", "eps", "ips", "enfermedad*", "enfermer*", "vacun*", "epidemi*", "pandemi*", "cancer", "discapacidad", "salud mental", "paciente*", "odontolog*"],
    "educacion": ["educacion", "educativ*", "escuela*", "colegio*", "universidad*", "universitari*", "docente*", "maestro*", "estudiante*", "escolar*", "icetex", "pedagogic*", "alfabetizacion", "primera infancia"],
    "minero-energetico": ["mineria", "minero*", "minas", "mina", "carbon", "energia*", "energetic*", "electrica*", "electrico*", "electricidad", "renovable*", "solar", "eolica", "hidroelectric*", "servicios publicos", "gas natural", "esmeralda*"],
    "hidrocarburos": ["hidrocarburo*", "petroleo", "petrolera*", "petrolero*", "fracking", "ecopetrol", "exploracion petrolera", "gasolina", "combustible*", "refineria*"],
    "financiero": ["financier*", "banco*", "bancari*", "credito*", "seguro*", "aseguradora*", "fintech", "superintendencia financiera", "tarjeta* de credito", "usura", "deuda* de hogares", "microcredito*", "pension* voluntaria*"],
    "agro-tierras": ["agro", "agrari*", "agricol*", "agricultur*", "campesin*", "rural*", "tierra*", "ganader*", "pesca", "pesquer*", "cafe", "cafetero*", "cultivo*", "baldio*", "restitucion de tierras", "desarrollo rural"],
    "transporte-infraestructura": ["transporte", "vial*", "vias", "carretera*", "peaje*", "aeropuerto*", "aeronautic*", "aviacion", "puerto*", "ferrocarril*", "ferrea*", "movilidad", "infraestructura", "transito", "vehiculo*", "motociclista*", "metro", "tren", "trenes", "concesion*"],
    "tic-medios": ["tic", "tecnologia*", "digital*", "internet", "conectividad", "telecomunicacion*", "comunicacion*", "radio", "television", "medios", "periodis*", "inteligencia artificial", "datos personales", "ciberseguridad", "cibernetic*", "espectro", "celular*"],
    "justicia-seguridad": ["justicia", "judicial*", "juez*", "jueces", "penal*", "carcel*", "carcelari*", "inpec", "delito*", "crimen*", "criminal*", "policia", "policial*", "fuerzas militares", "fuerza publica", "ejercito", "armada", "defensa nacional", "ministro de defensa", "seguridad ciudadana", "seguridad nacional", "codigo penal", "fiscalia", "procuraduria", "violencia", "feminicidio*", "extradicion", "narcotrafico", "ascensos", "armas", "terroris*", "secuestro*", "codigo de procedimiento*", "codigo general del proceso", "codigo disciplinario"],
    "trabajo-pensiones": ["trabajo", "derecho al cuidado", "economia del cuidado", "trabajador*", "laboral*", "empleo", "empleador*", "salario*", "sindical*", "sindicato*", "pension*", "pensional*", "jubilacion", "colpensiones", "cesantias", "jornada laboral", "contrato de trabajo", "seguridad social", "informalidad", "teletrabajo", "riesgos laborales"],
    "ambiente": ["ambiente", "ambiental*", "medio ambiente", "clima", "climatic*", "cambio climatico", "bosque*", "deforestacion", "biodiversidad", "megadiverso*", "agua", "hidrico*", "recurso* hidrico*", "paramo*", "residuo*", "reciclaje", "contaminacion", "animal*", "fauna", "flora", "ecologic*", "ecosistema*", "carbono", "plastico*"],
    "vivienda": ["vivienda*", "habitacional*", "inmobiliari*", "arrendamiento*", "arriendo*", "hipoteca*", "ciudad y territorio", "propiedad horizontal", "urbanismo", "catastro", "mi casa ya", "vivienda de interes social"],
    "comercio-industria": ["comercio", "comercial*", "industria*", "industrial*", "empresa*", "empresarial*", "pyme*", "mipyme*", "emprendimiento*", "turismo", "turistic*", "exportacion*", "importacion*", "arancel*", "tratado de libre comercio", "tlc", "consumidor*", "competencia", "propiedad intelectual", "zona* franca*", "cooperativa*"],
    "cultura-deporte": ["cultura", "cultural*", "deporte*", "deportiv*", "futbol", "patrimonio", "artista*", "artes", "arte", "museo*", "biblioteca*", "cine", "cinematograf*", "musica", "olimpic*", "recreacion", "lengua* nativa*", "idioma*", "danza", "literatura"],
    "hacienda-tributario": ["presupuesto*", "tributari*", "impuesto*", "fiscal*", "hacienda", "renta", "iva", "regalias", "contratacion", "contratos del estado", "gasto publico", "deuda publica", "reforma tributaria", "sistema general de participaciones", "transferencias", "contralor*", "dian", "aduana*", "adicion presupuestal", "credito publico", "estatuto tributario"],
    "paz-victimas": ["paz", "victima*", "conflicto armado", "reparacion", "jep", "justicia transicional", "desmovilizad*", "reincorporacion", "reintegracion", "acuerdo de paz", "acuerdo final", "desaparecid*", "desplazad*", "desplazamiento", "memoria historica", "excombatiente*", "sometimiento", "grupos armados", "mesa de negociacion"],
    "electoral-politico": ["electoral*", "eleccion*", "elector*", "partido*", "partidos politicos", "mocion de censura", "censura", "reforma politica", "acto legislativo", "constitucion*", "constitucional*", "consulta popular", "referendo", "plebiscito", "participacion ciudadana", "cuenta* claras", "bancada*", "estatuto de la oposicion", "gobernador*", "alcalde*", "concejo*", "ordenamiento territorial", "autorizacion salida del pais", "presidente de la republica"]
  };

  /* Normaliza: minúsculas, sin tildes, solo letras/dígitos y espacios simples. */
  function norm(texto) {
    return String(texto == null ? "" : texto)
      .toLowerCase()
      .normalize("NFD").replace(/[̀-ͯ]/g, "")
      .replace(/[^a-z0-9ñ]+/g, " ")
      .trim();
  }
  const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

  /* Compila cada término a una RegExp sobre texto normalizado con límites de palabra. */
  const compiladas = {};
  list.forEach((sector) => {
    const terminos = (reglas[sector.id] || []).map((t) => {
      const prefijo = t.endsWith("*");
      const base = norm(prefijo ? t.slice(0, -1) : t);
      /* "*" en medio de una frase (p. ej. "tarjeta* de credito") = sufijo de palabra libre. */
      const cuerpo = base.split(" ").map(escRe).join("\\w* ");
      return cuerpo ? "(?:^| )" + cuerpo + (prefijo ? "\\w*" : "") + "(?= |$)" : "";
    }).filter(Boolean);
    /* En frases de varias palabras, todas menos la última admiten sufijo (plural/género). */
    compiladas[sector.id] = terminos.length ? new RegExp(terminos.join("|")) : null;
  });

  /* classify(titulo[, contexto]) -> [ids]. Orden estable según "list". */
  function classify(titulo, contexto) {
    const texto = norm([titulo, contexto].filter(Boolean).join(" "));
    if (!texto) return [];
    return list.filter((s) => compiladas[s.id] && compiladas[s.id].test(texto)).map((s) => s.id);
  }
  const classifyVote = (voto, contexto) => classify(voto && voto.title, contexto);
  const labelOf = (id) => (list.find((s) => s.id === id) || { label: id }).label;

  window.CURUL_SECTORES = { list, classify, classifyVote, labelOf, normalize: norm, ayuda: reglas };
})();
