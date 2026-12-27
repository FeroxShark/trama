// Un líder lanza tres workers juntos (uno `--leer`, uno que queda en cola): cada uno tiene que nacer adentro de su chat, con su título,
// desde la primera vez que se dibuja. Nunca como tarjeta suelta. Se repite el orden real de `pa`: `.jefe`/`.log`/`.pid` antes del fork
// (con el `lanzarAsync` de verdad), la fila de `pa --hilos` mientras no hay nada más, después `.corrida`/`.sid`, `.hilo` y el evento
// `inicio`, que llega a la barra de esta máquina o, por la unión, a la de otra que la mira.
import { after } from "node:test";
import { testPosix as test } from "./plataforma.ts";
import assert from "node:assert/strict";
import { appendFileSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { lanzarAsync } from "../electron/cli/pa/async.ts";
import { cmdHilos } from "../electron/cli/pa/hilos.ts";
import { prologo } from "../electron/cli/pa/entorno.ts";
import { completarCola, conLider } from "../electron/cola-pa.ts";
import { eventosDe } from "../electron/eventos-pa.ts";
import { crearMaquinas } from "../electron/maquinas.ts";
import type { ClienteMaquina, OpcionesMaquina } from "../electron/maquina-cliente.ts";
import { llegadoDeEvento, unirHilos } from "../src/barra/llegados-logica.ts";
import { armarArbol, arrancando } from "../src/barra/arbol.ts";
import { calientesDe, sueltosCalientes } from "../src/barra/calientes-logica.ts";
import type { EventoPa, Hilo, Lider } from "../src/datos/contrato.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const raiz = realpathSync(carpetaTemporal("nace-en-su-chat-"));
const pids: number[] = [];
after(() => {
  for (const p of pids)
    try {
      process.kill(p, "SIGKILL");
    } catch {}
  rmSync(raiz, { recursive: true, force: true });
});

const LIDER = "2e155a93-0c51-475d-871a-000000000001";
let salida = "";
const env = { HOME: raiz, USERPROFILE: raiz, PA_STATE: path.join(raiz, "estado"), PA_JEFE: "lider-1", PA_JEFE_ID: LIDER, PATH: process.env.PATH };
const pa = prologo([], env, { out: (s) => (salida += s), err: () => {} });

type W = { proyecto: string; leer: boolean; titulo?: string; tarea: string; cola?: boolean; id: string; dir: string };
const WORKERS: Omit<W, "id" | "dir">[] = [
  { proyecto: "trama", leer: false, titulo: "Pasar de una foto a otra", tarea: "Objetivo: pasar fotos" },
  { proyecto: "trama", leer: true, tarea: "Objetivo: auditar la rama" },
  { proyecto: "diseno", leer: false, titulo: "Chats más chicos", tarea: "Objetivo: achicar la lista", cola: true },
];

const lider = (id: string): Lider => ({ id, nombre: "lider-1", proyecto: "sistema", titulo: "optimización", actividad: ahora(), creado: 1, cache_ttl_s: null, cache_vence: 0, origen: "app", pid: 1, vivo: true, ocupado: true, modelo: null, effort: null });
const ahora = () => Math.floor(Date.now() / 1000);

/** Lo que ve la barra con esas filas: nada suelto y cada worker adentro de su chat, con título. */
function adentro(filas: Hilo[], jefe: string, cuales: W[]) {
  const arbol = armarArbol(filas, { lideres: [lider(jefe)], ahora: ahora(), sinActivas: true });
  const sueltas = arbol.carpetas.flatMap((c) => c.ramas.filter((r) => !r.lider).flatMap((r) => [...r.vivas, ...r.viejas]));
  assert.deepEqual(sueltas.map((x) => x.h.id), [], "ninguno suelto en la lista");
  assert.deepEqual(sueltosCalientes(arbol.carpetas), [], "ninguna tarjeta suelta en Calientes");
  const [chat] = calientesDe(arbol.carpetas, ahora());
  assert.deepEqual(chat?.workers.map((x) => x.h.id).sort(), cuales.map((w) => (jefe.startsWith("pc:") ? `pc:${w.id}` : w.id)).sort());
  for (const w of cuales) {
    const h = chat!.workers.find((x) => x.h.id.endsWith(w.id))!.h;
    assert.equal(h.titulo ?? null, w.titulo ?? null, `título de ${w.tarea}`);
    assert.equal(h.tarea, w.tarea);
    assert.ok(!arrancando(h, ahora()), "no dice «Arrancando…»");
  }
}

async function filasDePa(): Promise<Hilo[]> {
  salida = "";
  assert.equal(await cmdHilos(pa, ["--json"]), 0);
  const d = JSON.parse(salida) as { hilos: Hilo[] };
  await completarCola(d.hilos, pa.state);
  return d.hilos;
}

/** La unión de la laptop mirando a la PC: devuelve lo que le llega a su ventana por `eventos:pa`. */
function desdeOtraMaquina(eventos: unknown): EventoPa[] {
  let opts: OpcionesMaquina | undefined;
  const sano = { fase: "conectada", saludo: null, acceso: "si" } as const;
  const cliente: ClienteMaquina = { estado: () => sano, pedir: async () => null, cerrar() {} };
  const llegaron: EventoPa[] = [];
  const junta = crearMaquinas({
    config: { esta: "laptop", maquinas: [{ id: "pc", nombre: "PC", url: "http://100.64.0.5:8791" }] },
    alEvento: (canal, d) => void (canal === "eventos:pa" && llegaron.push(...(d as EventoPa[]))),
    alCambio() {},
    cliente: (o) => ((opts = o), cliente),
  });
  opts!.alCambiar!(sano);
  opts!.alEvento!("eventos:pa", eventos);
  junta!.cerrar();
  return llegaron;
}

test("tres workers de un líder nacen adentro de su chat y con título: en cola, --leer y por evento, acá y desde otra máquina", async () => {
  const ws: W[] = [];
  for (const w of WORKERS) {
    const dir = path.join(pa.state, w.proyecto);
    mkdirSync(dir, { recursive: true });
    // espera-justificada: el hijo falso queda vivo (como el `pa` que espera puesto) hasta el SIGKILL del final
    const cuerpo = `require("fs").writeFileSync(require("path").join(${JSON.stringify(dir)},process.env.PA_TS+".${w.cola || w.leer ? "cola" : "puesto"}"),"1");setTimeout(()=>{},60000);`;
    // El id lleva el pid de quien lanza y el segundo: dos del mismo proyecto en el mismo segundo chocarían, así que el id va reservado.
    const id = `20261223-01040${ws.length}-${process.pid}`;
    await lanzarAsync(pa, { proyecto: w.proyecto, slug: w.proyecto, dir, leer: w.leer, hijoArgs: [], comando: [process.execPath, "-e", cuerpo], idReservado: id, pedido: { tarea: w.tarea, modelo: "claude-sonnet-5-6", effort: "high", titulo: w.titulo } });
    pids.push(Number(readFileSync(path.join(dir, `${id}.pid`), "utf8")));
    ws.push({ ...w, id, dir });
  }

  // 1. Sólo `.jefe`/`.log`/`.pid`: lo que lista `pa --hilos`.
  adentro(await filasDePa(), LIDER, ws);

  // 2. Los que consiguen puesto: `.corrida`/`.sid`, `.hilo` y recién el evento `inicio`.
  const arrancan = ws.filter((w) => !w.cola);
  for (const w of arrancan) {
    const x = (e: string) => path.join(w.dir, `${w.id}.${e}`);
    writeFileSync(x("corrida"), `proyecto=${w.proyecto}\nleer=${w.leer ? 1 : 0}\njefe=lider-1\njefe_id=${LIDER}\n`);
    writeFileSync(x("sid"), `sid-${w.id}`);
    // Un pedido largo delante del título, como los de verdad.
    writeFileSync(x("hilo"), `tarea=${w.tarea}\nmodelo=claude-sonnet-5-6\neffort=high\nrama=\nleer=${w.leer ? 1 : 0}\nlanzo=jefe\njefe=lider-1\njefe_id=${LIDER}\ntitulo=${w.titulo ?? ""}\n`);
    appendFileSync(path.join(pa.state, "eventos.jsonl"), `${JSON.stringify({ version: 1, ts: ahora(), tipo: "inicio", id: w.id, proyecto: w.proyecto })}\n`);
  }
  const eventos = await conLider(eventosDe(readFileSync(path.join(pa.state, "eventos.jsonl"), "utf8")), pa.state);
  const pintar = (es: EventoPa[]) => unirHilos([], new Map(es.map((e) => [e.id, llegadoDeEvento(e)])), ahora());

  // La lista (~11 s) todavía no los trae: lo primero que se dibuja es el evento.
  adentro(pintar(eventos), LIDER, arrancan);
  const remotos = pintar(desdeOtraMaquina(eventos));
  assert.equal(remotos.length, arrancan.length);
  assert.ok(remotos.every((h) => h.maquina === "pc"));
  adentro(remotos, `pc:${LIDER}`, arrancan);
});

test("un evento sin quien lo haya lanzado sigue como hoy: suelto", async () => {
  const [e] = await conLider([{ tipo: "inicio", id: "20261223-010409-1", proyecto: "trama", ts: ahora() }], pa.state);
  const arbol = armarArbol([llegadoDeEvento(e!)], { lideres: [lider(LIDER)], ahora: ahora(), sinActivas: true });
  assert.equal(sueltosCalientes(arbol.carpetas).length, 1);
});
