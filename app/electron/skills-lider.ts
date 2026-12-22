// Las skills que un líder de Claude casi no usa van en «sólo nombre» (`skillOverrides: "name-only"`): Claude sigue viendo cómo se llaman y
// las puede cargar con la herramienta Skill (y la persona con `/nombre`); lo que no viaja es la descripción, que pesa en el primer pedido,
// en cada relectura y otra vez después de compactar. Cuáles son sale del uso real de los líderes en los últimos 30 días, que ya indexa el
// registro histórico (historial.ts: nombres y cantidades, nunca texto): las que se listaron en al menos `SESIONES_MINIMAS` sesiones y se
// usaron menos de `minimo_usos` veces. Sin ese dato (una instalación nueva, una skill recién instalada) no se toca nada.
// - El resumen del uso vive en `$HILOS_STATE/skills-uso.json` y se rehace de fondo una vez por día (`refrescarUsoSkills`): lanzar no espera.
// - La elección de cada chat se fija al lanzarlo por primera vez (`Guardado.skillsNombre`): todas sus vueltas llevan la misma lista.
// - La persona manda, en `<config de trama>/skills-lider.json` (todas las claves son opcionales):
//     { "activo": true, "minimo_usos": 3, "completas": ["una-skill"], "solo_nombre": ["otra"] }
//   `activo: false` deja todas enteras; `completas` nunca se recortan; `solo_nombre` se recortan siempre.
// - No llega a las skills de plugins (Claude Code no les aplica `skillOverrides`). Lo apagado en Trama sigue apagado y lo que la persona
//   puso en `skillOverrides` de sus settings no se pisa. Node puro: los tests pasan las carpetas.
import { mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { configTrama } from "./rutas.ts";
import { nombreBien, nombresSkills, PREFIJO_CLAUDEAI } from "./skills-nombres.ts";

export const DIAS_USO = 30;
export const MINIMO_USOS = 3;
/** Con menos sesiones que éstas en las que se listó, no se sabe si se usa. */
export const SESIONES_MINIMAS = 10;
const DIA_MS = 86_400_000;
/** Cuánto se espera para volver a preguntar si la consulta falló o no dijo nada (reindexa el historial: no se repite a cada rato). */
const REINTENTO_MS = 3_600_000;

/** Por skill, en cuántas sesiones de líder se listó y cuántas veces se usó (herramienta Skill y `/comando`). */
export type UsoSkills = { version: 1; skills: Record<string, [sesiones: number, usos: number]> };
export type ConfigSkillsLider = { activo: boolean; minimoUsos: number; completas: string[]; soloNombre: string[] };

export const archivoUsoSkills = (estado: string) => path.join(estado, "skills-uso.json");
export const archivoConfigSkills = (dir = configTrama()) => path.join(dir, "skills-lider.json");

const objeto = (x: unknown): Record<string, unknown> => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : {});
const leerJson = (f: string): Record<string, unknown> => {
  try {
    return objeto(JSON.parse(readFileSync(f, "utf8")));
  } catch {
    return {};
  }
};
const orden = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export function leerConfigSkills(dir = configTrama()): ConfigSkillsLider {
  const o = leerJson(archivoConfigSkills(dir));
  const n = o.minimo_usos;
  return {
    activo: o.activo !== false,
    minimoUsos: typeof n === "number" && Number.isFinite(n) && n >= 0 ? Math.floor(n) : MINIMO_USOS,
    completas: nombresSkills(o.completas),
    soloNombre: nombresSkills(o.solo_nombre),
  };
}

/** De una consulta del historial (`ultimos(30, "lider")`) al resumen. `null`: no dice nada (error, sin sesiones). */
export function usoDeConsulta(c: unknown): UsoSkills | null {
  const q = objeto(c);
  if (q.error || !Array.isArray(q.piezas) || !(Number(q.sesiones) > 0)) return null;
  const comandos = objeto(q.comandos);
  const piezas = (q.piezas as unknown[]).map(objeto).filter((p) => p.clase === "skill" && nombreBien(p.nombre));
  const usos = new Map(piezas.map((p) => [p.nombre as string, Number(p.usos) || 0]));
  const veces = (n: string) => (usos.get(n) ?? 0) + (Number(comandos[n]) || 0);
  const skills: UsoSkills["skills"] = {};
  for (const n of [...usos.keys()].sort(orden)) {
    const sesiones = Number(piezas.find((p) => p.nombre === n)?.sesiones) || 0;
    // Una de claude.ai también se invoca por su nombre corto.
    skills[n] = [sesiones, veces(n) + (n.startsWith(PREFIJO_CLAUDEAI) ? veces(n.slice(PREFIJO_CLAUDEAI.length)) : 0)];
  }
  return { version: 1, skills };
}

export function leerUsoSkills(estado: string): UsoSkills | null {
  const o = leerJson(archivoUsoSkills(estado));
  if (o.version !== 1) return null;
  const skills: UsoSkills["skills"] = {};
  for (const [n, v] of Object.entries(objeto(o.skills))) if (nombreBien(n) && Array.isArray(v) && v.every((x) => typeof x === "number")) skills[n] = [v[0] as number, v[1] as number];
  return { version: 1, skills };
}

/** Las que casi no se usan. Las de plugins (`plugin:skill`) no entran: Claude Code no les aplica el recorte. */
export function pocoUsadas(uso: UsoSkills | null, minimo = MINIMO_USOS): string[] {
  if (!uso) return [];
  return nombresSkills(
    Object.entries(uso.skills)
      .filter(([n, [sesiones, usos]]) => (!n.includes(":") || n.startsWith(PREFIJO_CLAUDEAI)) && sesiones >= SESIONES_MINIMAS && usos < minimo)
      .map(([n]) => n),
  );
}

/** Los settings de Claude Code que valen para un chat en `cwd`: los de la persona (`config`), los del proyecto y los locales. */
export const ajustesDeClaude = (config: string, cwd: string): string[] => [
  path.join(config, "settings.json"),
  path.join(cwd, ".claude", "settings.json"),
  path.join(cwd, ".claude", "settings.local.json"),
];

/** Las que la persona ya decidió en esos settings (`--settings` los pisaría). */
const decididas = (archivos: readonly string[]) => new Set(archivos.flatMap((f) => Object.keys(objeto(leerJson(f).skillOverrides))));

/**
 * Lo que va en «sólo nombre» para un chat. `fijadas`: la elección de su primer lanzamiento, si ya la tiene; `fijar`: la que hay que guardar
 * (`undefined` si todavía no hay dato). `ajustes`: los settings que mandan (`ajustesDeClaude`).
 */
export function skillsDeLider(o: { fijadas?: readonly string[]; estado: string; dir?: string; ajustes?: readonly string[] }): { fijar?: string[]; soloNombre: string[] } {
  const cfg = leerConfigSkills(o.dir);
  if (!cfg.activo) return { ...(o.fijadas ? { fijar: [...o.fijadas] } : {}), soloNombre: [] };
  const uso = o.fijadas ? null : leerUsoSkills(o.estado);
  const fijar = o.fijadas ? [...o.fijadas] : uso ? pocoUsadas(uso, cfg.minimoUsos) : undefined;
  const fuera = new Set([...cfg.completas, ...decididas(o.ajustes ?? [])]);
  return { ...(fijar ? { fijar } : {}), soloNombre: nombresSkills([...(fijar ?? []), ...cfg.soloNombre]).filter((n) => !fuera.has(n)) };
}

let refrescando: Promise<boolean> | null = null;
/** Por carpeta de estado, cuándo se preguntó por última vez sin poder escribir el resumen. */
const enVano = new Map<string, number>();

/**
 * Rehace el resumen del uso si tiene más de un día. Una sola pasada a la vez; si el historial no contesta bien (o no hubo sesiones), queda
 * el de antes y no se vuelve a preguntar por una hora.
 */
export function refrescarUsoSkills(historial: { ultimos(dias: unknown, rol: unknown): Promise<unknown> }, estado: string, ahora = Date.now()): Promise<boolean> {
  const f = archivoUsoSkills(estado);
  try {
    if (ahora - statSync(f).mtimeMs < DIA_MS) return Promise.resolve(false);
  } catch {
    /* no estaba */
  }
  const intento = enVano.get(estado);
  if (intento !== undefined && Math.abs(ahora - intento) < REINTENTO_MS) return Promise.resolve(false);
  refrescando ??= (async () => {
    enVano.set(estado, ahora);
    const uso = usoDeConsulta(await historial.ultimos(DIAS_USO, "lider"));
    if (!uso) return false;
    mkdirSync(estado, { recursive: true });
    const tmp = `${f}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify(uso) + "\n");
    renameSync(tmp, f);
    enVano.delete(estado);
    return true;
  })().finally(() => {
    refrescando = null;
  });
  return refrescando;
}
