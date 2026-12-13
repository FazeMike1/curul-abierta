/* Partidos: agrupa las variantes de nombre publicadas por Senado y Cámara en una
   misma familia y le asigna un color fijo. El color sigue al partido, nunca a su
   posición en un ranking, para que sea el mismo en todas las vistas.
   Cuando una persona fue elegida en la lista de otra familia, `party` trae «· elegido en la lista X» y
   se agrupa por esa lista (Unión Patriótica y Polo en la lista del Pacto Histórico; ASI y En Marcha en
   «Alianza por Colombia», la lista de Alianza Verde). La paleta está validada para daltonismo en este orden (pares adyacentes). */
(() => {
  "use strict";
  const families = [
    { id: "pacto", short: "Pacto Histórico", label: "Pacto Histórico", color: "#d0468f", test: /pacto hist|colombia humana/ },
    { id: "cd", short: "C. Democrático", label: "Centro Democrático", color: "#257de0", test: /centro democr/ },
    { id: "liberal", short: "Liberal", label: "Partido Liberal", color: "#ec4647", test: /(^|partido )liberal(?! *ismo)/ },
    { id: "conservador", short: "Conservador", label: "Partido Conservador", color: "#6a4ce2", test: /conservador/ },
    { id: "cambio", short: "Cambio Radical", label: "Cambio Radical", color: "#00b894", test: /cambio radical/ },
    { id: "u", short: "La U", label: "Partido de la U", color: "#f2a600", test: /partido de la u\b|^la u$|union por la gente/ },
    { id: "verde", short: "Alianza Verde", label: "Alianza Verde", color: "#008a17", test: /alianza verdes?\b|alianza por colombia/ },
  ];
  const other = { id: "otros", short: "Otros", label: "Otros partidos y movimientos", color: "#9aa3b1" };
  const normalize = (value) => String(value || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
  const cache = new Map();
  function family(party) {
    const key = normalize(party);
    if (!cache.has(key)) cache.set(key, families.find((item) => item.test.test(key)) || other);
    return cache.get(key);
  }
  window.CURUL_PARTIDOS = {
    families: [...families, other],
    family,
    color: (party) => family(party).color,
    order: (party) => {
      const index = families.indexOf(family(party));
      return index === -1 ? families.length : index;
    },
  };
})();
