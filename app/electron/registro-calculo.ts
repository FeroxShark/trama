// Las cuentas del registro, puras: días, totales, estado, masivos. Sin disco ni git.
import { TIPOS_CAMBIO, type ConteoTipos, type EstadoProyecto, type TipoCambio, type UsoTokens } from "./registro-contrato.ts";
import type { CommitLeido } from "./registro-git.ts";

export const DIAS = 30;
export const CALIENTE = 100;
export const TRANQUILO = 25;
/** El mismo asunto el mismo día tantas veces (entre todas las carpetas) es un cambio en masa o repetido: no cuenta. */
export const MASIVO = 4;

/** AAAA-MM-DD de un instante, en la hora local (o en `zona`, para los tests). */
export function crearDia(zona?: string): (ms: number) => string {
  // Sin zona, con los métodos de Date: `Intl` cuesta diez veces más y se llama una vez por commit.
  if (!zona) {
    const dos = (n: number) => (n < 10 ? `0${n}` : `${n}`);
    return (ms) => {
      const d = new Date(ms);
      return `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}`;
    };
  }
  const f = new Intl.DateTimeFormat("en-CA", { timeZone: zona, year: "numeric", month: "2-digit", day: "2-digit" });
  return (ms) => f.format(ms);
}

/** Días de calendario entre dos AAAA-MM-DD (b - a). */
export const diasEntre = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);

export function estadoDe(total7: number, anterior7: number): EstadoProyecto {
  if (total7 >= CALIENTE) return "caliente";
  if (total7 < TRANQUILO || total7 < anterior7 / 2) return "tranquilo";
  return "movimiento";
}

export const conteoVacio = (): ConteoTipos => ({ nuevo: 0, arreglo: 0, aspecto: 0, seguridad: 0, sistema: 0, textos: 0, sinTipo: 0 });
export const sumarConteo = (a: ConteoTipos, b: ConteoTipos) => {
  for (const k of [...TIPOS_CAMBIO, "sinTipo"] as const) a[k] += b[k];
  return a;
};

export const claveMasivo = (dia: string, asunto: string) => `${dia}\n${asunto}`;

/** Las claves (día, asunto) repetidas `MASIVO` veces o más. */
export function masivos(carpetas: Iterable<readonly CommitLeido[]>, dia: (ms: number) => string): Set<string> {
  const n = new Map<string, number>();
  for (const commits of carpetas)
    for (const [, ts, asunto] of commits) {
      const k = claveMasivo(dia(ts * 1000), asunto);
      n.set(k, (n.get(k) ?? 0) + 1);
    }
  return new Set([...n].filter(([, v]) => v >= MASIVO).map(([k]) => k));
}

export type Cambios = {
  dias: number[];
  total7: number;
  total30: number;
  anterior7: number;
  tipos7: ConteoTipos;
  tipos30: ConteoTipos;
  ultimoCambio: number | null;
  diasSinTocar: number | null;
};

export function contar(
  commits: readonly CommitLeido[],
  o: { hoy: string; dia: (ms: number) => string; masivos: ReadonlySet<string>; tipoDe: (hash: string) => TipoCambio | null },
): Cambios {
  const r: Cambios = { dias: new Array<number>(DIAS).fill(0), total7: 0, total30: 0, anterior7: 0, tipos7: conteoVacio(), tipos30: conteoVacio(), ultimoCambio: null, diasSinTocar: null };
  let ultimoDeTodos = 0;
  for (const [hash, ts, asunto, regla] of commits) {
    const ms = ts * 1000;
    const d = o.dia(ms);
    if (ms > ultimoDeTodos) ultimoDeTodos = ms;
    if (o.masivos.has(claveMasivo(d, asunto))) continue;
    if (r.ultimoCambio === null || ms > r.ultimoCambio) r.ultimoCambio = ms;
    const hace = Math.max(0, diasEntre(d, o.hoy)); // un reloj adelantado cuenta como hoy
    if (hace >= DIAS) continue;
    const tipo = o.tipoDe(hash) ?? (regla || "sinTipo");
    r.dias[DIAS - 1 - hace]!++;
    r.total30++;
    r.tipos30[tipo]++;
    if (hace < 7) {
      r.total7++;
      r.tipos7[tipo]++;
    } else if (hace < 14) r.anterior7++;
  }
  // Una carpeta que sólo tiene masivos igual tiene una última fecha.
  r.ultimoCambio ??= ultimoDeTodos || null;
  if (r.ultimoCambio !== null) r.diasSinTocar = Math.max(0, diasEntre(o.dia(r.ultimoCambio), o.hoy));
  return r;
}

/** Tokens por día, proyecto del historial y rol. */
export type FilaUso = [dia: string, proyecto: string, rol: string, tokens: number];

export const usoVacio = (): UsoTokens => ({ tokens: 0, parte: 0, porRol: { lider: 0, worker: 0, subagente: 0 } });

export function sumarUso(u: UsoTokens, rol: string, tokens: number): void {
  u.tokens += tokens;
  if (rol === "lider" || rol === "worker" || rol === "subagente") u.porRol[rol] += tokens;
}

/**
 * Lo gastado en los últimos `dias`, repartido por dueño (`duenoDe` traduce el proyecto del historial; null: chat suelto, clave "").
 * `parte` queda calculada sobre el total.
 */
export function repartirUso(filas: readonly FilaUso[], hoy: string, dias: number, duenoDe: (proyecto: string) => string | null): Map<string, UsoTokens> {
  const r = new Map<string, UsoTokens>();
  let total = 0;
  for (const [d, proyecto, rol, tokens] of filas) {
    const hace = diasEntre(d, hoy);
    if (!(hace >= 0 && hace < dias)) continue;
    const k = duenoDe(proyecto) ?? "";
    let u = r.get(k);
    if (!u) r.set(k, (u = usoVacio()));
    sumarUso(u, rol, tokens);
    total += tokens;
  }
  for (const u of r.values()) u.parte = total ? u.tokens / total : 0;
  return r;
}
