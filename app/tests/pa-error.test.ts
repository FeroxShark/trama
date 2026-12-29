// Lo que se muestra cuando `pa` o `tablero` terminan mal (electron/pa-error.ts): nunca la versión de Node.
import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { dichoPorStderr } from "../electron/pa-error.ts";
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

test("si Node se cae se muestra el renglón del error; lo que dice pa sigue siendo sus dos últimos renglones", () => {
  assert.equal(dichoPorStderr("a.js:1\n  x()\n  ^\n\nTypeError: x is not a function\n    at a.js:1:1\n\nNode.js v24.22.1\n", "/b/pa"), "TypeError: x is not a function");
  assert.equal(dichoPorStderr("a.js:1\nthrow 'roto';\n^\nroto\nNode.js v22.1.0\n", "/b/pa"), "^ · roto");
  assert.equal(dichoPorStderr("aviso\npa: uno\npa: dos\n", "/b/pa"), "pa: uno · pa: dos");
  assert.equal(dichoPorStderr("", "/b/pa"), "");
});

test("pa, los paneles y el tablero usan la misma cuenta", { skip: soloPosix("pa falso por shebang") }, async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "pa-error-"));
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
