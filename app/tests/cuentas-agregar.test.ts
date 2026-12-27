// `cuentas agregar` (electron/cli/cuentas.ts): el aviso "falta el login" va por stderr, salvo en Windows, donde PowerShell
// toma cualquier línea de stderr como un error aunque el código de salida sea 0: ahí va por stdout, antes del id.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import path from "node:path";
import { main } from "../electron/cli/cuentas.ts";
import { soloPosix } from "./plataforma.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const tmp = carpetaTemporal("trama-agregar-");
after(() => rmSync(tmp, { recursive: true, force: true }));

async function agregar(plataforma: NodeJS.Platform, nombre: string) {
  const real = process.platform;
  const env = { HOME: tmp, TRAMA_CUENTAS_HOME: tmp, TRAMA_CUENTAS: path.join(tmp, nombre, "cuentas.json"), PATH: "/usr/bin:/bin" };
  let out = "";
  let err = "";
  Object.defineProperty(process, "platform", { value: plataforma });
  try {
    const rc = await main(["agregar", "claude", "Sonda"], env, { out: (s) => (out += s), err: (s) => (err += s) });
    return { rc, out, err };
  } finally {
    Object.defineProperty(process, "platform", { value: real });
  }
}

// Simular Linux sobre un Windows real no sirve: el candado de `cuentas` elige socket abstracto (\0…), que Windows no tiene.
test("agregar: en Linux el aviso va por stderr y stdout es sólo el id", { skip: soloPosix("el candado usa un socket abstracto de Linux") }, async () => {
  const r = await agregar("linux", "l");
  assert.equal(r.rc, 0);
  assert.equal(r.out, "sonda\n");
  assert.match(r.err, /^cuentas: falta el login: cuentas login sonda\n$/);
});

test("agregar: en Windows el aviso va por stdout antes del id y stderr queda vacío", async () => {
  const r = await agregar("win32", "w");
  assert.equal(r.rc, 0);
  assert.equal(r.err, "");
  assert.equal(r.out, "cuentas: falta el login: cuentas login sonda\nsonda\n");
});
