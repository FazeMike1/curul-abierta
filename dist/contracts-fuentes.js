(() => {
  "use strict";

  const HOST = "https://www.datos.gov.co";
  const CONTRACTS = "jbjy-vk9h";
  const CHANGES = "u8cx-r425";
  const ADDITIONS = "cb9c-h8sn";
  const CHAMBERS = { senado: 899999103, camara: 899999098 };
  const COMPANIES = { senado: 701428641, camara: 701337164 };
  const PAGE_SIZE = 2000;
  const TTL = 30 * 60 * 1000;
  const cacheName = "curul-contratos-v2";
  let pending = null;
  let lastSuccess = null;

  const date = (value) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : null;
  const number = (value) => value === null || value === undefined || value === "" || !Number.isFinite(Number(value)) ? null : Number(value);
  const stamp = () => new Date().toISOString();

  function yearInColombia() {
    return Number(new Intl.DateTimeFormat("en", { timeZone: "America/Bogota", year: "numeric" }).format(new Date()));
  }

  async function request(url) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 25000);
    try {
      const response = await fetch(url, { signal: controller.signal, headers: { Accept: "application/json" } });
      if (!response.ok) throw new Error(`La fuente respondió ${response.status}`);
      return await response.json();
    } finally {
      clearTimeout(timer);
    }
  }

  function resource(dataset, parameters) {
    const url = new URL(`/resource/${dataset}.json`, HOST);
    for (const [key, value] of Object.entries(parameters)) url.searchParams.set(key, String(value));
    return url.href;
  }

  async function metadata(dataset) {
    const data = await request(`${HOST}/api/views/${dataset}.json`);
    if (!Number.isFinite(Number(data?.rowsUpdatedAt)) || Number(data.rowsUpdatedAt) <= 0) throw new Error("La fuente no informó su actualización");
    return new Date(Number(data.rowsUpdatedAt) * 1000).toISOString();
  }

  async function count(dataset, where) {
    const rows = await request(resource(dataset, { $select: "count(*) as total", $where: where }));
    const total = Number(rows?.[0]?.total);
    if (!Number.isSafeInteger(total) || total < 0 || total > 100000) throw new Error("La fuente informó un total inválido");
    return total;
  }

  async function allRows(dataset, where, fields) {
    const expected = await count(dataset, where);
    const rows = [];
    while (rows.length < expected) {
      const part = await request(resource(dataset, {
        $select: `${fields}, :id as source_row_id`, $where: where, $order: ":id ASC", $limit: PAGE_SIZE, $offset: rows.length,
      }));
      if (!Array.isArray(part) || !part.length || rows.length + part.length > expected) throw new Error("La consulta quedó incompleta");
      rows.push(...part);
    }
    if (await count(dataset, where) !== expected || new Set(rows.map((row) => row.source_row_id)).size !== expected || rows.some((row) => !row.source_row_id)) {
      throw new Error("Los registros cambiaron durante la consulta");
    }
    return rows;
  }

  function contractFromRow(row, chamber) {
    if (!/^CO1\.PCCNTR\.\d+$/.test(String(row.id_contrato || "")) || !date(row.fecha_de_firma)) throw new Error("Contrato incompleto");
    return {
      id: row.id_contrato, chamber, reference: row.referencia_del_contrato || null,
      object: row.objeto_del_contrato || row.descripcion_del_proceso || null, supplier: row.proveedor_adjudicado || null,
      supplierId: /^\d+$/.test(row.codigo_proveedor) && Number(row.codigo_proveedor) > 0 ? String(row.codigo_proveedor) : null,
      value: number(row.valor_del_contrato), signedOn: date(row.fecha_de_firma), endOn: date(row.fecha_de_fin_del_contrato),
      url: typeof row.urlproceso === "object" ? row.urlproceso?.url || null : row.urlproceso || null,
      status: row.estado_contrato || null, addedDays: number(row.dias_adicionados),
      additions: [], extensions: [], modificationsStatus: "unavailable",
    };
  }


  async function typedAdditions(published, byId) {
    const ids = [...new Set([...published.values()].map(row => String(row.identificador_modificacion)))].sort();
    const groups = [];
    for (let i = 0; i < ids.length; i += 50) groups.push(ids.slice(i, i + 50));
    const results = new Array(groups.length);
    let next = 0;
    async function worker() {
      while (next < groups.length) {
        const index = next++;
        const quoted = groups[index].map(id => "'" + id.replace(/'/g, "''") + "'").join(',');
        const rows = await request(resource(ADDITIONS, {
          $select: 'identificador,id_contrato,tipo,fecharegistro',
          $where: `identificador in (${quoted}) AND tipo in ('Adicion en el valor','Extension')`,
          $limit: PAGE_SIZE,
        }));
        if (!Array.isArray(rows) || rows.length >= PAGE_SIZE || rows.some(row => !row.identificador || !row.id_contrato || !['Adicion en el valor', 'Extension'].includes(row.tipo))) throw new Error('Consulta de tipos incompleta');
        results[index] = rows;
      }
    }
    await Promise.all(Array.from({ length: Math.min(3, groups.length) }, () => worker()));
    const confirmed = new Set();
    const extended = new Set();
    for (const row of results.flat()) {
      const id = String(row.identificador);
      const match = `${row.id_contrato}:${id}`;
      if (!published.has(match) || !byId.has(row.id_contrato)) continue;
      if (row.tipo === "Extension") extended.add(match);
      else confirmed.add(match);
    }
    return {confirmed, extended};
  }

  function explicitIncrease(purpose, total) {
    const text = String(purpose || "").normalize("NFKD").replace(/[^\x00-\x7F]/g, "").toLowerCase().trim().replace(/\s+/g, " ");
    const amounts = [...text.matchAll(/\$\s*(\d{1,3}(?:\.\d{3})+)(?![\d.]|,\d)/g)];
    if (amounts.length !== 2 || !/\badicionar la suma de [a-z /()]{1,180}\$/.test(text)) return null;
    if (!/\belevando el valor total del contrato [a-z /()]{1,220}\$/.test(text)) return null;
    const [delta, final] = amounts.map(match => Number(match[1].replaceAll(".", "")));
    return final === total && delta > 0 && delta < final && !/\b(?:no|sin) adicionar\b/.test(text) ? delta : null;
  }

  function enrichChanges(published, byId, confirmed, extended) {
    const groups = new Map();
    for (const row of published.values()) {
      if (!groups.has(row.id_contrato)) groups.set(row.id_contrato, []);
      groups.get(row.id_contrato).push(row);
    }
    for (const contract of byId.values()) {
      const rows = groups.get(contract.id) || [];
      const versions = new Map();
      for (const row of rows) {
        const version = row.version_anterior_del_contrato;
        versions.set(version, (versions.get(version) || 0) + 1);
      }
      contract.additions = [];
      contract.extensions = [];
      contract.additionsStatus = "complete";
      let previous = null;
      for (const row of rows.sort((a, b) => a.fecha_de_aprobacion.localeCompare(b.fecha_de_aprobacion))) {
        const id = String(row.identificador_modificacion);
        const key = `${contract.id}:${id}`;
        const version = row.version_anterior_del_contrato;
        const priorVersion = previous?.version_anterior_del_contrato;
        const adjacent = previous && version && priorVersion && versions.get(version) === 1 && versions.get(priorVersion) === 1
          && Number(version) === Number(priorVersion) + 1 && row.fecha_de_aprobacion > previous.fecha_de_aprobacion;
        const event = {id, date: date(row.fecha_de_aprobacion)};
        const source = resource(CHANGES, {identificador_modificacion: id});
        const days = number(row.dias_extendidos);
        let priorDays = adjacent ? number(previous.dias_extendidos) : null;
        if (!previous && version === "2" && versions.get(version) === 1) priorDays = 0;
        if (extended.has(key)) contract.extensions.push({...event, basis: "type"});
        else if (days !== null && priorDays !== null && days > priorDays && priorDays >= 0) {
          contract.extensions.push({...event, source, basis: "days", days: days - priorDays});
        }
        const typed = confirmed.has(key);
        let entry;
        if (typed || mentionsAddition(row.proposito_modificacion)) {
          entry = {...event, amount: null, basis: typed ? "type" : "purpose", type: typed ? "adicion_en_valor" : "mencion_en_proposito"};
          contract.additions.push(entry);
        }
        // SECOP reports a version total and cumulative days, not increments.
        const total = number(row.valor_modificacion);
        let before = adjacent ? number(previous.valor_modificacion) : null;
        previous = row;
        if (!total || total < 0) continue;
        const explicit = explicitIncrease(row.proposito_modificacion, total);
        if (before > 0) {
          if (before >= total || (explicit && total - before !== explicit)) continue;
        } else if (explicit) before = total - explicit;
        else continue;
        if (!entry) {
          entry = {...event, basis: "version", type: "incremento_entre_versiones"};
          contract.additions.push(entry);
        }
        Object.assign(entry, {source, amount: total - before, previousValue: before, newValue: total,
          amountBasis: explicit ? "explicit" : "versions"});
      }
    }
  }

  function mentionsAddition(text) {
    const normalized = String(text || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    return [...normalized.matchAll(/\badicion(?:es|ar|ado|ada)?\b/g)].some((match) => !/\b(?:sin|no|ninguna|ningun)\s+(?:\w+\s+){0,3}$/.test(normalized.slice(Math.max(0, match.index - 30), match.index)));
  }

  async function readStored() {
    if (!("indexedDB" in window)) return null;
    return new Promise((resolve) => {
      const opening = indexedDB.open(cacheName, 1);
      opening.onupgradeneeded = () => opening.result.createObjectStore("data");
      opening.onerror = () => resolve(null);
      opening.onsuccess = () => {
        const db = opening.result;
        const tx = db.transaction("data", "readonly");
        const query = tx.objectStore("data").get("latest");
        query.onsuccess = () => resolve(query.result || null);
        query.onerror = () => resolve(null);
        tx.oncomplete = () => db.close();
      };
    });
  }

  async function writeStored(value) {
    if (!("indexedDB" in window)) return;
    await new Promise((resolve) => {
      const opening = indexedDB.open(cacheName, 1);
      opening.onupgradeneeded = () => opening.result.createObjectStore("data");
      opening.onerror = () => resolve();
      opening.onsuccess = () => {
        const db = opening.result;
        const tx = db.transaction("data", "readwrite");
        tx.objectStore("data").put(value, "latest");
        tx.oncomplete = () => { db.close(); resolve(); };
        tx.onerror = () => { db.close(); resolve(); };
      };
    });
  }

  async function refresh(snapshot, force = false) {
    const stored = lastSuccess || await readStored();
    if (!force && stored && Number.isFinite(Date.parse(stored.retrievedAt)) && Date.now() - Date.parse(stored.retrievedAt) < TTL) return { ...stored, state: "cached" };
    if (pending) return pending;
    pending = update(snapshot, stored).finally(() => { pending = null; });
    return pending;
  }

  async function update(snapshot, stored) {
    const year = yearInColombia();
    const firstYear = Number(snapshot.year) || year;
    const contractFields = "id_contrato,nit_entidad,fecha_de_firma,referencia_del_contrato,objeto_del_contrato,descripcion_del_proceso,proveedor_adjudicado,codigo_proveedor,valor_del_contrato,dias_adicionados,urlproceso,estado_contrato,fecha_de_fin_del_contrato";
    const changeFields = "id_contrato,identificador_modificacion,fecha_de_aprobacion,estado_modificacion,proposito_modificacion,dias_extendidos,valor_modificacion,version_anterior_del_contrato";
    const old = new Map([...(snapshot.contracts || []), ...(stored?.contracts || [])].map((row) => [row.id, row]));
    try {
      const [contractStamp, rowsByChamber] = await Promise.all([
        metadata(CONTRACTS),
        Promise.all(Object.entries(CHAMBERS).map(async ([chamber, nit]) => {
          const where = `nit_entidad = ${nit} AND fecha_de_firma >= '${firstYear}-01-01T00:00:00' AND fecha_de_firma < '${year + 1}-01-01T00:00:00'`;
          return (await allRows(CONTRACTS, where, contractFields)).map((row) => contractFromRow(row, chamber));
        })),
      ]);
      const contracts = rowsByChamber.flat();
      if (!contracts.length || new Set(contracts.map((row) => row.id)).size !== contracts.length || await metadata(CONTRACTS) !== contractStamp) throw new Error("Los contratos cambiaron durante la consulta");
      for (const row of contracts) {
        const prior = old.get(row.id);
        if (prior) {
          row.additions = (prior.additions || []).map((entry) => ({ ...entry }));
          row.extensions = (prior.extensions || []).map((entry) => ({ ...entry }));
        }
      }
      let additionSource = { ...(stored?.sources?.additions || snapshot.sources?.additions || {}), status: "unavailable" };
      let modificationSource = { ...(stored?.sources?.modifications || snapshot.sources?.modifications || {}), status: "unavailable" };
      try {
        const [changeStamp, changes] = await Promise.all([
          metadata(CHANGES),
          Promise.all(Object.values(COMPANIES).map((company) => allRows(CHANGES,
            `(codigo_empresa_creadora = '${company}' OR codigo_empresa_de_version = '${company}') AND fecha_de_aprobacion >= '${firstYear}-01-01T00:00:00' AND estado_modificacion = 'Publicado'`, changeFields))),
        ]);
        if (await metadata(CHANGES) !== changeStamp) throw new Error("Las modificaciones cambiaron durante la consulta");
        const byId = new Map(contracts.map((row) => [row.id, row]));
        const published = new Map();
        for (const row of changes.flat()) {
          const contract = byId.get(row.id_contrato);
          if (!contract || !row.identificador_modificacion) continue;
          const key = `${row.id_contrato}:${row.identificador_modificacion}`;
          if (published.has(key)) continue;
          published.set(key, row);
          if (!mentionsAddition(row.proposito_modificacion)) continue;
          if (!contract.additions.some((item) => item.id === row.identificador_modificacion)) {
            contract.additions.push({ id: row.identificador_modificacion, date: date(row.fecha_de_aprobacion), amount: null, type: "mencion_en_proposito", basis: "purpose" });
          }
        }
        for (const contract of contracts) {
          contract.additions = contract.additions.filter((entry) => entry.basis === "type" || !entry.id || published.has(`${contract.id}:${entry.id}`));
          contract.modificationsStatus = "complete";
        }
        modificationSource = { url: "https://www.datos.gov.co/d/u8cx-r425", updatedAt: changeStamp, status: "complete", coverage: "company" };
        try {
          const additionStamp = await metadata(ADDITIONS);
          const {confirmed, extended} = await typedAdditions(published, byId);
          if (await metadata(ADDITIONS) !== additionStamp) throw new Error("Los tipos cambiaron durante la consulta");
          enrichChanges(published, byId, confirmed, extended);
          additionSource = { url: "https://www.datos.gov.co/d/cb9c-h8sn", updatedAt: additionStamp, status: "complete", confirmedRecords: confirmed.size };
        } catch {
          // Preserve previously verified types when the type dataset cannot be read completely.
        }
      } catch {
        // Keep the last documented entries and show their older source date.
      }
      if (additionSource.status !== "complete") for (const contract of contracts) contract.additionsStatus = "unavailable";
      const value = {
        year: firstYear, yearEnd: year, retrievedAt: stamp(), contracts,
        sources: { contracts: { url: "https://www.datos.gov.co/d/jbjy-vk9h", updatedAt: contractStamp }, modifications: modificationSource, additions: additionSource },
      };
      lastSuccess = value;
      await writeStored(value);
      return { ...value, state: "live" };
    } catch (error) {
      if (stored && Array.isArray(stored.contracts) && stored.contracts.length) return { ...stored, state: "cached", updateFailed: true };
      if (Array.isArray(snapshot.contracts) && snapshot.contracts.length) return { ...snapshot, state: "snapshot", updateFailed: true };
      throw error;
    }
  }

  window.contractsFuentes = { refresh };
})();
