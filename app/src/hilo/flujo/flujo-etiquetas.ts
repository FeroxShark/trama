import type { VistaWorkerVivo } from "../../../electron/worker-vivo-tipos.ts";
import type { Paso } from "../../../electron/pasos.ts";
import { dichoDe } from "../actividad-logica.ts";
import type { Dicho } from "../trabajando-tipos.ts";
import type { EstadoNodo, GrafoFlujo } from "./flujo-logica";
import { puntosDe, type Camino } from "./flujo-mapa.ts";

export function etiquetarWorkersSinLider(grafo: GrafoFlujo, liderId: string, etiqueta: string): GrafoFlujo {
  if (!liderId) return grafo;

  // El mapa ya filtró los workers: los de otro jefe entraron como lanzados sin líder.
  const nodos = grafo.nodos.map((nodo) =>
    nodo.hilo && nodo.hilo.jefe_id !== liderId
      ? { ...nodo, subtitulo: `${etiqueta} · ${nodo.subtitulo}` }
      : nodo,
  );
  return { ...grafo, nodos };
}

/** Cuántos pasos ya hechos se recuerdan de cada uno. */
const TOPE_HECHOS = 3;
export type PasoHecho = { id: string; texto: string; fallo: boolean };
type Hecho = { id: string; dicho: Dicho; fallo: boolean };
export type Hechos = ReadonlyMap<string, { ahora: Hecho | null; lista: readonly Hecho[] }>;
export const SIN_HECHOS: Hechos = new Map();

/** Sólo llega el paso de ahora de cada uno: el que deja de serlo pasa a la lista de hechos. */
export function sumarHechos(antes: Hechos, vistas: ReadonlyMap<string, VistaWorkerVivo>): Hechos {
  if (!vistas.size) return antes;
  const sigue = new Map(antes);
  for (const [id, v] of vistas) {
    const era = antes.get(id);
    const ahora = v.paso ? { id: v.paso.id, dicho: dichoDe(v.paso.nombre, v.paso.entrada), fallo: !!v.paso.resultado?.error } : null;
    // Pensando entre dos pasos no se sabe si el de antes terminó: queda como el de ahora hasta que llegue otro.
    if (!ahora) continue;
    const paso = era?.ahora && era.ahora.id !== ahora.id && !era.lista.some((x) => x.id === era.ahora!.id) ? [era.ahora] : [];
    sigue.set(id, { ahora, lista: [...(era?.lista ?? []), ...paso].slice(-TOPE_HECHOS) });
  }
  return sigue;
}

/** Los últimos ya hechos de la lista entera, en orden, sin el que se muestra como «ahora». */
export function pasosDeVista(pasos: readonly Paso[], ahora: string | undefined, frase: (p: Paso) => string): PasoHecho[] {
  return pasos
    .filter((p) => p.estado !== "corriendo" && p.id !== ahora)
    .slice(-TOPE_HECHOS)
    .map((p) => ({ id: p.id, texto: frase(p), fallo: p.estado === "fallo" }));
}

/** Lo que pasó entre dos dibujos del mapa: lo único que se anima. */
export function novedadesDe(antes: ReadonlyMap<string, EstadoNodo>, ahora: ReadonlyMap<string, EstadoNodo>): { nacen: string[]; terminan: string[]; piden: string[] } {
  const nacen: string[] = [];
  const terminan: string[] = [];
  const piden: string[] = [];
  for (const [id, e] of ahora) {
    const era = antes.get(id);
    if (era === undefined) nacen.push(id);
    else if (era === e) continue;
    else if (e === "ok") terminan.push(id);
    else if (e === "decision" || e === "error") piden.push(id);
  }
  return { nacen, terminan, piden };
}

/** El dibujo de una flecha: tramos rectos con la esquina apenas redonda. */
export function trazoDe(c: Camino, radio: number): string {
  if (c.carril) {
    const ps = puntosDe(c);
    return ps
      .map(([x, y], i) => {
        const a = ps[i - 1];
        const b = ps[i + 1];
        if (!a) return `M ${x} ${y}`;
        if (!b) return `L ${x} ${y}`;
        const la = Math.hypot(x - a[0], y - a[1]);
        const lb = Math.hypot(b[0] - x, b[1] - y);
        const r = Math.min(radio, la / 2, lb / 2);
        return `L ${x + ((a[0] - x) / la) * r} ${y + ((a[1] - y) / la) * r} Q ${x} ${y} ${x + ((b[0] - x) / lb) * r} ${y + ((b[1] - y) / lb) * r}`;
      })
      .join(" ");
  }
  if (Math.abs(c.y1 - c.y0) < 0.5) return `M ${c.x0} ${c.y0} H ${c.x1}`;
  const sy = Math.sign(c.y1 - c.y0);
  const alto = Math.abs(c.y1 - c.y0) / (c.x0 !== c.xt && c.x1 !== c.xt ? 2 : 1);
  const r0 = Math.min(radio, Math.abs(c.xt - c.x0), alto);
  const r1 = Math.min(radio, Math.abs(c.x1 - c.xt), alto);
  const s0 = Math.sign(c.xt - c.x0);
  const s1 = Math.sign(c.x1 - c.xt);
  return [
    `M ${c.x0} ${c.y0}`,
    ...(r0 ? [`H ${c.xt - s0 * r0}`, `Q ${c.xt} ${c.y0} ${c.xt} ${c.y0 + sy * r0}`] : []),
    `V ${c.y1 - sy * r1}`,
    ...(r1 ? [`Q ${c.xt} ${c.y1} ${c.xt + s1 * r1} ${c.y1}`, `H ${c.x1}`] : []),
  ].join(" ");
}
