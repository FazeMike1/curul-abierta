(() => {
  const key = "curul-costos-pte-v1";
  const ttl = 30 * 60 * 1000;
  const categories = ["personal", "bienes", "transferencias", "tributos", "deuda", "inversion"];
  const amount = (value) => typeof value === "number" && Number.isFinite(value) && value >= 0;

  function valid(data) {
    if (!data || !Number.isInteger(data.year) || data.year < 2000 || data.year > 2200 ||
        !Number.isInteger(data.month) || data.month < 1 || data.month > 12 ||
        !Number.isFinite(Date.parse(data.checkedAt)) || !["live", "cached"].includes(data.state)) return false;
    try {
      const source = new URL(data.source);
      if (source.protocol !== "https:" || !(source.hostname === "pte.gov.co" || source.hostname.endsWith(".pte.gov.co"))) return false;
    } catch (_) { return false; }
    return [data.senado, data.camara].every((chamber) => chamber &&
      [chamber.budget, chamber.obligated, chamber.paid].every(amount) && chamber.rubros &&
      categories.every((category) => amount(chamber.rubros[category])));
  }

  function cached() {
    try {
      const entry = JSON.parse(localStorage.getItem(key));
      return entry && Number.isFinite(entry.savedAt) && valid(entry.data) ? entry : null;
    } catch (_) { return null; }
  }

  async function get(force = false) {
    const previous = cached();
    if (!force && previous && Date.now() - previous.savedAt < ttl) {
      return { ...previous.data, clientCached: true };
    }
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 20000);
    // Sin servidor local (sitio publicado), se usa la copia que deja la actualización diaria.
    const fromUrl = async (url, extra) => {
      const response = await fetch(url, { signal: controller.signal, cache: "no-store" });
      if (!response.ok || !response.headers.get("content-type")?.includes("json")) throw new Error("Fuente no disponible");
      const data = { ...(await response.json()), ...extra };
      if (!valid(data)) throw new Error("Datos incompletos");
      return data;
    };
    try {
      let data;
      try { data = await fromUrl("/api/curul/costos", {}); }
      catch (error) {
        if (controller.signal.aborted) throw error;
        data = await fromUrl("costos-pte.json", { published: true });
      }
      try { localStorage.setItem(key, JSON.stringify({ savedAt: Date.now(), data })); } catch (_) {}
      return data;
    } catch (error) {
      if (previous) return { ...previous.data, clientCached: true, offline: true };
      throw error;
    } finally { clearTimeout(timeout); }
  }
  window.costosFuentes = { get };
})();
