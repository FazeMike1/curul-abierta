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
  // Emparejamiento de nombres entre fuentes: puerto de emparejar() en scripts/congreso_comun.py
  // (mantener ambos iguales). Los alias y los senator_id vienen de coverage.js (aliases, senatorIds).
  const CONECTORES = new Set(['DE', 'DEL', 'LA', 'LAS', 'LOS', 'Y', 'E']);
  const plegar = value => String(value || '').toUpperCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/['\u2018\u2019\u00b4`]/g, '').replace(/[^A-Z0-9]+/g, ' ').trim();
  const fichas = value => plegar(value).split(' ').filter(t => t && !CONECTORES.has(t));
  const clave = value => fichas(value).sort().join(' ');
  function distancia(a, b) {
    if (a === b) return 0;
    if (Math.abs(a.length - b.length) > 3) return 99;
    let previa = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const actual = [i];
      for (let j = 1; j <= b.length; j++) actual.push(Math.min(previa[j] + 1, actual[j - 1] + 1, previa[j - 1] + (a[i - 1] !== b[j - 1] ? 1 : 0)));
      previa = actual;
    }
    return previa[b.length];
  }
  const tolerancia = token => token.length <= 3 ? 0 : 1;
  function costo(a, b) {
    const [corto, largo] = a.length <= b.length ? [a, b] : [b, a];
    const iguales = corto.length === largo.length;
    if (corto.length < (iguales ? 2 : 3)) return null;
    const libres = [...largo];
    let total = 0;
    for (const token of [...corto].sort((x, y) => y.length - x.length)) {
      let mejor = null, mejorD = 99;
      for (const candidato of libres) { const d = distancia(token, candidato); if (d < mejorD) { mejor = candidato; mejorD = d; } }
      if (mejor === null || mejorD > tolerancia(token) || mejorD > tolerancia(mejor)) return null;
      total += mejorD;
      libres.splice(libres.indexOf(mejor), 1);
    }
    if (total > (iguales ? 2 : 3)) return null;
    return total + 0.25 * (largo.length - corto.length);
  }
  // Devuelve Map(indice_persona -> indice_registro): alias, misma clave única, o mejor candidato aproximado único.
  function emparejar(personas, registros, nombrePersona, nombreRegistro, alias) {
    alias = alias || {};
    const clavesP = personas.map(p => clave(nombrePersona(p))), clavesR = registros.map(r => clave(nombreRegistro(r)));
    const pares = new Map(), usadoR = new Set();
    const libreP = i => !pares.has(i), libreR = j => !usadoR.has(j);
    const unir = (i, j) => { pares.set(i, j); usadoR.add(j); };
    const indexar = () => { const m = new Map(); clavesR.forEach((c, j) => { if (libreR(j)) { if (!m.has(c)) m.set(c, []); m.get(c).push(j); } }); return m; };
    let indice = indexar();
    for (let i = 0; i < personas.length; i++) {
      const destino = Object.prototype.hasOwnProperty.call(alias, clavesP[i]) ? alias[clavesP[i]] : null;
      const candidatos = destino ? (indice.get(destino) || []).filter(libreR) : [];
      if (candidatos.length === 1) unir(i, candidatos[0]);
    }
    const cuentaP = new Map(), cuentaR = new Map();
    clavesP.forEach((c, i) => { if (libreP(i)) cuentaP.set(c, (cuentaP.get(c) || 0) + 1); });
    clavesR.forEach((c, j) => { if (libreR(j)) cuentaR.set(c, (cuentaR.get(c) || 0) + 1); });
    indice = indexar();
    for (let i = 0; i < personas.length; i++) {
      if (libreP(i) && cuentaP.get(clavesP[i]) === 1 && cuentaR.get(clavesP[i]) === 1) unir(i, indice.get(clavesP[i])[0]);
    }
    const tokensR = registros.map(r => fichas(nombreRegistro(r)));
    const candP = new Map(), candR = new Map();
    personas.forEach((persona, i) => {
      if (!libreP(i)) return;
      const tokens = fichas(nombrePersona(persona));
      tokensR.forEach((otros, j) => {
        if (!libreR(j)) return;
        const c = costo(tokens, otros);
        if (c === null) return;
        if (!candP.has(i)) candP.set(i, new Map());
        if (!candR.has(j)) candR.set(j, new Map());
        candP.get(i).set(j, c); candR.get(j).set(i, c);
      });
    });
    const mejor = opciones => {
      const orden = [...opciones.entries()].sort((a, b) => a[1] - b[1]);
      return orden.length === 1 || orden[0][1] < orden[1][1] ? orden[0][0] : null;
    };
    for (const i of [...candP.keys()].sort((a, b) => a - b)) {
      const j = mejor(candP.get(i));
      if (j !== null && libreR(j) && mejor(candR.get(j)) === i) unir(i, j);
    }
    return pares;
  }
  const coverageAliases = chamber => (window.CURUL_COVERAGE && window.CURUL_COVERAGE.aliases && window.CURUL_COVERAGE.aliases[chamber]) || {};
  // Sesión del Senado sin registro confiable (puerto de sesion_senado_confiable): menos de la mitad de
  // las filas son de senadores actuales, o ninguna dice «Sí». No son ausencias: no hay registro.
  function senateSessionReliable(rows, isCurrent) {
    if (!rows.length) return { ok: false, reason: 'sin filas' };
    const current = rows.filter(isCurrent).length;
    if (current / rows.length < 0.5) return { ok: false, reason: `solo ${current} de ${rows.length} filas corresponden a senadores del período actual` };
    if (!rows.some(row => norm(row.attended) === 'si')) return { ok: false, reason: `las ${rows.length} filas dicen «No» (registro sin capturar)` };
    return { ok: true, reason: '' };
  }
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
  // Senadores del sitio -> senator_id de la API: primero los ids publicados en coverage.js; el resto por nombre (alias + aproximado).
  function senateIds(senators, rows) {
    const byId = new Map(), ids = (window.CURUL_COVERAGE && window.CURUL_COVERAGE.senatorIds) || {};
    const known = new Set(senators.map(p => p.id));
    for (const [personId, apiId] of Object.entries(ids)) if (known.has(personId)) byId.set(String(apiId), senators.find(p => p.id === personId));
    const placed = new Set(byId.values());
    const pending = senators.filter(p => !placed.has(p));
    if (pending.length) {
      const live = new Map();
      for (const row of rows) { const id = String(row.senator_id); if (!byId.has(id) && !live.has(id)) live.set(id, row.senator); }
      const candidates = [...live.entries()].map(([id, name]) => ({ id, name }));
      for (const [i, j] of emparejar(pending, candidates, p => p.name, c => c.name, coverageAliases('senado'))) byId.set(candidates[j].id, pending[i]);
    }
    return byId;
  }
  // Devuelve las sesiones sin registro confiable (no se publican como ausencias).
  function applyAttendance(people, rows) {
    const senators = people.filter(p => p.chamber === 'senado');
    const noData = [];
    if (!senators.length) return noData;
    const byId = senateIds(senators, rows);
    const sessions = new Map();
    for (const row of rows) {
      const id = String(row.plenary_id) + '|' + String(row.plenary_created_at).slice(0, 10);
      if (!sessions.has(id)) sessions.set(id, []);
      sessions.get(id).push(row);
    }
    const groups = new Map();
    for (const [id, list] of sessions) {
      const [session, day] = id.split('|');
      const verdict = senateSessionReliable(list, row => byId.has(String(row.senator_id)));
      if (!verdict.ok) { noData.push({ chamber: 'senado', date: day, session, rows: list.length, reason: verdict.reason }); continue; }
      for (const row of list) {
        const person = byId.get(String(row.senator_id));
        if (!person) continue;
        const gid = person.id + '|' + id;
        if (!groups.has(gid)) groups.set(gid, { person, session, day, statuses: new Set() });
        groups.get(gid).statuses.add(norm(row.attended));
      }
    }
    for (const group of groups.values()) {
      if (group.statuses.size !== 1) continue;
      const present = [...group.statuses][0] === 'si';
      const status = present ? 'Asistió' : 'No asistió';
      const source = BASE + 'assistances?format=json&start_at=' + group.day + '&end_at=' + group.day;
      const existing = group.person.attendance || [];
      if (existing.some(x => String(x.session) === group.session && x.date === group.day && x.status === status)) continue;
      // Existing contradictory curated evidence stays visible, rather than being silently replaced.
      group.person.attendance = [...existing, { session: group.session, date: group.day, status, category: present ? 'presente' : 'ausente', source }];
    }
    return noData.sort((a, b) => a.date.localeCompare(b.date));
  }
  async function cameraAttendance(force = false) {
    const old = read('camera-attendance');
    if (!force && old && Date.now() - old.checkedAt < TTL) return { ...old, cached: true };
    try {
      const data = await json('/api/curul/asistencia/camara');
      const source = new URL(data.source);
      if (source.protocol !== 'https:' || !(source.hostname === 'camara.gov.co' || source.hostname.endsWith('.camara.gov.co')) || !Array.isArray(data.rows) || !data.rows.length) throw new Error('Datos de Cámara no disponibles');
      // Se aceptan todos los estados de la hoja (Resolución, Incapacidad médica, Fuerza mayor…), clasificados con
      // CURUL_ASISTENCIA (data.js), igual que en el generador; lo que no se reconoce se descarta.
      const valid = [];
      for (const row of data.rows) {
        if (!row || typeof row.name !== 'string' || !row.name.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(row.date) || typeof row.status !== 'string') continue;
        const asistencia = window.CURUL_ASISTENCIA;
        const known = asistencia && asistencia.category(row);
        const found = known ? null : asistencia && asistencia.classify(row.status);
        const category = known || (found && found.category);
        if (!category) continue;
        const detail = typeof row.detail === 'string' && row.detail ? row.detail : found && found.detail;
        valid.push({ name: row.name, date: row.date, status: found ? found.status : row.status, category, ...(detail ? { detail } : {}), source: source.href });
      }
      if (!valid.length) throw new Error('Formato de asistencia desconocido');
      const merged = new Map(((old && old.rows) || []).map(row => [key(row.name) + '|' + row.date + '|' + row.status, row]));
      for (const row of valid) merged.set(key(row.name) + '|' + row.date + '|' + row.status, row);
      const value = { rows: [...merged.values()].slice(-25000), source: source.href, latestAt: data.latestAt || null, sourceCheckedAt: data.checkedAt || null, state: data.state || null, checkedAt: Date.now() };
      save('camera-attendance', value);
      return value;
    } catch (_) { return old ? { ...old, stale: true } : { rows: [], unavailable: true }; }
  }
  function applyCameraAttendance(people, result) {
    const members = people.filter(p => p.chamber === 'camara'), rows = result.rows || [];
    if (!members.length || !rows.length) return;
    const names = [...new Set(rows.map(row => row.name))];
    const owner = new Map();
    for (const [i, j] of emparejar(members, names, p => p.name, n => n, coverageAliases('camara'))) owner.set(names[j], members[i]);
    const groups = new Map();
    for (const row of rows) {
      const person = owner.get(row.name);
      if (!person) continue;
      const id = person.id + '|' + row.date;
      if (!groups.has(id)) groups.set(id, { person, date: row.date, statuses: new Map(), source: row.source || result.source });
      groups.get(id).statuses.set(row.status, row);
    }
    for (const group of groups.values()) {
      if (group.statuses.size !== 1) continue;
      const [status, row] = [...group.statuses][0], existing = group.person.attendance || [];
      if (!existing.some(x => x.date === group.date && x.status === status)) {
        group.person.attendance = [...existing, { date: group.date, status, ...(row.category ? { category: row.category } : {}), ...(row.detail ? { detail: row.detail } : {}), source: group.source }];
      }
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
      const noData = applyAttendance(people, result.rows || []); onAttendance();
      const noRecord = noData.length ? ` Sin registro disponible (no se cuentan como ausencias): ${noData.map(x => x.date).join(', ')}.` : '';
      attendanceStatus.textContent = result.unavailable ? 'Asistencia del Senado: consulta no disponible. Se conservan los registros verificados.' : `Asistencia del Senado: consulta ${pretty(result.checkedAt)}, ventana ${result.start} a ${result.end}; puede incluir registros de consultas anteriores.${result.stale ? ' La consulta falló; se conserva la última copia.' : ''}${noRecord}`;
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
    const sessionsNoData = applyAttendance(people, senate.rows || []);
    applyCameraAttendance(people, camera);
    return { senate: { ...senate, sessionsNoData }, camera };
  }
  window.CURUL_CONGRESO_FUENTES = { init, roster, refreshAttendance, emparejar, clave, senateSessionReliable };
})();
