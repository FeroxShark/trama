// Lo que le llega a un worker de pa: el entorno sin claves (cli/pa/entorno-worker.ts), la búsqueda web sólo si el pedido la necesita
// (`llevaWeb`), los mensajes sólo a su líder (cli/mcp-trama.ts) y la prioridad baja donde no hay slice de systemd (prioridad.ts).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { atender, varDeWorker } from "../electron/cli/mcp-trama.ts";
import { prologo, type Env } from "../electron/cli/pa/entorno.ts";
import { avisoSacadas, entornoDeCorrida, entornoWorker, pareceClave, proyectoUsaSsh } from "../electron/cli/pa/entorno-worker.ts";
import { argsClaude, armarLanzamiento, avisoTope, correrClaude, entornoBase, llevaWeb, promptDe, type Corrida } from "../electron/cli/pa/lanzar.ts";
import { armarLlamada, claveDeModelo, sinWebOpencode, type DatosLlamada } from "../electron/cli/pa/motores/llamada.ts";
import { bajarPrioridad } from "../electron/cli/pa/prioridad.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const raiz = realpathSync(carpetaTemporal("pa-entorno-"));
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

test("entorno: un nombre terminado en _KEY, una clave de Stripe y una URL con contraseña no pasan; lo público, las rutas y los proxies sí", () => {
  const no: Env = {
    STRIPE_KEY: FALSA, MAPS_KEY: FALSA, OTRA: `sk_live_${"a".repeat(24)}`, PRUEBA_PAGOS: `rk_test_${"a".repeat(24)}`, MI_CLAVE: FALSA,
    DATABASE_URL: "postgres://ana:clave@db.example.com/base", REDIS_URL: "redis://:clave@db.example.com:6379", PIP_EXTRA_INDEX_URL: "https://a.example.com/s https://ana:clave@b.example.com/s",
    NEXT_PUBLIC_MAL: `sk_live_${"a".repeat(24)}`,
  };
  const pasan: Env = {
    STRIPE_PUBLISHABLE_KEY: FALSA, NEXT_PUBLIC_MAPA_KEY: FALSA, VITE_MAPA_KEY: FALSA, TURBO_CACHE_KEY: "v1", GPG_KEY: "A035C8C19219BA821ECEA86B64E628F8D684696D",
    SSL_KEY: "/etc/ssl/private/x.pem", OTRO_SSL_KEY: "C:\\claves\\x.pem", USA_KEY: "1", VACIA_KEY: "",
    HTTPS_PROXY: "http://ana:clave@proxy.example.com:3128", GOPROXY: "https://ana:clave@go.example.com,direct", npm_config_proxy: "http://ana:clave@proxy.example.com",
    API_URL: "https://api.example.com:8443/v1?mail=ana@example.com", REPO: "https://ana@git.example.com/x.git", VITE_DEV: "http://[::1]:5173/",
  };
  const r = entornoWorker({ ...pasan, ...no });
  assert.deepEqual(r.env, pasan);
  assert.deepEqual(r.sacadas, Object.keys(no).sort());
});

test("entorno: de las PA_*, TRAMA_* e HILOS_* sólo quedan afuera las que guardan un secreto", () => {
  const pasan: Env = { TRAMA_CLAVES: "/x/claves.env", TRAMA_TOKEN: "0", PA_AGY_TIMEOUT: "1", TRAMA_REPORTES_URL: "https://x.example.com", HILOS_STATE: "/h" };
  const r = entornoWorker({ ...pasan, TRAMA_REPORTES_CLAVE: FALSA });
  assert.deepEqual(r.env, pasan);
  assert.deepEqual(r.sacadas, ["TRAMA_REPORTES_CLAVE"]);
  assert.deepEqual(entornoWorker({ TRAMA_TOKEN: FALSA }).sacadas, ["TRAMA_TOKEN"]);
});

test("entorno: si cae un par de GIT_CONFIG_*, caen todos (con uno menos git no corre)", () => {
  const r = entornoWorker({ GIT_CONFIG_COUNT: "2", GIT_CONFIG_KEY_0: "a.b", GIT_CONFIG_VALUE_0: "c", GIT_CONFIG_KEY_1: "url.x.insteadOf", GIT_CONFIG_VALUE_1: "https://ana:clave@git.example.com/", GIT_EDITOR: "true" });
  assert.deepEqual(r.env, { GIT_EDITOR: "true" });
  assert.equal(r.sacadas.length, 5);
  const sano: Env = { GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "a.b", GIT_CONFIG_VALUE_0: "c" };
  assert.deepEqual(entornoWorker(sano).env, sano);
});

test("aviso: nombra a SSH_AUTH_SOCK y no a la clave que el motor recibe igual", () => {
  assert.match(avisoSacadas(["SSH_AUTH_SOCK"], "demo"), /^pa: el worker de 'demo' va sin SSH_AUTH_SOCK: .*PA_ENV_WORKER=SSH_AUTH_SOCK\.\n$/);
  assert.match(avisoSacadas(["OTRA_TOKEN", "SSH_AUTH_SOCK"], "demo"), /sin SSH_AUTH_SOCK[^\n]*\n.*una variable con pinta de clave: OTRA_TOKEN/);
  assert.equal(avisoSacadas(["ANTHROPIC_API_KEY"], "demo"), "");
  const claves = { DEEPSEEK_API_KEY: FALSA, OPENCODE_API_KEY: FALSA, NVIDIA_API_KEY: FALSA };
  for (const [motor, modelo, va] of [
    ["dsh", "dsh:deepseek/deepseek-chat", "DEEPSEEK_API_KEY"],
    ["dsh", "dsh:opencode/big-pickle", "OPENCODE_API_KEY"],
    ["dsh", "opencode:nvidia/x/y", "NVIDIA_API_KEY"],
    ["dsh", "opencode:opencode/big-pickle", ""],
    ["claude", "claude-sonnet-5-5", ""],
  ] as const) {
    assert.equal(claveDeModelo(motor, modelo), va, modelo);
    const { pa, err } = paDe(claves);
    const envWorker = entornoBase(armarLanzamiento(pa, corrida({ motor, modelo })));
    for (const k of Object.keys(claves)) assert.equal(err().includes(k), k !== va, `${modelo}: ${k}`);
    // lo que dice el aviso es lo que recibe el motor
    if (motor === "dsh") {
      const ll = armarLlamada(datos({ motor, modelo, env: { ...pa.env }, envWorker }));
      assert.deepEqual(Object.keys(claves).filter((k) => ll.env[k] !== undefined), va ? [va] : [], modelo);
    }
  }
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

test("tope de pasos: a un lector no se le pide commitear", () => {
  const { pa } = paDe();
  for (const [motor, modelo] of [["codex", "codex:gpt-6-sol-high"], ["dsh", "dsh:deepseek/deepseek-chat"]] as const) {
    const texto = promptDe(pa, corrida({ motor, modelo, leer: true }));
    assert.match(texto, /tope de 40 pasos.*escribí el RESULTADO/);
    assert.doesNotMatch(texto, /commite/i);
  }
  assert.match(avisoTope(40), /commiteá/);
});

test("un lector no corre los comandos embebidos de una skill: no pasan por el candado de sólo lectura", () => {
  const { pa } = paDe();
  const de = (leer: boolean) => (JSON.parse(armarLanzamiento(pa, corrida({ leer })).settings) as { disableSkillShellExecution?: boolean }).disableSkillShellExecution;
  assert.equal(de(true), true);
  assert.equal(de(false), undefined);
});

test("opencode sin web: suma los dos deny, conserva lo que había y no toca una config ilegible", () => {
  const de = (previo?: string) => sinWebOpencode({ A: "1", ...(previo === undefined ? {} : { OPENCODE_CONFIG_CONTENT: previo }) });
  assert.deepEqual(JSON.parse(de().OPENCODE_CONFIG_CONTENT!), { permission: { webfetch: "deny", websearch: "deny" } });
  assert.equal(de().A, "1");
  assert.deepEqual(JSON.parse(de('{"model":"m","permission":{"bash":"ask","webfetch":"allow"}}').OPENCODE_CONFIG_CONTENT!), { model: "m", permission: { bash: "ask", webfetch: "deny", websearch: "deny" } });
  for (const roto of ["{no", "[1]", "null", '{"permission":"allow"}']) assert.equal(de(roto).OPENCODE_CONFIG_CONTENT, roto);
  const oc = (web: boolean) => armarLlamada(datos({ motor: "dsh", modelo: "opencode:opencode/big-pickle", web })).env.OPENCODE_CONFIG_CONTENT;
  assert.match(oc(false)!, /"websearch":"deny"/);
  assert.equal(oc(true), undefined);
});

test("varDeWorker: sube hasta el proceso del worker; más arriba de tres o sin worker, vacío", () => {
  const proc = path.join(raiz, "proc");
  for (const [pid, padre, env] of [
    [50, 40, "PA_JEFE_ID=no-es\0"], [40, 30, "A=1\0"], [30, 20, "PA_WORKER=1\0PA_JEFE_ID=id-a\0PA_JEFE=lider a\0"], [20, 1, "PA_WORKER=1\0PA_JEFE_ID=otro\0"],
    [90, 80, "A=1\0"], [80, 50, "A=1\0"], [70, 1, "PA_JEFE_ID=id-a\0"],
  ] as const) {
    mkdirSync(path.join(proc, String(pid)), { recursive: true });
    writeFileSync(path.join(proc, String(pid), "environ"), env);
    writeFileSync(path.join(proc, String(pid), "stat"), `${pid} (un (nombre)) S ${padre} 0`);
  }
  assert.equal(varDeWorker("PA_JEFE_ID", 50, proc), "id-a");
  assert.equal(varDeWorker("PA_JEFE", 40, proc), "lider a");
  assert.equal(varDeWorker("PA_CORRIDA", 40, proc), "");
  assert.equal(varDeWorker("PA_JEFE_ID", 90, proc), "", "a más de tres procesos no llega");
  assert.equal(varDeWorker("PA_JEFE_ID", 70, proc), "", "sin PA_WORKER no es un worker");
  assert.equal(varDeWorker("PA_JEFE_ID", 999, proc), "");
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
  console.log(JSON.stringify({ clave: process.env.X_API_KEY ?? null, jefe: process.env.PA_JEFE_ID, worker: process.env.PA_WORKER, proyecto: process.env.PA_PROYECTO, turnos: process.env.PA_MAX_TURNS, prioridad: p }));
};
ver();
`,
  );
  const { pa, err } = paDe({ X_API_KEY: FALSA });
  const l = armarLanzamiento(pa, corrida());
  mkdirSync(l.dir, { recursive: true });
  assert.equal(await correrClaude(l, { claude: guion }), 0);
  const v = JSON.parse(readFileSync(l.out, "utf8"));
  assert.deepEqual({ ...v, prioridad: v.prioridad >= 10 }, { clave: null, jefe: "id-a", worker: "1", proyecto: "demo", turnos: "40", prioridad: true });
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

test("mandar_mensaje de un worker: firma con su proyecto y su corrida, no con el nombre de su líder", async () => {
  const mio = "11111111-1111-4111-8111-111111111111";
  let de: unknown;
  const firma = async (env: Env, deWorker: Env = {}) => {
    let texto = "";
    await atender(
      { id: 1, method: "tools/call", params: { name: "mandar_mensaje", arguments: { texto: "hola", sid: mio } } },
      { pa: async () => ({ rc: 0, out: "", err: "" }), motor: async (_c: string, a: unknown[]) => ((texto = (a[0] as { texto: string }).texto), (de = (a[0] as { de: unknown }).de), { sid: mio }), ancestroWorker: () => Object.keys(deWorker).length > 0, varDeWorker: (k: string) => deWorker[k] ?? "" } as never,
      env,
    );
    return texto.split("\n")[0];
  };
  const suyo = { PA_JEFE: "lider-a", PA_JEFE_ID: mio, PA_PROYECTO: "demo", PA_CORRIDA: "20261221-100000-1" };
  const esperada = "Mensaje de un worker de pa en demo, corrida 20261221-100000-1 (por el MCP de Trama):";
  assert.equal(await firma({ PA_WORKER: "1", ...suyo }), esperada);
  assert.deepEqual(de, { worker: { proyecto: "demo", corrida: "20261221-100000-1" } }, "el dato: es un worker, sin el sid de su líder");
  assert.equal(await firma({}, suyo), esperada, "codex: los datos salen del proceso de arriba");
  assert.equal(await firma({ PA_WORKER: "1", PA_JEFE: "lider-a", PA_JEFE_ID: mio }), "Mensaje de un worker de pa (por el MCP de Trama):");
  assert.equal(await firma({ PA_JEFE: "lider-a" }), "Mensaje de lider-a (por el MCP de Trama):", "un líder firma con su nombre");
  await firma({ PA_JEFE: "lider-a", PA_JEFE_ID: mio });
  assert.deepEqual(de, { sid: mio, nombre: "lider-a" });
});
