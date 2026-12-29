// Los créditos de API de Claude en las capturas: `HILOS_VARIANTE=cupos-cr-<momento>[-cel]` en Ajustes (o `cr-<momento>` en la barra).
// Momentos: p1, p2, p3 (sin conectar, en cada paso), nuevo (recién conectado), listo, agotado, clave, sincuenta. Con `-cel`, como lo ve el celular.
import type { EstadoCreditos } from "../../electron/creditos-claude-tipos";

const s = (ms: number) => Math.floor(ms / 1000);
/** La próxima vez que cae ese día del mes (mediodía UTC). */
export function proximoDia(dia: number, ahora = Date.now()): number {
  const a = new Date(ahora);
  const este = Date.UTC(a.getUTCFullYear(), a.getUTCMonth(), dia, 12);
  return este > ahora ? este : Date.UTC(a.getUTCFullYear(), a.getUTCMonth() + 1, dia, 12);
}

export function creditosDe(variante: string | null | undefined): EstadoCreditos {
  const [, momento = "p1"] = /(?:^|-)cr-(p[123]|nuevo|listo|agotado|clave|sincuenta)/.exec(variante ?? "") ?? [];
  const soloPc = /(?:^|-)cr-[a-z0-9]+-cel/.test(variante ?? "");
  const base: EstadoCreditos = { conectado: false, modo: "nunca", gastado: 0, reservado: 0, quedan: 95, tope: 95, dia: null, renueva: null, problema: null, vuelve: null, soloPc };
  if (momento.startsWith("p")) return base;
  if (momento === "nuevo") return { ...base, conectado: true };
  const puesto: EstadoCreditos = { ...base, conectado: true, modo: "cuando-no-alcance", gastado: 23, quedan: 72, dia: 14, renueva: s(proximoDia(14)) };
  if (momento === "agotado") return { ...puesto, gastado: 95, quedan: 0, problema: "agotado", vuelve: s(proximoDia(14) + 86_400_000) };
  if (momento === "clave") return { ...puesto, problema: "clave" };
  if (momento === "sincuenta") return { ...puesto, gastado: null, reservado: null, quedan: null, problema: "sin-cuenta" };
  return puesto;
}
