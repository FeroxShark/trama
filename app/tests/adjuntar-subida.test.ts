// Adjuntar a un chat de otra máquina con la red lenta: la ficha y su avance desde el principio, una sola copia, cancelar y mandar antes
// de que termine. La subida recorre lo de verdad: la cola de la caja, el cliente de otra máquina (maquina-cliente.ts), un motor
// (crearRemoto) y `guardarArchivo`, con un cable en el medio que deja pasar de a poco lo que se sube.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import net from "node:net";
import path from "node:path";
import { crearRemoto } from "../electron/remoto.ts";
import { armarClienteMaquina } from "../electron/maquina-cliente.ts";
import { guardarArchivo } from "../electron/archivos.ts";
import { ARCHIVO_MAX } from "../electron/imagenes.ts";
import { PARTE_MIN, subirPorPartes } from "../src/datos/subir-por-partes.ts";
import { colaDeSubidas, falta, medida, preparando, type Tarea } from "../src/hilo/adjuntar-logica.ts";
import { origenesDe, sumarAdjuntos, type Adjunto, type Archivo } from "../src/hilo/adjuntos.ts";
import { esperarHasta } from "./esperar.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const IP = "127.0.0.2";
const tmp = carpetaTemporal("trama-subida-");
const preload = path.join(tmp, "preload.cjs");
writeFileSync(preload, "");
const cerrar: (() => unknown)[] = [];
after(async () => {
  for (const c of cerrar.reverse()) await c();
  rmSync(tmp, { recursive: true, force: true });
});

let vez = 0;
/** La PC (un motor que guarda adjuntos) y el cable lento hasta ella. `pausa`: ms por cada 64 KB que suben. */
async function dosMaquinas(pausa = 4) {
  const dir = path.join(tmp, `adjuntos-${++vez}`);
  const pedidos: number[] = [];
  const motor = crearRemoto({
    dist: tmp,
    preload,
    nombres: ["pc.test"],
    propias: [],
    entra: async (ip) => ip.startsWith("127."),
    async llamar(canal, args) {
      if (canal !== "lider:archivo") throw new Error("canal desconocido");
      pedidos.push((args[0] as { datos: Uint8Array }).datos.byteLength);
      return guardarArchivo(dir, args[0]);
    },
    consulta: () => ({}),
    seFue: () => {},
    changelog: "",
    latidoMs: 60_000,
    graciaMs: 60_000,
  });
  const destino = ((await motor.escuchar(IP, 0)).address() as net.AddressInfo).port;
  const abiertos = new Set<net.Socket>();
  const cable = net.createServer((a) => {
    const b = net.connect(destino, IP);
    for (const s of [a, b]) (abiertos.add(s), s.on("error", () => {}), s.on("close", () => abiertos.delete(s)));
    a.on("data", (d: Buffer) => {
      a.pause();
      setTimeout(() => (b.write(d), a.resume()), (pausa * d.length) / 65536);
    });
    a.on("end", () => b.end());
    b.pipe(a);
  });
  await new Promise<void>((ok) => cable.listen(0, IP, ok));
  const pc = armarClienteMaquina({ ip: IP, puerto: (cable.address() as net.AddressInfo).port, host: "pc.test", alEvento: () => {}, latidoMs: 60_000 });
  cerrar.push(() => (pc.cerrar(), abiertos.forEach((s) => s.destroy()), cable.close()));
  await esperarHasta(() => pc.estado().fase === "conectada");
  return { dir, pedidos, pc, guardados: () => guardados(dir) };
}

/** Todo lo que quedó en la carpeta de adjuntos de la PC. */
const guardados = (dir: string): string[] => {
  try {
    return readdirSync(dir).flatMap((d) => readdirSync(path.join(dir, d)).map((f) => path.join(dir, d, f)));
  } catch {
    return [];
  }
};

/** La caja de un chat de la PC, armada como `tareaDeCaja`. */
function caja(m: Awaited<ReturnType<typeof dosMaquinas>>) {
  const cola = colaDeSubidas({ crear: () => "blob:x", soltar: () => {} });
  let lista: readonly Adjunto[] = [];
  const repetidos: string[] = [];
  const tarea: Tarea<Archivo & { origen: File }> = {
    preparar: async (f, control) => {
      const datos = new Uint8Array(await f.arrayBuffer());
      const ruta = await subirPorPartes((x) => m.pc.pedir("lider:archivo", [x]) as Promise<string>, { nombre: f.name, datos }, control);
      return { nombre: f.name, ruta, origen: f };
    },
    adjuntas: () => origenesDe(lista),
    repetido: (n) => repetidos.push(n),
    entregar: (l) => (lista = sumarAdjuntos(lista, l).lista),
    explicar: (e) => ({ motivo: (e as Error).message, reintentable: true }),
  };
  return { cola, tarea, repetidos, lista: () => lista, soltar: (...fs: File[]) => cola.subir("c", fs, tarea) };
}

const video = (nombre: string, mb: number, semilla = 1) => {
  const d = new Uint8Array(mb * 1024 * 1024);
  for (let i = 0; i < d.length; i += 997) d[i] = (i + semilla) % 251;
  return new File([d], nombre, { type: "video/mp4" });
};

test("la ficha está apenas se suelta, el avance es el que llegó a la PC y queda una copia igual", async () => {
  const m = await dosMaquinas();
  const c = caja(m);
  const vistos: number[] = [];
  c.cola.escuchar(() => {
    const h = c.cola.leer("c")[0]?.hecho;
    if (h !== undefined && h !== vistos.at(-1)) vistos.push(h);
  });
  const f = video("clase.mp4", 3);
  const fin = c.soltar(f);
  assert.deepEqual(c.cola.leer("c").map((x) => [x.nombre, x.estado, x.total]), [["clase.mp4", "preparando", f.size]]);
  await fin;
  assert.equal(vistos[0], 0);
  assert.equal(vistos.at(-1), f.size);
  assert.ok(vistos.length > 3, `avance en pasos: ${vistos}`);
  assert.deepEqual(vistos, [...vistos].sort((a, b) => a - b));
  assert.equal(m.guardados().length, 1);
  assert.equal(path.basename(m.guardados()[0]), "clase.mp4");
  assert.ok(readFileSync(m.guardados()[0]).equals(Buffer.from(await f.arrayBuffer())), "llegó igual");
  assert.equal(c.lista().length, 1);
});

test("el mismo archivo soltado otra vez (en la misma tanda, en camino o ya puesto) queda una sola vez", async () => {
  const m = await dosMaquinas();
  const c = caja(m);
  const uno = c.soltar(video("a.mp4", 1), video("a.mp4", 1));
  const dos = c.soltar(video("a.mp4", 1));
  await Promise.all([uno, dos]);
  await c.soltar(video("a.mp4", 1));
  assert.equal(m.guardados().length, 1);
  assert.equal(c.lista().length, 1);
  assert.deepEqual(c.repetidos, ["a.mp4", "a.mp4", "a.mp4"]);
  assert.equal(c.cola.leer("c").length, 0);
  // Mismo nombre y tamaño con otro contenido: es otro archivo.
  await c.soltar(video("a.mp4", 1, 7));
  assert.equal(c.lista().length, 2);
  assert.equal(m.guardados().length, 2);
});

test("la cruz corta la subida: no sigue mandando y en la PC no queda nada", async () => {
  const m = await dosMaquinas(20);
  const c = caja(m);
  const fin = c.soltar(video("largo.mp4", 6));
  await esperarHasta(() => (c.cola.leer("c")[0]?.hecho ?? 0) > 0);
  c.cola.quitar("c", c.cola.leer("c")[0].id);
  await fin;
  // El pedido que iba en viaje termina y detrás sale el aviso de que se cortó (una parte sin datos).
  await esperarHasta(() => m.pedidos.at(-1) === 0 && m.guardados().length === 0);
  assert.ok(m.pedidos.reduce((a, b) => a + b, 0) < 6 * 1024 * 1024, "no subió entero");
  assert.equal(c.lista().length, 0);
  assert.equal(c.cola.fallas("c").n, 0, "cancelar no es fallar");
});

test("mandar antes de que termine: se sabe cuánto falta y todavía no hay nada que mandar sin él", async () => {
  const m = await dosMaquinas(20);
  const c = caja(m);
  const f = video("charla.mp4", 4);
  const fin = c.soltar(f);
  await esperarHasta(() => (c.cola.leer("c")[0]?.hecho ?? 0) > 0);
  assert.equal(preparando(c.cola.leer("c")), true);
  const resta = falta(c.cola.leer("c"));
  assert.ok(resta > 0 && resta < f.size);
  assert.equal(c.lista().length, 0);
  await fin;
  assert.equal(preparando(c.cola.leer("c")), false);
  assert.equal(falta(c.cola.leer("c")), 0);
  assert.equal(c.lista().length, 1);
  assert.deepEqual(medida(4 * 1024 * 1024, 12.3 * 1024 * 1024, "es"), { hecho: "4", total: "12", unidad: "MB" });
  assert.deepEqual(medida(2.4 * 1024 * 1024, 6.1 * 1024 * 1024, "es"), { hecho: "2,4", total: "6,1", unidad: "MB" });
});

test("si la PC es de antes (no conoce las partes), el archivo va entero", async () => {
  const largos: number[] = [];
  const ruta = await subirPorPartes(async (x) => (largos.push(x.datos.byteLength), "/pc/adjuntos/x/v.mp4"), { nombre: "v.mp4", datos: new Uint8Array(3 * PARTE_MIN) });
  assert.equal(ruta, "/pc/adjuntos/x/v.mp4");
  assert.deepEqual(largos, [PARTE_MIN, 3 * PARTE_MIN]);
});

test("las partes no aflojan nada: tope, orden, id y nombre", async () => {
  const dir = path.join(tmp, "controles");
  const parte = (p: object, datos = new Uint8Array(10), nombre = "../../x.mp4") => guardarArchivo(dir, { nombre, datos, parte: p });
  await assert.rejects(parte({ desde: 0, total: ARCHIVO_MAX + 1 }));
  await assert.rejects(parte({ desde: 0, total: 5 }));
  await assert.rejects(parte({ desde: 3, total: 100 }));
  await assert.rejects(parte({ id: "../..", desde: 0, total: 100 }));
  assert.equal(guardados(dir).length, 0);
  const id = (await parte({ desde: 0, total: 20 })).slice("parte:".length);
  await assert.rejects(parte({ id, desde: 0, total: 20 }), "repetida");
  await assert.rejects(parte({ id, desde: 10, total: 30 }), "cambió el total");
  await assert.rejects(guardarArchivo(path.join(tmp, "otra"), { nombre: "x", datos: new Uint8Array(10), parte: { id, desde: 10, total: 20 } }), "otra carpeta");
  assert.equal(await parte({ id, desde: 10, total: 20 }), path.join(dir, id, "x.mp4"));
});
