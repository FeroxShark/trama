// El armado de Windows rechaza un payload que llame a bash (windows/src/payload-nativo.js), y eso recién se veía en el CI de
// Windows. Acá se corre la misma regla, con las mismas excepciones, sobre las fuentes que se compilan a app/dist-electron.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const { EXCEPCIONES, invocacionesBash } = createRequire(import.meta.url)("../../windows/src/payload-nativo.js") as {
  EXCEPCIONES: { archivo: string }[];
  invocacionesBash: (texto: string) => string[];
};
const ELECTRON = path.resolve(import.meta.dirname, "..", "electron");
const EXCEPTUADOS = new Set(EXCEPCIONES.map((e) => e.archivo));

/** `cli/x.ts` → `app/dist-electron/cli/x.js`: el nombre con el que el archivo llega al payload. */
const enPayload = (rel: string) => `app/dist-electron/${rel.replace(/\.([cm]?)ts$/, ".$1js")}`;

test("nada de app/electron llama a bash (el payload de Windows no lo puede llevar)", () => {
  const fuentes = (readdirSync(ELECTRON, { recursive: true }) as string[])
    .map((r) => r.split(path.sep).join("/"))
    .filter((r) => /\.[cm]?ts$/.test(r) && !/\.d\.[cm]?ts$/.test(r));
  assert.ok(fuentes.length > 50, "no encontró las fuentes de app/electron");
  const problemas = fuentes
    .filter((r) => !EXCEPTUADOS.has(enPayload(r)))
    .flatMap((r) => invocacionesBash(readFileSync(path.join(ELECTRON, r), "utf8")).map((que) => `app/electron/${r}: ${que}`));
  assert.deepEqual(problemas, []);
});
