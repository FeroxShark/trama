// Actualizar desde el celular: qué se muestra en cada momento (src/barra/celu-logica.ts) y lo que dice el motor de lo que está
// corriendo y del equipo. El recorrido en un navegador de verdad es scripts/prueba-actualizar-celu.mjs.
import assert from "node:assert/strict";
import { test } from "node:test";
import { registerHooks } from "node:module";
import { alDia, chatsCortados, NO_VUELVE_MS, palabraCelu, recuerdoDe, versionDe, vistaDe, type Mirada, type Recuerdo } from "../src/barra/celu-logica.ts";

// El motor importa con «.js» (así compila): acá se lee el «.ts».
registerHooks({
  resolve: (que, ctx, sigue) => {
    try {
      return sigue(que, ctx);
    } catch (e) {
      if (que.startsWith(".") && que.endsWith(".js")) return sigue(`${que.slice(0, -3)}.ts`, ctx);
      throw e;
    }
  },
});
const { detalleDe } = await import("../electron/actualizacion-trama.ts");
const { equipoDeAqui, tipoDeChasis } = await import("../electron/equipo.ts");

const recuerdo: Recuerdo = { version: "9.9.9", cortados: [], abierta: true, instalando: true };
const base: Mirada = {
  act: { fase: "nada" },
  aviso: { instalada: "1.0.0", ultima: "9.9.9" },
  equipo: { so: "linux", tipo: "pc", version: "1.0.0", puede: true },
  recuerdo: null,
  paso: "elegir",
  caidaDesde: null,
  ahora: 0,
};
const de = (m: Partial<Mirada>) => vistaDe({ ...base, ...m });

test("los estados: elegir, al día, no puede, cargando y los pasos de la persona", () => {
  assert.equal(de({}), "elegir");
  assert.equal(de({ aviso: null }), "aldia");
  assert.equal(de({ aviso: undefined }), "cargando");
  assert.equal(de({ equipo: null }), "cargando");
  assert.equal(de({ equipo: { ...base.equipo!, so: "win32", puede: false }, aviso: null }), "nopuede");
  assert.equal(de({ paso: "corre" }), "corre");
  assert.equal(de({ paso: "clave" }), "clave");
});

test("esperar y actualizar ya van a «en curso»", () => {
  assert.equal(de({ act: { fase: "esperando", version: "9.9.9" } }), "curso");
  assert.equal(de({ act: { fase: "instalando", version: "9.9.9" } }), "curso");
});

test("el error se muestra, y reintentarlo lo tapa", () => {
  const act = { fase: "error" as const, error: "x" };
  assert.equal(de({ act }), "error");
  assert.equal(de({ act, paso: "clave" }), "clave");
});

test("el corte, que no vuelva y el final tras la recarga", () => {
  const act = { fase: "instalando" as const, version: "9.9.9" };
  assert.equal(de({ act, caidaDesde: 1000, ahora: 2000 }), "corte");
  assert.equal(de({ act, caidaDesde: 1000, ahora: 1000 + NO_VUELVE_MS }), "novuelve");
  // La página recién recargada todavía no sabe nada del motor, pero recuerda que estaba instalando.
  assert.equal(de({ recuerdo, caidaDesde: 1000, ahora: 1500 }), "corte");
  assert.equal(de({ recuerdo, act: { fase: "hecho", version: "9.9.9" } }), "listo");
  assert.equal(de({ recuerdo, aviso: null, equipo: { ...base.equipo!, version: "9.9.9" } }), "listo");
  // Sin instalación en curso, quedarse sin conexión no es un corte.
  assert.equal(de({ caidaDesde: 1000, ahora: 2000 }), "elegir");
});

test("terminada deja de estar instalando: un corte posterior no es un reinicio", () => {
  const pedido: Recuerdo = { ...recuerdo, notas: "n" };
  const fin = alDia(pedido, { fase: "hecho", version: "9.9.9" })!;
  assert.deepEqual([fin.instalando, fin.notas], [false, "n"]);
  assert.equal(de({ recuerdo: fin, act: { fase: "nada" }, caidaDesde: 1000, ahora: 2000 }), "elegir");
  assert.equal(alDia(pedido, { fase: "error", error: "x" })!.instalando, false);
  assert.equal(alDia(fin, { fase: "hecho", version: "9.9.9" }), null);
  assert.equal(alDia(null, { fase: "hecho", version: "9.9.9" }), null);
});

test("salió otra versión mientras esperaba: se habla de la que instaló el motor", () => {
  const fin = alDia({ ...recuerdo, notas: "de la 9.9.9" }, { fase: "hecho", version: "10.0.0" })!;
  assert.deepEqual([fin.version, fin.notas], ["10.0.0", undefined]);
  assert.equal(versionDe({ fase: "hecho", version: "10.0.0" }, "9.9.9", "9.9.9"), "10.0.0");
  // La página recargada ya limpió el «hecho»: sigue siendo «listo».
  assert.equal(de({ recuerdo: fin, equipo: { ...base.equipo!, version: "10.0.0" } }), "listo");
  assert.equal(versionDe({ fase: "nada" }, "9.9.9", undefined), "9.9.9");
});

test("las palabras del aviso del celular", () => {
  assert.equal(palabraCelu("nada", { fase: "nada" }, "9.9.9").clave, "ac.hay");
  assert.equal(palabraCelu("actualizando", { fase: "instalando", version: "9.9.9", paso: "compilando" }, "9.9.9").clave, "ac.compilando");
  assert.equal(palabraCelu("esperando", { fase: "esperando", version: "9.9.9", espera: ["a", "b"] }, "9.9.9").clave, "ac.enEsperaN");
  assert.equal(palabraCelu("error", { fase: "error", error: "x" }, "", "bajando").clave, "ac.errorBajar");
});

test("lo recordado se valida y no lleva nada más", () => {
  assert.equal(recuerdoDe(null), null);
  assert.equal(recuerdoDe("{"), null);
  assert.deepEqual(recuerdoDe(JSON.stringify({ ...recuerdo, clave: "secreta", cortados: ["a", 1] })), { ...recuerdo, cortados: ["a"] });
});

test("lo que corre, con nombre: chats, workers (con su chat) e integraciones", () => {
  const nombres: Record<string, string> = { c1: "Plantas" };
  const d = detalleDe(
    ["c1"],
    [
      { id: "w1", estado: "trabajando", jefe_id: "c1", titulo: "Fotos" },
      { id: "w2", estado: "esperando", en_cola: true, tarea: "Objetivo: precios" },
    ],
    1,
    (s) => nombres[s] ?? null,
    (t) => t.replace("Objetivo: ", ""),
  );
  assert.deepEqual(d, [
    { tipo: "chat", id: "c1", nombre: "Plantas" },
    { tipo: "worker", id: "w1", nombre: "Fotos", chat: "Plantas" },
    { tipo: "worker", id: "w2", nombre: "precios", enCola: true },
    { tipo: "integracion", id: "integracion-0", nombre: "" },
  ]);
  assert.deepEqual(chatsCortados({ lideres: 1, workers: 2, otras: 1, leyendo: false, detalle: d }), ["Plantas"]);
});

test("el equipo: el dibujo sale del chasis y sin checkout o fuera de Linux no puede", () => {
  assert.deepEqual(["3", "10\n", "23", "1", null].map(tipoDeChasis), ["pc", "laptop", "servidor", "pc", "pc"]);
  assert.equal(equipoDeAqui("linux", () => "/x").puede, true);
  assert.equal(equipoDeAqui("linux", () => null).puede, false);
  assert.deepEqual([equipoDeAqui("win32", () => "/x").puede, equipoDeAqui("win32", () => "/x").tipo], [false, "pc"]);
});
