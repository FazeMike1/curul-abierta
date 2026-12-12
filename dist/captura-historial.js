(() => {
  let pending = Promise.resolve();
  function send(payload) {
    const key = payload.items ? 'items' : 'eventos';
    const entries = payload[key];
    /* Sin servidor del historial (hosting estático) no se envía nada: antes cada carga
       de datos disparaba decenas de POST de 200 registros que terminaban en 404. */
    if (available === false || !entries?.length) return;
    for (let offset = 0; offset < entries.length; offset += 200) {
      const batch = entries.slice(offset, offset + 200);
      pending = pending.then(async () => {
        if (!(await probe())) return;
        const response = await fetch('/api/curul/historial', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ [key]: batch })
        });
        if (!response.ok) throw new Error('Historial no disponible');
        const result = await response.json();
        if (result.insertados > 0) {
          clearTimeout(window.curulHistorialAviso);
          window.curulHistorialAviso = setTimeout(() => window.dispatchEvent(new CustomEvent('curul:historial-actualizado')), 800);
        }
      }).catch(() => {});
    }
  }
  window.addEventListener('curul:contracts-completo', ({ detail }) => {
    if (!Array.isArray(detail.contracts) || detail.updateFailed) return;
    const fechaFuente = detail.sources?.contracts?.updatedAt || null;
    const observadoEn = detail.retrievedAt || new Date().toISOString();
    const items = detail.contracts.map(contract => ({
      tipo: 'contrato', id: contract.id, titulo: contract.reference || contract.id,
      fuente: contract.url || detail.sources?.contracts?.url, fechaFuente, observadoEn, respaldo: detail.state === 'snapshot' || !detail.state,
      datos: { proveedor: contract.supplier, valor: contract.value, estado: contract.status,
        fechaFinal: contract.endOn, diasAdicionados: contract.addedDays }
    }));
    const eventos = detail.contracts.flatMap(contract => (contract.additions || [])
      .filter(change => change.id && Number.isFinite(change.previousValue) && Number.isFinite(change.newValue))
      .map(change => ({ tipo: 'contrato', id: contract.id, evento: change.id,
        titulo: contract.reference || contract.id, antes: { valor: change.previousValue },
        despues: { valor: change.newValue }, fechaFuente: change.date || null,
        fuente: change.source || contract.url })));
    for (const contract of detail.contracts) for (const change of contract.extensions || []) {
      if (!change.id || !Number.isFinite(change.days)) continue;
      eventos.push({ tipo: 'contrato', id: contract.id, evento: change.id + '-plazo', titulo: contract.reference || contract.id,
        antes: {}, despues: { diasAdicionadosEnActo: change.days }, fechaFuente: change.date || null,
        fuente: change.source || contract.url });
    }
    send({ items }); if (eventos.length) send({ eventos });
  });
  window.addEventListener('curul:costos', ({ detail }) => {
    if (!detail?.senado || !detail?.camara || detail.updateFailed) return;
    send({ items: ['senado', 'camara'].map(chamber => ({
      tipo: 'presupuesto', id: chamber + '-' + detail.year, titulo: 'Presupuesto ' + chamber + ' ' + detail.year,
      datos: detail[chamber], fuente: detail.source, fechaFuente: detail.year + '-' + String(detail.month).padStart(2, '0'),
      observadoEn: detail.checkedAt || new Date().toISOString(), respaldo: detail.state === 'snapshot' || !!detail.updateFailed
    })) });
  });
  window.addEventListener('curul:inversion', ({ detail }) => {
    if (!Array.isArray(detail?.sectors) || detail.updateFailed) return;
    send({ items: detail.sectors.map(sector => ({
      tipo: 'presupuesto', id: 'inversion-' + (detail.cut?.year || '') + '-' + sector.name,
      titulo: 'Inversión · ' + sector.name, fuente: detail.source || 'https://www.datos.gov.co/d/f85n-h38d',
      fechaFuente: detail.cut?.year ? detail.cut.year + '-' + String(detail.cut.month).padStart(2, '0') : null,
      observadoEn: detail.checkedAt || new Date().toISOString(), respaldo: detail.state === 'snapshot' || !!detail.updateFailed,
      datos: { inicial: sector.initial, vigente: sector.budget, pagado: sector.paid }
    })) });
    send({ eventos: detail.sectors.filter(sector => Number.isFinite(sector.initial) && Number.isFinite(sector.budget) && sector.initial !== sector.budget).map(sector => ({
      tipo: 'presupuesto', id: 'inversion-' + (detail.cut?.year || '') + '-' + sector.name,
      evento: 'inicial-vigente-' + (detail.cut?.year || ''), titulo: 'Inversión · ' + sector.name,
      antes: { inicial: sector.initial }, despues: { vigente: sector.budget },
      fuente: detail.source || 'https://www.datos.gov.co/d/f85n-h38d', fechaFuente: ''
    })) });
  });
  window.addEventListener('curul:obras-historial', ({ detail }) => {
    if (!Array.isArray(detail?.works)) return;
    send({ items: detail.works.map(work => ({
      tipo: 'obra', id: String(work.bpin), titulo: work.title,
      fuente: work.budget?.url || work.progress?.url, fechaFuente: work.budget?.asOf || null, observadoEn: detail.observadoEn, respaldo: detail.respaldo,
      datos: { presupuestoInicial: work.budget?.initial, presupuestoVigente: work.budget?.current,
        pagado: work.budget?.paid, avanceFisico: work.progress?.percent, estado: work.state }
    })) });
    send({ eventos: detail.works.filter(work => Number.isFinite(work.budget?.initial) && Number.isFinite(work.budget?.current) && work.budget.initial !== work.budget.current).map(work => ({
      tipo: 'obra', id: String(work.bpin), evento: 'presupuesto-inicial-vigente-' + (work.budget.year || ''),
      titulo: work.title, antes: { presupuestoInicial: work.budget.initial }, despues: { presupuestoVigente: work.budget.current },
      fuente: work.budget.url || 'https://www.datos.gov.co/d/f85n-h38d', fechaFuente: ''
    })) });
  });
  window.addEventListener('curul:territorio-historial', ({ detail }) => {
    const data = detail.data;
    send({ items: [{ tipo: 'presupuesto', id: 'territorio-' + detail.id, titulo: 'Inversión territorial · ' + detail.id,
      fuente: data.fuente, fechaFuente: data.fuenteFecha || null, observadoEn: data.consulta || new Date().toISOString(), respaldo: !!data.stale,
      datos: { presupuesto: data.presupuesto, pagado: data.pagado } }] });
  });
  window.addEventListener('curul:territorio-obras-historial', ({ detail }) => {
    if (!Array.isArray(detail.data.proyectos)) return;
    send({ items: detail.data.proyectos.filter(project => project.bpin).map(project => ({
      tipo: 'obra', id: 'territorio-' + detail.id + '-' + String(project.bpin), titulo: project.nombre || String(project.bpin),
      fuente: project.url || detail.data.fuente, fechaFuente: detail.data.corte || null,
      observadoEn: detail.data.consulta || new Date().toISOString(), respaldo: !!detail.data.stale,
      datos: { avanceFisico: project.fisico, avanceFinanciero: project.financiero }
    })) });
  });
  window.addEventListener('curul:inversion-proyectos-historial', ({ detail }) => {
    send({ items: detail.items.filter(project => project.bpin).map(project => ({
      tipo: 'presupuesto', id: 'proyecto-' + project.bpin + '-' + detail.cut.year,
      titulo: project.title || project.bpin, fuente: project.url || 'https://www.datos.gov.co/d/f85n-h38d',
      fechaFuente: detail.cut.year + '-' + String(detail.cut.month).padStart(2, '0'),
      observadoEn: detail.checkedAt || new Date().toISOString(),
      datos: { inicial: project.initial, vigente: project.budget, pagado: project.paid }
    })) });
  });
  document.addEventListener('click', event => {
    const link = event.target.closest('[data-historial-tipo][data-historial-id]');
    if (!link) return;
    sessionStorage.setItem('curul-historial-filtro', JSON.stringify({ tipo: link.dataset.historialTipo, id: link.dataset.historialId }));
  });
  for (const section of ['costos', 'gobierno']) {
    const root = document.getElementById(section);
    const heading = root?.querySelector('.section-heading');
    if (!heading) continue;
    const link = document.createElement('a');
    link.href = '#historial';
    link.textContent = 'Ver historial ↗';
    link.addEventListener('click', () => sessionStorage.setItem('curul-historial-filtro', JSON.stringify({ tipo: 'presupuesto', id: '' })));
    heading.append(link);
  }
  function captureWorks() {
  fetch('obras-cambios-data.json', { cache: 'no-cache' }).then(response => {
    if (!response.ok) throw new Error('Datos no disponibles');
    return response.json();
  }).then(data => {
    const eventos = [];
    for (const [bpin, work] of Object.entries(data.works || {})) {
      for (const [contract, comparison] of Object.entries(work.contracts || {})) {
        for (const change of comparison.changes || []) {
          if (!change.id || (!Number.isFinite(change.amount) && !Number.isFinite(change.days))) continue;
          const despues = {};
          if (Number.isFinite(change.amount)) despues.valorAdicionado = change.amount;
          if (Number.isFinite(change.days)) despues.diasAdicionados = change.days;
          eventos.push({ tipo: 'obra', id: bpin, evento: contract + '-' + change.id, titulo: 'Obra ' + bpin,
            antes: {}, despues, fechaFuente: change.date || null, fuente: change.url || comparison.source });
        }
      }
    }
    if (eventos.length) send({ eventos });
  }).catch(() => {});
  }
  /* La captura solo tiene sentido donde existe el servidor del historial (serve-curul.py).
     En un hosting estático la sonda falla y no se descarga nada extra: antes, cada visita
     disparaba la carga de ~4,5 MB de contratos y obras aunque solo mirara la portada. */
  let available = null;
  function probe() {
    if (available !== null) return Promise.resolve(available);
    return fetch('/api/curul/historial?page=1', { cache: 'no-store' })
      .then(response => { available = response.ok; return available; })
      .catch(() => { available = false; return false; });
  }
  let lastStart = 0;
  let worksCaptured = false;
  async function start() {
    if (document.visibilityState !== 'visible' || Date.now() - lastStart < 30 * 60 * 1000) return;
    if (!(await probe())) return;
    lastStart = Date.now();
    if (!worksCaptured) { worksCaptured = true; captureWorks(); }
    window.dispatchEvent(new CustomEvent('curul:historial-capturar'));
  }
  window.addEventListener('hashchange', () => { if (location.hash === '#historial') start(); });
  document.addEventListener('visibilitychange', start);
  setTimeout(start, 1500);
  setInterval(start, 60 * 1000);
})();
