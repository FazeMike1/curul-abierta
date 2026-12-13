(() => {
  const section = document.querySelector("#obras-transporte");
  if (!section) return;

  const coverage = section.querySelector("#transport-coverage");
  const status = section.querySelector("#transport-status");
  const search = section.querySelector("#transport-search");
  const list = section.querySelector("#transport-list");
  const currency = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 2 });
  const percent = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 2 });
  let works = [];
  let comparisons = {};
  let comparisonsAvailable = false;
  let comparisonCoverage = "";
  let schedules = {};
  let schedulesAvailable = false;
  let autoStarted = false;
  let autoRunning = false;
  let autoCheckedAt = 0;
  let pendingRender = false;
  let sourceStates = {};

  // Other sections above this one load asynchronously. Keep an initial direct
  // link aligned while their heights settle, unless the visitor takes control.
  const initialHash = location.hash;
  if (/^#(?:obras-transporte|obra-\d{8,20})$/.test(initialHash) && window.ResizeObserver) {
    let frame;
    const stop = () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      clearTimeout(timer);
      ["wheel", "touchstart", "pointerdown", "keydown", "hashchange"].forEach((event) => window.removeEventListener(event, stop));
    };
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const target = document.getElementById(initialHash.slice(1));
        if (target && location.hash === initialHash) target.scrollIntoView({ behavior: "instant", block: "start" });
      });
    });
    const timer = setTimeout(stop, 6000);
    ["wheel", "touchstart", "pointerdown", "keydown", "hashchange"].forEach((event) => window.addEventListener(event, stop, { passive: true }));
    observer.observe(document.body);
  }

  function escape(value) {
    return String(value ?? "").replace(/[&<>"']/g, (character) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    })[character]);
  }

  function normalize(value) {
    return String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("es");
  }

  function money(value) {
    if (value === null || value === undefined || value === "" || !Number.isFinite(Number(value))) return "Sin dato verificado";
    return `$${currency.format(Number(value))}`;
  }

  function date(value) {
    if (!value) return "Fecha de corte no informada";
    const match = String(value).match(/^(\d{4})-(\d{2})(?:-(\d{2}))?$/);
    if (!match) return "Fecha de corte no informada";
    return match[3] ? `${match[3]}/${match[2]}/${match[1]}` : `${match[2]}/${match[1]}`;
  }

  function sourceState(name, bpin) {
    const state = sourceStates[name];
    if (!state) return "Datos incluidos con la página";
    if (name !== "contracts" && !state.rows.some((row) => row.bpin === bpin)) return "Último dato incluido con la página; la consulta reciente no encontró este BPIN.";
    const checked = state.checkedAt ? new Intl.DateTimeFormat("es-CO", { timeZone: "America/Bogota", dateStyle: "short", timeStyle: "short" }).format(new Date(state.checkedAt)) : "fecha no informada";
    const updated = state.updatedAt ? new Intl.DateTimeFormat("es-CO", { timeZone: "America/Bogota", dateStyle: "short" }).format(new Date(state.updatedAt)) : "no informada";
    return `${state.state === "live" ? "Consulta en línea" : "Última consulta guardada"} · consulta ${checked} · actualización del conjunto ${updated}`;
  }

  function contractKey(contract) {
    let notice = "";
    try { notice = new URL(contract.url || "").searchParams.get("noticeUID") || ""; } catch { /* Keep the missing identifier explicit. */ }
    return `${notice}|${String(contract.reference || "").trim().toLocaleUpperCase("es")}`;
  }

  // Reportes mensuales de ejecución agregada de MinHacienda ya verificados, por corte "AAAA-MM".
  // Se enlaza solo el del corte mostrado; para otros cortes solo queda la fuente de datos.
  const siifReports = {
    "2026-11": "https://www.pte.gov.co/documents/d/pte/reporte-de-siif-ejecucion-agregada-a-noviembre?download=true",
  };

  function mergeBudget(data) {
    const asOf = `${data.cut.year}-${String(data.cut.month).padStart(2, "0")}`;
    const byId = new Map(data.rows.map((row) => [row.bpin, row]));
    for (const work of works) {
      const row = byId.get(work.bpin);
      if (!row) continue;
      work.budget = { ...work.budget, year: data.cut.year, asOf, initial: Number(row.inicial), current: Number(row.vigente), paid: Number(row.pagos) };
    }
    sourceStates.budget = data;
  }

  function mergeProgress(data) {
    const byId = new Map(data.rows.map((row) => [row.bpin, row]));
    for (const work of works) {
      const row = byId.get(work.bpin);
      if (!row) continue;
      const physical = hasNumber(row.avancefisico) ? Number(row.avancefisico) : null;
      work.progress = { ...work.progress, percent: physical >= 0 && physical <= 100 ? physical : null, asOf: null, label: "Avance físico publicado por el DNP. Fecha individual de medición no informada." };
      work.dnpCurrent = { cost: hasNumber(row.valorvigente) ? Number(row.valorvigente) : null, horizon: row.horizonte || null };
    }
    sourceStates.progress = data;
  }

  function mergeContracts(data) {
    for (const work of works) {
      const known = new Map((work.contracts || []).map((item) => [contractKey(item), item]));
      const unique = new Map();
      for (const row of data.rows.filter((item) => item.bpin === work.bpin)) {
        if (String(row.estadocontrato || "").trim().toLocaleLowerCase("es") === "borrador") continue;
        const candidate = { reference: row.referenciacontrato || "", url: typeof row.urlproceso === "object" ? row.urlproceso?.url : row.urlproceso || "" };
        const identity = contractKey(candidate);
        if (unique.has(identity)) continue;
        const previous = known.get(identity);
        unique.set(identity, {
          id: previous?.id || `${work.bpin}-${encodeURIComponent(identity)}`,
          reference: candidate.reference,
          object: row.objetodelcontrato || "",
          supplier: /^sin descripci[oó]n$/i.test(String(row.proveedor || "").trim()) ? "" : row.proveedor || "",
          value: hasNumber(row.valorcontrato) ? Number(row.valorcontrato) : null,
          status: row.estadocontrato || "",
          url: candidate.url,
          seenYear: data.year,
          historical: false,
        });
      }
      for (const [identity, previous] of known) {
        if (!unique.has(identity)) unique.set(identity, { ...previous, historical: true });
      }
      work.contracts = [...unique.values()];
      work.contractSource = { ...work.contractSource, asOf: null, coverage: `Contratos relacionados con el BPIN en el DNP y vigencia contractual ${data.year}, sin borradores. Incluye obras, servicios e interventorías. Se conservan registros anteriores que no aparecen en esta consulta; su estado actual no está verificado.${data.incomplete ? " La consulta alcanzó el límite y puede omitir registros." : ""}` };
    }
    sourceStates.contracts = data;
  }

  function renderAfterRefresh() {
    const focused = document.activeElement;
    const focusedCardId = focused?.matches(".transport-card") ? focused.id : null;
    if ((list.contains(focused) && !focusedCardId) || list.querySelector(".transport-card-detail[open]")) {
      pendingRender = true;
      coverage.textContent = "Hay datos actualizados. Cierra las fichas abiertas para mostrarlos.";
      return;
    }
    pendingRender = false;
    coverage.textContent = "Selección de corredores de Invías. Sus fuentes se consultan automáticamente cada 30 minutos mientras esta página está visible.";
    render();
    if (focusedCardId) document.getElementById(focusedCardId)?.focus({ preventScroll: true });
  }

  async function refreshSources(force = false) {
    if (autoRunning || !window.obrasFuentes || !works.length) return;
    autoRunning = true;
    try {
      const budget = window.obrasFuentes.budgets(works, force).then(async (data) => {
        mergeBudget(data);
        renderAfterRefresh();
        try { mergeContracts(await window.obrasFuentes.contracts(works, data.cut.year, force)); }
        catch (_) { if (sourceStates.contracts) sourceStates.contracts.state = "cached"; }
        renderAfterRefresh();
      }).catch(() => { if (sourceStates.budget) sourceStates.budget.state = "cached"; });
      const physical = window.obrasFuentes.progress(works, force).then((data) => {
        mergeProgress(data);
        renderAfterRefresh();
      }).catch(() => { if (sourceStates.progress) sourceStates.progress.state = "cached"; });
      await Promise.all([budget, physical]);
      autoCheckedAt = Date.now();
      renderAfterRefresh();
    } finally { autoRunning = false; }
  }

  function source(url, label) {
    if (!url) return "";
    try {
      const target = new URL(url);
      if (target.protocol !== "https:" || target.username || target.password ||
          !(target.hostname === "gov.co" || target.hostname.endsWith(".gov.co"))) return "";
      return `<a href="${escape(target.href)}" target="_blank" rel="noopener noreferrer">${escape(label)} ↗</a>`;
    } catch {
      return "";
    }
  }

  function hasNumber(value) {
    return value !== null && value !== undefined && value !== "" && Number.isFinite(Number(value));
  }

  function budgetChange(budget) {
    if (!hasNumber(budget.initial) || !hasNumber(budget.current)) return "Variación de apropiación: sin dato verificado.";
    const initial = Number(budget.initial), delta = Number(budget.current) - initial;
    const direction = delta > 0 ? "Subió" : delta < 0 ? "Bajó" : "Sin cambio";
    const ratio = initial > 0 ? ` (${percent.format(Math.abs(delta) / initial * 100)} %)` : "";
    return `Apropiación vigente frente a inicial: ${direction} ${money(Math.abs(delta))}${ratio}.`;
  }

  function contractComparisons(change) {
    const parts = [];
    if (hasNumber(change.initialValue) && hasNumber(change.currentValue)) {
      const initial = Number(change.initialValue), delta = Number(change.currentValue) - initial;
      const direction = delta > 0 ? "Subió" : delta < 0 ? "Bajó" : "Sin cambio";
      const ratio = initial > 0 ? ` (${percent.format(Math.abs(delta) / initial * 100)} %)` : "";
      parts.push(`Valor vigente frente al original: ${direction} ${money(Math.abs(delta))}${ratio}.`);
    }
    const isoDate = /^\d{4}-\d{2}-\d{2}$/;
    if (isoDate.test(change.initialEnd || "") && isoDate.test(change.currentEnd || "")) {
      const days = (Date.parse(`${change.currentEnd}T00:00:00Z`) - Date.parse(`${change.initialEnd}T00:00:00Z`)) / 86400000;
      if (Number.isFinite(days)) parts.push(days === 0 ? "La fecha prevista se mantuvo." : `La fecha prevista ${days > 0 ? "se aplazó" : "se anticipó"} ${percent.format(Math.abs(days))} días. Esto no establece por sí solo un atraso.`);
    }
    return parts.map((part) => `<p>${escape(part)}</p>`).join("");
  }

  function scheduleComparison(work) {
    const available = schedulesAvailable && Object.prototype.hasOwnProperty.call(schedules, String(work.bpin));
    const schedule = available ? schedules[String(work.bpin)] || {} : {};
    const records = Array.isArray(schedule.records) ? schedule.records : [];
    const scopeLabel = { proyecto: "Proyecto completo", contrato: "Contrato", tramo: "Tramo" };
    const baselineLabel = { original: "Programación original", vigente: "Programación vigente", "no-informada": "Versión del cronograma original o vigente no identificada" };
    const links = (items) => Array.isArray(items) ? items.map((item) => source(item.url, item.label || "Fuente oficial")).filter(Boolean).join(" ") : "";
    const content = records.map((record) => {
      const planned = hasNumber(record.plannedPercent) && Number(record.plannedPercent) >= 0 && Number(record.plannedPercent) <= 100;
      const actual = hasNumber(record.actualPercent) && Number(record.actualPercent) >= 0 && Number(record.actualPercent) <= 100;
      const comparable = planned && actual && !!record.asOf;
      const difference = comparable ? Number(record.actualPercent) - Number(record.plannedPercent) : null;
      const gap = comparable ? `${difference > 0 ? "+" : difference < 0 ? "−" : ""}${percent.format(Math.abs(difference))} puntos porcentuales` : "Pendiente de datos comparables al mismo corte";
      return `<article class="transport-schedule-record">
        <h6>${escape(record.title || "Seguimiento de avance")}</h6>
        <p class="transport-cut">${escape(scopeLabel[record.scope] || "Alcance no identificado")} · ${escape(baselineLabel[record.baseline] || baselineLabel["no-informada"])} · ${record.asOf ? `${record.dateKind === "comite" ? "Fecha del comité" : "Corte"} ${escape(record.dateLabel || date(record.asOf))}` : "Fecha no informada"}</p>
        ${record.contract ? `<p>Contrato: ${escape(record.contract)}</p>` : ""}
        ${record.scope === "tramo" ? '<p>Este avance corresponde al tramo indicado y no representa por sí solo el resto del proyecto.</p>' : ""}
        <dl class="transport-schedule-metrics">
          <div><dt>Avance previsto</dt><dd>${planned ? `${escape(percent.format(Number(record.plannedPercent)))} %` : "Pendiente"}</dd></div>
          <div><dt>Avance real</dt><dd>${actual ? `${escape(percent.format(Number(record.actualPercent)))} %` : "Pendiente"}</dd></div>
          <div><dt>Brecha: real menos previsto</dt><dd>${escape(gap)}</dd></div>
        </dl>
        ${hasNumber(record.delayDays) ? `<p>Días de atraso reportados: ${escape(percent.format(Number(record.delayDays)))}</p>` : ""}
        ${record.delayNote ? `<p>${escape(record.delayNote)}</p>` : ""}
        <div class="transport-project-source">${links(record.sources)}</div>
      </article>`;
    }).join("");
    const hasComparable = records.some((record) => hasNumber(record.plannedPercent) && Number(record.plannedPercent) >= 0 && Number(record.plannedPercent) <= 100 && hasNumber(record.actualPercent) && Number(record.actualPercent) >= 0 && Number(record.actualPercent) <= 100 && !!record.asOf);
    return `<div class="transport-schedule">
      <h5>Cronograma e interventoría</h5>
      ${schedule.note ? `<p>${escape(schedule.note)}</p>` : ""}
      ${!available ? '<p>Información de cronograma no disponible.</p>' : !hasComparable ? '<p>Sin avance previsto y real comprobados al mismo corte.</p>' : ""}
      ${content}
      <div class="transport-project-source">${links(schedule.sources)}</div>
    </div>`;
  }

  function projectComparison(project) {
    const p = project || {};
    const cost = (value) => hasNumber(value) ? money(value) : "Sin línea base pública verificada";
    const end = (value) => value ? date(value) : "Sin línea base pública verificada";
    return `<div class="transport-comparison">
      <h5>Comparación del proyecto completo</h5>
      <p>Estas cifras corresponden al proyecto completo y no a la apropiación anual.</p>
      <dl class="transport-comparison-grid">
        <div><dt>Costo inicial</dt><dd>${escape(cost(p.initialCost))}</dd></div>
        <div><dt>Costo vigente</dt><dd>${escape(hasNumber(p.currentCost) ? money(p.currentCost) : "Sin dato verificado")}</dd></div>
        <div><dt>Fecha de entrega inicial</dt><dd>${escape(end(p.initialEnd))}</dd></div>
        <div><dt>Fecha de entrega vigente</dt><dd>${escape(p.currentEnd ? date(p.currentEnd) : "Sin dato verificado")}</dd></div>
        <div><dt>Horizonte de inversión</dt><dd>${escape(p.horizon || "Sin dato verificado")}</dd></div>
        <div><dt>Estado de atraso</dt><dd>${escape(p.scheduleStatus || "Atraso sin verificar")}</dd></div>
      </dl>
      ${p.note ? `<p>${escape(p.note)}</p>` : ""}
      <p>El horizonte de inversión no es una fecha de entrega; una prórroga por sí sola no demuestra atraso.</p>
      ${source(p.source, "Fuente del proyecto completo")}
    </div>`;
  }

  function contract(item, index, change) {
    const reference = item.reference || item.id || "Referencia no informada";
    const link = source(item.url, "Ver contrato o proceso");
    const changes = Array.isArray(change?.changes) ? change.changes : [];
    const extra = change ? `<details class="transport-contract-changes"><summary>Historial de modificaciones · ${changes.length} registros verificados</summary>
      <p>El historial refleja únicamente los registros vinculados en las fuentes consultadas.</p>
      ${change.asOf ? `<p class="transport-cut">Corte de la comparación: ${escape(date(change.asOf))}</p>` : ""}
      ${change.note ? `<p>${escape(change.note)}</p>` : ""}
      <dl class="transport-comparison-grid">
        <div><dt>Valor original</dt><dd>${escape(money(change.initialValue))}</dd></div>
        <div><dt>Valor vigente</dt><dd>${escape(money(change.currentValue))}</dd></div>
        <div><dt>Fecha prevista original</dt><dd>${escape(change.initialEnd ? date(change.initialEnd) : "Sin dato verificado")}</dd></div>
        <div><dt>Fecha prevista vigente</dt><dd>${escape(change.currentEnd ? date(change.currentEnd) : "Sin dato verificado")}</dd></div>
        ${hasNumber(change.extensionDays) ? `<div><dt>Días adicionados en la ficha SECOP</dt><dd>${escape(percent.format(Number(change.extensionDays)))} días</dd></div>` : ""}
      </dl>
      ${contractComparisons(change)}
      ${changes.length ? `<ul class="transport-changes-list">${changes.map((entry) => `<li><strong>${escape(entry.label || "Modificación")}</strong>${entry.date ? ` · ${escape(date(entry.date))}` : ""}${hasNumber(entry.amount) ? ` · ${escape(money(entry.amount))}` : ""}${hasNumber(entry.days) ? ` · ${escape(percent.format(Number(entry.days)))} días` : ""}${entry.description ? `<p>${escape(entry.description)}</p>` : ""} ${source(entry.url, "Ver fuente del registro")}</li>`).join("")}</ul>` : '<p class="transport-muted">No hay modificaciones verificadas en los datos consultados.</p>'}
      ${source(change.source, "Fuente del historial contractual")}</details>` : '<p class="transport-muted">Historial de adiciones y prórrogas sin verificar.</p>';
    return `<li class="transport-contract" data-has-changes="${changes.length > 0}"${index >= 8 ? " hidden" : ""}>
      <div class="transport-contract-heading"><strong>${escape(reference)}</strong>${item.status ? `<span>${escape(item.status)}</span>` : ""}</div>
      ${item.historical ? `<p class="transport-cut">Registro histórico ${item.seenYear ? `visto en la consulta de ${escape(item.seenYear)}` : "incluido con la página"}; no apareció en la consulta actual. Estado actual no verificado.</p>` : item.seenYear ? `<p class="transport-cut">Encontrado en la consulta DNP de vigencia contractual ${escape(item.seenYear)}.</p>` : ""}
      <p>${escape(item.object || "Objeto no informado")}</p>
      <dl><div><dt>Proveedor</dt><dd>${escape(item.supplier || "No informado")}</dd></div>
      <div><dt>Valor contractual${change?.asOf ? " en la ficha del contrato; puede tener otro corte" : ""}</dt><dd>${escape(money(item.value))}</dd></div></dl>
      ${link || '<span class="transport-muted">Enlace del contrato no disponible</span>'}
      ${extra}
    </li>`;
  }

  function card(work) {
    const budget = work.budget || {};
    const progress = work.progress || {};
    const contractSource = work.contractSource || {};
    const hasProgress = progress.percent !== null && progress.percent !== undefined && progress.percent !== "" && Number.isFinite(Number(progress.percent));
    const progressValue = hasProgress ? `${percent.format(Number(progress.percent))} %` : "Sin dato verificado";
    const contracts = Array.isArray(work.contracts) ? work.contracts : null;
    const comparison = comparisons[String(work.bpin)] || {};
    const hasComparison = comparisonsAvailable && Object.prototype.hasOwnProperty.call(comparisons, String(work.bpin));
    const contractChanges = comparison.contracts || {};
    const historicalContracts = Array.isArray(comparison.historicalContracts) ? comparison.historicalContracts : [];
    const changedCount = contracts ? contracts.filter((item) => Array.isArray(contractChanges[item.id]?.changes) && contractChanges[item.id].changes.length).length : 0;
    const contractList = contracts
      ? (contracts.length ? `<ul class="transport-contracts">${contracts.map((item, index) => contract(item, index, contractChanges[item.id])).join("")}</ul>${contracts.length > 8 ? `<button class="transport-more" type="button">Ver más contratos (${contracts.length - 8})</button>` : ""}` : '<p class="transport-muted">No se identificaron contratos asociados en la fuente consultada.</p>')
      : '<p class="transport-muted">Información de contratos no disponible.</p>';
    const sourceLink = source(work.source?.url, work.source?.label || "Ver proyecto");
    const budgetSource = source(budget.url, "Fuente de presupuesto y pagos");
    const progressSource = source(progress.url, "Fuente de avance físico");
    const contractLink = source(contractSource.url, "Fuente de contratos relacionados");
    return `<article class="transport-card" id="obra-${escape(work.bpin)}" tabindex="-1"><a href="#historial" data-historial-tipo="obra" data-historial-id="${escape(work.bpin)}">Ver historial ↗</a>
      <header>
        <p class="transport-reference">BPIN ${escape(work.bpin)}</p>
        <h4>${escape(work.title || "Nombre no informado")}</h4>
        <p>${escape([work.entity, work.region].filter(Boolean).join(" · ") || "Entidad no informada")}</p>
        ${work.state ? `<p>${escape(work.state)}</p>` : ""}
      </header>
      <details class="transport-card-detail"><summary>Ver presupuesto, avance y contratos</summary>
      ${work.scopeNote ? `<p class="transport-note">${escape(work.scopeNote)}</p>` : ""}
      <div class="transport-financial">
        <h5>Presupuesto y pagos ${escape(budget.year || "")}</h5>
        <p class="transport-cut">${budget.asOf ? `Corte ${escape(date(budget.asOf))}` : "Fecha de corte no informada"} · Pesos colombianos</p>
        <dl class="transport-metrics">
          <div><dt>Apropiación inicial</dt><dd>${escape(money(budget.initial))}</dd></div>
          <div><dt>Apropiación vigente</dt><dd>${escape(money(budget.current))}</dd></div>
          <div><dt>Pagos de la vigencia</dt><dd>${escape(money(budget.paid))}</dd></div>
        </dl>
        <p class="transport-budget-change">${escape(budgetChange(budget))} ${budget.asOf ? `Corte ${escape(date(budget.asOf))}.` : "Corte no informado."}</p>
        <p class="transport-cut">Pagos acumulados de la vigencia; excluyen reservas y cuentas por pagar de años anteriores.</p>
        <p class="transport-cut">${escape(sourceState("budget", work.bpin))}</p>
        ${budgetSource} ${siifReports[String(budget.asOf || "").slice(0, 7)] ? source(siifReports[String(budget.asOf).slice(0, 7)], "Reporte SIIF de MinHacienda") : ""}
      </div>
      <div class="transport-progress">
        <div><h5>Avance físico</h5><strong>${escape(progressValue)}</strong></div>
        ${hasProgress && Number(progress.percent) >= 0 && Number(progress.percent) <= 100 ? `<div class="transport-progress-bar" aria-hidden="true"><span style="width:${Number(progress.percent)}%"></span></div>` : ""}
        <p>${escape(progress.label || "Avance reportado para el proyecto")}</p>
        <p class="transport-cut">${escape(sourceState("progress", work.bpin))}</p>
        ${progress.asOf ? `<p class="transport-cut">Corte ${escape(date(progress.asOf))}</p>` : (!progress.label ? '<p class="transport-cut">Fecha de medición no informada</p>' : "")}
        ${progressSource}
      </div>
      ${work.dnpCurrent ? `<p class="transport-cut">DNP · costo vigente del proyecto: ${escape(money(work.dnpCurrent.cost))} · horizonte: ${escape(work.dnpCurrent.horizon || "no informado")}. Fecha individual de estos datos no informada. ${progressSource}</p>` : ""}
      ${scheduleComparison(work)}
      ${projectComparison(comparison.project)}
      <details class="transport-contract-detail">
        <summary>Contratos relacionados${contracts ? ` · ${contracts.length}` : ""}</summary>
        <div class="transport-contract-content">
          ${contractSource.coverage ? `<p>${escape(contractSource.coverage)}</p>` : ""}
          <p>La relación incluye contratos de servicios e interventoría. El valor contractual corresponde a cada registro. Los pagos de la vigencia corresponden al proyecto y no identifican el pago de cada contrato.</p>
          ${contractSource.asOf ? `<p class="transport-cut">Fuente de contratos actualizada ${escape(date(contractSource.asOf))}</p>` : ""}
          <p class="transport-cut">${escape(sourceState("contracts", work.bpin))}</p>
          ${contractLink}
          ${!hasComparison ? '<p class="transport-change-summary">Información de modificaciones no disponible.</p>' : contracts?.length ? `<p class="transport-change-summary">${changedCount} contratos de esta selección tienen modificaciones históricas verificadas. La ausencia de registros verificados no demuestra que no hayan existido cambios.</p>${comparisonCoverage ? `<p class="transport-cut">${escape(comparisonCoverage)}</p>` : ""}<label class="transport-change-filter"><input type="checkbox" class="transport-changes-only"> Mostrar solo contratos con modificaciones verificadas</label><p class="transport-filter-empty transport-muted" hidden>No hay modificaciones verificadas para mostrar en esta selección.</p>` : ""}
          ${contractList}
        </div>
      </details>
      ${historicalContracts.length ? `<details class="transport-contract-detail transport-historical"><summary>Cambios en contratos de obra de otras vigencias · ${historicalContracts.length}</summary><div class="transport-contract-content"><p>Expedientes históricos vinculados al BPIN en registros de modificación de SECOP II o en informes oficiales; esta selección no representa el historial completo del proyecto.</p><ul class="transport-contracts">${historicalContracts.map((item) => contract(item, 0, item.comparison)).join("")}</ul></div></details>` : ""}
      <div class="transport-project-source">${sourceLink}<a href="#obra-${escape(work.bpin)}">Enlace a esta obra</a></div>
      </details>
    </article>`;
  }

  function render() {
    (window.CURUL_ULTIMO ||= {}).obras = works;
    window.dispatchEvent(new CustomEvent("curul:obras", { detail: works }));
    if (sourceStates.budget?.checkedAt && sourceStates.progress?.checkedAt) window.dispatchEvent(new CustomEvent("curul:obras-historial", { detail: { works, observadoEn: [sourceStates.budget.checkedAt, sourceStates.progress.checkedAt].sort()[0], respaldo: sourceStates.budget.state === 'snapshot' || sourceStates.progress.state === 'snapshot' } }));
    const query = normalize(search.value.trim());
    const results = works.filter((work) => !query || normalize([work.title, work.bpin, work.entity, work.region].join(" ")).includes(query));
    list.innerHTML = results.map(card).join("");
    status.textContent = results.length ? `${results.length} ${results.length === 1 ? "proyecto encontrado" : "proyectos encontrados"}` : "No hay proyectos para esta búsqueda.";
  }

  function openFromHash() {
    const match = location.hash.match(/^#obra-(\d{8,20})$/);
    if (!match || !works.some((work) => String(work.bpin) === match[1])) return;
    if (search.value) {
      search.value = "";
      render();
    }
    const target = document.getElementById(`obra-${match[1]}`);
    if (!target) return;
    const detail = target.querySelector(".transport-card-detail");
    if (detail) detail.open = true;
    target.scrollIntoView({ block: "start" });
    target.focus({ preventScroll: true });
  }

  search.addEventListener("input", render);
  window.addEventListener("hashchange", openFromHash);
  function updateContractList(container, limit) {
    const filtered = container.querySelector(".transport-changes-only")?.checked;
    const items = [...container.querySelectorAll(".transport-contract")];
    const eligible = items.filter((item) => !filtered || item.dataset.hasChanges === "true");
    items.forEach((item) => { item.hidden = true; });
    eligible.slice(0, limit).forEach((item) => { item.hidden = false; });
    const empty = container.querySelector(".transport-filter-empty");
    if (empty) empty.hidden = eligible.length > 0;
    let button = container.querySelector(".transport-more");
    if (eligible.length > limit) {
      if (!button) {
        button = document.createElement("button");
        button.type = "button";
        button.className = "transport-more";
        container.querySelector(".transport-contracts").after(button);
      }
      button.textContent = `Ver más contratos (${eligible.length - limit})`;
    } else if (button) button.remove();
    return eligible;
  }

  list.addEventListener("change", (event) => {
    if (event.target.matches(".transport-changes-only")) updateContractList(event.target.closest(".transport-contract-content"), 8);
  });
  list.addEventListener("toggle", () => {
    if (pendingRender && !list.querySelector(".transport-card-detail[open]") && !list.contains(document.activeElement)) renderAfterRefresh();
  }, true);
  list.addEventListener("focusout", () => {
    if (pendingRender) setTimeout(() => { if (!list.contains(document.activeElement) && !list.querySelector(".transport-card-detail[open]")) renderAfterRefresh(); }, 0);
  });
  list.addEventListener("click", (event) => {
    const button = event.target.closest(".transport-more");
    if (!button) return;
    const container = button.closest(".transport-contract-content");
    const visible = [...container.querySelectorAll(".transport-contract")].filter((item) => !item.hidden).length;
    const eligible = updateContractList(container, visible + 8);
    const next = eligible[visible];
    if (next) { next.tabIndex = -1; next.focus({ preventScroll: true }); }
  });
  // Los datos de obras (~680 KB) se descargan al abrir la vista o al acercarse a ella.
  let worksRequested = false;
  function loadWorks() {
    if (worksRequested) return;
    worksRequested = true;
  status.textContent = "Cargando obras…";
    Promise.all([fetch("obras-data.json").then((response) => {
        if (!response.ok) throw new Error("Datos no disponibles");
        return response.json();
      }), fetch("obras-cambios-data.json").then((response) => response.ok ? response.json() : null).catch(() => null), fetch("obras-avance-data.json").then((response) => response.ok ? response.json() : null).catch(() => null)])
      .then(([data, changes, progressData]) => {
        comparisonsAvailable = !!changes?.works && typeof changes.works === "object" && !Array.isArray(changes.works);
        comparisons = comparisonsAvailable ? changes.works : {};
        comparisonCoverage = typeof changes?.coverage === "string" ? changes.coverage : "";
        schedulesAvailable = !!progressData?.works && typeof progressData.works === "object" && !Array.isArray(progressData.works);
        schedules = schedulesAvailable ? progressData.works : {};
        if (!Array.isArray(data.works)) throw new Error("Datos incompletos");
        works = data.works.filter((work) => /^\d{8,20}$/.test(String(work.bpin || "")));
        coverage.textContent = [data.coverage || "Selección de proyectos de transporte.", data.retrievedAt ? `Consulta ${date(data.retrievedAt)}` : ""].filter(Boolean).join(" · ");
        render();
        openFromHash();
        const start = () => {
          if (autoStarted) return;
          autoStarted = true;
          refreshSources();
        };
        window.addEventListener("curul:historial-capturar", () => { if (!autoStarted) start(); else refreshSources(); });
        if ("IntersectionObserver" in window) {
          const observer = new IntersectionObserver((entries) => {
            if (entries.some((entry) => entry.isIntersecting)) { observer.disconnect(); start(); }
          }, { rootMargin: "200px" });
          observer.observe(section);
        } else start();
        if (location.hash === "#obras-transporte" || /^#obra-\d{8,20}$/.test(location.hash)) start();
        const refreshWhenVisible = () => {
          if (autoStarted && document.visibilityState === "visible" && Date.now() - autoCheckedAt >= 30 * 60 * 1000) refreshSources();
        };
        window.addEventListener("focus", refreshWhenVisible);
        document.addEventListener("visibilitychange", refreshWhenVisible);
        window.setInterval(refreshWhenVisible, 60 * 1000);
      })
      .catch(() => {
        coverage.textContent = "La información de obras no está disponible en este momento.";
        status.innerHTML = 'Consulta los proyectos en <a href="https://mapainversiones.dnp.gov.co/" target="_blank" rel="noopener noreferrer">Mapa Inversiones ↗</a>.';
        search.disabled = true;
      });
  }
  const wantsWorks = () => /^(obras-vista|gobierno|mapa)$/.test(document.body.dataset.view || "") || /^#obra(s-transporte|-\d{8,20})$/.test(location.hash);
  if (wantsWorks()) loadWorks();
  window.addEventListener("curul:navigation", () => { if (wantsWorks()) loadWorks(); });
  window.addEventListener("curul:historial-capturar", loadWorks);

})();
