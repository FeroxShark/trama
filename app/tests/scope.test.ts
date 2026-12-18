// Cada chat en su scope de systemd (electron/scope.ts): que un chat que se come la memoria no tire el motor. Lo puro corre siempre. Lo real
// (systemd de usuario, en un slice temporal con tope de memoria chico; nunca trama-motor.service) sólo con TRAMA_PRUEBA_SCOPE=1:
//   TRAMA_PRUEBA_SCOPE=1 node --test tests/scope.test.ts
import { testPosix as test } from "./plataforma.ts";
import { after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync, type ChildProcess } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { enScope, hayMuertePorMemoria, murioPorMemoria, SLICE_CHATS, SLICE_PA, unidadNueva, unidadPropia } from "../electron/scope.ts";
import { esperarHasta } from "./esperar.ts";

const ENV = { PATH: process.env.PATH };
const base = { unidad: "trama-chat-x.scope", slice: SLICE_CHATS, env: ENV, propio: {} };

test("en Linux el programa va al final, tal cual, y ni los chats ni los pa --async van al slice de los workers", () => {
  const e = enScope("sh", ["-c", "echo 'a b'"], { ...base, plat: "linux", antesDe: "trama-motor.service" });
  assert.equal(e.cmd, "/bin/sh");
  assert.equal(e.unidad, "trama-chat-x.scope");
  assert.deepEqual(e.args.slice(2), ["trama-scope", "trama-chat-x.scope", SLICE_CHATS, "trama-motor.service", "sh", "-c", "echo 'a b'"]);
  assert.doesNotMatch(`${e.args[1]} ${SLICE_CHATS} ${SLICE_PA}`, /trama-workers|CPUWeight|IOWeight/);
});

test("fuera de Linux, con PA_SIN_SLICE=1 o si el programa no existe se lanza como siempre", () => {
  const igual = { cmd: "sh", args: ["x"], unidad: null };
  assert.deepEqual(enScope("sh", ["x"], { ...base, plat: "win32" }), igual);
  assert.deepEqual(enScope("sh", ["x"], { ...base, plat: "darwin" }), igual);
  assert.deepEqual(enScope("sh", ["x"], { ...base, plat: "linux", propio: { PA_SIN_SLICE: "1" } }), igual);
  assert.deepEqual(enScope("sh", ["x"], { ...base, plat: "linux", env: { ...ENV, PA_SIN_SLICE: "1" } }), igual);
  // Sin esto el ENOENT («claude no existe») se volvía un código 127 de sh.
  assert.equal(enScope("/no/existe/claude", [], { ...base, plat: "linux" }).cmd, "/no/existe/claude");
  assert.equal(enScope("no-existe-esto", [], { ...base, plat: "linux" }).cmd, "no-existe-esto");
});

test("sin systemd de usuario el programa corre igual: mismo pid, stdin, argumentos y código de salida", async () => {
  const bin = mkdtempSync(path.join(os.tmpdir(), "scope-bin-"));
  for (const [nombre, cuerpo] of [["falla", "exit 1"]] as const) {
    mkdirSync(path.join(bin, nombre));
    writeFileSync(path.join(bin, nombre, "busctl"), `#!/bin/sh\necho ruido; echo ruido >&2\n${cuerpo}\n`);
    chmodSync(path.join(bin, nombre, "busctl"), 0o755);
  }
  const env = { PATH: `${path.join(bin, "falla")}:${process.env.PATH}` };
  const e = enScope("sh", ["-c", 'read -r l; echo "$$|$l|$1"; exit 7', "x", "a  'b' $c"], { ...base, plat: "linux", env });
  assert.ok(e.unidad);
  const p = spawn(e.cmd, e.args, { env, stdio: ["pipe", "pipe", "pipe"] });
  let out = "";
  let err = "";
  p.stdout.on("data", (t) => (out += t));
  p.stderr.on("data", (t) => (err += t));
  p.stdin.end("hola\n");
  const codigo = await new Promise((ok) => p.on("close", ok));
  assert.deepEqual([codigo, out, err], [7, `${p.pid}|hola|a  'b' $c\n`, ""]);
});

test("unidadNueva no repite nombre para el mismo chat y deja sólo lo que systemd acepta", () => {
  assert.notEqual(unidadNueva("chat", "abc"), unidadNueva("chat", "abc"));
  assert.equal(unidadNueva("chat", "a/b c", "00"), "trama-chat-a_b_c-00.scope");
  assert.equal(unidadNueva("revision", "", "00"), "trama-revision-00.scope");
});

test("unidadPropia lee la unidad del cgroup", () => {
  const cg = (u: string) => () => `0::/user.slice/user-1000.slice/user@1000.service/app.slice/${u}\n`;
  assert.equal(unidadPropia(".service", cg("trama-motor.service")), "trama-motor.service");
  assert.equal(unidadPropia(".service", cg("algo.scope")), null);
  assert.equal(unidadPropia(".scope", cg("algo.scope")), "algo.scope");
  assert.equal(unidadPropia(".service", () => { throw new Error("sin /proc"); }), null);
});

test("murioPorMemoria: sólo lo que systemd anotó como falta de memoria, y reciente", async () => {
  const linea = (id: string, ms: number) => JSON.stringify({ MESSAGE_ID: id, __REALTIME_TIMESTAMP: String(ms * 1000) });
  const KERNEL = "fe6faa94e7774663a0da52717891d8ef";
  const OOMD = "d989611b15e44c9dbf31e3c81256e4ed";
  assert.equal(hayMuertePorMemoria(`${linea("otro", 100)}\n${linea(KERNEL, 100)}\n`, 50), true);
  assert.equal(hayMuertePorMemoria(linea(OOMD, 100), 50), true);
  assert.equal(hayMuertePorMemoria(linea(KERNEL, 10), 50), false, "un hijo que murió hace rato no explica esta muerte");
  assert.equal(hayMuertePorMemoria("no es json\n", 0), false);
  let vueltas = 0;
  const leer = async () => (++vueltas < 3 ? "" : linea(OOMD, 100_000));
  assert.equal(await murioPorMemoria("u.scope", { leer, pausaMs: 0, ahora: 100_000 }), true, "el journal llega un momento después");
  assert.equal(await murioPorMemoria("u.scope", { leer: async () => "", pausaMs: 0 }), false);
  assert.equal(await murioPorMemoria("u.scope", { leer: async () => Promise.reject(new Error("sin journalctl")), pausaMs: 0 }), false);
  assert.equal(await murioPorMemoria(null), false);
});

// ------------------------------------------------------------------------------------------------------------------ lo real

const REAL = process.env.TRAMA_PRUEBA_SCOPE === "1" && spawnSync("systemctl", ["--user", "is-system-running"]).status !== null ? {} : { skip: "pide TRAMA_PRUEBA_SCOPE=1 y systemd de usuario" };
const SLICE = `trama_prueba_${process.pid}.slice`;
const sys = (...a: string[]) => execFileSync("systemctl", ["--user", ...a], { encoding: "utf8" });
const cgroup = (pid: number) => readFileSync(`/proc/${pid}/cgroup`, "utf8").trim();
const vivo = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const hijos: ChildProcess[] = [];
after(() => {
  for (const h of hijos) try { h.kill("SIGKILL"); } catch { /* ya salió */ }
  if (!("skip" in REAL)) spawnSync("systemctl", ["--user", "stop", SLICE]);
});

/** Come memoria de a 2 MB sin fin: sólo dentro de un scope con tope. */
const COMILON = "const b=[];for(;;)b.push(Buffer.alloc(2e6,1))";

test("real: muere sólo el scope del que come memoria, el hermano sigue, y se sabe por qué", REAL, async () => {
  const env = process.env;
  const nacer = (unidad: string, cmd: string, args: string[]) => {
    const e = enScope(cmd, args, { unidad, slice: SLICE, env, propio: {} });
    const p = spawn(e.cmd, e.args, { env, stdio: ["pipe", "ignore", "ignore"], detached: true });
    hijos.push(p);
    return p;
  };
  const [malo, hermano] = [unidadNueva("prueba", "malo"), unidadNueva("prueba", "hermano")];
  // Lo que lanza su Bash (con setsid, como Claude) queda en el mismo scope.
  const h = nacer(hermano, "sh", ["-c", "setsid sleep 61 & wait"]);
  await esperarHasta(() => cgroup(h.pid!).endsWith(`${SLICE}/${hermano}`));
  const nieto = () => readFileSync(cgroup(h.pid!).replace(/^0::/, "/sys/fs/cgroup") + "/cgroup.procs", "utf8").trim().split("\n").map(Number).find((n) => n !== h.pid && readFileSync(`/proc/${n}/cmdline`, "utf8").startsWith("sleep"));
  await esperarHasta(() => nieto() !== undefined);
  hijos.push({ kill: () => process.kill(suelto, "SIGKILL") } as unknown as ChildProcess);
  const suelto = nieto()!;
  // Espera una línea por stdin: el tope se pone antes de que empiece a comer.
  const p = nacer(malo, "sh", ["-c", 'read -r _; exec "$0" -e "$1"', process.execPath, COMILON]);
  await esperarHasta(() => cgroup(p.pid!).endsWith(`${SLICE}/${malo}`));
  sys("set-property", "--runtime", malo, "MemoryMax=150M", "MemorySwapMax=0");
  assert.match(sys("show", malo, "-p", "MemoryMax"), /157286400/);
  const salio = new Promise((ok) => p.on("exit", (_c, s) => ok(s)));
  p.stdin!.write("ya\n");
  assert.equal(await salio, "SIGKILL");
  assert.equal(await murioPorMemoria(malo), true);
  assert.ok(vivo(h.pid!), "el hermano sigue");
  assert.equal(await murioPorMemoria(hermano), false);
  // kill(-pid) sigue alcanzando al grupo, y un SIGKILL cualquiera no se confunde con falta de memoria.
  process.kill(-h.pid!, "SIGKILL");
  await new Promise((ok) => h.on("exit", ok));
  assert.equal(await murioPorMemoria(hermano), false);
});

test("real: el pa --async que lanza un chat sigue vivo cuando matan el scope de ese chat", REAL, async () => {
  const raiz = realpathSync(mkdtempSync(path.join(os.tmpdir(), "trama-scope-pa-")));
  const dir = path.join(raiz, "estado", "demo");
  mkdirSync(dir, { recursive: true });
  const el = (f: string) => JSON.stringify(new URL(`../electron/cli/pa/${f}`, import.meta.url).href);
  // Lo que correría el Bash del chat: el lanzarAsync de verdad, con un pa falso que toma puesto y se queda.
  const falso = `require("fs").writeFileSync(${JSON.stringify(dir)}+"/"+process.env.PA_TS+".puesto","2");setTimeout(()=>{},60000)`; // espera-justificada: el proceso de mentira tiene que quedar vivo hasta que lo matan
  const guion = path.join(raiz, "chat.mjs");
  writeFileSync(guion, `import { lanzarAsync } from ${el("async.ts")}; import { prologo } from ${el("entorno.ts")};
const pa = prologo([], process.env, { out() {}, err() {} });
await lanzarAsync(pa, { proyecto: "demo", slug: "demo", dir: ${JSON.stringify(dir)}, leer: false, hijoArgs: [], comando: [process.execPath, "-e", ${JSON.stringify(falso)}] });
setTimeout(() => {}, 60000);`); // espera-justificada: el proceso de mentira tiene que quedar vivo hasta que lo matan
  const unidad = unidadNueva("prueba", "chat");
  // Sin las PA_* de quien corre la prueba, como scripts/test.mjs.
  const limpio = Object.entries(process.env).filter(([k]) => !k.startsWith("PA_"));
  const env = { ...Object.fromEntries(limpio), HOME: raiz, PA_STATE: path.join(raiz, "estado") } as NodeJS.ProcessEnv;
  const e = enScope(process.execPath, [guion], { unidad, slice: SLICE, env, propio: {} });
  const chat = spawn(e.cmd, e.args, { env, stdio: "ignore", detached: true });
  hijos.push(chat);
  const rastro = (ext: string) => readdirSync(dir).find((n) => n.endsWith(ext));
  await esperarHasta(() => !!rastro(".puesto") && !!rastro(".pid"), { tope: 10_000 });
  const pid = Number(readFileSync(path.join(dir, rastro(".pid")!), "utf8"));
  hijos.push({ kill: () => process.kill(pid, "SIGKILL") } as unknown as ChildProcess);
  assert.match(cgroup(pid), new RegExp(`/${SLICE_PA}/trama-pa-[^/]+\\.scope$`));
  assert.ok(cgroup(chat.pid!).endsWith(unidad));
  sys("kill", "--signal=KILL", unidad);
  await new Promise((ok) => chat.on("exit", ok));
  assert.ok(vivo(pid), "la corrida sigue");
});

test("real: un nombre repetido no impide abrir", REAL, async () => {
  const unidad = unidadNueva("prueba", "doble");
  const correr = (args: string[]) => enScope("sh", args, { unidad, slice: SLICE, env: process.env, propio: {} });
  const a = correr(["-c", "sleep 30"]);
  const p = spawn(a.cmd, a.args, { detached: true });
  hijos.push(p);
  await esperarHasta(() => cgroup(p.pid!).endsWith(unidad));
  const b = correr(["-c", "echo abre"]);
  assert.equal(spawnSync(b.cmd, b.args, { encoding: "utf8" }).stdout, "abre\n");
});

test("real: un chat nace en su scope con lo que lanza; si el sistema lo mata por memoria lo dice, el otro chat sigue y se retoma", { ...REAL, timeout: 60_000 }, async () => {
  registerHooks({
    resolve(spec, ctx, next) {
      if (spec.startsWith(".") && spec.endsWith(".js") && ctx.parentURL?.includes("/electron/")) {
        const ts = path.join(path.dirname(fileURLToPath(ctx.parentURL)), spec.slice(0, -3) + ".ts");
        if (existsSync(ts)) return next(spec.slice(0, -3) + ".ts", ctx);
      }
      return next(spec, ctx);
    },
  });
  const tmp = realpathSync(mkdtempSync(path.join(os.tmpdir(), "trama-scope-")));
  Object.assign(process.env, {
    HILOS_STATE: path.join(tmp, "estado"), HILOS_SESIONES: path.join(tmp, "sesiones"), CLAUDE_CONFIG_DIR: path.join(tmp, "claude"),
    PA_STATE: path.join(tmp, "pa"), PROYECTOS_REGISTRY: path.join(tmp, "registry.json"), TRAMA_FALSO_MS: "20",
    HILOS_CLAUDE: path.join(import.meta.dirname, "..", "scripts", "claude-falso.mjs"),
  });
  delete process.env.PA_SIN_SLICE;
  mkdirSync(process.env.HILOS_SESIONES!);
  writeFileSync(process.env.PROYECTOS_REGISTRY!, "{}");
  const lider = await import("../electron/lider.ts");
  const salidas: { sid: string; error: string | null }[] = [];
  const fines = new Set<string>();
  lider.alEvento((sid: string, e: { tipo: string; error?: string | null }) => {
    if (e.tipo === "salio") salidas.push({ sid, error: e.error ?? null });
    if (e.tipo === "fin") fines.add(sid);
  });
  const M = { modelo: "claude-opus-5-5", effort: "high" };
  try {
    const a = await lider.nuevo({ ...M, texto: "hola" });
    const b = await lider.nuevo({ ...M, texto: "hola" });
    await esperarHasta(() => fines.has(a) && fines.has(b));
    const [pa, pb] = [lider.procDe(a)!.pid!, lider.procDe(b)!.pid!];
    const unidad = path.basename(cgroup(pa));
    assert.match(unidad, new RegExp(`^trama-chat-${a}-\\w+\\.scope$`));
    assert.ok(cgroup(pa).includes(`/${SLICE_CHATS}/`));
    assert.notEqual(cgroup(pa), cgroup(pb));
    assert.notEqual(cgroup(pa), cgroup(process.pid));
    sys("set-property", "--runtime", unidad, "MemorySwapMax=0", "MemoryMax=1M");
    // El kernel mata recién cuando el proceso pide memoria: un mensaje alcanza.
    void lider.mandar({ sid: a, texto: "seguimos", ...M }).catch(() => {});
    await esperarHasta(() => lider.procDe(a) === null, { tope: 10_000 });
    const g = (await lider.lideresApp()).find((l: { sid: string }) => l.sid === a)!;
    assert.match(g.motivo!, /main\.chatSinMemoria/);
    assert.ok(g.murio! > 0);
    assert.match(salidas.find((s) => s.sid === a)!.error!, /main\.chatSinMemoria/);
    assert.equal(lider.procDe(b)!.pid, pb, "el otro chat sigue");
    assert.deepEqual(await lider.retomar({ sid: a, ...M }), { ok: true });
    assert.ok(lider.procDe(a)!.pid !== pa);
  } finally {
    await lider.cerrarTodos(true);
    process.env.PA_SIN_SLICE = "1";
  }
});
