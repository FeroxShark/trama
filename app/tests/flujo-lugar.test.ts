// El lugar del mapa de flujo: cuándo se abre, cuándo se guarda solo y cuánto mide.
import { test } from "node:test";
import assert from "node:assert/strict";
import { anchoJusto } from "../src/hilo/flujo/flujo-mapa.ts";
import { CHAT_COMODO, DIVISOR, seVe } from "../src/hilo/flujo/flujo-lugar.ts";
import { AIRE, cuentaParaGuardar, FLOTANDO, justoDe, leerElegido, leerFlotando, leerLugar, lugarInicial, medirFlotante, medirFranja, medirLugar, mirar, moverFlotante, TIRA, tocar, vencer } from "../src/hilo/flujo/flujo-lugar-estado.ts";
import type { AristaFlujo, NodoFlujo } from "../src/hilo/flujo/flujo-logica.ts";

test("arranca abierto sólo si la persona lo tenía abierto y hay alguien trabajando", () => {
  assert.equal(seVe(lugarInicial(true, "a", true)), true);
  assert.equal(seVe(lugarInicial(true, "a", false)), false);
  assert.equal(seVe(lugarInicial(false, "a", true)), false);
});

test("al terminar el último espera y se guarda; cuando aparece otro vuelve", () => {
  let e = mirar(lugarInicial(true, "a", true), "a", false);
  assert.equal(seVe(e), true, "todavía se ve cómo terminó");
  assert.equal(cuentaParaGuardar(e, false), true);
  assert.equal(cuentaParaGuardar(e, true), false, "con un detalle abierto o agrandado no se va");
  e = vencer(e);
  assert.equal(seVe(e), false);
  assert.equal(e.abierto, true, "lo que eligió la persona no cambia");
  e = mirar(e, "a", true);
  assert.equal(seVe(e), true);
  assert.equal(cuentaParaGuardar(e, false), false);
});

test("si aparece uno durante la espera, no se guarda", () => {
  const e = mirar(mirar(lugarInicial(true, "a", true), "a", false), "a", true);
  assert.equal(cuentaParaGuardar(e, false), false);
  assert.equal(seVe(vencer(e)), true);
});

test("cerrado a mano no se abre solo, ni en otro chat", () => {
  let e = tocar(lugarInicial(true, "a", true));
  assert.equal(seVe(e), false);
  e = mirar(mirar(e, "a", false), "a", true);
  assert.equal(seVe(e), false);
  assert.equal(seVe(mirar(e, "b", true)), false);
});

test("abierto a mano sin nadie trabajando, se queda", () => {
  const e = tocar(lugarInicial(true, "a", false));
  assert.equal(seVe(e), true);
  assert.equal(cuentaParaGuardar(e, false), false);
  assert.equal(seVe(tocar(e)), false);
});

test("cada chat empieza de nuevo y sin cambios no se arma un estado nuevo", () => {
  const e = lugarInicial(true, "a", true);
  assert.equal(mirar(e, "a", true), e);
  const otro = mirar(e, "b", false);
  assert.equal(seVe(otro), false);
  assert.equal(cuentaParaGuardar(otro, false), false, "entrar a un chat quieto no cuenta como que terminó alguien");
  assert.equal(seVe(mirar(otro, "a", true)), true);
});

const base = { total: 1400, justo: 468, elegido: null, u: 1, agrandado: false, plegado: false };

test("mide lo justo, lo elegido o todo lo que puede si está agrandado", () => {
  assert.equal(medirLugar(base).mapa, 468);
  assert.equal(medirLugar({ ...base, elegido: 600 }).mapa, 600);
  assert.equal(medirLugar({ ...base, elegido: 600, u: 1.125 }).mapa, 675, "lo elegido sigue al tamaño de letra");
  assert.equal(medirLugar({ ...base, agrandado: true }).mapa, 1400 - DIVISOR - CHAT_COMODO);
  assert.equal(medirLugar({ ...base, plegado: true }).mapa, 1400 - TIRA - DIVISOR);
});

test("sin lugar al costado no se mete, salvo que el chat esté plegado", () => {
  assert.equal(medirLugar({ ...base, total: 640 }).mapa, 0);
  assert.equal(medirLugar({ ...base, total: 640, agrandado: true }).mapa, 0);
  assert.equal(medirLugar({ ...base, total: 640, plegado: true }).mapa, 640 - TIRA - DIVISOR);
});

test("lo guardado que no es un ancho vuelve a lo justo", () => {
  assert.equal(leerElegido("512"), 512);
  for (const x of [null, "", "x", "-3", "0", "Infinity"]) assert.equal(leerElegido(x), null);
});

test("lo justo cuenta a los que cuelgan de otro ayudante", () => {
  const nodo = (id: string): NodoFlujo => ({ id, tipo: "worker", estado: "run", titulo: id, subtitulo: "", modelo: "", contexto: "", tiempo: "", x: 0, y: 0, w: 1 });
  const flecha = (de: string, a: string): AristaFlujo => ({ id: `${de}-${a}`, de, a, tipo: "run", inversa: false });
  const nodos = ["l", "a", "b"].map(nodo);
  assert.equal(justoDe({ nodos: nodos.slice(0, 1), aristas: [] }), anchoJusto(0));
  assert.equal(justoDe({ nodos, aristas: [flecha("l", "a"), flecha("l", "b")] }), anchoJusto(2));
  assert.ok(justoDe({ nodos, aristas: [flecha("l", "a"), flecha("a", "b")] }) > anchoJusto(2));
});

test("el lugar guardado se respeta y, sin nada o con algo raro, es al costado", () => {
  for (const l of ["costado", "arriba", "flotando"]) assert.equal(leerLugar(l), l);
  for (const x of [null, "", "abajo", "{}"]) assert.equal(leerLugar(x), "costado");
});

const grafoDe = (n: number) => {
  const nodo = (id: string): NodoFlujo => ({ id, tipo: "worker", estado: "run", titulo: id, subtitulo: "", modelo: "", contexto: "", tiempo: "", x: 0, y: 0, w: 1 });
  const ids = Array.from({ length: n }, (_, i) => `w${i}`);
  return { nodos: ["l", ...ids].map(nodo), aristas: ids.map((a): AristaFlujo => ({ id: a, de: "l", a, tipo: "run", inversa: false })) };
};
/** El lugar del chat en 1920x1080, 1440x900 y 1100x700, con la caja de escribir baja y con todo encima. */
const lugares = [[1556, 990], [1076, 810], [736, 610]].flatMap(([ancho, alto]) => [100, 200].map((caja) => ({ ancho: ancho!, alto: alto!, caja, u: 1, agrandado: false, detalle: false })));

test("arriba toma el alto justo y al chat le quedan sus renglones", () => {
  for (const m of lugares)
    for (const n of [0, 1, 3, 9, 20]) {
      const f = medirFranja(grafoDe(n), { ...m, elegido: null });
      assert.ok(m.alto - f.alto - m.caja >= 120, `${n} en ${m.ancho}x${m.alto}`);
      assert.equal(medirFranja(grafoDe(n), { ...m, elegido: 5000 }).alto, f.max);
      assert.equal(medirFranja(grafoDe(n), { ...m, elegido: 10 }).alto, f.min);
    }
  assert.equal(medirFranja(grafoDe(1), { ...lugares[0]!, elegido: null }).alto, 46 + 180);
  assert.ok(medirFranja(grafoDe(9), { ...lugares[0]!, elegido: null }).alto > 46 + 180);
});

test("flotando no se sale ni tapa la caja de escribir, esté donde esté", () => {
  for (const m of lugares)
    for (const n of [0, 1, 3, 9, 20])
      for (const x of [0, 0.4, 1])
        for (const achicado of [false, true])
          for (const detalle of [false, true]) {
            const c = medirFlotante(grafoDe(n), { ...m, detalle }, { x, y: 1 - x, achicado });
            assert.ok(c.x >= AIRE && c.y >= AIRE && c.x + c.w <= m.ancho - AIRE + 1 && c.y + c.h <= m.alto - m.caja - AIRE + 1, JSON.stringify({ n, m, c }));
          }
});

test("flotando recuerda dónde quedó y lo guardado roto vuelve abajo a la derecha", () => {
  const m = lugares[0]!;
  const c = medirFlotante(grafoDe(3), m, FLOTANDO);
  const f = moverFlotante(FLOTANDO, c, 200, 90);
  const otra = medirFlotante(grafoDe(3), m, leerFlotando(JSON.stringify(f)));
  assert.deepEqual([otra.x, otra.y], [200, 90]);
  assert.deepEqual(moverFlotante(FLOTANDO, c, -900, 9000), { x: 0, y: 1, achicado: false });
  for (const x of [null, "", "{", "3", '{"x":7,"y":"a"}']) assert.deepEqual(leerFlotando(x), FLOTANDO);
});
