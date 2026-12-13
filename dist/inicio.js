(() => {
  "use strict";

  const container = document.getElementById("inicio-panel");
  if (!container) return;

  const coverage = window.CURUL_COVERAGE || {};
  const people = Array.isArray(coverage.people) ? coverage.people : [];
  const partidos = window.CURUL_PARTIDOS;
  const liveRosters = {};
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  let chamber = "senado";
  let activeFamily = null;
  let firstPaint = true;

  const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[character]);
  const normalize = (value) => String(value || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
  const formatDate = (value) => new Intl.DateTimeFormat("es-CO", { day: "numeric", month: "long", year: "numeric", timeZone: "America/Bogota" }).format(new Date(value));
  const count = (name) => people.filter((person) => person.chamber === name).length;

  const icon = (path) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg>`;
  const topics = {
    congreso: [
      ["#congreso", "Hemiciclo", "Quién ocupa cada curul, su partido y su ficha.", "M3 10h18M5 10v8m4-8v8m6-8v8m4-8v8M3 20h18M12 3l9 5H3z"],
      ["#decisiones", "Votaciones", "Las decisiones más recientes y cómo se votaron.", "M5 4h14v16H5zM8 9h8M8 13h4m0 4 2 2 4-5"],
      ["#asistencia", "Asistencia", "Quién falta a las plenarias y quién no.", "M8 3v3m8-3v3M4 8h16M5 5h14v15H5zm4 9 2 2 4-4"],
      ["#proyectos-legislativos", "Proyectos de ley", "Autoría, trámite y votos de cada proyecto.", "M6 3h9l4 4v14H6zM15 3v5h4M9 12h7M9 15h7M9 18h4"],
    ],
    dinero: [
      ["#costos", "Costos del Congreso", "Presupuesto, gasto y en qué se va.", "M4 20h16M6 17v-5h3v5m3 0V8h3v9m3 0V4h3v13"],
      ["#contratos", "Contratos", "Proveedores, valores, adiciones y prórrogas.", "M4 6h16v12H4zM4 10h16M8 15h3"],
      ["#gobierno", "Inversión y planes", "El presupuesto nacional, sector por sector.", "M3 7l9-4 9 4v12l-9 3-9-3zM3 7l9 4 9-4M12 11v11"],
      ["#obras-transporte", "Obras de transporte", "Avance físico, pagos y contratos.", "M3 20h18M5 20l2-7h10l2 7M9 13l1-3h4l1 3M12 10V4m-3 0h6"],
      ["#mapa", "Mapa territorial", "Inversión y obras en tu departamento.", "M9 4 3 6v14l6-2 6 2 6-2V4l-6 2zM9 4v14m6-12v14"],
    ],
  };
  const topicList = (items) => items.map(([href, title, text, path]) =>
    `<li><a class="home-topic" href="${href}"><span class="home-topic-icon">${icon(path)}</span><span class="home-topic-text"><strong>${title}</strong><span>${text}</span></span><span class="home-topic-go" aria-hidden="true"></span></a></li>`).join("");

  container.innerHTML = `
    <div class="home-shell">
      <section class="home-hero" aria-labelledby="home-title">
        <div class="home-copy">
          <p class="home-eyebrow">Observatorio ciudadano del Congreso de Colombia</p>
          <h1 id="home-title" class="home-title">El Congreso,<br><span>curul por curul.</span></h1>
          <p class="home-intro">Quién decide, cómo vota, cuánto cuesta y en qué se gasta el dinero público. Cada dato enlaza a su fuente oficial para que puedas comprobarlo.</p>
          <div class="home-actions">
            <a class="home-primary" href="#congreso">Explorar el hemiciclo</a>
            <button class="home-secondary home-search" type="button">Buscar un congresista <kbd aria-hidden="true">/</kbd></button>
          </div>
          <dl class="home-facts">
            <div><dt>Senado</dt><dd>${count("senado")} <span>perfiles</span></dd></div>
            <div><dt>Cámara</dt><dd>${count("camara")} <span>perfiles</span></dd></div>
            <div><dt>Última actualización de datos</dt><dd class="home-facts-date">${coverage.updated ? escapeHtml(formatDate(`${coverage.updated}T12:00:00Z`)) : "Sin fecha"}</dd></div>
          </dl>
        </div>
        <figure class="home-visual">
          <div class="home-visual-top">
            <figcaption><strong>Así se compone</strong><span class="home-chamber-name">Senado de la República</span></figcaption>
            <div class="home-switch" role="group" aria-label="Seleccionar cámara"><button type="button" data-home-chamber="senado" aria-pressed="true">Senado</button><button type="button" data-home-chamber="camara" aria-pressed="false">Cámara</button></div>
          </div>
          <div class="home-chart" aria-live="polite"></div>
          <div class="home-legend" role="group" aria-label="Resaltar partido"></div>
          <p class="home-chart-note">Cada punto es una persona registrada. Pasa el cursor para ver quién es y haz clic para abrir su ficha. <span class="home-source"></span> <a class="home-official-source" target="_blank" rel="noopener noreferrer">Fuente oficial ↗</a></p>
        </figure>
      </section>
      <section class="home-explore" aria-labelledby="home-explore-title">
        <h2 id="home-explore-title" class="home-explore-title">¿Qué quieres revisar?</h2>
        <div class="home-columns">
          <div><h3>Congreso</h3><ul class="home-topics">${topicList(topics.congreso)}</ul></div>
          <div><h3>Dinero público</h3><ul class="home-topics">${topicList(topics.dinero)}</ul></div>
        </div>
        <a class="home-follow" href="#seguimiento"><span><strong>¿Qué pasa después de que se aprueba una ley?</strong> Sigue su ejecución: qué se decidió, qué documentos existen y qué falta por comprobar.</span><span class="home-follow-go">Ver seguimiento</span></a>
      </section>
    </div>`;

  const chart = container.querySelector(".home-chart");
  const legend = container.querySelector(".home-legend");
  const chamberButtons = [...container.querySelectorAll("[data-home-chamber]")];
  const tooltip = document.createElement("div");
  tooltip.className = "viz-tooltip";
  tooltip.setAttribute("role", "presentation");
  document.body.append(tooltip);

  container.querySelector(".home-search").addEventListener("click", () => document.getElementById("open-search")?.click());

  /* Distribución clásica de hemiciclo: filas concéntricas, asientos ordenados por
     ángulo para que cada partido forme una cuña y no una franja. */
  function seatLayout(total) {
    const rows = total > 140 ? 8 : 6;
    const outer = 280, inner = outer * 0.42;
    const radii = Array.from({ length: rows }, (_, index) => inner + (outer - inner) * index / (rows - 1));
    const sum = radii.reduce((acc, radius) => acc + radius, 0);
    const perRow = radii.map((radius) => Math.floor(total * radius / sum));
    for (let index = rows - 1; perRow.reduce((acc, value) => acc + value, 0) < total; index = (index - 1 + rows) % rows) perRow[index] += 1;
    const seats = [];
    radii.forEach((radius, row) => {
      const n = perRow[row];
      for (let position = 0; position < n; position += 1) {
        const angle = Math.PI - Math.PI * (n === 1 ? 0.5 : position / (n - 1));
        seats.push({ angle, radius, x: 300 + radius * Math.cos(angle), y: 300 - radius * Math.sin(angle) });
      }
    });
    seats.sort((a, b) => b.angle - a.angle || a.radius - b.radius);
    const dot = Math.min(9.5, (Math.PI * outer / (perRow[rows - 1] || 1)) * 0.36, (outer - inner) / (rows - 1) * 0.38);
    return { seats, dot };
  }

  function membersFor(name) {
    const live = liveRosters[name];
    const base = people.filter((person) => person.chamber === name);
    if (!live?.rows?.length) return base;
    const byName = new Map(base.map((person) => [normalize(person.name), person]));
    return live.rows.map((row) => ({ ...row, id: byName.get(normalize(row.name))?.id }));
  }

  function render() {
    const members = membersFor(chamber)
      .map((person) => ({ ...person, family: partidos.family(person.party) }))
      .sort((a, b) => partidos.order(a.party) - partidos.order(b.party) || String(a.party).localeCompare(String(b.party), "es") || String(a.name).localeCompare(String(b.name), "es"));
    const groups = partidos.families.map((family) => ({ ...family, count: members.filter((person) => person.family === family).length })).filter((group) => group.count);
    if (activeFamily && !groups.some((group) => group.id === activeFamily)) activeFamily = null;

    const { seats, dot } = seatLayout(members.length);
    const animate = !reduceMotion.matches;
    const sweep = firstPaint ? 1100 : 520;
    const circles = members.map((person, index) => {
      const seat = seats[index];
      const delay = animate ? Math.round((1 - seat.angle / Math.PI) * sweep + (seat.radius - 117) * 0.6) : 0;
      const faded = activeFamily && activeFamily !== person.family.id ? " is-faded" : "";
      return `<circle class="home-seat${faded}${person.id ? " is-link" : ""}" cx="${seat.x.toFixed(1)}" cy="${seat.y.toFixed(1)}" r="${dot.toFixed(2)}" fill="${person.family.color}" style="--d:${delay}ms" data-index="${index}"/>`;
    }).join("");
    const selected = groups.find((group) => group.id === activeFamily);
    chart.innerHTML = `<svg viewBox="0 0 600 316" role="img" aria-label="${escapeHtml(chamber === "senado" ? "Senado" : "Cámara de Representantes")}: ${members.length} personas registradas. ${groups.map((group) => `${escapeHtml(group.label)}: ${group.count}`).join(", ")}.">
      <g class="home-seats${animate ? " is-animated" : ""}">${circles}</g>
      <text x="300" y="272" text-anchor="middle" class="home-chart-total">${selected ? selected.count : members.length}</text>
      <text x="300" y="298" text-anchor="middle" class="home-chart-caption">${selected ? escapeHtml(selected.label) : "personas registradas"}</text>
    </svg>`;
    chart._members = members;
    firstPaint = false;

    legend.innerHTML = groups.map((group) => `<button type="button" class="home-legend-item${activeFamily === group.id ? " is-active" : ""}" data-family="${group.id}" aria-pressed="${activeFamily === group.id}"><i style="--party-color:${group.color}"></i><span>${escapeHtml(group.label)}</span><strong>${group.count}</strong></button>`).join("");

    container.querySelector(".home-chamber-name").textContent = chamber === "senado" ? "Senado de la República" : "Cámara de Representantes";
    const live = liveRosters[chamber];
    container.querySelector(".home-source").textContent = live?.rows?.length
      ? `Consulta en línea del ${formatDate(live.checkedAt || Date.now())}${live.stale ? " (copia guardada)" : ""}.`
      : `Perfiles del corte de asistencia del ${coverage.updated ? formatDate(`${coverage.updated}T12:00:00Z`) : "último corte disponible"}.`;
    const officialSource = container.querySelector(".home-official-source");
    const source = live?.rows?.length ? (chamber === "senado" ? "https://app.senado.gov.co/open_data/" : "https://www.datos.gov.co/d/5pt5-nxdp") : members.find((person) => /^https:\/\//i.test(person.source || ""))?.source;
    officialSource.hidden = !source;
    if (source) officialSource.href = source;
    chamberButtons.forEach((button) => button.setAttribute("aria-pressed", String(button.dataset.homeChamber === chamber)));
  }

  function highlight(id) {
    chart.querySelectorAll(".home-seat").forEach((seat) => {
      const person = chart._members?.[seat.dataset.index];
      seat.classList.toggle("is-faded", Boolean(id) && person?.family.id !== id);
    });
  }

  chamberButtons.forEach((button) => button.addEventListener("click", () => {
    if (chamber === button.dataset.homeChamber) return;
    chamber = button.dataset.homeChamber;
    activeFamily = null;
    render();
  }));
  legend.addEventListener("click", (event) => {
    const button = event.target.closest("[data-family]");
    if (!button) return;
    activeFamily = activeFamily === button.dataset.family ? null : button.dataset.family;
    render();
    legend.querySelector(`[data-family="${button.dataset.family}"]`)?.focus();
  });
  legend.addEventListener("pointerover", (event) => { const button = event.target.closest("[data-family]"); if (button) highlight(button.dataset.family); });
  legend.addEventListener("focusin", (event) => { const button = event.target.closest("[data-family]"); if (button) highlight(button.dataset.family); });
  legend.addEventListener("pointerleave", () => highlight(activeFamily));
  legend.addEventListener("focusout", () => highlight(activeFamily));

  chart.addEventListener("pointermove", (event) => {
    const seat = event.target.closest(".home-seat");
    if (!seat) { tooltip.classList.remove("is-visible"); return; }
    const person = chart._members?.[seat.dataset.index];
    if (!person) return;
    tooltip.innerHTML = `<strong>${escapeHtml(person.name)}</strong><span>${escapeHtml(person.party || "Partido no informado")}</span>`;
    const x = Math.min(window.innerWidth - tooltip.offsetWidth - 12, event.clientX + 14);
    const y = Math.max(12, event.clientY - tooltip.offsetHeight - 14);
    tooltip.style.left = `${x}px`;
    tooltip.style.top = `${y}px`;
    tooltip.classList.add("is-visible");
  });
  chart.addEventListener("pointerleave", () => tooltip.classList.remove("is-visible"));
  chart.addEventListener("click", (event) => {
    const seat = event.target.closest(".home-seat.is-link");
    const person = seat && chart._members?.[seat.dataset.index];
    tooltip.classList.remove("is-visible");
    if (person?.id) window.CURUL_SELECT_PERSON?.(person.id);
  });
  window.addEventListener("curul:navigation", () => tooltip.classList.remove("is-visible"));

  render();

  /* La fecha de cada fuente la escribe su generador en actualizacion.json (archivo pequeño,
     {clave: fecha ISO}); la portada muestra la más reciente y detalla cada una al pasar el cursor. */
  const sourceNames = { contratos: "Contratos", titulos: "Títulos de proyectos", campanas: "Financiación de campañas", asistencia: "Asistencia y perfiles" };
  async function showUpdateDate() {
    const target = container.querySelector(".home-facts-date");
    if (!target) return;
    try {
      const response = await fetch("actualizacion.json?v=1", { cache: "no-cache" });
      if (!response.ok) throw new Error("sin archivo");
      const data = await response.json();
      const entries = Object.entries(data)
        .map(([key, value]) => [key, /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T12:00:00Z`) : new Date(value)])
        .filter(([, date]) => Number.isFinite(date.getTime()));
      if (!entries.length) return;
      const latest = entries.reduce((best, entry) => (entry[1] > best[1] ? entry : best));
      target.textContent = formatDate(latest[1]);
      target.title = entries.map(([key, date]) => `${sourceNames[key] || key}: ${formatDate(date)}`).join("\n");
    } catch {
      // Se conserva la fecha del corte de asistencia ya mostrada.
    }
  }
  showUpdateDate();

  async function updateRosters() {
    if (!window.CURUL_CONGRESO_FUENTES?.roster) return;
    const results = await Promise.all(["senado", "camara"].map(async (name) => [name, await window.CURUL_CONGRESO_FUENTES.roster(name)]));
    let changed = false;
    results.forEach(([name, result]) => { if (result?.rows?.length) { liveRosters[name] = result; changed = true; } });
    if (changed) render();
  }
  updateRosters();
  setInterval(() => { if (!document.hidden) updateRosters(); }, 30 * 60 * 1000);
})();
