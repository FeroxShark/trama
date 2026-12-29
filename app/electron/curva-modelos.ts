// El gráfico «Qué modelo conviene» (Ajustes > Modelos): inteligencia de Artificial Analysis contra costo por suscripción (costo por
// tarea × `ratio` del plan, datos de Priors) de los modelos de todas las empresas, y la frontera de Pareto («los que convienen»).
// Puro y sin imports de Node: lo usa la ventana. No hay listas de modelos: uno o una empresa nueva aparece solo. Lo cubre
// tests/curva-modelos.test.ts.
import type { ModeloAA } from "./artificial-analysis.ts";
import { LAB_DE_PROVEEDOR, idBase, modeloPriors, type DatosPriors, type ModeloPriors, type RatioPlan, type VistaPlanes } from "./costo-planes-texto.ts";

/** Lo que devuelve el canal `curva:leer`: AA (la caché o la foto que viaja con Trama) y la vista de planes. */
export type VistaCurva = { aa: { modelos: ModeloAA[]; fecha: string | null; foto: boolean } | null; planes: VistaPlanes };

export type GrupoCurva = "anthropic" | "google" | "openai" | "otras";
export type PuntoCurva = {
  /** El slug de AA (uno por punto). */
  id: string;
  lab: string;
  empresa: string;
  grupo: GrupoCurva;
  modelo: string;
  /** El slug sin el esfuerzo: el mismo para todos los esfuerzos de un modelo. */
  clave: string;
  effort: string;
  inteligencia: number;
  /** USD por tarea: con plan, ya multiplicado por su `ratio`. */
  costo: number;
  plan: string | null;
  /** `api`: sin plan que lo cubra; se dibuja hueco y no entra en la frontera. */
  base: "plan" | "api";
  /** Priors todavía no midió ese modelo en ese plan. */
  preliminar: boolean;
  /** Cuántas tareas de referencia entran en una semana del plan. Sólo con plan y con su precio a la vista de Priors. */
  porSemana?: number;
};

/** El precio del plan es por mes: una semana es 7 de sus 30 días. */
const SEMANAS_POR_DIA = 7 / 30;
const ESFUERZOS = ["minimal", "low", "medium", "high", "xhigh", "max", "non-reasoning"];
/** Planes que no se le pueden dar a cualquiera: no sirven para comparar a las empresas sin plan propio de la persona. */
const PLAN_NO_GENERAL = /legacy|student|existing subscribers/i;
/** Lab de Priors → proveedor de Trama: en estos manda el plan de la persona. */
const PROVEEDOR_DE_LAB = new Map(Object.entries(LAB_DE_PROVEEDOR).map(([p, l]) => [l, p]));

const simple = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
export const grupoDe = (lab: string): GrupoCurva => (lab === "anthropic" || lab === "google" || lab === "openai" ? lab : "otras");

/** «Claude Opus 5.6 (Low, Default Fallback)» → modelo «Opus 5.6», effort «low». Un paréntesis que no es un esfuerzo queda en el nombre. */
export function partirNombre(nombre: string): { modelo: string; effort: string } {
  const m = /^(.*?)\s*\(([^)]*)\)\s*$/.exec(nombre);
  const primero = m?.[2]?.split(",")[0]?.trim().toLowerCase() ?? "";
  const esEffort = ESFUERZOS.includes(primero);
  return { modelo: (esEffort ? m![1]! : nombre).replace(/^Claude\s+/, "").trim(), effort: esEffort ? primero : "" };
}

export const claveDeSlug = (slug: string) => slug.replace(/-(minimal|low|medium|high|xhigh|max|non-reasoning)$/, "");

/** El plan con el que se calcula un modelo: el de la persona (Claude, Google, ChatGPT) o el de menor `ratio` de su empresa. */
function planDe(m: ModeloPriors, planes: Record<string, string>): (RatioPlan & { plan: string }) | null {
  const proveedor = PROVEEDOR_DE_LAB.get(m.lab);
  if (proveedor) {
    const plan = planes[proveedor];
    const r = plan ? m.planes[plan] : undefined;
    return r && r.ratio > 0 ? { ...r, plan: plan! } : null;
  }
  const [mejor] = Object.entries(m.planes)
    .filter(([plan, r]) => r.ratio > 0 && !PLAN_NO_GENERAL.test(plan))
    .sort(([a, x], [b, y]) => x.ratio - y.ratio || a.localeCompare(b));
  return mejor ? { ...mejor[1], plan: mejor[0] } : null;
}

/** Todos los puntos (ordenados por costo). `planes`: proveedor de Trama → plan de la persona (`contextoPlanes`). */
export function puntosDe(modelos: readonly ModeloAA[], datos: DatosPriors | null, planes: Record<string, string>): PuntoCurva[] {
  const porSlug = new Map<string, ModeloPriors>();
  for (const m of datos?.modelos ?? []) for (const s of m.aa) if (!porSlug.has(s)) porSlug.set(s, m);
  const vistos = new Set<string>();
  const out: PuntoCurva[] = [];
  for (const a of modelos) {
    if (vistos.has(a.slug) || a.intelligence === null || !a.cost || !(a.cost > 0)) continue;
    vistos.add(a.slug);
    const p = porSlug.get(a.slug) ?? null;
    // Lo que Priors no conoce: la empresa sale del `creator` de AA (si coincide con un lab de Priors, se usa ese).
    const lab = p?.lab ?? datos?.labs.find((l) => simple(l.nombre) === simple(a.creator) || simple(l.id) === simple(a.creator))?.id ?? (simple(a.creator) || "?");
    const r = p ? planDe(p, planes) : null;
    out.push({
      id: a.slug,
      lab,
      empresa: datos?.labs.find((l) => l.id === lab)?.nombre ?? (a.creator || lab),
      grupo: grupoDe(lab),
      ...partirNombre(a.name),
      clave: claveDeSlug(a.slug),
      inteligencia: a.intelligence,
      costo: a.cost * (r?.ratio ?? 1),
      plan: r?.plan ?? null,
      base: r ? "plan" : "api",
      preliminar: r?.preliminar === true,
      ...(r?.precio ? { porSemana: (r.precio * SEMANAS_POR_DIA) / (a.cost * r.ratio) } : {}),
    });
  }
  return out.sort(porCosto);
}

const porCosto = (a: PuntoCurva, b: PuntoCurva) => a.costo - b.costo || b.inteligencia - a.inteligencia || a.id.localeCompare(b.id);

/** La frontera: por costo, entra el que supera la inteligencia de todos los más baratos. Los de precio de API no entran. */
export function fronteraDe(puntos: readonly PuntoCurva[]): PuntoCurva[] {
  const out: PuntoCurva[] = [];
  let mejor = -Infinity;
  for (const p of puntos.filter((x) => x.base === "plan").sort(porCosto))
    if (p.inteligencia > mejor) {
      out.push(p);
      mejor = p.inteligencia;
    }
  return out;
}

/** El punto de la frontera que lo supera: el más inteligente de los que cuestan igual o menos. `null` si conviene (o no hay ninguno). */
export function superadoPor(p: PuntoCurva, frontera: readonly PuntoCurva[]): PuntoCurva | null {
  let out: PuntoCurva | null = null;
  for (const f of frontera) {
    if (f.id === p.id) return null;
    if (f.costo <= p.costo && f.inteligencia >= p.inteligencia) out = f;
  }
  return out;
}

/** Un modelo permitido en Ajustes: los ids con que se lo puede reconocer y los esfuerzos permitidos. */
export type Permitido = { id: string; efforts: readonly string[] };

/** «Mis modelos»: los puntos de modelos permitidos y, si el punto dice un esfuerzo, con ese esfuerzo permitido (`minimal` y `non-reasoning` no se pueden elegir en Trama: afuera). */
export function soloPermitidos(puntos: readonly PuntoCurva[], permitidos: readonly Permitido[], datos: DatosPriors | null): PuntoCurva[] {
  const conocidos = permitidos.map((x) => ({
    clave: idBase(x.id).replace(/\./g, "-"),
    aa: new Set((datos && modeloPriors(datos, x.id)?.aa) || []),
    efforts: new Set(x.efforts),
  }));
  return puntos.filter((p) =>
    conocidos.some((c) => (c.clave === p.clave || c.clave === p.id || c.aa.has(p.id)) && (!p.effort || c.efforts.has(p.effort))),
  );
}

/** Cuánto pueden tener los datos antes de decirse viejos: el motor los baja cada 6 h. */
export const DATOS_VIEJOS_MS = 36 * 3_600_000;
/** `foto`: la que viaja con Trama (sin API key); `viejos`: la caché hace rato que no se puede actualizar. */
export function estadoDatos(aa: NonNullable<VistaCurva["aa"]>, ahora: number): "al-dia" | "foto" | "viejos" {
  if (aa.foto) return "foto";
  const t = Date.parse(aa.fecha ?? "");
  return Number.isFinite(t) && ahora - t > DATOS_VIEJOS_MS ? "viejos" : "al-dia";
}
