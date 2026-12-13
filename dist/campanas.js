/* Financiación de campaña 2026 x contratos SECOP II.
   - Sección de la ficha de cada congresista (se registra en window.CURUL_FICHA_SECCIONES).
   - Vista global window.CURUL_CAMPANAS.renderView(contenedor): ranking de aportantes que también son contratistas.
   Los datos (campanas-data.json) se piden solo cuando la persona abre la sección o se abre la vista. */
(() => {
  "use strict";

  const DATA_URL = "campanas-data.json";
  const CUENTAS_CLARAS = "https://www.cnecuentasclaras.gov.co/";
  const CAUTION = "Coincidencia de documento entre el aportante y el proveedor en SECOP II. No implica irregularidad; verifique cada contrato en la fuente.";
  const INITIAL_DONORS = 8;
  const PAGE = 40;

  /* ---------- utilidades (mismas reglas que window.CURUL_FICHA.helpers) ---------- */
  const escape = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const normalize = (value) => String(value || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9ñ ]/g, " ").replace(/\s+/g, " ").trim();
  const safeUrl = (value) => { try { const url = new URL(value); return url.protocol === "https:" && !url.username && !url.password ? url.href : null; } catch { return null; } };
  const secopUrl = (value) => { const href = safeUrl(value); return href && new URL(href).hostname === "community.secop.gov.co" ? href : null; };
  const dateFmt = new Intl.DateTimeFormat("es-CO", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  const longDate = (value) => { const d = new Date(`${String(value).slice(0, 10)}T00:00:00Z`); return Number.isNaN(d.getTime()) ? String(value || "") : dateFmt.format(d); };
  const copFmt = new Intl.NumberFormat("es-CO", { style: "currency", currency: "COP", maximumFractionDigits: 0 });
  const numFmt = new Intl.NumberFormat("es-CO");
  const cop = (value) => copFmt.format(Number(value) || 0);
  const pct = (part, total) => (total > 0 ? `${(Math.round((part / total) * 1000) / 10).toLocaleString("es-CO")} %` : "0 %");
  const extLink = (url, label) => {
    const href = safeUrl(url);
    return href ? `<a href="${escape(href)}" target="_blank" rel="noopener noreferrer">${escape(label)} ↗</a>` : "";
  };
  const contractLink = (url, label) => {
    const href = secopUrl(url);
    return href ? `<a href="${escape(href)}" target="_blank" rel="noopener noreferrer">${escape(label)} ↗</a>` : "";
  };
  /* Defensa adicional: una cédula nunca se muestra completa, aunque el JSON la trajera. */
  const showDoc = (donor) => {
    const doc = String(donor.doc || "");
    if (donor.docType === "NIT") return doc ? `NIT ${doc}` : "";
    if (!doc) return "";
    const digits = doc.replace(/\D/g, "");
    return `${donor.docType === "CC" ? "C.C. " : ""}***${digits.slice(-3)}`;
  };

  /* ---------- carga diferida con promesa cacheada ---------- */
  let dataPromise = null;
  function loadData() {
    if (!dataPromise) {
      dataPromise = fetch(DATA_URL)
        .then((response) => { if (!response.ok) throw new Error(`HTTP ${response.status}`); return response.json(); })
        .then((data) => {
          if (!data || typeof data !== "object" || !data.people) throw new Error("Formato inesperado");
          return data;
        })
        .catch((error) => { dataPromise = null; throw error; });
    }
    return dataPromise;
  }

  const allPeople = () => window.CURUL_COMPARAR_PEOPLE || window.CURUL_COVERAGE?.people || [];
  function openPersonById(id, name) {
    const ficha = window.CURUL_FICHA;
    if (!ficha || typeof ficha.openPerson !== "function") return false;
    const person = allPeople().find((item) => item.id === id) || (typeof ficha.findPerson === "function" ? ficha.findPerson(name) : null);
    if (!person) return false;
    ficha.openPerson(person);
    return true;
  }

  /* ---------- fragmentos comunes ---------- */
  const sourcesHtml = (data) => {
    const items = (data.sources || []).map((source) => {
      const link = extLink(source.url, source.label || source.url);
      return link ? `<li>${link}${source.retrievedAt ? ` <span>(consultado el ${escape(longDate(source.retrievedAt))})</span>` : ""}</li>` : "";
    }).join("");
    return items ? `<ul class="camp-sources">${items}</ul>` : "";
  };
  const cautionHtml = () => `<p class="camp-caution" role="note"><strong>Importante.</strong> ${escape(CAUTION)}</p>`;

  function secopDetail(donor) {
    const s = donor.secop;
    const entities = (s.entities || []).map((e) => `${escape(e.name)} (${escape(cop(e.total))})`).join("; ");
    const recent = (s.recent || []).map((r) => {
      const label = r.id || "contrato";
      const link = contractLink(r.url, label);
      return `<li>${escape(longDate(r.date))} · ${escape(r.entity)} · ${escape(cop(r.value))} · ${link || escape(label)}</li>`;
    }).join("");
    const unverified = donor.verified === false
      ? `<p class="camp-note camp-unverified" role="note">Coincidencia de documento sin verificación de nombre.</p>` : "";
    return `<div class="camp-secop">
      ${unverified}
      <p><strong>${escape(numFmt.format(s.count))}</strong> ${s.count === 1 ? "contrato" : "contratos"} en SECOP II por <strong>${escape(cop(s.total))}</strong>.
      Desde la elección (${escape(longDate("2026-03-08"))}): <strong>${escape(numFmt.format(s.sinceElection?.count || 0))}</strong> por <strong>${escape(cop(s.sinceElection?.total || 0))}</strong>.</p>
      ${entities ? `<p class="camp-entities">Principales entidades: ${entities}.</p>` : ""}
      ${recent ? `<details class="camp-recent"><summary>Contratos más recientes (${(s.recent || []).length})</summary><ul>${recent}</ul></details>` : ""}
    </div>`;
  }

  /* ---------- sección de la ficha ---------- */
  const cuentasClarasHtml = () => extLink(CUENTAS_CLARAS, "Consultar en Cuentas Claras (CNE)");

  function emptyHtml(data, person) {
    // Curules del Estatuto de la Oposición (Ley 1909 de 2018, art. 24): la campaña fue la presidencial
    // (segunda fórmula más votada), que no se reporta en el aplicativo de Congreso.
    if (/^oposici[oó]n$/i.test(String(person.region || "").trim())) {
      return `<p class="camp-empty">Ocupa una curul del Estatuto de la Oposición (Ley 1909 de 2018, art. 24), que corresponde a la fórmula que quedó segunda en la elección presidencial. No hizo campaña al Congreso: su financiación se reportó al CNE como campaña presidencial, que este sitio no incluye. ${cuentasClarasHtml()}</p>`;
    }
    const miss = (data.unmatched || []).find((item) => item.id === person.id);
    const why = miss ? ` Motivo: ${escape(miss.reason)}.` : "";
    return `<p class="camp-empty">No se encontró el informe de campaña de esta persona en el portal del CNE que alimenta este sitio (la cobertura es parcial: ${escape(numFmt.format(data.coverage?.withPdf || 0))} de ${escape(numFmt.format(data.coverage?.roster || 0))} congresistas).${why}
      No equivale a que no haya financiación: puede no haberse publicado o no coincidir el nombre. ${cuentasClarasHtml()}</p>`;
  }

  function sectionBody(data, person) {
    const entry = data.people && data.people[person.id];
    if (!entry) return emptyHtml(data, person);
    const t = entry.totals || {};
    const own = Number(t.aportesPropios) || 0;
    const don = Number(t.donaciones) || 0;
    const cre = Number(t.creditos) || 0;
    const fin = Number(t.creditosEntidades) || 0;
    const oth = Number(t.otros) || 0;
    const parts = own + don + cre + fin + oth;
    const total = Number(t.ingresos) || parts;
    const seg = [
      { key: "own", label: "Aportes propios y familiares", value: own },
      { key: "don", label: "Donaciones y contribuciones", value: don },
      { key: "cre", label: "Créditos de particulares", value: cre },
      { key: "fin", label: "Créditos de entidades financieras (anexo 6.3B, no detallado)", value: fin },
      { key: "oth", label: "Otros ingresos (anticipos, actos públicos, transferencias del partido)", value: oth },
    ].filter((s) => s.value > 0 || (s.key !== "oth" && s.key !== "fin"));
    const barLabel = seg.map((s) => `${s.label}: ${cop(s.value)} (${pct(s.value, parts)})`).join("; ");
    const bar = parts > 0
      ? `<div class="camp-bar" role="img" aria-label="${escape(barLabel)}">${seg.filter((s) => s.value > 0).map((s) => `<span class="camp-seg camp-seg--${s.key}" style="flex:${Math.max(s.value, 1)} 1 0"></span>`).join("")}</div>`
      : "";
    const legend = `<ul class="camp-legend">${seg.map((s) => `<li><i class="camp-key camp-key--${s.key}" aria-hidden="true"></i><span>${escape(s.label)}</span><strong>${escape(cop(s.value))}</strong><em>${escape(pct(s.value, parts))}</em></li>`).join("")}</ul>`;

    const donors = Array.isArray(entry.donors) ? entry.donors : [];
    const contractors = donors.filter((d) => d.secop && d.secop.count > 0).sort((a, b) => b.secop.total - a.secop.total);
    const totalContracts = contractors.reduce((acc, d) => acc + d.secop.total, 0);
    const sinceCount = contractors.reduce((acc, d) => acc + (d.secop.sinceElection?.count || 0), 0);
    const sinceTotal = contractors.reduce((acc, d) => acc + (d.secop.sinceElection?.total || 0), 0);

    const highlight = contractors.length
      ? `<div class="camp-highlight" role="region" aria-label="Aportantes que también son contratistas del Estado">
          <h4>Aportantes que también son contratistas del Estado</h4>
          <p class="camp-highlight-sum"><strong>${escape(numFmt.format(contractors.length))}</strong> ${contractors.length === 1 ? "aportante" : "aportantes"} con contratos en SECOP II por <strong>${escape(cop(totalContracts))}</strong>; desde la elección: <strong>${escape(numFmt.format(sinceCount))}</strong> contratos por <strong>${escape(cop(sinceTotal))}</strong>.</p>
          <ul class="camp-contractors">${contractors.map((d) => `<li><p class="camp-contractor-name"><strong>${escape(d.name)}</strong> <span>${escape(showDoc(d))}</span></p><p class="camp-contractor-gave">Aportó ${escape(cop(d.value))} (${escape(d.kind)})</p>${secopDetail(d)}</li>`).join("")}</ul>
          ${cautionHtml()}
        </div>`
      : (data.coverage && data.coverage.secopNote
        ? `<p class="camp-none camp-warn" role="note">Cruce con SECOP II no disponible: ${escape(data.coverage.secopNote)}</p>`
        : `<p class="camp-none">No se halló coincidencia de documento entre los aportantes publicados y proveedores de SECOP II.</p>`);

    const sorted = donors.slice().sort((a, b) => b.value - a.value);
    const rows = sorted.map((d, i) => {
      const extra = i >= INITIAL_DONORS ? ' class="is-extra"' : "";
      const doc = showDoc(d);
      const tags = [d.kind, d.n > 1 ? `${d.n} aportes` : "", d.party ? "organización política" : "", d.secop ? "también contratista" : ""].filter(Boolean).join(" · ");
      return `<tr${extra}><th scope="row">${escape(d.name)}<small>${escape([doc, tags].filter(Boolean).join(" · "))}</small></th><td class="camp-num">${escape(cop(d.value))}</td></tr>`;
    }).join("");
    const collapsed = sorted.length > INITIAL_DONORS;
    const table = sorted.length
      ? `<div class="camp-table-wrap${collapsed ? " is-collapsed" : ""}"><table class="camp-table"><caption>Aportantes ordenados por valor</caption><thead><tr><th scope="col">Aportante</th><th scope="col" class="camp-num">Valor</th></tr></thead><tbody>${rows}</tbody></table></div>
         ${collapsed ? `<button type="button" class="sheet-more" data-expand>Ver los ${escape(numFmt.format(sorted.length))} aportantes</button>` : ""}`
      : `<p class="camp-empty">El informe no registra aportantes particulares.</p>`;
    const omitted = entry.omitted && entry.omitted.count > 0
      ? `<p class="camp-note">Por tamaño se publican los aportantes de mayor valor; otros ${escape(numFmt.format(entry.omitted.count))} aportantes suman ${escape(cop(entry.omitted.value))}.</p>`
      : "";

    return `<div class="camp-summary">
        <p class="camp-total"><span>Ingresos reportados</span><strong>${escape(cop(total))}</strong></p>
        <p class="camp-meta">${escape(entry.party || "")}${entry.circ ? ` · ${escape(entry.circ)}` : ""} · ${escape(numFmt.format(entry.donorCount || donors.length))} aportantes</p>
      </div>
      ${bar}${legend}
      ${highlight}
      <h4 class="camp-sub">Lista de aportantes</h4>
      ${table}${omitted}
      <p class="camp-note">Cifras tal como las reporta la campaña al CNE (formatos 6.1B, 6.2B y 6B). Las cédulas de personas naturales se muestran truncadas. ${cuentasClarasHtml()}</p>
      ${sourcesHtml(data)}`;
  }

  const loadingHtml = `<p class="camp-loading" role="status">Cargando financiación de campaña…</p>`;

  const section = {
    id: "campanas",
    order: 20,
    html() {
      return `<section class="sheet-section camp-section" aria-label="Financiación de campaña 2026">
        <div class="section-head"><h3>Financiación de campaña 2026</h3><p>Informes de ingresos al CNE y cruce con contratos de SECOP II</p></div>
        <div class="camp-body" data-camp-body>${loadingHtml}</div>
      </section>`;
    },
    mount(el, person) {
      const host = (el.querySelector && el.querySelector("[data-camp-body]")) || el;
      const fill = () => {
        if (!el.isConnected) return Promise.resolve();
        return loadData().then((data) => {
          if (!el.isConnected) return;
          host.innerHTML = sectionBody(data, person || {});
        }).catch(() => {
          if (!el.isConnected) return;
          host.innerHTML = `<p class="camp-empty">No se pudieron cargar los datos de financiación de campaña. ${cuentasClarasHtml()}</p>`;
        });
      };
      if (typeof IntersectionObserver !== "function") return fill();
      // El JSON (~1 MB) se pide solo cuando la sección se acerca a la pantalla. La ficha es un <dialog>
      // con scroll interno (.sheet-body), así que ese contenedor es la raíz del observador.
      const root = (host.closest && host.closest(".sheet-body")) || null;
      return new Promise((resolve) => {
        const observer = new IntersectionObserver((entries) => {
          if (!entries.some((entry) => entry.isIntersecting)) return;
          observer.disconnect();
          fill().then(resolve, resolve);
        }, { root, rootMargin: "200px" });
        observer.observe(host);
      });
    },
  };
  window.CURUL_FICHA_SECCIONES = window.CURUL_FICHA_SECCIONES || [];
  if (!window.CURUL_FICHA_SECCIONES.some((item) => item && item.id === section.id)) window.CURUL_FICHA_SECCIONES.push(section);

  /* ---------- vista global ---------- */
  function buildRows(data) {
    const rows = [];
    Object.entries(data.people || {}).forEach(([id, entry]) => {
      (entry.donors || []).forEach((d) => {
        if (!d.secop || !(d.secop.count > 0)) return;
        rows.push({
          id, person: entry.name || id, chamber: entry.chamber || "", party: entry.rosterParty || entry.party || "",
          donor: d.name, doc: showDoc(d), given: Number(d.value) || 0, kind: d.kind,
          count: d.secop.count, total: d.secop.total, sinceCount: d.secop.sinceElection?.count || 0,
          sinceTotal: d.secop.sinceElection?.total || 0, entities: (d.secop.entities || []).map((e) => e.name).join(" "),
          entityNames: (d.secop.entities || []).slice(0, 2).map((e) => e.name),
          search: normalize(`${entry.name || ""} ${d.name} ${(d.secop.entities || []).map((e) => e.name).join(" ")}`),
        });
      });
    });
    return rows;
  }

  const SORTS = {
    total: { label: "Valor total de contratos", key: (r) => r.total },
    since: { label: "Contratos firmados desde la elección", key: (r) => r.sinceTotal },
    given: { label: "Valor aportado a la campaña", key: (r) => r.given },
  };
  const CHAMBERS = { "": "Ambas cámaras", senado: "Senado", camara: "Cámara" };

  /* Devuelve Promise<boolean>: true si se pintaron datos, false si falló la carga (permite reintentar). */
  function renderView(container) {
    if (!container) return Promise.resolve(false);
    container.innerHTML = `<div class="camp-view"><header class="camp-head"><h1>Financiación de campañas y <span>contratos del Estado</span></h1>
      <p>Aportantes a las campañas de 2026 que además figuran como proveedores en SECOP II.</p></header>${loadingHtml}</div>`;
    return loadData().then((data) => {
      paintView(container, data);
      return true;
    }).catch(() => {
      container.innerHTML = `<div class="camp-view"><p class="camp-empty" role="alert">No se pudieron cargar los datos de financiación de campañas. ${cuentasClarasHtml()}</p>
        <p><button type="button" class="sheet-more" data-camp-retry>Reintentar</button></p></div>`;
      const retry = container.querySelector("[data-camp-retry]");
      if (retry) retry.addEventListener("click", () => { renderView(container); }, { once: true });
      return false;
    });
  }

  function paintView(container, data) {
    const rows = buildRows(data);
    const cov = data.coverage || {};
    // Agrupa variantes del mismo partido ("Partido Conservador" / "Partido Conservador Colombiano")
    // con las mismas familias que usa el resto del sitio (partidos.js).
    const fam = (party) => (window.CURUL_PARTIDOS ? window.CURUL_PARTIDOS.family(party) : { id: party, label: party });
    rows.forEach((r) => { r.partyFamily = r.party ? fam(r.party).id : ""; });
    const parties = [...new Map(rows.filter((r) => r.party).map((r) => { const f = fam(r.party); return [f.id, f]; })).values()]
      .sort((a, b) => (window.CURUL_PARTIDOS ? window.CURUL_PARTIDOS.order(a.label) - window.CURUL_PARTIDOS.order(b.label) : 0) || String(a.label).localeCompare(String(b.label), "es"));
    const peopleWith = new Set(rows.map((r) => r.id)).size;
    const unmatched = Array.isArray(data.unmatched) ? data.unmatched : [];
    const state = { chamber: "", party: "", query: "", sort: "total", shown: PAGE };

    container.innerHTML = `<div class="camp-view">
      <header class="camp-head">
        <h1>Financiación de campañas y <span>contratos del Estado</span></h1>
        <p>Aportantes a las campañas al Congreso de 2026 que además figuran como proveedores en SECOP II. Datos del CNE (generados el ${escape(longDate(data.generatedAt))}).</p>
      </header>
      <ul class="camp-stats" aria-label="Cobertura de los datos">
        <li><strong>${escape(numFmt.format(cov.withPdf || 0))}</strong><span>campañas con informe leído (de ${escape(numFmt.format(cov.roster || 0))} congresistas)</span></li>
        <li><strong>${escape(numFmt.format(rows.length))}</strong><span>aportantes con contratos en SECOP II</span></li>
        <li><strong>${escape(numFmt.format(peopleWith))}</strong><span>congresistas con al menos uno</span></li>
      </ul>
      ${cov.secopNote ? `<p class="camp-caution camp-warn" role="alert"><strong>Cruce con SECOP II no disponible:</strong> ${escape(cov.secopNote)} El listado no muestra contratistas porque el cruce no se ejecutó, no porque no existan.</p>` : ""}
      ${cautionHtml()}
      <form class="camp-filters" role="search" aria-label="Filtros del ranking">
        <label>Cámara<select data-f="chamber">${Object.entries(CHAMBERS).map(([v, l]) => `<option value="${escape(v)}">${escape(l)}</option>`).join("")}</select></label>
        <label>Partido<select data-f="party"><option value="">Todos los partidos</option>${parties.map((p) => `<option value="${escape(p.id)}">${escape(p.label)}</option>`).join("")}</select></label>
        <label class="camp-search">Buscar<input type="search" data-f="query" placeholder="Congresista, aportante o entidad" autocomplete="off" /></label>
        <label>Ordenar por<select data-f="sort">${Object.entries(SORTS).map(([v, s]) => `<option value="${escape(v)}">${escape(s.label)}</option>`).join("")}</select></label>
      </form>
      <p class="camp-count" role="status" aria-live="polite" data-count></p>
      <div class="camp-results" data-results></div>
      <details class="camp-unmatched"><summary>Cobertura y personas sin informe (${escape(numFmt.format(unmatched.length))})</summary>
        <p>El portal del CNE no entrega todas las listas; estas personas del listado del Congreso no se pudieron emparejar con un informe o su PDF no estaba disponible. No significa que no tengan financiación. ${cuentasClarasHtml()}</p>
        <ul class="camp-unmatched-list">${unmatched.map((u) => `<li>${escape(u.name)} <span>(${escape(u.chamber === "senado" ? "Senado" : "Cámara")}, ${escape(u.party || "")}) — ${escape(u.reason)}</span></li>`).join("")}</ul>
      </details>
      ${sourcesHtml(data)}
    </div>`;

    const results = container.querySelector("[data-results]");
    const count = container.querySelector("[data-count]");

    function filtered() {
      const q = normalize(state.query);
      const sort = SORTS[state.sort] || SORTS.total;
      return rows
        .filter((r) => (!state.chamber || r.chamber === state.chamber) && (!state.party || r.partyFamily === state.party) && (!q || r.search.includes(q)))
        .sort((a, b) => sort.key(b) - sort.key(a) || a.donor.localeCompare(b.donor, "es"));
    }

    function paint() {
      const list = filtered();
      const slice = list.slice(0, state.shown);
      count.textContent = `${numFmt.format(list.length)} ${list.length === 1 ? "coincidencia" : "coincidencias"}.`;
      if (!list.length) {
        results.innerHTML = `<p class="camp-empty">Ninguna coincidencia con los filtros actuales.</p>`;
        return;
      }
      const body = slice.map((r) => `<tr>
        <th scope="row"><span class="camp-donor">${escape(r.donor)}</span><small>${escape(r.doc)}</small>
          <small>Campaña de <button type="button" class="camp-person" data-open="${escape(r.id)}" data-name="${escape(r.person)}">${escape(r.person)}</button>${r.party ? ` · ${escape(r.party)}` : ""}</small></th>
        <td class="camp-num">${escape(cop(r.given))}<small>${escape(r.kind || "")}</small></td>
        <td class="camp-num"><strong>${escape(cop(r.total))}</strong><small>${escape(numFmt.format(r.count))} ${r.count === 1 ? "contrato" : "contratos"}</small>
          <small>Desde la elección: ${escape(cop(r.sinceTotal))} (${escape(numFmt.format(r.sinceCount))})</small>
          ${r.entityNames.length ? `<small>${escape(r.entityNames.join("; "))}</small>` : ""}</td></tr>`).join("");
      results.innerHTML = `<div class="camp-table-wrap"><table class="camp-table camp-table--rank">
        <caption>Aportantes-contratistas ordenados por ${escape((SORTS[state.sort] || SORTS.total).label.toLowerCase())}</caption>
        <thead><tr><th scope="col">Aportante y campaña</th><th scope="col" class="camp-num">Aportó</th><th scope="col" class="camp-num">Contratos SECOP II</th></tr></thead>
        <tbody>${body}</tbody></table></div>
        ${list.length > slice.length ? `<button type="button" class="sheet-more camp-more" data-more>Mostrar más (${escape(numFmt.format(list.length - slice.length))} restantes)</button>` : ""}`;
    }

    // Evita duplicar listeners si renderView se llama de nuevo sobre el mismo contenedor.
    if (container._campHandlers) {
      container.removeEventListener("input", container._campHandlers.input);
      container.removeEventListener("click", container._campHandlers.click);
    }
    const onInput = (event) => {
      const f = event.target.closest && event.target.closest("[data-f]");
      if (!f) return;
      state[f.dataset.f] = f.value;
      state.shown = PAGE;
      paint();
    };
    const onClick = (event) => {
      const open = event.target.closest && event.target.closest("[data-open]");
      if (open) {
        if (!openPersonById(open.dataset.open, open.dataset.name)) count.textContent = "No se pudo abrir la ficha de esta persona.";
        return;
      }
      if (event.target.closest && event.target.closest("[data-more]")) {
        state.shown += PAGE;
        paint();
      }
    };
    container._campHandlers = { input: onInput, click: onClick };
    container.addEventListener("input", onInput);
    container.addEventListener("click", onClick);
    paint();
  }

  window.CURUL_CAMPANAS = { renderView, loadData, sectionBody };
})();

/* Filtros del ranking: impide el envío del formulario (sustituye al manejador en línea de submit). */
document.addEventListener("submit", (e) => {
  if (e.target instanceof HTMLFormElement && e.target.matches("form.camp-filters")) e.preventDefault();
});
