// Codex, npm y el registro son falsos. El prefijo lleva espacios y el de npm por defecto apunta a otro lado.
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { testPosix } from "./plataforma.ts";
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

const win = process.platform === "win32";
const tmp = realpathSync(carpetaTemporal("trama-codex-"));
after(() => rmSync(tmp, { recursive: true, force: true }));
const prefijo = path.join(tmp, "prefijo real");
const bin = win ? prefijo : path.join(tmp, "enlaces");
const destino = path.join(prefijo, ...(win ? [] : ["lib"]), "node_modules", "@openai", "codex", "bin", "codex.js");
const ver = path.join(tmp, "version");
const argv = path.join(tmp, "npm.args");
const ausente = path.join(tmp, "no-existe");
const registro = "http://127.0.0.1:9/codex/latest";
process.env.HILOS_STATE = path.join(tmp, "estado");
process.env.HILOS_CODEX_REGISTRO = registro;
process.env.npm_config_prefix = path.join(tmp, "otro-prefijo");

mkdirSync(path.dirname(destino), { recursive: true });
mkdirSync(bin, { recursive: true });
writeFileSync(ver, "0.177.3");
const codexFalso = `#!/usr/bin/env node
const fs = require("node:fs");
if (process.argv[2] !== "--version") process.exit(2);
console.log("codex-cli " + fs.readFileSync(${JSON.stringify(ver)}, "utf8"));
`;
writeFileSync(destino, codexFalso, { mode: 0o755 });
const npmJs = path.join(tmp, "npm-falso.cjs");
writeFileSync(npmJs, `#!/usr/bin/env node
const fs = require("node:fs");
fs.writeFileSync(${JSON.stringify(argv)}, JSON.stringify(process.argv.slice(2)));
fs.writeFileSync(${JSON.stringify(ver)}, "0.178.0");
`, { mode: 0o755 });

/** Mismo formato que los .cmd de npm: paraLanzar lo convierte en node + el script. */
function shim(f: string, js: string) {
  writeFileSync(f, `@ECHO off\r\nSET dp0=%~dp0\r\nSET _prog=node\r\n"%_prog%" "%dp0%\\${path.relative(path.dirname(f), js)}" %*\r\n`);
}
const codex = path.join(bin, win ? "codex.cmd" : "codex");
const suelto = path.join(tmp, win ? "suelto.cmd" : "suelto");
if (win) {
  const js = path.join(tmp, "suelto.cjs");
  writeFileSync(js, codexFalso);
  shim(suelto, js);
  shim(codex, destino);
  process.env.HILOS_NPM = path.join(tmp, "npm.cmd");
  shim(process.env.HILOS_NPM, npmJs);
} else {
  writeFileSync(suelto, codexFalso, { mode: 0o755 });
  symlinkSync(destino, codex);
  process.env.HILOS_NPM = npmJs;
}

const { actualizarCodex, alCambiarAvisoCodex, descartarCodex, leerAvisoCodex } = await import("../electron/actualizacion-codex.ts");
const aviso = { instalada: "0.177.3", ultima: "0.178.0" };
const comando = (p?: string) => win
  ? `npm.cmd install -g${p ? ` --prefix '${p}'` : ""} '@openai/codex@latest'`
  : `npm install -g${p ? ` --prefix '${p}'` : ""} @openai/codex@latest`;

test("sin Codex no hay aviso ni consulta al registro", async (t) => {
  process.env.HILOS_CODEX = ausente;
  const fetch = t.mock.method(globalThis, "fetch", async () => { throw new Error("consulta inesperada"); });
  assert.equal(await leerAvisoCodex(), null);
  assert.equal(fetch.mock.callCount(), 0);
});

test("Codex viejo avisa y Actualizar corre npm con el prefijo real; al quedar iguales se va el aviso", async (t) => {
  process.env.HILOS_CODEX = codex;
  const fetch = t.mock.method(globalThis, "fetch", async (_url: string) => Response.json({ version: "0.178.0" }));
  const vistos: unknown[] = [];
  alCambiarAvisoCodex((a) => vistos.push(a));
  assert.deepEqual(await leerAvisoCodex(), aviso);
  assert.equal(fetch.mock.callCount(), 1);
  assert.equal(fetch.mock.calls[0]?.arguments[0], registro);
  assert.deepEqual(vistos, [aviso]);
  assert.deepEqual(await actualizarCodex(), { ok: true, version: "0.178.0" });
  assert.deepEqual(JSON.parse(readFileSync(argv, "utf8")), ["install", "-g", "--prefix", prefijo, "@openai/codex@latest"]);
  assert.equal(await leerAvisoCodex(), null);
  assert.equal(vistos.at(-1), null);
});

testPosix("prefijo sin escritura: sólo comando manual con el prefijo real", async (t) => {
  process.env.HILOS_CODEX = codex;
  t.mock.method(globalThis, "fetch", async () => Response.json({ version: "0.178.0" }));
  writeFileSync(ver, aviso.instalada);
  const vistos: unknown[] = [];
  alCambiarAvisoCodex((a) => vistos.push(a));
  assert.deepEqual(await leerAvisoCodex(), aviso);
  chmodSync(prefijo, 0o555);
  try {
    const manual = { ...aviso, comando: comando(prefijo) };
    assert.deepEqual(await leerAvisoCodex(), manual);
    assert.deepEqual(vistos, [aviso, manual]);
    const r = await actualizarCodex();
    assert.ok(!r.ok);
    assert.match(r.error, /main\.codexActualizacionManual/);
    assert.equal(readFileSync(ver, "utf8"), aviso.instalada);
  } finally {
    chmodSync(prefijo, 0o755);
  }
});

test("Codex ajeno a npm: sólo comando manual, y Ocultar descarta la última versión", async (t) => {
  process.env.HILOS_CODEX = suelto;
  t.mock.method(globalThis, "fetch", async () => Response.json({ version: "0.178.0" }));
  writeFileSync(ver, aviso.instalada);
  assert.deepEqual(await leerAvisoCodex(), { ...aviso, comando: comando() });
  await descartarCodex();
  assert.equal(await leerAvisoCodex(), null);
});
