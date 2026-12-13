(() => {
  const section = document.querySelector("#contratos");
  if (!section) return;

  const coverage = section.querySelector("#contracts-coverage");
  const modificationsCoverage = section.querySelector("#contracts-modifications-coverage");
  const controls = section.querySelector("#contracts-controls");
  const status = section.querySelector("#contracts-status");
  const list = section.querySelector("#contracts-list");
  const search = section.querySelector("#contracts-search");
  const sorting = section.querySelector("#contracts-sort");
  const changes = section.querySelector("#contracts-changes");
  const chamberButtons = section.querySelectorAll("[data-contract-chamber]");
  const pagination = section.querySelector("#contracts-pagination");
  const previous = section.querySelector("#contracts-previous");
  const next = section.querySelector("#contracts-next");
  const pageNumber = section.querySelector("#contracts-page");
  const pageSize = 10;
  const currency = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 0 });
  const number = new Intl.NumberFormat("es-CO");
  const state = { contracts: [], chamber: "ambas", page: 1, supplier: null };
  // Un contrato que pesa más de este porcentaje del valor total de su cámara se marca como atípico.
  // Solo es un aviso: el contrato sigue en todas las listas y sumas, sin recalcular nada.
  const OUTLIER_SHARE = 0.15;
  const chamberNames = { senado: "el Senado", camara: "la Cámara de Representantes" };
  let outlierSource = null;
  let outlierCache = new Map();

  function escape(value) {
    return String(value ?? "").replace(/[&<>"']/g, (character) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    })[character]);
  }

  function displayDate(value) {
    if (!value) return "Fecha no informada";
    const date = String(value).slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return "Fecha no informada";
    const [year, month, day] = date.split("-");
    return `${day}/${month}/${year}`;
  }

  function displayMoney(value) {
    if (value === null || value === undefined || value === "" || !Number.isFinite(Number(value))) {
      return "Valor no informado";
    }
    return `$${currency.format(Number(value))}`;
  }

  function displayUrl(value, allowedHosts) {
    if (!value) return null;
    try {
      const url = new URL(value);
      return url.protocol === "https:" && !url.username && !url.password && allowedHosts.includes(url.hostname) ? url.href : null;
    } catch {
      return null;
    }
  }

  function normalize(value) {
    return String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("es");
  }

  function supplierKey(contract) {
    const identifier = contract.supplierId || contract.supplier_id || contract.providerId || contract.supplierDocumentId;
    if (identifier) return `id:${String(identifier).trim().toLocaleLowerCase("es")}`;
    const name = String(contract.supplier || "").trim().replace(/\s+/g, " ");
    if (!name || /^(no informado|no identificado|no disponible|no aplica|sin informaci[oó]n|sin descripci[oó]n|sin proveedor|persona natural|persona jur[ií]dica|n\/?a)$/i.test(name)) return null;
    return `nombre:${name.toLocaleLowerCase("es")}`;
  }

  function outliers() {
    if (outlierSource === state.contracts) return outlierCache;
    const totals = {};
    for (const contract of state.contracts) {
      const value = Number(contract.value);
      if (contract.value !== null && contract.value !== "" && Number.isFinite(value) && value > 0) totals[contract.chamber] = (totals[contract.chamber] || 0) + value;
    }
    const found = new Map();
    for (const contract of state.contracts) {
      const value = Number(contract.value);
      const total = totals[contract.chamber];
      if (contract.value !== null && contract.value !== "" && Number.isFinite(value) && total > 0 && value / total > OUTLIER_SHARE) {
        found.set(contract.id, { share: value / total, total, chamber: contract.chamber });
      }
    }
    outlierSource = state.contracts;
    outlierCache = found;
    return found;
  }

  function outlierNotice(info) {
    const share = (info.share * 100).toLocaleString("es-CO", { maximumFractionDigits: 1 });
    return `<p class="contract-supplier contract-outlier" role="note"><strong>Valor atípico.</strong> Este contrato equivale al ${escape(share)} % del valor total de los contratos de ${escape(chamberNames[info.chamber] || "su entidad")} en este periodo (${escape(displayMoney(info.total))}). Es fiel al registro de SECOP y está incluido en las sumas; puede distorsionar comparaciones.</p>`;
  }

  function displayChanges(entries, type, statusValue) {
    if (!Array.isArray(entries) || !entries.length) {
      if (statusValue !== "complete") return "Información no disponible";
      return type === "addition" ? "Sin adición identificada" : "Sin prórroga identificada";
    }
    return entries.map((entry) => {
      const date = entry.date ? ` · ${displayDate(entry.date)}` : "";
      if (type === "addition") {
        const label = entry.basis === "type" ? "Adición en valor" : "Mención de adición";
        const amount = entry.amount === null || entry.amount === undefined || entry.amount === ""
          ? "monto no informado" : displayMoney(entry.amount);
        const previous = Number(entry.previousValue);
        const current = Number(entry.newValue);
        const versions = entry.previousValue != null && entry.newValue != null && Number.isFinite(previous) && Number.isFinite(current)
          ? ` · ${displayMoney(previous)} antes → ${displayMoney(current)} después` : "";
        return `${label} · ${amount}${versions}${date}`;
      }
      const days = entry.days;
      const duration = days === null || days === undefined || days === "" || !Number.isFinite(Number(days))
        ? "Plazo no informado" : `${number.format(Number(days))} días`;
      const label = entry.basis === "days" ? "Aumento de días acumulados" : "Prórroga publicada";
      return `${label} · ${duration}${date}`;
    }).join("; ");
  }

  function card(contract, outlier) {
    const chamber = contract.chamber === "senado" ? "Senado" : "Cámara de Representantes";
    const url = displayUrl(contract.url, ["community.secop.gov.co"]);
    const officialRecord = /^CO1\.PCCNTR\.\d+$/.test(String(contract.id || ""))
      ? `https://www.datos.gov.co/Estad-sticas-Nacionales/SECOP-II-Contratos-Electr-nicos/jbjy-vk9h?q=${encodeURIComponent(contract.id)}` : null;
    const source = url
      ? `<a href="${escape(url)}" target="_blank" rel="noopener noreferrer">Ver expediente en SECOP II ↗</a>`
      : `<span>Expediente no disponible</span>`;
    const recordLink = officialRecord
      ? `<a href="${escape(officialRecord)}" target="_blank" rel="noopener noreferrer">Registro en Datos Abiertos ↗</a>` : "";
    let extensionText = "No informado";
    if (contract.addedDays !== null && contract.addedDays !== undefined && contract.addedDays !== "" && Number.isFinite(Number(contract.addedDays))) {
      const days = Number(contract.addedDays);
      extensionText = days > 0 ? `${number.format(days)} días acumulados` : "Sin días adicionales reportados";
    }
    if (contract.extensions?.length) {
      extensionText = `${displayChanges(contract.extensions, "extension", contract.modificationsStatus)} · ${extensionText}`;
    }
    return `<article class="contract-card">
      <a href="#historial" data-historial-tipo="contrato" data-historial-id="${escape(contract.id)}">Ver historial ↗</a>
      <div>
        <p class="contract-reference">${escape(chamber)} · ${escape(contract.reference || contract.id || "Referencia no informada")}</p>
        <h3>${escape(contract.object || "Objeto no informado")}</h3>
        <p class="contract-supplier">Proveedor · ${escape(contract.supplier || "No informado")}</p>
        ${outlier ? outlierNotice(outlier) : ""}
      </div>
      <dl>
        <div><dt>Valor del contrato</dt><dd class="contract-value">${escape(displayMoney(contract.value))}</dd></div>
        <div><dt>Fecha de firma</dt><dd>${escape(displayDate(contract.signedOn))}</dd></div>
        <div><dt>Adiciones publicadas</dt><dd>${escape(displayChanges(contract.additions, "addition", contract.additionsStatus || contract.modificationsStatus))}</dd></div>
        <div><dt>Días de prórroga reportados</dt><dd>${escape(extensionText)}</dd></div>
      </dl>
      <div class="contract-links">${source}${recordLink}</div>
    </article>`;
  }

  function render() {
    const query = normalize(search.value.trim());
    const filtered = state.contracts.filter((contract) => {
      if (state.chamber !== "ambas" && contract.chamber !== state.chamber) return false;
      if (changes.value === "additions" && !contract.additions?.some((item) => item.basis === "type")) return false;
      if (changes.value === "mentions" && !contract.additions?.some((item) => item.basis !== "type")) return false;
      if (changes.value === "extensions" && !(Number(contract.addedDays) > 0) && !contract.extensions?.length) return false;
      return !query || normalize([contract.object, contract.supplier, contract.reference, contract.id].join(" ")).includes(query);
    });

    window.dispatchEvent(new CustomEvent("curul:contracts", {
      detail: { contracts: filtered, supplier: state.supplier, supplierKey, outliers: outliers(), outlierShare: OUTLIER_SHARE },
    }));
    const selected = state.supplier ? filtered.filter((contract) => supplierKey(contract) === state.supplier) : filtered;

    selected.sort((first, second) => {
      if (sorting.value === "value") {
        const firstValue = first.value === null || first.value === undefined || first.value === "" ? -Infinity : Number(first.value);
        const secondValue = second.value === null || second.value === undefined || second.value === "" ? -Infinity : Number(second.value);
        if (firstValue !== secondValue) return secondValue - firstValue;
      }
      return String(second.signedOn || "").localeCompare(String(first.signedOn || "")) || String(first.id || "").localeCompare(String(second.id || ""));
    });

    const totalPages = Math.max(1, Math.ceil(selected.length / pageSize));
    state.page = Math.min(state.page, totalPages);
    const start = (state.page - 1) * pageSize;
    status.textContent = selected.length
      ? `${number.format(selected.length)} contratos encontrados · mostrando ${number.format(start + 1)}–${number.format(Math.min(start + pageSize, selected.length))}`
      : "No se encontraron contratos con estos filtros.";
    const flagged = outliers();
    list.innerHTML = selected.slice(start, start + pageSize).map((contract) => card(contract, flagged.get(contract.id))).join("");
    pagination.hidden = totalPages <= 1;
    previous.disabled = state.page === 1;
    next.disabled = state.page === totalPages;
    pageNumber.textContent = `Página ${number.format(state.page)} de ${number.format(totalPages)}`;
  }

  function update() {
    state.page = 1;
    render();
  }

  chamberButtons.forEach((button) => button.addEventListener("click", () => {
    state.chamber = button.dataset.contractChamber;
    chamberButtons.forEach((item) => item.setAttribute("aria-pressed", String(item === button)));
    update();
  }));
  search.addEventListener("input", update);
  window.addEventListener("curul:contract-supplier", (event) => {
    state.supplier = event.detail || null;
    update();
  });
  sorting.addEventListener("change", update);
  changes.addEventListener("change", update);
  previous.addEventListener("click", () => { state.page -= 1; render(); status.focus(); });
  next.addEventListener("click", () => { state.page += 1; render(); status.focus(); });
  status.tabIndex = -1;

  let requestStarted = false;
  let latestData = null;
  let refreshRunning = false;
  let lastAttempt = 0;
  let initialAlertInteraction = false;
  ["wheel", "touchstart", "pointerdown", "keydown"].forEach((eventName) => {
    window.addEventListener(eventName, () => { initialAlertInteraction = true; }, { once: true, passive: true });
  });

  async function refreshContracts() {
    if (!latestData || refreshRunning || !window.contractsFuentes) return;
    refreshRunning = true;
    lastAttempt = Date.now();
    try {
      const data = await window.contractsFuentes.refresh(latestData);
      if (!Array.isArray(data.contracts)) throw new Error("Datos incompletos");
      latestData = data;
      state.contracts = data.contracts;
      window.dispatchEvent(new CustomEvent("curul:contracts-completo", { detail: data }));
      const sourceDate = displayDate(data.sources?.contracts?.updatedAt);
      const changeDate = displayDate(data.sources?.modifications?.updatedAt);
      const consulted = displayDate(data.retrievedAt);
      const statusLabel = data.state === "live" ? "Consulta en línea" : data.state === "cached" ? "Última consulta guardada" : "Respaldo incluido";
      const years = data.yearEnd && Number(data.yearEnd) !== Number(data.year) ? String(data.year) + "–" + String(data.yearEnd) : String(data.year || new Date().getFullYear());
      coverage.textContent = "Contratos firmados en " + years + " en SECOP II · " + statusLabel + " · Fuente actualizada " + sourceDate + " · Consulta " + consulted + " · ";
      const sourceLink = document.createElement("a");
      sourceLink.href = "https://www.datos.gov.co/d/jbjy-vk9h";
      sourceLink.target = "_blank";
      sourceLink.rel = "noopener noreferrer";
      sourceLink.textContent = "Datos oficiales ↗";
      coverage.append(sourceLink);
      const modificationsLink = document.createElement("a");
      modificationsLink.href = "https://www.datos.gov.co/d/u8cx-r425";
      modificationsLink.target = "_blank";
      modificationsLink.rel = "noopener noreferrer";
      modificationsLink.textContent = "Modificaciones ↗";
      coverage.append(" · ", modificationsLink, " · Fuente de modificaciones actualizada " + changeDate);
      const additionsLink = document.createElement("a");
      additionsLink.href = "https://www.datos.gov.co/d/cb9c-h8sn";
      additionsLink.target = "_blank";
      additionsLink.rel = "noopener noreferrer";
      additionsLink.textContent = "Adiciones ↗";
      coverage.append(" · ", additionsLink, " · Fuente de adiciones actualizada " + displayDate(data.sources?.additions?.updatedAt));
      const isFresh = data.sources?.modifications?.status === "complete";
      const typesFresh = data.sources?.additions?.status === "complete";
      modificationsCoverage.textContent = isFresh
        ? (typesFresh ? "Las adiciones en valor se cruzan por identificador y contrato con las modificaciones publicadas. Las menciones se basan en el propósito y pueden referirse a un cambio previo." : "Las modificaciones están actualizadas; no fue posible completar la consulta de tipos de adición. Se conserva la última evidencia verificada.")
        : "No fue posible actualizar las modificaciones. Se conservan los registros de la última consulta disponible.";
      if (data.updateFailed) modificationsCoverage.textContent = "No fue posible actualizar los contratos en esta consulta. " + modificationsCoverage.textContent;
      changes.querySelector('option[value="additions"]').disabled = false;
      changes.querySelector('option[value="mentions"]').disabled = false;
      render();
    } catch {
      modificationsCoverage.textContent = "No fue posible consultar SECOP II. Se mantiene el último catálogo disponible.";
    } finally {
      refreshRunning = false;
    }
  }

  function refreshWhenVisible() {
    if (requestStarted && document.visibilityState === "visible" && Date.now() - lastAttempt >= 30 * 60 * 1000) refreshContracts();
  }
  window.addEventListener("focus", refreshWhenVisible);
  document.addEventListener("visibilitychange", refreshWhenVisible);
  window.setInterval(refreshWhenVisible, 60 * 1000);
  function loadContracts() {
    if (requestStarted) return;
    requestStarted = true;
    status.textContent = "Cargando contratos…";
    fetch("contracts-data.json?v=alertas4", { cache: "no-cache" })
    .then((response) => {
      if (!response.ok) throw new Error("No se pudo cargar el archivo");
      return response.json();
    })
    .then((data) => {
      if (!Array.isArray(data.contracts)) throw new Error("Datos incompletos");
      latestData = data;
      state.contracts = data.contracts;
      window.dispatchEvent(new CustomEvent("curul:contracts-completo", { detail: data }));
      const source = data.sources?.contracts || {};
      const updateDate = source.updatedAt ? ` · Fuente actualizada ${displayDate(source.updatedAt)}` : "";
      const retrieved = data.retrievedAt ? ` · Consulta ${displayDate(data.retrievedAt)}` : "";
      const sourceHosts = ["www.datos.gov.co", "datos.gov.co", "www.colombiacompra.gov.co", "colombiacompra.gov.co"];
      const sourceUrl = displayUrl(source.url, sourceHosts) || "https://www.datos.gov.co/Estad-sticas-Nacionales/SECOP-II-Contratos-Electr-nicos/jbjy-vk9h";
      const modificationSource = data.sources?.modifications || {};
      const modificationUrl = displayUrl(modificationSource.url, sourceHosts);
      const modificationDate = modificationSource.updatedAt ? ` (actualizados ${displayDate(modificationSource.updatedAt)})` : "";
      const modificationLink = modificationUrl
        ? ` · <a href="${escape(modificationUrl)}" target="_blank" rel="noopener noreferrer">Datos de modificaciones ↗</a>${escape(modificationDate)}` : "";
      const additionsUrl = displayUrl(data.sources?.additions?.url, sourceHosts);
      const additionsLink = additionsUrl
        ? ` · <a href="${escape(additionsUrl)}" target="_blank" rel="noopener noreferrer">Datos de adiciones ↗</a>` : "";
      coverage.innerHTML = `Contratos firmados en ${escape(data.yearEnd && Number(data.yearEnd) !== Number(data.year) ? data.year + "–" + data.yearEnd : data.year || new Date().getFullYear())} en SECOP II${escape(updateDate)}${escape(retrieved)} · <a href="${escape(sourceUrl)}" target="_blank" rel="noopener noreferrer">Datos oficiales ↗</a>${modificationLink}${additionsLink}`;
      if (modificationSource.status === "unavailable") {
        modificationsCoverage.textContent = "La consulta de adiciones no está disponible en esta actualización. Los días adicionados provienen del registro del contrato.";
        const additionOption = changes.querySelector('option[value="additions"]');
        additionOption.disabled = true;
        additionOption.textContent = "Adiciones no disponibles";
        changes.querySelector('option[value="mentions"]').disabled = true;
      } else if (modificationSource.coverage === "company") {
        modificationsCoverage.textContent = "Adición en valor indica una categoría publicada en SECOP. Mención de adición indica que la palabra aparece en el propósito de una modificación y puede referirse a un cambio previo. La consulta cubre publicaciones desde enero de " + (data.year || new Date().getFullYear()) + " por las cámaras o la empresa asociada y puede tener registros pendientes.";
      }
      controls.hidden = false;
      render();
      if (location.hash === "#alertas-contratacion" && !initialAlertInteraction) {
        requestAnimationFrame(() => document.getElementById("alertas-contratacion")?.scrollIntoView({ block: "start", behavior: "instant" }));
      }
      refreshContracts();
    })
    .catch(() => {
      coverage.textContent = "Contratos registrados en SECOP II.";
      status.innerHTML = 'No fue posible cargar los contratos. Inténtalo de nuevo o consulta <a href="https://www.datos.gov.co/Estad-sticas-Nacionales/SECOP-II-Contratos-Electr-nicos/jbjy-vk9h" target="_blank" rel="noopener noreferrer">Datos Abiertos Colombia ↗</a>.';
    });
  }

  window.addEventListener("curul:historial-capturar", () => { if (!requestStarted) loadContracts(); else if (Date.now() - lastAttempt >= 30 * 60 * 1000) refreshContracts(); });
  if (["#contratos", "#alertas-contratacion"].includes(location.hash) || !("IntersectionObserver" in window)) {
    loadContracts();
  } else {
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        observer.disconnect();
        loadContracts();
      }
    }, { rootMargin: "500px" });
    observer.observe(section);
    window.addEventListener("hashchange", () => {
      if (["#contratos", "#alertas-contratacion"].includes(location.hash)) {
        observer.disconnect();
        loadContracts();
      }
    });
  }
})();
