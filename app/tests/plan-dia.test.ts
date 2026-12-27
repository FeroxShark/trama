// Prueba el módulo puro plan-dia.ts (leer, fijar, borrar, archivo ausente o roto, conservación de días ausentes),
// la equivalencia con `pa --plan ahorrar-hoy` (// reparto --plan) en una carpeta temporal, y que el canal exista
// en los dos lados (núcleo, preload, contrato y windows/src/canales.json).
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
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

const tmp = carpetaTemporal("hilos-plan-dia-");
after(() => rmSync(tmp, { recursive: true, force: true }));

const casaReal = os.homedir();
const bajoCasaReal = (d: string) => d === casaReal || d.startsWith(`${casaReal}/`);
process.env.PATH = (process.env.PATH ?? "").split(":").filter((d) => d && !bajoCasaReal(d)).join(":");
const casa = path.join(tmp, "casa");
mkdirSync(casa, { recursive: true });
process.env.HOME = casa;
for (const k of ["XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_CACHE_HOME", "XDG_STATE_HOME", "REPARTO_STATE"]) delete process.env[k];
process.env.HILOS_STATE = path.join(tmp, "estado");
process.env.HILOS_SESIONES = path.join(tmp, "sesiones");
process.env.CLAUDE_CONFIG_DIR = path.join(tmp, "claude");
process.env.PA_STATE = path.join(tmp, "pa-nucleo");
process.env.HILOS_PA = path.join(import.meta.dirname, "..", "scripts", "pa-falso.sh");
process.env.HILOS_CLAUDE = path.join(import.meta.dirname, "..", "scripts", "claude-falso.mjs");
process.env.HILOS_HISTORIAL = "0";

const { fijarPlanDia, leerPlanDia, MODOS_PLAN_DIA } = await import("../electron/plan-dia.ts");
const reparto = await import("../electron/cli/reparto.ts");
const nucleo = await import("../electron/nucleo.ts");

const AHORA = new Date(2026, 10, 13, 14, 0, 0);
const { finDelDia } = await import("../electron/cli/modo-gasto.ts");
const { fechaLocal } = await import("../electron/cli/reparto-py.ts");
/** Sólo el modo y los días ausentes: el vencimiento tiene sus pruebas. */
const basico = (x: unknown) => {
  const { modo, ausente } = x as { modo: string; ausente: string[] };
  return { modo, ausente };
};
const seg = (...x: [number, number, number, number?, number?]) => new Date(...(x as [number, number, number])).getTime() / 1000;

test("archivo ausente o roto devuelve normal sin ausencias", () => {
  const ausente = path.join(tmp, "no-existe", "plan.json");
  assert.deepEqual(basico(leerPlanDia({ now: AHORA, ruta: ausente })), { modo: "normal", ausente: [] });

  const roto = path.join(tmp, "roto.json");
  writeFileSync(roto, "{no es json");
  assert.deepEqual(basico(leerPlanDia({ now: AHORA, ruta: roto })), { modo: "normal", ausente: [] });

  const raro = path.join(tmp, "raro.json");
  writeFileSync(raro, JSON.stringify({ version: 1, hoy: { fecha: "2026-11-13", modo: "turbo" }, ausente: ["mal", "2026-11-10"] }));
  assert.deepEqual(basico(leerPlanDia({ now: AHORA, ruta: raro })), { modo: "normal", ausente: [] });
});

test("fijar ahorrar, gastar y normal (borrar) escribe y limpia plan.json", () => {
  const ruta = path.join(tmp, "basico", "plan.json");
  assert.deepEqual(MODOS_PLAN_DIA, ["ahorrar", "normal", "gastar"]);

  assert.deepEqual(basico(fijarPlanDia("ahorrar", undefined, { now: AHORA, ruta })), { modo: "ahorrar", ausente: [] });
  assert.deepEqual(basico(leerPlanDia({ now: AHORA, ruta })), { modo: "ahorrar", ausente: [] });
  assert.equal(JSON.parse(readFileSync(ruta, "utf8")).hoy.modo, "ahorrar");

  assert.deepEqual(basico(fijarPlanDia("gastar", undefined, { now: AHORA, ruta })), { modo: "gastar", ausente: [] });
  assert.deepEqual(basico(leerPlanDia({ now: AHORA, ruta })), { modo: "gastar", ausente: [] });

  assert.deepEqual(basico(fijarPlanDia("normal", undefined, { now: AHORA, ruta })), { modo: "normal", ausente: [] });
  assert.equal(existsSync(ruta), false, "sin ausentes vigentes, normal borra plan.json");
  assert.deepEqual(basico(leerPlanDia({ now: AHORA, ruta })), { modo: "normal", ausente: [] });
});

test("un modo con fecha: repetirlo no lo acorta y cambiarlo olvida su vencimiento", () => {
  const ruta = path.join(tmp, "con-fecha", "plan.json");
  const hasta = new Date(2026, 10, 20).toISOString();
  mkdirSync(path.dirname(ruta), { recursive: true });
  writeFileSync(ruta, JSON.stringify({ version: 1, ausente: [], hoy: { fecha: "2026-11-12", modo: "gastar", hasta } }));
  const manana = new Date(2026, 10, 14, 9, 0, 0);

  assert.equal(fijarPlanDia("gastar", undefined, { now: AHORA, ruta }).modo, "gastar");
  assert.equal(leerPlanDia({ now: manana, ruta }).modo, "gastar", "sigue valiendo al otro día");

  assert.equal(fijarPlanDia("ahorrar", undefined, { now: AHORA, ruta }).modo, "ahorrar");
  assert.equal(leerPlanDia({ now: manana, ruta }).modo, "normal", "ahorrar es sólo por hoy: no hereda la fecha de gastar");
});

test("hasta cuándo: sólo hoy, un día inclusive o el reinicio del cupo; dice cuándo vuelve solo y ahí vuelve", () => {
  const ruta = path.join(tmp, "vence", "plan.json");
  const vuelve = seg(2026, 10, 16) + 14.5 * 3600;
  const cupos = { ts: AHORA.getTime(), claude: { cincoH: 10, sieteD: 60, reseteaSieteD: vuelve * 1000 }, claudeNombre: "Claude", suscripciones: [] };
  const o = { now: AHORA, ruta, cupos };
  const en = (now: Date) => leerPlanDia({ now, ruta }).modo;

  const normal = leerPlanDia(o);
  assert.equal(normal.vence, null, "normal no vence");
  assert.deepEqual(normal.reinicio, { nombre: "Claude", en: vuelve });
  assert.equal(normal.tope, "2026-12-04", "21 días, como `pa --plan`");

  assert.deepEqual(fijarPlanDia("ahorrar", "hoy", o).vence, { tipo: "hoy", en: seg(2026, 10, 14) });
  assert.deepEqual([en(new Date(2026, 10, 13, 23, 59)), en(new Date(2026, 10, 14, 0, 1))], ["ahorrar", "normal"]);

  assert.deepEqual(fijarPlanDia("ahorrar", "2026-11-15", o).vence, { tipo: "fecha", en: seg(2026, 10, 16) });
  assert.deepEqual([en(new Date(2026, 10, 15, 23, 59)), en(new Date(2026, 10, 16, 0, 1))], ["ahorrar", "normal"]);

  assert.deepEqual(fijarPlanDia("gastar", "reinicio", o).vence, { tipo: "reinicio", en: vuelve });
  assert.deepEqual(JSON.parse(readFileSync(ruta, "utf8")).hoy.reinicio.id, "claude", "la misma suscripción que anota `pa`: así nota un reinicio adelantado");
  assert.deepEqual([en(new Date(2026, 10, 16, 14, 29)), en(new Date(2026, 10, 16, 14, 31))], ["gastar", "normal"]);

  // Con el mismo modo se cambia sólo hasta cuándo; elegir hoy como fecha es «sólo hoy».
  assert.deepEqual(fijarPlanDia("gastar", "2026-11-13", o).vence, { tipo: "hoy", en: seg(2026, 10, 14) });
  assert.equal(fijarPlanDia("normal", "2026-11-15", o).vence, null);
});

test("un vencimiento que no vale se rechaza sin tocar el archivo", () => {
  const ruta = path.join(tmp, "vence-mal", "plan.json");
  const o = { now: AHORA, ruta };
  fijarPlanDia("gastar", "2026-11-15", o);
  const antes = readFileSync(ruta, "utf8");
  for (const mal of ["2026-11-12", "2026-12-05", "2026-13-40", "mañana", "", 7, {}]) assert.throws(() => fijarPlanDia("ahorrar", mal, o), /main\.planDiaFecha/, JSON.stringify(mal));
  assert.throws(() => fijarPlanDia("ahorrar", "reinicio", o), /main\.planDiaSinReinicio/, "sin saber cuándo se reinicia");
  assert.equal(readFileSync(ruta, "utf8"), antes);
});

test("vence solo a medianoche y conserva días ausentes vigentes sin tocarlos", () => {
  const ruta = path.join(tmp, "ausente", "plan.json");
  mkdirSync(path.dirname(ruta), { recursive: true });
  writeFileSync(
    ruta,
    JSON.stringify({
      version: 1,
      actualizado: "2026-11-12T10:00:00Z",
      ausente: ["2026-11-12", "2026-11-15", "2026-11-16"],
      hoy: { fecha: "2026-11-12", modo: "gastar" },
    }),
  );

  assert.deepEqual(basico(leerPlanDia({ now: AHORA, ruta })), { modo: "normal", ausente: ["2026-11-15", "2026-11-16"] });

  assert.deepEqual(basico(fijarPlanDia("ahorrar", undefined, { now: AHORA, ruta })), { modo: "ahorrar", ausente: ["2026-11-15", "2026-11-16"] });
  const guardado = JSON.parse(readFileSync(ruta, "utf8"));
  assert.deepEqual(guardado.ausente, ["2026-11-12", "2026-11-15", "2026-11-16"], "la ausencia de ayer se conserva en el archivo: todavía cuenta en la semana");
  assert.deepEqual(guardado.hoy, { fecha: "2026-11-13", modo: "ahorrar" });

  assert.deepEqual(basico(fijarPlanDia("normal", undefined, { now: AHORA, ruta })), { modo: "normal", ausente: ["2026-11-15", "2026-11-16"] });
  assert.equal(existsSync(ruta), true, "con ausentes vigentes, normal borra sólo hoy y conserva plan.json");
  const trasNormal = JSON.parse(readFileSync(ruta, "utf8"));
  assert.deepEqual(trasNormal.ausente, ["2026-11-12", "2026-11-15", "2026-11-16"]);
  assert.equal("hoy" in trasNormal, false);
});

test("rechaza modos inválidos sin tocar el archivo", () => {
  const ruta = path.join(tmp, "invalido", "plan.json");
  fijarPlanDia("gastar", undefined, { now: AHORA, ruta });
  const antes = readFileSync(ruta, "utf8");
  assert.throws(() => fijarPlanDia("rapido", undefined, { now: AHORA, ruta }), new RegExp("main\\.planDiaInvalido"));
  assert.throws(() => fijarPlanDia(null, undefined, { now: AHORA, ruta }), new RegExp("main\\.planDiaInvalido"));
  assert.equal(readFileSync(ruta, "utf8"), antes);
});

test("tocar Ahorrar por el núcleo deja el mismo estado que `pa --plan ahorrar-hoy` y vuelve marcado al releer", async () => {
  const dirPa = path.join(tmp, "equiv-pa");
  const dirUi = path.join(tmp, "equiv-ui");
  mkdirSync(dirPa, { recursive: true });
  mkdirSync(dirUi, { recursive: true });

  const prevPa = process.env.PA_STATE;
  const prevRep = process.env.REPARTO_STATE;
  const prevAhora = process.env.REPARTO_AHORA;
  const prevCupos = process.env.REPARTO_CUPOS_FIJOS;
  const cuposFijos = path.join(tmp, "cupos-fijos.json");
  writeFileSync(cuposFijos, JSON.stringify({ suscripciones: [] }));
  const ahoraIso = new Date().toISOString();

  try {
    process.env.PA_STATE = dirPa;
    process.env.REPARTO_STATE = path.join(dirPa, "reparto");
    process.env.REPARTO_AHORA = ahoraIso;
    process.env.REPARTO_CUPOS_FIJOS = cuposFijos;
    const rc = await reparto.main(["--plan", "ahorrar-hoy"]);
    assert.equal(rc, 0);

    process.env.PA_STATE = dirUi;
    process.env.REPARTO_STATE = path.join(dirUi, "reparto");
    nucleo.armarNucleo();
    const trasFijar = await nucleo.llamarLocal("planDia:fijar", ["ahorrar"], "prueba", "ventana");
    assert.deepEqual(basico(trasFijar), { modo: "ahorrar", ausente: [] });

    const jsonPa = JSON.parse(readFileSync(path.join(dirPa, "reparto", "plan.json"), "utf8"));
    const jsonUi = JSON.parse(readFileSync(path.join(dirUi, "reparto", "plan.json"), "utf8"));
    assert.equal(jsonUi.version, jsonPa.version);
    assert.deepEqual(jsonUi.ausente, jsonPa.ausente);
    assert.deepEqual(jsonUi.hoy, jsonPa.hoy);

    // Simula recargar la vista: `planDia:leer` devuelve el modo guardado.
    assert.deepEqual(basico(await nucleo.llamarLocal("planDia:leer", [], "prueba", "ventana")), { modo: "ahorrar", ausente: [] });

    // Por tailnet (el celular): se lee y se cambia igual que en la PC, también el vencimiento.
    assert.deepEqual(basico(await nucleo.llamarRemoto("planDia:leer", [], "cel")), { modo: "ahorrar", ausente: [] });
    const manana = new Date(Date.now() + 86400_000);
    const dia = fechaLocal(manana);
    const desdeCel = (await nucleo.llamarRemoto("planDia:fijar", ["gastar", dia], "cel")) as { modo: string; vence: { tipo: string; en: number } };
    assert.equal(desdeCel.modo, "gastar");
    assert.deepEqual(desdeCel.vence, { tipo: "fecha", en: finDelDia(dia)!.getTime() / 1000 });
    await assert.rejects(nucleo.llamarRemoto("planDia:fijar", ["gastar", "2001-01-01"], "cel"), /main\.planDiaFecha/, "lo inválido se rechaza igual");
    // Y no abrió nada más: los demás ajustes siguen siendo sólo de la PC.
    for (const c of ["ajustes:guardar", "routing:guardar", "cuentas:quitar", "limpieza:guardar"]) await assert.rejects(nucleo.llamarRemoto(c, [], "cel"), /main\.soloPc/, c);
  } finally {
    if (prevPa === undefined) delete process.env.PA_STATE;
    else process.env.PA_STATE = prevPa;
    if (prevRep === undefined) delete process.env.REPARTO_STATE;
    else process.env.REPARTO_STATE = prevRep;
    if (prevAhora === undefined) delete process.env.REPARTO_AHORA;
    else process.env.REPARTO_AHORA = prevAhora;
    if (prevCupos === undefined) delete process.env.REPARTO_CUPOS_FIJOS;
    else process.env.REPARTO_CUPOS_FIJOS = prevCupos;
  }
});

test("los canales planDia:leer y planDia:fijar existen en los dos lados (núcleo, preload y carcasa de Windows)", () => {
  const raiz = path.join(import.meta.dirname, "..");
  const contrato = readFileSync(path.join(raiz, "electron", "canales", "contrato.ts"), "utf8");
  const preload = readFileSync(path.join(raiz, "electron", "preload.cts"), "utf8");
  const canalesWin = JSON.parse(readFileSync(path.join(path.dirname(raiz), "windows", "src", "canales.json"), "utf8")) as {
    canales: [string, string][];
  };
  for (const c of ["planDia:leer", "planDia:fijar"]) {
    assert.match(contrato, new RegExp(`\\["${c}", "invoke"\\]`), `falta en contrato.ts: ${c}`);
    assert.match(preload, new RegExp(`invocar\\("${c}"`), `falta en preload.cts: ${c}`);
    assert.ok(c in nucleo.RUTAS, `falta en RUTAS: ${c}`);
    assert.ok(canalesWin.canales.some(([nombre, tipo]) => nombre === c && tipo === "invoke"), `falta en windows/src/canales.json: ${c}`);
  }
  assert.equal(nucleo.SOLO_PC_TAILNET.has("planDia:fijar"), false, "el modo de gasto se cambia también desde el celular");
});
