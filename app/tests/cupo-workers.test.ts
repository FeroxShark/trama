// Con workers de Claude corriendo (lanzados por ssh, o por un chat de Gemini o ChatGPT) ningún chat de Claude habla, y el cupo quedaba
// viejo: Trama pide el uso oficial cada 5 minutos mientras haya workers vivos o terminados hace menos de 10, con o sin ventanas.
// Los relojes van de mentira; `pa` y `claude` son falsos.
import { after, mock } from "node:test";
// `claude-falso.mjs` se abre por su primera línea, y Windows no abre un `.mjs` así (spawn EFTYPE).
import { testPosix as test } from "./plataforma.ts";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { esperarHasta } from "./esperar.ts";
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

const raiz = path.join(import.meta.dirname, "..");
const tmp = carpetaTemporal("trama-cupo-workers-");
const real = os.homedir();
process.env.PATH = (process.env.PATH ?? "").split(path.delimiter).filter((d) => d && d !== real && !d.startsWith(`${real}${path.sep}`)).join(path.delimiter);
process.env.HOME = path.join(tmp, "casa");
mkdirSync(process.env.HOME);
process.env.USERPROFILE = process.env.APPDATA = process.env.LOCALAPPDATA = process.env.HOME;
for (const k of ["XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_CACHE_HOME", "XDG_STATE_HOME", "PA_WORKER", "PA_JEFE", "PA_JEFE_ID"]) delete process.env[k];
const HILOS = path.join(tmp, "hilos.json");
const LEIDOS = path.join(tmp, "leidos");
// Un `.mjs`: en Windows la app lo corre con node; en Linux, por su primera línea.
const PA = path.join(tmp, "pa-falso.mjs");
writeFileSync(PA, `#!${process.execPath}
import { appendFileSync, readFileSync } from "node:fs";
if (process.argv[2] === "--hilos") {
  appendFileSync(${JSON.stringify(LEIDOS)}, ".\\n");
  process.stdout.write(readFileSync(${JSON.stringify(HILOS)}, "utf8"));
}
`, { mode: 0o755 });
const LOG = path.join(tmp, "claude.log");
Object.assign(process.env, {
  HILOS_STATE: path.join(tmp, "estado"), HILOS_SESIONES: path.join(tmp, "sesiones"), CLAUDE_CONFIG_DIR: path.join(tmp, "claude"), PA_STATE: path.join(tmp, "pa"),
  HILOS_PA: PA, HILOS_CLAUDE: path.join(raiz, "scripts", "claude-falso.mjs"), HILOS_HISTORIAL: "0", HILOS_CLAUDE_SETTINGS: path.join(tmp, "claude-settings.json"),
  TABLERO_DIR: path.join(tmp, "tablero-dir"), PROYECTOS_REGISTRY: path.join(tmp, "registry.json"), TRAMA_FALSO_MS: "1", TRAMA_FALSO_LOG: LOG,
});

const veces = (f: string, que: string) => (existsSync(f) ? readFileSync(f, "utf8").split("\n").filter((l) => l.includes(que)).length : 0);
const pedidos = () => veces(LOG, '"control":"get_usage"');
const lecturas = () => veces(LEIDOS, ".");
const hace = (s: number) => Math.floor(Date.now() / 1000) - s;
const worker = (x: object) => ({ id: "w1", proyecto: "atlas", tarea: "t", modelo: "claude-sonnet-5-5", estado: "trabajando", en_cola: false, jefe_id: null, inicio: hace(60), ...x });
const hay = (...hilos: object[]) => writeFileSync(HILOS, JSON.stringify({ version: 1, hilos }));

mock.timers.enable({ apis: ["setInterval"] });
const nucleo = await import("../electron/nucleo.ts");
const lider = await import("../electron/lider.ts");
hay();
nucleo.armarNucleo();
// Sin ninguna ventana mirando.
nucleo.contarClientes(() => 0);
after(async () => {
  mock.timers.reset();
  await lider.cerrarTodos(true);
});

const CINCO = 310_000;
const espera = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Pasan 5 minutos y se espera a que Trama haya mirado los workers. */
const pasan = async () => {
  const antes = lecturas();
  mock.timers.tick(CINCO);
  await esperarHasta(() => lecturas() > antes, { tope: 15_000 });
  await espera(100);
};
/** El pedido es un `claude` de un rato: se espera a que termine antes de mirar el siguiente. */
const pide = async (cuantos: number) => {
  await pasan();
  await esperarHasta(() => pedidos() >= cuantos, { tope: 15_000 });
  await espera(500);
  assert.equal(pedidos(), cuantos);
};

test("sin ventanas y con workers de Claude, el uso oficial se pide cada 5 minutos y no antes", { timeout: 120_000 }, async () => {
  hay(worker({}));
  mock.timers.tick(CINCO - 1000);
  await espera(400);
  assert.equal(pedidos(), 0, "todavía no pasaron los 5 minutos");
  mock.timers.tick(1000);
  await esperarHasta(() => pedidos() === 1, { tope: 15_000 });
  await espera(500);
  mock.timers.tick(CINCO - 1000);
  await espera(400);
  assert.equal(pedidos(), 1, "nunca más seguido");
  mock.timers.tick(1000);
  await esperarHasta(() => pedidos() === 2, { tope: 15_000 });
  await espera(500);
});

test("uno terminado hace menos de 10 minutos también cuenta; más viejo, en cola o de otro motor, no", { timeout: 120_000 }, async () => {
  let n = pedidos();
  hay(worker({ estado: "listo", fin: hace(9 * 60) }));
  await pide(++n);
  hay(worker({ estado: "murio", murio_en: hace(60) }));
  await pide(++n);
  for (const nada of [
    [],
    [worker({ estado: "listo", fin: hace(11 * 60) })],
    [worker({ modelo: "codex:gpt-6.2-sol-high" }), worker({ modelo: "gemini-4-argon-high" })],
    [worker({ en_cola: true })],
  ]) {
    hay(...nada);
    await pasan();
    await espera(400);
    assert.equal(pedidos(), n, JSON.stringify(nada));
  }
});
