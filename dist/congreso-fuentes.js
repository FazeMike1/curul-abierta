(() => {
  'use strict';
  const BASE = 'https://app.senado.gov.co/backend/api/public/v1/';
  const CAMERA = 'https://www.datos.gov.co/resource/5pt5-nxdp.json?$limit=1000';
  const META = 'https://www.datos.gov.co/api/views/5pt5-nxdp.json';
  const TTL = 30 * 60 * 1000;
  const prefix = 'curul-congreso-v1-';
  const read = key => { try { return JSON.parse(localStorage.getItem(prefix + key)); } catch (_) { return null; } };
  const save = (key, value) => { try { localStorage.setItem(prefix + key, JSON.stringify(value)); } catch (_) {} };
  const norm = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  const key = value => norm(value).split(' ').filter(Boolean).sort().join(' ');
  const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const pretty = value => value ? new Date(value).toLocaleString('es-CO', { timeZone: 'America/Bogota', dateStyle: 'medium', timeStyle: 'short' }) : 'no informada';
  async function json(url) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const response = await fetch(url, { signal: controller.signal });
      if (!response.ok) throw new Error('Fuente no disponible');
      return await response.json();
    } finally { clearTimeout(timer); }
  }
  function senateRows(rows) {
    if (!Array.isArray(rows) || !rows.length) throw new Error('Formato del Senado desconocido');
    const seen = new Map();
    for (const row of rows) {
      if (!row || !row.id || typeof row.name !== 'string' || !row.name.trim()) continue;
      const id = String(row.id);
      if (!seen.has(id)) seen.set(id, { name: row.name.trim(), party: String(row.party_name || '').trim() });
    }
    if (!seen.size) throw new Error('Directorio del Senado vacío');
    return [...seen.values()];
  }
  function cameraRows(rows) {
    if (!Array.isArray(rows) || !rows.length || rows.length >= 1000) throw new Error('Formato o cobertura de Cámara desconocidos');
    const seen = new Map();
    for (const row of rows) {
      if (!row || typeof row._ !== 'string' || !row._.trim()) continue;
      const name = row._.trim();
      const id = norm(name);
      if (!seen.has(id)) seen.set(id, { name, parties: new Set(), areas: new Set() });
      if (row.partido_o_movimiento) seen.get(id).parties.add(String(row.partido_o_movimiento).trim());
      if (row.apelidos_y_nombre) seen.get(id).areas.add(String(row.apelidos_y_nombre).trim());
    }
    if (!seen.size) throw new Error('Directorio de Cámara vacío');
    return [...seen.values()].map(x => ({ name: x.name, party: [...x.parties].join(' / '), area: [...x.areas].join(' / ') }));
  }
  async function roster(chamber, force = false) {
    const name = 'roster-' + chamber;
    const old = read(name);
    if (!force && old && Date.now() - old.checkedAt < TTL) return { ...old, cached: true };
    try {
      const raw = await json(chamber === 'senado' ? BASE + 'senators?format=json' : CAMERA);
      const rows = chamber === 'senado' ? senateRows(raw) : cameraRows(raw);
      let sourceDate = null;
      if (chamber === 'camara') {
        try { const metadata = await json(META); if (metadata.rowsUpdatedAt) sourceDate = new Date(Number(metadata.rowsUpdatedAt) * 1000).toISOString(); } catch (_) {}
      }
      const value = { rows, sourceDate, checkedAt: Date.now() };
      save(name, value);
      return value;
    } catch (_) { return old ? { ...old, stale: true } : { rows: [], unavailable: true }; }
  }
  async function attendance(force = false) {
    const name = 'attendance';
    const old = read(name);
    if (!force && old && Date.now() - old.checkedAt < TTL) return { ...old, cached: true };
    const end = today();
    const startDate = new Date(end + 'T12:00:00Z');
    startDate.setUTCDate(startDate.getUTCDate() - 29);
    const start = startDate.toISOString().slice(0, 10);
    const url = BASE + 'assistances?format=json&start_at=' + start + '&end_at=' + end;
    try {
      const rows = await json(url);
      if (!Array.isArray(rows) || rows.some(x => !x || typeof x !== 'object')) throw new Error('Formato de asistencia desconocido');
      const previous = old && Array.isArray(old.rows) ? old.rows : [];
      // Preserve earlier snapshots; observations in the current window replace only identical source keys.
      const merged = new Map(previous.map(x => [x.plenary_id + '|' + x.senator_id + '|' + x.plenary_created_at + '|' + x.attended, x]));
      for (const row of rows) {
        const day = String(row.plenary_created_at || '').slice(0, 10);
        if (!row.plenary_id || !row.senator_id || !row.senator || !/^\d{4}-\d{2}-\d{2}$/.test(day) || !['si','no'].includes(norm(row.attended))) continue;
        const record = { plenary_id: String(row.plenary_id), senator_id: String(row.senator_id), senator: String(row.senator), plenary_created_at: day, attended: String(row.attended) };
        merged.set(record.plenary_id + '|' + record.senator_id + '|' + day + '|' + record.attended, record);
      }
      const value = { rows: [...merged.values()].slice(-15000), start, end, checkedAt: Date.now() };
      save(name, value);
      return value;
    } catch (_) { return old ? { ...old, stale: true } : { rows: [], unavailable: true, start, end }; }
  }
  function applyAttendance(people, rows) {
    const byName = new Map();
    for (const person of people.filter(p => p.chamber === 'senado')) {
      const id = key(person.name);
      if (!byName.has(id)) byName.set(id, []);
      byName.get(id).push(person);
    }
    const groups = new Map();
    for (const row of rows) {
      const matches = byName.get(key(row.senator)) || [];
      if (matches.length !== 1) continue;
      const session = String(row.plenary_id), day = String(row.plenary_created_at).slice(0, 10);
      const id = key(matches[0].name) + '|' + session + '|' + day;
      if (!groups.has(id)) groups.set(id, { person: matches[0], session, day, statuses: new Set() });
      groups.get(id).statuses.add(norm(row.attended));
    }
    for (const group of groups.values()) {
      if (group.statuses.size !== 1) continue;
      const status = [...group.statuses][0] === 'si' ? 'Asistió' : 'No asistió';
      const source = BASE + 'assistances?format=json&start_at=' + group.day + '&end_at=' + group.day;
      const existing = group.person.attendance || [];
      if (existing.some(x => String(x.session) === group.session && x.date === group.day && x.status === status)) continue;
      // Existing contradictory curated evidence stays visible, rather than being silently replaced.
      group.person.attendance = [...existing, { session: group.session, date: group.day, status, source }];
    }
  }
  async function cameraAttendance(force = false) {
    const old = read('camera-attendance');
    if (!force && old && Date.now() - old.checkedAt < TTL) return { ...old, cached: true };
    try {
      const data = await json('/api/curul/asistencia/camara');
      const source = new URL(data.source);
      if (source.protocol !== 'https:' || !(source.hostname === 'camara.gov.co' || source.hostname.endsWith('.camara.gov.co')) || !Array.isArray(data.rows) || !data.rows.length) throw new Error('Datos de Cámara no disponibles');
      const valid = data.rows.filter(row => row && typeof row.name === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(row.date) && ['Asistió', 'Con excusa', 'Sin excusa'].includes(row.status)).map(row => ({name: row.name, date: row.date, status: row.status, source: source.href}));
      if (!valid.length) throw new Error('Formato de asistencia desconocido');
      const merged = new Map(((old && old.rows) || []).map(row => [key(row.name) + '|' + row.date + '|' + row.status, row]));
      for (const row of valid) merged.set(key(row.name) + '|' + row.date + '|' + row.status, row);
      const value = { rows: [...merged.values()].slice(-25000), source: source.href, latestAt: data.latestAt || null, sourceCheckedAt: data.checkedAt || null, state: data.state || null, checkedAt: Date.now() };
      save('camera-attendance', value);
      return value;
    } catch (_) { return old ? { ...old, stale: true } : { rows: [], unavailable: true }; }
  }
  function applyCameraAttendance(people, result) {
    const byName = new Map();
    for (const person of people.filter(p => p.chamber === 'camara')) {
      const id = key(person.name);
      if (!byName.has(id)) byName.set(id, []);
      byName.get(id).push(person);
    }
    const groups = new Map();
    for (const row of result.rows || []) {
      const matches = byName.get(key(row.name)) || [];
      if (matches.length !== 1) continue;
      const id = key(row.name) + '|' + row.date;
      if (!groups.has(id)) groups.set(id, { person: matches[0], date: row.date, statuses: new Set(), source: row.source || result.source });
      groups.get(id).statuses.add(row.status);
    }
    for (const group of groups.values()) {
      if (group.statuses.size !== 1) continue;
      const status = [...group.statuses][0], existing = group.person.attendance || [];
      if (!existing.some(x => x.date === group.date && x.status === status)) group.person.attendance = [...existing, { date: group.date, status, source: group.source }];
    }
  }
  function init(people, onAttendance) {
    const section = document.getElementById('congreso');
    if (!section) return;
    const details = document.createElement('details');
    details.className = 'chamber-card';
    const summary = document.createElement('summary');
    summary.textContent = 'Directorio oficial actualizado de congresistas';
    const note = document.createElement('p');
    note.textContent = 'Directorio publicado por cada cámara. Puede diferir del hemiciclo y sus perfiles, que conservan sus datos verificados.';
    const select = document.createElement('select');
    select.setAttribute('aria-label', 'Corporación del directorio');
    for (const [value, label] of [['senado', 'Senado'], ['camara', 'Cámara']]) { const o = document.createElement('option'); o.value = value; o.textContent = label; select.append(o); }
    const search = document.createElement('input'); search.type = 'search'; search.placeholder = 'Buscar por nombre o partido'; search.setAttribute('aria-label', 'Buscar en el directorio oficial');
    const refresh = document.createElement('button'); refresh.type = 'button'; refresh.textContent = 'Actualizar directorio';
    const status = document.createElement('p'); status.setAttribute('role', 'status');
    const source = document.createElement('a'); source.target = '_blank'; source.rel = 'noopener noreferrer'; source.textContent = 'Consultar fuente oficial'; source.href = BASE + 'senators?format=json';
    const list = document.createElement('ul');
    const more = document.createElement('button'); more.type = 'button'; more.textContent = 'Mostrar más';
    const attendanceStatus = document.createElement('p'); attendanceStatus.setAttribute('role', 'status');
    const cameraStatus = document.createElement('p'); cameraStatus.setAttribute('role', 'status');
    const cameraSource = document.createElement('a'); cameraSource.target = '_blank'; cameraSource.rel = 'noopener noreferrer'; cameraSource.textContent = 'Fuente oficial de asistencia de Cámara'; cameraSource.hidden = true;
    details.append(summary, note, select, search, refresh, status, source, list, more, attendanceStatus, cameraStatus, cameraSource);
    section.querySelector('.section-heading')?.after(details);
    let current = [], count = 25, generation = 0;
    function draw() {
      const query = norm(search.value);
      const rows = current.filter(x => norm([x.name,x.party,x.area].join(' ')).includes(query));
      list.replaceChildren();
      for (const row of rows.slice(0, count)) { const li = document.createElement('li'); li.textContent = [row.name, row.party, row.area].filter(Boolean).join(' · '); list.append(li); }
      more.hidden = rows.length <= count;
    }
    async function update(force = false) {
      const chamber = select.value, version = ++generation;
      status.textContent = 'Consultando la fuente oficial…';
      const result = await roster(chamber, force);
      if (version !== generation) return;
      current = result.rows || []; count = 25;
      source.href = chamber === 'senado' ? BASE + 'senators?format=json' : 'https://www.datos.gov.co/d/5pt5-nxdp';
      status.textContent = result.unavailable ? 'Fuente no disponible; no hay una copia guardada en este navegador.' : `${current.length} registros únicos · consulta ${pretty(result.checkedAt)}${result.sourceDate ? ' · última actualización informada por la fuente ' + pretty(result.sourceDate) : ' · fecha de actualización de origen no informada'}${result.stale ? ' · se muestra la última copia disponible; falló la consulta' : ''}.`;
      draw();
    }
    let lastAttendanceAttempt = 0;
    async function updateAttendance(force = false) {
      if (!force && Date.now() - lastAttendanceAttempt < TTL) return;
      lastAttendanceAttempt = Date.now();
      const result = await attendance(force);
      applyAttendance(people, result.rows || []); onAttendance();
      attendanceStatus.textContent = result.unavailable ? 'Asistencia del Senado: consulta no disponible. Se conservan los registros verificados.' : `Asistencia del Senado: consulta ${pretty(result.checkedAt)}, ventana ${result.start} a ${result.end}; puede incluir registros de consultas anteriores.${result.stale ? ' La consulta falló; se conserva la última copia.' : ''}`;
    }
    let lastCameraAttempt = 0;
    async function updateCameraAttendance(force = false) {
      if (!force && Date.now() - lastCameraAttempt < TTL) return;
      lastCameraAttempt = Date.now();
      const result = await cameraAttendance(force);
      applyCameraAttendance(people, result); onAttendance();
      cameraSource.hidden = !result.source;
      if (result.source) cameraSource.href = result.source;
      cameraStatus.textContent = result.unavailable ? 'Asistencia de Cámara: fuente no disponible. Se conservan los registros verificados.' : `Asistencia de Cámara: último dato ${result.latestAt || 'no informado'} · consulta ${pretty(result.sourceCheckedAt || result.checkedAt)}.${result.stale || (result.state && result.state !== 'ok') ? ' Se conserva la última copia disponible.' : ''}`;
    }
    select.addEventListener('change', () => update());
    search.addEventListener('input', () => { count = 25; draw(); });
    refresh.addEventListener('click', async () => {
      refresh.disabled = true; refresh.textContent = 'Actualizando…';
      await Promise.allSettled([update(true), updateAttendance(true), updateCameraAttendance(true)]);
      const now = new Intl.DateTimeFormat('es-CO', { timeStyle: 'short', timeZone: 'America/Bogota' }).format(new Date());
      refresh.disabled = false; refresh.textContent = '✓ Directorio verificado a las ' + now;
      setTimeout(() => { refresh.textContent = 'Actualizar directorio'; }, 2600);
    });
    more.addEventListener('click', () => { count += 25; draw(); });
    details.addEventListener('toggle', () => { if (details.open && !current.length) update(); });
    updateAttendance();
    updateCameraAttendance();
    setInterval(() => { if (!document.hidden) { updateAttendance(); updateCameraAttendance(); if (details.open) update(); } }, TTL);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) { updateAttendance(); updateCameraAttendance(); if (details.open) update(); } });
  }
  async function refreshAttendance(people) {
    const [senate, camera] = await Promise.all([attendance(), cameraAttendance()]);
    applyAttendance(people, senate.rows || []);
    applyCameraAttendance(people, camera);
    return { senate, camera };
  }
  window.CURUL_CONGRESO_FUENTES = { init, roster, refreshAttendance };
})();
