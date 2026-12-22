// Una pregunta abierta del tablero se contesta SÓLO tocando una opción o escribiendo en el campo propio de su tarjeta: un mensaje común
// de la caja del chat es un mensaje y no escribe ninguna respuesta en el tablero (antes `responderConTexto` guardaba lo de la caja como
// respuesta del item). Renderiza `PreguntasDelChat` de verdad (servidor de React, efectos capturados) con un tablero de mentira.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { transformSync } from "esbuild";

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

Object.assign(globalThis, { window: globalThis, matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }), location: { search: "", hash: "" }, document: { documentElement: {}, addEventListener() {}, removeEventListener() {}, getElementsByClassName: () => [], hidden: false, visibilityState: "visible" } });
const react = createRequire(import.meta.url)("react");
react.useSyncExternalStore = (_suscribir: unknown, leer: () => unknown) => leer();
// Los efectos no corren en el render de servidor: se juntan para correrlos después, como hace el navegador al montar.
const efectos: (() => unknown)[] = [];
react.useEffect = (fn: () => unknown) => void efectos.push(fn);

const { renderToStaticMarkup } = await import("react-dom/server");
const { createElement: h } = await import("react");
const { validar } = await import("../src/datos/tablero.ts");
const { desdeItem } = await import("../src/datos/pendientes.ts");
const { tarjetaDeItem } = await import("../src/hilo/preguntas-logica.ts");
const { fuenteTablero } = await import("../src/datos/fuenteTablero.ts");
const Preguntas = await import("../src/hilo/Preguntas.tsx");

const item = () => {
  const crudo = { id: 41, columna: "espera-dueno", proyecto: "demo", titulo: "¿Qué canal se apaga primero?", detalle: "", prueba: "", origen: "jefe", clave: "", creado: "2026-12-01T10:00:00Z", tocado: "2026-12-01T10:00:00Z", tipo: "pregunta", opciones: [{ id: "a", texto: "El de correo" }, { id: "b", texto: "El de chat" }], por_defecto: "a", contexto: "" };
  const t = validar({ version: 1, vista: { columnas: { "espera-dueno": [crudo], "en-curso": [], ideas: [], bandeja: [], hecho: [] }, proyectos: [] }, hecho: [], proyectos: [], pospuestosLista: [], aviso: null });
  return desdeItem(t.columnas["espera-dueno"][0]);
};

/** Dibuja la pila de preguntas del chat y devuelve lo que el chat tiene a mano: las tarjetas y lo que la caja llama al mandar. */
function montar(sid: string, alMandar: (t: string) => void) {
  efectos.length = 0;
  const tarjeta = tarjetaDeItem(item());
  let lugares: Map<string, { props: { children: { props: Record<string, any> } } }[]> | null = null;
  const Raiz = () => {
    const el = (Preguntas.PreguntasDelChat as any)({ sid, tandas: [], abiertas: [tarjeta], posiciones: new Map(), alMandar, children: () => null });
    lugares = el.props.value;
    return null;
  };
  renderToStaticMarkup(h(Raiz));
  for (const e of efectos) e();
  const filas = [...lugares!.values()].flat();
  return { tarjeta: filas[0].props.children.props, lugares };
}

test("con una pregunta abierta, un mensaje común de la caja no escribe ninguna respuesta en el tablero; tocar una opción sí", async () => {
  const guardadas: unknown[] = [];
  const original = fuenteTablero.responder;
  fuenteTablero.responder = (id: number, r: unknown) => (guardadas.push([id, r]), Promise.resolve()) as Promise<void>;
  try {
    const avisos: string[] = [];
    const { tarjeta } = montar("lider-1", (x) => avisos.push(x));
    // Lo que hace la caja al mandar un mensaje: con el código anterior pasaba por `responderConTexto` y se guardaba como respuesta.
    (Preguntas as any).responderConTexto?.("lider-1", "Un mensaje cualquiera para el líder");
    assert.deepEqual(guardadas, []);
    // Tocar una opción sí contesta, y avisa al líder.
    tarjeta.alElegir(tarjeta.t.opciones[1]);
    await new Promise((r) => setTimeout(r, 0));
    assert.deepEqual(guardadas, [[41, { tipo: "pregunta", opcion: "b", siAbierta: true }]]);
    assert.equal(avisos.length, 1);
  } finally {
    fuenteTablero.responder = original;
  }
});

test("escribir en el campo propio de la tarjeta contesta esa pregunta; un texto vacío no", async () => {
  const guardadas: unknown[] = [];
  const original = fuenteTablero.responder;
  fuenteTablero.responder = (id: number, r: unknown) => (guardadas.push([id, r]), Promise.resolve()) as Promise<void>;
  try {
    const { tarjeta } = montar("lider-2", () => {});
    assert.ok(tarjeta.campo, "la tarjeta del chat tiene su campo propio");
    tarjeta.campo.escribir("   ");
    tarjeta.campo.escribir("Los dos, de a poco");
    await new Promise((r) => setTimeout(r, 0));
    assert.deepEqual(guardadas, [[41, { tipo: "pregunta", texto: "Los dos, de a poco", siAbierta: true }]]);
  } finally {
    fuenteTablero.responder = original;
  }
});
