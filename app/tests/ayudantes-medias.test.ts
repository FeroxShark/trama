// Ajustes de los ayudantes (seguir solo, repetidos, revisar) y el que frena a medias: no se dibuja ni se avisa como terminado.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { after, test } from "node:test";
import { carpetaTemporal } from "../scripts/temporales.mjs";
import { avisoDeRemoto, avisoDeTexto, textoParaLider, type AvisoWorker } from "../electron/avisos-worker.ts";
import { cierreDeWorker } from "../electron/avisos-worker-disco.ts";
import { guardarModelos, leerModelos } from "../electron/modelos-config.ts";
import type { AvisoRemoto } from "../electron/workers-remotos.ts";
import type { Item } from "../src/barra/arbol.ts";
import type { Hilo } from "../src/datos/contrato.ts";

// En src/ los imports no llevan extensión (los resuelve Vite): acá se los lleva al .ts.
registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith(".") && !/\.\w+$/.test(spec) && ctx.parentURL?.startsWith("file:") && existsSync(path.resolve(path.dirname(fileURLToPath(ctx.parentURL)), `${spec}.ts`))) return next(`${spec}.ts`, ctx);
    return next(spec, ctx);
  },
});
const { noTermino } = await import("../src/barra/arbol.ts");
const { estadoFila } = await import("../src/hilo/estado-chat-logica.ts");
const { filasDeAviso, tonoDeEstado } = await import("../src/hilo/sistema-logica.ts");
const { borradorDe, configDe, ponerAyudantes, sucio } = await import("../src/paneles/modelos-borrador.ts");

const tmp = carpetaTemporal("ayudantes-");
const ruta = path.join(tmp, "modelos.json");
after(() => rmSync(tmp, { recursive: true, force: true }));
const leer = () => JSON.parse(readFileSync(ruta, "utf8"));

test("sin las claves los tres están prendidos; apagar uno escribe sólo ése y no borra lo demás", async () => {
  writeFileSync(ruta, JSON.stringify({ version: 1, desconocido: { a: 1 }, excluir: ["fable"] }));
  const e = await leerModelos(undefined, ruta);
  const b = borradorDe(e);
  assert.deepEqual(b.ayudantes, { seguir_solo: true, avisar_repetidos: true, revisar_entre_si: true });
  assert.equal(sucio(e, b), false);

  const apagado = ponerAyudantes(b, "revisar_entre_si", false);
  assert.equal(sucio(e, apagado), true);
  const guardado = await guardarModelos(configDe(apagado), e.config, ruta);
  assert.equal(leer().revisar_entre_si, false);
  assert.equal("seguir_solo" in leer(), false);
  assert.deepEqual(leer().desconocido, { a: 1 });
  assert.deepEqual(leer().excluir, ["fable"]);
  assert.equal(borradorDe(guardado).ayudantes.revisar_entre_si, false);

  await guardarModelos(configDe(ponerAyudantes(borradorDe(guardado), "seguir_solo", false)), guardado.config, ruta);
  assert.equal(leer().seguir_solo, false);
  assert.equal(leer().revisar_entre_si, false);

  const otra = await leerModelos(undefined, ruta);
  await guardarModelos(configDe(ponerAyudantes(borradorDe(otra), "revisar_entre_si", true)), otra.config, ruta);
  assert.equal("revisar_entre_si" in leer(), false, "prendido no se escribe");
  assert.equal(leer().seguir_solo, false);
});

test("un valor que no es sí o no se rechaza y no escribe", async () => {
  writeFileSync(ruta, JSON.stringify({ version: 1 }));
  const antes = readFileSync(ruta, "utf8");
  const config = (await leerModelos(undefined, ruta)).config;
  await assert.rejects(guardarModelos({ ...config, avisar_repetidos: "no" } as never, undefined, ruta));
  assert.equal(readFileSync(ruta, "utf8"), antes);
});

const hilo = (p: Partial<Hilo>) => ({ id: "w1", estado: "entregado", en_cola: false, frenado_en: null, ...p }) as Hilo;

test("el que frenó a medias no está terminado, y el que siguió solo tampoco cuenta como falla", () => {
  assert.equal(estadoFila(hilo({})), "termino");
  assert.equal(estadoFila(hilo({ a_medias: "contexto" })), "medias");
  assert.equal(estadoFila(hilo({ a_medias: "turnos", continua: "w2" })), "siguio");
  assert.equal(estadoFila(hilo({ a_medias: "tiempo", estado: "integrado" })), "termino");
  const item = (h: Hilo) => ({ estado: h.estado, h }) as Item;
  assert.equal(noTermino(item(hilo({ fallo: true }))), true);
  assert.equal(noTermino(item(hilo({ fallo: true, a_medias: "tiempo", continua: "w2" }))), false);
});

const aviso = (p: Partial<AvisoWorker>): AvisoWorker => ({ tipo: "fin", clave: "w1:fin", id: "w1", proyecto: "atlas", tarea: "Ordenar la lista", modelo: "m", jefe_id: "l1", jefe: null, motivo: "", ts: 1, ...p });
const estadoDe = (a: AvisoWorker) => avisoDeTexto(textoParaLider(a))?.trabajos.map((x) => x.estado);

test("la tarjeta del aviso dice «a medias» o «siguió solo», solo y en tanda", () => {
  assert.deepEqual(estadoDe(aviso({})), ["termino"]);
  assert.deepEqual(estadoDe(aviso({ aMedias: true })), ["medias"]);
  assert.deepEqual(estadoDe(aviso({ aMedias: true, siguioCon: "w2" })), ["siguio"]);
  const tanda = aviso({ tipo: "tanda", lineas: [aviso({ aMedias: true }), aviso({ id: "w3", aMedias: true, siguioCon: "w4" })] });
  assert.deepEqual(estadoDe(tanda), ["medias", "siguio"]);
  assert.equal(tonoDeEstado("medias"), "aviso");
  assert.notEqual(tonoDeEstado("siguio"), "ok");
  const filas = (["termino", "siguio", "medias"] as const).map((estado) => ({ id: estado, tarea: "", falla: false, estado }));
  assert.deepEqual(filasDeAviso(filas).visibles.map((x) => x.id), ["medias", "siguio", "termino"]);
});

test("otra máquina: el aviso distingue a medias y siguió solo, con lo que anotó pa", async () => {
  const dir = path.join(tmp, "atlas");
  mkdirSync(dir, { recursive: true });
  const id = "20261229-101500-1";
  writeFileSync(path.join(dir, `${id}.listo`), "rc=0\n");
  writeFileSync(path.join(dir, `${id}.hilo`), "a_medias=contexto\ncontinua=20261229-111500-2\n");
  const c = await cierreDeWorker(tmp, { id, proyecto: "atlas" });
  assert.equal(c?.aMedias, true);
  assert.equal(c?.continua, "20261229-111500-2");

  const remoto = (p: Partial<AvisoRemoto>): AvisoRemoto => ({ clave: `${id}:fin`, tipo: "fin", corrida: id, pedido: "p1", proyecto: "atlas", jefe_id: "l1", rc: 0, resultado: "RESULTADO: hice una parte.", falta: "", motivo: "", ts: 1, ...p });
  const medias = avisoDeRemoto("servidor", remoto({ aMedias: true }), 2)!;
  assert.match(textoParaLider(medias), /quedó a medias\./);
  assert.deepEqual(estadoDe(medias), ["medias"]);
  const siguio = avisoDeRemoto("servidor", remoto({ aMedias: true, continua: "20261229-111500-2" }), 2)!;
  assert.match(textoParaLider(siguio), /siguió solo en servidor con el id 20261229-111500-2/);
  assert.deepEqual(estadoDe(siguio), ["siguio"]);
  // Una máquina con un Trama anterior no manda los campos: se avisa como siempre.
  assert.deepEqual(estadoDe(avisoDeRemoto("servidor", remoto({}), 2)!), ["termino"]);
});
