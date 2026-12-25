// Los workers de Grok de punta a punta con un `grok` FALSO (nunca el de verdad ni la red): qué argumentos y entorno recibe, el perfil que lo encierra,
// `--leer`, `--seguir`, sin sesión, el corte por límite de uso, y cómo se leen la salida y los pasos. Formato: la salida `streaming-messages-json` de
// la documentación de Grok (docs/reglas/grok.md).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { relanzarPorCupo } from "../electron/cli/pa/cupo.ts";
import type { Pa } from "../electron/cli/pa/entorno.ts";
import { mensajesDeStream } from "../electron/cli/pa/hilo-stream.ts";
import { armarLanzamiento, type Corrida } from "../electron/cli/pa/lanzar.ts";
import { armarGrok, denyDe, noEntraEnWindows, perfilGrok, ponerGuardia, ponerPerfil, textoPerfil } from "../electron/cli/pa/motores/grok.ts";
import { grokAJson } from "../electron/cli/pa/motores/salida.ts";
import { llamadaDe, type Llamada, type Motores } from "../electron/cli/pa/politica.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";
import { entornoPa } from "./entorno-pa.ts";
import { testPosix } from "./plataforma.ts";

const val = (args: string[], f: string) => args[args.indexOf(f) + 1];
const reglas = (args: string[], f: string) => args.flatMap((a, i) => (a === f ? [args[i + 1]!] : []));

// ---------------------------------------------------------------- argumentos y entorno

const base = { modelo: "grok:grok-4.6-high", prompt: "hacé x", rutaTrabajo: "/w", sesion: "s1", env: { HOME: "/home/ana", XAI_API_KEY: "xai-secreto", PATH: "/usr/bin" }, plat: "linux" as const };

test("armarGrok que escribe: modelo y effort aparte, perfil propio, sin clave de API y con lo de Claude apagado", () => {
  const l = armarGrok({ ...base, perfil: "trama-escribir-1", maxTurns: "40" });
  assert.deepEqual([val(l.args, "-m"), val(l.args, "--reasoning-effort"), val(l.args, "--sandbox"), val(l.args, "-s"), val(l.args, "--max-turns")], ["grok-4.6", "high", "trama-escribir-1", "s1", "40"]);
  assert.ok(l.args.includes("--always-approve") && l.args.includes("--no-auto-update") && !l.args.includes("-r"));
  assert.equal(l.stdin, "hacé x", "el pedido va por stdin, no en los argumentos");
  assert.equal("XAI_API_KEY" in l.env, false);
  assert.equal(l.env.GROK_TELEMETRY_ENABLED, "0");
  assert.equal(l.env.GROK_TELEMETRY_TRACE_UPLOAD, "0");
  for (const q of ["AGENTS", "RULES", "HOOKS", "MCPS", "SKILLS"]) assert.equal(l.env[`GROK_CLAUDE_${q}_ENABLED`], "false", q);
  const no = reglas(l.args, "--deny");
  for (const r of ["Bash(sudo:*)", "Bash(git push:*)", "Read(/home/ana/.grok/auth*)"]) assert.ok(no.includes(r), r);
});

test("armarGrok --leer: nunca aprueba solo, sin herramientas de escribir; al retomar usa -r", () => {
  const l = armarGrok({ ...base, perfil: "trama-leer-1", leer: true, resume: true });
  assert.ok(!l.args.includes("--always-approve"));
  assert.equal(val(l.args, "--permission-mode"), "dontAsk");
  assert.match(val(l.args, "--disallowed-tools")!, /write.*search_replace/);
  assert.equal(val(l.args, "-r"), "s1");
  assert.ok(!l.args.includes("-s"));
  assert.ok(reglas(l.args, "--deny").includes("MCPTool"));
});

test("sin encierro no hay llamada: Linux sin perfil y Windows con --leer tiran", () => {
  assert.throws(() => armarGrok(base), /perfil del sandbox/);
  assert.throws(() => armarGrok({ ...base, plat: "win32", leer: true }), /--leer en Windows/);
});

const enWin = (secretos: string[]) => armarGrok({ ...base, plat: "win32", env: { USERPROFILE: "C:\\Users\\ana" }, secretos });

test("en Windows va sin --always-approve y sin terminal: ningún comando, ni por un MCP, y el pedido lo dice", () => {
  const l = enWin([]);
  assert.ok(!l.args.includes("--always-approve"));
  assert.equal(val(l.args, "--permission-mode"), "dontAsk");
  assert.equal(val(l.args, "--sandbox"), "workspace");
  const no = reglas(l.args, "--deny");
  const si = reglas(l.args, "--allow");
  assert.ok(no.includes("Bash") && no.includes("MCPTool"), no.join(" "));
  assert.ok(!si.includes("Bash") && !si.includes("MCPTool") && si.includes("Edit"), si.join(" "));
  assert.match(val(l.args, "--disallowed-tools")!, /run_terminal_cmd/);
  assert.match(l.stdin, /no tenés terminal/);
  assert.match(l.stdin, /hacé x/);
});

test("en Windows entran todos los secretos: los .env por patrón y primero, y los demás de a uno, sin tope de cantidad", () => {
  const muchos = Array.from({ length: 120 }, (_, i) => `C:\\p${i}\\clave.pem`);
  const no = reglas(enWin(["C:\\Users\\ana\\.ssh\\id_rsa", ...muchos, "C:\\w\\.env", "C:\\w\\**\\.secretos", "C:\\w\\app\\[id]\\(x)\\clave.pem"]).args, "--deny").filter((r) => r.startsWith("Read("));
  assert.deepEqual(no.slice(0, 7), ["Read(**/.env)", "Read(**/.env.*)", "Read(**/*.env)", "Read(**/.envrc)", "Read(**/.secretos)", "Read(**/.secretos/**)", "Read(**/*.secreto)"]);
  assert.ok(no.includes("Read(C:/Users/ana/.ssh/id_rsa)") && no.includes("Read(C:/p119/clave.pem)"), no.join(" "));
  assert.ok(no.includes("Read(C:/w/app/?id?/?x?/clave.pem)"), "los corchetes y paréntesis de una carpeta no son un comodín");
  assert.ok(!no.some((r) => r.includes("C:/w/.env")), "lo que ya tapa un patrón no se repite");
});

test("si las reglas no entran en la línea de comandos de Windows, se dice y no se lanza", () => {
  const l = enWin(Array.from({ length: 900 }, (_, i) => `C:\\una\\carpeta\\bastante\\larga\\p${i}\\clave.pem`));
  assert.match(noEntraEnWindows("C:\\grok.exe", l.args), /no entran/);
  assert.equal(noEntraEnWindows("C:\\grok.exe", enWin([]).args), "");
  assert.match(noEntraEnWindows("C:\\Windows\\System32\\cmd.exe", ["x".repeat(9000)]), /no entran/);
});

// ---------------------------------------------------------------- el perfil

test("el perfil de leer no da permiso sobre la carpeta y el de escribir sí; el bloque se reemplaza sin tocar lo de la persona", () => {
  const leer = textoPerfil("p", true, ["/s/.env"]);
  assert.match(leer, /extends = "read-only"\nworkspace_write = false\ndeny = \["\/s\/\.env"\]/);
  assert.match(textoPerfil("p", false, []), /extends = "workspace"/);
  assert.notEqual(perfilGrok("/w", true), perfilGrok("/w", false));
  assert.equal(perfilGrok("/w", true), perfilGrok("/w", true), "estable: la sesión retomada exige el mismo");
  const propio = "[profiles.mio]\nextends = \"strict\"\n";
  const uno = ponerPerfil(propio, "a", "/a", "A1", () => true);
  const dos = ponerPerfil(uno, "b", "/b", "B1", () => true);
  const tres = ponerPerfil(dos, "a", "/a", "A2", (c) => c !== "/b");
  assert.ok(tres.startsWith(propio));
  assert.match(tres, /A2/);
  assert.doesNotMatch(tres, /A1|B1/, "ni el viejo ni el de una carpeta que ya no está");
});

testPosix("denyDe resuelve los comodines a lo que existe y deja afuera la casa de Grok", () => {
  const d = carpetaTemporal("pa-grok-deny-");
  mkdirSync(path.join(d, "a", "b"), { recursive: true });
  for (const f of ["x.pem", "a/b/.env", "nota.txt"]) writeFileSync(path.join(d, f), "x");
  mkdirSync(path.join(d, ".grok"));
  writeFileSync(path.join(d, ".grok", "auth.json"), "x");
  const r = denyDe([path.join(d, "*.pem"), path.join(d, "**", ".env"), path.join(d, "no-esta"), path.join(d, ".grok", "auth.json")], path.join(d, ".grok"));
  assert.deepEqual(r.sort(), [path.join(d, "a/b/.env"), path.join(d, "x.pem")].sort());
  // `app/[id]/.env` es una carpeta y no un comodín: para el sandbox `[id]` sería «una letra, i o d» y el archivo quedaría sin tapar.
  mkdirSync(path.join(d, "app", "[id]"), { recursive: true });
  writeFileSync(path.join(d, "app", "[id]", ".env"), "x");
  assert.deepEqual(denyDe([path.join(d, "app", "[id]", ".env")], path.join(d, ".grok")), [path.join(d, "app", "?id?", ".env")]);
});

// ---------------------------------------------------------------- salida y pasos

const EVENTOS = [
  { type: "system", subtype: "init", session_id: "s1", model: "grok-4.6" },
  { type: "assistant", session_id: "s1", message: { role: "assistant", content: [{ type: "text", text: "Miro." }, { type: "tool_use", id: "t1", name: "run_terminal_cmd", input: { command: "ls" } }] } },
  { type: "user", session_id: "s1", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: "a.ts" }] } },
  { type: "assistant", session_id: "s1", message: { role: "assistant", content: [{ type: "text", text: "RESULTADO: listo.\nDECISION: nada" }] } },
];
const nd = (...xs: object[]) => xs.map((x) => JSON.stringify(x)).join("\n") + "\n";

test("grokAJson: el resultado, los tokens y sin precio; el límite sale de errors[]; sin `result` vale lo de stderr", () => {
  const bien = grokAJson(nd(...EVENTOS, { type: "result", subtype: "success", is_error: false, result: "RESULTADO: listo.\nDECISION: nada", num_turns: 2, session_id: "s1", total_cost_usd: 3, usage: { input_tokens: 10, output_tokens: 4 } }), "", "grok:grok-4.6-high", 0, 5);
  assert.equal(bien.is_error, false);
  assert.equal(bien.motor, "grok");
  assert.equal(bien.total_cost_usd, 0);
  assert.equal(bien.session_id, "s1");
  assert.match(String(bien.result), /^RESULTADO: listo\./);
  const turnos = grokAJson(nd(...EVENTOS, { type: "result", subtype: "error_max_turns", is_error: true, errors: ["Reached maximum number of turns (2)"], session_id: "s1" }), "", "grok:grok-4.6-high", 1, 5);
  assert.equal(turnos.subtype, "error_max_turns");
  const muerto = grokAJson("", "Error: Usage limit exceeded.", "grok:grok-4.6-high", 1, 5);
  assert.equal(muerto.is_error, true);
  assert.match(String(muerto.result), /Usage limit/);
});

test("los pasos del hilo: la terminal de Grok se ve como Bash, con su salida", () => {
  const ps = JSON.stringify(mensajesDeStream(nd(...EVENTOS), "hacé x", "2026-12-24T10:00:00Z", "grok:grok-4.6-high"));
  assert.match(ps, /"Bash"/);
  assert.match(ps, /a\.ts/);
  assert.match(ps, /RESULTADO: listo/);
});

// ---------------------------------------------------------------- `pa` entero con el grok falso

function mundo(sesion = true) {
  const tmp = carpetaTemporal("pa-grok-e2e-");
  const home = path.join(tmp, "home");
  const proy = path.join(tmp, "proy");
  const shim = path.join(tmp, "shim");
  for (const d of [path.join(home, ".config", "proyectos"), path.join(home, ".grok"), proy, shim]) mkdirSync(d, { recursive: true });
  const git = (...a: string[]) => spawnSync("git", ["-C", proy, "-c", "user.email=a@b", "-c", "user.name=x", ...a], { encoding: "utf8" });
  git("init", "-q", "-b", "main");
  git("commit", "-q", "--allow-empty", "-m", "init");
  writeFileSync(path.join(home, ".config", "proyectos", "registry.json"), JSON.stringify({ projects: [{ name: "demo", path: proy }] }));
  if (sesion) writeFileSync(path.join(home, ".grok", "auth.json"), "{}");
  const log = path.join(tmp, "log.jsonl");
  const ejecutable = (n: string, t: string) => {
    writeFileSync(path.join(shim, n), t);
    chmodSync(path.join(shim, n), 0o755);
    return path.join(shim, n);
  };
  ejecutable("claude", "#!/bin/sh\necho 'claude falso: no corre' >&2\nexit 1\n"); // si pa cae a Claude, nunca al de verdad
  ejecutable("bwrap", "#!/bin/sh\nexit 0\n");
  const grok = ejecutable("grok", `#!${process.execPath}
const fs = require("node:fs");
const a = process.argv.slice(2);
if (a[0] === "models") { console.log("Default model: grok-4.6\\nAvailable models:\\n  * grok-4.6 (default)\\n  - grok-4.5"); process.exit(0); }
const stdin = fs.readFileSync(0, "utf8");
const dh = ".grok/hooks";
const guardias = fs.existsSync(dh) ? fs.readdirSync(dh).filter((f) => f.endsWith(".json")).map((f) => fs.readFileSync(dh + "/" + f, "utf8")) : [];
const estado = require("node:child_process").execFileSync("git", ["status", "--short"], { encoding: "utf8" });
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({ a, stdin, cwd: process.cwd(), clave: process.env.XAI_API_KEY ?? null, hooks: process.env.GROK_CLAUDE_HOOKS_ENABLED, confianza: process.env.GROK_FOLDER_TRUST ?? null, guardias, estado }) + "\\n");
const sid = a[a.indexOf(a.includes("-r") ? "-r" : "-s") + 1];
const modo = process.env.FALSO_MODO ?? "";
const o = (x) => console.log(JSON.stringify({ ...(modo === "turnos-sin-id" ? {} : { session_id: sid }), ...x }));
if (modo === "sesion-perdida" && a.includes("-r")) { console.error("Error: Session does not exist: " + sid); process.exit(1); }
if (modo.startsWith("turnos") && !stdin.startsWith("Te quedaste sin turnos")) { o({ type: "result", subtype: "error_max_turns", is_error: true, errors: ["Reached maximum number of turns (3)"] }); process.exit(1); }
if (modo === "habla-de-limites") {
  const t = "La API contesta 429 Too Many Requests: usage limit reached, rate limit exceeded.";
  o({ type: "assistant", message: { role: "assistant", content: [{ type: "text", text: t }] } });
  o({ type: "result", subtype: "error_during_execution", is_error: true, result: t, errors: ["tool crashed"] });
  process.exit(1);
}
o({ type: "system", subtype: "init", model: "grok-4.6" });
if (process.env.FALSO_MODO === "limite") { o({ type: "result", subtype: "error_during_execution", is_error: true, errors: ["Usage limit exceeded. Retry in 2 hours."] }); process.exit(1); }
if (!a.includes("--permission-mode")) fs.writeFileSync("hecho.txt", "x");
const t = "RESULTADO: hice x.\\nARCHIVOS: hecho.txt\\nVERIFICACION: ls\\nhecho.txt\\nDECISION: nada\\nSIGUE: nada";
o({ type: "assistant", message: { role: "assistant", content: [{ type: "text", text: t }] } });
o({ type: "result", subtype: "success", is_error: false, result: t, num_turns: 1, usage: { input_tokens: 5, output_tokens: 2 } });
`);
  const env = (extra: Record<string, string> = {}) => entornoPa({
    HOME: home, XDG_CONFIG_HOME: path.join(home, ".config"), PA_STATE: path.join(tmp, "estado"), STATE: path.join(tmp, "estado"), REPARTO_STATE: path.join(tmp, "reparto"),
    PROYECTOS_REGISTRY: path.join(home, ".config", "proyectos", "registry.json"), TRAMA_MODELOS: path.join(home, "no-hay.json"), TRAMA_CLAVES: path.join(home, "no-hay.env"),
    PA_REPARTO: "0", HILOS_GROK: grok, HILOS_CLAUDE: path.join(shim, "claude"), PATH: `${shim}:${process.env.PATH}`, PA_TIPO: "codigo-acotado", XAI_API_KEY: "xai-secreto", PA_SIN_SLICE: "1", GIT_AUTHOR_NAME: "x", GIT_AUTHOR_EMAIL: "a@b", GIT_COMMITTER_NAME: "x", GIT_COMMITTER_EMAIL: "a@b", ...extra,
  });
  const pa = (args: string[], extra: Record<string, string> = {}) => {
    const r = spawnSync(process.execPath, [path.join(import.meta.dirname, "..", "electron", "cli", "pa.ts"), ...args], { encoding: "utf8", timeout: 90_000, env: env(extra), windowsHide: true });
    return { rc: r.status, out: r.stdout ?? "", err: r.stderr ?? "" };
  };
  const veces = (): { a: string[]; stdin: string; cwd: string; clave: string | null; hooks: string; confianza: string | null; guardias: string[]; estado: string }[] => (existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").map((x) => JSON.parse(x)) : []);
  return { tmp, home, proy, pa, veces, estado: path.join(tmp, "estado"), git };
}

testPosix("pa -m grok:…: escribe en su worktree con su perfil, sin clave, y el RESULTADO vuelve; --seguir retoma la misma sesión", () => {
  const m = mundo();
  const r = m.pa(["demo", "-m", "grok:grok-4.6-high", "hacé x"]);
  assert.equal(r.rc, 0, r.err + r.out);
  assert.match(r.out, /RESULTADO: hice x\./);
  const [v] = m.veces();
  assert.ok(v!.cwd.includes("worktrees"), v!.cwd);
  assert.equal(v!.clave, null);
  assert.equal(v!.hooks, "false");
  assert.match(v!.stdin, /hacé x/);
  assert.match(v!.stdin, /RESULTADO/, "lleva el contrato");
  const perfil = val(v!.a, "--sandbox")!;
  assert.match(perfil, /^trama-escribir-/);
  assert.ok(readFileSync(path.join(m.home, ".grok", "sandbox.toml"), "utf8").includes(`[profiles.${perfil}]`));
  assert.ok(!existsSync(path.join(m.proy, "hecho.txt")), "el tree principal no se toca");
  const dir = path.join(m.estado, "proy");
  const id = readdirSync(dir).find((f) => f.endsWith(".hilo"))!.slice(0, -5);
  assert.equal(JSON.parse(readFileSync(path.join(dir, `${id}.json`), "utf8")).motor, "grok");
  const h = m.pa(["--hilo", id, "--json"]);
  assert.match(h.out, /RESULTADO: hice x/);

  const s = m.pa(["demo", "--seguir", "--id", id, "-m", "grok:grok-4.6-high", "y ahora y"]);
  assert.equal(s.rc, 0, s.err + s.out);
  const dos = m.veces()[1]!;
  assert.equal(val(dos.a, "-r"), val(v!.a, "-s"));
  assert.equal(val(dos.a, "--sandbox"), perfil, "Grok exige el mismo perfil al retomar");
});

testPosix("pa --leer con Grok: perfil de sólo lectura y nada escrito", () => {
  const m = mundo();
  const r = m.pa(["demo", "--leer", "-m", "grok:grok-4.6-low", "mirá x"], { PA_TIPO: "lectura" });
  assert.equal(r.rc, 0, r.err + r.out);
  const [v] = m.veces();
  assert.match(val(v!.a, "--sandbox")!, /^trama-leer-/);
  assert.ok(!v!.a.includes("--always-approve"));
  assert.equal(m.git("status", "--short").stdout, "");
});

testPosix("sin sesión o con un modelo ajeno Grok no se lanza, y lo dice", () => {
  const sin = mundo(false);
  const r = sin.pa(["demo", "-m", "grok:grok-4.6-high", "x"]);
  assert.match(r.err, /grok login|sesión/i);
  assert.equal(sin.veces().length, 0);
  const con = mundo();
  assert.equal(con.pa(["demo", "-m", "grok:claude-opus-5-5-high", "x"]).rc, 2);
  assert.equal(con.pa(["demo", "-m", "grok:grok-4.6-high", "--effort", "low", "x"]).rc, 2);
  assert.equal(con.veces().length, 0);
});

testPosix("Grok sin cupo: sale distinto de 0, dice el límite y no lo toma por un resultado", () => {
  const m = mundo();
  const r = m.pa(["demo", "-m", "grok:grok-4.6-high", "x"], { FALSO_MODO: "limite" });
  assert.notEqual(r.rc, 0);
  assert.match(r.err + r.out, /límite|limit/i);
  assert.doesNotMatch(r.out, /RESULTADO: hice/);
});

const idDe = (m: ReturnType<typeof mundo>) => readdirSync(path.join(m.estado, "proy")).filter((f) => f.endsWith(".hilo")).sort().at(-1)!.slice(0, -5);
const sidDe = (m: ReturnType<typeof mundo>, id: string) => readFileSync(path.join(m.estado, "proy", `${id}.sid`), "utf8").trim();

testPosix("sin turnos: el cierre retoma la misma sesión con el pedido corto y el tope corto, y el .sid sigue en ella", () => {
  const m = mundo();
  const r = m.pa(["demo", "-m", "grok:grok-4.6-high", "--max-turns", "40", "hacé x"], { FALSO_MODO: "turnos" });
  assert.equal(r.rc, 0, r.err + r.out);
  const [uno, dos, ...mas] = m.veces();
  assert.equal(mas.length, 0);
  const sid = val(uno!.a, "-s")!;
  assert.equal(val(dos!.a, "-r"), sid);
  assert.ok(!dos!.a.includes("-s"));
  assert.equal(val(dos!.a, "--max-turns"), "15");
  assert.match(dos!.stdin, /^Te quedaste sin turnos/);
  assert.doesNotMatch(dos!.stdin, /hacé x/);
  const id = idDe(m);
  assert.equal(sidDe(m, id), sid);
  assert.match(readFileSync(path.join(m.estado, "proy", `${id}.stream.jsonl`), "utf8"), /error_max_turns[^]*RESULTADO: hice x/, "el hilo conserva lo de antes del cierre");

  const s = m.pa(["demo", "--seguir", "--id", id, "-m", "grok:grok-4.6-high", "y ahora y"], { FALSO_MODO: "turnos" });
  assert.equal(s.rc, 0, s.err + s.out);
  const [, , tres, cuatro] = m.veces();
  assert.deepEqual([val(tres!.a, "-r"), val(cuatro!.a, "-r"), val(cuatro!.a, "--max-turns")], [sid, sid, "15"]);
  assert.match(cuatro!.stdin, /^Te quedaste sin turnos/);
  assert.equal(sidDe(m, idDe(m)), sid);
});

testPosix("sin turnos y sin una sesión que retomar: no se relanza, y dice que faltó el RESULTADO", () => {
  const m = mundo();
  const r = m.pa(["demo", "-m", "grok:grok-4.6-high", "hacé x"], { FALSO_MODO: "turnos-sin-id" });
  assert.equal(r.rc, 78, r.err + r.out);
  assert.equal(m.veces().length, 1);
  assert.match(r.err, /faltó el RESULTADO/);
});

testPosix("--seguir de una sesión que Grok no llegó a crear: arranca una nueva en la misma rama y lo avisa", () => {
  const m = mundo();
  assert.equal(m.pa(["demo", "-m", "grok:grok-4.6-high", "hacé x"]).rc, 0);
  const [uno] = m.veces();
  const s = m.pa(["demo", "--seguir", "--id", idDe(m), "-m", "grok:grok-4.6-high", "y ahora y"], { FALSO_MODO: "sesion-perdida" });
  assert.equal(s.rc, 0, s.err + s.out);
  const [, dos, tres] = m.veces();
  assert.ok(dos!.a.includes("-r"));
  assert.ok(!tres!.a.includes("-r"));
  assert.notEqual(val(tres!.a, "-s"), val(uno!.a, "-s"));
  assert.equal(tres!.cwd, uno!.cwd, "el mismo worktree, con su rama");
  assert.match(s.err, /no existe.*sesión nueva en la misma rama/);
  assert.match(tres!.stdin, /y ahora y/);
  assert.match(tres!.stdin, /hacé x/, "la nueva no vio la conversación: recibe también la tarea original");
  assert.equal(sidDe(m, idDe(m)), val(tres!.a, "-s"));
});

testPosix("un worker que habla de límites y falla por otra cosa no marca a Grok agotado", () => {
  const m = mundo();
  const r = m.pa(["demo", "-m", "grok:grok-4.6-high", "x"], { FALSO_MODO: "habla-de-limites" });
  assert.notEqual(r.rc, 0);
  assert.doesNotMatch(r.err, /cortó por el límite|dijo límite/);
});

const GUARDIA = path.join(import.meta.dirname, "..", "..", "motor", "hooks", "grok-guard.mjs");
const hooksEn = (d: string) => (existsSync(path.join(d, ".grok", "hooks")) ? readdirSync(path.join(d, ".grok", "hooks")).sort() : []);

testPosix("la guardia va en el worktree sólo mientras dura la corrida: nada en la carpeta de Grok de la persona, ni en git, ni al terminar", () => {
  const m = mundo();
  const r = m.pa(["demo", "-m", "grok:grok-4.6-high", "x"]);
  assert.equal(r.rc, 0, r.err);
  const v = m.veces()[0]!;
  assert.equal(existsSync(path.join(m.home, ".grok", "hooks")), false, "no deja nada global");
  assert.equal(v.confianza, "0", "la confianza va por entorno, sólo para esta corrida");
  assert.ok(!v.a.includes("--trust"), "--trust la dejaría anotada");
  assert.equal(v.guardias.length, 1);
  assert.equal(v.estado, "", "git no la ve");
  assert.equal(existsSync(path.join(v.cwd, ".grok")), false, "al terminar no queda nada");
  assert.doesNotMatch(spawnSync("git", ["-C", v.cwd, "log", "--stat", "-3"], { encoding: "utf8" }).stdout, /\.grok/);

  const [grupo] = JSON.parse(v.guardias[0]!).hooks.PreToolUse;
  const [h] = grupo.hooks as [{ command: string; args: string[]; failClosed: boolean }];
  assert.equal(grupo.matcher, undefined, "todas las herramientas: la lista de lo permitido está en la guardia");
  assert.equal(h.failClosed, true);
  const correr = (comando: string, worker = "1", args = h.args, mas: object = {}) =>
    spawnSync(h.command, args, { input: JSON.stringify({ hook_event_name: "PreToolUse", toolName: "run_terminal_command", toolInput: { command: comando, ...mas }, cwd: v.cwd }), encoding: "utf8", env: { ...entornoPa({ HOME: m.home }), PA_WORKER: worker } }).status;
  assert.equal(correr("rm -Rf ../otra"), 2);
  assert.equal(correr("rm -r refs", "1", h.args, { cwd: path.join(m.proy, ".git") }), 2, "la raíz es el worktree");
  assert.equal(correr("ls -la"), 0);
  assert.equal(correr("rm -Rf ../otra", ""), 0, "en el Grok de la persona no se mete");
  const sinNode = h.args.map((x) => (x === process.execPath ? "/no/hay/node" : x));
  assert.notDeepEqual(sinNode, h.args);
  assert.equal(correr("ls", "", sinNode), 0, "sin node, la persona sigue trabajando");
  assert.equal(correr("ls", "1", sinNode), 2, "y el worker no");
});

testPosix("ponerGuardia: dos corridas en la misma carpeta no se pisan, los restos de una muerta se barren y lo de la persona queda", () => {
  const d = path.join(carpetaTemporal("pa-grok-poner-"), "wt");
  const hooks = path.join(d, ".grok", "hooks");
  mkdirSync(hooks, { recursive: true });
  writeFileSync(path.join(hooks, "mio.json"), "{}");
  writeFileSync(path.join(hooks, "trama-guardia-999999999-x.json"), "{}");
  const o = { rutaTrabajo: d, guardia: GUARDIA, home: "/home/ana" };
  const sacarA = ponerGuardia({ ...o, id: "a" });
  const sacarB = ponerGuardia({ ...o, id: "b", node: "/tmp/.mount_TramaX/trama" });
  const de = (id: string) => `trama-guardia-${process.pid}-${id}.json`;
  assert.deepEqual(hooksEn(d), [".gitignore", "mio.json", de("a"), de("b")]);
  sacarA();
  assert.deepEqual(hooksEn(d), [".gitignore", "mio.json", de("b")]);
  assert.match(readFileSync(path.join(hooks, de("b")), "utf8"), /ELECTRON_RUN_AS_NODE=1/, "con el binario de Electron o de un AppImage corre como node");
  sacarB();
  assert.deepEqual(hooksEn(d), ["mio.json"]);
});

testPosix("si el repo ya trae su .grok/hooks/.gitignore, queda como estaba y la guardia igual no se ve ni se commitea, tampoco tras un corte", () => {
  const m = mundo();
  const suyo = path.join(m.proy, ".grok", "hooks", ".gitignore");
  mkdirSync(path.dirname(suyo), { recursive: true });
  writeFileSync(suyo, "*.log\n");
  m.git("add", ".grok/hooks/.gitignore");
  m.git("commit", "-qm", "suyo");
  const wt = path.join(m.tmp, "wt");
  m.git("worktree", "add", "-q", wt);
  const o = { guardia: GUARDIA, home: m.home };
  for (const [i, d] of [m.proy, wt].entries()) {
    ponerGuardia({ ...o, rutaTrabajo: d, id: `a${i}` }); // sin sacarla: como si `pa` muriera
    ponerGuardia({ ...o, rutaTrabajo: d, id: `b${i}` })();
    assert.equal(hooksEn(d).filter((f) => f.startsWith("trama-guardia-")).length, 1);
    spawnSync("git", ["-C", d, "add", "-A"]);
    assert.equal(spawnSync("git", ["-C", d, "status", "--short"], { encoding: "utf8" }).stdout, "", d);
    assert.equal(readFileSync(path.join(d, ".grok", "hooks", ".gitignore"), "utf8"), "*.log\n");
  }
  assert.equal(readFileSync(path.join(m.proy, ".git", "info", "exclude"), "utf8").split("trama-guardia-").length, 2, "una sola línea");
});

testPosix("ponerGuardia no escribe por un enlace ni donde Grok no lee hooks de proyecto", () => {
  const t = carpetaTemporal("pa-grok-enlace-");
  const casa = path.join(t, "casa");
  const d = path.join(t, "wt");
  mkdirSync(path.join(casa, ".grok"), { recursive: true });
  mkdirSync(d);
  symlinkSync(path.join(casa, ".grok"), path.join(d, ".grok"));
  assert.throws(() => ponerGuardia({ rutaTrabajo: d, guardia: GUARDIA, home: casa, id: "a" }), /enlace/);
  assert.deepEqual(readdirSync(path.join(casa, ".grok")), []);
  for (const rutaTrabajo of ["/", "/tmp", casa]) assert.throws(() => ponerGuardia({ rutaTrabajo, guardia: GUARDIA, home: casa, id: "a" }), /no lee hooks/, rutaTrabajo);
});

test("las herramientas van por lista de lo permitido: `monitor` sólo donde hay guardia, y sin subagentes ni workflows en ninguna", () => {
  const de = (l: { args: string[] }) => val(l.args, "--tools")!.split(",");
  const linux = de(armarGrok({ ...base, perfil: "p" }));
  const leer = de(armarGrok({ ...base, perfil: "p", leer: true }));
  const win = de(enWin([]));
  assert.ok(linux.includes("run_terminal_cmd") && linux.includes("monitor") && leer.includes("run_terminal_cmd"));
  assert.ok(!win.includes("run_terminal_cmd") && !win.includes("monitor") && !leer.includes("monitor"));
  assert.ok(linux.includes("search_replace") && win.includes("search_replace") && !leer.includes("search_replace"));
  for (const t of [linux, leer, win]) for (const no of ["task", "spawn_subagent", "workflow", "Execute", "scheduler_create"]) assert.ok(!t.includes(no), no);
  assert.match(val(enWin([]).args, "--disallowed-tools")!, /\bmonitor\b/);
  assert.ok(!de(armarGrok({ ...base, perfil: "p", web: false })).includes("web_fetch"));
  assert.equal(armarGrok({ ...base, perfil: "p" }).env.GROK_WORKFLOWS, "0");
});

test("en Windows sólo promete el commit cuando Trama lo hace: con --aca, no", () => {
  const con = (sinCommit: boolean) => armarGrok({ ...base, plat: "win32", env: { USERPROFILE: "C:\\Users\\ana" }, secretos: [], sinCommit }).stdin;
  assert.match(con(false), /Trama commitea/);
  assert.doesNotMatch(con(true), /Trama commitea/);
  assert.match(con(true), /sin commitear/);
});

// ---------------------------------------------------------------- límite: pasa al siguiente candidato

function corte(oferta: string, c0: Partial<Corrida>, texto: string, chequeo: Partial<Motores>) {
  const dir = carpetaTemporal("pa-grok-corte-");
  const proy = path.join(dir, "proy");
  mkdirSync(proy);
  for (const a of [["init", "-q", "-b", "main"], ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "x"]]) spawnSync("git", ["-C", proy, ...a]);
  const pedidos = path.join(dir, "pedidos");
  const rep = path.join(dir, "reparto");
  writeFileSync(rep, `#!/bin/sh\necho "$@" >> '${pedidos}'\ncase "$1" in --tipo) echo '${JSON.stringify({ modelo: oferta, effort: oferta.startsWith("claude") ? "high" : "", motivo: "con cupo" })}';; esac\n`);
  chmodSync(rep, 0o755);
  let avisos = "";
  const pa: Pa = {
    env: { PATH: process.env.PATH, PA_REPARTO: rep, TRAMA_MODELOS: path.join(dir, "no-hay.json") }, io: { out: () => {}, err: (t: string) => void (avisos += t) }, plat: "linux",
    home: path.join(dir, "home"), state: path.join(dir, "estado"), lockdir: path.join(dir, "estado", "lock"), bin: path.join(dir, "motor", "bin"), plan: "pro", autocompact: null,
    puestos: 3, tope: 10, ramWorkerMb: 2048, ramReservaMb: 6144, ramRecienMin: 3,
  };
  mkdirSync(path.join(pa.state, "demo"), { recursive: true });
  const c: Corrida = {
    proyecto: "demo", slug: "demo", ts: "20261110-000000-1", ruta: proy, rutaTrabajo: proy, rama: "", base: "HEAD", origen: "", puesto: "aca", leer: false, usaWorktree: false,
    tengoLock: true, modelo: "claude-opus-5-5", esfuerzo: "high", cuenta: "claude", tarea: "x", tareaJefe: "x", lanzo: "jefe", sid: "00000000-0000-4000-8000-000000000001",
    resume: false, conMcp: false, maxTurns: "100", maxBudget: "", autocompact: "", baseDelta: [], jefe: "", jefeId: "", async: false, motor: "claude", ...c0,
  };
  const lz = armarLanzamiento(pa, c);
  writeFileSync(lz.out, JSON.stringify({ type: "result", is_error: true, result: texto, ...(c0.motor === "grok" ? { errors: [texto] } : {}) }));
  const l = { ...llamadaDe({} as never), repartoTipoRelanzable: "codigo-acotado", modelo: c.modelo } as Llamada;
  return { c, lz, hook: relanzarPorCupo(pa, l, chequeo), avisos: () => avisos, pedidos: () => readFileSync(pedidos, "utf8") };
}

testPosix("Grok corta por límite: queda marcado hasta la hora que dijo y la corrida sigue con Claude en una sesión nueva", async () => {
  const t = corte("claude-opus-5-5", { motor: "grok", modelo: "grok:grok-4.6-high", esfuerzo: "", cuenta: "grok", resume: true }, "Usage limit exceeded. Retry in 2 hours.", {});
  assert.equal(await t.hook(t.lz, 1), true, t.avisos());
  assert.match(t.pedidos(), /--agotar grok:grok-4\.6-high --hasta 20\d\d-/);
  assert.equal(t.c.motor, "claude");
  assert.equal(t.c.resume, false, "Claude no puede retomar una conversación de Grok");
  assert.notEqual(t.c.sid, "00000000-0000-4000-8000-000000000001");
});

testPosix("y al revés: Claude sin cupo pasa a Grok con sesión propia, si el chequeo lo deja", async () => {
  const t = corte("grok:grok-4.6-high", { resume: true }, "You've hit your session limit", { chequearGrok: async () => "" });
  assert.equal(await t.hook(t.lz, 1), true, t.avisos());
  assert.deepEqual([t.c.motor, t.c.modelo, t.c.cuenta, t.c.resume], ["grok", "grok:grok-4.6-high", "grok", false]);
  assert.notEqual(t.c.sid, "00000000-0000-4000-8000-000000000001");
  const no = corte("grok:grok-4.6-high", {}, "You've hit your session limit", { chequearGrok: async () => "Grok no tiene sesión" });
  assert.equal(await no.hook(no.lz, 1), false);
  assert.equal(no.c.motor, "claude");
});
