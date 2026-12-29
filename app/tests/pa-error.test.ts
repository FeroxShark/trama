// Lo que se muestra cuando `pa` o `tablero` terminan mal (electron/pa-error.ts): nunca la versión de Node, y si falta un archivo de Trama,
// dicho en palabras simples.
import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, rmSync, writeFileSync } from "node:fs";
import { carpetaTemporal } from "../scripts/temporales.mjs";
import { registerHooks } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { dichoPorStderr, raizPropia } from "../electron/pa-error.ts";
import { textoT } from "../electron/errores.ts";
import { soloPosix } from "./plataforma.ts";

// paneles.ts importa con `.js`: en las pruebas es el `.ts` de al lado.
registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith(".") && spec.endsWith(".js") && ctx.parentURL?.includes("/electron/")) {
      const ts = path.join(path.dirname(fileURLToPath(ctx.parentURL)), spec.slice(0, -3) + ".ts");
      if (existsSync(ts)) return next(spec.slice(0, -3) + ".ts", ctx);
    }
    return next(spec, ctx);
  },
});

const caida = (error: string, codigo: string) =>
  [
    "node:internal/modules/esm/resolve:283",
    "    throw new ERR_MODULE_NOT_FOUND(",
    "          ^",
    "",
    error,
    "    at finalizeResolution (node:internal/modules/esm/resolve:283:11) {",
    `  code: '${codigo}'`,
    "}",
    "",
    "Node.js v24.22.1",
    "",
  ].join("\r\n");

const WIN = "C:\\Users\\O'Brien\\AppData\\Local\\trama\\app\\dist-electron";
const PA_WIN = `${WIN}\\cli\\pa.js`;

test("si a pa le falta un archivo de Trama se dice eso, con su nombre", () => {
  const stderr = caida(`Error [ERR_MODULE_NOT_FOUND]: Cannot find module '${WIN}\\reinicios-cupo.js' imported from ${WIN}\\cli\\reparto.js`, "ERR_MODULE_NOT_FOUND");
  assert.equal(dichoPorStderr(stderr, PA_WIN), textoT("main.faltaArchivo", { archivo: "reinicios-cupo.js" }));
  const entrada = caida(`Error: Cannot find module '${PA_WIN}'`, "MODULE_NOT_FOUND");
  assert.equal(dichoPorStderr(entrada, PA_WIN), textoT("main.faltaArchivo", { archivo: "pa.js" }));
});

test("un módulo que falta fuera de Trama no se le achaca al antivirus", () => {
  const error = "Error [ERR_MODULE_NOT_FOUND]: Cannot find module '/proj/src/x.js' imported from /proj/tests/x.test.js";
  assert.equal(dichoPorStderr(caida(error, "ERR_MODULE_NOT_FOUND"), "/opt/trama/dist-electron/cli/pa.js"), error);
  assert.equal(raizPropia("/home/trama-falso/.local/bin/pa"), "/home/trama-falso/.local/bin");
});

test("si Node se cae se muestra el renglón del error; lo que dice pa sigue siendo sus dos últimos renglones", () => {
  assert.equal(dichoPorStderr("a.js:1\n  x()\n  ^\n\nTypeError: x is not a function\n    at a.js:1:1\n\nNode.js v24.22.1\n", "/b/pa"), "TypeError: x is not a function");
  assert.equal(dichoPorStderr("a.js:1\nthrow 'roto';\n^\nroto\nNode.js v22.1.0\n", "/b/pa"), "^ · roto");
  assert.equal(dichoPorStderr("aviso\npa: uno\npa: dos\n", "/b/pa"), "pa: uno · pa: dos");
  assert.equal(dichoPorStderr("", "/b/pa"), "");
});

test("pa, los paneles y el tablero usan la misma cuenta", { skip: soloPosix("pa falso por shebang") }, async () => {
  const dir = carpetaTemporal("pa-error-");
  const falso = path.join(dir, "falso.mjs");
  writeFileSync(falso, `#!/usr/bin/env node\nthrow new Error("se rompió algo");\n`);
  chmodSync(falso, 0o755);
  const antes = { pa: process.env.HILOS_PA, tablero: process.env.HILOS_TABLERO };
  process.env.HILOS_PA = falso;
  process.env.HILOS_TABLERO = falso;
  try {
    const { ejecutar } = await import("../electron/paneles.ts");
    const { parar } = await import("../electron/pa.ts");
    const { mover } = await import("../electron/tablero.ts");
    assert.equal((await ejecutar(["--plan"])).dijo, "Error: se rompió algo");
    await assert.rejects(parar({ id: "20261229-000000-1" }), { message: "Error: se rompió algo" });
    await assert.rejects(mover(1, "ideas"), { message: "Error: se rompió algo" });
  } finally {
    for (const [k, v] of [["HILOS_PA", antes.pa], ["HILOS_TABLERO", antes.tablero]] as const) v === undefined ? delete process.env[k] : (process.env[k] = v);
    rmSync(dir, { recursive: true, force: true });
  }
});
