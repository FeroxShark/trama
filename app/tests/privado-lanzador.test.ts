// Privado: el lanzador puro (argv del guardián, del encierro, entorno y prompt). No lanza nada.
import { test } from "node:test";
import assert from "node:assert/strict";
import { entornoDshConsulta, promptPrivado, argvClaudePrivado, argvDshPrivado, argvEncierro, argvGuardian, entornoDshPrivado, entornoPrivado, nodoAdentro, PROMPT_PRIVADO, type RutaSistema } from "../electron/privado/lanzador.ts";
import { PROMPT_LOCAL } from "../electron/lider-arma.ts";

const SID = "11111111-2222-4333-8444-555555555555";
const SISTEMA: RutaSistema[] = [
  { ruta: "/lib", enlace: "usr/lib" },
  { ruta: "/lib64", enlace: "usr/lib" },
  { ruta: "/bin", enlace: "usr/bin" },
  { ruta: "/sbin", enlace: "usr/bin" },
];
const BASE = {
  pidGuardian: 4242,
  uid: 1000,
  gid: 1000,
  montaje: "/tmp/privado/claro",
  claude: "/usr/local/bin/claude",
  cwd: "/boveda/proyectos/demo",
  resolv: { origen: "/run/user/1000/trama/privado-resolv.conf", destino: "/run/systemd/resolve/stub-resolv.conf" },
  sistema: SISTEMA,
  comando: ["claude", "-p"],
};

/** Corre `f` con variables que NO deben colarse en el entorno del encierro, y las devuelve a su valor después. */
function conVariablesPeligrosas<T>(f: () => T): T {
  const previas = { ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY, SSH_AUTH_SOCK: process.env.SSH_AUTH_SOCK };
  process.env.ANTHROPIC_API_KEY = "sk-ant-no-debe-llegar";
  process.env.SSH_AUTH_SOCK = "/tmp/ssh-no-debe-llegar";
  try {
    return f();
  } finally {
    for (const [k, v] of Object.entries(previas)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

test("argvGuardian arma unshare con sus namespaces y el guion", () => {
  assert.deepEqual(argvGuardian({ nodo: "/usr/bin/node", guion: "/x/guardian.mjs", args: ["a"] }), {
    cmd: "unshare",
    args: ["-Urmnp", "--fork", "--kill-child", "--mount-proc", "/usr/bin/node", "/x/guardian.mjs", "a"],
  });
});

test("argvEncierro: la cadena exacta, comparada como array", () => {
  const r = argvEncierro(BASE);
  assert.equal(r.cmd, "/usr/bin/prlimit");
  assert.deepEqual(r.args, [
    "--core=1:1",
    "/usr/bin/nsenter",
    "-t",
    "4242",
    "-U",
    "-m",
    "-n",
    "-p",
    "--preserve-credentials",
    "--",
    "/usr/bin/bwrap",
    "--unshare-user",
    "--uid",
    "1000",
    "--gid",
    "1000",
    "--unshare-pid",
    "--unshare-ipc",
    "--unshare-uts",
    "--die-with-parent",
    "--new-session",
    "--ro-bind",
    "/usr",
    "/usr",
    "--ro-bind",
    "/etc",
    "/etc",
    "--symlink",
    "usr/lib",
    "/lib",
    "--symlink",
    "usr/lib",
    "/lib64",
    "--symlink",
    "usr/bin",
    "/bin",
    "--symlink",
    "usr/bin",
    "/sbin",
    "--proc",
    "/proc",
    "--dev",
    "/dev",
    "--tmpfs",
    "/tmp",
    "--tmpfs",
    "/run",
    "--ro-bind",
    "/run/user/1000/trama/privado-resolv.conf",
    "/run/systemd/resolve/stub-resolv.conf",
    "--tmpfs",
    "/home",
    "--bind",
    "/tmp/privado/claro",
    "/boveda",
    "--tmpfs",
    "/boveda/.anfitrion",
    "--ro-bind",
    "/usr/local/bin/claude",
    "/opt/trama/claude",
    "--chdir",
    "/boveda/proyectos/demo",
    "--",
    "claude",
    "-p",
  ]);
});

test("argvEncierro: un sistema sin enlace va como --ro-bind", () => {
  const r = argvEncierro({ ...BASE, sistema: [{ ruta: "/lib", enlace: null }] });
  const i = r.args.indexOf("/lib");
  assert.deepEqual(r.args.slice(i - 1, i + 2), ["--ro-bind", "/lib", "/lib"]);
});

test("argvEncierro: nunca trae las banderas prohibidas", () => {
  const args = argvEncierro(BASE).args;
  for (const prohibido of ["--setenv", "--clearenv", "--share-net", "--dev-bind"]) assert.equal(args.includes(prohibido), false, prohibido);
  assert.equal(args.some((a, i) => a === "--ro-bind" && args[i + 1] === "/" && args[i + 2] === "/"), false);
  assert.equal(args.some((a, i) => a === "--bind" && args[i + 1] === "/" && args[i + 2] === "/"), false);
});

test("argvEncierro: --core=1:1 presente y primero", () => {
  const args = argvEncierro(BASE).args;
  assert.equal(args[0], "--core=1:1");
  assert.equal(args.includes("--core=0:0"), false);
});

test("argvEncierro: uid 0 se rechaza", () => {
  assert.throws(() => argvEncierro({ ...BASE, uid: 0 }), /root/);
});

test("argvEncierro: un cwd fuera de /boveda se rechaza", () => {
  assert.throws(() => argvEncierro({ ...BASE, cwd: "/home/persona" }), /fuera de \/boveda/);
  assert.throws(() => argvEncierro({ ...BASE, cwd: "/bovedax" }), /fuera de \/boveda/);
  assert.doesNotThrow(() => argvEncierro({ ...BASE, cwd: "/boveda" }));
});

test("argvEncierro: el resolv.conf del encierro no puede salir de la bóveda", () => {
  for (const origen of [BASE.montaje, `${BASE.montaje}/estado/resolv.conf`, "relativo", "/tmp/x/../privado/claro/r"])
    assert.throws(() => argvEncierro({ ...BASE, resolv: { ...BASE.resolv, origen } }), /origen/, origen);
  assert.doesNotThrow(() => argvEncierro({ ...BASE, resolv: { ...BASE.resolv, origen: `${BASE.montaje}-fuera/r` } }));
});

test("argvEncierro: el resolv.conf se monta sólo dentro de /etc, /usr o /run; si no, arranca sin él", () => {
  const con = (destino: string | null) => argvEncierro({ ...BASE, resolv: { ...BASE.resolv, destino } }).args;
  for (const destino of ["/etc/resolv.conf", "/usr/lib/systemd/resolv.conf", "/run/NetworkManager/resolv.conf"]) {
    const args = con(destino);
    const i = args.indexOf(BASE.resolv.origen);
    assert.deepEqual(args.slice(i - 1, i + 2), ["--ro-bind", BASE.resolv.origen, destino]);
  }
  const sin = con(null);
  assert.equal(sin.includes(BASE.resolv.origen), false);
  for (const destino of ["/mnt/wsl/resolv.conf", "/run", "/etcx/resolv.conf", "/run/../boveda/r", "etc/resolv.conf"])
    assert.deepEqual(con(destino), sin, destino);
});

test("entornoPrivado: exactamente las claves de la lista, aunque process.env tenga API key y SSH", () => {
  conVariablesPeligrosas(() => {
    const e = entornoPrivado({ url: "http://127.0.0.1:8080", modelo: "qwen-x", effort: "high", ctx: 32768 });
    assert.deepEqual(Object.keys(e).sort(), [
      "ANTHROPIC_BASE_URL",
      "ANTHROPIC_DEFAULT_HAIKU_MODEL",
      "ANTHROPIC_DEFAULT_OPUS_MODEL",
      "ANTHROPIC_DEFAULT_SONNET_MODEL",
      "ANTHROPIC_MODEL",
      "ANTHROPIC_SMALL_FAST_MODEL",
      "CLAUDE_CODE_AUTO_COMPACT_WINDOW",
      "CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC",
      "CLAUDE_CODE_EXTRA_BODY",
      "CLAUDE_CODE_MAX_CONTEXT_TOKENS",
      "CLAUDE_CODE_MAX_OUTPUT_TOKENS",
      "CLAUDE_CODE_SUBAGENT_MODEL",
      "CLAUDE_CONFIG_DIR",
      "CLAUDE_LOCAL",
      "DISABLE_AUTOUPDATER",
      "DISABLE_TELEMETRY",
      "HOME",
      "LANG",
      "PATH",
      "TERM",
      "TRAMA_PRIVADO",
    ]);
    assert.equal(e.PATH, "/opt/trama:/usr/bin");
    assert.equal(e.HOME, "/boveda");
    assert.equal(e.CLAUDE_CONFIG_DIR, "/boveda/estado/claude");
    assert.equal(e.LANG, "C.UTF-8");
    assert.equal(e.ANTHROPIC_BASE_URL, "http://127.0.0.1:8080");
    assert.equal(e.ANTHROPIC_MODEL, "qwen-x");
    assert.equal(e.CLAUDE_CODE_MAX_CONTEXT_TOKENS, "32768");
    assert.equal(e.CLAUDE_CODE_MAX_OUTPUT_TOKENS, "8192");
    assert.equal(e.TRAMA_PRIVADO, "1");
    assert.equal(e.CLAUDE_LOCAL, "1");
    assert.deepEqual(JSON.parse(e.CLAUDE_CODE_EXTRA_BODY), {
      chat_template_kwargs: { reasoning_effort: "high", preserve_reasoning: false, preserve_thinking: false },
      extra_params: { reasoning_budget_tokens: 4096 },
    });
    assert.equal(Object.values(e).some((v) => v.includes("sk-ant-no-debe-llegar") || v.includes("ssh-no-debe-llegar")), false);
  });
});

test("entornoPrivado: ajusta el esfuerzo según niveles y apaga preserve/tope con off", () => {
  const qwen4 = entornoPrivado({ url: "http://127.0.0.1:8080", modelo: "qwen4", effort: "medium", ctx: 131072, niveles: ["low", "high", "xhigh"] });
  assert.deepEqual(JSON.parse(qwen4.CLAUDE_CODE_EXTRA_BODY), {
    chat_template_kwargs: { reasoning_effort: "high", preserve_reasoning: false, preserve_thinking: false },
    extra_params: { reasoning_budget_tokens: 8192 },
  });
  const off = entornoPrivado({ url: "http://127.0.0.1:8080", modelo: "qwen4", effort: "off", ctx: 131072, niveles: ["low", "high", "xhigh"] });
  assert.deepEqual(JSON.parse(off.CLAUDE_CODE_EXTRA_BODY), {
    chat_template_kwargs: { enable_thinking: false, preserve_reasoning: false, preserve_thinking: false },
  });
});

test("entornoPrivado: url que no es loopback se rechaza", () => {
  for (const url of ["https://api.anthropic.com", "http://192.168.0.5:8080", "http://example.com"])
    assert.throws(() => entornoPrivado({ url, modelo: "m", effort: "high", ctx: 4096 }), /loopback/, url);
});

test("PROMPT_PRIVADO: sin tablero, sin pa ni nombres de proyectos", () => {
  assert.equal(PROMPT_PRIVADO.includes("tablero"), false);
  assert.equal(PROMPT_PRIVADO.includes("pa "), false);
  assert.match(PROMPT_PRIVADO, /\/boveda/);
  assert.match(PROMPT_PRIVADO, /internet por Bash \(curl, git, pip, npm\)/);
  assert.match(PROMPT_PRIVADO, /\/boveda\/estado/);
  assert.equal(PROMPT_PRIVADO.includes("No tenés internet"), false);
});

test("argvClaudePrivado: lleva PROMPT_PRIVADO, no PROMPT_LOCAL, bypass y sólo lo de la bóveda", () => {
  const a = argvClaudePrivado({ modelo: "qwen-x", effort: "high", sid: SID, nombre: "privado-1", resume: false, ctx: 32768, url: "http://127.0.0.1:8080" });
  assert.equal(a[0], "/opt/trama/claude");
  assert.ok(a.includes(PROMPT_PRIVADO));
  assert.equal(a.includes(PROMPT_LOCAL), false);
  assert.equal(a.some((x) => x.includes(PROMPT_LOCAL)), false);
  assert.ok(a.includes("--dangerously-skip-permissions"));
  const valor = (flag: string) => a[a.indexOf(flag) + 1];
  assert.equal(a.includes("--bare"), false);
  assert.ok(a.includes("--strict-mcp-config"));
  assert.equal(valor("--setting-sources"), "user");
  assert.equal(valor("--mcp-config"), "/boveda/estado/claude/mcp.json");
  assert.equal(valor("--plugin-dir"), "/boveda/estado/claude/plugins");
  assert.equal(valor("--tools"), "Bash,Read,Edit,Write,Glob,Grep,Skill,ExitPlanMode,AskUserQuestion");
  assert.equal(valor("--permission-prompt-tool"), "stdio");
  assert.deepEqual(JSON.parse(valor("--settings")), { apiKeyHelper: "echo trama-local", useAutoModeDuringPlan: false });
  assert.equal(a.includes("--effort"), false);
});

test("argvClaudePrivado: el modo del chat va al argv, siempre con los permisos por stdio", () => {
  const base = { modelo: "qwen-x", effort: "high", sid: SID, nombre: "privado-1", resume: true, ctx: 32768, url: "http://127.0.0.1:8080" };
  for (const modo of ["default", "acceptEdits", "plan"] as const) {
    const a = argvClaudePrivado({ ...base, modo });
    assert.equal(a[a.indexOf("--permission-mode") + 1], modo);
    assert.equal(a.includes("--dangerously-skip-permissions"), false);
    assert.ok(a.includes("--allow-dangerously-skip-permissions"));
    assert.equal(a[a.indexOf("--permission-prompt-tool") + 1], "stdio");
  }
  assert.ok(argvClaudePrivado({ ...base, modo: "bypassPermissions" }).includes("--dangerously-skip-permissions"));
});

test("argvClaudePrivado: url que no es loopback se rechaza", () => {
  assert.throws(() => argvClaudePrivado({ modelo: "m", effort: "high", sid: SID, nombre: "p", resume: false, ctx: 4096, url: "https://x.test" }), /loopback/);
});

const DSH_HOST = { paquete: "/home/persona/.local/lib/node_modules/@deepseek-ai/dsh", dist: "/opt/app/dist-electron" };

test("argvEncierro: lo de dsh va de sólo lectura en sus lugares de /opt/trama", () => {
  const args = argvEncierro({ ...BASE, dsh: DSH_HOST }).args;
  for (const [origen, destino] of [
    [DSH_HOST.paquete, "/opt/trama/dsh"],
    [DSH_HOST.dist, "/opt/trama/app/dist-electron"],
    ["/opt/app/package.json", "/opt/trama/app/package.json"],
  ]) {
    const i = args.indexOf(origen);
    assert.deepEqual(args.slice(i - 1, i + 2), ["--ro-bind", origen, destino]);
    assert.ok(i < args.indexOf("--chdir"));
  }
  // Ningún bind extra cae sobre `claude` ni fuera de sus tres destinos.
  assert.equal(args.filter((a) => a === "/opt/trama/claude").length, 1);
  assert.equal(args.length, argvEncierro(BASE).args.length + 9);
});

test("un node fuera de /usr/bin se monta en /opt/trama/node y es el que corre el puente", () => {
  const nodo = "/home/persona/.nvm/versions/node/v24.0.0/bin/node";
  const args = argvEncierro({ ...BASE, dsh: { ...DSH_HOST, nodo } }).args;
  assert.deepEqual(args.slice(args.indexOf(nodo) - 1, args.indexOf(nodo) + 2), ["--ro-bind", nodo, "/opt/trama/node"]);
  assert.ok(!argvEncierro({ ...BASE, dsh: DSH_HOST }).args.includes("/opt/trama/node"));
  assert.equal(nodoAdentro({ ...DSH_HOST, nodo }), "/opt/trama/node");
  assert.equal(nodoAdentro(DSH_HOST), "/usr/bin/node");
  for (const malo of ["/tmp/bin/node", "/run/user/1000/bin/node", "/home/persona/bin/otro", "bin/node", `${BASE.montaje}/bin/node`])
    assert.throws(() => argvEncierro({ ...BASE, dsh: { ...DSH_HOST, nodo: malo } }), /origen/, malo);
});

test("argvEncierro: de dsh sólo entran los orígenes conocidos, nada de las carpetas vedadas ni de la bóveda", () => {
  const con = (dsh: Partial<typeof DSH_HOST>) => () => argvEncierro({ ...BASE, dsh: { ...DSH_HOST, ...dsh } });
  for (const base of ["run/user/1000", "var/run", "proc/1", "sys", "dev/shm", "tmp", "tmp/x", BASE.montaje.slice(1)]) {
    assert.throws(con({ dist: `/${base}/dist-electron` }), /origen/, base);
    assert.throws(con({ paquete: `/${base}/node_modules/@deepseek-ai/dsh` }), /origen/, base);
  }
  for (const otro of ["relativo/dist-electron", "/", "/run", "/var/run", "/home/persona", "/etc/passwd", "/opt/x/../app/dist-electron"]) {
    assert.throws(con({ dist: otro }), /origen/, otro);
    assert.throws(con({ paquete: otro }), /origen/, otro);
  }
});

test("entornoDshPrivado: lista cerrada, sólo el relevo, sin claves ni telemetría", () => {
  conVariablesPeligrosas(() => {
    const e = entornoDshPrivado({ url: "http://127.0.0.1:8080", ctx: 131072, effort: "high" });
    assert.deepEqual(Object.keys(e).sort(), [
      "CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC", "CLAUDE_LOCAL", "DISABLE_AUTOUPDATER", "DISABLE_TELEMETRY", "DSH_HOME", "DSH_PERMISSION_MODE", "DSH_TELEMETRY_DISABLED", "HILOS_DSH", "HILOS_SESIONES", "HILOS_STATE", "HOME", "LANG", "NO_PROXY", "OLLAMA_API_KEY", "PATH", "TERM",
      "TRAMA_DSH_AVISO_RED", "TRAMA_DSH_CONTEXTO", "TRAMA_DSH_CUERPO", "TRAMA_DSH_PREFACIO", "TRAMA_DSH_URL", "TRAMA_PRIVADO", "XDG_CACHE_HOME", "XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_STATE_HOME",
    ]);
    assert.equal(e.TRAMA_DSH_URL, "http://127.0.0.1:8080/v1");
    assert.equal(e.TRAMA_DSH_CONTEXTO, "131072");
    assert.equal(e.TRAMA_DSH_PREFACIO, PROMPT_PRIVADO);
    assert.equal(e.HILOS_DSH, "/opt/trama/dsh/lib/bin.js");
    for (const k of ["DSH_HOME", "HILOS_STATE", "HILOS_SESIONES", "XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_STATE_HOME", "XDG_CACHE_HOME"])
      assert.ok(e[k] === "/boveda/estado/dsh" || e[k].startsWith("/boveda/estado/dsh/"), k);
    assert.equal(Object.values(e).some((v) => v.includes("no-debe-llegar")), false);
  });
  for (const url of ["https://api.deepseek.com", "http://192.168.0.5:8080"]) assert.throws(() => entornoDshPrivado({ url, ctx: 4096, effort: "high" }), /loopback/, url);
});

test("argvDshPrivado: el puente con el modelo local; rechaza valores raros y cwd de afuera", () => {
  const x = { sid: SID, nombre: SID, modelo: "qwen-x", cwd: "/boveda/proyectos/demo", effort: "high" };
  assert.deepEqual(argvDshPrivado(x), [
    "/usr/bin/node", "/opt/trama/app/dist-electron/dsh-puente.js",
    "--sid", SID, "--nombre", SID, "--modelo", "dsh:ollama/qwen-x", "--cwd", x.cwd, "--effort", "high",
  ]);
  for (const mal of [{ modelo: "-x" }, { effort: "" }, { nombre: "a b" }]) assert.throws(() => argvDshPrivado({ ...x, ...mal }), /raro/);
  for (const cwd of ["/home/persona", "/boveda/../home"]) assert.throws(() => argvDshPrivado({ ...x, cwd }), /fuera de \/boveda/);
});

test("sin internet: el encierro entra a la red que sólo tiene loopback, sin pasta ni DNS; con internet, igual que siempre", () => {
  const base = {
    pidGuardian: 4242, uid: 1000, gid: 1000, montaje: "/home/x/boveda/claro", claude: "/usr/bin/claude", cwd: "/boveda",
    resolv: { origen: "/run/user/1000/trama/privado-resolv.conf", destino: "/etc/resolv.conf" }, sistema: [], comando: ["/usr/bin/true"],
  };
  const con = argvEncierro(base).args;
  const sin = argvEncierro({ ...base, sinRed: 4300 }).args;
  assert.ok(con.includes("-n") && con.includes(base.resolv.origen));
  assert.ok(!sin.includes("-n"), "no entra a la red con internet");
  assert.ok(sin.includes("--net=/proc/4300/ns/net"));
  assert.ok(!sin.includes(base.resolv.origen) && !sin.includes("/etc/resolv.conf"), "sin DNS");
  // Fuera de la red y el DNS, el mismo encierro.
  assert.deepEqual(
    sin.map((a) => (a.startsWith("--net=") ? "-n" : a)),
    con.filter((a, i) => !(a === "--ro-bind" && con[i + 1] === base.resolv.origen) && a !== base.resolv.origen && a !== "/etc/resolv.conf"),
  );
  for (const sinRed of [0, -1, 1.5, 4242]) assert.throws(() => argvEncierro({ ...base, sinRed }), /raro/);
});

test("sin internet: el prompt lo dice, en claude y en dsh, y dsh queda marcado para no llevar web_fetch", () => {
  const claude = { modelo: "m", effort: "off", sid: "11111111-2222-4333-8444-555555555555", nombre: "n", resume: false, ctx: 8192, url: "http://127.0.0.1:1" };
  const dsh = { url: "http://127.0.0.1:1", ctx: 8192, effort: "off" };
  assert.match(promptPrivado(true), /Tenés internet por Bash/);
  assert.equal(promptPrivado(true), PROMPT_PRIVADO);
  assert.match(promptPrivado(false), /No tenés internet/);
  assert.doesNotMatch(promptPrivado(false), /Tenés internet por Bash/);
  assert.match(argvClaudePrivado({ ...claude, internet: false }).join("\n"), /No tenés internet/);
  assert.match(argvClaudePrivado(claude).join("\n"), /Tenés internet por Bash/);
  const sin = entornoDshPrivado({ ...dsh, internet: false });
  assert.equal(sin.TRAMA_DSH_SIN_RED, "1");
  assert.match(sin.TRAMA_DSH_PREFACIO, /No tenés internet/);
  assert.match(entornoDshConsulta({ guion: "x" }, false).TRAMA_DSH_PREFACIO, /No tenés internet/);
  const con = entornoDshPrivado(dsh);
  assert.ok(!("TRAMA_DSH_SIN_RED" in con));
  assert.equal(con.TRAMA_DSH_PREFACIO, PROMPT_PRIVADO);
});
