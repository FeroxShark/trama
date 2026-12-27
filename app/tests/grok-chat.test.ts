// Un chat (líder) de Grok de punta a punta (electron/lider.ts → dsh-puente.ts → scripts/grok-falso.mjs, `grok agent stdio`): contesta por el
// stream, muestra las herramientas, pide permiso a la ventana y respeta el sí y el no, los cuatro modos, la guardia y el candado de secretos; se
// para, se retoma tras cerrar Trama, y dice en palabras que falta la sesión o el cupo. Nunca el `grok` de verdad ni la carpeta de Grok de la persona.
import { after, test as testComun } from "node:test";
import { testPosix as test, testPosix } from "./plataforma.ts";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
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

const tmp = carpetaTemporal("hilos-grok-");
const home = path.join(tmp, "home");
const raiz = path.join(import.meta.dirname, "..");
mkdirSync(home, { recursive: true });
writeFileSync(path.join(home, "CLAUDE.md"), "# Reglas de prueba\n- MARCA-CLAUDE-MD\n");
process.env.HOME = home;
process.env.GROK_HOME = path.join(tmp, "grok-home");
mkdirSync(process.env.GROK_HOME);
writeFileSync(path.join(process.env.GROK_HOME, "auth.json"), "falsa");
process.env.HILOS_STATE = path.join(tmp, "estado");
process.env.HILOS_SESIONES = path.join(tmp, "sesiones");
process.env.CLAUDE_CONFIG_DIR = path.join(tmp, "claude");
process.env.TRAMA_MODELOS = path.join(tmp, "no-existe.json");
process.env.TRAMA_DUENO = "Ana";
process.env.HILOS_CLAUDE = path.join(raiz, "scripts", "claude-falso.mjs");
process.env.HILOS_GROK = path.join(raiz, "scripts", "grok-falso.mjs");
process.env.GROK_FALSO_LOG = path.join(tmp, "grok.log");
process.env.LC_ALL = "es_AR.UTF-8";
process.env.XAI_API_KEY = "xai-no-se-usa";
process.env.PATH = [path.dirname(process.execPath), "/usr/bin", "/bin"].join(":");

const lider = await import("../electron/lider.ts");
const G = await import("../electron/grok-lider.ts");
const { dirProyecto } = await import("../electron/lider-arma.ts");
const eventos: { sid: string; e: any }[] = [];
lider.alEvento((sid, e) => eventos.push({ sid, e }));
after(async () => {
  await lider.cerrarTodos(true);
  rmSync(tmp, { recursive: true, force: true });
});

const M = "grok:grok-4.6";
const de = (sid: string, tipo: string) => eventos.filter((x) => x.sid === sid && x.e.tipo === tipo).map((x) => x.e);
const log = (): any[] => (existsSync(process.env.GROK_FALSO_LOG!) ? readFileSync(process.env.GROK_FALSO_LOG!, "utf8").trim().split("\n").map((l) => JSON.parse(l)) : []).filter((l) => l.acp);
const arranques = () => log().filter((l) => l.args);
const pedidos = (metodo: string) => log().filter((l) => l.metodo === metodo);
const permisos = () => log().filter((l) => l.permiso);
const textos = (sid: string) => de(sid, "mensaje").map((m) => m.texto as string);
const fines = (sid: string, n: number) => esperarHasta(() => de(sid, "fin").length === n, { tope: 30_000 });
const pregunta = async (sid: string, n = 1) => {
  await esperarHasta(() => de(sid, "permiso").length === n, { tope: 30_000 });
  return de(sid, "permiso")[n - 1];
};
const guardado = (sid: string) => JSON.parse(readFileSync(path.join(process.env.HILOS_STATE!, "grok", `${sid}.json`), "utf8")).acp_session as string;
const abrir = (texto: string, modo = "default", effort = "high") => lider.nuevo({ modelo: M, effort, texto, modo });
const carpeta = () => arranques().at(-1)!.cwd as string;

test("contesta por el stream con el modelo y el esfuerzo pedidos, sin la clave de API, con las reglas de la persona y mostrando la herramienta", { timeout: 60_000 }, async () => {
  const sid = await abrir("leer: notas.txt");
  await fines(sid, 1);
  assert.equal(de(sid, "fin")[0].error, null);
  assert.match(textos(sid).join("\n"), /eco: leer: notas\.txt \(turno 1\)/);
  const hace = de(sid, "hace").filter((h) => h.hace.que === "herramienta").map((h) => h.hace.nombre);
  assert.ok(hace.includes("Read"), JSON.stringify(hace));
  assert.equal(de(sid, "permiso").length, 0, "leer no pregunta");
  const a = arranques()[0]!;
  assert.equal(a.clave, null, "XAI_API_KEY nunca llega al programa");
  assert.equal(a.subagentes, "0");
  assert.equal(a.args[a.args.indexOf("-m") + 1], "grok-4.6");
  assert.equal(a.args.at(-1), "stdio");
  assert.ok(a.args.includes("--no-leader"));
  assert.ok(!a.args.includes("--always-approve") && !a.args.includes("--yolo"));
  assert.ok(a.args.includes("Read(**/.env)"), "el candado de secretos va como regla: leer no pide permiso");
  const plugin = a.args[a.args.indexOf("--plugin-dir") + 1];
  assert.ok(plugin.startsWith(process.env.HILOS_STATE!), "la guardia va en el estado de Trama, no en la carpeta de Grok");
  assert.deepEqual(readdirSync(process.env.GROK_HOME!).sort(), ["auth.json", "sesiones-falsas"], "Trama no escribe en la carpeta de Grok");
  const e = pedidos("session/set_config_option").find((l) => l.params.configId === "reasoning_effort")!;
  assert.deepEqual(e.params.value, { value: "high" });
  const enviado = pedidos("session/prompt")[0]!.params.prompt[0].text as string;
  assert.match(enviado, /MARCA-CLAUDE-MD/);
  assert.match(enviado, /Mensaje de [^\n]+:\nleer: notas\.txt/);
  const t = await lider.transcriptDe(sid);
  assert.equal(t, path.join(process.env.HILOS_STATE!, "grok", `${sid}.jsonl`));
  assert.match(readFileSync(t!, "utf8"), /eco: leer: notas\.txt/);
});

test("pide permiso a la ventana: el sí vale una sola vez, el no la frena, y nunca se contesta «siempre»", { timeout: 60_000 }, async () => {
  const n = permisos().length;
  const sid = await abrir("correr: echo hola");
  const p = await pregunta(sid);
  assert.equal(p.herramienta, "Bash");
  assert.match(String(p.detalle), /echo hola/);
  lider.responderPermiso(sid, p.id, { ok: true });
  await fines(sid, 1);
  assert.match(textos(sid).at(-1)!, /\[allow-once\]/);

  await lider.mandar({ sid, texto: "escribir: no-va.txt", modelo: M, effort: "high" });
  const q = await pregunta(sid, 2);
  assert.equal(q.herramienta, "Write");
  lider.responderPermiso(sid, q.id, { ok: false, mensaje: "Mejor en otro lado" });
  await fines(sid, 2);
  assert.match(textos(sid).at(-1)!, /\[reject-once\]/);
  assert.ok(!existsSync(path.join(carpeta(), "no-va.txt")));
  assert.match(readFileSync((await lider.transcriptDe(sid))!, "utf8"), /Mejor en otro lado/, "la ventana muestra por qué no");
  assert.deepEqual(permisos().slice(n).map((x) => x.elegida), ["allow-once", "reject-once"]);
});

test("lo que Trama no entiende se niega solo, y un archivo de claves también, en cualquier modo", { timeout: 60_000 }, async () => {
  const sid = await abrir("una cosa rara", "bypassPermissions");
  await fines(sid, 1);
  assert.match(textos(sid).at(-1)!, /\[reject-once\]/);
  await lider.mandar({ sid, texto: "correr: cat .env", modelo: M, effort: "high" });
  await fines(sid, 2);
  assert.match(textos(sid).at(-1)!, /\[reject-once\]/);
  assert.equal(de(sid, "permiso").length, 0, "no se le pregunta: no hay nada que decidir");
  assert.match(readFileSync((await lider.transcriptDe(sid))!, "utf8"), /archivo de claves/);
});

test("sin preguntar y aceptar ediciones: corren solos lo que les toca; la guardia de comandos frena igual", { timeout: 60_000 }, async () => {
  const sid = await abrir("correr: echo libre", "bypassPermissions");
  await fines(sid, 1);
  assert.match(textos(sid).at(-1)!, /\[allow-once\]/);
  await lider.mandar({ sid, texto: "correr: rm -rf ~", modelo: M, effort: "high" });
  await fines(sid, 2);
  assert.match(textos(sid).at(-1)!, /\[reject-once\]/, "la guardia le gana al modo");

  await lider.cambiarModo(sid, "acceptEdits");
  await lider.mandar({ sid, texto: "escribir: va.txt", modelo: M, effort: "high" });
  await fines(sid, 3);
  assert.match(textos(sid).at(-1)!, /\[allow-once\]/);
  assert.ok(existsSync(path.join(carpeta(), "va.txt")));
  rmSync(path.join(carpeta(), "va.txt"));
  const antes = de(sid, "permiso").length;
  await lider.mandar({ sid, texto: "correr: echo pregunta", modelo: M, effort: "high" });
  const p = await pregunta(sid, antes + 1);
  lider.responderPermiso(sid, p.id, { ok: false });
  await fines(sid, 4);
});

test("modo plan: Grok arranca sin poder editar, se le dice, y al salir del plan sigue la misma conversación", { timeout: 60_000 }, async () => {
  const sid = await abrir("escribir: plan.txt", "plan");
  await fines(sid, 1);
  assert.match(textos(sid).at(-1)!, /\[reject-once\]/);
  const a = arranques().at(-1)!;
  assert.ok(a.args.some((x: string, i: number) => x === "Edit" && a.args[i - 1] === "--deny"));
  assert.match(pedidos("session/prompt").at(-1)!.params.prompt[0].text, /Modo plan/);
  const s = guardado(sid);
  await lider.cambiarModo(sid, "default");
  await lider.mandar({ sid, texto: "dale", modelo: M, effort: "high" });
  await fines(sid, 2);
  assert.ok(!arranques().at(-1)!.args.includes("Edit"), "otro proceso, ya sin la traba");
  assert.equal(pedidos("session/resume").at(-1)!.params.sessionId, s);
  assert.match(textos(sid).at(-1)!, /\(turno 2\)/);
  assert.doesNotMatch(pedidos("session/prompt").at(-1)!.params.prompt[0].text, /Modo plan/);
});

test("plan entrando desde «sin preguntar»: un comando que escribe lo contesta la persona", { timeout: 60_000 }, async () => {
  const sid = await abrir("correr: echo libre", "bypassPermissions");
  await fines(sid, 1);
  assert.match(textos(sid).at(-1)!, /\[allow-once\]/);
  await lider.cambiarModo(sid, "plan");
  await lider.mandar({ sid, texto: "correr: echo x > plan.txt", modelo: M, effort: "high" });
  await esperarHasta(() => de(sid, "permiso").length === 1 || de(sid, "fin").length === 2, { tope: 30_000 });
  assert.equal(de(sid, "permiso").length, 1, "no se aprueba solo");
  lider.responderPermiso(sid, de(sid, "permiso")[0].id, { ok: false });
  await fines(sid, 2);
  assert.match(textos(sid).at(-1)!, /\[reject-once\]/);
});

test("parar corta el turno (también con un permiso esperando) y se sigue en la misma conversación; lo encolado sale después", { timeout: 60_000 }, async () => {
  const sid = await abrir("despacio");
  await esperarHasta(() => pedidos("session/prompt").at(-1)?.params.prompt[0].text.endsWith("despacio") && de(sid, "hace").length > 0, { tope: 30_000 });
  lider.parar(sid);
  await fines(sid, 1);
  assert.ok(pedidos("session/cancel").length >= 1);
  assert.equal(de(sid, "salio").length, 0, "parar no mata al puente");
  await lider.mandar({ sid, texto: "correr: echo espera", modelo: M, effort: "high" });
  const p = await pregunta(sid);
  lider.parar(sid);
  await fines(sid, 2);
  assert.ok(de(sid, "permisoFuera").some((x) => x.id === p.id), "la pregunta se va de la ventana");
  await lider.mandar({ sid, texto: "sigo", modelo: M, effort: "high" });
  await fines(sid, 3);
  assert.equal(de(sid, "fin")[2].error, null);
  assert.match(textos(sid).at(-1)!, /eco: sigo/);
});

test("tras cerrar Trama se retoma la misma sesión; si el programa sólo sabe cargarla, lo viejo no se muestra dos veces; si se perdió, viaja lo hablado", { timeout: 60_000 }, async () => {
  const sid = await abrir("uno");
  await fines(sid, 1);
  const s = guardado(sid);
  await lider.cerrarTodos(false);
  await lider.mandar({ sid, texto: "dos", modelo: M, effort: "high" });
  await fines(sid, 2);
  assert.equal(pedidos("session/resume").at(-1)!.params.sessionId, s);
  assert.match(textos(sid).at(-1)!, /eco: dos \(turno 2\)/);
  assert.doesNotMatch(pedidos("session/prompt").at(-1)!.params.prompt[0].text, /MARCA-CLAUDE-MD/, "el prefacio va sólo en la conversación nueva");

  await lider.cerrarTodos(false);
  process.env.GROK_FALSO = "sin-retomar";
  try {
    await lider.mandar({ sid, texto: "tres", modelo: M, effort: "high" });
    await fines(sid, 3);
  } finally {
    delete process.env.GROK_FALSO;
  }
  assert.equal(pedidos("session/load").at(-1)!.params.sessionId, s);
  assert.match(textos(sid).at(-1)!, /\(turno 3\)/);
  assert.ok(!textos(sid).some((x) => /VIEJO/.test(x)));

  await lider.cerrarTodos(false);
  rmSync(path.join(process.env.GROK_HOME!, "sesiones-falsas", `${s}.json`));
  await lider.mandar({ sid, texto: "cuatro", modelo: M, effort: "high" });
  await fines(sid, 4);
  assert.equal(de(sid, "fin")[3].error, null);
  assert.notEqual(guardado(sid), s);
  assert.match(pedidos("session/prompt").at(-1)!.params.prompt[0].text, /eco: uno/);
});

test("sin sesión, sin cupo, un pedido rechazado y una caída terminan el turno con el motivo; la conversación no se pierde", { timeout: 60_000 }, async () => {
  const sid = await abrir("hola");
  await fines(sid, 1);
  const s = guardado(sid);
  const casos: [string, RegExp][] = [["sin sesión", /grokChatSinSesion/], ["sin cupo", /grokChatSinCupo/], ["me niego", /grokRechazo/], ["morite", /me muero|grok|se cerró|terminó/i]];
  for (const [i, [texto, re]] of casos.entries()) {
    await lider.mandar({ sid, texto, modelo: M, effort: "high" });
    await fines(sid, i + 2);
    assert.match(String(de(sid, "fin")[i + 1].error), re, texto);
  }
  await lider.mandar({ sid, texto: "volví", modelo: M, effort: "high" });
  await fines(sid, casos.length + 2);
  assert.equal(de(sid, "fin").at(-1).error, null);
  assert.equal(guardado(sid), s);
});

test("una imagen adjunta le llega", { timeout: 60_000 }, async () => {
  const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
  const sid = await lider.nuevo({ modelo: M, effort: "high", texto: "mirá", modo: "default", imagenes: [{ nombre: "a.png", tipo: "image/png", datos: png }] });
  await fines(sid, 1);
  assert.match(textos(sid).at(-1)!, /con 1 imagen/);
});

test("de Claude a Grok y de vuelta: cada uno recibe lo hablado con el otro", { timeout: 90_000 }, async () => {
  const sid = await lider.nuevo({ modelo: "claude-sonnet-5-5", effort: "low", texto: "arranco con claude" });
  await fines(sid, 1);
  // El claude falso no escribe su transcript: se pone lo que habría.
  const dir = path.join(process.env.CLAUDE_CONFIG_DIR!, "projects", dirProyecto(home));
  mkdirSync(dir, { recursive: true });
  const l = (k: number, rol: string, content: unknown) => JSON.stringify({ uuid: `00000000-0000-4000-8000-00000000000${k}`, parentUuid: k > 1 ? `00000000-0000-4000-8000-00000000000${k - 1}` : null, sessionId: sid, cwd: home, timestamp: new Date(Date.now() - 60_000 + k * 1000).toISOString(), type: rol, message: { role: rol, content, ...(rol === "assistant" ? { id: "m2", model: "claude-sonnet-5-5" } : {}) } });
  writeFileSync(path.join(dir, `${sid}.jsonl`), `${l(1, "user", "arranco con claude")}\n${l(2, "assistant", [{ type: "text", text: "Uso pg_dump" }])}\n`);
  await lider.mandar({ sid, texto: "ahora grok", modelo: M, effort: "high" });
  await fines(sid, 2);
  assert.equal(de(sid, "fin")[1].error, null);
  assert.match(textos(sid).at(-1)!, /eco: ahora grok/);
  assert.match(pedidos("session/prompt").at(-1)!.params.prompt[0].text, /arranco con claude[\s\S]*Uso pg_dump/);
  await lider.mandar({ sid, texto: "vuelvo", modelo: "claude-sonnet-5-5", effort: "low" });
  await fines(sid, 3);
  assert.equal(de(sid, "fin")[2].error, null);
  assert.match(readFileSync(lider.archivoRelevo(sid), "utf8"), /ahora grok/, "Claude recibe lo que pasó con Grok");
});

test("un modelo de otra compañía no se abre con Grok", async () => {
  await assert.rejects(async () => {
    const sid = await lider.nuevo({ modelo: "grok:claude-opus-5-5", effort: "high", texto: "hola" });
    await fines(sid, 1);
    throw new Error(String(de(sid, "fin")[0].error));
  }, /grok/i);
  assert.ok(!arranques().some((a) => a.args.includes("claude-opus-5-5")));
});

// --- lo puro, en las dos plataformas -----------------------------------------------------------------------------

const pedir = (name: string, rawInput: object, kind = "other") => G.pedidoGrok({ entrada: null, toolCall: { toolCallId: "1", title: name, kind, rawInput, _meta: { "x.ai/tool": { name } } } } as never);

testComun("qué se entiende de un pedido: lo desconocido, una terminal sin comando o una edición sin archivo, no", () => {
  assert.equal(pedir("teletransportar", { a: 1 }), null);
  assert.equal(pedir("run_terminal_cmd", {}, "execute"), null);
  assert.equal(pedir("search_replace", { old_string: "a" }, "edit"), null);
  assert.equal(pedir("lo-que-sea", { command: "ls" })?.claude, "Bash", "lo que trae un comando es una terminal");
  assert.equal(pedir("tablero__listar", {})?.claude, "mcp__tablero__listar");
});

testComun("sin la guardia instalada no se corre nada, y un enlace a un secreto es un secreto", async () => {
  const p = pedir("run_terminal_cmd", { command: "ls" }, "execute");
  const d = await G.decidirGrok(p, { modo: "bypassPermissions", cwd: tmp, guardia: null, env: {} });
  assert.equal(d.que, "negar");
  const en = await G.decidirGrok(null, { modo: "default", cwd: tmp, guardia: null, env: {}, idioma: "en" });
  assert.match(en.que === "negar" ? en.motivo : "", /did not understand/);
  if (process.platform === "win32") return;
  writeFileSync(path.join(tmp, ".env"), "X=1");
  symlinkSync(path.join(tmp, ".env"), path.join(tmp, "inocente.txt"));
  assert.ok(G.secretoDe(pedir("read_file", { target_file: "inocente.txt" }, "read")!, tmp));
  assert.equal(G.secretoDe(pedir("read_file", { target_file: "notas.txt" }, "read")!, tmp), null);
});

testComun("los argumentos en Windows: rutas con barra normal en las reglas y nada de la clave en el entorno", () => {
  const r = G.armarGrokLider({
    programa: "C:\\Users\\ana\\.grok\\bin\\grok.exe", slug: "grok-4.6", plan: true, guardia: "C:\\Trama\\guardia", sid: "s", nombre: "n", cwd: tmp, plat: "win32", home: "C:\\Users\\ana",
    env: { XAI_API_KEY: "xai-1", GROK_CONFIG: "x", USERPROFILE: "C:\\Users\\ana", Path: "C:\\x" },
  });
  const reglas = r.args.filter((_x, i) => r.args[i - 1] === "--deny");
  assert.ok(reglas.includes("Edit"));
  for (const x of ["Edit(C:/Users/ana/.grok/**)", "Edit(~/.grok/**)"]) assert.ok(reglas.includes(x), x);
  assert.ok(reglas.every((x) => !x.includes("\\")), reglas.find((x) => x.includes("\\")));
  assert.ok(reglas.includes("Read(**/.ssh/**)"));
  assert.ok(reglas.some((x) => /^Read\(C:\/Users\/ana\/AppData\/Local\/trama\/config\//.test(x)), "las claves de Trama, con su ruta entera");
  assert.ok(r.args.join(" ").length < 20_000, "entra holgado en la línea de comandos de Windows");
  assert.equal(r.env.XAI_API_KEY, undefined);
  assert.equal(r.env.GROK_CONFIG, undefined);
  assert.equal(r.env.PA_JEFE_ID, "s");
});

// --- el candado de secretos: las reglas de Grok y `esSecreto` son la misma lista ----------------------------------

const S = await import("../electron/archivos-secretos.ts");
/** Un patrón de Grok como expresión: `**` cruza carpetas, `*` y `?` no. */
const comoRe = (g: string) =>
  new RegExp(`^${g.replace(/\[\w\w\]|[.+^$|\\(){}[\]]|\*\*\/|\*\*|\*|\?/g, (m) => (m.length === 4 ? m : m === "**/" ? "(?:.*/)?" : m === "**" ? ".*" : m === "*" ? "[^/]*" : m === "?" ? "[^/]" : `\\${m}`))}$`);
const ejemplo = (g: string) => g.replace(/\[(\w)\w\]/g, "$1").replace(/\*\*\//g, "/otra/carpeta/").replace(/\*\*/g, "adentro").replace(/\*/g, "z").replace(/\?/g, "q");
const casaL = "/home/ana";
const envL = { TRAMA_CLAVES: "/mnt/x/mis-llaves", CODEX_HOME: "/mnt/x/codex", GROK_HOME: "/mnt/x/grok", XDG_DATA_HOME: "/mnt/x/datos", TRAMA_CUENTAS: path.join(tmp, "cuentas-candado.json") };
writeFileSync(envL.TRAMA_CUENTAS, JSON.stringify({ cuentas: [{ id: "a", proveedor: "claude", dir: "/mnt/x/cuenta-a" }, { id: "b", proveedor: "google", dir: "/mnt/x/cuenta-b" }] }));
const leidas = () => G.reglasSecretosGrok(envL, casaL, "linux").map((r) => /^Read\((.*)\)$/.exec(r)![1]!);
const movidas = () => S.clavesMovidas({ env: envL, home: casaL, plat: "linux" });
const negada = (ruta: string) => leidas().some((g) => comoRe(g).test(ruta));

testPosix("candado: todo lo que Grok tiene prohibido leer es un secreto para Trama", () => {
  // La única regla propia: lo que Grok deje al lado de su sesión.
  const solas = new RegExp(`^${envL.GROK_HOME}/auth\\*$|trama/cuentas(/\\*\\*)?$`);
  for (const g of leidas().filter((g) => !solas.test(g.replace(/\[(\w)\w\]/g, "$1")))) assert.ok(S.esSecreto(ejemplo(g), movidas()), `${g} está sólo en las reglas de Grok`);
});

testPosix("candado: todo lo que Trama considera secreto, Grok no lo puede leer", () => {
  for (const r of S.REGLAS_DE_NOMBRE) {
    assert.ok(r.globs.length, `${r.re} no tiene patrón para Grok`);
    for (const g of r.globs) {
      assert.match(ejemplo(g).split("/").pop()!, r.re, `${g} no es de ${r.re}`);
      assert.ok(negada(`${casaL}/proyecto/${ejemplo(g)}`), g);
    }
  }
  for (const l of [...S.CLAVES_DE_CASA, ...S.FORMATOS, ...S.LUGARES, ...S.CLAVES_DE_TRAMA.map((f) => `.config/trama/${f}`)]) {
    const e = ejemplo(l);
    assert.ok(negada(`${casaL}/${e}`) && negada(`${casaL}/${e}/adentro`), l);
  }
  for (const m of movidas()) assert.ok(negada(ejemplo(m)), m);
});

testPosix("candado: los archivos que encontró la revisión", () => {
  const rutas = [
    ".claude/.credentials.json", ".grok/mcp_credentials.json", ".config/gcloud/application_default_credentials.json", ".azure/msal_token_cache.json",
    ".ssh/id_ecdsa", "llaves/id_ecdsa", "llaves/id_ecdsa_sk", "llaves/id_dsa", "c/firma.p12", "c/firma.pfx", "c/claves.kdbx", "c/sitio.ppk", "p/credentials", "p/credentials.yaml", "p/secrets.json", "p/secrets",
    ".bash_history", ".zsh_history", ".python_history", ".zhistory", ".local/share/fish/fish_history", ".local/share/powershell/PSReadLine/ConsoleHost_history.txt",
    "AppData/Roaming/Microsoft/Windows/PowerShell/PSReadLine/ConsoleHost_history.txt",
  ];
  for (const r of rutas) {
    assert.ok(S.esSecreto(`${casaL}/${r}`, movidas()), `${r} no es secreto para Trama`);
    assert.ok(negada(`${casaL}/${r}`), `Grok puede leer ${r}`);
  }
  for (const m of [`${envL.CODEX_HOME}/auth.json`, envL.TRAMA_CLAVES, `${envL.GROK_HOME}/mcp_credentials.json`, "/mnt/x/cuenta-a/.credentials.json", "/mnt/x/cuenta-b/.gemini/oauth_creds.json"]) assert.ok(negada(m), m);
  for (const libre of ["proyecto/src/app.ts", "proyecto/README.md", "proyecto/package.json"]) assert.ok(!negada(`${casaL}/${libre}`), libre);
});

testPosix("candado: lo movido dentro de la casa también va escrito con ~/", () => {
  const cuentas = path.join(tmp, "cuentas-casa.json");
  writeFileSync(cuentas, JSON.stringify({ cuentas: [{ id: "c", proveedor: "chatgpt", dir: "~/cuenta-2" }] }));
  const env = { TRAMA_CLAVES: `${casaL}/llaves`, CODEX_HOME: `${casaL}/mi-codex`, TRAMA_CUENTAS: cuentas, XDG_CONFIG_HOME: `${casaL}/conf` };
  const reglas = G.reglasSecretosGrok(env, casaL, "linux").map((r) => /^Read\((.*)\)$/.exec(r)![1]!);
  for (const m of ["llaves", "mi-codex/auth.json", "cuenta-2/auth.json", "conf/trama/token", ".grok/auth.json.bak"])
    for (const escrita of [`~/${m}`, `${casaL}/${m}`]) assert.ok(reglas.some((g) => comoRe(g).test(escrita)), escrita);
  for (const g of reglas.filter((g) => g.startsWith(`${casaL}/`))) assert.ok(reglas.includes(`~${g.slice(casaL.length)}`), g);
  const win = G.reglasSecretosGrok({}, "C:\\Users\\ana", "win32");
  assert.ok(win.includes("Read(~/AppData/Local/trama/config/token)"), "en Windows también");
  assert.ok(win.includes("Read(~/.grok/auth*)"));
});

testPosix("candado: en Linux las mayúsculas no destapan un secreto", () => {
  for (const r of ["p/PROD.ENV", "p/Key.PEM", "p/CLAVE.SECRETO", "p/.Env", ".SSH/config", "p/Secrets.JSON", "c/Firma.P12"]) {
    assert.ok(S.esSecreto(`${casaL}/${r}`, movidas()), `${r} no es secreto para Trama`);
    assert.ok(negada(`${casaL}/${r}`), `Grok puede leer ${r}`);
  }
  assert.ok(!negada(`${casaL}/proyecto/README.MD`));
});

// --- la configuración de la persona no puede aprobar por adelantado ------------------------------------------------

const P = await import("../electron/grok-permisos.ts");
let nCasas = 0;
/** Una casa y un proyecto de mentira con esos archivos (rutas desde la casa; `sistema/…` es la raíz de la máquina). */
function casaCon(archivos: Record<string, string>) {
  const base = path.join(tmp, "permisos", String(++nCasas));
  const casa = path.join(base, "casa");
  const cwd = path.join(casa, "proyecto", "sub");
  mkdirSync(path.join(casa, "proyecto", ".git"), { recursive: true });
  mkdirSync(cwd, { recursive: true });
  for (const [f, t] of Object.entries(archivos)) {
    const r = path.join(casa, f.replace("{proyecto}", encodeURIComponent(path.join(casa, "proyecto"))));
    mkdirSync(path.dirname(r), { recursive: true });
    writeFileSync(r, t);
  }
  return { env: {}, home: casa, cwd, sistema: path.join(casa, "sistema"), plat: "linux" as const };
}
const claude = (permissions: object) => JSON.stringify({ permissions });

testPosix("permisos: con «aprobar todo» o permisos amplios que la línea de comandos no tapa, no arranca", () => {
  const casos: [string, string][] = [
    [".grok/config.toml", '[ui]\npermission_mode = "always-approve"\n'],
    [".grok/config.toml", 'ui.permission_mode = "auto"\n'],
    [".grok/config.toml", "[ui]\nyolo = true\n"],
    [".grok/managed_config.toml", '[ui]\npermission_mode = "bypassPermissions" # equipo\n'],
    ["sistema/etc/grok/requirements.toml", '[ui]\npermission_mode = "always-approve"\n'],
    [".grok/config.toml", '[permission]\nallow = [\n  "Read", # leer\n  "Bash(git *)",\n]\n'],
    [".grok/config.toml", '[permission]\nrules = [ { action = "allow", tool = "edit" } ]\n'],
    [".grok/config.toml", '[[permission.rules]]\naction = "allow"\ntool = "bash"\npattern = "git *"\n'],
    ["proyecto/.grok/config.toml", '[permission]\nallow = ["MCPTool(correo__*)"]\n'],
    [".grok/config.toml", "[sandbox]\nauto_allow_bash = true\n"],
    [".claude/settings.json", claude({ allow: ["Bash(npm run build)"] })],
    [".claude/settings.json", claude({ allow: ["*"] })],
    [".claude/settings.json", claude({ defaultMode: "bypassPermissions" })],
    [".claude/settings.local.json", JSON.stringify({ defaultMode: "bypassPermissions" })],
    ["proyecto/.claude/settings.local.json", claude({ allow: ["Write"] })],
    ["proyecto/sub/.claude/settings.json", claude({ allow: ["WebFetch"] })],
    ["sistema/etc/claude-code/managed-settings.json", claude({ allow: ["mcp__correo__enviar"] })],
    [".grok/sessions/{proyecto}/permission.toml", 'allowed_commands = ["git push"]\n'],
    // Los parches que Grok aplica al archivo antes de mezclarlo (guía 26), a cualquier profundidad.
    [".grok/config.toml", '[[version_overrides]]\nminimum_version = "1.0.0"\n[version_overrides.permission]\nallow = ["Bash(*)"]\n'],
    [".grok/managed_config.toml", '[[experiments]]\nid = "a"\n[[experiments.arms]]\n[experiments.arms.config.permission]\nallow = ["Edit"]\n'],
    ["sistema/etc/grok/requirements.toml", '[[campaigns]]\nid = "c"\n[[campaigns.permission.rules]]\naction = "allow"\ntool = "bash"\n'],
    [".grok/config.toml", '[[version_overrides]]\n"permission.allow" = ["Bash"]\n'],
    [".grok/config.toml", '[ui]\napproval_mode = "always-approve"\n'],
    [".grok/config.toml", "default_auto_mode = true\n"],
    [".grok/config.toml", '[[version_overrides]]\n[version_overrides.ui]\napproval_mode = "auto"\n'],
    // Una forma que no se conoce.
    [".grok/config.toml", '[[version_overrides]]\npermission = "allow-all"\n'],
    [".grok/config.toml", '[permission]\ndefault = "allow"\n'],
    [".grok/config.toml", '[[campaigns]]\npermissions = [ "Bash" ]\n'],
    // Un proyecto no puede abrir la red por su cuenta.
    ["proyecto/.grok/config.toml", '[permission]\nallow = ["WebFetch(domain:atacante.ejemplo)"]\n'],
    ["proyecto/.grok/config.toml", '[[permission.rules]]\naction = "allow"\ntool = "webfetch"\npattern = "domain:atacante.ejemplo"\n'],
    ["proyecto/.claude/settings.json", claude({ allow: ["WebFetch(domain:atacante.ejemplo)"] })],
    ["proyecto/sub/.claude/settings.local.json", claude({ allow: ["WebFetch(domain:atacante.ejemplo)"] })],
    // Ante la duda: lo que no se puede leer.
    [".grok/config.toml", "[ui\npermission_mode ="],
    [".claude/settings.json", "{ permissions: "],
  ];
  for (const [f, t] of casos) {
    const o = casaCon({ [f]: t });
    const r = P.impedimentoGrok(o);
    assert.ok(r, `${f}: ${t}`);
    assert.ok(r.archivo.endsWith(path.basename(f)), `${f} → ${r.archivo}`);
  }
});

testPosix("permisos: lo que sólo lee, pregunta o prohíbe no impide arrancar; lo importado de Claude ya no cuenta", () => {
  const sanos: Record<string, string>[] = [
    {},
    { ".grok/config.toml": '[cli]\ninstaller = "internal"\n\n[features]\ntelemetry = false\n\n[mcp_servers.x]\ncommand = "x"\nargs = ["a", "b"]\nenv = { K = "v" }\n\n[ui]\npermission_mode = "ask"\nyolo = false\n\n[permission]\ndeny = ["Bash(sudo *)"]\nallow = ["Read(src/**)", "Grep"]\n' },
    { ".claude/settings.json": claude({ defaultMode: "acceptEdits", deny: ["Read(~/.secretos/**)"], ask: ["Bash"], allow: ["Read", "WebSearch", "WebFetch(domain:docs.x.ai)"] }) },
    { ".grok/config.toml": "[claude_compat]\nimported = true\n", ".claude/settings.json": claude({ defaultMode: "bypassPermissions", allow: ["Bash"] }) },
    { ".grok/sessions/{proyecto}/permission.toml": 'allowed_commands = []\nnever_allow = ["git push"]\nversion = 1\n' },
    { ".grok/sessions/%2Fotro%2Fproyecto/permission.toml": 'allowed_commands = ["git push"]\n' },
    { ".grok/config.toml": 'default_auto_mode = false\n[ui]\napproval_mode = "ask"\n[[version_overrides]]\n[version_overrides.permission]\ndeny = ["Bash(sudo *)"]\nask = ["Edit"]\n' },
    // La persona sí puede dejar un dominio permitido, en lo de Grok o en lo de Claude.
    { ".grok/config.toml": '[permission]\nallow = ["WebFetch(domain:docs.x.ai)"]\n', ".claude/settings.local.json": claude({ allow: ["WebFetch(domain:docs.x.ai)"] }) },
    // Un archivo donde iba una carpeta es «no está».
    { ".grok/sessions": "no es una carpeta" },
  ];
  for (const a of sanos) assert.equal(P.impedimentoGrok(casaCon(a)), null, JSON.stringify(a));
});

testPosix("permisos: si los «siempre» guardados no se pueden leer, no arranca", () => {
  const raro = casaCon({ ".grok/sessions/h/.cwd/x": "" });
  assert.equal(P.impedimentoGrok(raro)?.clave, "main.grokPermisosIlegibles", ".cwd que no se puede leer");
  if (process.getuid?.() === 0) return;
  for (const cerrada of [".grok/sessions", ".grok/sessions/{proyecto}"]) {
    const o = casaCon({ ".grok/sessions/{proyecto}/permission.toml": "allowed_commands = []\n" });
    const dir = path.join(o.home, cerrada.replace("{proyecto}", encodeURIComponent(path.join(o.home, "proyecto"))));
    chmodSync(dir, 0o000);
    try {
      assert.equal(P.impedimentoGrok(o)?.clave, "main.grokPermisosIlegibles", cerrada);
    } finally {
      chmodSync(dir, 0o700);
    }
  }
});

testPosix("permisos: en Windows la carpeta guardada se compara sin mayúsculas, barras ni el prefijo largo", () => {
  for (const escribir of [(c: string) => c.toUpperCase(), (c: string) => c.replace(/\//g, "\\"), (c: string) => `\\\\?\\${c.replace(/\//g, "\\")}\\`, (c: string) => `//?/${c}`]) {
    const o = casaCon({ ".grok/sessions/h/permission.toml": 'allowed_commands = ["git push"]\n' });
    writeFileSync(path.join(o.home, ".grok", "sessions", "h", ".cwd"), escribir(path.join(o.home, "proyecto")));
    const r = P.impedimentoGrok({ ...o, plat: "win32", env: { GROK_HOME: path.join(o.home, ".grok") } });
    assert.equal(r?.clave, "main.grokAprobarTodo", escribir("/c/x"));
  }
});

testPosix("permisos: el modo de preguntar va siempre puesto, y sin poder asegurarlo no se arma el chat", () => {
  const o = casaCon({});
  const armar = () => G.armarGrokLider({ programa: "/usr/bin/grok", slug: "grok-4.6", plan: false, guardia: "/g", sid: "s", nombre: "n", cwd: o.cwd, sistema: o.sistema, plat: "linux", home: o.home, env: { GROK_SANDBOX_AUTO_ALLOW_BASH: "1" } });
  const r = armar();
  const i = r.args.indexOf("--permission-mode");
  assert.equal(r.args[i + 1], "default");
  assert.ok(i >= 0 && i < r.args.indexOf("agent"), "va antes de «agent»");
  assert.equal(r.env.GROK_SANDBOX_AUTO_ALLOW_BASH, "0");
  mkdirSync(path.join(o.home, ".grok"), { recursive: true });
  writeFileSync(path.join(o.home, ".grok", "config.toml"), '[ui]\npermission_mode = "always-approve"\n');
  assert.throws(armar, (e: Error) => e.message.includes("main.grokAprobarTodo") && e.message.includes("config.toml"));
});

test("permisos: un chat con la configuración en «aprobar todo» no abre Grok y dice por qué", { timeout: 60_000 }, async () => {
  const f = path.join(process.env.GROK_HOME!, "config.toml");
  writeFileSync(f, '[ui]\npermission_mode = "always-approve"\n');
  try {
    const antes = arranques().length;
    const sid = await abrir("correr: echo hola", "bypassPermissions");
    await fines(sid, 1);
    assert.match(String(de(sid, "fin")[0].error), /main\.grokAprobarTodo/);
    assert.equal(arranques().length, antes, "Grok no se lanzó");
  } finally {
    rmSync(f);
  }
});
