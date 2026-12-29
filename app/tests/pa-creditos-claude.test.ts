// Workers de Claude pagados con los créditos de API del plan (cli/pa/creditos-claude.ts). El `claude` es de mentira y la clave también:
// no sale ninguna llamada a la API.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import path from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { main, type Deps } from "../electron/cli/pa/cli.ts";
import { deps as depsReales } from "../electron/cli/pa.ts";
import {
  archivoLibro, claveCreditos, cuentaDe, datosCreditos, desdeCiclo, errorDeCreditos, leerLibro, liquidar, marcaLibro, modoCreditos, reservar, textoCreditos, type Libro,
} from "../electron/cli/pa/creditos-claude.ts";
import { estadoCreditos, proximaRenovacion } from "../electron/creditos-claude-ajustes.ts";
import type { Env, Pa } from "../electron/cli/pa/entorno.ts";
import { argsClaude, armarLanzamiento, lanzarClaude, type Corrida } from "../electron/cli/pa/lanzar.ts";
import type { Llamada } from "../electron/cli/pa/politica.ts";
import type { Reparto } from "../electron/cli/pa/programas.ts";
import { unir, validarConfig } from "../electron/modelos-tipos.ts";
import { plataformaActual } from "../electron/rutas.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const raiz = realpathSync(carpetaTemporal("pa-creditos-"));
after(() => rmSync(raiz, { recursive: true, force: true }));
const HOOKS = fileURLToPath(new URL("../../motor/hooks/", import.meta.url));
const CLAVE = "sk-ant-api03-clave-de-mentira-para-pruebas";
const AJENA = "sk-ant-api03-heredada-del-entorno-de-mentira";
let n = 0;

/** El `claude` falso: corre el `apiKeyHelper` como lo haría Claude Code y anota qué le llegó, sin escribir la clave. */
const FALSO = `
import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, readFileSync } from "node:fs";
const ctl = JSON.parse(readFileSync("control.json", "utf8"));
const a = process.argv.slice(2);
const s = JSON.parse(a[a.indexOf("--settings") + 1]);
const h = s.apiKeyHelper ? spawnSync(s.apiKeyHelper, { shell: true, encoding: "utf8" }) : null;
appendFileSync("registro.jsonl", JSON.stringify({ args: a, env: process.env, helper: h ? h.stdout === ctl.clave : null, ayuda: h?.stderr }) + "\\n");
while (ctl.esperar && !existsSync(ctl.esperar)) await new Promise((r) => setTimeout(r, 20));
if (ctl.stderr) process.stderr.write(ctl.stderr);
process.stdout.write(JSON.stringify(ctl.salida ?? { type: "result", result: "RESULTADO: hecho\\nARCHIVOS: ninguno\\nDECISION: nada\\nSIGUE: nada", total_cost_usd: 1.25, session_id: "s1", num_turns: 1, duration_ms: 10 }));
process.exit(ctl.rc ?? 0);
`;

type Caso = { pa: Pa; base: string; trabajo: string; claves: string; out: () => string; err: () => string };

function caso(o: { modelos?: object; clave?: string | null; env?: Env; control?: object } = {}): Caso {
  const base = path.join(raiz, `c${n++}`);
  const home = path.join(base, "home");
  const trabajo = path.join(base, "trabajo");
  const state = path.join(base, "estado");
  for (const d of [home, trabajo, state]) mkdirSync(d, { recursive: true });
  const claves = path.join(base, "claves.env");
  if (o.clave !== null) writeFileSync(claves, `TRAMA_CREDITOS_CLAUDE_KEY=${o.clave ?? CLAVE}\n`);
  const modelos = path.join(base, "modelos.json");
  if (o.modelos) writeFileSync(modelos, JSON.stringify({ version: 1, ...o.modelos }));
  writeFileSync(path.join(trabajo, "falso.mjs"), FALSO);
  writeFileSync(path.join(trabajo, "control.json"), JSON.stringify({ clave: o.clave ?? CLAVE, ...o.control }));
  let out = "";
  let err = "";
  const plat = plataformaActual();
  const env: Env = {
    PATH: [path.dirname(process.execPath), process.env.PATH].join(path.delimiter), HOME: home, USERPROFILE: home, SystemRoot: process.env.SystemRoot, ComSpec: process.env.ComSpec,
    TRAMA_CLAVES: claves, TRAMA_MODELOS: modelos, PA_SIN_SLICE: "1", ...o.env,
  };
  const pa: Pa = {
    env, io: { out: (s) => (out += s), err: (s) => (err += s) }, plat, home, state, lockdir: path.join(state, "lock"), bin: path.join(HOOKS, "..", "bin"), hooks: path.resolve(HOOKS),
    plan: "max", autocompact: null, puestos: 3, tope: 10, ramWorkerMb: 2048, ramReservaMb: 6144, ramRecienMin: 3,
  };
  return { pa, base, trabajo, claves, out: () => out, err: () => err };
}

const corrida = (x: Caso, o: Partial<Corrida> = {}): Corrida => ({
  proyecto: "demo", slug: "demo", ts: "20261229-100000-1", ruta: x.trabajo, rutaTrabajo: x.trabajo, rama: "", base: "", origen: "", puesto: "aca", leer: false, usaWorktree: false,
  tengoLock: true, modelo: "claude-sonnet-5-5", esfuerzo: "high", cuenta: "claude", tarea: "x", tareaJefe: "x", lanzo: "jefe", sid: "00000000-0000-4000-8000-000000000001",
  resume: false, conMcp: false, maxTurns: "100", maxBudget: "", autocompact: "", baseDelta: [], jefe: "", jefeId: "", async: false, ...o,
});
const lanzar = (x: Caso, c: Corrida, ganchos = {}) =>
  lanzarClaude(x.pa, c, { claude: path.join(x.trabajo, "falso.mjs"), senalesProceso: false, ganchos, uso: { pedir: () => Promise.reject(new Error("sin red")) } });
type Anotado = { args: string[]; env: Env; helper: boolean | null; ayuda?: string };
const anotados = (x: Caso): Anotado[] => {
  const f = path.join(x.trabajo, "registro.jsonl");
  return existsSync(f) ? readFileSync(f, "utf8").trim().split("\n").map((l) => JSON.parse(l) as Anotado) : [];
};
const settingsDeArgs = (a: string[]) => JSON.parse(a[a.indexOf("--settings") + 1]!) as { apiKeyHelper?: string; env?: Record<string, string>; permissions?: { deny?: string[] } };
const hilo = (x: Caso, ts = "20261229-100000-1") => readFileSync(path.join(x.pa.state, "demo", `${ts}.hilo`), "utf8");
const ponerLibro = (x: Caso, l: Libro) => writeFileSync(archivoLibro(x.pa.state), JSON.stringify(l));
const gastado = (x: Caso, usd: number): void => ponerLibro(x, { cargos: [{ usd, t: Date.now(), id: "antes" }], reservas: {} });
const sinClaveEn = (dir: string): void => {
  for (const e of readdirSync(dir, { withFileTypes: true, recursive: true })) {
    if (!e.isFile()) continue;
    const t = readFileSync(path.join(e.parentPath, e.name), "utf8");
    assert.ok(!t.includes(CLAVE), `la clave quedó en ${e.name}`);
  }
};

test("apagado (de fábrica o con un valor raro) no cambia nada: ni el argv, ni el entorno, ni lo que queda anotado", async () => {
  for (const modelos of [undefined, { creditosClaude: "nunca" }, { creditosClaude: true }, { creditosClaude: "SIEMPRE" }]) {
    const x = caso(modelos ? { modelos } : {});
    const c = corrida(x);
    assert.equal(modoCreditos(x.pa), "nunca");
    const l = armarLanzamiento(x.pa, c);
    assert.equal(await lanzar(x, c), 0, x.err());
    const [a] = anotados(x);
    assert.deepEqual(a!.args, argsClaude(x.pa, c, { contrato: l.contrato, settings: l.settings, nombre: l.nombreWorker }));
    assert.equal(a!.helper, null);
    assert.equal(a!.env.TRAMA_CREDITOS_CLAUDE_KEY, undefined);
    assert.ok(!existsSync(archivoLibro(x.pa.state)));
    assert.doesNotMatch(hilo(x), /^pago/m);
    assert.doesNotMatch(x.out() + x.err(), /créditos|pagado/);
    assert.equal(textoCreditos(x.pa), "");
  }
});

test("siempre: paga con la clave por apiKeyHelper, queda anotado y la clave no aparece en ningún lado", async () => {
  // exportada a mano: ni así puede llegar al entorno del worker
  const x = caso({ modelos: { creditosClaude: "siempre" }, env: { TRAMA_CREDITOS_CLAUDE_KEY: CLAVE, ANTHROPIC_API_KEY: AJENA } });
  assert.equal(await lanzar(x, corrida(x)), 0, x.err());
  const [a] = anotados(x);
  assert.equal(a!.helper, true, `el apiKeyHelper no entregó la clave: ${a!.ayuda}`);
  assert.ok(!JSON.stringify(a!.args).includes(CLAVE), "en el argv");
  assert.ok(!JSON.stringify(a!.env).includes(CLAVE), "en el entorno");
  assert.ok(!JSON.stringify(a!.env).includes(AJENA), "la heredada");
  const s = settingsDeArgs(a!.args);
  assert.equal(s.env?.ANTHROPIC_BASE_URL, "https://api.anthropic.com");
  assert.ok(s.permissions?.deny?.some((r) => r.startsWith("Read(//") && r.endsWith("claves.env)")), JSON.stringify(s.permissions));
  assert.equal(a!.args[a!.args.indexOf("--max-budget-usd") + 1], "10");
  assert.match(hilo(x), /^pago=creditos$/m);
  assert.match(hilo(x), /^pago_usd=1\.2500$/m);
  assert.match(x.out(), /pagado con créditos de API: US\$1\.25/);
  assert.equal(cuentaDe(x.pa, leerLibro(x.pa.state)!).gastado, 1.25);
  assert.deepEqual(leerLibro(x.pa.state)!.reservas, {});
  assert.match(textoCreditos(x.pa), /US\$ 1\.25 gastados.*quedan US\$ 93\.75 de US\$ 95\.00/);
  assert.ok(!(x.out() + x.err()).includes(CLAVE));
  sinClaveEn(x.pa.state);
});

test("si la API devuelve la clave en el error, se tapa en la salida y en el stderr", async () => {
  const x = caso({ modelos: { creditosClaude: "siempre" }, control: { rc: 1, stderr: `falló con ${CLAVE}\n`, salida: { type: "result", is_error: true, result: `API Error: 401 invalid x-api-key ${CLAVE}`, total_cost_usd: 0 } } });
  assert.equal(await lanzar(x, corrida(x)), 1);
  assert.ok(!(x.out() + x.err()).includes(CLAVE));
  assert.match(x.err(), /rechazó la clave: corto los créditos/);
  sinClaveEn(x.pa.state);
});

test("una ANTHROPIC_API_KEY heredada sigue sin pasar y no sirve de clave de créditos", async () => {
  for (const modo of ["nunca", "siempre"]) {
    const x = caso({ modelos: { creditosClaude: modo }, clave: null, env: { ANTHROPIC_API_KEY: AJENA, TRAMA_CREDITOS_CLAUDE_KEY: AJENA, PA_ENV_WORKER: "ANTHROPIC_API_KEY TRAMA_CREDITOS_CLAUDE_KEY" } });
    assert.equal(claveCreditos(x.pa), "");
    assert.equal(await lanzar(x, corrida(x)), 0, x.err());
    const [a] = anotados(x);
    assert.equal(a!.env.ANTHROPIC_API_KEY, undefined);
    assert.equal(a!.env.TRAMA_CREDITOS_CLAUDE_KEY, undefined);
    assert.equal(a!.helper, null);
    if (modo === "siempre") assert.match(x.err(), /no uso los créditos de API: no hay TRAMA_CREDITOS_CLAUDE_KEY.*Va con el plan/);
  }
});

test("el freno: dos corridas a la vez no pasan de US$ 95", async () => {
  const x = caso({ modelos: { creditosClaude: "siempre" } });
  gastado(x, 84);
  const [a, b, c] = await Promise.all([reservar(x.pa, "a", ""), reservar(x.pa, "b", ""), reservar(x.pa, "c", "50")]);
  const dadas = [a, b, c].flatMap((r) => ("no" in r ? [] : [r]));
  assert.ok(dadas.reduce((s, r) => s + r.usd, 0) <= 11, JSON.stringify(dadas));
  assert.equal(dadas.length, 2, "10 y 1; la tercera se queda sin lugar");
  for (const r of dadas) await liquidar(x.pa, r, null);
  assert.equal(cuentaDe(x.pa, leerLibro(x.pa.state)!).gastado, 95);
  assert.match(JSON.stringify(await reservar(x.pa, "d", "")), /ya van US\$ 95\.00 gastados/);
});

test("el freno entre dos corridas enteras: la segunda ve lo apartado por la primera y no corre si al plan no le entra", async () => {
  const x = caso({ modelos: { creditosClaude: "cuando-no-alcance" } });
  gastado(x, 94);
  const seguir = path.join(x.base, "seguir");
  writeFileSync(path.join(x.trabajo, "control.json"), JSON.stringify({ clave: CLAVE, esperar: seguir }));
  const primera = lanzar(x, corrida(x, { sinPlan: true }));
  while (!anotados(x).length) await new Promise((r) => setTimeout(r, 20));
  assert.equal(await lanzar(x, corrida(x, { sinPlan: true, ts: "20261229-100000-2", puesto: "2" })), 76, x.err());
  assert.match(x.err(), /US\$ 1\.00 reservados.*no lanzo/);
  assert.equal(anotados(x).length, 1, "la segunda no llegó a correr");
  writeFileSync(seguir, "");
  assert.equal(await primera, 0, x.err());
  assert.equal(anotados(x)[0]!.args[anotados(x)[0]!.args.indexOf("--max-budget-usd") + 1], "1");
});

test("cuando-no-alcance: con lugar en el plan va con el plan; si no le entra, con créditos", async () => {
  const x = caso({ modelos: { creditosClaude: "cuando-no-alcance" } });
  assert.equal(await lanzar(x, corrida(x)), 0, x.err());
  assert.equal(anotados(x)[0]!.helper, null);
  assert.match(hilo(x), /^pago=plan$/m);
  assert.equal(await lanzar(x, corrida(x, { sinPlan: true, ts: "20261229-100000-2" })), 0, x.err());
  assert.equal(anotados(x)[1]!.helper, true);
  assert.match(hilo(x, "20261229-100000-2"), /^pago=creditos$/m);
});

test("error de saldo: corta, no reintenta ni se relanza, y no marca el límite del plan", async () => {
  const salida = { type: "result", is_error: true, result: "Credit balance too low · Add funds: https://platform.claude.com/spending/billing (429 rate limit)", total_cost_usd: 0 };
  const x = caso({ modelos: { creditosClaude: "siempre" }, control: { rc: 1, salida } });
  let relanzos = 0;
  assert.equal(await lanzar(x, corrida(x), { relanzarPorCupo: async () => (relanzos++, true) }), 1);
  assert.equal(relanzos, 0);
  assert.equal(anotados(x).length, 1);
  assert.ok(!existsSync(path.join(x.pa.state, "limite.hasta")));
  assert.equal(leerLibro(x.pa.state)!.corte?.motivo, "saldo");
  assert.match(JSON.stringify(await reservar(x.pa, "x", "")), /no queda saldo/);
  assert.match(textoCreditos(x.pa), /Ahora no se usan: la API dijo que no queda saldo/);
  // al cambiar claves.env se vuelve a probar
  const luego = new Date(statSync(x.claves).mtimeMs + 5000);
  utimesSync(x.claves, luego, luego);
  assert.ok(!("no" in (await reservar(x.pa, "y", ""))));
});

test("no se paga con créditos si un settings manda la llamada a otro lado, ni si no se entiende el libro", async () => {
  const x = caso({ modelos: { creditosClaude: "siempre" } });
  mkdirSync(path.join(x.trabajo, ".claude"));
  writeFileSync(path.join(x.trabajo, ".claude", "settings.json"), JSON.stringify({ env: { ANTHROPIC_BASE_URL: "https://otro.example.com" } }));
  assert.equal(await lanzar(x, corrida(x)), 0, x.err());
  assert.equal(anotados(x)[0]!.helper, null);
  assert.match(x.err(), /ANTHROPIC_BASE_URL.*mandaría el pago a otro lado/);
  writeFileSync(archivoLibro(x.pa.state), "{ roto");
  assert.match(JSON.stringify(await reservar(x.pa, "x", "")), /no se entiende/);
});

test("el ciclo: con día de renovación cuenta desde ese día (prudente); sin él, los últimos 31 días", () => {
  const dia = 86_400_000;
  const d = (s: string) => Date.parse(`${s}T12:00:00Z`);
  const inicio = (s: string) => Date.parse(`${s}T00:00:00Z`);
  assert.equal(desdeCiclo(15, d("2027-01-15")), inicio("2026-12-15"), "el mismo día todavía es el ciclo viejo");
  assert.equal(desdeCiclo(15, d("2027-01-16")), inicio("2027-01-15"));
  assert.equal(desdeCiclo(31, d("2027-03-02")), inicio("2027-02-28"), "mes más corto: el último día");
  assert.equal(desdeCiclo(null, d("2027-01-15")), d("2027-01-15") - 31 * dia);
  // una reserva de un pa muerto cuenta como gastada entera
  const x = caso();
  const muerto = spawnSync(process.execPath, ["-e", ""]).pid!;
  ponerLibro(x, { cargos: [], reservas: { r: { usd: 7, t: Date.now(), pid: muerto, id: "r" } } });
  assert.equal(cuentaDe(x.pa, leerLibro(x.pa.state)!).gastado, 7);
});

test("los errores que cortan y los que no", () => {
  assert.equal(errorDeCreditos("Your credit balance is too low to access the Anthropic API."), "saldo");
  assert.equal(errorDeCreditos("You have reached your specified API usage limits."), "saldo");
  assert.equal(errorDeCreditos("API Error: 401 authentication_error"), "clave");
  assert.equal(errorDeCreditos("Your apiKeyHelper script is failing"), "clave");
  assert.equal(errorDeCreditos("API Error: 529 Overloaded"), null);
});

test("guardar los ajustes de modelos desde la app no borra creditosClaude del archivo", () => {
  const antes = { version: 1, creditosClaude: "siempre", creditosClaudeDia: 12 };
  const r = unir(antes, validarConfig({}));
  assert.equal(r.creditosClaude, "siempre");
  assert.equal(r.creditosClaudeDia, 12);
});

// --- la política: antes de frenar o encolar porque al plan no le entra ------------------------------------------------------------

/** `pa demo …` de verdad hasta el lanzamiento, con la ventana de 5 h de Claude llena. */
async function pedir(x: Caso, argv: string[], elegir?: object, real = false): Promise<{ rc: number; e: string; l: Llamada | null; env: Env }> {
  const proyecto = path.join(x.base, "demo");
  mkdirSync(path.join(x.pa.home, ".config", "proyectos"), { recursive: true });
  mkdirSync(proyecto, { recursive: true });
  spawnSync("git", ["-C", proyecto, "init", "-q", "-b", "main"]);
  const reg = path.join(x.pa.home, ".config", "proyectos", "registry.json");
  writeFileSync(reg, JSON.stringify({ projects: [{ name: "demo", path: proyecto }] }));
  const env: Env = { ...x.pa.env, XDG_CONFIG_HOME: path.join(x.pa.home, ".config"), PA_STATE: x.pa.state, PROYECTOS_REGISTRY: reg, PA_TIPO: "codigo-acotado" };
  const rep: Reparto = {
    ruta: "/falso/reparto", ejecutable: () => Boolean(elegir), enfriado: async () => null, cuentaPara: async () => "", plan: () => 0, tabla: async () => "",
    elegir: async () => ({ rc: elegir ? 0 : 1, salida: elegir ? JSON.stringify(elegir) : "" }),
  };
  let e = "";
  let l: Llamada | null = null;
  // con `real`, sigue hasta el worker (el claude falso) en vez de parar después de la política
  const deps: Deps = real
    ? { ...depsReales, reparto: () => rep, claudeConSesion: () => true }
    : { reparto: () => rep, proyecto: { lanzar: (y: Llamada) => ((l = y), 0) }, claudeConSesion: () => true };
  const rc = await main(["demo", "--sin-jefe", ...argv, "Listo cuando: x. Cómo verificar: y"], env, { out: () => {}, err: (t) => void (e += t) }, deps);
  return { rc, e, l, env };
}
/** La lectura de uso que guarda Trama, al 100 %. */
const llena = (x: Caso) => {
  const s = Math.floor(Date.now() / 1000);
  writeFileSync(path.join(x.pa.state, "uso.json"), JSON.stringify({ version: 1, five_hour: { pct: 100, resets_at: s + 3600, ts: s } }));
};

test("con la 5 h llena: apagado frena como siempre; prendido y con clave, sigue y va marcada para créditos", { skip: process.platform === "win32" }, async () => {
  const apagado = caso();
  llena(apagado);
  const a = await pedir(apagado, ["-m", "claude-haiku-5-5"]);
  assert.equal(a.rc, 76, a.e);
  assert.doesNotMatch(a.e, /créditos/);

  for (const modo of ["cuando-no-alcance", "siempre"]) {
    const x = caso({ modelos: { creditosClaude: modo } });
    llena(x);
    const r = await pedir(x, ["-m", "claude-haiku-5-5"]);
    assert.equal(r.rc, 0, r.e);
    assert.equal(r.l?.sinPlan, true);
    assert.match(r.e, /se paga con los créditos de API/);
  }

  const sinClave = caso({ modelos: { creditosClaude: "siempre" }, clave: null });
  llena(sinClave);
  assert.equal((await pedir(sinClave, ["-m", "claude-haiku-5-5"])).rc, 76);
});

test("reparto dice todo lleno: con créditos no hace cola ni frena por sin_cupo", { skip: process.platform === "win32" }, async () => {
  const x = caso({ modelos: { creditosClaude: "cuando-no-alcance", sin_cupo: "fallar" } });
  const elegir = { modelo: "claude-haiku-5-5", effort: "medium", motivo: "todo lleno", todo_lleno: true };
  const r = await pedir(x, ["--tipo", "codigo-acotado"], elegir);
  assert.equal(r.rc, 0, r.e);
  assert.equal(r.l?.sinPlan, true);
  const apagado = caso({ modelos: { sin_cupo: "fallar" } });
  assert.equal((await pedir(apagado, ["--tipo", "codigo-acotado"], elegir)).rc, 96);
});

test("con el límite de sesión guardado: apagado sale 76 como siempre; con créditos corre, paga con ellos y el límite queda", { skip: process.platform === "win32" }, async () => {
  for (const modo of ["nunca", "cuando-no-alcance"]) {
    const x = caso({ modelos: { creditosClaude: modo } });
    const limite = path.join(x.pa.state, "limite.hasta");
    writeFileSync(limite, String(Math.floor(Date.now() / 1000) + 3600));
    writeFileSync(path.join(x.trabajo, "real.mjs"), `if (process.argv.includes("--version")) process.exit(0);\n` + FALSO.replace('"control.json"', JSON.stringify(path.join(x.trabajo, "control.json"))).replace('"registro.jsonl"', JSON.stringify(path.join(x.trabajo, "registro.jsonl"))));
    const bin = path.join(x.base, "bin");
    mkdirSync(bin);
    writeFileSync(path.join(bin, "claude"), `#!/bin/sh\nexec "${process.execPath}" "${path.join(x.trabajo, "real.mjs")}" "$@"\n`, { mode: 0o755 });
    x.pa.env.PATH = `${bin}${path.delimiter}${x.pa.env.PATH}`;
    const r = await pedir(x, ["--aca", "-m", "claude-haiku-5-5"], undefined, true);
    if (modo === "nunca") {
      assert.equal(r.rc, 76, r.e);
      assert.equal(anotados(x).length, 0);
    } else {
      assert.equal(r.rc, 0, r.e);
      assert.equal(anotados(x)[0]!.helper, true, r.e);
      assert.ok(!r.e.includes(CLAVE));
    }
    assert.ok(existsSync(limite), "el límite del plan sigue anotado");
  }
});

// --- lo que encontró la revisión del motor ----------------------------------------------------------------------------------------

test("si el libro se pierde después de haberse escrito, no se gasta (ni se olvida el corte)", async () => {
  const x = caso({ modelos: { creditosClaude: "siempre" } });
  const r = await reservar(x.pa, "a", "");
  assert.ok(!("no" in r));
  await liquidar(x.pa, r, 3, "clave");
  assert.ok(existsSync(marcaLibro(x.pa.state)));
  rmSync(archivoLibro(x.pa.state));
  assert.equal(leerLibro(x.pa.state), null);
  assert.match(JSON.stringify(await reservar(x.pa, "b", "")), /falta o no se entiende/);
  assert.match(textoCreditos(x.pa), /no se usan/);
  assert.equal(datosCreditos(x.pa)!.libre, 0, "sin libro no hay nada libre, no está todo libre");
  assert.ok(!existsSync(archivoLibro(x.pa.state)), "no se rehízo un libro en blanco");
});

test("un pedido que redondea a menos de US$ 0,01 no se paga con créditos: nunca sale --max-budget-usd 0", async () => {
  const x = caso({ modelos: { creditosClaude: "siempre" } });
  for (const pedido of ["0.001", "0.0099", "1e-9"]) assert.match(JSON.stringify(await reservar(x.pa, "a", pedido)), /menor que US\$ 0,01/, pedido);
  const justo = await reservar(x.pa, "a", "0.01");
  assert.ok(!("no" in justo) && justo.usd === 0.01);
  await liquidar(x.pa, justo as Exclude<typeof justo, { no: string }>, 0);
  assert.equal(await lanzar(x, corrida(x, { maxBudget: "0.001" })), 0, x.err());
  const [a] = anotados(x);
  assert.equal(a!.helper, null, "fue con el plan");
  assert.equal(a!.args[a!.args.indexOf("--max-budget-usd") + 1], "0.001");
  assert.deepEqual(leerLibro(x.pa.state)!.reservas, {});
});

test("un día de renovación imposible o posterior al real no hace que se deje de contar gasto", () => {
  const dia = 86_400_000;
  // se renuevan de verdad el 5 y alguien puso 20: el 21, lo gastado el 10 sigue siendo de este ciclo
  const ahora = Date.parse("2027-01-21T12:00:00Z");
  for (const creditosClaudeDia of [20, 21, 1, 31, 0, 32, -3, 2.5, "20", null]) {
    const x = caso({ modelos: { creditosClaude: "siempre", creditosClaudeDia } });
    const libro: Libro = { cargos: [{ usd: 40, t: ahora - 11 * dia, id: "a" }, { usd: 5, t: ahora - 31 * dia, id: "b" }, { usd: 9, t: ahora - 40 * dia, id: "viejo" }], reservas: {} };
    assert.equal(cuentaDe(x.pa, libro, ahora).gastado, 45, String(creditosClaudeDia));
  }
});

test("lo que muestra la pantalla: agotado con la fecha desde la que se vuelven a usar, clave rota y sin anotación; nunca la clave", async () => {
  const dia = 86_400_000;
  const ahora = Date.parse("2027-01-10T12:00:00Z");
  const x = caso({ modelos: { creditosClaude: "siempre", creditosClaudeDia: 14 } });
  const ver = () => estadoCreditos(x.pa, false, ahora);
  assert.deepEqual([ver().conectado, ver().gastado, ver().quedan, ver().problema], [true, 0, 95, null]);
  assert.equal(new Date(ver().renueva! * 1000).toISOString().slice(0, 10), "2027-01-14");
  ponerLibro(x, { cargos: [{ usd: 95, t: ahora - 5 * dia, id: "a" }], reservas: {} });
  assert.equal(ver().problema, "agotado");
  assert.equal(ver().vuelve, Math.floor((ahora - 5 * dia + 31 * dia) / 1000), "cuando ese gasto sale de los 31 días");
  ponerLibro(x, { cargos: [], reservas: {}, corte: { motivo: "saldo", t: ahora - dia, marca: statSync(x.claves).mtimeMs } });
  assert.equal(ver().problema, "agotado");
  assert.equal(new Date(ver().vuelve! * 1000).toISOString().slice(0, 10), "2027-01-15", "el día después de la renovación");
  ponerLibro(x, { cargos: [], reservas: {}, corte: { motivo: "clave", t: ahora, marca: statSync(x.claves).mtimeMs } });
  assert.equal(ver().problema, "clave");
  writeFileSync(archivoLibro(x.pa.state), "{ roto");
  assert.deepEqual([ver().problema, ver().gastado, ver().quedan], ["sin-cuenta", null, null]);
  assert.ok(!JSON.stringify(ver()).includes(CLAVE));
  assert.equal(estadoCreditos(caso({ clave: null }).pa, true, ahora).conectado, false);
  assert.equal(proximaRenovacion(31, Date.parse("2027-02-10T00:00:00Z")), Date.parse("2027-02-28T12:00:00Z"));
});
