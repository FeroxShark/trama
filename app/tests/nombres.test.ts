// Los títulos, carpetas y ocultos que Ana elige a mano (B20): se guardan en
// nombres.json y vuelven igual en el próximo arranque.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { almacenNombres, MARGEN_HORA, SOLTADOS_MAX, TITULO_MAX } from "../electron/nombres.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const tmp = () => path.join(carpetaTemporal("hilos-nombres-"), "nombres.json");

test("nombres: renombrar persiste y sobrevive a un arranque nuevo", async () => {
  const f = tmp();
  const a = almacenNombres(f, writeFile);
  assert.deepEqual(await a.leer(), { titulos: {}, proyectos: {}, fijadas: {}, ocultos: [], anclados: [], orden: { carpetas: [], lideres: {} } });
  await a.titulo("20990101-000000-1", "  Login\n  roto  ");
  await a.titulo("sesion-a", "omc v2");
  await a.proyecto("sesion-a", "omc");
  await a.oculto("atlas", true);
  await a.oculto("atlas", true);
  const b = almacenNombres(f, writeFile);
  assert.deepEqual(await b.leer(), {
    titulos: { "20990101-000000-1": "Login roto", "sesion-a": "omc v2" },
    proyectos: { "sesion-a": "omc" },
    fijadas: {},
    ocultos: ["atlas"],
    anclados: [],
    orden: { carpetas: [], lideres: {} },
  });
  assert.equal(JSON.parse(readFileSync(f, "utf8")).version, 1);
});

test("nombres: vacío o null deshace, y lo raro no se guarda", async () => {
  const f = tmp();
  const a = almacenNombres(f, writeFile);
  await a.titulo("x", "uno");
  await a.titulo("x", "   ");
  await a.proyecto("s", "omc");
  await a.proyecto("s", null);
  await a.oculto("atlas", true);
  await a.oculto("atlas", false);
  await a.titulo("", "nada");
  await a.titulo("y", 3);
  await a.proyecto("s", 4);
  await a.oculto("atlas", "si");
  await a.titulo("largo", "a".repeat(500));
  const b = await almacenNombres(f, writeFile).leer();
  assert.deepEqual(b.proyectos, {});
  assert.deepEqual(b.ocultos, []);
  assert.deepEqual(Object.keys(b.titulos), ["largo"]);
  assert.equal(b.titulos.largo.length, TITULO_MAX);
});

test("nombres: versión desconocida o JSON roto → vacío, sin romper", async () => {
  const f = tmp();
  writeFileSync(f, JSON.stringify({ version: 9, titulos: { x: "y" } }));
  assert.deepEqual((await almacenNombres(f, writeFile).leer()).titulos, {});
  writeFileSync(f, "{roto");
  assert.deepEqual((await almacenNombres(f, writeFile).leer()).ocultos, []);
});

test("nombres: con otra máquina, lo conocido, lo pendiente y lo soltado sobreviven a un arranque nuevo, y otra versión lee `anclados` igual", async () => {
  const f = tmp();
  const otras = { esta: "laptop", ids: ["pc"], mandar: () => {} };
  const a = almacenNombres(f, writeFile);
  a.conMaquinas(otras);
  await a.conocer("pc", [{ id: "x", ts: 10 }, { id: "y", ts: 20 }]);
  await a.anclar("propio", true);
  await a.anclar("pc:z", true);
  await a.anclar("pc:x", false);
  const b = almacenNombres(f, writeFile);
  b.conMaquinas(otras);
  assert.deepEqual((await b.leer()).anclados, ["pc:y", "propio", "pc:z"]);
  assert.deepEqual((await b.pendientes("pc")).map((p) => [p.id, p.si]), [["x", false], ["z", true]]);
  // Lo de adentro no sale, y en el archivo `anclados` sigue siendo una lista de ids.
  assert.deepEqual(Object.keys(await b.leer()).sort(), ["anclados", "anclados_ts", "fijadas", "ocultos", "orden", "proyectos", "titulos"]);
  assert.deepEqual(JSON.parse(readFileSync(f, "utf8")).anclados, ["propio", "pc:z"]);
});

const OTRAS = { esta: "laptop", ids: ["pc"], mandar: () => {} };

test("nombres: una hora adelantada de afuera se recorta y no arrastra a lo que se fija después", async () => {
  const a = almacenNombres(tmp(), writeFile);
  a.conMaquinas(OTRAS);
  const lejos = Date.now() + 1e11;
  await a.anclar("x", true, lejos);
  await a.conocer("pc", [{ id: "y", ts: lejos }]);
  await a.anclar("propio", true);
  const { anclados, anclados_ts } = await a.leer();
  assert.equal(anclados.at(-1), "propio", "el nuevo va al final");
  for (const id of anclados) assert.ok(anclados_ts![id]! <= Date.now() + MARGEN_HORA + 2, id);
  // Releer lo mismo no lo corre de lugar.
  await a.conocer("pc", [{ id: "y", ts: lejos }]);
  assert.deepEqual((await a.leer()).anclados_ts, anclados_ts);
  await a.anclar("pc:y", false);
  assert.ok((await a.pendientes("pc"))[0]!.ts > lejos, "soltarlo allá gana sobre la hora que ella dijo");
});

test("nombres: sólo se fijan ids de chat, de acá o de una máquina configurada con su prefijo una vez", async () => {
  const f = tmp();
  const a = almacenNombres(f, writeFile);
  a.conMaquinas(OTRAS);
  for (const id of ["nube:x", "laptop:x", "pc:pc:x", "pc:laptop:x", "pc:", ":x", "a b", "../x", "x".repeat(129), `pc:${"x".repeat(129)}`]) await a.anclar(id, true);
  await a.conocer("pc", [{ id: "laptop:x", ts: 1 }, { id: "x".repeat(129), ts: 2 }, { id: "bien", ts: 3 }]);
  await a.conocer("nube", [{ id: "x", ts: 1 }]);
  await a.anclar("ok", true);
  await a.relevarAnclado("ok", "nube:ok");
  assert.deepEqual((await a.leer()).anclados, ["pc:bien", "ok"]);
  const j = JSON.parse(readFileSync(f, "utf8"));
  assert.deepEqual([j.anclados, Object.keys(j.anclados_otras)], [["ok"], ["pc"]]);
});

test("nombres: al actualizar, los fijados sin hora quedan en el orden que se veía, y lo nuevo después", async () => {
  const f = tmp();
  writeFileSync(f, JSON.stringify({ version: 1, anclados: ["l1", "pc:x", "l2", "pc:y"] }));
  const a = almacenNombres(f, writeFile);
  a.conMaquinas(OTRAS);
  assert.deepEqual((await a.leer()).anclados, ["l1", "pc:x", "l2", "pc:y"]);
  // Ya mandados, y la otra (una versión sin hora) los devuelve: siguen en su lugar.
  const p = await a.pendientes("pc");
  await a.conocer("pc", [{ id: "x", ts: 0 }, { id: "y", ts: 0 }]);
  await a.cumplir("pc", p);
  await a.anclar("l3", true);
  assert.deepEqual((await a.leer()).anclados, ["l1", "pc:x", "l2", "pc:y", "l3"]);
  assert.deepEqual(JSON.parse(readFileSync(f, "utf8")).anclados, ["l1", "l2", "l3"]);
});

test("nombres: lo soltado se recuerda tras reiniciar, con tope", async () => {
  const f = tmp();
  const a = almacenNombres(f, async () => {});
  for (let i = 0; i < SOLTADOS_MAX + 5; i++) await a.anclar(`s${i}`, false, 1000 + i);
  await a.anclar("s0", true, 1000);
  await a.anclar("s400", true, 1400);
  assert.deepEqual((await a.leer()).anclados, ["s0"], "del más viejo ya no se acuerda");
  const b = almacenNombres(f, writeFile);
  await b.anclar("x", true, 50);
  await b.anclar("x", false);
  const c = almacenNombres(f, writeFile);
  await c.anclar("x", true, 50);
  assert.deepEqual((await c.leer()).anclados, []);
  await c.anclar("x", true);
  assert.deepEqual((await c.leer()).anclados, ["x"]);
});

test("nombres: un «soltar» repetido con la hora adelantada no deshace lo que se fijó a mano después", async () => {
  const f = tmp();
  const a = almacenNombres(f, writeFile);
  const ts = Date.now() + 10 * MARGEN_HORA;
  await a.anclar("x", true);
  await a.anclar("x", false, ts);
  assert.deepEqual((await a.leer()).anclados, []);
  await a.anclar("x", true);
  await a.anclar("x", false, ts);
  assert.deepEqual((await a.leer()).anclados, ["x"]);
  // Soltarlo y fijarlo otra vez a mano, y reiniciar, no lo olvida.
  await a.anclar("x", false);
  await a.anclar("x", true);
  const b = almacenNombres(f, writeFile);
  await b.anclar("x", false, ts);
  assert.deepEqual((await b.leer()).anclados, ["x"]);
  await b.anclar("x", false, ts + 1);
  assert.deepEqual((await b.leer()).anclados, [], "uno nuevo sí lo suelta");
});
