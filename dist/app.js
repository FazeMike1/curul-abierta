(() => {
  "use strict";
  const data = window.CURUL_DATA || { people: [], records: [], sources: [] };
  const coverage = window.CURUL_COVERAGE || { people: [] };
  const el = (id) => document.getElementById(id);
  const normalize = (value) =>
    String(value || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9 ]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  const key = (name) =>
    normalize(name).split(" ").filter(Boolean).sort().join(" ");
  const escape = (value) =>
    String(value ?? "").replace(
      /[&<>"']/g,
      (char) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[char],
    );
  const validUrl = (value) =>
    /^https?:\/\//i.test(String(value || "")) ? escape(value) : "#fuentes";
  const sourceLink = (url, label = "Ver fuente oficial") =>
    `<a href="${validUrl(url)}" target="_blank" rel="noopener noreferrer">${escape(label)}</a>`;
  function trackingLinks(recordId) {
    const cases = (window.CURUL_OBLIGACIONES?.cases || []).filter((item) =>
      Array.isArray(item.recordIds) && item.recordIds.includes(recordId),
    );
    return cases.map((item) => {
      const url = new URL(location.href);
      url.searchParams.set("obligacion", item.id);
      url.hash = "seguimiento";
      return `<a href="${escape(url.href)}" aria-label="Seguir ejecución: ${escape(item.title)}">Seguir ejecución${cases.length > 1 ? ` · ${escape(item.title)}` : ""}</a>`;
    }).join("");
  }
  const people = (coverage.people || []).map((person) => ({ ...person }));
  for (const selected of data.people || []) {
    const words = normalize(selected.name)
      .split(" ")
      .filter((word) => word.length > 2);
    const matches = people.filter(
      (person) =>
        person.chamber === selected.chamber &&
        (key(person.name) === key(selected.name) ||
          (words.length >= 2 &&
            words.every((word) =>
              normalize(person.name).split(" ").includes(word),
            ))),
    );
    if (matches.length === 1) {
      const current = matches[0];
      Object.assign(current, {
        role: selected.role || current.role,
        votes: [...(current.votes || []), ...(selected.votes || [])],
        attendance: [
          ...(current.attendance || []),
          ...(selected.attendance || []),
        ],
      });
    } else people.push({ ...selected });
  }
  window.CURUL_COMPARAR_PEOPLE = people;
  const state = {
    chamber: "camara",
    query: "",
    party: "",
    selected: null,
    tab: "resumen",
    view: "3d",
    category: "votacion",
    recordsExpanded: false,
    govCategory: "all",
    recordQuery: "",
  };
  const parties = [
    ...new Set(people.map((person) => person.party || "Sin dato verificado")),
  ].sort((a, b) => a.localeCompare(b, "es"));
  // Color fijo por familia de partido (partidos.js); gris si no está disponible.
  const colorFor = (party) => window.CURUL_PARTIDOS?.color(party) || "#9aa3b1";
  const categoryNames = {
    votacion: "Votación",
    proyecto: "Proyecto de ley",
    control: "Control político",
    plan: "Plan de desarrollo",
    inversion: "Inversión",
    contrato: "Contratación",
  };
  const chamberName = (person) =>
    person.chamber === "senado" ? "Senado" : "Cámara de Representantes";
  const date = (value) => {
    if (!value) return "";
    const parsed = new Date(`${String(value).slice(0, 10)}T12:00:00`);
    return Number.isNaN(parsed.getTime())
      ? String(value)
      : new Intl.DateTimeFormat("es-CO", {
          day: "numeric",
          month: "short",
          year: "numeric",
        }).format(parsed);
  };
  const attendanceState = {
    chamber: "camara",
    view: "absence",
    expanded: false,
  };
  const attendanceSources = {
    camara:
      "https://www.camara.gov.co/transparencia/datos-abiertos/seccion-de-datos-abiertos/asistencia-honorables-representantes-a-las-sesiones-plenarias/",
    senado: "https://app.senado.gov.co/open_data/",
  };
  const asistencia = () => window.CURUL_ASISTENCIA;
  const categoryOf = (record) => asistencia().category(record);

  function summarizeAttendance(chamber) {
    const members = people.filter((person) => person.chamber === chamber);
    const sessions = new Map();
    for (const person of members) {
      for (const record of person.attendance || []) {
        const id = record.session ?? record.date;
        if (id == null || id === "") continue;
        const sessionId = String(id);
        if (!sessions.has(sessionId))
          sessions.set(sessionId, record.date || "");
        else if (!sessions.get(sessionId) && record.date)
          sessions.set(sessionId, record.date);
      }
    }
    const dates = [...sessions.values()].filter(Boolean).sort();
    const summaries = members.map((person) => {
      const recordsBySession = new Map();
      for (const record of person.attendance || []) {
        const id = record.session ?? record.date;
        if (id == null || id === "") continue;
        const sessionId = String(id);
        if (!recordsBySession.has(sessionId))
          recordsBySession.set(sessionId, new Set());
        recordsBySession.get(sessionId).add(categoryOf(record) || "");
      }
      // Una sesión con categorías contradictorias no se cuenta.
      const counts = { presente: 0, justificada: 0, sin_excusa: 0, ausente: 0 };
      for (const kinds of recordsBySession.values()) {
        if (kinds.size !== 1) continue;
        const [kind] = kinds;
        if (kind in counts) counts[kind]++;
      }
      const present = counts.presente;
      const absent = counts.justificada + counts.sin_excusa + counts.ausente;
      return { person, counts, present, absent, recorded: present + absent };
    });
    return { total: sessions.size, dates, summaries };
  }

  function renderAttendance() {
    document.querySelectorAll("[data-attendance-chamber]").forEach((button) => {
      const active =
        button.dataset.attendanceChamber === attendanceState.chamber;
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-pressed", String(active));
    });
    document.querySelectorAll("[data-attendance-view]").forEach((button) => {
      const active = button.dataset.attendanceView === attendanceState.view;
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-pressed", String(active));
    });
    const { total, dates, summaries } = summarizeAttendance(
      attendanceState.chamber,
    );
    const isPerfect = attendanceState.view === "perfect";
    const rows = summaries
      .filter((entry) =>
        isPerfect
          ? total > 0 && entry.present === total && entry.recorded === total
          : entry.absent > 0,
      )
      .sort(
        (a, b) =>
          (isPerfect ? 0 : b.absent - a.absent) ||
          a.person.name.localeCompare(b.person.name, "es"),
      );
    const chamberLabel =
      attendanceState.chamber === "camara" ? "Cámara" : "Senado";
    const period = dates.length
      ? `del ${date(dates[0])} al ${date(dates[dates.length - 1])}`
      : "sin fechas disponibles";
    const qualification = isPerfect
      ? ` ${rows.length} ${rows.length === 1 ? "persona figura" : "personas figuran"} con asistencia completa en esta muestra.`
      : ` ${rows.length} ${rows.length === 1 ? "persona figura" : "personas figuran"} con ausencias en esta muestra.`;
    const skipped = (coverage.sessionsNoData || []).filter((item) => item.chamber === attendanceState.chamber);
    const noData = skipped.length
      ? ` Sin registro confiable en la fuente (no se cuentan como ausencias): ${skipped.map((item) => date(item.date)).join(", ")}.`
      : "";
    const context = `${chamberLabel} · ${total} sesiones en la muestra ${period}.${qualification} El porcentaje de asistencia es asistencias sobre sesiones con estado registrado; las ausencias justificadas (excusa, incapacidad médica, fuerza mayor, resolución, comunicado) se muestran aparte de las ausencias sin excusa. Los registros contradictorios no se cuentan.${noData}`;
    el("attendance-context").textContent = context;
    el("attendance-source").href = attendanceSources[attendanceState.chamber];
    const results = el("attendance-results");
    results.replaceChildren();
    if (!rows.length) {
      const empty = document.createElement("p");
      empty.className = "attendance-empty";
      empty.textContent = isPerfect
        ? `Ninguna persona figura como presente en las ${total} sesiones de esta muestra. Puedes consultar las ausencias o verificar la fuente oficial.`
        : "No hay ausencias identificadas en los registros disponibles para esta corporación.";
      results.append(empty);
    }
    let previous = null;
    let rank = 0;
    rows.forEach((entry, index) => {
      if (entry.absent !== previous) rank = index + 1;
      previous = entry.absent;
      if (!attendanceState.expanded && index >= 6) return;
      const { person, counts } = entry;
      const item = document.createElement("article");
      item.className = `attendance-row${isPerfect ? " is-perfect" : ""}`;
      const share = isPerfect
        ? 100
        : entry.recorded
          ? Math.round((entry.absent / entry.recorded) * 100)
          : 0;
      const number = isPerfect
        ? `${entry.present}/${total}`
        : `${entry.absent}`;
      const countLabel = isPerfect
        ? "asistencias"
        : entry.absent === 1
          ? "ausencia"
          : "ausencias";
      const breakdown = isPerfect
        ? `${entry.present} de ${entry.recorded} registros con asistencia`
        : `${entry.absent} de ${entry.recorded} registros con ausencia · asistencia ${entry.recorded ? Math.round((entry.present / entry.recorded) * 100) : 0} %`;
      item.innerHTML = `<span class="attendance-rank">${isPerfect ? "✓" : `${rank}.`}</span><div class="attendance-person"><strong class="attendance-name">${escape(person.name)}</strong><span class="attendance-party">${escape(person.party || chamberLabel)}</span></div><div class="attendance-numbers"><strong class="attendance-count">${number} ${countLabel}</strong><span class="attendance-breakdown">${breakdown} · ${entry.recorded} de ${total} sesiones con estado válido · ${counts.justificada} justificadas · ${counts.sin_excusa} sin excusa${counts.ausente ? ` · ${counts.ausente} sin dato de excusa` : ""}</span><span class="attendance-bar" aria-hidden="true"><span style="--attendance-width:${share}%"></span></span></div><button class="attendance-action" type="button" aria-label="Ver asistencia de ${escape(person.name)}">Ver ficha</button>`;
      item.querySelector("button").addEventListener("click", () => {
        state.chamber = person.chamber;
        state.selected = person;
        state.tab = "asistencia";
        state.party = "";
        state.query = "";
        el("person-search").value = "";
        renderPeople();
        renderProfile();
        window.CURUL_FICHA?.openPerson(person);
        const profile = el("profile");
        profile.tabIndex = -1;
        profile.scrollIntoView({
          behavior: window.matchMedia("(prefers-reduced-motion: reduce)")
            .matches
            ? "instant"
            : "smooth",
          block: "center",
        });
        profile.focus({ preventScroll: true });
      });
      results.append(item);
    });
    const expand = el("attendance-expand");
    expand.hidden = rows.length <= 6;
    expand.setAttribute("aria-expanded", String(attendanceState.expanded));
    expand.textContent = attendanceState.expanded
      ? "Mostrar menos"
      : `Ver todos (${rows.length})`;
  }
  const byChamber = () =>
    people.filter((person) => person.chamber === state.chamber);
  const matchesPerson = (person) =>
    (!state.query ||
      normalize(
        `${person.name} ${person.party || ""} ${person.region || ""}`,
      ).includes(normalize(state.query))) &&
    (!state.party || person.party === state.party);
  let pendingProfileReveal = null;
  function cancelProfileReveal() {
    if (pendingProfileReveal !== null) {
      clearTimeout(pendingProfileReveal);
      pendingProfileReveal = null;
    }
  }
  function animateProfile(profile) {
    if (
      window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
      !profile.animate
    )
      return;
    const easing = "cubic-bezier(.2,.75,.25,1)";
    profile.animate(
      [
        {
          transform: "translateY(8px)",
          boxShadow:
            "inset 0 3px 0 #72dafd, 0 0 0 1px #72dafd88, 0 12px 35px #0004",
        },
        {
          transform: "translateY(0)",
          boxShadow:
            "inset 0 0 0 transparent, 0 0 0 1px #72dafd00, 0 14px 35px #0003",
        },
      ],
      { duration: 680, easing },
    );
    const portrait = profile.querySelector(".portrait-wrap, .avatar");
    if (portrait?.animate)
      portrait.animate(
        [
          {
            opacity: 0.65,
            transform: "translateY(10px) scale(.82)",
            clipPath: "inset(10% 10% 10% 10% round 50%)",
          },
          {
            opacity: 1,
            transform: "translateY(0) scale(1)",
            clipPath: "inset(0% 0% 0% 0% round 50%)",
          },
        ],
        { duration: 500, easing },
      );
    [
      ".profile-top > div",
      ".profile-facts",
      ".profile-tabs",
      ".profile-panel",
      ".profile-actions",
    ].forEach((selector, index) => {
      const element = profile.querySelector(selector);
      if (element?.animate)
        element.animate(
          [
            { opacity: 0.55, transform: "translateY(9px)" },
            { opacity: 1, transform: "translateY(0)" },
          ],
          { duration: 420, delay: index * 45, easing },
        );
    });
  }
  function selectPerson(person, options = {}) {
    cancelProfileReveal();
    state.selected = person;
    state.tab = "resumen";
    renderPeople();
    renderProfile();
    window.CURUL_FICHA?.openPerson(person);
    const profile = el("profile");
    const reduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    const mobile = window.matchMedia("(max-width: 620px)").matches;
    const reveal = () => {
      pendingProfileReveal = null;
      if (mobile)
        profile.scrollIntoView({
          behavior: reduced ? "instant" : "smooth",
          block: "nearest",
        });
      animateProfile(profile);
    };
    if (mobile && options.from3d && !reduced)
      pendingProfileReveal = setTimeout(reveal, 350);
    else reveal();
  }
  let scene = null;
  let sceneLoading = null;
  let sceneFailed = false;
  let latestSeats = [];
  function applyView() {
    const ready3d = state.view === "3d" && scene && !sceneFailed;
    el("scene-shell").hidden = !ready3d;
    el("scene-instructions").hidden = !ready3d;
    el("hemicycle-wrap").hidden = ready3d || state.view === "listado";
    el("people-list").hidden = state.view !== "listado";
    document.querySelectorAll("[data-view]").forEach((button) => {
      const active = button.dataset.view === state.view;
      button.classList.toggle("active", active);
      button.setAttribute("aria-pressed", String(active));
    });
    el("scene-caption").textContent =
      state.chamber === "camara"
        ? "Cámara · posiciones del plano oficial con modelado ilustrativo"
        : "Senado · distribución esquemática por partido";
    if (ready3d) requestAnimationFrame(() => scene.resize());
  }
  function updateScene() {
    if (scene && !sceneFailed)
      scene.update({
        chamber: state.chamber,
        seats: latestSeats,
        selectedId: state.selected?.id,
      });
    applyView();
  }
  function unavailable() {
    sceneFailed = true;
    state.view = "plano";
    const button3d = document.querySelector('[data-view="3d"]');
    button3d.disabled = true;
    button3d.title = "Vista 3D no disponible en este navegador";
    el("scene-status").textContent =
      "Vista 3D no disponible. Puedes explorar el plano y el listado.";
    applyView();
  }
  function loadScene() {
    if (scene || sceneFailed) return Promise.resolve();
    if (sceneLoading) return sceneLoading;
    el("scene-status").textContent =
      "Cargando vista 3D. Mientras tanto, puedes explorar el plano.";
    sceneLoading = import("./hemicycle-3d.js")
      .then(({ createHemicycleScene }) => {
        el("scene-shell").hidden = false;
        scene = createHemicycleScene({
          container: el("scene-container"),
          onSelect: (id) => {
            const person = people.find((item) => item.id === id);
            if (person) selectPerson(person, { from3d: true });
          },
          onHover: (seat) => {
            el("scene-hover").textContent = seat?.name || "";
          },
          onUnavailable: unavailable,
        });
        if (!scene || sceneFailed) {
          unavailable();
          return;
        }
        el("scene-status").textContent =
          "Selecciona una curul o usa el plano y el listado.";
        updateScene();
      })
      .catch(unavailable);
    return sceneLoading;
  }
  function renderPeople() {
    const members = byChamber();
    if (!state.selected || state.selected.chamber !== state.chamber)
      state.selected =
        members.find(
          (person) =>
            person.chamber === "camara" &&
            normalize(person.name).includes("laura daniela beltran"),
        ) ||
        members[0] ||
        null;
    document.querySelectorAll("[data-chamber]").forEach((button) => {
      const active = button.dataset.chamber === state.chamber;
      button.classList.toggle("active", active);
      button.setAttribute("aria-pressed", active);
    });
    const sorted = [...members].sort(
      (a, b) =>
        (a.party || "").localeCompare(b.party || "", "es") ||
        a.name.localeCompare(b.name, "es"),
    );
    const capacities = [10, 15, 20, 25, 30, 35, 40, 45, 50];
    const rows = [];
    let remaining = sorted.length;
    for (const capacity of capacities) {
      if (!remaining) break;
      const amount = Math.min(capacity, remaining);
      rows.push(amount);
      remaining -= amount;
    }
    if (remaining) rows[rows.length - 1] += remaining;
    const chart = el("hemicycle");
    chart.replaceChildren();
    const isPhysical = state.chamber === "camara" && coverage.roomSeats?.length;
    const positions = [];
    if (isPhysical) {
      sorted
        .filter((person) => person.seat)
        .forEach((person) =>
          positions.push({
            person,
            x: 4 + 0.92 * person.seat.x,
            y: 4 + 0.92 * person.seat.y,
          }),
        );
    } else {
      let offset = 0;
      rows.forEach((count, row) => {
        const step = rows.length <= 1 ? 0 : row / (rows.length - 1);
        const rx = 17 + step * 30;
        const ry = 23 + step * 66;
        for (let index = 0; index < count; index++) {
          const person = sorted[offset++];
          const angle =
            count === 1
              ? Math.PI / 2
              : Math.PI - (index / (count - 1)) * Math.PI;
          positions.push({
            person,
            x: 50 + rx * Math.cos(angle),
            y: 95 - ry * Math.sin(angle),
          });
        }
      });
    }
    latestSeats = positions.map(({ person, x, y }) => ({
      id: person.id,
      name: person.name,
      party: person.party || "Sin dato verificado",
      color: colorFor(person.party),
      x,
      y,
      matches: matchesPerson(person),
      seatNumber: person.seat?.id,
    }));
    positions.forEach(({ person, x, y }) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "seat";
      button.classList.toggle("selected", person === state.selected);
      button.classList.toggle("filtered", !matchesPerson(person));
      button.style.left = `${x}%`;
      button.style.top = `${y}%`;
      button.style.setProperty("--seat-color", colorFor(person.party));
      if (members.length > 65) {
        button.style.width = "14px";
        button.style.height = "14px";
        button.style.borderWidth = "2px";
      }
      button.setAttribute(
        "aria-label",
        `${person.name}, ${person.party || "partido sin dato verificado"}`,
      );
      button.addEventListener("click", () => selectPerson(person));
      chart.append(button);
    });
    document.querySelector(".podium").hidden = !!isPhysical;
    document.querySelector(".schematic").innerHTML = isPhysical
      ? 'Ubicación según el <a href="https://www.camara.gov.co/salon-eliptico-3/" target="_blank" rel="noopener noreferrer">plano oficial del Salón Elíptico</a>, legislatura 2026–2027. Usa el listado para consultar todos los perfiles.'
      : "Representación esquemática por partido de los perfiles disponibles. La posición no indica la ubicación física de una curul.";
    const found = sorted.filter(matchesPerson);
    el("people-count").textContent =
      `${found.length} de ${members.length} perfiles disponibles en ${state.chamber === "senado" ? "Senado" : "Cámara"}${isPhysical ? ` · ${sorted.filter((person) => person.seat).length} ubicados en el plano` : ""}`;
    const list = el("people-list");
    list.replaceChildren();
    found.forEach((person) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "person-row";
      button.innerHTML = `<span><strong>${escape(person.name)}</strong><small>${escape(person.party || "Partido sin dato verificado")} · ${escape(person.region || "Circunscripción sin dato verificado")}</small></span>`;
      button.addEventListener("click", () => selectPerson(person));
      list.append(button);
    });
    if (!found.length)
      list.innerHTML =
        '<p class="empty">No hay perfiles para esta búsqueda.</p>';
    const legend = el("legend");
    legend.replaceChildren();
    const chamberParties = [
      ...new Set(
        members.map((person) => person.party || "Sin dato verificado"),
      ),
    ].sort((a, b) => a.localeCompare(b, "es"));
    const select = document.createElement("select");
    select.setAttribute("aria-label", "Filtrar por partido");
    select.className = "party-select";
    select.innerHTML = `<option value="">Todos los partidos</option>${chamberParties.map((party) => `<option value="${escape(party)}">${escape(party)}</option>`).join("")}`;
    select.value = state.party;
    select.addEventListener("change", () => {
      state.party = select.value;
      renderPeople();
    });
    legend.append(select);
    const current = state.selected;
    if (current) {
      const keyItem = document.createElement("span");
      keyItem.className = "legend-current";
      keyItem.innerHTML = `<span class="legend-dot" style="--seat-color:${colorFor(current.party)}"></span>${escape(current.party || "Sin dato verificado")}`;
      legend.append(keyItem);
    }
    updateScene();
  }
  // Votación de comisión: quien no es integrante no "faltó"; simplemente no votaba allí.
  function commissionNote(person) {
    if (person.chamber !== "camara") return "";
    return (coverage.votings || [])
      .filter((voting) => voting.body && !(person.votes || []).some((vote) => vote.date === voting.date && vote.title === voting.title))
      .map((voting) => `<p>No es integrante de la ${escape(voting.body)}, que votó «${escape(voting.title)}» el ${escape(date(voting.date))}. No cuenta como ausencia.</p>`)
      .join("");
  }
  function renderProfile() {
    const person = state.selected,
      profile = el("profile");
    if (!person) {
      profile.innerHTML =
        "<p>No hay perfiles disponibles para esta corporación.</p>";
      return;
    }
    const initials = person.name
      .split(" ")
      .slice(0, 2)
      .map((word) => word[0])
      .join("")
      .toUpperCase();
    const portrait = person.photo
      ? `<span class="portrait-wrap"><span class="avatar" aria-hidden="true">${escape(initials)}</span><img class="profile-photo" src="${escape(person.photo)}" alt=""></span>`
      : `<span class="avatar" aria-hidden="true">${escape(initials)}</span>`;
    const tab = state.tab;
    const attendance = person.attendance || [],
      votes = person.votes || [];
    let content = "";
    if (tab === "resumen")
      content = `<p>${escape(person.role || `Perfil de ${chamberName(person)} para el período 2026–2030.`)}</p><p>Consulta los registros originales para conocer su actividad y el contexto de cada decisión.</p>${sourceLink(person.source, "Consultar perfil o fuente")}`;
    if (tab === "asistencia") {
      const summary = asistencia().summarize(attendance);
      const dates = attendance
        .map((item) => item.date)
        .filter(Boolean)
        .sort();
      const totals = summary.total
        ? `${asistencia().describe(summary)} · asistencia ${Math.round(summary.rate)} % (${summary.presente} de ${summary.total} sesiones)`
        : "Sin estados reconocidos";
      content = attendance.length
        ? `<p><strong>${totals}</strong></p><p>Sesiones plenarias registradas del ${escape(date(dates[0]))} al ${escape(date(dates[dates.length - 1]))}. Selección procesada del archivo oficial.</p><div class="profile-records" tabindex="0" aria-label="Registros de asistencia">${attendance.map((item) => `<p>${escape(date(item.date))} · ${escape(item.status === "No asistió" ? "No asistió (sin dato de excusa)" : `${item.status || "Estado registrado"}${item.detail ? ` · ${item.detail}` : ""}`)} ${item.source ? sourceLink(item.source, "Fuente") : ""}</p>`).join("")}</div>`
        : `<p><strong>Sin datos procesados</strong></p><p>Consulta los registros oficiales de asistencia disponibles para esta corporación.</p>${sourceLink(person.chamber === "camara" ? "https://www.camara.gov.co/transparencia/datos-abiertos/seccion-de-datos-abiertos/asistencia-honorables-representantes-a-las-sesiones-plenarias/" : "https://app.senado.gov.co/open_data/", "Consultar asistencia")}`;
    }
    if (tab === "votos")
      content = votes.length
        ? `<p><strong>${votes.length} registros de proyectos y sesión procesados</strong></p><div class="profile-records" tabindex="0" aria-label="Registros de votaciones">${votes.map((item) => `<p><strong>${escape(item.title)}</strong><br>${item.body ? `${escape(item.body)}<br>` : ""}${escape(date(item.date))} · ${escape(item.choice || "Ver fuente")}${item.note ? ` · ${escape(item.note)}` : ""} ${item.source ? sourceLink(item.source, "Fuente") : ""}</p>`).join("")}</div>${commissionNote(person)}`
        : `<p><strong>Sin datos procesados</strong></p><p>El historial de votaciones está pendiente de incorporación y verificación en esta ficha.</p>${commissionNote(person)}${sourceLink(person.chamber === "senado" ? "https://app.senado.gov.co/open_data/" : "https://www.camara.gov.co/", "Consultar datos oficiales")}`;
    profile.innerHTML = `<div class="profile-top">${portrait}<div><span class="profile-tag">${escape(chamberName(person))}</span><h4 class="profile-name">${escape(person.name)}</h4><div class="profile-party">${escape(person.party || "Partido sin dato verificado")}</div></div></div><div class="profile-facts"><div class="fact"><small>Corporación</small><strong>${escape(chamberName(person))}</strong></div><div class="fact"><small>Circunscripción</small><strong>${escape(person.region || "Sin dato verificado")}</strong></div></div><div class="profile-tabs" role="group" aria-label="Información del perfil"><button type="button" data-tab="resumen" class="${tab === "resumen" ? "active" : ""}">Resumen</button><button type="button" data-tab="asistencia" class="${tab === "asistencia" ? "active" : ""}">Asistencia</button><button type="button" data-tab="votos" class="${tab === "votos" ? "active" : ""}">Votos</button></div><div class="profile-panel">${content}</div><div class="profile-actions"><a href="${validUrl(person.source)}" target="_blank" rel="noopener noreferrer">Ver fuente oficial</a><button type="button" id="share-person">Compartir perfil</button></div>`;
    const compareButton = document.createElement("button");
    compareButton.type = "button";
    compareButton.textContent = "Añadir al comparador";
    compareButton.addEventListener("click", () => {
      const result = window.CURUL_COMPARAR?.add(person.id);
      const labels = { agregado: "✓ Añadido al comparador", repetido: "✓ Ya está en el comparador", lleno: "El comparador ya tiene 6 personas" };
      compareButton.textContent = labels[result] || "Comparador no disponible";
      if (result === "agregado" || result === "repetido") toast("Abre la sección Comparar para verlo");
    });
    profile.querySelector(".profile-actions").append(compareButton);
    profile.querySelectorAll("[data-tab]").forEach((button) =>
      button.addEventListener("click", () => {
        state.tab = button.dataset.tab;
        renderProfile();
      }),
    );
    el("share-person").addEventListener("click", async () => {
      const url = new URL(location.href);
      url.searchParams.set("persona", person.id);
      url.hash = "congreso";
      const ok = await window.CURUL_NUCLEO.copiarEnlace(el("share-person"), url.href);
      if (ok) toast("Enlace copiado");
    });
  }
  // Fecha hasta la que los registros curados cubren al Senado (derivada de los datos, ver data.js).
  const curatedThrough =
    (data.recentCoverage || []).find((item) => item.chamber === "Senado")?.through ||
    (data.records || []).map((item) => item.date).filter(Boolean).sort().pop() ||
    "";
  let recentRecords = [];
  let liveStatus = "pending";
  let latestNominalDate = null;
  function renderNewsCoverage() {
    el("news-coverage").textContent =
      `Registros curados hasta ${date(data.updated) || "fecha no disponible"} · Asistencia y votos nominales: Senado hasta ${date(coverage.through?.senado) || "fecha no disponible"}, Cámara hasta ${date(coverage.through?.camara) || "fecha no disponible"} · Selección de fuentes oficiales con cobertura parcial.${liveStatus === "ok" ? (latestNominalDate ? ` Último registro nominal del Senado conservado: ${date(latestNominalDate)}. La consulta automática cubre los últimos 7 días.` : " Sin registros nominales del Senado en la consulta de los últimos 7 días.") : liveStatus === "unavailable" ? " Consulta en línea del Senado no disponible." : ""}`;
  }
  function renderRecords() {
    const records = [...(data.records || []), ...recentRecords]
      .filter((item) =>
        ["votacion", "proyecto", "control"].includes(item.category),
      )
      .filter(
        (item) => state.category === "all" || item.category === state.category,
      )
      .filter(
        (item) =>
          !state.recordQuery ||
          normalize(
            `${item.title} ${item.subtitle || ""} ${item.detail || ""} ${(item.aliases || "").toString()}`,
          ).includes(normalize(state.recordQuery)),
      )
      .sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
    const visible = state.recordsExpanded ? records : records.slice(0, 3);
    el("records").innerHTML = visible.length
      ? visible
          .map((item, index) => {
            const featured = index === 0;
            const referenceLinks = (item.references || [])
              .filter((ref) => ref.url && ref.url !== item.source)
              .map((ref) =>
                sourceLink(ref.url, ref.label || "Fuente adicional"),
              )
              .join("");
            const heading = featured ? "h2" : "h3";
            return `<article class="record-card news-card ${featured ? "news-lead" : "news-brief"}" data-record-id="${escape(item.id)}">
        <div class="news-card-top"><span class="record-type">${escape(categoryNames[item.category] || item.category)}</span><time${/^\d{4}-\d{2}-\d{2}$/.test(item.date || "") ? ` datetime="${escape(item.date)}"` : ""}>${item.dateLabel ? `${escape(item.dateLabel)} ` : ""}${escape(date(item.date) || "Fecha por verificar")}</time></div>
        <${heading}>${escape(item.title)}</${heading}>
        <p class="news-body">${escape(item.body || item.subtitle || item.agency || "Congreso de Colombia")}</p>
        ${featured && item.body && item.subtitle ? `<p class="news-project">${escape(item.subtitle)}</p>` : ""}
        ${item.status ? `<p class="news-outcome">${escape(item.status)}</p>` : ""}
        ${item.metrics?.length ? `<div class="news-metrics">${item.metrics.map((metric) => `<span><strong>${escape(metric.value)}</strong> ${escape(metric.label)}</span>`).join("")}</div>` : ""}
        ${item.detail ? `<details><summary>Ver contexto</summary><p>${escape(item.detail)}</p></details>` : ""}
        <div class="news-references">${sourceLink(item.source, item.sourceLabel || "Fuente oficial")}${referenceLinks}${trackingLinks(item.id)}</div>
      </article>`;
          })
          .join("")
      : '<p class="empty">No hay registros para estos filtros.</p>';
    document.dispatchEvent(new CustomEvent("curul:records-rendered"));
    document.querySelectorAll("[data-category]").forEach((button) => {
      const active = button.dataset.category === state.category;
      button.classList.toggle("active", active);
      button.setAttribute("aria-pressed", String(active));
    });
    const more = el("records-more");
    more.hidden = records.length <= 3;
    more.setAttribute("aria-expanded", String(state.recordsExpanded));
    more.textContent = state.recordsExpanded
      ? "Mostrar menos"
      : `Ver más (${records.length - 3})`;
  }
  function renderGovernment() {
    const records = (data.records || [])
      .filter((item) =>
        ["plan", "inversion", "contrato"].includes(item.category),
      )
      .filter(
        (item) =>
          state.govCategory === "all" || item.category === state.govCategory,
      );
    el("government-records").innerHTML = records
      .map(
        (item) =>
          `<article class="record-card gov-record"><span class="record-type">${escape(categoryNames[item.category])} ${item.status ? `· ${escape(item.status)}` : ""}</span><h3>${escape(item.title)}</h3><p>${escape(item.subtitle || "")}</p>${item.metrics?.length ? `<div class="metric-row">${item.metrics.map((metric) => `<div><strong>${escape(metric.value)}</strong><small>${escape(metric.label)}</small></div>`).join("")}</div>` : ""}<details><summary>Ver contexto</summary><p>${escape(item.detail || "")}</p></details><div class="record-meta"><span>${escape(item.agency || "Fuente oficial")}${item.date ? ` · ${escape(date(item.date))}` : ""}</span>${sourceLink(item.source, "Ver fuente")}</div>${trackingLinks(item.id) ? `<div class="news-references">${trackingLinks(item.id)}</div>` : ""}</article>`,
      )
      .join("");
    document
      .querySelectorAll("[data-gov-category]")
      .forEach((button) =>
        button.classList.toggle(
          "active",
          button.dataset.govCategory === state.govCategory,
        ),
      );
  }
  function renderSources() {
    el("sources-list").innerHTML = (data.sources || [])
      .map(
        (item) =>
          `<div class="source-item"><span class="source-icon" aria-hidden="true">↗</span><div><strong>${escape(item.title)}</strong><small>${escape(item.agency || item.description || "")}</small></div><a href="${validUrl(item.url)}" target="_blank" rel="noopener noreferrer" aria-label="Consultar ${escape(item.title)}">Ver</a></div>`,
      )
      .join("");
  }
  function toast(message) {
    const box = el("toast");
    box.textContent = message;
    box.classList.add("visible");
    setTimeout(() => box.classList.remove("visible"), 2500);
  }
  document.querySelectorAll("[data-attendance-chamber]").forEach((button) =>
    button.addEventListener("click", () => {
      attendanceState.chamber = button.dataset.attendanceChamber;
      attendanceState.expanded = false;
      renderAttendance();
    }),
  );
  document.querySelectorAll("[data-attendance-view]").forEach((button) =>
    button.addEventListener("click", () => {
      attendanceState.view = button.dataset.attendanceView;
      attendanceState.expanded = false;
      renderAttendance();
    }),
  );
  el("attendance-expand").addEventListener("click", () => {
    attendanceState.expanded = !attendanceState.expanded;
    renderAttendance();
  });
  document.querySelectorAll("[data-chamber]").forEach((button) =>
    button.addEventListener("click", () => {
      cancelProfileReveal();
      state.chamber = button.dataset.chamber;
      state.party = "";
      state.query = "";
      el("person-search").value = "";
      state.selected = null;
      renderPeople();
      renderProfile();
    }),
  );
  el("person-search").addEventListener("input", (event) => {
    state.query = event.target.value;
    renderPeople();
  });
  document.querySelectorAll("[data-view]").forEach((button) =>
    button.addEventListener("click", () => {
      cancelProfileReveal();
      state.view = button.dataset.view;
      applyView();
      if (state.view === "3d") loadScene();
    }),
  );
  document.querySelectorAll("[data-scene-action]").forEach((button) =>
    button.addEventListener("click", () => {
      if (!scene) return;
      if (button.dataset.sceneAction === "in") scene.zoom(1);
      if (button.dataset.sceneAction === "out") scene.zoom(-1);
      if (button.dataset.sceneAction === "reset") scene.reset();
    }),
  );
  el("scene-container").addEventListener("keydown", (event) => {
    if (!scene) return;
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      scene.rotate(event.key === "ArrowLeft" ? -1 : 1);
    }
  });
  if ("IntersectionObserver" in window) {
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          observer.disconnect();
          loadScene();
        }
      },
      { rootMargin: "350px" },
    );
    observer.observe(el("congreso"));
  } else loadScene();
  document.querySelectorAll("[data-category]").forEach((button) =>
    button.addEventListener("click", () => {
      state.category = button.dataset.category;
      state.recordsExpanded = false;
      renderRecords();
    }),
  );
  document.querySelectorAll("[data-gov-category]").forEach((button) =>
    button.addEventListener("click", () => {
      state.govCategory = button.dataset.govCategory;
      renderGovernment();
    }),
  );
  el("record-search").addEventListener("input", (event) => {
    state.recordQuery = event.target.value;
    state.recordsExpanded = false;
    renderRecords();
  });
  el("records-more").addEventListener("click", () => {
    state.recordsExpanded = !state.recordsExpanded;
    renderRecords();
  });
  const dialog = el("search-dialog");
  el("open-search").addEventListener("click", () => {
    dialog.showModal();
    el("global-search").dispatchEvent(new Event("input"));
    el("global-search").focus();
  });
  el("close-search").addEventListener("click", () => dialog.close());
  dialog.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      dialog.close();
      el("open-search").focus();
    }
  });
  el("global-search").addEventListener("input", (event) => {
    const query = normalize(event.target.value);
    const results = el("global-results");
    results.replaceChildren();
    const topics = (window.CURUL_ROUTES || []).filter((topic) =>
      query.length < 2
        ? ["congreso", "decisiones", "proyectos-vista", "costos", "contratos", "obras-vista", "mapa"].includes(topic.id)
        : normalize(`${topic.title} ${topic.keywords}`).includes(query),
    );
    topics.forEach((topic) => {
      const link = document.createElement("a");
      link.href = `#${topic.hash}`;
      link.className = "result-link";
      link.innerHTML = `<strong>${escape(topic.title)}</strong><small>Explorar sección</small>`;
      link.addEventListener("click", () => dialog.close());
      results.append(link);
    });
    if (query.length < 2) return;
    const projectMatches = (window.CURUL_DOCUMENTED_PROJECTS || [])
      .filter((project) => normalize(project.searchable).includes(query))
      .slice(0, 5);
    projectMatches.forEach((project) => {
      const link = document.createElement("a");
      link.href = `#proyecto-${project.id}`;
      link.dataset.billLink = project.id;
      link.className = "result-link";
      link.innerHTML = `<strong>${escape(project.title)}</strong><small>Ver ficha del proyecto</small>`;
      link.addEventListener("click", () => dialog.close());
      results.append(link);
    });
    const matches = people
      .filter((person) =>
        normalize(
          `${person.name} ${person.party || ""} ${person.region || ""}`,
        ).includes(query),
      )
      .slice(0, 8);
    const records = (data.records || [])
      .filter((item) =>
        normalize(`${item.title} ${item.subtitle || ""}`).includes(query),
      )
      .slice(0, 4);
    matches.forEach((person) => {
      const link = document.createElement("a");
      link.href = "#congreso";
      link.className = "result-link";
      link.innerHTML = `<strong>${escape(person.name)}</strong><small>${escape(chamberName(person))} · ${escape(person.party || "")}</small>`;
      link.addEventListener("click", () => {
        state.chamber = person.chamber;
        state.selected = person;
        state.party = "";
        state.query = "";
        el("person-search").value = "";
        renderPeople();
        renderProfile();
        dialog.close();
        window.CURUL_FICHA?.openPerson(person);
      });
      results.append(link);
    });
    records.forEach((item) => {
      const link = document.createElement("a");
      link.className = "result-link";
      link.href = validUrl(item.source);
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.innerHTML = `<strong>${escape(item.title)}</strong><small>${escape(categoryNames[item.category] || "Fuente oficial")} · Abrir fuente</small>`;
      results.append(link);
    });
    if (!topics.length && !projectMatches.length && !matches.length && !records.length)
      results.textContent = "No encontramos resultados en esta selección.";
  });
  el("menu-toggle").addEventListener("click", () => {
    const nav = el("navigation"),
      open = nav.classList.toggle("open");
    el("menu-toggle").setAttribute("aria-expanded", String(open));
  });
  el("navigation").addEventListener("click", (event) => {
    if (event.target.closest("a")) {
      el("navigation").classList.remove("open");
      el("menu-toggle").setAttribute("aria-expanded", "false");
    }
  });
  // Permite que otras vistas (p. ej. el hemiciclo de inicio) abran una ficha.
  window.CURUL_SELECT_PERSON = (id, options = {}) => {
    const person = people.find((item) => item.id === id);
    if (!person) return false;
    state.chamber = person.chamber;
    state.selected = person;
    state.party = "";
    state.query = "";
    el("person-search").value = "";
    renderPeople();
    renderProfile();
    location.hash = "#congreso";
    if (!options.silent) window.CURUL_FICHA?.openPerson(person);
    return true;
  };
  const selectedId = new URLSearchParams(location.search).get("persona");
  const deepLinkPerson = people.find((person) => person.id === selectedId);
  if (deepLinkPerson) {
    state.selected = deepLinkPerson;
    state.chamber = deepLinkPerson.chamber;
    // Un enlace compartido abre directamente la ficha.
    setTimeout(() => window.CURUL_FICHA?.openPerson(deepLinkPerson), 300);
  }
  renderPeople();
  renderProfile();
  renderAttendance();
  renderRecords();
  renderNewsCoverage();
  if (window.CURUL_CONGRESO_FUENTES?.init) {
    window.CURUL_CONGRESO_FUENTES.init(people, () => {
      renderAttendance();
      renderProfile();
    });
  }
  // Conservar las observaciones válidas si la consulta posterior falla.
  const recentCacheKey = "curul-senate-recent-v1";
  let lastRecentAttempt = 0;
  try {
    const cached = JSON.parse(localStorage.getItem(recentCacheKey) || "null");
    if (cached && Array.isArray(cached.records)) {
      recentRecords = cached.records;
      latestNominalDate = cached.latestDate || null;
      renderRecords();
    }
  } catch (_) {}
  async function refreshRecent() {
    if (document.hidden || Date.now() - lastRecentAttempt < 30 * 60 * 1000) return;
    lastRecentAttempt = Date.now();
    if (!window.CURUL_SENATE_RECENT?.load) {
      liveStatus = "unavailable";
      renderNewsCoverage();
      return;
    }
    try {
      const result = await window.CURUL_SENATE_RECENT.load();
      liveStatus = result.status;
      if (result.status === "ok") {
        const curated = data.records || [];
        const merged = new Map(recentRecords.map(item => [item.id, item]));
        for (const item of result.records || []) {
          if (item.date > curatedThrough && !curated.some(existing =>
            existing.id === item.id || (existing.date === item.date && existing.title === item.title && existing.body === item.body))) merged.set(item.id, item);
        }
        recentRecords = [...merged.values()].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 1000);
        latestNominalDate = [latestNominalDate, result.latestDate].filter(Boolean).sort().pop() || null;
        try { localStorage.setItem(recentCacheKey, JSON.stringify({ records: recentRecords, latestDate: latestNominalDate })); } catch (_) {}
        renderRecords();
      }
    } catch (_) { liveStatus = "unavailable"; }
    renderNewsCoverage();
  }
  refreshRecent();
  setInterval(refreshRecent, 30 * 60 * 1000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) refreshRecent(); });
  renderGovernment();
  renderSources();
})();

/* Fotos de perfil: sustituyen los manejadores en línea (onload/onerror) para cumplir la CSP sin
   'unsafe-inline'. load y error no burbujean, pero sí se capturan en document. */
{
  const esFoto = (el) => el instanceof HTMLImageElement && el.matches("img.profile-photo");
  document.addEventListener("load", (e) => { if (esFoto(e.target)) e.target.classList.add("loaded"); }, true);
  document.addEventListener("error", (e) => { if (esFoto(e.target)) e.target.remove(); }, true);
}
