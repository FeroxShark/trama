// Las reglas propias y cambiadas de los líderes (electron/reglas-lider.ts): el archivo, lo que se acepta y lo que llega a la línea de
// sistema. Sin nada cambiado el texto tiene que ser el de siempre, byte por byte (si no, se rompe la caché). Todo en carpetas temporales.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { guardarReglas, leerReglas, reglasDeLinea, reglasVista, rutaReglas, validarCambio, TEXTO_MAX, TITULO_MAX, MIAS_MAX } from "../electron/reglas-lider.ts";
import { LINEA_AVANCES, LINEA_DELEGAR, lineaCache, lineaChat, lineaSistemaLider, lineaTerminalAgentes, recordatorioLiderPostCompact } from "../electron/terminal-agentes.ts";
import { prefacioDsh, prefacioGemini } from "../electron/contexto-local.ts";
import { settingsLider } from "../electron/apagados.ts";
import { skillsFueraPorModo } from "../electron/presets-tipos.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const tmp = carpetaTemporal("reglas-lider-");
after(() => rmSync(tmp, { recursive: true, force: true }));
let n = 0;
const rutas = () => ({ reglas: path.join(tmp, `r${++n}`, "reglas-lider.json"), modelos: path.join(tmp, `m${n}.json`) });
const deps = { leer: async () => null, hook: async () => "" };
const entrada = { home: path.join(tmp, "no-hay"), env: {}, deps, plat: "linux" };
const mia = (id: string, texto: string, activa = true) => ({ id, titulo: "T", texto, activa });

test("la ruta: en la config de Trama de cada plataforma", () => {
  assert.equal(rutaReglas({}, "/home/x", "linux"), "/home/x/.config/trama/reglas-lider.json");
  const win = rutaReglas({ LOCALAPPDATA: "C:\\u\\local" }, "C:\\u", "win32");
  assert.ok(win.startsWith("C:\\u\\local") && win.endsWith("\\config\\reglas-lider.json"), win);
});

test("de fábrica la línea, el recordatorio y los prefacios salen igual byte por byte", async () => {
  const fabrica = reglasDeLinea(leerReglas(path.join(tmp, "no-existe.json")));
  const extra = { delegar: true, avances: true, orquestador: true };
  for (const plat of ["linux", "win32"]) {
    assert.equal(lineaSistemaLider(plat, "powershell", extra, fabrica), lineaSistemaLider(plat, "powershell", extra));
    assert.equal(lineaSistemaLider(plat, "powershell", undefined, fabrica), lineaSistemaLider(plat, "powershell"));
    assert.equal(recordatorioLiderPostCompact(plat, { avances: true, reglas: fabrica }), recordatorioLiderPostCompact(plat, { avances: true }));
  }
  // Y ésa es la de siempre, armada a mano.
  assert.equal(
    lineaSistemaLider("win32", "powershell", { delegar: true, avances: true }, fabrica),
    `${lineaChat("win32")} ${lineaCache("win32")} ${LINEA_DELEGAR} ${LINEA_AVANCES} ${lineaTerminalAgentes("win32", "powershell")}`,
  );
  assert.equal(await gemini(fabrica), await prefacioGemini(entrada));
  assert.equal(await prefacioDsh({ ...entrada, motor: "codex", reglas: fabrica }), await prefacioDsh({ ...entrada, motor: "codex" }));
});

const gemini = (reglas: ReturnType<typeof reglasDeLinea>) => prefacioGemini({ ...entrada, reglas });

test("una regla propia prendida entra en la línea; una apagada no; los textos cambiados reemplazan a los de fábrica", async () => {
  const r = rutas();
  await guardarReglas({ mias: [mia("uno", "Nunca borres nada\nsin preguntar"), mia("dos", "Apagada", false)], fabrica: { cache: { texto: "Caché mía." }, avances: { texto: "Avisame poco." } } }, r.reglas, r.modelos);
  const reglas = reglasDeLinea(leerReglas(r.reglas));
  const linea = lineaSistemaLider("linux", "powershell", { delegar: true, avances: true }, reglas);
  assert.equal(linea, `${lineaChat("linux")} Caché mía. ${LINEA_DELEGAR} Avisame poco. Reglas propias de la persona: Nunca borres nada sin preguntar.`);
  // Un líder sin extra (local u Ollama) también las recibe.
  assert.match(lineaSistemaLider("linux", "powershell", undefined, reglas), /Nunca borres nada sin preguntar\.$/);
  for (const p of [await gemini(reglas), recordatorioLiderPostCompact("linux", { avances: true, reglas })]) {
    assert.match(p, /Avisame poco\./);
    assert.match(p, /Reglas propias de la persona: Nunca borres nada sin preguntar\./);
    assert.ok(!p.includes("Apagada") && !p.includes(LINEA_AVANCES));
  }
  await guardarReglas({ fabrica: { cache: { activa: false } } }, r.reglas, r.modelos);
  assert.ok(!lineaSistemaLider("linux", "powershell", undefined, reglasDeLinea(leerReglas(r.reglas))).includes("Caché mía"));
});

test("en Windows lo escrito no lleva comillas dobles ni % (cmd.exe no los admite)", async () => {
  const r = rutas();
  await guardarReglas({ mias: [mia("uno", 'Decí "listo" al 100%')] }, r.reglas, r.modelos);
  const linea = lineaSistemaLider("win32", "gitbash", undefined, reglasDeLinea(leerReglas(r.reglas)));
  assert.ok(linea.endsWith("Decí 'listo' al 100％."), linea);
});

test("se valida todo lo que entra y lo rechazado no escribe nada", async () => {
  const r = rutas();
  const malos: unknown[] = [
    null,
    [],
    { otra: 1 },
    { fabrica: { delegar: { activa: false } } },
    { fabrica: { cache: { activa: "no" } } },
    { fabrica: { cache: { color: 1 } } },
    { fabrica: { cache: { texto: 3 } } },
    { mias: {} },
    { mias: Array.from({ length: MIAS_MAX + 1 }, (_, i) => mia(`r${i}`, "x")) },
    { mias: [mia("Mal Id", "x")] },
    { mias: [mia("cache", "x")] },
    { mias: [mia("a", "x"), mia("a", "y")] },
    { mias: [{ ...mia("a", "x"), titulo: "t".repeat(TITULO_MAX + 1) }] },
    { mias: [mia("a", "x".repeat(TEXTO_MAX + 1))] },
    { mias: [{ ...mia("a", "x"), de_mas: 1 }] },
    { mias: [{ id: "a", titulo: "t", texto: "x" }] },
  ];
  for (const m of malos) await assert.rejects(guardarReglas(m, r.reglas, r.modelos), /main\.modelosForma/, JSON.stringify(m)?.slice(0, 80));
  assert.equal(existsSync(r.reglas), false);
  assert.equal(validarCambio({ mias: [mia("a", "uno\r\n\ndos\u2028tres")] }).mias![0]!.texto, "uno dos tres");
  await guardarReglas({ mias: Array.from({ length: MIAS_MAX }, (_, i) => mia(`r-${i}`, "x".repeat(TEXTO_MAX))) }, r.reglas, r.modelos);
  assert.equal(leerReglas(r.reglas).mias.length, MIAS_MAX);
});

test("el archivo: 600, `texto: null` vuelve al de fábrica y uno roto se lee vacío sin pisarlo", async () => {
  const r = rutas();
  await guardarReglas({ fabrica: { cache: { texto: "otra" } } }, r.reglas, r.modelos);
  if (process.platform !== "win32") assert.equal(statSync(r.reglas).mode & 0o777, 0o600);
  await guardarReglas({ fabrica: { cache: { texto: null } } }, r.reglas, r.modelos);
  assert.equal(leerReglas(r.reglas).cache.texto, undefined);
  writeFileSync(r.reglas, "{roto");
  assert.deepEqual(leerReglas(r.reglas), { cache: {}, avances: {}, mias: [] });
  assert.equal(readFileSync(r.reglas, "utf8"), "{roto");
});

test("el prendido de avances es `avances_vivo` de modelos.json, sin tocar lo demás", async () => {
  const r = rutas();
  writeFileSync(r.modelos, JSON.stringify({ version: 1, excluir: ["haiku"] }));
  await guardarReglas({ fabrica: { avances: { activa: false } } }, r.reglas, r.modelos);
  assert.deepEqual(JSON.parse(readFileSync(r.modelos, "utf8")), { version: 1, excluir: ["haiku"], avances_vivo: false });
  assert.equal(existsSync(r.reglas), false, "el prendido no se guarda dos veces");
  await guardarReglas({ fabrica: { avances: { activa: true } } }, r.reglas, r.modelos);
  assert.deepEqual(JSON.parse(readFileSync(r.modelos, "utf8")), { version: 1, excluir: ["haiku"] });
  const vista = reglasVista(leerReglas(r.reglas), "linux", false);
  assert.deepEqual(vista.map((x) => [x.id, x.activa, x.mia, x.texto === x.textoFabrica]), [["cache", true, false, true], ["avances", false, false, true]]);
});

test("con la forma propia o ninguna el líder no carga la skill de Trama ni se la nombran; la guía sigue en la línea", async () => {
  assert.deepEqual(["propia", "ninguna", "trama", undefined].map((m) => skillsFueraPorModo(m).length), [1, 1, 0, 0]);
  const dir = path.join(tmp, "cfg");
  const s = JSON.parse(readFileSync(settingsLider("{}", dir, ["otra"], skillsFueraPorModo("propia"))!, "utf8"));
  assert.deepEqual(s.skillOverrides, { otra: "name-only", "trama-orquestar": "off" });
  assert.equal(settingsLider("{}", dir, [], skillsFueraPorModo("trama")), "{}");
  for (const modo of ["propia", "ninguna"] as const) {
    const p = await prefacioGemini({ ...entrada, orquestacion: { modo } });
    assert.ok(!p.includes("Si tenés el skill"));
    assert.ok(p.includes(lineaCache("linux")), "el archivo de la guía sigue instalado");
  }
  assert.match(await prefacioGemini(entrada), /Si tenés el skill `trama-orquestar`/);
});

test("un `base` desmedido o repetido se rechaza sin escribir nada", async () => {
  const r = rutas();
  const vista = reglasVista(leerReglas(r.reglas), "linux", true);
  const cambio = { fabrica: { cache: { activa: false } } };
  const muchas = [...vista, ...Array.from({ length: MIAS_MAX + 1 }, (_, i) => ({ ...mia(`m-${i}`, "x"), mia: true }))];
  const repetida = [...vista, vista[0]];
  const enorme = vista.map((x) => (x.id === "cache" ? { ...x, texto: "x" + "\n".repeat(100_000) } : x));
  for (const base of [muchas, repetida, enorme]) await assert.rejects(guardarReglas(cambio, r.reglas, r.modelos, "linux", base, true), /main\.modelosForma/);
  assert.throws(() => validarCambio({ mias: [mia("uno", "x" + "\n".repeat(100_000))] }), /main\.modelosForma/);
  assert.equal(existsSync(r.reglas), false);
});
