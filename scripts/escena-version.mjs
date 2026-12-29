#!/usr/bin/env node
// ¿Hay alguna escena de «Qué cambió» para esta versión? Sin ella, quien actualiza no ve nada. Lo usa scripts/version.sh.
//   node scripts/escena-version.mjs X.Y.Z   → sale 0 si la hay y 1 si no
// Sólo cuentan las escenas registradas en escenas/index.ts.
import { readFileSync } from "node:fs";
import path from "node:path";

const version = process.argv[2];
if (!/^\d+\.\d+\.\d+$/.test(version ?? "")) {
  console.error("uso: node scripts/escena-version.mjs X.Y.Z");
  process.exit(2);
}
const carpeta = path.resolve(import.meta.dirname, "../app/src/novedades/escenas");
const indice = readFileSync(path.join(carpeta, "index.ts"), "utf8");
const escenas = [...indice.matchAll(/^import \{ (\w+) \} from "\.\/([\w-]+)";/gm)].filter(([, , archivo]) =>
  new RegExp(`^\\s*version: "${version.replaceAll(".", "\\.")}",`, "m").test(readFileSync(path.join(carpeta, `${archivo}.tsx`), "utf8")),
);
if (escenas.length) console.log(escenas.map(([, id]) => id).join(", "));
process.exit(escenas.length ? 0 : 1);
