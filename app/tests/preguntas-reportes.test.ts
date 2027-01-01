// Los cinco reportes sobre las preguntas (diciembre de 2026), cada uno con lo que falla sin su arreglo: texto o respuestas cortadas,
// preguntas que siguen abiertas ya contestadas (desde otro aparato, por el panel de casa, con un corte de red en el medio) y «en camino»
// cuando ya estaba enviado. Lo del motor (dos aparatos, retirar, cerrar) está en preguntas-chat-nucleo.test.ts.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { transformSync } from "esbuild";
import type { EventoLider, Mensaje } from "../src/datos/contrato.ts";
import { conversacionDe } from "../electron/lider-arma.ts";

registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith(".") && !path.extname(spec) && ctx.parentURL?.includes("/src/")) {
      const base = path.join(path.dirname(fileURLToPath(ctx.parentURL)), spec);
      for (const f of [base + ".ts", base + ".tsx", path.join(base, "index.ts")])
        if (existsSync(f)) return next(path.relative(path.dirname(fileURLToPath(ctx.parentURL)), f).replace(/\\/g, "/").replace(/^(?!\.)/, "./"), ctx);
    }
    return next(spec, ctx);
  },
  load(url, ctx, next) {
    if (url.endsWith(".css")) return { format: "module", source: "export default {};", shortCircuit: true };
    if (!url.endsWith(".tsx")) return next(url, ctx);
    const { code } = transformSync(readFileSync(fileURLToPath(url), "utf8"), { loader: "tsx", format: "esm", jsx: "automatic", sourcefile: url });
    return { format: "module", source: code, shortCircuit: true };
  },
});

let emitir: (x: { sid: string; e: EventoLider }) => void = () => {};
let conexion: (ok: unknown) => void = () => {};
/** Lo que el motor tiene abierto, y lo que contesta a una respuesta. */
let abiertos: () => Promise<unknown[]> = async () => [];
let permiso: () => Promise<unknown> = async () => {};
const sinSoltar = () => () => {};
Object.assign(globalThis, {
  window: globalThis,
  requestAnimationFrame: () => 1,
  matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  location: { search: "?fixtures=0", hash: "" },
  document: { documentElement: {}, addEventListener() {}, removeEventListener() {}, getElementsByClassName: () => [], hidden: false, visibilityState: "visible" },
  hilos: {
    hilos: { leer: async () => ({ n: 1, datos: { hilos: [] } }), guardados: async () => null, alCambiar: sinSoltar, alEvento: sinSoltar },
    preferencias: { leer: async () => ({}), cacheVencida: async () => {} },
    conexion: { alCambiar: (fn: typeof conexion) => ((conexion = fn), () => {}) },
    lider: { alEvento: (fn: typeof emitir) => ((emitir = fn), () => {}), pendientes: () => abiertos(), permiso: () => permiso(), revisores: async (ids: string[]) => ids, alCola: sinSoltar, colas: async () => [] },
  },
});
const react = createRequire(import.meta.url)("react");
react.useSyncExternalStore = (_s: unknown, leer: () => unknown) => leer();

const { renderToStaticMarkup } = await import("react-dom/server");
const { createElement: h } = await import("react");
const { cambiarIdioma } = await import("../src/i18n/index.ts");
const { enCurso, suscribir } = await import("../src/hilo/vivo.ts");
const { PreguntasDelChat, TarjetaPregunta } = await import("../src/hilo/Preguntas.tsx");
const { abiertasDelChat, completo, conContestadas, preguntasDeLlamada, tandasPendientes, tarjetaDeDecision, tarjetaDeItem } = await import("../src/hilo/preguntas-logica.ts");
const { colaDe, detDe } = await import("../electron/lider-arma.ts");
const { argvResponder, esperaAlPanel, programarRespuestasDelPanel } = await import("../electron/tablero.ts");
const { desdeItem } = await import("../src/datos/pendientes.ts");
const { validar } = await import("../src/datos/tablero.ts");
const { cabecera } = await import("../src/hilo/bandeja-logica.ts");
const { esperarHasta } = await import("./esperar.ts");
cambiarIdioma("es");

const q = (question: string, options = ["Sí", "No"]) => ({ question, header: "", multiSelect: false, options: options.map((label) => ({ label, description: `Qué pasa con ${label}` })) });
const pedido = (id: string, qs = [q("¿Lo publico?")], mas = {}) => ({ tipo: "permiso" as const, id, herramienta: "AskUserQuestion", detalle: null, plan: null, preguntas: qs, tool_use_id: `toolu_${id}`, ...mas });
const ids = (sid: string) => enCurso(sid).pide.map((p) => p.id);
const LARGA = `¿${"Una pregunta muy larga con todo su porqué ".repeat(70)}y el final?`;

test("cortadas: una tanda larga ya contestada muestra todas las respuestas, no «No se contestó»", () => {
  const qs = [LARGA, ...[1, 2, 3].map((n) => `¿Pregunta ${n}?`)].map((x) => q(x));
  const dicho = "Con mucho detalle, en varios renglones.\n".repeat(60).trim();
  const cli = (inicio: string) => `${inicio}: ${qs.map((x, i) => `"${x.question}"="${i === 1 ? dicho : "Sí"}"`).join(", ")}. Read the answers carefully`;
  const det = detDe({ name: "AskUserQuestion", id: "t", input: { questions: qs } });
  assert.ok(!det.cortado);
  for (const inicio of ["The user answered", "Your questions have been answered"]) {
    const t = preguntasDeLlamada({ ...det, resultado: { texto: colaDe(cli(inicio)), error: false } } as never, "k")!;
    assert.deepEqual(t.preguntas.map((p) => [p.question, p.respuesta, p.descartada]), qs.map((x, i) => [x.question, i === 1 ? dicho : "Sí", false]));
  }
  assert.ok(colaDe("x\n".repeat(5000)).length < 1600, "la salida de cualquier otra herramienta se sigue recortando");
});

const itemDe = (x: object) =>
  desdeItem(validar({ version: 1, vista: { columnas: { "espera-dueno": [{ id: 41, columna: "espera-dueno", proyecto: "demo", titulo: "t", detalle: "", prueba: "", origen: "jefe", clave: "", creado: "2026-12-01T10:00:00Z", tocado: "2026-12-01T10:00:00Z", tipo: "pregunta", opciones: [{ id: "a", texto: "Sí" }], contexto: "", ...x }], "en-curso": [], ideas: [], bandeja: [], hecho: [] }, proyectos: [] }, hecho: [], proyectos: [], pospuestosLista: [], aviso: null } as never).columnas["espera-dueno"][0]);

test("cortadas: la pregunta del tablero y la de un worker llegan enteras a la tarjeta, con las opciones y sus aclaraciones a la vista", () => {
  const t = tarjetaDeItem(itemDe({ titulo: LARGA, detalle: `${"Contexto largo. ".repeat(80)}FIN` }));
  assert.equal(t.pregunta, LARGA);
  assert.match(t.contexto, /FIN$/);
  const w = tarjetaDeDecision("d", `¿Borro la tabla vieja de sesiones? ${"Porque nadie la usa. ".repeat(40)}FIN\n- Sí: se va\n- No: queda`)!;
  assert.match(w.contexto, /FIN$/);
  for (const compacta of [true, false]) {
    const html = renderToStaticMarkup(h(TarjetaPregunta as any, { t: w, n: 1, total: 1, plegada: false, compacta, alPlegar() {}, elegidas: [], ocupada: false, alElegir() {} }));
    assert.match(html, /tp-op-detalle">se va</, "la aclaración va escrita, no en un tooltip");
    assert.match(html, /data-plegado/, "lo largo se pliega con «ver más», no se corta");
  }
});

test("cortadas: lo que contesta la persona en el tablero se guarda entero", () => {
  const largo = "palabra ".repeat(300).trim();
  assert.deepEqual(argvResponder(41, { tipo: "pregunta", texto: largo, siAbierta: true }), ["responder", "41", `--respuesta=${largo}`]);
});

test("siguen abiertas: contestada desde otro aparato mientras acá no había conexión, se va al volver; lo que sigue abierto queda", async () => {
  const sid = "s-red";
  abiertos = async () => [pedido("a"), pedido("b", [q("¿Y esto?")])];
  suscribir(sid, () => {});
  await esperarHasta(() => ids(sid).length === 2);
  abiertos = async () => [pedido("b", [q("¿Y esto?")]), pedido("c", [q("¿Una nueva?")])];
  conexion(false);
  conexion(true);
  await esperarHasta(() => !ids(sid).includes("a"));
  assert.deepEqual(ids(sid), ["b", "c"]);
});

test("siguen abiertas: si se contesta mientras la lista viaja, la lista vieja no la vuelve a abrir", async () => {
  const sid = "s-carrera";
  let entregar: (x: unknown[]) => void = () => {};
  let pedidas = 0;
  abiertos = () => (++pedidas === 1 ? new Promise((r) => (entregar = r)) : Promise.resolve([]));
  suscribir(sid, () => {});
  emitir({ sid, e: pedido("a") });
  emitir({ sid, e: { tipo: "permisoFuera", id: "a" } });
  entregar([pedido("a")]);
  await esperarHasta(() => pedidas === 2);
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(ids(sid), []);
});

test("siguen abiertas: contestar una que ya no estaba no dice «contestaste»; se va la tarjeta y queda el motivo", async () => {
  const sid = "s-otro";
  const p = pedido("a");
  abiertos = async () => [p];
  suscribir(sid, () => {});
  await esperarHasta(() => ids(sid).length === 1);
  abiertos = async () => [];
  permiso = async () => { throw new Error("Eso ya no está abierto"); };
  let lugares: any;
  const Raiz = () => {
    const tandas = tandasPendientes(enCurso(sid).pide);
    lugares = (PreguntasDelChat as any)({ sid, tandas, abiertas: abiertasDelChat(tandas, []), posiciones: new Map(), alMandar() {}, children: () => null }).props.value;
    return null;
  };
  renderToStaticMarkup(h(Raiz));
  const tarjeta = [...lugares.values()].flat()[0].props.children.props;
  tarjeta.alElegir(tarjeta.t.opciones[0]);
  await esperarHasta(() => ids(sid).length === 0);
  assert.equal(enCurso(sid).resultados.toolu_a, undefined, "no se pinta una respuesta que nadie recibió");
});

test("siguen abiertas: la que el líder retiró no se muestra ni frena el envío de las demás de su tanda", () => {
  const qs = [q("¿Una?"), q("¿Dos?")];
  assert.deepEqual(abiertasDelChat([{ id: "a", preguntas: qs, contestadas: {}, retiradas: ["¿Una?"] }], []).map((t) => t.pregunta), ["¿Dos?"]);
  assert.equal(completo(qs, conContestadas(qs, [undefined, { elegidas: ["Sí"], otro: null }], {}, ["¿Una?"])), true);
  assert.equal(completo(qs, conContestadas(qs, [], {}, ["¿Una?"])), false);
});

test("siguen abiertas: lo contestado en el panel de casa se trae solo, y sin nada esperando allá no se lo llama", async () => {
  const vista = (i: object) => ({ columnas: { "espera-dueno": [{ id: 1, tipo: "pregunta", titulo: "t", ...i }] } });
  assert.equal(esperaAlPanel(vista({ panel: "enviado" })), true);
  assert.equal(esperaAlPanel(vista({ panel: "enviado", respuesta: { texto: "sí", fecha: "x" } })), false);
  assert.equal(esperaAlPanel(vista({})), false);
  assert.equal(esperaAlPanel(null), false);
  let traidas = 0;
  let leidas = 0;
  const soltarA = programarRespuestasDelPanel({ hayPanel: () => true, leer: async () => vista({ panel: "enviado" }), traer: async () => void traidas++, cadaMs: 5 });
  await esperarHasta(() => traidas >= 2);
  soltarA();
  const antes = traidas;
  const soltarB = programarRespuestasDelPanel({ hayPanel: () => true, leer: async () => (leidas++, vista({})), traer: async () => void traidas++, cadaMs: 5 });
  await esperarHasta(() => leidas >= 3);
  soltarB();
  assert.equal(traidas, antes);
});

test("siguen abiertas: sin un panel configurado no se lee la vista ni se corre el CLI, y si aparece uno arranca solo", async () => {
  let miradas = 0;
  let leidas = 0;
  let traidas = 0;
  let hay = false;
  const soltar = programarRespuestasDelPanel({
    hayPanel: () => (miradas++, hay), cadaMs: 5, traer: async () => void traidas++,
    leer: async () => (leidas++, { columnas: { "espera-dueno": [{ id: 1, tipo: "pregunta", titulo: "t", panel: "enviado" }] } }),
  });
  await esperarHasta(() => miradas >= 3);
  assert.deepEqual([leidas, traidas], [0, 0]);
  hay = true;
  await esperarHasta(() => traidas >= 1);
  soltar();
});

test("«enviado»: lo que el motor ya tomó dice «Enviado», con o sin otro en cola", () => {
  const base = { enEspera: 0, fallo: false, canal: "turno" as const, paso: null, cortable: true };
  assert.equal(cabecera({ ...base, enCamino: 1 }).titulo, "Enviado");
  assert.equal(cabecera({ ...base, enCamino: 1, enEspera: 2 }).titulo, "Enviado · 2 en cola");
});
