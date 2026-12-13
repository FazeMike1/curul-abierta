(() => {
  const panel = document.getElementById('historial-panel');
  if (!panel) return;
  const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const state = { tipo: '', id: '', q: '', inicial: false, page: 1, request: 0 };
  const date = value => { if (!value) return 'Sin fecha informada'; if (/^\d{4}-\d{2}-\d{2}$/.test(value)) { const [year, month, day] = value.split('-'); return `${day}/${month}/${year}`; } const parsed = new Date(value); return Number.isNaN(parsed.getTime()) ? escape(value) : escape(parsed.toLocaleString('es-CO', { timeZone: 'America/Bogota', dateStyle: 'medium', timeStyle: 'short' })); };
  const format = value => value == null ? 'Sin dato' : typeof value === 'object' ? escape(JSON.stringify(value)) : typeof value === 'number' ? escape(new Intl.NumberFormat('es-CO', { maximumFractionDigits: 2 }).format(value)) : escape(value);
  panel.innerHTML = `<header class="history-heading"><p class="history-eyebrow">Transparencia en el tiempo</p><h1>Historial de cambios<span>.</span></h1><p>Consulta cómo han cambiado los presupuestos, contratos y obras, con sus fechas y fuentes.</p></header><div class="history-controls"><label>Tipo<select id="history-type"><option value="">Todos</option><option value="presupuesto">Presupuesto</option><option value="contrato">Contrato</option><option value="obra">Obra</option></select></label><label>Buscar<input id="history-search" type="search" placeholder="Nombre, referencia o identificación"></label><label class="history-initial"><input id="history-initial" type="checkbox"> Incluir registros iniciales</label><button id="history-clear" type="button">Limpiar filtros</button></div><p class="history-note">El historial se construye con las versiones disponibles en las fuentes y las consultas guardadas. La primera observación indica cuándo comenzó el seguimiento.</p><div id="history-results" aria-live="polite"></div>`;
  const results = panel.querySelector('#history-results');
  const type = panel.querySelector('#history-type');
  const search = panel.querySelector('#history-search');
  const initial = panel.querySelector('#history-initial');
  function renderItem(item) {
    let fields = Array.isArray(item.campos) ? item.campos : Object.keys(item.campos || {});
    const pairs = [['inicial', 'vigente'], ['presupuestoInicial', 'presupuestoVigente'], ['valorInicial', 'valorVigente'], ['plazoInicial', 'plazoVigente']];
    const pair = pairs.find(([oldKey, newKey]) => item.antes?.[oldKey] != null && item.despues?.[newKey] != null && item.antes?.[newKey] == null && item.despues?.[oldKey] == null);
    if (pair) { const [oldKey, newKey] = pair; fields = fields.filter(field => field !== oldKey && field !== newKey); fields.unshift({campo: oldKey.startsWith('presupuesto') ? 'Presupuesto inicial a vigente' : oldKey.startsWith('plazo') ? 'Plazo inicial a vigente' : 'Valor inicial a vigente', antes: item.antes[oldKey], despues: item.despues[newKey]}); }
    const rows = fields.map(field => {
      const key = typeof field === 'string' ? field : field.campo || field.nombre || field.key;
      const before = typeof field === 'object' && 'antes' in field ? field.antes : item.antes?.[key];
      const after = typeof field === 'object' && 'despues' in field ? field.despues : item.despues?.[key];
      if (!key) return '';
      const monetary = /valor|presupuesto|pagad|obligad|apropiaci|cost|adici|vigente|compromet/i.test(key);
      const diff = after - before;
      const currency = value => new Intl.NumberFormat('es-CO', {style: 'currency', currency: 'COP', maximumFractionDigits: 0}).format(value);
      const delta = typeof before === 'number' && typeof after === 'number' ? `<small>Variación ${monetary ? escape(currency(diff)) : format(diff)}${before !== 0 ? ` (${format(diff / Math.abs(before) * 100)} %)` : ''}</small>` : '';
      const display = value => monetary && typeof value === 'number' ? escape(currency(value)) : format(value);
      return `<div class="history-field"><strong>${escape(key.replace(/([a-záéíóúñ])([A-Z])/g, '$1 $2').replace(/_/g, ' ').replace(/^./, char => char.toUpperCase()))}</strong><span>${display(before)}</span><span>${display(after)} ${delta}</span></div>`;
    }).join('');
    const source = /^https?:\/\//i.test(item.fuente || '') ? `<a href="${escape(item.fuente)}" target="_blank" rel="noopener noreferrer">Consultar fuente oficial ↗</a>` : '';
    return `<article class="history-card"><div class="history-card-head"><span class="history-badge">${escape(item.tipo)}</span><span>${item.antes == null ? 'Primera observación' : 'Cambio registrado'}</span></div><h2>${escape(item.titulo || item.id)}</h2><p class="history-meta">${item.fechaFuente ? `Fecha informada por la fuente ${date(item.fechaFuente)} · ` : ''}Consultado ${date(item.observadoEn)}</p>${item.antes == null ? '<p>Primera versión guardada para seguimiento.</p>' : ''}${rows ? `<div class="history-table"><div class="history-field history-field-header"><strong>Dato</strong><strong>Antes</strong><strong>Después</strong></div>${rows}</div>` : ''}${source}</article>`;
  }
  async function load() {
    const request = ++state.request;
    results.innerHTML = '<p>Consultando historial…</p>';
    const params = new URLSearchParams({ page: String(state.page) })
    if (state.inicial) params.set('inicial', '1');;
    if (state.tipo) params.set('tipo', state.tipo);
    if (state.id) params.set('id', state.id);
    if (state.q) params.set('q', state.q);
    try {
      const response = await fetch(`/api/curul/historial?${params}`, { cache: 'no-store' });
      // Sitio publicado (sin servidor local): el historial vive en la base de datos del equipo que lo captura.
      if (response.status === 404 && !response.headers.get('content-type')?.includes('json')) throw new Error('sin-servidor');
      if (!response.ok) throw new Error('No disponible');
      const data = await response.json();
      if (request !== state.request) return;
      results.innerHTML = `<p class="history-count">${escape(data.total)} registros ${state.id ? `· Identificación ${escape(state.id)}` : ''}</p>${data.items.length ? data.items.map(renderItem).join('') : '<div class="history-empty">No hay cambios registrados para esta selección. Activa «Incluir registros iniciales» para consultar las primeras versiones guardadas.</div>'}<nav class="history-pagination" aria-label="Páginas del historial"><button type="button" data-page="prev" ${state.page === 1 ? 'disabled' : ''}>Anterior</button><span>Página ${state.page}</span><button type="button" data-page="next" ${!data.hasMore ? 'disabled' : ''}>Siguiente</button></nav>`;
    } catch (error) {
      if (request !== state.request) return;
      if (error.message === 'sin-servidor') {
        panel.querySelectorAll('.history-controls').forEach((node) => { node.hidden = true; });
        results.innerHTML = '<div class="history-empty"><strong>El historial de versiones todavía no está disponible en esta versión pública.</strong> Las versiones anteriores de presupuestos, contratos y obras se guardan en el equipo que hace las capturas y se publicarán más adelante. Mientras tanto, cada cifra del sitio enlaza a su fuente oficial, donde se puede consultar su estado actual.</div>';
        return;
      }
      results.innerHTML = '<div class="history-empty">No fue posible consultar el historial. <button type="button" data-retry>Reintentar</button></div>';
    }
  }
  function filterFromLink() {
    const raw = sessionStorage.getItem('curul-historial-filtro');
    if (!raw) return;
    sessionStorage.removeItem('curul-historial-filtro');
    try { const filter = JSON.parse(raw); state.tipo = filter.tipo || ''; state.id = filter.id || ''; state.q = ''; state.inicial = true; initial.checked = true; state.page = 1; type.value = state.tipo; search.value = ''; } catch {}
  }
  type.addEventListener('change', () => { state.tipo = type.value; state.id = ''; state.page = 1; load(); });
  let timer;
  search.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => { state.q = search.value.trim(); state.id = ''; state.inicial = Boolean(state.q); initial.checked = state.inicial; state.page = 1; load(); }, 300); });
  panel.querySelector('#history-clear').addEventListener('click', () => { state.tipo = ''; state.id = ''; state.q = ''; state.inicial = false; initial.checked = false; state.page = 1; type.value = ''; search.value = ''; load(); });
  initial.addEventListener('change', () => { state.inicial = initial.checked; state.page = 1; load(); });
  results.addEventListener('click', event => { const button = event.target.closest('button'); if (!button) return; if (button.hasAttribute('data-retry')) load(); if (button.dataset.page) { state.page += button.dataset.page === 'next' ? 1 : -1; load(); } });
  window.addEventListener('curul:navigation', event => { if (event.detail.view === 'historial') { filterFromLink(); load(); } });
  window.addEventListener('curul:historial-actualizado', () => { if (document.body.dataset.view === 'historial') load(); });
  setInterval(() => { if (!document.hidden && document.body.dataset.view === 'historial') load(); }, 1800000);
})();
