// AskUserQuestion en la vista: lo que el usuario va eligiendo en cada pregunta, la
// respuesta que se le manda al líder (pregunta → texto, como la terminal: varias
// opciones unidas con ", ", "Otro" con lo escrito) y, ya contestada, lo que se
// eligió leído del tool_result. Puro: lo prueba `tests/preguntas.test.ts`.
import type { EstadoPregunta, Herramienta, Pregunta } from "../datos/contrato";
import { desdeItem, type Pend } from "../datos/pendientes.ts";
import type { Foto, Item } from "../datos/tablero.ts";
import type { Tocada } from "../datos/pendientes.ts";

export const HERRAMIENTA_PREGUNTAS = "AskUserQuestion";

/** Lo elegido en una pregunta: etiquetas y, si se abrió "Otro", lo escrito (`null`: cerrado). */
export type Eleccion = { elegidas: string[]; otro: string | null };

export const NADA: Eleccion = { elegidas: [], otro: null };

/** Clic en una opción: en una de una sola, la reemplaza (y cierra "Otro"); en multiSelect, prende o apaga. `sacar`: marcando (sin mandar), tocar
 *  la que ya está marcada la saca. */
export function alternar(q: Pregunta, e: Eleccion, label: string, sacar = false): Eleccion {
  if (!q.multiSelect) return { elegidas: sacar && e.elegidas.includes(label) ? [] : [label], otro: null };
  const ya = e.elegidas.includes(label);
  return { ...e, elegidas: ya ? e.elegidas.filter((x) => x !== label) : [...e.elegidas, label] };
}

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

/** Una pregunta con sus opciones, leída de la entrada cruda de AskUserQuestion. */
type PreguntaEntrada = {
  question: string;
  header: string;
  multiSelect: boolean;
  options: { label: string; description: string }[];
};

/** Las preguntas de la entrada de la llamada (con sus opciones, si vienen). */
function preguntasDeEntrada(entrada: Record<string, unknown> | undefined): PreguntaEntrada[] {
  const qs = entrada?.questions;
  if (!Array.isArray(qs)) return [];
  return qs.flatMap((q) => {
    const question = str(q?.question);
    if (!question) return [];
    const ops = Array.isArray(q?.options)
      ? (q.options as Record<string, unknown>[]).flatMap((o) => {
          const label = str(o?.label);
          return label ? [{ label, description: typeof o?.description === "string" ? o.description : "" }] : [];
        })
      : [];
    return [{ question, header: str(q?.header) ?? "", multiSelect: q?.multiSelect === true, options: ops }];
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

/** Una opción de una pregunta ya resuelta en el hilo: etiqueta limpia (sin «(Recommended)») y si el dueño la eligió. */
export type OpcionHilo = { id: string; etiqueta: string; elegida: boolean };

/** Una pregunta de AskUserQuestion ya resuelta, dibujada como conversación en el hilo (no dentro de las herramientas plegadas). */
export type PreguntaHilo = {
  header: string;
  question: string;
  opciones: OpcionHilo[];
  /** Lo que contestó el dueño (`null` si la descartó o si un recorte viejo dejó sin texto esta pregunta). */
  respuesta: string | null;
  /** `true` si el dueño la descartó o no la contestó. */
  descartada: boolean;
  /** Se contestó escribiendo en el chat: `respuesta` son sus palabras. */
  porChat?: true;
};

/** Una tanda de AskUserQuestion resuelta en el hilo, con la hora de la respuesta del dueño (epoch s, o `null` si no se sabe). */
export type TandaHilo = {
  id: string;
  preguntas: PreguntaHilo[];
  ts: number | null;
};

/** El formato del tool_result que arma el CLI: sirve para pintar la respuesta en el hilo al instante, antes de que llegue el eco. */
export const resultadoRespuestas = (answers: Record<string, string>): string =>
  `The user answered: ${Object.entries(answers)
    .map(([q, a]) => `"${q}"="${a}"`)
    .join(", ")}.`;

/** La llamada es una AskUserQuestion con preguntas válidas (conversación, no una herramienta más de «Corrió N comandos»). */
export const esPreguntaDeHilo = (det: Pick<Herramienta, "nombre" | "entrada"> | null | undefined): boolean =>
  !!det && det.nombre === HERRAMIENTA_PREGUNTAS && preguntasDeEntrada(det.entrada).length > 0;

/**
 * Recorre el texto de una respuesta contra las opciones de la pregunta: devuelve cuáles etiquetas de opción se eligieron y el texto con
 * los marcadores «(Recommended)» quitados sólo en las opciones que coincidieron (el texto libre queda intacto).
 */
function analizarRespuesta(opciones: readonly { label: string }[], texto: string, multiSelect: boolean): { elegidas: Set<string>; limpia: string } {
  const elegidas = new Set<string>();
  const exacta = opciones.find((o) => o.label === texto || sinMarca(o.label).texto === texto);
  if (exacta) {
    elegidas.add(exacta.label);
    return { elegidas, limpia: sinMarca(exacta.label).texto };
  }
  if (!multiSelect) return { elegidas, limpia: texto };
  const candidatas = [...opciones].sort((a, b) => b.label.length - a.label.length);
  const partes: string[] = [];
  let pos = 0;
  while (pos < texto.length) {
    const resto = texto.slice(pos);
    let hit: { label: string; largo: number; limpia: string } | null = null;
    for (const o of candidatas) {
      const m = sinMarca(o.label).texto;
      for (const cand of o.label === m ? [o.label] : [o.label, m]) {
        if (!cand) continue;
        if (resto === cand || resto.startsWith(`${cand}, `)) {
          hit = { label: o.label, largo: cand.length, limpia: m };
          break;
        }
      }
      if (hit) break;
    }
    if (hit) {
      elegidas.add(hit.label);
      partes.push(hit.limpia);
      pos += hit.largo + (resto.length > hit.largo ? 2 : 0);
    } else {
      const coma = texto.indexOf(", ", pos);
      if (coma < 0) {
        partes.push(texto.slice(pos));
        break;
      }
      partes.push(texto.slice(pos, coma));
      pos = coma + 2;
    }
  }
  return { elegidas, limpia: partes.join(", ") };
}

/** Qué opciones (por su `label` original) fueron elegidas en la respuesta `texto`. */
export const elegidasDe = (opciones: readonly { label: string }[], texto: string | null | undefined, multiSelect: boolean): Set<string> =>
  texto ? analizarRespuesta(opciones, texto, multiSelect).elegidas : new Set();

const epochIso = (ts: string | null | undefined): number | null => {
  const t = ts ? Date.parse(ts) / 1000 : NaN;
  return Number.isFinite(t) ? t : null;
};

/**
 * Una llamada a AskUserQuestion ya resuelta (contestada o descartada) → su tanda lista para dibujar en el hilo.
 * Sin resultado todavía (sigue abierta arriba de la caja), o si no trae preguntas válidas → `null`.
 */
export function preguntasDeLlamada(det: Pick<Herramienta, "nombre" | "entrada" | "id" | "resultado"> | null | undefined, claveFallback: string): TandaHilo | null {
  if (!det || det.nombre !== HERRAMIENTA_PREGUNTAS || !det.resultado) return null;
  const qs = preguntasDeEntrada(det.entrada);
  if (!qs.length) return null;
  if (det.resultado.chat) return tandaPorChat(det.id || claveFallback, qs, det.resultado.chat);
  const rs = !det.resultado.error ? respondidas(det.entrada, det.resultado.texto) : null;
  const descartada = !rs;
  const preguntas = qs.map((q): PreguntaHilo => {
    const r = rs?.find((x) => x.question === q.question) ?? null;
    const analisis = r ? analizarRespuesta(q.options, r.respuesta, q.multiSelect) : null;
    const ops = q.options.map((o) => {
      const m = sinMarca(o.label);
      return { id: o.label, etiqueta: m.texto, sugerida: m.sugerida, elegida: analisis ? analisis.elegidas.has(o.label) : false };
    });
    const ordenadas = [...ops.filter((o) => o.sugerida), ...ops.filter((o) => !o.sugerida)].map(({ id, etiqueta, elegida }): OpcionHilo => ({ id, etiqueta, elegida }));
    return {
      header: q.header,
      question: q.question,
      opciones: ordenadas,
      respuesta: analisis ? analisis.limpia : null,
      descartada,
    };
  });
  return { id: det.id || claveFallback, preguntas, ts: epochIso(det.resultado.ts) };
}

/** Una tanda que pasó por el chat: las ya cerradas, cada una con lo que dijo la persona y la opción que eligió. Las abiertas siguen en su tarjeta. */
function tandaPorChat(id: string, qs: readonly PreguntaEntrada[], chat: EstadoPregunta): TandaHilo | null {
  const preguntas = qs.flatMap((q): PreguntaHilo[] => {
    const r = Object.hasOwn(chat.respuestas, q.question) ? chat.respuestas[q.question] : null;
    if (!r && !chat.descartadas.includes(q.question)) return [];
    const ops = q.options.map((o) => ({ ...sinMarca(o.label), id: o.label }));
    const tocada = !!r?.opciones && r.opciones.join(", ") === r.texto;
    return [
      {
        header: q.header,
        question: q.question,
        opciones: [...ops.filter((o) => o.sugerida), ...ops.filter((o) => !o.sugerida)].map((o) => ({ id: o.id, etiqueta: o.texto, elegida: !!r?.opciones?.includes(o.id) })),
        respuesta: r ? (tocada ? r.opciones!.map((o) => sinMarca(o).texto).join(", ") : r.texto) : null,
        descartada: !r,
        ...(r && !tocada ? { porChat: true as const } : {}),
      },
    ];
  });
  return preguntas.length ? { id, preguntas, ts: epochIso(chat.ts) } : null;
}

/** La llamada tiene preguntas que siguen esperando a la persona: sin resultado, o sueltas (se le escribió en el chat sin contestarlas). */
export const sigueAbierta = (det: Pick<Herramienta, "resultado">): boolean => !det.resultado || !!det.resultado.chat?.abiertas.length;

/**
 * Las tandas de preguntas pendientes, en el orden en que llegaron. Los demás pedidos de permiso no entran.
 */
export const tandasPendientes = <T extends { preguntas: Pregunta[] | null }>(pide: readonly T[]): (T & { preguntas: Pregunta[] })[] =>
  pide.filter((p): p is T & { preguntas: Pregunta[] } => !!p.preguntas?.length);

/**
 * Al aparecer una pregunta nueva (del modelo o del tablero), el último mensaje queda arriba de la tarjeta.
 */
export const aparecioPregunta = (anteriores: readonly string[], actuales: readonly string[]) => actuales.some((clave) => !anteriores.includes(clave));

// --- La tarjeta de pregunta del chat -------------------------------------------------------------------------------------------
// Tres clases de pedido al dueño llegan a la MISMA tarjeta (Preguntas.tsx): la pregunta con opciones del propio modelo (AskUserQuestion),
// el pedido que quedó en el tablero para este chat (`--simple`, `--contexto`, `--opcion`, `--defecto`) y el «Te necesita» escrito en el
// texto de un worker (su DECISION). Acá se arma lo que dibuja y se decide qué pasa al contestar: todo puro, lo prueba `tests/preguntas.test.ts`.

export type OrigenPregunta = "modelo" | "tablero" | "texto";

/** Una opción como cápsula: la etiqueta, lo que la aclara (va aparte, no en la cápsula) y si viene sugerida. */
export type OpcionTarjeta = { id: string; etiqueta: string; detalle: string; sugerida: boolean; foto?: Foto };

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
  /** La foto de la pregunta entera (FotosPregunta.tsx). */
  foto?: Foto;
  /** Se pueden elegir varias (sólo AskUserQuestion con multiSelect): se manda con «Enviar». */
  varias: boolean;
};

/** Si el contexto empieza repitiendo la pregunta, conserva sólo lo que agrega. */
export function contextoDePregunta(pregunta: string, contexto: string): string {
  const partes = pregunta.trim().replace(/[.!?:…]+$/, "").split(/\s+/);
  const patron = partes.map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s+");
  return patron ? contexto.trim().replace(new RegExp(`^${patron}(?:[.!?:…]+(?:\\s+|$)|$)`, "iu"), "") : contexto;
}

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
    return { id: o.label, etiqueta: m.texto, detalle: o.description ?? "", sugerida: m.sugerida, ...(o.foto ? { foto: o.foto } : {}) };
  });
  return { clave: `${pedido}#${n}`, origen: "modelo", pedido, q: n, pregunta: q.question, contexto: q.header ?? "", opciones: sugeridaPrimero(opciones), varias: q.multiSelect, ...(q.foto ? { foto: q.foto } : {}) };
}

/** Un pedido del tablero (`desdeItem`) como tarjeta: su opción por defecto va primera y marcada. */
export function tarjetaDeItem(p: Pend): Tarjeta {
  const opciones = p.opciones.map((o): OpcionTarjeta => ({ id: o.id, etiqueta: o.texto, detalle: "", sugerida: o.id === p.porDefecto, ...(o.foto ? { foto: o.foto } : {}) }));
  return { clave: `i${p.id}`, origen: "tablero", item: p, pregunta: p.titulo, contexto: p.contexto, opciones: sugeridaPrimero(opciones), varias: false, ...(p.foto ? { foto: p.foto } : {}) };
}

const sinMd = (s: string) => s.replace(/\*\*|__/g, "").replace(/`/g, "").trim();
const OPCION_LISTA = /^\s*(?:\d{1,2}[.)]|[a-dA-D][.)]|[-*•])\s+(\S.*)$/;
const SEPARA = /^(.{2,56}?)(?::\s+|\s[—–-]\s+)(\S.*)$/;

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
  const contexto = f ? f[2] : "";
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
export function abiertasDelChat(tandas: readonly { id: string; preguntas: readonly Pregunta[]; contestadas?: Record<string, string>; retiradas?: readonly string[] }[], items: readonly Item[]): Tarjeta[] {
  const modelo = tandas.flatMap((t) => t.preguntas.flatMap((q, n) => (Object.hasOwn(t.contestadas ?? {}, q.question) || t.retiradas?.includes(q.question) ? [] : [tarjetaDePregunta(t.id, q, n)])));
  const tablero = items
    .filter((i) => i.tipo === "pregunta" && !i.respuesta)
    .sort((a, b) => (Date.parse(a.creado) || 0) - (Date.parse(b.creado) || 0) || String(a.id).localeCompare(String(b.id), undefined, { numeric: true }))
    .map((i) => tarjetaDeItem(desdeItem(i)));
  return [...modelo, ...tablero];
}

/** Si tocar una opción sólo la MARCA (y la manda «Enviar»): con fotos en las opciones, o con el dedo. Con mouse y sólo texto, un clic contesta. */
export const seMarca = (opciones: readonly { foto?: unknown }[], tactil: boolean): boolean => opciones.length > 0 && (tactil || opciones.some((o) => o.foto));

/** La letra y el nombre que se leen en el botón de una opción, y el nombre corto de «Enviar: B, Manta». */
export type RotuloOpcion = { letra: string; nombre: string; corto: string };

const CON_LETRA = /^\s*([A-Z])(?:\s*[,.:)]|\s+[—–-])\s*(\S[\s\S]*)$/;

/** Si el texto ya trae su letra («B, Manta: …»), es ésa y no se repite; si no, la del tablero (a, b, c) o la del lugar. */
export function rotuloDeOpcion(etiqueta: string, id: string, k: number): RotuloOpcion {
  const m = CON_LETRA.exec(etiqueta);
  const letra = m?.[1] ?? (/^[a-z]$/.test(id) ? id.toUpperCase() : String.fromCharCode(65 + (k % 26)));
  const crudo = (m?.[2] ?? etiqueta).trim();
  const nombre = m ? crudo.charAt(0).toLocaleUpperCase() + crudo.slice(1) : crudo;
  const antes = /^([^:(—–]{1,32}?)\s*(?::\s|\s[—–-]\s|\()/.exec(nombre)?.[1];
  const corto = antes ?? (nombre.length > 24 ? `${nombre.slice(0, 23).replace(/\s+\S*$/, "")}…` : nombre);
  return { letra, nombre, corto };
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
 * Lo escrito en el campo propio de la pregunta `q` de la tanda es SU respuesta (como «Otro»); las demás quedan como estaban. Si la pregunta
 * admite varias, suma el texto a lo ya marcado; si no, reemplaza la opción elegida. Nunca sale de la caja del chat: eso es un mensaje.
 */
export function escribirEnPregunta(qs: readonly Pregunta[], es: readonly (Eleccion | undefined)[], q: number, texto: string): Eleccion[] {
  const hecho = qs.map((_, i) => es[i] ?? NADA);
  if (q < 0 || q >= qs.length) return hecho;
  return hecho.map((e, i) => (i === q ? { elegidas: qs[q].multiSelect ? e.elegidas : [], otro: texto.trim() } : e));
}

/** Lo que ocupa el lugar de una pregunta que el líder retiró: no frena el envío de las demás, y el motor no lo toma como respuesta. */
const RETIRADA = "-";

/** Lo elegido en una tanda, con lo ya contestado por el chat (y lo retirado) en su lugar: eso no se vuelve a elegir. */
export const conContestadas = (qs: readonly Pregunta[], es: readonly (Eleccion | undefined)[], contestadas: Record<string, string> | undefined, retiradas?: readonly string[]): Eleccion[] =>
  qs.map((q, i) => (retiradas?.includes(q.question) ? { elegidas: [], otro: RETIRADA } : Object.hasOwn(contestadas ?? {}, q.question) ? { elegidas: [], otro: contestadas![q.question] } : (es[i] ?? NADA)));

/** Con todas de una sola opción, elegir la última las manda solas; con alguna de varias hace falta «Enviar». */
export const mandaSola = (qs: readonly Pregunta[]): boolean => qs.length > 0 && qs.every((q) => !q.multiSelect);

/** Posición visible en la tanda: la seleccionada si sigue abierta; si no, la primera (o -1 si no hay abiertas). */
export function indicePregunta(abiertas: readonly Pick<Tarjeta, "clave">[], seleccion: string | null): number {
  if (!abiertas.length) return -1;
  if (seleccion === null) return 0;
  const k = abiertas.findIndex((t) => t.clave === seleccion);
  return k >= 0 ? k : 0;
}

/** Avanza o retrocede una pregunta sin dar la vuelta en círculo: en los extremos se queda donde está. */
export function moverPregunta(abiertas: readonly Pick<Tarjeta, "clave">[], seleccion: string | null, paso: -1 | 1): string | null {
  const actual = indicePregunta(abiertas, seleccion);
  if (actual < 0) return null;
  const siguiente = actual + paso;
  if (siguiente < 0 || siguiente >= abiertas.length) return abiertas[actual].clave;
  return abiertas[siguiente].clave;
}

/** `true` si el foco está en un campo donde se escribe texto libre (ahí Alt+← / Alt+→ mueve el cursor). */
export function esCajaTextoLibre(el: EventTarget | null): boolean {
  if (!el || typeof el !== "object") return false;
  const tag = "tagName" in el && typeof el.tagName === "string" ? el.tagName.toUpperCase() : "";
  if (tag === "INPUT" || tag === "TEXTAREA") return true;
  return "isContentEditable" in el && el.isContentEditable === true;
}

/** Alt+← / Alt+→ cambia de pregunta salvo con el foco en texto libre; cualquier otra tecla devuelve 0. */
export function pasoPorTeclaPregunta(ev: {
  key: string;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  defaultPrevented?: boolean;
  target?: EventTarget | null;
}): -1 | 1 | 0 {
  if (ev.defaultPrevented || !ev.altKey || ev.ctrlKey || ev.metaKey || ev.shiftKey) return 0;
  if (ev.key !== "ArrowLeft" && ev.key !== "ArrowRight") return 0;
  if (esCajaTextoLibre(ev.target ?? null)) return 0;
  return ev.key === "ArrowLeft" ? -1 : 1;
}

