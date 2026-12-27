// «Modelos para workers» (Ajustes > Modelos): el parseo de `reparto --tabla --json` (electron/reparto-tabla.ts), la lógica de la tabla
// (src/paneles/modelos-workers.ts: interruptor → `excluir` por id, inteligencia → `calidad`, búsqueda, grupos) y que `calidad` va y vuelve
// por modelos.json sin perder lo que el panel no conoce. Puro: sin React ni puente.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { FilaTabla } from "../electron/reparto-tabla.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith(".") && !/\.\w+$/.test(spec) && ctx.parentURL?.startsWith("file:")) {
      const ts = path.resolve(path.dirname(fileURLToPath(ctx.parentURL)), spec + ".ts");
      if (existsSync(ts)) return next(spec + ".ts", ctx);
    }
    return next(spec, ctx);
  },
});

const { parsearTabla } = await import("../electron/reparto-tabla.ts");
const { reglaDeExcluir, sumarClaudeCuenta } = await import("../electron/reparto-claude.ts");
const { excluidoPor } = await import("../electron/cli/reparto.ts");
const { Modelos } = await import("../electron/cli/pa/modelos.ts");
const { fechaCorta, fechaCortaIdioma, procedenciaAA, nombreVisible, origenDe, agrupar, calidadEscrita, claveCalidad, estadoDe, filasUnicas, filtrar, inteligenciaDe, ponerInteligencia, ponerPermitido, reglasSueltas } = await import("../src/paneles/modelos-workers.ts");
const { borradorDe, configDe, sucio } = await import("../src/paneles/modelos-borrador.ts");
const { guardarModelos, leerModelos } = await import("../electron/modelos-config.ts");
const { validarConfig, leerConfig } = await import("../electron/modelos-tipos.ts");
const { MAQUINAS_CONTRATO } = await import("../electron/maquinas-contrato.ts").catch(() => ({ MAQUINAS_CONTRATO: null as unknown as Record<string, string> }));

const tmp = carpetaTemporal("mdl-workers-");
after(() => rmSync(tmp, { recursive: true, force: true }));

const SALIDA = JSON.stringify({
  version: 1,
  leido: "2026-10-26T12:00:00Z",
  modelos: [
    { id: "claude-opus-5-5", nombre: "Claude Opus 5.5", proveedor: "claude", familia: "opus", familia_excluir: "opus", cuenta: "claude", calidad: 100, estimada: false, gratis: false, cupo_libre: 0.7, vuelve: "2026-10-30T12:00:00Z", ventanas: [{ id: "5h", libre: 0.8, vuelve: "2026-10-26T14:00:00Z" }], urgencia: 0.5, permitido: true, excluido_por: null, agotado: false },
    { id: "claude-sonnet-5-5", nombre: "Claude Sonnet 5.5", proveedor: "claude", familia: "sonnet", familia_excluir: "sonnet", cuenta: "claude", calidad: 88, estimada: false, gratis: false, cupo_libre: 0.7, vuelve: null, ventanas: [], urgencia: 0, permitido: true, excluido_por: null, agotado: false },
    { id: "claude-sonnet-5-5", nombre: "Claude Sonnet 5.5", proveedor: "claude", familia: "sonnet", familia_excluir: "sonnet", cuenta: "segunda", calidad: 88, estimada: false, gratis: false, cupo_libre: 0.9, vuelve: null, ventanas: [], urgencia: 0, permitido: true, excluido_por: null, agotado: false },
    { id: "opencode:opencode/zeta-ultra-free", nombre: "zeta-ultra-free (OpenCode, gratis)", proveedor: "opencode", familia: "dsh", familia_excluir: "opencode", cuenta: null, calidad: 60, estimada: true, gratis: true, cupo_libre: 1, vuelve: null, ventanas: [], urgencia: 0, permitido: true, excluido_por: null, agotado: false },
    { id: "opencode:opencode/beam-free", nombre: "beam-free", proveedor: "opencode", familia: "dsh", familia_excluir: "opencode", cuenta: null, calidad: 40, estimada: false, gratis: true, cupo_libre: 1, vuelve: null, ventanas: [], urgencia: 0, permitido: true, excluido_por: null, agotado: false },
    { calidad: 3 },
  ],
});
const filas = (): FilaTabla[] => parsearTabla(SALIDA)!.modelos;
const borrador = (c: object = {}) => borradorDe({ version: 1, ruta: "/x", existe: true, error: null, efectivo: null, config: { workers: {}, locales: [], excluir: [], calidad: {}, permitir_max: false, gemini: {}, claude: {}, destrabar: {}, ...c } });

test("parsearTabla: pasa fracciones a %, fechas a ms, ignora lo que no es una fila y rechaza otra versión o JSON roto", () => {
  const t = parsearTabla(SALIDA)!;
  assert.equal(t.modelos.length, 5);
  const o = t.modelos[0]!;
  assert.equal(o.libre, 70);
  assert.equal(o.vuelve, Date.parse("2026-10-30T12:00:00Z"));
  assert.deepEqual(o.ventanas, [{ id: "5h", libre: 80, vuelve: Date.parse("2026-10-26T14:00:00Z") }]);
  assert.equal(t.modelos[3]!.estimada, true);
  assert.equal(t.modelos[3]!.familiaExcluir, "opencode");
  assert.equal(parsearTabla("no es json"), null);
  assert.equal(parsearTabla(JSON.stringify({ version: 2, modelos: [] })), null);
  assert.equal(parsearTabla(JSON.stringify({ version: 1 })), null);
});

test("filasUnicas: un modelo en varias cuentas es una fila (la de más cupo libre)", () => {
  const u = filasUnicas(filas());
  assert.equal(u.length, 4);
  assert.equal(u.find((f) => f.id === "claude-sonnet-5-5")!.libre, 90);
});

test("interruptor: apagar anota el id exacto en excluir, prender lo saca; una regla de familia también se saca al prender", () => {
  const f = filas()[3]!;
  const apagado = ponerPermitido(borrador(), f, false);
  assert.deepEqual(apagado.excluir, ["opencode:opencode/zeta-ultra-free"]);
  assert.equal(estadoDe(f, apagado).permitido, false);
  assert.equal(estadoDe(f, apagado).regla, null);
  assert.deepEqual(ponerPermitido(apagado, f, true).excluir, []);
  assert.deepEqual(ponerPermitido(apagado, f, false).excluir, apagado.excluir, "no se repite");
  const fam = borrador({ excluir: ["opus"] });
  const o = filas()[0]!;
  assert.deepEqual(estadoDe(o, fam), { permitido: false, regla: "opus" });
  assert.deepEqual(ponerPermitido(fam, o, true).excluir, [], "prenderlo saca la regla que lo dejaba afuera");
  // una regla con * y una de prefijo
  assert.equal(estadoDe(f, borrador({ excluir: ["opencode:*"] })).permitido, false);
});

test("el interruptor de un modelo que una regla deja afuera se puede prender (no queda bloqueado)", () => {
  const src = readFileSync(path.join(import.meta.dirname, "..", "src", "paneles", "AjustesWorkers.tsx"), "utf8");
  assert.doesNotMatch(src, /disabled=\{est\.regla/, "el interruptor no se bloquea: al prenderlo se saca la regla");
  assert.match(src, /ponerPermitido\(b, f, v\)/);
});

test("excluir un id con esfuerzo apaga el modelo entero y Ajustes guarda su id base", () => {
  const ids = ["codex:gpt-6.1-terra", "agy:claude-sonnet-5-5", "gemini-4-neon"];
  const excluir = ids.map((id) => `${id}-high`);
  const ruta = path.join(tmp, "exclusiones-anteriores.json");
  writeFileSync(ruta, JSON.stringify({ version: 1, excluir }));
  const modelos = new Modelos({ TRAMA_MODELOS: ruta }, { out: () => {}, err: () => {} });
  for (const [i, id] of ids.entries()) {
    const vieja = excluir[i]!;
    const familiaExcluir = ["terra", "sonnet", "neon"][i]!;
    const fila = { ...filas()[0]!, id: `${id}-medium`, familiaExcluir };
    for (const variante of [id, ...["low", "medium", "high", "xhigh", "max"].map((e) => `${id}-${e}`)]) {
      assert.equal(excluidoPor(variante, excluir), vieja);
      assert.equal(modelos.excluidoPor(variante), vieja);
      assert.equal(reglaDeExcluir(excluir, variante, ""), vieja);
      assert.deepEqual(estadoDe({ ...fila, id: variante }, borrador({ excluir })), { permitido: false, regla: null });
    }
    const apagado = ponerPermitido(borrador(), fila, false);
    assert.deepEqual(apagado.excluir, [id]);
    assert.deepEqual(reglasSueltas([id, vieja], [fila]), []);
    const ajena = `${id}2-high`;
    const patron = `${id}*`;
    const prendido = ponerPermitido(borrador({ excluir: [id, vieja, `${id}-max`, patron, familiaExcluir, ajena] }), fila, true);
    assert.deepEqual(prendido.excluir, [ajena]);
    assert.equal(estadoDe(fila, prendido).permitido, true);
  }
});

test("inteligencia: se fija en calidad por familia (Claude) o por id (OpenCode), 'estimada' hasta que se fija, y vaciar la devuelve a la estimada", () => {
  const [opus, , , zeta] = filas() as [FilaTabla, FilaTabla, FilaTabla, FilaTabla];
  assert.equal(claveCalidad(opus), "opus");
  assert.equal(claveCalidad(zeta), "opencode:opencode/zeta-ultra-free");
  assert.deepEqual(inteligenciaDe(zeta, borrador()), { valor: 60, estimada: true, fijada: false });
  const b = ponerInteligencia(borrador(), zeta, 72);
  assert.deepEqual(b.calidad, { "opencode:opencode/zeta-ultra-free": 72 });
  assert.deepEqual(inteligenciaDe(zeta, b), { valor: 72, estimada: false, fijada: true });
  assert.deepEqual(ponerInteligencia(b, zeta, null).calidad, {});
  assert.deepEqual(ponerInteligencia(borrador(), opus, 90).calidad, { opus: 90 });
  assert.equal(calidadEscrita("100"), 100);
  assert.equal(calidadEscrita("47.9"), 47.9, "unidades de AA: un decimal");
  assert.equal(calidadEscrita("47,9"), 47.9);
  assert.equal(calidadEscrita("200"), 200);
  assert.equal(calidadEscrita(" 0 "), 0);
  for (const mal of ["", "201", "-1", "7.55", "abc", "1000"]) assert.equal(calidadEscrita(mal), null, mal);
});

test("agrupar y filtrar: por empresa en orden fijo, sin grupos vacíos; la búsqueda mira nombre, id y proveedor sin tildes", () => {
  const u = filasUnicas(filas());
  const g = agrupar(u, borrador({ excluir: ["opencode:opencode/beam-free"] }));
  assert.deepEqual(g.map((x) => [x.grupo, x.filas.length, x.permitidos]), [["anthropic", 2, 2], ["opencode", 2, 1]]);
  assert.deepEqual(g[1]!.filas.map((f) => f.id), ["opencode:opencode/zeta-ultra-free", "opencode:opencode/beam-free"], "de más a menos inteligente");
  assert.deepEqual(filtrar(u, "ZETA ultra").map((f) => f.id), ["opencode:opencode/zeta-ultra-free"]);
  assert.deepEqual(filtrar(u, "opencode").length, 2);
  assert.equal(filtrar(u, "nada de nada").length, 0);
  assert.equal(filtrar(u, "  ").length, u.length);
});

test("reglasSueltas: las familias y los patrones siguen a la vista; los ids de la tabla no", () => {
  assert.deepEqual(reglasSueltas(["fable", "opencode:opencode/beam-free", "agy:*"], filas()), ["fable", "agy:*"]);
});

test("los modelos de Claude que la cuenta tiene y el reparto no conoce entran en su grupo (Fable 5.2)", () => {
  const catalogo = [{ id: "claude-fable-5-2", nombre: "Fable 5.2", principal: true, efforts: ["low", "medium", "high", "xhigh", "max"], familia: "fable" }];
  const aa = { fetched: "2026-10-25T08:00:00Z", modelos: [{ slug: "claude-fable-5-2-low", intelligence: 46.8 }, { slug: "claude-fable-5-2", intelligence: 53.4 }] };
  const conFable = sumarClaudeCuenta(filas(), catalogo, aa, ["fable"]);
  const fable = conFable.find((f) => f.id === "claude-fable-5-2");
  assert.ok(fable, "Fable 5.2 está en la tabla");
  assert.equal(fable.nombre, "Claude Fable 5.2");
  assert.equal(fable.proveedor, "claude");
  assert.equal(fable.familia, "fable");
  assert.equal(fable.familiaExcluir, "fable", "la regla «fable» lo alcanza");
  assert.equal(fable.libre, 90, "el cupo es el de la cuenta");
  assert.deepEqual(fable.calidadPorEffort, { low: 46.8, max: 53.4 });
  assert.deepEqual(fable.effortsEstimados, ["medium", "high", "xhigh"]);
  assert.equal(fable.origen, "artificial-analysis");
  assert.equal(fable.aaFecha, "2026-10-25");
  assert.equal(fable.permitido, false, "la regla «fable» del archivo lo deja afuera");
  assert.equal(fable.excluidoPor, "fable");
  // sin Artificial Analysis: una sola cifra estimada (nadie la midió)
  const sinAA = sumarClaudeCuenta(filas(), catalogo, null, []).find((f) => f.id === "claude-fable-5-2")!;
  assert.equal(sinAA.origen, "estimada");
  assert.equal(sinAA.estimada, true);
  assert.deepEqual(sinAA.calidadPorEffort, {});
  assert.ok(sinAA.calidad > 0, "tiene un número (estimado)");
  assert.equal(sinAA.permitido, true, "sin reglas, el modelo está permitido");
  // sin catálogo (o con un modelo que la tabla ya tiene) no se agrega nada
  assert.equal(sumarClaudeCuenta(filas(), null, aa, []).length, filas().length);
  assert.equal(sumarClaudeCuenta(filas(), [{ ...catalogo[0]!, id: "claude-opus-5-5" }], aa, []).length, filas().length);
  // una generación anterior (overflow) no entra
  assert.equal(sumarClaudeCuenta(filas(), [{ ...catalogo[0]!, id: "claude-fable-5-1", principal: false }], aa, []).length, filas().length);
});

test("el grupo de Anthropic cuenta el modelo que una regla deja afuera: 3 de 4 permitidos", () => {
  const catalogo = [{ id: "claude-fable-5-2", nombre: "Fable 5.2", principal: true, efforts: ["low", "medium", "high", "xhigh", "max"], familia: "fable" }];
  // La cuenta con los cuatro modelos de Claude: Opus, Sonnet, Haiku y Fable 5.2.
  const conHaiku = [...filas(), { ...filas()[0]!, id: "claude-haiku-5-5", nombre: "Claude Haiku 5.5", familia: "haiku", familiaExcluir: "haiku", calidad: 60 }];
  const conFable = sumarClaudeCuenta(conHaiku, catalogo, null, ["fable"]);
  const b = borrador({ excluir: ["fable"] });
  const g = agrupar(filasUnicas(conFable), b).find((x) => x.grupo === "anthropic")!;
  assert.equal(g.filas.length, 4, "opus, sonnet, haiku y fable");
  assert.equal(g.permitidos, 3, "fable queda afuera");
  const fable = g.filas.find((f) => f.id === "claude-fable-5-2")!;
  assert.deepEqual(estadoDe(fable, b), { permitido: false, regla: "fable" });
  const prendido = ponerPermitido(b, fable, true);
  assert.deepEqual(prendido.excluir, [], "prender el interruptor saca el modelo de excluir");
  assert.deepEqual(estadoDe(fable, prendido), { permitido: true, regla: null });
  assert.equal(agrupar(filasUnicas(conFable), prendido).find((x) => x.grupo === "anthropic")!.permitidos, 4);
});

test("calidad viaja por modelos.json: se valida, se escribe sin perder lo demás y el borrador la ve sucia hasta guardar", async () => {
  assert.throws(() => validarConfig({ calidad: { opus: 201 } }));
  assert.throws(() => validarConfig({ calidad: { opus: 7.55 } }));
  assert.doesNotThrow(() => validarConfig({ calidad: { opus: 47.9 } }), "unidades de AA: decimales y más de 100 valen");
  assert.throws(() => validarConfig({ calidad: { "con espacio": 5 } }));
  assert.throws(() => validarConfig({ calidad: [] }));
  assert.deepEqual(leerConfig({ calidad_unidades: "aa", calidad: { opus: 90, malo: "x", fuera: 300 } }).calidad, { opus: 90 });
  assert.deepEqual(leerConfig({ calidad: { opus: 100, malo: "x", fuera: 300 } }).calidad, { opus: 58 }, "sin calidad_unidades: escala vieja, migrada al leer");

  const ruta = path.join(tmp, "modelos.json");
  writeFileSync(ruta, JSON.stringify({ version: 1, excluir: ["fable"], calidad: { "dsh:deepseek/*pro*": 85 }, peso_costo: 9 }));
  const e0 = await leerModelos(undefined, ruta);
  let b = borradorDe(e0);
  assert.equal(sucio(e0, b), false);
  assert.deepEqual(b.calidad, { "dsh:deepseek/*pro*": 50.1 }, "el 85 de la escala vieja se ve en unidades de AA");
  b = ponerInteligencia(b, filas()[3]!, 46);
  b = ponerPermitido(b, filas()[3]!, false);
  assert.equal(sucio(e0, b), true);
  const e1 = await guardarModelos(configDe(b), undefined, ruta);
  const j = JSON.parse(readFileSync(ruta, "utf8"));
  assert.deepEqual(j.calidad, { "dsh:deepseek/*pro*": 50.1, "opencode:opencode/zeta-ultra-free": 46 });
  assert.equal(j.calidad_unidades, "aa", "desde el primer guardado el archivo lleva el marcador y no se migra otra vez");
  assert.deepEqual(j.excluir, ["fable", "opencode:opencode/zeta-ultra-free"]);
  assert.equal(j.peso_costo, 9, "las claves que el panel no conoce se conservan");
  assert.equal(sucio(e1, borradorDe(e1)), false);
  // sin entradas la clave sale
  const vacio = ponerInteligencia(ponerInteligencia(borradorDe(e1), filas()[3]!, null), { ...filas()[0]!, id: "x", familia: "dsh", proveedor: "opencode" } as FilaTabla, null);
  await guardarModelos({ ...configDe({ ...vacio, calidad: { "dsh:deepseek/*pro*": 50 } })!, calidad: {} }, undefined, ruta);
  assert.equal("calidad" in JSON.parse(readFileSync(ruta, "utf8")), false);
  assert.equal("calidad_unidades" in JSON.parse(readFileSync(ruta, "utf8")), false);
});

test("el canal reparto:tabla existe en el contrato de máquinas y es local (sólo lee)", () => {
  if (MAQUINAS_CONTRATO) assert.equal(MAQUINAS_CONTRATO["reparto:tabla"], "local");
  const src = readFileSync(path.join(import.meta.dirname, "..", "electron", "maquinas-contrato.ts"), "utf8");
  assert.match(src, /"reparto:tabla": "local"/);
  const nucleo = readFileSync(path.join(import.meta.dirname, "..", "electron", "nucleo.ts"), "utf8");
  assert.match(nucleo, /manejar\("reparto:tabla"/);
});

const fila = (o: Partial<FilaTabla>): FilaTabla => ({ ...(JSON.parse(SALIDA) as { modelos: never[] }).modelos[0], ...o }) as unknown as FilaTabla;

test("parsearTabla lee origen y fecha de Artificial Analysis; un reparto sin ellos da defecto o estimada", () => {
  const t = parsearTabla(JSON.stringify({ version: 1, modelos: [
    { id: "a", calidad: 70, origen: "artificial-analysis", aa_fecha: "2026-10-25", estimada: false },
    { id: "b", calidad: 50, estimada: true },
    { id: "c", calidad: 60 },
    { id: "d", calidad: 60, origen: "raro", aa_fecha: "ayer" },
  ] }))!;
  assert.deepEqual(t.modelos.map((m) => [m.origen, m.aaFecha]), [["artificial-analysis", "2026-10-25"], ["estimada", null], ["defecto", null], ["defecto", null]]);
});

test("origenDe: lo fijado en el borrador es tuyo; AA lleva su fecha; estimada y defecto", () => {
  const b0 = borrador();
  const aa = fila({ id: "claude-haiku-5-5", familia: "haiku", proveedor: "claude", origen: "artificial-analysis", aaFecha: "2026-10-25", estimada: false });
  assert.deepEqual(origenDe(aa, b0), { tipo: "aa", fecha: "25/10" });
  assert.deepEqual(origenDe(aa, ponerInteligencia(b0, aa, 70)), { tipo: "usuario", fecha: null });
  // Sólo de la tabla propia y aproximada: se rotula «estimada»; con un esfuerzo de la API o de la tabla sin aproximar, sigue siendo de AA.
  const sup = fila({ id: "agy:gpt-oss-120b", origen: "artificial-analysis", aaFecha: "2026-11-10", estimada: false, calidadPorEffort: { medium: 38.7 }, fuentePorEffort: { medium: "suplemento~" } });
  assert.deepEqual(origenDe(sup, b0), { tipo: "sup-estimada", fecha: "10/11" });
  assert.equal(origenDe({ ...sup, calidadPorEffort: { medium: 38.7, high: 40 }, fuentePorEffort: { medium: "suplemento~", high: "api" } }, b0).tipo, "aa");
  assert.equal(origenDe({ ...sup, fuentePorEffort: { medium: "suplemento" } }, b0).tipo, "aa");
  assert.equal(origenDe(fila({ origen: "usuario" }), b0).tipo, "usuario");
  assert.equal(origenDe(fila({ origen: "estimada", estimada: true }), b0).tipo, "estimada");
  assert.equal(origenDe(fila({ origen: "defecto", estimada: false }), b0).tipo, "defecto");
  assert.equal(fechaCorta("2026-01-05T10:00:00Z"), "05/01");
  assert.equal(fechaCorta(null), null);
  assert.equal(fechaCorta("ayer"), null);
});

test("procedencia de los datos de AA: fecha en el orden de cada idioma, y «sin clave» si vienen de la foto de la app", () => {
  assert.equal(fechaCortaIdioma("2026-11-10", "es"), "10/11");
  assert.equal(fechaCortaIdioma("2026-11-10", "en"), "11/10");
  assert.equal(fechaCortaIdioma(null, "es"), null);
  const base = { id: "claude-haiku-5-5", familia: "haiku", proveedor: "claude", origen: "artificial-analysis", aaFecha: "2026-11-10", estimada: false } as const;
  assert.deepEqual(procedenciaAA([fila({ origen: "defecto", estimada: false }), fila({ ...base, aaFoto: true })]), { fecha: "2026-11-10", sinClave: true });
  assert.deepEqual(procedenciaAA([fila(base)]), { fecha: "2026-11-10", sinClave: false });
  assert.equal(procedenciaAA([fila({ origen: "defecto", estimada: false })]), null);
});

test("nombreVisible: en inglés se traduce lo que va entre paréntesis; en español no se toca", () => {
  assert.equal(nombreVisible("glm-5.3-flash-free (OpenCode, gratis)", "en"), "glm-5.3-flash-free (OpenCode, free)");
  assert.equal(nombreVisible("glm-5.3-flash-free (OpenCode, gratis)", "es"), "glm-5.3-flash-free (OpenCode, gratis)");
  assert.equal(nombreVisible("deepseek-v4.1-pro (DeepSeek, de pago)", "en"), "deepseek-v4.1-pro (DeepSeek, paid)");
  assert.equal(nombreVisible("Claude Opus 5.5 (por Google)", "en"), "Claude Opus 5.5 (via Google)");
  assert.equal(nombreVisible("gratis-model-x", "en"), "gratis-model-x", "el nombre del modelo no se traduce");
  assert.equal(nombreVisible("GPT-6.1 Sol (Codex)", "en"), "GPT-6.1 Sol (Codex)");
});

test("los canales de Artificial Analysis son locales y la refrescada es sólo de la PC", () => {
  const src = readFileSync(path.join(import.meta.dirname, "..", "electron", "maquinas-contrato.ts"), "utf8");
  assert.match(src, /"aa:estado": "local"/);
  assert.match(src, /"aa:refrescar": "local"/);
  const nucleo = readFileSync(path.join(import.meta.dirname, "..", "electron", "nucleo.ts"), "utf8");
  assert.match(nucleo, /SOLO_PC_TAILNET[^\n]*"aa:refrescar"/);
});

test("parsearTabla: medido vs estimado por esfuerzo, fuente de cada medido, y coding/agentic como extras (nunca la base)", () => {
  const salida = JSON.stringify({ version: 1, modelos: [{
    id: "claude-sonnet-5-5", nombre: "Claude Sonnet 5.5", proveedor: "claude", familia: "sonnet", familia_excluir: "sonnet", calidad: 46.8, effort_usado: "high",
    calidad_por_effort: { low: 35.9, medium: 40.8, high: 46.8 }, efforts_estimados: ["xhigh", "max", "raro"], calidad_estimada_por_effort: { xhigh: 46.8, max: 46.8 },
    fuente_por_effort: { low: "suplemento", medium: "api", high: "api", max: "inventada" }, coding_por_effort: { high: 55.5 }, agentic_por_effort: { high: 40 },
    costo_por_effort: { low: 0.345, high: 0.884 }, estimada: false, origen: "artificial-analysis", gratis: false,
  }] });
  const f = parsearTabla(salida)!.modelos[0]!;
  assert.deepEqual(f.calidadPorEffort, { low: 35.9, medium: 40.8, high: 46.8 });
  assert.deepEqual(f.effortsEstimados, ["xhigh", "max"], "sólo esfuerzos conocidos");
  assert.deepEqual(f.calidadEstimadaPorEffort, { xhigh: 46.8, max: 46.8 });
  assert.deepEqual(f.fuentePorEffort, { low: "suplemento", medium: "api", high: "api" }, "una fuente desconocida se ignora");
  assert.deepEqual([f.codingPorEffort, f.agenticPorEffort], [{ high: 55.5 }, { high: 40 }]);
  assert.deepEqual(f.costoPorEffort, { low: 0.345, high: 0.884 });
  // una salida vieja (sin los campos nuevos) no rompe: nada estimado
  const v = parsearTabla(JSON.stringify({ version: 1, modelos: [{ id: "x", calidad: 40 }] }))!.modelos[0]!;
  assert.deepEqual([v.effortsEstimados, v.calidadEstimadaPorEffort], [[], {}]);
});
