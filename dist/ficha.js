/* Ficha lateral para congresistas y proyectos de ley.
   Un solo panel deslizante, con gráficos construidos únicamente con datos publicados:
   asistencia sesión por sesión, sentido de los votos, coincidencia con la bancada,
   ruta del trámite y hemiciclo de cada votación nominal. */
(() => {
  "use strict";

  const partidos = window.CURUL_PARTIDOS;
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const people = () => window.CURUL_COMPARAR_PEOPLE || window.CURUL_COVERAGE?.people || [];
  const projects = () => window.CURUL_PROJECTS_FULL || [];

  /* ---------- utilidades ---------- */
  const escape = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const normalize = (value) => String(value || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9ñ ]/g, " ").replace(/\s+/g, " ").trim();
  const safeUrl = (value) => { try { const url = new URL(value); return url.protocol === "https:" && !url.username && !url.password ? url.href : null; } catch { return null; } };
  const pct = (value) => `${(Math.round(value * 10) / 10).toLocaleString("es-CO")} %`;
  const dateFmt = new Intl.DateTimeFormat("es-CO", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  const monthFmt = new Intl.DateTimeFormat("es-CO", { month: "short", timeZone: "UTC" });
  const longDate = (value) => { const d = new Date(`${String(value).slice(0, 10)}T00:00:00Z`); return Number.isNaN(d.getTime()) ? String(value || "") : dateFmt.format(d); };
  const chamberName = (person) => person.chamber === "senado" ? "Senado de la República" : "Cámara de Representantes";
  const initials = (name) => String(name || "").split(/\s+/).filter(Boolean).slice(0, 2).map((word) => word[0]).join("").toUpperCase();
  const link = (url, label) => { const href = safeUrl(url); return href ? `<a href="${escape(href)}" target="_blank" rel="noopener noreferrer">${escape(label)} ↗</a>` : ""; };
  const asistencia = () => window.CURUL_ASISTENCIA;
  const isPresent = (record) => asistencia().category(record) === "presente";
  const voteKind = (vote) => { const v = normalize(vote); return v === "si" ? "si" : v === "no" ? "no" : "otro"; };
  const VOTE_LABEL = { si: "Sí", no: "No", otro: "Otro / sin sentido" };

  /* Búsqueda de personas por nombre, sin importar el orden (Senado publica
     "Apellidos Nombres" y los expedientes "Nombres Apellidos"). */
  let nameIndex = null;
  function findPerson(name) {
    if (!nameIndex) {
      nameIndex = new Map();
      people().forEach((person) => {
        const tokens = normalize(person.name).split(" ").filter((t) => t.length > 1);
        nameIndex.set(tokens.slice().sort().join(" "), person);
        person._tokens = new Set(tokens);
      });
    }
    const tokens = normalize(name).split(" ").filter((t) => t.length > 1);
    if (!tokens.length) return null;
    const exact = nameIndex.get(tokens.slice().sort().join(" "));
    if (exact) return exact;
    let best = null, bestScore = 0;
    for (const person of nameIndex.values()) {
      const shared = tokens.filter((t) => person._tokens.has(t)).length;
      const score = shared / Math.max(tokens.length, person._tokens.size);
      if (shared >= 3 && score > bestScore) { best = person; bestScore = score; }
    }
    return bestScore >= 0.6 ? best : null;
  }

  /* ---------- métricas ---------- */
  function attendanceStats(person) {
    // Solo cuentan los registros con estado reconocido; el porcentaje es asistencias sobre ese total
    // (las ausencias justificadas cuentan como sesión registrada, no como asistencia).
    // Una sesión cuenta una sola vez, y si sus registros se contradicen (p. ej. el dato guardado
    // y el de la consulta en vivo) no se cuenta; misma regla que app.js.
    const bySession = new Map();
    for (const item of person.attendance || []) {
      if (!item || !item.date || !item.status || !asistencia().category(item)) continue;
      const key = String(item.session ?? item.date);
      if (!bySession.has(key)) bySession.set(key, []);
      bySession.get(key).push(item);
    }
    const records = [...bySession.values()]
      .filter((items) => new Set(items.map((item) => asistencia().category(item))).size === 1)
      .map((items) => items[0])
      .sort((a, b) => a.date.localeCompare(b.date));
    const summary = asistencia().summarize(records);
    return { records, summary, present: summary.presente, justified: summary.justificada, noExcuse: summary.sin_excusa, noData: summary.ausente, total: summary.total, rate: summary.rate };
  }
  const averageCache = new Map();
  function averageRate(chamber, familyId) {
    const key = `${chamber}|${familyId || "*"}`;
    if (!averageCache.has(key)) {
      const rates = people()
        .filter((person) => person.chamber === chamber && (!familyId || partidos.family(person.party).id === familyId))
        .map(attendanceStats).filter((stats) => stats.total >= 5).map((stats) => stats.rate);
      averageCache.set(key, rates.length >= 3 ? rates.reduce((a, b) => a + b, 0) / rates.length : null);
    }
    return averageCache.get(key);
  }

  // Índice de votos por proyecto y sesión para comparar con la bancada.
  let voteIndex = null;
  const voteKey = (vote) => `${vote.date}|${vote.project || normalize(vote.title)}|${vote.session || ""}`;
  function buildVoteIndex() {
    voteIndex = new Map();
    people().forEach((person) => {
      const family = partidos.family(person.party).id;
      (person.votes || []).forEach((vote) => {
        const key = voteKey(vote);
        if (!voteIndex.has(key)) voteIndex.set(key, new Map([["*", { si: 0, no: 0, otro: 0 }]]));
        const byFamily = voteIndex.get(key);
        byFamily.get("*")[voteKind(vote.choice)] += 1;
        if (!byFamily.has(family)) byFamily.set(family, { si: 0, no: 0, otro: 0 });
        byFamily.get(family)[voteKind(vote.choice)] += 1;
      });
    });
  }
  function alignment(person) {
    const family = partidos.family(person.party);
    if (family.id === "otros") return { applicable: false, reason: "No aplica: su partido o movimiento no forma una bancada de tamaño comparable." };
    if (!voteIndex) buildVoteIndex();
    let compared = 0, agree = 0, divided = 0, dividedAgree = 0;
    const perVote = new Map();
    (person.votes || []).forEach((vote) => {
      const own = voteKind(vote.choice);
      if (own === "otro") return;
      const entry = voteIndex.get(voteKey(vote));
      const tally = entry?.get(family.id);
      if (!tally) return;
      const all = entry.get("*");
      const isDivided = all.si + all.no >= 10 && Math.min(all.si, all.no) / (all.si + all.no) >= 0.15;
      const others = { ...tally, [own]: tally[own] - 1 };
      if (others.si + others.no < 3 || others.si === others.no) return;
      const majority = others.si > others.no ? "si" : "no";
      compared += 1;
      if (majority === own) agree += 1;
      if (isDivided) { divided += 1; if (majority === own) dividedAgree += 1; }
      perVote.set(vote, majority === own);
    });
    if (compared < 5) return { applicable: false, reason: "Hay muy pocos votos comparables con su bancada para calcularlo." };
    return { applicable: true, rate: agree / compared * 100, compared, agree, divided, dividedAgree, perVote, family };
  }

  /* ---------- piezas gráficas ---------- */
  function ring(value, label) {
    const r = 46, c = 2 * Math.PI * r, v = value == null ? 0 : Math.max(0, Math.min(100, value));
    return `<svg class="ring" viewBox="0 0 120 120" role="img" aria-label="${escape(label)}">
      <circle class="ring-track" cx="60" cy="60" r="${r}"/>
      <circle class="ring-value" cx="60" cy="60" r="${r}" style="--c:${c.toFixed(1)};--o:${(c * (1 - v / 100)).toFixed(1)}"/>
      <text x="60" y="58" text-anchor="middle" class="ring-number">${value == null ? "—" : Math.round(value)}</text>
      <text x="60" y="78" text-anchor="middle" class="ring-unit">${value == null ? "sin datos" : "%"}</text>
    </svg>`;
  }
  function seatLayout(total, rowsHint) {
    const rows = rowsHint || (total > 140 ? 8 : total > 60 ? 6 : 4);
    const outer = 280, inner = outer * 0.42;
    const radii = Array.from({ length: rows }, (_, index) => inner + (outer - inner) * index / Math.max(1, rows - 1));
    const sum = radii.reduce((a, b) => a + b, 0);
    const perRow = radii.map((radius) => Math.floor(total * radius / sum));
    for (let index = rows - 1; perRow.reduce((a, b) => a + b, 0) < total; index = (index - 1 + rows) % rows) perRow[index] += 1;
    const seats = [];
    radii.forEach((radius, row) => {
      const n = perRow[row];
      for (let p = 0; p < n; p += 1) {
        const angle = Math.PI - Math.PI * (n === 1 ? 0.5 : p / (n - 1));
        seats.push({ angle, radius, x: 300 + radius * Math.cos(angle), y: 300 - radius * Math.sin(angle) });
      }
    });
    seats.sort((a, b) => b.angle - a.angle || a.radius - b.radius);
    const dot = Math.min(10, (Math.PI * outer / (perRow[rows - 1] || 1)) * 0.36, (outer - inner) / Math.max(1, rows - 1) * 0.4);
    return { seats, dot };
  }

  /* ---------- panel ---------- */
  const dialog = document.createElement("dialog");
  dialog.className = "sheet";
  dialog.setAttribute("aria-labelledby", "sheet-title");
  dialog.innerHTML = `<div class="sheet-panel"><header class="sheet-bar"><span class="sheet-kind"></span><button type="button" class="sheet-close" aria-label="Cerrar ficha"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button></header><div class="sheet-body" tabindex="-1"></div></div>`;
  document.body.append(dialog);
  const body = dialog.querySelector(".sheet-body");
  const kind = dialog.querySelector(".sheet-kind");
  const tooltip = document.createElement("div");
  tooltip.className = "viz-tooltip";
  document.body.append(tooltip);
  let lastTrigger = null;
  let openedAt = 0;

  function open(html, label, accent) {
    if (!dialog.open) lastTrigger = document.activeElement;
    openedAt = performance.now();
    kind.textContent = label;
    dialog.style.setProperty("--accent-party", accent || "var(--accent)");
    body.innerHTML = html;
    body.scrollTop = 0;
    dialog.classList.remove("is-closing");
    if (!dialog.open) { dialog.showModal(); document.documentElement.classList.add("sheet-open"); }
    body.scrollTop = 0;
    requestAnimationFrame(() => body.focus({ preventScroll: true }));
  }
  function close() {
    if (!dialog.open || dialog.classList.contains("is-closing")) return;
    tooltip.classList.remove("is-visible");
    // Al cerrar, la dirección deja de apuntar a la ficha para que recargar no la reabra.
    const url = new URL(location.href);
    if (url.hash.startsWith("#proyecto-")) url.hash = "proyectos-legislativos";
    url.searchParams.delete("persona");
    if (url.href !== location.href) history.replaceState(history.state, "", url.href);
    const finish = () => { dialog.close(); dialog.classList.remove("is-closing"); document.documentElement.classList.remove("sheet-open"); lastTrigger?.focus?.({ preventScroll: true }); };
    if (reduceMotion.matches) return finish();
    dialog.classList.add("is-closing");
    setTimeout(finish, 220);
  }
  dialog.addEventListener("cancel", (event) => { event.preventDefault(); close(); });
  dialog.addEventListener("click", (event) => { if (event.target === dialog) close(); });
  dialog.querySelector(".sheet-close").addEventListener("click", close);
  // Si la persona navega a otra sección, se cierra; se ignora la navegación que provoca el propio clic.
  window.addEventListener("curul:navigation", () => { if (dialog.open && performance.now() - openedAt > 600) close(); });

  // Información emergente para cualquier marca con data-tip.
  dialog.addEventListener("pointermove", (event) => {
    const mark = event.target.closest("[data-tip]");
    if (!mark) { tooltip.classList.remove("is-visible"); return; }
    const [title, detail] = mark.dataset.tip.split("|");
    tooltip.innerHTML = `<strong>${escape(title)}</strong>${detail ? `<span>${escape(detail)}</span>` : ""}`;
    tooltip.style.left = `${Math.min(window.innerWidth - tooltip.offsetWidth - 12, event.clientX + 14)}px`;
    tooltip.style.top = `${Math.max(12, event.clientY - tooltip.offsetHeight - 14)}px`;
    tooltip.classList.add("is-visible");
  });
  dialog.addEventListener("pointerleave", () => tooltip.classList.remove("is-visible"));

  /* ---------- ficha de congresista ---------- */
  function personHtml(person) {
    const family = partidos.family(person.party);
    const stats = attendanceStats(person);
    const votes = (person.votes || []).slice().sort((a, b) => String(b.date).localeCompare(String(a.date)));
    const counts = votes.reduce((acc, vote) => { acc[voteKind(vote.choice)] += 1; return acc; }, { si: 0, no: 0, otro: 0 });
    const align = alignment(person);
    const photo = safeUrl(person.photo);
    const partyAvg = averageRate(person.chamber, family.id === "otros" ? null : family.id);
    const chamberAvg = averageRate(person.chamber);

    const hero = `<section class="sheet-hero">
      <div class="sheet-portrait" style="--ring:${family.id === "otros" ? "var(--line-strong)" : family.color}">
        <span>${escape(initials(person.name))}</span>
        ${photo ? `<img src="${escape(photo)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ""}
      </div>
      <div class="sheet-identity">
        <p class="sheet-overline">${escape(chamberName(person))}</p>
        <h2 id="sheet-title">${escape(person.name)}</h2>
        <p class="sheet-party"><i style="--c:${family.color}"></i>${escape(person.party || "Partido no informado")}</p>
        <ul class="sheet-tags">${[person.region && person.region !== "Circunscripción por verificar" ? person.region : null, person.role].filter(Boolean).map((tag) => `<li>${escape(tag)}</li>`).join("")}</ul>
      </div>
    </section>`;

    const kpis = `<section class="sheet-section sheet-kpis">
      <article class="kpi kpi-ring">
        ${ring(stats.rate, stats.rate == null ? "Sin registros de asistencia" : `Asistencia ${pct(stats.rate)}`)}
        <div><h3>Asistencia a plenarias</h3><p>${stats.total ? `${stats.present} de ${stats.total} sesiones con registro${stats.justified ? ` · ${stats.justified} ausencias justificadas` : ""}${stats.noExcuse ? ` · ${stats.noExcuse} sin excusa` : ""}${stats.noData ? ` · ${stats.noData} sin dato de excusa` : ""}` : "Sin registros procesados"}</p></div>
      </article>
      <article class="kpi">
        <h3>Votos nominales</h3>
        <strong class="kpi-number">${votes.length.toLocaleString("es-CO")}</strong>
        ${votes.length ? `<div class="split-bar" role="img" aria-label="Sí ${counts.si}, No ${counts.no}${counts.otro ? `, otros ${counts.otro}` : ""}"><span class="v-si" style="--w:${counts.si / votes.length * 100}%"></span><span class="v-no" style="--w:${counts.no / votes.length * 100}%"></span>${counts.otro ? `<span class="v-otro" style="--w:${counts.otro / votes.length * 100}%"></span>` : ""}</div><p><b class="t-si">${counts.si} sí</b> · <b class="t-no">${counts.no} no</b>${counts.otro ? ` · ${counts.otro} otros` : ""}</p>` : `<p>${person.chamber === "camara" ? "La Cámara publica sus votos en actas PDF; solo se han procesado algunas." : "Sin registros procesados."}</p>`}
      </article>
      <article class="kpi">
        <h3>Coincide con su bancada</h3>
        ${align.applicable ? `<strong class="kpi-number">${Math.round(align.rate)}<small>%</small></strong><div class="meter"><span style="--w:${align.rate}%;--c:${family.color}"></span></div><p>${align.agree} de ${align.compared} votos iguales a la mayoría de su bancada.</p>${align.divided ? `<p class="kpi-sub" title="Votaciones con al menos 15 % de votos en contra">En votaciones divididas: <b>${align.dividedAgree} de ${align.divided}</b></p>` : ""}` : `<strong class="kpi-number kpi-muted">—</strong><p>${escape(align.reason)}</p>`}
      </article>
    </section>`;

    let attendance = "";
    if (stats.total) {
      let lastMonth = "";
      const cells = stats.records.map((item, index) => {
        const month = item.date.slice(0, 7);
        const label = month !== lastMonth ? `<span class="cal-month">${escape(monthFmt.format(new Date(`${month}-01T00:00:00Z`)))}</span>` : "";
        lastMonth = month;
        const kind = asistencia().category(item);
        const cls = kind === "presente" ? "s-ok" : kind === "justificada" ? "s-excusa" : "s-falta";
        const status = item.status === "No asistió" ? "No asistió (sin dato de excusa)" : kind === "justificada" ? `Ausencia justificada: ${item.detail || item.status}` : item.status;
        return `${label}<span class="cal-cell ${cls}" style="--i:${index}" data-tip="${escape(longDate(item.date))}|${escape(status)}"></span>`;
      }).join("");
      const excused = stats.justified;
      const missed = stats.noExcuse + stats.noData;
      const bars = [
        ["Esta persona", stats.rate, family.id === "otros" ? "var(--accent)" : family.color],
        [`Promedio de ${family.label}`, family.id === "otros" ? null : partyAvg, "var(--ink-3)"],
        [`Promedio del ${person.chamber === "senado" ? "Senado" : "la Cámara"}`, chamberAvg, "var(--line-strong)"],
      ].filter(([, value]) => value != null);
      attendance = `<section class="sheet-section">
        <div class="section-head"><h3>Asistencia sesión por sesión</h3><p>${escape(longDate(stats.records[0].date))} — ${escape(longDate(stats.records[stats.records.length - 1].date))}</p></div>
        <div class="cal" role="img" aria-label="${stats.present} asistencias, ${excused} ausencias justificadas y ${stats.noExcuse} sin excusa${stats.noData ? `, ${stats.noData} sin dato de excusa` : ""}, en ${stats.total} sesiones">${cells}</div>
        <ul class="legend-row"><li><i class="s-ok"></i>Asistió <b>${stats.present}</b></li><li><i class="s-excusa"></i>Ausencia justificada <b>${excused}</b></li><li><i class="s-falta"></i>${stats.noData && !stats.noExcuse ? "Ausencia sin dato de excusa" : "Sin excusa o sin dato"} <b>${missed}</b></li></ul>
        <p class="legend-note">Asistencia = asistencias ÷ sesiones con estado registrado. Justificada: excusa, incapacidad médica, fuerza mayor, resolución, permiso o comunicado de no asistencia.</p>
        <div class="compare-bars">${bars.map(([label, value, color]) => `<div class="cbar"><span>${escape(label)}</span><div class="cbar-track"><i style="--w:${value}%;--c:${color}"></i></div><b>${pct(value)}</b></div>`).join("")}</div>
      </section>`;
    }

    let votesHtml = "";
    if (votes.length) {
      const rows = votes.map((vote, index) => {
        const k = voteKind(vote.choice);
        const aligned = align.applicable ? align.perVote.get(vote) : undefined;
        return `<li class="vote-row${index >= 8 ? " is-extra" : ""}">
          <span class="vote-pill v-${k}">${escape(VOTE_LABEL[k] === "Otro / sin sentido" ? vote.choice || "—" : VOTE_LABEL[k])}</span>
          <span class="vote-text"><strong>${escape(vote.title || "Votación registrada")}</strong><small>${vote.body ? `${escape(vote.body)} · ` : ""}${escape(longDate(vote.date))}${vote.note ? ` · ${escape(vote.note)}` : ""}${aligned === true ? ' · <em class="al-yes">igual a su bancada</em>' : aligned === false ? ' · <em class="al-no">distinto a su bancada</em>' : ""}</small></span>
          ${safeUrl(vote.source) ? `<a class="vote-src" href="${escape(safeUrl(vote.source))}" target="_blank" rel="noopener noreferrer" aria-label="Fuente oficial del voto">↗</a>` : ""}
        </li>`;
      }).join("");
      votesHtml = `<section class="sheet-section">
        <div class="section-head"><h3>Cómo ha votado</h3><p>Registros nominales más recientes</p></div>
        <ul class="vote-list${votes.length > 8 ? " is-collapsed" : ""}">${rows}</ul>
        ${votes.length > 8 ? `<button type="button" class="sheet-more" data-expand>Ver los ${votes.length} registros</button>` : ""}
      </section>`;
    }

    // Votaciones de comisión: quien no es integrante no aparece como ausente.
    const memberOf = person.chamber === "camara"
      ? (window.CURUL_COVERAGE?.votings || []).filter((voting) => voting.body && !votes.some((vote) => vote.date === voting.date && vote.title === voting.title))
      : [];
    const commissionHtml = memberOf.length
      ? `<section class="sheet-section"><div class="section-head"><h3>Votación de comisión</h3></div>${memberOf.map((voting) => `<p class="legend-note">No es integrante de la ${escape(voting.body)}, que votó «${escape(voting.title)}» el ${escape(longDate(voting.date))}: no cuenta como ausencia. Resultado declarado: ${voting.declared.si} sí, ${voting.declared.no} no (${voting.declared.voted} de ${voting.bodyMembers} integrantes). ${escape(voting.note || "")}</p>`).join("")}</section>`
      : "";
    const actions = `<section class="sheet-section sheet-actions">
      ${link(person.source, "Perfil oficial")}
      <button type="button" data-action="share">Copiar enlace</button>
      <button type="button" data-action="compare">Añadir al comparador</button>
      <button type="button" data-action="hemicycle">Ver en el hemiciclo</button>
    </section>`;
    return hero + kpis + attendance + votesHtml + commissionHtml + extraSectionsHtml(person) + actions;
  }

  /* ---------- secciones de otros módulos ----------
     Cada módulo registra { id, order, html(person) -> string, mount?(el, person) }
     en window.CURUL_FICHA_SECCIONES. html() devuelve marcado ya escapado (puede ser un
     marcador de carga); mount() rellena la sección de forma asíncrona tras abrir. */
  const registeredSections = () => (Array.isArray(window.CURUL_FICHA_SECCIONES) ? window.CURUL_FICHA_SECCIONES : [])
    .filter((section) => section && /^[a-z0-9-]+$/.test(section.id || "") && typeof section.html === "function")
    .sort((a, b) => (a.order || 0) - (b.order || 0));
  function extraSectionsHtml(person) {
    return registeredSections().map((section) => {
      let html = "";
      try { html = section.html(person) || ""; } catch (error) { console.warn(`Sección ${section.id}:`, error); }
      return html ? `<div class="sheet-extra" data-ficha-seccion="${section.id}">${html}</div>` : "";
    }).join("");
  }
  function mountExtraSections(person) {
    registeredSections().forEach((section) => {
      if (typeof section.mount !== "function") return;
      const el = body.querySelector(`[data-ficha-seccion="${section.id}"]`);
      if (!el) return;
      Promise.resolve().then(() => section.mount(el, person)).catch((error) => console.warn(`Sección ${section.id}:`, error));
    });
  }

  function openPerson(person) {
    if (!person) return;
    const family = partidos.family(person.party);
    open(personHtml(person), "Ficha de congresista", family.id === "otros" ? "var(--accent)" : family.color);
    dialog.dataset.sheetPerson = person.id || "";
    mountExtraSections(person);
  }

  /* ---------- ficha de proyecto ---------- */
  const ROUTE = ["Radicación", "Ponencia", "Primer debate", "Segundo debate", "Tercer y cuarto debate", "Conciliación", "Sanción"];
  /* Una etapa cuenta como cumplida solo si una actuación documentada la acredita:
     un debate exige la palabra "aprobado"; una ponencia "para segundo debate" no
     cumple ese debate. Un estado "pendiente de X" no cumple X. */
  function routeProgress(project) {
    const text = normalize([project.title, project.number].join(" "));
    if (/acto legislativo/.test(text)) return null;
    const status = normalize(project.status?.label || project.status || "");
    const lines = (project.stages || []).map((stage) => normalize(stage.label));
    if (status && !/pendiente/.test(status)) lines.push(status);
    const approved = (line) => /aprob/.test(line);
    let done = -1;
    const plenaries = new Set();
    lines.forEach((line) => {
      if (/radica/.test(line)) done = Math.max(done, 0);
      if (/ponencia|ponentes/.test(line)) done = Math.max(done, 1);
      if (/primer debate/.test(line) && approved(line)) done = Math.max(done, 2);
      if ((/segundo debate/.test(line) || /plenaria/.test(line)) && approved(line)) {
        done = Math.max(done, 3);
        plenaries.add(/senado/.test(line) ? "senado" : /camara/.test(line) ? "camara" : "?");
      }
      if (/(tercer|cuarto) debate/.test(line) && approved(line)) done = Math.max(done, 4);
      if (/concilia/.test(line) && approved(line)) done = Math.max(done, 5);
      if (/remisi[o]n a sancion|remitid[oa] (a|para) sancion/.test(line)) done = Math.max(done, 5);
      if (/sancionad|ley \d{3,4} de \d{4}/.test(line)) done = 6;
    });
    if (plenaries.has("senado") && plenaries.has("camara")) done = Math.max(done, 4);
    if (/pendiente (de )?enviar a sancion/.test(status)) done = Math.max(done, 5);
    return { done, current: done < ROUTE.length - 1 ? done + 1 : -1 };
  }

  function rollCallChart(vote) {
    const records = (vote.rollCall || []).map((record) => {
      const person = findPerson(record.name);
      const family = partidos.family(person?.party);
      return { name: record.name, vote: voteKind(record.vote), raw: record.vote, person, family };
    });
    if (!records.length) return "";
    const order = { si: 0, no: 1, otro: 2 };
    records.sort((a, b) => partidos.order(a.person?.party) - partidos.order(b.person?.party) || order[a.vote] - order[b.vote] || a.name.localeCompare(b.name, "es"));
    const { seats, dot } = seatLayout(records.length);
    const totals = records.reduce((acc, r) => { acc[r.vote] += 1; return acc; }, { si: 0, no: 0, otro: 0 });
    const circles = records.map((r, index) => {
      const s = seats[index];
      const delay = reduceMotion.matches ? 0 : Math.round((1 - s.angle / Math.PI) * 700);
      return `<circle class="rc-seat v-${r.vote}" cx="${s.x.toFixed(1)}" cy="${s.y.toFixed(1)}" r="${dot.toFixed(2)}" style="--d:${delay}ms" data-tip="${escape(r.name)}|${escape(`${VOTE_LABEL[r.vote] === "Otro / sin sentido" ? r.raw : VOTE_LABEL[r.vote]} · ${r.person?.party || "Partido no identificado"}`)}"${r.person?.id ? ` data-person="${escape(r.person.id)}"` : ""}/>`;
    }).join("");
    // Desglose por bancada
    const families = new Map();
    records.forEach((r) => {
      if (!families.has(r.family.id)) families.set(r.family.id, { family: r.family, si: 0, no: 0, otro: 0 });
      families.get(r.family.id)[r.vote] += 1;
    });
    const rows = [...families.values()].sort((a, b) => partidos.order(a.family.label) - partidos.order(b.family.label)).map((f) => {
      const n = f.si + f.no + f.otro;
      return `<div class="pb-row"><span class="pb-name" title="${escape(f.family.label)}"><i style="--c:${f.family.color}"></i>${escape(f.family.short || f.family.label)}</span><div class="split-bar small"><span class="v-si" style="--w:${f.si / n * 100}%" data-tip="${escape(f.family.label)}|${f.si} por el sí"></span><span class="v-no" style="--w:${f.no / n * 100}%" data-tip="${escape(f.family.label)}|${f.no} por el no"></span>${f.otro ? `<span class="v-otro" style="--w:${f.otro / n * 100}%" data-tip="${escape(f.family.label)}|${f.otro} otros"></span>` : ""}</div><span class="pb-n">${f.si}<em>/</em>${f.no}</span></div>`;
    }).join("");
    const total = records.length;
    return `<div class="rc">
      <div class="rc-totals">
        <div><span>Sí</span><strong class="t-si">${totals.si}</strong><small>${pct(totals.si / total * 100)}</small></div>
        <div><span>No</span><strong class="t-no">${totals.no}</strong><small>${pct(totals.no / total * 100)}</small></div>
        ${totals.otro ? `<div><span>Otros</span><strong>${totals.otro}</strong><small>${pct(totals.otro / total * 100)}</small></div>` : ""}
      </div>
      <div class="split-bar big" role="img" aria-label="Sí ${totals.si}, No ${totals.no}${totals.otro ? `, otros ${totals.otro}` : ""}"><span class="v-si" style="--w:${totals.si / total * 100}%"></span><span class="v-no" style="--w:${totals.no / total * 100}%"></span>${totals.otro ? `<span class="v-otro" style="--w:${totals.otro / total * 100}%"></span>` : ""}</div>
      <div class="rc-grid">
        <figure class="rc-chart"><svg viewBox="0 0 600 316" role="img" aria-label="Hemiciclo de la votación: ${totals.si} por el sí y ${totals.no} por el no, agrupados por partido"><g${reduceMotion.matches ? "" : ' class="is-animated"'}>${circles}</g><text x="300" y="282" text-anchor="middle" class="rc-center">${total}</text><text x="300" y="306" text-anchor="middle" class="rc-caption">votos registrados</text></svg><figcaption>Cada punto es un voto, agrupado por partido. Haz clic en uno para abrir la ficha.</figcaption></figure>
        <div class="pb"><h4>Por bancada <small>sí / no</small></h4>${rows}</div>
      </div>
    </div>`;
  }

  function projectHtml(project) {
    const numbers = [...new Set([project.number, project.senateNumber, project.houseNumber].filter(Boolean))];
    const status = typeof project.status === "string" ? { label: project.status } : (project.status || {});
    const stages = Array.isArray(project.stages) ? project.stages : [];
    const votes = Array.isArray(project.votes) ? project.votes : [];
    const authors = (project.authors || []).map((a) => typeof a === "string" ? a : a?.name).filter(Boolean);
    const route = routeProgress(project);

    const hero = `<section class="sheet-hero sheet-hero--project">
      <div class="sheet-identity">
        <p class="sheet-overline">${escape(numbers.join(" · ") || "Proyecto de ley")}</p>
        <h2 id="sheet-title">${escape(project.title || "Proyecto de ley")}</h2>
        <p class="status-pill"><span class="pulse"></span>${escape(status.label || "Estado no incorporado")}${status.date ? `<em>${escape(longDate(status.date))}</em>` : ""}</p>
      </div>
    </section>`;

    const routeHtml = route ? `<section class="sheet-section">
      <div class="section-head"><h3>Ruta del proyecto</h3><p>Etapa estimada con las actuaciones documentadas</p></div>
      <ol class="route" style="--progress:${(Math.max(0, route.done) / (ROUTE.length - 1)).toFixed(3)}">${ROUTE.map((label, index) => {
        const state = index <= route.done ? "done" : index === route.current ? "current" : "todo";
        return `<li class="route-step is-${state}" style="--i:${index}"><span class="route-dot"></span><span class="route-label">${escape(label)}</span></li>`;
      }).join("")}</ol>
    </section>` : "";

    const timeline = stages.length ? `<section class="sheet-section">
      <div class="section-head"><h3>Actuaciones documentadas</h3><p>${stages.length} ${stages.length === 1 ? "registro" : "registros"} con su documento de respaldo</p></div>
      <ol class="timeline">${stages.map((stage, index) => `<li style="--i:${index}"><span class="tl-dot"></span><div><p class="tl-date">${stage.date ? escape(longDate(stage.date)) : "Fecha no precisada"}</p><strong>${escape(stage.label || "Actuación registrada")}</strong>${stage.body ? `<p>${escape(stage.body)}</p>` : ""}${link(stage.url, "Ver documento")}</div></li>`).join("")}</ol>
    </section>` : "";

    const votesHtml = votes.length ? `<section class="sheet-section">
      <div class="section-head"><h3>Votaciones nominales</h3><p>${votes.length} ${votes.length === 1 ? "registro" : "registros"}</p></div>
      ${votes.map((vote) => `<article class="vote-card">
        <header><div><strong>${escape(vote.label || "Registro de votación")}</strong><small>${escape([vote.date && longDate(vote.date), vote.body].filter(Boolean).join(" · "))}</small></div>${link(vote.url, "Fuente")}</header>
        ${rollCallChart(vote) || '<p class="muted">Sin votos individuales incorporados para este registro.</p>'}
        ${vote.note ? `<p class="note">${escape(vote.note)}</p>` : ""}
        ${(vote.rollCall || []).length ? `<details class="rc-list"><summary>Ver la lista nominal (${vote.rollCall.length})</summary><input type="search" placeholder="Buscar nombre o sentido del voto" data-rc-search aria-label="Buscar en la lista nominal"><ul>${vote.rollCall.map((r) => `<li data-q="${escape(normalize(`${r.name} ${r.vote}`))}"><span>${escape(r.name)}</span><b class="t-${voteKind(r.vote)}">${escape(r.vote)}</b></li>`).join("")}</ul></details>` : ""}
      </article>`).join("")}
    </section>` : "";

    const authorChips = authors.map((name, index) => {
      const person = findPerson(name);
      const family = partidos.family(person?.party);
      const chip = `<i style="--c:${person ? family.color : "var(--line-strong)"}"></i>${escape(name)}`;
      return person?.id
        ? `<li${index >= 12 ? ' class="is-extra"' : ""}><button type="button" data-person="${escape(person.id)}" data-tip="${escape(person.name)}|${escape(person.party || "")} · abrir ficha">${chip}</button></li>`
        : `<li${index >= 12 ? ' class="is-extra"' : ""}><span>${chip}</span></li>`;
    }).join("");
    const authorsHtml = authors.length ? `<section class="sheet-section">
      <div class="section-head"><h3>Autores</h3><p>${authors.length} ${authors.length === 1 ? "persona" : "personas"}</p></div>
      <ul class="chips${authors.length > 12 ? " is-collapsed" : ""}">${authorChips}</ul>
      ${authors.length > 12 ? `<button type="button" class="sheet-more" data-expand>Ver los ${authors.length} autores</button>` : ""}
      ${project.authorsNote ? `<p class="note">${escape(project.authorsNote)}</p>` : ""}
    </section>` : "";

    const sources = (project.sources || []).map((item) => link(item.url, item.label || "Fuente oficial")).filter(Boolean);
    const actions = `<section class="sheet-section sheet-actions">${sources.join("")}<button type="button" data-action="share-project">Copiar enlace</button></section>`;
    return hero + routeHtml + votesHtml + timeline + authorsHtml + actions;
  }

  function openProject(project) {
    if (!project) return;
    open(projectHtml(project), "Ficha de proyecto", "var(--accent)");
    dialog.dataset.sheetPerson = "";
    dialog.dataset.sheetProject = project.id;
  }

  /* ---------- interacción dentro del panel ---------- */
  body.addEventListener("click", async (event) => {
    // Solo enlaces a personas dentro del contenido de la ficha.
    const personLink = event.target.closest("[data-person]");
    if (personLink && body.contains(personLink)) {
      const person = people().find((item) => item.id === personLink.dataset.person);
      if (person) { tooltip.classList.remove("is-visible"); openPerson(person); }
      return;
    }
    const expand = event.target.closest("[data-expand]");
    if (expand) {
      expand.previousElementSibling?.classList.remove("is-collapsed");
      expand.parentElement.querySelector(".is-collapsed")?.classList.remove("is-collapsed");
      expand.remove();
      return;
    }
    const action = event.target.closest("[data-action]")?.dataset.action;
    if (!action) return;
    const personId = dialog.dataset.sheetPerson;
    if (action === "share" || action === "share-project") {
      const url = new URL(location.href);
      url.search = "";
      if (action === "share") { url.searchParams.set("persona", personId); url.hash = "congreso"; }
      else url.hash = `proyecto-${dialog.dataset.sheetProject}`;
      await window.CURUL_NUCLEO.copiarEnlace(event.target.closest("[data-action]"), url.href);
    }
    if (action === "compare") {
      const button = event.target.closest("[data-action]");
      const result = window.CURUL_COMPARAR?.add(personId);
      const labels = { agregado: "✓ Añadido al comparador", repetido: "✓ Ya está en el comparador", lleno: "El comparador ya tiene 6 personas" };
      button.textContent = labels[result] || "Comparador no disponible";
      button.classList.toggle("is-done", result !== "lleno" && Boolean(result));
      if (result === "agregado" || result === "repetido") {
        const go = document.createElement("a");
        go.href = "#comparar"; go.textContent = "Ir al comparador →"; go.className = "sheet-go";
        if (!button.nextElementSibling?.classList.contains("sheet-go")) button.after(go);
      }
    }
    if (action === "hemicycle") { close(); window.CURUL_SELECT_PERSON?.(personId, { silent: true }); }
  });
  body.addEventListener("input", (event) => {
    if (!event.target.matches("[data-rc-search]")) return;
    const query = normalize(event.target.value);
    event.target.parentElement.querySelectorAll("li[data-q]").forEach((item) => { item.hidden = Boolean(query) && !item.dataset.q.includes(query); });
  });

  window.CURUL_FICHA = { openPerson, openProject, close, findPerson, helpers: { escape, normalize, safeUrl, longDate, link } };
})();

/* Retrato de la ficha: sustituye los manejadores en línea (onload/onerror) para cumplir la CSP sin
   'unsafe-inline'. load y error no burbujean, pero sí se capturan en document. */
{
  const esRetrato = (el) => el instanceof HTMLImageElement && el.matches(".sheet-portrait img");
  document.addEventListener("load", (e) => { if (esRetrato(e.target)) e.target.classList.add("is-loaded"); }, true);
  document.addEventListener("error", (e) => { if (esRetrato(e.target)) e.target.remove(); }, true);
}
