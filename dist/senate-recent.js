(function () {
  'use strict';

  const endpoint = 'https://app.senado.gov.co/backend/api/public/v1/votes';
  // Fecha hasta la que los registros publicados cubren al Senado: se deriva de los datos (igual que curatedThrough
  // en app.js), no se escribe a mano. Los registros en vivo posteriores a esta fecha se muestran como recientes.
  const snapshotCutoff = (() => {
    const day = value => (/^\d{4}-\d{2}-\d{2}$/.test(String(value || '')) ? String(value) : '');
    const data = window.CURUL_DATA || {};
    const dates = (data.records || []).map(item => day(item.date)).filter(Boolean).sort();
    return day((data.recentCoverage || []).find(item => item.chamber === 'Senado')?.through)
      || dates.pop()
      || day(window.CURUL_COVERAGE?.through?.senado)
      || '';
  })();
  const timeoutMs = 6000;
  let pending = null;

  function localToday() {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Bogota', year: 'numeric', month: '2-digit', day: '2-digit',
    }).formatToParts(new Date());
    const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
    return `${values.year}-${values.month}-${values.day}`;
  }

  function previousDate(day, offset) {
    const date = new Date(`${day}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() - offset);
    return date.toISOString().slice(0, 10);
  }

  function validDate(day) {
    if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
    const parsed = new Date(`${day}T00:00:00Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === day;
  }

  function safeId(value) {
    const text = String(value ?? '');
    return /^\d{1,20}$/.test(text) ? text : null;
  }

  function feedUrl(start, end) {
    const query = new URLSearchParams({ format: 'json', start_at: start, end_at: end });
    return `${endpoint}?${query}`;
  }

  async function fetchRecent() {
    const end = localToday();
    const start = previousDate(end, 6);
    const controller = new AbortController();
    let timeout;
    try {
      const deadline = new Promise((_, reject) => {
        timeout = setTimeout(() => {
          controller.abort();
          reject(new Error('La consulta excedió el tiempo de espera'));
        }, timeoutMs);
      });
      const request = (async () => {
        const response = await fetch(feedUrl(start, end), { signal: controller.signal });
        if (!response.ok) throw new Error('La fuente no respondió correctamente');
        const rows = await response.json();
        if (!Array.isArray(rows)) throw new Error('Formato de fuente inesperado');
        const grouped = new Map();
        let latestDate = null;
        for (const row of rows) {
          if (!row || typeof row !== 'object') continue;
          const date = row.created_at;
          const projectId = safeId(row.project_id);
          const plenaryId = safeId(row.plenary_id);
          const title = typeof row.project_name === 'string' ? row.project_name.trim() : '';
          const vote = typeof row.vote === 'string' ? row.vote.trim().toLowerCase() : '';
          if (!validDate(date) || date < start || date > end || !projectId || !plenaryId ||
              !title || title.length > 500 || !['si', 'sí', 'no'].includes(vote)) continue;
          if (!latestDate || date > latestDate) latestDate = date;
          if (date <= snapshotCutoff) continue;
          const key = `${date}-${plenaryId}-${projectId}`;
          if (grouped.has(key)) continue;
          grouped.set(key, {
            id: `senado-reciente-${key}`,
            category: 'votacion',
            date,
            title,
            subtitle: 'Actividad nominal en plenaria',
            status: 'Votos nominales publicados',
            body: 'Plenaria del Senado',
            agency: 'Senado de la República',
            detail: 'La fuente publica registros nominales asociados a este proyecto y sesión. Consulta la fuente para revisar el detalle. Estos registros no identifican por sí solos la proposición ni el resultado definitivo.',
            source: feedUrl(date, date),
            sourceLabel: 'Registro nominal · Mi Senado',
          });
        }
        const records = [...grouped.values()].sort((a, b) => b.date.localeCompare(a.date) || a.title.localeCompare(b.title, 'es'));
        return { status: 'ok', records, latestDate };
      })();
      return await Promise.race([request, deadline]);
    } catch (_) {
      return { status: 'unavailable', records: [], latestDate: null };
    } finally {
      clearTimeout(timeout);
    }
  }

  window.CURUL_SENATE_RECENT = {
    load() {
      if (!pending) pending = fetchRecent().finally(() => { pending = null; });
      return pending;
    },
  };
}());
