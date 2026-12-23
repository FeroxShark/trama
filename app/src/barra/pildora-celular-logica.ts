// La lista de chats del celular y la píldora de abajo, sin React: en qué grupo va cada chat (Te espera, Trabajando, Terminó, Quietos), en qué
// orden, qué renglón lleva y qué dice la píldora. Quién espera a quién no se decide acá: sale de `pide`/`espera` del líder (electron/espera.ts),
// de `atencionItem` (la misma cuenta de «Te necesita») y de `calorLider`. Pura: la prueba `tests/pildora-celular.test.ts`.
import type { Lider, Orden } from "../datos/contrato.ts";
import { diaSemana, t } from "../i18n/index.ts";
import type { Pintor } from "../reloj";
import { pintorHace } from "../tiempo.ts";
import { calorLider, workerVivo } from "./activas.ts";
import { atencionItem, fin, type Carpeta, type Item } from "./arbol.ts";
import { entradasPlanas, type EntradaPlana } from "./lista-plana-logica.ts";
import type { Recientes } from "./recientes.ts";

export type GrupoCelular = "espera" | "corre" | "termino" | "quieto";
export const GRUPOS_CELULAR: readonly GrupoCelular[] = ["espera", "corre", "termino", "quieto"];

/** Qué está pasando en un chat: de acá sale su segundo renglón. */
export type Que =
  | { que: "pide" | "decision" | "responde" | "subagentes" | "cola" | "listo" | "termino" | "falta" | "fallo" | "cerrado" }
  | { que: "worker"; texto: string }
  | { que: "workers" | "falloWorkers"; n: number }
  | { que: "proyecto" };

export type ChatCelular = {
  clave: string;
  /** El líder, o `null` en un chat sin líder (ahí `item` es el chat). */
  lider: Lider | null;
  item: Item | null;
  proyecto: string;
  /** El nombre entero; vacío si todavía no tiene. */
  titulo: string;
  grupo: GrupoCelular;
  que: Que;
  /** Algo salió mal: lleva su marca y su palabra. */
  mal: boolean;
  /** Desde cuándo (epoch s): lo que se muestra a la derecha. */
  desde: number;
  /** Lo que pregunta, si ya se sabe (la decisión de un worker). La de un líder la trae `lider:pendientes`. */
  pregunta: string | null;
  /** Qué se abre al tocar la píldora: el líder o el worker que pregunta. */
  destino: { lider: boolean; id: string };
  workers: readonly Item[];
};

export type GruposCelular = Record<GrupoCelular, readonly ChatCelular[]>;

/** En qué máquina corre el chat (`undefined`: la del motor al que se está conectado). */
export const maquinaDeChat = (c: Pick<ChatCelular, "lider" | "item">): string | undefined => (c.lider ? c.lider.maquina : c.item?.h.maquina);

const primera = (texto: string | null | undefined) => (texto ?? "").split("\n").map((x) => x.trim()).find(Boolean) ?? "";
const nombreItem = (it: Item) => primera(it.h.titulo) || primera(it.h.tarea);
const vivo = (it: Item) => workerVivo({ estado: it.estado, en_cola: it.h.en_cola });

/** El líder tiene algo sin contestar. Haberlo mirado no lo contesta: `espera` se apaga al abrir el chat y `pide` sigue. */
export const liderPide = (l: Lider): boolean => !l.caido && (l.pide === true || l.espera?.motivo === "pide");

type Contexto = {
  resueltos?: ReadonlySet<string>;
  /** Terminó y todavía no se abrió. */
  nuevo?: (it: Item) => boolean;
  ahora: number;
};

function deLider(e: EntradaPlana, l: Lider, { resueltos, ahora }: Contexto): ChatCelular {
  const workers = e.rama.vivas;
  const base = { clave: e.clave, lider: l, item: null, proyecto: e.proyecto, titulo: l.nombre, mal: false, desde: l.actividad, pregunta: null, destino: { lider: true, id: l.id }, workers };
  const espera = l.espera ? Math.floor(l.espera.desde / 1000) : l.actividad;
  if (liderPide(l)) return { ...base, grupo: "espera", que: { que: "pide" }, desde: espera };
  const decide = workers.filter((it) => atencionItem(it, resueltos) === "decision").sort((a, b) => fin(a.h) - fin(b.h))[0];
  if (decide) return { ...base, grupo: "espera", que: { que: "decision" }, desde: fin(decide.h), pregunta: primera(decide.h.decision) || null, destino: { lider: false, id: decide.h.id } };
  const corren = workers.filter(vivo);
  // El calor sin lo que espera: 1 es que responde, 2 que tiene workers o subagentes en marcha.
  const calor = calorLider({ ...l, espera: undefined, pide: false }, corren.length, ahora);
  if (corren.length || calor === 1 || calor === 2) {
    const que: Que = corren.length > 1 ? { que: "workers", n: corren.length } : corren.length ? { que: "worker", texto: nombreItem(corren[0]) } : { que: calor === 1 ? "responde" : "subagentes" };
    return { ...base, grupo: "corre", que };
  }
  if (l.caido) return { ...base, grupo: "quieto", que: { que: l.caido === "murio" ? "fallo" : "cerrado" }, mal: l.caido === "murio" };
  const fallos = workers.filter((it) => atencionItem(it, resueltos, ahora) === "fallo").length;
  if (fallos) return { ...base, grupo: "termino", que: { que: "falloWorkers", n: fallos }, mal: true };
  if (l.espera) return { ...base, grupo: "termino", que: { que: "listo" }, desde: espera };
  return { ...base, grupo: "quieto", que: { que: "proyecto" } };
}

function deSuelto(e: EntradaPlana, it: Item, { resueltos, nuevo, ahora }: Contexto): ChatCelular {
  const h = it.h;
  const base = { clave: e.clave, lider: null, item: it, proyecto: e.proyecto, titulo: nombreItem(it), mal: false, desde: fin(h), pregunta: null, destino: { lider: false, id: h.id }, workers: [] };
  const at = atencionItem(it, resueltos, ahora);
  if (at === "decision") return { ...base, grupo: "espera", que: { que: "decision" }, pregunta: primera(h.decision) || null };
  if (at === "fallo") return { ...base, grupo: "termino", que: { que: "fallo" }, mal: true };
  if (vivo(it)) return { ...base, grupo: "corre", que: { que: h.en_cola ? "cola" : "responde" }, desde: h.inicio };
  if (it.estado === "falta-info") return { ...base, grupo: "termino", que: { que: "falta" } };
  return nuevo?.(it) ? { ...base, grupo: "termino", que: { que: "termino" } } : { ...base, grupo: "quieto", que: { que: "proyecto" } };
}

/** Desde cuándo existe: no cambia mientras trabaja, así dos chats que responden a la vez no se pasan uno al otro. */
const nacio = (c: ChatCelular) => c.lider?.creado ?? c.item?.h.inicio ?? 0;
const porClave = (a: ChatCelular, b: ChatCelular) => (a.clave < b.clave ? -1 : a.clave > b.clave ? 1 : 0);

/**
 * Los chats en sus cuatro grupos, cada uno una sola vez. Te espera: el que espera hace más, primero. Trabajando: el más nuevo primero.
 * Terminó: lo último, primero. Quietos: el orden elegido (Recientes, A-Z o Por proyecto).
 */
export function gruposCelular(carpetas: readonly Carpeta[], ctx: Contexto, orden?: Orden, recientes?: Recientes): GruposCelular {
  const out: Record<GrupoCelular, ChatCelular[]> = { espera: [], corre: [], termino: [], quieto: [] };
  for (const e of entradasPlanas(carpetas, orden, recientes)) {
    const l = e.rama.lider;
    const it = e.rama.vivas[0];
    const c = l ? deLider(e, l, ctx) : it ? deSuelto(e, it, ctx) : null;
    if (c) out[c.grupo].push(c);
  }
  out.espera.sort((a, b) => a.desde - b.desde || porClave(a, b));
  out.corre.sort((a, b) => nacio(b) - nacio(a) || porClave(a, b));
  out.termino.sort((a, b) => b.desde - a.desde || porClave(a, b));
  return out;
}

export const totalCelular = (g: GruposCelular): number => GRUPOS_CELULAR.reduce((n, k) => n + g[k].length, 0);

/** Qué chat está en qué lugar: si cambia, algo se movió. */
export const firmaCelular = (g: GruposCelular): string => GRUPOS_CELULAR.map((k) => `${k}:${g[k].map((c) => c.clave).join(",")}`).join("|");

/**
 * Con el dedo en la lista nada cambia de lugar: los lugares de `antes` con los datos de `ahora`. Lo que se fue sigue donde estaba y lo que
 * llegó espera; al soltar se dibuja `ahora`.
 */
export function conservarLugares(antes: GruposCelular, ahora: GruposCelular): GruposCelular {
  const datos = new Map(GRUPOS_CELULAR.flatMap((k) => ahora[k].map((c) => [c.clave, c] as const)));
  const de = (k: GrupoCelular) => antes[k].map((c) => datos.get(c.clave) ?? c);
  return { espera: de("espera"), corre: de("corre"), termino: de("termino"), quieto: de("quieto") };
}

/** El segundo renglón de un chat. */
export function textoQue(c: Pick<ChatCelular, "que">, proyecto: string): string {
  const q = c.que;
  switch (q.que) {
    case "worker":
      return q.texto || t("lc.que.worker1");
    case "workers":
      return t("lc.que.workers", { n: q.n });
    case "falloWorkers":
      return q.n === 1 ? t("lc.que.falloWorker") : t("lc.que.falloWorkers", { n: q.n });
    case "proyecto":
      return proyecto;
    default:
      return t(`lc.que.${q.que}`);
  }
}

const DIA = 86400;
/** «6 min», «2 h», «ayer», «domingo» y, pasada una semana, la fecha. */
export const pintorCelular =
  (desde: number): Pintor =>
  (a) => {
    if (!desde) return { texto: "", en: Infinity };
    const d = Math.max(0, a - desde);
    if (d < 60) return { texto: t("lc.ahora"), en: 60 - d };
    if (d < 3600) return { texto: `${Math.floor(d / 60)} min`, en: 60 - (d % 60) };
    if (d < DIA) return { texto: `${Math.floor(d / 3600)} h`, en: 3600 - (d % 3600) };
    if (d < 2 * DIA) return { texto: t("tiempo.ayer"), en: 2 * DIA - d };
    if (d < 7 * DIA) return { texto: diaSemana(new Date(desde * 1000), true), en: 7 * DIA - d };
    return pintorHace(desde)(a);
  };

// --- La píldora ---

export type Pildora =
  | { caso: "sin"; vieja: boolean }
  | { caso: "espera"; chats: readonly ChatCelular[] }
  | { caso: "pc"; estado: "apagada" | "prendiendo" }
  | { caso: "nada"; corren: readonly ChatCelular[] };

/**
 * Qué dice la píldora. Sin conexión gana: lo demás puede ser viejo. Después lo que te espera, y recién ahí que la otra PC esté apagada (Trama
 * anda desde este equipo). Sin ningún chat y con todo bien no hay píldora: la pantalla ya lo dice.
 */
export function pildoraDe(todos: GruposCelular, v: { conexion: "bien" | "caida" | "vieja"; pc?: "apagada" | "prendiendo" | "prendida" | null }): Pildora | null {
  if (v.conexion !== "bien") return { caso: "sin", vieja: v.conexion === "vieja" };
  if (todos.espera.length) return { caso: "espera", chats: todos.espera };
  if (v.pc === "apagada" || v.pc === "prendiendo") return { caso: "pc", estado: v.pc };
  return totalCelular(todos) ? { caso: "nada", corren: todos.corre } : null;
}

/** Los dos renglones de la píldora. `pregunta`: lo que pregunta un chat, si ya se sabe; `ultimo`: cuándo llegó el último dato (epoch ms). */
export function textoPildora(p: Pildora, v: { pregunta: (c: ChatCelular) => string | null; ultimo: number | null; pc?: string; hora: (ms: number) => string }): { titulo: string; detalle: string } {
  switch (p.caso) {
    case "sin":
      return { titulo: t("lc.sin"), detalle: p.vieja ? t("remoto.ventanaVieja") : v.ultimo ? t("lc.sinUltimo", { h: v.hora(v.ultimo) }) : t("lc.sinReintenta") };
    case "pc":
      return { titulo: t("pc.apagada", { nombre: v.pc ?? "PC" }), detalle: t(p.estado === "prendiendo" ? "lc.pcPrendiendo" : "lc.pcApagada") };
    case "espera": {
      const c = p.chats[0];
      return { titulo: t("lc.espera", { n: p.chats.length }), detalle: v.pregunta(c) ?? (c.titulo || t("lider.sesionJefe")) };
    }
    case "nada": {
      const n = p.corren.length;
      return { titulo: t("lc.nada"), detalle: n ? t("lc.nadaCorren", { n }) : t("lc.nadaQuieto") };
    }
  }
}

/** Lo que pide un líder, en una frase: la primera pregunta, el plan o el permiso. */
export function textoPedido(p: { herramienta: string; detalle: string | null; plan: string | null; preguntas: readonly { question: string }[] | null } | undefined): string | null {
  if (!p) return null;
  const q = primera(p.preguntas?.[0]?.question);
  const mas = (p.preguntas?.length ?? 0) - 1;
  if (q) return mas > 0 ? t("lc.pedido.preguntas", { q, n: mas }) : q;
  if (p.plan) return t("lc.pedido.plan");
  const que = primera(p.detalle);
  return que ? t("lc.pedido.permiso", { que }) : t("lc.pedido.permisoSolo", { que: p.herramienta });
}

// --- Abrir y cerrar con el dedo (la píldora y la hoja de «⋯») ---

/** Velocidad (altos de la hoja por segundo) desde la que manda el envión y no la mitad. */
const ENVION = 1.2;
/** A dónde va al soltar: `p` 0 cerrada y 1 abierta; `v` por segundo, positiva hacia abierta. */
export const destinoHoja = (p: number, v: number): 0 | 1 => (Math.abs(v) >= ENVION ? (v > 0 ? 1 : 0) : p > 0.5 ? 1 : 0);
/** Pasado el tope sigue al dedo cada vez menos: nunca más de un 8 %. */
export const conResistencia = (p: number): number => (p <= 1 ? Math.max(0, p) : 1 + 0.08 * (1 - 1 / (1 + (p - 1) * 6)));
