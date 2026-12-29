// Qué archivos ve quien pide desde lejos (el celular, otra máquina): el ÚNICO lugar donde se decide. La ventana de la PC no pasa por acá.
// Se niega por defecto. Se ve: lo que no está oculto en la carpeta personal, los proyectos del registry, lo temporal, la lista corta
// de `permitidas` y lo que de Claude y de Trama se muestra en el chat (`deClaude`, `imagenDeGemini`). Todo se decide con la ruta real (enlaces resueltos), y la lista de secretos (archivos-secretos.ts) vale encima.
import { access, readdir, realpath, stat } from "node:fs/promises";
import os from "node:os";
import { carpetasDeCuentas, esSecreto } from "./archivos-secretos.ts";
import { carpetaSkillsDe } from "./cli/pa/skills-motores.ts";
import { esCarpetaDeSistema } from "./proyectos-auto.ts";
import { raizWorktrees } from "./cli/pa/worktrees.ts";
import { registro } from "./registro.ts";
import { caminoDe, estadoHilos, estadoPa, homeDe, plataformaActual, registroProyectos, type Plataforma } from "./rutas.ts";

type Env = Record<string, string | undefined>;

export type Zona = {
  plat: Plataforma;
  home: string;
  /** Carpetas que se ven enteras (también lo oculto de adentro): la lista corta y los proyectos. Ya resueltas. */
  libres: string[];
  /** Las carpetas de caché (`~/.cache`, `XDG_CACHE_HOME`): de adentro, sólo lo de `CACHE_PROPIA`. Ahí viven las de los navegadores. */
  caches: string[];
  /** Las carpetas de archivos temporales. */
  tmps: string[];
  /** Las carpetas de Claude (`~/.claude` y las de las cuentas agregadas): de adentro, sólo lo de `deClaude`. */
  claudes: string[];
  /** El estado de Trama: de adentro, los adjuntos (en `libres`) y las imágenes de `imagenDeGemini`. */
  hilos: string;
  real: (ruta: string) => Promise<string>;
};

/** `chats`: las carpetas de trabajo de los chats abiertos, que cuentan como un proyecto más (con más frenos: `chatCerrado`). */
export type OpcionesZona = { env?: Env; home?: string; plat?: Plataforma; registry?: string; tmps?: string[]; chats?: string[]; real?: (ruta: string) => Promise<string> };

/** Las carpetas de Claude: la principal, la de `CLAUDE_CONFIG_DIR` y las de las cuentas agregadas. */
function carpetasClaude(env: Env, home: string, plat: Plataforma): string[] {
  const propias = [caminoDe(plat).join(home, ".claude"), env.CLAUDE_CONFIG_DIR];
  return [...propias, ...carpetasDeCuentas({ env, home }).filter((c) => c.proveedor === "claude").map((c) => c.dir)].filter((d): d is string => !!d);
}

/**
 * La lista corta: lo de una carpeta oculta que igual se ve desde lejos. Planes, skills, imágenes pegadas y CLAUDE.md de Claude (también
 * de las cuentas agregadas), las carpetas de skills que Trama arma para los otros motores, el `brain/` de Antigravity, las imágenes que
 * genera Codex, los adjuntos de Trama, y los datos y worktrees de `pa`. La configuración de Trama NO va: tiene claves y las
 * carpetas enteras de las cuentas.
 */
function permitidas(env: Env, home: string, plat: Plataforma): string[] {
  const p = caminoDe(plat);
  const cuentas = carpetasDeCuentas({ env, home });
  const de = (proveedor: string, propia: (string | undefined)[], ...adentro: string[][]) =>
    [...propia, ...cuentas.filter((c) => c.proveedor === proveedor).map((c) => c.dir)].flatMap((d) => (d ? adentro.map((a) => p.join(d, ...a)) : []));
  const brain = [".gemini", "antigravity-cli", "brain"];
  return [
    ...carpetasClaude(env, home, plat).flatMap((d) => ["plans", "skills", "image-cache", "CLAUDE.md"].map((x) => p.join(d, x))),
    ...(["agy", "codex", "opencode"] as const).map((m) => carpetaSkillsDe(m, env, home, plat)),
    ...de("google", [home], brain),
    ...de("chatgpt", [p.join(home, ".codex"), env.CODEX_HOME], ["generated_images"]),
    ...(env.HILOS_AGY_BRAIN ? [env.HILOS_AGY_BRAIN] : []),
    p.join(estadoHilos(env, home, plat), "adjuntos"),
    estadoPa(env, home, plat),
    // En Windows los worktrees de `pa` no viven adentro de su estado.
    raizWorktrees({ plat, env, home, state: estadoPa(env, home, plat) }),
  ];
}

/** Las subcarpetas de la caché donde dejan cosas Trama y `pa` (encargos, capturas, pruebas). El resto se ve sólo si el chat la nombró. */
const CACHE_PROPIA = /^((trama|pa)(-.*)?|capturas)$/;

/** Las skills que son un enlace a otra carpeta (así las instala mucha gente): la carpeta a la que llevan, si tiene un `SKILL.md`. */
async function skillsEnlazadas(carpetas: string[], plat: Plataforma, real: (r: string) => Promise<string>): Promise<string[]> {
  const p = caminoDe(plat);
  const una = async (dir: string): Promise<string[]> => {
    const entradas = await readdir(dir, { withFileTypes: true }).catch(() => []);
    const destinos = entradas.filter((e) => e.isSymbolicLink()).map(async (e) => {
      const destino = await real(p.join(dir, e.name)).catch(() => null);
      return destino && (await access(p.join(destino, "SKILL.md")).then(() => true, () => false)) ? destino : null;
    });
    return (await Promise.all(destinos)).filter((d): d is string => d !== null);
  };
  return (await Promise.all(carpetas.map(una))).flat();
}

/** De una carpeta de Claude, además de lo de `permitidas`: las salidas guardadas de una sesión y las carpetas de skills de sus plugins. */
const deClaude = (r: string[]): boolean => (r[0] === "projects" && r[3] === "tool-results") || (r[0] === "plugins" && r.indexOf("skills", 1) > 0);

/** De `estado/gemini` o `estado/codex`, las imágenes que la persona adjuntó (`<sid>/img-N.ext`): el chat muestra cuando el puente las abre (agy-puente.ts, codex-puente.ts). */
const imagenDePuente = (r: string[]): boolean =>
  r.length === 3 && (r[0] === "gemini" || r[0] === "codex") && /^img-\d+\.(png|jpe?g|gif|webp)$/.test(r[2]!);

/** La forma en que se comparan dos rutas. En Windows y macOS no importan las mayúsculas. */
function comparable(ruta: string, plat: Plataforma): string {
  const p = caminoDe(plat);
  const sinPrefijo = plat === "win32" ? ruta.replace(/\//g, "\\").replace(/^\\\\\?\\UNC\\/i, "\\\\").replace(/^\\\\\?\\/, "") : ruta;
  const n = p.normalize(sinPrefijo);
  const sinFinal = n.length > 1 && n.endsWith(p.sep) ? n.slice(0, -1) : n;
  return plat === "linux" ? sinFinal : sinFinal.toLowerCase();
}

/** Las partes de `ruta` adentro de `base` (vacío si es la misma), o `null` si está afuera. Las dos ya comparables. */
function dentro(ruta: string, base: string, sep: string): string[] | null {
  if (ruta === base) return [];
  const raiz = base.endsWith(sep) ? base : base + sep;
  return ruta.startsWith(raiz) ? ruta.slice(raiz.length).split(sep) : null;
}

/** ¿Se ve desde lejos? `real` es una ruta absoluta ya resuelta. */
export function enZona(real: string, z: Zona): boolean {
  const p = caminoDe(z.plat);
  if (!p.isAbsolute(real)) return false;
  const ruta = comparable(real, z.plat);
  // Un flujo alternativo de NTFS (`a.txt:otro`).
  if (z.plat === "win32" && ruta.slice(2).includes(":")) return false;
  const en = (base: string) => dentro(ruta, comparable(base, z.plat), p.sep);
  if (z.libres.some((b) => en(b))) return true;
  if (z.claudes.some((b) => deClaude(en(b) ?? []))) return true;
  // Antes que las reglas de la carpeta personal y de lo temporal: una caché que no es nuestra no se ve aunque no esté oculta.
  for (const c of z.caches) {
    const adentro = en(c);
    if (adentro?.length) return CACHE_PROPIA.test(adentro[0]!);
  }
  if (imagenDePuente(en(z.hilos) ?? [])) return true;
  const casa = en(z.home);
  if (casa) {
    // Lo temporal de Windows está adentro de la carpeta personal (en AppData).
    if (z.tmps.some((t) => en(t) && dentro(comparable(t, z.plat), comparable(z.home, z.plat), p.sep))) return true;
    // `.claude/worktrees` y `.claude/skills` de una carpeta que se ve, se ven: el resto de lo oculto de adentro, no.
    const i = casa.findIndex((x, k) => x === ".claude" && (casa[k + 1] === "worktrees" || casa[k + 1] === "skills"));
    if ((i < 0 ? casa : casa.toSpliced(i, 2)).some((x) => x.startsWith("."))) return false;
    // Ocultas sin punto: las de cada sistema.
    return !(z.plat === "win32" && casa[0] === "appdata") && !(z.plat === "darwin" && casa[0] === "library");
  }
  return z.tmps.some((t) => en(t));
}

/** Las carpetas del sistema, fuera de la personal: un proyecto ahí adentro, o que las contiene, no abre su árbol. */
const DEL_SISTEMA = ["/etc", "/root", "/proc", "/sys", "/dev", "/boot", "/usr", "/var/lib", "/var/log", "/run/user", "/private/etc", "/System", "/Library"];

/** ¿Una carpeta del registry que no abre su árbol? Oculta de la carpeta personal o del sistema. Las dos rutas ya resueltas. */
export function proyectoCerrado(ruta: string, casa: string, plat: Plataforma): boolean {
  const sep = caminoDe(plat).sep;
  const r = comparable(ruta, plat);
  const enCasa = dentro(r, comparable(casa, plat), sep);
  if (enCasa) return enCasa.some((x) => x.startsWith(".")) || (plat === "win32" && enCasa[0] === "appdata") || (plat === "darwin" && enCasa[0] === "library");
  if (plat === "win32") {
    const [, primera = "", ...resto] = r.split(sep);
    return !primera || /^(windows|programdata|program files( \(x86\))?)$/.test(primera) || resto.includes("appdata");
  }
  return DEL_SISTEMA.map((s) => comparable(s, plat)).some((s) => dentro(r, s, sep) !== null || dentro(s, r, sep) !== null);
}

/**
 * ¿Una carpeta de trabajo de un chat que no abre su árbol? Más estricto que un proyecto del registry, porque nadie la eligió como
 * proyecto: además, lo que el alta automática no anota, las raíces de montaje, lo oculto y los perfiles de otra persona.
 */
export function chatCerrado(ruta: string, casa: string, plat: Plataforma): boolean {
  if (proyectoCerrado(ruta, casa, plat)) return true;
  const sep = caminoDe(plat).sep;
  const r = comparable(ruta, plat);
  // Adentro de la carpeta personal ya decidió `proyectoCerrado` (la personal puede vivir bajo `/var`, como en Fedora Atomic).
  if (dentro(r, comparable(casa, plat), sep)) return false;
  if (esCarpetaDeSistema(ruta, casa, plat)) return true;
  const [primera, ...resto] = r.split(sep).slice(1).filter(Boolean);
  if ([primera, ...resto].some((x) => x?.startsWith("."))) return true;
  if (plat === "win32") return primera === "users";
  // El perfil de otra persona.
  if (primera === (plat === "darwin" ? "users" : "home")) return true;
  // La raíz de un disco montado (`/mnt/x`, `/media/x`, `/media/usuario/x`, `/Volumes/x`) y las carpetas que las juntan.
  if (primera === "mnt") return resto.length <= 1;
  if (primera === "media") return resto.length <= 2;
  return primera === "volumes" && resto.length <= 1;
}

/** La ruta real; si no está, la de lo que sí está con el resto pegado. */
async function realDe(ruta: string, z: Pick<Zona, "plat" | "real">): Promise<string> {
  const p = caminoDe(z.plat);
  try {
    return await z.real(ruta);
  } catch {
    const padre = p.dirname(ruta);
    return padre === ruta ? ruta : p.join(await realDe(padre, z), p.basename(ruta));
  }
}

/** ¿Lo que hay en `ruta` (absoluta; esté o no) se ve desde lejos? */
export async function seVeDeLejos(ruta: string, z: Zona): Promise<boolean> {
  const p = caminoDe(z.plat);
  if (!p.isAbsolute(ruta)) return false;
  // Antes de normalizar: detrás de un enlace, `..` sube desde donde apunta y no desde donde dice.
  if (ruta.split(z.plat === "win32" ? /[\\/]/ : "/").includes("..")) return false;
  // Una ruta de red ajena ni se toca: resolverla ya manda las credenciales de Windows a ese servidor.
  if (z.plat === "win32" && /^[\\/]{2}(?![?.][\\/][A-Za-z]:)/.test(ruta) && !enZona(ruta, z)) return false;
  return enZona(await realDe(p.normalize(ruta), z), z);
}

/** ¿Se puede leer desde lejos lo que hay en `ruta`? En la zona y sin ser de claves, ni el nombre ni a donde lleva. */
export async function seLeeDeLejos(ruta: string, z: Zona): Promise<boolean> {
  if (!(await seVeDeLejos(ruta, z))) return false;
  return !esSecreto(ruta) && !esSecreto(await z.real(ruta).catch(() => ruta));
}

/** La zona de ahora (las cuentas y los proyectos cambian). */
export async function zonaRemota(o: OpcionesZona = {}): Promise<Zona> {
  const env = o.env ?? process.env;
  const plat = o.plat ?? plataformaActual();
  const home = o.home ?? homeDe(env, plat);
  const real = o.real ?? ((r: string) => realpath(r));
  const sep = caminoDe(plat).sep;
  const resolver = (r: string) => realDe(r, { plat, real });
  const casa = await resolver(home);
  // Una raíz que contiene a la carpeta personal (o es ella) abriría todo: no cuenta.
  const abarca = (r: string) => dentro(comparable(casa, plat), comparable(r, plat), sep) !== null;
  const raices = async (l: string[]) => (await Promise.all(l.map(resolver))).filter((r) => !abarca(r));
  const registrados = (await registro(o.registry ?? registroProyectos(env, home, plat))).map((x) => x.ruta);
  // La carpeta de un chat: absoluta y de esta máquina (una de red ni se resuelve).
  const chats = (o.chats ?? []).filter((c) => caminoDe(plat).isAbsolute(c) && !/^[\\/]{2}/.test(c));
  const proyectos = [
    ...(await raices(registrados)).filter((r) => !proyectoCerrado(r, casa, plat)),
    ...(await raices(chats)).filter((r) => !chatCerrado(r, casa, plat)),
  ];
  const claudes = await Promise.all(carpetasClaude(env, home, plat).map(resolver));
  const p = caminoDe(plat);
  const skills = await skillsEnlazadas([...claudes.map((d) => p.join(d, "skills")), ...proyectos.map((d) => p.join(d, ".claude", "skills"))], plat, real);
  const tmpsPorDefecto =
    plat === "win32"
      ? [...new Set([env.TEMP, env.TMP, p.join(home, "AppData", "Local", "Temp"), ...(process.platform === "win32" ? [os.tmpdir()] : [])].filter((x): x is string => !!x && p.isAbsolute(x)))]
      : [os.tmpdir(), "/tmp"];
  const tmps = await raices(o.tmps ?? tmpsPorDefecto);
  const caches = (await raices([p.join(home, ".cache"), ...(env.XDG_CACHE_HOME && p.isAbsolute(env.XDG_CACHE_HOME) ? [env.XDG_CACHE_HOME] : [])]))
    // Una caché que contiene a lo temporal lo cerraría entero.
    .filter((c) => !tmps.some((t) => dentro(comparable(t, plat), comparable(c, plat), sep)));
  return {
    plat,
    home: casa,
    libres: [...(await raices([...permitidas(env, home, plat), ...skills])), ...proyectos],
    caches,
    tmps,
    claudes,
    hilos: await resolver(estadoHilos(env, home, plat)),
    real,
  };
}

/** Firma barata de un archivo o carpeta para detectar cambios sin releer todo (`stat` único). */
async function firmaArchivo(ruta: string): Promise<string> {
  try {
    const s = await stat(ruta, { bigint: true });
    return `${s.ino}:${s.mtimeNs}:${s.size}`;
  } catch {
    return "-";
  }
}

export type OpcionesCacheZona = {
  /** Carpetas de chats abiertos (como `lider.carpetasDeChats`). */
  chats: () => Promise<string[]>;
  /** Cuánto dura como máximo la zona en memoria sin rearmarla si nada cambió (por si cambió un enlace dentro de una carpeta). */
  ttlMs?: number;
  /** Rutas extra cuya fecha/tamaño invalida al instante (p. ej. `lideres.json` y la carpeta de sesiones). */
  vigilar?: () => string[];
  env?: () => Env;
  ahora?: () => number;
  /** Para probar: reemplaza `zonaRemota`. */
  construir?: (o: OpcionesZona) => Promise<Zona>;
};

/**
 * Caché de `zonaRemota` con deduplicación en vuelo e invalidación por fecha/tamaño de los archivos fuente.
 * Evita recalcular cientos de `realpath`/`readdir` (15–60 ms) en cada pedido paralelo de imagen o archivo remoto,
 * manteniendo fresca la zona apenas cambia el registry, las cuentas, las skills o los chats abiertos.
 */
export function crearCacheZona(o: OpcionesCacheZona) {
  const ttlMs = o.ttlMs ?? 10_000;
  const ahora = o.ahora ?? Date.now;
  const construir = o.construir ?? zonaRemota;
  let guardada: { firma: string; hasta: number; zona: Zona } | null = null;
  let chatsCache: { firma: string; hasta: number; lista: string[] } | null = null;
  let enVuelo: Promise<Zona> | null = null;

  async function obtener(): Promise<Zona> {
    if (enVuelo) return enVuelo;
    const tarea = (async (): Promise<Zona> => {
      const env = o.env ? o.env() : process.env;
      const plat = plataformaActual();
      const home = homeDe(env, plat);
      const p = caminoDe(plat);
      const reg = registroProyectos(env, home, plat);
      const cuentas = env.TRAMA_CUENTAS || p.join(env.TRAMA_CUENTAS_HOME || home, ".config", "trama", "cuentas.json");
      const skills = p.join(env.CLAUDE_CONFIG_DIR || p.join(home, ".claude"), "skills");
      const extra = o.vigilar?.() ?? [];
      const t = ahora();
      const firmas = await Promise.all([reg, cuentas, skills, ...extra].map(firmaArchivo));
      const firmaBase = `${plat}\0${home}\0${firmas.join("|")}`;

      // Si las fuentes vigiladas de chats (`lideres.json`, carpeta de sesiones) no cambiaron en los últimos 2 s, se reusa la lista.
      let chats: string[];
      if (chatsCache && chatsCache.firma === firmaBase && t < chatsCache.hasta) {
        chats = chatsCache.lista;
      } else {
        chats = await o.chats().catch(() => []);
        chatsCache = { firma: firmaBase, hasta: t + Math.min(ttlMs, 2000), lista: chats };
      }
      const firma = `${firmaBase}\0${[...chats].sort().join("\n")}`;
      if (guardada && guardada.firma === firma && t < guardada.hasta) return guardada.zona;
      const zona = await construir({ env, home, plat, chats });
      guardada = { firma, hasta: ahora() + ttlMs, zona };
      return zona;
    })();
    enVuelo = tarea;
    try {
      return await tarea;
    } finally {
      if (enVuelo === tarea) enVuelo = null;
    }
  }

  return {
    obtener,
    limpiar: () => {
      guardada = null;
      chatsCache = null;
    },
  };
}
