// El armado del panel «Misión» (PanelMision.tsx): la barra de pasos, lo que está en marcha y lo ya hecho, a partir de la bitácora de la sesión
// (`pa --sesion`), las corridas del líder y las preguntas del tablero. Puro, con extensión en los imports: lo prueba tests/mision.test.ts.
// Acá no hay ninguna acción para integrar ni aprobar: integran y publican los agentes; la persona contesta preguntas y, a lo sumo, deshace.
// El panel dice con palabras qué pasa en el chat (la franja de estado), qué le toca a la persona («Tu turno») y qué tareas hay: todo lo que
// decide qué frase y en qué orden está acá, puro y probado; el componente sólo dibuja.
import type { Hilo, Uso } from "../datos/contrato.ts";
import type { Item, Tablero } from "../datos/tablero.ts";
import type { SesionLider } from "../../electron/sesion-lider-texto.ts";
import { cacheAplica } from "../../electron/cache.ts";
import { esDeCarpeta } from "./panel-tablero-logica.ts";

/** Cuántas tareas hechas quedan a la vista: el resto, plegado en «N más». */
export const TOPE_HECHO = 3;
/** Sin objetivo anotado (o sin su hora), la misión son las últimas horas. */
export const MISION_SIN_OBJETIVO_S = 12 * 3600;
/** Desde acá un objetivo con actividad posterior se muestra como viejo. */
export const OBJETIVO_VIEJO_S = 6 * 3600;
/** Con más tareas que estas, la barra es continua. */
export const TOPE_PUNTOS = 12;

/** Entre armar «Deshacer» y confirmarlo tiene que pasar esto, para que un doble clic no haga el revert de una. */
export const ESPERA_CONFIRMAR_MS = 500;
/** Qué hace un clic en «Deshacer». `detalle` es el `detail` del clic (2 o más: parte de un doble clic; 0: teclado). */
export function toqueDeshacer(armadoEn: number | null, ahora: number, detalle: number): "nada" | "armar" | "confirmar" {
  if (detalle > 1) return "nada";
  if (armadoEn === null) return "armar";
  return ahora - armadoEn >= ESPERA_CONFIRMAR_MS ? "confirmar" : "nada";
}

/** Un tramo de la barra de tareas: una tarea hecha, una que espera a la persona o una que falta. */
export type Segmento = "hecho" | "espera" | "falta";

export type Marcha = { h: Hilo; estado: "trabajando" | "colgado" | "cola" | "frenado" };

export type Accion = "ver" | "deshacer";
export type Hecho =
  | { clave: string; tipo: "integrado"; titulo: string; cuando: number | null; h: Hilo | null; acciones: Accion[] }
  | { clave: string; tipo: "publicado" | "hecho"; titulo: string; cuando: number | null; h: null; acciones: Accion[] };

export type Mision = {
  objetivo: string;
  /** Cuándo se anotó un objetivo que quedó viejo (epoch s); `null` si está al día. */
  viejoDesde: number | null;
  tareas: Tareas;
  marcha: Marcha[];
  /** Las corridas del líder que ya no están en marcha (terminadas, integradas, descartadas…): sólo se cuentan. */
  terminados: number;
  /** Todo lo hecho en la misión, con sus acciones. */
  hecho: Hecho[];
};

/** Lo que corre o espera su turno: lo demás ya terminó. Un worker en cola tiene `en_cola`. */
export function estaEnMarcha(h: Hilo): boolean {
  return h.estado === "trabajando" || h.estado === "colgado" || (h.en_cola && !h.sin_arrancar);
}

const estadoMarcha = (h: Hilo): Marcha["estado"] => (h.en_cola ? "cola" : h.frenado_en ? "frenado" : h.estado === "colgado" ? "colgado" : "trabajando");

const PUBLICADA = /\bpublicad[ao]\b|\bversi[oó]n \d+\.\d+\.\d+/i;

/** Cuándo terminó una corrida, si se sabe (epoch s). */
const finDe = (h: Hilo): number | null => (h.duracion_s !== null && h.inicio ? h.inicio + h.duracion_s : null);

/** `hilos`: las corridas del líder. `todos`: para encontrar el worker de algo que la bitácora da por integrado aunque ya no cuelgue de él. */
export function yaHecho(sesion: SesionLider, hilos: readonly Hilo[], todos: readonly Hilo[] = hilos): Hecho[] {
  const porId = new Map([...todos, ...hilos].map((h) => [h.id, h]));
  const integrados = new Map<string, Hecho>();
  const poner = (id: string, titulo: string, cuando: number | null) => {
    const h = porId.get(id) ?? null;
    // Lo que se deshizo (o se descartó) ya no está hecho.
    if (h?.estado === "revertido" || h?.estado === "descartado") return;
    const acciones: Accion[] = [];
    if (h) acciones.push("ver");
    if (h?.estado === "integrado" && h.rama) acciones.push("deshacer");
    integrados.set(id, { clave: id, tipo: "integrado", titulo: h?.titulo || titulo || h?.tarea || id, cuando, h, acciones });
  };
  for (const i of sesion.integrado) poner(i.id, i.titulo, i.cuando);
  for (const h of hilos) if (h.estado === "integrado" && !integrados.has(h.id)) poner(h.id, h.tarea, finDe(h) ?? (h.inicio || null));
  const anotado: Hecho[] = sesion.hecho.map((x, n) => ({ clave: `h${n}`, tipo: PUBLICADA.test(x.texto) ? "publicado" : "hecho", titulo: x.texto, cuando: x.cuando, h: null, acciones: [] }));
  return [...integrados.values(), ...anotado].sort((a, b) => (b.cuando ?? 0) - (a.cuando ?? 0));
}

/** Desde cuándo corre la misión actual (epoch s): desde que se anotó el objetivo vigente. */
export const inicioMision = (sesion: SesionLider, ahora: number): number => sesion.objetivoEn ?? ahora - MISION_SIN_OBJETIVO_S;

/** Las corridas de la misión: las lanzadas desde que empezó y las que siguen en marcha. */
export const corridasDeMision = (hilos: readonly Hilo[], desde: number): Hilo[] => hilos.filter((h) => h.inicio >= desde || estaEnMarcha(h));

/**
 * Las preguntas sin contestar de los proyectos que este líder tocó, partidas en dos. `suyas`: las que salieron de sus corridas (de
 * cualquier momento), las que enlaza un pendiente de su bitácora y las de esos proyectos nacidas durante la misión (`desde`, epoch s).
 * `otras`: lo que ya estaba en el tablero de esos proyectos; no cuentan en la barra ni salen como tarjeta. Nunca las del directorio
 * donde arrancó sólo por eso. `corridas` son todas las del líder: lo suyo no se filtra por la ventana de la misión.
 */
export function preguntasDeMision(
  t: Tablero | null,
  o: { sesion: SesionLider; corridas: readonly Hilo[]; slugs: Record<string, string>; desde: number; maquina?: string },
): { suyas: Item[]; otras: Item[] } {
  const res: { suyas: Item[]; otras: Item[] } = { suyas: [], otras: [] };
  if (!t) return res;
  const proyectos = [...new Set(o.corridas.map((h) => h.proyecto))].filter((p) => p && p !== "general");
  const claves = o.corridas.map((h) => `pa:${h.id.slice(h.id.indexOf(":") + 1)}`);
  const enlazados = new Set(o.sesion.pendientes.flatMap((p) => (p.tablero === null || p.hecho ? [] : [o.maquina ? `${o.maquina}:${p.tablero}` : String(p.tablero)])));
  const creado = (i: Item) => Date.parse(i.creado) || 0;
  for (const i of t.columnas["espera-dueno"].filter((x) => x.tipo === "pregunta" && !x.respuesta).sort((a, b) => creado(b) - creado(a))) {
    const directa = enlazados.has(String(i.id)) || claves.some((c) => i.clave === c || i.clave.startsWith(`${c}:`));
    const delProyecto = !directa && proyectos.some((p) => esDeCarpeta(i, p, o.slugs));
    if (directa || (delProyecto && creado(i) >= o.desde * 1000)) res.suyas.push(i);
    else if (delProyecto) res.otras.push(i);
  }
  return res;
}

/** El objetivo quedó viejo: tiene más de `OBJETIVO_VIEJO_S` y pasó algo después de anotarlo. */
function viejoDesde(sesion: SesionLider, hilos: readonly Hilo[], actividad: number, ahora: number): number | null {
  const en = sesion.objetivoEn;
  if (en === null || ahora - en <= OBJETIVO_VIEJO_S) return null;
  // Lo anotado en la misma llamada que el objetivo lleva su misma hora (al minuto): no es «después».
  const despues = [actividad, ...hilos.map((h) => h.inicio), ...[...sesion.hecho, ...sesion.integrado].map((x) => x.cuando), ...sesion.pendientes.map((p) => p.cerrado)];
  return despues.some((x) => x !== null && x >= en + 60) ? en : null;
}

/** Una pregunta del tablero que espera a la persona: su id (el que enlaza un pendiente) y su texto (para el aria de «Tu turno»). */
export type PreguntaEspera = { id: string; texto: string };

/** Una tarea de la misión. `hecho`: lo integrado que la respalda (para Ver y Deshacer), si lo hay. */
export type Tarea = { clave: string; estado: "espera" | "falta" | "hecha"; texto: string; cuando: number | null; integrada: boolean; hecho: Hecho | null };
export type Tareas = {
  hechas: number;
  esperan: number;
  faltan: number;
  total: number;
  /** Un tramo por tarea, en el orden de la barra: hechas, las que esperan y las que faltan. */
  segmentos: Segmento[];
  /** Con su texto y en el orden en que se leen: primero la que espera a la persona, después las que faltan, al final las hechas (la más nueva arriba). */
  lista: Tarea[];
};

const norm = (x: string) => x.toLowerCase().replace(/\s+/g, " ").trim();
const coincide = (a: string, b: string) => {
  const x = norm(a);
  const y = norm(b);
  return x !== "" && y !== "" && (x === y || x.includes(y) || y.includes(x));
};

/**
 * Las tareas de la misión, con su texto. Hechas: los pendientes cerrados desde que empezó la misión, o lo integrado si es más (la bitácora
 * recorta los cerrados, y contar los dos sumaría dos veces lo mismo: lo integrado que sobra entra con el título de su worker). Esperan: los
 * pendientes enlazados a una pregunta abierta del tablero (las demás preguntas no son tareas: salen en «Tu turno»). Faltan: los demás pendientes abiertos.
 * `integradas`: lo integrado de la misión (`yaHecho`), la más nueva primero.
 */
export function armarTareas(sesion: SesionLider, o: { integradas: readonly Hecho[]; preguntas: readonly PreguntaEspera[]; desde: number; maquina?: string }): Tareas {
  // `cerrado` undefined: un líder remoto viejo (0.3.63) no lo manda; se cuenta como antes, sin la hora.
  const cerradas = sesion.pendientes.filter((p) => p.hecho && (p.cerrado === undefined || (p.cerrado !== null && p.cerrado >= o.desde)));
  const usadas = new Set<string>();
  const hechas: Tarea[] = cerradas.map((p) => {
    const i = o.integradas.find((x) => !usadas.has(x.clave) && coincide(x.titulo, p.texto)) ?? null;
    if (i) usadas.add(i.clave);
    return { clave: `p${p.n}`, estado: "hecha", texto: p.texto, cuando: p.cerrado ?? i?.cuando ?? null, integrada: i !== null, hecho: i };
  });
  const sobran = o.integradas.filter((x) => !usadas.has(x.clave)).slice(0, Math.max(0, o.integradas.length - cerradas.length));
  for (const x of sobran) hechas.push({ clave: x.clave, estado: "hecha", texto: x.titulo, cuando: x.cuando, integrada: true, hecho: x });
  hechas.sort((a, b) => (b.cuando ?? 0) - (a.cuando ?? 0));

  const enlazada = (p: { tablero: number | null }) => (p.tablero === null ? null : o.maquina ? `${o.maquina}:${p.tablero}` : String(p.tablero));
  const ids = new Set(o.preguntas.map((q) => q.id));
  const esperan: Tarea[] = [];
  const faltan: Tarea[] = [];
  for (const p of sesion.pendientes.filter((x) => !x.hecho)) {
    const id = enlazada(p);
    const espera = id !== null && ids.has(id);
    const t: Tarea = { clave: `p${p.n}`, estado: espera ? "espera" : "falta", texto: p.texto, cuando: null, integrada: false, hecho: null };
    (espera ? esperan : faltan).push(t);
  }

  const de = (s: Segmento, n: number): Segmento[] => Array.from({ length: n }, () => s);
  return {
    hechas: hechas.length,
    esperan: esperan.length,
    faltan: faltan.length,
    total: hechas.length + esperan.length + faltan.length,
    segmentos: [...de("hecho", hechas.length), ...de("espera", esperan.length), ...de("falta", faltan.length)],
    lista: [...esperan, ...faltan, ...hechas],
  };
}

// --- La franja de estado: qué pasa en el chat, en palabras ----------------------------------------------------------------------------------------

/** Lo que espera a la persona en el chat, por clase: la franja dice «1 pregunta», «2 permisos» o «3 cosas». */
export type Espera = { preguntas: number; permisos: number; planes: number; otros: number };
export const SIN_ESPERA: Espera = { preguntas: 0, permisos: 0, planes: 0, otros: 0 };
export const totalEspera = (e: Espera) => e.preguntas + e.permisos + e.planes + e.otros;

/** Una duración partida en días, horas y minutos: el componente la escribe en el idioma. Menos de un minuto: todo en cero. */
export type Tramo = { d: number; h: number; m: number };
export function tramo(segundos: number): Tramo {
  const s = Math.max(0, Math.floor(segundos));
  const d = Math.floor(s / 86400);
  if (d >= 1) return { d, h: 0, m: 0 };
  return { d: 0, h: Math.floor(s / 3600), m: Math.floor((s % 3600) / 60) };
}

export type EstadoMision =
  | { tipo: "espera"; espera: Espera }
  | { tipo: "fallo"; motivo: string }
  | { tipo: "trabajando"; hace: Tramo }
  | { tipo: "termino"; hace: Tramo }
  /** Sin ninguna actividad conocida todavía. */
  | { tipo: "reposo" };

/** Un motivo para el renglón de la franja: una sola línea, sin saltos ni espacios de más y a lo sumo `max` caracteres. */
export function motivoCorto(texto: string, max = 60): string {
  const t = texto.replace(/\s+/g, " ").trim();
  return t.length <= max ? t : `${t.slice(0, max - 1).trimEnd()}…`;
}

/**
 * Qué pasa en el chat, con este orden de prioridad: falló, te espera, trabajando y terminó. `fallo`: por qué falló (el líder murió o su
 * último turno terminó en error), o `null`. `desde`: cuándo empezó a responder (epoch s); sin él, el worker en marcha más viejo.
 */
export function estadoMision(o: { fallo: string | null; espera: Espera; ocupado: boolean; marcha: readonly Marcha[]; desde: number | null; actividad: number; ahora: number }): EstadoMision {
  if (o.fallo !== null) return { tipo: "fallo", motivo: motivoCorto(o.fallo) };
  if (totalEspera(o.espera) > 0) return { tipo: "espera", espera: o.espera };
  if (o.ocupado || o.marcha.length > 0) {
    const inicio = o.desde ?? Math.min(...o.marcha.map((m) => m.h.inicio || o.ahora), o.ahora);
    return { tipo: "trabajando", hace: tramo(o.ahora - inicio) };
  }
  return o.actividad > 0 ? { tipo: "termino", hace: tramo(o.ahora - o.actividad) } : { tipo: "reposo" };
}

/** El caché de prompt: tibio con lo que le queda, o frío. `null`: no se dice nada (otro motor, o el motor no informa vencimiento). */
export type EstadoCache = { tipo: "tibia"; queda: Tramo } | { tipo: "fria" };
export function estadoCache(o: { modelo: string | null | undefined; vence: number | null | undefined; ahora: number }): EstadoCache | null {
  if (!cacheAplica(o.modelo) || o.vence === null || o.vence === undefined) return null;
  return o.vence > o.ahora ? { tipo: "tibia", queda: tramo(o.vence - o.ahora) } : { tipo: "fria" };
}

// --- «Tu turno»: lo que la persona tiene que contestar en el chat ---------------------------------------------------------------------------------

/** Lo mínimo de un pedido abierto del líder (`Pedido` de src/hilo/vivo.ts) que hace falta para contarlo y nombrarlo. */
export type PedidoMin = { id: string; herramienta: string; detalle: string | null; plan: string | null; preguntas: readonly { question: string; header?: string }[] | null; contestadas?: Record<string, string> };
export type PendienteChat = { clave: string; tipo: "pregunta" | "permiso" | "plan"; texto: string | null };

/** La primera línea con letras de un texto, sin el marcado de markdown de adelante. */
function primeraLinea(texto: string | null | undefined): string | null {
  for (const linea of (texto ?? "").split("\n")) {
    const l = linea.replace(/^[\s#>*_`-]+/, "").replace(/[*_`]+/g, "").trim();
    if (l) return motivoCorto(l, 120);
  }
  return null;
}

/** Los pedidos abiertos del chat como cosas a contestar: una por pregunta, y un permiso o un plan por pedido. */
export function pendientesDelChat(pide: readonly PedidoMin[]): PendienteChat[] {
  return pide.flatMap((p): PendienteChat[] => {
    if (p.preguntas?.length) return p.preguntas.flatMap((q, k) => Object.hasOwn(p.contestadas ?? {}, q.question) ? [] : [{ clave: `${p.id}:${k}`, tipo: "pregunta", texto: primeraLinea(q.question) ?? primeraLinea(q.header) }]);
    if (p.herramienta === "ExitPlanMode") return [{ clave: p.id, tipo: "plan", texto: primeraLinea(p.plan) }];
    return [{ clave: p.id, tipo: "permiso", texto: [p.herramienta, primeraLinea(p.detalle)].filter(Boolean).join(": ") || null }];
  });
}

/** Cuántos renglones muestra «Tu turno»; el resto se cuenta en «N más». */
export const TOPE_TURNO = 3;
/** Un renglón de «Tu turno»: `abierto` es el líder de terminal que pide algo sin decir qué. */
export type RenglonTurno = { clave: string; tipo: PendienteChat["tipo"] | "abierto"; texto: string | null };

/**
 * Lo que la persona tiene que contestar, en orden: primero lo del chat (preguntas, permisos y planes), después un líder que pide sin detalle
 * y al final las preguntas del tablero de este chat. Devuelve hasta `tope` renglones y cuántos quedaron sin mostrar.
 */
export function renglonesDeTurno(chat: readonly PendienteChat[], tablero: readonly PreguntaEspera[], sinDetalle = false, tope = TOPE_TURNO): { visibles: RenglonTurno[]; resto: number } {
  const todos: RenglonTurno[] = [
    ...chat,
    ...(sinDetalle && chat.length === 0 ? [{ clave: "abierto", tipo: "abierto" as const, texto: null }] : []),
    ...tablero.map((p) => ({ clave: `tablero:${p.id}`, tipo: "pregunta" as const, texto: p.texto })),
  ];
  return { visibles: todos.slice(0, Math.max(0, tope)), resto: Math.max(0, todos.length - Math.max(0, tope)) };
}

/** Cuántas cosas espera de cada clase: las del chat y las preguntas del tablero. `sinDetalle`: el líder dice que pide algo y no se sabe qué (uno de terminal). */
export function contarEspera(chat: readonly PendienteChat[], preguntasTablero: number, sinDetalle = false): Espera {
  const n = (t: PendienteChat["tipo"]) => chat.filter((x) => x.tipo === t).length;
  return { preguntas: n("pregunta") + preguntasTablero, permisos: n("permiso"), planes: n("plan"), otros: sinDetalle && chat.length === 0 ? 1 : 0 };
}

export function armarMision(o: {
  sesion: SesionLider;
  nombreLider: string;
  hilos: readonly Hilo[];
  todos?: readonly Hilo[];
  /** Las preguntas del tablero que esperan a la persona (las suyas, sin contestar). */
  preguntas: readonly PreguntaEspera[];
  maquina?: string;
  ahora: number;
  /** La última actividad del líder (epoch s). */
  actividad?: number;
}): Mision {
  const desde = inicioMision(o.sesion, o.ahora);
  const marcha = o.hilos.filter(estaEnMarcha).sort((a, b) => Number(a.en_cola) - Number(b.en_cola) || a.inicio - b.inicio);
  const hecho = yaHecho(o.sesion, o.hilos, o.todos).filter((x) => x.cuando !== null && x.cuando >= desde);
  return {
    objetivo: o.sesion.objetivo || o.nombreLider,
    viejoDesde: viejoDesde(o.sesion, o.hilos, o.actividad ?? 0, o.ahora),
    tareas: armarTareas(o.sesion, { integradas: hecho.filter((x) => x.tipo === "integrado"), preguntas: o.preguntas, desde, maquina: o.maquina }),
    marcha: marcha.map((h) => ({ h, estado: estadoMarcha(h) })),
    terminados: o.hilos.length - marcha.length,
    hecho,
  };
}

// --- «Hecho en este chat»: las imágenes ------------------------------------------------------------------------------------------------------------

/** Una imagen del chat, como la manda o la recibe un líder (`Imagen` de electron/imagenes.ts). */
export type ImagenChat = { tipo: string; datos: string };
/** Cuántas miniaturas se ven: dos filas de tres. */
export const TOPE_IMAGENES = 6;

/** Lo que se mira de un mensaje: las imágenes que mandó la persona y las que devolvió una herramienta. */
export type MensajeConImagenes = { imagenes?: readonly ImagenChat[]; det?: readonly { resultado?: { imagenes?: readonly ImagenChat[] } | null }[] };

/** Una huella barata de la imagen (largo y ocho pedazos repartidos): sin recorrer megas de base64 en cada pintada. */
const claveImagen = (i: ImagenChat) => {
  const n = i.datos.length;
  return `${i.tipo}:${n}:${Array.from({ length: 8 }, (_, k) => i.datos.slice(Math.floor((n * k) / 8), Math.floor((n * k) / 8) + 16)).join("|")}`;
};

/** Todas las imágenes de la conversación, en orden y sin repetir la misma (un mensaje leído del transcript y el mismo en la tanda viva). */
export function imagenesDelChat(mensajes: readonly MensajeConImagenes[]): ImagenChat[] {
  const vistas = new Set<string>();
  const res: ImagenChat[] = [];
  for (const m of mensajes)
    for (const i of [...(m.imagenes ?? []), ...(m.det ?? []).flatMap((d) => d.resultado?.imagenes ?? [])]) {
      if (typeof i?.datos !== "string" || !i.datos) continue;
      const k = claveImagen(i);
      if (vistas.has(k)) continue;
      vistas.add(k);
      res.push(i);
    }
  return res;
}

/** Las que se ven: las más nuevas primero, hasta `TOPE_IMAGENES`. */
export const miniaturasDe = (todas: readonly ImagenChat[]): ImagenChat[] => todas.slice(-TOPE_IMAGENES).reverse();

/** ¿Es la misma lista? (para no repintar cada vez que se relee el transcript). */
export const mismasImagenes = (a: readonly ImagenChat[], b: readonly ImagenChat[]) => a.length === b.length && a.every((x, k) => claveImagen(x) === claveImagen(b[k]!));

// --- El resumen: lo poco que entra de cada bloque (el resto, en su tarjeta) -----------------------------------------------------------------------

/** La tarea que se muestra: la primera sin hacer (la que te espera va antes que las que faltan). `null`: no queda ninguna. */
export const tareaEnCurso = (t: Tareas): Tarea | null => t.lista.find((x) => x.estado !== "hecha") ?? null;

/** Cuántos renglones de workers lleva el resumen. */
export const TOPE_WORKERS = 2;

/**
 * El bloque de workers: cuántos corren de verdad (en cola y frenados no), los primeros `tope` de lo que está en marcha (los que corren van
 * primero; con ninguno corriendo quedan los que esperan, con su motivo) y cuántos no entraron.
 */
export function resumenWorkers(marcha: readonly Marcha[], tope = TOPE_WORKERS): { corriendo: number; visibles: Marcha[]; resto: number } {
  const corre = (m: Marcha) => m.estado === "trabajando" || m.estado === "colgado";
  const orden = [...marcha].sort((a, b) => Number(corre(b)) - Number(corre(a)));
  const visibles = orden.slice(0, Math.max(0, tope));
  return { corriendo: marcha.filter(corre).length, visibles, resto: marcha.length - visibles.length };
}

/** Cuántas miniaturas entran en la fila del resumen. */
export const TOPE_FILA_IMAGENES = 4;

/** La fila de miniaturas: las más nuevas y el «+N» que tapa la última (N cuenta las que no se ven, la tapada incluida). */
export function filaImagenes<T>(minis: readonly T[], total: number, tope = TOPE_FILA_IMAGENES): { visibles: T[]; mas: number } {
  const visibles = minis.slice(0, tope);
  return { visibles, mas: total > visibles.length ? total - visibles.length + 1 : 0 };
}

// --- Los bloques abiertos a mano: se recuerdan entre reinicios --------------------------------------------------------------------------------------

/** Los bloques del resumen que se pueden dejar abiertos (los ids de `Bloque` en PanelMision.tsx). */
export const BLOQUES_MISION = ["turno", "tareas", "workers", "imagenes", "contexto"] as const;
/** Clave de localStorage: los bloques que quedaron abiertos, en el orden en que se abrieron. */
export const CLAVE_ABIERTOS_MISION = "trama:mision:abiertos";

/** Lo guardado (un JSON con ids de bloque) como lista. Sin nada, con basura o con ids que no existen: ninguno abierto. */
export function leerAbiertos(crudo: string | null | undefined): string[] {
  if (!crudo) return [];
  try {
    const v: unknown = JSON.parse(crudo);
    if (!Array.isArray(v)) return [];
    const conocidos: readonly string[] = BLOQUES_MISION;
    return [...new Set(v)].filter((x): x is string => typeof x === "string" && conocidos.includes(x));
  } catch {
    return [];
  }
}

/** Abre el bloque si estaba cerrado y lo cierra si estaba abierto; los demás quedan como están. */
export function alternarAbierto(abiertos: readonly string[], id: string): string[] {
  return abiertos.includes(id) ? abiertos.filter((x) => x !== id) : [...abiertos, id];
}

/** Al pasar el mouse por un bloque sale su tarjeta flotando al costado, salvo que ya esté abierta en el panel o que no haya mouse (celular). */
export const flotaAlPasar = (abierto: boolean, sinMouse: boolean): boolean => !abierto && !sinMouse;

// --- El pie: una línea de cupo ----------------------------------------------------------------------------------------------------------------

/** Desde acá Claude está por quedarse: se nombra quién tiene lugar. */
export const CUPO_ALTO = 90;

export type LineaCupo = { pct: number; ventana: "5h" | "7d"; alto: boolean; /** La otra suscripción con más libre, si Claude está alto. */ otra: { nombre: string; libre: number } | null };

/** El % usado de una suscripción: el de su grupo con más lugar (cada grupo, el de su ventana más llena). `null`: sin dato o marcada agotada. */
function usadoDe(s: NonNullable<Extract<Uso, { ts: number }>["suscripciones"]>[number], ahora: number): number | null {
  const peor = (ventanas: readonly { pct: number | null }[] | undefined): number | null => {
    const l = (ventanas ?? []).flatMap((v) => (v.pct === null ? [] : [v.pct]));
    return l.length ? Math.max(...l) : null;
  };
  if (s.agotado && s.agotado > ahora) return null;
  const grupos = s.grupos?.length ? s.grupos.filter((g) => !(g.agotado && g.agotado > ahora)).map((g) => peor(g.ventanas)) : [peor(s.ventanas)];
  const l = grupos.filter((x): x is number => x !== null);
  return l.length ? Math.min(...l) : null;
}

export function lineaCupo(uso: Uso | null | undefined, ahora: number): LineaCupo | null {
  if (!uso || "error" in uso) return null;
  const cinco = uso.five_hour?.pct ?? null;
  const semana = uso.seven_day?.pct ?? null;
  // La semana, salvo que las 5 horas sean lo que frena.
  const ventana = cinco !== null && cinco >= CUPO_ALTO && cinco > (semana ?? 0) ? "5h" : semana !== null ? "7d" : "5h";
  const pct = ventana === "5h" ? cinco : semana;
  if (pct === null) return null;
  const alto = pct >= CUPO_ALTO;
  let otra: LineaCupo["otra"] = null;
  if (alto)
    for (const s of uso.suscripciones ?? []) {
      if (s.proveedor === "claude") continue;
      const u = usadoDe(s, ahora);
      if (u !== null && u < CUPO_ALTO && (!otra || 100 - u > otra.libre)) otra = { nombre: s.nombre, libre: Math.round(100 - u) };
    }
  return { pct: Math.round(pct), ventana, alto, otra };
}
