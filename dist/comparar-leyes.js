(() => {
  "use strict";

  const normalize = (value) => String(value || "")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("es").replace(/[^a-z0-9]+/g, " ").trim();

  function authorMatches(authors, person) {
    const name = normalize(person.name);
    if (!name || name.split(" ").length < 2) return false;
    const words = name.split(" ");
    const text = normalize(Array.isArray(authors) ? authors.join(", ") : authors);
    if (` ${text} `.includes(` ${name} `)) return true;
    if (words.length < 3) return false;
    const tokens = text.split(" ");
    const signature = [...words].sort().join(" ");
    return tokens.some((_, index) =>
      tokens.slice(index, index + words.length).sort().join(" ") === signature);
  }

  function stageOf(status) {
    const value = normalize(status);
    if (value === "ley") return "ley";
    if (/\b(sancion presidencial|pendiente enviar a sancion|enviado a sancion|remitido a sancion)\b/.test(value)) return "aprobado";
    if (/\b(sancionado|sancionada|ley de la republica|convertido en ley|convertida en ley)\b/.test(value)) return "ley";
    if (/\b(aprobado|aprobada)\b/.test(value) &&
        /\b(ultimo debate|cuarto debate|plenaria de senado y camara|ambas camaras|conciliacion aprobada)\b/.test(value)) return "aprobado";
    return "trámite";
  }

  function numberKey(number, chamber) {
    const match = String(number || "").match(/(\d+)\s*[/–-]\s*(\d{4}|\d{2})/);
    if (!match) return "";
    const year = match[2].length === 2 ? `20${match[2]}` : match[2];
    return `${chamber}:${Number(match[1])}:${year}`;
  }

  async function load(selectedPeople = []) {
    const documented = await fetch("proyectos-data.json", { cache: "no-cache" })
      .then((response) => response.ok ? response.json() : Promise.reject(new Error("Catálogo documental no disponible")))
      .catch(() => ({ projects: [], retrievedAt: null }));
    // Sin servidor local (sitio publicado), se usa la copia diaria del catálogo de la legislatura.
    let published = null;
    const publishedCatalog = async (chamber) => {
      if (!published) published = fetch("proyectos-catalogo.json", { signal: AbortSignal.timeout(30000) })
        .then((r) => { if (!r.ok) throw new Error("Catálogo no disponible"); return r.json(); });
      const all = await published;
      const part = all && all[chamber];
      if (!part || !Array.isArray(part.items)) throw new Error("Catálogo incompleto");
      const total = Number.isFinite(part.total) ? part.total : part.items.length;
      return { ...part, total, hasMore: part.items.length < total, legislature: all.legislature, latestAt: null, state: "cached", stale: false };
    };
    const catalogs = await Promise.all(["camara", "senado"].map(async (chamber) => {
      try {
        const response = await fetch(`/api/curul/comparar/proyectos/${chamber}`, {
          signal: AbortSignal.timeout(60000)
        });
        if (!response.ok) throw new Error("Catálogo no disponible");
        const data = await response.json();
        if (!Array.isArray(data.items)) throw new Error("Catálogo incompleto");
        return data;
      } catch {
        try { return await publishedCatalog(chamber); } catch { return null; }
      }
    }));
    const people = new Map();
    await Promise.all(selectedPeople.map(async (person) => {
      const matches = [];
      let available = 0;
      let stale = false;
      const coverageNotes = [];
      let checkedAt = null;
      const sources = new Set();
      for (const [index, chamber] of ["camara", "senado"].entries()) {
        try {
          const catalog = catalogs[index];
          if (catalog) {
            available += 1;
            checkedAt = !checkedAt || catalog.checkedAt > checkedAt ? catalog.checkedAt : checkedAt;
            if (catalog.source) sources.add(catalog.source);
            if (catalog.stale || catalog.state === "cached") {
              stale = true;
              coverageNotes.push(`${chamber === "camara" ? "Cámara" : "Senado"}: copia guardada`);
            }
            if (catalog.hasMore) coverageNotes.push(`${chamber === "camara" ? "Cámara" : "Senado"}: catálogo incompleto`);
            for (const item of catalog.items) {
              if (!authorMatches(item.author, person)) continue;
              matches.push({
                title: item.title, number: item.number || item.otherNumber || "",
                keys: [numberKey(item.number, chamber), numberKey(item.otherNumber, chamber === "camara" ? "senado" : "camara")].filter(Boolean),
                status: item.state || "Estado no informado", url: item.url,
                date: item.date || null, stage: stageOf(item.state)
              });
            }
            continue;
          }
          coverageNotes.push(`${chamber === "camara" ? "Cámara" : "Senado"}: búsqueda parcial`);
          for (let page = 1; page <= 3; page += 1) {
            const data = await window.CURUL_PROJECTS_LIVE.load({ chamber, query: person.name, page });
            if (page === 1) available += 1;
            if (data.state === "cached") stale = true;
            checkedAt = !checkedAt || data.checkedAt > checkedAt ? data.checkedAt : checkedAt;
            if (data.source) sources.add(data.source);
            for (const item of data.items) {
              if (!authorMatches(item.author, person)) continue;
              matches.push({
                title: item.title, number: item.number || item.otherNumber || "",
                keys: [numberKey(item.number, chamber), numberKey(item.otherNumber, chamber === "camara" ? "senado" : "camara")].filter(Boolean),
                status: item.state || "Estado no informado", url: item.url,
                date: item.date || null, stage: stageOf(item.state)
              });
            }
            if (!data.hasMore) break;
          }
        } catch {
          coverageNotes.push(`${chamber === "camara" ? "Cámara" : "Senado"}: consulta no disponible`);
        }
      }
      for (const item of documented.projects || []) {
        if (!authorMatches(item.authors, person)) continue;
        const now = new Date();
        const currentYear = now.getFullYear() - (now.getMonth() < 6 || (now.getMonth() === 6 && now.getDate() < 20) ? 1 : 0);
        const docYears = `${item.number || ""} ${item.houseNumber || ""} ${item.senateNumber || ""}`;
        if (!docYears.includes(String(currentYear)) && !docYears.includes(String(currentYear + 1))) continue;
        const status = typeof item.status === "string" ? item.status : item.status?.label;
        matches.push({
          title: item.title, number: item.number || "", status: status || "Estado no informado",
          keys: [numberKey(item.houseNumber, "camara"), numberKey(item.senateNumber, "senado")].filter(Boolean),
          url: item.status?.url || item.sources?.[0]?.url || "",
          date: item.status?.date || null, stage: stageOf(status)
        });
      }
      const unique = [];
      const rank = { "trámite": 0, aprobado: 1, ley: 2 };
      for (const item of matches) {
        const existing = unique.find((entry) => normalize(entry.title) === normalize(item.title) ||
          item.keys?.some((key) => entry.keys?.includes(key)));
        if (!existing) unique.push(item);
        else {
          existing.keys = [...new Set([...(existing.keys || []), ...(item.keys || [])])];
          if (rank[item.stage] > rank[existing.stage]) {
            existing.stage = item.stage;
            existing.status = item.status;
            existing.url = item.url;
          }
        }
      }
      const projects = unique;
      people.set(person.id, {
        projects, count: projects.length,
        approvedCount: projects.filter((item) => item.stage === "aprobado" || item.stage === "ley").length,
        partial: true, failed: available === 0 && !documented.retrievedAt,
        stale, coverageNotes, checkedAt, sources: [...sources]
      });
    }));
    return {
      people,
      updatedAt: [...people.values()].map((item) => item.checkedAt).filter(Boolean).sort().at(-1) || documented.retrievedAt,
      sources: ["https://www.camara.gov.co/proyectos-de-ley/", "https://leyes.senado.gov.co/"],
      note: "Catálogos oficiales de la legislatura actual y fichas documentadas. Solo incluye autorías expresamente identificadas; la ausencia de resultados no indica que no haya presentado proyectos."
    };
  }

  window.CURUL_COMPARAR_LEYES = { load };
})();
