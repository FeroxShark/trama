import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

// Los tokens de diseño: ningún var() apunta a un token que no existe (el CSS
// lo tomaría como inválido sin avisar) y los archivos ya pasados a tokens no vuelven a tener literales.
const raiz = path.resolve(import.meta.dirname, "..");

const archivos = (dir: string, ext: RegExp): string[] =>
  readdirSync(dir).flatMap((n) => {
    const p = path.join(dir, n);
    return statSync(p).isDirectory() ? archivos(p, ext) : ext.test(n) ? [p] : [];
  });

test("cada var(--x) sin valor de reserva está definido en un CSS o lo pone el código", () => {
  const css = archivos(path.join(raiz, "src"), /\.css$/).map((f) => readFileSync(f, "utf8"));
  const codigo = archivos(path.join(raiz, "src"), /\.tsx?$/).map((f) => readFileSync(f, "utf8")).join("\n");
  const definidos = new Set(css.flatMap((s) => [...s.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1])));
  for (const s of css) {
    for (const m of s.matchAll(/var\((--[\w-]+)\s*([,)])/g)) {
      if (m[2] === ",") continue;
      assert.ok(definidos.has(m[1]) || codigo.includes(`"${m[1]}"`), `${m[1]} no está definido`);
    }
  }
});

test("los CSS ya pasados a tokens no tienen literales", () => {
  const hechos = [
    "src/index.css",
    "src/paneles/tablero-logica.css",
    "src/paneles/tablero-pestanas.css",
    "src/paneles/paneles.css",
    "src/paneles/pendientes.css",
    "src/paneles/contexto-panel.css",
  ];
  const salida = execFileSync(process.execPath, [path.join(raiz, "scripts/tokens-faltan.mjs"), "--resumen", ...hechos], {
    cwd: raiz,
    encoding: "utf8",
  }).replaceAll("\\", "/"); // en Windows el script imprime src\x.css
  for (const f of hechos) assert.match(salida, new RegExp(`^${f.replace(/[./]/g, "\\$&")}: 0$`, "m"), salida);
});

// Reglas de pulido del movimiento: nada arranca lento (`ease-in` suelto), nada nace de `scale(0)` y ninguna transición es `all`.
test("en src no hay ease-in suelto, scale(0) ni transition: all", () => {
  const prohibido: [string, RegExp][] = [
    ["ease-in", /(?<![-\w])(ease-in|easeIn)(?![-\w])/],
    ["scale(0)", /scale\(\s*0\s*\)/],
    ["transition: all", /transition(-property|Property)?\s*:[^;}{]*(?<![-\w])all(?![-\w])/],
  ];
  for (const f of archivos(path.join(raiz, "src"), /\.(css|tsx?)$/)) {
    const sinComentarios = readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\/|(?<!:)\/\/.*$/gm, "");
    for (const [que, re] of prohibido) assert.doesNotMatch(sinComentarios, re, `${path.relative(raiz, f)}: ${que}`);
  }
});
