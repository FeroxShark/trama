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

/** Cuánto vale una lectura del uso para detener un trabajo que ya corre: una más vieja no detiene nada. */
export const USO_FRESCO_S = 600;

/** La ventana llena y hasta cuándo (epoch s). */
export type AlTope = { hasta: number; ventana: VentanaCorte };

/**
 * La ventana de ese modelo que el uso guardado marca al 100 % y todavía no se reinició (la que más tarda en volver), o null. `frescaS`: sólo
 * valen las lecturas vistas hace a lo sumo eso. Sin hora de reinicio no se sabe si sigue llena: no cuenta.
 */
export function usoAlTope(l: Lectura | null, modelo: string, ahora: number, frescaS = Infinity): AlTope | null {
  if (!l) return null;
  const m = modelo.toLowerCase();
  const rigen: [Vista | null, VentanaCorte][] = [[l.five_hour, { ventana: "5h" }], [l.seven_day, { ventana: "7d" }]];
  for (const x of l.por_modelo ?? []) {
    const grupo = familiaDeLimite(x.modelo);
    if (grupo && m.includes(grupo)) rigen.push([x, { ventana: "7d", grupo }]);
  }
  let tope: AlTope | null = null;
  for (const [x, ventana] of rigen) {
    if (!x || x.pct < 100 || x.resets_at === null || x.resets_at <= ahora || ahora - x.ts > frescaS) continue;
    if (!tope || x.resets_at > tope.hasta) tope = { hasta: x.resets_at, ventana };
  }
  return tope;
}

/**
 * ¿El uso guardado dice que Claude está lleno, con una lectura vieja? Si el cupo volvió antes de la hora (un reset, otro plan) nadie se entera: una
 * lectura común con menos uso en la misma ventana se toma por atrasada. Hay que pedir la oficial, o `pa` no lanza hasta la hora del reinicio.
 */
export function llenoSinConfirmar(l: Lectura | null, ahora: number): boolean {
  const vistas = l ? [l.five_hour, l.seven_day, ...(l.por_modelo ?? [])] : [];
  return vistas.some((x) => !!x && x.pct >= 100 && x.resets_at !== null && x.resets_at > ahora && ahora - x.ts > USO_FRESCO_S);
}

/** La frase del corte que corresponde a esa ventana: la que `ventanaDeTexto` sabe leer. */
export const fraseDeVentana = (v: VentanaCorte): string => (v.grupo ? `hit your ${v.grupo} limit` : v.ventana === "5h" ? "5-hour limit" : "weekly limit");

/** La familia (`fable`) si el texto del corte es del límite propio del modelo que corría; "" si es de la cuenta. */
export function familiaCortada(texto: string, modelo: string): string {
  const g = ventanaDeTexto(texto)?.grupo;
  return g && modelo.toLowerCase().includes(g) ? g : "";
}

/** El límite propio de una familia en una cuenta: frena sólo a sus modelos. No se llama `limite.*.hasta`, que es el de la cuenta entera. */
export function archivoLimiteFamilia(paState: string, cuenta: string, familia: string): string {
  return path.join(paState, `limite-familia.${familia}.${cuenta.replace(/[^A-Za-z0-9._-]/g, "-") || "claude"}`);
}

/** Hasta cuándo (epoch s) está anotado el límite propio de la familia de ese modelo, o null. Se borra si una lectura posterior dice que volvió. */
export function limiteFamilia(paState: string, cuenta: string, modelo: string, env: NodeJS.ProcessEnv = process.env, h?: string, ahora = Math.floor(Date.now() / 1000)): number | null {
  const grupo = familiaDeLimite(modelo);
  if (!grupo) return null;
  const f = archivoLimiteFamilia(paState, cuenta, grupo);
  try {
    const hasta = Number(readFileSync(f, "utf8"));
    if (!(hasta > ahora)) return null;
    if (!volvioAntes(leerUsoClaude(paState, cuenta, env, h), { desde: statSync(f).mtimeMs / 1000, modelo, ventanas: [{ ventana: "7d", grupo }] }, ahora)) return hasta;
    rmSync(f, { force: true });
  } catch {
    /* sin límite anotado */
  }
  return null;
}

/** Lo que impide lanzar con ese modelo de Claude: una ventana al 100 % o el límite propio de su familia. null: hay lugar (o no se sabe). */
export function claudeSinLugar(paState: string, cuenta: string, modelo: string, env: NodeJS.ProcessEnv = process.env, h?: string, ahora = Math.floor(Date.now() / 1000)): AlTope | null {
  const tope = usoAlTope(leerUsoClaude(paState, cuenta, env, h), modelo, ahora);
  if (tope) return tope;
  const hasta = limiteFamilia(paState, cuenta, modelo, env, h, ahora);
  return hasta === null ? null : { hasta, ventana: { ventana: "7d", grupo: familiaDeLimite(modelo) } };
}
