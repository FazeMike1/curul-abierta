(() => {
  const panel = document.getElementById('promesas-panel');
  if (!panel) return;
  const escape = value => String(value ?? '').replace(/[&<>"']/g, character => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[character]));
  const number = value => value == null || value === '' || !Number.isFinite(Number(value)) ? 'Sin dato' : Number(value).toLocaleString('es-CO', { maximumFractionDigits: 2 });
  const money = value => value == null ? 'Sin dato' : `$ ${number(value)}`;
  const link = (url, label) => /^https?:\/\//i.test(String(url || '')) ? `<a href="${escape(url)}" target="_blank" rel="noopener noreferrer">${escape(label)} ↗</a>` : '';
  const date = value => value ? escape(String(value).slice(0, 10)) : 'Sin fecha informada';
  const state = { data: null, page: 1, query: '', sector: '', status: '', period: '2026-2030', loading: false, loadedAt: 0 };
  panel.innerHTML = `<header class="promise-heading"><p class="promise-eyebrow">SEGUIMIENTO DEL GOBIERNO</p><h1>Compromisos de gobierno<span>.</span></h1><p>Consulta las metas públicas, sus avances y los recursos disponibles en las fuentes oficiales.</p></header><div id="promise-summary" aria-live="polite"></div><div class="promise-controls"><label>Buscar<input id="promise-search" placeholder="Compromiso, sector o entidad"></label><label>Sector<select id="promise-sector"><option value="">Todos los sectores</option></select></label><label>Estado<select id="promise-status"><option value="">Todos los estados</option><option value="cumplida">Meta alcanzada</option><option value="proceso">En seguimiento</option><option value="sin-dato">Sin avance comparable</option></select></label></div><div id="promise-results" aria-live="polite"></div>`;
  const summary = panel.querySelector('#promise-summary');
  const results = panel.querySelector('#promise-results');
  const sector = panel.querySelector('#promise-sector');
  const classify = item => item.porcentaje == null || !Number.isFinite(Number(item.porcentaje)) ? 'sin-dato' : Number(item.porcentaje) >= 100 ? 'cumplida' : 'proceso';
  const investment = item => {
    const value = item.inversion;
    if (!value) return '<p class="promise-note">Inversión atribuible a esta meta: no disponible.</p>';
    const title = value.alcance === 'indicador' ? 'Recursos vinculados al indicador' : value.alcance === 'proyecto' ? 'Proyecto vinculado' : value.alcance === 'programa' ? 'Contexto del programa' : 'Contexto del sector';
    return `<div class="promise-investment"><strong>${title}${value.nombre ? ` · ${escape(value.nombre)}` : ''}</strong><p>Presupuesto ${money(value.presupuesto)} · Pagado ${money(value.pagado)}${value.vigencia ? ` · Vigencia ${escape(value.vigencia)}` : ''}</p><p>${escape(value.nota || (value.alcance === 'sector' ? 'Estos recursos corresponden al sector y no se atribuyen exclusivamente a la meta.' : ''))}</p><small>Corte ${date(value.corte)}</small> ${link(value.fuente, 'Fuente de inversión')}</div>`;
  };
  function card(item) {
    const percent = item.porcentaje == null || !Number.isFinite(Number(item.porcentaje)) ? null : Number(item.porcentaje);
    const status = classify(item);
    const label = status === 'cumplida' ? 'Meta alcanzada' : status === 'proceso' ? 'En seguimiento' : 'Sin avance comparable';
    return `<article class="promise-card"><div class="promise-card-head"><span class="promise-badge">${escape(item.sector || 'Sector no informado')}</span><span>${label}</span></div><h2>${escape(item.titulo)}</h2><p class="promise-note">${escape(item.entidad || '')}${item.plan ? ` · ${escape(item.plan)}` : ''}</p><div class="promise-metrics"><div><small>Meta</small><strong>${number(item.meta)}</strong></div><div><small>Avance reportado</small><strong>${number(item.avance)}</strong></div><div><small>Pendiente</small><strong>${number(item.pendiente)}</strong></div></div><p class="promise-note">Unidad: ${escape(item.unidad || 'No informada')}</p>${percent == null ? '' : `<div class="promise-progress"><div><strong>${number(percent)} %</strong> de la meta</div><div class="promise-track" role="progressbar" aria-label="Avance hacia la meta" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.max(0,Math.min(100,percent))}"><span style="width:${Math.max(0,Math.min(100,percent))}%"></span></div></div>`}${investment(item)}<div class="promise-footer"><span>Corte ${date(item.corte)}</span>${link(item.fuente || state.data.fuente, 'Fuente oficial')}</div></article>`;
  }
  function render() {
    if (!state.data) return;
    const actual = state.data.actual || {};
    const items = state.period === '2026-2030' ? (Array.isArray(actual.items) ? actual.items : []) : (Array.isArray(state.data.items) ? state.data.items : []);
    const comparable = items.filter(item => classify(item) !== 'sin-dato');
    const reached = comparable.filter(item => classify(item) === 'cumplida').length;
    summary.innerHTML = `<div class="promise-summary"><div><strong>${number(items.length)}</strong><span>metas publicadas</span></div><div><strong>${number(comparable.length)}</strong><span>con avance comparable</span></div><div><strong>${number(reached)} / ${number(comparable.length)}</strong><span>metas alcanzadas entre las comparables</span></div></div><p class="promise-note">${escape((state.period === '2026-2030' ? actual.nota : state.data.nota) || 'Metas oficiales del plan de gobierno.')} ${state.data.stale ? '· Última copia disponible.' : ''} ${state.data.consulta ? `· Consulta ${escape(new Date(state.data.consulta).toLocaleString('es-CO', {timeZone:'America/Bogota'}))}` : ''} ${link(state.period === '2026-2030' ? actual.fuente : state.data.fuente, 'Fuente oficial')}</p>`;
    const sectors = [...new Set(items.map(item => item.sector).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'es'));
    sector.innerHTML = '<option value="">Todos los sectores</option>' + sectors.map(name=>`<option value="${escape(name)}">${escape(name)}</option>`).join('');
    sector.value = state.sector;
    const normalized = state.query.toLocaleLowerCase('es');
    const filtered = items.filter(item => (!state.sector || item.sector === state.sector) && (!state.status || classify(item) === state.status) && (!normalized || [item.titulo,item.sector,item.entidad].some(value => String(value || '').toLocaleLowerCase('es').includes(normalized))));
    const pages = Math.max(1, Math.ceil(filtered.length / 10));
    state.page = Math.min(state.page, pages);
    results.innerHTML = `<p class="promise-note">${number(filtered.length)} metas encontradas</p>${filtered.length ? filtered.slice((state.page-1)*10,state.page*10).map(card).join('') : '<div class="promise-empty">No se encontraron metas para estos filtros.</div>'}<nav class="promise-pagination" aria-label="Páginas de compromisos"><button data-page="prev" ${state.page===1?'disabled':''}>Anterior</button><span>Página ${state.page} de ${pages}</span><button data-page="next" ${state.page===pages?'disabled':''}>Siguiente</button></nav>`;
  }
  async function load() {
    if (state.loading) return;
    state.loading = true;
    if (!state.data) results.innerHTML = '<p>Consultando fuentes oficiales…</p>';
    try {
      let response = await fetch('/api/curul/promesas', {cache:'no-store'});
      if (!response.ok) throw new Error('Fuente no disponible');
      const data = await response.json();
      if (!Array.isArray(data.items)) throw new Error('Respuesta incompleta');
      state.data = data;
      state.loadedAt = Date.now();
    } catch {
      if (!state.data) {
        try { const response = await fetch('/promesas-inicial.json'); if (!response.ok) throw new Error(); state.data = {...await response.json(), stale:true}; } catch {}
      } else state.data.stale = true;
    } finally { state.loading = false; }
    if (!state.data) { results.innerHTML = '<div class="promise-empty">No fue posible consultar las metas. <button data-retry>Reintentar</button></div>'; return; }
    const selected = state.sector;
    sector.innerHTML = '<option value="">Todos los sectores</option>' + [...new Set(state.data.items.map(item => item.sector).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'es')).map(name=>`<option value="${escape(name)}">${escape(name)}</option>`).join('');
    sector.value = selected;
    render();
  }
  panel.querySelector('#promise-search').addEventListener('input', event => { state.query = event.target.value.trim(); state.page = 1; render(); });
  sector.addEventListener('change', event => { state.sector = event.target.value; state.page = 1; render(); });
  panel.querySelector('#promise-status').addEventListener('change', event => { state.status = event.target.value; state.page = 1; render(); });
  const period = document.createElement('label');
  period.innerHTML = 'Periodo<select id="promise-period"><option value="2026-2030">2026–2030</option><option value="2022-2026">2022–2026</option></select>';
  panel.querySelector('.promise-controls').prepend(period);
  period.querySelector('select').addEventListener('change', event => { state.period = event.target.value; state.sector = ''; state.page = 1; render(); });
  results.addEventListener('click', event => { const button = event.target.closest('button'); if (!button) return; if (button.hasAttribute('data-retry')) load(); if (button.dataset.page) { state.page += button.dataset.page === 'next' ? 1 : -1; render(); results.scrollIntoView({block:'start',behavior:'smooth'}); } });
  window.addEventListener('curul:navigation', event => { if (event.detail?.view === 'promesas' && Date.now()-state.loadedAt >= 1800000) load(); });
  setInterval(() => { if (!document.hidden && document.body.dataset.view === 'promesas') load(); }, 1800000);
  if (location.hash === '#promesas') load();
})();
