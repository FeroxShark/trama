// La limpieza de worktrees y ramas viejos de `pa` (`pa --limpiar`, motor/bin/pa y electron/cli/pa/limpiar.ts) vista desde la app:
// Ajustes > Proyectos muestra qué se quitaría (`--ver --json`), pide confirmación y lo aplica (`--si`). Además, si la persona dijo que sí, corre sola una vez por semana, de
// fondo y sin la PC cargada (`--fondo`): lo mismo que el botón y, aparte, comprimir las conversaciones viejas de los workers (`pa --comprimir`,
// cli/pa/comprimir.ts). Hasta que conteste el aviso de la barra (barra/AvisoLimpieza.tsx) no
// corre nada. Cada cosa tiene su interruptor y queda anotado cómo le fue. Node puro: `pa` entra por `correr`, así se prueba con uno falso.
// Lo seguro lo decide `pa` (puestos libres, sin trabajo sin integrar, ramas ya enteras en main); acá sólo se piden los días.
import { errorT } from "./errores.ts";

export const LIMPIEZA_DIAS_DEFAULT = 7;
export const LIMPIEZA_DIAS_MIN = 1;
export const LIMPIEZA_DIAS_MAX = 365;

/**
 * Lo que el usuario deja dicho: si la pasada semanal limpia worktrees y ramas (`auto`, desde cuántos `dias` de antigüedad) y si comprime las
 * conversaciones de los workers (`comprimir`). `contestado`: ya dijo que sí o que no; mientras sea falso no corre ninguna de las dos.
 */
export type ConfigLimpieza = { auto: boolean; dias: number; comprimir: boolean; contestado: boolean };
export const CONFIG_LIMPIEZA_DEFAULT: ConfigLimpieza = { auto: false, dias: LIMPIEZA_DIAS_DEFAULT, comprimir: false, contestado: false };

export type BuildViejo = { puesto: string; dir: string; bytes: number };
/** `archivos`: los que git ignora y no puso `pa`, que se van con él; `masArchivos`: hay más que ésos. */
export type WorktreeViejo = { puesto: string; dias: number; bytes: number; archivos?: string[]; masArchivos?: true };
export type RamaVieja = { proyecto: string; rama: string; dias: number; commits: number };
/** Lo que dice `pa --limpiar --json`: lo que se quitaría (`aplicado: false`) o lo que se quitó. */
export type PlanLimpieza = {
  dias: number;
  aplicado: boolean;
  enUso: string[];
  builds: BuildViejo[];
  worktrees: WorktreeViejo[];
  ramas: RamaVieja[];
  bytes: number;
};
export type Corrida = (args: string[]) => Promise<{ rc: number; out: string; dijo: string }>;

/** Días válidos: entero de 1 a 365. `null` si no vale. */
export function diasLimpieza(x: unknown): number | null {
  const n = typeof x === "string" && /^[0-9]+$/.test(x) ? Number(x) : x;
  return typeof n === "number" && Number.isInteger(n) && n >= LIMPIEZA_DIAS_MIN && n <= LIMPIEZA_DIAS_MAX ? n : null;
}

/** La config que se guarda a partir de lo que mande la página: lo que no vale se ignora (queda lo que había). Elegir una de las dos es contestar, y al
 *  contestar por primera vez la que no se eligió queda apagada: nada arranca solo sin que se lo haya elegido. */
export function configLimpieza(actual: ConfigLimpieza, cambio: unknown): ConfigLimpieza {
  const c = (cambio && typeof cambio === "object" ? cambio : {}) as { auto?: unknown; dias?: unknown; comprimir?: unknown };
  const elige = typeof c.auto === "boolean" || typeof c.comprimir === "boolean";
  const habia = elige && !actual.contestado ? { auto: false, comprimir: false } : actual;
  return {
    auto: typeof c.auto === "boolean" ? c.auto : habia.auto,
    dias: diasLimpieza(c.dias) ?? actual.dias,
    comprimir: typeof c.comprimir === "boolean" ? c.comprimir : habia.comprimir,
    contestado: actual.contestado || elige,
  };
}

/**
 * Lo que quedó guardado en las preferencias. Lo de una versión que todavía no preguntaba (sin `contestado`): quien tenía la limpieza apagada ya
 * dijo que no, y vale para las dos cosas; a quien la tenía prendida se le pregunta, porque ahora además comprime.
 */
export function limpiezaGuardada(j: unknown): ConfigLimpieza {
  const c = configLimpieza(CONFIG_LIMPIEZA_DEFAULT, j);
  const dicho = (j as { contestado?: unknown } | null)?.contestado;
  return typeof dicho === "boolean" ? { ...c, contestado: dicho } : { ...c, comprimir: false, contestado: !c.auto };
}

const lista = <T>(x: unknown, ok: (f: Record<string, unknown>) => T | null): T[] =>
  Array.isArray(x) ? x.flatMap((f) => (f && typeof f === "object" ? [ok(f as Record<string, unknown>)] : [])).filter((f): f is T => f !== null) : [];
const txt = (x: unknown) => (typeof x === "string" ? x : null);
const num = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : null);

const archivosDe = (f: Record<string, unknown>): Pick<WorktreeViejo, "archivos" | "masArchivos"> => {
  const archivos = Array.isArray(f.archivos) ? f.archivos.filter((x): x is string => typeof x === "string") : [];
  return archivos.length ? { archivos, ...(f.masArchivos === true ? { masArchivos: true as const } : null) } : {};
};

/** El JSON de `pa --limpiar --json` → un plan con los tipos comprobados. Rechaza si no es lo que `pa` dice que da. */
export function planDe(salida: string): PlanLimpieza {
  let j: Record<string, unknown>;
  try {
    j = JSON.parse(salida.trim().split("\n").pop() ?? "");
  } catch {
    throw errorT("main.limpiezaSalida");
  }
  if (!j || typeof j !== "object" || num(j.dias) === null) throw errorT("main.limpiezaSalida");
  return {
    dias: j.dias as number,
    aplicado: j.aplicado === true,
    enUso: Array.isArray(j.enUso) ? j.enUso.filter((x): x is string => typeof x === "string") : [],
    builds: lista(j.builds, (f) => (txt(f.puesto) !== null && txt(f.dir) !== null && num(f.bytes) !== null ? { puesto: f.puesto as string, dir: f.dir as string, bytes: f.bytes as number } : null)),
    worktrees: lista(j.worktrees, (f) => (txt(f.puesto) !== null && num(f.dias) !== null && num(f.bytes) !== null ? { puesto: f.puesto as string, dias: f.dias as number, bytes: f.bytes as number, ...archivosDe(f) } : null)),
    ramas: lista(j.ramas, (f) =>
      txt(f.proyecto) !== null && txt(f.rama) !== null && num(f.dias) !== null && num(f.commits) !== null
        ? { proyecto: f.proyecto as string, rama: f.rama as string, dias: f.dias as number, commits: f.commits as number }
        : null,
    ),
    bytes: num(j.bytes) ?? 0,
  };
}

/** Los argumentos de `pa`: `ver` no toca nada; `aplicar` quita lo que `ver` mostraba. Siempre con los días explícitos y por JSON. */
export const argvLimpieza = (modo: "ver" | "aplicar", dias: number): string[] => ["--limpiar", modo === "ver" ? "--ver" : "--si", "--dias", String(dias), "--json"];

async function pedir(correr: Corrida, modo: "ver" | "aplicar", dias: unknown): Promise<PlanLimpieza> {
  const d = diasLimpieza(dias);
  if (d === null) throw errorT("main.limpiezaDias", { min: LIMPIEZA_DIAS_MIN, max: LIMPIEZA_DIAS_MAX });
  const r = await correr(argvLimpieza(modo, d));
  if (r.rc !== 0) throw new Error(r.dijo || `pa --limpiar: salió ${r.rc}`);
  return planDe(r.out);
}

/** Qué quitaría `pa --limpiar` con esa antigüedad, sin tocar nada. */
export const verLimpieza = (correr: Corrida, dias: unknown) => pedir(correr, "ver", dias);
/** Lo quita. La página lo pide después de mostrar la lista y de que el usuario confirme. */
export const aplicarLimpieza = (correr: Corrida, dias: unknown) => pedir(correr, "aplicar", dias);

export const hayAlgo = (p: PlanLimpieza) => p.builds.length + p.worktrees.length + p.ramas.length > 0;

// ---------------------------------------------------------------- la pasada semanal

/** Cómo le fue a una de las dos tareas. `t`: cuándo terminó; `n` y `bytes`: cuántas cosas y cuánto liberó. */
export type UltimaTarea = {
  t: number;
  n: number;
  bytes: number;
  /** La PC se cargó en el medio: sigue en la próxima vuelta, sin esperar una semana. */
  aMedias?: true;
  /** Cuántas no se pudieron hacer; quedaron como estaban. */
  fallos?: number;
  /** Falló, con lo que dijo `pa`. Se reintenta al día siguiente. */
  error?: string;
};
export type UltimaLimpieza = { worktrees?: UltimaTarea; comprimir?: UltimaTarea };

export const SEMANA_MS = 7 * 86_400_000;
const REINTENTO_MS = 86_400_000;

/** ¿Le toca? Nunca corrió, quedó a medias, falló hace un día o terminó hace una semana. Un reloj atrasado (una fecha del futuro) no la frena. */
export const leToca = (u: UltimaTarea | undefined, ahora: number): boolean => !u || !!u.aMedias || u.t > ahora || ahora - u.t >= (u.error ? REINTENTO_MS : SEMANA_MS);

/** Lo guardado de la última pasada, con los tipos comprobados. */
export function ultimaDe(texto: string | null): UltimaLimpieza {
  let j: Record<string, unknown> | null = null;
  try {
    j = JSON.parse(texto ?? "") as Record<string, unknown> | null;
  } catch {
    /* todavía no hay, o está roto: como si nunca hubiera corrido */
  }
  const r: UltimaLimpieza = {};
  for (const k of ["worktrees", "comprimir"] as const) {
    const x = j?.[k] as Record<string, unknown> | undefined;
    if (!x || typeof x !== "object" || num(x.t) === null) continue;
    r[k] = { t: x.t as number, n: num(x.n) ?? 0, bytes: num(x.bytes) ?? 0, ...(x.aMedias === true ? { aMedias: true as const } : null), ...(num(x.fallos) ? { fallos: x.fallos as number } : null), ...(txt(x.error) ? { error: x.error as string } : null) };
  }
  return r;
}

type Hecho = { n: number; bytes: number; cortado: boolean; fallos?: number };
/** Lo que dice `pa --comprimir --json`: cuántos comprimió, cuánto liberó y cuántos no pudo. */
function comprimidoDe(salida: string): Hecho {
  const j = JSON.parse(salida.trim().split("\n").pop() ?? "") as Record<string, unknown>;
  if (num(j?.archivos) === null) throw errorT("main.limpiezaSalida");
  return { n: j.archivos as number, bytes: Math.max(0, (num(j.antes) ?? 0) - (num(j.despues) ?? 0)), cortado: j.cortado === "carga", fallos: num(j.fallos) ?? 0 };
}
function limpiadoDe(salida: string): Hecho {
  const p = planDe(salida);
  const cortado = (JSON.parse(salida.trim().split("\n").pop() ?? "") as { cortado?: unknown }).cortado === "carga";
  return { n: p.builds.length + p.worktrees.length + p.ramas.length, bytes: p.bytes, cortado };
}

/**
 * Una vuelta del reloj: si la persona todavía no contestó el aviso, nada. Si no, corre cada tarea prendida a la que le toque, de a una, y anota cómo le fue.
 * La config se relee antes de cada una: la primera puede tardar horas y en el medio pudieron apagar la otra. Con la PC cargada `pa` no hace nada y se
 * vuelve a probar en la próxima vuelta. Nunca rechaza por una tarea que falla.
 */
export async function pasadaSemanal(d: {
  config: () => Promise<ConfigLimpieza>;
  correr: Corrida;
  leer: () => Promise<string | null>;
  guardar: (texto: string) => Promise<void>;
  ahora?: () => number;
}): Promise<UltimaLimpieza> {
  const ahora = d.ahora ?? Date.now;
  let u = ultimaDe(await d.leer());
  const tarea = async (k: keyof UltimaLimpieza, prendida: (c: ConfigLimpieza) => boolean, argv: (c: ConfigLimpieza) => string[], leer: (salida: string) => Hecho) => {
    const cfg = await d.config();
    const antes = u[k];
    if (!cfg.contestado || !prendida(cfg) || !leToca(antes, ahora())) return;
    const args = argv(cfg);
    let queda: UltimaTarea;
    try {
      const r = await d.correr(args);
      if (r.rc !== 0) throw new Error(r.dijo || `pa ${args[0]}: salió ${r.rc}`);
      const x = leer(r.out);
      if (x.cortado && !x.n) return; // no llegó a hacer nada
      const suma = antes?.aMedias ? antes : { n: 0, bytes: 0 };
      queda = { t: ahora(), n: suma.n + x.n, bytes: suma.bytes + x.bytes, ...(x.cortado ? { aMedias: true as const } : null), ...(x.fallos ? { fallos: x.fallos } : null) };
    } catch (e) {
      queda = { t: ahora(), n: 0, bytes: 0, error: (e instanceof Error ? e.message : String(e)).slice(0, 300) };
    }
    u = { ...u, [k]: queda };
    await d.guardar(JSON.stringify(u));
  };
  await tarea("worktrees", (c) => c.auto, (c) => [...argvLimpieza("aplicar", c.dias), "--fondo"], limpiadoDe);
  await tarea("comprimir", (c) => c.comprimir, () => ["--comprimir", "--si", "--json", "--fondo"], comprimidoDe);
  return u;
}

/** Cada cuánto se mira si toca (la primera, a los 3 minutos de abrir la app: no compite con el arranque). */
export const PRIMERA_PASADA_MS = 3 * 60_000;
export const CADA_PASADA_MS = 3600_000;
/** Lo más que puede tardar una tarea de fondo: va con la prioridad más baja y puede haber mucho acumulado. */
export const TOPE_FONDO_MS = 2 * 3600_000;

/** Arma el reloj de la pasada automática. Devuelve cómo pararlo. `pasada` es lo que se corre cada vez (ya mira si está prendida). */
export function programarPasadas(pasada: () => Promise<unknown>, o: { primera?: number; cada?: number } = {}): () => void {
  let t: NodeJS.Timeout | null = null;
  let parado = false;
  const siguiente = (ms: number) => {
    if (parado) return;
    t = setTimeout(() => {
      void pasada().catch(() => {}).finally(() => siguiente(o.cada ?? CADA_PASADA_MS));
    }, ms);
    t.unref?.();
  };
  siguiente(o.primera ?? PRIMERA_PASADA_MS);
  return () => {
    parado = true;
    if (t) clearTimeout(t);
  };
}
