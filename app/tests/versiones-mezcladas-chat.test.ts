// Versiones mezcladas entre laptop y PC al abrir un chat grande con fotos:
// 1) PC vieja (ignora `sinImagenes`/`soloImagenes`/`parcial` y no comprime en gzip) + laptop nuevo.
// 2) Laptop viejo (no manda `sinImagenes`/`soloImagenes`/`parcial` ni `accept-encoding: gzip`) + PC nueva.
// 3) Ambos nuevos: primera pantalla por la cola con gzip + imágenes diferidas sin leer el archivo entero.
import { after, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import http from "node:http";
import { registerHooks } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { esperarHasta } from "./esperar.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith(".") && spec.endsWith(".js") && ctx.parentURL?.includes("/electron/")) {
      const ts = path.join(path.dirname(fileURLToPath(ctx.parentURL)), spec.slice(0, -3) + ".ts");
      if (existsSync(ts)) return next(spec.slice(0, -3) + ".ts", ctx);
    }
    return next(spec, ctx);
  },
});

const tmp = carpetaTemporal("trama-mezcladas-");
process.env.HILOS_STATE = path.join(tmp, "estado");
process.env.HILOS_SESIONES = path.join(tmp, "sesiones");
process.env.CLAUDE_CONFIG_DIR = path.join(tmp, "claude");
process.env.PA_STATE = path.join(tmp, "pa");
process.env.PROYECTOS_REGISTRY = path.join(tmp, "registry.json");
mkdirSync(process.env.HILOS_STATE, { recursive: true });
mkdirSync(process.env.HILOS_SESIONES, { recursive: true });
writeFileSync(process.env.PROYECTOS_REGISTRY, "{}");
const preload = path.join(tmp, "preload.cjs");
writeFileSync(preload, "");

const { crearRemoto } = await import("../electron/remoto.ts");
const { armarClienteMaquina, CANAL_SALUDO } = await import("../electron/maquina-cliente.ts");
const { HUELLA, PROTOCOLO } = await import("../electron/maquinas-contrato.ts");
const { COLA_UMBRAL, lecturas, olvidarConv } = await import("../electron/conv-cache.ts");
const { dirProyecto, paginaDe } = await import("../electron/lider-arma.ts");
const { conResultados } = await import("../electron/hilo-resultados.ts");
const lider = await import("../electron/lider.ts");
const {
  anclaAnterior,
  anteponerPagina,
  aplicarImagenes,
  combinarPagina,
  imagenesDeRespuesta,
} = await import("../src/hilo/paginas-lider.ts");
import type { PaginaLider } from "../src/hilo/paginas-lider.ts";
import type { RespuestaHilo } from "../src/datos/contrato";

const IP = "127.0.0.1";
const SID = "00000000-0000-4000-8000-000000000099";
const SALUDO = { version: 1, protocolo: PROTOCOLO, huella: HUELLA, maquina: "pc" };
const FOTO_VIEJA = "V".repeat(120_000);
const FOTO_NUEVA = "N".repeat(120_000);
const FOTO_TOOL = "T".repeat(120_000);

const l = (o: unknown) => JSON.stringify(o) + "\n";

// Transcript de >1,5 MB (> COLA_UMBRAL) con 120 mensajes visibles (60 turnos), fotos al principio y al final.
const dirProy = path.join(process.env.CLAUDE_CONFIG_DIR!, "projects", dirProyecto(os.homedir()));
mkdirSync(dirProy, { recursive: true });
const archivo = path.join(dirProy, `${SID}.jsonl`);
{
  const lineas: string[] = [];
  for (let i = 0; i < 60; i++) {
    const imgU = i === 0 ? FOTO_VIEJA : i === 59 ? FOTO_NUEVA : i < 8 ? "R".repeat(120_000) : null;
    lineas.push(
      l({
        type: "user",
        uuid: `u-${i}`,
        timestamp: `2026-12-27T10:${String(Math.floor(i / 60)).padStart(2, "0")}:${String(i % 60).padStart(2, "0")}Z`,
        message: {
          content: imgU
            ? [
                { type: "text", text: `pedido ${i}` },
                { type: "image", source: { type: "base64", media_type: "image/png", data: imgU } },
              ]
            : `pedido ${i}`,
        },
      }),
    );
    if (i === 59) {
      lineas.push(
        l({
          type: "assistant",
          uuid: `a-${i}`,
          timestamp: "2026-12-27T10:59:30Z",
          message: {
            id: `m-${i}`,
            model: "claude-opus-5-5",
            content: [
              { type: "text", text: `respuesta ${i}` },
              { type: "tool_use", id: "tu-foto", name: "Read", input: { file_path: "/foto.png" } },
            ],
            usage: { input_tokens: 10 },
          },
        }),
      );
      lineas.push(
        l({
          type: "user",
          uuid: `tr-${i}`,
          timestamp: "2026-12-27T10:59:31Z",
          message: {
            content: [{ type: "tool_result", tool_use_id: "tu-foto", content: [{ type: "image", source: { type: "base64", media_type: "image/jpeg", data: FOTO_TOOL } }] }],
          },
        }),
      );
    } else {
      lineas.push(
        l({
          type: "assistant",
          uuid: `a-${i}`,
          timestamp: `2026-12-27T10:${String(Math.floor(i / 60)).padStart(2, "0")}:${String(i % 60).padStart(2, "0")}Z`,
          message: {
            id: `m-${i}`,
            model: "claude-opus-5-5",
            content: [{ type: "text", text: `respuesta ${i}` }],
            usage: { input_tokens: 10 },
          },
        }),
      );
    }
  }
  writeFileSync(archivo, lineas.join(""));
  assert.ok(statSync(archivo).size > COLA_UMBRAL * 2);
}

after(() => rmSync(tmp, { recursive: true, force: true }));

beforeEach(() => {
  olvidarConv();
  lecturas.completas = lecturas.incrementales = lecturas.colas = 0;
});

/** Manejador de `lider:conversacion` de una PC nueva (idéntico al de `nucleo.ts`). */
function manejarPcNueva(canal: string, args: unknown[]) {
  if (canal === CANAL_SALUDO) return Promise.resolve(SALUDO);
  if (canal === "lider:conversacion") {
    const x = (args[0] ?? {}) as Record<string, unknown>;
    const p = {
      sid: String(x.sid ?? ""),
      n: Number(x.n) > 0 ? Number(x.n) : 50,
      antes: (x.antes as number | null | undefined) ?? null,
      ...(x.sinImagenes === true ? { sinImagenes: true } : {}),
      ...(x.parcial === true ? { parcial: true } : {}),
      ...(typeof x.antesUuid === "string" ? { antesUuid: x.antesUuid } : {}),
      ...(typeof x.antesOffset === "number" ? { antesOffset: x.antesOffset } : {}),
      ...(typeof x.parcialTotal === "number" ? { parcialTotal: x.parcialTotal } : {}),
    };
    return x.soloImagenes === true ? lider.imagenesLider(p) : lider.conversacionLider(p);
  }
  return Promise.reject(new Error(`canal desconocido: ${canal}`));
}

/** Pedido crudo por HTTP `/rpc` sin `accept-encoding: gzip`, como hace un laptop viejo. */
function pedirSinGzip(puerto: number, canal: string, args: unknown[]): Promise<{ enc: string | undefined; valor: unknown }> {
  return new Promise((ok, mal) => {
    const cuerpo = JSON.stringify({ canal, args });
    const req = http.request(
      {
        host: IP,
        port: puerto,
        path: "/rpc",
        method: "POST",
        headers: {
          host: `pc.test:${puerto}`,
          origin: `http://pc.test:${puerto}`,
          "x-trama-cliente": "abcdef0123456789",
          "content-type": "application/json",
          "content-length": Buffer.byteLength(cuerpo),
        },
      },
      (res) => {
        const partes: Buffer[] = [];
        res.on("data", (b: Buffer) => partes.push(b));
        res.on("end", () => {
          const j = JSON.parse(Buffer.concat(partes).toString("utf8")) as { ok: boolean; valor?: unknown; error?: string };
          if (!j.ok) return mal(new Error(j.error));
          ok({ enc: res.headers["content-encoding"], valor: j.valor });
        });
      },
    );
    req.on("error", mal);
    req.end(cuerpo);
  });
}

test("laptop viejo (sin sinImagenes, parcial ni gzip) contra PC nueva: ve el chat entero y todas sus fotos", async (t) => {
  const r = crearRemoto({
    dist: tmp,
    preload,
    nombres: ["pc.test"],
    propias: [],
    entra: async () => true,
    llamar: manejarPcNueva,
    consulta: () => ({}),
    seFue: () => {},
    changelog: "",
    latidoMs: 60_000,
    graciaMs: 60_000,
  });
  const srv = await r.escuchar(IP, 0);
  t.after(() => new Promise<void>((ok) => (srv.close(() => ok()), srv.closeAllConnections())));
  const puerto = (srv.address() as { port: number }).port;

  // Primera página sin pedir `sinImagenes`, `parcial` ni `gzip`.
  const p1 = await pedirSinGzip(puerto, "lider:conversacion", [{ sid: SID, antes: null }]);
  assert.equal(p1.enc, undefined, "no comprime si el laptop viejo no mandó accept-encoding");
  const r1 = p1.valor as RespuestaHilo;
  assert.equal(r1.parcial, undefined, "al cliente viejo le devuelve índices reales");
  assert.equal(r1.imagenesPendientes, undefined);
  assert.equal(r1.total, 120);
  assert.equal(r1.desde, 70);
  assert.equal(r1.mensajes.length, 50);
  // Las fotos del último turno llegaron completas en la primera respuesta.
  assert.equal(r1.mensajes.at(-2)?.imagenes?.[0]?.datos, FOTO_NUEVA);
  assert.equal(r1.mensajes.at(-1)?.det?.[0]?.resultado?.imagenes?.[0]?.datos, FOTO_TOOL);

  // El laptop viejo sube hasta el principio pidiendo sólo `{ sid, antes }`, sin `parcial`: no se pierde ningún mensaje ni foto.
  const todos = [...r1.mensajes];
  let desde = r1.desde;
  while (desde > 0) {
    const p = await pedirSinGzip(puerto, "lider:conversacion", [{ sid: SID, antes: desde }]);
    assert.equal(p.enc, undefined);
    const rx = p.valor as RespuestaHilo;
    todos.unshift(...rx.mensajes);
    desde = rx.desde;
  }
  assert.equal(todos.length, 120);
  assert.deepEqual(
    todos.map((m) => m.i),
    Array.from({ length: 120 }, (_, i) => i),
  );
  assert.equal(todos[0]?.imagenes?.[0]?.datos, FOTO_VIEJA);

  // También `pa:hilo` sin `sinImagenes` devuelve las fotos de resultados enteras (compatibilidad del worker).
  const est = await import("../electron/conv-cache.ts").then((m) => m.convDe(SID, archivo));
  const hiloBase = {
    version: 1,
    id: "w1",
    mensajes: [{ i: 0, ts: "2026-12-27T10:59:30Z", herramientas_det: [{ nombre: "Read", entrada: {} }] }],
  };
  const hiloViejo = conResultados(hiloBase, est);
  assert.equal(hiloViejo.imagenesPendientes, undefined);
  assert.equal(hiloViejo.mensajes[0].herramientas_det[0].resultado.imagenes[0].datos, FOTO_TOOL);
});

test("laptop nuevo (con sinImagenes, parcial y gzip) contra PC vieja (ignora opciones nuevas y no comprime): ve el chat entero y todas sus fotos", async (t) => {
  // Servidor de PC vieja: ignora `sinImagenes`, `soloImagenes`, `parcial`, `antesUuid` y responde JSON plano sin gzip.
  const srv = http.createServer((req, res) => {
    if (req.url?.startsWith("/eventos")) {
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.write("event: hola\ndata: {}\n\n");
      return;
    }
    const partes: Buffer[] = [];
    req.on("data", (b: Buffer) => partes.push(b));
    req.on("end", async () => {
      const { canal, args } = JSON.parse(Buffer.concat(partes).toString("utf8")) as { canal: string; args: unknown[] };
      let valor: unknown;
      if (canal === CANAL_SALUDO) {
        valor = { ...SALUDO, huella: "vieja" };
      } else if (canal === "lider:conversacion") {
        const x = (args[0] ?? {}) as { sid?: string; n?: number; antes?: number | null };
        // PC vieja: sólo conoce `sid`, `n`, `antes` y arma `paginaDe` completa (con fotos, sin `parcial` ni `imagenesPendientes`).
        const est = await import("../electron/conv-cache.ts").then((m) => m.convDe(String(x.sid ?? ""), archivo));
        valor = paginaDe(est, String(x.sid ?? ""), archivo, { n: Number(x.n) > 0 ? Number(x.n) : 50, antes: x.antes ?? null });
      }
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true, valor }));
    });
  });
  await new Promise<void>((ok) => srv.listen(0, IP, ok));
  t.after(() => new Promise<void>((ok) => (srv.close(() => ok()), srv.closeAllConnections())));
  const puerto = (srv.address() as { port: number }).port;

  const cliente = armarClienteMaquina({
    ip: IP,
    puerto,
    host: "pc.test",
    alEvento: () => {},
    alCambiar: () => {},
    alResincronizar: () => {},
    latidoMs: 60_000,
    pausasMs: [20, 40],
  });
  t.after(() => cliente.cerrar());
  await esperarHasta(() => cliente.estado().acceso === "leer");

  // Primera carga (incluso partiendo de una copia en disco con marcadores pendientes).
  const copiaDisco: PaginaLider = {
    mensajes: [{ i: 118, rol: "user", texto: "pedido 59", herramientas: [], ts: null, modelo: null, uuid: "u-59", imagenes: [{ tipo: "image/png", datos: "", pendiente: true }] }],
    desde: 118,
    total: 120,
    usage: null,
    transcript: archivo,
  };
  const r1 = (await cliente.pedir("lider:conversacion", [{ sid: SID, antes: null, sinImagenes: true, parcial: true }])) as RespuestaHilo;
  const comb = combinarPagina(copiaDisco, r1);
  assert.equal(comb.faltanImagenes, false, "la PC vieja ya devolvió todas las fotos");
  let pag = comb.pagina;
  assert.equal(pag.parcial, undefined);
  assert.equal(pag.mensajes.at(-2)?.imagenes?.[0]?.datos, FOTO_NUEVA);
  assert.equal(pag.mensajes.at(-1)?.det?.[0]?.resultado?.imagenes?.[0]?.datos, FOTO_TOOL);

  // Sube página por página hasta el inicio: todo entero y con la foto inicial.
  while (pag.desde > 0) {
    const ant = (await cliente.pedir("lider:conversacion", [{ sid: SID, antes: pag.desde, sinImagenes: true }])) as RespuestaHilo;
    const res = anteponerPagina(pag, ant);
    assert.equal(res.desplazamiento, 0);
    assert.equal(res.faltanImagenes, false);
    pag = res.pagina;
  }
  assert.equal(pag.mensajes.length, 120);
  assert.equal(pag.mensajes[0]?.imagenes?.[0]?.datos, FOTO_VIEJA);

  // Si Misión pide `soloImagenes: true` contra la PC vieja, `imagenesDeRespuesta` igual saca las fotos de `mensajes`.
  const crudoImgs = await cliente.pedir("lider:conversacion", [{ sid: SID, antes: null, soloImagenes: true }]);
  const norm = imagenesDeRespuesta(crudoImgs, SID);
  assert.equal(norm.imagenes.find((x) => x.uuid === "u-59")?.imagenes?.[0]?.datos, FOTO_NUEVA);
  assert.equal(norm.imagenes.find((x) => x.i === 119)?.det?.["tu-foto"]?.[0]?.datos, FOTO_TOOL);
});

test("ambos nuevos: primera pantalla y sus fotos diferidas leen sólo la cola; al subir pasa a índices reales sin perder nada", async (t) => {
  const r = crearRemoto({
    dist: tmp,
    preload,
    nombres: ["pc.test"],
    propias: [],
    entra: async () => true,
    llamar: manejarPcNueva,
    consulta: () => ({}),
    seFue: () => {},
    changelog: "",
    latidoMs: 60_000,
    graciaMs: 60_000,
  });
  const srv = await r.escuchar(IP, 0);
  t.after(() => new Promise<void>((ok) => (srv.close(() => ok()), srv.closeAllConnections())));
  const puerto = (srv.address() as { port: number }).port;

  const cliente = armarClienteMaquina({
    ip: IP,
    puerto,
    host: "pc.test",
    alEvento: () => {},
    alCambiar: () => {},
    alResincronizar: () => {},
    latidoMs: 60_000,
    pausasMs: [20, 40],
  });
  t.after(() => cliente.cerrar());
  await esperarHasta(() => cliente.estado().acceso === "si");

  // Primera pantalla: cola + sinImagenes.
  const r1 = (await cliente.pedir("lider:conversacion", [{ sid: SID, antes: null, sinImagenes: true, parcial: true }])) as RespuestaHilo;
  assert.equal(r1.parcial, true);
  assert.equal(r1.imagenesPendientes, true);
  assert.deepEqual([lecturas.completas, lecturas.colas], [0, 1]);
  const comb = combinarPagina(null, r1);
  assert.equal(comb.faltanImagenes, true);
  let pag = comb.pagina;
  assert.equal(pag.mensajes.at(-2)?.imagenes?.[0]?.pendiente, true);

  // Segundo viaje: `soloImagenes: true` usa la cola tibia en RAM, nunca lee el archivo entero.
  const imgs = imagenesDeRespuesta(await cliente.pedir("lider:conversacion", [{ sid: SID, antes: null, n: 50, soloImagenes: true }]), SID);
  assert.equal(lecturas.completas, 0, "soloImagenes no debe leer el archivo entero");
  pag = { ...pag, mensajes: aplicarImagenes(pag.mensajes, imgs.imagenes) };
  assert.equal(pag.mensajes.at(-2)?.imagenes?.[0]?.datos, FOTO_NUEVA);
  assert.equal(pag.mensajes.at(-1)?.det?.[0]?.resultado?.imagenes?.[0]?.datos, FOTO_TOOL);

  // Al subir, traduce el ancla parcial a índices reales y recorre hasta el principio con todas las fotos.
  while (pag.desde > 0) {
    const opts = { sinImagenes: true, ...(pag.parcial ? anclaAnterior(pag) : {}) };
    const ant = (await cliente.pedir("lider:conversacion", [{ sid: SID, antes: pag.desde, ...opts }])) as RespuestaHilo;
    const res = anteponerPagina(pag, ant);
    pag = res.pagina;
    if (res.faltanImagenes) {
      const im = imagenesDeRespuesta(await cliente.pedir("lider:conversacion", [{ sid: SID, antes: ant.hasta, n: Math.max(1, ant.mensajes.length), soloImagenes: true }]), SID);
      pag = { ...pag, mensajes: aplicarImagenes(pag.mensajes, im.imagenes) };
    }
  }
  assert.equal(pag.parcial, undefined);
  assert.equal(pag.mensajes.length, 120);
  assert.deepEqual(
    pag.mensajes.map((m) => m.i),
    Array.from({ length: 120 }, (_, i) => i),
  );
  assert.equal(pag.mensajes[0]?.imagenes?.[0]?.datos, FOTO_VIEJA);
  assert.equal(pag.mensajes.at(-2)?.imagenes?.[0]?.datos, FOTO_NUEVA);
});
