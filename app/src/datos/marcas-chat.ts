// De dónde salen los mensajes de la persona y las decisiones que el chat todavía no cargó (las rayitas, src/hilo/Rayitas.tsx) y cómo se trae uno lejano.
import type { Mensaje, RespuestaHilo } from "./contrato";
import { fuente } from "./fuente";
import type { Tablero } from "./tablero";
import { deMarcasChat, deMensajes, type Rayita } from "../hilo/rayitas-logica";

/** Lo que se pide de más arriba del mensaje buscado: queda contexto y el chat no pide otra página al llegar. */
const DE_MAS = 20;
const TOPE = 500;
/** Cuántas páginas viajan a la vez: con una red lenta, lo que se paga es la vuelta de cada una. */
const JUNTAS = 4;
/** Las fotos de un tramo se piden después del texto, de a esto (mensajes) y empezando por donde se está mirando. */
const FOTOS = 100;

/** Desde dónde cuenta una vista que sólo leyó la cola del chat (`anclaAnterior`, hilo/paginas-lider.ts). */
export type AnclaCola = { parcial: true; antesUuid?: string; antesOffset?: number; parcialTotal: number };
/** `desfase`: lo que hay que sumarle a un número de la vista para llegar al del chat entero (0 si ya cuenta desde el principio). */
export type MarcasAntes = { rayitas: Rayita[]; desfase: number };

/** Las rayitas (mensajes y decisiones) de antes de `antes`, con los números del chat entero. `null`: no se pudo saber (una máquina con una Trama vieja): quedan las de lo cargado. */
export async function rayitasAntes(sid: string, antes: number, tablero?: Tablero | null, abiertas?: ReadonlySet<string>, cola?: AnclaCola | null): Promise<MarcasAntes | null> {
  try {
    const crudo = await fuente.liderMarcas(sid, antes, cola ?? undefined);
    if (crudo) {
      const d = (crudo as { desplazamiento?: unknown }).desplazamiento;
      // Una Trama vieja no sabe contar desde la cola: sin eso no hay cómo ubicarlas.
      if (cola && typeof d !== "number") return null;
      return { rayitas: deMarcasChat(crudo, tablero), desfase: cola ? (d as number) : 0 };
    }
    const x = await traerTramo(sid, antes, 0, cola);
    if (!x) return null;
    return { rayitas: deMensajes(x.mensajes, { tablero, abierta: abiertas ? (id) => abiertas.has(id) : undefined }), desfase: x.desplazamiento };
  } catch {
    return null;
  }
}

export type Tramo = { mensajes: Mensaje[]; desde: number; hasta: number; total: number; desplazamiento: number; imagenesPendientes: boolean };

/**
 * Los mensajes desde un poco antes del `i` hasta `antes` (sin incluirlo), juntos: el chat los suma de una sola vez. Con `cola`, `antes` e `i`
 * van contados como la vista, y lo que vuelve ya tiene los números del chat entero (`desplazamiento`). Sin las fotos: van aparte (`fotosDeTramo`).
 */
export async function traerTramo(sid: string, antes: number, i: number, cola?: AnclaCola | null, vigente = () => true): Promise<Tramo | null> {
  const pedir = async (hasta: number, meta: number, ancla?: AnclaCola | null) =>
    (await fuente.liderConversacion(sid, hasta, { n: Math.max(1, Math.min(TOPE, hasta - meta)), sinImagenes: true, ...ancla })) as RespuestaHilo;
  let desplazamiento = 0;
  let total = 0;
  let pendientes = false;
  const anotar = (r: RespuestaHilo) => {
    total = Math.max(total, r.total);
    pendientes ||= !!r.imagenesPendientes;
  };
  const partes: { desde: number; mensajes: Mensaje[] }[] = [];
  let hasta = antes;
  let meta = i - DE_MAS;
  if (cola) {
    const r = await pedir(antes, meta, cola);
    if (!vigente()) return null;
    desplazamiento = typeof r.desplazamiento === "number" ? r.desplazamiento : 0;
    if (!(r.desde < antes + desplazamiento)) return null;
    anotar(r);
    partes.push(r);
    hasta = r.desde;
    meta += desplazamiento;
  }
  meta = Math.max(0, meta);
  const cortes: [number, number][] = [];
  for (let b = hasta; b > meta; b -= TOPE) cortes.push([Math.max(meta, b - TOPE), b]);
  let roto = false;
  const uno = async () => {
    for (let c = cortes.shift(); c && !roto; c = cortes.shift()) {
      let [a, b] = c;
      // Una Trama vieja no conoce `n` y contesta de a 50: se sigue pidiendo hasta llegar.
      while (b > a && !roto) {
        const r = await pedir(b, a);
        if (!vigente() || !(r.desde < b)) return void (roto = true);
        anotar(r);
        partes.push(r);
        b = r.desde;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(JUNTAS, cortes.length) }, uno));
  if (roto || !partes.length) return null;
  // Lo que se pisa entre dos páginas (una que volvió con más de lo pedido) va una sola vez.
  const porI = new Map<number, Mensaje>();
  for (const p of partes) for (const m of p.mensajes) porI.set(m.i, m);
  return {
    mensajes: [...porI.values()].sort((a, b) => a.i - b.i),
    desde: Math.min(...partes.map((p) => p.desde)),
    hasta: antes + desplazamiento,
    total,
    desplazamiento,
    imagenesPendientes: pendientes,
  };
}

/** Las fotos de `[desde, hasta)`, de a poco y empezando por las de alrededor de `centro`, que es lo que se está mirando. */
export async function fotosDeTramo(sid: string, desde: number, hasta: number, centro: number, vigente: () => boolean, llegaron: (r: Awaited<ReturnType<typeof fuente.liderImagenes>>) => void) {
  const partes: [number, number][] = [];
  for (let b = hasta; b > desde; b -= FOTOS) partes.push([Math.max(desde, b - FOTOS), b]);
  const lejos = ([a, b]: [number, number]) => Math.abs((a + b) / 2 - centro);
  for (const [a, b] of partes.sort((x, y) => lejos(x) - lejos(y))) {
    if (!vigente()) return;
    const r = await fuente.liderImagenes(sid, b, { n: b - a }).catch(() => null);
    if (r?.imagenes.length && vigente()) llegaron(r);
  }
}
