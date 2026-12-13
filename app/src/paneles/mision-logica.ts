// El armado del panel «Misión» (PanelMision.tsx): la barra de pasos, lo que está en marcha y lo ya hecho, a partir de la bitácora de la sesión
// (`pa --sesion`), las corridas del líder y las preguntas del tablero. Puro, con extensión en los imports: lo prueba tests/mision.test.ts.
// Acá no hay ninguna acción para integrar ni aprobar: integran y publican los agentes; la persona contesta preguntas y, a lo sumo, deshace.
import type { Hilo, Uso } from "../datos/contrato.ts";
import type { SesionLider } from "../../electron/sesion-lider-texto.ts";

/** Cuántas cosas de «Ya hecho» se muestran. */
export const TOPE_HECHO = 4;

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

export type Mision = { objetivo: string; pasos: Pasos; marcha: Marcha[]; hecho: Hecho[]; hechoTotal: number };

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

export function armarMision(o: { sesion: SesionLider; nombreLider: string; hilos: readonly Hilo[]; todos?: readonly Hilo[]; preguntas: number }): Mision {
  const marcha = o.hilos.filter(estaEnMarcha).sort((a, b) => Number(a.en_cola) - Number(b.en_cola) || a.inicio - b.inicio);
  const hecho = yaHecho(o.sesion, o.hilos, o.todos);
  return {
    objetivo: o.sesion.objetivo || o.nombreLider,
    pasos: armarPasos(o.sesion, hecho.filter((x) => x.tipo === "integrado").length, marcha.length, o.preguntas),
    marcha: marcha.map((h) => ({ h, estado: estadoMarcha(h) })),
    hecho: hecho.slice(0, TOPE_HECHO),
    hechoTotal: hecho.length,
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
