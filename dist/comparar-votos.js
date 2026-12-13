(() => {
  'use strict';
  const senateSource = 'https://app.senado.gov.co/open_data/';
  const plenarySource = 'https://www.camara.gov.co/secretaria-general/actas-votaciones-y-otros/';
  const cameraSource = 'https://www.camara.gov.co/transparencia/datos-abiertos/seccion-de-datos-abiertos/asistencia-honorables-representantes-a-las-sesiones-plenarias/';
  const normalize = name => String(name || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(Boolean).sort().join(' ');
  async function recentVotes() {
    const cacheKey = 'curul-comparar-votos-v1';
    let cached;
    try { cached = JSON.parse(localStorage.getItem(cacheKey)); } catch (_) {}
    if (cached && Date.now() - cached.checkedAt < 1800000) return cached;
    const end = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    const startDate = new Date(end + 'T12:00:00Z');
    startDate.setUTCDate(startDate.getUTCDate() - 29);
    const start = startDate.toISOString().slice(0, 10);
    const url = `https://app.senado.gov.co/backend/api/public/v1/votes?format=json&start_at=${start}&end_at=${end}`;
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(15000) });
      if (!response.ok) throw new Error('Fuente no disponible');
      const rows = await response.json();
      if (!Array.isArray(rows)) throw new Error('Formato desconocido');
      const result = { rows, checkedAt: Date.now(), source: url };
      try { localStorage.setItem(cacheKey, JSON.stringify(result)); } catch (_) {}
      return result;
    } catch (_) { return cached ? { ...cached, stale: true } : { rows: [], stale: true }; }
  }
  async function cameraVotes() {
    try {
      const response = await fetch('/api/curul/comparar/votos/camara', { signal: AbortSignal.timeout(20000) });
      if (!response.ok) throw new Error('Fuente no disponible');
      const data = await response.json();
      if (!Array.isArray(data.items)) throw new Error('Actas no disponibles');
      return data;
    } catch (_) {
      return { items: [], unavailable: true };
    }
  }
  async function load(people, onPartial) {
    const members = people.map(person => ({ ...person, attendance: [...(person.attendance || [])] }));
    const results = { freshness: {}, recent: { rows: [] }, cameraData: { items: [] } };
    const snapshot = () => summarize(members, results);
    const update = async (key, promise) => {
      results[key] = await promise;
      onPartial?.(snapshot());
    };
    onPartial?.(snapshot());
    const tasks = [];
    if (typeof window.CURUL_CONGRESO_FUENTES?.refreshAttendance === 'function') {
      const attendance = Promise.resolve().then(() => window.CURUL_CONGRESO_FUENTES.refreshAttendance(members));
      tasks.push(update('freshness', attendance));
    }
    if (members.some(person => person.chamber === 'senado')) tasks.push(update('recent', recentVotes()));
    if (members.some(person => person.chamber === 'camara')) tasks.push(update('cameraData', cameraVotes()));
    await Promise.allSettled(tasks);
    return snapshot();
  }
  function summarize(members, { freshness, recent, cameraData }) {
    const selected = members.map(person => ({ ...person, votes: [...(person.votes || [])] }));
    const roster = window.CURUL_COMPARAR_PEOPLE || window.CURUL_COVERAGE?.people || members;
    const representatives = new Map();
    for (const person of roster.filter(item => item.chamber === 'camara')) {
      const key = normalize(person.name);
      representatives.set(key, representatives.has(key) ? null : person.id);
    }
    for (const row of cameraData.items) {
      const { choices, ...vote } = row;
      for (const [name, choice] of Object.entries(choices)) {
        const id = representatives.get(normalize(name));
        const person = selected.find(item => item.id === id);
        if (person) person.votes.push({ ...vote, choice, session: row.date });
      }
    }
    const names = new Map();
    for (const person of roster.filter(item => item.chamber === 'senado')) {
      const key = normalize(person.name);
      names.set(key, (names.get(key) || 0) + 1);
    }
    for (const row of recent.rows) {
      const key = normalize(row.senator_name);
      if (names.get(key) !== 1 || !row.senator_id || !row.plenary_id || !row.project_id || !row.project_name || !row.created_at || !['si', 'sí', 'no'].includes(String(row.vote || '').toLowerCase())) continue;
      const person = selected.find(item => item.chamber === 'senado' && normalize(item.name) === key);
      if (!person) continue;
      const date = String(row.created_at).slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
      const vote = { date, title: String(row.project_name), choice: String(row.vote).toLowerCase() === 'no' ? 'No' : 'Sí', source: recent.source, session: String(row.plenary_id), project: String(row.project_id) };
      if (!person.votes.some(item => item.date === vote.date && String(item.session) === vote.session && String(item.project) === vote.project && item.choice === vote.choice)) person.votes.push(vote);
    }
    const byPerson = {};
    const votes = new Map();
    for (const person of selected) {
      const groups = new Map();
      for (const row of person.attendance || []) {
        if (!row.date || !row.status) continue;
        const key = `${row.date}|${row.session || ''}`;
        if (!groups.has(key)) groups.set(key, new Set());
        const kind = window.CURUL_ASISTENCIA.category(row);
        if (kind) groups.get(key).add(kind);
      }
      const valid = [...groups.entries()].filter(([, kinds]) => kinds.size === 1);
      const count = kind => valid.filter(([, kinds]) => kinds.has(kind)).length;
      const dates = valid.map(([key]) => key.slice(0, 10)).sort();
      const sourceState = person.chamber === 'senado' ? freshness.senate : freshness.camera;
      const personVotes = person.votes || [];
      byPerson[person.id] = {
        attendance: { present: count('presente'), absent: count('ausente') + count('sin_excusa'), noExcuse: count('sin_excusa'), noData: count('ausente'), excused: count('justificada'), total: valid.length, from: dates[0] || null, to: dates[dates.length - 1] || null, source: sourceState?.source || (person.chamber === 'senado' ? senateSource : cameraSource), checkedAt: sourceState?.checkedAt || null, stale: !!(sourceState?.stale || sourceState?.unavailable) },
        votes: personVotes,
      };
      for (const vote of personVotes) {
        if (!vote.date || !vote.title || !vote.choice) continue;
        const id = [person.chamber, vote.date, vote.session || '', vote.project || vote.title].join('|');
        if (!votes.has(id)) votes.set(id, { id, date: vote.date, title: vote.title, source: vote.source, body: vote.body || '', choices: {} });
        const entry = votes.get(id);
        if (entry.choices[person.id] && entry.choices[person.id] !== vote.choice) entry.choices[person.id] = 'Registro contradictorio';
        else entry.choices[person.id] = vote.choice;
      }
    }
    return { byPerson, votes: [...votes.values()].sort((a, b) => b.date.localeCompare(a.date)), source: senateSource, checkedAt: recent.checkedAt || null, stale: !!recent.stale,
      cameraSource: plenarySource, cameraLatest: cameraData.latestAt || cameraData.items.map(row => row.date).sort().at(-1),
      cameraStale: !!cameraData.stale, cameraUnavailable: !!cameraData.unavailable };
  }
  window.CURUL_COMPARAR_VOTOS = { load };
})();
