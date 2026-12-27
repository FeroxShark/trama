// Lo que una corrida TERMINADA deja vivo y es de su worktree (o de /tmp/pa-prueba-*) se cierra al pasar por `pa --estado`
// (procesos-corrida.ts, `cerrarSobrantes`). Los procesos son `sleep`/`node` propios de cada test; nunca se toca un pid ajeno.
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { after, test } from "node:test";
import { VAR_CORRIDA, cerrarSobrantes, procesosDeCorrida } from "../electron/cli/pa/procesos-corrida.ts";
import { esperarHasta } from "./esperar.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const linux = process.platform === "linux";
const raiz = realpathSync(carpetaTemporal("pa-sobrantes-"));
after(() => rmSync(raiz, { recursive: true, force: true }));

const hijos: ChildProcess[] = [];
after(() => {
  for (const h of hijos) h.kill("SIGKILL");
});

/** Un estado de pa de prueba con sus corridas: `[id, worktree, puesto]`. */
function estadoCon(nombre: string, corridas: [string, string, string][]): string {
  const state = path.join(raiz, nombre);
  for (const [id, ruta, puesto] of corridas) {
    mkdirSync(path.join(state, "demo"), { recursive: true });
    writeFileSync(path.join(state, "demo", `${id}.corrida`), `ruta_trabajo=${ruta}\nrama=pa/demo/x\nproyecto=demo\npuesto=${puesto}\n`);
    writeFileSync(path.join(state, "demo", `${id}.log`), "");
  }
  return state;
}

/** Un proceso con la etiqueta de la corrida `id`, con su cwd (y argumentos) dados. */
async function lanzar(id: string, cwd: string, cmd: string[]): Promise<ChildProcess> {
  const [orden, ...args] = cmd;
  const h = spawn(orden!, args, { cwd, env: { ...process.env, [VAR_CORRIDA]: id }, stdio: "ignore", windowsHide: true });
  hijos.push(h);
  // espera a que exec haya cambiado el entorno del hijo (antes de exec hereda el de este proceso)
  await esperarHasta(() => procesosDeCorrida(id).some((p) => p.pid === h.pid), { tope: 5000 });
  return h;
}

const muerto = (h: ChildProcess) => h.exitCode !== null || h.signalCode !== null;

test("corrida terminada: su sleep en el worktree se baja y el log lo registra", { skip: !linux }, async () => {
  const wt = path.join(raiz, "wt-muerta");
  mkdirSync(wt, { recursive: true });
  const id = "20261211-100000-t1";
  const state = estadoCon("s1", [[id, wt, "2"]]);
  const h = await lanzar(id, wt, ["sleep", "600"]);
  const salio = await cerrarSobrantes({ plat: "linux", state, vivas: new Set(), edadMinMs: 0 });
  assert.deepEqual(salio.map((p) => p.pid), [h.pid]);
  await esperarHasta(() => muerto(h), { tope: 5000 });
  assert.equal(h.signalCode, "SIGTERM");
  assert.equal(readFileSync(path.join(state, "demo", `${id}.log`), "utf8"), `procesos sobrantes cerrados: ${h.pid} sleep 600\n`);
});

test("corrida VIVA en el mismo worktree: su worktree no se usa para cerrar nada y el proceso queda intacto", { skip: !linux }, async () => {
  const wt = path.join(raiz, "wt-compartida");
  mkdirSync(wt, { recursive: true });
  const muerta = "20261211-100000-t2";
  const viva = "20261211-100000-t3";
  const state = estadoCon("s2", [
    [muerta, wt, "2"],
    [viva, wt, "3"],
  ]);
  const h = await lanzar(muerta, wt, ["sleep", "600"]);
  const salio = await cerrarSobrantes({ plat: "linux", state, vivas: new Set([viva]), edadMinMs: 0, esperaMs: 300, pasoMs: 50 });
  assert.deepEqual(salio, []);
  assert.equal(muerto(h), false);
  assert.equal(readFileSync(path.join(state, "demo", `${muerta}.log`), "utf8"), "");
});

test("proceso FUERA del worktree de su corrida: intacto", { skip: !linux }, async () => {
  const wt = path.join(raiz, "wt-fuera-de-la-corrida");
  const otro = path.join(raiz, "otra-carpeta");
  mkdirSync(wt, { recursive: true });
  mkdirSync(otro, { recursive: true });
  const id = "20261211-100000-t4";
  const state = estadoCon("s3", [[id, wt, "2"]]);
  const h = await lanzar(id, otro, ["sleep", "600"]);
  const salio = await cerrarSobrantes({ plat: "linux", state, vivas: new Set(), edadMinMs: 0, esperaMs: 300, pasoMs: 50 });
  assert.deepEqual(salio, []);
  assert.equal(muerto(h), false);
});

test("un proceso de /tmp/pa-prueba-* de una corrida terminada se baja aunque su cwd sea otro", { skip: !linux }, async () => {
  const wt = path.join(raiz, "wt-prueba");
  mkdirSync(wt, { recursive: true });
  const id = "20261211-100000-t5";
  const state = estadoCon("s4", [[id, wt, "2"]]);
  // espera-justificada: el proceso hijo tiene que quedar vivo hasta que cerrarSobrantes lo baje
  const h = await lanzar(id, path.join(raiz), [process.execPath, "-e", "setTimeout(() => {}, 600000)", "/tmp/pa-prueba-test-sobrantes"]);
  const salio = await cerrarSobrantes({ plat: "linux", state, vivas: new Set(), edadMinMs: 0 });
  assert.deepEqual(salio.map((p) => p.pid), [h.pid]);
  await esperarHasta(() => muerto(h), { tope: 5000 });
});

test("con la edad mínima por defecto (10 min), un proceso recién lanzado no se toca", { skip: !linux }, async () => {
  const wt = path.join(raiz, "wt-reciente");
  mkdirSync(wt, { recursive: true });
  const id = "20261211-100000-t6";
  const state = estadoCon("s5", [[id, wt, "2"]]);
  const h = await lanzar(id, wt, ["sleep", "600"]);
  const salio = await cerrarSobrantes({ plat: "linux", state, vivas: new Set() });
  assert.deepEqual(salio, []);
  assert.equal(muerto(h), false);
});
