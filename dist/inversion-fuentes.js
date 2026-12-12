(() => {
  "use strict";

  const API = "https://www.datos.gov.co";
  const CACHE_KEY = "curul.inversion.cache.v1";
  const CACHE_TTL = 30 * 60 * 1000;
  const MAX_CACHE_ENTRIES = 36;
  const REQUEST_TIMEOUT = 18000;
  const SIIF = "f85n-h38d";
  const PROJECTS = "7mxf-bp6x";
  const PLANS = "dwc2-8ut7";
  const MAX_CANDIDATES = 200;

  const isObject = (value) => !!value && typeof value === "object" && !Array.isArray(value);
  const numberOrNull = (value) => {
    if (value === null || value === undefined || value === "") return null;
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
  };
  const sqlString = (value) => `'${String(value).replace(/'/g, "''")}'`;
  const pageSize = (value) => Math.max(1, Math.min(50, Math.floor(Number(value) || 10)));
  const pageOffset = (value) => Math.max(0, Math.min(10000, Math.floor(Number(value) || 0)));
  const cleanSearch = (value) => String(value || "").trim().replace(/[\u0000-\u001f%_]/g, " ").slice(0, 100).trim();
  const validBpin = (value) => /^[0-9][A-Za-z0-9]{9,23}$/.test(String(value || ""));
  const validCut = (cut) => isObject(cut) && Number.isInteger(cut.year) && cut.year >= 2000 && cut.year <= 2200 && Number.isInteger(cut.month) && cut.month >= 1 && cut.month <= 12;
  const stamp = () => new Date().toISOString();

  function abortError() {
    return new DOMException("Consulta cancelada", "AbortError");
  }

  function ensureNotAborted(signal) {
    if (signal?.aborted) throw abortError();
  }

  async function fetchJson(url, signal) {
    ensureNotAborted(signal);
    const controller = new AbortController();
    const onAbort = () => controller.abort();
    signal?.addEventListener("abort", onAbort, { once: true });
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT);
    try {
      const response = await fetch(url, { signal: controller.signal, headers: { Accept: "application/json" } });
      if (!response.ok) throw new Error(`La fuente respondió ${response.status}`);
      return await response.json();
    } catch (error) {
      if (signal?.aborted) throw abortError();
      if (controller.signal.aborted) throw new Error("La fuente tardó demasiado en responder");
      throw error;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
    }
  }

  function resourceUrl(dataset, params) {
    const url = new URL(`/resource/${dataset}.json`, API);
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== null) url.searchParams.set(key, String(value));
    }
    return url.href;
  }

  async function query(dataset, params, signal) {
    const rows = await fetchJson(resourceUrl(dataset, params), signal);
    if (!Array.isArray(rows) || rows.some((row) => !isObject(row))) throw new Error("La fuente devolvió un formato inesperado");
    return rows;
  }

  async function updatedAt(dataset, signal) {
    try {
      const metadata = await fetchJson(`${API}/api/views/${dataset}.json`, signal);
      const seconds = numberOrNull(metadata?.rowsUpdatedAt);
      return seconds && seconds > 0 ? new Date(seconds * 1000).toISOString() : null;
    } catch (error) {
      ensureNotAborted(signal);
      return null;
    }
  }

  function readCache() {
    try {
      const entries = JSON.parse(localStorage.getItem(CACHE_KEY) || "{}");
      return isObject(entries) ? entries : {};
    } catch {
      return {};
    }
  }

  function writeCache(key, value) {
    try {
      const entries = readCache();
      entries[key] = { savedAt: Date.now(), value };
      const newest = Object.entries(entries)
        .filter(([, entry]) => isObject(entry) && Number.isFinite(entry.savedAt))
        .sort((a, b) => b[1].savedAt - a[1].savedAt)
        .slice(0, MAX_CACHE_ENTRIES);
      localStorage.setItem(CACHE_KEY, JSON.stringify(Object.fromEntries(newest)));
    } catch {
      // The live result remains usable when browser storage is unavailable or full.
    }
  }

  async function initialSnapshot(section, validate, signal) {
    try {
      const data = await fetchJson(new URL("inversion-inicial.json", document.baseURI), signal);
      const value = data?.[section];
      return validate(value) ? value : null;
    } catch (error) {
      ensureNotAborted(signal);
      return null;
    }
  }

  async function cachedRequest({ key, load, validate, snapshot, signal, force }) {
    ensureNotAborted(signal);
    const entry = readCache()[key];
    const cached = entry && Number.isFinite(entry.savedAt) && entry.savedAt <= Date.now() && validate(entry.value) ? entry : null;
    if (!force && cached && Date.now() - cached.savedAt < CACHE_TTL) return { ...cached.value, state: "cached" };
    try {
      const value = await load();
      ensureNotAborted(signal);
      if (!validate(value)) throw new Error("La fuente devolvió datos incompletos");
      writeCache(key, value);
      return { ...value, state: "live" };
    } catch (error) {
      ensureNotAborted(signal);
      if (cached) return { ...cached.value, state: "cached" };
      if (snapshot) {
        const value = await snapshot();
        if (value && validate(value)) return { ...value, state: "snapshot" };
      }
      throw error;
    }
  }

  function latestClosedMonth() {
    const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Bogota", year: "numeric", month: "2-digit" }).formatToParts(new Date());
    const year = Number(parts.find((part) => part.type === "year")?.value);
    const month = Number(parts.find((part) => part.type === "month")?.value);
    return month === 1 ? { year: year - 1, month: 12 } : { year, month: month - 1 };
  }

  function budgetWhere(cut) {
    if (!validCut(cut)) throw new Error("Corte presupuestal inválido");
    return `vigencia_id=${sqlString(cut.year)} AND periodo_id=${sqlString(cut.month)} AND tipo_gasto='C' AND tipo_presupuesto_id='1'`;
  }

  async function findCut(signal) {
    const closed = latestClosedMonth();
    for (let year = closed.year; year >= closed.year - 2; year -= 1) {
      const maxMonth = year === closed.year ? closed.month : 12;
      const rows = await query(SIIF, {
        $select: "periodo_id",
        $where: `vigencia_id=${sqlString(year)} AND tipo_gasto='C' AND tipo_presupuesto_id='1' AND periodo_id::number >= 1 AND periodo_id::number <= ${maxMonth}`,
        $order: "periodo_id::number DESC",
        $limit: 1,
      }, signal);
      if (rows.length) {
        const cut = { year, month: Number(rows[0].periodo_id) };
        if (!validCut(cut) || cut.month > maxMonth) throw new Error("La fuente informó un corte inválido");
        return cut;
      }
    }
    throw new Error("No se encontró un corte presupuestal publicado");
  }

  function validSummary(value) {
    return isObject(value) && validCut(value.cut) && Array.isArray(value.sectors) && value.sectors.length > 0 && value.sectors.every((row) => isObject(row) && typeof row.name === "string" && row.name && Number.isFinite(row.budget) && Number.isFinite(row.paid) && (row.initial == null || Number.isFinite(row.initial)));
  }

  async function resumen(options = {}) {
    const { signal, force = false } = options;
    return cachedRequest({
      key: "resumen", signal, force, validate: validSummary,
      snapshot: () => initialSnapshot("resumen", validSummary, signal),
      load: async () => {
        const cut = await findCut(signal);
        const [rows, updated] = await Promise.all([
          query(SIIF, {
            $select: "sector,sum(apropiacion_inicial::number) as inicial,sum(apropiacion_vigente::number) as vigente,sum(pago::number) as pagos",
            $where: `${budgetWhere(cut)} AND sector is not null`,
            $group: "sector", $order: "vigente DESC,sector ASC", $limit: 200,
          }, signal),
          updatedAt(SIIF, signal),
        ]);
        const sectors = rows.map((row) => ({ name: row.sector, initial: numberOrNull(row.inicial), budget: numberOrNull(row.vigente), paid: numberOrNull(row.pagos) }));
        return { cut, sectors, updatedAt: updated, checkedAt: stamp() };
      },
    });
  }

  function validProjects(value) {
    return isObject(value) && validCut(value.cut) && Array.isArray(value.items) && value.items.every((item) => isObject(item) && validBpin(item.bpin) && typeof item.title === "string" && typeof item.sector === "string" && Number.isFinite(item.budget) && Number.isFinite(item.paid));
  }

  function projectUrl(bpin) {
    return `https://mapainversiones.dnp.gov.co/Home/FichaProyectosMenuAllUsers?Bpin=${encodeURIComponent(bpin)}`;
  }

  async function projectNames(bpins, signal) {
    if (!bpins.length) return new Map();
    try {
      const rows = await query(PROJECTS, {
        $select: "bpin,nombreproyecto",
        $where: `bpin in (${bpins.map(sqlString).join(",")})`,
        $order: "bpin ASC,nombreproyecto ASC", $limit: Math.min(1000, bpins.length * 5),
      }, signal);
      const names = new Map();
      for (const row of rows) if (validBpin(row.bpin) && typeof row.nombreproyecto === "string" && row.nombreproyecto && !names.has(row.bpin)) names.set(row.bpin, row.nombreproyecto);
      return names;
    } catch (error) {
      ensureNotAborted(signal);
      return new Map();
    }
  }

  async function candidateProjects(text, signal) {
    if (validBpin(text)) return { ids: [text], names: new Map(), limited: false };
    const words = text.toLocaleUpperCase("es").split(/\s+/).filter((word) => word.length >= 2).slice(0, 6);
    if (!words.length) throw new Error("Escribe al menos dos caracteres para buscar");
    const rows = await query(PROJECTS, {
      $select: "bpin,nombreproyecto", $where: `bpin is not null AND ${words.map((word) => `upper(nombreproyecto) like ${sqlString(`%${word}%`)}`).join(" AND ")}`,
      $order: "bpin ASC,nombreproyecto ASC", $limit: MAX_CANDIDATES + 1,
    }, signal);
    const names = new Map();
    for (const row of rows.slice(0, MAX_CANDIDATES)) if (validBpin(row.bpin) && typeof row.nombreproyecto === "string" && row.nombreproyecto && !names.has(row.bpin)) names.set(row.bpin, row.nombreproyecto);
    return { ids: [...names.keys()], names, limited: rows.length > MAX_CANDIDATES };
  }

  async function proyectos(options = {}) {
    const { cut, signal, force = false } = options;
    if (!validCut(cut)) throw new Error("Primero selecciona un corte válido");
    const sector = String(options.sector || "").trim().slice(0, 160);
    const text = cleanSearch(options.query);
    const offset = pageOffset(options.offset);
    const limit = pageSize(options.limit);
    const key = `proyectos:${JSON.stringify({ cut, sector, text, offset, limit })}`;
    return cachedRequest({
      key, signal, force, validate: validProjects,
      snapshot: !sector && !text ? async () => {
        const data = await initialSnapshot("proyectos", validProjects, signal);
        if (!data || data.cut.year !== cut.year || data.cut.month !== cut.month || offset >= data.items.length) return null;
        return { ...data, items: data.items.slice(offset, offset + limit), hasMore: offset + limit < data.items.length, limited: true };
      } : null,
      load: async () => {
        const candidates = text ? await candidateProjects(text, signal) : null;
        if (candidates && !candidates.ids.length) return { cut, items: [], hasMore: false, limited: candidates.limited, checkedAt: stamp() };
        let where = `${budgetWhere(cut)} AND bpin is not null AND length(bpin) >= 10 AND sector is not null`;
        if (sector) where += ` AND sector=${sqlString(sector)}`;
        if (candidates) where += ` AND bpin in (${candidates.ids.map(sqlString).join(",")})`;
        const rows = await query(SIIF, {
          $select: "bpin,sector,sum(apropiacion_inicial::number) as inicial,sum(apropiacion_vigente::number) as vigente,sum(pago::number) as pagos",
          $where: where, $group: "bpin,sector", $order: "vigente DESC,bpin ASC,sector ASC", $limit: limit + 1, $offset: offset,
        }, signal);
        const selected = rows.slice(0, limit);
        if (selected.some((row) => !validBpin(row.bpin))) throw new Error("La fuente informó un identificador de proyecto inválido");
        const names = candidates?.names.size ? candidates.names : await projectNames(selected.map((row) => row.bpin), signal);
        const items = selected.map((row) => ({
          bpin: row.bpin, title: names.get(row.bpin) || `Proyecto BPIN ${row.bpin}`,
          sector: row.sector, initial: numberOrNull(row.inicial), budget: numberOrNull(row.vigente), paid: numberOrNull(row.pagos), url: projectUrl(row.bpin),
        }));
        return { cut, items, hasMore: rows.length > limit, limited: !!candidates?.limited, checkedAt: stamp() };
      },
    });
  }

  function validPlans(value) {
    return isObject(value) && Array.isArray(value.items) && value.items.length > 0 && value.items.every((item) => isObject(item) && typeof item.name === "string" && item.name && Number.isFinite(item.count));
  }

  async function planes(options = {}) {
    const { signal, force = false } = options;
    return cachedRequest({
      key: "planes", signal, force, validate: validPlans,
      snapshot: () => initialSnapshot("planes", validPlans, signal),
      load: async () => {
        const [rows, updated] = await Promise.all([
          query(PLANS, {
            $select: "nombreplandesarrollo,count(*) as indicadores", $where: "tipoplandesarrollo='Nacional' AND nombreplandesarrollo is not null",
            $group: "nombreplandesarrollo", $order: "nombreplandesarrollo ASC", $limit: 200,
          }, signal),
          updatedAt(PLANS, signal),
        ]);
        return { items: rows.map((row) => ({ name: row.nombreplandesarrollo, count: numberOrNull(row.indicadores) })), updatedAt: updated, checkedAt: stamp() };
      },
    });
  }

  function validIndicators(value) {
    return isObject(value) && Array.isArray(value.items) && value.items.every((item) => isObject(item) && typeof item.name === "string");
  }

  async function indicadores(options = {}) {
    const { signal, force = false } = options;
    const plan = String(options.plan || "").trim().slice(0, 250);
    if (!plan) throw new Error("Selecciona un plan de desarrollo");
    const text = cleanSearch(options.query);
    const offset = pageOffset(options.offset);
    const limit = pageSize(options.limit);
    const key = `indicadores:${JSON.stringify({ plan, text, offset, limit })}`;
    return cachedRequest({
      key, signal, force, validate: validIndicators,
      load: async () => {
        let where = `tipoplandesarrollo='Nacional' AND nombreplandesarrollo=${sqlString(plan)} AND nombreindicador is not null`;
        if (text) where += ` AND upper(nombreindicador) like ${sqlString(`%${text.toLocaleUpperCase("es")}%`)}`;
        const rows = await query(PLANS, {
          $select: "nombreindicador,descripcionnivelplandesarrollo,unidadmedida,valormeta,avance,porcentajeavance",
          $where: where, $order: "nombreindicador ASC,descripcionnivelplandesarrollo ASC,unidadmedida ASC,:id ASC", $limit: limit + 1, $offset: offset,
        }, signal);
        const items = rows.slice(0, limit).map((row) => ({
          name: row.nombreindicador, line: row.descripcionnivelplandesarrollo || "", unit: row.unidadmedida || "",
          target: numberOrNull(row.valormeta), actual: numberOrNull(row.avance), percent: numberOrNull(row.porcentajeavance),
        }));
        return { items, hasMore: rows.length > limit, checkedAt: stamp() };
      },
    });
  }

  window.inversionFuentes = { resumen, proyectos, planes, indicadores };
})();
