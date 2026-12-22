// Lee y cambia el modo de gasto de `pa` (`plan.json`: ahorrar / normal / gastar, y hasta cuándo), reutilizando las funciones del CLI
// (`app/electron/cli/reparto.ts`) sin lanzar ningún subproceso y conservando intactos los días de ausencia vigentes.
import { errorT } from "./errores.ts";
import { PLAN_MAX_DIAS, planGrabar, planLeer, rutaPlan } from "./cli/reparto.ts";
import { finDelDia, modoDePlan, ponerModo, proximoReinicio, venceModo } from "./cli/modo-gasto.ts";
import { fechaLocal } from "./cli/reparto-py.ts";
import type { CuposLeidos } from "./cupos.ts";

export const MODOS_PLAN_DIA = ["ahorrar", "normal", "gastar"] as const;
export type ModoPlanDia = (typeof MODOS_PLAN_DIA)[number];

/** Hasta cuándo vale ahorrar o gastar: sólo hoy, hasta un día inclusive (AAAA-MM-DD) o hasta que se reinicie el cupo semanal. */
export type VencePlanDia = "hoy" | "reinicio" | (string & {});

export interface EstadoPlanDia {
  modo: ModoPlanDia;
  /** Cómo se eligió el vencimiento y cuándo vuelve solo a normal (epoch s); `null` en normal, que no vence. */
  vence: { tipo: "hoy" | "fecha" | "reinicio"; en: number } | null;
  /** El cupo semanal que se espera al elegir «hasta el reinicio»: de quién y a qué hora vuelve (epoch s). `null`: no se sabe, y no se ofrece. */
  reinicio: { nombre: string; en: number } | null;
  /** El último día que se puede elegir (AAAA-MM-DD), el mismo tope que `pa --plan`. */
  tope: string;
  /** Fechas AAAA-MM-DD de ausencia vigentes (>= hoy), en orden; nunca se tocan al cambiar el plan del día. */
  ausente: string[];
}

export const esModoPlanDia = (x: unknown): x is ModoPlanDia => x === "ahorrar" || x === "normal" || x === "gastar";

type Opciones = { now?: Date; ruta?: string; cupos?: CuposLeidos | null };
const epoch = (d: Date | string) => Math.floor(new Date(d).getTime() / 1000);

/** Los cupos que ya leyó la app, con la forma de `reparto --cupos`: el reinicio se elige con la misma regla que `pa --plan … reinicio`. */
function comoReparto(c: CuposLeidos | null | undefined) {
  type V = { id: string; pct: number | null; vuelve: number | null };
  const ventanas = (vs: readonly V[] | undefined) =>
    (vs ?? []).map((v) => ({ id: v.id, usado: v.pct === null ? null : v.pct / 100, vuelve: v.vuelve === null ? null : new Date(v.vuelve * 1000).toISOString() }));
  const claude = c?.claude;
  return {
    suscripciones: [
      ...(claude ? [{ id: "claude", nombre: c.claudeNombre || "Claude", ventanas: ventanas([{ id: "7d", pct: claude.sieteD, vuelve: claude.reseteaSieteD ? claude.reseteaSieteD / 1000 : null }]) }] : []),
      ...(c?.suscripciones ?? []).map((s) => ({ id: s.id, nombre: s.nombre, ventanas: ventanas(s.ventanas), grupos: (s.grupos ?? []).map((g) => ({ ventanas: ventanas(g.ventanas) })) })),
    ],
  };
}

/** Lee el plan vigente de `plan.json` (sin archivo o con archivo roto devuelve `normal` y `ausente: []`). */
export function leerPlanDia(opts?: Opciones): EstadoPlanDia {
  const now = opts?.now ?? new Date();
  const ruta = opts?.ruta ?? rutaPlan();
  const plan = planLeer(now, ruta);
  const fin = venceModo(plan, now);
  const reinicio = proximoReinicio(comoReparto(opts?.cupos), now);
  // `planLeer` también guarda las ausencias de los últimos 7 días (cuentan para el ritmo semanal); la lista de la persona sólo muestra las vigentes.
  const hoy = fechaLocal(now);
  return {
    modo: modoDePlan(plan),
    vence: fin ? { tipo: !plan.hasta ? "hoy" : plan.reinicio ? "reinicio" : "fecha", en: epoch(fin) } : null,
    reinicio: reinicio ? { nombre: reinicio.nombre, en: epoch(reinicio.vuelve) } : null,
    tope: fechaLocal(new Date(now.getFullYear(), now.getMonth(), now.getDate() + PLAN_MAX_DIAS)),
    ausente: plan.ausente.filter((d) => d >= hoy),
  };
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
 * Fija el modo (`ahorrar` / `normal` / `gastar`) y hasta cuándo vale, lo mismo que `pa --plan <modo> [hoy|<fecha>|reinicio]`. «normal» borra el modo
 * (y borra `plan.json` si no hay días de ausencia vigentes; si los hay, los conserva intactos). Rechaza lo que no es válido sin tocar el archivo.
 */
export function fijarPlanDia(modo: unknown, hasta?: unknown, opts?: Opciones): EstadoPlanDia {
  if (!esModoPlanDia(modo)) throw errorT("main.planDiaInvalido");
  const now = opts?.now ?? new Date();
  const ruta = opts?.ruta ?? rutaPlan();
  const plan = planLeer(now, ruta);
  if (modo === "normal" || hasta === undefined || hasta === null) {
    // Repetir el modo que ya está no lo acorta (puede valer hasta una fecha); cambiarlo sí olvida el vencimiento del anterior.
    if (modo !== modoDePlan(plan)) planGrabar(ponerModo(plan, modo), now, ruta);
  } else if (hasta === "reinicio") {
    const r = proximoReinicio(comoReparto(opts?.cupos), now);
    if (!r) throw errorT("main.planDiaSinReinicio");
    planGrabar(ponerModo(plan, modo, new Date(r.vuelve), { id: r.id, vuelve: r.vuelve, usado: r.usado }), now, ruta);
  } else {
    const hoy = fechaLocal(now);
    const dia = hasta === "hoy" ? hoy : hasta;
    const fin = typeof dia === "string" ? finDelDia(dia) : null;
    if (typeof dia !== "string" || !fin || dia < hoy || dia > leerPlanDia({ now, ruta }).tope) throw errorT("main.planDiaFecha", { n: PLAN_MAX_DIAS });
    planGrabar(ponerModo(plan, modo, dia === hoy ? null : fin), now, ruta);
  }
  return leerPlanDia({ now, ruta, cupos: opts?.cupos });
}
