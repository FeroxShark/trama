// Qwen 4 elegido por reparto que no levanta DESPUÉS de la admisión se relanza una vez con Claude en el mismo puesto, y con un
// juego abierto no toma puesto para después rechazarse. De punta a punta con dobles: claude de mentira, reparto de mentira y
// `modo`/`systemctl` falsos que sólo anotan. Nunca se lanza un modelo real ni se toca la GPU.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { after, test } from "node:test";
import { main, type Deps } from "../electron/cli/pa/cli.ts";
import type { Env } from "../electron/cli/pa/entorno.ts";
import { lanzarProyecto } from "../electron/cli/pa/orquesta.ts";
import { ejecutarOtro, esMotorOtro, motoresDe } from "../electron/cli/pa/otros-motores.ts";
import type { Reparto } from "../electron/cli/pa/programas.ts";
import { QWEN4_DSH } from "../electron/cli/reparto.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const SKIP = process.platform === "win32" ? "solo Linux (systemd de usuario)" : false;
const raiz = realpathSync(carpetaTemporal("qwen4-respaldo-"));
after(() => rmSync(raiz, { recursive: true, force: true }));
const HAIKU = "claude-haiku-5-5";

let seq = 0;
function armar(o: { juego?: "siempre" | "una-vez"; extra?: Env } = {}) {
  const base = path.join(raiz, `c${++seq}`);
  const ruta = path.join(base, "demo");
  const home = path.join(base, "home");
  const bin = path.join(base, "bin");
  const state = path.join(base, "estado");
  for (const d of [ruta, bin, path.join(home, ".config", "proyectos")]) mkdirSync(d, { recursive: true });
  const git = (...a: string[]) => spawnSync("git", ["-C", ruta, "-c", "user.email=a@b", "-c", "user.name=x", ...a], { encoding: "utf8" });
  git("init", "-q", "-b", "main");
  git("commit", "-q", "--allow-empty", "-m", "init");
  const guion = (nombre: string, cuerpo: string) => {
    const f = path.join(bin, nombre);
    writeFileSync(f, `#!/bin/sh\n${cuerpo}\n`);
    chmodSync(f, 0o755);
    return f;
  };
  const systemctl = path.join(base, "systemctl.log");
  guion("systemctl", `echo "$@" >> "${systemctl}"\n[ "$2" = is-active ] && exit 3\nexit 1`);
  const libre = `echo '{"modos":[]}'`;
  const ocupado = `echo '{"modos":[{"gaming":{"activo":true}}]}'`;
  const marca = path.join(base, "jugo");
  guion("modo", o.juego === "siempre" ? ocupado : o.juego === "una-vez" ? `if [ -e "${marca}" ]; then ${libre}; else : > "${marca}"; ${ocupado}; fi` : libre);
  symlinkSync(process.execPath, path.join(bin, "node"));
  const dsh = guion("dsh-bin", "exit 0");
  const claude = guion("claude", "echo 9.9.9");
  const pedidos = path.join(base, "reparto.log");
  const repartoSh = guion("reparto-falso", `case "$1" in --tipo) echo "$REPARTO_NO_DISPONIBLE" >> "${pedidos}"\necho '{"modelo":"${HAIKU}","effort":"","motivo":"el que sigue"}';; esac`);
  const runner = path.join(base, "correr.mjs");
  writeFileSync(runner, "");
  const registry = path.join(home, ".config", "proyectos", "registry.json");
  writeFileSync(registry, JSON.stringify({ projects: [{ name: "demo", path: ruta }] }));
  const modelos = path.join(home, "modelos.json");
  writeFileSync(modelos, JSON.stringify({ version: 1, locales: [{ id: "ollama:qwen4", modelo: "qwen4", url: "http://127.0.0.1:9" }] }));
  const env: Env = {
    HOME: home, USERPROFILE: home, XDG_CONFIG_HOME: path.join(home, ".config"), HILOS_STATE: path.join(base, "hilos"),
    CLAUDE_CONFIG_DIR: path.join(base, "claude-config"), PA_STATE: state, PROYECTOS_REGISTRY: registry, TRAMA_MODELOS: modelos,
    PA_MEMINFO: path.join(base, "no-hay-meminfo"), PA_TIPO: "codigo-acotado", PA_JEFE: "", PA_JEFE_ID: "", PA_REPARTO: repartoSh, HILOS_DSH: dsh,
    PA_DSH_CORRER: runner, PATH: `${bin}:/usr/bin:/bin`, ...o.extra,
  };
  return { base, state, env, claude, systemctl, pedidos };
}

async function lanzar(s: ReturnType<typeof armar>, args: string[]) {
  const corridas: { motor: string; modelo: string; puesto: string }[] = [];
  let err = "";
  const reparto: Reparto = {
    ruta: "/falso/reparto",
    ejecutable: () => true,
    enfriado: async () => null,
    elegir: async () => ({ rc: 0, salida: JSON.stringify({ modelo: QWEN4_DSH, motivo: "último recurso: local" }) }),
    tabla: async () => "",
    cuentaPara: async () => "",
    plan: () => 0,
  };
  const deps: Deps = {
    reparto: () => reparto,
    motores: motoresDe,
    claudeConSesion: () => true,
    esEjecutable: () => true,
    proyecto: {
      lanzar: lanzarProyecto({
        claude: s.claude,
        senalesProceso: false,
        juego: { pausaMs: 10 },
        ejecutar: async (lz, op) => {
          corridas.push({ motor: lz.c.motor ?? "", modelo: lz.c.modelo, puesto: lz.c.puesto });
          if (esMotorOtro(lz.c.motor)) return ejecutarOtro(lz, op);
          writeFileSync(lz.out, JSON.stringify({ type: "result", subtype: "success", result: "RESULTADO: listo" }));
          return 0;
        },
      }),
    },
  };
  const rc = await main(["demo", ...args], s.env, { out: () => {}, err: (t) => (err += t) }, deps);
  return { rc, corridas, err };
}

const leer = (f: string) => (existsSync(f) ? readFileSync(f, "utf8") : "");
const puestos = (state: string) => readdirSync(path.join(state, "demo")).filter((f) => f.endsWith(".puesto"));

test("Qwen 4 no levanta tras admitir: se relanza una sola vez con Claude, en el mismo puesto, y lo dice", { skip: SKIP }, async () => {
  const s = armar();
  const r = await lanzar(s, ["--tipo", "mecanico", "tarea"]);
  assert.equal(r.rc, 0, r.err);
  assert.deepEqual(r.corridas.map((c) => [c.motor, c.modelo]), [["dsh", QWEN4_DSH], ["claude", HAIKU]], r.err);
  assert.equal(r.corridas[0]!.puesto, r.corridas[1]!.puesto);
  assert.equal(puestos(s.state).length, 1);
  assert.match(r.err, /Qwen 4 no levantó \(no pude arrancar qwen-llama-server-qwen4\.service\): relanzo con claude-haiku-5-5/);
  assert.match(leer(s.pedidos), /dsh:\*/);
});

test("Qwen 4 pedido con -m que no levanta: falla sin pasar a Claude", { skip: SKIP }, async () => {
  const s = armar();
  const r = await lanzar(s, ["-m", QWEN4_DSH, "tarea"]);
  assert.notEqual(r.rc, 0, r.err);
  assert.match(r.err, /no lanzo 'dsh:ollama\/qwen4': no pude arrancar/);
  assert.deepEqual(r.corridas.map((c) => c.modelo), [QWEN4_DSH], r.err);
});

test("juego abierto y Qwen 4 elegido por reparto: va a Claude antes de tomar puesto, sin tocar systemctl", { skip: SKIP }, async () => {
  const s = armar({ juego: "siempre" });
  const r = await lanzar(s, ["--tipo", "mecanico", "tarea"]);
  assert.equal(r.rc, 0, r.err);
  assert.deepEqual(r.corridas.map((c) => [c.motor, c.modelo]), [["claude", HAIKU]], r.err);
  assert.equal(leer(s.systemctl), "");
  assert.match(r.err, /juego o una sesión de Moonlight.*claude-haiku-5-5/);
});

test("juego abierto y -m Qwen 4 en primer plano: sale 75 sin tomar puesto ni tocar systemctl", { skip: SKIP }, async () => {
  const s = armar({ juego: "siempre" });
  const r = await lanzar(s, ["-m", QWEN4_DSH, "tarea"]);
  assert.equal(r.rc, 75, r.err);
  assert.deepEqual(r.corridas, []);
  assert.equal(leer(s.systemctl), "");
  assert.equal(puestos(s.state).length, 0);
});

test("juego abierto y -m Qwen 4 en segundo plano: hace cola sin puesto hasta que se cierra", { skip: SKIP }, async () => {
  const s = armar({ juego: "una-vez", extra: { PA_ASYNC: "1", PA_TS: "20261211-000000-1" } });
  const r = await lanzar(s, ["-m", QWEN4_DSH, "tarea"]);
  assert.match(r.err, /queda en cola/);
  assert.deepEqual(r.corridas.map((c) => c.modelo), [QWEN4_DSH], r.err);
});
