import assert from "node:assert/strict";
import { test } from "node:test";
import {
  alCambiar,
  alLlegar,
  alturas,
  avanzar,
  claveEscena,
  colaInicial,
  corridaAlLeer,
  cuentas,
  enPalabras,
  esTrabajando,
  falta,
  faseInicial,
  filasDe,
  hayMas,
  MINIMO_MS,
  pasoPalabra,
  mmss,
  olvidarAnterior,
  piezas,
  primerRenglon,
  puntaDe,
  puntosDeCurva,
  RAYOS,
  recibir,
  renglonesQueEntran,
  separarNumero,
  TALLE,
  type Cola,
  type Fase,
  type Talle,
  hayQueMostrar,
} from "../src/hilo/logo-trabaja-logica.ts";
import type { EstadoTrabajo, RenglonTrabajo, Trabajando } from "../src/hilo/trabajando-tipos.ts";

const datos = (estado: EstadoTrabajo, clave: string = estado, mas: Partial<Trabajando> = {}): Trabajando => ({ clave, estado, que: null, desde: 0, renglones: [], punta: null, paginas: [], imagen: null, workers: [], resumen: null, ...mas });
const renglones = (n: number, k: RenglonTrabajo["k"] = "igual"): RenglonTrabajo[] => Array.from({ length: n }, (_, i) => ({ k, texto: `r${i}` }));

test("cola: una escena que ya cumplió el mínimo se cambia en el acto y la anterior queda para irse", () => {
  const c = recibir(colaInicial(datos("pensando"), 0), datos("leyendo"), MINIMO_MS);
  assert.equal(c.visible.estado, "leyendo");
  assert.equal(c.anterior?.estado, "pensando");
  assert.equal(c.pendiente, null);
  assert.equal(olvidarAnterior(c).anterior, null);
});

test("cola: antes del mínimo espera, se queda con la última y saltea las del medio", () => {
  let c = colaInicial(datos("pensando"), 0);
  c = recibir(c, datos("leyendo"), 100);
  c = recibir(c, datos("escribiendo"), 250);
  assert.equal(c.visible.estado, "pensando");
  assert.equal(c.pendiente?.estado, "escribiendo");
  assert.equal(falta(c, 250), MINIMO_MS - 250);
  assert.equal(avanzar(c, 399), c, "a los 399 ms todavía no");
  c = avanzar(c, MINIMO_MS);
  assert.equal(c.visible.estado, "escribiendo");
  assert.equal(c.entro, MINIMO_MS);
  assert.equal(falta(c, MINIMO_MS), null);
});

test("cola: diez estados en 2 segundos nunca muestran una escena menos del mínimo y terminan en el último", () => {
  const estados: EstadoTrabajo[] = ["pensando", "leyendo", "escribiendo", "corriendo", "buscando", "mirando", "delegando", "pensando", "leyendo", "corriendo"];
  let c: Cola = colaInicial(datos("pensando", "k0"), 0);
  const entradas = [0];
  const paso = (t: number, d?: Trabajando) => {
    const antes = claveEscena(c.visible);
    c = d ? recibir(c, d, t) : avanzar(c, t);
    if (claveEscena(c.visible) !== antes) entradas.push(t);
  };
  for (let t = 10; t <= 3000; t += 10) {
    paso(t);
    const i = t / 200;
    if (Number.isInteger(i) && i >= 1 && i <= estados.length) paso(t, datos(estados[i - 1]!, `k${i}`));
  }
  assert.equal(c.visible.clave, "k10");
  assert.ok(entradas.length < estados.length, "se saltean las del medio");
  entradas.slice(1).forEach((t, i) => assert.ok(t - entradas[i]! >= MINIMO_MS, `${t - entradas[i]!} ms`));
});

test("cola: «te necesita», «terminó», un error nuevo y movimiento reducido entran al instante", () => {
  const c0 = colaInicial(datos("leyendo", "k0"), 0);
  assert.equal(recibir(c0, datos("esperando", "e1"), 50).visible.estado, "esperando");
  assert.equal(recibir(c0, datos("termino", "t1"), 50).visible.estado, "termino");
  const fallo = datos("pensando", "p1", { golpe: { id: "g1", tipo: "fallo", prueba: true, que: { c: "pruebas" } } });
  assert.equal(recibir(c0, fallo, 50).visible.clave, "p1");
  const salidaMal = datos("corriendo", "c1", { renglones: [{ k: "mal", texto: "error" }] });
  assert.equal(recibir(c0, salidaMal, 50).visible.clave, "c1");
  // Con movimiento reducido no se retiene nada.
  assert.equal(recibir(c0, datos("escribiendo", "w1"), 50, true).visible.estado, "escribiendo");
});

test("cola: más datos de la misma escena entran en el acto; si vuelve la visible, lo pendiente se descarta", () => {
  let c = colaInicial(datos("escribiendo"), 0);
  const con = datos("escribiendo", "escribiendo", { renglones: renglones(3) });
  c = recibir(c, con, 50);
  assert.equal(c.visible, con);
  assert.equal(c.entro, 0, "no vuelve a entrar");
  c = recibir(c, datos("corriendo"), 100);
  c = recibir(c, con, 120);
  assert.equal(c.pendiente, null);
  assert.equal(avanzar(c, 900).visible, con);
});

test("vuelta a la caja: al terminar vuelve a la caja; al entrar a un chat ya trabajando aparece afuera sin volar", () => {
  let f: Fase = alCambiar("casa", false);
  assert.equal(f, "sale");
  f = alLlegar(f);
  assert.equal(f, "fuera");
  f = alCambiar(f, true);
  assert.equal(f, "vuelve");
  assert.equal(alLlegar(f), "casa");
  assert.equal(alCambiar("vuelve", false), "sale", "lo agarran en el aire");
  assert.equal(alCambiar("despide", false), "fuera", "todavía no se había ido");
  assert.equal(alCambiar("casa", true), "casa", "un chat que ya había terminado no lo hace salir");
  assert.equal(alCambiar("sale", true), "casa");
  assert.equal(faseInicial("escribiendo", false, true), "fuera");
  assert.equal(faseInicial("escribiendo", false, false), "casa");
  assert.equal(faseInicial("escribiendo", true, true), "casa");
  assert.equal(faseInicial("termino", false, true), "casa");
  assert.equal(esTrabajando("escribiendo"), true);
  assert.equal(esTrabajando("sigue"), false);
  assert.equal(esTrabajando("esperando"), false);
  assert.equal(esTrabajando("termino"), false);
});

test("plegada (o con el teclado abierto) el logo se queda en la caja, y al desplegarla sale otra vez", () => {
  assert.equal(alCambiar("fuera", false, true), "vuelve");
  assert.equal(alCambiar("despide", true, true), "vuelve");
  assert.equal(alCambiar("sale", false, true), "casa");
  assert.equal(alCambiar("casa", false, true), "casa", "un trabajo nuevo no lo hace salir");
  assert.equal(alCambiar("casa", true, true), "casa");
  assert.equal(alCambiar("casa", false, false), "sale");
});

test("la ventana de renglones: sin punta van los últimos; con punta, la deja adentro", () => {
  assert.equal(primerRenglon(16, 6, null), 10);
  assert.equal(primerRenglon(16, 6, 2), 0);
  assert.equal(primerRenglon(16, 6, 9), 4);
  assert.equal(primerRenglon(16, 6, 15), 10);
  assert.equal(primerRenglon(3, 6, 2), 0);
});

test("la punta: la del dato; si no vale, el último renglón agregado", () => {
  const r: RenglonTrabajo[] = [...renglones(2), ...renglones(1, "mas"), ...renglones(2)];
  assert.equal(puntaDe(r, 1), 1);
  assert.equal(puntaDe(r, null), 2);
  assert.equal(puntaDe(r, 99), 2);
  assert.equal(puntaDe(renglones(2), null), null);
});

test("leer: la ventana acompaña al ojo sin pasarse del final", () => {
  assert.deepEqual([0, 3, 4, 8, 14].map((i) => corridaAlLeer(i, 15, 6)), [0, 0, 0, 4, 9]);
});

test("el número de línea sólo si el texto lo trae", () => {
  assert.deepEqual(separarNumero("    12\t  const a = 1"), { n: 12, texto: "  const a = 1" });
  assert.deepEqual(separarNumero("3→x"), { n: 3, texto: "x" });
  assert.deepEqual(separarNumero("  return 2"), { n: null, texto: "  return 2" });
});

test("las palabras conservan la sangría y los espacios", () => {
  const p = enPalabras("  a =  b");
  assert.equal(p.sangria + p.palabras.join(""), "  a =  b");
  assert.equal(p.palabras.length, 3);
});

test("el alto no depende del estado: 5 renglones en la PC y 3 en el celular; con «Ver más», 14 y 8", () => {
  assert.deepEqual([filasDe(TALLE.pc, false), filasDe(TALLE.celu, false)], [5, 3]);
  assert.deepEqual([filasDe(TALLE.pc, true), filasDe(TALLE.celu, true)], [14, 8]);
  assert.equal(filasDe(TALLE.pc, true, 9), 9, "en una ventana baja, los que entran");
  assert.equal(filasDe(TALLE.pc, true, 2), 5, "nunca menos que cerrada");
  assert.equal(renglonesQueEntran(841, 21), 16);
});

test("los topes de alto, también con la letra 15 (1 rem = 18,46 px)", () => {
  const alto = (t: Talle, rem: number) => (t.cab + t.pie + t.lh * t.cerrado) * rem;
  for (const rem of [16, (15 / 13) * 16]) {
    assert.ok(alto(TALLE.pc, rem) <= 170, `PC: ${alto(TALLE.pc, rem)}`);
    assert.ok(alto(TALLE.celu, rem) <= 112, `celular: ${alto(TALLE.celu, rem)}`);
  }
});

test("«Ver más» está sólo si hay algo más que mostrar", () => {
  const con = (n: number) => datos("corriendo", "x", { renglones: renglones(n, "bien") });
  assert.deepEqual([hayMas(con(4), TALLE.pc), hayMas(con(5), TALLE.pc), hayMas(con(3), TALLE.celu)], [false, true, true]);
  assert.equal(hayMas(datos("pensando", "x", { renglones: renglones(30) }), TALLE.pc), false);
});

test("workers y páginas: tres cerrada, hasta ocho abierta; si no entran, la última dice cuántos más", () => {
  const ver = (n: number, filas: number, angosto: boolean) => [piezas(n, filas, angosto).ver, piezas(n, filas, angosto).otros];
  assert.deepEqual([2, 3, 9].map((n) => ver(n, 5, false)), [[2, 0], [3, 0], [3, 0]], "cerrada, «Ver más» dice que hay más");
  assert.deepEqual([2, 3, 9].map((n) => ver(n, 3, true)), [[2, 0], [3, 0], [3, 0]]);
  assert.deepEqual([8, 9].map((n) => ver(n, 14, false)), [[8, 0], [7, 2]]);
  assert.deepEqual([8, 9].map((n) => ver(n, 8, true)), [[8, 0], [7, 2]]);
  for (const n of [1, 2, 3, 8, 20]) for (const filas of [5, 9, 14]) {
    const p = piezas(n, filas, false);
    assert.ok(p.paso * (p.ver + (p.otros ? 1 : 0)) <= filas + 0.01, `${n} en ${filas}: no se salen`);
  }
  assert.deepEqual(alturas(3, 35, 105), [17.5, 52.5, 87.5]);
  assert.deepEqual(alturas(1, 35, 105), [52.5]);
});

test("el resumen sólo cuenta lo que pasó", () => {
  assert.deepEqual(cuentas(null), []);
  assert.deepEqual(cuentas({ lineas: 0, archivos: 0, comandos: 0, workers: 0 }), []);
  assert.deepEqual(cuentas({ lineas: 6, archivos: 1, comandos: 0, workers: 2 }), [{ que: "lineas", n: 6 }, { que: "workers", n: 2 }]);
  assert.deepEqual(cuentas({ lineas: 6, archivos: 3, comandos: 1, workers: 0 }), [{ que: "lineas", n: 6, en: 3 }, { que: "comandos", n: 1 }]);
  assert.deepEqual(cuentas({ lineas: 0, archivos: 2, comandos: 0, workers: 0 }), [{ que: "archivos", n: 2 }]);
});

test("el reloj, los hilos y los rayos", () => {
  assert.equal(mmss(-5), "0:00");
  assert.equal(mmss(72_400), "1:12");
  const ps = puntosDeCurva({ x: 0, y: 10 }, { x: 100, y: 60 });
  assert.deepEqual([ps[0], ps.at(-1), ps.length], [{ x: 0, y: 10 }, { x: 100, y: 60 }, 13]);
  assert.equal(RAYOS.length, 12);
  assert.ok(RAYOS.every((r) => r.startsWith("polygon(50% 50%, ")));
});

test("pulidos: la escena dura lo suficiente para leerse y las palabras largas no tardan más de 900 ms en aparecer", () => {
  assert.equal(MINIMO_MS, 900);
  assert.equal(pasoPalabra(3), 90);
  assert.equal(pasoPalabra(10), 90);
  assert.equal(pasoPalabra(45), 20);
  assert.ok(pasoPalabra(200) * 200 <= 900);
  assert.equal(pasoPalabra(0), 90);
});

test("sin nada que poner debajo del título el panel es un renglón; con código, salida, imagen, páginas o workers, no", () => {
  const vacia = (estado: Trabajando["estado"], mas: Partial<Trabajando> = {}): Trabajando => ({ clave: "a", estado, que: "npm test", desde: 0, renglones: [], punta: null, paginas: [], imagen: null, workers: [], resumen: null, ...mas });
  for (const e of ["pensando", "leyendo", "escribiendo", "corriendo", "buscando", "mirando", "delegando"] as const) assert.equal(hayQueMostrar(vacia(e)), false, e);
  const renglones = [{ k: "salida" as const, texto: "listo" }];
  for (const e of ["pensando", "leyendo", "escribiendo", "corriendo", "mirando"] as const) assert.equal(hayQueMostrar(vacia(e, { renglones })), true, e);
  assert.equal(hayQueMostrar(vacia("pensando", { renglones: [{ k: "salida", texto: "  " }] })), false);
  assert.equal(hayQueMostrar(vacia("mirando", { imagen: "/tmp/foto.png" })), true);
  assert.equal(hayQueMostrar(vacia("buscando", { paginas: [{ titulo: "a", sitio: "b" }] })), true);
  assert.equal(hayQueMostrar(vacia("delegando", { workers: [{ id: "w", nombre: "n", modelo: null, paso: null, volvio: false, fallo: false }] })), true);
});
