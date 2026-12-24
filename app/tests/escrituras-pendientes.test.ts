// `esperarEscrituras` (electron/pa.ts): las escrituras atómicas disparadas sin esperar (`void guardar()` al cerrar un líder)
// terminan antes de que se devuelva el control. Sin eso, un `rmSync` de la carpeta de estado en la limpieza choca con un tmp
// recién creado (ENOTEMPTY, visto en el CI de Linux). Acá: muchas escrituras a la vez, se espera, y se borra sin reintentos.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { registerHooks } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith(".") && spec.endsWith(".js") && ctx.parentURL?.includes("/electron/")) {
      const ts = path.join(path.dirname(fileURLToPath(ctx.parentURL)), spec.slice(0, -3) + ".ts");
      if (existsSync(ts)) return next(spec.slice(0, -3) + ".ts", ctx);
    }
    return next(spec, ctx);
  },
});

const { escribirAtomico, esperarEscrituras } = await import("../electron/pa.ts");
const { guardadoSeguro } = await import("../electron/reintento.ts");

test("esperarEscrituras: las escrituras disparadas sin await terminan; después la carpeta se borra sin reintentos", async () => {
  const tmp = mkdtempSync(path.join(os.tmpdir(), "escrituras-"));
  const dir = path.join(tmp, "estado");
  const archivos = ["lideres.json", "uso.json", "titulos-fijos.json"].map((n) => path.join(dir, n));
  try {
    // Disparadas y olvidadas, como `void guardar()`: la última de cada archivo es la que queda.
    for (let k = 0; k < 40; k++) for (const a of archivos) void escribirAtomico(a, `${path.basename(a)}-${k}-${"x".repeat(20_000)}`);
    await esperarEscrituras();
    for (const a of archivos) assert.equal(readFileSync(a, "utf8"), `${path.basename(a)}-39-${"x".repeat(20_000)}`);
    assert.deepEqual(readdirSync(dir).filter((n) => n.endsWith(".tmp")), [], "no queda ningún tmp a medio hacer");
    // Sin reintentos: si quedara una escritura viva, esto da ENOTEMPTY.
    rmSync(tmp, { recursive: true, force: true, maxRetries: 0 });
    assert.equal(existsSync(tmp), false);
  } finally {
    rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

test("esperarEscrituras: también espera al guardado que está en fila detrás de otro (guardadoSeguro)", async () => {
  const tmp = mkdtempSync(path.join(os.tmpdir(), "escrituras-"));
  const archivo = path.join(tmp, "estado", "lideres.json");
  let valor = 0;
  const guardar = guardadoSeguro(() => escribirAtomico(archivo, String(valor)));
  try {
    for (let k = 0; k < 20; k++) {
      // El segundo se pide con el primero a medio escribir: todavía no llegó a `escribirAtomico`, pero al cerrar no se puede perder.
      valor = 2 * k + 1;
      void guardar();
      await Promise.resolve();
      valor = 2 * k + 2;
      void guardar();
      await esperarEscrituras();
      assert.equal(readFileSync(archivo, "utf8"), String(valor), "queda en disco lo último");
    }
    rmSync(tmp, { recursive: true, force: true, maxRetries: 0 });
  } finally {
    rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});
