(() => {
  const root = document.getElementById('mapa-panel');
  if (!root) return;
  const state = { departamentos: null, municipios: null, departamento: '', municipio: '', tipo: 'inversion', request: 0, page: 1, person: '' };
  const votos = { index: null, munis: null, names: null, detail: new Map(), loading: null };
  const cachedData = new Map();
  // Sin el servidor local (sitio estático), las consultas van directo a datos.gov.co (mapa-fuentes.js).
  let apiMissing = false;
  const territorialNames = () => {
    const names = new Map();
    for (const feature of [...(state.departamentos?.features || []), ...(state.municipios?.features || [])]) names.set(code(feature), name(feature));
    return names;
  };
  async function fetchApi(path) {
    const response = await fetch(path, { cache: 'no-store' });
    if (response.status === 404 && !response.headers.get('content-type')?.includes('json')) throw new Error('api');
    if (!response.ok) throw new Error('unavailable');
    if (!response.headers.get('content-type')?.includes('json')) throw new Error('api');
    return response.json();
  }
  async function fetchData(path) {
    const m = path.match(/^\/api\/curul\/territorio\/(inversion|contratos|obras|avance)\/([0-9]{2}(?:[0-9]{3})?)(?:\?page=([0-9]+))?$/);
    const direct = () => window.CURUL_TERRITORIO.load(m[1], m[2], Number(m[3] || 1), territorialNames());
    if (m && apiMissing && window.CURUL_TERRITORIO) return direct();
    try {
      return await fetchApi(path);
    } catch (error) {
      if (error.message === 'api' && m && window.CURUL_TERRITORIO) { apiMissing = true; return direct(); }
      throw error;
    }
  }
  const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const money = value => value == null || value === '' ? 'Sin dato informado' : '$' + new Intl.NumberFormat('es-CO', {maximumFractionDigits: 0}).format(Number(value));
  root.innerHTML = `<div class="map-heading"><p class="map-eyebrow">Colombia en datos</p><h1>Explora tu territorio<span>.</span></h1><p>Selecciona un departamento y un municipio para conocer la inversión, la contratación y las obras registradas.</p></div><div class="map-layout"><div class="map-visual"><div class="map-controls"><label>Departamento<select id="map-departamento"><option value="">Todos los departamentos</option></select></label><label>Municipio<select id="map-municipio" disabled><option value="">Selecciona un departamento</option></select></label></div><div class="map-caption"><strong id="map-place">Colombia</strong><button id="map-back" hidden>← Ver Colombia</button></div><div id="map-canvas" class="map-canvas" aria-label="Mapa interactivo de Colombia"></div><div id="map-legend" class="map-legend" hidden></div><p class="map-note">Selecciona un territorio en el mapa o utiliza los menús. Límites de referencia.</p><p id="map-geo-source" class="map-note"></p></div><div class="map-panel"><p class="map-eyebrow">Información territorial</p><h2 id="map-title">Selecciona un territorio</h2><div class="map-tabs" role="tablist"><button data-type="inversion" role="tab" aria-selected="true">Inversión</button><button data-type="contratos" role="tab" aria-selected="false">Contratos</button><button data-type="obras" role="tab" aria-selected="false">Obras</button><button data-type="votos" role="tab" aria-selected="false">Votos</button></div><div id="map-data" aria-live="polite"><p>Elige un departamento para consultar los datos disponibles.</p></div><div id="map-votos" class="map-votos" aria-live="polite" hidden></div></div></div>`;
  const get = id => document.getElementById(id);
  const code = feature => String(feature.properties.codigo || feature.properties.COD_DPTO || feature.properties.DPTO_CCDGO || '');
  const name = feature => feature.properties.nombre || feature.properties.NOMBRE_DPT || feature.properties.DPTO_CNMBR || code(feature);
  function ringCoords(geometry) { return geometry.type === 'Polygon' ? geometry.coordinates : geometry.type === 'MultiPolygon' ? geometry.coordinates.flat() : []; }
  const votosMode = () => state.tipo === 'votos';
  const nf = new Intl.NumberFormat('es-CO');
  const pf = value => (Math.round(value * 10) / 10).toLocaleString('es-CO') + ' %';
  let nationalPaths = null;
  function draw() {
    // En modo Votos sin departamento se dibujan los ~1.100 municipios; el encuadre sale de los departamentos.
    const choropleth = votosMode();
    const nationalMun = choropleth && !state.departamento;
    const all = state.departamento ? state.municipios.features.filter(f => String(f.properties.cod_departamento || code(f).slice(0,2)) === state.departamento) : nationalMun ? state.municipios.features : state.departamentos.features;
    const frame = nationalMun ? state.departamentos.features : all;
    const points = frame.flatMap(f => ringCoords(f.geometry).flat());
    if (!points.length) { get('map-canvas').textContent = 'No se encontró geometría para este territorio.'; return; }
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    points.forEach(point => { minX = Math.min(minX, point[0]); maxX = Math.max(maxX, point[0]); minY = Math.min(minY, point[1]); maxY = Math.max(maxY, point[1]); });
    const scale = Math.min(560 / (maxX-minX || 1), 480 / (maxY-minY || 1));
    const x = n => 20 + (n-minX)*scale, y = n => 500-(n-minY)*scale;
    const pathOf = f => ringCoords(f.geometry).map(ring => ring.map((p,i) => `${i?'L':'M'}${x(p[0]).toFixed(1)} ${y(p[1]).toFixed(1)}`).join(' ')+' Z').join(' ');
    if (nationalMun && !nationalPaths) nationalPaths = new Map(all.map(f => [code(f), pathOf(f)]));
    const info = choropleth ? votosInfo() : null;
    const shapes = all.map(f => {
      const path = nationalMun ? nationalPaths.get(code(f)) : pathOf(f);
      const selected = state.municipio && code(f) === state.municipio;
      if (!choropleth) return `<path d="${path}" data-code="${esc(code(f))}" tabindex="0" role="button" aria-label="${esc(name(f))}" class="${selected?'selected':''}"><title>${esc(name(f))}</title></path>`;
      const cell = info && info.cells.get(code(f));
      const label = cell ? `${name(f)}: ${nf.format(cell[0])} votos (${pf(cell[1])} del municipio)` : info ? `${name(f)}: sin votos para esta persona` : name(f);
      // Con ~1.100 municipios, el foco por teclado se reserva a la vista departamental y a la lista de municipios del panel.
      return `<path d="${path}" data-code="${esc(code(f))}" tabindex="${nationalMun ? -1 : 0}" role="button" aria-label="${esc(label)}" class="v${cell ? info.cls(cell[1]) : 0}${selected?' selected':''}"><title>${esc(label)}</title></path>`;
    }).join('');
    get('map-canvas').innerHTML = `<svg viewBox="0 0 600 520" role="group" aria-label="Seleccionar territorio">${shapes}</svg>`;
    get('map-canvas').classList.toggle('is-votos', choropleth);
    renderLegend(info);
  }
  function fillMunicipios() {
    const list = state.municipios.features.filter(f => String(f.properties.cod_departamento || code(f).slice(0,2)) === state.departamento).sort((a,b) => name(a).localeCompare(name(b),'es'));
    get('map-municipio').innerHTML = '<option value="">Todo el departamento</option>' + list.map(f => `<option value="${esc(code(f))}">${esc(name(f))}</option>`).join('');
    get('map-municipio').disabled = !state.departamento;
    get('map-municipio').value = state.municipio;
  }
  function selectDepartment(value) { state.departamento=value; state.municipio=''; state.page=1; get('map-departamento').value=value; fillMunicipios(); update(); }
  function update() {
    draw(); const mun=state.municipios.features.find(f=>code(f)===state.municipio), dept=state.departamentos.features.find(f=>code(f)===(state.departamento || (mun && String(mun.properties.cod_departamento || code(mun).slice(0,2)))));
    const title=mun ? `${name(mun)}, ${name(dept)}` : dept ? name(dept) : 'Colombia';
    get('map-title').textContent=title; get('map-place').textContent=title; get('map-back').hidden=!state.departamento;
    load();
  }
  async function load() {
    const panelVotos=get('map-votos'), panelData=get('map-data'), isVotos=votosMode();
    panelVotos.hidden=!isVotos; panelData.hidden=isVotos;
    if (isVotos) { state.request++; renderVotos(); return; }
    const id=state.municipio || state.departamento, panel=get('map-data'), request=++state.request;
    if (!id) { panel.innerHTML='<p>Elige un departamento para consultar los datos disponibles.</p>'; return; }
    const type = state.tipo, page = state.page;
    const path = `/api/curul/territorio/${type}/${encodeURIComponent(id)}?page=${page}`;
    const trackingPath = `/api/curul/territorio/avance/${encodeURIComponent(id)}`;
    const cached = cachedData.get(path);
    if (!cached || panel.dataset.key !== path) panel.innerHTML='<p>Consultando información oficial…</p>';
    panel.dataset.key = path;
    try {
      const queries = [fetchData(path)];
      if (type === 'obras') queries.push(fetchData(trackingPath));
      const results = await Promise.allSettled(queries);
      const primary = results[0];
      const trackingResult = results[1];
      if (primary.status === 'fulfilled') cachedData.set(path, primary.value);
      if (trackingResult?.status === 'fulfilled') cachedData.set(trackingPath, trackingResult.value);
      const data = { ...(primary.status === 'fulfilled' ? primary.value : cachedData.get(path)) };
      if (type === 'obras') data.seguimiento = trackingResult?.status === 'fulfilled' ? trackingResult.value : cachedData.get(trackingPath);
      if (primary.status === 'rejected' && !cachedData.has(path) && !data.seguimiento) throw primary.reason;
      if (request!==state.request) return;
      if (primary.status === 'fulfilled' && type === 'inversion' && page === 1 && data.presupuesto != null) window.dispatchEvent(new CustomEvent('curul:territorio-historial', { detail: { id, data } }));
      if (type === 'obras' && trackingResult?.status === 'fulfilled') window.dispatchEvent(new CustomEvent('curul:territorio-obras-historial', { detail: { id, data: trackingResult.value } }));
      const warnings = [];
      if (primary.status === 'rejected') warnings.push(cachedData.has(path) ? 'No se pudo actualizar esta información. Se muestran los últimos datos guardados.' : 'No se pudieron consultar los contratos de obra.');
      if (trackingResult?.status === 'rejected') warnings.push(cachedData.has(trackingPath) ? 'No se pudo actualizar el avance. Se muestran los últimos datos guardados.' : 'No se pudo consultar el avance físico.');
      const records=data.registros || [];
      const tracking=data.seguimiento;
      const trackingHtml=tracking && tracking.proyectos?.length ? `<h3>Avance de proyectos</h3><p class="map-meta">${esc(tracking.nota || '')} ${esc(tracking.corte || '')} ${tracking.stale ? '· Datos guardados' : ''}</p>${tracking.fuente && /^https:\/\//.test(tracking.fuente) ? `<a href="${esc(tracking.fuente)}" target="_blank" rel="noopener noreferrer">Fuente de avances ↗</a>` : ''}${tracking.proyectos.map(item=>`<article><strong>${esc(item.nombre)}</strong><p>Avance físico ${item.fisico == null ? 'Sin dato' : esc(item.fisico)+' %'} · Avance financiero ${item.financiero == null ? 'Sin dato' : esc(item.financiero)+' %'}</p>${item.url && /^https:\/\//.test(item.url) ? `<a href="${esc(item.url)}" target="_blank" rel="noopener noreferrer">Ver proyecto ↗</a>` : ''}</article>`).join('')}` : '';
      const source=typeof data.fuente==='string' && /^https:\/\//.test(data.fuente) ? `<a href="${esc(data.fuente)}" target="_blank" rel="noopener noreferrer">Consultar fuente oficial ↗</a>` : '';
      panel.innerHTML=`<p class="map-meta">${esc(data.alcance || '')} ${data.stale ? '· Datos guardados' : ''}</p>${data.presupuesto != null ? `<p class="map-total">Presupuesto vigente ${money(data.presupuesto)}</p>` : ''}${data.pagado != null ? `<p>Pagado ${money(data.pagado)}</p>` : ''}${data.total != null ? `<p class="map-total">${esc(data.total)} registros</p>` : ''}${records.length ? `<div class="map-records">${records.slice(0,20).map(item=>`<article><strong>${esc(item.titulo || item.nombre || 'Registro')}</strong>${item.entidad?`<p>${esc(item.entidad)}</p>`:''}${item.referencia?`<p>Referencia ${esc(item.referencia)}</p>`:''}${item.proveedor?`<p>${esc(item.proveedor)}</p>`:''}${item.valor != null?`<p>${money(item.valor)}</p>`:''}${item.pagado != null?`<p>Pagado ${money(item.pagado)}</p>`:''}${item.estado?`<p>${esc(item.estado)}</p>`:''}${item.fecha?`<small>${esc(item.fecha)}</small>`:''}${item.url && /^https:\/\//.test(item.url)?`<a href="${esc(item.url)}" target="_blank" rel="noopener noreferrer">Ver fuente ↗</a>`:''}</article>`).join('')}</div>` : '<p>No hay información territorial disponible para esta selección.</p>'}${trackingHtml}<div class="map-pagination"><button data-page="prev" ${state.page===1?'disabled':''}>Anterior</button><span>Página ${state.page}</span><button data-page="next" ${!data.hasMore?'disabled':''}>Siguiente</button></div><p class="map-meta">${data.fuenteFecha ? `Último dato ${esc(data.fuenteFecha)} · ` : ''}${data.consulta ? `Última consulta ${esc(new Date(data.consulta).toLocaleString('es-CO',{timeZone:'America/Bogota'}))}` : ''}</p>${source}`;
      if (warnings.length) panel.insertAdjacentHTML('afterbegin', `<p role="status">${esc(warnings.join(' '))}</p><button type="button" data-retry>Reintentar</button>`);
    } catch (error) {
      if(request===state.request) panel.innerHTML=`<p role="status">${error.message === 'api' ? 'El servicio de datos de esta página no está disponible en esta dirección.' : 'No fue posible consultar esta fuente en este momento.'}</p><button type="button" data-retry>Reintentar</button>`;
    }
  }
  function setTipo(tipo){const was=state.tipo;state.tipo=tipo;state.page=1;root.querySelectorAll('[data-type]').forEach(b=>b.setAttribute('aria-selected',String(b.dataset.type===tipo)));
    // Al salir del modo Votos con un municipio elegido, se encuadra su departamento para que menús y mapa coincidan.
    if(tipo!=='votos'&&state.municipio&&!state.departamento&&state.municipios){const m=state.municipios.features.find(f=>code(f)===state.municipio);if(m){state.departamento=String(m.properties.cod_departamento||state.municipio.slice(0,2));get('map-departamento').value=state.departamento;fillMunicipios();}}
    if(state.departamentos&&(tipo==='votos'||was==='votos')){if(tipo==='votos')ensureVotos();update();}else load();}
  get('map-data').addEventListener('click',e=>{if(e.target.closest('[data-retry]')){load();return;}const button=e.target.closest('[data-page]');if(!button)return;state.page+=button.dataset.page==='next'?1:-1;load();});
  get('map-departamento').addEventListener('change',e=>selectDepartment(e.target.value));
  get('map-municipio').addEventListener('change',e=>{state.municipio=e.target.value;state.page=1;update();});
  get('map-back').addEventListener('click',()=>selectDepartment(''));
  get('map-canvas').addEventListener('click', e=>{const target=e.target.closest('path[data-code]'); if (!target) return; if(!state.departamento&&!votosMode()) selectDepartment(target.dataset.code); else if(!state.departamento) {state.municipio=target.dataset.code;state.page=1;update();} else {state.municipio=target.dataset.code;state.page=1;get('map-municipio').value=state.municipio;update();}});
  get('map-canvas').addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();e.target.click();}});
  root.querySelectorAll('[data-type]').forEach(button=>button.addEventListener('click',()=>setTipo(button.dataset.type)));
  // ---------- Capa "Votos": de dónde salen los votos de cada congresista (elecciones del 8-mar-2026) ----------
  // Archivos estáticos en votos/: indice.json (personas), nombres.json, p/<id>.json (por persona) y
  // municipios.json (top 10 de electos por municipio). Se piden solo al usar la pestaña Votos.
  const VOTOS = 'votos/';
  const getStatic = path => fetch(path).then(r => { if (!r.ok) throw new Error(String(r.status)); return r.json(); });
  function ensureVotos() {
    if (!votos.loading) votos.loading = Promise.all([getStatic(VOTOS + 'indice.json'), getStatic(VOTOS + 'nombres.json').catch(() => ({}))])
      .then(([index, names]) => { votos.index = index; votos.names = names; }).catch(error => { votos.loading = null; throw error; });
    return votos.loading;
  }
  const ensureMunis = () => votos.munis ? Promise.resolve(votos.munis) : getStatic(VOTOS + 'municipios.json').then(d => (votos.munis = d.municipios));
  function ensureDetail(id) {
    if (votos.detail.has(id)) return Promise.resolve(votos.detail.get(id));
    return getStatic(`${VOTOS}p/${encodeURIComponent(id)}.json`).then(d => { votos.detail.set(id, d); return d; });
  }
  const personEntry = id => { const e = votos.index?.people?.[id]; return e && e.file ? e : null; };
  const munName = c => votos.names?.[c] || (state.municipios?.features.find(f => code(f) === c)?.properties.nombre) || `Municipio ${c}`;
  function votosInfo() {
    const detail = state.person && votos.detail.get(state.person);
    if (!detail) return null;
    const cells = new Map(Object.entries(detail.municipios));
    const values = [...cells.values()].map(v => v[1]).filter(v => v > 0).sort((a, b) => a - b);
    const round = v => v < 1 ? Math.round(v * 100) / 100 : Math.round(v * 10) / 10;
    const breaks = [];
    [.2, .4, .6, .8].forEach(q => { const v = round(values[Math.min(values.length - 1, Math.floor(values.length * q))] ?? 0); if (v > (breaks[breaks.length - 1] ?? 0) && v < (values[values.length - 1] ?? 0)) breaks.push(v); });
    return { cells, breaks, max: values[values.length - 1] || 0, cls: p => 1 + breaks.filter(b => p >= b).length };
  }
  function renderLegend(info) {
    const box = get('map-legend');
    if (!votosMode() || !info || !info.max) { box.hidden = true; box.innerHTML = ''; return; }
    const fmt = v => v.toLocaleString('es-CO');
    const edges = [0, ...info.breaks];
    const items = edges.map((from, i) => `<li><i class="v${i + 1}"></i>${i === edges.length - 1 ? `${fmt(from)} % o más` : `${i === 0 ? 'Menos de' : fmt(from) + ' a menos de'} ${fmt(info.breaks[i])} %`}</li>`);
    items.push('<li><i class="v0"></i>Sin votos</li>');
    box.hidden = false;
    box.innerHTML = `<p class="map-meta"><strong>Porcentaje de los votos del municipio para esta persona</strong></p><ul>${items.join('')}</ul>`;
  }
  function buildSearch() {
    const box = get('map-votos');
    if (box.querySelector('.mv-search')) return;
    box.innerHTML = `<div class="mv-search"><label for="mv-q">Buscar congresista</label><input id="mv-q" type="search" autocomplete="off" placeholder="Nombre o apellido" aria-controls="mv-results"><ul id="mv-results" class="mv-results"></ul></div><div id="mv-body" class="mv-body"></div>`;
    const input = box.querySelector('#mv-q'), list = box.querySelector('#mv-results');
    input.addEventListener('input', () => {
      const tokens = norm(input.value).split(' ').filter(Boolean);
      if (!tokens.length || !votos.index) { list.innerHTML = ''; return; }
      const found = peopleList().filter(p => tokens.every(t => p.key.includes(t))).slice(0, 8);
      list.innerHTML = found.length ? found.map(p => `<li><button type="button" data-mv-person="${esc(p.id)}">${esc(p.name)}<small>${esc(p.chamber === 'senado' ? 'Senado' : 'Cámara')} · ${esc(p.party || '')}</small></button></li>`).join('') : '<li class="mv-empty">Sin resultados con votos por municipio.</li>';
    });
    box.addEventListener('click', e => {
      const personBtn = e.target.closest('[data-mv-person]');
      if (personBtn) { list.innerHTML = ''; input.value = ''; selectPerson(personBtn.dataset.mvPerson); return; }
      const mun = e.target.closest('[data-mv-mun]');
      if (mun) { state.municipio = mun.dataset.mvMun; update(); return; }
      const go = e.target.closest('[data-mv-go]');
      if (go) { setTipo(go.dataset.mvGo); return; }
      if (e.target.closest('[data-mv-clear]')) { state.person = ''; state.municipio = ''; update(); return; }
      if (e.target.closest('[data-mv-retry]')) { votos.loading = null; renderVotos(); }
    });
  }
  const norm = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9ñ ]/g, ' ').replace(/\s+/g, ' ').trim();
  let peopleCache = null;
  function peopleList() {
    if (peopleCache && peopleCache.src === votos.index) return peopleCache.list;
    const known = new Map((window.CURUL_COMPARAR_PEOPLE || []).map(p => [p.id, p]));
    const list = Object.entries(votos.index.people).filter(([, e]) => e.file).map(([id, e]) => { const p = known.get(id) || {}; const nameText = p.name || e.name; return { id, name: nameText, party: p.party || e.party, chamber: p.chamber || e.chamber, key: norm(nameText) }; })
      .sort((a, b) => a.name.localeCompare(b.name, 'es'));
    peopleCache = { src: votos.index, list };
    return list;
  }
  let selectSeq = 0;
  async function selectPerson(id) {
    window.CURUL_MAPA_VOTOS_PENDING = null;
    const seq = ++selectSeq; // gana la última selección pedida
    try { await ensureVotos(); if (seq !== selectSeq) return false; if (!personEntry(id)) return false; await ensureDetail(id); if (seq !== selectSeq) return false; } catch (error) { if (seq === selectSeq && votosMode()) renderVotos(); return false; }
    state.person = id; state.municipio = '';
    if (!votosMode()) setTipo('votos'); else if (state.departamentos) update(); else renderVotos();
    return true;
  }
  function sourceNote() {
    const src = votos.index.source || {};
    return `<p class="map-meta">Fuente: ${esc(src.label || '')}. ${/^https:\/\//.test(src.url || '') ? `<a href="${esc(src.url)}" target="_blank" rel="noopener noreferrer">Conjunto de datos ↗</a>` : ''} Descargado el ${esc(votos.index.retrievedAt || '')}. Los porcentajes del municipio son sobre los votos válidos de esa corporación allí; los votos en consulados no se muestran en el mapa.</p>`;
  }
  async function renderVotos() {
    const box = get('map-votos');
    // Delegación estable: un único listener sobre la caja, sin {once:true}.
    if (!box.dataset.mvRetryBound) { box.dataset.mvRetryBound = '1'; box.addEventListener('click', e => { if (e.target.closest('[data-mv-retry]')) renderVotos(); }); }
    if (!votos.index) {
      box.innerHTML = '<p>Cargando datos de votos…</p>';
      try { await ensureVotos(); } catch { box.innerHTML = '<p role="status">No fue posible cargar los votos por municipio.</p><button type="button" data-mv-retry>Reintentar</button>'; return; }
      if (!votosMode()) return;
    }
    buildSearch();
    const body = get('mv-body'), id = state.person, entry = id && personEntry(id), detail = id && votos.detail.get(id);
    if (!entry || !detail) { body.innerHTML = '<p>Elige un congresista para ver en qué municipios obtuvo sus votos (elecciones de Congreso del 8 de marzo de 2026).</p>' + sourceNote(); return; }
    const top = Object.entries(detail.municipios).sort((a, b) => b[1][0] - a[1][0]);
    let html = `<h3>${esc(entry.name)}</h3><p class="map-meta">${esc(entry.chamber === 'senado' ? 'Senado' : 'Cámara')} · ${esc(entry.party || '')}</p><p class="map-total">${nf.format(entry.total)} votos${entry.share != null ? ` · ${pf(entry.share)} de su circunscripción` : ''}</p>`;
    if (detail.exterior) html += `<p class="map-meta">Incluye ${nf.format(detail.exterior)} votos en consulados, que no se dibujan en el mapa.</p>`;
    if (state.municipio) {
      const cell = detail.municipios[state.municipio], mcode = state.municipio;
      html += `<div class="mv-mun"><h4>${esc(munName(mcode))}</h4>${cell ? `<p><strong>${nf.format(cell[0])}</strong> votos para esta persona · ${pf(cell[1])} de los votos de ${entry.chamber === 'senado' ? 'Senado' : 'Cámara'} en el municipio</p>` : '<p>Esta persona no obtuvo votos registrados en este municipio.</p>'}<div id="mv-rank"><p class="map-meta">Consultando el ranking del municipio…</p></div><div class="mv-go"><button type="button" data-mv-go="inversion">Ver inversión aquí</button><button type="button" data-mv-go="contratos">Ver contratos aquí</button></div></div>`;
    }
    html += `<h4>Municipios con más votos</h4><ol class="mv-top">${top.slice(0, 10).map(([c, [v, p]]) => `<li><button type="button" data-mv-mun="${esc(c)}"${c === state.municipio ? ' aria-current="true"' : ''}>${esc(munName(c))}<span>${nf.format(v)} votos · ${pf(p)}</span></button></li>`).join('')}</ol><p><button type="button" data-mv-clear>Quitar selección</button></p>${sourceNote()}`;
    body.innerHTML = html;
    if (state.municipio) fillRank(entry, id, state.municipio);
  }
  async function fillRank(entry, id, mcode) {
    const slot = get('mv-rank'); if (!slot) return;
    try {
      const munis = await ensureMunis();
      if (state.municipio !== mcode || state.person !== id || !get('mv-rank')) return;
      const m = munis[mcode], key = entry.chamber === 'senado' ? 's' : 'c', list = m ? m[key] : [];
      const pos = list.findIndex(item => item[0] === id), total = m ? m.t[entry.chamber === 'senado' ? '001' : '002'] : 0;
      const rank = pos >= 0 ? `<p>Puesto <strong>${pos + 1}</strong> entre los congresistas actuales más votados aquí (${entry.chamber === 'senado' ? 'Senado' : 'Cámara'}).</p>` : list.length ? '<p>No figura entre los 10 congresistas actuales más votados en este municipio.</p>' : '<p>Ningún congresista actual de este roster tiene votos registrados aquí.</p>';
      slot.innerHTML = `${rank}${total ? `<p class="map-meta">Votos válidos de ${entry.chamber === 'senado' ? 'Senado' : 'Cámara'} en el municipio: ${nf.format(total)}</p>` : ''}${list.length ? `<ol class="mv-rank">${list.map(([pid, v]) => `<li${pid === id ? ' class="mine"' : ''}>${esc(personEntry(pid)?.name || pid)}<span>${nf.format(v)}</span></li>`).join('')}</ol>` : ''}`;
    } catch { slot.innerHTML = '<p class="map-meta" role="status">No se pudo cargar el ranking del municipio.</p>'; }
  }
  // API pública para otros módulos (p. ej. la ficha): CURUL_MAPA_VOTOS.select(id) elige a la persona y abre la capa Votos.
  window.CURUL_MAPA_VOTOS = { select: selectPerson };
  if (window.CURUL_MAPA_VOTOS_PENDING) selectPerson(window.CURUL_MAPA_VOTOS_PENDING);
  // Las geometrías (~2,8 MB) se descargan solo al abrir el mapa, no al cargar el sitio.
  let geoRequested=false;
  function loadGeo(){if(geoRequested)return;geoRequested=true;
  Promise.all(['departamentos','municipios'].map(type=>fetch(`geo/${type}.geojson`).then(r=>{if(!r.ok)throw Error();return r.json();}))).then(([departamentos,municipios])=>{state.departamentos=departamentos;state.municipios=municipios;get('map-departamento').innerHTML+=[...departamentos.features].sort((a,b)=>name(a).localeCompare(name(b),'es')).map(f=>`<option value="${esc(code(f))}">${esc(name(f))}</option>`).join(''); get('map-geo-source').innerHTML='Geografía de referencia · <a href="https://www.dane.gov.co/index.php/estadisticas-por-tema/informacion-regional/division-politico-administrativa-divipola" target="_blank" rel="noopener noreferrer">DIVIPOLA ↗</a>';draw();}).catch(()=>{get('map-canvas').textContent='La geometría territorial no está disponible en este momento.';});
  }
  if(document.body.dataset.view==='mapa')loadGeo();
  window.addEventListener('curul:navigation',e=>{if(e.detail?.view==='mapa')loadGeo();});
  setInterval(()=>{if(!document.hidden && !votosMode() && root.getClientRects().length)load();},30*60*1000);
})();
