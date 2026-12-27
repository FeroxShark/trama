// `pa` sin `--tipo`: lo deduce y lo dice, o corta con la lista (`exigirTipo`); y un pedido de varias partes avisa con los pedazos, con cualquier tipo.
import assert from "node:assert/strict";
import { test } from "node:test";
import { avisarTamano } from "../electron/cli/pa/cli.ts";
import { Salida, type Env, type Pa } from "../electron/cli/pa/entorno.ts";
import { TIPOS_VALIDOS } from "../electron/cli/pa/modelos.ts";
import { opcionesIniciales } from "../electron/cli/pa/opciones.ts";
import { exigirTipo, llamadaDe, type Llamada } from "../electron/cli/pa/politica.ts";
import { archivosDe, deducirTipo, TIPOS_EXPLICADOS, variasPartes } from "../electron/cli/pa/tipo-tarea.ts";

function pedir(tarea: string, o: Partial<Llamada> = {}, env: Env = {}) {
  let err = "";
  const pa = { env, io: { out: () => {}, err: (t: string) => void (err += t) } } as unknown as Pa;
  const l = { ...llamadaDe(opcionesIniciales("demo", {}, "max")), tarea, ...o } as Llamada;
  let rc = 0;
  try {
    exigirTipo(l, pa);
  } catch (e) {
    if (!(e instanceof Salida)) throw e;
    rc = e.codigo;
  }
  return { l, err, rc };
}

test("deduce el tipo en español e inglés, y no inventa", () => {
  for (const [t, tipo] of [
    ["arreglá el bug del login", "debug"],
    ["renombrar la variable foo", "mecanico"],
    ["rediseñá la portada", "diseno"],
    ["agregá un filtro a la lista", "codigo-acotado"],
    ["fix the crash on startup", "debug"],
    ["add a retry to the client", "codigo-acotado"],
    ["Objetivo: sumar el aviso.\nArchivos: src/A.tsx src/a.css", "frontend"],
    ["explicame cómo arranca el servicio", "lectura"],
    ["haceme lo de ayer", "codigo-acotado"],
    ["Haceme un botón para cerrar", "frontend"],
    ["arreglalo", "codigo-acotado"],
    ["eso quedó mal, arreglámelo", "codigo-acotado"],
    ["lo de ayer: ponele el nombre viejo", "codigo-acotado"],
  ] as const)
    assert.equal(deducirTipo(t)?.tipo, tipo, t);
  assert.equal(deducirTipo("lo de ayer"), null);
  assert.equal(deducirTipo("lo de ayer", true)?.tipo, "lectura");
  assert.deepEqual(TIPOS_EXPLICADOS.map(([t]) => t), TIPOS_VALIDOS.split("|"), "la lista del error es la de siempre");
});

test("sin --tipo: lo dice y ajusta el tope de turnos; si no se deduce, error de uso con la lista", () => {
  const a = pedir("arreglá el bug del login");
  assert.deepEqual([a.rc, a.l.tipo, a.l.maxTurns], [0, "debug", "80"]);
  assert.match(a.err, /^pa: sin --tipo: lo tomo como debug \(dice «bug»\)\. Si no es eso: --tipo mecanico\|/);
  const b = pedir("lo de ayer");
  assert.equal(b.rc, 2);
  for (const t of TIPOS_VALIDOS.split("|")) assert.match(b.err, new RegExp(`--tipo ${t} `));
  assert.match(b.err, /^pa: no lancé nada: .*Repetí la misma llamada con uno de éstos:\n/);
  assert.match(b.err, /Ej\.: pa demo --tipo codigo-acotado "<la misma tarea>"/);
});

test("lo pedido a mano no se toca: con --tipo, retomando otra corrida, el hijo de --async o un encargo de otra máquina", () => {
  assert.deepEqual([pedir("lo de ayer", { tipo: "final" }).l.tipo, pedir("lo de ayer", { tipo: "final" }).err], ["final", ""]);
  assert.equal(pedir("arreglá el bug", { maxTurnsDado: true, maxTurns: "7" }).l.maxTurns, "7");
  for (const o of [{ seguir: true }, { seguirCon: "x" }, { retomaDe: "x" }, { actualizar: "x" }]) assert.deepEqual([pedir("lo de ayer", o).rc, pedir("lo de ayer", o).err], [0, ""]);
  assert.equal(pedir("lo de ayer", {}, { PA_ASYNC: "1" }).rc, 0);
  assert.equal(pedir("lo de ayer", {}, { PA_JEFE_MAQUINA: "laptop" }).l.tipo, "codigo-acotado");
});

const LISTA = "Objetivo: ordenar el arranque.\n- sacar el servicio viejo\n- mover la caché\n- avisar si falta una clave\n- sumar el botón de reinicio\nListo cuando: anda.";
test("varias partes: avisa con los pedazos aunque el tipo sea otro, y se calla con --indivisible", () => {
  const avisa = (t: string, tipo: string, ind = "") => {
    let e = "";
    avisarTamano({ out: () => {}, err: (s) => void (e += s) }, t, tipo, ind);
    return e;
  };
  for (const tipo of ["codigo-acotado", "debug", "final"]) assert.match(avisa(LISTA, tipo), /pide 4 cosas en una lista.*No bloqueo\.\n    Pedazos posibles:\n    1\. sacar el servicio viejo\n    2\. mover la caché\n/s);
  assert.equal(avisa(LISTA, "codigo-acotado", "van juntas"), "");
  assert.equal(avisa("Objetivo: sumar el filtro.\nArchivos: a.ts b.ts", "codigo-acotado"), "");
  assert.equal(variasPartes("Objetivo: uno\nObjetivo: dos")?.pedazos.length, 2);
  assert.equal(variasPartes(LISTA.replace("ordenar el arranque.", "ordenar el arranque.\nPasos:")), null, "los pasos de una misma cosa no son partes");
});

test("archivosDe: termina con un texto larguísimo sin puntos ni espacios (140 KB)", () => {
  assert.deepEqual(archivosDe("a".repeat(140_000)), []);
  assert.deepEqual(archivosDe("a/".repeat(70_000)), []);
});

test("archivosDe: en un encargo normal encuentra los mismos archivos de siempre", () => {
  const encargo = `Objetivo: arreglar la prueba de reposo.\nArchivos: app/scripts/prueba-reposo.mjs, app/electron/cli/pa/tipo-tarea.ts y app/tests/pa-tipo-tarea.test.ts.\nNo tocar: CHANGELOG.md, .github/workflows/ci.yml, scripts/version.sh. Repetir app/scripts/prueba-reposo.mjs.`;
  assert.deepEqual(archivosDe(encargo), [
    "app/scripts/prueba-reposo.mjs",
    "app/electron/cli/pa/tipo-tarea.ts",
    "app/tests/pa-tipo-tarea.test.ts",
    "CHANGELOG.md",
    ".github/workflows/ci.yml",
    "scripts/version.sh",
  ]);
});
