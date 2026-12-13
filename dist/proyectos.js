(() => {
  const catalog = document.querySelector("#proyectos-legislativos");
  if (!catalog) return;

  const list = catalog.querySelector("#bill-list");
  const coverage = catalog.querySelector("#bill-coverage");
  const status = catalog.querySelector("#bill-status");
  const search = catalog.querySelector("#bill-search");
  const more = catalog.querySelector("#bill-more");
  const pageSize = 8;
  let projects = [];
  let visibleCount = pageSize;

  function escape(value) {
    return String(value ?? "").replace(/[&<>"']/g, (character) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    })[character]);
  }

  function normalize(value) {
    return String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("es");
  }

  function names(authors) {
    return (Array.isArray(authors) ? authors : [])
      .map((author) => typeof author === "string" ? author : author?.name)
      .filter(Boolean);
  }

  function date(value) {
    if (!value) return "";
    const valueText = String(value).slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(valueText)) return String(value);
    const [year, month, day] = valueText.split("-");
    return `${day}/${month}/${year}`;
  }

  function source(url, label = "Fuente oficial") {
    if (!url) return "";
    try {
      const parsed = new URL(url);
      const host = parsed.hostname.toLowerCase();
      if (parsed.protocol !== "https:" || parsed.username || parsed.password ||
          !(host === "gov.co" || host.endsWith(".gov.co"))) return "";
      return `<a href="${escape(parsed.href)}" target="_blank" rel="noopener noreferrer">${escape(label)} ↗</a>`;
    } catch {
      return "";
    }
  }

  function eventSummary(event) {
    const values = [event.date && date(event.date), event.body].filter(Boolean);
    return values.length ? `<span class="bill-event-meta">${escape(values.join(" · "))}</span>` : "";
  }

  function voteList(vote) {
    const records = Array.isArray(vote.rollCall) ? vote.rollCall : [];
    if (!records.length) return '<p class="bill-empty">No hay votos individuales incorporados para este registro.</p>';
    return `<label class="bill-vote-search">Buscar congresista
      <input type="search" data-bill-vote-search placeholder="Nombre o sentido del voto" />
    </label>
    <p class="bill-vote-count" aria-live="polite">${records.length} registros de voto</p>
    <ul class="bill-votes">${records.map((record) => `<li data-bill-vote="${escape(normalize(`${record.name || ""} ${record.vote || ""}`))}"><span>${escape(record.name || "Nombre no informado")}</span><strong>${escape(record.vote || "Sentido no informado")}</strong></li>`).join("")}</ul>`;
  }

  function details(project) {
    const authors = names(project.authors);
    const currentStatus = typeof project.status === "string" ? { label: project.status } : (project.status || {});
    const stages = Array.isArray(project.stages) ? project.stages : [];
    const votes = Array.isArray(project.votes) ? project.votes : [];
    const sources = Array.isArray(project.sources) ? project.sources : [];
    return `<div class="bill-detail">
      <div class="bill-facts">
        <div><h4>Presentado por</h4><p>${escape(authors.length ? authors.join(", ") : "Autoría no incorporada")}</p>${project.authorsNote ? `<p class="bill-author-note">${escape(project.authorsNote)}</p>` : ""}</div>
        <div><h4>Estado</h4><p>${escape(currentStatus.label || "Estado no incorporado")}${currentStatus.date ? ` · ${escape(date(currentStatus.date))}` : ""}</p>${source(currentStatus.url, "Ver estado")}</div>
      </div>
      <section aria-label="Trámite del proyecto"><h4>Trámite y debates</h4>
        ${stages.length ? `<ol class="bill-stages">${stages.map((stage) => `<li><strong>${escape(stage.label || "Actuación registrada")}</strong>${eventSummary(stage)}${stage.note ? `<p>${escape(stage.note)}</p>` : ""}${source(stage.url, "Ver documento")}</li>`).join("")}</ol>` : '<p class="bill-empty">No hay actuaciones incorporadas para este proyecto.</p>'}
      </section>
      <section aria-label="Registros de votación"><h4>Votaciones y registros de voto</h4>
        ${votes.length ? `<div class="bill-vote-groups">${votes.map((vote) => `<details class="bill-vote-group"><summary><span>${escape(vote.label || "Registro de votación")}</span>${eventSummary(vote)}</summary><div class="bill-vote-content">${vote.note ? `<p>${escape(vote.note)}</p>` : ""}${source(vote.url, "Fuente del registro")}${voteList(vote)}</div></details>`).join("")}</div>` : '<p class="bill-empty">No hay registros de votación incorporados para este proyecto.</p>'}
      </section>
      ${sources.length ? `<div class="bill-sources">${sources.map((item) => source(item.url, item.label || "Fuente oficial")).join("")}</div>` : ""}
    </div>`;
  }

  function projectId(value) {
    return /^[a-z0-9][a-z0-9-]*$/.test(String(value || "")) ? value : null;
  }

  function card(project) {
    const projectKey = projectId(project.id);
    const numbers = [...new Set([project.number, project.senateNumber, project.houseNumber].filter(Boolean))];
    const currentStatus = typeof project.status === "string" ? project.status : project.status?.label;
    return `<details class="bill-card" id="proyecto-${escape(projectKey)}" data-project="${escape(projectKey)}">
      <summary><span class="bill-summary-body"><span class="bill-number">${escape(numbers.join(" · ") || "Número no incorporado")}</span><span class="bill-title">${escape(project.title || "Proyecto de ley")}</span><span class="bill-card-state">${escape(currentStatus || "Estado no incorporado")}</span></span><span class="bill-summary-action">Ver ficha</span></summary>
      <div class="bill-detail-target"></div>
    </details>`;
  }

  function attachDecisions() {
    document.querySelectorAll("[data-record-id]").forEach((record) => {
      const references = record.querySelector(".news-references");
      if (!references) return;
      const feedRecord = (record.dataset.recordId || "").match(/^senado-reciente-\d{4}-\d{2}-\d{2}-\d{1,20}-(\d{1,20})$/);
      const matched = projects.filter((project) =>
        (Array.isArray(project.decisionIds) && project.decisionIds.includes(record.dataset.recordId)) ||
        (feedRecord && /^\d{1,20}$/.test(String(project.senateFeedId || "")) && String(project.senateFeedId) === feedRecord[1]),
      );
      matched.forEach((project) => {
        const id = projectId(project.id);
        if (!id || references.querySelector(`[data-bill-link="${id}"]`)) return;
        const link = document.createElement("a");
        link.href = `#proyecto-${id}`;
        link.dataset.billLink = id;
        link.textContent = "Ver ficha del proyecto";
        references.append(link);
      });
    });
  }

  function filteredProjects() {
    const query = normalize(search.value.trim());
    return projects.filter((project) => !query || normalize([
      project.title, project.number, project.senateNumber, project.houseNumber, ...names(project.authors),
    ].join(" ")).includes(query));
  }

  function updateListStatus(filtered) {
    status.textContent = filtered.length ? `${filtered.length} ${filtered.length === 1 ? "proyecto encontrado" : "proyectos encontrados"}` : "No hay proyectos para esta búsqueda.";
    more.hidden = filtered.length <= visibleCount;
    more.textContent = `Ver más proyectos (${filtered.length - visibleCount})`;
  }

  function render() {
    const filtered = filteredProjects();
    list.innerHTML = filtered.slice(0, visibleCount).map(card).join("");
    updateListStatus(filtered);
  }

  function openProjectFromHash() {
    if (!location.hash.startsWith("#proyecto-")) return;
    let id;
    try {
      id = decodeURIComponent(location.hash.slice("#proyecto-".length));
    } catch {
      return;
    }
    const project = projects.find((item) => item.id === id);
    if (!project) return;
    if (window.CURUL_FICHA) { window.CURUL_FICHA.openProject(project); return; }
    search.value = "";
    visibleCount = projects.length;
    render();
    const target = document.getElementById(`proyecto-${id}`);
    if (!target) return;
    target.open = true;
    const body = target.querySelector(".bill-detail-target");
    body.innerHTML = details(projects.find((project) => project.id === id));
    target.scrollIntoView({ block: "start" });
    target.querySelector("summary").focus({ preventScroll: true });
  }

  // Las fichas documentadas se abren en el panel lateral; la tarjeta no se despliega.
  list.addEventListener("click", (event) => {
    const summary = event.target.closest(".bill-card[data-project] > summary");
    if (!summary || !window.CURUL_FICHA) return;
    const project = projects.find((item) => item.id === summary.parentElement.dataset.project);
    if (!project) return;
    event.preventDefault();
    window.CURUL_FICHA.openProject(project);
  });
  list.addEventListener("toggle", (event) => {
    const cardElement = event.target;
    if (!cardElement.matches(".bill-card") || !cardElement.open) return;
    const project = projects.find((item) => item.id === cardElement.dataset.project);
    const target = cardElement.querySelector(".bill-detail-target");
    if (project && !target.childElementCount) target.innerHTML = details(project);
  }, true);

  list.addEventListener("input", (event) => {
    if (!event.target.matches("[data-bill-vote-search]")) return;
    const container = event.target.closest(".bill-vote-content");
    const query = normalize(event.target.value.trim());
    let matches = 0;
    container.querySelectorAll("[data-bill-vote]").forEach((item) => {
      item.hidden = !item.dataset.billVote.includes(query);
      if (!item.hidden) matches += 1;
    });
    container.querySelector(".bill-vote-count").textContent = `${matches} ${matches === 1 ? "registro de voto" : "registros de voto"}`;
  });

  search.addEventListener("input", () => { visibleCount = pageSize; render(); });
  more.addEventListener("click", () => {
    const filtered = filteredProjects();
    const next = filtered.slice(visibleCount, visibleCount + pageSize);
    if (!next.length) return;
    visibleCount += next.length;
    list.insertAdjacentHTML("beforeend", next.map(card).join(""));
    updateListStatus(filtered);
    document.getElementById(`proyecto-${next[0].id}`)?.querySelector("summary")?.focus();
  });
  document.addEventListener("curul:records-rendered", attachDecisions);
  document.addEventListener("click", (event) => {
    const link = event.target.closest("a[data-bill-link]");
    if (link && link.hash === location.hash) openProjectFromHash();
  });
  window.addEventListener("hashchange", openProjectFromHash);

  // The official catalogue is kept separate from the documented dossiers above.
  // Their votes and stages are incorporated only when an explicit source exists.
  const live = document.createElement("section");
  live.className = "bill-live-catalog";
  live.setAttribute("aria-labelledby", "bill-live-title");
  live.innerHTML = `<div class="bill-catalog-heading"><div><h3 id="bill-live-title">Proyectos publicados por el Congreso</h3></div><button class="news-more" type="button" data-bill-live-refresh>Actualizar</button></div>
    <p class="bill-coverage">Consulta las publicaciones oficiales disponibles de cada cámara.</p>
    <label class="bill-search">Corporación<select data-bill-live-chamber><option value="camara">Cámara de Representantes</option><option value="senado">Senado</option></select></label>
    <label class="bill-search">Buscar proyecto<input type="search" data-bill-live-search placeholder="Título, número o autor" autocomplete="off" /></label>
    <p class="bill-status" data-bill-live-status role="status" aria-live="polite">La consulta comenzará al llegar a esta sección.</p>
    <div class="bill-sources" data-bill-live-source></div>
    <div class="bill-list" data-bill-live-list></div>
    <div class="investment-pagination"><button type="button" data-bill-live-prev disabled>Anterior</button><span data-bill-live-page>Página 1</span><button type="button" data-bill-live-next disabled>Siguiente</button></div>`;
  const documentedHeading = document.createElement("h3");
  documentedHeading.textContent = "Fichas documentadas";
  const documentedSearch = search.closest(".bill-search");
  catalog.insertBefore(live, documentedSearch);
  catalog.insertBefore(documentedHeading, documentedSearch);

  const liveStatus = live.querySelector("[data-bill-live-status]");
  const liveList = live.querySelector("[data-bill-live-list]");
  const liveSearch = live.querySelector("[data-bill-live-search]");
  const liveChamber = live.querySelector("[data-bill-live-chamber]");
  const livePage = live.querySelector("[data-bill-live-page]");
  const livePrev = live.querySelector("[data-bill-live-prev]");
  const liveNext = live.querySelector("[data-bill-live-next]");
  let liveStarted = false;
  let liveLoading = false;
  let liveLastRefresh = 0;
  let livePageNumber = 1;
  let liveHasMore = false;
  let liveController;
  let liveTimer;

  function consultation(value) {
    const parsed = new Date(value);
    if (!value || Number.isNaN(parsed.getTime())) return "fecha no informada";
    return new Intl.DateTimeFormat("es-CO", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Bogota" }).format(parsed);
  }

  function liveCard(item) {
    const numbers = [...new Set([item.number, item.otherNumber].filter(Boolean))];
    const year = item.legislature ? `<p>Legislatura ${escape(item.legislature)}</p>` : "";
    const author = item.author ? `<p>Presentado por ${escape(Array.isArray(item.author) ? item.author.join(", ") : item.author)}</p>` : "";
    const published = item.date ? `<p>Fecha del registro ${escape(date(item.date))}</p>` : "";
    const detail = source(item.url, item.state === "Votación nominal registrada" ? "Votación oficial" : "Ficha oficial");
    return `<details class="bill-card"><summary><span class="bill-summary-body"><span class="bill-number">${escape(numbers.join(" · ") || "Número no informado")}</span><span class="bill-title">${escape(item.title)}</span><span class="bill-card-state">${escape(item.state || "Estado no informado")}</span></span><span class="bill-summary-action">Ver ficha</span></summary><div class="bill-detail">${year}${author}${published}${detail}</div></details>`;
  }

  async function loadLive(force = false) {
    liveController?.abort();
    const controller = liveController = new AbortController();
    const requestedPage = livePageNumber;
    const requestedChamber = liveChamber.value;
    const requestedQuery = liveSearch.value.trim();
    liveStarted = true;
    liveLoading = true;
    liveLastRefresh = Date.now();
    liveStatus.textContent = "Consultando publicaciones oficiales…";
    if (force) live.querySelector("[data-bill-live-refresh]").textContent = "Actualizando…";
    try {
      if (!window.CURUL_PROJECTS_LIVE?.load) throw new Error("Servicio no disponible");
      const data = await window.CURUL_PROJECTS_LIVE.load({ chamber: requestedChamber, query: requestedQuery, page: requestedPage, force, signal: controller.signal });
      if (controller.signal.aborted) return;
      liveList.innerHTML = data.items.length ? data.items.map(liveCard).join("") : '<p class="bill-empty">No hay registros para esta consulta.</p>';
      liveHasMore = data.hasMore;
      livePage.textContent = `Página ${requestedPage}`;
      livePrev.disabled = requestedPage <= 1;
      liveNext.disabled = !liveHasMore;
      const updated = data.latestAt ? `Último dato informado: ${date(data.latestAt)}. ` : "La fuente no informa fecha del último dato. ";
      const freshness = data.published ? "Copia guardada en la actualización diaria" : data.state === "cached" ? "Última consulta guardada" : data.state === "snapshot" ? "Datos de respaldo" : "Consulta en línea";
      const scope = data.coverage || (data.kind === "senate-votes" ? "Proyectos con votaciones nominales publicadas." : "Catálogo publicado por la corporación.");
      liveStatus.textContent = `${scope} ${updated}${freshness}: ${consultation(data.checkedAt)} (hora de Colombia).${force ? ` Verificado a las ${new Intl.DateTimeFormat("es-CO", { timeStyle: "short", timeZone: "America/Bogota" }).format(new Date())}.` : ""}`;
      if (force) flashButton(live.querySelector("[data-bill-live-refresh]"), "✓ Actualizado");
      const fallbackSource = requestedChamber === "camara" ? "https://www.camara.gov.co/proyectos-de-ley/" : "https://app.senado.gov.co/open_data/";
      live.querySelector("[data-bill-live-source]").innerHTML = source(data.source, "Fuente oficial") || source(fallbackSource, "Fuente oficial");
    } catch (error) {
      if (controller.signal.aborted) return;
      liveStatus.textContent = "No fue posible actualizar esta consulta. Si hay resultados visibles, corresponden a la consulta anterior.";
      if (force) flashButton(live.querySelector("[data-bill-live-refresh]"), "No se pudo actualizar");
      livePrev.disabled = true;
      liveNext.disabled = true;
    } finally {
      if (liveController === controller) liveLoading = false;
    }
  }

  function flashButton(button, text) {
    if (!button) return;
    button.textContent = text;
    setTimeout(() => { button.textContent = "Actualizar"; }, 2200);
  }

  function startLive() {
    if (!liveStarted) loadLive();
  }
  if ("IntersectionObserver" in window) {
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) { observer.disconnect(); startLive(); }
    }, { rootMargin: "200px" });
    observer.observe(live);
  } else {
    startLive();
  }
  if (location.hash === "#proyectos-legislativos") startLive();
  window.addEventListener("hashchange", () => { if (location.hash === "#proyectos-legislativos") startLive(); });
  const refreshLiveWhenVisible = () => {
    if (liveStarted && !liveLoading && document.visibilityState === "visible" && Date.now() - liveLastRefresh >= 30 * 60 * 1000) loadLive(true);
  };
  window.addEventListener("focus", refreshLiveWhenVisible);
  document.addEventListener("visibilitychange", refreshLiveWhenVisible);
  window.setInterval(refreshLiveWhenVisible, 60 * 1000);
  live.querySelector("[data-bill-live-refresh]").addEventListener("click", () => loadLive(true));
  liveSearch.addEventListener("input", () => {
    liveController?.abort();
    clearTimeout(liveTimer);
    liveTimer = setTimeout(() => { livePageNumber = 1; loadLive(); }, 350);
  });
  liveChamber.addEventListener("change", () => { livePageNumber = 1; loadLive(); });
  livePrev.addEventListener("click", () => { livePageNumber = Math.max(1, livePageNumber - 1); loadLive(); });
  liveNext.addEventListener("click", () => { if (liveHasMore) { livePageNumber += 1; loadLive(); } });

  status.textContent = "Cargando proyectos…";

  fetch("proyectos-data.json")
    .then((response) => {
      if (!response.ok) throw new Error("Datos no disponibles");
      return response.json();
    })
    .then((data) => {
      if (!Array.isArray(data.projects)) throw new Error("Datos incompletos");
      projects = data.projects.filter((project) => projectId(project.id));
      window.CURUL_PROJECTS_FULL = projects;
      window.CURUL_DOCUMENTED_PROJECTS = projects.map((project) => ({
        id: project.id,
        title: project.title || "Proyecto de ley",
        searchable: [project.title, project.number, project.senateNumber, project.houseNumber, ...names(project.authors)].filter(Boolean).join(" "),
      }));
      coverage.textContent = [data.coverage || "Selección de proyectos con fuentes oficiales.", data.retrievedAt ? `Consulta ${date(data.retrievedAt)}` : ""].filter(Boolean).join(" · ");
      render();
      attachDecisions();
      openProjectFromHash();
    })
    .catch(() => {
      coverage.textContent = "Las fichas de proyectos no están disponibles en este momento.";
      status.innerHTML = 'Consulta los proyectos en <a href="https://www.camara.gov.co/proyectos-de-ley/" target="_blank" rel="noopener noreferrer">Cámara ↗</a> o <a href="https://leyes.senado.gov.co/" target="_blank" rel="noopener noreferrer">Senado ↗</a>.';
      search.disabled = true;
    });
})();
