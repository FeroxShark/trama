// Las preguntas abiertas de cada chat y lo que la persona escribió desde que se hicieron. Con una pregunta abierta, un mensaje del chat
// puede contestarla o hablar de otra cosa: lo decide el líder que preguntó, nunca una regla de acá. Su mensaje sale con una nota que la
// persona no ve (`notaDePreguntas`) y, si contesta alguna, el líder la da por contestada con `contestar_pregunta` (cli/mcp-trama.ts)
// citando las palabras de la persona. Una cita que no salga de un mensaje suyo posterior a la pregunta se rechaza.
//
// AskUserQuestion frena al líder: al llegar un mensaje se la «suelta» (el líder recibe que la pregunta sigue abierta y después el
// mensaje). La tarjeta no se va, y tocarla después manda la respuesta como un mensaje. Una pregunta que quedó abierta cuando el proceso
// se fue (Trama se reinició) también queda suelta. Se guarda en disco: recargar no reabre una contestada ni pierde una abierta.
// Puro (el disco y el reloj se inyectan): lo prueba tests/preguntas-chat.test.ts.
import type { Pregunta } from "./preguntas.ts";

/** Algo que escribió la persona en el chat: el texto y cuándo (epoch ms). */
export type Dicho = { texto: string; ts: number };
/** Lo que contestó: sus palabras y, si eligió, las opciones (por su etiqueta). */
export type RespuestaChat = { texto: string; opciones?: string[] };
/** Cómo va una AskUserQuestion suelta, pregunta por pregunta (la clave es su texto): lo que dibuja el hilo. */
export type EstadoPregunta = { respuestas: Record<string, RespuestaChat>; abiertas: string[]; descartadas: string[]; ts: string | null };

/** El pedido como lo ve la vista (el evento `permiso`). `suelta`: ya no frena al líder; `contestadas`: las que ya se cerraron, con su respuesta. */
export type PedidoPregunta = { tipo: "permiso"; id: string; herramienta: string; detalle: string | null; plan: string | null; preguntas: Pregunta[] | null; tool_use_id: string | null; suelta?: true; contestadas?: Record<string, string>; /** Las que el líder retiró: no se muestran ni se contestan. */ retiradas?: string[] };

/** Una pregunta que dejó de estar abierta (o cambió), para avisarle a las vistas. */
export type Cierre = { pedido: string; tool_use_id: string | null; estado: EstadoPregunta; evento?: PedidoPregunta };

type Abierta = { /** Las que el líder retiró: ya no esperan y nadie las contestó. */ retiradas?: string[]; ev: PedidoPregunta; preguntas: Pregunta[]; creada: number; suelta: boolean; respuestas: Record<string, RespuestaChat>; ts: string | null };
type Chat = { abiertas: Abierta[]; tablero: number[]; dichos: Dicho[]; resueltas: Record<string, EstadoPregunta> };

const TOPE_DICHOS = 60;
const TOPE_TABLERO = 60;
const TOPE_RESUELTAS = 400;

/** Una respuesta rechazada: el motivo lo lee el líder. */
export class Rechazo extends Error {}

const enLinea = (s: string) => s.replace(/\s+/g, " ").trim();
const plano = (s: string) => enLinea(s).normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const sinMarca = (s: string) => enLinea(s.replace(/\s*[(\[](?:recommended|recomiendo|recomendad[oa]|sugerid[oa]|suggested)[)\]]\s*/i, " "));

/** El aviso que manda la tarjeta al contestar un pedido del tablero (`armarAviso`, src/datos/avisar.ts): lo tocó la persona, pero no lo escribió. */
const AVISO_TARJETA = /^.* contestó en el tablero.*: #\d+ [\s\S]*\nYa quedó guardada en el item \(`tablero ver \d+`\)/;
export const loEscribio = (texto: string): boolean => !!texto.trim() && !AVISO_TARJETA.test(texto);

/**
 * La cita tal como la escribió la persona: tiene que estar, con palabras enteras, en un mensaje suyo de `desde` en adelante (los
 * espacios y saltos de línea no cuentan). `null` si no está.
 */
export function citaDe(dichos: readonly Dicho[], cita: string, desde: number): string | null {
  const c = enLinea(cita);
  if (!c) return null;
  const letra = (x: string | undefined) => !!x && /[\p{L}\p{N}]/u.test(x);
  for (const d of dichos) {
    if (d.ts < desde) continue;
    const t = enLinea(d.texto);
    for (let i = t.indexOf(c); i >= 0; i = t.indexOf(c, i + 1)) {
      if (!(letra(t[i - 1]) && letra(c[0])) && !(letra(t[i + c.length]) && letra(c[c.length - 1]))) return c;
    }
  }
  return null;
}

/** Las opciones pedidas, por su id o su etiqueta (sin mirar mayúsculas, tildes ni «(Recommended)»). Tira si alguna no es de la pregunta. */
export function opcionesDe(hay: readonly { id: string; texto: string }[], pedidas: readonly string[], varias: boolean): { id: string; texto: string }[] {
  const r: { id: string; texto: string }[] = [];
  for (const p of pedidas) {
    const o = hay.find((x) => x.id === p || x.texto === p) ?? hay.find((x) => plano(sinMarca(x.texto)) === plano(sinMarca(p)));
    if (!o) throw new Rechazo(`la opción «${enLinea(p).slice(0, 80)}» no es de esa pregunta (son: ${hay.map((x) => x.texto).join(" | ") || "ninguna"})`);
    if (!r.includes(o)) r.push(o);
  }
  if (!varias && r.length > 1) throw new Rechazo("esa pregunta admite una sola opción");
  return r;
}

/** Una pregunta abierta, como se la nombra al líder. */
export type ParaNota = { id: string; pregunta: string; opciones: string[]; varias: boolean };

/**
 * La nota que va delante del mensaje de la persona. Empieza con la marca de los avisos de Trama y termina en el primer renglón en blanco:
 * `sinAviso` (lider-arma.ts) la saca en todos lados, así que no puede llevar otro adentro. Es una instrucción para el modelo, no texto de la interfaz.
 */
export function notaDePreguntas(sid: string, ps: readonly ParaNota[]): string {
  if (!ps.length) return "";
  return [
    "[trama] Nota interna (la persona no la ve). En este chat siguen abiertas estas preguntas tuyas:",
    ...ps.map((p) => `- id "${p.id}": ${enLinea(p.pregunta)}${p.opciones.length ? ` (${p.varias ? "una o varias de" : "opciones"}: ${p.opciones.map(enLinea).join(" | ")})` : ""}`),
    `Si el mensaje de abajo contesta alguna, dala por contestada con la herramienta contestar_pregunta del MCP de Trama (mcp__trama__contestar_pregunta; chat "${sid}"): su id, en \`texto\` las palabras literales de la persona y en \`opciones\` la que eligió, si eligió. Pueden ser varias en una sola llamada. Las que no contesta, o si dudás, dejalas abiertas y no las des por respondidas. Una que ya no hace falta preguntar se retira con \`retirar\`: true.`,
    ...(ps.some((p) => /^#\d+$/.test(p.id)) ? ["Si no tenés esa herramienta: las de número (#N) se guardan con `tablero responder N --respuesta \"<sus palabras>\"`; las demás quedan abiertas."] : []),
  ].join("\n") + "\n\n";
}

/** Lo que recibe el líder en lugar de la respuesta cuando la persona escribió en el chat. */
export const SUELTA = "The user did not answer this question yet: they wrote a message in the chat instead, and it follows. No option was chosen. The question stays open in Trama; read their message and continue from it.";

/** Lo que recibe el líder al tocar la tarjeta de una pregunta suelta. */
export const mensajeDeRespuesta = (r: Record<string, string>): string =>
  Object.entries(r)
    .map(([q, a]) => `Respuesta a tu pregunta «${enLinea(q)}»: ${a}`)
    .join("\n");

const dicha = (r: RespuestaChat) => (r.opciones?.length ? r.opciones.join(", ") : r.texto);
const nuevoChat = (): Chat => ({ abiertas: [], tablero: [], dichos: [], resueltas: {} });

export function crearPreguntasChat(d: { guardar: (json: string) => unknown; ahora: () => number }) {
  let chats = new Map<string, Chat>();

  const guardar = () => void d.guardar(JSON.stringify({ version: 1, chats: Object.fromEntries(chats) }));
  const de = (sid: string): Chat => {
    let c = chats.get(sid);
    if (!c) chats.set(sid, (c = nuevoChat()));
    return c;
  };
  /** Sin nada abierto, lo que dijo la persona ya no hace falta. */
  const limpiar = (sid: string) => {
    const c = chats.get(sid);
    if (!c) return;
    if (!c.abiertas.length && !c.tablero.length) c.dichos = [];
    if (!c.abiertas.length && !c.tablero.length && !Object.keys(c.resueltas).length) chats.delete(sid);
    guardar();
  };
  const faltan = (a: Abierta) => a.preguntas.filter((q) => !Object.hasOwn(a.respuestas, q.question) && !a.retiradas?.includes(q.question));
  const estado = (a: Abierta, descartadas: string[] = []): EstadoPregunta => ({
    respuestas: a.respuestas,
    abiertas: descartadas.length ? [] : faltan(a).map((q) => q.question),
    descartadas: [...(a.retiradas ?? []), ...descartadas],
    ts: a.ts,
  });
  const evento = (a: Abierta): PedidoPregunta => ({ ...a.ev, suelta: true, contestadas: Object.fromEntries(Object.entries(a.respuestas).map(([q, r]) => [q, dicha(r)])), ...(a.retiradas?.length ? { retiradas: a.retiradas } : {}) });
  const buscar = (sid: string, id: string) => chats.get(sid)?.abiertas.find((a) => a.ev.id === id);
  const sacar = (sid: string, a: Abierta, final?: EstadoPregunta) => {
    const c = de(sid);
    c.abiertas = c.abiertas.filter((x) => x !== a);
    if (final && a.ev.tool_use_id) {
      const previas = Object.entries(c.resueltas).slice(-(TOPE_RESUELTAS - 1));
      c.resueltas = { ...Object.fromEntries(previas), [a.ev.tool_use_id]: final };
    }
    limpiar(sid);
  };
  const cerrarAbierta = (sid: string, a: Abierta): Cierre => {
    a.ts ??= new Date(d.ahora()).toISOString();
    const e = estado(a, faltan(a).map((q) => q.question));
    sacar(sid, a, e);
    return { pedido: a.ev.id, tool_use_id: a.ev.tool_use_id, estado: e };
  };

  return {
    /** Lo de la vez anterior: el proceso que preguntó ya no está, así que todas quedan sueltas. */
    cargar(json: string | null) {
      try {
        const j = JSON.parse(json ?? "") as { version?: unknown; chats?: Record<string, Partial<Chat>> };
        if (j.version !== 1 || !j.chats || typeof j.chats !== "object") return;
        chats = new Map(
          Object.entries(j.chats).map(([sid, c]) => [
            sid,
            {
              abiertas: (c.abiertas ?? []).filter((a) => a?.ev?.id && Array.isArray(a.preguntas)).map((a) => ({ ...a, suelta: true })),
              tablero: (c.tablero ?? []).filter(Number.isInteger),
              dichos: (c.dichos ?? []).filter((x) => typeof x?.texto === "string" && typeof x.ts === "number"),
              resueltas: c.resueltas ?? {},
            },
          ]),
        );
      } catch {
        // Sin archivo, o roto: no hay nada abierto de antes.
      }
    },
    /** El líder hizo una AskUserQuestion (lo frena hasta que se la contesta o se la suelta). */
    pregunto(sid: string, ev: PedidoPregunta) {
      if (!ev.preguntas?.length) return;
      const c = de(sid);
      c.abiertas = [...c.abiertas.filter((a) => a.ev.id !== ev.id), { ev, preguntas: ev.preguntas, creada: d.ahora(), suelta: false, respuestas: {}, ts: null }];
      guardar();
    },
    /** Se contestó por el camino de siempre, o `claude` la retiró. Una suelta no se toca. */
    retirar(sid: string, id: string) {
      const a = buscar(sid, id);
      if (a && !a.suelta) sacar(sid, a);
    },
    /** Terminó el turno (o lo pararon): las que todavía lo frenaban se fueron con él. */
    finTurno(sid: string) {
      for (const a of chats.get(sid)?.abiertas.filter((x) => !x.suelta) ?? []) sacar(sid, a);
    },
    /** Deja de frenar al líder y sigue abierta. Sin `id`, todas. Devuelve los pedidos como los ve ahora la vista. */
    soltar(sid: string, id?: string): PedidoPregunta[] {
      const r = (chats.get(sid)?.abiertas ?? []).filter((a) => !a.suelta && (id === undefined || a.ev.id === id));
      for (const a of r) a.suelta = true;
      if (r.length) guardar();
      return r.map(evento);
    },
    /** Los pedidos sueltos de un chat, para una vista que recién abre. */
    sueltas: (sid: string): PedidoPregunta[] => (chats.get(sid)?.abiertas ?? []).filter((a) => a.suelta).map(evento),
    haySueltas: (sid: string): boolean => (chats.get(sid)?.abiertas ?? []).some((a) => a.suelta),
    /** Las preguntas del modelo sin contestar, para la nota. `antesDe`: sólo las que ya estaban cuando escribió. */
    paraNota: (sid: string, antesDe: number): ParaNota[] =>
      (chats.get(sid)?.abiertas ?? [])
        .filter((a) => a.creada <= antesDe)
        .flatMap((a) => faltan(a).map((q) => ({ id: `${a.ev.id}#${a.preguntas.indexOf(q)}`, pregunta: q.question, opciones: q.options.map((o) => o.label), varias: q.multiSelect }))),
    /** Los pedidos del tablero que este chat muestra abiertos (los manda la vista con cada mensaje). */
    muestra(sid: string, ids: unknown) {
      const nuevos = (Array.isArray(ids) ? ids : []).filter((x): x is number => Number.isInteger(x) && x > 0);
      if (!nuevos.length) return;
      const c = de(sid);
      c.tablero = [...new Set([...c.tablero, ...nuevos])].slice(-TOPE_TABLERO);
      guardar();
    },
    delTablero: (sid: string): readonly number[] => chats.get(sid)?.tablero ?? [],
    /** Ese pedido del tablero ya no espera. */
    cerroTablero(sid: string, id: number) {
      const c = chats.get(sid);
      if (!c?.tablero.includes(id)) return;
      c.tablero = c.tablero.filter((x) => x !== id);
      limpiar(sid);
    },
    /** La persona escribió en el chat. Sólo se anota si hay algo abierto. */
    dijo(sid: string, dichos: readonly Dicho[]) {
      const c = chats.get(sid);
      if (!c || (!c.abiertas.length && !c.tablero.length)) return;
      c.dichos = [...c.dichos, ...dichos].slice(-TOPE_DICHOS);
      guardar();
    },
    /** La cita, si salió de un mensaje de la persona posterior a `desde`. Tira si no. */
    citar(sid: string, texto: string, desde: number): string {
      const r = citaDe(chats.get(sid)?.dichos ?? [], texto, desde);
      if (r === null) throw new Rechazo("ese texto no está en ningún mensaje de la persona posterior a la pregunta: citá sus palabras tal cual, o dejala abierta");
      return r;
    },
    /** El líder da por contestada `<pedido>#<n>` con las palabras de la persona. Devuelve el pedido como queda, o tira con el motivo. */
    contestar(sid: string, clave: string, x: { texto: string; opciones: readonly string[] }): { pedido: string; tool_use_id: string | null; cerrado: boolean; estado: EstadoPregunta; evento: PedidoPregunta } {
      const m = /^(.+)#(\d+)$/.exec(clave);
      const a = m ? buscar(sid, m[1]!) : undefined;
      const q = a?.preguntas[Number(m![2])];
      if (!a || !q || !a.suelta) throw new Rechazo("no hay una pregunta abierta con ese id en este chat");
      if (Object.hasOwn(a.respuestas, q.question)) throw new Rechazo("esa pregunta ya está contestada");
      if (!faltan(a).includes(q)) throw new Rechazo("esa pregunta ya la retiraste");
      const opciones = opcionesDe(q.options.map((o) => ({ id: o.label, texto: o.label })), x.opciones, q.multiSelect).map((o) => o.texto);
      const texto = this.citar(sid, x.texto, a.creada);
      a.respuestas = { ...a.respuestas, [q.question]: { texto, ...(opciones.length ? { opciones } : {}) } };
      a.ts = new Date(d.ahora()).toISOString();
      const e = estado(a);
      const cerrado = !e.abiertas.length;
      if (cerrado) sacar(sid, a, e);
      else guardar();
      return { pedido: a.ev.id, tool_use_id: a.ev.tool_use_id, cerrado, estado: e, evento: evento(a) };
    },
    /** La persona tocó la tarjeta de una suelta: `respuestas` trae todas las de la tanda (las ya contestadas no cambian). Lo nuevo es lo que se le manda al líder. */
    tocar(sid: string, id: string, respuestas: Record<string, string>): { tool_use_id: string | null; estado: EstadoPregunta; nuevas: Record<string, string> } | null {
      const a = buscar(sid, id);
      if (!a?.suelta) return null;
      const nuevas = Object.fromEntries(faltan(a).map((q) => [q.question, respuestas[q.question]!]));
      a.respuestas = { ...a.respuestas };
      for (const q of faltan(a)) {
        const t = nuevas[q.question]!;
        const enteras = q.options.map((o) => o.label).filter((l) => l === t || (q.multiSelect && `, ${t}, `.includes(`, ${l}, `)));
        a.respuestas[q.question] = { texto: t, ...(enteras.length ? { opciones: enteras } : {}) };
      }
      a.ts = new Date(d.ahora()).toISOString();
      const e = estado(a);
      sacar(sid, a, e);
      return { tool_use_id: a.ev.tool_use_id, estado: e, nuevas };
    },
    /** La persona descartó la tarjeta de una suelta: lo ya contestado queda. */
    descartar(sid: string, id: string): { tool_use_id: string | null; estado: EstadoPregunta } | null {
      const a = buscar(sid, id);
      if (!a?.suelta) return null;
      a.ts ??= new Date(d.ahora()).toISOString();
      const e = estado(a, faltan(a).map((q) => q.question));
      sacar(sid, a, e);
      return { tool_use_id: a.ev.tool_use_id, estado: e };
    },
    /** Las que todavía hay que contestar de un pedido; `null` si no está abierto. */
    pedido: (sid: string, id: string) => {
      const a = buscar(sid, id);
      return a ? a.preguntas.filter((q) => !a.retiradas?.includes(q.question)) : null;
    },
    /** Cómo va la AskUserQuestion de esa llamada, si pasó por acá (suelta o ya cerrada). */
    estadoDe(sid: string, toolUseId: string | null | undefined): EstadoPregunta | null {
      const c = toolUseId ? chats.get(sid) : undefined;
      if (!c) return null;
      const a = c.abiertas.find((x) => x.suelta && x.ev.tool_use_id === toolUseId);
      return a ? estado(a) : Object.hasOwn(c.resueltas, toolUseId!) ? c.resueltas[toolUseId!]! : null;
    },
    /** La conversación volvió atrás: las preguntas de esas llamadas ya no están en ella. */
    quitar(sid: string, toolUseIds: ReadonlySet<string>) {
      for (const a of chats.get(sid)?.abiertas.filter((x) => x.ev.tool_use_id && toolUseIds.has(x.ev.tool_use_id)) ?? []) sacar(sid, a);
    },
    /** El líder retira una pregunta suya que ya no hace falta: se va de todas las vistas y queda como no contestada (nunca con una respuesta inventada). */
    retirarSuelta(sid: string, clave: string): Cierre {
      const m = /^(.+)#(\d+)$/.exec(clave);
      const a = m ? buscar(sid, m[1]!) : undefined;
      const q = a?.preguntas[Number(m![2])];
      if (!a || !q || !a.suelta || !faltan(a).includes(q)) throw new Rechazo("no hay una pregunta abierta con ese id en este chat");
      a.retiradas = [...(a.retiradas ?? []), q.question];
      a.ts ??= new Date(d.ahora()).toISOString();
      const e = estado(a);
      if (!e.abiertas.length) sacar(sid, a, e);
      else guardar();
      return { pedido: a.ev.id, tool_use_id: a.ev.tool_use_id, estado: e, evento: evento(a) };
    },
    /** El chat se cerró: ya no hay a quién contestarle. Lo que seguía abierto queda como no contestado. */
    cerrarChat(sid: string): Cierre[] {
      const r = (chats.get(sid)?.abiertas ?? []).map((a) => cerrarAbierta(sid, a));
      const c = chats.get(sid);
      if (c?.tablero.length) {
        c.tablero = [];
        limpiar(sid);
      }
      return r;
    },
    /** El chat sigue en otro líder: lo abierto se va con él. Devuelve lo que dejó de estar abierto en el de antes. */
    mover(de_: string, a: string): Cierre[] {
      const c = chats.get(de_);
      if (!c || de_ === a) return [];
      const n = de(a);
      chats.set(a, { abiertas: [...c.abiertas.map((x) => ({ ...x, suelta: true })), ...n.abiertas], tablero: [...new Set([...c.tablero, ...n.tablero])], dichos: [...c.dichos, ...n.dichos], resueltas: { ...c.resueltas, ...n.resueltas } });
      c.tablero = [];
      const cierres = c.abiertas.map((x) => cerrarAbierta(de_, x));
      limpiar(de_);
      return cierres;
    },
  };
}

export type PreguntasChat = ReturnType<typeof crearPreguntasChat>;

/** La respuesta de una suelta con la forma del tool_result del CLI, para lo que sólo mira el texto. */
export const textoDeEstado = (e: EstadoPregunta): string =>
  Object.keys(e.respuestas).length ? `The user answered: ${Object.entries(e.respuestas).map(([q, r]) => `"${q}"="${dicha(r)}"`).join(", ")}.` : SUELTA;
