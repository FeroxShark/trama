// La vista abierta de un worker remoto (docs/diseno/workers-en-otra-maquina.md §7, como el pedazo 13): sin conexión queda
// el estado guardado, el aviso es el de la fila (texto e ícono) y no se ofrece nada que necesite la conexión; una corrida
// local se ve como siempre. Sin DOM: react-dom/server, con un hook para los .tsx y `usePasos` de mentira.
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
    // Sin efectos en el servidor los pasos quedarían «leyendo»: se ponen a mano.
    if (url.endsWith("/src/hilo/usePasos.ts")) return { format: "module", source: "export const usePasos = () => globalThis.pasosFalsos;", shortCircuit: true };
    if (!url.endsWith(".tsx")) return next(url, ctx);
    const { code } = transformSync(readFileSync(fileURLToPath(url), "utf8"), { loader: "tsx", format: "esm", jsx: "automatic", sourcefile: url });
    return { format: "module", source: code, shortCircuit: true };
  },
});

Object.assign(globalThis, { window: globalThis, addEventListener() {}, removeEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }), location: { search: "", hash: "" }, document: { documentElement: { style: { setProperty() {}, removeProperty() {} }, dataset: {}, setAttribute() {}, removeAttribute() {} }, addEventListener() {}, removeEventListener() {}, getElementsByClassName: () => [], hidden: false, visibilityState: "visible" } });
// En el servidor no hay suscripción: se lee el valor. `suscribirUnaVez` la enciende un momento para que el almacén de
// máquinas se enganche a la fuente falsa de abajo.
let suscribirUnaVez = false;
createRequire(import.meta.url)("react").useSyncExternalStore = (suscribir: (f: () => void) => () => void, leer: () => unknown) => {
  if (suscribirUnaVez) suscribir(() => {})();
  return leer();
};

const { renderToStaticMarkup } = await import("react-dom/server");
const { createElement: h } = await import("react");
const { cambiarIdioma } = await import("../src/i18n/index.ts");
const { fuente } = await import("../src/datos/fuente.ts");
const { vistaDe } = await import("../src/datos/pasos.ts");
type Maquinas = import("../src/datos/fuente.ts").Maquinas;
type EstadoMaquina = import("../src/datos/fuente.ts").EstadoMaquina;
type Hilo = import("../src/datos/contrato.ts").Hilo;

let emitir: (m: Maquinas) => void = () => {};
fuente.alCambiarMaquinas = (fn) => {
  emitir = fn;
  return () => {};
};
fuente.maquinas = () => new Promise<Maquinas>(() => {});

const { useMaquinas } = await import("../src/maquinas.ts");
suscribirUnaVez = true;
renderToStaticMarkup(h(function Armar() {
  useMaquinas();
  return null;
}));
suscribirUnaVez = false;
cambiarIdioma("es");

const { Vista } = await import("../src/hilo/Vista.tsx");

/** La laptop mirando a la PC, en el estado que se pida. */
const pc = (estado: EstadoMaquina) => emitir({ esta: { id: "laptop", nombre: "Laptop" }, otras: [{ id: "pc", nombre: "PC", estado }] });

const hilo = (over: Partial<Hilo> = {}): Hilo =>
  ({
    id: "pc:c-1", proyecto: "trama", tarea: "migrar el índice", modelo: "claude-sonnet-5-5", effort: "high", origen: "jefe",
    jefe: "Líder", jefe_id: "sid-laptop", jefe_maquina: "laptop", maquina: "pc", sigue_de: null, estado: "trabajando", en_cola: false,
    inicio: 1_790_000_000, duracion_s: null, puesto: "trama@2", rama: "pa/trama/x", commits: 2, decision: null, decision_nada: null,
    resultado: null, archivado: null, leer: false, cache_vence: null, cache_ttl_s: null, cache_frio: null, ...over,
  }) as unknown as Hilo;
/** Una corrida local: la fila no trae máquina. */
const local = (over: Partial<Hilo> = {}) => hilo({ id: "c-2", maquina: undefined, jefe_maquina: undefined, ...over });

const nada = () => {};
/** La vista abierta: con `pasos`, la de pasos (Worker.tsx); sin transcript, la conversación (Vista.tsx). */
const vista = (x: Hilo, pasos: boolean, estado: Hilo["estado"] = x.estado) => {
  (globalThis as { pasosFalsos?: unknown }).pasosFalsos = pasos
    ? vistaDe({ id: x.id, hay: true, encabezado: { tokens: {}, archivos: [], total: 0, turnos: 1, cache: null, dur: null, tarea: x.tarea }, pasos: [] })
    : null;
  return renderToStaticMarkup(
    h(Vista, {
      h: x, estado, settle: estado === "murio" ? "elegir" : estado === "listo" ? "settle" : null, lider: null, settleLider: null, liderNuevo: false,
      alLiderCreado: nada, alLiderNuevo: nada, alCerrarLider: nada, alSettleLider: nada, barraAbierta: true, alAlternarBarra: nada,
      alCerrar: nada, alPasar: async () => {}, alRetomar: nada,
    }),
  );
};

/** Lo que le pide algo a la máquina del worker: Parar, Pasárselo, Seguir con otro modelo y el Settle. */
const ACCIONES = /data-parar|data-pasar|data-seguir-con|data-cerrar=|data-quitar|data-retomar|data-integrar/;
const OFRECE: [Hilo["estado"], RegExp][] = [["trabajando", /data-parar/], ["decision", /data-pasar/], ["listo", /data-cerrar=|data-quitar|data-integrar/], ["murio", /data-quitar|data-retomar|data-integrar/]];

for (const [donde, pasos] of [["con pasos", true], ["sin transcript", false]] as const) {
  test(`${donde}, conectada: dice en qué máquina corre y conserva sus acciones`, () => {
    pc("conectada");
    for (const [estado, boton] of OFRECE) {
      const v = vista(hilo({ estado }), pasos);
      assert.match(v, /class="maq-m" data-maquina="pc">.*?PC<\/span>/, estado);
      assert.match(v, boton, estado);
      assert.doesNotMatch(v, /sin conexión/i);
    }
  });

  test(`${donde}, sin conexión: queda el estado guardado, el aviso de la fila y ninguna acción`, () => {
    pc("sinConexion");
    for (const [estado] of OFRECE) {
      const v = vista(hilo({ estado }), pasos);
      assert.match(v, /class="maq-m" data-maquina-estado="sinConexion" role="status"><span class="maq" role="img" aria-label="Corre en PC"[^>]*>.*?<\/span>Sin conexión<\/span>/, estado);
      assert.match(v, /class="estado c-/, "el estado guardado");
      assert.doesNotMatch(v, ACCIONES, estado);
    }
  });

  test(`${donde}, conectando y otra versión: no se le manda nada`, () => {
    for (const [estadoMaquina, texto] of [["conectando", "Conectando…"], ["soloLectura", "Otra versión · sólo lectura"]] as const) {
      pc(estadoMaquina);
      for (const [estado] of OFRECE) {
        const v = vista(hilo({ estado }), pasos);
        assert.match(v, new RegExp(`data-maquina-estado="${estadoMaquina}"[^>]*>.*?${texto}</span>`), estado);
        assert.doesNotMatch(v, ACCIONES, estado);
      }
    }
  });

  test(`${donde}, corrida local: queda como hoy`, () => {
    for (const estadoMaquina of ["conectada", "sinConexion"] as const) {
      pc(estadoMaquina);
      for (const [estado, boton] of OFRECE)
        for (const x of [local({ estado }), local({ estado, jefe_maquina: "laptop" })]) {
          const v = vista(x, pasos);
          assert.match(v, boton, estado);
          assert.doesNotMatch(v, /data-maquina-estado|sin conexión/i);
          // `MaquinaMigas` sin `maquina`: la de esta trama, como antes.
          assert.match(v, /class="maq-m" data-maquina="laptop"/);
        }
    }
  });
}
