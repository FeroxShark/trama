import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

// En CSS no existe el comentario con `//`: el navegador lo toma como parte del selector que sigue y descarta esa regla entera,
// sin avisar. Así la pantalla de uso quedó un mes y medio sin poder bajar.
const src = path.resolve(import.meta.dirname, "..", "src");

test("ninguna hoja de estilos tiene un comentario con //", () => {
  const malas: string[] = [];
  for (const f of readdirSync(src, { recursive: true, encoding: "utf8" })) {
    if (!f.endsWith(".css")) continue;
    const texto = readFileSync(path.join(src, f), "utf8").replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " "));
    texto.split("\n").forEach((l, i) => /^\s*\/\//.test(l) && malas.push(`${f}:${i + 1}`));
  }
  assert.deepEqual(malas, []);
});
