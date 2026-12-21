// Chequeo rápido de nombres propios: ninguna línea que agrega la rama puede llevar una marca del autor en lo que se publica.
// Es la misma regla que tests/sin-marcas.test.ts (que mira los archivos enteros y toma de acá el patrón y las rutas), pero sólo sobre
// el diff: tarda menos de un segundo. Lo corre `npm run check:rapido`, y `pa --integrar --tests` antes de los tests.
// Compara contra lo mismo que check:changed: TRAMA_CHECK_BASE o PA_INTEGRAR_BASE si están; si no, donde la rama se separó de main.
// Sale 1 si hay alguna, con archivo y línea; 2 si git falla.
import path from "node:path";
import { fileURLToPath } from "node:url";
import { baseDeComparacion, git } from "./check-changed.mjs";

// Cada marca lleva un corchete: el exportador también revisa este archivo, y su patrón no puede ser la marca escrita tal cual.
export const MARCAS = "f[e]rox|f[e]roxshark|tail[c]68726|li[f]eos|[f]orgejo|gmail\\.com";
/** Lo que se revisa, dentro de app/. */
export const RUTAS = ["src", "electron", "scripts", "tests", "vite.config.ts"];
export const EXCLUIDO = "sin-marcas.test.ts";

/** Las líneas agregadas de un `git diff --unified=0` que llevan una marca: ["ruta:línea: texto"]. */
export function marcasAgregadas(diff) {
  const re = new RegExp(MARCAS, "i");
  const halladas = [];
  let ruta = "";
  let linea = 0;
  let quitadas = 0; // lo que falta leer del bloque: así una línea agregada que empieza con «++ » no pasa por encabezado
  let agregadas = 0;
  for (const l of diff.split("\n")) {
    if (quitadas > 0 && l.startsWith("-")) quitadas--;
    else if (agregadas > 0 && l.startsWith("+")) {
      agregadas--;
      if (re.test(l.slice(1))) halladas.push(`${ruta}:${linea}: ${l.slice(1).trim().slice(0, 200)}`);
      linea++;
    } else if (l.startsWith("+++ ")) ruta = l.slice(4).replace(/^b\//, "").replace(/\t$/, "");
    else {
      const m = /^@@ -\d+(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(l);
      if (m) [quitadas, linea, agregadas] = [Number(m[1] ?? 1), Number(m[2]), Number(m[3] ?? 1)];
    }
  }
  return halladas;
}

function main() {
  const base = baseDeComparacion();
  if (!base) {
    process.stdout.write("chequeo-marcas: no hay contra qué comparar; lo mira tests/sin-marcas.test.ts.\n");
    return 0;
  }
  const rutas = [...RUTAS.map((r) => `app/${r}`), `:(exclude,glob)app/**/${EXCLUIDO}`];
  const diff = git("-c", "core.quotepath=off", "diff", "--unified=0", "--no-color", "--no-ext-diff", "--src-prefix=a/", "--dst-prefix=b/", base, "--", ...rutas);
  if (diff === null) {
    process.stderr.write("chequeo-marcas: git diff falló.\n");
    return 2;
  }
  const halladas = marcasAgregadas(diff);
  if (!halladas.length) return 0;
  process.stdout.write(`chequeo-marcas: la rama agrega nombres propios que no se pueden publicar (${halladas.length}):\n${halladas.map((h) => `  ${h}\n`).join("")}`);
  return 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(main());
