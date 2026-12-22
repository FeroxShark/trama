// Lee y cambia el plan del día de `pa` (`plan.json`: ahorrar / normal / gastar), reutilizando las funciones del CLI
// (`app/electron/cli/reparto.ts`) sin lanzar ningún subproceso y conservando intactos los días de ausencia vigentes.
import { errorT } from "./errores.ts";
import { planGrabar, planLeer, rutaPlan } from "./cli/reparto.ts";
import { ponerModo } from "./cli/modo-gasto.ts";
import { fechaLocal } from "./cli/reparto-py.ts";

export const MODOS_PLAN_DIA = ["ahorrar", "normal", "gastar"] as const;
export type ModoPlanDia = (typeof MODOS_PLAN_DIA)[number];

export interface EstadoPlanDia {
  modo: ModoPlanDia;
  /** Fechas AAAA-MM-DD de ausencia vigentes (>= hoy), en orden; nunca se tocan al cambiar el plan del día. */
  ausente: string[];
}

export const esModoPlanDia = (x: unknown): x is ModoPlanDia => x === "ahorrar" || x === "normal" || x === "gastar";

/** Lee el plan vigente de `plan.json` (sin archivo o con archivo roto devuelve `normal` y `ausente: []`). */
export function leerPlanDia(opts?: { now?: Date; ruta?: string }): EstadoPlanDia {
  const now = opts?.now ?? new Date();
  const ruta = opts?.ruta ?? rutaPlan();
  const plan = planLeer(now, ruta);
  const modo: ModoPlanDia = plan.hoy === "ahorrar" || plan.hoy === "gastar" ? plan.hoy : "normal";
  // `planLeer` también guarda las ausencias de los últimos 7 días (cuentan para el ritmo semanal); la lista de la persona sólo muestra las vigentes.
  const hoy = fechaLocal(now);
  return { modo, ausente: plan.ausente.filter((d) => d >= hoy) };
}

/** Suma días enteros de ausencia al plan (lo mismo que `pa --plan ausente`). Devuelve sólo los que no estaban. */
export function sumarAusentes(dias: readonly string[], opts?: { now?: Date; ruta?: string }): string[] {
  const now = opts?.now ?? new Date();
  const ruta = opts?.ruta ?? rutaPlan();
  const plan = planLeer(now, ruta);
  const nuevos = dias.filter((d) => !plan.ausente.includes(d));
  if (!nuevos.length) return [];
  plan.ausente = [...plan.ausente, ...nuevos].sort();
  planGrabar(plan, now, ruta);
  return nuevos;
}

/** Saca del plan los que todavía no pasaron (lo mismo que `pa --plan presente`): los pasados sí se faltó. */
export function quitarAusentes(dias: readonly string[], opts?: { now?: Date; ruta?: string }): void {
  const now = opts?.now ?? new Date();
  const ruta = opts?.ruta ?? rutaPlan();
  const plan = planLeer(now, ruta);
  const hoy = fechaLocal(now);
  const quedan = plan.ausente.filter((d) => d < hoy || !dias.includes(d));
  if (quedan.length === plan.ausente.length) return;
  plan.ausente = quedan;
  planGrabar(plan, now, ruta);
}

/**
 * Fija el plan del día (`ahorrar` / `normal` / `gastar`). «normal» borra el plan del día (y borra `plan.json` si no hay
 * días de ausencia vigentes; si los hay, los conserva intactos). Rechaza si el modo no es válido.
 */
export function fijarPlanDia(modo: unknown, opts?: { now?: Date; ruta?: string }): EstadoPlanDia {
  if (!esModoPlanDia(modo)) throw errorT("main.planDiaInvalido");
  const now = opts?.now ?? new Date();
  const ruta = opts?.ruta ?? rutaPlan();
  const plan = planLeer(now, ruta);
  // Repetir el modo que ya está no lo acorta (puede valer hasta una fecha); cambiarlo sí olvida el vencimiento del anterior.
  if (modo !== (plan.hoy ?? "normal")) planGrabar(ponerModo(plan, modo), now, ruta);
  return leerPlanDia({ now, ruta });
}
