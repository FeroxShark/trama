// El modo de gasto (ahorrar, normal, gastar) y hasta cuándo vale: UN solo lugar, `<estado>/reparto/plan.json`, el mismo de los días ausentes.
// Lo leen `reparto` (qué modelo y effort), `pa` (cuántos workers a la vez), la app y el hook que se lo cuenta al líder. Vencido, es normal.
// Sin imports de `reparto`: `pa` y la app lo cargan sin arrastrarlo. Lo prueba tests/modo-gasto.test.ts.
import { mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fechaDe, fechaLocal, isoPy, jsonPy, leerJson } from "./reparto-py.ts";

export type ModoGasto = "ahorrar" | "normal" | "gastar";
/** El reinicio que se espera: de qué suscripción, a qué hora volvía y cuánto llevaba usado al elegirlo (para notar uno adelantado). */
export type ReinicioModo = { id: string; vuelve: string; usado: number | null };
/** `hoy`: el modo vigente (null = normal). Sin `hasta` vale hasta la medianoche del día en que se eligió. */
export type Plan = { ausente: string[]; hoy: string | null; actualizado: string | null; hasta?: string; reinicio?: ReinicioModo; ritmo?: Ritmo5h };
/** El ritmo de la ventana de 5 h de Claude (`pa --plan ritmo`, pa/ritmo.ts): la parte libre que guarda (0 a 1) y, si vence, hasta cuándo. */
export type Ritmo5h = { libre: number; hasta?: string };

/** El reinicio llegó antes de lo previsto si la ventana nueva vuelve al menos estas horas después, o si lo usado bajó al menos esta parte. */
const REINICIO_CORRIDO_H = 12;
const REINICIO_BAJO = 0.1;

type Json = Record<string, unknown>;
const esObj = (x: unknown): x is Json => !!x && typeof x === "object" && !Array.isArray(x);
const fechaIso = (x: unknown): Date | null => {
  const d = typeof x === "string" ? new Date(x) : null;
  return d && Number.isFinite(d.getTime()) ? d : null;
};

/** El principio del día siguiente a `f` (AAAA-MM-DD), hora local: hasta ahí vale un modo «hasta el día f». */
export function finDelDia(f: string): Date | null {
  const x = fechaDe(f);
  return x ? new Date(x[0], x[1] - 1, x[2] + 1, 0, 0, 0, 0) : null;
}

export function planLeer(now: Date, ruta: string): Plan {
  const hoy = fechaLocal(now);
  // Una ausencia pasada sigue contando mientras pueda caer dentro de la ventana semanal vigente (168 h): se olvida a los 7 días.
  const desde = fechaLocal(new Date(now.getTime() - 7 * 86400_000));
  const out: Plan = { ausente: [], hoy: null, actualizado: null };
  let d: unknown;
  try {
    d = leerJson(readFileSync(ruta, "utf8"));
  } catch {
    return out;
  }
  if (!esObj(d)) return out;
  for (const x of Array.isArray(d.ausente) ? d.ausente : []) {
    if (typeof x === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x) && x >= desde && !out.ausente.includes(x)) out.ausente.push(x);
  }
  out.ausente.sort();
  const h = d.hoy;
  if (esObj(h) && (h.modo === "gastar" || h.modo === "ahorrar")) {
    const hasta = fechaIso(h.hasta);
    if (h.hasta === undefined ? h.fecha === hoy : hasta !== null && now < hasta) {
      out.hoy = h.modo;
      if (hasta) out.hasta = isoPy(hasta)!;
      const r = h.reinicio;
      if (hasta && esObj(r) && typeof r.id === "string" && typeof r.vuelve === "string") out.reinicio = { id: r.id, vuelve: r.vuelve, usado: typeof r.usado === "number" ? r.usado : null };
    }
  }
  const q = d.ritmo;
  if (esObj(q) && typeof q.libre === "number" && q.libre > 0 && q.libre < 1) {
    const fin = fechaIso(q.hasta);
    if (q.hasta === undefined) out.ritmo = { libre: q.libre };
    else if (fin && now < fin) out.ritmo = { libre: q.libre, hasta: isoPy(fin)! };
  }
  out.actualizado = typeof d.actualizado === "string" ? d.actualizado : null;
  return out;
}

export function planGrabar(plan: Plan, now: Date, ruta: string): void {
  if (!plan.ausente.length && !plan.hoy && !plan.ritmo) {
    try {
      unlinkSync(ruta);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
    }
    return;
  }
  mkdirSync(path.dirname(ruta), { recursive: true });
  const d: Json = { version: 1, actualizado: isoPy(now), ausente: [...plan.ausente].sort() };
  if (plan.hoy) d.hoy = { fecha: fechaLocal(now), modo: plan.hoy, ...(plan.hasta ? { hasta: plan.hasta } : {}), ...(plan.hasta && plan.reinicio ? { reinicio: plan.reinicio } : {}) };
  if (plan.ritmo) d.ritmo = plan.ritmo;
  const tmp = `${ruta}.${process.pid}`;
  writeFileSync(tmp, jsonPy(d, { ascii: false }));
  renameSync(tmp, ruta);
}

/** Pone un modo en el plan (sin grabarlo). `hasta` null: sólo por hoy. */
export function ponerModo(plan: Plan, modo: ModoGasto, hasta: Date | null = null, reinicio?: ReinicioModo): Plan {
  const { hasta: _h, reinicio: _r, ...resto } = plan;
  if (modo === "normal") return { ...resto, hoy: null };
  return { ...resto, hoy: modo, ...(hasta ? { hasta: isoPy(hasta)! } : {}), ...(hasta && reinicio ? { reinicio } : {}) };
}

/** Cuándo vence el modo del plan (null: no hay modo). */
export function venceModo(plan: Plan, now: Date): Date | null {
  if (!plan.hoy) return null;
  return fechaIso(plan.hasta) ?? finDelDia(fechaLocal(now));
}

/** El modo del plan, con nombre también para lo normal. */
export const modoDePlan = (plan: Pick<Plan, "hoy">): ModoGasto => (plan.hoy === "ahorrar" || plan.hoy === "gastar" ? plan.hoy : "normal");

// ------------------------------------------------------------------------------------------- el reinicio del cupo

type Ventana = { id?: unknown; usado?: unknown; vuelve?: unknown };
type Suscripcion = { id?: unknown; nombre?: unknown; proveedor?: unknown; ventanas?: unknown; grupos?: unknown };
const semanales = (s: Suscripcion): Ventana[] => {
  const de = (v: unknown) => (Array.isArray(v) ? (v as Ventana[]).filter((w) => w?.id === "7d") : []);
  return Array.isArray(s.grupos) && s.grupos.length ? (s.grupos as Suscripcion[]).flatMap((g) => de(g.ventanas)) : de(s.ventanas);
};

/** La semanal que se reinicia y a qué hora: la de Claude (de la que gastan los chats) si se sabe; si no, la primera que vuelve. */
export function proximoReinicio(cupos: { suscripciones?: unknown } | null | undefined, now: Date): (ReinicioModo & { nombre: string }) | null {
  const filas = (Array.isArray(cupos?.suscripciones) ? (cupos.suscripciones as Suscripcion[]) : []).flatMap((s) =>
    semanales(s).flatMap((w) => {
      const v = fechaIso(w.vuelve);
      return v && v > now ? [{ id: String(s.id ?? ""), nombre: String(s.nombre ?? s.id ?? ""), vuelve: isoPy(v)!, usado: typeof w.usado === "number" ? w.usado : null }] : [];
    }),
  );
  filas.sort((a, b) => Number(b.id === "claude") - Number(a.id === "claude") || a.vuelve.localeCompare(b.vuelve));
  return filas[0] ?? null;
}

/** ¿El cupo que se esperaba ya se reinició antes de su hora (un reinicio usado a mano)? La ventana nueva vuelve más tarde o lo usado bajó. */
export function reinicioAdelantado(plan: Plan, cupos: { suscripciones?: unknown } | null | undefined): boolean {
  const r = plan.hoy ? plan.reinicio : undefined;
  if (!r) return false;
  const s = (Array.isArray(cupos?.suscripciones) ? (cupos.suscripciones as Suscripcion[]) : []).find((x) => String(x.id ?? "") === r.id);
  const antes = fechaIso(r.vuelve)?.getTime();
  const ws = s ? semanales(s) : [];
  if (antes === undefined || ws.length !== 1) return false; // con varios grupos no se sabe cuál es: vale la hora anotada
  const w = ws[0]!;
  const ahora = fechaIso(w.vuelve)?.getTime();
  return (ahora !== undefined && ahora - antes >= REINICIO_CORRIDO_H * 3600_000) || (r.usado !== null && typeof w.usado === "number" && r.usado - w.usado >= REINICIO_BAJO);
}

// ------------------------------------------------------------------------------------------- lo que cambia en `pa`

/**
 * Cuántos workers a la vez con ese modo: en ahorro la mitad (para arriba, y sin tope pasa a 2), en gastar el doble. Es el tope por grupo de
 * cupo; la RAM, la CPU y el tope global de la PC frenan siempre, en cualquier modo.
 */
export function topeConModo(n: number, modo: ModoGasto, max = 50): number {
  if (modo === "ahorrar") return n > 0 ? Math.ceil(n / 2) : 2;
  if (modo === "gastar") return Math.min(max, n * 2);
  return n;
}

const dos = (n: number) => String(n).padStart(2, "0");
/** «el 24/12» si vence a medianoche (el último día que vale); si no, «el 24/12 a las 14:30». */
export function textoHasta(d: Date): string {
  if (d.getHours() === 0 && d.getMinutes() === 0) {
    const u = new Date(d.getTime() - 60_000);
    return `el ${dos(u.getDate())}/${dos(u.getMonth() + 1)}`;
  }
  return `el ${dos(d.getDate())}/${dos(d.getMonth() + 1)} a las ${dos(d.getHours())}:${dos(d.getMinutes())}`;
}
/** «ahorro hasta el 24/12», «gastar sólo por hoy», «ahorro hasta que se reinicie el cupo (el 24/12 a las 14:30)»; "" en normal. */
export function textoModo(plan: Plan, now: Date): string {
  const v = venceModo(plan, now);
  if (!v) return "";
  const nombre = plan.hoy === "ahorrar" ? "ahorro" : "gastar";
  if (!plan.hasta) return `${nombre} sólo por hoy`;
  return plan.reinicio ? `${nombre} hasta que se reinicie el cupo (${textoHasta(v)})` : `${nombre} hasta ${textoHasta(v)}`;
}
