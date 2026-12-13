// Consultas territoriales del mapa directamente a Datos Abiertos Colombia (datos.gov.co).
// Es el equivalente en el navegador de scripts/territorio.py y scripts/avance_territorial.py,
// para el sitio estático (Cloudflare Pages), donde no existe /api/curul/territorio/.
// Mismas consultas, mismos campos y mismo formato de respuesta que el servidor local.
(() => {
  const PORTAL = 'https://www.datos.gov.co';
  const DNP = 'u3qu-swda';
  const SECOP = 'jbjy-vk9h';
  const LOCALIZACION = 'xikz-44ja';
  const SEGUIMIENTO = '7mxf-bp6x';
  const PAGE_SIZE = 15;
  const CODIGO = /^[0-9]{2}(?:[0-9]{3})?$/;

  const hoyBogota = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const anioBogota = () => Number(hoyBogota().slice(0, 4));

  async function leer(url) {
    const response = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!response.ok) throw new Error('unavailable');
    return response.json();
  }

  async function consulta(dataset, statement) {
    const rows = await leer(`${PORTAL}/resource/${dataset}.json?` + new URLSearchParams({ $query: statement }));
    if (!Array.isArray(rows)) throw new Error('unavailable');
    return rows;
  }

  // Fecha de actualización del conjunto (rowsUpdatedAt), guardada 30 minutos.
  const fechas = new Map();
  async function actualizado(dataset) {
    const previa = fechas.get(dataset);
    if (previa && Date.now() - previa.t < 1800000) return previa.dia;
    try {
      const meta = await leer(`${PORTAL}/api/views/${dataset}.json`);
      const dia = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(meta.rowsUpdatedAt * 1000));
      fechas.set(dataset, { t: Date.now(), dia });
      return dia;
    } catch (_) {
      return null;
    }
  }

  const dinero = (value) => {
    if (value == null) return null;
    const amount = Number(value);
    return Number.isFinite(amount) ? amount : null;
  };
  const suma = (records, key) => {
    const values = records.map((r) => r[key]).filter((v) => v != null);
    return values.length ? values.reduce((a, b) => a + b, 0) : null;
  };
  const sql = (texto) => String(texto).replace(/'/g, "''");

  async function inversion(code, year) {
    const field = code.length === 2 ? 'codigodepartamento' : 'codigomunicipio';
    const rows = await consulta(DNP,
      'select vigencia,sectorproyecto,sum(valorvigente::number) as budget,sum(valorpagado::number) as paid ' +
      `where ${field}='${code}' and vigencia in ('${year}','${year - 1}','${year - 2}') ` +
      'group by vigencia,sectorproyecto order by vigencia desc, paid desc limit 1000');
    const period = rows.length ? rows[0].vigencia : null;
    const records = rows.filter((row) => row.vigencia === period).map((row) => ({
      titulo: row.sectorproyecto || 'Sin sector publicado',
      valor: dinero(row.budget),
      pagado: dinero(row.paid),
    }));
    let alcance = period
      ? `DNP · Vigencia ${period}. Presupuesto vigente y pagos regionalizados por sector.`
      : `DNP · Sin registros regionalizados de ${year - 2} a ${year}.`;
    if (code.length === 2) alcance += ' Incluye las partidas departamentales sin municipio específico.';
    return { registros: records, total: records.length, vigencia: period,
      presupuesto: suma(records, 'valor'), pagado: suma(records, 'pagado'), alcance };
  }

  // SECOP II publica departamento y ciudad con mayúscula inicial ("Antioquia", "San Andrés").
  const CONECTORES = new Set(['de', 'del', 'y', 'la', 'las', 'los', 'el']);
  const titulo = (palabra) => palabra.replace(/(^|[^a-záéíóúüñ])([a-záéíóúüñ])/g, (_, a, b) => a + b.toUpperCase());
  const lugar = (nombre) => nombre.toLowerCase().split(/\s+/).filter(Boolean)
    .map((part, index) => (index && CONECTORES.has(part) ? part : titulo(part))).join(' ');
  const ESPECIALES = { '11': 'Distrito Capital de Bogotá', '11001': 'Bogotá',
    '88': 'San Andrés, Providencia y Santa Catalina', '13001': 'Cartagena', '76001': 'Cali', '05001': 'Medellín' };

  // SECOP no escribe los municipios de forma uniforme: con o sin tildes («Itagui»), conectores en
  // mayúscula («Guadalajara De Buga») o el nombre corto («Cúcuta»). Se consultan todas las variantes.
  const ALIAS_SECOP = { '54001': ['Cúcuta'], '19548': ['Piendamó'], '68406': ['Lebríja'], '13838': ['Turbaná'],
    '05042': ['Santafé De Antioquia'], '05237': ['Don Matías'], '52835': ['Tumaco'], '73443': ['Mariquita'],
    '13468': ['Mompós'], '05674': ['San Vicente'], '05647': ['San Andrés'], '18094': ['Belén De Los Andaquies'] };
  const sinTildes = (texto) => texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').normalize('NFC');
  function variantes(nombre) {
    const conectores = lugar(nombre);
    const todo = titulo(nombre.toLowerCase().replace(/\s+/g, ' ').trim());
    return [...new Set([conectores, todo, sinTildes(conectores), sinTildes(todo)])];
  }

  function ubicacion(code, nombres) {
    const depto = code.slice(0, 2);
    const nombreDepto = ESPECIALES[depto] || (nombres.get(depto) ? lugar(nombres.get(depto)) : null);
    if (!nombreDepto) throw new Error('unavailable');
    let clause = `departamento='${sql(nombreDepto)}'`;
    if (code.length === 5) {
      const ciudades = ESPECIALES[code] ? [ESPECIALES[code]] : nombres.get(code) ? variantes(nombres.get(code)) : null;
      if (!ciudades) throw new Error('unavailable');
      clause += ` and ciudad in (${[...ciudades, ...(ALIAS_SECOP[code] || [])].map((c) => `'${sql(c)}'`).join(',')})`;
    }
    return clause;
  }

  async function contratos(kind, code, year, page, nombres) {
    const works = kind === 'obras';
    const firstYear = works ? year - 2 : year;
    let condition = ubicacion(code, nombres);
    if (works) condition += " and tipo_de_contrato='Obra'";
    const rows = await consulta(SECOP,
      'select id_contrato,referencia_del_contrato,fecha_de_firma,nombre_entidad,' +
      'objeto_del_contrato,descripcion_del_proceso,proveedor_adjudicado,valor_del_contrato,' +
      'valor_pagado,estado_contrato,urlproceso,fecha_de_fin_del_contrato ' +
      `where ${condition} and fecha_de_firma >= '${firstYear}-01-01' ` +
      `and fecha_de_firma < '${year + 1}-01-01' order by fecha_de_firma desc,id_contrato ` +
      `limit ${PAGE_SIZE + 1} offset ${(page - 1) * PAGE_SIZE}`);
    const records = rows.slice(0, PAGE_SIZE).map((row) => {
      const link = row.urlproceso;
      return {
        titulo: row.objeto_del_contrato || row.descripcion_del_proceso || row.id_contrato,
        entidad: row.nombre_entidad, referencia: row.referencia_del_contrato,
        proveedor: row.proveedor_adjudicado, valor: dinero(row.valor_del_contrato),
        pagado: dinero(row.valor_pagado), estado: row.estado_contrato,
        fecha: String(row.fecha_de_firma || '').slice(0, 10), fin: String(row.fecha_de_fin_del_contrato || '').slice(0, 10),
        url: link && typeof link === 'object' ? link.url : link,
      };
    });
    const period = works ? `Obras firmadas entre ${firstYear} y ${year}` : `Contratos firmados en ${year}`;
    let alcance = `SECOP II · ${period}, por sede de la entidad contratante. La ejecución puede corresponder a otro lugar.`;
    if (works) alcance += ' Los pagos reflejan ejecución financiera.';
    return { registros: records, total: records.length, hasMore: rows.length > PAGE_SIZE, page, alcance };
  }

  // ---- Avance físico de proyectos del DNP (localización × seguimiento) ----
  const INTERVENCION = /\b(construccion|ampliacion|renovacion|adecuacion|pavimentacion|mejoramiento|rehabilitacion|mantenimiento|reposicion|reconstruccion)\b/;
  const INFRAESTRUCTURA = /\b(vias?|vial(?:es)?|puentes?|pavimentos?|carreteras?|calles?|acueductos?|alcantarillado|hospital(?:es)?|escuelas?|colegios?|sedes? educativas?|parques?|canchas?|escenarios deportivos|viviendas?|placa huella|andenes|polideportivos?|metrocable|tuneles?|tunel|infraestructura (?:fisica|de transporte|educativa|deportiva|hospitalaria))\b/;
  const plano = (texto) => String(texto || '').normalize('NFKD').replace(/[^\x00-\x7f]/g, '').toLowerCase();
  function esObra(nombre) {
    const texto = plano(nombre);
    if (/\b(estudios?|disenos?|consultoria|interventoria|prefactibilidad)\b/.test(texto)) return false;
    return INTERVENCION.test(texto) && INFRAESTRUCTURA.test(texto);
  }
  const porcentaje = (valor) => {
    const numero = Number(valor);
    return valor != null && valor !== '' && Number.isFinite(numero) && numero >= 0 && numero <= 100 ? Math.round(numero * 100) / 100 : null;
  };

  async function proyectos(code) {
    const campo = code.length === 5 ? 'codigomunicipio' : 'codigodepartamento';
    const periodo = anioBogota() - 3;
    const localizados = await leer(`${PORTAL}/resource/${LOCALIZACION}.json?` + new URLSearchParams({
      $select: 'bpin,nombreproyecto',
      $where: `${campo}='${code}' and bpin >= '${periodo}'`,
      $order: 'bpin desc, codigomunicipio',
      $limit: '1200',
    }));
    const candidatos = new Set();
    for (const registro of localizados) {
      const bpin = registro.bpin || '';
      if (/^[0-9A-Za-z]{6,30}$/.test(bpin) && esObra(registro.nombreproyecto)) {
        candidatos.add(`'${bpin}'`);
        if (candidatos.size === 60) break;
      }
    }
    if (!candidatos.size) return [];
    const registros = await leer(`${PORTAL}/resource/${SEGUIMIENTO}.json?` + new URLSearchParams({
      $select: 'bpin,nombreproyecto,horizonte,avancefisico,avancefinanciero',
      $where: `bpin in (${[...candidatos].sort().join(',')})`,
      $order: 'bpin desc',
    }));
    const vistos = new Map();
    for (const registro of registros) {
      const fisico = porcentaje(registro.avancefisico);
      if (fisico == null || vistos.has(registro.bpin)) continue;
      vistos.set(registro.bpin, {
        bpin: registro.bpin, nombre: registro.nombreproyecto, horizonte: registro.horizonte,
        fisico, financiero: porcentaje(registro.avancefinanciero),
        url: `${PORTAL}/resource/${SEGUIMIENTO}.json?bpin=${encodeURIComponent(registro.bpin)}`,
      });
    }
    const parcial = (obra) => (obra.fisico > 0 && obra.fisico < 100 ? 0 : 1);
    return [...vistos.values()].map((obra, i) => [obra, i])
      .sort((a, b) => parcial(a[0]) - parcial(b[0]) || a[1] - b[1]).map(([obra]) => obra).slice(0, 10);
  }

  async function avance(code) {
    const [lista, corte] = await Promise.all([proyectos(code), actualizado(SEGUIMIENTO)]);
    return {
      proyectos: lista,
      fuente: `${PORTAL}/d/${SEGUIMIENTO}`,
      localizacion: `${PORTAL}/d/${LOCALIZACION}`,
      corte,
      nota: 'Selección de hasta 10 proyectos recientes del DNP por nombre y localización, ' +
        'con prioridad a los que reportan avance parcial. El avance corresponde ' +
        'al proyecto completo, no a un tramo municipal ni a un contrato de SECOP. ' +
        'La fecha indica la actualización del conjunto de seguimiento.',
    };
  }

  // kind: inversion | contratos | obras | avance; code: DIVIPOLA de 2 o 5 dígitos;
  // nombres: Map código → nombre oficial (de geo/*.geojson).
  async function load(kind, code, page, nombres) {
    if (!CODIGO.test(code)) throw new Error('unavailable');
    if (kind === 'avance') return avance(code);
    const year = anioBogota();
    const pagina = Math.max(1, Number(page) || 1);
    const dataset = kind === 'inversion' ? DNP : SECOP;
    const [data, fuenteFecha] = await Promise.all([
      kind === 'inversion' ? inversion(code, year) : contratos(kind, code, year, pagina, nombres || new Map()),
      actualizado(dataset),
    ]);
    return { codigo: code, tipo: kind, fuente: `${PORTAL}/d/${dataset}`, fuenteFecha,
      consulta: new Date().toISOString(), ...data };
  }

  window.CURUL_TERRITORIO = { load };
})();
