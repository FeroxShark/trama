// Cómo reparte un líder (`orquestacion` de modelos.json: modo, estilo, cuándo, ayudantes): la línea que reciben los líderes de Claude,
// ChatGPT y Gemini (también tras compactar), que leer y guardar no pierda nada y el tope de puestos de `pa`. Todo en carpetas temporales.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { rmSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { orquestacionEfectiva, leerConfig, unir, validarConfig, type OrquestacionEstilo } from "../electron/modelos-tipos.ts";
import { guardarModelos, leerModelos, orquestacionGuardada } from "../electron/modelos-config.ts";
import { LINEA_AVANCES, LINEA_DELEGAR, LINEA_ORQUESTADOR, LINEA_PROPIA, LINEA_SOLO, lineaCache, lineaChat, lineaDelegar, lineaSistemaLider, recordatorioLiderPostCompact } from "../electron/terminal-agentes.ts";
import { prefacioDsh, prefacioGemini } from "../electron/contexto-local.ts";
import { prologo, type Env } from "../electron/cli/pa/entorno.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const tmp = carpetaTemporal("orq-estilo-");
after(() => rmSync(tmp, { recursive: true, force: true }));
let n = 0;
const archivo = (obj: unknown) => {
  const r = path.join(tmp, `modelos-${++n}.json`);
  writeFileSync(r, JSON.stringify(obj));
  return r;
};

/** El texto de antes de estas claves, copiado entero: sin ellas no puede cambiar ni un byte. */
const DE_SIEMPRE =
  "Sos líder de Trama: aunque esta sesión esté abierta en la carpeta de un proyecto, delegá los cambios de código, pruebas o interfaz a workers de pa (con la herramienta MCP lanzar_worker o pa <proyecto> --async --tipo <tipo>) sobre archivos disjuntos e integrá sus ramas al terminar; reservá tus ediciones directas sólo para respuestas rápidas o ajustes triviales de 1 archivo.";
const MANDATO = "coordinás y delegás el trabajo de código, pruebas o interfaz a workers";
const NO_TOCAR = "No toques vos el código de un proyecto: delegá.";

const deps = { leer: async () => null, hook: async () => "" };
const entrada = { home: path.join(tmp, "no-hay"), env: {}, deps, plat: "linux" };
const chatgpt = (orquestacion?: OrquestacionEstilo, orquestador = false) => prefacioDsh({ ...entrada, motor: "codex", orquestacion, orquestador });
const gemini = (orquestacion?: OrquestacionEstilo, orquestador = false) => prefacioGemini({ ...entrada, orquestacion, orquestador });
const claude = (orquestacion?: OrquestacionEstilo, orquestador = false) => lineaSistemaLider("linux", "powershell", { delegar: true, avances: true, orquestador, orquestacion });
const compactado = (orquestacion?: OrquestacionEstilo, orquestador = false) => recordatorioLiderPostCompact("linux", { avances: true, orquestador, orquestacion });

test("config vieja (sin claves nuevas): el texto de hoy, entero, en los tres motores y tras compactar", async () => {
  assert.equal(LINEA_DELEGAR, DE_SIEMPRE);
  const chat = lineaChat("linux");
  const cache = lineaCache("linux");
  for (const o of [undefined, {}, { modo: "trama" }, { estilo: "equilibrado" }, leerConfig({ orquestacion: { activo: true, preset_contexto: "ahorro" } }).orquestacion] as (OrquestacionEstilo | undefined)[]) {
    assert.equal(claude(o, true), `${chat} ${cache} ${DE_SIEMPRE} ${LINEA_AVANCES} ${LINEA_ORQUESTADOR}`);
    assert.equal(compactado(o, true), `Recordatorio de Trama (seguí valiendo tras compactar): ${DE_SIEMPRE} ${chat} ${LINEA_AVANCES} ${LINEA_ORQUESTADOR}`);
    for (const p of [await chatgpt(o), await gemini(o)]) {
      assert.ok(p.includes(`${MANDATO} con \`pa\` o la herramienta MCP lanzar_worker (que los corre en worktrees propios). \`pa\` está en el PATH`));
      assert.ok(p.includes(`\`pa <proyecto> --integrar <id>\`. ${NO_TOCAR}`));
      assert.ok(p.includes(`${cache} ${LINEA_AVANCES}`), "sin línea de reparto de más");
    }
    assert.equal(await gemini(o), await gemini());
    assert.equal(await chatgpt(o), await chatgpt());
  }
});

/** Lo que cada elección tiene que decir (y lo que no). */
const CASOS: [string, OrquestacionEstilo, string[]][] = [
  ["modo propia", { modo: "propia", estilo: "equipo", ayudantes: 4 }, [LINEA_PROPIA]],
  ["modo ninguna", { modo: "ninguna", estilo: "equipo" }, [LINEA_SOLO]],
  ["estilo solo", { estilo: "solo", cuando: "siempre", ayudantes: 8 }, [LINEA_SOLO]],
  ["estilo equipo", { estilo: "equipo" }, ["repartí todo cambio de código", "hasta 5 a la vez"]],
  ["equilibrado con ayudantes", { ayudantes: 2 }, ["repartí cuando el trabajo sea grande", "hasta 2 a la vez"]],
  ["cuando pedido", { estilo: "equipo", cuando: "pedido" }, ["sólo cuando la persona te lo pida", "hasta 5 a la vez"]],
  ["cuando grande", { estilo: "equipo", cuando: "grande" }, ["repartí cuando el trabajo sea grande", "hasta 5 a la vez"]],
  ["cuando siempre", { cuando: "siempre" }, ["repartí todo cambio de código", "hasta 3 a la vez"]],
  ["cuando texto", { cuando: "texto", cuando_texto: "de noche y «sólo» tests" }, ["«de noche y «sólo» tests»", "hasta 3 a la vez"]],
];

test("cada modo, estilo y cuándo: la línea de Claude, ChatGPT y Gemini, al arrancar y tras compactar", async () => {
  for (const [nombre, o, dice] of CASOS) {
    const sin = dice[0] === LINEA_PROPIA || dice[0] === LINEA_SOLO;
    const linea = lineaDelegar(o).linea;
    assert.ok(!/[\r\n%"]/.test(linea), `${nombre}: una línea que pasa por cmd.exe`);
    for (const d of dice) assert.ok(linea.includes(d), `${nombre}: ${d}`);
    for (const [motor, texto] of [["claude", claude(o, true)], ["compactado", compactado(o, true)], ["chatgpt", await chatgpt(o, true)], ["gemini", await gemini(o, true)]] as const) {
      const donde = `${nombre} / ${motor}`;
      assert.ok(texto.includes(linea), donde);
      assert.ok(!texto.includes(LINEA_DELEGAR), donde);
      assert.equal(texto.includes(LINEA_ORQUESTADOR), !sin, donde);
      assert.ok(texto.includes(lineaChat("linux")) && texto.includes(LINEA_AVANCES), donde);
      assert.ok(!texto.includes(MANDATO) && !texto.includes(NO_TOCAR), donde);
      if (motor !== "compactado") assert.ok(texto.includes(lineaCache("linux")), donde);
    }
    assert.ok(lineaSistemaLider("win32", "powershell", { delegar: true, orquestacion: o }).includes("PowerShell"), nombre);
  }
});

test("un texto con comillas dobles no rompe la línea de cmd.exe", () => {
  assert.match(lineaDelegar({ cuando: "texto", cuando_texto: 'si digo "ya"' }).linea, /si digo 'ya'/);
});

test("orquestacionEfectiva: defaults por estilo, y un valor raro cae al default", () => {
  assert.deepEqual(orquestacionEfectiva(), { modo: "trama", estilo: "equilibrado", cuando: "grande", cuando_texto: "", ayudantes: 3 });
  assert.deepEqual(orquestacionEfectiva({ estilo: "equipo" }), { modo: "trama", estilo: "equipo", cuando: "siempre", cuando_texto: "", ayudantes: 5 });
  assert.equal(orquestacionEfectiva({ estilo: "solo" }).cuando, "pedido");
  const raro = { modo: "x", estilo: 3, cuando: "nunca", cuando_texto: "a\nb", ayudantes: 9 } as unknown as OrquestacionEstilo;
  assert.deepEqual(orquestacionEfectiva(raro), orquestacionEfectiva());
  assert.equal(orquestacionEfectiva({ cuando: "texto" }).cuando, "grande");
  for (const mal of ["a\nb", "a\u0007b", "50%", "x".repeat(301), "  "]) assert.equal(leerConfig({ orquestacion: { cuando_texto: mal } }).orquestacion!.cuando_texto, undefined, JSON.stringify(mal));
  assert.deepEqual(leerConfig({ orquestacion: raro }).orquestacion, { activo: false });
  for (const malo of [{ modo: "x" }, { estilo: "x" }, { cuando: "x" }, { cuando_texto: "50%" }, { ayudantes: 0 }, { ayudantes: 9 }, { ayudantes: 2.5 }])
    assert.throws(() => validarConfig({ orquestacion: { activo: false, ...malo } }), JSON.stringify(malo));
  assert.equal(validarConfig({ orquestacion: { activo: false, cuando_texto: "" } }).orquestacion!.cuando_texto, undefined);
});

test("leer y guardar conserva las claves ajenas y las nuevas; lo que se saca, se va", async () => {
  const nuevas = { modo: "trama", estilo: "equipo", cuando: "texto", cuando_texto: "sólo de noche", ayudantes: 5 } as const;
  const antes = { version: 1, mio: { a: 1 }, orquestacion: { activo: false, ajena: true, ...nuevas } };
  assert.deepEqual(unir(antes, leerConfig(antes)).orquestacion, antes.orquestacion);
  const ruta = archivo(antes);
  const { config } = await leerModelos(undefined, ruta);
  await guardarModelos({ ...config, perfil: "rendimiento" }, undefined, ruta);
  const escrito = JSON.parse(readFileSync(ruta, "utf8"));
  assert.deepEqual(escrito.orquestacion, antes.orquestacion);
  assert.deepEqual(escrito.mio, { a: 1 });
  // Una pantalla que todavía no conoce las claves (ni en su base ni en lo que manda) no las borra.
  const vieja = { ...config, orquestacion: { activo: false } };
  await guardarModelos({ ...vieja, orquestacion: { activo: true } }, undefined, ruta, vieja);
  assert.deepEqual(JSON.parse(readFileSync(ruta, "utf8")).orquestacion, { ...antes.orquestacion, activo: true });
  // La que sí las conoce puede sacarlas («Volver a como venía»).
  const ahora = (await leerModelos(undefined, ruta)).config;
  await guardarModelos({ ...ahora, orquestacion: { activo: true } }, undefined, ruta, ahora);
  assert.deepEqual(JSON.parse(readFileSync(ruta, "utf8")).orquestacion, { activo: true, ajena: true });
});

test("lo guardado en el archivo es lo que recibe el líder", () => {
  const previo = process.env.TRAMA_MODELOS;
  try {
    process.env.TRAMA_MODELOS = archivo({ version: 1, orquestacion: { activo: true, estilo: "equipo", ayudantes: 6 } });
    assert.match(claude(orquestacionGuardada(), true), /hasta 6 a la vez/);
    process.env.TRAMA_MODELOS = archivo({ version: 1, orquestacion: { estilo: "raro" } });
    assert.ok(claude(orquestacionGuardada()).includes(LINEA_DELEGAR));
  } finally {
    if (previo === undefined) delete process.env.TRAMA_MODELOS;
    else process.env.TRAMA_MODELOS = previo;
  }
});

test("pa: `ayudantes` es el tope de puestos por proyecto y PA_PUESTOS gana", () => {
  const puestos = (orquestacion: unknown, extra: Env = {}) => {
    const env: Env = { HOME: tmp, PA_STATE: path.join(tmp, "estado"), TRAMA_MODELOS: archivo({ version: 1, ...(orquestacion === undefined ? {} : { orquestacion }) }), ...extra };
    return prologo([], env, { out: () => {}, err: () => {} }).puestos;
  };
  assert.equal(puestos(undefined), 3);
  assert.equal(puestos({ estilo: "equipo" }), 3, "sin la clave escrita, lo de siempre");
  assert.equal(puestos({ ayudantes: 5 }), 5);
  assert.equal(puestos({ ayudantes: 5 }, { PA_PUESTOS: "2" }), 2);
  assert.equal(puestos({ ayudantes: 40 }), 3);
});
