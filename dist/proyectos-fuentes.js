(() => {
  'use strict';

  const lifetime = 30 * 60 * 1000;
  const timeoutMs = 16000;
  const prefix = 'curul.proyectos.consulta.v1:';
  const senateVotes = 'https://app.senado.gov.co/backend/api/public/v1/votes';

  function isDate(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '')) return false;
    const parsed = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  }

  function colombiaToday() {
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
    const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
    return `${values.year}-${values.month}-${values.day}`;
  }

  function priorDate(day, days) {
    const result = new Date(`${day}T00:00:00Z`);
    result.setUTCDate(result.getUTCDate() - days);
    return result.toISOString().slice(0, 10);
  }

  function normalize(value) {
    return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('es');
  }

  function validResponse(value) {
    return value && typeof value === 'object' && Array.isArray(value.items) &&
      value.items.every((item) => item && typeof item === 'object' && typeof item.title === 'string' && item.title.trim()) &&
      typeof value.hasMore === 'boolean';
  }

  function readCache(key) {
    try {
      const entry = JSON.parse(localStorage.getItem(prefix + key) || 'null');
      return entry && Number.isFinite(entry.savedAt) && entry.savedAt <= Date.now() && validResponse(entry.data) ? entry : null;
    } catch { return null; }
  }

  function writeCache(key, data) {
    try {
      const keys = Object.keys(localStorage).filter((name) => name.startsWith(prefix));
      if (keys.length >= 24) localStorage.removeItem(keys[0]);
      localStorage.setItem(prefix + key, JSON.stringify({ savedAt: Date.now(), data }));
    } catch { /* Browser storage can be unavailable; the current response is still usable. */ }
  }

  async function getJson(url, signal) {
    if (signal?.aborted) throw new DOMException('Consulta cancelada', 'AbortError');
    const controller = new AbortController();
    const abort = () => controller.abort();
    signal?.addEventListener('abort', abort, { once: true });
    const timeout = setTimeout(abort, timeoutMs);
    try {
      const response = await fetch(url, { signal: controller.signal, headers: { Accept: 'application/json' } });
      if (!response.ok) throw new Error(`La fuente respondió ${response.status}`);
      return await response.json();
    } catch (error) {
      if (signal?.aborted) throw new DOMException('Consulta cancelada', 'AbortError');
      if (controller.signal.aborted) throw new Error('La fuente tardó demasiado');
      throw error;
    } finally {
      clearTimeout(timeout);
      signal?.removeEventListener('abort', abort);
    }
  }

  async function senateActivity({ query, page, signal }) {
    const end = colombiaToday();
    const start = priorDate(end, 13);
    const parameters = new URLSearchParams({ format: 'json', start_at: start, end_at: end });
    const url = `${senateVotes}?${parameters}`;
    const rows = await getJson(url, signal);
    if (!Array.isArray(rows)) throw new Error('Formato inesperado del Senado');
    const byProject = new Map();
    for (const row of rows) {
      const id = String(row?.project_id || '');
      const title = typeof row?.project_name === 'string' ? row.project_name.trim() : '';
      const day = String(row?.created_at || '').slice(0, 10);
      const vote = normalize(row?.vote);
      if (!/^\d{1,20}$/.test(id) || !title || title.length > 500 || !isDate(day) || day < start || day > end || !['si', 'no'].includes(vote)) continue;
      const current = byProject.get(id);
      if (!current || day > current.date) {
        const dayParameters = new URLSearchParams({ format: 'json', start_at: day, end_at: day });
        byProject.set(id, { id, title, number: '', otherNumber: '', state: 'Votación nominal registrada', author: '', legislature: '', type: '', url: `${senateVotes}?${dayParameters}`, date: day });
      }
    }
    const matches = [...byProject.values()].filter((item) => normalize(item.title).includes(normalize(query)))
      .sort((a, b) => b.date.localeCompare(a.date) || a.title.localeCompare(b.title, 'es'));
    const offset = (page - 1) * 10;
    return {
      items: matches.slice(offset, offset + 10), total: matches.length, hasMore: matches.length > offset + 10,
      checkedAt: new Date().toISOString(), source: url,
      latestAt: matches.reduce((last, item) => !last || item.date > last ? item.date : last, null),
      coverage: `Proyectos con votaciones nominales publicadas en los últimos 14 días (${start} a ${end}). La búsqueda de esta fuente consulta títulos.`,
      kind: 'senate-votes',
    };
  }

  // Copia del catálogo de la legislatura vigente que deja la actualización diaria
  // (scripts/datos_estaticos.py), para el sitio publicado, donde no hay servidor local.
  let catalogPromise = null;
  async function staticCatalog({ chamber, query, page, signal }) {
    if (!catalogPromise) catalogPromise = getJson(new URL('proyectos-catalogo.json', location.href).href, signal).catch((error) => { catalogPromise = null; throw error; });
    const all = await catalogPromise;
    const part = all && all[chamber];
    if (!part || !Array.isArray(part.items) || !part.items.length) throw new Error('Catálogo no disponible');
    const term = normalize(query);
    const matches = term
      ? part.items.filter((item) => normalize([item.title, item.number, item.otherNumber, item.author].join(' ')).includes(term))
      : part.items;
    const offset = (page - 1) * 10;
    return {
      items: matches.slice(offset, offset + 10), total: matches.length, hasMore: matches.length > offset + 10,
      checkedAt: part.checkedAt || all.generatedAt, source: part.source, latestAt: null,
      coverage: part.coverage || 'Catálogo oficial.',
      kind: 'catalog', published: true,
    };
  }

  async function load(options = {}) {
    const chamber = options.chamber === 'senado' ? 'senado' : 'camara';
    const query = String(options.query || '').trim().replace(/[\u0000-\u001f]/g, ' ').slice(0, 100);
    const page = Math.max(1, Math.min(1000, Math.floor(Number(options.page) || 1)));
    const key = JSON.stringify({ chamber, query, page });
    const cached = readCache(key);
    if (!options.force && cached && Date.now() - cached.savedAt < lifetime) return { ...cached.data, state: 'cached' };
    try {
      const url = new URL(`/api/curul/proyectos/${chamber}`, location.origin);
      url.searchParams.set('page', String(page));
      if (query) url.searchParams.set('q', query);
      let data;
      try {
        data = await getJson(url.href, options.signal);
        if (!validResponse(data)) throw new Error('Formato inesperado del catálogo');
        data = { ...data, kind: 'catalog' };
      } catch (error) {
        if (options.signal?.aborted) throw error;
        try {
          data = await staticCatalog({ chamber, query, page, signal: options.signal });
        } catch (staticError) {
          if (options.signal?.aborted) throw staticError;
          if (chamber !== 'senado') throw error;
          data = await senateActivity({ query, page, signal: options.signal });
        }
      }
      if (!validResponse(data)) throw new Error('Datos incompletos');
      writeCache(key, data);
      return { ...data, state: data.state === 'cached' ? 'cached' : 'live' };
    } catch (error) {
      if (options.signal?.aborted) throw error;
      if (cached) return { ...cached.data, state: 'cached' };
      throw error;
    }
  }

  window.CURUL_PROJECTS_LIVE = { load };
})();
