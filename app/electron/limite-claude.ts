// El corte por límite de uso de Claude: reconocerlo y saber cuándo vuelve. Lo usan `pa` (cli/pa/cupo.ts, lanzar.ts) y el chat (cierre-chats.ts).
// Claude Code cambió la frase más de una vez («session limit», «5-hour limit», «Fable limit»): el 22/12/2026 quince workers cortados salieron como un
// fallo cualquiera porque `pa` sólo conocía la vieja. Por eso manda el campo `api_error` del resultado y la frase es el respaldo.
// Sin imports de Node ni de Electron. Lo prueba tests/espera-cupo.test.ts.

/** La frase de un límite de la suscripción (no un 429 suelto, que es del momento). */
const FRASE = /session limit|usage limit|weekly limit|\b\d+-hour limit|hit your (?:[\w.]+ )?limit/i;

/** ¿El turno (o la corrida) terminó porque se acabó el cupo de Claude? `salida`: el objeto `result` de Claude Code, si se tiene. */
export function esLimiteDeClaude(texto: string, salida?: unknown): boolean {
  return (salida as { api_error?: unknown } | null | undefined)?.api_error === "usage_limit_reached" || FRASE.test(texto);
}

/** Lo que se espera si la hora que dice el corte ya pasó (el servidor tardó en renovar). */
export const REINTENTO_S = 300;
/** Lo que puede pasarse la hora dicha de la duración de la ventana: viene redondeada. */
const REDONDEO_S = 900;

const MESES = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const FECHA = /resets\s+([a-z]{3})[a-z]*\.?\s+(\d{1,2})(?:,?\s+(\d{4}))?(?:,|\s+at)?\s+(\d{1,2})(?::(\d{2}))?\s*([ap])m(?:\s*\(([^)]+)\))?/i;

function corrimientoMs(ms: number, zona: string): number {
  const f = new Intl.DateTimeFormat("en-US", { timeZone: zona, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" });
  const p = Object.fromEntries(f.formatToParts(new Date(ms)).map((x) => [x.type, Number(x.value)]));
  return Date.UTC(p.year!, p.month! - 1, p.day!, p.hour!, p.minute!, p.second!) - Math.floor(ms / 1000) * 1000;
}

/** «resets Dec 25, 8am (Zona)» (el semanal, cuando falta más de un día): epoch s, o null si el texto no trae fecha. */
function vuelveConFecha(texto: string, zonaLocal: string, ahoraMs: number): number | null {
  const m = FECHA.exec(texto);
  const mes = m ? MESES.indexOf(m[1]!.toLowerCase()) : -1;
  if (!m || mes < 0) return null;
  const h = (Number(m[4]) % 12) + (m[6]!.toLowerCase() === "p" ? 12 : 0);
  const en = (anio: number, zona: string) => {
    const local = Date.UTC(anio, mes, Number(m[2]), h, Number(m[5] ?? "0"));
    return local - corrimientoMs(local - corrimientoMs(local, zona), zona);
  };
  const calcular = (zona: string) => {
    if (m[3]) return en(Number(m[3]), zona);
    // Sin año: el que la deje más cerca por delante (un corte de fin de diciembre vuelve en enero).
    const anio = new Date(ahoraMs).getUTCFullYear();
    const t = en(anio, zona);
    return t < ahoraMs - 86_400_000 ? en(anio + 1, zona) : t;
  };
  let t: number;
  try {
    t = calcular(m[7]?.trim() || zonaLocal);
  } catch {
    t = calcular(zonaLocal);
  }
  return Math.floor(t / 1000);
}

/**
 * Cuándo vuelve el cupo según el texto del corte (epoch s), o null si no lo dice. `horaSuelta`: la próxima vez que sea la hora de «resets 8am»
 * (`epochReset`, cli/pa/resultado-lanzar.ts). Una hora que cae más allá de lo que dura la ventana es una que acaba de pasar: se reintenta en `REINTENTO_S`.
 */
export function vuelveDeClaude(texto: string, horaSuelta: number | null, ahoraMs: number, zonaLocal = Intl.DateTimeFormat().resolvedOptions().timeZone): number | null {
  const ahora = Math.floor(ahoraMs / 1000);
  const conFecha = vuelveConFecha(texto, zonaLocal, ahoraMs);
  if (conFecha !== null) return conFecha > ahora ? conFecha : ahora + REINTENTO_S;
  if (horaSuelta === null) return null;
  const horas = /\b(\d+)-hour limit/i.exec(texto)?.[1] ?? (/session limit/i.test(texto) ? "5" : null);
  // El semanal y el de un modelo no dicen cuánto dura la ventana, pero a más de un día traen fecha: una hora suelta a casi 24 h es la de recién.
  const tope = horas !== null ? Number(horas) * 3600 + REDONDEO_S : 86_400 - REDONDEO_S;
  return horaSuelta - ahora > tope ? ahora + REINTENTO_S : horaSuelta;
}
