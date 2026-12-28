// Detecta si en esta máquina la persona ya tiene SU orquestación de Claude Code (agentes, skills, hooks o instrucciones que reparten trabajo
// a subagentes), para ofrecerle «La tuya» en vez de pisarla. Sólo LEE: nunca escribe, nunca ejecuta nada y nunca lanza (un archivo roto,
// enorme, sin permiso o una carpeta que no existe se saltea). La salida lleva sólo nombres, nunca el contenido de los archivos.
// Mira `~/.claude` (global) y `<proyecto>/.claude` más los `CLAUDE.md` de los dos niveles:
//  · agentes: `agents/*.md`;
//  · skills: `skills/*/SKILL.md` cuya `description` habla de delegar, subagentes u orquestar;
//  · hooks en `settings.json` con matcher `Task`/`Agent` o evento `SubagentStart`/`SubagentStop`;
//  · texto: un `CLAUDE.md` que pide repartir trabajo a subagentes (una mención suelta de «delegar» no alcanza).
// NO cuenta lo que puso Trama: la skill `trama-orquestar`, copias con marca `.de-trama`, symlinks que caen dentro de una carpeta de Trama,
// hooks cuyo comando es de Trama, y un `CLAUDE.md` que es la plantilla de Trama. Tampoco los plugins (no se leen).
// Node puro: `plat` se inyecta para usar `path.posix` o `path.win32`; los tests pasan un `fs` falso con rutas de Windows.
import { readdir, readFile, realpath, stat } from "node:fs/promises";
import { frontmatter } from "./conectores-claude.ts";
import type { SeñalOrquestacion } from "./reglas-lider-tipos.ts";
import { caminoDe, type Plataforma } from "./rutas.ts";

/** Tope de bytes que se leen de un archivo; más grande se saltea. */
export const LIMITE_LECTURA = 256 * 1024;
/** Tope de entradas que se miran de una carpeta. */
const LIMITE_ENTRADAS = 500;

export type TipoSenal = "agentes" | "skill" | "hook" | "texto";
export type { SeñalOrquestacion };
export type Senal = SeñalOrquestacion;
export type Orquestacion = { hay: boolean; señales: Senal[] };

/** Lo que el detector necesita del disco. Por defecto, el de verdad; los tests pasan uno falso. */
export type FsOrq = {
  /** Entradas directas de una carpeta; `null` si no existe o no se puede leer. */
  listar(dir: string): Promise<{ nombre: string; tipo: "archivo" | "carpeta" | "enlace" | "otro" }[] | null>;
  /** Texto de un archivo; `null` si no existe, no se puede leer o pasa el tope. */
  leer(ruta: string): Promise<string | null>;
  /** Adónde apunta un symlink (ruta real); `null` si no es symlink o está roto. */
  destino(ruta: string): Promise<string | null>;
};

export type OpcionesDetectar = {
  home: string;
  proyecto?: string;
  plat: Plataforma;
  fs?: FsOrq;
};

const fsDisco: FsOrq = {
  async listar(dir) {
    try {
      const ents = await readdir(dir, { withFileTypes: true });
      return ents.slice(0, LIMITE_ENTRADAS).map((e) => ({
        nombre: e.name,
        tipo: e.isSymbolicLink() ? "enlace" : e.isDirectory() ? "carpeta" : e.isFile() ? "archivo" : "otro",
      }));
    } catch {
      return null;
    }
  },
  async leer(ruta) {
    try {
      const st = await stat(ruta);
      if (!st.isFile() || st.size > LIMITE_LECTURA) return null;
      return await readFile(ruta, "utf8");
    } catch {
      return null;
    }
  },
  async destino(ruta) {
    try {
      return await realpath(ruta);
    } catch {
      return null;
    }
  },
};

/** Una ruta que pasa por una carpeta llamada `trama` (o `trama@N`, los worktrees de `pa`) es de Trama. */
const ES_TRAMA_RUTA = /(^|[\\/])trama(@\d+)?([\\/]|$)/i;
/** Descripción de skill que habla de repartir trabajo. */
const DESCRIPCION_DELEGA = /delegu?|delegate|subagent|sub-agent|orquest|orchestrat/i;
/** Instrucción clara de repartir a subagentes: un verbo de reparto y, unas palabras después, «subagente». */
const TEXTO_DELEGA = /\b(?:delegu?[aáeé]\w*|delegate|repart\w*|orquest\w*|orchestrat\w*|lanz[aáe]\w*|spawn\w*|us[aá]\w*|use)[^\n.]{0,80}\bsub-?agent\w*/i;
/** Un CLAUDE.md que es de Trama (la plantilla de `motor/plantillas/home/CLAUDE.md` o una copia suya). */
const CLAUDE_DE_TRAMA = /\bTrama\b|trama-orquestar/;
const SKILL_DE_TRAMA = "trama-orquestar";
const EVENTOS_SUBAGENTE = new Set(["SubagentStart", "SubagentStop"]);
const MATCHERS_SUBAGENTE = new Set(["Task", "Agent"]);

const esDeTrama = (ruta: string | null): boolean => ruta !== null && ES_TRAMA_RUTA.test(ruta);

/** Corre una lectura y, si lanza algo inesperado, devuelve el valor de respaldo: nunca se propaga un error. */
async function seguro<T>(fn: () => Promise<T>, respaldo: T): Promise<T> {
  try {
    return await fn();
  } catch {
    return respaldo;
  }
}

/** Agentes: `agents/*.md`, sin copias de Trama ni symlinks que caen en Trama. */
async function agentes(fs: FsOrq, j: ReturnType<typeof caminoDe>, claude: string, donde: Senal["donde"]): Promise<Senal[]> {
  const dir = j.join(claude, "agents");
  const ents = (await seguro(() => fs.listar(dir), null)) ?? [];
  const out: Senal[] = [];
  for (const e of ents) {
    if (!e.nombre.endsWith(".md") || e.nombre.includes(".de-trama")) continue;
    if (e.tipo !== "archivo" && e.tipo !== "enlace") continue;
    const ruta = j.join(dir, e.nombre);
    if (e.tipo === "enlace" && esDeTrama(await seguro(() => fs.destino(ruta), null))) continue;
    out.push({ tipo: "agentes", nombre: e.nombre.slice(0, -3), donde });
  }
  return out;
}

/** Skills: `skills/*\/SKILL.md` cuya descripción habla de repartir trabajo. */
async function skills(fs: FsOrq, j: ReturnType<typeof caminoDe>, claude: string, donde: Senal["donde"]): Promise<Senal[]> {
  const dir = j.join(claude, "skills");
  const ents = (await seguro(() => fs.listar(dir), null)) ?? [];
  const out: Senal[] = [];
  for (const e of ents) {
    if (e.nombre === SKILL_DE_TRAMA || e.nombre.includes(".de-trama")) continue;
    if (e.tipo !== "carpeta" && e.tipo !== "enlace") continue;
    const carpeta = j.join(dir, e.nombre);
    if (e.tipo === "enlace" && esDeTrama(await seguro(() => fs.destino(carpeta), null))) continue;
    const dentro = (await seguro(() => fs.listar(carpeta), null)) ?? [];
    if (dentro.some((x) => x.nombre.includes(".de-trama"))) continue;
    const md = await seguro(() => fs.leer(j.join(carpeta, "SKILL.md")), null);
    if (md === null) continue;
    const desc = frontmatter(md).description ?? "";
    if (DESCRIPCION_DELEGA.test(desc)) out.push({ tipo: "skill", nombre: e.nombre, donde });
  }
  return out;
}

/** Hooks de `settings.json`: matcher `Task`/`Agent` o evento de subagente. Nunca se muestran comandos ni contenido. */
async function hooks(fs: FsOrq, j: ReturnType<typeof caminoDe>, claude: string, donde: Senal["donde"]): Promise<Senal[]> {
  const txt = await seguro(() => fs.leer(j.join(claude, "settings.json")), null);
  if (txt === null) return [];
  let cfg: unknown;
  try {
    cfg = JSON.parse(txt);
  } catch {
    return [];
  }
  const bloque = (cfg as { hooks?: unknown } | null)?.hooks;
  if (!bloque || typeof bloque !== "object") return [];
  const out: Senal[] = [];
  for (const [evento, grupos] of Object.entries(bloque as Record<string, unknown>)) {
    if (!Array.isArray(grupos)) continue;
    for (const g of grupos) {
      if (!g || typeof g !== "object") continue;
      const grupo = g as { matcher?: unknown; hooks?: unknown };
      const comandos = Array.isArray(grupo.hooks) ? grupo.hooks.map((h) => (h && typeof h === "object" ? (h as { command?: unknown }).command : undefined)) : [];
      // Un hook que corre algo de Trama es de Trama.
      if (comandos.some((c) => typeof c === "string" && (/trama/i.test(c) || /motor[\\/]hooks/.test(c)))) continue;
      const matcher = typeof grupo.matcher === "string" ? grupo.matcher : "";
      const porMatcher = matcher.split("|").map((x) => x.trim()).some((x) => MATCHERS_SUBAGENTE.has(x));
      if (EVENTOS_SUBAGENTE.has(evento)) out.push({ tipo: "hook", nombre: evento, donde });
      else if (porMatcher) out.push({ tipo: "hook", nombre: `${evento}: ${matcher}`, donde });
    }
  }
  return out;
}

/** CLAUDE.md con una instrucción clara de repartir a subagentes (los de Trama no cuentan). */
async function textos(fs: FsOrq, ruta: string, nombre: string, donde: Senal["donde"]): Promise<Senal[]> {
  const md = await seguro(() => fs.leer(ruta), null);
  if (md === null || CLAUDE_DE_TRAMA.test(md)) return [];
  return TEXTO_DELEGA.test(md) ? [{ tipo: "texto", nombre, donde }] : [];
}

/** Devuelve si la persona ya tiene su orquestación en Claude Code, con las señales que lo muestran (sólo nombres). */
export async function detectarOrquestacion(opts: OpcionesDetectar): Promise<Orquestacion> {
  const fs = opts.fs ?? fsDisco;
  const j = caminoDe(opts.plat);
  const fuentes: { claude: string; donde: Senal["donde"] }[] = [{ claude: j.join(opts.home, ".claude"), donde: "global" }];
  if (opts.proyecto) fuentes.push({ claude: j.join(opts.proyecto, ".claude"), donde: "proyecto" });

  const señales: Senal[] = [];
  for (const { claude, donde } of fuentes) {
    señales.push(...(await seguro(() => agentes(fs, j, claude, donde), [])));
    señales.push(...(await seguro(() => skills(fs, j, claude, donde), [])));
    señales.push(...(await seguro(() => hooks(fs, j, claude, donde), [])));
  }
  señales.push(...(await seguro(() => textos(fs, j.join(opts.home, ".claude", "CLAUDE.md"), "CLAUDE.md", "global"), [])));
  if (opts.proyecto) {
    señales.push(...(await seguro(() => textos(fs, j.join(opts.proyecto!, "CLAUDE.md"), "CLAUDE.md", "proyecto"), [])));
    señales.push(...(await seguro(() => textos(fs, j.join(opts.proyecto!, ".claude", "CLAUDE.md"), ".claude/CLAUDE.md", "proyecto"), [])));
  }

  // Sin repetidos (dos hooks del mismo evento, o un agente que aparece dos veces).
  const vistas = new Set<string>();
  const únicas = señales.filter((s) => {
    const k = `${s.tipo}|${s.nombre}|${s.donde}`;
    if (vistas.has(k)) return false;
    vistas.add(k);
    return true;
  });
  return { hay: únicas.length > 0, señales: únicas };
}
