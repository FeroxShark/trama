// Los mensajes de la persona y las decisiones con botones en un chat entero, para las rayitas (src/hilo/Rayitas.tsx): lo mínimo de
// cada uno, sin las respuestas ni los bytes de las imágenes. La página trae de a 50 mensajes; esto dice dónde están los demás sin
// mandarlos. Puro (sin imports de Node): lo prueba `tests/rayitas.test.ts`.
import { separarAdjuntos } from "./adjunto.ts";
import { leerLimpio } from "./chat-limpio.ts";
import { leerMensajeDebate } from "./debate-texto.ts";
import { rutaImagen } from "./imagen-ruta.ts";
import { porLetra } from "./letra-opcion.ts";
import { HERRAMIENTA_PREGUNTAS } from "./preguntas.ts";
import type { EstadoPregunta } from "./preguntas-chat.ts";
import { leerMensajeRevision } from "./revision-plan-texto.ts";

/** Hasta dónde viaja el texto: alcanza para el globo y para reconocer lo que no escribió la persona (`sistemaDe`). */
export const TOPE_MARCA = 400;

export type DetMarca = {
  nombre: string;
  id?: string | null;
  entrada?: Record<string, unknown>;
  resultado?: { texto: string; error: boolean; ts?: string | null; chat?: EstadoPregunta } | null;
};

type Fuente = {
  i?: number;
  rol: "user" | "assistant";
  texto: string;
  ts: string | null;
  marcas?: object;
  imagenes?: readonly unknown[];
  det?: readonly DetMarca[];
};

/** Un mensaje con la forma de `Mensaje` (src/datos/contrato.ts), el texto recortado y las imágenes sólo contadas. */
export type MarcaMensaje = {
  i: number;
  rol: "user";
  texto: string;
  herramientas: string[];
  ts: string | null;
  modelo: null;
  fotos: number;
  /** La respuesta a este mensaje dejó una pregunta que sigue abierta. */
  pregunta?: true;
};

/** Cómo está una decisión del chat: esperando a la persona, ya elegida o descartada sin respuesta. */
export type EstadoDecision = "espera" | "elegida" | "descartada";

/** Una foto de la pregunta o de una opción (misma forma que `Foto` en src/datos/tablero.ts). */
export type FotoDecision = { ruta: string; ancho: number; alto: number; maquina?: string };

/** Una opción de una pregunta con botones, con la marca de sugerida ya sacada de la etiqueta. */
export type OpcionDecision = { id: string; etiqueta: string; detalle?: string; sugerida?: boolean; foto?: FotoDecision };

/** Una decisión (pregunta con opciones) en el índice del chat, también de la parte no cargada. */
export type DecisionMarca = {
  /** Posición del mensaje que la hizo en la conversación entera (`Mensaje.i`). */
  i: number;
  /** Identificador estable de esta pregunta (`<tool_use_id>#<n>`, `m<i>#<n>` o `t:<id>`). */
  id: string;
  /** Clave de la marca en el chat (`dec:…` o `m<i>`) a la que se salta. */
  key: string;
  /** Clave del turno que la contiene (`m<i>`), como respaldo si no hay marca propia. */
  irA?: string;
  ts: string | null;
  pregunta: string;
  contexto?: string;
  foto?: FotoDecision;
  opciones: OpcionDecision[];
  /** Lo elegido (etiqueta limpia o texto libre), o `null` si todavía espera o se descartó. */
  elegida: string | null;
  /** Ids de las opciones elegidas (vacío si contestó libre, espera o se descartó). */
  elegidas: string[];
  estado: EstadoDecision;
  varias?: boolean;
  toolUseId?: string | null;
  tableroId?: number | string;
  /** Se contestó escribiendo en el chat (cerrada por `contestar_pregunta`). */
  porChat?: true;
};

/** Un item del tablero que el líder dejó en una parte no cargada (`tablero agregar`). */
export type TableroRefMarca = { i: number; id: number; ts: string | null };

/** Lo que devuelve `lider:marcas`: los mensajes de la persona y las decisiones del chat entero (hasta `antes`). */
export type MarcasChat = {
  mensajes: MarcaMensaje[];
  decisiones: DecisionMarca[];
  tablero?: TableroRefMarca[];
  /** Se pidió desde una vista que sólo leyó la cola: cuánto hay que sumarle a sus números para llegar a los de acá. */
  desplazamiento?: number;
};

/** Un mensaje que mandó la app en nombre de la persona (una revisión, un debate, un chat limpio): se ve como tarjeta, no como globo suyo. */
export const loMandoLaApp = (texto: string): boolean => !!leerMensajeRevision(texto) || !!leerLimpio(texto) || !!leerMensajeDebate(texto);

const SUGERIDA = /\s*[(\[](?:recommended|recomiendo|recomendad[oa]|sugerid[oa]|suggested)[)\]]\s*/i;
const FIN_RESP = /"\.\s+(?:Read the answers|You can now)/;
const str = (x: unknown): string | null => (typeof x === "string" && x.trim() ? x.trim() : null);

function sinMarca(texto: string): { texto: string; sugerida: boolean } {
  const sugerida = SUGERIDA.test(texto);
  return { texto: sugerida ? texto.replace(SUGERIDA, " ").replace(/\s+/g, " ").trim() : texto, sugerida };
}

function fotoDe(x: unknown): FotoDecision | undefined {
  const o = x as { ruta?: unknown; ancho?: unknown; alto?: unknown; maquina?: unknown } | null;
  if (!o || typeof o !== "object" || !rutaImagen(o.ruta)) return undefined;
  const lado = (n: unknown) => (typeof n === "number" && Number.isFinite(n) && n > 0 ? n : 0);
  return {
    ruta: o.ruta as string,
    ancho: lado(o.ancho),
    alto: lado(o.alto),
    ...(typeof o.maquina === "string" && o.maquina ? { maquina: o.maquina } : {}),
  };
}

type PreguntaCruda = {
  question: string;
  header: string;
  multiSelect: boolean;
  foto?: FotoDecision;
  options: { label: string; description: string; foto?: FotoDecision }[];
};

function preguntasDeEntrada(entrada: Record<string, unknown> | undefined): PreguntaCruda[] {
  const qs = entrada?.questions;
  if (!Array.isArray(qs)) return [];
  return qs.flatMap((q) => {
    const oq = q as Record<string, unknown> | null;
    const question = str(oq?.question);
    if (!question) return [];
    const options = Array.isArray(oq?.options)
      ? (oq.options as Record<string, unknown>[]).flatMap((o) => {
          const label = str(o?.label);
          if (!label) return [];
          const foto = fotoDe(o?.foto ?? o?.imagen);
          return [{ label, description: typeof o?.description === "string" ? o.description : "", ...(foto ? { foto } : {}) }];
        })
      : [];
    if (!options.length) return [];
    const foto = fotoDe(oq?.foto ?? oq?.imagen);
    return [{ question, header: str(oq?.header) ?? "", multiSelect: oq?.multiSelect === true, ...(foto ? { foto } : {}), options }];
  });
}

function respondidasDeTexto(qs: readonly PreguntaCruda[], texto: string | null | undefined): Map<string, string> | null {
  if (!texto) return null;
  const marcas = qs
    .map((q) => ({ q, en: texto.indexOf(`"${q.question}"="`) }))
    .filter((m) => m.en >= 0)
    .sort((a, b) => a.en - b.en);
  if (!marcas.length) return null;
  const r = new Map<string, string>();
  marcas.forEach((m, k) => {
    const desde = m.en + m.q.question.length + 4;
    const sig = marcas[k + 1];
    let hasta: number;
    if (sig) hasta = texto.slice(sig.en - 3, sig.en) === '", ' ? sig.en - 3 : sig.en;
    else {
      const f = texto.slice(desde).search(FIN_RESP);
      hasta = f >= 0 ? desde + f : Math.max(desde, texto.lastIndexOf('"'));
    }
    r.set(m.q.question, texto.slice(desde, Math.max(desde, hasta)));
  });
  return r;
}

function analizarRespuesta(opciones: readonly { label: string }[], texto: string, multiSelect: boolean): { elegidas: string[]; limpia: string } {
  const exacta = opciones.find((o) => o.label === texto || sinMarca(o.label).texto === texto);
  if (exacta) return { elegidas: [exacta.label], limpia: sinMarca(exacta.label).texto };
  if (!multiSelect) return { elegidas: [], limpia: texto };
  const elegidas: string[] = [];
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
      if (!elegidas.includes(hit.label)) elegidas.push(hit.label);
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

/**
 * Las decisiones de UNA llamada a `AskUserQuestion`, tal como quedan en el índice (o en lo cargado).
 * Lo que no se sabe con certeza nunca se inventa.
 */
export function decisionesDeHerramienta(
  det: DetMarca,
  { i, irA, ts, abierta, estadoDe }: { i: number; irA?: string; ts: string | null; abierta: (id: string) => boolean; estadoDe?: (id: string) => EstadoPregunta | null },
): DecisionMarca[] {
  if (det.nombre !== HERRAMIENTA_PREGUNTAS) return [];
  const qs = preguntasDeEntrada(det.entrada);
  if (!qs.length) return [];
  const tid = det.id ?? null;
  const chat = (tid ? estadoDe?.(tid) : null) ?? det.resultado?.chat ?? null;
  const rs = !chat && det.resultado && !det.resultado.error ? respondidasDeTexto(qs, det.resultado.texto) : null;
  const estaAbierta = !!tid && abierta(tid);
  const baseId = tid || `m${i}`;
  const fecha = chat?.ts ?? det.resultado?.ts ?? ts;
  return qs.map((q, k): DecisionMarca => {
    const ops = q.options.map((o) => {
      const m = sinMarca(o.label);
      return { id: o.label, etiqueta: m.texto, ...(o.description ? { detalle: o.description } : {}), ...(m.sugerida ? { sugerida: true as const } : {}), ...(o.foto ? { foto: o.foto } : {}) };
    });
    const opciones = porLetra(ops, (o) => o.etiqueta);
    let estado: EstadoDecision = "descartada";
    let elegida: string | null = null;
    let elegidas: string[] = [];
    let porChat: true | undefined;
    if (chat) {
      const r = Object.hasOwn(chat.respuestas, q.question) ? chat.respuestas[q.question] : null;
      if (r) {
        estado = "elegida";
        elegidas = r.opciones ?? [];
        const tocada = !!r.opciones?.length && r.opciones.join(", ") === r.texto;
        elegida = tocada ? r.opciones!.map((o) => sinMarca(o).texto).join(", ") : r.texto;
        if (!tocada) porChat = true;
      } else if (chat.abiertas.includes(q.question) || (estaAbierta && !chat.descartadas.includes(q.question))) {
        estado = "espera";
      } else {
        estado = "descartada";
      }
    } else if (rs) {
      const r = rs.get(q.question);
      if (r !== undefined) {
        const a = analizarRespuesta(q.options, r, q.multiSelect);
        estado = "elegida";
        elegida = a.limpia;
        elegidas = a.elegidas;
      } else {
        estado = "descartada";
      }
    } else if (estaAbierta || (!det.resultado && tid !== null && abierta(tid))) {
      estado = "espera";
    } else {
      estado = "descartada";
    }
    const id = `${baseId}#${k}`;
    return {
      i,
      id,
      key: `dec:${id}`,
      irA: irA ?? `m${i}`,
      ts: fecha,
      pregunta: q.question,
      ...(q.header ? { contexto: q.header } : {}),
      ...(q.foto ? { foto: q.foto } : {}),
      opciones,
      elegida,
      elegidas,
      estado,
      ...(q.multiSelect ? { varias: true as const } : {}),
      ...(tid ? { toolUseId: tid } : {}),
      ...(porChat ? { porChat } : {}),
    };
  });
}

/** Los items de pregunta que el líder dejó en el tablero con `tablero agregar` en la parte no cargada. */
export function tableroRefsDeMensajes<M extends Fuente>(lista: readonly M[], antes: number | null = null): TableroRefMarca[] {
  const hasta = antes === null ? lista.length : Math.min(lista.length, Math.max(0, Math.floor(antes) || 0));
  const vistos = new Set<number>();
  const r: TableroRefMarca[] = [];
  for (let idx = 0; idx < hasta; idx++) {
    const m = lista[idx]!;
    if (m.rol !== "assistant" || !m.det?.length) continue;
    const i = m.i ?? idx;
    for (const d of m.det) {
      if (d.nombre !== "Bash" || !d.resultado || d.resultado.error) continue;
      const cmd = typeof d.entrada?.command === "string" ? d.entrada.command : "";
      if (!/\btablero\b/i.test(cmd) || !/\bagregar\b/.test(cmd) || !/(--tipo\s*[= ]?\s*pregunta|--columna\s*[= ]?\s*espera-dueno)/.test(cmd)) continue;
      const num = /^\s*(\d{1,9})\s*$/.exec(d.resultado.texto);
      const id = num ? Number(num[1]) : NaN;
      if (!Number.isInteger(id) || id <= 0 || vistos.has(id)) continue;
      vistos.add(id);
      r.push({ i, id, ts: m.ts });
    }
  }
  return r;
}

/** Todas las decisiones con botones (`AskUserQuestion`) en la transcripción hasta `antes`. */
export function decisionesDeMensajes<M extends Fuente>(
  lista: readonly M[],
  { antes = null, abierta, estadoDe }: { antes?: number | null; abierta: (id: string) => boolean; estadoDe?: (id: string) => EstadoPregunta | null },
): DecisionMarca[] {
  const hasta = antes === null ? lista.length : Math.min(lista.length, Math.max(0, Math.floor(antes) || 0));
  const r: DecisionMarca[] = [];
  for (let idx = 0; idx < hasta; idx++) {
    const m = lista[idx]!;
    if (m.rol !== "assistant" || !m.det?.length) continue;
    const i = m.i ?? idx;
    for (const d of m.det) {
      if (d.nombre !== HERRAMIENTA_PREGUNTAS) continue;
      r.push(...decisionesDeHerramienta(d, { i, ts: m.ts, abierta, estadoDe }));
    }
  }
  return r;
}

/** `limpiar`: saca el sobre de lo que mandó otro agente. `abierta`: si esa llamada de preguntas sigue sin contestar. */
export function marcasDeMensajes<M extends Fuente>(
  lista: readonly M[],
  { antes = null, limpiar, abierta }: { antes?: number | null; limpiar: (m: M) => M; abierta: (id: string) => boolean },
): MarcaMensaje[] {
  const r: MarcaMensaje[] = [];
  const hasta = antes === null ? lista.length : Math.min(lista.length, Math.max(0, Math.floor(antes) || 0));
  for (let i = 0; i < lista.length; i++) {
    const m = lista[i]!;
    if (m.rol !== "user") {
      // La respuesta puede estar ya en lo cargado: igual es de este mensaje.
      if (r.length && m.det?.some((d) => d.nombre === HERRAMIENTA_PREGUNTAS && !!d.id && abierta(d.id))) r.at(-1)!.pregunta = true;
      continue;
    }
    if (i >= hasta) break;
    const { rol: _r, texto, ts, marcas, imagenes, det: _d, ...resto } = limpiar(m) as M & { remitente?: unknown };
    if (loMandoLaApp(texto)) continue;
    r.push({
      ...(marcas ?? {}),
      ...(resto.remitente ? { remitente: resto.remitente } : {}),
      i: m.i ?? i,
      rol: "user",
      texto: separarAdjuntos(texto).texto.slice(0, TOPE_MARCA),
      herramientas: [],
      ts,
      modelo: null,
      fotos: imagenes?.length ?? 0,
    });
  }
  return r;
}

/** El índice completo de un chat: mensajes de la persona, decisiones con opciones y preguntas dejadas en el tablero. */
export function marcasDeChat<M extends Fuente>(
  lista: readonly M[],
  opts: { antes?: number | null; limpiar: (m: M) => M; abierta: (id: string) => boolean; estadoDe?: (id: string) => EstadoPregunta | null },
): MarcasChat {
  const tablero = tableroRefsDeMensajes(lista, opts.antes ?? null);
  return {
    mensajes: marcasDeMensajes(lista, opts),
    decisiones: decisionesDeMensajes(lista, opts),
    ...(tablero.length ? { tablero } : {}),
  };
}
