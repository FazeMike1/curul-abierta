/* Sección de ficha "De dónde salen sus votos" (elecciones de Congreso, 8-mar-2026).
   Se registra en window.CURUL_FICHA_SECCIONES (ver ficha.js). Los JSON de votos se
   piden solo en mount(), es decir, cuando el usuario abre la ficha de una persona.
   Botón "Ver en el mapa": cierra la ficha, navega a #mapa y llama a
   window.CURUL_MAPA_VOTOS.select(id). Si mapa.js aún no cargó, deja el id en
   window.CURUL_MAPA_VOTOS_PENDING y el mapa lo toma al iniciar. */
(() => {
  "use strict";
  const fallbackEscape = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const helpers = () => (window.CURUL_FICHA && window.CURUL_FICHA.helpers) || { escape: fallbackEscape, link: () => "", longDate: (v) => String(v || "") };
  const nf = new Intl.NumberFormat("es-CO");
  const pf = (v) => `${(Math.round(v * 10) / 10).toLocaleString("es-CO")} %`;
  const BASE = "votos/";
  let indexPromise = null;
  const getJson = (path) => fetch(path).then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json(); });
  const loadIndex = () => (indexPromise = indexPromise || getJson(BASE + "indice.json").catch((e) => { indexPromise = null; throw e; }));

  const head = (sub) => `<div class="section-head"><h3>De dónde salen sus votos</h3><p>${sub}</p></div>`;
  const wrap = (inner) => `<section class="sheet-section votos-ficha">${inner}</section>`;

  function render(person, entry, detail, index, names) {
    const h = helpers(), esc = h.escape;
    const nacional = detail.total - (detail.exterior || 0);
    // El índice trae 5; el detalle por persona trae todos: se calculan los 10 mayores.
    const all = Object.entries(detail.municipios).sort((a, b) => b[1][0] - a[1][0]).slice(0, 10);
    const max = all.length ? all[0][1][0] : 1;
    const list = all.map(([code, [votes, share]]) => {
      const label = names[code] || `Municipio ${code}`;
      return `<li><span class="vf-name">${esc(label)}</span><span class="vf-bar" aria-hidden="true"><i style="width:${Math.max(2, Math.round(votes / max * 100))}%"></i></span><span class="vf-num"><strong>${nf.format(votes)}</strong> votos<small>${pf(share)} del municipio</small></span></li>`;
    }).join("");
    const dep = entry.topDepartment;
    const source = index.source || {};
    const fecha = index.retrievedAt ? h.longDate(index.retrievedAt) : "";
    return wrap(`${head(`${esc(nf.format(entry.total))} votos`)}
      <div class="vf-kpis">
        <div><span>Votos obtenidos</span><strong>${nf.format(entry.total)}</strong>${entry.share != null ? `<small>${pf(entry.share)} de los votos válidos de su circunscripción</small>` : ""}</div>
        ${dep ? `<div><span>En su principal departamento</span><strong>${pf(dep.pct)}</strong><small>${esc(dep.nombre)} · ${nf.format(dep.votos)} votos</small></div>` : ""}
        <div><span>En sus 5 principales municipios</span><strong>${pf(entry.top5Pct)}</strong><small>de sus votos en el territorio nacional</small></div>
      </div>
      ${detail.exterior ? `<p class="vf-note">Incluye ${nf.format(detail.exterior)} votos en consulados (exterior), que no aparecen en el mapa. Porcentajes de concentración sobre ${nf.format(nacional)} votos en territorio nacional.</p>` : ""}
      <h4 class="vf-sub">Los 10 municipios con más votos</h4>
      <ol class="vf-list">${list}</ol>
      <p><button type="button" class="vf-map" data-vf-map="${esc(person.id)}">Ver en el mapa</button></p>
      <p class="vf-note">Fuente: ${esc(source.label || "Escrutinio de la Registraduría")}. ${source.url ? h.link(source.url, "Conjunto de datos") : ""}${fecha ? ` Descargado el ${esc(fecha)}.` : ""} Los porcentajes del municipio son sobre los votos válidos de esa corporación allí.</p>`);
  }

  async function mount(el, person) {
    const h = helpers(), esc = h.escape;
    const target = () => el.querySelector(".votos-ficha") || el;
    try {
      const index = await loadIndex();
      if (!el.isConnected) return;
      const entry = index.people && index.people[person.id];
      if (!entry) {
        const missing = (index.unmatched || []).find((item) => item.id === person.id);
        const reason = missing && missing.motivo ? String(missing.motivo).replace(/\.$/, "") : "";
        el.innerHTML = wrap(`${head("Elecciones de Congreso, 8 de marzo de 2026")}<p class="vf-note">No hay detalle de votos por municipio para esta persona en la fuente utilizada.${reason ? ` Motivo: ${esc(reason)}.` : ""}</p>`);
        return;
      }
      if (entry.closedList) {
        el.innerHTML = wrap(`${head("Elecciones de Congreso, 8 de marzo de 2026")}<p class="vf-note">Esta persona fue elegida en una lista cerrada: el voto se deposita por el partido y la fuente no registra votos preferentes por candidato, así que no hay desglose por municipio.</p>`);
        return;
      }
      const [detail, names] = await Promise.all([getJson(entry.file), getJson(BASE + "nombres.json").catch(() => ({}))]);
      if (!el.isConnected) return;
      el.innerHTML = render(person, entry, detail, index, names);
      const button = el.querySelector("[data-vf-map]");
      if (button) button.addEventListener("click", () => {
        if (window.CURUL_FICHA && typeof window.CURUL_FICHA.close === "function") window.CURUL_FICHA.close();
        window.CURUL_MAPA_VOTOS_PENDING = person.id;
        if (window.CURUL_MAPA_VOTOS && typeof window.CURUL_MAPA_VOTOS.select === "function") window.CURUL_MAPA_VOTOS.select(person.id);
        if (location.hash !== "#mapa") location.hash = "mapa";
      });
    } catch (error) {
      if (!el.isConnected) return;
      target().innerHTML = `${head("No se pudo cargar")}<p class="vf-note" role="status">No fue posible consultar los votos por municipio en este momento.</p>`;
      console.warn("votos-territorio:", error);
    }
  }

  window.CURUL_FICHA_SECCIONES = window.CURUL_FICHA_SECCIONES || [];
  window.CURUL_FICHA_SECCIONES.push({
    id: "votos-territorio",
    order: 30,
    html: () => wrap(`${head("Elecciones de Congreso, 8 de marzo de 2026")}<p class="vf-note" role="status">Cargando votos por municipio…</p>`),
    mount,
  });

  // Estilos propios (para no tocar ficha.css); usan los tokens del sitio.
  if (!document.getElementById("votos-ficha-css")) {
    const style = document.createElement("style");
    style.id = "votos-ficha-css";
    style.textContent = `
.votos-ficha .vf-kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin-bottom:12px}
.votos-ficha .vf-kpis>div{background:var(--surface-2,var(--bg));border:1px solid var(--line);border-radius:10px;padding:12px}
.votos-ficha .vf-kpis span{display:block;font-size:12px;color:var(--ink-3)}
.votos-ficha .vf-kpis strong{display:block;font-size:22px;color:var(--ink);margin:4px 0;letter-spacing:-.02em}
.votos-ficha small{display:block;color:var(--ink-3);font-size:12px;line-height:1.35}
.votos-ficha .vf-sub{margin:16px 0 8px;font-size:14px;color:var(--ink)}
.votos-ficha .vf-list{list-style:none;margin:0;padding:0;display:grid;gap:8px}
.votos-ficha .vf-list li{display:grid;grid-template-columns:minmax(90px,1.1fr) minmax(60px,1.4fr) minmax(110px,1fr);gap:10px;align-items:center;font-size:13px}
.votos-ficha .vf-name{color:var(--ink);font-weight:600;overflow-wrap:anywhere}
.votos-ficha .vf-bar{height:10px;background:var(--line);border-radius:5px;overflow:hidden}
.votos-ficha .vf-bar i{display:block;height:100%;background:var(--accent);border-radius:5px}
.votos-ficha .vf-num{text-align:right;color:var(--ink-2)}
.votos-ficha .vf-note{font-size:12px;color:var(--ink-3);line-height:1.5}
.votos-ficha .vf-note a{color:var(--accent)}
.votos-ficha .vf-map{border:0;background:var(--accent);color:#fff;font-weight:700;padding:11px 18px;border-radius:8px;cursor:pointer}
.votos-ficha .vf-map:focus-visible{outline:3px solid var(--ink);outline-offset:2px}
@media(max-width:520px){.votos-ficha .vf-list li{grid-template-columns:1fr auto}.votos-ficha .vf-bar{grid-column:1/-1;order:3}}`;
    document.head.appendChild(style);
  }
})();
