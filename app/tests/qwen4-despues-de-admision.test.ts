// Qwen 4 (dsh:ollama/qwen4) no toca la GPU antes de la admisión: el chequeo previo sólo mira lo que no carga el modelo, y el
// arranque del servidor (systemctl start) lo hace ejecutarOtro, ya admitido. Dobles: un systemctl falso que sólo anota su llamada,
// un node falso en el PATH y modelos.json en un HOME temporal. Nunca se lanza un modelo real.
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { motoresDe, ejecutarOtro } from "../electron/cli/pa/otros-motores.ts";
import { armarLanzamiento, type Corrida } from "../electron/cli/pa/lanzar.ts";
import { prologo } from "../electron/cli/pa/entorno.ts";
import type { Llamada } from "../electron/cli/pa/politica.ts";
import { QWEN4_DSH } from "../electron/cli/reparto.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const SKIP = process.platform === "win32" ? "solo Linux (systemd de usuario)" : false;

function armar(t: { after: (f: () => void) => void }, conQwen: boolean) {
  const raiz = carpetaTemporal("qwen4-admision-");
  t.after(() => rmSync(raiz, { recursive: true, force: true }));
  const bin = path.join(raiz, "bin");
  mkdirSync(bin);
  const log = path.join(raiz, "systemctl.log");
  // systemctl falso: anota la llamada y dice «inactive» (si el código llamara a start, quedaría en el log)
  writeFileSync(path.join(bin, "systemctl"), `#!/bin/sh\necho "$@" >> "${log}"\necho inactive\nexit 3\n`);
  chmodSync(path.join(bin, "systemctl"), 0o755);
  symlinkSync(process.execPath, path.join(bin, "node"));
  const dsh = path.join(raiz, "dsh-bin");
  writeFileSync(dsh, "#!/bin/sh\nexit 0\n");
  chmodSync(dsh, 0o755);
  const runner = path.join(raiz, "correr.mjs");
  writeFileSync(runner, "");
  const home = path.join(raiz, "home");
  mkdirSync(home);
  const modelos = path.join(raiz, "modelos.json");
  writeFileSync(modelos, JSON.stringify({
    version: 1,
    locales: conQwen ? [{ id: "ollama:qwen4", modelo: "qwen4", url: "http://127.0.0.1:9" }] : [],
  }));
  const env = {
    PATH: bin, HOME: home, USERPROFILE: home, TRAMA_MODELOS: modelos, PA_STATE: path.join(raiz, "estado"), HILOS_DSH: dsh,
    PA_DSH_CORRER: runner, CLAUDE_CONFIG_DIR: path.join(raiz, "claude"),
  };
  const io = { out: () => {}, err: () => {} };
  const pa = prologo([], env, io);
  return { raiz, pa, log, env };
}

test("chequeo previo de Qwen 4: no arranca el servicio ni lo consulta (la GPU queda libre hasta la admisión)", { skip: SKIP }, async (t) => {
  const { pa, log } = armar(t, true);
  const l = { proyecto: "demo", tarea: "x", modelo: QWEN4_DSH, vinoDeReparto: false } as unknown as Llamada;
  const motivo = await motoresDe(pa).chequearDsh?.(QWEN4_DSH, l);
  assert.equal(motivo, "");
  assert.equal(existsSync(log), false, "systemctl no se tocó antes de admitir");
});

test("Qwen 4 sin declarar: ejecutarOtro corta con 95 y no toca systemctl", { skip: SKIP }, async (t) => {
  const { pa, raiz, log } = armar(t, false);
  const c: Corrida = {
    proyecto: "demo", slug: "demo", ts: "1", ruta: raiz, rutaTrabajo: raiz, rama: "", base: "", origen: "", puesto: "",
    leer: false, usaWorktree: false, tengoLock: false, modelo: QWEN4_DSH, motor: "dsh", esfuerzo: "", cuenta: "",
    tarea: "x", tareaJefe: "", lanzo: "jefe", sid: "sesion", resume: false, conMcp: false, maxTurns: "",
    maxBudget: "", autocompact: "", baseDelta: [], jefe: "", jefeId: "", async: false,
  };
  const l = armarLanzamiento(pa, c);
  mkdirSync(l.dir, { recursive: true });
  const rc = await ejecutarOtro(l, { alArrancar: () => {} });
  assert.equal(rc, 95);
  assert.match(readFileSync(l.err, "utf8"), /no lanzo 'dsh:ollama\/qwen4': Qwen 4 no está declarado/);
  assert.equal(existsSync(log), false);
});

test("Qwen 4 declarado pero sin servicio: ejecutarOtro levanta, no responde y corta con 95 (sin correr el runner)", { skip: SKIP }, async (t) => {
  const { pa, raiz, log } = armar(t, true);
  const c: Corrida = {
    proyecto: "demo", slug: "demo", ts: "2", ruta: raiz, rutaTrabajo: raiz, rama: "", base: "", origen: "", puesto: "",
    leer: false, usaWorktree: false, tengoLock: false, modelo: QWEN4_DSH, motor: "dsh", esfuerzo: "", cuenta: "",
    tarea: "x", tareaJefe: "", lanzo: "jefe", sid: "sesion", resume: false, conMcp: false, maxTurns: "",
    maxBudget: "", autocompact: "", baseDelta: [], jefe: "", jefeId: "", async: false,
  };
  const l = armarLanzamiento(pa, c);
  mkdirSync(l.dir, { recursive: true });
  const rc = await ejecutarOtro(l, { alArrancar: () => {} });
  assert.equal(rc, 95);
  assert.ok(existsSync(log), "recién acá se consulta systemctl (ya admitido)");
  assert.doesNotMatch(readFileSync(log, "utf8"), /start/, "con modo ausente no hay arranque a ciegas");
});
