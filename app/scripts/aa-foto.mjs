// `node scripts/aa-foto.mjs [caché o carpeta de páginas] [salida] [--fecha AAAA-MM-DD]`: saca una foto de la caché de
// Artificial Analysis del dueño (<estado>/reparto/aa-modelos.json) o de una carpeta con respuestas paginadas de la API
// (`pagina-*.json`) a motor/datos/aa-foto.json. Es lo que `reparto` usa cuando no hay caché (sin key), así hay curva por
// esfuerzo igual. Sólo copia campos de datos de cada modelo: nada de claves ni de lo que no sea el índice.
import { mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parsearLista } from "../electron/artificial-analysis.ts";

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const estado = process.env.PA_STATE || path.join(os.homedir(), ".local", "state", "pa");
const args = process.argv.slice(2);
let fechaArg = null;
const pos = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === "--fecha" && args[i + 1]) fechaArg = args[++i];
  else pos.push(args[i]);
}
const origen = pos[0] || process.env.REPARTO_AA || path.join(process.env.REPARTO_STATE || path.join(estado, "reparto"), "aa-modelos.json");
const destino = pos[1] || path.join(RAIZ, "motor", "datos", "aa-foto.json");
const CAMPOS = ["name", "slug", "creator", "intelligence", "coding", "agentic", "cost", "tokens", "time"];

const limpiar = (m) => Object.fromEntries(CAMPOS.filter((c) => m[c] !== undefined && m[c] !== null).map((c) => [c, m[c]]));

let fecha;
let indice;
let modelos;

if (statSync(origen).isDirectory()) {
  const archivos = readdirSync(origen)
    .filter((n) => n.endsWith(".json"))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  if (!archivos.length) throw new Error(`${origen}: carpeta sin archivos .json`);
  const vistos = new Set();
  modelos = [];
  let maxMtime = 0;
  for (const n of archivos) {
    const ruta = path.join(origen, n);
    maxMtime = Math.max(maxMtime, statSync(ruta).mtimeMs);
    const j = JSON.parse(readFileSync(ruta, "utf8"));
    if (indice === undefined && typeof j?.intelligence_index_version === "number" && Number.isFinite(j.intelligence_index_version)) {
      indice = j.intelligence_index_version;
    }
    for (const m of parsearLista(j)) {
      if (typeof m.intelligence !== "number") continue;
      const k = (m.slug || m.name).toLowerCase();
      if (vistos.has(k)) continue;
      vistos.add(k);
      modelos.push(limpiar(m));
    }
  }
  fecha = fechaArg || new Date(maxMtime || Date.now()).toISOString().slice(0, 10);
} else {
  const j = JSON.parse(readFileSync(origen, "utf8"));
  if (!Array.isArray(j.modelos) || !Number.isFinite(Date.parse(j.fetched))) throw new Error(`${origen}: no es una caché de Artificial Analysis (modelos/fetched)`);
  if (typeof j.indice === "number" && Number.isFinite(j.indice)) indice = j.indice;
  modelos = j.modelos.filter((m) => m && typeof m === "object" && typeof m.intelligence === "number").map(limpiar);
  fecha = fechaArg || new Date(j.fetched).toISOString().slice(0, 10);
}

if (!modelos.length) throw new Error(`${origen}: ningún modelo con índice de inteligencia`);

const foto = {
  fecha,
  ...(indice !== undefined ? { indice } : {}),
  fuente: "artificialanalysis.ai (API), foto de la caché del dueño",
  modelos,
};
mkdirSync(path.dirname(destino), { recursive: true });
const tmp = `${destino}.${process.pid}.tmp`;
writeFileSync(tmp, JSON.stringify(foto, null, 1) + "\n");
renameSync(tmp, destino);
console.log(`${destino}: ${modelos.length} modelos${indice !== undefined ? ` (índice ${indice})` : ""}, datos del ${foto.fecha}`);
