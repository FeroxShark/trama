// Lo que la fila de «Contexto antes de compactar» dice de lo medido con Claude Code (electron/compacta-real.ts). Puro, sin React: lo prueba
// tests/compacta-vista.test.ts. Sin medición no hay número: la fila queda con el tope elegido y nada más.
import type { Compacta, PedidoCompacta } from "../../electron/compacta-real";
import { topeEfectivo, type Familia } from "./ajustes-autocompact";
import type { Borrador } from "./modelos-borrador";

/** Las familias que corren en Claude Code: Gemini y ChatGPT compactan de otra manera y no se miden acá. */
export const FAMILIAS_MEDIDAS = ["haiku", "sonnet", "opus"] as const satisfies readonly Familia[];
export type FamiliaMedida = (typeof FAMILIAS_MEDIDAS)[number];
export const seMide = (f: Familia): f is FamiliaMedida => (FAMILIAS_MEDIDAS as readonly string[]).includes(f);

/** Qué medir para cada familia: el modelo con que arrancaría un chat y el tope del borrador. Sin un modelo de esa familia no hay qué medir. */
export function pedidosDe(b: Borrador, modeloDe: (f: FamiliaMedida) => string): { fam: FamiliaMedida; pedido: PedidoCompacta }[] {
  return FAMILIAS_MEDIDAS.flatMap((fam) => {
    const modelo = modeloDe(fam);
    return modelo.startsWith(`claude-${fam}-`) ? [{ fam, pedido: { modelo, tope: topeEfectivo(b, fam, "lideres") } }] : [];
  });
}

export const claveDe = (p: PedidoCompacta) => `${p.modelo}|${p.tope ?? "nativo"}`;

/** Lo que dice la fila: `midiendo` (todavía no contestó), el número medido, que no compacta sola, o nada si no se pudo medir. */
export type Dicho = { tipo: "midiendo" } | { tipo: "compacta"; n: number } | { tipo: "no-compacta" } | null;
export const dichoDe = (r: Compacta | undefined): Dicho =>
  r === undefined ? { tipo: "midiendo" } : !r.ok ? null : r.umbral === null ? { tipo: "no-compacta" } : { tipo: "compacta", n: r.umbral };

/** Un aviso por causa, aunque alcance a varias familias. `limite`: Claude Code tomó otro tamaño y no se sabe por qué. */
export type AvisoCompacta =
  | { tipo: "pisa" | "apaga"; que: string | null; archivo: string | null }
  | { tipo: "limite"; fam: FamiliaMedida; ventana: number };

export function avisosDe(l: readonly { fam: FamiliaMedida; r: Compacta | undefined }[]): AvisoCompacta[] {
  const out = new Map<string, AvisoCompacta>();
  for (const { fam, r } of l) {
    if (!r?.ok || !r.causa) continue;
    const { que, archivo } = r.causa;
    const a: AvisoCompacta | null =
      r.umbral === null
        ? { tipo: "apaga", que, archivo }
        : que !== null
          ? { tipo: "pisa", que, archivo }
          : r.ventana !== null
            ? { tipo: "limite", fam, ventana: r.ventana }
            : null;
    if (a) out.set(JSON.stringify(a), a);
  }
  return [...out.values()];
}
