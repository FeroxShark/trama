// Actualizar Claude Code desde el aviso (electron/actualizador.ts) con un `claude` de mentira: lo que pasó de verdad fue un
// `claude update` que sale 0 sin subir la versión, y el aviso sólo mostraba «Current version: 2.1.348», sin decir por qué.
import { testPosix as test } from "./plataforma.ts";
import assert from "node:assert/strict";
import { chmodSync, existsSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { carpetaTemporal } from "../scripts/temporales.mjs";

registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith(".") && spec.endsWith(".js") && ctx.parentURL?.includes("/electron/")) {
      const ts = path.join(path.dirname(fileURLToPath(ctx.parentURL)), spec.slice(0, -3) + ".ts");
      if (existsSync(ts)) return next(spec.slice(0, -3) + ".ts", ctx);
    }
    return next(spec, ctx);
  },
});

const tmp = carpetaTemporal("trama-claude-act-");
process.env.HILOS_STATE = path.join(tmp, "estado");
const { crearActualizador } = await import("../electron/actualizador.ts");

/** Un `claude` falso en 2.1.348; `update` corre `cuerpo` (con `$V` = el archivo de la versión). */
function claudeFalso(nombre: string, cuerpo: string) {
  const v = path.join(tmp, `${nombre}.ver`);
  const bin = path.join(tmp, nombre);
  writeFileSync(v, "2.1.348");
  writeFileSync(bin, `#!/bin/sh\nV='${v}'\ncase "$1" in --version) echo "$(cat "$V") (Claude Code)";; update)\n${cuerpo}\n;; esac\n`);
  chmodSync(bin, 0o755);
  return crearActualizador({
    archivo: path.join(tmp, `${nombre}.json`),
    bin,
    nombre,
    ultima: async () => "2.1.350",
    actualizar: { args: ["update"] },
    entornoActualizar: () => process.env,
  });
}

test("`claude update` sale 0 sin subir la versión: el error dice en una línea que sigue en la vieja y por qué", async () => {
  const a = claudeFalso("al-dia", `echo "Current version: 2.1.348"; echo "Checking for updates to latest version…"; echo "Claude Code is up to date (2.1.348)"`);
  assert.ok(await a.leerAviso());
  const r = await a.actualizar();
  assert.ok(!r.ok);
  assert.match(r.error, /main\.actSinSubir/);
  assert.match(r.error, /"v":"2\.1\.348"/);
  assert.match(r.error, /"dijo":"Claude Code is up to date \(2\.1\.348\)"/);
  assert.doesNotMatch(r.error, /Current version|\n/);
  assert.ok(await a.leerAviso(), "el aviso sigue");
});

test("`claude update` falla: el error es la última línea de lo que dijo", async () => {
  const a = claudeFalso("falla", `echo "Checking for updates…"; echo "Error: EACCES: permission denied" >&2; exit 1`);
  await a.leerAviso();
  assert.deepEqual(await a.actualizar(), { ok: false, error: "Error: EACCES: permission denied" });
});

test("`claude update` anda: se relee la versión y el aviso se va", async () => {
  const a = claudeFalso("sube", `echo 2.1.351 > "$V"; echo "Successfully updated from 2.1.348 to version 2.1.351"`);
  await a.leerAviso();
  assert.deepEqual(await a.actualizar(), { ok: true, version: "2.1.351" });
  assert.equal(await a.leerAviso(), null);
});

test("el comando falla pero la versión instalada ya es la última (otro camino la instaló): no hay error y el aviso se va", async () => {
  const a = claudeFalso("sube-y-falla", `echo 2.1.350 > "$V"; echo "Error: terminal cerrada" >&2; exit 1`);
  await a.leerAviso();
  assert.deepEqual(await a.actualizar(), { ok: true, version: "2.1.350" });
  assert.equal(await a.leerAviso(), null);
});
