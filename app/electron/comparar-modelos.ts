// La cuenta de «elegir y comparar modelos» (Ajustes > Modelos, la hoja que se abre al tocar un puesto): la línea de cada modelo con un
// punto por esfuerzo (calidad de Artificial Analysis y cuánto entra en la semana de la suscripción de la persona), las escalas del
// gráfico, los que convienen y la frase que compara dos. Puro, sin imports de Node: lo usa la ventana; lo cubre
// tests/comparar-modelos.test.ts. Nada se inventa: sin dato del plan, el punto no se dibuja.
import { idBase, modeloPriors, type DatosPriors } from "./costo-planes-texto.ts";
import type { PuntoCurva } from "./curva-modelos.ts";

/** Un esfuerzo que se puede elegir de un modelo y la elección que eso escribe. `effort` vacío: el modelo no tiene esfuerzos. */
export type Variante = { effort: string; eleccion: { modelo: string; effort?: string } };
/** Un modelo como lo ofrece Trama: sin el esfuerzo pegado al id. */
export type Comparable = { base: string; proveedor: string; variantes: Variante[] };

export type PuntoLinea = Variante & {
  /** `null`: Artificial Analysis no lo midió. */
  inteligencia: number | null;
  /** Costo por tarea de referencia con el plan de la persona; `null`: sin dato del plan. */
  costo: number | null;
  /** Tareas de referencia que entran en una semana del plan; `null`: Priors no dijo el precio del plan. */
  porSemana: number | null;
  preliminar: boolean;
};

export type Linea = { base: string; /** El plan de la persona con el que se calculó; `null` sin dato. */ plan: string | null; puntos: PuntoLinea[] };

/** Sólo estos pagan con un plan que la persona declaró: un Claude por Google (`agy:`) o un Grok no tienen dato propio. */
const conPlan = (m: Comparable) => (m.proveedor === "anthropic" || m.proveedor === "google") && !m.base.startsWith("agy:");

export function lineaDe(m: Comparable, puntos: readonly PuntoCurva[], datos: DatosPriors | null): Linea {
  const clave = idBase(m.base).replace(/\./g, "-");
  const slugs = new Set((datos && !m.base.startsWith("ollama:") && modeloPriors(datos, m.base)?.aa) || []);
  const mios = m.proveedor === "ollama" ? [] : puntos.filter((p) => p.clave === clave || p.id === clave || slugs.has(p.id));
  let plan: string | null = null;
  const linea = m.variantes.map((v): PuntoLinea => {
    const p = v.effort ? mios.find((x) => x.effort === v.effort) : (mios.find((x) => !x.effort) ?? (mios.length === 1 ? mios[0] : undefined));
    const conDato = !!p && p.base === "plan" && conPlan(m);
    if (conDato) plan = p.plan;
    return {
      ...v,
      inteligencia: p ? p.inteligencia : null,
      costo: conDato ? p.costo : null,
      porSemana: conDato ? (p.porSemana ?? null) : null,
      preliminar: p?.preliminar === true,
    };
  });
  return { base: m.base, plan, puntos: linea };
}

export const dibujable = (p: PuntoLinea): p is PuntoLinea & { inteligencia: number; costo: number } => p.inteligencia !== null && p.costo !== null;

/**
 * Con qué se mide el gasto, para todo el gráfico a la vez: `semana` (la parte de la semana del plan que se lleva una tarea) si todos
 * los puntos dibujables traen el precio del plan; si no, `relativo` (el costo por tarea, que sólo sirve para decir cuántas veces).
 */
export type Medida = "semana" | "relativo";
export const medidaDe = (lineas: readonly Linea[]): Medida => (lineas.some((l) => l.puntos.some((p) => dibujable(p) && p.porSemana === null)) ? "relativo" : "semana");

/** Cuánto gasta un punto en esa medida (más es más pesado); `null` sin dato. */
export function gastoDe(p: PuntoLinea | null | undefined, medida: Medida): number | null {
  if (!p || p.costo === null) return null;
  if (medida === "relativo") return p.costo;
  return p.porSemana ? 1 / p.porSemana : null;
}

/** Los que convienen entre lo dibujado: de menor a mayor gasto, cada uno que supera la calidad de todos los más livianos. */
export function convienen(lineas: readonly Linea[], medida: Medida): { base: string; effort: string; gasto: number; inteligencia: number }[] {
  const todos = lineas
    .flatMap((l) => l.puntos.filter(dibujable).map((p) => ({ base: l.base, effort: p.effort, gasto: gastoDe(p, medida)!, inteligencia: p.inteligencia })))
    .filter((p) => p.gasto !== null)
    .sort((a, b) => a.gasto - b.gasto || b.inteligencia - a.inteligencia);
  let mejor = -Infinity;
  return todos.filter((p) => (p.inteligencia > mejor ? ((mejor = p.inteligencia), true) : false));
}

/** La frase que compara dos: `x` es el de más calidad (o, a igual calidad, el más liviano); `veces` = gasto de x / gasto de y. */
export type Veredicto = { x: 0 | 1; mas: number; veces: number | null; mismoPlan: boolean };

export function veredicto(a: { p: PuntoLinea; plan: string | null }, b: { p: PuntoLinea; plan: string | null }, medida: Medida): Veredicto | null {
  const [qa, qb] = [a.p.inteligencia, b.p.inteligencia];
  if (qa === null || qb === null) return null;
  const [ga, gb] = [gastoDe(a.p, medida), gastoDe(b.p, medida)];
  const mismoPlan = a.plan !== null && a.plan === b.plan;
  const x: 0 | 1 = Math.round(qb) > Math.round(qa) || (Math.round(qb) === Math.round(qa) && gb !== null && ga !== null && gb < ga) ? 1 : 0;
  // Sin el precio de los planes, el costo de dos planes distintos no se puede comparar.
  const veces = ga !== null && gb !== null && (medida === "semana" || mismoPlan) ? (x === 0 ? ga / gb : gb / ga) : null;
  return { x, mas: Math.abs(Math.round(qa) - Math.round(qb)), veces, mismoPlan };
}

/** Dos cifras que se entienden: 2.700 → 2700 (se escribe «2,7 mil»), 1.239 → 1200, 28,4 → 28. */
export const redondo = (n: number): number => (n < 1 ? Math.round(n * 10) / 10 : Number(n.toPrecision(2)));

// --- Las escalas del gráfico ---------------------------------------------------------------------------------

/**
 * Logarítmica en el gasto (liviano a la izquierda) y lineal en la calidad, dentro de `margen`. Con un solo valor queda al medio.
 * `y` devuelve también el recorrido (para las líneas guía).
 */
export function escalasElegir(puntos: readonly { gasto: number; inteligencia: number }[], ancho: number, alto: number, margen: { izq: number; der: number; arriba: number; abajo: number }) {
  const lx = puntos.map((p) => Math.log10(p.gasto));
  let [x0, x1] = [Math.min(...lx), Math.max(...lx)];
  if (x1 - x0 < 0.3) [x0, x1] = [(x0 + x1) / 2 - 0.15, (x0 + x1) / 2 + 0.15];
  const q = puntos.map((p) => p.inteligencia);
  let [y0, y1] = [Math.min(...q), Math.max(...q)];
  if (y1 - y0 < 10) [y0, y1] = [(y0 + y1) / 2 - 5, (y0 + y1) / 2 + 5];
  const holgura = (y1 - y0) * 0.08;
  [y0, y1] = [y0 - holgura, y1 + holgura];
  const x = (gasto: number) => margen.izq + ((Math.log10(gasto) - x0) / (x1 - x0)) * (ancho - margen.izq - margen.der);
  const y = (inteligencia: number) => alto - margen.abajo - ((inteligencia - y0) / (y1 - y0)) * (alto - margen.arriba - margen.abajo);
  return { x, y, dominio: { x0, x1, y0, y1 } };
}

/** Las líneas guía de la calidad: tres o cuatro números redondos. */
export function marcasCalidad(y0: number, y1: number): number[] {
  const paso = [5, 10, 15, 20, 25].find((p) => (y1 - y0) / p <= 4) ?? 50;
  const out: number[] = [];
  for (let v = Math.ceil(y0 / paso) * paso; v <= y1; v += paso) out.push(v);
  return out;
}

/**
 * Las marcas del gasto. En `semana`: 2 mil, 200, 20… tareas por semana (el gasto es su inversa). En `relativo`: 1×, 10×… contra el
 * punto más liviano (`minimo`).
 */
export function marcasGasto(x0: number, x1: number, medida: Medida, minimo: number): { gasto: number; n: number }[] {
  const out: { gasto: number; n: number }[] = [];
  if (medida === "relativo") {
    for (let n = 1; Math.log10(n * minimo) <= x1; n *= 10) if (Math.log10(n * minimo) >= x0 - 1e-9) out.push({ gasto: n * minimo, n });
    return out;
  }
  for (let e = 6; e >= -1; e--) {
    const n = 2 * 10 ** e;
    const l = -Math.log10(n);
    if (l >= x0 && l <= x1) out.push({ gasto: 1 / n, n });
  }
  // Un rango chico puede caer entre dos marcas: se dice la del medio.
  if (!out.length) {
    const gasto = 10 ** ((x0 + x1) / 2);
    out.push({ gasto, n: redondo(1 / gasto) });
  }
  return out;
}
