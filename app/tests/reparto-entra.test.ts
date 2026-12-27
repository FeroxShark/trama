// ¿Entra la tarea en lo que queda? (cli/gasto-cupo.ts y reparto.ts, 2026-12-17). Casos reales:
// - 12/12: una tarea larga fue a Codex con 8 % libre en la ventana de 5 h y se cortó a los 535 s.
// - 13/11: tres workers juntos fueron a agy con la semanal en 0 % libre.
// Y las tandas: cada corrida viva o recién asignada reserva su estimado, una sola vez.
import { after } from "node:test";
import { testPosix as test } from "./plataforma.ts";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { cmdEstado } from "../electron/cli/pa/async.ts";
import { main, type DeProyecto } from "../electron/cli/pa/cli.ts";
import { esperarReinicio } from "../electron/cli/pa/cupo.ts";
import type { Pa } from "../electron/cli/pa/entorno.ts";
import { llamadaDe, type Llamada } from "../electron/cli/pa/politica.ts";
import { Admision, type Proyecto } from "../electron/cli/pa/puestos.ts";
import { repartoProceso } from "../electron/cli/pa/programas.ts";
import { estimar, PISO_CORTO, PISO_LARGO, reservado, sinAnotadas, sumarLecturas, type MuestraCupo } from "../electron/cli/gasto-cupo.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const REPARTO = path.join(import.meta.dirname, "..", "electron", "cli", "reparto.ts");
const tmp = carpetaTemporal("reparto-entra-");
after(() => rmSync(tmp, { recursive: true, force: true }));
let n = 0;
const AHORA = "2026-12-12T12:00:00Z";
const en = (h: number) => new Date(Date.parse(AHORA) + h * 3600_000).toISOString().replace(".000", "");
const vents = (u5: number, u7: number, h5 = 4) => [{ id: "5h", usado: u5, vuelve: en(h5) }, { id: "7d", usado: u7, vuelve: en(80) }];
const codex = (u5: number, u7: number, h5 = 4) => ({ id: "openai", nombre: "ChatGPT", grupos: [{ id: "codex", nombre: "Codex", ventanas: vents(u5, u7, h5) }] });
const google = (u5: number, u7: number) => ({ id: "google", nombre: "Google AI Pro", grupos: ["gemini", "claude-gpt", "gemini-4-argon"].map((id) => ({ id, nombre: id, ventanas: vents(u5, u7) })) });
const claude = (u5: number, u7: number) => ({ id: "claude", nombre: "Claude", proveedor: "claude", cuenta: "claude", ventanas: vents(u5, u7) });

function mundo(subs: object[], extra: Record<string, string> = {}) {
  const raiz = path.join(tmp, `m${n++}`);
  mkdirSync(path.join(raiz, "estado"), { recursive: true });
  writeFileSync(path.join(raiz, "cupos.json"), JSON.stringify({ version: 1, leido: AHORA, suscripciones: subs }));
  writeFileSync(path.join(raiz, "modelos.json"), JSON.stringify({ version: 1, agy_min_libre_5h: 0 }));
  const base = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(PA_|REPARTO_|TRAMA_|CODEX_)/.test(k) && k !== "STATE"));
  const env = {
    ...base, HOME: raiz, TZ: "UTC", REPARTO_CUPOS_FIJOS: path.join(raiz, "cupos.json"), REPARTO_AHORA: AHORA, REPARTO_STATE: path.join(raiz, "estado"), PA_STATE: path.join(raiz, "pa"),
    REPARTO_AGY: "1", REPARTO_CLAUDE: "1", REPARTO_DSH: "0", REPARTO_OPENCODE: "0", REPARTO_AA: "0", REPARTO_AA_FOTO: "0", REPARTO_AA_SUPLEMENTO: "0",
    TRAMA_MODELOS: path.join(raiz, "modelos.json"), REPARTO_MEDICION: path.join(raiz, "no-hay.tsv"), ...extra,
  };
  const correr = (...args: string[]) => spawnSync(process.execPath, [REPARTO, ...args], { encoding: "utf8", env });
  const elegir = (tipo: string) => JSON.parse(correr("--tipo", tipo, "--json").stdout) as Sal;
  return { raiz, env, correr, elegir };
}
type Cand = { modelo: string; grupo: string; descartado_por: string | null; espera?: { texto: string } };
type Sal = { modelo: string; motivo: string; todo_lleno: boolean; candidatos: Cand[]; espera?: { texto: string } };
const delGrupo = (s: Sal, g: string) => s.candidatos.filter((c) => c.grupo === g && !/^calidad|sólo a pedido|Opus no arranca/.test(c.descartado_por ?? ""));

test("12/12: una tarea larga no va a Codex con 8 % libre en la ventana de 5 h; una corta sí entra", () => {
  const m = mundo([codex(0.92, 0.3), claude(0.1, 0.3)]);
  const r = m.elegir("codigo-multi");
  assert.doesNotMatch(r.modelo, /^codex:/);
  const cs = delGrupo(r, "codex");
  assert.ok(cs.length && cs.every((c) => /^no entra: a Codex le queda 8 % de la ventana de 5 h y codigo-multi gasta ~15 % \(piso fijo/.test(c.descartado_por ?? "")), JSON.stringify(cs));
  assert.match(r.motivo, /Codex: no entra codigo-multi en la ventana de 5 h/);
  assert.ok(delGrupo(m.elegir("codigo-acotado"), "codex").some((c) => c.descartado_por === null), "corta: piso de 5 %");
  assert.match(m.correr("--tipo", "codigo-multi", "--explicar").stdout, /no entra: a Codex/);
});

test("si la ventana de 5 h vuelve pronto, sigue valiendo la cola: mismo modelo, con espera", () => {
  const r = mundo([codex(0.92, 0.3, 1)], { REPARTO_CLAUDE: "0", REPARTO_AGY: "0" }).elegir("codigo-multi");
  assert.match(r.modelo, /^codex:/);
  assert.match(r.espera?.texto ?? "", /no alcanza para codigo-multi.*vuelve 13:00/);
});

test("sin -m: reparto encola por la reserva de otro worker y sale en la primera vuelta con lugar", async () => {
  const m = mundo([codex(0.8, 0.3, 1)], { REPARTO_CLAUDE: "0", REPARTO_AGY: "0" });
  const dir = path.join(m.raiz, "pa", "demo");
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, "w.hilo"), `modelo=codex:gpt-6.2-sol-high\ncuenta=chatgpt\ntipo=debug\ninicio=${Date.parse(AHORA) / 1000 - 60}\n`);
  const pid = path.join(dir, "w.pid");
  writeFileSync(pid, String(process.pid));
  const rep = path.join(m.raiz, "reparto");
  writeFileSync(rep, `#!/bin/sh\nexec '${process.execPath}' '${REPARTO}' "$@"\n`, { mode: 0o755 });
  const reg = path.join(m.raiz, "registry.json");
  writeFileSync(reg, JSON.stringify({ projects: [{ name: "demo", path: m.raiz }] }));
  const env = { ...m.env, PA_REPARTO: rep, PROYECTOS_REGISTRY: reg };
  let avisos = "";
  const io = { out: () => {}, err: (t: string) => void (avisos += t) };
  const args = ["--tipo", "codigo-multi", "Listo cuando: x. Cómo verificar: y"];
  const pasos: number[] = [];
  let ahora = Date.parse(AHORA);
  const esperar: DeProyecto = async (hijo, pa, p) => {
    assert.equal(hijo.esperaHasta, en(1));
    assert.equal(hijo.esperaTipo, "codigo-multi");
    await esperarReinicio(pa, hijo, new Admision(p), dir, p.ts, {
      ahora: () => ahora,
      dormir: async (ms) => {
        pasos.push(ms);
        ahora += ms;
        if (pasos.length === 2) rmSync(pid);
        assert.ok(pasos.length <= 2, "no debe contar su propia reserva");
      },
    });
    return 0;
  };
  // El padre elige sin -m y le pasa al hijo el modelo y el entorno de la cola, sin lanzar un worker.
  const lanzar: DeProyecto = (padre) => {
    assert.ok(padre.vinoDeReparto);
    return main(["demo", "-m", padre.modelo, ...args], { ...env, PA_ASYNC: "1" }, io, { proyecto: { lanzar: esperar } });
  };
  const rc = await main(["demo", "--async", ...args], env, io, { motores: { chequearCodex: async () => "" }, proyecto: { lanzar } });
  assert.equal(rc, 0, avisos);
  assert.deepEqual(pasos, [60_000, 60_000]);
  assert.match(avisos, /ya hay lugar en el cupo/);
});

test("13/11: con la semanal de agy en 0 % libre no va ninguno de los tres", () => {
  const m = mundo([google(0, 1), claude(0.1, 0.3)], { REPARTO_RESERVAR: "1" });
  for (let i = 0; i < 3; i++) assert.match(m.elegir("codigo-multi").modelo, /^claude-/);
});

test("tanda de 3: cada asignada reserva su estimado y la tercera ya no entra en Codex", () => {
  const m = mundo([codex(0.6, 0.3)], { REPARTO_CLAUDE: "0", REPARTO_AGY: "0", REPARTO_RESERVAR: "1" });
  const tres = [1, 2, 3].map(() => m.elegir("codigo-multi"));
  assert.deepEqual(tres.map((r) => r.todo_lleno), [false, false, true], "40 % libre: entran dos de 15 %");
  assert.match(delGrupo(tres[2]!, "codex")[0]!.descartado_por ?? "", /30 % reservado por 2 workers en curso/);
});

test("tanda lanzada a la vez (tres procesos): tampoco cuentan todos con el mismo cupo", async () => {
  const { spawn } = await import("node:child_process");
  const m = mundo([codex(0.6, 0.3)], { REPARTO_CLAUDE: "0", REPARTO_AGY: "0", REPARTO_RESERVAR: "1" });
  const env = { ...process.env, HOME: m.raiz, REPARTO_CUPOS_FIJOS: path.join(m.raiz, "cupos.json"), REPARTO_AHORA: AHORA, REPARTO_STATE: path.join(m.raiz, "estado"), PA_STATE: path.join(m.raiz, "pa"), REPARTO_AGY: "0", REPARTO_CLAUDE: "0", REPARTO_DSH: "0", REPARTO_OPENCODE: "0", REPARTO_AA: "0", REPARTO_AA_FOTO: "0", TRAMA_MODELOS: path.join(m.raiz, "modelos.json"), REPARTO_MEDICION: path.join(m.raiz, "no"), REPARTO_RESERVAR: "1", REPARTO_CARGA_FIJA: "" };
  const uno = () => new Promise<Sal>((si) => {
    const h = spawn(process.execPath, [REPARTO, "--tipo", "codigo-multi", "--json"], { env, windowsHide: true });
    let s = "";
    h.stdout.on("data", (d) => (s += d));
    h.on("close", () => si(JSON.parse(s) as Sal));
  });
  const rs = await Promise.all([uno(), uno(), uno()]);
  assert.equal(rs.filter((r) => r.todo_lleno).length, 1);
});

test("una corrida viva reserva según su tipo y su arranque; la muerta no", () => {
  const m = mundo([codex(0.75, 0.3)], { REPARTO_CLAUDE: "0", REPARTO_AGY: "0" });
  const dir = path.join(m.raiz, "pa", "demo");
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, "w1.hilo"), `modelo=codex:gpt-6.2-sol-high\ncuenta=chatgpt\ntipo=debug\ninicio=${Date.parse(AHORA) / 1000 - 60}\n`);
  assert.equal(m.elegir("codigo-multi").todo_lleno, false, "sin un pid vivo no hay corrida");
  writeFileSync(path.join(dir, "w1.pid"), String(process.pid));
  const r = m.elegir("codigo-multi");
  assert.equal(r.todo_lleno, true);
  assert.match(delGrupo(r, "codex")[0]!.descartado_por ?? "", /14 % reservado por 1 worker en curso/);
});

test("la tabla dice por qué no entra", () => {
  const m = mundo([codex(0.96, 0.3)]);
  const filas = (JSON.parse(m.correr("--tabla", "--json").stdout) as { modelos: { grupo: string; motivo_cupo?: string }[] }).modelos.filter((f) => f.grupo === "codex");
  assert.ok(filas.length && filas.every((f) => /no entra: a Codex le queda 4 %/.test(f.motivo_cupo ?? "")), JSON.stringify(filas[0]));
  assert.match(m.correr("--tabla").stdout, /no entra: a Codex le queda 4 %/);
});

test("--entra contesta por un modelo pedido a mano", () => {
  const m = mundo([codex(0.92, 0.3)]);
  const r = m.correr("--entra", "codex:gpt-6.2-sol-high", "--tipo", "frontend", "--json");
  const j = JSON.parse(r.stdout) as { entra: boolean; ventana: string; vuelve: string; texto: string };
  assert.equal(r.status, 1);
  assert.deepEqual([j.entra, j.ventana, j.vuelve], [false, "5h", en(4)]);
  assert.equal(m.correr("--entra", "codex:gpt-6.2-sol-high", "--tipo", "mecanico", "--json").status, 0);
});

/** Claude leído de verdad (sin REPARTO_CUPOS_FIJOS): cinco `debug` de 20 min, con una lectura en `uso.json` antes y otra después de cada una.
 *  `lecturas: false`: reparto no corrió entonces, así que nadie las vio. `vuelve5`: el reinicio de la ventana de 5 h en cada lectura. */
function medidoClaude(o: { lecturas?: boolean; cuenta?: string; vuelve5?: (i: number, despues: boolean) => number } = {}) {
  const id = o.cuenta ?? "claude";
  const m = mundo([], { REPARTO_CUPOS_FIJOS: "", REPARTO_AGY: "0", REPARTO_CODEX: "0", REPARTO_RESERVAR: "1" });
  const cuentas = path.join(m.raiz, "cuentas.json");
  writeFileSync(cuentas, JSON.stringify({ version: 1, cuentas: o.cuenta ? [{ id, proveedor: "claude", nombre: "Otra" }] : [], preferidas: { claude: id } }));
  const uso = path.join(m.raiz, "pa", ...(o.cuenta ? ["cuentas", id] : []), "uso.json");
  mkdirSync(path.dirname(uso), { recursive: true });
  // un `claude` instalado de mentira: reparto sólo mira que esté
  mkdirSync(path.join(m.raiz, ".local", "bin"), { recursive: true });
  writeFileSync(path.join(m.raiz, ".local", "bin", "claude"), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
  const s = (iso: string) => Date.parse(iso) / 1000;
  const correr = (t: number, ...args: string[]) => {
    const r = spawnSync(process.execPath, [REPARTO, ...args], { encoding: "utf8", env: { ...m.env, TRAMA_CUENTAS: cuentas, TRAMA_CUENTAS_HOME: m.raiz, REPARTO_AHORA: new Date(t * 1000).toISOString() } });
    assert.equal(r.stderr, "");
    return r.stdout;
  };
  const leer = (t: number, pct: number, vuelve5 = s(en(1.5))) => {
    writeFileSync(uso, JSON.stringify({ version: 1, five_hour: { pct, resets_at: vuelve5, ts: t }, seven_day: { pct: 30, resets_at: s(en(80)), ts: t } }));
    if (o.lecturas !== false) correr(t, "--cupos");
  };
  const filas = ["fecha\tmodelo\tduration_s\ttipo\tcuenta"];
  for (let i = 0; i < 5; i++) {
    const inicio = s(en(-3)) + i * 1800;
    leer(inicio - 60, 60 + i, o.vuelve5?.(i, false));
    leer(inicio + 1260, 61 + i, o.vuelve5?.(i, true));
    filas.push(`${new Date((inicio + 1200) * 1000).toISOString()}\tclaude-sonnet-5-5\t1200\tdebug\t${id}`);
  }
  writeFileSync(path.join(m.raiz, "no-hay.tsv"), filas.join("\n") + "\n");
  leer(s(AHORA), 65);
  return {
    elegir: () => JSON.parse(correr(s(AHORA), "--tipo", "debug", "--json")) as Sal,
    casiLleno: () => leer(s(AHORA) + 60, 95),
    historial: () => readFileSync(path.join(m.raiz, "estado", "cupos-historial.jsonl"), "utf8").trim().split("\n").map((x) => JSON.parse(x) as MuestraCupo),
  };
}
const entran = (c: ReturnType<typeof medidoClaude>, tope: number) => {
  for (let i = 0; i < tope; i++) {
    const r = c.elegir();
    if (r.todo_lleno || r.espera) return { n: i, texto: JSON.stringify(r) };
  }
  return { n: tope, texto: "" };
};

for (const cuenta of [undefined, "trabajo"])
  test(`24/12: con lecturas de Claude antes y después de cada corrida, el gasto es el medido y entran más de dos con 35 % libre (cuenta ${cuenta ?? "de siempre"})`, () => {
    const c = medidoClaude({ cuenta });
    const { n, texto } = entran(c, 5);
    assert.equal(n, 5, texto);
    const clave = cuenta ? `claude-oficial@${cuenta}` : "claude-oficial";
    const h = c.historial().filter((m) => m.ventana === "5h");
    assert.ok(h.every((m) => m.clave === clave), JSON.stringify(h[0]));
    assert.equal(h.length, 11, "volver a mirar el mismo uso.json no anota de nuevo");
    c.casiLleno();
    assert.match(entran(c, 1).texto, /gasta ~1 % \(medido en 5 corridas\)/);
  });

test("sin lecturas de Claude, o si la ventana se reinició en el medio de cada corrida, sigue el piso y con 35 % libre entran dos", () => {
  const reinicia = (i: number, despues: boolean) => Date.parse(en(1.5)) / 1000 + (despues ? 3600 : 0) + i;
  for (const o of [{ lecturas: false }, { vuelve5: reinicia }]) {
    const { n, texto } = entran(medidoClaude(o), 5);
    assert.equal(n, 2);
    assert.match(texto, /gasta ~15 % \(piso fijo, sin corridas medidas\)/);
  }
});

// ---- lo puro

test("el historial no repite lecturas iguales y ninguna corrida pierde la de antes ni la de después", () => {
  const l = (t: number, usado = 0.2, vuelve: number | null = 1e9, clave = "codex"): MuestraCupo => ({ t, clave, ventana: "5h", usado, vuelve });
  const todas = Array.from({ length: 240 }, (_, i) => l(i * 120, i < 200 ? 0.2 : 0.3));
  let h: MuestraCupo[] = [];
  for (const m of todas) h = sumarLecturas(h, [m]) ?? h;
  assert.ok(h.length < 60, `quedaron ${h.length} de 240`);
  assert.deepEqual(h, sumarLecturas(todas.slice(0, -1), todas.slice(-1)), "lo ya guardado se pliega igual");
  for (let t = 0; t < todas.at(-1)!.t; t += 50) {
    assert.ok(h.some((m) => m.t <= t && t - m.t <= 720), `sin lectura antes de ${t}`);
    assert.ok(h.some((m) => m.t >= t && m.t - t <= 720), `sin lectura después de ${t}`);
  }
  assert.ok(h.some((m) => m.t === 199 * 120) && h.some((m) => m.t === 200 * 120), "el salto queda entre sus dos lecturas");
  assert.equal(sumarLecturas([l(100)], [l(100)]), null, "la misma lectura");
  assert.equal(sumarLecturas([l(100)], [l(90, 0.1)]), null, "una más vieja");
  assert.equal(sumarLecturas([l(100), l(200)], [l(300, 0.2, 2e9)])!.length, 3, "otra ventana no es una repetida");
  assert.equal(sumarLecturas([l(100), l(200)], [l(300, 0.2, 1e9, "gemini")])!.length, 3, "ni la de otra clave");
});

test("el estimado sale de lo medido con 5 corridas o más; con menos, el piso", () => {
  const ms: MuestraCupo[] = [];
  const corridas = [];
  for (let i = 0; i < 6; i++) {
    const t = 1000 + i * 10_000;
    const u = i * 0.1;
    ms.push({ t, clave: "codex", ventana: "5h", usado: u, vuelve: 1e9 }, { t: t + 1300, clave: "codex", ventana: "5h", usado: u + 0.04 + i / 1000, vuelve: 1e9 });
    corridas.push({ clave: "codex", tipo: "debug", inicio: t + 60, fin: t + 1260 });
  }
  const e = estimar(ms, corridas, "debug", "codex", "5h");
  assert.equal(e.n, 6);
  assert.ok(Math.abs(e.gasto - 0.044) < 0.002, String(e.gasto));
  assert.deepEqual(estimar(ms, corridas.slice(0, 4), "debug", "codex", "5h"), { gasto: PISO_LARGO["5h"], n: 0 });
  assert.deepEqual(estimar([], [], "lectura", "codex", "5h"), { gasto: PISO_CORTO["5h"], n: 0 });
  // dos corridas a la vez se reparten la suba; una ventana que se reinició en el medio no cuenta
  const dobles = [...corridas, ...corridas];
  assert.ok(Math.abs(estimar(ms, dobles, "debug", "codex", "5h").gasto - 0.022) < 0.002);
  assert.equal(estimar(ms.map((m, i) => ({ ...m, vuelve: i * 1e6 })), corridas, "debug", "codex", "5h").n, 0);
});

test("no se cuenta dos veces: lo que la lectura ya incluye no se reserva, ni la asignación de una corrida que ya arrancó", () => {
  const viva = { clave: "codex", tipo: "debug", inicio: 1000 };
  const est = () => 0.15;
  const dur = () => 1200;
  assert.equal(reservado([viva], "codex", 900, est, dur).total, 0.15);
  assert.equal(reservado([viva], "codex", 1600, est, dur).total, 0.075);
  assert.equal(reservado([viva], "codex", 2300, est, dur).total, 0);
  assert.equal(reservado([viva], "gemini", 900, est, dur).total, 0);
  const asignadas = [{ clave: "codex", tipo: "debug", inicio: 990 }, { clave: "codex", tipo: "debug", inicio: 995 }];
  assert.equal(sinAnotadas([viva], asignadas).length, 2, "una de las dos asignaciones ya es la corrida viva");
});

test("pa pregunta --entra por su proceso de reparto: dice que no con la hora, que sí, o null si no contesta", async () => {
  const m = mundo([codex(0.92, 0.3), claude(0.1, 0.3)]);
  const rep = path.join(m.raiz, "reparto");
  writeFileSync(rep, `#!/bin/sh\nexec '${process.execPath}' '${REPARTO}' "$@"\n`);
  chmodSync(rep, 0o755);
  const con = (r: string) => repartoProceso({ env: { ...m.env, PA_REPARTO: r }, plat: "linux", bin: m.raiz, state: path.join(m.raiz, "pa"), home: m.raiz } as unknown as Pa);
  const no = await con(rep).entra!("codex:gpt-6.2-sol-high", { tipo: "codigo-multi" });
  assert.equal(no?.entra, false);
  assert.equal(Date.parse(no!.vuelve), Date.parse(en(4)));
  assert.match(no!.texto, /^no entra: a Codex/);
  assert.equal((await con(rep).entra!("claude-sonnet-5-5", { tipo: "codigo-multi" }))?.entra, true);
  assert.equal(await con(path.join(m.raiz, "no-hay")).entra!("claude-sonnet-5-5", { tipo: "debug" }), null);
});

/** Un encargo `-m claude-opus-5-5` en cola porque tres corridas en curso reservan lo que queda de la semanal (2026-12-20). */
function enCola() {
  const usado7 = 0.93;
  const m = mundo([{ ...claude(0.1, usado7), ventanas: [{ id: "5h", usado: 0.1, vuelve: en(4) }, { id: "7d", usado: usado7, vuelve: en(8) }] }], { REPARTO_AGY: "0" });
  const rep = path.join(m.raiz, "reparto");
  writeFileSync(rep, `#!/bin/sh\nexec '${process.execPath}' '${REPARTO}' "$@"\n`);
  chmodSync(rep, 0o755);
  const state = path.join(m.raiz, "pa");
  const dir = path.join(state, "demo");
  mkdirSync(dir, { recursive: true });
  for (const w of ["w1", "w2", "w3"]) {
    writeFileSync(path.join(dir, `${w}.hilo`), `modelo=claude-opus-5-5\ncuenta=claude\ntipo=codigo-multi\ninicio=${Date.parse(AHORA) / 1000 - 200}\n`);
    writeFileSync(path.join(dir, `${w}.pid`), String(process.pid));
  }
  const ts = "20261212-120000-9";
  writeFileSync(path.join(dir, `${ts}.pid`), String(process.pid));
  let avisos = "";
  const env = { ...m.env, PA_REPARTO: rep };
  const pa = { env, io: { out: () => {}, err: (t: string) => void (avisos += t) }, plat: "linux", bin: m.raiz, state, lockdir: path.join(state, "lock"), home: m.raiz, tope: 10, ramWorkerMb: 1, ramReservaMb: 1, ramRecienMin: 3 } as unknown as Pa;
  const l = { ...llamadaDe({} as never), modelo: "claude-opus-5-5", esperaHasta: en(8), esperaMotivo: "claude-opus-5-5: no entra: motivo del lanzamiento", esperaTipo: "codigo-multi" } as Llamada;
  const adm = new Admision({ pa, proyecto: "demo", slug: "demo", dir, ts, ruta: m.raiz } as unknown as Proyecto);
  const estado = async () => {
    let o = "";
    await cmdEstado({ ...pa, io: { out: (t: string) => void (o += t), err: () => {} } });
    return o.split("\n").find((x) => x.startsWith("EN COLA") && x.includes(ts)) ?? "";
  };
  let ahora = Date.parse(AHORA);
  const vistos: string[] = [];
  const pasos: number[] = [];
  /** Corre la espera con un reloj de mentira; `alDormir(vuelta)` es lo que pasa mientras duerme. */
  const esperar = (alDormir: (vuelta: number) => void) =>
    esperarReinicio(pa, l, adm, dir, ts, {
      ahora: () => ahora,
      dormir: async (ms) => {
        vistos.push(await estado());
        pasos.push(ms);
        ahora += ms;
        alDormir(pasos.length);
      },
    });
  return { dir, ts, vistos, pasos, esperar, termina: (w: string) => rmSync(path.join(dir, `${w}.pid`)), avisos: () => avisos };
}

test("20/12: en cola porque otros reservaban el cupo, entra en la vuelta siguiente a que terminan y --estado muestra el motivo de cada vuelta", async () => {
  const c = enCola();
  // vuelta 1: siguen los tres; 2: termina uno (no alcanza todavía); 3: termina otro y ya hay lugar
  assert.equal(await c.esperar((v) => v === 2 ? c.termina("w1") : v === 3 ? c.termina("w2") : undefined), true);
  assert.deepEqual(c.pasos, [60_000, 60_000, 60_000], "sale en cuanto hay lugar, sin mirar más seguido que cada 60 s");
  assert.match(c.vistos[0]!, /motivo del lanzamiento, queda en cola/);
  assert.match(c.vistos[1]!, /le queda 7 % de la ventana semanal, \d+ % reservado por 3 workers en curso/);
  assert.match(c.vistos[2]!, /reservado por 2 workers en curso/);
  assert.match(c.avisos(), /ya hay lugar en el cupo .*corro con claude-opus-5-5/);
  assert.equal(existsSync(path.join(c.dir, `${c.ts}.cola`)), false);
});
