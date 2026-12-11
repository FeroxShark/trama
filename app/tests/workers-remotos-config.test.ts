// Capacidad de workers en otra máquina: la variable `TRAMA_WORKERS_REMOTOS` manda si está definida; si no, cuenta
// `~/.config/trama/workers-remotos.json` (`{"activada": true}`). Todo en un HOME temporal: nunca la config real.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { workersRemotosActivos } from "../electron/cli/pa/async.ts";

const hacerHome = () => mkdtempSync(path.join(tmpdir(), "trama-wr-"));

/** Escribe el archivo de config bajo el HOME dado (`~/.config/trama/workers-remotos.json`). */
function escribirConfig(home: string, contenido: string) {
  const dir = path.join(home, ".config", "trama");
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, "workers-remotos.json"), contenido);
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
