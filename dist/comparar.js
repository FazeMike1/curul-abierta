(() => {
  'use strict';
  const panel = document.getElementById('comparar-panel');
  if (!panel) return;
  const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const url = value => /^https?:\/\//i.test(value || '') ? escape(value) : '#fuentes';
  const normalize = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  let selected = [];
  try { selected = JSON.parse(localStorage.getItem('curul-comparar') || '[]'); } catch (_) { selected = []; }
  if (!Array.isArray(selected)) selected = [];
  let votes = null, laws = null, generation = 0, lastUpdate = 0;
  let votesLoading = false, lawsLoading = false, visibleVotes = 10;
  const people = () => window.CURUL_COMPARAR_PEOPLE || window.CURUL_COVERAGE?.people || [];
  const chosen = () => selected.map(id => people().find(person => String(person.id) === String(id))).filter(Boolean);
  const save = () => { try { localStorage.setItem('curul-comparar', JSON.stringify(selected)); } catch (_) {} };
  const chamber = person => person.chamber === 'senado' ? 'Senado' : 'Cámara';
  panel.innerHTML = `<div class="compare-heading"><p class="compare-eyebrow">Congreso de Colombia</p><h1>Compara a tus representantes<span>.</span></h1><p>Elige entre dos y seis congresistas para explorar su asistencia, sus votos y los proyectos que han presentado.</p></div><div class="compare-picker"><label for="compare-search">Buscar congresista</label><input id="compare-search" type="search" placeholder="Nombre, partido o cámara" autocomplete="off"><div id="compare-results" class="compare-results"></div><div id="compare-selected" class="compare-selected"></div><p id="compare-status" role="status"></p></div><div id="compare-content"></div>`;
  const search = panel.querySelector('#compare-search'), results = panel.querySelector('#compare-results'), chips = panel.querySelector('#compare-selected'), content = panel.querySelector('#compare-content'), status = panel.querySelector('#compare-status');
  function picker() {
    chips.innerHTML = chosen().map(person => `<button type="button" data-remove="${escape(person.id)}" aria-label="Quitar a ${escape(person.name)}">${escape(person.name)} <span aria-hidden="true">×</span></button>`).join('');
    const term = normalize(search.value.trim());
    if (!term) { results.innerHTML = ''; return; }
    const matches = people().filter(person => !selected.includes(String(person.id)) && normalize(`${person.name} ${person.party || ''} ${chamber(person)}`).includes(term)).slice(0, 10);
    results.innerHTML = matches.map(person => `<button type="button" data-add="${escape(person.id)}"><strong>${escape(person.name)}</strong><small>${escape(chamber(person))} · ${escape(person.party || 'Partido no informado')}</small></button>`).join('') || '<p>Sin coincidencias.</p>';
  }
  function render() {
    const members = chosen();
    if (members.length < 2) { content.innerHTML = '<div class="compare-empty">Selecciona al menos dos congresistas para comenzar la comparación.</div>'; return; }
    const cards = members.map(person => {
      const entry = votes?.byPerson?.[person.id];
      const attendance = entry?.attendance;
      const total = Number(attendance?.total || 0), present = Number(attendance?.present || 0);
      const percent = total ? Math.round(present * 1000 / total) / 10 : null;
      const law = laws?.people?.get?.(person.id) || laws?.people?.get?.(String(person.id));
      const projects = law?.projects || [];
      const projectList = projects.length ? `<p>${projects.filter(project => project.stage === 'aprobado').length} aprobados en Congreso · ${projects.filter(project => project.stage === 'ley').length} sancionados como ley</p><details><summary>Ver ${projects.length} proyectos</summary><ul class="compare-projects">${projects.map(project => `<li><a href="${url(project.url)}" target="_blank" rel="noopener noreferrer">${escape(project.title)}</a><small>${escape([project.status || project.stage, project.date].filter(Boolean).join(' · '))}</small></li>`).join('')}</ul></details>` : '<p class="compare-muted">No hay proyectos identificados en la selección disponible.</p>';
      return `<article class="compare-card"><div class="compare-card-head"><p>${escape(chamber(person))}</p><h2>${escape(person.name)}</h2><span>${escape(person.party || 'Partido no informado')}</span></div><div class="compare-block"><h3>Asistencia</h3>${total ? `<strong class="compare-number">${percent.toLocaleString('es-CO')} %</strong><div class="compare-bar"><span style="width:${Math.min(100,percent)}%"></span></div><p>${present} asistencias de ${total} registros válidos</p><p class="compare-muted">${Number(attendance.excused || 0)} ausencias justificadas · ${Number(attendance.noExcuse || 0)} sin excusa${attendance.noData ? ` · ${Number(attendance.noData)} sin dato de excusa` : ''}</p><small>${escape([attendance.from, attendance.to].filter(Boolean).join(' a '))} ${attendance.stale ? '· copia guardada' : ''}</small><p><a href="${url(attendance.source)}" target="_blank" rel="noopener noreferrer">Fuente de asistencia ↗</a></p>` : votesLoading && !entry ? '<p class="compare-muted">Consultando asistencia…</p>' : '<p class="compare-muted">Sin registros comparables de asistencia.</p>'}</div><div class="compare-block"><h3>Proyectos identificados</h3>${law && !law.failed ? `<p><strong class="compare-number">${escape(law.count)}</strong> presentados</p>${projectList}${law.stale ? '<p class="compare-muted">Se muestra una copia guardada.</p>' : ''}${(law.coverageNotes || []).map(note => `<p class="compare-muted">${escape(note)}</p>`).join('')}` : lawsLoading && !law ? '<p class="compare-muted">Consultando proyectos…</p>' : '<p class="compare-muted">Datos de proyectos temporalmente no disponibles.</p>'}</div></article>`;
    }).join('');
    const allVotes = votes?.votes || [];
    const rows = allVotes.slice(0, visibleVotes).map(vote => {
      const voteChamber = String(vote.id || '').split('|')[0];
      const label = voteChamber === 'camara' ? 'Cámara' : voteChamber === 'senado' ? 'Senado' : '';
      return `<tr><th scope="row"><a href="${url(vote.source)}" target="_blank" rel="noopener noreferrer">${escape(vote.title)}</a><small>${escape([label, vote.body, vote.date].filter(Boolean).join(' · '))}</small></th>${members.map(person => `<td>${escape(vote.choices?.[person.id] || (label && person.chamber !== voteChamber ? 'Otra cámara' : vote.body ? 'No es integrante de esta comisión' : 'Sin registro'))}</td>`).join('')}</tr>`;
    }).join('');
    let cameraCoverage = '';
    if (members.some(person => person.chamber === 'camara') && votes) {
      let message = 'Sin registros electrónicos verificados en las sesiones consultadas.';
      if (votes.cameraLatest) {
        message = `Hasta tres sesiones recientes con votos electrónicos verificables · último voto ${escape(votes.cameraLatest)}${votes.cameraStale ? ' · copia guardada' : ''}. Se excluyen votos manuales.`;
      } else if (votes.cameraUnavailable) {
        message = 'No fue posible consultar las actas. Se volverá a intentar en la próxima actualización.';
      } else if (votesLoading) {
        message = 'Consultando actas de Cámara…';
      }
      cameraCoverage = `<p>Cámara · ${message} ${votes.cameraSource ? `<a href="${url(votes.cameraSource)}" target="_blank" rel="noopener noreferrer">Fuente oficial ↗</a>` : ''}</p>`;
    }
    content.innerHTML = `<div class="compare-grid">${cards}</div><section class="compare-votes"><p class="compare-eyebrow">Decisiones documentadas</p><h2>Cómo votaron</h2><p>La tabla reúne las votaciones nominales disponibles para esta selección. «Sin registro» indica que no se encontró un voto individual en las fuentes consultadas.</p>${cameraCoverage}${rows ? `<div class="compare-table-wrap"><table><thead><tr><th scope="col">Votación</th>${members.map(person => `<th scope="col">${escape(person.name)}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></div><p>Mostrando ${Math.min(visibleVotes, allVotes.length)} de ${allVotes.length} votaciones.</p>${visibleVotes < allVotes.length ? '<button class="compare-more" type="button" data-more-votes>Ver más votaciones</button>' : ''}` : votesLoading ? '<p class="compare-empty">Consultando votaciones…</p>' : '<p class="compare-empty">No hay votaciones individuales verificadas para esta selección.</p>'}</section><p class="compare-note">Los proyectos y votaciones corresponden a los registros identificados en las fuentes consultadas. La cobertura es parcial y las cifras no representan necesariamente toda la actividad legislativa. ${escape(laws?.note || '')}</p>`;
  }
  async function refresh(force = false) {
    const members = chosen();
    picker();
    if (members.length < 2) { generation++; votes = null; laws = null; render(); status.textContent = `${members.length} de 6 seleccionados`; return; }
    if (!force && Date.now() - lastUpdate < 1800000) { render(); return; }
    const request = ++generation;
    votesLoading = true; lawsLoading = true;
    render();
    status.textContent = 'Consultando datos y fuentes oficiales…';
    await Promise.allSettled([
      Promise.resolve().then(() => window.CURUL_COMPARAR_VOTOS?.load(members, result => { if (request === generation && result) { votes = result; render(); } })).then(result => { if (request === generation && result) votes = result; }).finally(() => { if (request === generation) { votesLoading = false; render(); } }),
      Promise.resolve().then(() => window.CURUL_COMPARAR_LEYES?.load(members)).then(result => { if (request === generation && result) laws = result; }).finally(() => { if (request === generation) { lawsLoading = false; render(); } })
    ]);
    if (request !== generation) return;
    lastUpdate = Date.now();
    status.textContent = `Consulta ${new Date(lastUpdate).toLocaleString('es-CO', {timeZone:'America/Bogota'})} · Los resultados dependen de la cobertura de cada fuente.`;
    render();
  }
  // Devuelve "agregado", "repetido" o "lleno" para que quien llama confirme el resultado.
  function add(id) {
    if (selected.includes(String(id))) return 'repetido';
    if (selected.length >= 6) { status.textContent = 'Puedes comparar hasta seis congresistas.'; return 'lleno'; }
    selected.push(String(id)); save(); lastUpdate = 0; votes = null; laws = null; visibleVotes = 10; search.value = ''; refresh(true);
    return 'agregado';
  }
  window.CURUL_COMPARAR = { add };
  search.addEventListener('input', picker);
  panel.addEventListener('click', event => {
    const addButton = event.target.closest('[data-add]'), removeButton = event.target.closest('[data-remove]');
    if (addButton) add(addButton.dataset.add);
    if (removeButton) { selected = selected.filter(id => id !== removeButton.dataset.remove); save(); lastUpdate = 0; votes = null; laws = null; visibleVotes = 10; refresh(true); }
    if (event.target.closest('[data-more-votes]')) { visibleVotes += 10; render(); }
  });
  window.addEventListener('hashchange', () => { if (location.hash === '#comparar') refresh(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && location.hash === '#comparar') refresh(); });
  setInterval(() => { if (!document.hidden && location.hash === '#comparar') refresh(); }, 1800000);
  picker();
  if (location.hash === '#comparar') refresh(); else render();
})();
