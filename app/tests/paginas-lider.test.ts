// Memoria única de páginas del líder (RAM + disco), fusión de páginas parciales,
// compatibilidad entre versiones y garantías del guardado en disco (src/hilo/paginas-lider.ts).
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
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
  cubrirCopia,
  empalma,
  esRutaPrivada,
  imagenesDeRespuesta,
  MAX_DISCO_BYTES,
  MAX_DISCO_CHATS,
  MAX_DISCO_MENSAJES,
  pedidorDeFotos,
  pesoDe,
  RECORDADOS,
  recortar,
  sigueSirviendo,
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

const pagina = (n: number, fotos = 0): PaginaLider => ({
  mensajes: Array.from({ length: n }, (_, i) =>
    msg(i, fotos ? { imagenes: [{ tipo: "image/png", datos: "a".repeat(fotos) }] } : {}),
  ),
  desde: 0,
  total: n,
  usage: null,
  transcript: "/t.jsonl",
});

function discoFalso() {
  const mapa = new Map<string, string>();
  let borrados = 0;
  const storage = {
    getItem: (k: string) => mapa.get(k) ?? null,
    setItem: (k: string, v: string) => void mapa.set(k, v),
    removeItem: (k: string) => {
      borrados++;
      mapa.delete(k);
    },
  };
  return { mapa, storage, borrados: () => borrados };
}

test("un chat largo se recuerda por el final, y lo de arriba se vuelve a pedir", () => {
  const p = recortar(pagina(RECORDADOS + 50));
  assert.equal(p.mensajes.length, RECORDADOS);
  assert.equal(p.desde, 50);
  assert.equal(p.mensajes[0]!.i, 50);
  const corto = pagina(3);
  assert.equal(recortar(corto), corto);
});

test("las fotos pesan en RAM: varios chats con fotos no llenan la memoria, y el último visto queda", () => {
  assert.equal(pesoDe(pagina(2)), 2);
  assert.ok(pesoDe(pagina(1, 1_000_000)) > 20);
  // También cuentan las fotos dentro de resultados de herramientas.
  const conToolFoto: PaginaLider = {
    ...pagina(1),
    mensajes: [msg(0, { det: [{ nombre: "Read", entrada: {}, id: "t1", resultado: { texto: "", error: false, imagenes: [{ tipo: "image/png", datos: "b".repeat(1_000_000) }] } }] })],
  };
  assert.ok(pesoDe(conToolFoto) > 20);

  const a = crearAlmacenPaginas(null);
  const pesado = pagina(1, 50_000_000);
  a.poner("a", pesado, false);
  a.poner("b", pesado, false);
  assert.equal(a.ver("a", false), undefined);
  assert.equal(a.ver("b", false), pesado);
});

test("empalma: sólo suma a lo recordado si no hay hueco, sigue el mismo espacio y el chat no se acortó", () => {
  assert.equal(empalma({ total: 10 }, { desde: 5, total: 12 }), true);
  assert.equal(empalma({ total: 10 }, { desde: 11, total: 40 }), false);
  assert.equal(empalma({ total: 10 }, { desde: 0, total: 6 }), false);
  assert.equal(empalma(null, { desde: 0, total: 6 }), false);
  assert.equal(empalma({ total: 10, parcial: true, colaInicio: 4096 }, { desde: 8, total: 12, parcial: true, colaInicio: 4096 }), true);
  assert.equal(empalma({ total: 10, parcial: true, colaInicio: 4096 }, { desde: 8, total: 12, parcial: true, colaInicio: 8192 }), false);
  assert.equal(empalma({ total: 10, parcial: true, colaInicio: 4096 }, { desde: 8, total: 12 }), false);
});

test("combinarPagina descarta mensajes viejos cuando el chat quedó más corto (vuelto atrás desde otro lado)", () => {
  const previa: PaginaLider = {
    mensajes: [msg(0), msg(1), msg(2), msg(3), msg(4)],
    desde: 0,
    total: 5,
    usage: null,
    transcript: "/t.jsonl",
  };
  const acortada = resp([msg(0), msg(1), msg(2)], { desde: 0, hasta: 3, total: 3 });
  const { pagina: nueva } = combinarPagina(previa, acortada);
  assert.equal(nueva.total, 3);
  assert.deepEqual(nueva.mensajes.map((m) => m.i), [0, 1, 2]);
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
  const { pagina: comb, faltanImagenes } = combinarPagina(previa, fresca);
  assert.equal(faltanImagenes, false, "la única foto ya estaba en memoria");
  assert.deepEqual(comb.mensajes[0]!.imagenes, [{ tipo: "image/png", datos: "REAL" }]);
  assert.equal(comb.mensajes.length, 3);
  assert.equal(comb.total, 13);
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
  const { pagina: p1 } = combinarPagina(previa, completa);
  assert.deepEqual(p1.mensajes.map((m) => m.i), [100, 101]);
  assert.equal(p1.desde, 100);
  assert.equal(p1.parcial, undefined);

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
  const { pagina: p1, desplazamiento } = anteponerPagina(previa, anterior);
  assert.equal(desplazamiento, 100);
  assert.equal(p1.parcial, undefined);
  assert.equal(p1.desde, 114);
  assert.equal(p1.total, 119);
  assert.deepEqual(p1.mensajes.map((m) => m.i), [114, 115, 116, 117, 118]);
});

test("conservarImagenes no cruza fotos cuando cambió el espacio de índices ni entre distintos uuid", () => {
  const prev = [msg(0, { uuid: "a", imagenes: [{ tipo: "image/png", datos: "FOTO-A" }] })];
  const nuevo = [msg(0, { uuid: "b", imagenes: [{ tipo: "image/png", datos: "", pendiente: true }] })];
  assert.equal(conservarImagenes(nuevo, prev, false).faltan, true);
  assert.equal(conservarImagenes(nuevo, prev, true).faltan, true);
  assert.equal(conservarImagenes(nuevo, prev, true).mensajes[0]!.imagenes?.[0]!.datos, "");
});

test("PC vieja que ignora sinImagenes/soloImagenes: combinarPagina e imagenesDeRespuesta conservan todas las fotos", () => {
  const fotoU = { tipo: "image/png", datos: "FOTO_USUARIO" };
  const fotoT = { tipo: "image/jpeg", datos: "FOTO_HERRAMIENTA" };
  // Instantánea vieja de disco con marcadores pendientes:
  const deDisco: PaginaLider = {
    mensajes: [msg(10, { imagenes: [{ tipo: "image/png", datos: "", pendiente: true }] })],
    desde: 10,
    total: 11,
    usage: null,
    transcript: "/t.jsonl",
  };
  // La PC vieja ignora `sinImagenes` y devuelve el chat entero con sus fotos reales (sin `imagenesPendientes` ni `parcial`).
  const dePcVieja = resp([
    msg(10, { imagenes: [fotoU] }),
    msg(11, { det: [{ nombre: "Read", entrada: {}, id: "tu1", resultado: { texto: "", error: false, imagenes: [fotoT] } }] }),
  ]);
  const { pagina: p, faltanImagenes } = combinarPagina(deDisco, dePcVieja);
  assert.equal(faltanImagenes, false, "con fotos ya presentes no vuelve a pedir soloImagenes");
  assert.deepEqual(p.mensajes[0]!.imagenes, [fotoU]);
  assert.deepEqual(p.mensajes[1]!.det?.[0]!.resultado?.imagenes, [fotoT]);

  // Si igual se llamó `soloImagenes` contra una PC vieja (p. ej. Misión), devuelve `mensajes` y `imagenesDeRespuesta` saca las fotos.
  const normalizada = imagenesDeRespuesta(dePcVieja, "s1");
  assert.equal(normalizada.imagenes.length, 2);
  assert.deepEqual(normalizada.imagenes[0]!.imagenes, [fotoU]);
  assert.deepEqual(normalizada.imagenes[1]!.det?.tu1, [fotoT]);
});

test("almacén de páginas: instantánea en disco sin base64, tope de chats/mensajes, suscripción y estado abierto", () => {
  const { mapa, storage } = discoFalso();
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
  const crudo = mapa.get(CLAVE_DISCO)!;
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

test("lo guardado en disco tiene tope duro de tamaño aunque los mensajes y herramientas sean enormes", () => {
  const { mapa, storage } = discoFalso();
  const a = crearAlmacenPaginas(storage);
  const detEnorme = Array.from({ length: 60 }, (_, k) => ({
    nombre: "Write",
    id: `tu-${k}`,
    entrada: { file_path: `/ruta/${k}.ts`, content: "Z".repeat(50_000), extra: { grande: "Y".repeat(20_000) } },
    resultado: { texto: "R".repeat(20_000), error: false, imagenes: [{ tipo: "image/png", datos: "B".repeat(40_000) }] },
  }));
  for (let c = 0; c < MAX_DISCO_CHATS; c++) {
    const ms = Array.from({ length: MAX_DISCO_MENSAJES }, (_, k) =>
      msg(k, { texto: "ñ".repeat(20_000), pensado: "p".repeat(20_000), det: detEnorme }),
    );
    a.poner(`enorme-${c}`, { mensajes: ms, desde: 0, total: ms.length, usage: null, transcript: "/t.jsonl" });
    const bytes = new TextEncoder().encode(mapa.get(CLAVE_DISCO) ?? "").length;
    assert.ok(bytes <= MAX_DISCO_BYTES, `pasó el tope en chat ${c}: ${bytes} > ${MAX_DISCO_BYTES}`);
  }
  // También con un tope chico sobre un único chat gigante.
  const chico = discoFalso();
  const aChico = crearAlmacenPaginas(chico.storage, 8 * 1024);
  const ms = Array.from({ length: 20 }, (_, k) => msg(k, { texto: "x".repeat(4_000), det: detEnorme }));
  aChico.poner("solo", { mensajes: ms, desde: 0, total: ms.length, usage: null, transcript: "/t.jsonl" });
  const bytesChico = new TextEncoder().encode(chico.mapa.get(CLAVE_DISCO) ?? "").length;
  assert.ok(bytesChico > 0 && bytesChico <= 8 * 1024, `tope chico: ${bytesChico} bytes`);
});

test("un chat borrado no deja copia ni en RAM ni en disco", () => {
  const { mapa, storage, borrados } = discoFalso();
  const a = crearAlmacenPaginas(storage);
  a.poner("s1", pagina(3));
  a.poner("pc:s2", pagina(3));
  assert.ok(mapa.get(CLAVE_DISCO)?.includes("s1"));
  assert.ok(mapa.get(CLAVE_DISCO)?.includes("pc:s2"));

  a.olvidar("s1");
  assert.equal(a.ver("s1"), undefined);
  assert.ok(!mapa.get(CLAVE_DISCO)?.includes("s1"));

  // Borrar por sid pelado limpia también su copia con prefijo de máquina.
  a.olvidar("s2");
  assert.equal(a.ver("pc:s2"), undefined);
  assert.equal(mapa.has(CLAVE_DISCO), false, "al quedar vacío saca la clave de localStorage");
  assert.equal(borrados(), 1);

  // `fuente.ts` olvida al cerrar o borrar del historial.
  const fuenteSrc = readFileSync(new URL("../src/datos/fuente.ts", import.meta.url), "utf8");
  assert.match(fuenteSrc, /async liderCerrar\(sid, motivo\)[\s\S]*?paginasLider\.olvidar\(sid\)/);
  assert.match(fuenteSrc, /async historialBorrar\(sid\)[\s\S]*?if \(r\.ok\) paginasLider\.olvidar\(sid\)/);
});

test("un chat de Privado nunca deja copia en disco y la vista de Privado no toca este almacén", () => {
  assert.equal(esRutaPrivada("/boveda/estado/claude/projects/x/s.jsonl"), true);
  assert.equal(esRutaPrivada("/home/ana/.local/share/trama/boveda/estado/s.jsonl"), true);
  assert.equal(esRutaPrivada("C:\\Users\\ana\\AppData\\Local\\trama\\boveda\\s.jsonl"), true);
  assert.equal(esRutaPrivada("/home/ana/.claude/projects/-home-ana/s.jsonl"), false);

  const { mapa, storage } = discoFalso();
  const a = crearAlmacenPaginas(storage);
  a.poner("normal", pagina(2));
  a.poner("priv-1", { ...pagina(2), transcript: "/home/ana/.local/share/trama/boveda/estado/priv-1.jsonl" });
  a.poner("priv-2", { ...pagina(2), transcript: "/boveda/estado/priv-2.jsonl" });
  assert.equal(a.ver("priv-1"), undefined);
  assert.equal(a.ver("priv-2"), undefined);
  const crudo = mapa.get(CLAVE_DISCO) ?? "";
  assert.ok(crudo.includes("normal"));
  assert.ok(!crudo.includes("priv-1"));
  assert.ok(!crudo.includes("priv-2"));

  // Ningún archivo de `src/privado/` importa `paginas-lider` ni nombra su clave en localStorage.
  const dirPrivado = path.join(import.meta.dirname, "..", "src", "privado");
  for (const ent of readdirSync(dirPrivado, { recursive: true, withFileTypes: true })) {
    if (!ent.isFile()) continue;
    const txt = readFileSync(path.join(ent.parentPath, ent.name), "utf8");
    assert.ok(!txt.includes("paginas-lider") && !txt.includes(CLAVE_DISCO), `${ent.name} no puede usar paginas-lider`);
  }
});

test("el chat arranca con lo recordado y lo guarda al cambiar", () => {
  const lider = readFileSync(new URL("../src/hilo/Lider.tsx", import.meta.url), "utf8");
  assert.match(lider, /useState<Pagina \| null>\(\(\) => \(sid \? \(paginasLider\.ver\(sid, conDisco\) \?\? null\) : null\)\)/);
  assert.match(lider, /paginasLider\.poner\(sid, pag, conDisco\)/);
});

/** Los mensajes `a..b` del chat, contados con `d` de menos (como los cuenta la cola de un archivo grande). */
const tramo = (a: number, b: number, d = 0) => Array.from({ length: b - a }, (_, k) => msg(a + k - d, { uuid: `u-${a + k}` }));
const vistaDe = (r: RespuestaHilo) => combinarPagina(null, r).pagina;

test("el motor soltó el archivo entero y contesta con la cola: lo que la persona subió a leer no se pierde", () => {
  const vista = vistaDe(resp(tramo(800, 1000)));
  const cola = resp(tramo(951, 1002, 940), { parcial: true, colaInicio: 4096 });
  const { pagina: p, desplazamiento } = combinarPagina(vista, cola);
  assert.equal(desplazamiento, 0);
  assert.deepEqual([p.desde, p.total, p.mensajes.length, p.parcial], [800, 1002, 202, undefined]);
  assert.ok(p.mensajes.every((m) => m.uuid === `u-${m.i}`));
});

test("de la cola a los índices reales: lo ya visto se corre y no se repite ni se pierde nada", () => {
  const vista = vistaDe(resp(tramo(950, 1000, 940), { parcial: true, colaInicio: 4096 }));
  const { pagina: p, desplazamiento: d } = combinarPagina(vista, resp(tramo(952, 1002)));
  assert.equal(d, 940);
  assert.deepEqual([p.desde, p.total, p.mensajes.length, p.parcial], [950, 1002, 52, undefined]);
  assert.ok(p.mensajes.every((m) => m.uuid === `u-${m.i}`));
});

test("dos colas que empiezan en otro byte se suman por el mensaje que comparten; si el chat se acortó, no", () => {
  const vista = vistaDe(resp(tramo(100, 150, 90), { parcial: true, colaInicio: 4096 }));
  const p = combinarPagina(vista, resp(tramo(98, 152, 60), { parcial: true, colaInicio: 2048 })).pagina;
  assert.deepEqual([p.desde, p.total, p.colaInicio], [10, 62, 4096]);
  assert.ok(p.mensajes.every((m) => m.uuid === `u-${m.i + 90}`));
  const corto = combinarPagina(vista, resp(tramo(90, 120, 60), { parcial: true, colaInicio: 2048 }));
  assert.deepEqual([corto.pagina.mensajes.at(-1)!.uuid, corto.pagina.mensajes.length, corto.desplazamiento], ["u-119", 30, 0]);
});

test("una página anterior que llega cuando lo pintado ya se cuenta desde otro lado se descarta", () => {
  const pedida = vistaDe(resp(tramo(950, 1000, 940), { parcial: true, colaInicio: 4096 }));
  assert.equal(sigueSirviendo(pedida, combinarPagina(pedida, resp(tramo(951, 1001, 940), { parcial: true, colaInicio: 4096 })).pagina), true);
  assert.equal(sigueSirviendo(pedida, combinarPagina(pedida, resp(tramo(952, 1002))).pagina), false);
  assert.equal(sigueSirviendo(pedida, null), false);
});

test("las fotos que llegan contadas desde otro lado no van a parar a otro mensaje", () => {
  const foto = [{ tipo: "image/png", datos: "AAA" }];
  const ms = tramo(950, 960, 940);
  const r = aplicarImagenes(ms, [{ i: 12, uuid: "u-955", imagenes: foto }]);
  assert.deepEqual(r.filter((m) => m.imagenes).map((m) => m.uuid), ["u-955"]);
  assert.equal(aplicarImagenes(ms, [{ i: 12, uuid: "u-12", imagenes: foto }]), ms);
});

test("un chat cerrado o borrado desde otro dispositivo sale del disco; con su máquina apagada, queda", () => {
  const { mapa, storage } = discoFalso();
  const a = crearAlmacenPaginas(storage);
  for (const s of ["aca-1", "pc:queda", "pc:borrado", "otra:apagada"]) a.poner(s, pagina(2));
  const quedan = () => Object.keys(JSON.parse(mapa.get(CLAVE_DISCO)!)).sort();
  a.depurar([]);
  assert.equal(quedan().length, 4);
  a.depurar(["aca-1", "pc:queda"]);
  assert.deepEqual(quedan(), ["aca-1", "otra:apagada", "pc:queda"]);
  const barra = readFileSync(new URL("../src/barra/Barra.tsx", import.meta.url), "utf8");
  assert.match(barra, /paginasLider\.depurar\(\[\.\.\.r\.lideres/);
});

test("la copia recortada del disco se reemplaza por la página nueva: nada queda cortado ni con fotos esperando", () => {
  const { storage } = discoFalso();
  const largo = "z".repeat(20_000);
  const real = (a: number, b: number, d = 0) => tramo(a, b, d).map((m) => ({ ...m, texto: largo, imagenes: [{ tipo: "image/png", datos: "", pendiente: true as const }] }));
  crearAlmacenPaginas(storage).poner("s", vistaDe(resp(real(940, 1000, 900), { parcial: true, colaInicio: 4096 })));
  const vista = crearAlmacenPaginas(storage).ver("s")!;
  assert.ok(vista.mensajes.some((m) => m.texto.length < largo.length), "la copia está recortada");
  // 25 mensajes nuevos: la página trae los últimos 50 y no llega al comienzo de la copia.
  const { pagina: p, faltanImagenes } = combinarPagina(vista, resp(real(975, 1025, 800), { parcial: true, colaInicio: 9000, imagenesPendientes: true }));
  assert.ok(p.mensajes.every((m) => m.texto.length === largo.length), "ningún mensaje recortado");
  assert.deepEqual([p.mensajes[0]!.uuid, p.mensajes.length, faltanImagenes], ["u-975", 50, true]);
  assert.ok(p.desde > 0, "lo anterior se pide al subir");
  // Los que ya se veían conservan su número (y su `key`): no se vuelven a dibujar.
  const antes = new Map(vista.mensajes.map((m) => [m.uuid, m.i]));
  assert.ok(p.mensajes.filter((m) => antes.has(m.uuid)).every((m) => antes.get(m.uuid) === m.i));
  assert.equal(p.deDisco, undefined);
});

test("al traer un chat de la terminal, la base sale de lo pintado y no del total de la cola", () => {
  const vista = vistaDe(resp(tramo(900, 1000)));
  const p = combinarPagina(vista, resp(tramo(952, 1002, 940), { parcial: true, colaInicio: 4096 })).pagina;
  assert.equal(p.total, 1002);
  const lider = readFileSync(new URL("../src/hilo/Lider.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(lider, /salir\(c\.total\)/);
  assert.match(lider, /salir\(pagina\.total\)/);
});

test("un chat borrado que era el último de su máquina sale del disco si la máquina contestó", () => {
  const { mapa, storage } = discoFalso();
  const a = crearAlmacenPaginas(storage);
  for (const s of ["pc:ultimo", "otra:apagada"]) a.poner(s, pagina(2));
  a.depurar([], [""]);
  assert.equal(Object.keys(JSON.parse(mapa.get(CLAVE_DISCO)!)).length, 2);
  a.depurar([], ["", "pc"]);
  assert.deepEqual(Object.keys(JSON.parse(mapa.get(CLAVE_DISCO)!)), ["otra:apagada"]);
  a.poner("propio", pagina(2));
  a.depurar([], [""]);
  assert.deepEqual(Object.keys(JSON.parse(mapa.get(CLAVE_DISCO)!)), ["otra:apagada"]);
});

test("quien estaba leyendo arriba en la copia del disco no pierde su lugar: se traen las páginas que falten antes de reemplazarla", async () => {
  const { storage } = discoFalso();
  crearAlmacenPaginas(storage).poner("s", vistaDe(resp(tramo(940, 1000, 900), { parcial: true, colaInicio: 4096 })));
  const vista = crearAlmacenPaginas(storage).ver("s")!;
  const fresca = resp(tramo(990, 1040, 960), { parcial: true, colaInicio: 9000 });
  const pedidos: unknown[] = [];
  const r = await cubrirCopia(vista, fresca, async (antes, ancla) => {
    pedidos.push([antes, ancla.antesUuid]);
    return resp(tramo(940, 990), { total: 1040, desplazamiento: 960 });
  });
  assert.deepEqual(pedidos, [[30, "u-990"]]);
  const { pagina: p, desplazamiento } = combinarPagina(vista, r);
  assert.deepEqual([p.desde, p.total, p.mensajes.length, p.parcial, desplazamiento], [940, 1040, 100, undefined, 900]);
  assert.ok(p.mensajes.every((m) => m.uuid === `u-${m.i}`));
  // Si ya la cubre, no se pide nada.
  const cubre = resp(tramo(960, 1010, 900), { parcial: true, colaInicio: 4096 });
  assert.equal(await cubrirCopia(vista, cubre, () => assert.fail("no hacía falta")), cubre);
});

test("las fotos que ya estaban viajando sirven aunque entre otra recarga, y no se piden dos veces", async () => {
  const foto = (u: string) => ({ i: 0, uuid: u, imagenes: [{ tipo: "image/png", datos: "AAA" }] });
  const sueltan: ((x: { version: number; id: string; imagenes: ReturnType<typeof foto>[] }) => void)[] = [];
  const llegadas: string[] = [];
  let faltan = false;
  let mismoChat = true;
  const pedir = pedidorDeFotos({
    pedir: () => new Promise((ok) => sueltan.push(ok)),
    sirve: () => mismoChat,
    llegaron: (l) => (llegadas.push(...l.map((x) => x.uuid!)), faltan),
  });
  const a = pedir(50);
  void pedir(50); // otra recarga del mismo chat, con las fotos en camino
  assert.equal(sueltan.length, 1);
  sueltan[0]!({ version: 1, id: "s", imagenes: [foto("u-1")] });
  await a;
  assert.deepEqual([llegadas, sueltan.length], [["u-1"], 1]);

  // Si la otra recarga trajo una foto más, se pide al terminar.
  faltan = true;
  const b = pedir(50);
  void pedir(50);
  sueltan[1]!({ version: 1, id: "s", imagenes: [] });
  await new Promise((ok) => setImmediate(ok));
  assert.equal(sueltan.length, 3);
  // Y si ya se mira otro chat, no se pega nada.
  mismoChat = false;
  sueltan[2]!({ version: 1, id: "s", imagenes: [foto("u-2")] });
  await b;
  assert.deepEqual(llegadas, ["u-1"]);

  const lider = readFileSync(new URL("../src/hilo/Lider.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(lider, /mia !== lectura\.current \|\| !imgs/);
  assert.match(lider, /sirve: \(\) => sidActual\.current === sid/);
});

test("lo que quedó tras la última compactación no se borra mientras se cuenta el chat entero", () => {
  const vista = { ...vistaDe(resp(tramo(950, 1000, 940), { parcial: true, colaInicio: 4096 })), dejo: 61_000 };
  const cola = (x: Partial<RespuestaHilo>) => resp(tramo(951, 1001, 940), { parcial: true, colaInicio: 4096, ...x });
  assert.equal(combinarPagina(vista, cola({ conteoPendiente: true })).pagina.dejo, 61_000);
  assert.equal(combinarPagina(vista, cola({})).pagina.dejo, undefined);
});
