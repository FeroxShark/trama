// La tormenta de `tablero` de v0.3.39 (dos máquinas que se apuntan): las piezas sueltas, sin motores.
// - `crearLectorTablero` (electron/tablero.ts): N pedidos simultáneos son UNA lectura; la memoria corta y su invalidación.
// - `crearCanal` (remoto.ts): lo `junto` (nacido de otra máquina) no va a un flujo de otro motor (`&par=1`), sí a la ventana.
// - `crearMaquinas` (maquinas.ts): lo que llega de allá ya prefijado (era de acá, devuelto) no se reenvía; un `tablero:cambio`
//   que llega con una lectura en vuelo no suma avisos.
import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { crearLectorTablero } from "../electron/tablero.ts";
import { crearCanal } from "../electron/remoto.ts";
import { crearMaquinas } from "../electron/maquinas.ts";
import { HUELLA, PROTOCOLO } from "../electron/maquinas-contrato.ts";

/** Una promesa que se resuelve desde afuera. */
function diferida<T>() {
  let ok!: (v: T) => void;
  let mal!: (e: unknown) => void;
  const p = new Promise<T>((a, b) => ((ok = a), (mal = b)));
  return { p, ok, mal };
}

test("20 pedidos simultáneos de tablero:leer son una sola lectura (una tanda de 3 `tablero`, no 60)", async () => {
  let lecturas = 0;
  let d = diferida<string>();
  const l = crearLectorTablero(() => (lecturas++, d.p));
  const todos = Array.from({ length: 20 }, () => l.leer());
  assert.equal(lecturas, 1);
  d.ok("v1");
  assert.deepEqual(await Promise.all(todos), Array(20).fill("v1"));
  // Recién leído: se reusa sin correr nada.
  assert.equal(await l.leer(), "v1");
  assert.equal(lecturas, 1);
  // La vista cambió: se lee de nuevo.
  l.invalidar();
  d = diferida<string>();
  const otra = l.leer();
  assert.equal(lecturas, 2);
  d.ok("v2");
  assert.equal(await otra, "v2");
});

test("la memoria dura poco, una lectura vieja en vuelo no se reusa tras invalidar y una falla no se guarda", async () => {
  let t = 0;
  let lecturas = 0;
  const pendientes: ReturnType<typeof diferida<string>>[] = [];
  const l = crearLectorTablero(
    () => {
      lecturas++;
      const d = diferida<string>();
      pendientes.push(d);
      return d.p;
    },
    { memoriaMs: 1000, ahora: () => t },
  );
  const a = l.leer();
  // Una escritura terminó mientras se leía: lo que viene en camino puede ser lo de antes.
  l.invalidar();
  const b = l.leer();
  assert.equal(lecturas, 2, "tras invalidar no se suma a la lectura vieja");
  pendientes[1].ok("nuevo");
  pendientes[0].ok("viejo");
  assert.equal(await a, "viejo");
  assert.equal(await b, "nuevo");
  // La vieja terminó después pero no pisa la memoria: queda la nueva.
  assert.equal(await l.leer(), "nuevo");
  assert.equal(lecturas, 2);
  // Pasado el rato, se lee de nuevo aunque nadie invalide (los proyectos del registro no los ve el watcher).
  t = 1500;
  const c = l.leer();
  assert.equal(lecturas, 3);
  pendientes[2].mal(new Error("tablero: se cayó"));
  await assert.rejects(c, /se cayó/);
  const e = l.leer();
  assert.equal(lecturas, 4, "una falla no queda guardada");
  pendientes[3].ok("otra vez");
  assert.equal(await e, "otra vez");
});

/** Un flujo de `/eventos` de mentira: junta lo que se le escribe. */
function flujo(canal: ReturnType<typeof crearCanal>, consulta: string) {
  const res = Object.assign(new EventEmitter(), {
    texto: "",
    writableLength: 0,
    writeHead() {},
    write(t: string) {
      res.texto += t;
      return true;
    },
    destroy() {},
  });
  canal.eventos({ headers: {} } as never, res as never, new URL(`http://x/eventos?${consulta}`));
  return res;
}

test("lo junto no va a otro motor: un flujo `par=1` sólo recibe lo propio; la ventana recibe todo", () => {
  const canal = crearCanal({ llamar: async () => null, seFue() {}, conOrigen: false, latidoMs: 60_000 });
  const ventana = flujo(canal, "c=abcdef01");
  const par = flujo(canal, "c=abcdef02&par=1");
  canal.difundir("tablero:cambio", null);
  canal.difundir("tablero:cambio", null, { junto: true });
  canal.difundir("lider:evento", { sid: "dell:s1" }, { junto: true });
  const cuenta = (t: string, c: string) => t.split(`"c":"${c}"`).length - 1;
  assert.equal(cuenta(ventana.texto, "tablero:cambio"), 2);
  assert.equal(cuenta(ventana.texto, "lider:evento"), 1);
  assert.equal(cuenta(par.texto, "tablero:cambio"), 1, "el motor par recibe sólo el cambio propio");
  assert.equal(cuenta(par.texto, "lider:evento"), 0, "ni un evento de otra máquina");
  for (const f of [ventana, par]) f.emit("close");
});

test("el par que vuelve con `desde` tampoco recibe lo junto, y el último estado propio no lo pisa uno junto", () => {
  const canal = crearCanal({ llamar: async () => null, seFue() {}, conOrigen: false, latidoMs: 60_000, graciaMs: 60_000 });
  const primero = flujo(canal, "c=abcdef03&par=1");
  const id = /event: hola\nid: (\S+)/.exec(primero.texto)![1];
  primero.emit("close");
  canal.difundir("statusline:cambio", { propio: true });
  canal.difundir("statusline:cambio", { junto: true }, { junto: true });
  canal.difundir("lider:evento", { sid: "dell:s1" }, { junto: true });
  const vuelve = flujo(canal, `c=abcdef03&par=1&desde=${id}`);
  assert.match(vuelve.texto, /"propio":true/);
  assert.doesNotMatch(vuelve.texto, /"junto":true|lider:evento/);
  vuelve.emit("close");
});

test("lo que llega de allá ya prefijado no se reenvía; un tablero:cambio con lectura en vuelo no suma avisos", async () => {
  const salen: [string, unknown][] = [];
  const cambios: string[] = [];
  let alEvento!: (canal: string, d: unknown) => void;
  let alCambiar!: (e: unknown) => void;
  let tb = diferida<unknown>();
  let leidas = 0;
  const saludo = { version: 1, protocolo: PROTOCOLO, huella: HUELLA, maquina: "dell" };
  crearMaquinas({
    config: { version: 1, esta: "pc", nombre: "PC", color: null, maquinas: [{ id: "dell", nombre: "Dell", url: "http://127.0.0.2:1" }], malas: [] } as never,
    alEvento: (c, d) => void salen.push([c, d]),
    alCambio: (q) => void cambios.push(q),
    cliente: (o) => {
      alEvento = o.alEvento as never;
      alCambiar = o.alCambiar as never;
      return {
        estado: () => ({ fase: "conectada", saludo, acceso: "si" }),
        pedir: async (c) => (c === "tablero:leer" ? (leidas++, tb.p) : null),
        cerrar() {},
      };
    },
  });
  alCambiar({ fase: "conectada", saludo, acceso: "si" });
  // La carga inicial lee su tablero una vez.
  assert.equal(leidas, 1);
  tb.ok({ version: 1 });
  await new Promise((r) => setImmediate(r));
  salen.length = 0;

  // Lo de allá, propio de allá: sale con el prefijo. Lo que allá ya traía prefijo (era de acá, devuelto): no sale.
  alEvento("lider:evento", { sid: "s1", e: {} });
  alEvento("lider:evento", { sid: "pc:s9", e: {} });
  alEvento("lider:transcript", "pc:s9");
  alEvento("lider:cola", { sid: "pc:s9", lista: [] });
  alEvento("eventos:ids", ["7", "pc:8"]);
  alEvento("eventos:pa", [{ id: "pc:8" }, { id: "9", maquina: "pc" }]);
  assert.deepEqual(salen, [["lider:evento", { sid: "dell:s1", e: {} }], ["eventos:ids", ["dell:7"]]]);

  // Muchos `tablero:cambio` mientras se lee: una lectura más al terminar y no un aviso por cada uno.
  cambios.length = 0;
  tb = diferida<unknown>();
  for (let i = 0; i < 10; i++) alEvento("tablero:cambio", null);
  assert.equal(leidas, 2);
  const segunda = diferida<unknown>();
  const primera = tb;
  tb = segunda;
  primera.ok({ version: 1 });
  await new Promise((r) => setImmediate(r));
  assert.equal(leidas, 3, "una sola relectura por lo que llegó en vuelo");
  segunda.ok({ version: 1 });
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));
  assert.ok(cambios.filter((c) => c === "tablero").length <= 2, `avisos de tablero: ${cambios.filter((c) => c === "tablero").length}`);
});
