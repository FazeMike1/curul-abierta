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
  const minus = "−";
  const oneDecimal = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 1 });
  // Escala colombiana: billones (10^12), mil millones (10^9) y millones (10^6).
  function compactMoney(value) {
    if (!valid(value)) return "Sin dato";
    const amount = Number(value);
    const abs = Math.abs(amount);
    const sign = amount < 0 ? minus : "";
    if (abs >= 1e12) {
      const scaled = Math.round(abs / 1e11) / 10;
      return `${sign}$${oneDecimal.format(scaled)} ${scaled === 1 ? "billón" : "billones"}`;
    }
    if (abs >= 1e9) {
      const scaled = abs / 1e9;
      return `${sign}$${scaled < 10 ? oneDecimal.format(Math.round(scaled * 10) / 10) : pesos.format(Math.round(scaled))} mil millones`;
    }
    if (abs >= 1e6) return `${sign}$${abs / 1e6 < 10 ? oneDecimal.format(Math.round(abs / 1e5) / 10) : pesos.format(Math.round(abs / 1e6))} millones`;
    return `${sign}$${pesos.format(abs)}`;
  }
  const reducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
  const isActivationKey = (event) => event.key === "Enter" || event.key === " " || event.key === "Spacebar";

  /* Tooltip compartido por todos los gráficos (estilos en diseno.css). Los elementos con data-tip
     muestran el HTML que devuelve htmlFor(elemento) al pasar el puntero o al recibir foco. */
  const tooltip = document.createElement("div");
  tooltip.className = "viz-tooltip";
  tooltip.setAttribute("aria-hidden", "true");
  document.body.append(tooltip);
  function showTip(html, x, y) {
    tooltip.innerHTML = html;
    tooltip.style.left = `${Math.max(8, Math.min(window.innerWidth - tooltip.offsetWidth - 12, x + 14))}px`;
    tooltip.style.top = `${Math.max(12, y - tooltip.offsetHeight - 14)}px`;
    tooltip.classList.add("is-visible");
  }
  const hideTip = () => tooltip.classList.remove("is-visible");
  function bindTip(root, htmlFor) {
    root.addEventListener("pointermove", (event) => {
      const element = event.target.closest?.("[data-tip]");
      const html = element && root.contains(element) ? htmlFor(element) : "";
      if (html) showTip(html, event.clientX, event.clientY); else hideTip();
    }, { passive: true });
    root.addEventListener("pointerleave", hideTip);
    root.addEventListener("focusin", (event) => {
      const element = event.target.closest?.("[data-tip]");
      const html = element ? htmlFor(element) : "";
      if (!html) return;
      const box = element.getBoundingClientRect();
      showTip(html, box.left + box.width / 2, box.top);
    });
    root.addEventListener("focusout", hideTip);
  }
  /* Vuelve a dibujar un gráfico cuando cambia el ancho real de su contenedor. */
  function observeWidth(element, callback) {
    let last = -1;
    let frame = 0;
    const check = () => {
      frame = 0;
      const current = Math.round(element.getBoundingClientRect().width);
      if (current === last) return;
      last = current;
      callback();
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(check); };
    if (typeof ResizeObserver === "function") new ResizeObserver(schedule).observe(element);
    else window.addEventListener("resize", schedule);
  }
  /* Conserva el foco del teclado al redibujar: guarda la clave data-focus-key del elemento activo y se la
     devuelve al equivalente tras el redibujado. */
  function keepFocus(root, redraw) {
    const active = document.activeElement;
    const key = active && active !== document.body && root.contains(active) ? active.closest?.("[data-focus-key]")?.dataset.focusKey : undefined;
    redraw();
    if (key === undefined) return;
    [...root.querySelectorAll("[data-focus-key]")].find((element) => element.dataset.focusKey === key)?.focus({ preventScroll: true });
  }
  // Parte un texto en líneas de hasta maxChars; sin recortar palabras (se usa para etiquetas completas).
  function wrapWords(text, maxChars) {
    const lines = [];
    let current = "";
    for (const word of String(text).split(/\s+/).filter(Boolean)) {
      const next = current ? `${current} ${word}` : word;
      if (next.length <= maxChars || !current) current = next; else { lines.push(current); current = word; }
    }
    if (current) lines.push(current);
    return lines;
  }
  // Etiquetas con elipsis: devuelve como máximo maxLines líneas de hasta maxChars caracteres.
  function fitLines(text, maxChars, maxLines) {
    if (maxChars < 4 || maxLines < 1) return [];
    const lines = wrapWords(text, maxChars);
    const cut = (line) => line.length > maxChars ? `${line.slice(0, Math.max(1, maxChars - 1)).trimEnd()}…` : line;
    if (lines.length <= maxLines) return lines.map(cut);
    const kept = lines.slice(0, maxLines);
    kept[maxLines - 1] = cut(`${kept[maxLines - 1]} …`.length > maxChars ? `${kept[maxLines - 1].slice(0, Math.max(1, maxChars - 1)).trimEnd()}…` : `${kept[maxLines - 1]} …`);
    return kept;
  }
  const svgAttr = (value) => escape(String(value));
  const round1 = (value) => Math.round(value * 10) / 10;

  /* squarify:start */
  // Treemap «squarified» (Bruls, Huizing y van Wijk, 2000). items: [{ value, ... }] con value > 0.
  // Devuelve [{ item, x, y, w, h }] que llenan exactamente el rectángulo dado.
  function squarify(items, x, y, w, h) {
    const total = items.reduce((sum, item) => sum + item.value, 0);
    if (!items.length || !(total > 0) || !(w > 0) || !(h > 0)) return [];
    const scale = (w * h) / total;
    const queue = items.map((item) => ({ item, area: item.value * scale })).sort((a, b) => b.area - a.area);
    const output = [];
    const rect = { x, y, w, h };
    const worst = (row, side) => {
      const sum = row.reduce((acc, node) => acc + node.area, 0);
      const max = Math.max(...row.map((node) => node.area));
      const min = Math.min(...row.map((node) => node.area));
      return Math.max((side * side * max) / (sum * sum), (sum * sum) / (side * side * min));
    };
    const place = (row, last) => {
      const sum = row.reduce((acc, node) => acc + node.area, 0);
      if (rect.w >= rect.h) {
        const columnWidth = last ? rect.w : sum / rect.h;
        let cursor = rect.y;
        row.forEach((node, index) => {
          const height = last && index === row.length - 1 ? rect.y + rect.h - cursor : node.area / columnWidth;
          output.push({ item: node.item, x: rect.x, y: cursor, w: columnWidth, h: height });
          cursor += height;
        });
        rect.x += columnWidth;
        rect.w -= columnWidth;
      } else {
        const rowHeight = last ? rect.h : sum / rect.w;
        let cursor = rect.x;
        row.forEach((node, index) => {
          const width = last && index === row.length - 1 ? rect.x + rect.w - cursor : node.area / rowHeight;
          output.push({ item: node.item, x: cursor, y: rect.y, w: width, h: rowHeight });
          cursor += width;
        });
        rect.y += rowHeight;
        rect.h -= rowHeight;
      }
    };
    let row = [];
    let index = 0;
    while (index < queue.length) {
      const node = queue[index];
      const side = Math.min(rect.w, rect.h);
      if (!row.length || worst([...row, node], side) <= worst(row, side)) { row.push(node); index++; }
      else { place(row, false); row = []; }
    }
    if (row.length) place(row, true);
    return output;
  }
  /* squarify:end */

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
  const onCosts = (detail) => { costsData = detail; renderCosts(); };
  window.addEventListener("curul:costos", (event) => onCosts(event.detail));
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
  let scatterTips = [];
  const clampPercent = (value) => Math.min(100, Math.max(0, value));
  function renderWorks() {
    if (!works.length || !worksContainer) return;
    const switcher = controls("Dato a comparar", [["physical", "Avance físico"], ["paid", "Pagos de la vigencia"], ["scatter", "Físico vs. pagos"]], worksMetric, "data-works-view");
    if (worksMetric === "scatter") {
      worksChart.innerHTML = `<div class="visual-heading"><div><p class="visual-kicker">Obras en perspectiva</p><h3>Avance físico frente a pagos</h3><p>Cada burbuja es una obra: su tamaño es la apropiación vigente. Selecciona una para abrir su ficha con contratos y fuentes.</p></div>${switcher}</div><div class="sc-wrap"></div><p class="sc-readout" data-sc-readout aria-live="polite">Pasa el cursor o enfoca una burbuja para leer su detalle aquí.</p><div class="visual-caption sc-summary"></div>`;
      drawScatter();
      return;
    }
    scatterTips = [];
    const rows = works.map((work) => {
      const physical = valid(work.progress?.percent) ? Number(work.progress.percent) : null;
      const budget = work.budget || {};
      const paid = valid(budget.paid) && valid(budget.current) && Number(budget.current) > 0 ? Number(budget.paid) / Number(budget.current) * 100 : null;
      return { work, value: worksMetric === "physical" ? physical : paid };
    }).sort((first, second) => (second.value ?? -1) - (first.value ?? -1));
    worksChart.innerHTML = `<div class="visual-heading"><div><p class="visual-kicker">Obras en perspectiva</p><h3>Explora el avance</h3><p>Selecciona una obra para abrir su ficha con contratos y fuentes.</p></div>${switcher}</div><div class="visual-work-list">${rows.map(({ work, value }) => `<a class="visual-work-row" href="#obra-${escape(work.bpin)}"><span class="visual-work-name">${escape(work.title || "Proyecto sin nombre")}</span><span class="visual-work-track" aria-hidden="true"><span style="width:${width(value)}%"></span></span><strong>${percentage(value)}</strong><span aria-hidden="true">↗</span></a>`).join("")}</div><p class="visual-caption">${worksMetric === "physical" ? "Avance físico publicado por el DNP. Las fechas individuales de medición pueden no estar informadas." : "Pagos de cada vigencia como porcentaje de su apropiación vigente. Consulta el corte y alcance en cada ficha."} Cada obra tiene su propia fuente y fecha.</p>`;
  }
  /* Dispersión: X = % pagado de la apropiación vigente, Y = avance físico, radio ∝ √apropiación vigente. */
  function drawScatter() {
    const wrap = worksChart.querySelector(".sc-wrap");
    const summary = worksChart.querySelector(".sc-summary");
    if (!wrap || !summary) return;
    const containerWidth = wrap.clientWidth;
    const mobile = containerWidth > 0 && containerWidth < 560;
    const W = mobile ? 600 : 900;
    const H = mobile ? 640 : 520;
    const scale = (containerWidth || W) / W;
    const fs = Math.max(11, 12.5 / scale);
    const points = [];
    let omitted = 0;
    for (const work of works) {
      const current = work.budget?.current;
      const paid = work.budget?.paid;
      const progress = work.progress?.percent;
      if (!valid(current) || !valid(paid) || !valid(progress) || Number(current) <= 0 || Number(paid) < 0) { omitted++; continue; }
      points.push({ work, bpin: String(work.bpin ?? ""), title: String(work.title || "Proyecto sin nombre"), current: Number(current), pay: Number(paid) / Number(current) * 100, phys: clampPercent(Number(progress)) });
    }
    scatterTips = [];
    if (!points.length) {
      wrap.innerHTML = "";
      summary.textContent = `No hay obras con pagos, apropiación vigente y avance físico publicados para dibujar este gráfico.${omitted ? ` ${omitted} ${omitted === 1 ? "obra omitida" : "obras omitidas"} por falta de dato publicado.` : ""}`;
      return;
    }
    const roots = points.map((point) => Math.sqrt(point.current));
    const rootMin = Math.min(...roots);
    const rootMax = Math.max(...roots);
    const k = 1 / Math.max(scale, 0.75);
    const rMin = 6 * k;
    const rMax = 26 * k;
    const radius = (point) => rootMax > rootMin ? rMin + (Math.sqrt(point.current) - rootMin) / (rootMax - rootMin) * (rMax - rMin) : (rMin + rMax) / 2;
    const left = fs * 4.8;
    const right = rMax + fs * 1.5;
    const top = fs * 1.6;
    const bottom = fs * 4.4;
    const x0 = left;
    const x1 = W - right;
    const y0 = H - bottom;
    const y1 = top;
    const mapX = (value) => x0 + value / 100 * (x1 - x0);
    const mapY = (value) => y0 - value / 100 * (y0 - y1);
    const f = (value) => round1(value);
    const ticks = [0, 25, 50, 75, 100];
    const grid = ticks.map((tick) => `<line class="sc-grid" x1="${f(mapX(tick))}" y1="${f(y0)}" x2="${f(mapX(tick))}" y2="${f(y1)}"/><line class="sc-grid" x1="${f(x0)}" y1="${f(mapY(tick))}" x2="${f(x1)}" y2="${f(mapY(tick))}"/><text class="sc-tick" x="${f(mapX(tick))}" y="${f(y0 + fs * 1.5)}" text-anchor="middle" font-size="${f(fs)}">${tick} %</text><text class="sc-tick" x="${f(x0 - fs * 0.7)}" y="${f(mapY(tick) + fs * 0.35)}" text-anchor="end" font-size="${f(fs)}">${tick} %</text>`).join("");
    const zone = `<polygon class="sc-zone" points="${f(mapX(20))},${f(mapY(0))} ${f(mapX(100))},${f(mapY(0))} ${f(mapX(100))},${f(mapY(80))}"/>`;
    const zoneText = "Mayor ejecución financiera que avance físico reportado";
    const zoneLines = wrapWords(zoneText, Math.floor((x1 - x0) * 0.6 / (fs * 0.56)));
    const zoneLabel = `<text class="sc-zone-label" text-anchor="end" font-size="${f(fs)}">${zoneLines.map((line, index) => `<tspan x="${f(x1 - fs * 0.6)}" y="${f(y0 - fs * 0.7 - (zoneLines.length - 1 - index) * fs * 1.25)}">${escape(line)}</tspan>`).join("")}</text>`;
    const ordered = points.slice().sort((first, second) => radius(second) - radius(first));
    let zoneCount = 0;
    let overCount = 0;
    const dots = ordered.map((point, index) => {
      const over = point.pay > 100;
      if (over) overCount++;
      if (point.pay - point.phys > 20) zoneCount++;
      const r = radius(point);
      const cx = mapX(Math.min(100, point.pay));
      const cy = mapY(point.phys);
      const payText = `${oneDecimal.format(round1(point.pay))} %`;
      const physText = `${oneDecimal.format(round1(point.phys))} %`;
      const label = `${point.title}${point.bpin ? `, BPIN ${point.bpin}` : ""}: pagado ${payText}${over ? " (supera 100 %, se muestra en el borde)" : ""}, avance físico ${physText}, apropiación vigente ${compactMoney(point.current)}${point.bpin ? ". Enter abre la ficha de la obra" : ""}`;
      scatterTips[index] = { point, payText, physText, over };
      const marker = over ? `<path class="sc-over" aria-hidden="true" d="M${f(cx + r + fs * 0.3)} ${f(cy - fs * 0.45)} L${f(cx + r + fs * 1.1)} ${f(cy)} L${f(cx + r + fs * 0.3)} ${f(cy + fs * 0.45)} Z"/>` : "";
      return `<circle class="sc-dot${over ? " is-over" : ""}" cx="${f(cx)}" cy="${f(cy)}" r="${f(r)}" tabindex="0" role="${point.bpin ? "link" : "img"}" aria-label="${svgAttr(label)}" data-sc="${index}" data-tip="${index}" data-focus-key="${svgAttr(point.bpin || `sin-bpin-${index}`)}"/>${marker}`;
    }).join("");
    const axisX = `<text class="sc-axis-title" x="${f((x0 + x1) / 2)}" y="${f(H - fs * 0.6)}" text-anchor="middle" font-size="${f(fs * 1.05)}">% pagado de la apropiación vigente</text>`;
    const axisY = `<text class="sc-axis-title" transform="translate(${f(fs * 1.2)} ${f((y0 + y1) / 2)}) rotate(-90)" text-anchor="middle" font-size="${f(fs * 1.05)}">Avance físico reportado (%)</text>`;
    const diagonal = `<line class="sc-diag" x1="${f(mapX(0))}" y1="${f(mapY(0))}" x2="${f(mapX(100))}" y2="${f(mapY(100))}"/>`;
    wrap.innerHTML = `<svg class="sc-svg" viewBox="0 0 ${W} ${H}" width="100%" role="group" aria-label="Dispersión de ${points.length} obras: porcentaje pagado frente a avance físico">${zone}${grid}${diagonal}${zoneLabel}${dots}${axisX}${axisY}</svg>`;
    const notes = [`${points.length} ${points.length === 1 ? "obra con ambos datos publicados" : "obras con ambos datos publicados"}. ${zoneCount} ${zoneCount === 1 ? "tiene" : "tienen"} un porcentaje pagado más de 20 puntos por encima de su avance físico reportado (zona sombreada).`];
    notes.push("La línea punteada marca igual porcentaje pagado y avance físico. Una diferencia puede responder a anticipos, hitos contractuales o fechas de medición distintas; por sí sola no indica una irregularidad.");
    if (overCount) notes.push(`${overCount} ${overCount === 1 ? "obra supera" : "obras superan"} 100 % de pagos; se muestran en el borde derecho con un marcador triangular.`);
    if (omitted) notes.push(`${omitted} ${omitted === 1 ? "obra omitida" : "obras omitidas"} por falta de dato publicado (pagos, apropiación vigente o avance físico).`);
    summary.textContent = notes.join(" ");
  }
  function workTip(element) {
    const entry = scatterTips[Number(element.dataset.tip)];
    if (!entry) return "";
    return `<strong>${escape(entry.point.title)}</strong><span>${entry.point.bpin ? `BPIN ${escape(entry.point.bpin)}<br>` : ""}Apropiación vigente: ${escape(compactMoney(entry.point.current))}<br>Pagado: ${escape(entry.payText)}${entry.over ? " (se muestra en el borde)" : ""}<br>Avance físico: ${escape(entry.physText)}</span>`;
  }
  function showWorkReadout(element) {
    const entry = scatterTips[Number(element.dataset.sc)];
    const readout = worksChart.querySelector("[data-sc-readout]");
    if (!entry || !readout) return;
    readout.textContent = `${entry.point.title}${entry.point.bpin ? ` · BPIN ${entry.point.bpin}` : ""} · Apropiación vigente ${compactMoney(entry.point.current)} · Pagado ${entry.payText} · Avance físico ${entry.physText}`;
  }
  function openWork(bpin) {
    const target = document.getElementById(`obra-${bpin}`);
    const detail = target?.querySelector(".transport-card-detail");
    if (detail) detail.open = true;
    if (location.hash === `#obra-${bpin}`) target?.scrollIntoView({ behavior: reducedMotion() ? "auto" : "smooth", block: "start" });
    else location.hash = `obra-${bpin}`;
  }
  worksChart.addEventListener("click", (event) => {
    const button = event.target.closest("[data-works-view]");
    if (!button) {
      const dot = event.target.closest("[data-sc]");
      if (dot) {
        const entry = scatterTips[Number(dot.dataset.sc)];
        if (entry?.point.bpin) openWork(entry.point.bpin);
        return;
      }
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
  worksChart.addEventListener("keydown", (event) => {
    const dot = event.target.closest?.("[data-sc]");
    if (!dot || !isActivationKey(event)) return;
    event.preventDefault();
    dot.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
  worksChart.addEventListener("pointerover", (event) => { const dot = event.target.closest?.("[data-sc]"); if (dot) showWorkReadout(dot); });
  worksChart.addEventListener("focusin", (event) => { const dot = event.target.closest?.("[data-sc]"); if (dot) showWorkReadout(dot); });
  bindTip(worksChart, workTip);
  observeWidth(worksChart, () => { if (worksMetric === "scatter" && works.length) keepFocus(worksChart, drawScatter); });
  let worksSignature = "";
  const onWorks = (detail) => {
    const signature = JSON.stringify(detail);
    if (signature === worksSignature) return;
    worksSignature = signature;
    works = detail;
    keepFocus(worksChart, renderWorks);
  };
  window.addEventListener("curul:obras", (event) => onWorks(event.detail));

  const sectorsContainer = document.getElementById("investment-sector-info");
  const sectorsChart = document.createElement("section");
  sectorsChart.className = "visual-card visual-sectors";
  sectorsChart.setAttribute("aria-label", "Comparación de inversión por sector");
  sectorsContainer?.after(sectorsChart);
  let sectorData = null;
  let sectorMetric = "budget";
  let sectorChart = "treemap";
  let sectorTips = [];
  const sectorSelect = () => document.getElementById("investment-sector");
  const executionOf = (budget, paid) => valid(budget) && valid(paid) && Number(budget) > 0 ? Number(paid) / Number(budget) * 100 : null;
  const executionClass = (percent) => percent === null ? "nd" : percent > 75 ? "hi" : percent >= 55 ? "mid" : "lo";
  const executionName = { hi: "alta", mid: "media", lo: "baja", nd: "sin dato" };
  /* El ancho por carácter es una estimación: tras dibujar, mide cada línea y la recorta
     con «…» si se sale del bloque; si ni así cabe, quita la etiqueta (el dato sigue en
     el tooltip y en el aria-label). */
  function fitTreemapLabels(svg) {
    if (!svg?.getBBox) return;
    // Sección oculta: nada se puede medir (todo da 0). Espera a que el gráfico tenga tamaño.
    if (!svg.getBoundingClientRect().width) {
      if ("ResizeObserver" in window) {
        const watcher = new ResizeObserver(() => {
          if (!svg.isConnected) { watcher.disconnect(); return; }
          if (svg.getBoundingClientRect().width) { watcher.disconnect(); fitTreemapLabels(svg); }
        });
        watcher.observe(svg);
      }
      return;
    }
    svg.querySelectorAll(".tm-cell").forEach((cell) => {
      const box = cell.querySelector("rect")?.getBBox();
      if (!box) return;
      const limit = box.x + box.width - 4;
      cell.querySelectorAll("text").forEach((text) => {
        const lines = text.querySelectorAll("tspan").length ? [...text.querySelectorAll("tspan")] : [text];
        for (const line of lines) {
          let content = line.textContent;
          const overflows = () => { const b = line.getBBox(); return b.x + b.width > limit; };
          while (content.length > 3 && overflows()) {
            content = content.replace(/…$/, "").slice(0, -1).trimEnd();
            line.textContent = `${content}…`;
          }
          if (overflows()) { text.remove(); break; }
        }
      });
    });
  }

  function renderSectors() {
    if (!sectorData || !sectorsContainer) return;
    const switches = `<div class="visual-controls">${controls("Tipo de gráfico", [["treemap", "Treemap"], ["bars", "Barras"]], sectorChart, "data-sector-chart")}${controls("Indicador de inversión", [["budget", "Apropiación vigente"], ["paid", "Pagos"]], sectorMetric, "data-sector-view")}</div>`;
    if (sectorChart === "treemap") {
      sectorTips = [];
      sectorsChart.innerHTML = `<div class="visual-heading"><div><p class="visual-kicker">Inversión nacional</p><h4>Cómo se reparte la inversión</h4><p>El tamaño de cada bloque es el valor del sector en el corte consultado. El color indica cuánto de su apropiación vigente ya se ha pagado.</p></div>${switches}</div><div class="tm-wrap"></div><ul class="tm-legend" aria-label="Leyenda de ejecución"><li><i class="tm-swatch tm-hi"></i>Alta: más de 75 %</li><li><i class="tm-swatch tm-mid"></i>Media: 55 % a 75 %</li><li><i class="tm-swatch tm-lo"></i>Baja: menos de 55 %</li><li><i class="tm-swatch tm-nd"></i>Sin dato (borde discontinuo)</li></ul><p class="tm-jump" hidden><a href="#investment-projects" data-sector-jump></a></p><div class="visual-caption tm-summary"></div><p class="visual-caption">Inversión del Presupuesto General de la Nación · corte ${formatCut(sectorData.cut?.year, sectorData.cut?.month)}. Ejecución = pagos ÷ apropiación vigente. Cifras en pesos colombianos.</p>`;
      drawTreemap();
      return;
    }
    const sectors = (sectorData.sectors || []).filter((sector) => valid(sector[sectorMetric])).slice().sort((first, second) => Number(second[sectorMetric]) - Number(first[sectorMetric])).slice(0, 8);
    const max = Math.max(...sectors.map((sector) => Number(sector[sectorMetric])), 1);
    sectorsChart.innerHTML = `<div class="visual-heading"><div><p class="visual-kicker">Inversión nacional</p><h4>Los sectores con más recursos</h4><p>Ocho sectores con mayor valor en el corte consultado.</p></div>${switches}</div><div class="visual-bars">${sectors.map((sector) => `<div class="visual-bar-row"><div class="visual-bar-label"><span>${escape(sector.name || "Sector no informado")}</span><strong>${money(sector[sectorMetric])}</strong></div><div class="visual-track" aria-hidden="true"><span class="visual-fill visual-fill--sector" style="width:${width(Number(sector[sectorMetric]) / max * 100)}%"></span></div></div>`).join("") || '<p>No hay valores disponibles para este corte.</p>'}</div><p class="visual-caption">Inversión del Presupuesto General de la Nación · corte ${formatCut(sectorData.cut?.year, sectorData.cut?.month)}. Cifras en millones de pesos.</p>`;
  }
  const metricLabel = () => sectorMetric === "budget" ? "apropiación vigente" : "pagos";
  function drawTreemap() {
    const wrap = sectorsChart.querySelector(".tm-wrap");
    const summary = sectorsChart.querySelector(".tm-summary");
    if (!wrap || !summary || !sectorData) return;
    const all = Array.isArray(sectorData.sectors) ? sectorData.sectors : [];
    const usable = all.filter((sector) => valid(sector[sectorMetric]) && Number(sector[sectorMetric]) > 0).map((sector) => ({ kind: "sector", sector, name: String(sector.name || "Sector no informado"), value: Number(sector[sectorMetric]) }));
    const omitted = all.length - usable.length;
    sectorTips = [];
    if (!usable.length) {
      wrap.innerHTML = "";
      summary.textContent = `No hay sectores con valor publicado de ${metricLabel()} para este corte.${omitted ? ` ${omitted} ${omitted === 1 ? "registro omitido" : "registros omitidos"} por falta de dato publicado.` : ""}`;
      sectorsChart.querySelector(".tm-legend")?.setAttribute("hidden", "");
      return;
    }
    sectorsChart.querySelector(".tm-legend")?.removeAttribute("hidden");
    const total = usable.reduce((sum, item) => sum + item.value, 0);
    let items = usable;
    const small = usable.filter((item) => item.value / total < 0.015);
    if (small.length >= 2) {
      const members = small.slice().sort((first, second) => second.value - first.value);
      const complete = members.every((item) => valid(item.sector.budget) && valid(item.sector.paid));
      items = [...usable.filter((item) => item.value / total >= 0.015), { kind: "other", members, name: "Otros sectores", value: members.reduce((sum, item) => sum + item.value, 0), complete }];
    }
    const containerWidth = wrap.clientWidth;
    const mobile = containerWidth > 0 && containerWidth < 560;
    const W = mobile ? 600 : 1000;
    const H = mobile ? 720 : 560;
    const scale = (containerWidth || W) / W;
    const fs = (mobile ? 13 : 14) / scale;
    const pctFs = (mobile ? 12 : 12.5) / scale;
    const pad = fs * 0.6;
    const gap = 3;
    const f = (value) => round1(value);
    const percentOf = (value) => value / total < 0.001 ? "menos de 0,1 %" : `${oneDecimal.format(round1(value / total * 100))} %`;
    const counts = { hi: 0, mid: 0, lo: 0, nd: 0 };
    const cells = squarify(items, 0, 0, W, H).map(({ item, x, y, w, h }, index) => {
      const isOther = item.kind === "other";
      let percent;
      if (isOther) {
        const budget = item.members.reduce((sum, member) => sum + Number(member.sector.budget), 0);
        const paid = item.members.reduce((sum, member) => sum + Number(member.sector.paid), 0);
        percent = item.complete ? executionOf(budget, paid) : null;
      } else percent = executionOf(item.sector.budget, item.sector.paid);
      const cls = executionClass(percent);
      if (isOther) item.members.forEach((member) => { counts[executionClass(executionOf(member.sector.budget, member.sector.paid))]++; });
      else counts[cls]++;
      sectorTips[index] = { item, percent, cls };
      const rx = x + gap / 2;
      const ry = y + gap / 2;
      const rw = Math.max(0, w - gap);
      const rh = Math.max(0, h - gap);
      const percentText = percent === null ? "Sin dato" : `${Math.round(percent)} % ejecutado`;
      const shortPercent = percent === null ? "Sin dato" : `${Math.round(percent)} %`;
      // 0,66: ancho medio de un carácter en negrita; con 0,6 palabras largas («Tecnologías») se salían del bloque.
      const maxChars = Math.floor((rw - pad * 2) / (fs * 0.66));
      const availableLines = Math.floor((rh - pad * 2 + fs * 0.2) / (fs * 1.25));
      let labels = "";
      if (maxChars >= 4 && availableLines >= 1) {
        const percentLine = availableLines >= 2 ? [percentText, shortPercent].find((text) => text.length * pctFs * 0.6 <= rw - pad * 2) : undefined;
        const nameLines = fitLines(item.name, maxChars, Math.min(3, availableLines - (percentLine ? 1 : 0)));
        if (nameLines.length) {
          const tx = rx + pad;
          const first = ry + pad + fs * 0.85;
          labels = `<text class="tm-name" font-size="${f(fs)}">${nameLines.map((line, lineIndex) => `<tspan x="${f(tx)}" y="${f(first + lineIndex * fs * 1.25)}">${escape(line)}</tspan>`).join("")}</text>`;
          if (percentLine) labels += `<text class="tm-pct" font-size="${f(pctFs)}" x="${f(tx)}" y="${f(first + nameLines.length * fs * 1.25)}">${escape(percentLine)}</text>`;
        }
      }
      const shareText = `${percentOf(item.value)} del total`;
      const name = escape(item.name);
      const label = isOther
        ? `Otros sectores, ${item.members.length} sectores agrupados con menos de 1,5 % del total cada uno: ${metricLabel()} ${compactMoney(item.value)}, ${shareText}. Ejecución ${percent === null ? "sin dato" : `${Math.round(percent)} %`}. Este bloque no filtra proyectos.`
        : `${item.name}: apropiación vigente ${compactMoney(item.sector.budget).toLowerCase() === "sin dato" ? "sin dato" : compactMoney(item.sector.budget)}, pagos ${valid(item.sector.paid) ? compactMoney(item.sector.paid) : "sin dato"}, ejecución ${percent === null ? "sin dato" : `${Math.round(percent)} % (${executionName[cls]})`}. Activar para ver los proyectos de este sector.`;
      const rectFill = cls === "nd" ? ' fill="url(#tm-nodata-pattern)"' : "";
      return `<g class="tm-cell tm-${cls}${isOther ? " tm-other" : ""}" role="${isOther ? "img" : "button"}" tabindex="0" aria-label="${svgAttr(label)}" data-tip="${index}" data-focus-key="${isOther ? "\u0000otros" : name}"${isOther ? "" : ` data-sector-name="${name}" aria-pressed="false"`}><rect class="tm-rect" x="${f(rx)}" y="${f(ry)}" width="${f(rw)}" height="${f(rh)}" rx="4"${rectFill}/>${labels}</g>`;
    });
    const largest = items.slice().sort((first, second) => second.value - first.value)[0];
    wrap.innerHTML = `<svg class="tm-svg" viewBox="0 0 ${W} ${H}" width="100%" role="group" aria-label="Treemap de ${usable.length} sectores por ${metricLabel()}"><defs><pattern id="tm-nodata-pattern" width="10" height="10" patternUnits="userSpaceOnUse"><rect width="10" height="10" style="fill:var(--surface-3)"/><path d="M-2 12 L12 -2" style="stroke:var(--ink-3);stroke-width:1.2;opacity:.55"/></pattern></defs>${cells.join("")}</svg>`;
    fitTreemapLabels(wrap.querySelector("svg"));
    const notes = [`${usable.length} ${usable.length === 1 ? "sector" : "sectores"} en el gráfico, por ${metricLabel()}. El mayor es ${largest.name} con ${compactMoney(largest.value)} (${percentOf(largest.value)} del total).`];
    notes.push(`Ejecución alta: ${counts.hi}; media: ${counts.mid}; baja: ${counts.lo}; sin dato: ${counts.nd}.`);
    if (items.some((item) => item.kind === "other")) notes.push("«Otros sectores» agrupa los sectores con menos de 1,5 % del total; ese bloque no filtra proyectos y su detalle aparece al pasar el cursor o enfocarlo.");
    if (omitted) notes.push(`${omitted} ${omitted === 1 ? "registro omitido" : "registros omitidos"} por falta de dato publicado o valor no positivo en ${metricLabel()}.`);
    summary.textContent = notes.join(" ");
    updateSectorSelection();
  }
  function sectorTip(element) {
    const entry = sectorTips[Number(element.dataset.tip)];
    if (!entry) return "";
    const { item, percent } = entry;
    const executionText = percent === null ? "Sin dato" : `${oneDecimal.format(round1(percent))} %`;
    if (item.kind === "other") {
      const listed = item.members.slice(0, 12).map((member) => `${escape(member.name)} (${escape(compactMoney(member.value))})`).join("<br>");
      const rest = item.members.length > 12 ? `<br>y ${item.members.length - 12} más` : "";
      return `<strong>Otros sectores · ${item.members.length} agrupados</strong><span>Suma de ${escape(metricLabel())}: ${escape(compactMoney(item.value))}<br>Ejecución del grupo: ${escape(executionText)}<br>${listed}${rest}</span>`;
    }
    const { initial, budget, paid } = item.sector;
    let variation = "Sin dato";
    if (valid(initial) && valid(budget)) {
      const difference = Number(budget) - Number(initial);
      const sign = difference >= 0 ? "+" : minus;
      variation = `${sign}${compactMoney(Math.abs(difference))}${Number(initial) > 0 ? ` (${sign}${oneDecimal.format(round1(Math.abs(difference / Number(initial) * 100)))} %)` : ""}`;
    }
    return `<strong>${escape(item.name)}</strong><span>Apropiación inicial: ${escape(compactMoney(initial))}<br>Apropiación vigente: ${escape(compactMoney(budget))}<br>Variación: ${escape(variation)}<br>Pagado: ${escape(compactMoney(paid))}<br>Ejecución: ${escape(executionText)}</span>`;
  }
  function updateSectorSelection() {
    const value = sectorSelect()?.value || "";
    sectorsChart.querySelectorAll("[data-sector-name]").forEach((cell) => {
      const selected = value !== "" && cell.dataset.sectorName === value;
      cell.classList.toggle("is-selected", selected);
      cell.setAttribute("aria-pressed", String(selected));
    });
    const jump = sectorsChart.querySelector(".tm-jump");
    if (!jump) return;
    jump.hidden = !value;
    const link = jump.querySelector("a");
    if (link && value) link.textContent = `Ver proyectos de ${value} ↓`;
  }
  function selectSector(name) {
    const select = sectorSelect();
    if (!select || ![...select.options].some((option) => option.value === name)) return;
    select.value = name;
    select.dispatchEvent(new Event("change", { bubbles: true }));
    updateSectorSelection();
  }
  sectorsChart.addEventListener("click", (event) => {
    const chartButton = event.target.closest("[data-sector-chart]");
    if (chartButton) {
      sectorChart = chartButton.dataset.sectorChart;
      hideTip();
      renderSectors();
      sectorsChart.querySelector(`[data-sector-chart="${sectorChart}"]`)?.focus();
      return;
    }
    const button = event.target.closest("[data-sector-view]");
    if (button) {
      sectorMetric = button.dataset.sectorView;
      hideTip();
      renderSectors();
      sectorsChart.querySelector(`[data-sector-view="${sectorMetric}"]`)?.focus();
      return;
    }
    if (event.target.closest("[data-sector-jump]")) {
      event.preventDefault();
      const target = document.getElementById("investment-projects");
      if (!target) return;
      target.scrollIntoView({ behavior: reducedMotion() ? "auto" : "smooth", block: "start" });
      target.setAttribute("tabindex", "-1");
      target.focus({ preventScroll: true });
      return;
    }
    const cell = event.target.closest("[data-sector-name]");
    if (cell) selectSector(cell.dataset.sectorName);
  });
  sectorsChart.addEventListener("keydown", (event) => {
    const cell = event.target.closest?.("[data-sector-name]");
    if (!cell || !isActivationKey(event)) return;
    event.preventDefault();
    selectSector(cell.dataset.sectorName);
  });
  bindTip(sectorsChart, sectorTip);
  sectorSelect()?.addEventListener("change", updateSectorSelection);
  observeWidth(sectorsChart, () => { if (sectorChart === "treemap" && sectorData) keepFocus(sectorsChart, drawTreemap); });
  let sectorSignature = "";
  const onSectors = (detail) => {
    const signature = JSON.stringify([detail?.sectors, detail?.cut]);
    if (signature === sectorSignature) return;
    sectorSignature = signature;
    sectorData = detail;
    keepFocus(sectorsChart, renderSectors);
  };
  window.addEventListener("curul:inversion", (event) => onSectors(event.detail));
  // Los datos en caché pueden emitirse antes de que cargue este archivo: toma el último valor.
  const previous = window.CURUL_ULTIMO || {};
  if (previous.costos) onCosts(previous.costos);
  if (previous.obras) onWorks(previous.obras);
  if (previous.inversion) onSectors(previous.inversion);

  /* Composición del gasto: una barra apilada al 100 % sobre cada lista de rubros.
     Lee los anchos que ya pinta costos.js, así que se actualiza sola con cada corte. */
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
    if (event.target.closest?.("[data-tip]")) return;
    const seg = event.target.closest?.(".composition-seg");
    if (!seg) { tooltip.classList.remove("is-visible"); return; }
    const data = seg.closest(".composition")?._segments?.[seg.dataset.index];
    if (!data) return;
    tooltip.innerHTML = `<strong>${escape(data.name)}</strong><span>${escape(data.detail)}</span>`;
    tooltip.style.left = `${Math.min(window.innerWidth - tooltip.offsetWidth - 12, event.clientX + 14)}px`;
    tooltip.style.top = `${Math.max(12, event.clientY - tooltip.offsetHeight - 14)}px`;
    tooltip.classList.add("is-visible");
  }, { passive: true });

  /* Dispersión de congresistas (al final de #asistencia). Se dibuja al abrir el panel, cuando los globales ya existen. */
  const peopleHost = document.getElementById("asistencia");
  if (peopleHost) {
    const peopleCard = document.createElement("section");
    peopleCard.className = "visual-card visual-people";
    peopleCard.setAttribute("aria-label", "Dispersión de congresistas: asistencia y votaciones");
    peopleCard.innerHTML = '<details class="visual-provider-details"><summary><span><span class="visual-kicker">Congresistas en perspectiva</span><strong>Asistencia y votaciones nominales por congresista</strong></span><span class="visual-provider-summary">Ver gráfico</span></summary><div class="visual-provider-content"></div></details>';
    peopleHost.append(peopleCard);
    const peopleDetails = peopleCard.querySelector("details");
    const peopleBody = peopleCard.querySelector(".visual-provider-content");
    let peopleChamber = "ambas";
    let peoplePoints = [];
    let peopleCurrent = 0;
    const roster = () => window.CURUL_COMPARAR_PEOPLE || window.CURUL_COVERAGE?.people || [];
    const chamberName = (person) => person.chamber === "senado" ? "Senado" : person.chamber === "camara" ? "Cámara" : "Corporación no informada";
    // Misma regla que la ficha: una sesión cuenta una vez y se descarta si sus registros se contradicen.
    function attendanceRate(person) {
      const asistencia = window.CURUL_ASISTENCIA;
      if (!asistencia?.summarize || !asistencia.category) return null;
      const bySession = new Map();
      for (const item of person.attendance || []) {
        if (!item || !item.date || !item.status || !asistencia.category(item)) continue;
        const key = String(item.session ?? item.date);
        if (!bySession.has(key)) bySession.set(key, []);
        bySession.get(key).push(item);
      }
      const records = [...bySession.values()].filter((items) => new Set(items.map((item) => asistencia.category(item))).size === 1).map((items) => items[0]);
      const summary = asistencia.summarize(records);
      return summary.total ? { rate: summary.rate, present: summary.presente, total: summary.total } : null;
    }
    function niceStep(maximum) {
      const raw = Math.max(1, maximum) / 4;
      const magnitude = 10 ** Math.floor(Math.log10(raw));
      return [1, 2, 5, 10].map((factor) => factor * magnitude).find((step) => step >= raw) || 10 * magnitude;
    }
    /* Una corporación se excluye si su máximo de votaciones registradas por persona es < 5: es falta de
       cobertura de la fuente, no baja participación. Si la cobertura llega, vuelve sola. */
    function peopleCoverage() {
      const maximum = new Map();
      for (const person of roster()) {
        if (!person.chamber) continue;
        const count = Array.isArray(person.votes) ? person.votes.length : 0;
        maximum.set(person.chamber, Math.max(maximum.get(person.chamber) || 0, count));
      }
      const chambers = [...maximum.keys()].sort();
      return { available: chambers.filter((key) => maximum.get(key) >= 5), excluded: chambers.filter((key) => maximum.get(key) < 5).map((key) => ({ key, max: maximum.get(key) })) };
    }
    const chamberLabel = (key) => key === "senado" ? "Senado" : key === "camara" ? "Cámara" : key;
    function updatePeopleTitle() {
      const { available } = peopleCoverage();
      const title = peopleCard.querySelector("summary strong");
      if (title) title.textContent = available.length === 1 ? `Asistencia y votaciones nominales ${available[0] === "camara" ? "de la" : "del"} ${chamberLabel(available[0])}` : "Asistencia y votaciones nominales por congresista";
    }
    function renderPeopleShell() {
      const { available } = peopleCoverage();
      if (peopleChamber !== "ambas" && !available.includes(peopleChamber)) peopleChamber = "ambas";
      const switcher = available.length >= 2 ? controls("Corporación", [["ambas", "Ambas"], ...available.map((key) => [key, chamberLabel(key)])], peopleChamber, "data-people-chamber") : "";
      peopleBody.innerHTML = `<p>Cada punto es un congresista. Horizontal: porcentaje de asistencia a plenarias con estado registrado. Vertical: número de votaciones nominales registradas en las fuentes. El color indica el partido; también figura en la leyenda, en el detalle y en la descripción de cada punto.</p>${switcher}<p class="visual-caption pp-coverage"></p><div class="pp-wrap"></div><ul class="vz-legend pp-legend" aria-label="Leyenda de partidos"></ul><p class="visual-caption pp-hint">Teclado: Tab entra al gráfico, las flechas recorren los puntos de izquierda a derecha, Enter o Espacio abre la ficha.</p><div class="visual-caption pp-summary"></div>`;
      drawPeople();
    }
    function drawPeople() {
      const wrap = peopleBody.querySelector(".pp-wrap");
      const summary = peopleBody.querySelector(".pp-summary");
      const legend = peopleBody.querySelector(".pp-legend");
      if (!wrap || !summary || !legend) return;
      const partidos = window.CURUL_PARTIDOS;
      const previousId = peoplePoints[peopleCurrent]?.person.id;
      const coverage = peopleCoverage();
      const coverageNote = peopleBody.querySelector(".pp-coverage");
      if (coverageNote) {
        const names = coverage.available.map(chamberLabel).join(" y ");
        coverageNote.textContent = coverage.excluded.length ? `${names ? `Solo se grafica ${names}.` : "No se grafica ninguna corporación."} Para ${coverage.excluded.map((entry) => `${entry.key === "camara" ? "la" : "el"} ${chamberLabel(entry.key)}`).join(" y ")} las fuentes abiertas registran como máximo ${Math.max(...coverage.excluded.map((entry) => entry.max)) === 1 ? "una votación nominal" : `${Math.max(...coverage.excluded.map((entry) => entry.max))} votaciones nominales`} por ${coverage.excluded.length === 1 && coverage.excluded[0].key === "camara" ? "representante" : "congresista"}, así que no permiten comparar.` : "";
      }
      updatePeopleTitle();
      const points = [];
      let omitted = 0;
      let considered = 0;
      for (const person of roster()) {
        if (!coverage.available.includes(person.chamber) || (peopleChamber !== "ambas" && person.chamber !== peopleChamber)) continue;
        considered++;
        const attendance = attendanceRate(person);
        const votes = Array.isArray(person.votes) ? person.votes.length : 0;
        if (!attendance || votes <= 0) { omitted++; continue; }
        const family = partidos?.family ? partidos.family(person.party) : null;
        points.push({ person, rate: attendance.rate, present: attendance.present, sessions: attendance.total, votes, color: family?.color || partidos?.color?.(person.party) || "#9aa3b1", familyLabel: family?.label || "Partido no informado" });
      }
      hideTip();
      if (!points.length) {
        wrap.innerHTML = "";
        legend.innerHTML = "";
        summary.textContent = `No hay congresistas con asistencia y votaciones publicadas para esta selección.${omitted ? ` ${omitted} omitidos por falta de dato publicado.` : ""}`;
        peoplePoints = [];
        return;
      }
      points.sort((first, second) => first.rate - second.rate || first.votes - second.votes || String(first.person.name).localeCompare(String(second.person.name), "es"));
      peoplePoints = points;
      const found = points.findIndex((point) => point.person.id === previousId);
      peopleCurrent = found >= 0 ? found : 0;
      const containerWidth = wrap.clientWidth;
      const mobile = containerWidth > 0 && containerWidth < 560;
      const W = mobile ? 600 : 900;
      const H = mobile ? 600 : 520;
      const scale = (containerWidth || W) / W;
      const fs = Math.max(11, 12.5 / scale);
      const dotRadius = 5 / Math.max(scale, 0.7);
      const maxVotes = Math.max(...points.map((point) => point.votes));
      const step = niceStep(maxVotes);
      const yTop = Math.ceil(maxVotes / step) * step;
      const x0 = fs * 4.6;
      const x1 = W - dotRadius - fs;
      const y0 = H - fs * 4.4;
      const y1 = fs * 1.2;
      const mapX = (value) => x0 + value / 100 * (x1 - x0);
      const mapY = (value) => y0 - value / yTop * (y0 - y1);
      const f = (value) => round1(value);
      const xTicks = [0, 25, 50, 75, 100];
      const yTicks = [];
      for (let tick = 0; tick <= yTop + 1e-9; tick += step) yTicks.push(tick);
      const grid = xTicks.map((tick) => `<line class="sc-grid" x1="${f(mapX(tick))}" y1="${f(y0)}" x2="${f(mapX(tick))}" y2="${f(y1)}"/><text class="sc-tick" x="${f(mapX(tick))}" y="${f(y0 + fs * 1.5)}" text-anchor="middle" font-size="${f(fs)}">${tick} %</text>`).join("")
        + yTicks.map((tick) => `<line class="sc-grid" x1="${f(x0)}" y1="${f(mapY(tick))}" x2="${f(x1)}" y2="${f(mapY(tick))}"/><text class="sc-tick" x="${f(x0 - fs * 0.7)}" y="${f(mapY(tick) + fs * 0.35)}" text-anchor="end" font-size="${f(fs)}">${pesos.format(tick)}</text>`).join("");
      const dots = points.map((point, index) => {
        const label = `${point.person.name || "Congresista"}, ${point.familyLabel}${point.person.party && point.person.party !== point.familyLabel ? ` (${point.person.party})` : ""}, ${chamberName(point.person)}: asistencia ${oneDecimal.format(round1(point.rate))} % (${point.present} de ${point.sessions} sesiones), ${point.votes} ${point.votes === 1 ? "votación registrada" : "votaciones registradas"}. Enter abre la ficha`;
        return `<circle class="pp-dot" data-pp="${index}" data-tip="${index}" data-focus-key="${svgAttr(point.person.id ?? index)}" cx="${f(mapX(point.rate))}" cy="${f(mapY(point.votes))}" r="${f(dotRadius)}" fill="${svgAttr(point.color)}" tabindex="${index === peopleCurrent ? 0 : -1}" role="button" aria-label="${svgAttr(label)}"/>`;
      }).join("");
      const axisX = `<text class="sc-axis-title" x="${f((x0 + x1) / 2)}" y="${f(H - fs * 0.6)}" text-anchor="middle" font-size="${f(fs * 1.05)}">% de asistencia a plenarias</text>`;
      const axisY = `<text class="sc-axis-title" transform="translate(${f(fs * 1.2)} ${f((y0 + y1) / 2)}) rotate(-90)" text-anchor="middle" font-size="${f(fs * 1.05)}">Votaciones nominales registradas</text>`;
      wrap.innerHTML = `<svg class="pp-svg sc-svg" viewBox="0 0 ${W} ${H}" width="100%" role="group" aria-label="Dispersión de ${points.length} congresistas: asistencia frente a votaciones registradas">${grid}${dots}${axisX}${axisY}</svg>`;
      const families = new Map();
      points.forEach((point) => {
        const entry = families.get(point.familyLabel) || { color: point.color, count: 0 };
        entry.count++;
        families.set(point.familyLabel, entry);
      });
      legend.innerHTML = [...families.entries()].sort((first, second) => second[1].count - first[1].count).map(([label, entry]) => `<li><i style="background:${svgAttr(entry.color)}"></i>${escape(label)} <strong>${entry.count}</strong></li>`).join("");
      const average = points.reduce((sum, point) => sum + point.rate, 0) / points.length;
      const notes = [`${points.length} de ${considered} congresistas en el gráfico; asistencia promedio ${oneDecimal.format(round1(average))} %, entre ${oneDecimal.format(round1(points[0].rate))} % y ${oneDecimal.format(round1(points[points.length - 1].rate))} %. Las votaciones van de ${Math.min(...points.map((point) => point.votes))} a ${maxVotes}.`];
      notes.push("Los puntos con valores idénticos se superponen; el recorrido con flechas llega a todos. Las votaciones registradas dependen de lo publicado por cada corporación y no miden por sí solas el desempeño.");
      if (omitted) notes.push(`${omitted} ${omitted === 1 ? "congresista omitido" : "congresistas omitidos"} por falta de dato publicado (asistencia o votaciones nominales).`);
      summary.textContent = notes.join(" ");
    }
    function peopleTip(element) {
      const point = peoplePoints[Number(element.dataset.tip)];
      if (!point) return "";
      return `<strong>${escape(point.person.name || "Congresista")}</strong><span>${escape(point.familyLabel)} · ${escape(chamberName(point.person))}<br>Asistencia: ${escape(oneDecimal.format(round1(point.rate)))} % (${point.present} de ${point.sessions} sesiones)<br>Votaciones registradas: ${point.votes}</span>`;
    }
    function movePeopleFocus(index) {
      const dots = peopleBody.querySelectorAll(".pp-dot");
      if (!dots.length) return;
      const next = Math.max(0, Math.min(dots.length - 1, index));
      dots[peopleCurrent]?.setAttribute("tabindex", "-1");
      peopleCurrent = next;
      dots[next].setAttribute("tabindex", "0");
      dots[next].focus();
    }
    updatePeopleTitle();
    peopleDetails.addEventListener("toggle", () => {
      const state = peopleCard.querySelector(".visual-provider-summary");
      if (state) state.textContent = peopleDetails.open ? "Ocultar gráfico" : "Ver gráfico";
      if (peopleDetails.open) renderPeopleShell();
    });
    peopleBody.addEventListener("click", (event) => {
      const button = event.target.closest("[data-people-chamber]");
      if (button) {
        peopleChamber = button.dataset.peopleChamber;
        peopleBody.querySelectorAll("[data-people-chamber]").forEach((item) => item.setAttribute("aria-pressed", String(item === button)));
        drawPeople();
        return;
      }
      const dot = event.target.closest("[data-pp]");
      const point = dot ? peoplePoints[Number(dot.dataset.pp)] : null;
      if (point) { hideTip(); window.CURUL_FICHA?.openPerson?.(point.person); }
    });
    peopleBody.addEventListener("keydown", (event) => {
      const dot = event.target.closest?.("[data-pp]");
      if (!dot) return;
      const index = Number(dot.dataset.pp);
      const moves = { ArrowRight: index + 1, ArrowDown: index + 1, ArrowLeft: index - 1, ArrowUp: index - 1, Home: 0, End: peoplePoints.length - 1 };
      if (event.key in moves) { event.preventDefault(); movePeopleFocus(moves[event.key]); return; }
      if (isActivationKey(event)) {
        event.preventDefault();
        const point = peoplePoints[index];
        if (point) { hideTip(); window.CURUL_FICHA?.openPerson?.(point.person); }
      }
    });
    peopleBody.addEventListener("focusin", (event) => {
      const dot = event.target.closest?.("[data-pp]");
      if (dot) peopleCurrent = Number(dot.dataset.pp);
    });
    bindTip(peopleBody, peopleTip);
    observeWidth(peopleCard, () => { if (peopleDetails.open && peoplePoints.length) keepFocus(peopleBody, drawPeople); });
  }
})();
