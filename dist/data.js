/* Datos seleccionados de fuentes públicas. Las fechas de corte no se escriben a mano:
   al final del archivo se derivan de las fechas de los registros. */
/* Asistencia: categorías compartidas por app.js, ficha.js y comparar-votos.js.
   Cada registro trae `category` (presente / justificada / sin_excusa / ausente); si falta
   (registros del feed en vivo), se deduce del estado. «ausente» es la ausencia del Senado,
   cuya API no informa si hubo excusa. El porcentaje de asistencia es presentes sobre todas
   las sesiones con estado reconocido; las ausencias justificadas se cuentan aparte. */
window.CURUL_ASISTENCIA = (() => {
  const JUSTIFICADAS = ["Con excusa", "Incapacidad médica", "Fuerza mayor", "Comunicado de no asistencia", "Resolución", "Permiso de la Mesa Directiva", "Excusa o permiso"];
  const labels = { presente: "Asistió", justificada: "Ausencia justificada", sin_excusa: "Ausencia sin excusa", ausente: "Ausencia sin dato de excusa" };
  const category = (record) => {
    if (!record) return null;
    if (labels[record.category]) return record.category;
    if (record.status === "Asistió") return "presente";
    if (record.status === "Sin excusa") return "sin_excusa";
    if (record.status === "No asistió") return "ausente";
    return JUSTIFICADAS.includes(record.status) ? "justificada" : null;
  };
  const summarize = (records) => {
    const counts = { presente: 0, justificada: 0, sin_excusa: 0, ausente: 0 };
    for (const record of records || []) {
      const kind = category(record);
      if (kind) counts[kind]++;
    }
    const total = counts.presente + counts.justificada + counts.sin_excusa + counts.ausente;
    return { ...counts, total, absent: total - counts.presente, rate: total ? (counts.presente / total) * 100 : null };
  };
  // Texto de una línea: «12 asistencias · 3 ausencias justificadas · 1 sin excusa».
  const describe = (summary) => [
    `${summary.presente} ${summary.presente === 1 ? "asistencia" : "asistencias"}`,
    summary.justificada ? `${summary.justificada} ${summary.justificada === 1 ? "ausencia justificada" : "ausencias justificadas"}` : "",
    summary.sin_excusa ? `${summary.sin_excusa} sin excusa` : "",
    summary.ausente ? `${summary.ausente} ${summary.ausente === 1 ? "ausencia" : "ausencias"} sin dato de excusa` : "",
  ].filter(Boolean).join(" · ");
  // Clasifica el texto de una celda de la hoja de la Cámara (puerto de clasificar_asistencia_camara en
  // scripts/congreso_comun.py: mantener ambos iguales). Devuelve { status, category, detail } o null.
  const fold = (value) => String(value || "").toUpperCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/['\u2018\u2019\u00b4`]/g, "").replace(/[^A-Z0-9]+/g, " ").trim();
  const capitalize = (text) => text.charAt(0).toUpperCase() + text.slice(1).toLowerCase();
  const classify = (value) => {
    const original = String(value || "").split(/\s+/).filter(Boolean).join(" ");
    if (!original) return null;
    const plain = fold(original), words = new Set(plain.split(" "));
    if (plain === "ASISTIO") return { status: "Asistió", category: "presente" };
    if (words.has("SIN") && words.has("EXCUSA")) return { status: "Sin excusa", category: "sin_excusa" };
    if (plain.startsWith("RESOLUCION")) {
      const number = plain.match(/(\d{3,4})\s*DE\s*(\d{4})/);
      return { status: "Resolución", category: "justificada", detail: number ? `Resolución N° ${number[1]} de ${number[2]}` : capitalize(original) };
    }
    if (plain.startsWith("INCAP") && words.has("MEDICA")) return { status: "Incapacidad médica", category: "justificada" };
    if (words.has("CON") && words.has("EXCUSA")) {
      const rest = plain.replace(/^CON EXCUSA\s*/, "");
      const detail = rest.includes("INCAPACIDAD") || rest.includes("INCAPCIDAD") ? "Con excusa (incapacidad médica)"
        : rest.includes("FUERZA MAYOR") ? "Con excusa (fuerza mayor)" : rest ? capitalize(original) : undefined;
      return { status: "Con excusa", category: "justificada", ...(detail ? { detail } : {}) };
    }
    if (words.has("FUERZA") && words.has("MAYOR")) return { status: "Fuerza mayor", category: "justificada" };
    if (words.has("COMUNICADO")) return { status: "Comunicado de no asistencia", category: "justificada" };
    if (words.has("SIN") && (words.has("PERMISO") || words.has("EXCUSA"))) return { status: "Sin excusa", category: "sin_excusa", detail: capitalize(original) };
    if (words.has("PERMISO") && words.has("MESA")) return { status: "Permiso de la Mesa Directiva", category: "justificada" };
    if (words.has("EXCUSA") || words.has("PERMISO")) {
      return { status: "Excusa o permiso", category: "justificada", ...(plain === "EXCUSA PERMISO" || plain === "EXCUSA" ? {} : { detail: capitalize(original) }) };
    }
    return null;
  };
  return { labels, category, classify, summarize, describe };
})();
window.CURUL_DATA = {
  people: [
    {
      id: "honorio-henriquez",
      name: "Honorio Henríquez",
      chamber: "senado",
      party: "Sin dato verificado",
      region: "Sin dato verificado",
      photo: null,
      role: "Presidente del Senado en agosto de 2026",
      source: "https://www.camara.gov.co/el-congreso-en-pleno-eligio-a-los-nuevos-magistrados-del-consejo-nacional-electoral/",
      attendance: [],
      votes: []
    },
    {
      id: "nicolas-barguil",
      name: "Nicolás Antonio Barguil Cubillos",
      chamber: "camara",
      party: "Partido Conservador Colombiano",
      region: "Córdoba",
      photo: null,
      role: "Presidente de la Cámara, legislatura 2026–2027",
      source: "https://www.camara.gov.co/representantes/nicolas-antonio-barguil-cubillos/",
      attendance: [],
      votes: []
    },
    {
      id: "simon-molina",
      name: "Simón Molina Gómez",
      chamber: "camara",
      party: "Creemos",
      region: "Antioquia",
      photo: null,
      role: "Primer vicepresidente de la Cámara, legislatura 2026–2027",
      source: "https://www.camara.gov.co/simon-molina-gomez/",
      attendance: [],
      votes: []
    },
    {
      id: "erick-velasco",
      name: "Erick Adrián Velasco Burbano",
      chamber: "camara",
      party: "Coalición Pacto Histórico",
      region: "Nariño",
      photo: null,
      role: "Segundo vicepresidente de la Cámara, legislatura 2026–2027",
      source: "https://poderlegislativo.camara.gov.co/2026/07/23/erick-velasco-liderara-la-oposicion-en-la-mesa-directiva/",
      attendance: [],
      votes: []
    }
  ],
  records: [
    {
      id: "choco-megadiverso-comunicado-2026-12-05",
      category: "proyecto",
      title: "Chocó, territorio megadiverso",
      subtitle: "Proyecto 254 de 2026 Cámara · informado el 5 de diciembre de 2026",
      date: "2026-12-05",
      dateLabel: "Comunicado del",
      status: "Aprobado en primer debate según comunicado",
      agency: "Cámara de Representantes",
      body: "Cámara de Representantes",
      detail: "La Cámara informó que la iniciativa para proteger la riqueza natural y cultural del Chocó avanzó con aprobación en primer debate. La fecha indicada corresponde al comunicado, que no precisa la fecha de la votación.",
      source: "https://www.camara.gov.co/choco-territorio-megadiverso-avanza-iniciativa-para-proteger-su-riqueza-natural-y-cultural/",
      sourceLabel: "Prensa Cámara",
      projectRef: "PL 254/2026 Cámara",
      aliases: ["Chocó", "territorio megadiverso", "riqueza natural y cultural"],
      references: [
        { label: "Expediente del proyecto en Cámara", url: "https://www.camara.gov.co/choco-territorio-megadiverso/" }
      ]
    },
    {
      id: "ley-2642-adicion-presupuestal-2026",
      category: "proyecto",
      title: "Adición al Presupuesto General de la Nación de 2026",
      subtitle: "Ley 2642 del 1 de diciembre de 2026",
      date: "2026-12-01",
      dateLabel: "Sancionada el",
      status: "Sancionada",
      agency: "Presidencia de la República",
      body: "Gobierno nacional",
      detail: "La Ley 2642 del 1 de diciembre de 2026 incorporó una adición al presupuesto de la vigencia fiscal 2026. Consulta el texto firmado para conocer las disposiciones y sus valores.",
      source: "https://dapre.presidencia.gov.co/normativa/normativa/LEY%20No.%202642%20DEL%2001%20DE%20DICIEMBRE%20DE%202026.pdf",
      sourceLabel: "Ley firmada · Presidencia",
      projectRef: "PL 401/2026 Cámara · 280/2026 Senado",
      aliases: ["adición presupuestal", "presupuesto 2026", "Colombia Mayor"],
      references: [
        { label: "Aprobación previa en Senado · Prensa Senado", url: "https://www.senado.gov.co/index.php/el-senado/noticias/7768-senado-aprobo-adicion-al-presupuesto-con-recursos-para-colombia-mayor" }
      ]
    },
    {
      id: "rescate-articulado-2026-12-04",
      category: "votacion",
      title: "Ley de Rescate Económico",
      subtitle: "Proyecto 477 de 2026 Cámara y 328 de 2026 Senado",
      date: "2026-12-04",
      status: "Aprobado en primer debate · pendiente de plenarias",
      agency: "Congreso de la República",
      body: "Comisiones económicas conjuntas del Senado y la Cámara",
      detail: "Las comisiones terceras y cuartas conjuntas aprobaron el articulado por bloques durante la madrugada del 4 de diciembre, según el Senado. El proyecto continúa su trámite en las plenarias de ambas corporaciones.",
      source: "https://www.senado.gov.co/index.php/el-senado/noticias/7806-ley-de-rescate-economico-pasa-a-plenarias-de-senado-y-camara",
      sourceLabel: "Prensa Senado",
      projectRef: "PL 477/2026 Cámara · 328/2026 Senado",
      aliases: ["reforma tributaria", "reforma fiscal", "ley de financiamiento", "rescate económico"],
      references: [
        { label: "Expediente del proyecto en Cámara", url: "https://www.camara.gov.co/ley-rescate-economico/" },
        { label: "Información de prensa de la Cámara", url: "https://www.camara.gov.co/la-proxima-semana-definitiva-para-la-ley-de-rescate-economico/" }
      ]
    },
    {
      id: "rescate-ponencia-2026-12-03",
      category: "votacion",
      title: "Ponencia mayoritaria de la Ley de Rescate Económico",
      subtitle: "Proyecto 477 de 2026 Cámara y 328 de 2026 Senado",
      date: "2026-12-03",
      status: "Ponencia mayoritaria aprobada",
      agency: "Congreso de la República",
      body: "Comisiones económicas conjuntas del Senado y la Cámara",
      detail: "Las comisiones económicas conjuntas aprobaron la ponencia mayoritaria para primer debate, según la información publicada por el Senado. Esta votación es anterior a la aprobación del articulado.",
      source: "https://www.senado.gov.co/index.php/el-senado/noticias/7803-comisiones-aprueban-ponencia-mayoritaria-del-rescate-economico",
      sourceLabel: "Prensa Senado",
      projectRef: "PL 477/2026 Cámara · 328/2026 Senado",
      aliases: ["reforma tributaria", "reforma fiscal", "ley de financiamiento", "rescate económico"],
      references: [
        { label: "Expediente del proyecto en Cámara", url: "https://www.camara.gov.co/ley-rescate-economico/" }
      ]
    },
    {
      id: "regalias-sancion-reporte-2026-12-03",
      category: "proyecto",
      title: "Presupuesto de regalías 2027–2028 pasa a sanción presidencial",
      subtitle: "Reporte institucional del 3 de diciembre de 2026",
      date: "2026-12-03",
      status: "Remitido para sanción presidencial según Cámara",
      agency: "Cámara de Representantes",
      body: "Plenarias del Senado y la Cámara",
      detail: "La Cámara informó el 3 de diciembre que las plenarias de ambas corporaciones aprobaron el presupuesto del Sistema General de Regalías para 2027–2028 y que el proyecto pasa a sanción presidencial. La fecha corresponde al comunicado institucional.",
      source: "https://www.camara.gov.co/a-sancion-presidencial-el-presupuesto-bianual-de-regalias-2027-2028/",
      sourceLabel: "Prensa Cámara",
      projectRef: "PL 422/2026 Cámara · 290/2026 Senado",
      aliases: ["presupuesto de regalías", "sistema general de regalías", "regalías"],
      references: [
        { label: "Expediente del proyecto en Cámara", url: "https://www.camara.gov.co/presupuesto-del-sistema-general-de-regalias/" }
      ]
    },
    {
      id: "regalias-senado-2026-12-02",
      category: "votacion",
      title: "Presupuesto del Sistema General de Regalías 2027–2028",
      subtitle: "Proyecto 422 de 2026 Cámara y 290 de 2026 Senado",
      date: "2026-12-02",
      status: "Aprobado en plenaria del Senado",
      agency: "Senado de la República",
      body: "Plenaria del Senado",
      metrics: [
        { label: "Votos por el sí", value: "54" },
        { label: "Votos por el no", value: "11" }
      ],
      detail: "La plenaria del Senado aprobó el presupuesto de regalías para el bienio 2027–2028 con 54 votos por el sí y 11 por el no, según prensa del Senado. Consulta el texto institucional para el alcance y el estado de su trámite.",
      source: "https://www.senado.gov.co/index.php/el-senado/noticias/7796-senado-aprobo-27-5-billones-de-regalias-para-los-anos-2027-y-2028",
      sourceLabel: "Prensa Senado",
      projectRef: "PL 422/2026 Cámara · 290/2026 Senado",
      aliases: ["presupuesto de regalías", "sistema general de regalías", "regalías"],
      references: [
        { label: "Ponencia para segundo debate del 18 de noviembre", url: "https://www.camara.gov.co/wp-content/uploads/2026/11/proyectos-ley/publicaciones/proyecto-36474/Ponencia-Positiva-2do-Dte-PL.-422-2026C-SGR.pdf" },
        { label: "Informe posterior sobre el trámite · Prensa Cámara", url: "https://www.camara.gov.co/a-sancion-presidencial-el-presupuesto-bianual-de-regalias-2027-2028/" }
      ]
    },
    {
      id: "paridad-altas-cortes-2026-12-01",
      category: "votacion",
      title: "Ponencia sobre paridad de género en las altas cortes",
      subtitle: "Comisión Primera de la Cámara",
      date: "2026-12-01",
      status: "Ponencia mayoritaria aprobada",
      agency: "Cámara de Representantes",
      body: "Comisión Primera de la Cámara",
      metrics: [
        { label: "Votos a favor", value: "34" },
        { label: "Votos en contra", value: "0" }
      ],
      detail: "La Comisión Primera aprobó la ponencia mayoritaria con 34 votos a favor y ninguno en contra, según prensa de la Cámara. Al publicarse la información estaba pendiente la discusión del articulado.",
      source: "https://www.camara.gov.co/comision-primera-aprueba-ponencia-que-otorga-paridad-de-genero-en-las-altas-cortes/",
      sourceLabel: "Prensa Cámara",
      aliases: ["paridad de género", "altas cortes", "igualdad de género"]
    },
    {
      id: "cuidado-acta-17-2026",
      category: "votacion",
      title: "Ponencia sobre el derecho fundamental al cuidado",
      subtitle: "Comisión Primera de la Cámara · Acta 17",
      date: "2026-10-27",
      status: "Ponencia aprobada en primer debate",
      agency: "Cámara de Representantes",
      detail: "Votación de la Comisión Primera Constitucional Permanente (39 integrantes), no de la plenaria. La secretaría declaró 27 votos por el sí (26 de plataforma y 1 manual) y 5 por el no; votaron 32 de 39. La lista nominal de la página 47 suma 25 «sí» más el voto manual: el acta tiene 1 voto de diferencia. Consulta las páginas 46 a 48 del acta para verificar el registro nominal y el resultado.",
      source: "https://www.camara.gov.co/wp-content/uploads/2026/11/actas/243213/ACTA-No.-17-DEL-27-DE-OCTUBRE-DE-2026.pdf#page=47"
    },
    {
      id: "cne-2026",
      category: "votacion",
      title: "Elección de magistrados del Consejo Nacional Electoral",
      subtitle: "Congreso en pleno · período 2026–2030",
      date: "2026-08-25",
      status: "Elección realizada",
      agency: "Cámara de Representantes",
      detail: "La Cámara informó que participaron 177 representantes y 97 senadores en la elección. Consulta el artículo para conocer el alcance de la información publicada.",
      source: "https://www.camara.gov.co/el-congreso-en-pleno-eligio-a-los-nuevos-magistrados-del-consejo-nacional-electoral/"
    },
    {
      id: "regalias-422-2026",
      category: "proyecto",
      title: "Presupuesto del Sistema General de Regalías 2027–2028",
      subtitle: "Proyecto 422 de 2026 Cámara y 290 de 2026 Senado",
      date: "2026-11-18",
      status: "Ponencia positiva para segundo debate",
      agency: "Cámara de Representantes",
      detail: "Documento de ponencia radicado el 18 de noviembre de 2026. El estado corresponde a ese documento y puede haber cambiado posteriormente.",
      source: "https://www.camara.gov.co/wp-content/uploads/2026/11/proyectos-ley/publicaciones/proyecto-36474/Ponencia-Positiva-2do-Dte-PL.-422-2026C-SGR.pdf"
    },
    {
      id: "control-seguridad-2026",
      category: "control",
      title: "Debate de control político sobre seguridad y orden público",
      subtitle: "Comisión Segunda · Acta 11",
      date: "2026-09-29",
      status: "En trámite según registro",
      agency: "Cámara de Representantes",
      detail: "Registro incluido en el perfil oficial del representante Simón Molina Gómez, bajo la sección de control político.",
      source: "https://www.camara.gov.co/simon-molina-gomez/"
    },
    {
      id: "balance-pnd-2025",
      category: "plan",
      title: "Balance de resultados del Plan Nacional de Desarrollo 2022–2026",
      subtitle: "Seguimiento a 228 indicadores sectoriales · corte al 31 de diciembre de 2025",
      date: "2025-12-31",
      status: "Balance histórico",
      agency: "Departamento Nacional de Planeación · Sinergia",
      metrics: [
        { label: "Avance promedio frente a las metas del cuatrienio", value: "70,1 %" },
        { label: "Avance promedio frente a las metas de 2025", value: "75,8 %" }
      ],
      detail: "El balance de Sinergia presenta el promedio de avance de 228 indicadores sectoriales con corte al 31 de diciembre de 2025. Consulta la página 11 para las cifras y su metodología. Corresponde al plan 2022–2026.",
      source: "https://colaboracion.dnp.gov.co/sites/CDDNP/Sinergia/2026/Balance_de_resultados_2025_web.pdf#page=11"
    },
    {
      id: "inversion-tic-dnp-2025",
      category: "inversion",
      title: "Fortalecimiento de las TIC para los objetivos del DNP",
      subtitle: "Proyecto BPIN 2022011000029 · corte al 31 de julio de 2025",
      date: "2025-07-31",
      status: "Seguimiento histórico",
      agency: "Departamento Nacional de Planeación",
      metrics: [
        { label: "Avance físico del horizonte 2022–2028", value: "58 %" },
        { label: "Avance financiero obligado del horizonte 2022–2028", value: "44 %" }
      ],
      detail: "El informe consolidado presenta indicadores físicos y financieros del proyecto con horizonte 2022–2028. Las cifras corresponden al corte del 31 de julio de 2025. Consulta las páginas 37 y 38 del informe para el alcance de cada indicador.",
      source: "https://colaboracion.dnp.gov.co/CDT/DNP/Inf_Consolidado%20Proyectos%202025.pdf#page=37"
    },
    {
      id: "bases-pnd-2026-2030",
      category: "plan",
      title: "Bases del Plan Nacional de Desarrollo 2026–2030",
      subtitle: "Documento de bases y participación territorial",
      date: "2026-11-13",
      status: "Bases presentadas",
      agency: "Departamento Nacional de Planeación",
      detail: "El DNP publica las bases del plan y la información de sus encuentros regionales. La página y el documento permiten seguir la formulación.",
      source: "https://www.dnp.gov.co/plan-nacional-desarrollo/pnd-2026-2030"
    },
    {
      id: "mapa-inversiones",
      category: "inversion",
      title: "Mapa Inversiones",
      subtitle: "Proyectos de inversión pública por territorio",
      status: "Consulta pública",
      agency: "Departamento Nacional de Planeación",
      detail: "Herramienta para consultar proyectos de inversión pública y su información territorial. La disponibilidad de los datos depende de la fuente oficial.",
      source: "https://mapainversiones.dnp.gov.co/Home/AcercaDeMapaInversiones"
    },
    {
      id: "contrato-sda-20261166",
      category: "contrato",
      title: "Servicios de modelación atmosférica",
      subtitle: "Secretaría Distrital de Ambiente · SDA-CPS-20261166",
      date: "2026-01-22",
      status: "Modificado según SECOP II",
      agency: "Secretaría Distrital de Ambiente",
      metrics: [
        { label: "Valor del contrato (COP)", value: "$132.201.000" }
      ],
      detail: "Contrato CO1.PCCNTR.9005974 sobre servicios de simulación, verificación y evaluación de modelos atmosféricos locales y regionales. Fecha de firma: 22 de enero de 2026. Consulta el registro oficial para conocer sus condiciones y estado actualizado.",
      source: "https://www.datos.gov.co/resource/jbjy-vk9h.json?id_contrato=CO1.PCCNTR.9005974"
    },
    {
      id: "secop-ii",
      category: "contrato",
      title: "Contratos electrónicos de SECOP II",
      subtitle: "Conjunto de datos abiertos de contratación pública",
      status: "Consulta pública",
      agency: "Colombia Compra Eficiente",
      detail: "Acceso al catálogo oficial de conjuntos de datos de contratación, incluido SECOP II. Consulta el registro original para verificar valores, partes y estado.",
      source: "https://operaciones.colombiacompra.gov.co/transparencia/conjuntos-de-datos-abiertos"
    }
  ],
  sources: [
    {
      id: "salon-eliptico",
      title: "El Salón Elíptico",
      agency: "Cámara de Representantes",
      category: "Congreso",
      description: "Mapa institucional del Salón Elíptico y la asignación de curules de la Cámara.",
      url: "https://www.camara.gov.co/salon-eliptico-3/"
    },
    {
      id: "senado-datos",
      title: "Datos abiertos del Senado",
      agency: "Senado de la República",
      category: "Congreso",
      description: "Registros públicos de proyectos, intervenciones y votaciones.",
      url: "https://app.senado.gov.co/open_data/"
    },
    {
      id: "camara-asistencia",
      title: "Asistencia a plenarias de la Cámara",
      agency: "Cámara de Representantes",
      category: "Congreso",
      description: "Archivos por período con asistencia y ausencias con o sin excusa.",
      url: "https://www.camara.gov.co/transparencia/datos-abiertos/seccion-de-datos-abiertos/asistencia-honorables-representantes-a-las-sesiones-plenarias/"
    },
    {
      id: "camara-composicion",
      title: "Composición de la Cámara 2026–2030",
      agency: "Cámara de Representantes",
      category: "Congreso",
      description: "Listado institucional de representantes elegidos.",
      url: "https://www.camara.gov.co/representantes-a-la-camara-elegidos-para-el-periodo-legislativo-2026-2030-2/"
    },
    {
      id: "dnp-bases",
      title: "Bases del Plan Nacional de Desarrollo",
      agency: "Departamento Nacional de Planeación",
      category: "Gobierno",
      description: "Documentos y participación en la formulación del plan 2026–2030.",
      url: "https://www.dnp.gov.co/plan-nacional-desarrollo/pnd-2026-2030"
    },
    {
      id: "sinergia",
      title: "Sinergia",
      agency: "Departamento Nacional de Planeación",
      category: "Gobierno",
      description: "Seguimiento oficial a indicadores de planes de desarrollo, incluidos períodos anteriores.",
      url: "https://sinergia.dnp.gov.co/pnd/Paginas/default.aspx"
    },
    {
      id: "inversiones-dnp",
      title: "Mapa Inversiones",
      agency: "Departamento Nacional de Planeación",
      category: "Inversión",
      description: "Consulta de proyectos de inversión pública por territorio.",
      url: "https://mapainversiones.dnp.gov.co/Home/AcercaDeMapaInversiones"
    },
    {
      id: "secop-datos",
      title: "Conjuntos de datos de contratación",
      agency: "Colombia Compra Eficiente",
      category: "Contratación",
      description: "Catálogo de datos abiertos de compras y contratación pública.",
      url: "https://operaciones.colombiacompra.gov.co/transparencia/conjuntos-de-datos-abiertos"
    }
  ]
};

/* Fechas de corte derivadas de los propios registros (no editar a mano). */
(() => {
  const data = window.CURUL_DATA;
  const day = (value) => (/^\d{4}-\d{2}-\d{2}$/.test(String(value || "")) ? String(value) : "");
  const latest = (items) => items.map((item) => day(item.date)).filter(Boolean).sort().pop() || "";
  const from = (host) => (data.records || []).filter((item) => new RegExp(`//(www\\.)?${host}/`).test(String(item.source || "")));
  data.updated = latest(data.records || []);
  data.checkedAt = data.updated;
  data.recentCoverage = [
    { chamber: "Cámara", dataset: "Registros curados de la Cámara", through: latest(from("camara\\.gov\\.co")), description: "Fecha del registro curado más reciente con fuente de la Cámara." },
    { chamber: "Senado", dataset: "Registros curados del Senado", through: latest(from("senado\\.gov\\.co")), description: "Fecha del registro curado más reciente con fuente del Senado; los posteriores llegan por la consulta en línea." },
  ];
})();
