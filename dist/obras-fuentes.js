(() => {
  "use strict";

  const base = "https://www.datos.gov.co";
  const ttl = 30 * 60 * 1000;
  const key = "curul.obras.fuentes.v1";
  const pageSize = 500;
  const maxPages = 20;
  const ids = (works) => works.map((work) => String(work.bpin)).filter((id) => /^\d{8,20}$/.test(id));
  const quote = (value) => `'${String(value).replace(/'/g, "''")}'`;
  const num = (value) => value === null || value === undefined || value === "" || !Number.isFinite(Number(value)) ? null : Number(value);

  function saved() {
    try { return JSON.parse(localStorage.getItem(key) || "{}"); } catch { return {}; }
  }

  function store(name, value) {
    try {
      const cache = saved();
      cache[name] = { savedAt: Date.now(), value };
      localStorage.setItem(key, JSON.stringify(cache));
    } catch { /* The current response can still be displayed. */ }
  }

  async function request(url) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 18000);
    try {
      const response = await fetch(url, { signal: controller.signal, headers: { Accept: "application/json" } });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return await response.json();
    } finally { clearTimeout(timer); }
  }

  async function rows(dataset, params) {
    const url = new URL(`/resource/${dataset}.json`, base);
    Object.entries(params).forEach(([name, value]) => url.searchParams.set(name, String(value)));
    const result = await request(url);
    if (!Array.isArray(result)) throw new Error("Formato inesperado de la fuente");
    return result;
  }

  async function metadata(dataset) {
    try {
      const result = await request(`${base}/api/views/${dataset}.json`);
      return Number.isFinite(Number(result.rowsUpdatedAt)) ? new Date(Number(result.rowsUpdatedAt) * 1000).toISOString() : null;
    } catch { return null; }
  }

  async function cached(name, loader, force) {
    const entry = saved()[name];
    const valid = entry && Number.isFinite(entry.savedAt) && entry.savedAt <= Date.now() && entry.value;
    if (!force && valid && Date.now() - entry.savedAt < ttl) return { ...entry.value, state: "cached" };
    try {
      const value = await loader();
      store(name, value);
      return { ...value, state: "live" };
    } catch (error) {
      if (valid) return { ...entry.value, state: "cached" };
      throw error;
    }
  }

  async function budgets(works, force = false) {
    const bpins = ids(works);
    if (!bpins.length || !window.inversionFuentes) throw new Error("No se encontró el corte SIIF");
    const summary = await window.inversionFuentes.resumen({ force });
    const { year, month } = summary.cut || {};
    if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) throw new Error("Corte inválido");
    return cached(`siif:${year}:${month}:${bpins.join(",")}`, async () => {
      const result = await rows("f85n-h38d", {
        $select: "bpin,sum(apropiacion_inicial::number) as inicial,sum(apropiacion_vigente::number) as vigente,sum(pago::number) as pagos",
        $where: `vigencia_id=${quote(year)} AND periodo_id=${quote(month)} AND tipo_gasto='C' AND tipo_presupuesto_id='1' AND bpin in (${bpins.map(quote).join(",")})`,
        $group: "bpin", $order: "bpin ASC", $limit: bpins.length,
      });
      if (result.some((row) => !bpins.includes(row.bpin) || num(row.inicial) === null || num(row.vigente) === null || num(row.pagos) === null)) throw new Error("Registros SIIF incompletos");
      return { cut: { year, month }, rows: result, updatedAt: summary.updatedAt || null, checkedAt: new Date().toISOString() };
    }, force);
  }

  async function progress(works, force = false) {
    const bpins = ids(works);
    return cached(`avance:${bpins.join(",")}`, async () => {
      const [result, updatedAt] = await Promise.all([
        rows("7mxf-bp6x", { $select: "bpin,avancefisico,valorvigente,horizonte", $where: `bpin in (${bpins.map(quote).join(",")})`, $order: "bpin ASC", $limit: bpins.length * 5 }),
        metadata("7mxf-bp6x"),
      ]);
      if (result.some((row) => !bpins.includes(row.bpin)) || new Set(result.map((row) => row.bpin)).size !== result.length) throw new Error("La fuente contiene identificadores repetidos");
      return { rows: result, updatedAt, checkedAt: new Date().toISOString() };
    }, force);
  }

  async function contracts(works, year, force = false) {
    const bpins = ids(works);
    if (!Number.isInteger(year) || year < 2000 || year > 2200) throw new Error("Vigencia inválida");
    return cached(`contratos:${year}:${bpins.join(",")}`, async () => {
      const all = [];
      let incomplete = false;
      const updated = metadata("uwns-mbwd");
      for (let page = 0; page < maxPages; page += 1) {
        const batch = await rows("uwns-mbwd", {
          $select: "bpin,proveedor,estadocontrato,referenciacontrato,valorcontrato,urlproceso,objetodelcontrato,vigenciacontrato",
          $where: `bpin in (${bpins.map(quote).join(",")}) AND tipoproyecto='PGN' AND vigenciacontrato=${quote(year)}`,
          $order: "bpin ASC,referenciacontrato ASC,urlproceso ASC,:id ASC", $limit: pageSize, $offset: page * pageSize,
        });
        if (batch.some((row) => !bpins.includes(row.bpin) || String(row.vigenciacontrato) !== String(year))) throw new Error("Relaciones fuera de la consulta");
        all.push(...batch);
        if (batch.length < pageSize) break;
        if (page === maxPages - 1) incomplete = true;
      }
      return { rows: all, year, incomplete, updatedAt: await updated, checkedAt: new Date().toISOString() };
    }, force);
  }

  window.obrasFuentes = { budgets, progress, contracts };
})();
