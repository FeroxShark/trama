// El cupo de Claude que volvió antes de la hora (un «reset de límite», o el plan cambiado): lo notan los que esperan, sin pedirle nada a la red.
// Sale de lo que Trama ya deja en disco (`uso.json`: lo que dijo el stream de los líderes o `get_usage`), nunca del statusline: una terminal ociosa
// lo reescribe con lo último que vio, que puede ser de antes del corte. Lo usan `pa` (cli/pa/cupo.ts, orquesta.ts), Trama (nucleo.ts, para los
// workers sin proceso y los chats) y `reparto` (la marca de agotado). Sin Electron. Lo prueba tests/cupo-volvio.test.ts.
import { readFileSync, rmSync, statSync } from "node:fs";
import path from "node:path";
import { familiaDeLimite } from "./cierre-cupo.ts";
import { estadoHilos, estadoPa, plataformaActual, type Plataforma } from "./rutas.ts";
import { guardada, juntar, type Lectura, type Vista } from "./uso.ts";

/** El % libre que tiene que mostrar la ventana que cortó: menos puede ser un redondeo, o un resto que se va en minutos. */
export const LIBRE_MIN = 20;
/** Una ventana que no cortó frena igual si está llena (el mismo 3 % de `reparto`). */
const LLENA = 97;

/** La ventana que cortó: `5h` o `7d`, con `grupo` si es el límite propio de una familia (Fable). */
export type VentanaCorte = { ventana: string; grupo?: string };
/** El corte: desde cuándo (epoch s), con qué modelo y qué ventanas. Sin ventanas no se sabe cuál fue: tienen que tener lugar las dos. */
export type CorteClaude = { desde: number; modelo?: string | null; ventanas?: readonly VentanaCorte[] };

/** Los `uso.json` de donde sale el cupo de Claude: el del estado de `pa` y, para la cuenta de siempre, el de la app (lo que dijo el stream de los líderes). */
export function fuentesUso(paState: string, cuenta: { id: string; defecto?: boolean } | null, env: NodeJS.ProcessEnv = process.env, h?: string, plat: Plataforma = plataformaActual()): string[] {
  const c = plat === "win32" ? path.win32 : path.posix;
  if (cuenta && !cuenta.defecto) return [c.join(paState, "cuentas", cuenta.id, "uso.json")];
  const usos = [c.join(paState, "uso.json")];
  if (env.HILOS_STATE) usos.push(c.join(env.HILOS_STATE, "uso.json"));
  else if (c.resolve(paState) === c.resolve(estadoPa({ ...env, PA_STATE: undefined }, h, plat))) usos.push(c.join(estadoHilos({ ...env, HILOS_STATE: undefined }, h, plat), "uso.json"));
  else usos.push(c.join(paState, "hilos", "uso.json"));
  return usos;
}

/** Lo último que Trama guardó del uso de esa cuenta de Claude (vacía o `claude`: la de siempre), o null si no hay nada. */
export function leerUsoClaude(paState: string, cuenta: string | null | undefined, env: NodeJS.ProcessEnv = process.env, h?: string): Lectura | null {
  let l: Lectura | null = null;
  for (const f of fuentesUso(paState, cuenta && cuenta !== "claude" ? { id: cuenta } : null, env, h)) {
    try {
      const g = guardada(JSON.parse(readFileSync(f, "utf8")));
      if (g) l = l ? juntar(l, g) : g;
    } catch {
      /* esa fuente no está */
    }
  }
  return l;
}

/** Qué ventana dice el texto del corte («5-hour limit», «session limit», «weekly limit», «Fable limit»); null si no se sabe. */
export function ventanaDeTexto(texto: string): VentanaCorte | null {
  if (/session limit|\b\d+-hour limit/i.test(texto)) return { ventana: "5h" };
  if (/weekly limit/i.test(texto)) return { ventana: "7d" };
  const grupo = familiaDeLimite(/hit your ((?!usage\b)[a-z]+)(?: [\d.]+)? limit/i.exec(texto)?.[1]);
  return grupo ? { ventana: "7d", grupo } : null;
}

const vistaDe = (l: Lectura, v: VentanaCorte): Vista | null =>
  v.grupo ? (l.por_modelo?.find((m) => familiaDeLimite(m.modelo) === v.grupo) ?? null) : v.ventana === "5h" ? l.five_hour : v.ventana === "7d" ? l.seven_day : null;

/** ¿Una lectura posterior a `desde` muestra lugar de verdad en esa ventana? Una que ya se reinició después de leerla no dice nada de la de ahora. */
export function conLugar(l: Lectura | null, v: VentanaCorte, desde: number, ahora: number): boolean {
  const x = l && vistaDe(l, v);
  return !!x && x.ts > desde && x.ts <= ahora + 60 && 100 - x.pct >= LIBRE_MIN && (x.resets_at === null || x.resets_at > ahora);
}

/** ¿Volvió el cupo antes de la hora? Con lugar en cada ventana que cortó y ninguna otra de ese modelo llena. Ante la duda, no: vale la hora original. */
export function volvioAntes(l: Lectura | null, c: CorteClaude, ahora: number): boolean {
  if (!l) return false;
  const cortaron = c.ventanas?.length ? c.ventanas : [{ ventana: "5h" }, { ventana: "7d" }];
  if (!cortaron.every((v) => conLugar(l, v, c.desde, ahora))) return false;
  const modelo = (c.modelo ?? "").toLowerCase();
  const rigen = [l.five_hour, l.seven_day, ...(l.por_modelo ?? []).filter((m) => modelo.includes(familiaDeLimite(m.modelo) || "\0"))];
  return rigen.every((x) => !x || x.pct < LLENA || (x.resets_at !== null && x.resets_at <= ahora));
}

/** `limite_de`: el archivo del límite de sesión de una cuenta (hasta cuándo `pa` no lanza con ella). */
export function archivoLimite(paState: string, cuenta: string): string {
  const c = cuenta.replace(/[^A-Za-z0-9._-]/g, "-");
  return path.join(paState, !c || c === "claude" ? "limite.hasta" : `limite.${c}.hasta`);
}

/** Borra el límite anotado de esa cuenta si una lectura posterior dice que el cupo volvió: true si `pa` puede lanzar de nuevo. */
export function soltarLimite(paState: string, cuenta: string, modelo: string, env: NodeJS.ProcessEnv = process.env, h?: string, ahora = Math.floor(Date.now() / 1000)): boolean {
  const f = archivoLimite(paState, cuenta);
  try {
    if (!volvioAntes(leerUsoClaude(paState, cuenta, env, h), { desde: statSync(f).mtimeMs / 1000, modelo }, ahora)) return false;
    rmSync(f, { force: true });
    return true;
  } catch {
    return false;
  }
}
