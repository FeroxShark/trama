// AskUserQuestion en la vista: lo que el usuario va eligiendo en cada pregunta, la
// respuesta que se le manda al líder (pregunta → texto, como la terminal: varias
// opciones unidas con ", ", "Otro" con lo escrito) y, ya contestada, lo que se
// eligió leído del tool_result. Puro: lo prueba `tests/preguntas.test.ts`.
import type { Pregunta } from "../datos/contrato";
import { corto, desdeItem, type Pend } from "../datos/pendientes.ts";
import type { Item } from "../datos/tablero.ts";
import type { Tocada } from "../datos/pendientes.ts";

export const HERRAMIENTA_PREGUNTAS = "AskUserQuestion";

/** Lo elegido en una pregunta: etiquetas y, si se abrió "Otro", lo escrito (`null`: cerrado). */
export type Eleccion = { elegidas: string[]; otro: string | null };

export const NADA: Eleccion = { elegidas: [], otro: null };

/** Clic en una opción: en una de una sola, la reemplaza (y cierra "Otro"); en multiSelect, prende o apaga. */
export function alternar(q: Pregunta, e: Eleccion, label: string): Eleccion {
  if (!q.multiSelect) return { elegidas: [label], otro: null };
  const ya = e.elegidas.includes(label);
  return { ...e, elegidas: ya ? e.elegidas.filter((x) => x !== label) : [...e.elegidas, label] };
}

/** Clic en "Otro": en una de una sola, saca la opción elegida; en multiSelect se suma a las elegidas. */
export function alternarOtro(q: Pregunta, e: Eleccion): Eleccion {
  if (e.otro !== null) return { ...e, otro: null };
  return q.multiSelect ? { ...e, otro: "" } : { elegidas: [], otro: "" };
}

export const escribirOtro = (e: Eleccion, texto: string): Eleccion => ({ ...e, otro: texto });

/** El texto de una respuesta: las etiquetas en el orden de las opciones y, al final, "Otro". "" si no hay nada. */
export function respuesta(q: Pregunta, e: Eleccion | undefined): string {
  const x = e ?? NADA;
  const partes = q.options.map((o) => o.label).filter((l) => x.elegidas.includes(l));
  const otro = x.otro?.trim();
  if (otro) partes.push(otro);
  return partes.join(", ");
}

/** Todas tienen algo: recién ahí se puede mandar. */
export const completo = (qs: readonly Pregunta[], es: readonly (Eleccion | undefined)[]) => qs.every((q, i) => respuesta(q, es[i]) !== "");

/** Las `answers` para el líder: pregunta → respuesta. */
export function armar(qs: readonly Pregunta[], es: readonly (Eleccion | undefined)[]): Record<string, string> {
  const out: Record<string, string> = {};
  qs.forEach((q, i) => (out[q.question] = respuesta(q, es[i])));
  return out;
}

/** Una pregunta ya contestada, para el resumen. */
export type Respondida = { header: string; question: string; respuesta: string };

const str = (x: unknown): string | null => (typeof x === "string" && x.trim() ? x : null);

/** Las preguntas de la entrada de la llamada (las que importan para leer el resultado). */
function preguntasDeEntrada(entrada: Record<string, unknown> | undefined): { question: string; header: string }[] {
  const qs = entrada?.questions;
  if (!Array.isArray(qs)) return [];
  return qs.flatMap((q) => {
    const question = str(q?.question);
    return question ? [{ question, header: str(q?.header) ?? "" }] : [];
  });
}

/** Lo que sigue a la última respuesta en el tool_result del CLI. */
const FIN = /"\.\s+(?:Read the answers|You can now)/;

/**
 * Lo elegido, leído del tool_result de AskUserQuestion (`The user answered:
 * "P1"="R1", "P2"="R2". Read the answers…`). Las comillas de adentro no se
 * escapan: se busca cada `"pregunta"="` de la entrada, y la respuesta va hasta la
 * marca siguiente o el final. El resultado puede llegar recortado por adelante
 * (la cola): la pregunta que no aparece no está. Ninguna → `null`.
 */
export function respondidas(entrada: Record<string, unknown> | undefined, texto: string | null | undefined): Respondida[] | null {
  if (!texto) return null;
  const marcas = preguntasDeEntrada(entrada)
    .map((q) => ({ ...q, en: texto.indexOf(`"${q.question}"="`) }))
    .filter((m) => m.en >= 0)
    .sort((a, b) => a.en - b.en);
  if (!marcas.length) return null;
  return marcas.map((m, k) => {
    const desde = m.en + m.question.length + 4;
    const sig = marcas[k + 1];
    let hasta: number;
    if (sig) hasta = texto.slice(sig.en - 3, sig.en) === '", ' ? sig.en - 3 : sig.en;
    else {
      const f = texto.slice(desde).search(FIN);
      hasta = f >= 0 ? desde + f : Math.max(desde, texto.lastIndexOf('"'));
    }
    return { header: m.header, question: m.question, respuesta: texto.slice(desde, Math.max(desde, hasta)) };
  });
}

/** El renglón de la llamada: "Color: Red · Frutas: Apple, Pear". */
export const resumenRespondidas = (rs: readonly Respondida[]) => rs.map((r) => (r.header ? `${r.header}: ${r.respuesta}` : r.respuesta)).join(" · ");

/**
 * Las tandas de preguntas pendientes, en el orden en que llegaron: se muestran de a una (la más vieja
 * primero) y al contestarla aparece la siguiente. Los pedidos de permiso que no son preguntas no entran.
 */
export const tandasPendientes = <T extends { preguntas: Pregunta[] | null }>(pide: readonly T[]): (T & { preguntas: Pregunta[] })[] =>
  pide.filter((p): p is T & { preguntas: Pregunta[] } => !!p.preguntas?.length);

/**
 * Cuántas preguntas esperan a la persona en total (todas las tandas pendientes): es el número del renglón
 * con el panel plegado ("3 preguntas pendientes").
 */
export const contarPendientes = (tandas: readonly { preguntas: readonly unknown[] }[]) => tandas.reduce((n, t) => n + t.preguntas.length, 0);

/** Pedidos con el panel plegado (por id del pedido: cambiar de líder y volver no lo desplega). */
export type Plegados = ReadonlySet<string>;

export const estaPlegado = (p: Plegados, id: string) => p.has(id);

/** Plegar o desplegar un pedido; devuelve un conjunto nuevo. */
export function alternarPlegado(p: Plegados, id: string): Plegados {
  const n = new Set(p);
  if (!n.delete(id)) n.add(id);
  return n;
}

/** El pedido ya se contestó (o se negó): no queda nada que recordar de él. */
export function olvidarPlegado(p: Plegados, id: string): Plegados {
  if (!p.has(id)) return p;
  const n = new Set(p);
  n.delete(id);
  return n;
}

/**
 * Hay que dejar la conversación pegada al fondo cuando aparece una tanda nueva (otro id que el anterior):
 * el panel le saca alto a la lista y lo último que dijo el líder tiene que quedar justo arriba. Que el
 * mismo panel se pliegue o crezca lo sigue el observador del alto de la zona, no esto.
 */
export const aparecioTanda = (anterior: string | null | undefined, actual: string | null | undefined) => !!actual && actual !== anterior;

// --- La tarjeta de pregunta del chat -------------------------------------------------------------------------------------------
// Tres clases de pedido al dueño llegan a la MISMA tarjeta (Preguntas.tsx): la pregunta con opciones del propio modelo (AskUserQuestion),
// el pedido que quedó en el tablero para este chat (`--simple`, `--contexto`, `--opcion`, `--defecto`) y el «Te necesita» escrito en el
// texto de un worker (su DECISION). Acá se arma lo que dibuja y se decide qué pasa al contestar: todo puro, lo prueba `tests/preguntas.test.ts`.

export type OrigenPregunta = "modelo" | "tablero" | "texto";

/** Una opción como cápsula: la etiqueta, lo que la aclara (va aparte, no en la cápsula) y si viene sugerida. */
export type OpcionTarjeta = { id: string; etiqueta: string; detalle: string; sugerida: boolean };

export type Tarjeta = {
  /** Estable entre lecturas: `<pedido>#<n>` (modelo), `i<id>` (tablero) o la que le dé quien la monta (texto). */
  clave: string;
  origen: OrigenPregunta;
  /** Modelo: el pedido de permiso y la posición de la pregunta en su tanda. */
  pedido?: string;
  q?: number;
  /** Tablero: el item. */
  item?: Pend;
  pregunta: string;
  /** Una línea que aclara; "" si no hay. */
  contexto: string;
  opciones: OpcionTarjeta[];
  /** Se pueden elegir varias (sólo AskUserQuestion con multiSelect): se manda con «Enviar». */
  varias: boolean;
};

const SUGERIDA = /\s*[(\[](?:recommended|recomiendo|recomendad[oa]|sugerid[oa]|suggested)[)\]]\s*/i;

/** Saca el marcador de «sugerida» del texto de una opción: dice si lo tenía. */
function sinMarca(texto: string): { texto: string; sugerida: boolean } {
  const sugerida = SUGERIDA.test(texto);
  return { texto: sugerida ? texto.replace(SUGERIDA, " ").replace(/\s+/g, " ").trim() : texto, sugerida };
}

/** La sugerida primero (las demás conservan su orden). */
const sugeridaPrimero = (ops: OpcionTarjeta[]): OpcionTarjeta[] => [...ops.filter((o) => o.sugerida), ...ops.filter((o) => !o.sugerida)];

/** Una pregunta de AskUserQuestion como tarjeta. Su `header` es la etiqueta corta de la pregunta: va de contexto. */
export function tarjetaDePregunta(pedido: string, q: Pregunta, n: number): Tarjeta {
  const opciones = q.options.map((o): OpcionTarjeta => {
    const m = sinMarca(o.label);
    return { id: o.label, etiqueta: m.texto, detalle: o.description ?? "", sugerida: m.sugerida };
  });
  return { clave: `${pedido}#${n}`, origen: "modelo", pedido, q: n, pregunta: q.question, contexto: q.header ?? "", opciones: sugeridaPrimero(opciones), varias: q.multiSelect };
}

/** Un pedido del tablero (`desdeItem`) como tarjeta: su opción por defecto va primera y marcada. */
export function tarjetaDeItem(p: Pend): Tarjeta {
  const opciones = p.opciones.map((o): OpcionTarjeta => ({ id: o.id, etiqueta: o.texto, detalle: "", sugerida: o.id === p.porDefecto }));
  return { clave: `i${p.id}`, origen: "tablero", item: p, pregunta: p.titulo, contexto: p.contexto, opciones: sugeridaPrimero(opciones), varias: false };
}

const sinMd = (s: string) => s.replace(/\*\*|__/g, "").replace(/`/g, "").trim();
const OPCION_LISTA = /^\s*(?:\d{1,2}[.)]|[a-dA-D][.)]|[-*•])\s+(\S.*)$/;
const SEPARA = /^(.{3,56}?)(?::\s+|\s[—–-]\s+)(\S.*)$/;

/**
 * El «Te necesita» escrito en el texto (la DECISION de un worker) como tarjeta: lo anterior a la lista es la pregunta (si es larga, su primera
 * frase y el resto de contexto) y cada renglón de la lista (`1.`, `-`, `a)`) una opción, con lo que sigue a los dos puntos o al guion como
 * aclaración. Sin lista no hay opciones: sólo se contesta escribiendo. `null` con el texto vacío.
 */
export function tarjetaDeDecision(clave: string, texto: string): Tarjeta | null {
  const lineas = texto.split("\n").map((l) => l.replace(/\s+$/, ""));
  const crudas: string[] = [];
  const previo: string[] = [];
  for (const l of lineas) {
    const m = OPCION_LISTA.exec(l);
    if (m) crudas.push(m[1]);
    else if (crudas.length && /^\s+\S/.test(l)) crudas[crudas.length - 1] += ` ${l.trim()}`;
    else if (!crudas.length && l.trim()) previo.push(l.trim());
  }
  const cabeza = sinMd(previo.join(" ")).replace(/\s+/g, " ").replace(/\s*:$/, "");
  if (!cabeza && !crudas.length) return null;
  // La pregunta es la primera frase si hay más; el resto es contexto.
  const f = /^(.{12,}?[.?!])\s+(\S.*)$/.exec(cabeza);
  const pregunta = f ? f[1] : cabeza || sinMd(crudas[0] ?? "");
  const contexto = f ? corto(f[2], 220) : "";
  const opciones = sugeridaPrimero(
    crudas.map((c, k): OpcionTarjeta => {
      const m = sinMarca(sinMd(c));
      const par = SEPARA.exec(m.texto);
      return { id: String(k + 1), etiqueta: par ? par[1].trim() : m.texto, detalle: par ? par[2].trim() : "", sugerida: m.sugerida };
    }),
  );
  return { clave, origen: "texto", pregunta, contexto, opciones, varias: false };
}

/**
 * Las preguntas abiertas de un chat, en el orden en que se muestran: primero las del propio modelo (frenan su turno), por tanda y por
 * posición; después las del tablero, la más vieja primero (`creado`, luego `id`). Sólo cuentan las del tablero de tipo pregunta, sin respuesta.
 */
export function abiertasDelChat(tandas: readonly { id: string; preguntas: readonly Pregunta[] }[], items: readonly Item[]): Tarjeta[] {
  const modelo = tandas.flatMap((t) => t.preguntas.map((q, n) => tarjetaDePregunta(t.id, q, n)));
  const tablero = items
    .filter((i) => i.tipo === "pregunta" && !i.respuesta)
    .sort((a, b) => (Date.parse(a.creado) || 0) - (Date.parse(b.creado) || 0) || String(a.id).localeCompare(String(b.id), undefined, { numeric: true }))
    .map((i) => tarjetaDeItem(desdeItem(i)));
  return [...modelo, ...tablero];
}

/** Lo que dice la persona: la etiqueta de la opción o lo escrito (sin espacios de más). */
export const dichoPor = (o: OpcionTarjeta | null, escrito?: string): string => (o ? o.etiqueta : (escrito ?? "").trim());

/** Lo contestado en un pedido del tablero: lo que se le pasa a `tablero responder` y lo que se dice. Una opción por su id; si no, lo escrito. */
export function tocadaDe(p: Pend, o: OpcionTarjeta | null, escrito?: string): Tocada | null {
  if (o && p.opciones.some((x) => x.id === o.id)) return { pend: p, cli: { tipo: "pregunta", opcion: o.id }, dice: o.etiqueta };
  const texto = (escrito ?? "").trim();
  return texto ? { pend: p, cli: { tipo: "pregunta", texto }, dice: texto } : null;
}

/**
 * Lo escrito en la caja contesta la primera pregunta abierta de una tanda que todavía no tiene nada (como «Otro»); con todas contestadas
 * pisa la última. Devuelve las elecciones nuevas.
 */
export function contestarConTexto(qs: readonly Pregunta[], es: readonly (Eleccion | undefined)[], texto: string): Eleccion[] {
  const hecho = qs.map((_, i) => es[i] ?? NADA);
  let k = qs.findIndex((q, i) => respuesta(q, hecho[i]) === "");
  if (k < 0) k = qs.length - 1;
  if (k < 0) return hecho;
  return hecho.map((e, i) => (i === k ? { elegidas: qs[k].multiSelect ? e.elegidas : [], otro: texto.trim() } : e));
}

/** Con todas de una sola opción, elegir la última las manda solas; con alguna de varias hace falta «Enviar». */
export const mandaSola = (qs: readonly Pregunta[]): boolean => qs.length > 0 && qs.every((q) => !q.multiSelect);

/** Lo escrito en la caja contesta algo del chat: lo dice la primera tarjeta abierta (`null`: no hay ninguna). */
export const quienContestaConTexto = (abiertas: readonly Tarjeta[]): Tarjeta | null => abiertas[0] ?? null;

/** Una pregunta ya contestada, para el renglón que queda plegado en el chat («Elegiste: …»). */
export type Hecha = { clave: string; pregunta: string; respuesta: string };

/** Lo que la persona contestó de un item del tablero (la etiqueta de la opción o lo escrito); "" si no hay nada. */
export const respuestaDeItem = (i: Pick<Item, "respuesta">): string => (i.respuesta ? i.respuesta.opcionTexto || i.respuesta.texto : "").trim();

/** Los renglones plegados: los items del tablero ya contestados y lo que se contestó al modelo, los últimos `max` (los del tablero primero). */
export function hechasDelChat(items: readonly Item[], delModelo: readonly Hecha[], max = 3): Hecha[] {
  const tablero = items
    .filter((i) => i.tipo === "pregunta" && i.respuesta && respuestaDeItem(i))
    .sort((a, b) => (Date.parse(a.respuesta!.fecha) || 0) - (Date.parse(b.respuesta!.fecha) || 0))
    .map((i): Hecha => ({ clave: `i${i.id}`, pregunta: desdeItem(i).titulo, respuesta: respuestaDeItem(i) }));
  return [...tablero, ...delModelo].slice(-max);
}
