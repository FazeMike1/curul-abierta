// Genera data/roster.json: directorio de congresistas tal como lo ve el sitio
// (coverage.js + data.js fusionados con la misma regla de app.js), para que los
// scripts de cruce (campañas, votos territoriales, intereses) usen los mismos ids.
// Uso: node scripts/roster.js
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const root = path.join(__dirname, "..");
const sandbox = { window: {} };
vm.createContext(sandbox);
for (const file of ["coverage.js", "data.js"]) {
  vm.runInContext(fs.readFileSync(path.join(root, "dist", file), "utf8"), sandbox, { filename: file });
}
const coverage = sandbox.window.CURUL_COVERAGE || {};
const data = sandbox.window.CURUL_DATA || sandbox.window.CURUL_PEOPLE_DATA || {};

const normalize = (v) => String(v || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9ñ ]/g, " ").replace(/\s+/g, " ").trim();
const key = (v) => normalize(v).split(" ").filter(Boolean).sort().join(" ");

const people = (coverage.people || []).map((p) => ({ id: p.id, name: p.name, chamber: p.chamber, party: p.party || "", region: p.region || "", source: p.source || "" }));
for (const selected of data.people || []) {
  const words = normalize(selected.name).split(" ").filter((w) => w.length > 2);
  const matches = people.filter((p) => p.chamber === selected.chamber && (key(p.name) === key(selected.name) || (words.length >= 2 && words.every((w) => normalize(p.name).split(" ").includes(w)))));
  if (matches.length !== 1) people.push({ id: selected.id, name: selected.name, chamber: selected.chamber, party: selected.party || "", region: selected.region || "", source: selected.source || "" });
}

const out = { generatedAt: new Date().toISOString(), cutoff: coverage.updated || null, count: people.length, people };
fs.mkdirSync(path.join(root, "data"), { recursive: true });
fs.writeFileSync(path.join(root, "data", "roster.json"), JSON.stringify(out, null, 1));
console.log(`roster: ${people.length} personas (${people.filter((p) => p.chamber === "senado").length} Senado, ${people.filter((p) => p.chamber === "camara").length} Cámara)`);
