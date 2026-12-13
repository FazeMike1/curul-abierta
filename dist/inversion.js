(() => {
  const root = document.getElementById('inversion-planes');
  if (!root) return;
  const $ = (id) => document.getElementById(id);
  const api = () => window.inversionFuentes;
  const moneyFormat = new Intl.NumberFormat('es-CO', { maximumFractionDigits: 2 });
  const numberFormat = new Intl.NumberFormat('es-CO', { maximumFractionDigits: 2 });
  const limit = 10;
  let started = false, refreshing = false, lastRefresh = 0, cut = null, projectOffset = 0, indicatorOffset = 0;
  let projectAbort, indicatorAbort, summaryAbort, planAbort, projectTimer, indicatorTimer;
  let projectHasMore = false, indicatorHasMore = false;
  let lastSummaryInfo = '', lastPlanInfo = '', lastProjectInfo = '', lastIndicatorInfo = '';
  const escape = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const numeric = (value) => value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value));
  const money = (value) => numeric(value) ? `$${moneyFormat.format(Number(value))}` : 'Sin dato informado';
  // Cifras legibles en escala colombiana (billón = 10^12); el valor exacto queda en el title.
  const compact = (amount) => {
    if (!numeric(amount)) return 'Sin dato';
    const n = Number(amount), abs = Math.abs(n), sign = n < 0 ? '−' : '';
    const fmt = (x, d) => new Intl.NumberFormat('es-CO', { maximumFractionDigits: d, minimumFractionDigits: d }).format(x);
    if (abs >= 1e12) return `${sign}$${fmt(abs / 1e12, 2)} billones`;
    if (abs >= 1e9) return `${sign}$${fmt(abs / 1e9, 0)} mil millones`;
    if (abs >= 1e6) return `${sign}$${fmt(abs / 1e6, 0)} millones`;
    return `${sign}$${fmt(abs, 0)}`;
  };
  const cell = (amount) => `<td class="num" title="${escape(money(amount))}">${escape(compact(amount))}</td>`;
  const value = (number) => numeric(number) ? numberFormat.format(Number(number)) : 'Sin dato informado';
  const variation = (initial, current) => {
    if (!numeric(initial) || !numeric(current)) return 'Sin dato informado';
    const difference = Number(current) - Number(initial);
    const sign = difference > 0 ? '+' : difference < 0 ? '−' : '';
    const ratio = Number(initial) > 0 ? ` (${sign}${numberFormat.format(Math.abs(difference) / Number(initial) * 100)} %)` : '';
    return `${sign}${money(Math.abs(difference))}${ratio}`;
  };
  const date = (input) => {
    if (!input) return 'no informada';
    const parsed = new Date(input);
    return Number.isNaN(parsed.getTime()) ? 'no informada' : new Intl.DateTimeFormat('es-CO', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Bogota' }).format(parsed);
  };
  const dayText = (input) => {
    const parsed = new Date(input);
    return !input || Number.isNaN(parsed.getTime()) ? '' : new Intl.DateTimeFormat('es-CO', { dateStyle: 'long', timeZone: 'America/Bogota' }).format(parsed);
  };
  // Los indicadores no traen fecha propia: comparten el corte del conjunto de datos del plan.
  let planCut = '';
  const freshness = (data) => {
    const state = data.state === 'cached' ? 'Datos guardados' : data.state === 'snapshot' ? 'Instantánea incluida' : 'Consulta en línea';
    return [state, data.updatedAt ? `Fuente actualizada: ${date(data.updatedAt)}` : '', `Consulta: ${date(data.checkedAt)} (hora de Colombia)`].filter(Boolean).join(' · ');
  };
  const source = (url, label) => {
    try {
      const u = new URL(url);
      if (u.protocol !== 'https:' || u.username || u.password || !(u.hostname === 'gov.co' || u.hostname.endsWith('.gov.co'))) return '';
      return `<a href="${escape(u.href)}" target="_blank" rel="noopener noreferrer">${escape(label)} ↗</a>`;
    } catch { return ''; }
  };
  const cutText = (item) => item?.year && item?.month ? `${String(item.month).padStart(2, '0')}/${item.year}` : 'corte no informado';
  const more = (prefix, offset, hasMore) => {
    $(`investment-${prefix}prev`).disabled = offset === 0;
    $(`investment-${prefix}next`).disabled = !hasMore;
    $(`investment-${prefix}page`).textContent = `Página ${Math.floor(offset / limit) + 1}`;
  };
  function renderSectors(data) {
    (window.CURUL_ULTIMO ||= {}).inversion = data;
    window.dispatchEvent(new CustomEvent('curul:inversion', { detail: data }));
    cut = data.cut;
    const sectors = Array.isArray(data.sectors) ? data.sectors : [];
    $('investment-sector-info').textContent = `Registros de inversión del PGN publicados en SIIF · ${sectors.length} ${sectors.length === 1 ? 'sector' : 'sectores'} · corte ${cutText(cut)}. Apropiación vigente y pagos acumulados de la vigencia. ${freshness(data)}`;
    lastSummaryInfo = $('investment-sector-info').textContent;
    // Tabla compacta: todas las cifras alineadas y una barra con la ejecución (pagos / vigente).
    const executed = (sector) => numeric(sector.paid) && numeric(sector.budget) && Number(sector.budget) > 0 ? Math.min(100, Number(sector.paid) / Number(sector.budget) * 100) : null;
    $('investment-sectors').innerHTML = sectors.length ? `<div class="data-table-wrap"><table class="data-table"><caption class="sr-only">Presupuesto de inversión por sector</caption><thead><tr><th scope="col">Sector</th><th scope="col" class="num">Apropiación inicial</th><th scope="col" class="num">Apropiación vigente</th><th scope="col" class="num">Variación</th><th scope="col" class="num">Pagos</th><th scope="col">Ejecución</th></tr></thead><tbody>${sectors.map((sector) => { const ratio = executed(sector); return `<tr><th scope="row">${escape(sector.name || 'Sector no informado')}</th>${cell(sector.initial)}${cell(sector.budget)}<td class="num">${escape(numeric(sector.initial) && numeric(sector.budget) && Number(sector.initial) > 0 ? `${Number(sector.budget) >= Number(sector.initial) ? '+' : '−'}${numberFormat.format(Math.abs(Number(sector.budget) / Number(sector.initial) * 100 - 100))} %` : 'Sin dato')}</td>${cell(sector.paid)}<td>${ratio === null ? 'Sin dato' : `<span class="mini-bar" role="img" aria-label="${escape(numberFormat.format(Math.round(ratio * 10) / 10))} % pagado"><span style="width:${ratio.toFixed(1)}%"></span></span><span class="mini-bar-label">${escape(numberFormat.format(Math.round(ratio)))} %</span>`}</td></tr>`; }).join('')}</tbody></table></div>` : '<p class="investment-info">No hay sectores disponibles para este corte.</p>';
    const select = $('investment-sector'), selected = select.value;
    select.innerHTML = '<option value="">Todos los sectores</option>' + sectors.map((sector) => `<option value="${escape(sector.name)}">${escape(sector.name)}</option>`).join('');
    if ([...select.options].some((option) => option.value === selected)) select.value = selected;
  }
  async function loadProjects(force = false) {
    if (!cut) { $('investment-project-status').textContent = 'Es necesario consultar primero el corte presupuestal.'; return; }
    projectAbort?.abort();
    const controller = projectAbort = new AbortController();
    $('investment-project-status').textContent = 'Consultando proyectos…';
    try {
      const data = await api().proyectos({ cut, sector: $('investment-sector').value, query: $('investment-search').value.trim(), offset: projectOffset, limit, signal: controller.signal, force });
      if (controller.signal.aborted) return;
      const items = Array.isArray(data.items) ? data.items : [];
      window.dispatchEvent(new CustomEvent('curul:inversion-proyectos-historial', { detail: { items, cut, checkedAt: data.checkedAt } }));
      $('investment-projects').innerHTML = items.length ? items.map((item) => `<article class="investment-item"><h5>${escape(item.title || 'Proyecto sin nombre informado')}</h5><p>BPIN ${escape(item.bpin || 'no informado')} · ${escape(item.sector || 'Sector no informado')}</p><dl><div><dt>Apropiación inicial</dt><dd>${escape(money(item.initial))}</dd></div><div><dt>Apropiación vigente</dt><dd>${escape(money(item.budget))}</dd></div><div><dt>Pagos de la vigencia</dt><dd>${escape(money(item.paid))}</dd></div></dl><p>Corte ${escape(cutText(cut))}</p>${source(item.url, 'Ficha oficial del proyecto')}</article>`).join('') : '<p class="investment-info">No hay proyectos para esta búsqueda y corte.</p>';
      projectHasMore = !!data.hasMore;
      more('', projectOffset, projectHasMore);
      const limitNotice = data.state === 'snapshot' ? 'Muestra de respaldo de este corte. ' : data.limited ? 'Consulta amplia limitada: afina la búsqueda o el sector para explorar más resultados. ' : '';
      $('investment-project-status').textContent = `${items.length} proyectos en esta página · Corte ${cutText(cut)}. ${limitNotice}${freshness(data)}`;
      lastProjectInfo = $('investment-project-status').textContent;
    } catch (error) {
      if (controller.signal.aborted) return;
      $('investment-project-status').textContent = `No fue posible actualizar los proyectos. Los resultados anteriores pueden corresponder a otra búsqueda o corte. ${lastProjectInfo}`;
    }
  }
  async function loadIndicators(force = false) {
    const plan = $('investment-plan').value;
    if (!plan) { $('investment-indicators').innerHTML = ''; $('investment-plan-status').textContent = 'No hay planes disponibles para consultar.'; more('indicator-', 0, false); return; }
    indicatorAbort?.abort();
    const controller = indicatorAbort = new AbortController();
    $('investment-plan-status').textContent = 'Consultando registros de indicadores…';
    try {
      const data = await api().indicadores({ plan, query: $('investment-indicator-search').value.trim(), offset: indicatorOffset, limit, signal: controller.signal, force });
      if (controller.signal.aborted) return;
      const items = Array.isArray(data.items) ? data.items : [];
      $('investment-indicators').innerHTML = items.length ? items.map((item) => `<article class="investment-item"><h5>${escape(item.name || 'Indicador sin nombre informado')}</h5>${item.line ? `<p>${escape(item.line)}</p>` : ''}<p>Unidad: ${escape(item.unit || 'No informada')}</p><dl><div><dt>Meta</dt><dd>${escape(value(item.target))}</dd></div><div><dt>Avance</dt><dd>${escape(value(item.actual))}</dd></div>${numeric(item.percent) ? `<div><dt>Porcentaje informado</dt><dd>${escape(value(item.percent))} %</dd></div>` : ''}</dl></article>`).join('') : '<p class="investment-info">No hay indicadores para esta consulta.</p>';
      indicatorHasMore = !!data.hasMore;
      more('indicator-', indicatorOffset, indicatorHasMore);
      $('investment-plan-status').textContent = `${items.length} registros de indicadores en esta página${planCut ? ` · corte de los datos: ${dayText(planCut)}` : ''}. ${freshness({ ...data, updatedAt: data.updatedAt || planCut })} · Los planes vigentes se consultan en Sinergia.`;
      lastIndicatorInfo = $('investment-plan-status').textContent;
    } catch (error) {
      if (controller.signal.aborted) return;
      $('investment-plan-status').textContent = `No fue posible actualizar los indicadores. Los resultados anteriores pueden corresponder a otra consulta. ${lastIndicatorInfo}`;
    }
  }
  async function loadSummary(force = false) {
    summaryAbort?.abort();
    const controller = summaryAbort = new AbortController();
    $('investment-sector-info').textContent = 'Consultando presupuesto por sector…';
    try {
      const data = await api().resumen({ signal: controller.signal, force });
      if (controller.signal.aborted) return;
      const previousCut = cutText(cut);
      renderSectors(data);
      if (previousCut !== cutText(cut)) projectOffset = 0;
      await loadProjects(force);
    } catch (error) {
      if (controller.signal.aborted) return;
      $('investment-sector-info').textContent = `No fue posible actualizar el presupuesto. Se conserva el último dato visible si existe. ${lastSummaryInfo}`;
      if (!cut) $('investment-project-status').textContent = 'No se pudo cargar el corte para consultar proyectos.';
    }
  }
  async function loadPlans(force = false) {
    planAbort?.abort();
    const controller = planAbort = new AbortController();
    $('investment-plan-status').textContent = 'Consultando catálogo de indicadores…';
    try {
      const data = await api().planes({ signal: controller.signal, force });
      if (controller.signal.aborted) return;
      const items = Array.isArray(data.items) ? data.items : [], select = $('investment-plan'), selected = select.value;
      select.innerHTML = items.length ? items.map((item) => `<option value="${escape(item.name)}">${escape(item.name)}${numeric(item.count) ? ` (${escape(value(item.count))} registros)` : ''}</option>`).join('') : '<option value="">Sin planes disponibles</option>';
      if ([...select.options].some((option) => option.value === selected)) select.value = selected;
      planCut = data.updatedAt || '';
      $('investment-plan-info').textContent = `Catálogo de registros del DNP${planCut ? ` · corte de los datos: ${dayText(planCut)}` : ''}. ${freshness(data)} · Los planes vigentes se consultan en Sinergia.`;
      lastPlanInfo = $('investment-plan-info').textContent;
      indicatorOffset = 0;
      await loadIndicators(force);
    } catch (error) {
      if (controller.signal.aborted) return;
      $('investment-plan-info').textContent = `No fue posible actualizar los planes. Se conserva el último dato visible si existe. ${lastPlanInfo}`;
      $('investment-plan-status').textContent = 'Catálogo no disponible.';
    }
  }
  async function refresh(force = false) {
    if (refreshing) return;
    started = true;
    refreshing = true;
    lastRefresh = Date.now();
    try {
      if (!api()) { $('investment-status').textContent = 'El servicio de datos no está disponible. Intenta actualizar más tarde.'; return; }
      $('investment-status').textContent = 'Actualizando información de fuentes oficiales…';
      await Promise.allSettled([loadSummary(force), loadPlans(force)]);
      $('investment-status').textContent = 'Consulta terminada. Cada bloque indica su fuente, corte y disponibilidad.';
    } finally { refreshing = false; }
  }
  function start() { if (!started) refresh(); }
  window.addEventListener('curul:historial-capturar', () => refresh());
  if ('IntersectionObserver' in window) {
    const observer = new IntersectionObserver((entries) => { if (entries.some((entry) => entry.isIntersecting)) { observer.disconnect(); start(); } }, { rootMargin: '200px' });
    observer.observe(root);
  } else {
    const check = () => { if (root.getBoundingClientRect().top <= window.innerHeight + 200) { window.removeEventListener('scroll', check); start(); } };
    window.addEventListener('scroll', check, { passive: true });
    check();
  }
  if (location.hash === '#inversion-planes') start();
  window.addEventListener('hashchange', () => { if (location.hash === '#inversion-planes') start(); });
  const refreshWhenReturning = () => { if (started && document.visibilityState === 'visible' && Date.now() - lastRefresh >= 30 * 60 * 1000) refresh(true); };
  window.addEventListener('focus', refreshWhenReturning);
  document.addEventListener('visibilitychange', refreshWhenReturning);
  window.setInterval(refreshWhenReturning, 60 * 1000);
  $('investment-refresh').addEventListener('click', () => refresh(true));
  $('investment-search').addEventListener('input', () => { projectAbort?.abort(); clearTimeout(projectTimer); projectTimer = setTimeout(() => { projectOffset = 0; loadProjects(); }, 350); });
  $('investment-sector').addEventListener('change', () => { projectOffset = 0; loadProjects(); });
  $('investment-prev').addEventListener('click', () => { projectOffset = Math.max(0, projectOffset - limit); loadProjects(); });
  $('investment-next').addEventListener('click', () => { if (projectHasMore) { projectOffset += limit; loadProjects(); } });
  $('investment-plan').addEventListener('change', () => { indicatorOffset = 0; loadIndicators(); });
  $('investment-indicator-search').addEventListener('input', () => { indicatorAbort?.abort(); clearTimeout(indicatorTimer); indicatorTimer = setTimeout(() => { indicatorOffset = 0; loadIndicators(); }, 350); });
  $('investment-indicator-prev').addEventListener('click', () => { indicatorOffset = Math.max(0, indicatorOffset - limit); loadIndicators(); });
  $('investment-indicator-next').addEventListener('click', () => { if (indicatorHasMore) { indicatorOffset += limit; loadIndicators(); } });
  $('investment-current-plan').addEventListener('toggle', (event) => {
    const container = $('investment-current-frame');
    if (!event.currentTarget.open || container.firstElementChild) return;
    const frame = document.createElement('iframe');
    frame.title = 'Buscador oficial de indicadores del Plan Nacional de Desarrollo en Sinergia';
    frame.referrerPolicy = 'strict-origin-when-cross-origin';
    frame.loading = 'lazy';
    frame.src = 'https://sinergia20app.dnp.gov.co/ciudadano/inicio';
    container.append(frame);
  });
})();
