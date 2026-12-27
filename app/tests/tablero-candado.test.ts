// El `tablero` TS y el de Python escriben el mismo items.jsonl: tienen que respetar un solo candado (el socket de base/lock.ts, que
// el Python toma además de su `flock`). Todo contra un TABLERO_DIR temporal y sin panel.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { tomar } from "../electron/cli/base/lock.ts";
import { esperarHasta } from "./esperar.ts";
import { POSIX } from "./plataforma.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const TMP = carpetaTemporal("hilos-candado-");
after(() => rmSync(TMP, { recursive: true, force: true }));
const PY = fileURLToPath(new URL("../../motor/bin/tablero", import.meta.url));
const TS = fileURLToPath(new URL("../dist-electron/cli/tablero.js", import.meta.url));
const LOCK_URL = pathToFileURL(path.resolve("electron/cli/base/lock.ts")).href;
const opts = { skip: !POSIX || !existsSync(PY) };

function entorno(nombre: string) {
  const casa = path.join(TMP, nombre);
  const dir = path.join(casa, "tablero");
  mkdirSync(dir, { recursive: true });
  const env: NodeJS.ProcessEnv = {
    ...process.env, HOME: casa, TABLERO_DIR: dir, TABLERO_VISTA: path.join(casa, "vista.json"), TABLERO_PANEL: "0",
    PA_STATE: path.join(casa, "pa"), PROYECTOS_REGISTRY: path.join(casa, "registry.json"), TRAMA_DUENO: "Ana",
  };
  delete env.TABLERO_PANEL_URL;
  return { dir, env };
}

function lanzar(rt: "ts" | "py", env: NodeJS.ProcessEnv, args: string[]) {
  const [cmd, guion] = rt === "ts" ? [process.execPath, TS] : ["python3", PY];
  const p = spawn(cmd, [guion, ...args], { env: { ...env, TRAMA_TABLERO: rt }, windowsHide: true, stdio: ["ignore", "ignore", "pipe"] });
  let err = "";
  p.stderr.on("data", (c) => { err += c; });
  const fin = new Promise<{ rc: number | null; err: string }>((ok) => p.on("close", (rc) => ok({ rc, err })));
  return { p, fin };
}
const agregar = (rt: "ts" | "py", env: NodeJS.ProcessEnv, titulo: string) => lanzar(rt, env, ["agregar", "--columna", "sigue", "--igual-va", titulo]);
const items = (dir: string): any[] => readFileSync(path.join(dir, "items.jsonl"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));

test("los dos `tablero` escribiendo a la vez no pierden ningún item ni repiten un id", opts, async () => {
  const { dir, env } = entorno("juntos");
  const RONDAS = 12, POR_RONDA = 4; // de cada uno
  for (let r = 0; r < RONDAS; r++) {
    const tanda = [];
    for (let k = 0; k < POR_RONDA; k++) for (const rt of ["ts", "py"] as const) tanda.push(agregar(rt, env, `${rt} r${r}k${k} ${"abcdefghijkl"[r]!.repeat(9)}${k}`).fin);
    for (const x of await Promise.all(tanda)) assert.equal(x.rc, 0, x.err);
  }
  const hay = items(dir);
  const total = RONDAS * POR_RONDA * 2;
  assert.equal(hay.length, total, `se perdieron ${total - hay.length} de ${total}`);
  assert.equal(new Set(hay.map((x) => x.id)).size, total, "hay ids repetidos");
  assert.deepEqual(readdirSync(dir).filter((x) => x.endsWith(".tmp")), []);
});

test("el Python espera al que tiene el candado del TS", opts, async () => {
  const { dir, env } = entorno("espera");
  const lock = await tomar(path.join(dir, ".lock"));
  assert.ok(lock);
  const { p, fin } = agregar("py", env, "el que espera");
  // Llegó a la fila cuando ya abrió `.lock` (lo primero que hace al escribir); de ahí en más no puede terminar.
  await esperarHasta(() => existsSync(path.join(dir, ".lock")));
  // espera-justificada: se comprueba que NO termina mientras el candado está tomado.
  const antes = await Promise.race([fin.then(() => "terminó"), new Promise((ok) => setTimeout(() => ok("espera"), 400))]);
  assert.equal(antes, "espera");
  assert.equal(p.exitCode, null);
  assert.equal(existsSync(path.join(dir, "items.jsonl")), false);
  await lock.liberar();
  const x = await fin;
  assert.equal(x.rc, 0, x.err);
  assert.equal(items(dir).length, 1);
});

test("si el que tenía el candado murió de golpe, los dos siguen", opts, async () => {
  const { dir, env } = entorno("muerto");
  const dueno = spawn(process.execPath, ["--input-type=module", "-e", `
import { tomar } from ${JSON.stringify(LOCK_URL)};
await tomar(${JSON.stringify(path.join(dir, ".lock"))}, { mantenerVivo: true });
console.log("tomado");
`], { windowsHide: true, stdio: ["ignore", "pipe", "inherit"] });
  await once(dueno.stdout, "data");
  const cola = [agregar("py", env, "desde python"), agregar("ts", env, "desde trama")];
  dueno.kill("SIGKILL");
  for (const x of await Promise.all(cola.map((c) => c.fin))) assert.equal(x.rc, 0, x.err);
  assert.equal(items(dir).length, 2);
});
