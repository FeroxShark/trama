import { test } from "node:test";
import assert from "node:assert/strict";
import { aLaVista, noLlena, alScroll, anclarFondo, anotar, bajar, seguidor, seguir, type Zona } from "../src/hilo/seguir.ts";
import { pasoActual, turnos } from "../src/hilo/turnos.ts";
import type { Mensaje } from "../src/datos/contrato.ts";

/** Un scroll de mentira: 400 de alto a la vista, el contenido crece con `alto`. */
const zona = (alto: number): Zona & { scrollHeight: number } => ({ scrollTop: 0, scrollHeight: alto, clientHeight: 400 });

test("pegado al fondo, lo que llega lo deja al fondo", () => {
  const z = zona(1000);
  const s = seguidor();
  seguir(z, s);
  assert.equal(z.scrollTop, 1000);
  z.scrollHeight = 1300;
  seguir(z, s);
  assert.equal(z.scrollTop, 1300);
  assert.equal(s.pegado, true);
});

test("que el contenido crezca no suelta: el scroll no se movió", () => {
  const z = zona(1000);
  const s = seguidor();
  bajar(z, s);
  z.scrollTop = 600; // lo que deja el navegador: scrollHeight - clientHeight
  alScroll(z, s);
  z.scrollHeight = 2000;
  alScroll(z, s);
  assert.equal(s.pegado, true);
  seguir(z, s);
  assert.equal(z.scrollTop, 2000);
});

test("Ana sube: deja de seguir; vuelve al final: sigue de nuevo", () => {
  const z = zona(1000);
  const s = seguidor();
  bajar(z, s);
  z.scrollTop = 600;
  alScroll(z, s);
  z.scrollTop = 450;
  alScroll(z, s);
  assert.equal(s.pegado, false);
  z.scrollHeight = 1500;
  seguir(z, s);
  assert.equal(z.scrollTop, 450);
  // Baja, pero no hasta el final: sigue suelto.
  z.scrollTop = 900;
  alScroll(z, s);
  assert.equal(s.pegado, false);
  z.scrollTop = 1100;
  alScroll(z, s);
  assert.equal(s.pegado, true);
  z.scrollHeight = 1800;
  seguir(z, s);
  assert.equal(z.scrollTop, 1800);
});

test("volvió al fondo y llegó contenido antes que el evento scroll: sigue de nuevo", () => {
  const z = zona(1000);
  const s = seguidor();
  bajar(z, s);
  z.scrollTop = 600;
  alScroll(z, s);
  z.scrollTop = 0;
  alScroll(z, s);
  assert.equal(s.pegado, false);
  // Baja al final de lo que hay; antes del `scroll` ya creció: quien avisa primero es el contenido.
  z.scrollTop = 600;
  z.scrollHeight = 1200;
  seguir(z, s);
  assert.equal(s.pegado, true);
  assert.equal(z.scrollTop, 1200);
  // O avisa primero el `scroll`, con el contenido ya crecido: lo mismo.
  z.scrollTop = 0;
  alScroll(z, s);
  assert.equal(s.pegado, false);
  z.scrollTop = 800; // el final de 1200
  z.scrollHeight = 1500;
  alScroll(z, s);
  assert.equal(s.pegado, true);
  // Suelto y a mitad de camino, que crezca no lo pega.
  z.scrollTop = 300;
  alScroll(z, s);
  z.scrollHeight = 1900;
  seguir(z, s);
  assert.equal(s.pegado, false);
  assert.equal(z.scrollTop, 300);
});

test("subió y llegó contenido antes que el evento scroll: no lo arrastra al fondo", () => {
  const z = zona(1000);
  const s = seguidor();
  z.scrollTop = 600;
  alScroll(z, s);
  z.scrollTop = 500;
  z.scrollHeight = 1200;
  seguir(z, s);
  assert.equal(z.scrollTop, 500);
  assert.equal(s.pegado, false);
});

test("el contenido se achica (el navegador recorta el scroll): sigue pegado", () => {
  const z = zona(1000);
  const s = seguidor();
  z.scrollTop = 600;
  alScroll(z, s);
  z.scrollHeight = 900;
  z.scrollTop = 500;
  alScroll(z, s);
  assert.equal(s.pegado, true);
});

/** Un scroll que recorta como el navegador: nunca queda más allá del final. */
function recorta(alto: number, vista: number) {
  let top = 0;
  const z = {
    scrollHeight: alto,
    clientHeight: vista,
    get scrollTop() {
      return (top = Math.min(top, z.scrollHeight - z.clientHeight));
    },
    set scrollTop(v: number) {
      top = Math.max(0, Math.min(v, z.scrollHeight - z.clientHeight));
    },
  };
  return z;
}

test("termina la respuesta: algo se achica y vuelve a crecer en el mismo cuadro, y sigue pegado", () => {
  for (const avisa of [seguir, alScroll]) {
    // Se cierra el trabajo (el navegador recorta el scroll) y enseguida entra la hora: queda a unos píxeles del final.
    const z = recorta(1700, 316);
    const s = seguidor();
    bajar(z, s);
    z.scrollHeight = 1660;
    assert.equal(z.scrollTop, 1344);
    z.scrollHeight = 1686;
    avisa(z, s);
    assert.equal(s.pegado, true);
    assert.equal(z.scrollTop, 1370);
    // Lo mismo con más alto que antes al final, porque a la vez creció la zona (se va la escena de abajo).
    const y = recorta(677, 316);
    const t = seguidor();
    bajar(y, t);
    y.clientHeight = 317;
    y.scrollHeight = 657;
    assert.equal(y.scrollTop, 340);
    y.scrollHeight = 683;
    avisa(y, t);
    assert.equal(t.pegado, true);
    y.scrollHeight = 1686;
    seguir(y, t);
    assert.equal(y.scrollTop, 1369);
  }
});

test("si termina midiendo más que antes, lo que se movió solo tampoco suelta; con la rueda recién girada, sí", () => {
  for (const avisa of [seguir, alScroll]) {
    for (const gesto of [-Infinity, performance.now()]) {
      const z = recorta(677, 316);
      const s = seguidor();
      s.gesto = gesto;
      bajar(z, s);
      z.scrollHeight = 657;
      assert.equal(z.scrollTop, 341);
      z.scrollHeight = 697;
      avisa(z, s);
      assert.equal(s.pegado, gesto === -Infinity);
      assert.equal(z.scrollTop, gesto === -Infinity ? 381 : 341);
    }
  }
});

test("sin rueda ni dedo, un scroll chico con todo del mismo tamaño también suelta (lector de pantalla, búsqueda)", () => {
  const z = recorta(1000, 400);
  const s = seguidor();
  s.gesto = -Infinity;
  bajar(z, s);
  z.scrollTop = 500;
  alScroll(z, s);
  assert.equal(s.pegado, false);
  z.scrollHeight = 1100;
  seguir(z, s);
  assert.equal(z.scrollTop, 500);
});

test("un salto a propósito para arriba suelta aunque algo se achique a la vez", () => {
  const z = recorta(3000, 400);
  const s = seguidor();
  bajar(z, s);
  z.scrollHeight = 2980;
  z.scrollTop = 900;
  alScroll(z, s);
  assert.equal(s.pegado, false);
  assert.equal(z.scrollTop, 900);
});

test("anteponer una página mueve el scroll a propósito: ni suelta ni pega", () => {
  const z = zona(1000);
  const s = seguidor();
  z.scrollTop = 100;
  s.pegado = false;
  s.top = 100;
  z.scrollHeight = 3000;
  z.scrollTop = 2100;
  anotar(z, s);
  assert.equal(s.pegado, false);
  assert.equal(s.top, 2100);
});

/** Con `display: none` (un panel encima) el elemento no mide nada; al volver, el navegador le devuelve su scroll. */
const esconder = (z: Zona) => {
  const antes = { ...z };
  Object.assign(z, { scrollTop: 0, scrollHeight: 0, clientHeight: 0 });
  return (alto: number) => void Object.assign(z, antes, { scrollHeight: alto });
};

test("escondida no mide nada: suelto, al volver sigue donde estaba aunque haya llegado contenido", () => {
  const z = zona(1000);
  const s = seguidor();
  bajar(z, s);
  z.scrollTop = 600;
  alScroll(z, s);
  z.scrollTop = 200; // Ana subió
  alScroll(z, s);
  assert.equal(s.pegado, false);
  const mostrar = esconder(z);
  seguir(z, s); // el ResizeObserver avisa que pasó a medir cero
  alScroll(z, s);
  anotar(z, s);
  assert.equal(s.pegado, false);
  mostrar(1500);
  seguir(z, s);
  assert.equal(z.scrollTop, 200);
  assert.equal(s.pegado, false);
});

test("escondida y pegado: al volver, lo que llegó mientras tanto queda al fondo", () => {
  const z = zona(1000);
  const s = seguidor();
  bajar(z, s);
  const mostrar = esconder(z);
  seguir(z, s);
  assert.equal(s.pegado, true);
  mostrar(1500);
  seguir(z, s);
  assert.equal(z.scrollTop, 1500);
  assert.equal(s.pegado, true);
});

let n = 0;
const el = (texto: string, herramientas: string[], det?: Mensaje["det"]): Mensaje => ({
  i: n++,
  rol: "assistant",
  texto,
  herramientas,
  ts: null,
  modelo: "claude-opus-5-5",
  ...(det ? { det } : {}),
});
const pasos = (ms: Mensaje[]) => {
  const t = turnos(ms).at(-1);
  assert.equal(t?.tipo, "turno");
  return t?.tipo === "turno" ? t.pasos : [];
};

test("el paso en curso: la última herramienta con su descripción", () => {
  n = 0;
  const p = pasoActual(
    pasos([
      el("Miro los workers.", ["Read"]),
      el("", ["Bash"], [{ nombre: "Bash", entrada: { command: "pa --hilos", description: "Check which of the 18 workers finished" }, resultado: null }]),
    ]),
  );
  assert.deepEqual(p, { nombre: "Bash", texto: "Check which of the 18 workers finished", veces: 1 });
});

test("el paso en curso: la misma herramienta repetida se cuenta, y sin herramienta va lo que dijo", () => {
  n = 0;
  assert.deepEqual(pasoActual(pasos([el("Listo el plan.", []), el("", ["Edit", "Edit"])])), { nombre: "Edit", texto: "", veces: 2 });
  n = 0;
  assert.deepEqual(pasoActual(pasos([el("Primero leo todo.\nDespués edito.", []), el("Respuesta", [])])), {
    nombre: null,
    texto: "Primero leo todo.",
    veces: 1,
  });
  assert.equal(pasoActual([]), null);
});

test("anclarFondo: la zona se achica (se despliega la tarjeta); pegado sigue pegado y suelto con el final a la vista no lo tapa", () => {
  // Pegado: al fondo del contenido nuevo.
  const p = { scrollTop: 600, scrollHeight: 1000, clientHeight: 400 };
  const sp = seguidor();
  anotar(p, sp);
  p.clientHeight = 150;
  anclarFondo(p, sp, 400);
  assert.equal(p.scrollTop, 1000);
  assert.equal(sp.pegado, true);
  // Suelto pero a 30 px del final: el último mensaje sigue entero (se corre lo que se achicó) y no se pega.
  const c = { scrollTop: 570, scrollHeight: 1000, clientHeight: 400 };
  const sc = seguidor();
  anotar(c, sc);
  sc.pegado = false;
  c.clientHeight = 150;
  anclarFondo(c, sc, 400);
  assert.equal(c.scrollTop, 820);
  assert.equal(c.scrollHeight - c.scrollTop - c.clientHeight, 30, "la distancia al final no cambió");
  assert.equal(sc.pegado, false);
  // Leyendo más arriba: no salta.
  const l = { scrollTop: 100, scrollHeight: 1000, clientHeight: 400 };
  const sl = seguidor();
  sl.pegado = false;
  l.clientHeight = 150;
  anclarFondo(l, sl, 400);
  assert.equal(l.scrollTop, 100);
});

test("un chat tapado por un panel no pide páginas solo: mide 0 × 0 y parecería que no llena la pantalla", () => {
  const tapado = { scrollTop: 0, scrollHeight: 0, clientHeight: 0 };
  assert.equal(noLlena(tapado, 400), false);
  assert.equal(aLaVista(tapado), false);
  assert.equal(noLlena({ scrollTop: 0, scrollHeight: 700, clientHeight: 600 }, 400), true);
  assert.equal(noLlena({ scrollTop: 0, scrollHeight: 5000, clientHeight: 600 }, 400), false);
});

/** El chat con piso: `alto` es el contenido; el navegador no deja pasar del final. */
function chat(alto: number, vista = 400) {
  let top = 0;
  let base = alto;
  let piso = 0;
  const z = {
    clientHeight: vista,
    get scrollHeight() {
      return Math.max(base, piso);
    },
    set scrollHeight(n: number) {
      base = n;
    },
    get scrollTop() {
      return Math.min(top, Math.max(0, this.scrollHeight - this.clientHeight));
    },
    set scrollTop(n: number) {
      top = Math.max(0, Math.min(n, this.scrollHeight - this.clientHeight));
    },
  };
  const s = seguidor();
  s.piso = { poner: (px) => (piso = z.scrollHeight + px), sacar: () => (piso = 0) };
  /** Lo que hace el navegador al achicarse lo de abajo o crecer la zona: corre el scroll y se queda así. */
  const recortar = () => (top = z.scrollTop);
  const leer = (px: number) => {
    bajar(z, s);
    z.scrollTop -= px;
    alScroll(z, s);
    assert.equal(s.pegado, false);
    return z.scrollTop;
  };
  return { z, s, recortar, leer };
}

test("leyendo arriba, que lo de abajo se achique no corre lo que se mira ni lo da por vuelto al final", () => {
  for (const [lejos, menos] of [[100, 250], [200, 250], [400, 500]] as const) {
    const { z, s, recortar, leer } = chat(2000);
    const lugar = leer(lejos);
    z.scrollHeight = 2000 - menos;
    recortar();
    alScroll(z, s); // el `scroll` del navegador llega antes que el observador
    seguir(z, s);
    assert.equal(z.scrollTop, lugar, `a ${lejos} px`);
    assert.equal(s.pegado, false);
  }
});

test("leyendo arriba, que la zona crezca (se va la escena) tampoco corre nada", () => {
  const { z, s, recortar, leer } = chat(2000);
  const lugar = leer(100);
  z.clientHeight = 600;
  recortar();
  seguir(z, s);
  anclarFondo(z, s, 400);
  alScroll(z, s);
  assert.equal(z.scrollTop, lugar);
  assert.equal(s.pegado, false);
});

test("se va la escena y en el mismo cuadro llega algo abajo: igual no se corre", () => {
  const { z, s, recortar, leer } = chat(2000);
  const lugar = leer(100);
  z.clientHeight = 550;
  recortar();
  z.scrollHeight = 2040;
  alScroll(z, s);
  seguir(z, s);
  assert.equal(z.scrollTop, lugar);
  assert.equal(s.pegado, false);
});

test("la escena se va animada, de a poco: no se lo arrastra ni se lo da por vuelto", () => {
  const { z, s, recortar, leer } = chat(2000);
  const lugar = leer(100);
  for (let alto = 403; alto <= 640; alto += 3) {
    const antes = z.clientHeight;
    z.clientHeight = alto;
    recortar();
    alScroll(z, s);
    seguir(z, s);
    anclarFondo(z, s, antes);
    assert.equal(z.scrollTop, lugar, `con la zona en ${alto}`);
    assert.equal(s.pegado, false);
  }
});

test("si el final se le arrima solo, le queda un margen para bajar", () => {
  const { z, s, leer } = chat(2000);
  const lugar = leer(100);
  z.clientHeight = 498;
  seguir(z, s);
  assert.equal(z.scrollTop, lugar);
  assert.equal(s.pegado, false);
  z.scrollTop = z.scrollHeight;
  assert.ok(z.scrollTop > lugar);
  alScroll(z, s);
  assert.equal(s.pegado, true);
});

test("al volver abajo se saca el piso y sigue el fondo", () => {
  const { z, s, recortar, leer } = chat(2000);
  leer(200);
  z.scrollHeight = 1700;
  recortar();
  seguir(z, s);
  z.scrollTop = z.scrollHeight;
  alScroll(z, s);
  assert.equal(s.pegado, true);
  assert.equal(z.scrollHeight, 1700);
  assert.equal(z.scrollTop, 1300);
});

test("si falta más de una pantalla es otra conversación: no queda un hueco", () => {
  const { z, s, recortar, leer } = chat(3000);
  leer(200);
  z.scrollHeight = 900;
  recortar();
  seguir(z, s);
  assert.equal(z.scrollHeight, 900);
});
