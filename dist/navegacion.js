(() => {
  const sections = Array.from(document.querySelectorAll("main > section"));
  const topics = [
    { id: "inicio-panel", hash: "inicio", title: "Inicio", keywords: "portada principal" },
    { id: "congreso", hash: "congreso", title: "Congreso", keywords: "congresistas senado cámara curules hemiciclo representantes" },
    { id: "comparar", hash: "comparar", title: "Comparar congresistas", keywords: "comparador comparar representantes senadores asistencia votos proyectos" },
    { id: "asistencia", hash: "asistencia", title: "Asistencia", keywords: "plenarias sesiones congresistas" },
    { id: "decisiones", hash: "decisiones", title: "Decisiones", keywords: "votaciones votos control político" },
    { id: "proyectos-vista", hash: "proyectos-legislativos", title: "Proyectos de ley", keywords: "leyes trámite debates autoría legislativo" },
    { id: "costos", hash: "costos", title: "Costos", keywords: "presupuesto gasto gastos nómina rubros" },
    { id: "contratos", hash: "contratos", title: "Contratos", keywords: "secop contratación proveedores compras alertas adiciones prórrogas concentración" },
    { id: "contratos", hash: "alertas-contratacion", title: "Alertas de contratación", keywords: "concentración proveedores adiciones prórrogas secop" },
    { id: "campanas", hash: "campanas", title: "Financiación de campañas", keywords: "campañas cuentas claras cne aportantes donantes financiación contratistas secop elecciones 2026" },
    { id: "gobierno", hash: "gobierno", title: "Inversión y planes", keywords: "gobierno presupuesto nacional inversiones sectores plan desarrollo" },
    { id: "obras-vista", hash: "obras-transporte", title: "Obras de transporte", keywords: "carreteras vías infraestructura avance atraso costos contratos" },
    { id: "mapa", hash: "mapa", title: "Mapa territorial", keywords: "departamentos municipios territorio regiones geografía obras inversión proyectos votos electorales registraduría" },
    { id: "historial", hash: "historial", title: "Historial de cambios", keywords: "historial cambios versiones presupuesto contrato obra antes después" },
    { id: "seguimiento", hash: "seguimiento", title: "Seguimiento", keywords: "compromisos obligaciones casos" },
    { id: "metodologia", hash: "metodologia", title: "Metodología y correcciones", keywords: "metodología datos personales correcciones réplica contacto privacidad cruces coincidencia" },
    { id: "fuentes", hash: "fuentes", title: "Fuentes", keywords: "datos oficiales transparencia actualización" },
    { id: "acerca", hash: "acerca", title: "Sobre Curul Abierta", keywords: "proyecto información" },
  ];
  window.CURUL_ROUTES = topics;

  function findTopic(hash) {
    const name = hash.replace(/^#/, "");
    if (!name || name === "inicio" || name === "inicio-panel") {
      const person = new URLSearchParams(location.search).get("persona");
      return topics.find((topic) => topic.id === (!name && person ? "congreso" : "inicio-panel"));
    }
    if (name.startsWith("proyecto-") || name === "proyectos-legislativos") {
      return topics.find((topic) => topic.id === "proyectos-vista");
    }
    if (name.startsWith("obra-") || name === "obras-transporte") {
      return topics.find((topic) => topic.id === "obras-vista");
    }
    const direct = topics.find((topic) => topic.hash === name || topic.id === name);
    if (direct) return direct;
    const target = document.getElementById(name);
    const section = target?.closest("main > section");
    return topics.find((topic) => topic.id === section?.id) || topics[0];
  }

  const renderedViews = new Set();
  function showView(scroll) {
    if (location.hash === "#contenido" && document.body.dataset.view) return;
    const topic = findTopic(location.hash === "#contenido" ? "#inicio" : location.hash);
    sections.forEach((section) => {
      section.hidden = section.id !== topic.id;
    });
    document.querySelectorAll("#navigation a").forEach((link) => {
      if (link.hash === `#${topic.hash}`) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    });
    document.querySelectorAll("#navigation .nav-group").forEach((group) => {
      group.classList.toggle("is-current", Boolean(group.querySelector('a[aria-current="page"]')));
    });
    document.body.dataset.view = topic.id;
    document.title = `${topic.title} | Curul Abierta`;
    window.dispatchEvent(new CustomEvent("curul:navigation", { detail: { view: topic.id, hash: location.hash } }));
    if (topic.id === "campanas" && !renderedViews.has("campanas") && window.CURUL_CAMPANAS?.renderView) {
      renderedViews.add("campanas");
      Promise.resolve(window.CURUL_CAMPANAS.renderView(document.getElementById("campanas-panel")))
        .then((ok) => { if (!ok) renderedViews.delete("campanas"); })
        .catch(() => renderedViews.delete("campanas"));
    }
    if (scroll) {
      requestAnimationFrame(() => {
        const name = location.hash.slice(1);
        const destination = document.getElementById(name);
        const isSection = !destination || destination.id === topic.id || name === "inicio";
        if (isSection) window.scrollTo({ top: 0, behavior: "instant" });
        else destination.scrollIntoView({ behavior: "instant", block: "start" });
      });
    }
  }

  window.addEventListener("hashchange", () => showView(true));
  showView(Boolean(location.hash));

  const initialHash = location.hash;
  const initialTopic = findTopic(initialHash);
  const initialName = initialHash.slice(1);
  if (initialName && (initialName === initialTopic.id || (initialName === initialTopic.hash && !document.getElementById(initialName)))) {
    let interacted = false;
    const markInteraction = () => { interacted = true; };
    ["wheel", "touchstart", "pointerdown", "keydown"].forEach((event) =>
      window.addEventListener(event, markInteraction, { once: true, passive: true }),
    );
    const settleInitialPosition = () => {
      requestAnimationFrame(() => {
        if (!interacted && location.hash === initialHash) window.scrollTo({ top: 0, behavior: "instant" });
      });
    };
    if (document.readyState === "complete") settleInitialPosition();
    else window.addEventListener("load", settleInitialPosition, { once: true });
  }

  // Menú agrupado: abre con clic o teclado; en escritorio también al pasar el puntero.
  const groups = Array.from(document.querySelectorAll("#navigation .nav-group"));
  const finePointer = window.matchMedia("(hover: hover) and (pointer: fine)");
  const desktop = window.matchMedia("(min-width: 1101px)");
  let closeTimer = null;
  function setOpen(group, open) {
    group.classList.toggle("is-open", open);
    group.querySelector(".nav-trigger")?.setAttribute("aria-expanded", String(open));
  }
  function closeAll(except) {
    groups.forEach((group) => { if (group !== except) setOpen(group, false); });
  }
  groups.forEach((group) => {
    const trigger = group.querySelector(".nav-trigger");
    trigger?.addEventListener("click", () => {
      // Si el puntero acaba de abrirlo al pasar por encima, el clic no debe cerrarlo.
      if (group.classList.contains("is-open") && performance.now() - (group._hoverOpenedAt || 0) < 900) {
        group._hoverOpenedAt = 0;
        return;
      }
      const open = !group.classList.contains("is-open");
      closeAll(group);
      setOpen(group, open);
      if (open) group.querySelector(".nav-panel a")?.focus({ preventScroll: true });
    });
    group.addEventListener("pointerenter", () => {
      if (!finePointer.matches || !desktop.matches) return;
      clearTimeout(closeTimer);
      closeAll(group);
      if (!group.classList.contains("is-open")) group._hoverOpenedAt = performance.now();
      setOpen(group, true);
    });
    group.addEventListener("pointerleave", () => {
      if (!finePointer.matches || !desktop.matches) return;
      closeTimer = setTimeout(() => setOpen(group, false), 160);
    });
    group.addEventListener("focusout", (event) => {
      if (!group.contains(event.relatedTarget)) setOpen(group, false);
    });
  });
  document.addEventListener("click", (event) => {
    if (!event.target.closest(".nav-group")) closeAll();
    if (event.target.closest(".nav-panel a, .nav-link")) closeAll();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      const open = groups.find((group) => group.classList.contains("is-open"));
      if (open) { setOpen(open, false); open.querySelector(".nav-trigger")?.focus(); }
    }
    // Atajos de búsqueda: "/" o Ctrl/Cmd + K
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || "") || document.activeElement?.isContentEditable;
    if ((event.key === "/" && !typing) || ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k")) {
      const dialog = document.getElementById("search-dialog");
      if (dialog && !dialog.open) { event.preventDefault(); document.getElementById("open-search")?.click(); }
    }
  });

  // Menú móvil: bloquea el desplazamiento del fondo mientras está abierto.
  const nav = document.getElementById("navigation");
  if (nav) new MutationObserver(() => document.body.classList.toggle("nav-open", nav.classList.contains("open")))
    .observe(nav, { attributes: true, attributeFilter: ["class"] });

  // Encabezado con borde al desplazarse.
  const onScroll = () => document.body.classList.toggle("is-scrolled", window.scrollY > 8);
  window.addEventListener("scroll", onScroll, { passive: true });
  onScroll();


  // Modo claro / oscuro. Sin elección guardada, sigue al sistema operativo.
  const themeButton = document.getElementById("theme-toggle");
  const themeMeta = document.querySelector('meta[name="theme-color"]');
  const systemDark = window.matchMedia("(prefers-color-scheme: dark)");
  function applyTheme(theme, animate) {
    const root = document.documentElement;
    if (animate && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      root.classList.add("theme-switching");
      setTimeout(() => root.classList.remove("theme-switching"), 450);
    }
    root.setAttribute("data-theme", theme);
    themeMeta?.setAttribute("content", theme === "dark" ? "#0c1422" : "#f3f5f8");
    if (themeButton) {
      themeButton.setAttribute("aria-pressed", String(theme === "dark"));
      themeButton.setAttribute("aria-label", theme === "dark" ? "Activar modo claro" : "Activar modo oscuro");
    }
    window.dispatchEvent(new CustomEvent("curul:tema", { detail: { theme } }));
  }
  applyTheme(document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light", false);
  themeButton?.addEventListener("click", () => {
    const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
    applyTheme(next, true);
    try { localStorage.setItem("curul-tema", next === "dark" ? "oscuro" : "claro"); } catch {}
  });
  systemDark.addEventListener?.("change", (event) => {
    let saved = null;
    try { saved = localStorage.getItem("curul-tema"); } catch {}
    if (!saved) applyTheme(event.matches ? "dark" : "light", true);
  });
})();
