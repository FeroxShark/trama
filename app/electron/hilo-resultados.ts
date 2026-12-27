// Los resultados de herramientas de un worker. `pa --hilo` no trae los `tool_result` (los descarta):
// se leen del mismo transcript que dice su respuesta, con la lectura incremental de un líder
// (`conv-cache.ts`), y se pegan a cada llamada. La pareja de un mensaje de `pa` es el del transcript
// con su misma hora (`ts`: la del primer renglón del mensaje del asistente, en los dos lados).
import { convDe } from "./conv-cache.ts";
import type { Imagen } from "./imagenes.ts";
import type { Det, EstadoConv, ImagenesDeMensaje } from "./lider-arma.ts";

/** A cada `herramientas_det` de la página de `pa` le suma su `id` y `resultado`, si el transcript los tiene. Con `sinImagenes`, las fotos viajan como marcadores. Puro. */
export function conResultados(r: any, est: EstadoConv, { sinImagenes = false }: { sinImagenes?: boolean } = {}): any {
  if (!r || !Array.isArray(r.mensajes)) return r;
  const porTs = new Map<string, Det[][]>();
  for (const m of est.todos) {
    if (m.rol !== "assistant" || !m.ts || !m.det.length) continue;
    const l = porTs.get(m.ts);
    if (l) l.push(m.det);
    else porTs.set(m.ts, [m.det]);
  }
  let imagenesPendientes = false;
  const mensajes = r.mensajes.map((m: any) => {
    const det: any[] | undefined = Array.isArray(m?.herramientas_det) ? m.herramientas_det : undefined;
    if (!det?.length || typeof m.ts !== "string") return m;
    const par = porTs.get(m.ts)?.find((d) => d.length === det.length && d.every((x, k) => x.nombre === det[k]?.nombre));
    if (!par) return m;
    return {
      ...m,
      herramientas_det: det.map((d, k) => {
        const res = par[k].resultado;
        if (!res) return { ...d, id: par[k].id };
        if (sinImagenes && res.imagenes?.length) {
          imagenesPendientes = true;
          return {
            ...d,
            id: par[k].id,
            resultado: { ...res, imagenes: res.imagenes.map((img) => ({ tipo: img.tipo, datos: "", pendiente: true as const })) },
          };
        }
        return { ...d, id: par[k].id, resultado: res };
      }),
    };
  });
  return { ...r, mensajes, ...(imagenesPendientes ? { imagenesPendientes: true as const } : {}) };
}

/** Extrae sólo las imágenes pesadas de una página de `pa --hilo` ya armada con resultados (`soloImagenes`). */
export function imagenesDeHilo(r: any): { version: number; id: string; imagenes: ImagenesDeMensaje[] } {
  const imagenes: ImagenesDeMensaje[] = [];
  if (r && Array.isArray(r.mensajes)) {
    for (const m of r.mensajes) {
      const det: Record<string, Imagen[]> = {};
      let hayDet = false;
      const lista = Array.isArray(m?.herramientas_det) ? m.herramientas_det : [];
      for (const [k, d] of lista.entries()) {
        const imgs = (d?.resultado?.imagenes as Imagen[] | undefined)?.filter((x) => !!x?.datos);
        if (imgs?.length) {
          det[d.id ?? `#${k}`] = imgs;
          hayDet = true;
        }
      }
      if (hayDet) imagenes.push({ i: Number(m.i), det });
    }
  }
  return { version: 1, id: String(r?.id ?? ""), imagenes };
}

/** La página de `pa --hilo` con los resultados de sus herramientas. Nunca falla: sin transcript, queda como vino. */
export async function conLosResultados(id: string, r: any, opts?: { sinImagenes?: boolean; soloImagenes?: boolean }): Promise<any> {
  if (typeof r?.transcript !== "string" || !Array.isArray(r.mensajes) || !r.mensajes.some((m: any) => m?.herramientas_det?.length)) {
    return opts?.soloImagenes ? { version: 1, id: String(r?.id ?? id), imagenes: [] } : r;
  }
  try {
    const est = await convDe(`worker:${id}`, r.transcript);
    if (opts?.soloImagenes) return imagenesDeHilo(conResultados(r, est));
    return conResultados(r, est, { sinImagenes: opts?.sinImagenes === true });
  } catch {
    return opts?.soloImagenes ? { version: 1, id: String(r?.id ?? id), imagenes: [] } : r;
  }
}
