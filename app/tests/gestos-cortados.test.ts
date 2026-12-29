// Lo que pasa cuando un gesto o un reloj se corta a mitad: otro dedo, un aviso del sistema, la ventana escondida, el teléfono girado o la
// vista que se va. Monta los componentes de verdad sobre `mini-dom.ts`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { correrCuadros, documento, emitir, esconder, girar, medios, micro, montar, Nodo, ventana } from "./mini-dom.ts";
import { marcasDeMensajes } from "../electron/marcas-chat.ts";
import type { Mensaje } from "../src/datos/contrato.ts";

const marcas: ((v: unknown) => void)[] = [];
const salidas: ((v: unknown) => void)[] = [];
Object.assign(globalThis, {
  hilos: {
    lider: { marcas: () => new Promise((ok) => marcas.push(ok)) },
    tareaSalida: () => new Promise((ok) => salidas.push(ok)),
  },
});

const { createElement: h, useRef, useState } = await import("react");
const { Salida } = await import("../src/hilo/Fondo.tsx");
const { HojaCelular } = await import("../src/hilo/HojaCelular.tsx");
const { GraficoElegir } = await import("../src/paneles/orq/GraficoElegir.tsx");
const { LugarFlujo } = await import("../src/hilo/flujo/LugarFlujo.tsx");
const { useAdjuntar } = await import("../src/hilo/Adjuntar.tsx");
const { SALIDA_MS } = await import("../src/hilo/MenuClip.tsx");
const { Llegada } = await import("../src/hilo/avisos-llegada.ts");
const { Rayitas } = await import("../src/hilo/Rayitas.tsx");
const { turnos } = await import("../src/hilo/turnos.ts");

const div = (clase: string, en: Nodo = documento.body, caja = { left: 0, top: 0, width: 0, height: 0 }) => {
  const n = en.appendChild(documento.createElement("div"));
  n.className = clase;
  n.caja = caja;
  return n;
};
/** Los de los módulos, que quedan puestos siempre. */
const deBase = documento.cuantos("visibilitychange");
const toque = (identifier: number, clientY: number, clientX = 100) => ({ identifier, clientX, clientY });

test("salida de fondo: esconder y mostrar con un pedido en vuelo no abre otro bucle, y con el reloj andando no lo deja muerto", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const v = await montar(h(Salida, { ruta: "/x", que: "algo" }));
  const contestar = async () => {
    for (const r of salidas.splice(0)) r({ texto: "hola", recortado: false });
    await micro();
  };
  assert.equal(salidas.length, 1);
  esconder(true);
  esconder(false);
  await micro();
  assert.equal(salidas.length, 1, "un solo pedido en vuelo");
  await contestar();
  t.mock.timers.tick(2000);
  await micro();
  assert.equal(salidas.length, 1, "un solo bucle");
  await contestar();
  // Con el reloj andando: escondida vence sin leer, y al volver lee en el acto.
  esconder(true);
  t.mock.timers.tick(10_000);
  await micro();
  assert.equal(salidas.length, 0);
  esconder(false);
  await micro();
  assert.equal(salidas.length, 1, "al volver sigue");
  v.sacar();
  await contestar();
  t.mock.timers.tick(10_000);
  await micro();
  assert.equal(salidas.length, 0);
  assert.equal(documento.cuantos("visibilitychange"), deBase);
});

test("hoja del celular: otro dedo no la corta, el corte del sistema no la empuja y se puede volver a agarrar", async () => {
  const hilo = div("hilo");
  let cierres = 0;
  const v = await montar(h(HojaCelular, { abierta: true, clave: "a", nombre: "hoja", cabecera: "x", alCerrar: () => void cierres++, children: h("p", null, "y") }), div("", hilo));
  correrCuadros(300);
  const cab = hilo.querySelector(".hoja-cab")!;
  const hoja = cab.closest("[role=dialog]")!;
  hoja.caja = { left: 0, top: 0, width: 400, height: 500 };
  const y = () => Number(/, (-?[\d.]+)px/.exec(hoja.style.transform ?? "")?.[1] ?? 0);
  assert.equal(y(), 0);

  // Desde el contenido.
  const cuerpo = hoja.lastElementChild!;
  emitir(cuerpo, "touchstart", { touches: [toque(1, 100)] });
  emitir(cuerpo, "touchmove", { touches: [toque(1, 120)] });
  emitir(cuerpo, "touchmove", { touches: [toque(1, 160)] });
  assert.equal(y(), 40);
  emitir(cuerpo, "touchstart", { touches: [toque(1, 160), toque(2, 300)] });
  emitir(cuerpo, "touchmove", { touches: [toque(1, 170), toque(2, 300)] });
  assert.equal(y(), 50, "el segundo dedo apoyado no la frena");
  emitir(cuerpo, "touchend", { touches: [toque(1, 170)], changedTouches: [toque(2, 300)] });
  emitir(cuerpo, "touchmove", { touches: [toque(1, 175)] });
  assert.equal(y(), 55, "ni al levantarse");
  // El sistema la corta después de un tirón: vuelve, sin seguir para abajo.
  emitir(cuerpo, "touchmove", { touches: [toque(1, 215)] });
  assert.equal(y(), 95);
  emitir(cuerpo, "touchcancel", { touches: [], changedTouches: [toque(1, 215)] });
  await new Promise((ok) => setImmediate(ok));
  correrCuadros();
  assert.ok(y() <= 95, `sin envión hacia abajo (${y()})`);
  correrCuadros(300);
  assert.equal(cierres, 0);

  // Desde la cabecera.
  emitir(cab, "pointerdown", { pointerId: 7, clientY: 100 });
  emitir(cab, "pointermove", { pointerId: 7, clientY: 130 });
  const antes = y();
  emitir(cab, "pointermove", { pointerId: 8, clientY: 400 });
  assert.equal(y(), antes, "otro dedo no la mueve");
  emitir(cab, "pointerup", { pointerId: 8, clientY: 400 });
  emitir(cab, "pointermove", { pointerId: 7, clientY: 140 });
  assert.equal(y(), antes + 10, "ni la suelta");
  // Escondida con el dedo puesto: se suelta sola, y el que sigue la agarra.
  esconder(true);
  esconder(false);
  emitir(cab, "pointermove", { pointerId: 7, clientY: 300 });
  assert.ok(y() <= antes + 10);
  emitir(cab, "pointerdown", { pointerId: 9, clientY: 100 });
  const base = y();
  emitir(cab, "pointermove", { pointerId: 9, clientY: 120 });
  assert.ok(Math.abs(y() - base - 20) < 0.01);
  emitir(cab, "pointercancel", { pointerId: 9, clientY: 120 });
  assert.equal(cierres, 0);
  v.sacar();
  hilo.remove();
});

test("gráfico de elegir modelo: el segundo dedo que se levanta no corta el arrastre del primero", async () => {
  const punto = (effort: string, costo: number, inteligencia: number) => ({ effort, costo, inteligencia, porSemana: null, preliminar: false });
  const linea = { base: "uno", plan: null, puntos: [punto("low", 1, 40), punto("medium", 3, 50), punto("high", 9, 60)] };
  const elegidos: string[] = [];
  function Prueba() {
    const [effort, setEffort] = useState("low");
    const alElegir = (_: string, e: string) => (elegidos.push(e), setEffort(e));
    return h(GraficoElegir, { lineas: [{ linea, nombre: "Uno", empresa: "x", forma: "circulo", tono: 0, fija: true, effort: "low" }], medida: "relativo", activo: { base: "uno", effort }, alElegir, rotulo: () => "r", dicho: "d" } as never);
  }
  // El ancho se lee al montar: todo `div` nuevo mide 400.
  const crear = documento.createElement;
  documento.createElement = (x) => Object.assign(crear.call(documento, x), { caja: { left: 0, top: 0, width: 400, height: 200 } });
  const v = await montar(h(Prueba));
  documento.createElement = crear;
  const svg = v.en.querySelector("svg")!;
  svg.caja = { left: 0, top: 0, width: 400, height: 248 };
  const dedo = (tipo: string, pointerId: number, clientX: number) => emitir(svg, tipo, { pointerId, clientX, clientY: 100, isPrimary: pointerId === 1 });
  dedo("pointerdown", 1, 60);
  dedo("pointermove", 1, 200);
  const antes = elegidos.length;
  dedo("pointerdown", 2, 300);
  dedo("pointerup", 2, 300);
  dedo("pointercancel", 2, 300);
  dedo("pointermove", 1, 390);
  assert.ok(elegidos.length > antes, "el primero sigue eligiendo");
  assert.equal(elegidos.at(-1), "high");
  dedo("pointerup", 1, 390);
  const fin = elegidos.length;
  dedo("pointermove", 1, 60);
  assert.equal(elegidos.length, fin, "suelto ya no elige");
  v.sacar();
});

test("divisor del mapa: cada puntero lo suyo, y otro que baja no deja oyentes del anterior", async () => {
  const guardado = new Map<string, string>();
  Object.assign(globalThis, { localStorage: { getItem: (k: string) => guardado.get(k) ?? null, setItem: (k: string, x: string) => void guardado.set(k, x), removeItem: (k: string) => void guardado.delete(k) } });
  const crear = documento.createElement;
  documento.createElement = (x) => Object.assign(crear.call(documento, x), { caja: { left: 0, top: 0, width: 1600, height: 900 } });
  const v = await montar(
    h(LugarFlujo, { clave: "a", ve: true, lugar: "costado", grafo: null, detalle: false, justo: () => 500, agrandado: false, plegado: false, alPlegar() {}, alEntrar() {}, chat: "chat", mapa: () => "mapa" } as never),
  );
  documento.createElement = crear;
  const divisor = v.en.querySelector("[role=separator]")!;
  const va = () => Number(divisor.getAttribute("aria-valuenow"));
  const base = ventana.cuantos("pointermove");
  const mover = (pointerId: number, clientX: number) => v.yaMismo(() => void emitir(ventana, "pointermove", { pointerId, clientX, clientY: 0 }));
  const inicio = va();
  emitir(divisor, "pointerdown", { pointerId: 1, clientX: 1000, clientY: 0 });
  mover(1, 960);
  const corrido = va();
  assert.notEqual(corrido, inicio);
  mover(2, 700);
  assert.equal(va(), corrido, "otro puntero no lo mueve");
  emitir(ventana, "pointerup", { pointerId: 2 });
  assert.equal(ventana.cuantos("pointermove"), base + 1, "ni lo suelta");
  v.yaMismo(() => void emitir(divisor, "pointerdown", { pointerId: 2, clientX: 960, clientY: 0 }));
  assert.equal(ventana.cuantos("pointermove"), base + 1, "el que baja reemplaza al anterior");
  assert.ok([...guardado.values()].length, "y lo del anterior queda guardado");
  esconder(true);
  esconder(false);
  assert.equal(ventana.cuantos("pointermove"), base);
  assert.equal(ventana.cuantos("pointerup"), 0);
  assert.equal(ventana.cuantos("pointercancel"), 0);
  v.sacar();
});

test("pegar una imagen y cerrar la caja: entra en el acto, una sola vez y sin dejar el reloj", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  medios.angosto = medios.tactil = true;
  const foto = new File(["x"], "a.png", { type: "image/png" });
  const entraron: File[][] = [];
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: { permissions: { query: async () => ({ state: "granted" }) }, clipboard: { read: async () => [{ types: ["image/png"], getType: async () => foto }] } },
  });
  let clip!: ReturnType<typeof useAdjuntar>;
  function Prueba() {
    clip = useAdjuntar({ alElegir: (fs) => void entraron.push(fs) });
    return null;
  }
  const pegar = async () => {
    const v = await montar(h(Prueba));
    v.yaMismo(() => (clip.boton(16, 2) as any).props.onClick({ detail: 1 }));
    await micro();
    v.yaMismo(() => (clip.menu as any).props.alPegar());
    return v;
  };
  let v = await pegar();
  assert.equal(entraron.length, 0, "espera a que baje el menú");
  t.mock.timers.tick(SALIDA_MS);
  assert.equal(entraron.length, 1);
  v.sacar();
  await micro();
  assert.equal(entraron.length, 1);
  v = await pegar();
  v.sacar();
  await micro();
  assert.equal(entraron.length, 2, "no se pierde");
  t.mock.timers.tick(SALIDA_MS * 2);
  assert.equal(entraron.length, 2, "ni entra dos veces");
});

test("avisos que llegan en pleno vuelo: el número que suman se va con el vuelo", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const medida = { left: 10, top: 10, width: 100, height: 40 };
  const chat = div("", documento.body, medida);
  const zona = div("conv-zona", chat, medida);
  const escena = div("lt", div("lt-panel", div("compo", chat, medida), medida), medida);
  escena.dataset.fase = "fuera";
  const logo = div("", escena, medida);
  logo.setAttribute("data-lt-agarra", "");
  const crear = documento.createElement;
  documento.createElement = (x) => Object.assign(crear.call(documento, x), { caja: medida });
  const aviso = (llave: string) =>
    montar(
      h(Llegada, { texto: "llegó", llega: { sid: "s", llave, n: 1, sinVer: false, vuela: true, cuantos: 1, abajo: true }, children: h("div", { className: "av-fila", "data-n": "ok" }, h("i", { "data-av-marca": "" })) }),
      div("", zona, medida),
    );
  const vs = [];
  for (const l of ["a", "b", "c"]) vs.push(await aviso(l));
  documento.createElement = crear;
  const num = logo.querySelector(".av-llevo")!;
  assert.equal(num.textContent, "3");
  vs[0]!.sacar();
  // Sin `assert.equal`: al fallar compararía el árbol entero, con sus vueltas, y se come la memoria de la máquina.
  assert.ok(logo.querySelector(".av-llevo") === null, "no queda el número suelto en el logo");
  assert.ok(num.animaciones.every((a) => a.cortada));
  for (const v of vs.slice(1)) v.sacar();
  chat.remove();
});

test("rayitas: al girar el teléfono con el dedo puesto entra lo que había llegado, y al esconder la ventana el dial no queda pegado", async () => {
  medios.angosto = medios.tactil = true;
  const yo = (i: number): Mensaje => ({ i, rol: "user", texto: `Pedido ${i}`, herramientas: [], ts: "2026-12-20T12:00:00.000Z", modelo: null });
  const items = turnos([yo(10), yo(11), yo(12)]);
  const panel = div("", documento.body, { left: 0, top: 0, width: 400, height: 600 });
  const z = div("conv-zona", panel, { left: 0, top: 0, width: 400, height: 600 });
  z.altoRollo = 3000;
  div("conv", z, { left: 200, top: 0, width: 200, height: 3000 });
  const datos = { items, lugares: [], ocupado: false };
  function Prueba() {
    const zona = useRef(z as never);
    return h(Rayitas, { sid: "s", clave: "s", zona, datos, desde: 10, cola: null, alPedirCola: () => null, alIr: async () => null } as never);
  }
  const v = await montar(h(Prueba), div("", panel));
  correrCuadros(4);
  await micro();
  const opciones = () => panel.querySelectorAll(".ray-i").length;
  const dial = () => panel.querySelectorAll("[role=option]").length && !!panel.querySelector(".ray-dial");
  const agarrar = (pointerId: number) => {
    emitir(z, "pointerdown", { pointerId, clientX: 395, clientY: 200 });
    v.yaMismo(() => void emitir(z, "pointermove", { pointerId, clientX: 395, clientY: 230 }));
    v.yaMismo(() => correrCuadros());
  };
  agarrar(1);
  assert.ok(dial(), "el dedo agarra la barra");
  esconder(true);
  esconder(false);
  await micro();
  assert.ok(!dial(), "escondida se suelta");

  agarrar(2);
  assert.ok(dial());
  const antes = opciones();
  for (const ok of marcas.splice(0)) ok({ mensajes: marcasDeMensajes(Array.from({ length: 10 }, (_, i) => yo(i)), { limpiar: (m) => m, abierta: () => false }), decisiones: [] });
  await micro();
  assert.equal(opciones(), antes, "con el dedo puesto la barra no cambia de largo");
  v.yaMismo(() => girar(false));
  await micro();
  assert.ok(!dial());
  assert.equal(opciones(), 13, "al girar entran las de antes");
  v.sacar();
  assert.equal(documento.cuantos("visibilitychange"), deBase);
  panel.remove();
});
