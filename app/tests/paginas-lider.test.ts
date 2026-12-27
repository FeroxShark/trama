// Caché de páginas del líder, fusión de páginas parciales y pegado de imágenes diferidas (src/hilo/paginas-lider.ts).
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Mensaje, RespuestaHilo } from "../src/datos/contrato";
import {
  anclaAnterior,
  anteponerPagina,
  aplicarImagenes,
  CLAVE_DISCO,
  combinarPagina,
  conservarImagenes,
  crearAlmacenPaginas,
  MAX_DISCO_CHATS,
  MAX_DISCO_MENSAJES,
  type PaginaLider,
} from "../src/hilo/paginas-lider.ts";

const msg = (i: number, extra: Partial<Mensaje> = {}): Mensaje => ({
  i,
  rol: i % 2 === 0 ? "user" : "assistant",
  texto: `mensaje ${i}`,
  herramientas: [],
  ts: "2026-12-27T10:00:00Z",
  modelo: i % 2 === 0 ? null : "claude-opus-5-5",
  uuid: `u-${i}`,
  ...extra,
});

const resp = (mensajes: Mensaje[], extra: Partial<RespuestaHilo> = {}): RespuestaHilo => ({
  version: 1,
  id: "s1",
  proyecto: "",
  transcript: "/t.jsonl",
  total: mensajes.length ? mensajes.at(-1)!.i + 1 : 0,
  desde: mensajes.length ? mensajes[0]!.i : 0,
  hasta: mensajes.length ? mensajes.at(-1)!.i + 1 : 0,
  mensajes,
  usage: null,
  modelo: null,
  ...extra,
});

test("aplicarImagenes pega fotos de usuario y de resultados por uuid o por índice", () => {
  const m0 = msg(10, { imagenes: [{ tipo: "image/png", datos: "", pendiente: true }] });
  const m1 = msg(11, {
    uuid: undefined,
    det: [{ nombre: "Read", entrada: {}, id: "tu1", resultado: { texto: "", error: false, imagenes: [{ tipo: "image/jpeg", datos: "", pendiente: true }] } }],
  });
  const out = aplicarImagenes([m0, m1], [
    { i: 999, uuid: "u-10", imagenes: [{ tipo: "image/png", datos: "AAA" }] },
    { i: 11, det: { tu1: [{ tipo: "image/jpeg", datos: "BBB" }] } },
  ]);
  assert.deepEqual(out[0]!.imagenes, [{ tipo: "image/png", datos: "AAA" }]);
  assert.deepEqual(out[1]!.det?.[0]!.resultado?.imagenes, [{ tipo: "image/jpeg", datos: "BBB" }]);
});

test("combinarPagina conserva fotos ya cargadas al refrescar y evita bajarlas de nuevo", () => {
  const previa: PaginaLider = {
    mensajes: [msg(10, { imagenes: [{ tipo: "image/png", datos: "REAL" }] }), msg(11)],
    desde: 10,
    total: 12,
    usage: null,
    transcript: "/t.jsonl",
    parcial: true,
    colaInicio: 4096,
  };
  const fresca = resp(
    [msg(10, { imagenes: [{ tipo: "image/png", datos: "", pendiente: true }] }), msg(11), msg(12)],
    { desde: 10, hasta: 13, total: 13, parcial: true, colaInicio: 4096, imagenesPendientes: true },
  );
  const { pagina, faltanImagenes } = combinarPagina(previa, fresca);
  assert.equal(faltanImagenes, false, "la única foto ya estaba en memoria");
  assert.deepEqual(pagina.mensajes[0]!.imagenes, [{ tipo: "image/png", datos: "REAL" }]);
  assert.equal(pagina.mensajes.length, 3);
  assert.equal(pagina.total, 13);
});

test("combinarPagina no mezcla índices cuando cambia el origen parcial o pasa a lectura completa", () => {
  const previa: PaginaLider = {
    mensajes: [msg(10, { uuid: "viejo-10" }), msg(11, { uuid: "viejo-11" })],
    desde: 10,
    total: 12,
    usage: null,
    transcript: "/t.jsonl",
    parcial: true,
    colaInicio: 4096,
  };
  const completa = resp([msg(100, { uuid: "real-100" }), msg(101, { uuid: "real-101" })], { desde: 100, hasta: 102, total: 102 });
  const { pagina } = combinarPagina(previa, completa);
  assert.deepEqual(pagina.mensajes.map((m) => m.i), [100, 101]);
  assert.equal(pagina.desde, 100);
  assert.equal(pagina.parcial, undefined);

  // También si otra lectura parcial empezó desde otro byte del archivo.
  const otraCola = resp([msg(5, { uuid: "otra-5" }), msg(6, { uuid: "otra-6" })], { desde: 5, hasta: 7, total: 7, parcial: true, colaInicio: 8192 });
  const r2 = combinarPagina(previa, otraCola);
  assert.deepEqual(r2.pagina.mensajes.map((m) => m.i), [5, 6]);
  assert.equal(r2.pagina.colaInicio, 8192);
});

test("anteponerPagina aplica desplazamiento y anclaAnterior ubica el primer mensaje con uuid", () => {
  const previa: PaginaLider = {
    mensajes: [msg(16, { uuid: undefined }), msg(17, { uuid: "ancla" }), msg(18, { uuid: "u-18" })],
    desde: 16,
    total: 19,
    usage: null,
    transcript: "/t.jsonl",
    parcial: true,
    colaInicio: 4096,
  };
  assert.deepEqual(anclaAnterior(previa), { parcial: true, antesUuid: "ancla", antesOffset: 1, parcialTotal: 19 });

  const anterior = resp([msg(114, { uuid: "u-114" }), msg(115, { uuid: "u-115" })], { desde: 114, hasta: 116, total: 119, desplazamiento: 100 });
  const { pagina, desplazamiento } = anteponerPagina(previa, anterior);
  assert.equal(desplazamiento, 100);
  assert.equal(pagina.parcial, undefined);
  assert.equal(pagina.desde, 114);
  assert.equal(pagina.total, 119);
  assert.deepEqual(pagina.mensajes.map((m) => m.i), [114, 115, 116, 117, 118]);
});

test("conservarImagenes no cruza fotos por índice cuando cambió el espacio de índices", () => {
  const prev = [msg(0, { uuid: "a", imagenes: [{ tipo: "image/png", datos: "FOTO-A" }] })];
  const nuevo = [msg(0, { uuid: "b", imagenes: [{ tipo: "image/png", datos: "", pendiente: true }] })];
  const res = conservarImagenes(nuevo, prev, false);
  assert.equal(res.faltan, true);
  assert.equal(res.mensajes[0]!.imagenes?.[0]!.datos, "");
});

test("almacén de páginas: instantánea en disco sin base64, tope de chats/mensajes, suscripción y estado abierto", () => {
  const disco = new Map<string, string>();
  const storage = { getItem: (k: string) => disco.get(k) ?? null, setItem: (k: string, v: string) => void disco.set(k, v) };
  const a1 = crearAlmacenPaginas(storage);
  let avisos = 0;
  const soltarSub = a1.suscribir("s0", () => avisos++);
  const soltarAbierto = a1.abrir("s0");
  assert.equal(a1.estaAbierto("s0"), true);

  for (let c = 0; c < MAX_DISCO_CHATS + 3; c++) {
    const ms = Array.from({ length: MAX_DISCO_MENSAJES + 10 }, (_, k) =>
      msg(k, k === MAX_DISCO_MENSAJES + 9 ? { imagenes: [{ tipo: "image/png", datos: "BASE64_ENORME".repeat(500) }] } : {}),
    );
    a1.poner(`s${c}`, { mensajes: ms, desde: 0, total: ms.length, usage: null, transcript: "/t.jsonl" });
  }
  assert.equal(avisos, 1);
  soltarSub();
  soltarAbierto();
  assert.equal(a1.estaAbierto("s0"), false);

  // En disco no queda base64 y se respetan ambos topes (chats y mensajes).
  const crudo = disco.get(CLAVE_DISCO)!;
  assert.ok(!crudo.includes("BASE64_ENORME"), "el base64 no va a localStorage");
  const guardado = JSON.parse(crudo) as Record<string, PaginaLider>;
  assert.equal(Object.keys(guardado).length, MAX_DISCO_CHATS);

  // Otra instancia (tras recargar la app) recupera el último chat al instante con imágenes marcadas pendientes.
  const a2 = crearAlmacenPaginas(storage);
  const ult = a2.ver(`s${MAX_DISCO_CHATS + 2}`);
  assert.ok(ult);
  assert.equal(ult.mensajes.length, MAX_DISCO_MENSAJES);
  assert.deepEqual(ult.mensajes.at(-1)!.imagenes, [{ tipo: "image/png", datos: "", pendiente: true }]);
  assert.equal(a2.ver("s0"), undefined, "el chat más viejo salió por el tope");
});
