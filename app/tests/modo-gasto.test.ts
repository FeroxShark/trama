// El modo de gasto (ahorrar, normal, gastar) y hasta cuándo vale (electron/cli/modo-gasto.ts): qué elige `reparto` en cada uno, cuántos
// workers entran, y que al vencer (por fecha, por el reinicio del cupo o por un reinicio adelantado) todo vuelve solo a normal.
import { after, test as testPuro } from "node:test";
import { testPosix as test } from "./plataforma.ts";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { entornoPa } from "./entorno-pa.ts";
import { modoDePlan, planGrabar, planLeer, ponerModo, proximoReinicio, reinicioAdelantado, textoModo, topeConModo, venceModo, type Plan } from "../electron/cli/modo-gasto.ts";
import { topeGlobalConModo, topesConModo } from "../electron/cli/pa/modelos.ts";
import { Admision, grupoDeTope } from "../electron/cli/pa/puestos.ts";
import { avisoModo, modoDePa } from "../electron/cli/pa/aviso-modo.ts";
import type { Pa } from "../electron/cli/pa/entorno.ts";
import type { Proyecto } from "../electron/cli/pa/worktrees.ts";

const BIN = path.join(import.meta.dirname, "..", "..", "motor", "bin");
const tmp = mkdtempSync(path.join(os.tmpdir(), "modo-gasto-"));
after(() => rmSync(tmp, { recursive: true, force: true }));

const AHORA = "2026-10-26T12:00:00Z"; // lunes
const REINICIO = "2026-10-30T12:00:00Z";
let n = 0;
const arch = (j: object | string) => {
  const f = path.join(tmp, `a${n++}.json`);
  writeFileSync(f, typeof j === "string" ? j : JSON.stringify(j));
  return f;
};
const cupos = (usado = 0.5, vuelve = REINICIO, usado5 = 0.1) => {
  const ventanas = [{ id: "5h", usado: usado5, vuelve: "2026-10-26T17:00:00Z" }, { id: "7d", usado, vuelve }];
  return { version: 1, leido: AHORA, suscripciones: [
    { id: "claude", nombre: "Claude", proveedor: "claude", cuenta: "claude", ventanas },
    { id: "google", nombre: "Google AI Pro", grupos: [{ id: "gemini", nombre: "Gemini", ventanas: [{ id: "5h", usado: 0.1, vuelve: "2026-10-26T15:00:00Z" }, { id: "7d", usado: 0.5, vuelve: REINICIO }] }] },
  ] };
};

/** La calidad por effort, fija acá: la prueba no depende de los datos que traiga el repo. */
const CURVAS = {
  calidad_unidades: "aa",
  calidad_effort: {
    haiku: { low: 18, medium: 22, high: 26, xhigh: 31 },
    sonnet: { low: 46, medium: 49, high: 54, xhigh: 57 },
    opus: { low: 56, medium: 59, high: 61, xhigh: 62 },
    neon: { low: 39, medium: 51, high: 57, xhigh: 59 },
  },
};
/** Un `reparto` de verdad con todo fijo: cupos, hora, modelos y mediciones. */
function banco(modelos: object = {}) {
  const estado = path.join(tmp, `estado${n++}`);
  const mod = arch({ version: 1, ...CURVAS, ...modelos });
  const vacio = arch("");
  const correr = (args: string[], o: { ahora?: string; cupos?: object } = {}) =>
    spawnSync(path.join(BIN, "reparto"), args, {
      encoding: "utf8",
      env: {
        ...process.env, TZ: "UTC", TRAMA_REPARTO: "ts", REPARTO_CUPOS_FIJOS: arch(o.cupos ?? cupos()), REPARTO_AHORA: o.ahora ?? AHORA, REPARTO_AGY: "1", REPARTO_CODEX: "0", REPARTO_CLAUDE: "1",
        REPARTO_DSH_FIJO: '{"ollama":[],"opencode":false,"deepseek":false}', REPARTO_OPENCODE_FIJO: "[]", REPARTO_STATE: path.join(estado, "reparto"), PA_STATE: estado,
        REPARTO_CARGA_FIJA: "{}", REPARTO_ASIGNACION_S: "0", REPARTO_MEDICION: vacio, TRAMA_MODELOS: mod,
      },
    });
  const plan = (...args: string[]) => {
    const r = correr(["--plan", ...args]);
    assert.equal(r.status, 0, r.stderr);
    return r.stdout;
  };
  const tipo = (t: string, o: { ahora?: string; cupos?: object } = {}) => {
    const r = correr(["--tipo", t, "--json"], o);
    assert.equal(r.status, 0, r.stderr + r.stdout);
    return JSON.parse(r.stdout) as { modelo: string; effort: string | null; motivo: string; perfil: string; modo?: { id: string; hasta: string }; candidatos: { modelo: string; effort: string | null; calidad: number; descartado_por: string | null }[] };
  };
  return { estado, archivo: path.join(estado, "reparto", "plan.json"), correr, plan, tipo };
}
const effortDe = (m: string, e: string | null) => e ?? /-(low|medium|high|xhigh)$/.exec(m)?.[1] ?? "";
/** Sólo Claude, para comparar el effort del mismo modelo. */
const SOLO_CLAUDE = { excluir: ["agy:*", "gemini-*", "opus", "fable", "haiku"] };

test("ahorro: el modelo y el effort mínimos que alcanzan, sin tocar modelos.json", () => {
  const b = banco({ perfil: "rendimiento" });
  const antes = b.tipo("codigo-acotado");
  assert.equal(antes.modo, undefined);
  assert.equal(antes.perfil, "rendimiento");
  assert.match(b.plan("ahorrar", "2026-10-28"), /Modo ahorro hasta el 28\/10\./);
  const r = b.tipo("codigo-acotado");
  assert.equal(r.perfil, "ahorro");
  assert.deepEqual(r.modo && { id: r.modo.id, hasta: r.modo.hasta }, { id: "ahorrar", hasta: "2026-10-29T00:00:00Z" });
  const c = banco(SOLO_CLAUDE);
  assert.equal(c.tipo("codigo-acotado").effort, "medium");
  c.plan("ahorrar");
  const s = c.tipo("codigo-acotado");
  assert.deepEqual([s.modelo, s.effort], ["claude-sonnet-5-6", "low"], s.motivo);
  assert.match(s.motivo, /Modo ahorro: con effort low ya alcanza para codigo-acotado/);
  // donde el piso pide Sonnet a high, no baja: «mínimo que alcanza», no «mínimo»
  assert.equal(c.tipo("codigo-multi").effort, "high");
});

test("gastar: uno de los mejores en lo que importa y con más effort", () => {
  const b = banco();
  b.plan("gastar", "reinicio");
  for (const t of ["codigo-acotado", "codigo-multi", "debug", "final"]) {
    const r = b.tipo(t);
    assert.equal(r.perfil, "rendimiento");
    const vivos = r.candidatos.filter((c) => !c.descartado_por);
    const mejor = Math.max(...vivos.map((c) => c.calidad));
    assert.ok(vivos.find((c) => c.modelo === r.modelo)!.calidad >= mejor - 3, `${t}: ${r.modelo}`);
    assert.equal(effortDe(r.modelo, r.effort), "xhigh", `${t}: ${r.motivo}`);
  }
});

test("gastar guarda 10 % de la ventana de 5 h para el chat, salvo que modelos.json diga otra cosa", () => {
  const justo = cupos(0.5, REINICIO, 0.92);
  const freno = (m: object) => {
    const b = banco({ ...SOLO_CLAUDE, ...m });
    b.plan("gastar");
    return b.tipo("lectura", { cupos: justo }).candidatos.find((c) => c.modelo === "claude-sonnet-5-6")!.descartado_por;
  };
  assert.match(freno({}) ?? "", /reserva del líder.*reserva_lider_5h/);
  assert.doesNotMatch(freno({ reserva_lider_5h: 0 }) ?? "", /reserva del líder/);
});

test("un effort prohibido en modelos.json no vuelve por el modo", () => {
  const b = banco({ ...SOLO_CLAUDE, efforts_permitidos: { sonnet: ["high"] } });
  for (const m of ["ahorrar", "gastar"]) {
    b.plan(m);
    assert.equal(b.tipo("codigo-acotado").effort, "high", m);
  }
});

test("al vencer vuelve a normal y elige lo mismo que antes; los días ausentes quedan", () => {
  const b = banco();
  b.plan("ausente", "2026-10-29");
  const normal = b.tipo("codigo-acotado", { ahora: "2026-10-29T00:00:01Z" });
  b.plan("ahorrar", "2026-10-28");
  assert.equal(b.tipo("codigo-acotado", { ahora: "2026-10-28T23:59:00Z" }).modo?.id, "ahorrar");
  const luego = b.tipo("codigo-acotado", { ahora: "2026-10-29T00:00:01Z" });
  assert.equal(luego.modo, undefined);
  assert.deepEqual([luego.modelo, luego.effort, luego.perfil], [normal.modelo, normal.effort, normal.perfil]);
  assert.match(b.plan("normal"), /^Modo normal\.\n[^]*Días ausentes: 2026-10-29\n/);
});

test("hasta el reinicio: vence a esa hora, o antes si el cupo se reinició a mano", () => {
  const b = banco();
  assert.match(b.plan("gastar", "reinicio"), /hasta que se reinicie el cupo \(el 30\/10 a las 12:00\)/);
  assert.equal(b.tipo("debug", { ahora: "2026-10-30T11:59:00Z" }).modo?.id, "gastar");
  assert.equal(b.tipo("debug", { ahora: "2026-10-30T12:00:01Z" }).modo, undefined);
  // un reinicio usado a mano el martes: lo usado cae a cero antes de la hora anotada, y queda grabado
  assert.equal(b.tipo("debug", { ahora: "2026-10-27T12:00:00Z", cupos: cupos(0.01) }).modo, undefined);
  assert.equal(existsSync(b.archivo), false);
  const sin = b.correr(["--plan", "ahorrar", "reinicio"], { cupos: { version: 1, suscripciones: [] } });
  assert.equal(sin.status, 2);
  assert.match(sin.stderr, /no sé cuándo se reinicia/);
  for (const mal of [["2020-01-01"], ["2026-10-27..2026-10-29"], ["nunca"]]) assert.equal(b.correr(["--plan", "gastar", ...mal]).status, 2, mal[0]);
});

testPuro("el archivo: sólo por hoy se guarda como siempre; un `hasta` roto no deja el modo puesto", () => {
  const ruta = path.join(tmp, "puro", "plan.json");
  const now = new Date(2026, 9, 26, 12);
  const base: Plan = { ausente: [], hoy: null, actualizado: null };
  planGrabar(ponerModo(base, "gastar"), now, ruta);
  assert.deepEqual(JSON.parse(readFileSync(ruta, "utf8")).hoy, { fecha: "2026-10-26", modo: "gastar" });
  assert.equal(modoDePlan(planLeer(new Date(2026, 9, 27, 0, 0, 1), ruta)), "normal");
  const hasta = new Date(2026, 9, 29);
  planGrabar(ponerModo(base, "ahorrar", hasta), now, ruta);
  const leido = planLeer(new Date(2026, 9, 28, 23), ruta);
  assert.equal(venceModo(leido, now)!.getTime(), hasta.getTime());
  assert.equal(textoModo(leido, now), "ahorro hasta el 28/10");
  writeFileSync(ruta, JSON.stringify({ hoy: { fecha: "2026-10-26", modo: "gastar", hasta: "cualquiera" } }));
  assert.equal(modoDePlan(planLeer(now, ruta)), "normal");
});

testPuro("el reinicio que manda es el de Claude; sin Claude, el primero que vuelve", () => {
  const now = new Date(AHORA);
  assert.equal(proximoReinicio(cupos(), now)!.id, "claude");
  const sinClaude = { suscripciones: cupos().suscripciones.slice(1) };
  assert.deepEqual([proximoReinicio(sinClaude, now)!.id, proximoReinicio(sinClaude, now)!.vuelve], ["google", REINICIO]);
  assert.equal(proximoReinicio(null, now), null);
  const plan = ponerModo({ ausente: [], hoy: null, actualizado: null }, "gastar", new Date(REINICIO), { id: "claude", vuelve: REINICIO, usado: 0.5 });
  assert.equal(reinicioAdelantado(plan, cupos(0.55)), false);
  assert.equal(reinicioAdelantado(plan, cupos(0.45)), false, "una lectura apenas más baja no es un reinicio");
  assert.equal(reinicioAdelantado(plan, cupos(0.5, "2026-11-03T12:00:00Z")), true);
  assert.equal(reinicioAdelantado(plan, { suscripciones: [] }), false);
});

// ------------------------------------------------------------------------------------------- cuántos entran

function maquina(env: Record<string, string> = {}, meminfoMb = 64_000) {
  const raiz = mkdtempSync(path.join(tmp, "maq-"));
  const state = path.join(raiz, "estado");
  const lockdir = path.join(state, "lock");
  mkdirSync(path.join(state, "demo"), { recursive: true });
  mkdirSync(lockdir, { recursive: true });
  const mem = path.join(raiz, "meminfo");
  writeFileSync(mem, `MemAvailable: ${meminfoMb * 1024} kB\n`);
  const pa = {
    env: { ...entornoPa({ PA_STATE: state, PA_MEMINFO: mem, ...env }), REPARTO_STATE: "", REPARTO_AHORA: AHORA }, io: { out: () => {}, err: () => {} }, plat: process.platform === "win32" ? "win32" : "linux", home: raiz, state, lockdir,
    bin: "", hooks: "", motor: null, plan: "max", autocompact: null, puestos: 20, tope: 10, ramWorkerMb: 2048, ramReservaMb: 6144, ramRecienMin: 3,
  } as unknown as Pa;
  const poner = (modo: "ahorrar" | "gastar" | "normal") => planGrabar(ponerModo({ ausente: [], hoy: null, actualizado: null }, modo, new Date(REINICIO)), new Date(AHORA), path.join(state, "reparto", "plan.json"));
  /** Cuántos workers del mismo cupo entran antes del primero que se frena, y con qué motivo. */
  const entran = async (defecto: number) => {
    const adms: Admision[] = [];
    let motivo = "";
    for (let i = 0; i < 25; i++) {
      const x = { pa, proyecto: "demo", ruta: raiz, slug: "demo", dir: path.join(state, "demo"), ts: `t${i}`, motor: "claude" } as unknown as Proyecto;
      const a = new Admision(x, {
        cupo: { topes: { defecto, porGrupo: {} }, modo: () => modoDePa(pa), grupoDe: (m, c) => grupoDeTope(m, c, () => "claude-oficial"), actual: () => ({ modelo: "claude-sonnet-5-6", cuenta: "" }) },
      });
      if (!(await a.tomarLugar())) {
        motivo = a.motivoTope;
        break;
      }
      await a.soltarTope();
      adms.push(a);
    }
    for (const a of adms) await a.soltarTodo();
    return { n: adms.length, motivo };
  };
  return { pa, poner, entran };
}

test("cuántos entran a la vez: la mitad en ahorro, el doble en gastar, y el modo se relee en cada intento", async () => {
  const m = maquina();
  assert.equal((await m.entran(4)).n, 4);
  m.poner("ahorrar");
  const a = await m.entran(4);
  assert.deepEqual(a, { n: 2, motivo: "cupo: 2 workers vivos en claude-oficial (tope 2 por el modo ahorro)" });
  m.poner("gastar");
  assert.equal((await m.entran(4)).n, 8);
  m.pa.env.REPARTO_AHORA = "2026-10-30T12:00:01Z"; // venció
  assert.equal((await m.entran(4)).n, 4);
});

test("gastar no pasa el tope de la PC ni el de RAM", async () => {
  const m = maquina();
  m.poner("gastar");
  assert.deepEqual(await m.entran(8), { n: 10, motivo: "tope global: 10 workers vivos" });
  const poca = maquina({}, 9_000);
  poca.poner("gastar");
  const r = await poca.entran(8);
  assert.equal(r.n, 1, "con RAM para uno, uno");
  assert.match(r.motivo, /^RAM:/);
  assert.deepEqual([topeGlobalConModo(10, "ahorrar"), topeGlobalConModo(10, "gastar")], [5, 10]);
  assert.deepEqual([1, 3, 0].map((t) => topeConModo(t, "ahorrar")), [1, 2, 2]);
  assert.deepEqual([3, 0, 40].map((t) => topeConModo(t, "gastar")), [6, 0, 50]);
  assert.deepEqual(topesConModo({ defecto: 3, porGrupo: { claude: 1 } }, "gastar"), { defecto: 6, porGrupo: { claude: 2 } });
});

// ------------------------------------------------------------------------------------------- lo que dice `pa`

testPuro("pa: una línea con el modo; con -m o --effort avisa que se sale, sin cambiar nada; en normal no dice nada", async () => {
  const m = maquina();
  let pedidos = 0;
  const reparto = { ejecutable: () => true, elegir: async () => (pedidos++, { rc: 0, salida: JSON.stringify({ modelo: "claude-sonnet-5-6", effort: "low" }) }) };
  const x = { tipo: "codigo-acotado", modeloDado: "", effortDado: "", modelo: "claude-sonnet-5-6", effort: "low" };
  assert.equal(await avisoModo(m.pa, reparto, { ...x, modeloDado: "claude-opus-5-6" }), "");
  m.poner("ahorrar");
  const sin = await avisoModo(m.pa, reparto, x);
  assert.match(sin, /^pa: modo de gasto: ahorro hasta /);
  assert.equal(pedidos, 0, "sin nada a mano no se consulta de nuevo a reparto");
  const con = await avisoModo(m.pa, reparto, { ...x, modeloDado: "claude-opus-5-6", effortDado: "high", modelo: "claude-opus-5-6", effort: "high" });
  assert.match(con, /con -m claude-opus-5-6 --effort high te salís de él \(iba claude-sonnet-5-6 effort low\)\. Va lo que pediste\.\n$/);
  assert.equal(con.split("\n").length, 2, "una sola línea");
  assert.equal(await avisoModo(m.pa, reparto, { ...x, modeloDado: "claude-sonnet-5-6", effortDado: "low" }), "", "lo mismo que elige el modo no se sale de nada");
  const pegado = { ejecutable: () => true, elegir: async () => ({ rc: 0, salida: JSON.stringify({ modelo: "gemini-4-neon-high", effort: null }) }) };
  assert.match(await avisoModo(m.pa, pegado, { ...x, modeloDado: "gemini-4-neon-low", modelo: "gemini-4-neon-low", effort: "" }), /te salís de él \(iba gemini-4-neon-high\)/);
});


// ------------------------------------------------------------------------------------------- lo que ve el líder (motor/hooks/cierre-cupo.mjs)

testPuro("el líder lo ve una vez al arrancar, otra tras compactar y cuando cambia; en normal, nada", () => {
  const HOOKS = path.join(import.meta.dirname, "..", "..", "motor", "hooks");
  const state = mkdtempSync(path.join(tmp, "hook-"));
  const ruta = path.join(state, "reparto", "plan.json");
  const correr = (hook: string, evento: string, extra: Record<string, string> = {}) => {
    const r = spawnSync(process.execPath, [path.join(HOOKS, hook)], {
      input: JSON.stringify({ session_id: "s1", hook_event_name: evento }), encoding: "utf8", windowsHide: true,
      env: { PATH: process.env.PATH ?? "", SystemRoot: process.env.SystemRoot ?? "", HOME: state, USERPROFILE: state, PA_STATE: state, HILOS_STATE: state, LANG: "es_AR.UTF-8", ...extra },
    });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout ? (JSON.parse(r.stdout).hookSpecificOutput.additionalContext as string) : "";
  };
  const prompt = (extra = {}) => correr("cierre-cupo.mjs", "UserPromptSubmit", extra);
  const poner = (modo: "ahorrar" | "gastar" | "normal", dias = 3) => {
    const now = new Date();
    planGrabar(ponerModo({ ausente: [], hoy: null, actualizado: null }, modo, new Date(now.getTime() + dias * 86400_000)), now, ruta);
  };
  assert.equal(prompt(), "");
  assert.equal(existsSync(path.join(state, "cierre-cupo")), false, "en normal no escribe nada");
  poner("ahorrar");
  assert.equal(prompt({ PA_WORKER: "1" }), "", "a un worker no se le dice: su modelo ya salió así");
  const linea = prompt();
  assert.match(linea, /^\[Trama\] Modo de gasto: AHORRO, hasta el \d\d\/\d\d/);
  assert.ok(!linea.includes("\n") && linea.length < 260, `${linea.length} caracteres`);
  assert.equal(correr("cierre-cupo.mjs", "PostToolUse"), "", "una sola vez");
  correr("hook-compactando.mjs", "PreCompact");
  assert.equal(correr("cierre-cupo.mjs", "PostToolUse"), "");
  correr("hook-compactando.mjs", "PostCompact");
  assert.equal(correr("cierre-cupo.mjs", "PostToolUse"), linea);
  poner("gastar");
  assert.match(prompt(), /GASTAR/);
  poner("gastar", -1); // venció
  assert.equal(prompt(), "[Trama] Modo de gasto: volvió a normal.");
  assert.equal(prompt(), "");
});
