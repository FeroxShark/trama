// La cuenta de «se abre» (hilo/abrir-chat/geometria.ts): el renglón de la lista que crece hasta ser el chat, y de vuelta.
import assert from "node:assert/strict";
import { test } from "node:test";
import { aLaVista, agujeros, cuadros, empujes, entre, hueco, puesto, recorte, sinCaja, unir } from "../src/hilo/abrir-chat/geometria.ts";

const fila = { x: 14, y: 362, w: 384, h: 62 };
const chat = { x: 0, y: 0, w: 412, h: 915 };
const radios = { fila: 18, chat: 0 };

test("la superficie sale del renglón exacto y llega al chat entero menos la caja de escribir", () => {
  const hasta = sinCaja(chat, 840);
  assert.deepEqual(hasta, { x: 0, y: 0, w: 412, h: 840 });
  const k = cuadros(unir(fila, hasta), fila, hasta, radios, true);
  assert.equal(k.forma[0]!.clipPath, "inset(362px 14px 416px 14px round 18px)");
  assert.equal(k.forma.at(-1)!.clipPath, "inset(0px 0px 0px 0px round 0px)");
  // Termina transparente: el chat de abajo, dibujado desde el primer cuadro, queda como es.
  for (const capa of [k.fondo, k.color, k.franja]) assert.equal(capa.at(-1)!.opacity, 0);
});

test("sin caja de escribir (o si no se la ve) llega al chat entero", () => {
  assert.deepEqual(sinCaja(chat, null), chat);
  assert.deepEqual(sinCaja(chat, 2000), chat);
});

test("en la computadora crece desde la barra: el marco abarca el renglón de afuera y el panel", () => {
  const renglon = { x: 22, y: 222, w: 392, h: 52 };
  const panel = { x: 444, y: 14, w: 908, h: 740 };
  const marco = unir(renglon, panel);
  assert.deepEqual(marco, { x: 22, y: 14, w: 1330, h: 740 });
  assert.equal(recorte(marco, renglon, 14), "inset(208px 938px 480px 0px round 14px)");
  assert.equal(recorte(marco, panel, 18), "inset(0px 0px 0px 422px round 18px)");
});

test("a la vuelta son los mismos lugares al revés, y la lista y el color del renglón terminan enteros", () => {
  const ida = cuadros(unir(fila, chat), fila, chat, radios, true);
  const vuelta = cuadros(unir(fila, chat), fila, chat, radios, false);
  assert.deepEqual(vuelta.forma, [...ida.forma].reverse());
  assert.equal(vuelta.piezas.at(-1)!.opacity, 1);
  assert.equal(vuelta.color.at(-1)!.opacity, 1);
  assert.equal(vuelta.vidrio.at(-1)!.opacity, 0);
});

const ordenes = (v: unknown) => String(v).replace(/[^A-Z]/g, "");

test("la lista se recorta alrededor de lo que crece, con las mismas órdenes del principio al fin", () => {
  const lista = { x: 0, y: 0, w: 412, h: 915 };
  const enFila = hueco(lista, fila, 840, 18);
  assert.equal(enFila, 'path(evenodd, "M0 0L412 0L412 840L0 840ZM32 362L380 362Q398 362 398 380L398 406Q398 424 380 424L32 424Q14 424 14 406L14 380Q14 362 32 362Z")');
  assert.equal(ordenes(hueco(lista, chat, 2000, 0)), ordenes(enFila));
});

test("a la vuelta el agujero se cierra antes de llegar: abajo de la superficie queda el renglón y no el chat", () => {
  const lista = { x: 0, y: 0, w: 412, h: 915 };
  const k = agujeros(lista, fila, chat, radios, 915, false);
  assert.equal(k.at(-1)!.clipPath, hueco(lista, { ...fila, w: 0, h: 0 }, 915, 0));
  assert.ok((k[1]!.offset as number) > 0.9);
  assert.equal(new Set(k.map((q) => ordenes(q.clipPath))).size, 1);
  assert.deepEqual(entre(fila, chat, 0), fila);
  assert.deepEqual(entre(fila, chat, 1), chat);
});

test("sólo transform, opacity y clip-path", () => {
  for (const ida of [true, false])
    for (const lista of Object.values(cuadros(unir(fila, chat), fila, chat, radios, ida)))
      for (const k of lista) assert.deepEqual(Object.keys(k).filter((p) => !["clipPath", "opacity", "offset"].includes(p)), []);
});

test("el logo y el título terminan sin escala en el lugar de la cabecera y salen del de la fila", () => {
  const cabecera = { x: 56, y: 20, w: 240, h: 20 };
  assert.equal(puesto(cabecera, cabecera, 1), "translate(56px, 20px) scale(1)");
  // Apoyado a la izquierda y centrado a lo alto en el renglón: 20 px de alto a 0,9 son 18, en una caja de 24.
  assert.equal(puesto({ x: 63, y: 374, w: 200, h: 24 }, cabecera, 0.9), "translate(63px, 377px) scale(0.9)");
});

test("los vecinos acompañan los bordes: los de arriba suben y los de abajo bajan", () => {
  assert.deepEqual(empujes(fila, chat), { arriba: -362, abajo: 491 });
});

test("sólo se vuelve hasta el renglón si está a la vista", () => {
  const lista = { x: -412, y: 120, w: 412, h: 720 };
  assert.equal(aLaVista(fila, lista), true);
  assert.equal(aLaVista({ ...fila, y: 40 }, lista), false);
  assert.equal(aLaVista({ ...fila, y: 900 }, lista), false);
  assert.equal(aLaVista({ ...fila, h: 0 }, lista), false);
});
