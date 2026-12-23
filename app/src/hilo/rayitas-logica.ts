// Las rayitas del chat: qué mensajes de la persona hay, dónde va cada una y cuál es la actual. Puro: lo prueba `tests/rayitas.test.ts`.
import type { Mensaje } from "../datos/contrato";
import { separarAdjuntos } from "../../electron/adjunto.ts";
import { loMandoLaApp } from "../../electron/marcas-chat.ts";
import { pideRespuesta } from "../../electron/sin-contestar.ts";
import { sistemaDe } from "./sistema-logica.ts";
import type { Item } from "./turnos.ts";

export type Rayita = {
  /** Su lugar en la conversación entera (`Mensaje.i`). */
  i: number;
  /** La clave de su marca en el chat (`Marca`). */
  key: string;
  texto: string;
  ts: number | null;
  fotos: number;
  /** Quedó una pregunta sin responder. */
  pregunta: boolean;
};

/** Lo que muestra el globo, en un renglón corrido. */
const TOPE_TEXTO = 160;
const enLinea = (s: string) => {
  const t = s.slice(0, TOPE_TEXTO * 3).replace(/\s+/g, " ").trim();
  return t.length > TOPE_TEXTO ? `${t.slice(0, TOPE_TEXTO).replace(/\s\S*$/, "")}…` : t;
};
const epoch = (ts: string | null) => {
  const t = ts ? Date.parse(ts) / 1000 : NaN;
  return Number.isFinite(t) ? t : null;
};

/** Las de lo que la vista tiene cargado. `abiertas`: las claves de los turnos con una pregunta sin responder. */
export function deItems(items: readonly Item[], abiertas: ReadonlySet<string>): Rayita[] {
  const r: Rayita[] = [];
  for (const x of items) {
    if (x.tipo === "yo") {
      if (loMandoLaApp(x.texto)) continue;
      r.push({ i: Number(x.key.slice(1)), key: x.key, texto: enLinea(separarAdjuntos(x.texto).texto), ts: x.ts, fotos: x.imagenes?.length ?? 0, pregunta: false });
    } else if (r.length && abiertas.has(x.key)) r[r.length - 1]!.pregunta = true;
  }
  return r;
}

/** Las de lo que falta cargar, del índice del main (o de páginas enteras, donde no lo hay). */
export function deMensajes(ms: readonly (Mensaje & { fotos?: number; pregunta?: boolean })[]): Rayita[] {
  return ms.flatMap((m) => {
    const fotos = m.fotos ?? m.imagenes?.length ?? 0;
    if (m.rol !== "user" || (!m.texto.trim() && !fotos) || sistemaDe(m) || loMandoLaApp(m.texto)) return [];
    return [{ i: m.i, key: `m${m.i}`, texto: enLinea(separarAdjuntos(m.texto).texto), ts: epoch(m.ts), fotos, pregunta: !!m.pregunta }];
  });
}

/** Lo de antes de lo cargado y lo cargado, sin repetir. */
export function unir(antes: readonly Rayita[], cargadas: readonly Rayita[], desde: number): Rayita[] {
  return [...antes.filter((x) => x.i < desde), ...cargadas];
}

/** Las mismas rayitas: así un cambio que no las toca no vuelve a dibujar nada. */
export const iguales = (a: readonly Rayita[], b: readonly Rayita[]) =>
  a.length === b.length && a.every((x, k) => x.key === b[k]!.key && x.texto === b[k]!.texto && x.ts === b[k]!.ts && x.fotos === b[k]!.fotos && x.pregunta === b[k]!.pregunta);

// --- Dónde va cada una (px desde el borde de arriba del chat) --------------------------------------------------------------------

/** De una rayita a la siguiente cuando sobra lugar. */
export const PASO = 13;
/** El hueco entre un día y el otro. */
const CORTE = 10;
/** Lo que ocupan las flechas y el contador, abajo. */
const PIE = 78;
const AIRE = 48;
/** Con menos que esto de una a otra serían una mancha: se dibuja una cada tantas (tocar sigue llegando a todas). */
export const PASO_MIN = 3;

const dia = (ts: number | null) => (ts === null ? null : new Date(ts * 1000).toDateString());

export function distribuir(rs: readonly Pick<Rayita, "ts">[], alto: number): { ys: number[]; paso: number } {
  const n = rs.length;
  if (!n) return { ys: [], paso: PASO };
  const dias = rs.map((r) => dia(r.ts));
  const corta = dias.map((d, k) => k > 0 && d !== null && dias[k - 1] !== null && d !== dias[k - 1]);
  const lugar = Math.max(n * 0.1, alto - AIRE - PIE);
  // Muchos días en poco lugar: el hueco se achica antes que las rayitas.
  const cuantos = corta.filter(Boolean).length;
  const corte = cuantos ? Math.min(CORTE, (lugar * 0.25) / cuantos) : 0;
  const paso = Math.min(PASO, (lugar - cuantos * corte) / n);
  let y = Math.max(16, (alto - PIE - (paso * n + cuantos * corte)) / 2);
  const ys = corta.map((c) => {
    if (c) y += corte;
    const medio = y + paso / 2;
    y += paso;
    return medio;
  });
  return { ys, paso };
}

/** Cuáles se dibujan: todas o, si no entran, una cada `PASO_MIN`. */
export function dibujadas(ys: readonly number[], paso: number): number[] {
  if (paso >= PASO_MIN) return ys.map((_, k) => k);
  const r: number[] = [];
  let ultima = -Infinity;
  ys.forEach((y, k) => {
    if (y - ultima < PASO_MIN) return;
    r.push(k);
    ultima = y;
  });
  return r;
}

/** Una marca al lado de una rayita. `junto`: se corre para no pisar el cuadradito de al lado. */
export type MarcaRayita = { k: number; que: "pregunta" | "fotos"; junto: boolean };

/** Las marcas que entran sin pisarse; si chocan, queda la más nueva. La pregunta gana: es lo que espera a la persona. */
export function marcasQueEntran(rs: readonly Pick<Rayita, "fotos" | "pregunta">[], ys: readonly number[]): MarcaRayita[] {
  const elegir = (tiene: (k: number) => boolean, hueco: number) => {
    const r: number[] = [];
    let ultima = Infinity;
    for (let k = rs.length - 1; k >= 0; k--) {
      if (!tiene(k) || ultima - ys[k]! < hueco) continue;
      r.push(k);
      ultima = ys[k]!;
    }
    return r.reverse();
  };
  const preguntas = elegir((k) => rs[k]!.pregunta, 12);
  const fotos = elegir((k) => rs[k]!.fotos > 0 && !rs[k]!.pregunta, 8);
  return [
    ...preguntas.map((k) => ({ k, que: "pregunta" as const, junto: fotos.some((f) => Math.abs(ys[f]! - ys[k]!) < 10) })),
    ...fotos.map((k) => ({ k, que: "fotos" as const, junto: false })),
  ].sort((a, b) => a.k - b.k);
}

/** La más cercana a la altura `y`; -1 si cae lejos de las puntas. */
export function cercana(ys: readonly number[], y: number, margen = 14): number {
  if (!ys.length || y < ys[0]! - margen || y > ys.at(-1)! + margen) return -1;
  let a = 0;
  let b = ys.length - 1;
  while (b - a > 1) {
    const m = (a + b) >> 1;
    if (ys[m]! <= y) a = m;
    else b = m;
  }
  return Math.abs(ys[a]! - y) <= Math.abs(ys[b]! - y) ? a : b;
}

/** Cuánto se estira la que está a `d` lugares de la del mouse (1: ella misma), como una onda. */
export const onda = (d: number) => Math.exp(-((d / 2.4) ** 2));
/** Más allá de esto la onda no se nota. */
export const ALCANCE = 6;

/** El último mensaje que empieza por encima de `limite` (`arriba(k)`: dónde empieza el `k`, creciente). -1: ninguno. */
export function ultimaArriba(n: number, arriba: (k: number) => number, limite: number): number {
  let a = -1;
  let b = n;
  while (b - a > 1) {
    const m = (a + b) >> 1;
    if (arriba(m) <= limite) a = m;
    else b = m;
  }
  return a;
}

/**
 * Las claves de los turnos que dejaron una pregunta sin responder: las que siguen abiertas en el chat (`lugares`: la clave del turno o
 * `llamada:<id>`) y, con el líder quieto, lo último que dijo si pide una respuesta. Lo que ya tuvo un mensaje detrás no se puede saber.
 */
export function conPregunta(items: readonly Item[], lugares: ReadonlySet<string>, ocupado: boolean): Set<string> {
  const r = new Set<string>();
  const llamadas = [...lugares].some((x) => x.startsWith("llamada:"));
  for (const x of items) {
    if (lugares.has(x.key)) r.add(x.key);
    if (llamadas && x.tipo === "turno" && (x.orden ?? x.pasos).some((p) => p.usos.some((u) => lugares.has(`llamada:${u.det?.id}`)))) r.add(x.key);
  }
  const ultimo = items.findLast((x) => x.tipo !== "sistema");
  if (!ocupado && ultimo?.tipo === "turno" && ultimo.texto && pideRespuesta(ultimo.texto)) r.add(ultimo.key);
  return r;
}
