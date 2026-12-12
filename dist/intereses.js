/* Curul Abierta - sección de ficha "Intereses declarados y votos por sector".
   Requiere sectores.js (antes) y ficha.js. Se registra en CURUL_FICHA_SECCIONES (order 25).
   - html(person): votos por sector, calculados con los votos que la persona ya tiene.
   - mount(el, person): carga (una vez, con promesa cacheada) intereses-data.json y, si
     existe, proyectos-data.json para dar contexto temático a títulos que solo traen el
     número del proyecto; luego completa declaraciones y coincidencias de sector.
   La coincidencia de sector NO prueba un conflicto de interés. */
(function () {
  "use strict";

  const SECTORES = window.CURUL_SECTORES;
  if (!SECTORES) { console.warn("intereses.js: falta sectores.js"); return; }
  const FUNCION_PUBLICA = "https://www.funcionpublica.gov.co/fdci/consultaCiudadana";
  const TIPOS = {
    "conflictos": "Declaración de conflictos de interés",
    "bienes-renta": "Declaración de bienes y renta",
    "registro-intereses": "Registro de intereses"
  };
  const VISIBLES = 8;

  /* Utilidades de ficha.js (se resuelven al usar, por si ficha.js carga después). */
  const H = () => (window.CURUL_FICHA && window.CURUL_FICHA.helpers) || {};
  const esc = (v) => (H().escape || ((x) => String(x ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c])))(v);
  const norm = (v) => (H().normalize || SECTORES.normalize)(v);
  const safeUrl = (v) => (H().safeUrl ? H().safeUrl(v) : null);
  const fecha = (v) => (H().longDate ? H().longDate(v) : String(v || ""));
  const enlace = (url, texto) => { const href = safeUrl(url); return href ? `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer">${esc(texto)} ↗</a>` : ""; };
  const etiqueta = (id) => SECTORES.labelOf(id);
  const idsValidos = new Set(SECTORES.list.map((s) => s.id));
  const plural = (n, uno, varios) => `${n.toLocaleString("es-CO")} ${n === 1 ? uno : varios}`;

  /* ---------- carga perezosa y cacheada ---------- */
  let promesaDatos = null;
  let promesaContexto = null;
  function cargarDatos() {
    if (!promesaDatos) {
      promesaDatos = fetch("intereses-data.json", { cache: "no-cache" })
        .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
        .catch((error) => { console.warn("intereses-data.json:", error); promesaDatos = null; return null; });
    }
    return promesaDatos;
  }
  /* Mapa "280/2026/senado" -> título oficial. Fuentes: proyectos-data.json (proyectos
     documentados) y proyectos-titulos.json (scripts/proyectos_titulos.py, catálogos
     oficiales). Ambas son opcionales: si faltan o fallan, solo se pierde contexto. */
  function cargarContexto() {
    if (!promesaContexto) {
      const leer = (url) => fetch(url).then((r) => (r.ok ? r.json() : null)).catch(() => null);
      promesaContexto = Promise.all([leer("proyectos-data.json"), leer("proyectos-titulos.json")]).then(([d, t]) => {
        const mapa = new Map();
        const numero = (n, camara, titulo) => {
          const m = /^0*(\d+)\/(\d{4})$/.exec(String(n || ""));
          if (m && titulo) mapa.set(`${m[1]}/${m[2]}/${camara}`, String(titulo));
        };
        ((d && d.projects) || []).forEach((p) => { numero(p.senateNumber, "senado", p.title); numero(p.houseNumber, "camara", p.title); });
        const items = (t && t.items && typeof t.items === "object") ? t.items : {};
        Object.keys(items).forEach((k) => {
          const m = /^0*(\d+)\/(\d{4})\/(senado|camara)$/.exec(k);
          if (m && items[k] && typeof items[k].title === "string") mapa.set(`${m[1]}/${m[2]}/${m[3]}`, items[k].title);
        });
        return mapa;
      }).catch(() => new Map());
    }
    return promesaContexto;
  }
  /* Busca en el título del voto números como "290 de 2026 Senado" y devuelve los títulos de proyecto hallados. */
  function contextoDe(voto, mapa) {
    if (!mapa || !mapa.size) return "";
    const texto = norm(voto.title);
    const re = /(\d+) de (\d{4}) (senado|camara)/g;
    const hallados = new Set();
    let m;
    while ((m = re.exec(texto))) {
      const titulo = mapa.get(`${Number(m[1])}/${m[2]}/${m[3]}`);
      if (titulo) hallados.add(titulo);
    }
    return [...hallados].join(" ");
  }

  /* ---------- cálculo ---------- */
  const tipoVoto = (choice) => { const c = norm(choice); return c === "si" ? "si" : c === "no" ? "no" : "otro"; };

  function clasificarVotos(person, mapa) {
    const votos = Array.isArray(person && person.votes) ? person.votes : [];
    return votos.map((voto) => ({ voto, kind: tipoVoto(voto && voto.choice), sectores: SECTORES.classify(voto && voto.title, contextoDe(voto || {}, mapa)) }));
  }

  function resumen(clasificados) {
    const por = new Map();
    let sinSector = 0;
    clasificados.forEach((c) => {
      if (!c.sectores.length) { sinSector += 1; return; }
      c.sectores.forEach((id) => {
        const fila = por.get(id) || { id, total: 0, si: 0, no: 0, otro: 0 };
        fila.total += 1; fila[c.kind] += 1;
        por.set(id, fila);
      });
    });
    return { filas: [...por.values()].sort((a, b) => b.total - a.total || etiqueta(a.id).localeCompare(etiqueta(b.id), "es")), sinSector };
  }

  /* Declaraciones válidas de la persona (defensivo ante un JSON mal editado). */
  function declaracionesDe(datos, person) {
    const entrada = datos && datos.people && Object.prototype.hasOwnProperty.call(datos.people, person.id) ? datos.people[person.id] : null;
    const lista = entrada && Array.isArray(entrada.declarations) ? entrada.declarations : [];
    const govUrl = (v) => { const href = safeUrl(v); if (!href) return null; try { return new URL(href).hostname.toLowerCase().endsWith(".gov.co") ? href : null; } catch { return null; } };
    return lista.filter((d) => d && TIPOS[d.type] && govUrl(d.url)).map((d) => ({
      type: d.type, url: govUrl(d.url), publishedAt: d.publishedAt || "", checkedAt: d.checkedAt || "",
      sectors: (Array.isArray(d.sectors) ? d.sectors : []).filter((s) => idsValidos.has(s)), note: String(d.note || "")
    }));
  }

  /* ---------- marcado ---------- */
  const enlaceOficial = () => `<p class="int-oficial">${enlace(FUNCION_PUBLICA, "Consulta oficial de declaraciones (Ley 2013)")}
      <span>La búsqueda se hace por nombre en el sitio de Función Pública.</span></p>`;

  function declaracionesHtml(estado, decls) {
    if (estado === "cargando") {
      return `<div class="int-block"><h4>Declaraciones</h4><p class="int-nota" role="status">Consultando el registro curado…</p>${enlaceOficial()}</div>`;
    }
    if (estado === "error") {
      return `<div class="int-block"><h4>Declaraciones</h4><p class="int-nota">No se pudo cargar el registro curado de Curul Abierta.</p>${enlaceOficial()}</div>`;
    }
    if (!decls.length) {
      return `<div class="int-block"><h4>Declaraciones</h4><p class="int-nota">Sin declaración registrada todavía en Curul Abierta.</p>${enlaceOficial()}</div>`;
    }
    const items = decls.map((d) => {
      const sectores = d.sectors.length ? d.sectors.map((s) => `<span class="int-chip">${esc(etiqueta(s))}</span>`).join("") : `<span class="int-nota">Sin sector indicado</span>`;
      const fechas = [d.publishedAt ? `Publicada: ${esc(fecha(d.publishedAt))}` : "", d.checkedAt ? `Verificada: ${esc(fecha(d.checkedAt))}` : ""].filter(Boolean).join(" · ");
      return `<li class="int-decl"><strong>${esc(TIPOS[d.type])}</strong>
        <div class="int-chips" aria-label="Sectores declarados">${sectores}</div>
        ${fechas ? `<p class="int-nota">${fechas}</p>` : ""}
        ${d.note ? `<p class="int-nota">${esc(d.note)}</p>` : ""}
        <p>${enlace(d.url, "Ver declaración oficial")}</p></li>`;
    }).join("");
    return `<div class="int-block"><h4>Declaraciones</h4><ul class="int-lista">${items}</ul>${enlaceOficial()}</div>`;
  }

  function barrasHtml(clasificados, res) {
    if (!clasificados.length) {
      return `<div class="int-block"><h4>Sus votos por sector</h4><p class="int-nota">Esta persona no tiene votos registrados en Curul Abierta, así que no hay sectores que mostrar.</p></div>`;
    }
    const max = Math.max(1, ...res.filas.map((f) => f.total));
    const filas = res.filas.map((f) => {
      const ancho = (n) => `${(100 * n / max).toFixed(2)}%`;
      const partes = [`${f.si} sí`, `${f.no} no`].concat(f.otro ? [`${f.otro} otro`] : []).join(", ");
      return `<li class="int-fila">
        <span class="int-sector">${esc(etiqueta(f.id))}</span>
        <span class="int-barra" aria-hidden="true"><i class="int-si" style="width:${ancho(f.si)}"></i><i class="int-no" style="width:${ancho(f.no)}"></i><i class="int-otro" style="width:${ancho(f.otro)}"></i></span>
        <span class="int-cuenta"><strong>${f.total.toLocaleString("es-CO")}</strong> <span>(${esc(partes)})</span></span></li>`;
    }).join("");
    const clasif = clasificados.length - res.sinSector;
    return `<div class="int-block"><h4>Sus votos por sector</h4>
      ${res.filas.length ? `<ul class="int-barras">${filas}</ul>
      <p class="int-leyenda"><span class="int-clave int-si"></span>Sí <span class="int-clave int-no"></span>No (rayado)</p>` : `<p class="int-nota">Ningún voto de esta persona pudo asignarse a un sector.</p>`}
      <p class="int-nota">${esc(plural(clasif, "voto con sector identificado", "votos con sector identificado"))} de ${clasificados.length.toLocaleString("es-CO")}. Muchas votaciones solo registran el número del proyecto, sin tema; esas no se clasifican. Un voto puede pertenecer a varios sectores.</p></div>`;
  }

  function coincidenciasHtml(clasificados, decls) {
    const declarados = new Set(decls.flatMap((d) => d.sectors));
    if (!declarados.size) return "";
    const aviso = `<p class="int-cautela">La coincidencia de sector no prueba un conflicto de interés; consulte la declaración y si hubo impedimento registrado.</p>`;
    const coinc = clasificados.filter((c) => c.sectores.some((s) => declarados.has(s)))
      .sort((a, b) => String(b.voto.date || "").localeCompare(String(a.voto.date || "")));
    const cabecera = `<div class="int-block"><h4>Votos en sectores declarados (${[...declarados].map((s) => esc(etiqueta(s))).join(", ")})</h4>`;
    if (!coinc.length) return `${cabecera}<p class="int-nota">Ningún voto registrado coincide con los sectores declarados.</p>${aviso}</div>`;
    const items = coinc.map((c, i) => {
      const comunes = c.sectores.filter((s) => declarados.has(s)).map((s) => esc(etiqueta(s))).join(", ");
      const forma = c.kind === "si" ? "Sí" : c.kind === "no" ? "No" : "Otro";
      return `<li class="int-voto${i >= VISIBLES ? " is-extra" : ""}">
        <span class="int-eleccion int-eleccion-${c.kind}">${esc(forma)}</span>
        <div><strong>${esc(c.voto.title || "Votación")}</strong>
        <p class="int-nota">${c.voto.date ? esc(fecha(c.voto.date)) + " · " : ""}Sector: ${comunes} · ${enlace(c.voto.source, "Fuente del voto") || "Sin enlace de fuente"}</p>
        <p class="int-etiqueta">Votó en un tema del sector que declaró</p></div></li>`;
    }).join("");
    return `${cabecera}<ul class="int-lista int-votos${coinc.length > VISIBLES ? " is-collapsed" : ""}">${items}</ul>
      ${coinc.length > VISIBLES ? `<button type="button" class="sheet-more" data-expand>Ver los ${coinc.length} votos</button>` : ""}${aviso}</div>`;
  }

  function seccionHtml(person, estado, datos, mapa) {
    const clasificados = clasificarVotos(person, mapa);
    const res = resumen(clasificados);
    const decls = estado === "listo" ? declaracionesDe(datos, person) : [];
    return `<section class="sheet-section int-section" aria-labelledby="int-titulo">
      <div class="section-head"><h3 id="int-titulo">Intereses declarados y votos por sector</h3><p>Declaraciones de la Ley 2013 de 2019 y temas de sus votaciones</p></div>
      ${declaracionesHtml(estado, decls)}${barrasHtml(clasificados, res)}${estado === "listo" ? coincidenciasHtml(clasificados, decls) : ""}
    </section>`;
  }

  window.CURUL_FICHA_SECCIONES = window.CURUL_FICHA_SECCIONES || [];
  window.CURUL_FICHA_SECCIONES.push({
    id: "intereses",
    order: 25,
    html(person) { return seccionHtml(person, "cargando", null, null); },
    async mount(el, person) {
      const [datos, mapa] = await Promise.all([cargarDatos(), cargarContexto()]);
      if (!el.isConnected) return;
      el.innerHTML = seccionHtml(person, datos ? "listo" : "error", datos, mapa);
    }
  });
  window.CURUL_INTERESES = { seccionHtml, declaracionesDe, clasificarVotos, resumen };
})();
