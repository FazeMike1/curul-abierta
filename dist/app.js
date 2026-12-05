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
  const state = {
    chamber: "camara",
    query: "",
    party: "",
    selected: null,
    tab: "resumen",
    list: false,
    category: "all",
    govCategory: "all",
    recordQuery: "",
  };
  const colors = [
    "#457b59",
    "#dda84b",
    "#a86a55",
    "#718cb2",
    "#8a7599",
    "#a3a967",
    "#629995",
    "#b88773",
    "#9c8b70",
    "#b1bdac",
  ];
  const parties = [
    ...new Set(people.map((person) => person.party || "Sin dato verificado")),
  ].sort((a, b) => a.localeCompare(b, "es"));
  const colorFor = (party) =>
    colors[
      Math.max(0, parties.indexOf(party || "Sin dato verificado")) %
        colors.length
    ];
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
  const byChamber = () =>
    people.filter((person) => person.chamber === state.chamber);
  const matchesPerson = (person) =>
    (!state.query ||
      normalize(
        `${person.name} ${person.party || ""} ${person.region || ""}`,
      ).includes(normalize(state.query))) &&
    (!state.party || person.party === state.party);
  function selectPerson(person) {
    state.selected = person;
    state.tab = "resumen";
    renderPeople();
    renderProfile();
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
    let offset = 0;
    if (state.chamber === "camara" && coverage.roomSeats?.length) {
      const mapped = sorted.filter((person) => person.seat);
      for (const person of mapped) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "seat";
        button.classList.toggle("selected", person === state.selected);
        button.classList.toggle("filtered", !matchesPerson(person));
        button.style.left = `${4 + 0.92 * person.seat.x}%`;
        button.style.top = `${4 + 0.92 * person.seat.y}%`;
        button.style.setProperty("--seat-color", colorFor(person.party));
        button.style.width = "14px";
        button.style.height = "14px";
        button.style.borderWidth = "2px";
        button.setAttribute(
          "aria-label",
          `${person.name}, ${person.party || "partido sin dato verificado"}`,
        );
        button.addEventListener("click", () => selectPerson(person));
        chart.append(button);
      }
    } else
      rows.forEach((count, row) => {
        const step = rows.length <= 1 ? 0 : row / (rows.length - 1);
        const rx = 17 + step * 30,
          ry = 23 + step * 66;
        for (let index = 0; index < count; index++) {
          const person = sorted[offset++];
          const angle =
            count === 1
              ? Math.PI / 2
              : Math.PI - (index / (count - 1)) * Math.PI;
          const button = document.createElement("button");
          button.type = "button";
          button.className = "seat";
          button.classList.toggle("selected", person === state.selected);
          button.classList.toggle("filtered", !matchesPerson(person));
          button.style.left = `${50 + rx * Math.cos(angle)}%`;
          button.style.top = `${95 - ry * Math.sin(angle)}%`;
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
        }
      });
    const isPhysical = state.chamber === "camara" && coverage.roomSeats?.length;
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
    el("hemicycle-wrap").hidden = state.list;
    list.hidden = !state.list;
    el("view-toggle").setAttribute("aria-pressed", String(state.list));
    el("view-toggle").lastElementChild.textContent = state.list
      ? "Ver hemiciclo"
      : "Ver listado";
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
      ? `<img class="profile-photo" src="${escape(person.photo)}" alt="" loading="lazy" onerror="this.hidden=true;this.nextElementSibling.hidden=false"><span class="avatar" hidden>${escape(initials)}</span>`
      : `<span class="avatar" aria-hidden="true">${escape(initials)}</span>`;
    const tab = state.tab;
    const attendance = person.attendance || [],
      votes = person.votes || [];
    let content = "";
    if (tab === "resumen")
      content = `<p>${escape(person.role || `Perfil de ${chamberName(person)} para el período 2026–2030.`)}</p><p>Consulta los registros originales para conocer su actividad y el contexto de cada decisión.</p>${sourceLink(person.source, "Consultar perfil o fuente")}`;
    if (tab === "asistencia") {
      const counts = (status) =>
        attendance.filter((item) => item.status === status).length;
      const dates = attendance
        .map((item) => item.date)
        .filter(Boolean)
        .sort();
      const totals =
        person.chamber === "senado"
          ? `${counts("Asistió")} asistencias · ${counts("No asistió")} ausencias sin dato de excusa`
          : `${counts("Asistió")} asistencias · ${counts("Sin excusa")} sin excusa · ${counts("Con excusa")} con excusa`;
      content = attendance.length
        ? `<p><strong>${totals}</strong></p><p>Sesiones plenarias registradas del ${escape(date(dates[0]))} al ${escape(date(dates[dates.length - 1]))}. Selección procesada del archivo oficial.</p><div class="profile-records" tabindex="0" aria-label="Registros de asistencia">${attendance.map((item) => `<p>${escape(date(item.date))} · ${escape(item.status === "No asistió" ? "No asistió (sin dato de excusa)" : item.status || "Estado registrado")} ${item.source ? sourceLink(item.source, "Fuente") : ""}</p>`).join("")}</div>`
        : `<p><strong>Sin datos procesados</strong></p><p>Consulta los registros oficiales de asistencia disponibles para esta corporación.</p>${sourceLink(person.chamber === "camara" ? "https://www.camara.gov.co/transparencia/datos-abiertos/seccion-de-datos-abiertos/asistencia-honorables-representantes-a-las-sesiones-plenarias/" : "https://app.senado.gov.co/open_data/", "Consultar asistencia")}`;
    }
    if (tab === "votos")
      content = votes.length
        ? `<p><strong>${votes.length} registros de proyectos y sesión procesados</strong></p><div class="profile-records" tabindex="0" aria-label="Registros de votaciones">${votes.map((item) => `<p><strong>${escape(item.title)}</strong><br>${escape(date(item.date))} · ${escape(item.choice || "Ver fuente")} ${item.source ? sourceLink(item.source, "Fuente") : ""}</p>`).join("")}</div>`
        : `<p><strong>Sin datos procesados</strong></p><p>El historial de votaciones está pendiente de incorporación y verificación en esta ficha.</p>${sourceLink(person.chamber === "senado" ? "https://app.senado.gov.co/open_data/" : "https://www.camara.gov.co/", "Consultar datos oficiales")}`;
    profile.innerHTML = `<div class="profile-top">${portrait}<div><span class="profile-tag">${escape(chamberName(person))}</span><h4 class="profile-name">${escape(person.name)}</h4><div class="profile-party">${escape(person.party || "Partido sin dato verificado")}</div></div></div><div class="profile-facts"><div class="fact"><small>Corporación</small><strong>${escape(chamberName(person))}</strong></div><div class="fact"><small>Circunscripción</small><strong>${escape(person.region || "Sin dato verificado")}</strong></div></div><div class="profile-tabs" role="group" aria-label="Información del perfil"><button type="button" data-tab="resumen" class="${tab === "resumen" ? "active" : ""}">Resumen</button><button type="button" data-tab="asistencia" class="${tab === "asistencia" ? "active" : ""}">Asistencia</button><button type="button" data-tab="votos" class="${tab === "votos" ? "active" : ""}">Votos</button></div><div class="profile-panel">${content}</div><div class="profile-actions"><a href="${validUrl(person.source)}" target="_blank" rel="noopener noreferrer">Ver fuente oficial</a><button type="button" id="share-person">Compartir perfil</button></div>`;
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
      try {
        await navigator.clipboard.writeText(url.href);
        toast("Enlace copiado");
      } catch {
        prompt("Copia este enlace para compartir", url.href);
      }
    });
  }
  function renderRecords() {
    const records = (data.records || [])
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
            `${item.title} ${item.subtitle || ""} ${item.detail || ""}`,
          ).includes(normalize(state.recordQuery)),
      );
    el("records").innerHTML = records.length
      ? records
          .map(
            (item) =>
              `<article class="record-card"><span class="record-type">${escape(categoryNames[item.category] || item.category)} ${item.status ? `· ${escape(item.status)}` : ""}</span><h3>${escape(item.title)}</h3><p>${escape(item.subtitle || "")}</p><details><summary>Ver contexto</summary><p>${escape(item.detail || "Consulta el documento oficial para conocer los detalles.")}</p></details><div class="record-meta"><span>${escape(date(item.date) || item.agency || "Fuente oficial")}</span>${sourceLink(item.source, "Ver fuente")}</div></article>`,
          )
          .join("")
      : '<p class="empty">No hay registros para estos filtros.</p>';
    document
      .querySelectorAll("[data-category]")
      .forEach((button) =>
        button.classList.toggle(
          "active",
          button.dataset.category === state.category,
        ),
      );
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
          `<article class="record-card gov-record"><span class="record-type">${escape(categoryNames[item.category])} ${item.status ? `· ${escape(item.status)}` : ""}</span><h3>${escape(item.title)}</h3><p>${escape(item.subtitle || "")}</p>${item.metrics?.length ? `<div class="metric-row">${item.metrics.map((metric) => `<div><strong>${escape(metric.value)}</strong><small>${escape(metric.label)}</small></div>`).join("")}</div>` : ""}<details><summary>Ver contexto</summary><p>${escape(item.detail || "")}</p></details><div class="record-meta"><span>${escape(item.agency || "Fuente oficial")}${item.date ? ` · ${escape(date(item.date))}` : ""}</span>${sourceLink(item.source, "Ver fuente")}</div></article>`,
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
  document.querySelectorAll("[data-chamber]").forEach((button) =>
    button.addEventListener("click", () => {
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
  el("view-toggle").addEventListener("click", () => {
    state.list = !state.list;
    renderPeople();
  });
  document.querySelectorAll("[data-category]").forEach((button) =>
    button.addEventListener("click", () => {
      state.category = button.dataset.category;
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
    renderRecords();
  });
  const dialog = el("search-dialog");
  el("open-search").addEventListener("click", () => {
    dialog.showModal();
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
    if (query.length < 2) return;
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
    if (!matches.length && !records.length)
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
  const selectedId = new URLSearchParams(location.search).get("persona");
  const deepLinkPerson = people.find((person) => person.id === selectedId);
  if (deepLinkPerson) {
    state.selected = deepLinkPerson;
    state.chamber = deepLinkPerson.chamber;
  }
  renderPeople();
  renderProfile();
  renderRecords();
  renderGovernment();
  renderSources();
})();
