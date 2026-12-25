// El modo de gasto (modo-gasto.ts) visto desde `pa`: de dónde se lee, a qué hora y la línea que dice al lanzar. En normal no dice nada.
import path from "node:path";
import { modoDePlan, planLeer, textoModo, topeConModo, type ModoGasto, type Plan } from "../modo-gasto.ts";
import type { Pa } from "./entorno.ts";
import type { Reparto } from "./programas.ts";

/** La hora de `reparto` (`REPARTO_AHORA`, que fijan las pruebas) o la de verdad: los dos vencen el modo en el mismo momento. */
const ahoraDe = (pa: Pick<Pa, "env">): Date => {
  const t = Date.parse(pa.env.REPARTO_AHORA ?? "");
  return Number.isFinite(t) ? new Date(t) : new Date();
};
/** El plan guardado, en el mismo archivo que usa el `reparto` que lanza este `pa`. */
export const rutaPlanDePa = (pa: Pick<Pa, "env" | "state">): string => path.join(pa.env.REPARTO_STATE || path.join(pa.state, "reparto"), "plan.json");
export const planDePa = (pa: Pick<Pa, "env" | "state">, now = ahoraDe(pa)): Plan => planLeer(now, rutaPlanDePa(pa));
export const modoDePa = (pa: Pick<Pa, "env" | "state">): ModoGasto => modoDePlan(planDePa(pa));

/** «claude-sonnet-5-6 medium» → sus dos partes; en agy y codex el esfuerzo va pegado al nombre. */
const partes = (modelo: string, effort: string): [string, string] => {
  const m = modelo.toLowerCase();
  const s = effort ? null : /^(.+)-(low|medium|high|xhigh)$/.exec(m);
  return s && !m.startsWith("claude-") ? [s[1]!, s[2]!] : [m, effort.toLowerCase()];
};

/**
 * Una línea al lanzar con un modo puesto: cuál rige, o que lo escrito a mano (`-m`, `--effort`) se sale de él y qué hubiera ido. Lo escrito a mano
 * gana siempre. Si coincide con lo que elige el modo no se sale de nada. "" en normal.
 */
export async function avisoModo(pa: Pa, reparto: Pick<Reparto, "ejecutable" | "elegir">, x: { tipo: string; modeloDado: string; effortDado: string; modelo: string; effort: string; cuenta?: string }): Promise<string> {
  const now = ahoraDe(pa);
  const plan = planDePa(pa, now);
  const modo = modoDePlan(plan);
  if (modo === "normal") return "";
  const texto = textoModo(plan, now);
  if (!x.modeloDado && !x.effortDado)
    return `pa: modo de gasto: ${texto}. reparto elige ${modo === "ahorrar" ? "el modelo y el effort mínimos que alcanzan, y entran menos workers a la vez" : "los mejores, y entran más workers a la vez"}.\n`;
  let iba = "";
  if (reparto.ejecutable()) {
    try {
      const r = await reparto.elegir(x.tipo, { cuenta: x.cuenta || undefined });
      const j = r.rc === 0 ? (JSON.parse(r.salida) as { modelo?: unknown; effort?: unknown }) : null;
      const m = typeof j?.modelo === "string" ? j.modelo : "";
      const e = typeof j?.effort === "string" ? j.effort : "";
      const [m1, e1] = partes(m, e);
      const [m2, e2] = partes(x.modelo, x.effort);
      if (m && m1 === m2 && (e1 === e2 || !e2)) return "";
      if (m) iba = `${m}${e ? ` effort ${e}` : ""}`;
    } catch {
      /* sin reparto se avisa igual, sin decir qué iba */
    }
  }
  const pedido = [x.modeloDado ? `-m ${x.modeloDado}` : "", x.effortDado ? `--effort ${x.effortDado}` : ""].filter(Boolean).join(" ");
  return `pa: aviso: modo de gasto ${texto}, y con ${pedido} te salís de él${iba ? ` (iba ${iba})` : ""}. Va lo que pediste.\n`;
}

/** Los workers a la vez que deja un tope con el modo de ahora. */
export const topeAhora = (pa: Pick<Pa, "env" | "state">, tope: number): number => (modoDePa(pa) === "ahorrar" ? topeConModo(tope, "ahorrar") : tope);
