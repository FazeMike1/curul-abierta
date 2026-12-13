(() => {
  const panel = document.getElementById("alertas-contratacion");
  if (!panel) return;
  const number = new Intl.NumberFormat("es-CO");
  const money = new Intl.NumberFormat("es-CO", { style: "currency", currency: "COP", maximumFractionDigits: 0 });
  const escape = (value) => String(value ?? "").replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
  let detail = null;
  let mode = "concentracion";
  let page = 1;
  let onlyRecurring = false;
  const size = 6;

  function render() {
    if (!detail) return;
    const seen = new Set();
    const groups = new Map();
    let omitted = 0;
    for (const contract of detail.contracts) {
      const contractId = String(contract.id || "");
      if (!contractId || seen.has(contractId)) continue;
      seen.add(contractId);
      const key = detail.supplierKey(contract);
      const supplierName = String(contract.supplier || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
      if (!key || /^(camara de representantes|senado de la republica|senado de colombia|persona natural)$/.test(supplierName)) { omitted++; continue; }
      const group = groups.get(key) || { key, name: contract.supplier, contracts: [], additions: [], extensions: [], addedDays: 0 };
      group.contracts.push(contract);
      group.additions.push(...(contract.additions || []).filter(item => (item.basis === "type" || item.amountBasis === "explicit")).map(item => ({ ...item, contractId })));
      group.extensions.push(...(contract.extensions || []).filter(item => item.basis === "type" || item.basis === "days").map(item => ({ ...item, contractId })));
      group.increases = (group.increases || []).concat((contract.additions || []).filter(item => item.amountBasis === "versions" && item.basis !== "type" && Number(item.amount) > 0).map(item => ({ ...item, contractId })));
      group.addedDays += Number(contract.addedDays) || 0;
      groups.set(key, group);
    }
    const flagged = [...seen].map(id => detail.outliers?.get(id)).filter(Boolean);
    const outlierNote = flagged.length ? `<p class="alert-outlier" role="note"><strong>Valores atípicos.</strong> ${number.format(flagged.length)} ${flagged.length === 1 ? "contrato supera" : "contratos superan"} el ${Math.round((detail.outlierShare || 0.15) * 100)} % del valor total de su cámara (el mayor pesa ${(Math.max(...flagged.map(item => item.share)) * 100).toLocaleString("es-CO", {maximumFractionDigits: 1})} %). Son fieles a SECOP y están incluidos; cualquier suma de valores de esta selección puede estar dominada por ellos.</p>` : "";
    const unique = (events) => [...new Map(events.map(event => [event.contractId + ":" + (event.id || event.date), event])).values()];
    const data = [...groups.values()].map(group => {
      group.additions = unique(group.additions);
      group.extensions = unique(group.extensions);
      group.increases = unique(group.increases || []);
      group.affectedAdditions = new Set([...group.additions, ...group.increases].map(event => event.contractId)).size;
      group.affectedExtensions = new Set(group.contracts.filter(contract => Number(contract.addedDays) > 0 || group.extensions.some(event => event.contractId === contract.id)).map(contract => contract.id)).size;
      return group;
    });
    const metric = group => mode === "concentracion" ? group.contracts.length : mode === "adiciones" ? group.affectedAdditions : group.affectedExtensions;
    const recurring = group => mode === "adiciones" ? group.affectedAdditions >= 2 || group.additions.length + group.increases.length >= 2 : group.affectedExtensions >= 2 || group.extensions.length >= 2;
    const totalVerified = group => [...group.additions, ...group.increases].reduce((total, event) => total + (Number(event.amount) || 0), 0);
    const allRanked = data.filter(group => metric(group) > 0).sort((a, b) => {
      if (mode === "adiciones") return totalVerified(b) - totalVerified(a) || (b.additions.length + b.increases.length) - (a.additions.length + a.increases.length) || a.name.localeCompare(b.name, "es");
      if (mode === "prorrogas") return Number(recurring(b)) - Number(recurring(a)) || b.addedDays - a.addedDays || a.name.localeCompare(b.name, "es");
      return metric(b) - metric(a) || a.name.localeCompare(b.name, "es");
    });
    const recurrentCount = mode === "concentracion" ? 0 : allRanked.filter(recurring).length;
    const ranked = onlyRecurring && mode !== "concentracion" ? allRanked.filter(recurring) : allRanked;
    const allEvents = unique(data.flatMap(group => [...group.additions, ...group.increases]));
    const knownAmounts = allEvents.filter(event => event.amount !== null && event.amount !== undefined && Number.isFinite(Number(event.amount)));
    const totalAmounts = knownAmounts.reduce((total, event) => total + Number(event.amount), 0);
    const topFive = allRanked.slice(0, 5).reduce((total, group) => total + group.contracts.length, 0);
    const summary = mode === "concentracion" ? `Los cinco principales reúnen ${(seen.size ? topFive / seen.size * 100 : 0).toLocaleString("es-CO", {maximumFractionDigits: 2})} % de los contratos.` : `${number.format(recurrentCount)} de ${number.format(allRanked.length)} proveedores presentan cambios recurrentes.${mode === "adiciones" ? ` ${knownAmounts.length ? money.format(totalAmounts) + " en aumentos verificados" : "No hay importes de aumento verificados"} en ${number.format(knownAmounts.length)} de ${number.format(allEvents.length)} cambios.` : ""}`;
    const pages = Math.max(1, Math.ceil(ranked.length / size));
    page = Math.min(page, pages);
    const rows = ranked.slice((page - 1) * size, page * size);
    const max = Math.max(1, ...ranked.map(metric));
    const title = mode === "concentracion" ? "Contratos por proveedor" : mode === "adiciones" ? "Contratos con cambios en valor" : "Contratos con prórrogas";
    const context = mode === "concentracion" ? "Participación sobre los contratos de los filtros actuales." : mode === "adiciones" ? "Adiciones publicadas y aumentos identificados entre versiones. Dos o más contratos o eventos se consideran recurrentes." : "Contratos con días adicionales reportados o prórrogas identificadas por tipo. Dos o más contratos o eventos se consideran recurrentes.";
    panel.innerHTML = `<div class="alert-header"><div><p class="alert-kicker">Contratación en perspectiva</p><h2>Alertas de contratación</h2><p>Explora la concentración y los cambios publicados en SECOP.</p></div><span class="alert-base">${number.format(seen.size)} contratos en la selección</span></div>
      <div class="alert-tabs" role="group" aria-label="Tipo de análisis">${[["concentracion","Concentración"],["adiciones","Adiciones"],["prorrogas","Prórrogas"]].map(([value,label]) => `<button type="button" data-mode="${value}" aria-pressed="${mode === value}">${label}</button>`).join("")}</div>
      ${detail.supplier ? `<div class="alert-selected">Proveedor seleccionado <button type="button" data-clear>Ver todos los proveedores</button></div>` : ""}<div class="alert-subhead"><div><h3>${title}</h3><p>${context}</p></div></div>
      <div class="alert-summary"><strong>${summary}</strong>${mode !== "concentracion" ? `<label><input type="checkbox" data-recurring ${onlyRecurring ? "checked" : ""}> Solo recurrentes</label>` : ""}</div>
      <div class="alert-rows">${rows.map(group => {
        const count = metric(group);
        const isRecurring = recurring(group);
        const amounts = [...group.additions, ...group.increases].filter(event => event.amount !== null && event.amount !== undefined && Number.isFinite(Number(event.amount)));
        const sum = amounts.reduce((total,event) => total + Number(event.amount), 0);
        const info = mode === "concentracion" ? `${(seen.size ? count / seen.size * 100 : 0).toLocaleString("es-CO", {maximumFractionDigits: 2})} % del total` : mode === "adiciones" ? `${[group.additions.length ? number.format(group.additions.length) + (group.additions.length === 1 ? " adición" : " adiciones") : "", group.increases.length ? number.format(group.increases.length) + (group.increases.length === 1 ? " aumento entre versiones" : " aumentos entre versiones") : ""].filter(Boolean).join(" · ")} · ${amounts.length ? money.format(sum) + " verificados en " + number.format(amounts.length) + " de " + number.format(group.additions.length + group.increases.length) + " cambios" : "incremento sin importe verificado"}` : `${group.extensions.length ? number.format(group.extensions.length) + (group.extensions.length === 1 ? " cambio de plazo identificado · " : " cambios de plazo identificados · ") : ""}${number.format(group.addedDays)} días adicionales reportados`;
        return `<article class="alert-row"><div class="alert-row-main"><strong>${escape(group.name)}</strong><span>${mode !== "concentracion" ? (isRecurring ? "Recurrente · " : "Caso aislado · ") : ""}${escape(info)}</span><div class="alert-track"><span style="width:${Math.max(1,count / max * 100)}%"></span></div></div><div class="alert-row-action"><strong>${number.format(count)}</strong><span>${count === 1 ? "contrato" : "contratos"}</span><button type="button" data-key="${escape(group.key)}">Ver contratos ↗</button></div></article>`;
      }).join("") || "<p>No se encontraron registros para los filtros actuales.</p>"}</div>
      ${outlierNote}<div class="alert-footer"><p>Base: ${number.format(seen.size)} contratos únicos. ${omitted ? number.format(omitted) + " sin proveedor identificable o con nombre de entidad compradora se excluyeron. " : ""}Los proveedores se agrupan por identificador disponible o nombre registrado. Una mención textual no confirma una adición. Los días adicionales no indican el número de prórrogas.</p><div class="alert-pagination"><button type="button" data-page="-1" ${page === 1 ? "disabled" : ""}>Anterior</button><span>${page} / ${pages}</span><button type="button" data-page="1" ${page === pages ? "disabled" : ""}>Siguiente</button></div></div>`;
  }

  panel.addEventListener("change", event => { if (event.target.matches("[data-recurring]")) { onlyRecurring = event.target.checked; page = 1; render(); } });
  panel.addEventListener("click", event => {
    const tab = event.target.closest("[data-mode]");
    if (tab) { mode = tab.dataset.mode; page = 1; render(); return; }
    const pagination = event.target.closest("[data-page]");
    if (pagination) { page += Number(pagination.dataset.page); render(); return; }
    if (event.target.closest("[data-clear]")) { window.dispatchEvent(new CustomEvent("curul:contract-supplier", { detail: null })); return; }
    const provider = event.target.closest("[data-key]");
    if (provider) {
      window.dispatchEvent(new CustomEvent("curul:contract-supplier", { detail: provider.dataset.key }));
      document.getElementById("contracts-list")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  });
  window.addEventListener("curul:contracts", event => { detail = event.detail; render(); });
})();
