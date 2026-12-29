// La tarjeta «Cómo va» de un líder (EstadoChat.tsx): qué se hizo, qué corre ahora y qué le toca a la persona, y la tira «Esperando 3 workers».
// Sale todo de lo que ya hay (la bitácora de `pa --sesion`, las corridas del líder y el tablero), sin ningún modelo. Puro y con extensión en
// los imports: lo prueba tests/estado-chat.test.ts.
import type { Hilo } from "../datos/contrato.ts";
import type { Item, ItemId, Tablero } from "../datos/tablero.ts";
import type { SesionLider } from "../../electron/sesion-lider-texto.ts";
import { tituloTarea } from "../../electron/titulo-tarea.ts";
import { corto, TITULO_MAX } from "../datos/pendientes.ts";
import { estaEnMarcha, inicioMision, pendientesDelChat, preguntasDeMision, yaHecho, type PedidoMin } from "../paneles/mision-logica.ts";
import { slugsPublicados } from "../datos/chat-abierto.ts";
import { esDelWorker, renglonesDelWorker, type RefDejado } from "./tablero-dejado.ts";
import { PERMISOS_AUSENCIA, type PermisoAusencia } from "../../electron/ausencia.ts";
import { idioma, t } from "../i18n/index.ts";

/** Volver después de esto abre la tarjeta sola. */
export const AUSENCIA_MS = 30 * 60_000;
/** Un worker que falló y nadie retomó se sigue mostrando este rato, aunque ya no corra nada. */
const FALLO_RECIENTE_S = 24 * 3600;

/** ¿La persona vuelve al chat después de un rato largo? `ultimo`: cuándo lo tocó por última vez (epoch ms); sin dato, no. */
export const esVuelta = (ultimo: number | null | undefined, ahora: number): boolean => typeof ultimo === "number" && ahora - ultimo >= AUSENCIA_MS;
/** Al volver, «Cómo va» se abre sola sólo en la computadora: en el celular la hoja tapa el chat al que se entró (pedido del 2026-12-23). */
export const abreSolaAlVolver = (angosto: boolean): boolean => !angosto;

// --- Textos llanos --------------------------------------------------------------------------------------------------------------

const EXT = "(?:tsx?|[cm]?[jt]s|jsx|css|s?html?|json[lc]?|md|py|rs|qml|sh|toml|ya?ml|png|jpe?g|svg|webp|gif|txt|log|env|lock|sql|service|conf|pdf|csv|wav|mp[34])";
const ARCHIVO = new RegExp(`(?<![\\w./~-])(?:~|\\.{1,2})?/?(?:[\\w@.-]+/)*[\\w@.-]*[\\w@-]\\.${EXT}(?::\\d+)?(?![\\w/-]|\\.\\w)`, "gi");
/** Nombres de cosas que terminan como un archivo y no lo son. */
const NO_ES_ARCHIVO = /^(?:node|next|vue|three|nuxt|express|d3)\.js$/i;
const RAMA = /(?<![\w./~-])(?:pa|origin|feature|feat|fix|worktree|nightloop)\/[\w.-]+(?:\/[\w.-]+)*/g;
const CARPETA = /(?<![\w./~-])(?:~|\.{1,2})?\/(?:[\w@.-]+\/)+[\w@.-]*|(?<![\w./~-])~\/[\w@.-]+/g;
const CORRIDA = /(?<![\w-])(?:[a-z][\w-]*:)?\d{8}-\d{6}-\d+(?![\w-])/g;
const NUMERO = /(?<![\w&])#\d+\b/g;
const COMMIT = /(?<![\w-])(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{7,40}(?![\w-])/g;

/**
 * Un texto de la bitácora, del tablero o de un encargo en palabras simples: sin números de corrida ni del tablero, sin commits y con los
 * archivos, carpetas y ramas nombrados por lo que son. Si no queda nada, `""`.
 */
export function textoLlano(crudo: string): string {
  // Marcas de un carácter que nadie escribe: así se juntan las que quedan seguidas y se tiran las que estaban solas entre paréntesis.
  let x = crudo.replace(/[`*]+/g, "").replace(/\s+/g, " ");
  x = x.replace(RAMA, "\u0002").replace(CORRIDA, "").replace(ARCHIVO, (m) => (NO_ES_ARCHIVO.test(m) ? m : "\u0001")).replace(CARPETA, "\u0003").replace(NUMERO, "").replace(COMMIT, "");
  // «en la rama X», «el archivo Y»: el sustantivo ya estaba dicho.
  x = x.replace(/\b(?:el|la|los|las|the)\s+(?:archivos?|ramas?|carpetas?|files?|branch(?:es)?|folders?)\s+(?=[\u0001-\u0003])/gi, "");
  x = x.replace(/\(([^()]*)\)/g, (m, d: string) => (/[\p{L}\p{N}]/u.test(d.replace(/\b(?:y|e|and|commits?|ramas?|branch|items?)\b/gi, "")) ? m : ""));
  for (const [c, uno, varios] of [["\u0001", "estadoChat.unArchivo", "estadoChat.variosArchivos"], ["\u0002", "estadoChat.unaRama", "estadoChat.variasRamas"], ["\u0003", "estadoChat.unaCarpeta", "estadoChat.variasCarpetas"]] as const) {
    x = x.replace(new RegExp(`${c}(?:(?:\\s*,\\s*|\\s+(?:y|e|and)\\s+|\\s+)${c})+`, "g"), t(varios)).replaceAll(c, t(uno));
  }
  x = x.replace(/\s+([,.;:)])/g, "$1").replace(/\(\s+/g, "(").replace(/([,;:])(?=[,;:.])/g, "").replace(/\s{2,}/g, " ").trim().replace(/^[\s,;:·–—-]+|[\s,;:·–—-]+$/g, "");
  return x.charAt(0).toUpperCase() + x.slice(1);
}

// --- Los workers ----------------------------------------------------------------------------------------------------------------

export type EstadoFila = "corre" | "quieto" | "cola" | "falta" | "fallo" | "frenado" | "medias" | "siguio" | "termino";
/** Por qué espera uno en cola: la clave del texto. */
export type MotivoCola = "lugar" | "proyecto" | "cupo" | "memoria" | "juego" | "turno";
export type FilaWorker = {
  id: string;
  /** El número como lo conoce `pa`, sin la máquina: a un toque para quien lo quiera. */
  numero: string;
  /** El nombre corto; `""` si todavía no se sabe qué hace. */
  nombre: string;
  estado: EstadoFila;
  motivo: MotivoCola | null;
  /** Lo cortó el límite de Claude: a qué hora sigue solo (epoch s). */
  sigue: number | null;
  /** Desde cuándo corre o espera, o cuándo terminó (epoch s); `null` si no se sabe. */
  desde: number | null;
};

/** El motivo que escribe `pa` (electron/cli/pa/puestos.ts) en una de seis razones simples; uno desconocido es «su turno». */
export function motivoCola(crudo: string | null | undefined): MotivoCola {
  const x = (crudo ?? "").trim().toLowerCase();
  if (x.startsWith("tope global")) return "lugar";
  if (x.startsWith("cupo")) return "cupo";
  if (x.startsWith("ram") || x.startsWith("sin ram")) return "memoria";
  if (x.startsWith("juego")) return "juego";
  if (/puestos? ocupados?|esperando el (?:puesto|tree)/.test(x)) return "proyecto";
  return "turno";
}

export function estadoFila(h: Hilo): EstadoFila {
  if (estaEnMarcha(h)) return h.en_cola ? "cola" : h.frenado_en ? "frenado" : h.estado === "colgado" ? "quieto" : "corre";
  if (h.estado === "murio") return h.frenado_en != null ? "frenado" : "fallo";
  if (h.estado === "falta-info") return h.falta_vencida ? "frenado" : "falta";
  // Frenó a medias: no es «terminó»; si siguió solo, lo que falta va en la corrida que lo sigue.
  if (h.a_medias && (h.estado === "entregado" || h.estado === "listo")) return h.continua ? "siguio" : "medias";
  return h.fallo ? "fallo" : "termino";
}

const fin = (h: Hilo): number | null => h.murio_en ?? h.frenado_en ?? (h.duracion_s !== null && h.inicio ? h.inicio + h.duracion_s : null);

const filaDe = (h: Hilo): FilaWorker => {
  const estado = estadoFila(h);
  const enMarcha = estaEnMarcha(h);
  return {
    id: h.id,
    numero: h.id.slice(h.id.indexOf(":") + 1),
    nombre: textoLlano(h.titulo || tituloTarea(h.tarea)),
    estado,
    motivo: estado === "cola" ? (typeof h.espera_cupo === "number" ? "cupo" : motivoCola(h.cola_motivo)) : null,
    sigue: estado === "cola" && typeof h.espera_cupo === "number" ? h.espera_cupo : null,
    desde: (enMarcha ? h.inicio : fin(h)) || null,
  };
};

/** Lo que salió mal va primero; después lo que corre, lo que espera y lo que ya terminó. */
const ORDEN: Record<EstadoFila, number> = { fallo: 0, falta: 1, medias: 2, corre: 3, quieto: 4, cola: 5, frenado: 6, siguio: 7, termino: 8 };

export type Tanda = { /** Los que el líder todavía espera: corriendo o en cola. */ esperando: number; fallaron: number; terminaron: number; filas: FilaWorker[] };

/**
 * Los workers que el líder espera y los que terminaron mientras tanto (desde que arrancó el más viejo de los que siguen). Sin ninguno en
 * marcha queda sólo lo que falló hace poco. Uno retomado por otra corrida no se repite: cuenta la nueva.
 */
export function tandaDeWorkers(corridas: readonly Hilo[], ahora: number): Tanda {
  const retomados = new Set(corridas.flatMap((h) => (h.sigue_de ? [h.sigue_de] : [])));
  const marcha = corridas.filter(estaEnMarcha);
  const desde = marcha.length ? Math.min(...marcha.map((h) => h.inicio || ahora)) : null;
  const resto = corridas.filter((h) => {
    if (estaEnMarcha(h) || retomados.has(h.id) || h.estado === "archivado" || h.estado === "descartado" || h.estado === "revertido") return false;
    const f = fin(h);
    if (f === null) return false;
    const mal = ["fallo", "falta", "medias"].includes(estadoFila(h));
    return desde !== null ? f >= desde : mal && ahora - f <= FALLO_RECIENTE_S;
  });
  const filas = [...marcha, ...resto].map(filaDe).sort((a, b) => ORDEN[a.estado] - ORDEN[b.estado] || (a.estado === "termino" ? (b.desde ?? 0) - (a.desde ?? 0) : (a.desde ?? 0) - (b.desde ?? 0)));
  return { esperando: marcha.length, fallaron: filas.filter((f) => f.estado === "fallo").length, terminaron: filas.filter((f) => f.estado === "termino").length, filas };
}

// --- Lo que le toca a la persona ------------------------------------------------------------------------------------------------

export type Tuyo = {
  clave: string;
  tipo: "pregunta" | "prueba" | "permiso" | "plan" | "abierto";
  /** `""`: no hay nada que decir más que su tipo. */
  texto: string;
  /** El item del tablero que se abre al tocarlo; `null`, se contesta en el chat. */
  item: ItemId | null;
  creado: number;
};

const tituloItem = (i: Item) => textoLlano(i.tituloSimple.trim() || corto(i.titulo, TITULO_MAX)).replace(/^(?:probar|test)\s*:\s*/i, "");

/**
 * Lo que espera a la persona de este chat: los pedidos abiertos del líder (preguntas, permisos, planes) y, del tablero, sus preguntas (la
 * misma cuenta que «Misión», `preguntasDeMision`) y las pruebas que dejaron el líder (`refs`), sus workers o un pendiente de su bitácora.
 */
export function loTuyo(o: { pide: readonly PedidoMin[]; sinDetalle?: boolean; tablero: Tablero | null; refs: readonly RefDejado[]; corridas: readonly Hilo[]; sesion: SesionLider; maquina?: string; slugs?: Record<string, string>; ahora?: number }): Tuyo[] {
  const chat: Tuyo[] = pendientesDelChat(o.pide).map((p) => ({ clave: p.clave, tipo: p.tipo, texto: p.tipo === "pregunta" ? textoLlano(p.texto ?? "") : "", item: null, creado: 0 }));
  if (o.sinDetalle && !chat.length) chat.push({ clave: "abierto", tipo: "abierto", texto: "", item: null, creado: 0 });
  if (!o.tablero) return chat;
  const conMaquina = (n: number) => (o.maquina ? `${o.maquina}:${n}` : String(n));
  const ids = new Set<string>();
  const workers = new Set(o.corridas.map((h) => h.id.slice(h.id.indexOf(":") + 1)));
  for (const p of o.sesion.pendientes) if (!p.hecho && p.tablero !== null) ids.add(conMaquina(p.tablero));
  for (const r of o.refs) r.por === "llamada" ? ids.add(conMaquina(r.id)) : workers.add(r.worker);
  const { suyas } = preguntasDeMision(o.tablero, { ...o, slugs: o.slugs ?? slugsPublicados(), desde: inicioMision(o.sesion, o.ahora ?? Math.floor(Date.now() / 1000)) });
  const tablero: Tuyo[] = suyas.map((i) => ({ clave: `t${i.id}`, tipo: "pregunta", texto: tituloItem(i), item: i.id, creado: Date.parse(i.creado) || 0 }));
  for (const i of o.tablero.columnas["espera-dueno"]) {
    if (i.respuesta || (i.maquina ?? "") !== (o.maquina ?? "") || (i.tipo === "pregunta" && !i.renglones.length)) continue;
    const creado = Date.parse(i.creado) || 0;
    const entero = ids.has(String(i.id)) || [...workers].some((w) => esDelWorker(i.clave, w));
    if (i.renglones.length) {
      // Las pruebas de un proyecto van juntas en un item: sólo cuentan los renglones de este chat que faltan probar.
      const n = i.renglones.length;
      for (let k = 0; k < n; k++) {
        const r = i.renglones[k]!;
        const suyo = entero || [...workers].some((w) => renglonesDelWorker(i, w).some((x) => x.n === k + 1));
        if (suyo && !r.hecho) tablero.push({ clave: `t${i.id}r${k + 1}`, tipo: "prueba", texto: textoLlano(r.texto), item: i.id, creado });
      }
    } else if (entero) tablero.push({ clave: `t${i.id}`, tipo: i.tipo, texto: tituloItem(i), item: i.id, creado });
  }
  // Primero lo que frena (preguntas), después lo que se prueba cuando se puede; en cada grupo, lo más nuevo arriba.
  return [...chat, ...tablero.sort((a, b) => Number(a.tipo === "prueba") - Number(b.tipo === "prueba") || b.creado - a.creado)];
}

// --- Lo hecho -------------------------------------------------------------------------------------------------------------------

export type FilaHecha = { clave: string; texto: string; cuando: number | null; numero: string | null };

const norm = (x: string) => x.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/**
 * Lo hecho en este chat, lo más nuevo arriba: lo integrado y lo que anotó el líder. Desde que empezó el encargo actual o desde que la
 * persona se fue (`ausente`, epoch s), lo que sea más viejo. Dos renglones que dicen lo mismo cuentan una vez.
 */
export function loHecho(sesion: SesionLider, corridas: readonly Hilo[], ahora: number, ausente: number | null = null): FilaHecha[] {
  const desde = Math.min(inicioMision(sesion, ahora), ausente ?? Infinity);
  const vistos = new Set<string>();
  const res: FilaHecha[] = [];
  for (const x of yaHecho(sesion, corridas)) {
    if (x.cuando === null || x.cuando < desde) continue;
    const texto = textoLlano(x.tipo === "integrado" ? (x.h ? x.h.titulo || tituloTarea(x.h.tarea) || x.titulo : x.titulo.length <= TITULO_MAX ? x.titulo : tituloTarea(x.titulo)) : x.titulo);
    const k = norm(texto);
    if (!k || vistos.has(k)) continue;
    vistos.add(k);
    res.push({ clave: x.clave, texto, cuando: x.cuando, numero: x.tipo === "integrado" ? x.clave.slice(x.clave.indexOf(":") + 1) : null });
  }
  return res;
}

// --- «Me voy a dormir» ----------------------------------------------------------------------------------------------------------

const hora = (d: Date) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;

/** «hoy a las 23:00», «mañana a las 08:00», «el jueves 24 a las 08:00». */
export function cuandoVuelve(hasta: number, ahora: number): string {
  const d = new Date(hasta * 1000);
  const dias = Math.round((new Date(d).setHours(12, 0, 0, 0) - new Date(ahora * 1000).setHours(12, 0, 0, 0)) / 86_400_000);
  if (dias <= 0) return t("dormir.hoy", { hora: hora(d) });
  if (dias === 1) return t("dormir.manana", { hora: hora(d) });
  return t("dormir.otroDia", { dia: d.toLocaleDateString(idioma(), { weekday: "long", day: "numeric" }), hora: hora(d) });
}

/** Lo que se le manda al líder: hasta cuándo, qué puede y qué no, y que lo que necesite a la persona no frene el resto. */
export function mensajeDormir(hasta: number, puede: readonly PermisoAusencia[], ahora: number): string {
  const lista = (ps: readonly PermisoAusencia[]) => ps.map((p) => `- ${t(`dormir.p.${p}`)}`).join("\n");
  const si = PERMISOS_AUSENCIA.filter((p) => puede.includes(p));
  const no = PERMISOS_AUSENCIA.filter((p) => !puede.includes(p));
  return [t("dormir.msj", { cuando: cuandoVuelve(hasta, ahora) }), si.length ? `${t("dormir.msjSi")}\n${lista(si)}` : "", no.length ? `${t("dormir.msjNo")}\n${lista(no)}` : "", t("dormir.msjFin")].filter(Boolean).join("\n\n");
}

/** Los workers que fallaron o quedaron sin poder seguir desde que se fue, y nadie retomó. */
export function fallaronDesde(corridas: readonly Hilo[], desde: number): FilaWorker[] {
  const retomados = new Set(corridas.flatMap((h) => (h.sigue_de ? [h.sigue_de] : [])));
  return corridas
    .filter((h) => !estaEnMarcha(h) && !retomados.has(h.id) && h.estado !== "archivado" && h.estado !== "descartado" && h.estado !== "revertido")
    .map(filaDe)
    .filter((f) => (f.estado === "fallo" || f.estado === "falta") && f.desde !== null && f.desde >= desde);
}

export type LineaNoche = { clave: string; tipo: "hecho" | "fallo" | "tuyo"; texto: string; /** Cuántos más hay de ese tipo que no entraron (va en su última línea). */ mas: number; hilo?: string; item?: ItemId | null };

/**
 * El resumen de la vuelta: a lo sumo `tope` líneas, primero lo hecho, después lo que falló y lo que le toca. Cada cosa que haya tiene al menos una
 * línea; las que sobran van primero a lo que espera a la persona, después a lo que falló.
 */
export function resumirNoche(o: { hecho: readonly FilaHecha[]; fallaron: readonly FilaWorker[]; tuyo: readonly Tuyo[] }, tope = 5): LineaNoche[] {
  const grupos: Record<LineaNoche["tipo"], Omit<LineaNoche, "mas">[]> = {
    hecho: o.hecho.map((x) => ({ clave: `h${x.clave}`, tipo: "hecho", texto: x.texto })),
    fallo: o.fallaron.map((x) => ({ clave: `f${x.id}`, tipo: "fallo", texto: x.nombre || t("estadoChat.sinNombre"), hilo: x.id })),
    tuyo: o.tuyo.map((x) => ({ clave: `t${x.clave}`, tipo: "tuyo", texto: x.texto || t(`estadoChat.pide.${x.tipo}`), item: x.item })),
  };
  const cupo = { hecho: 0, fallo: 0, tuyo: 0 };
  let libre = tope;
  const orden = ["tuyo", "fallo", "hecho"] as const;
  for (let algo = true; libre > 0 && algo; ) {
    algo = false;
    for (const g of orden) if (libre > 0 && cupo[g] < grupos[g].length) (cupo[g]++, libre--, (algo = true));
  }
  return (["hecho", "fallo", "tuyo"] as const).flatMap((g) => grupos[g].slice(0, cupo[g]).map((x, i) => ({ ...x, mas: i === cupo[g] - 1 ? grupos[g].length - cupo[g] : 0 })));
}

// --- Todo junto -----------------------------------------------------------------------------------------------------------------

export type EstadoChat = { hecho: FilaHecha[]; /** Cuántas de `hecho` pasaron desde que la persona se fue. */ nuevas: number; tanda: Tanda; tuyo: Tuyo[]; /** Pendientes anotados que siguen abiertos y no esperan a la persona. */ quedan: number };

export function armarEstado(o: { sesion: SesionLider; corridas: readonly Hilo[]; tablero: Tablero | null; refs: readonly RefDejado[]; pide: readonly PedidoMin[]; sinDetalle?: boolean; maquina?: string; ahora: number; ausente: number | null }): EstadoChat {
  const hecho = loHecho(o.sesion, o.corridas, o.ahora, o.ausente);
  const tuyo = loTuyo(o);
  const esperan = new Set(tuyo.flatMap((x) => (x.item === null ? [] : [String(x.item).replace(/^.*:/, "")])));
  return {
    hecho,
    nuevas: o.ausente === null ? 0 : hecho.filter((x) => x.cuando !== null && x.cuando >= o.ausente!).length,
    tanda: tandaDeWorkers(o.corridas, o.ahora),
    tuyo,
    quedan: o.sesion.pendientes.filter((p) => !p.hecho && !(p.tablero !== null && esperan.has(String(p.tablero)))).length,
  };
}

/** ¿Hay algo que valga abrir la tarjeta sola? Sin nada hecho, corriendo ni esperando, la vuelta no muestra nada. */
export const hayAlgo = (e: EstadoChat): boolean => e.hecho.length > 0 || e.tanda.filas.length > 0 || e.tuyo.length > 0;

/** Los primeros `tope`; si sobra uno solo entra igual (un «1 más» ocupa lo mismo que el renglón que esconde). */
export function recortar<T>(lista: readonly T[], tope: number, todo: boolean): { visibles: readonly T[]; resto: number } {
  if (todo || lista.length <= tope + 1) return { visibles: lista, resto: 0 };
  return { visibles: lista.slice(0, tope), resto: lista.length - tope };
}
