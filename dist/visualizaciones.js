(() => {
  const number = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 1 });
  const pesos = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 0 });
  const escape = (value) => String(value ?? "").replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]);
  const valid = (value) => value !== null && value !== undefined && value !== "" && Number.isFinite(Number(value));
  const money = (value) => valid(value) ? `$${pesos.format(Number(value) / 1000000)} millones` : "Sin dato";
  const percentage = (value) => valid(value) ? `${number.format(value)} %` : "Sin dato";
  const width = (value) => Math.min(100, Math.max(0, Number(value) || 0));
  const formatCut = (year, month) => year && month ? `${String(month).padStart(2, "0")}/${year}` : "no informado";
  const controls = (label, entries, selected, attribute) => `<div class="visual-switch" role="group" aria-label="${label}">${entries.map(([key, text]) => `<button type="button" ${attribute}="${key}" aria-pressed="${key === selected}">${text}</button>`).join("")}</div>`;

  const costsContainer = document.querySelector("#costos .costs-summary");
  let costsData = null;
  let chamber = "ambas";
  const costsChart = document.createElement("section");
  costsChart.className = "visual-card visual-budget";
  costsChart.setAttribute("aria-label", "Comparación de ejecución presupuestal");
  costsContainer?.after(costsChart);
  function renderCosts() {
    if (!costsData || !costsContainer) return;
    const values = chamber === "ambas" ? {
      budget: costsData.senado.budget + costsData.camara.budget,
      obligated: costsData.senado.obligated + costsData.camara.obligated,
      paid: costsData.senado.paid + costsData.camara.paid,
    } : costsData[chamber];
    const max = Math.max(values.budget, values.obligated, values.paid, 1);
    const rows = [["Apropiación vigente", values.budget, "budget"], ["Gasto obligado", values.obligated, "obligated"], ["Pagos", values.paid, "paid"]];
    costsChart.innerHTML = `<div class="visual-heading"><div><p class="visual-kicker">Ejecución presupuestal</p><h3>Del presupuesto al pago</h3><p>Compara los recursos autorizados, el gasto reconocido y los desembolsos de la vigencia.</p></div>${controls("Cámara", [["ambas", "Ambas"], ["senado", "Senado"], ["camara", "Cámara"]], chamber, "data-budget-view")}</div><div class="visual-bars">${rows.map(([label, value, key]) => `<div class="visual-bar-row"><div class="visual-bar-label"><span>${label}</span><strong>${money(value)}</strong></div><div class="visual-track" aria-hidden="true"><span class="visual-fill visual-fill--${key}" style="width:${width(value / max * 100)}%"></span></div></div>`).join("")}</div><p class="visual-caption">Acumulado de la vigencia · corte ${formatCut(costsData.year, costsData.month)}. Valores en millones de pesos. Las barras comparten escala.</p>`;
  }
  costsChart.addEventListener("click", (event) => {
    const button = event.target.closest("[data-budget-view]");
    if (!button) return;
    chamber = button.dataset.budgetView;
    renderCosts();
    costsChart.querySelector(`[data-budget-view="${chamber}"]`)?.focus();
  });
  window.addEventListener("curul:costos", (event) => { costsData = event.detail; renderCosts(); });
  const chamberElements = document.querySelectorAll("#costos .costs-chamber");
  if (chamberElements.length === 2) {
    const readChamber = (element) => {
      const amounts = [...element.querySelectorAll(".costs-values dd")].map((item) => Number(item.textContent.replace(/[^\d]/g, "")) * 1000000);
      return { budget: amounts[0], obligated: amounts[1], paid: amounts[2] };
    };
    costsData = { year: 2026, month: 11, senado: readChamber(chamberElements[0]), camara: readChamber(chamberElements[1]) };
    renderCosts();
  }

  const worksContainer = document.getElementById("transport-coverage");
  const worksChart = document.createElement("section");
  worksChart.className = "visual-card visual-works";
  worksChart.setAttribute("aria-label", "Comparación de obras");
  worksContainer?.after(worksChart);
  let works = [];
  let worksMetric = "physical";
  function renderWorks() {
    if (!works.length || !worksContainer) return;
    const rows = works.map((work) => {
      const physical = valid(work.progress?.percent) ? Number(work.progress.percent) : null;
      const budget = work.budget || {};
      const paid = valid(budget.paid) && valid(budget.current) && Number(budget.current) > 0 ? Number(budget.paid) / Number(budget.current) * 100 : null;
      return { work, value: worksMetric === "physical" ? physical : paid };
    }).sort((first, second) => (second.value ?? -1) - (first.value ?? -1));
    worksChart.innerHTML = `<div class="visual-heading"><div><p class="visual-kicker">Obras en perspectiva</p><h3>Explora el avance</h3><p>Selecciona una obra para abrir su ficha con contratos y fuentes.</p></div>${controls("Dato a comparar", [["physical", "Avance físico"], ["paid", "Pagos de la vigencia"]], worksMetric, "data-works-view")}</div><div class="visual-work-list">${rows.map(({ work, value }) => `<a class="visual-work-row" href="#obra-${escape(work.bpin)}"><span class="visual-work-name">${escape(work.title || "Proyecto sin nombre")}</span><span class="visual-work-track" aria-hidden="true"><span style="width:${width(value)}%"></span></span><strong>${percentage(value)}</strong><span aria-hidden="true">↗</span></a>`).join("")}</div><p class="visual-caption">${worksMetric === "physical" ? "Avance físico publicado por el DNP. Las fechas individuales de medición pueden no estar informadas." : "Pagos de cada vigencia como porcentaje de su apropiación vigente. Consulta el corte y alcance en cada ficha."} Cada obra tiene su propia fuente y fecha.</p>`;
  }
  worksChart.addEventListener("click", (event) => {
    const button = event.target.closest("[data-works-view]");
    if (!button) {
      const link = event.target.closest("a[href^='#obra-']");
      if (link) {
        const target = document.getElementById(link.hash.slice(1));
        const detail = target?.querySelector(".transport-card-detail");
        if (detail) detail.open = true;
      }
      return;
    }
    worksMetric = button.dataset.worksView;
    renderWorks();
    worksChart.querySelector(`[data-works-view="${worksMetric}"]`)?.focus();
  });
  window.addEventListener("curul:obras", (event) => { works = event.detail; renderWorks(); });

  const sectorsContainer = document.getElementById("investment-sector-info");
  const sectorsChart = document.createElement("section");
  sectorsChart.className = "visual-card visual-sectors";
  sectorsChart.setAttribute("aria-label", "Comparación de inversión por sector");
  sectorsContainer?.after(sectorsChart);
  let sectorData = null;
  let sectorMetric = "budget";
  function renderSectors() {
    if (!sectorData || !sectorsContainer) return;
    const sectors = (sectorData.sectors || []).filter((sector) => valid(sector[sectorMetric])).slice().sort((first, second) => Number(second[sectorMetric]) - Number(first[sectorMetric])).slice(0, 8);
    const max = Math.max(...sectors.map((sector) => Number(sector[sectorMetric])), 1);
    sectorsChart.innerHTML = `<div class="visual-heading"><div><p class="visual-kicker">Inversión nacional</p><h4>Los sectores con más recursos</h4><p>Ocho sectores con mayor valor en el corte consultado.</p></div>${controls("Indicador de inversión", [["budget", "Apropiación vigente"], ["paid", "Pagos"]], sectorMetric, "data-sector-view")}</div><div class="visual-bars">${sectors.map((sector) => `<div class="visual-bar-row"><div class="visual-bar-label"><span>${escape(sector.name || "Sector no informado")}</span><strong>${money(sector[sectorMetric])}</strong></div><div class="visual-track" aria-hidden="true"><span class="visual-fill visual-fill--sector" style="width:${width(Number(sector[sectorMetric]) / max * 100)}%"></span></div></div>`).join("") || '<p>No hay valores disponibles para este corte.</p>'}</div><p class="visual-caption">Inversión del Presupuesto General de la Nación · corte ${formatCut(sectorData.cut?.year, sectorData.cut?.month)}. Cifras en millones de pesos.</p>`;
  }
  sectorsChart.addEventListener("click", (event) => {
    const button = event.target.closest("[data-sector-view]");
    if (!button) return;
    sectorMetric = button.dataset.sectorView;
    renderSectors();
    sectorsChart.querySelector(`[data-sector-view="${sectorMetric}"]`)?.focus();
  });
  window.addEventListener("curul:inversion", (event) => { sectorData = event.detail; renderSectors(); });

  /* Composición del gasto: una barra apilada al 100 % sobre cada lista de rubros.
     Lee los anchos que ya pinta costos.js, así que se actualiza sola con cada corte. */
  const tooltip = document.createElement("div");
  tooltip.className = "viz-tooltip";
  document.body.append(tooltip);
  const compositionColors = ["#1f6ad1", "#f47230", "#6a4ce2"];
  // Texto oscuro sobre naranja y gris: el blanco no alcanza el contraste mínimo (WCAG AA).
  const compositionInk = { "#f47230": "#1b1f27", "#9aa3b1": "#1b1f27" };
  function renderComposition(list) {
    let bar = list.previousElementSibling;
    if (!bar?.classList.contains("composition")) {
      bar = document.createElement("div");
      bar.className = "composition";
      list.before(bar);
    }
    const rows = [...list.children].map((item) => ({
      name: item.querySelector(".spending-row strong")?.textContent.trim() || "",
      detail: item.querySelector(".spending-row span")?.textContent.trim() || "",
      share: parseFloat(item.querySelector(".spending-bar > span")?.style.width) || 0,
    })).filter((row) => row.share > 0).sort((a, b) => b.share - a.share);
    if (!rows.length) { bar.hidden = true; return; }
    const top = rows.slice(0, 3);
    const rest = rows.slice(3);
    const segments = top.map((row, index) => ({ ...row, color: compositionColors[index] }));
    if (rest.length) {
      const share = rest.reduce((sum, row) => sum + row.share, 0);
      segments.push({ name: "Otros rubros", detail: rest.map((row) => row.name).join(", "), share, color: "#9aa3b1" });
    }
    const label = (value) => `${value.toLocaleString("es-CO", { maximumFractionDigits: 1 })} %`;
    bar.hidden = false;
    bar.innerHTML = `<div class="composition-track" role="img" aria-label="Composición del gasto: ${segments.map((seg) => `${escape(seg.name)} ${label(seg.share)}`).join(", ")}">${segments.map((seg, index) => `<span class="composition-seg" data-index="${index}" style="--w:${seg.share}%;--c:${seg.color};--t:${compositionInk[seg.color] || "#fff"}">${seg.share >= 9 ? `<b>${label(seg.share)}</b>` : ""}</span>`).join("")}</div><ul class="composition-legend">${segments.map((seg) => `<li><i style="--c:${seg.color}"></i>${escape(seg.name)} <strong>${label(seg.share)}</strong></li>`).join("")}</ul>`;
    bar._segments = segments;
  }
  document.querySelectorAll(".spending-list").forEach((list) => {
    renderComposition(list);
    new MutationObserver(() => renderComposition(list)).observe(list, { subtree: true, attributes: true, attributeFilter: ["style"], characterData: true, childList: true });
  });
  document.addEventListener("pointermove", (event) => {
    const seg = event.target.closest?.(".composition-seg");
    if (!seg) { tooltip.classList.remove("is-visible"); return; }
    const data = seg.closest(".composition")?._segments?.[seg.dataset.index];
    if (!data) return;
    tooltip.innerHTML = `<strong>${escape(data.name)}</strong><span>${escape(data.detail)}</span>`;
    tooltip.style.left = `${Math.min(window.innerWidth - tooltip.offsetWidth - 12, event.clientX + 14)}px`;
    tooltip.style.top = `${Math.max(12, event.clientY - tooltip.offsetHeight - 14)}px`;
    tooltip.classList.add("is-visible");
  }, { passive: true });
})();
