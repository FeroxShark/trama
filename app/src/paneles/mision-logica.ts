// El armado del panel «Misión» (PanelMision.tsx): la barra de pasos, lo que está en marcha y lo ya hecho, a partir de la bitácora de la sesión
// (`pa --sesion`), las corridas del líder y las preguntas del tablero. Puro, con extensión en los imports: lo prueba tests/mision.test.ts.
// Acá no hay ninguna acción para integrar ni aprobar: integran y publican los agentes; la persona contesta preguntas y, a lo sumo, deshace.
import type { Hilo } from "../datos/contrato.ts";
import type { SesionLider } from "../../electron/sesion-lider-texto.ts";

/** Cuántas cosas de «Ya hecho» se muestran. */
export const TOPE_HECHO = 4;

export type Segmento = "hecho" | "marcha" | "espera" | "falta";
export type Pasos = { hechas: number; enMarcha: number; esperan: number; faltan: number; total: number; segmentos: Segmento[] };

export type Marcha = { h: Hilo; estado: "trabajando" | "colgado" | "cola" | "frenado" };

export type Accion = "ver" | "deshacer";
export type Hecho =
  | { clave: string; tipo: "integrado"; titulo: string; cuando: number | null; h: Hilo | null; acciones: Accion[] }
  | { clave: string; tipo: "publicado" | "hecho"; titulo: string; cuando: number | null; h: null; acciones: Accion[] };

export type Mision = { objetivo: string; pasos: Pasos; marcha: Marcha[]; hecho: Hecho[]; hechoTotal: number };

/** Lo que corre o espera su turno: lo demás ya terminó. Un worker en cola tiene `en_cola`. */
export function estaEnMarcha(h: Hilo): boolean {
  return h.estado === "trabajando" || h.estado === "colgado" || (h.en_cola && !h.sin_arrancar);
}

const estadoMarcha = (h: Hilo): Marcha["estado"] => (h.en_cola ? "cola" : h.frenado_en ? "frenado" : h.estado === "colgado" ? "colgado" : "trabajando");

const PUBLICADA = /\bpublicad[ao]\b|\bversi[oó]n \d+\.\d+\.\d+/i;

/** Cuándo terminó una corrida, si se sabe (epoch s). */
const finDe = (h: Hilo): number | null => (h.duracion_s !== null && h.inicio ? h.inicio + h.duracion_s : null);

export function yaHecho(sesion: SesionLider, hilos: readonly Hilo[]): Hecho[] {
  const porId = new Map(hilos.map((h) => [h.id, h]));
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
  for (const h of hilos) if (h.estado === "integrado" && !integrados.has(h.id)) poner(h.id, h.tarea, finDe(h));
  const anotado: Hecho[] = sesion.hecho.map((x, n) => ({ clave: `h${n}`, tipo: PUBLICADA.test(x.texto) ? "publicado" : "hecho", titulo: x.texto, cuando: x.cuando, h: null, acciones: [] }));
  return [...integrados.values(), ...anotado].sort((a, b) => (b.cuando ?? 0) - (a.cuando ?? 0));
}

/**
 * La barra de pasos. Hechas: los pendientes cerrados o lo integrado, lo que sea más (la bitácora recorta los cerrados, y contar los dos
 * sumaría dos veces lo mismo). Faltan: los pendientes abiertos, y nunca menos que lo que está en marcha más lo que espera a la persona.
 */
export function armarPasos(sesion: SesionLider, integradas: number, enMarcha: number, esperan: number): Pasos {
  const hechas = Math.max(sesion.pendientes.filter((p) => p.hecho).length, integradas);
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

export function armarMision(o: { sesion: SesionLider; nombreLider: string; hilos: readonly Hilo[]; preguntas: number }): Mision {
  const marcha = o.hilos.filter(estaEnMarcha).sort((a, b) => Number(a.en_cola) - Number(b.en_cola) || a.inicio - b.inicio);
  const hecho = yaHecho(o.sesion, o.hilos);
  return {
    objetivo: o.sesion.objetivo || o.nombreLider,
    pasos: armarPasos(o.sesion, hecho.filter((x) => x.tipo === "integrado").length, marcha.length, o.preguntas),
    marcha: marcha.map((h) => ({ h, estado: estadoMarcha(h) })),
    hecho: hecho.slice(0, TOPE_HECHO),
    hechoTotal: hecho.length,
  };
}
