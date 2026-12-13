(() => {
  const section = document.querySelector("#costos");
  const filter = document.querySelector("#spending-filter");
  const panels = document.querySelectorAll("[data-spending-panel]");
  if (!section || !filter || !panels.length) return;
  const monthNames = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
  // Corte de las cifras guardadas en la página (atributo data-corte="AAAA-MM" de la sección #costos).
  const savedCut = (() => {
    const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(section.dataset.corte || "");
    return match ? `${monthNames[Number(match[2]) - 1]} de ${match[1]}` : "";
  })();
  const savedCutText = savedCut ? `corte a ${savedCut}` : "último corte guardado";
  const buttons = filter.querySelectorAll("[data-spending-view]");
  filter.hidden = false;
  buttons.forEach((button) => button.addEventListener("click", () => {
    buttons.forEach((item) => item.setAttribute("aria-pressed", String(item === button)));
    panels.forEach((panel) => { panel.hidden = panel.dataset.spendingPanel !== button.dataset.spendingView; });
  }));

  const panel = section.querySelector(".costs-panel");
  const summary = panel?.querySelector(".costs-summary");
  if (!summary) return;
  const status = document.createElement("p");
  status.setAttribute("role", "status");
  status.setAttribute("aria-live", "polite");
  status.textContent = `Cifras guardadas en la página, ${savedCutText}. Se intentará consultar la fuente al entrar en esta sección.`;
  const refresh = document.createElement("button");
  refresh.type = "button";
  refresh.textContent = "Actualizar datos de costos";
  const source = document.createElement("a");
  source.target = "_blank";
  source.rel = "noopener noreferrer";
  source.hidden = true;
  source.textContent = "Fuente oficial del último corte ↗";
  const notice = document.createElement("div");
  notice.append(status, refresh, document.createTextNode(" "), source);
  panel.insertBefore(notice, summary);

  // The expanded project and subcategory details are a separate, fixed historical snapshot.
  panels.forEach((item) => item.querySelectorAll("details").forEach((detail) => {
    const note = document.createElement("p");
    note.textContent = `Detalle histórico con ${savedCutText}; no se actualiza con los totales anteriores.`;
    const first = detail.querySelector("summary");
    if (first) first.after(note); else detail.prepend(note);
  }));
  const historicalSource = panel.querySelector(".spending-source");
  if (historicalSource) historicalSource.prepend(document.createTextNode("Fuentes del detalle histórico: "));

  const moneyFormat = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 0 });
  const percentFormat = new Intl.NumberFormat("es-CO", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const money = (value) => `$${moneyFormat.format(value / 1000000)} millones`;
  const pct = (part, total) => total > 0 ? 100 * part / total : 0;
  const percent = (value) => value > 0 && value < 0.05 ? "<0,1" : percentFormat.format(value);
  const months = monthNames;
  const categories = ["personal", "bienes", "transferencias", "tributos", "deuda", "inversion"];

  function category(label) {
    const text = label.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    if (text.includes("personal")) return "personal";
    if (text.includes("bienes")) return "bienes";
    if (text.includes("transferencias")) return "transferencias";
    if (text.includes("tributos")) return "tributos";
    if (text.includes("deuda")) return "deuda";
    if (text.includes("inversion")) return "inversion";
    return null;
  }

  function render(data) {
    (window.CURUL_ULTIMO ||= {}).costos = data;
    window.dispatchEvent(new CustomEvent("curul:costos", { detail: data }));
    const sum = (field) => data.senado[field] + data.camara[field];
    const total = { budget: sum("budget"), obligated: sum("obligated"), paid: sum("paid"), rubros: {} };
    categories.forEach((key) => { total.rubros[key] = data.senado.rubros[key] + data.camara.rubros[key]; });
    const cut = `${months[data.month - 1]} de ${data.year}`;
    const metrics = summary.querySelectorAll(".costs-metric");
    metrics[0].querySelector("h3").textContent = `Presupuesto vigente ${data.year}`;
    metrics[0].querySelector("strong").textContent = money(total.budget);
    metrics[1].querySelector("strong").textContent = money(total.obligated);
    metrics[1].querySelector("p").textContent = `${percent(pct(total.obligated, total.budget))} % del presupuesto vigente`;
    const yearDays = ((data.year % 4 === 0 && data.year % 100 !== 0) || data.year % 400 === 0) ? 366 : 365;
    metrics[2].querySelector("strong").textContent = money(total.budget / yearDays);
    metrics[2].querySelector("p").textContent = `Presupuesto anual dividido entre ${yearDays} días`;
    const detail = panel.querySelector(".costs-details");
    detail.querySelector(":scope > p").textContent = `Vigencia ${data.year} · acumulado a ${cut} · cifras en pesos colombianos, redondeadas al millón.`;
    detail.querySelectorAll(".costs-chamber").forEach((chamber, index) => {
      const value = index === 0 ? data.senado : data.camara;
      const fields = chamber.querySelectorAll(".costs-values dd");
      [value.budget, value.obligated, value.paid].forEach((amount, i) => { fields[i].textContent = money(amount); });
      const ratio = pct(value.obligated, value.budget);
      chamber.querySelector(".costs-progress span").style.width = `${Math.min(100, Math.max(0, ratio))}%`;
      chamber.querySelector(":scope > p").textContent = `Obligado ${percent(ratio)} % de la apropiación vigente`;
    });
    panel.querySelector(".spending-header p").textContent = `Gasto obligado por rubro · acumulado a ${cut}`;
    const views = { ambas: total, senado: data.senado, camara: data.camara };
    const names = { ambas: "Ambas cámaras", senado: "Senado", camara: "Cámara" };
    panels.forEach((view) => {
      const name = view.dataset.spendingPanel;
      const values = views[name];
      view.querySelector(".spending-context").textContent = `${names[name]} · ${money(values.obligated)} de gasto obligado. Porcentajes sobre este total.`;
      view.querySelectorAll(".spending-list > li").forEach((row) => {
        const key = category(row.querySelector(".spending-row strong").textContent);
        if (!key) return;
        const ratio = pct(values.rubros[key], values.obligated);
        row.querySelector(".spending-row span").textContent = `${money(values.rubros[key])} · ${percent(ratio)} %`;
        row.querySelector(".spending-bar span").style.width = `${Math.min(100, Math.max(0, ratio))}%`;
      });
    });
    const checked = new Intl.DateTimeFormat("es-CO", { dateStyle: "short", timeStyle: "short", timeZone: "America/Bogota" }).format(new Date(data.checkedAt));
    let state = "Fuente consultada en línea";
    if (data.offline) state = "Último dato guardado en este navegador; consulta actual no disponible";
    else if (data.stale) state = "Último dato guardado por el servidor; fuente temporalmente no disponible";
    else if (data.published) state = "Copia de la fuente guardada en la actualización diaria";
    else if (data.clientCached || data.state === "cached") state = "Resultado de la última consulta";
    status.textContent = `Corte: ${cut}. ${state}. Última consulta de la fuente: ${checked} (hora de Colombia).`;
    source.href = data.source;
    source.hidden = false;
    const note = panel.querySelector(".costs-note");
    if (note) {
      note.querySelector("p").textContent = `La apropiación vigente es el presupuesto autorizado. Lo obligado corresponde al gasto reconocido durante la vigencia y lo pagado, a los desembolsos realizados. Estas cifras corresponden a ${data.year} y excluyen reservas y cuentas por pagar de años anteriores.`;
      note.querySelector("a").href = data.source;
    }
  }

  let started = false;
  let running = false;
  let lastAttempt = 0;
  let displayed = false;
  async function update(force = false) {
    if (running || !window.costosFuentes) return;
    running = true;
    started = true;
    lastAttempt = Date.now();
    refresh.disabled = true;
    if (force) refresh.textContent = "Actualizando…";
    let ok = false;
    try { render(await window.costosFuentes.get(force)); displayed = true; ok = true; }
    catch (_) { status.textContent = displayed ? `${status.textContent} No fue posible actualizar la consulta.` : `No fue posible consultar la fuente en línea. Se muestran las cifras guardadas en la página, con ${savedCutText}.`; }
    finally {
      running = false; refresh.disabled = false;
      // Confirmación visible aunque la fuente devuelva las mismas cifras.
      if (force) {
        const now = new Intl.DateTimeFormat("es-CO", { timeStyle: "short", timeZone: "America/Bogota" }).format(new Date());
        refresh.textContent = ok ? "✓ Datos verificados" : "No se pudo actualizar";
        if (ok) status.textContent += ` Verificado a las ${now}.`;
        setTimeout(() => { refresh.textContent = "Actualizar datos de costos"; }, 2400);
      }
    }
  }
  refresh.addEventListener("click", () => update(true));
  window.addEventListener("curul:historial-capturar", () => update());
  const onVisible = () => { if (document.visibilityState === "visible" && (!started || Date.now() - lastAttempt >= 30 * 60 * 1000)) update(); };
  if ("IntersectionObserver" in window) {
    const observer = new IntersectionObserver((entries) => { if (entries.some((entry) => entry.isIntersecting)) onVisible(); });
    observer.observe(section);
  } else onVisible();
  window.addEventListener("hashchange", () => { if (location.hash === "#costos") onVisible(); });
  document.addEventListener("visibilitychange", () => { if (started) onVisible(); });
  setInterval(() => { if (started) onVisible(); }, 30 * 60 * 1000);
  if (location.hash === "#costos") onVisible();
})();
