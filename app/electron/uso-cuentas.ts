// El uso de las cuentas agregadas de Claude (`~/.config/trama/cuentas.json`, proveedor `claude`): ninguna statusline lo deja si la
// persona no abre una sesión interactiva con esa cuenta (en Windows casi nunca), así que la app lo pide por `get_usage` y lo guarda
// donde `reparto --cupos` lo lee: `<PA_STATE>/cuentas/<id>/uso.json`. Node puro.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { sesionClaudeVencida } from "./credenciales-claude.ts";
import { caminoDe, homeDe, plataformaActual, type Plataforma } from "./rutas.ts";
import { hayTranscriptSync } from "./transcript-zst.ts";
import type { Lectura } from "./uso.ts";

type Env = Record<string, string | undefined>;
export type CuentaClaude = { id: string; dir: string };

const ID_OK = /^[a-z0-9][a-z0-9-]{0,39}$/;

/** ¿Sirve como id de cuenta (`claude`, la de siempre, incluida)? */
export const esIdCuenta = (v: unknown): v is string => typeof v === "string" && ID_OK.test(v);

/** `cuentas.json`: `TRAMA_CUENTAS`, o `~/.config/trama/cuentas.json` (también en Windows: es donde lo escribe `cuentas`). */
export const archivoCuentas = (env: Env = process.env, home = homeDe(env), plat: Plataforma = plataformaActual()): string =>
  env.TRAMA_CUENTAS || caminoDe(plat).join(env.TRAMA_CUENTAS_HOME || home, ".config", "trama", "cuentas.json");

/** Las cuentas agregadas de Claude con su carpeta (`dir` del archivo, o `cuentas/<id>` junto a él). */
export function cuentasClaude(env: Env = process.env, home = homeDe(env), plat: Plataforma = plataformaActual(), leer: (f: string) => string = (f) => readFileSync(f, "utf8")): CuentaClaude[] {
  const c = caminoDe(plat);
  const archivo = archivoCuentas(env, home, plat);
  let lista: unknown;
  try {
    lista = (JSON.parse(leer(archivo)) as { cuentas?: unknown }).cuentas;
  } catch {
    return [];
  }
  if (!Array.isArray(lista)) return [];
  const vistas = new Set<string>();
  const res: CuentaClaude[] = [];
  for (const x of lista) {
    const o = (x ?? {}) as Record<string, unknown>;
    if (o.proveedor !== "claude" || typeof o.id !== "string" || !ID_OK.test(o.id) || o.id === "claude" || vistas.has(o.id)) continue;
    vistas.add(o.id);
    const dir = typeof o.dir === "string" && o.dir ? o.dir.replace(/^~(?=[\\/]|$)/, home) : c.join(c.dirname(archivo), "cuentas", o.id);
    res.push({ id: o.id, dir: c.resolve(dir) });
  }
  return res;
}

/**
 * La cuenta agregada de Claude que la persona dejó como la que se usa primero (`cuentas preferir`, `preferidas.claude` de cuentas.json), si
 * existe; `undefined`: la de siempre. La siguen los chats nuevos, los workers y los chats que ya existen (`cuentaQueToca`).
 */
export function preferidaClaude(env: Env = process.env, home = homeDe(env), plat: Plataforma = plataformaActual(), leer: (f: string) => string = (f) => readFileSync(f, "utf8")): string | undefined {
  try {
    const p = (JSON.parse(leer(archivoCuentas(env, home, plat))) as { preferidas?: { claude?: unknown } | null }).preferidas?.claude;
    return typeof p === "string" && cuentasClaude(env, home, plat, leer).some((c) => c.id === p) ? p : undefined;
  } catch {
    return undefined;
  }
}

/** Lo que `reparto` lee de `cuentas/<id>/uso.json` (`pct` 0..100, `resets_at` y `ts` en epoch s). */
export function usoParaReparto(l: Lectura): {
  version: 1;
  five_hour?: { pct: number; resets_at: number | null; ts: number };
  seven_day?: { pct: number; resets_at: number | null; ts: number };
  por_modelo?: { modelo: string; pct: number; resets_at: number | null; ts: number }[];
} {
  const v = (x: Lectura["five_hour"]) => (x ? { pct: x.pct, resets_at: x.resets_at, ts: x.ts } : undefined);
  const f = v(l.five_hour);
  const s = v(l.seven_day);
  // Los límites por modelo (Fable…) van sólo si la lectura los trajo: sin ellos el archivo queda como siempre.
  const pm = (l.por_modelo ?? []).map((x) => ({ modelo: x.modelo, pct: x.pct, resets_at: x.resets_at, ts: x.ts }));
  return { version: 1, ...(f ? { five_hour: f } : {}), ...(s ? { seven_day: s } : {}), ...(pm.length ? { por_modelo: pm } : {}) };
}

/** `<estado de pa>/cuentas/<id>/uso.json`. */
export const archivoUsoCuenta = (paState: string, id: string, plat: Plataforma = plataformaActual()): string => caminoDe(plat).join(paState, "cuentas", id, "uso.json");

/** El entorno de un `claude` de esa cuenta: su carpeta y sin claves de API que le tapen el login. */
export function entornoCuenta(env: NodeJS.ProcessEnv, dir: string, plat: Plataforma = plataformaActual()): NodeJS.ProcessEnv {
  const e: NodeJS.ProcessEnv = { ...env };
  const sacar = ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_BASE_URL", "CLAUDE_CONFIG_DIR"];
  // En Windows las variables no distinguen mayúsculas, pero esta copia del entorno sí: se sacan escritas como estén.
  for (const k of Object.keys(e)) if (sacar.includes(plat === "win32" ? k.toUpperCase() : k)) delete e[k];
  e.CLAUDE_CONFIG_DIR = dir;
  return e;
}

/** ¿La carpeta de Claude `dir` ve la conversación `sid`? Mira `projects/<carpeta>/<sid>.jsonl` (o su comprimido). */
export function veConversacion(dir: string, sid: string, plat: Plataforma = plataformaActual()): boolean {
  const c = caminoDe(plat);
  try {
    const proyectos = c.join(dir, "projects");
    return readdirSync(proyectos).some((p) => hayTranscriptSync(c.join(proyectos, p, `${sid}.jsonl`)));
  } catch {
    return false; // sin projects
  }
}

/** Por qué un chat no puede pasar a la cuenta principal. */
export type CuentaTrabada = "sinSesion" | "sinConversacion";

/** Lo que se mira del disco (se inyecta para probar Windows desde Linux). De las credenciales, sólo si están y si la sesión venció. */
export type DiscoCuentas = { leer: (f: string) => string; existe: (f: string) => boolean; vencida: (dir: string, env?: Env) => boolean; ve: (dir: string, sid: string) => boolean };

/**
 * ¿Con qué cuenta tiene que salir el próximo mensaje de un chat? Uno al que la persona le eligió la cuenta a mano (`aMano`) queda con la
 * suya; el resto sigue a la principal de ahora (`cuentas preferir`, que sólo la escribe la persona: nunca se cambia por el cupo). Si
 * la principal no puede seguir la conversación (sin iniciar sesión o vencida, o su carpeta no la ve), se queda con la que tenía y `trabada` dice por qué.
 * `sids`: las sesiones que el chat retoma. `cuenta` y el resultado: `undefined` es la de siempre.
 */
export function cuentaQueToca(
  x: { cuenta: string | undefined; aMano: boolean; sids: readonly string[] },
  env: Env = process.env,
  home = homeDe(env),
  plat: Plataforma = plataformaActual(),
  disco: Partial<DiscoCuentas> = {},
): { cuenta: string | undefined; trabada?: CuentaTrabada } {
  if (x.aMano) return { cuenta: x.cuenta };
  const leer = disco.leer ?? ((f: string) => readFileSync(f, "utf8"));
  const existe = disco.existe ?? existsSync;
  const vencida = disco.vencida ?? sesionClaudeVencida;
  const ve = disco.ve ?? ((dir: string, sid: string) => veConversacion(dir, sid, plat));
  const principal = preferidaClaude(env, home, plat, leer);
  if (principal === x.cuenta) return { cuenta: x.cuenta };
  const c = caminoDe(plat);
  const agregadas = cuentasClaude(env, home, plat, leer);
  const siempre = env.CLAUDE_CONFIG_DIR || c.join(home, ".claude");
  const nueva = agregadas.find((a) => a.id === principal);
  if (nueva ? !existe(c.join(nueva.dir, ".credentials.json")) || vencida(nueva.dir) : vencida(siempre, env)) return { cuenta: x.cuenta, trabada: "sinSesion" };
  const antes = agregadas.find((a) => a.id === x.cuenta)?.dir ?? siempre;
  const despues = nueva?.dir ?? siempre;
  if (x.sids.some((sid) => ve(antes, sid) && !ve(despues, sid))) return { cuenta: x.cuenta, trabada: "sinConversacion" };
  return { cuenta: principal };
}

/**
 * ¿Con qué cuenta de Claude está la conversación `sid`? Mira `projects/<carpeta>/<sid>.jsonl` (o su comprimido) en la de siempre (`<home>/.claude`) y en
 * cada agregada. Devuelve `"claude"` (la de siempre) o el id de la agregada que la tiene; `null` si ninguna. Si la tienen varias, la
 * primera de las que no son `excepto` (`undefined` o `""`: la de siempre). Sirve cuando `--resume` dice «No conversation found»: la conversación quedó en la carpeta propia
 * de otra cuenta (en Windows, de antes de que `projects` se compartiera).
 */
export function cuentaConConversacion(sid: string, cuentas: CuentaClaude[], home: string, excepto: string, plat: Plataforma = plataformaActual()): string | null {
  const candidatas: [string, string][] = [["claude", caminoDe(plat).join(home, ".claude")], ...cuentas.map((x): [string, string] => [x.id, x.dir])];
  return candidatas.find(([id, dir]) => id !== excepto && veConversacion(dir, sid, plat))?.[0] ?? null;
}
