// src/paneles/maquinas-logica.ts: el formulario de máquinas (estado, validación, equipos de la tailnet). Lo que sale del formulario
// tiene que pasar el parser del main (electron/maquinas-escribir.ts), y su idDe tiene que dar lo mismo que el del main.
import { test } from "node:test";
import assert from "node:assert/strict";
import { aEntrada, agregarFila, alternarEquipo, cambiarFila, COLORES, conNombre, desdeVista, estaEnLista, idDe, primerError, quitarFila, validar } from "../src/paneles/maquinas-logica.ts";
import { idDe as idDeMain } from "../electron/maquinas-config.ts";
import { validarMaquinas } from "../electron/maquinas-escribir.ts";

const nueva = { esta: "pc", nombre: "", maquinas: [], nueva: true } as const;
const equipo = (o: Partial<{ nombre: string; id: string; url: string | null }> = {}) => ({
  nombre: "dell",
  id: "dell",
  url: "http://100.64.0.10:8791",
  sistema: "windows",
  enLinea: true,
  mismoUsuario: true,
  etiquetado: false,
  ...o,
});

test("idDe de la pantalla da lo mismo que el del main, para nombres raros también", () => {
  for (const n of ["Desktop-PC", "Mi máquina nueva", "123 casa", "  ", "--x--", "Servidor de la oficina de atrás del todo", "ÑANDÚ", "a.b_c"])
    assert.equal(idDe(n), idDeMain(n), n);
});

test("una máquina nueva sugiere su id del nombre, hasta que el id se toca a mano", () => {
  let f = desdeVista({ ...nueva, esta: "pc", maquinas: [] });
  f = conNombre(f, "Mi Notebook");
  assert.equal(f.esta, "mi-notebook");
  f = { ...f, esta: "notebook", idTocado: true };
  assert.equal(conNombre(f, "Otro nombre").esta, "notebook");
});

test("validar: nombre, id de esta, ids repetidos y direcciones", () => {
  const f = desdeVista({ esta: "laptop", nombre: "Laptop", nueva: false, maquinas: [{ id: "dell", nombre: "Dell", url: "http://100.64.0.10:8791" }] });
  assert.equal(validar(f).hay, false);
  assert.equal(primerError(validar({ ...f, nombre: "  " })), "maq.errNombre");
  assert.equal(primerError(validar({ ...f, esta: "Mi PC" })), "maq.errId");
  const r = f.filas[0].key;
  assert.equal(validar(cambiarFila(f, r, { id: "laptop" })).filas[r], "maq.errId", "un id igual al de esta");
  assert.equal(validar(cambiarFila(f, r, { url: "ftp://100.64.0.10" })).filas[r], "maq.errDireccion");
  assert.equal(validar(cambiarFila(f, r, { url: "http://user:clave@100.64.0.10:8791" })).filas[r], "maq.errDireccion");
  assert.equal(validar(cambiarFila(f, r, { url: "http://100.64.0.10:8791/x" })).filas[r], "maq.errDireccion");
});

test("sumar y quitar equipos de la tailnet: un toque; sin IP no se puede; el id no se repite", () => {
  let f = desdeVista({ ...nueva, esta: "laptop", maquinas: [] });
  const dell = equipo();
  f = alternarEquipo(f, dell);
  assert.equal(f.filas.length, 1);
  assert.equal(estaEnLista(f, dell), true);
  f = alternarEquipo(f, equipo({ url: null }));
  assert.equal(f.filas.length, 1, "sin URL no se agrega");
  f = alternarEquipo(f, equipo({ nombre: "otra", id: "dell", url: "http://100.64.0.99:8791" }));
  assert.equal(f.filas[1].id, "dell-2", "el id se distingue");
  f = alternarEquipo(f, dell);
  assert.deepEqual(f.filas.map((r) => r.url), ["http://100.64.0.99:8791"], "tocar otra vez la quita");
});

test("lo que sale del formulario pasa el parser del main, y el prender de una máquina se conserva", () => {
  let f = desdeVista({ esta: "laptop", nombre: "Laptop", color: "#D9A441", nueva: false, maquinas: [{ id: "pc", nombre: "PC", url: "http://100.64.0.10:8791", prender: "~/.local/bin/prender-pc" }] });
  f = agregarFila(f);
  f = cambiarFila(f, f.filas[1].key, { id: "servidor", url: "http://100.64.0.11:8791" });
  const e = aEntrada(f);
  assert.equal(e.maquinas?.[0].prender, "~/.local/bin/prender-pc");
  assert.equal(e.maquinas?.[1].nombre, "servidor", "una fila sin nombre usa su id");
  const v = validarMaquinas(e);
  assert.ok("ok" in v, "error" in v ? v.error : "");
  assert.equal(quitarFila(f, f.filas[1].key).filas.length, 1);
});

test("los colores son #rrggbb y cada uno tiene su nombre en la interfaz", () => {
  for (const c of COLORES) {
    assert.match(c.hex, /^#[0-9a-f]{6}$/);
    assert.match(c.clave, /^maq\.c/);
  }
});
