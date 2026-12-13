import { after, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { prologo } from "../electron/cli/pa/entorno.ts";
import { levantarQwen4, motoresDe } from "../electron/cli/pa/otros-motores.ts";
import type { Llamada } from "../electron/cli/pa/politica.ts";

const tmp = mkdtempSync(path.join(os.tmpdir(), "reparto-qwen4-"));
after(() => rmSync(tmp, { recursive: true, force: true }));
const cli = path.join(import.meta.dirname, "../electron/cli/reparto.ts");
const ahora = "2026-12-11T12:00:00Z";
const qwen = { id: "ollama:qwen4", modelo: "qwen4", nombre: "Qwen 4", url: "http://127.0.0.1:8080" };
const modeloDsh = "dsh:ollama/qwen4";
const archivo = (nombre: string, datos: object) => {
  const p = path.join(tmp, nombre);
  writeFileSync(p, JSON.stringify(datos));
  return p;
};
const config = (excluir: string[] = [], locales = [qwen]) => archivo("modelos.json", { version: 1, excluir, locales });

function elegir(tipo: string, conf: string, usado?: number) {
  // la 5 h vuelve en 3 h: con 2 h o menos, una 5 h llena no deja sin cupo (Claude espera su reinicio, reparto-5h-semanal.test.ts)
  const ventanas = [{ id: "5h", usado, vuelve: "2026-12-11T15:00:00Z" }];
  const suscripciones = usado === undefined ? [] : [{ id: "claude", proveedor: "claude", ventanas }];
  const r = spawnSync(process.execPath, [cli, "--tipo", tipo, "--json"], {
    encoding: "utf8",
    windowsHide: true,
    env: {
      ...process.env, HOME: tmp, USERPROFILE: tmp, LOCALAPPDATA: tmp, XDG_CONFIG_HOME: tmp, PA_STATE: tmp, REPARTO_STATE: tmp,
      REPARTO_CUPOS_FIJOS: archivo("cupos.json", { version: 1, leido: ahora, suscripciones }),
      REPARTO_CLAUDE: usado === undefined ? "0" : "1", REPARTO_AGY: "0", REPARTO_CODEX: "0", REPARTO_NVIDIA: "0",
      REPARTO_DSH: "1", REPARTO_SIN_DSH: "0", REPARTO_OPENCODE_FIJO: "[]",
      REPARTO_DSH_FIJO: '{"ollama":[],"opencode":false,"deepseek":false}', REPARTO_NO_DISPONIBLE: "",
      REPARTO_AHORA: ahora, TRAMA_MODELOS: conf,
    },
  });
  assert.ok(r.status === 0 || r.status === 1, r.stderr);
  return { codigo: r.status, ...JSON.parse(r.stdout) };
}

test("mecánico elige Qwen 4 como último recurso sin nube ni cupo", () => {
  for (const usado of [undefined, 1]) {
    const r = elegir("mecanico", config(), usado);
    assert.equal(r.codigo, 0);
    assert.equal(r.modelo, modeloDsh);
    assert.equal(r.todo_lleno, false);
    assert.match(r.motivo, /último recurso: local/);
  }
});

test("código acotado sigue sin candidato cuando no hay nube", () => {
  const r = elegir("codigo-acotado", config());
  assert.equal(r.codigo, 1);
  assert.equal(r.modelo, null);
});

test("un Qwen 4 apagado o sin declarar queda afuera", () => {
  for (const conf of [() => config([qwen.id]), () => config([modeloDsh]), () => config([], [])]) {
    const r = elegir("mecanico", conf());
    assert.equal(r.codigo, 1);
    assert.equal(r.modelo, null);
  }
});

test("declarar Qwen 4 conserva la elección con cupo en la nube", () => {
  const anterior = elegir("mecanico", config([], []), 0.1);
  const nuevo = elegir("mecanico", config(), 0.1);
  assert.match(anterior.modelo, /^claude-/);
  assert.deepEqual(nuevo, anterior);
});

for (const [nombre, estado] of [
  ["libre", { modos: [{ id: "rendimiento", gaming: { activo: false } }] }],
  ["con juego", { modos: [{ id: "rendimiento", gaming: { activo: true } }] }],
  ["con Moonlight", { modos: [{ id: "viaje", detalle: "Moonlight conectado" }] }],
  ["con Moonlight en modo Casa", { modos: [{ id: "viaje", activo: false }] }],
] as const) {
  test(`arranque de Qwen 4 con estado ${nombre}`, { skip: process.platform !== "linux" }, async (t) => {
    const marca = path.join(tmp, "arrancado");
    const env = { HOME: tmp, XDG_CONFIG_HOME: tmp, PA_STATE: tmp, PATH: tmp, TRAMA_MODELOS: config(), HILOS_DSH: path.join(tmp, "node"), MARCA: marca };
    writeFileSync(path.join(tmp, "node"), "", { mode: 0o700 });
    writeFileSync(path.join(tmp, "systemctl"), '#!/bin/sh\ncase "$2" in\n  is-active) exit 3 ;;\n  start) printf "%s" "$3" > "$MARCA" ;;\nesac\n', { mode: 0o700 });
    const modo = `#!/bin/sh\nprintf '%s' '${JSON.stringify(estado)}'\n`;
    const modoBin = path.join(tmp, "modo");
    if (nombre === "con Moonlight en modo Casa") {
      const dirModo = path.join(tmp, "modos");
      mkdirSync(dirModo);
      rmSync(modoBin);
      writeFileSync(path.join(dirModo, "modo"), modo, { mode: 0o700 });
      writeFileSync(path.join(dirModo, "viaje"), '#!/bin/sh\n[ "$1" = cliente ]\n', { mode: 0o700 });
      symlinkSync(path.join(dirModo, "modo"), modoBin);
    } else writeFileSync(modoBin, modo, { mode: 0o700 });
    t.mock.method(globalThis, "fetch", async (url: string) => {
      assert.equal(url, `${qwen.url}/v1/models`);
      try {
        readFileSync(marca);
        return Response.json({ data: [{ id: qwen.modelo }] });
      } catch {
        return new Response(null, { status: 503 });
      }
    });
    const pa = prologo([], env, { out: () => {}, err: () => {} });
    const l = { modelo: modeloDsh, vinoDeReparto: true } as Llamada;
    // Antes de admitir el chequeo no toca el servicio (la GPU queda libre); el arranque y el chequeo de juego van después (ejecutarOtro).
    assert.equal(await motoresDe(pa).chequearDsh!(modeloDsh, l), "");
    assert.throws(() => readFileSync(marca), { code: "ENOENT" });
    const motivo = await levantarQwen4(pa, qwen);
    if (nombre === "libre") {
      assert.equal(motivo, "");
      assert.equal(readFileSync(marca, "utf8"), "qwen-llama-server-qwen4.service");
      rmSync(marca);
    } else {
      assert.match(motivo, /juego o una sesión de Moonlight/);
      assert.throws(() => readFileSync(marca), { code: "ENOENT" });
    }
  });
}

for (const [demora, motivoEsperado, sondasEsperadas] of [
  [61_000, "", 3],
  [300_000, "llama-server no llegó a servir Qwen 4", 2],
] as const) {
  test(`arranque de Qwen 4 tras ${demora / 1000} s de espera simulada`, { skip: process.platform !== "linux" }, async (t) => {
    t.mock.timers.enable({ apis: ["Date", "setTimeout"] });
    const carpeta = mkdtempSync(path.join(tmp, "arranque-"));
    writeFileSync(path.join(carpeta, "systemctl"), "#!/bin/sh\n[ \"$2\" = is-active ] || exit 1\nprintf 'activating\\n'\n", { mode: 0o700 });
    const env = { HOME: carpeta, PATH: carpeta };
    let sondas = 0;
    t.mock.method(globalThis, "fetch", async () => {
      sondas++;
      // El próximo turno del bucle de eventos avanza el reloj, una vez agendada la pausa de la sonda.
      if (sondas === 2) setImmediate(() => t.mock.timers.tick(demora));
      if (sondas === 3) return Response.json({ data: [{ id: qwen.modelo }] });
      return new Response(null, { status: 503 });
    });
    assert.equal(await levantarQwen4({ env, home: carpeta, plat: "linux" }, qwen), motivoEsperado);
    assert.equal(sondas, sondasEsperadas);
  });
}

test("ignorarMoonlight arranca con Moonlight (Viaje o Casa) pero sigue frenando con un juego", { skip: process.platform !== "linux" }, async (t) => {
  const casos = [
    { nombre: "Moonlight en Casa", estado: { modos: [{ id: "viaje", activo: false }] }, viaViaje: true, debeArrancar: true },
    { nombre: "Moonlight en Viaje", estado: { modos: [{ id: "viaje", detalle: "Moonlight conectado" }] }, viaViaje: true, debeArrancar: true },
    { nombre: "juego con Moonlight", estado: { modos: [{ id: "rendimiento", gaming: { activo: true } }, { id: "viaje", detalle: "Moonlight conectado" }] }, viaViaje: true, debeArrancar: false },
  ] as const;
  for (const caso of casos) {
    await t.test(caso.nombre, async (sub) => {
      const carpeta = mkdtempSync(path.join(tmp, "ignorar-moonlight-"));
      const dirModo = path.join(carpeta, "modos");
      mkdirSync(dirModo);
      const marca = path.join(carpeta, "arrancado");
      writeFileSync(path.join(carpeta, "systemctl"), '#!/bin/sh\ncase "$2" in\n  is-active) exit 3 ;;\n  start) printf "%s" "$3" > "$MARCA" ;;\nesac\n', { mode: 0o700 });
      writeFileSync(path.join(dirModo, "modo"), `#!/bin/sh\nprintf '%s' '${JSON.stringify(caso.estado)}'\n`, { mode: 0o700 });
      if (caso.viaViaje) writeFileSync(path.join(dirModo, "viaje"), '#!/bin/sh\n[ "$1" = cliente ]\n', { mode: 0o700 });
      symlinkSync(path.join(dirModo, "modo"), path.join(carpeta, "modo"));
      sub.mock.method(globalThis, "fetch", async () => {
        try {
          readFileSync(marca);
          return Response.json({ data: [{ id: qwen.modelo }] });
        } catch {
          return new Response(null, { status: 503 });
        }
      });
      const pa = { env: { HOME: carpeta, PATH: carpeta, MARCA: marca }, home: carpeta, plat: "linux" as const };
      // Sin la opción (workers), todos los casos siguen frenando.
      assert.match(await levantarQwen4(pa, qwen), /juego o una sesión de Moonlight/);
      assert.throws(() => readFileSync(marca), { code: "ENOENT" });
      // Con ignorarMoonlight (Privado), sólo un juego frena.
      const motivo = await levantarQwen4(pa, qwen, { ignorarMoonlight: true });
      if (caso.debeArrancar) {
        assert.equal(motivo, "");
        assert.equal(readFileSync(marca, "utf8"), "qwen-llama-server-qwen4.service");
      } else {
        assert.match(motivo, /juego en curso/);
        assert.throws(() => readFileSync(marca), { code: "ENOENT" });
      }
    });
  }
});
