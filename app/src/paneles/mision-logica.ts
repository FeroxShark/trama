// El armado del panel «Misión» (PanelMision.tsx): la barra de pasos, lo que está en marcha y lo ya hecho, a partir de la bitácora de la sesión
// (`pa --sesion`), las corridas del líder y las preguntas del tablero. Puro, con extensión en los imports: lo prueba tests/mision.test.ts.
// Acá no hay ninguna acción para integrar ni aprobar: integran y publican los agentes; la persona contesta preguntas y, a lo sumo, deshace.
import type { Hilo, Uso } from "../datos/contrato.ts";
import type { Item, Tablero } from "../datos/tablero.ts";
import type { SesionLider } from "../../electron/sesion-lider-texto.ts";
import { esDeCarpeta } from "./panel-tablero-logica.ts";

const CLAVE_CONTEXTO = "trama.mision.contextoAbierto";

export function leerContextoAbierto(almacen?: Pick<Storage, "getItem">): boolean {
  try {
    return (almacen ?? localStorage).getItem(CLAVE_CONTEXTO) !== "0";
  } catch {
    return true;
  }
}

export function guardarContextoAbierto(abierto: boolean, almacen?: Pick<Storage, "setItem">): void {
  try {
    (almacen ?? localStorage).setItem(CLAVE_CONTEXTO, abierto ? "1" : "0");
  } catch {
    // Sin almacenamiento, el estado sigue en la ventana hasta que se cierre.
  }
}

/** Cuántas cosas de «Ya hecho» quedan a la vista: el resto, plegado. */
export const TOPE_HECHO = 3;
/** Sin objetivo anotado (o sin su hora), la misión son las últimas horas. */
export const MISION_SIN_OBJETIVO_S = 12 * 3600;
/** Desde acá un objetivo con actividad posterior se muestra como viejo. */
export const OBJETIVO_VIEJO_S = 6 * 3600;
/** Con más pasos que estos, la barra es continua. */
export const TOPE_PUNTOS = 12;

/** Entre armar «Deshacer» y confirmarlo tiene que pasar esto, para que un doble clic no haga el revert de una. */
export const ESPERA_CONFIRMAR_MS = 500;
/** Qué hace un clic en «Deshacer». `detalle` es el `detail` del clic (2 o más: parte de un doble clic; 0: teclado). */
export function toqueDeshacer(armadoEn: number | null, ahora: number, detalle: number): "nada" | "armar" | "confirmar" {
  if (detalle > 1) return "nada";
  if (armadoEn === null) return "armar";
  return ahora - armadoEn >= ESPERA_CONFIRMAR_MS ? "confirmar" : "nada";
}

export type Segmento = "hecho" | "marcha" | "espera" | "falta";
export type Pasos = { hechas: number; enMarcha: number; esperan: number; faltan: number; total: number; segmentos: Segmento[] };

export type Marcha = { h: Hilo; estado: "trabajando" | "colgado" | "cola" | "frenado" };

export type Accion = "ver" | "deshacer";
export type Hecho =
  | { clave: string; tipo: "integrado"; titulo: string; cuando: number | null; h: Hilo | null; acciones: Accion[] }
  | { clave: string; tipo: "publicado" | "hecho"; titulo: string; cuando: number | null; h: null; acciones: Accion[] };

export type Mision = {
  objetivo: string;
  /** Cuándo se anotó un objetivo que quedó viejo (epoch s); `null` si está al día. */
  viejoDesde: number | null;
  pasos: Pasos;
  marcha: Marcha[];
  /** Todo lo hecho en la misión; a la vista van los primeros `TOPE_HECHO`. */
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

/**
 * La barra de pasos. Hechas: los pendientes cerrados o lo integrado, lo que sea más (la bitácora recorta los cerrados, y contar los dos
 * sumaría dos veces lo mismo). Faltan: los pendientes abiertos, y nunca menos que lo que está en marcha más lo que espera a la persona.
 */
export function armarPasos(sesion: SesionLider, integradas: number, enMarcha: number, esperan: number, desde: number): Pasos {
  // `cerrado` undefined: un líder remoto viejo (0.3.63) no lo manda; se cuenta como antes, sin la hora.
  const hechas = Math.max(sesion.pendientes.filter((p) => p.hecho && (p.cerrado === undefined || (p.cerrado !== null && p.cerrado >= desde))).length, integradas);
  const faltan = Math.max(sesion.pendientes.filter((p) => !p.hecho).length, enMarcha + esperan);
  const de = (s: Segmento, n: number): Segmento[] => Array.from({ length: n }, () => s);
  return {
    hechas,
    enMarcha,
    esperan,
    faltan,
    total: hechas + faltan,
    segmentos: [...de("hecho", hechas), ...de("marcha", enMarcha), ...de("espera", esperan), ...de("falta", faltan - enMarcha - esperan)],
  };
}

export function armarMision(o: {
  sesion: SesionLider;
  nombreLider: string;
  hilos: readonly Hilo[];
  todos?: readonly Hilo[];
  preguntas: number;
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
    pasos: armarPasos(o.sesion, hecho.filter((x) => x.tipo === "integrado").length, marcha.length, o.preguntas, desde),
    marcha: marcha.map((h) => ({ h, estado: estadoMarcha(h) })),
    hecho,
  };
}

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
