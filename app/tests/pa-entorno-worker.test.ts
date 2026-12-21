// Lo que le llega a un worker de pa: el entorno sin claves (cli/pa/entorno-worker.ts), la búsqueda web sólo si el pedido la necesita
// (`llevaWeb`), los mensajes sólo a su líder (cli/mcp-trama.ts) y la prioridad baja donde no hay slice de systemd (prioridad.ts).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { atender } from "../electron/cli/mcp-trama.ts";
import { prologo, type Env } from "../electron/cli/pa/entorno.ts";
import { entornoDeCorrida, entornoWorker, pareceClave, proyectoUsaSsh } from "../electron/cli/pa/entorno-worker.ts";
import { argsClaude, armarLanzamiento, avisoTope, correrClaude, llevaWeb, promptDe, type Corrida } from "../electron/cli/pa/lanzar.ts";
import { armarLlamada, type DatosLlamada } from "../electron/cli/pa/motores/llamada.ts";
import { bajarPrioridad } from "../electron/cli/pa/prioridad.ts";

const raiz = realpathSync(mkdtempSync(path.join(os.tmpdir(), "pa-entorno-")));
after(() => rmSync(raiz, { recursive: true, force: true }));
const FALSA = "clave-de-mentira";

const paDe = (extra: Env = {}) => {
  let err = "";
  const env: Env = { HOME: raiz, USERPROFILE: raiz, PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, PA_STATE: path.join(raiz, "estado"), PA_SIN_SLICE: "1", ...extra };
  const pa = prologo([], env, { out: () => {}, err: (s) => (err += s) });
  return { pa, err: () => err };
};
const corrida = (extra: Partial<Corrida> = {}): Corrida =>
  ({
    proyecto: "demo", slug: "demo", ts: "20261221-100000-1", ruta: raiz, rutaTrabajo: raiz, rama: "", base: "", origen: "", puesto: "1", leer: false, usaWorktree: false,
    tengoLock: false, modelo: "claude-sonnet-5-5", esfuerzo: "", cuenta: "", tarea: "hacer algo", tareaJefe: "hacer algo", lanzo: "jefe", sid: "s", resume: false, conMcp: false,
    maxTurns: "40", maxBudget: "", autocompact: "", baseDelta: [], jefe: "lider-a", jefeId: "id-a", async: false, ...extra,
  }) as Corrida;

test("entorno: las claves no pasan y lo que usan git, node, wayland, proxies y pa sí", () => {
  const pasan: Env = {
    PATH: "/bin", HOME: "/home/ana", LANG: "es_AR.UTF-8", XDG_RUNTIME_DIR: "/run/user/1000", DBUS_SESSION_BUS_ADDRESS: "unix:path=/x", WAYLAND_DISPLAY: "wayland-1",
    https_proxy: "http://ana:x@proxy:3128", NO_PROXY: "localhost", CARGO_HOME: "/c", GIT_SSH_COMMAND: "ssh -F x", GIT_ASKPASS: "/a", PA_STATE: "/e", TRAMA_CUENTAS: "/t", HILOS_STATE: "/h",
    CLAUDE_CODE_MAX_OUTPUT_TOKENS: "64000", MAX_THINKING_TOKENS: "1", AGY_CLI_FORCE_FILE_TOKEN_STORAGE: "1", KEYBOARD: "es", XDG_SESSION_ID: "2",
  };
  const no: Env = {
    X_API_KEY: FALSA, ANTHROPIC_API_KEY: FALSA, GITHUB_TOKEN: FALSA, GH_TOKEN: FALSA, AWS_SECRET_ACCESS_KEY: FALSA, AWS_ACCESS_KEY_ID: FALSA, DB_PASSWORD: FALSA, MI_SECRETO_SECRET_1: FALSA,
    "npm_config_//registry.npmjs.org/:_authToken": FALSA, RARA: `ghp_${"a".repeat(36)}`, SSH_AUTH_SOCK: "/run/agente",
  };
  const r = entornoWorker({ ...pasan, ...no });
  assert.deepEqual(r.env, pasan);
  assert.deepEqual(r.sacadas, Object.keys(no).sort());
  assert.equal(pareceClave("PATH", "/bin"), false);
});

test("entorno: el registry (env_worker) y PA_ENV_WORKER abren una clave; ANTHROPIC_API_KEY no la abre nadie", () => {
  const reg = path.join(raiz, "registry.json");
  mkdirSync(path.join(raiz, "demo"), { recursive: true });
  writeFileSync(reg, JSON.stringify({ projects: [{ name: "demo", path: path.join(raiz, "demo"), env_worker: ["X_API_KEY", "AWS_*", "ANTHROPIC_API_KEY"] }] }));
  const claves = { X_API_KEY: FALSA, AWS_SECRET_ACCESS_KEY: FALSA, OTRA_TOKEN: FALSA, TERCERA_TOKEN: FALSA, ANTHROPIC_API_KEY: FALSA };
  const { pa } = paDe({ ...claves, PROYECTOS_REGISTRY: reg, PA_ENV_WORKER: "TERCERA_TOKEN" });
  const { env, sacadas } = entornoDeCorrida(pa, { slug: "demo", ruta: path.join(raiz, "demo") });
  assert.equal(env.TERCERA_TOKEN, FALSA);
  assert.equal(env.X_API_KEY, FALSA);
  assert.equal(env.AWS_SECRET_ACCESS_KEY, FALSA);
  assert.ok(sacadas.includes("OTRA_TOKEN") && sacadas.includes("ANTHROPIC_API_KEY"));
  assert.equal(entornoWorker(claves, { permitidas: ["X_API_KEY", "AWS_*"] }).env.AWS_SECRET_ACCESS_KEY, FALSA);
});

test("entorno: SSH_AUTH_SOCK va sólo si el git del proyecto habla SSH", () => {
  const repo = path.join(raiz, "repo");
  mkdirSync(repo, { recursive: true });
  const env: Env = { PATH: process.env.PATH, HOME: raiz, GIT_CONFIG_GLOBAL: path.join(raiz, "nada"), GIT_CONFIG_NOSYSTEM: "1" };
  const git = (...a: string[]) => spawnSync("git", ["-C", repo, ...a], { env: env as NodeJS.ProcessEnv, windowsHide: true });
  git("init", "-q");
  git("remote", "add", "origin", "https://example.com/a/b.git");
  assert.equal(proyectoUsaSsh(repo, env), false);
  git("remote", "set-url", "origin", "git@example.com:a/b.git");
  assert.equal(proyectoUsaSsh(repo, env), true);
  assert.equal(entornoWorker({ SSH_AUTH_SOCK: "/s" }, { usaSsh: true }).env.SSH_AUTH_SOCK, "/s");
});

test("web: el que escribe va sin WebFetch ni WebSearch salvo --web, el tipo lectura o una dirección web en el pedido", () => {
  assert.equal(llevaWeb({ tarea: "arreglar el botón; probá en http://localhost:3000" }), false);
  assert.equal(llevaWeb({ tarea: "seguí https://example.com/guia" }), true);
  assert.equal(llevaWeb({ tarea: "x", web: true }), true);
  assert.equal(llevaWeb({ tarea: "x", leer: true }), true);
  assert.equal(llevaWeb({ tarea: "x", tipo: "lectura" }), true);
  const { pa } = paDe();
  const apagadas = (web: boolean) => {
    const a = argsClaude(pa, corrida({ web }), { contrato: "k", settings: "{}", nombre: "n" });
    return a[a.indexOf("--disallowedTools") + 1]!.split(",");
  };
  assert.ok(apagadas(false).includes("WebFetch") && apagadas(false).includes("WebSearch"));
  assert.ok(!apagadas(true).includes("WebFetch"));
});

const datos = (d: Partial<DatosLlamada>): DatosLlamada =>
  ({
    motor: "codex", modelo: "codex:gpt-6-sol-high", contrato: "C", prompt: "T", compartir: false, rutaTrabajo: raiz, ruta: raiz, rama: "r", dir: raiz, ts: "1", hb: "", mapaProy: "",
    env: { HOME: raiz, PATH: "/usr/bin", X_API_KEY: FALSA }, envWorker: { HOME: raiz, PATH: "/usr/bin" }, io: { err: () => {} }, plat: "linux", ...d,
  }) as DatosLlamada;

test("otros motores: sin la clave, sin web si no se pidió, y el tope de pasos dicho de entrada en codex", () => {
  const codex = armarLlamada(datos({ web: false }));
  assert.equal(codex.env.X_API_KEY, undefined);
  assert.ok(codex.args.includes("web_search=disabled"));
  assert.ok(!armarLlamada(datos({ web: true })).args.includes("web_search=disabled"));
  const agy = armarLlamada(datos({ motor: "agy", modelo: "gemini-4-neon-high", web: false }));
  assert.equal(agy.env.PA_WEB, "0");
  assert.equal(agy.env.X_API_KEY, undefined);
  const { pa } = paDe();
  assert.ok(promptDe(pa, corrida({ motor: "codex" })).includes(avisoTope(40)));
  assert.match(avisoTope(40), /tope de 40 pasos.*paso 32/);
  assert.ok(!promptDe(pa, corrida()).includes(avisoTope(40)), "claude recibe el aviso en el medio");
});

test("prioridad: sin slice el worker baja apenas nace, no se vuelve a subir y PA_PRIORIDAD_NORMAL=1 lo apaga", () => {
  const puesto: number[] = [];
  const poner = (_p: number, n: number) => void puesto.push(n);
  assert.equal(bajarPrioridad(1, {}, { leer: () => 0, poner }), true);
  assert.equal(bajarPrioridad(1, {}, { leer: () => 15, poner }), true);
  assert.equal(bajarPrioridad(1, { PA_PRIORIDAD_NORMAL: "1" }, { leer: () => 0, poner }), false);
  assert.deepEqual(puesto, [os.constants.priority.PRIORITY_BELOW_NORMAL]);
});

test("un worker de mentira: no ve X_API_KEY, sabe de quién es y corre con prioridad baja", async () => {
  const guion = path.join(raiz, "claude-falso.mjs");
  // la prioridad se baja apenas nace: el guion la mira hasta verla (o hasta 5 s)
  writeFileSync(
    guion,
    `import os from "node:os";
const fin = Date.now() + 5000;
const ver = () => {
  const p = os.getPriority();
  if (p < 10 && Date.now() < fin) return setTimeout(ver, 20); // espera-justificada: la prioridad la pone el padre después del spawn
  console.log(JSON.stringify({ clave: process.env.X_API_KEY ?? null, jefe: process.env.PA_JEFE_ID, worker: process.env.PA_WORKER, turnos: process.env.PA_MAX_TURNS, prioridad: p }));
};
ver();
`,
  );
  const { pa, err } = paDe({ X_API_KEY: FALSA });
  const l = armarLanzamiento(pa, corrida());
  mkdirSync(l.dir, { recursive: true });
  assert.equal(await correrClaude(l, { claude: guion }), 0);
  const v = JSON.parse(readFileSync(l.out, "utf8"));
  assert.deepEqual({ ...v, prioridad: v.prioridad >= 10 }, { clave: null, jefe: "id-a", worker: "1", turnos: "40", prioridad: true });
  assert.match(err(), /no recibe una variable con pinta de clave: X_API_KEY/);
  assert.ok(!err().includes(FALSA), "el valor nunca se escribe");
});

test("mandar_mensaje: un worker sólo le escribe a su líder", async () => {
  const mio = "11111111-1111-4111-8111-111111111111";
  const otro = "22222222-2222-4222-8222-222222222222";
  const enviados: unknown[] = [];
  const mandar = async (args: Record<string, string>) => {
    const r = (await atender(
      { id: 1, method: "tools/call", params: { name: "mandar_mensaje", arguments: { texto: "hola", ...args } } },
      { pa: async () => ({ rc: 0, out: "", err: "" }), motor: async (_c: string, a: unknown[]) => (enviados.push(a), { sid: mio, nombre: "lider-a" }) } as never,
      { PA_WORKER: "1", PA_JEFE: "lider-a", PA_JEFE_ID: mio },
    )) as { result: { isError?: boolean; content: { text: string }[] } };
    return r.result;
  };
  assert.match((await mandar({ sid: otro })).content[0]!.text, /sólo le escribe a su propio líder \(lider-a\)/);
  assert.equal((await mandar({ lider: "canto" })).isError, true);
  assert.equal(enviados.length, 0);
  assert.notEqual((await mandar({ sid: mio })).isError, true);
  assert.notEqual((await mandar({ lider: "lider-a" })).isError, true);
  assert.equal(enviados.length, 2);
});
