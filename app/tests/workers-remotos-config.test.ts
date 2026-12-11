// Capacidad de workers en otra máquina: la variable `TRAMA_WORKERS_REMOTOS` manda si está definida; si no, cuenta
// `workers-remotos.json` (`{"activada": true}`) en la carpeta de config de Trama. Todo en un temporal o en disco simulado.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs, { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { workersRemotosActivos } from "../electron/cli/pa/async.ts";
import { caminoDe, configTrama, plataformaActual, type Plataforma } from "../electron/rutas.ts";

const hacerHome = () => mkdtempSync(path.join(tmpdir(), "trama-wr-"));

function rutaConfig(env: { HOME: string; LOCALAPPDATA?: string }, plat: Plataforma = plataformaActual()) {
  return caminoDe(plat).join(configTrama(env, undefined, plat), "workers-remotos.json");
}

function escribirConfig(home: string, contenido: string) {
  const ruta = rutaConfig({ HOME: home });
  mkdirSync(path.dirname(ruta), { recursive: true });
  writeFileSync(ruta, contenido);
}

test("apagado sin variable ni archivo", () => {
  const home = hacerHome();
  try {
    assert.equal(workersRemotosActivos({ HOME: home }), false);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("encendido con TRAMA_WORKERS_REMOTOS=1 (sin archivo)", () => {
  const home = hacerHome();
  try {
    assert.equal(workersRemotosActivos({ HOME: home, TRAMA_WORKERS_REMOTOS: "1" }), true);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("encendido con el archivo activada: true (sin variable)", () => {
  const home = hacerHome();
  try {
    escribirConfig(home, '{"activada": true}');
    assert.equal(workersRemotosActivos({ HOME: home }), true);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("Windows: encendido con el archivo en LOCALAPPDATA (disco simulado)", (t) => {
  const env = { HOME: "C:\\Users\\ana", LOCALAPPDATA: "D:\\Datos locales" };
  const archivo = rutaConfig(env, "win32");
  const plataforma = Object.getOwnPropertyDescriptor(process, "platform")!;
  const leer = t.mock.method(fs, "readFileSync", (ruta: string) => {
    if (ruta !== archivo) throw new Error("archivo de prueba ausente");
    return '{"activada": true}';
  });
  syncBuiltinESMExports();
  Object.defineProperty(process, "platform", { value: "win32" });
  try {
    assert.equal(workersRemotosActivos(env), true);
    assert.deepEqual(leer.mock.calls.map((c) => c.arguments), [["D:\\Datos locales\\trama\\config\\workers-remotos.json", "utf8"]]);
  } finally {
    Object.defineProperty(process, "platform", plataforma);
    leer.mock.restore();
    syncBuiltinESMExports();
  }
});

test("TRAMA_WORKERS_REMOTOS=0 apaga aunque el archivo diga true", () => {
  const home = hacerHome();
  try {
    escribirConfig(home, '{"activada": true}');
    assert.equal(workersRemotosActivos({ HOME: home, TRAMA_WORKERS_REMOTOS: "0" }), false);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("TRAMA_WORKERS_REMOTOS=1 enciende aunque el archivo diga false", () => {
  const home = hacerHome();
  try {
    escribirConfig(home, '{"activada": false}');
    assert.equal(workersRemotosActivos({ HOME: home, TRAMA_WORKERS_REMOTOS: "1" }), true);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("archivo corrupto = apagado, sin excepción", () => {
  const home = hacerHome();
  try {
    escribirConfig(home, '{"activada": tru');
    assert.doesNotThrow(() => workersRemotosActivos({ HOME: home }));
    assert.equal(workersRemotosActivos({ HOME: home }), false);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("activada que no es true estricto = apagado", () => {
  const home = hacerHome();
  try {
    escribirConfig(home, '{"activada": "true"}');
    assert.equal(workersRemotosActivos({ HOME: home }), false);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});
