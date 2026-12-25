// La llamada a Grok (xAI) y lo que lo encierra (docs/reglas/grok.md). Lo que un worker de Grok no puede hacer no depende de un hook, porque los de
// Grok fallan abiertos: en Linux lo garantiza el kernel, con un perfil de su sandbox (Landlock + bubblewrap) que Grok aplica a todo su proceso o no
// arranca; en Windows, donde Grok no aísla el disco, sus reglas `--deny` y el permiso `dontAsk`.
import { createHash } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { caminoDe, homeDe, plataformaActual, type Plataforma } from "../../../rutas.ts";
import { tomar } from "../../base/lock.ts";
import { entornoConsultaGrok, grokHome } from "../../grok-modelos.ts";
import type { Env } from "../entorno.ts";

/**
 * Lo que Grok lee solo de Claude y de Cursor: todo apagado. Las reglas y la memoria las manda `pa` en el pedido, y con los hooks prendidos los de
 * Trama correrían también acá.
 */
export const SIN_COMPAT: Env = Object.fromEntries(
  ["CLAUDE", "CURSOR"].flatMap((v) => ["AGENTS", "RULES", "HOOKS", "MCPS", "SKILLS"].map((q) => [`GROK_${v}_${q}_ENABLED`, "false"])),
);

/** Las herramientas de Grok que escriben (los nombres de sus dos juegos de herramientas). */
const ESCRIBEN = "write,search_replace,StrReplace,EditNotebook,Delete";
/** `Bash(x:*)` es «empieza con x», también detrás de `env`, `timeout`, `bash -c` o con la ruta entera del programa. */
const COMANDOS_NEGADOS = ["sudo", "doas", "pkexec", "run0", "git push", "git stash", "rm -rf", "rm -fr", "rm -r -f", "rm -f -r"].map((x) => `Bash(${x}:*)`).concat("Bash(su *)");
/** Sólo en Windows (ahí no hay kernel que frene un borrado afuera). */
const COMANDOS_NEGADOS_WIN = ["Remove-Item -Recurse", "rmdir /s", "rd /s", "del /s", "runas", "gsudo"].map((x) => `Bash(${x}:*)`);
/** `mkdir` y `touch` pasan solos en `dontAsk`: en un lector no van. */
const COMANDOS_NEGADOS_LEER = ["mkdir", "touch"].map((x) => `Bash(${x}:*)`);
/** Cuántos secretos entran como regla en la línea de comandos de Windows (tope de cmd.exe: 8191 caracteres). */
const TOPE_REGLAS_WIN = 40;

export interface DatosGrok {
  /** `grok:<slug>-<effort>`. */
  modelo: string;
  prompt: string;
  rutaTrabajo: string;
  /** El id de la sesión: nuevo (`-s`) o el que se retoma (`-r`). */
  sesion?: string;
  resume?: boolean;
  leer?: boolean;
  maxTurns?: string;
  web?: boolean;
  /** Linux: el nombre del perfil del sandbox (`perfilGrok`), ya escrito en `sandbox.toml`. */
  perfil?: string;
  /** Los archivos de claves que no puede leer (`tapados`, encierro.ts): en Windows van como reglas; en Linux ya están en el perfil. */
  secretos?: string[];
  env: Env;
  plat?: Plataforma;
}

/** Argumentos, stdin y entorno de una corrida de Grok por suscripción: nunca con clave de API. */
export function armarGrok(d: DatosGrok): { args: string[]; stdin: string; env: Env } {
  const plat = d.plat ?? plataformaActual();
  const win = plat === "win32";
  if (d.leer && win) throw new Error("Grok no puede garantizar --leer en Windows");
  if (!win && !d.perfil) throw new Error("falta el perfil del sandbox de Grok");
  const id = d.modelo.startsWith("grok:") ? d.modelo.slice(5) : d.modelo;
  const i = id.lastIndexOf("-");
  const casa = grokHome(d.env, homeDe(d.env, plat), plat).replace(/\\/g, "/");
  const args = [
    "-p", "-",
    "--output-format", "streaming-messages-json",
    "--no-auto-update",
    "-m", id.slice(0, i),
    "--reasoning-effort", id.slice(i + 1),
    "--cwd", d.rutaTrabajo,
    ...(d.sesion ? [d.resume ? "-r" : "-s", d.sesion] : []),
    ...(d.maxTurns && Number(d.maxTurns) > 0 ? ["--max-turns", d.maxTurns] : []),
    "--no-memory", "--no-plan", "--no-subagents",
    ...(d.web === false ? ["--disable-web-search"] : []),
    "--sandbox", win ? "workspace" : d.perfil!,
  ];
  // La sesión de Grok no se puede tapar en el perfil (el mismo proceso la necesita): va como regla en las dos plataformas.
  const negar = [...COMANDOS_NEGADOS, `Read(${casa}/auth*)`, `Edit(${casa}/**)`];
  if (d.leer) {
    args.push("--permission-mode", "dontAsk", "--disallowed-tools", ESCRIBEN);
    if (d.web !== false) args.push("--allow", "WebFetch");
    // un MCP remoto podría escribir afuera, donde el sandbox no llega
    negar.push(...COMANDOS_NEGADOS_LEER, "MCPTool");
  } else if (win) {
    // Con un perfil puesto, en Windows no hay `--always-approve`: se aprueba por herramienta, y Edit y Write quedan en las carpetas del perfil.
    args.push("--permission-mode", "dontAsk");
    for (const h of ["Bash", "Edit", "Write", "Read", "Grep", "MCPTool", ...(d.web === false ? [] : ["WebFetch", "WebSearch"])]) args.push("--allow", h);
    negar.push(...COMANDOS_NEGADOS_WIN);
    for (const s of (d.secretos ?? []).slice(0, TOPE_REGLAS_WIN)) negar.push(`Read(${reglaDeRuta(s)})`);
  } else args.push("--always-approve");
  for (const r of negar) args.push("--deny", r);
  return { args, stdin: d.prompt, env: { ...(entornoConsultaGrok(d.env) as Env), ...SIN_COMPAT, GROK_MEMORY: "0" } };
}

/** Una ruta como patrón de regla: barras derechas, `)` escapado, y `/**` si es una carpeta. */
function reglaDeRuta(f: string): string {
  let carpeta = false;
  try {
    carpeta = lstatSync(f).isDirectory();
  } catch {
    /* todavía no existe */
  }
  return f.replace(/\\/g, "/").replace(/\)/g, "\\)") + (carpeta ? "/**" : "");
}

// ---------------------------------------------------------------- el perfil del sandbox (Linux)

/**
 * El nombre del perfil: uno por carpeta de trabajo y modo. Grok lo guarda con la sesión y al retomarla exige el mismo, así que no puede cambiar
 * de una corrida a otra; y como la lista de secretos depende de la carpeta, uno solo para todas se lo pisarían dos corridas a la vez.
 */
export const perfilGrok = (rutaTrabajo: string, leer: boolean): string =>
  `trama-${leer ? "leer" : "escribir"}-${createHash("sha1").update(rutaTrabajo).digest("hex").slice(0, 10)}`;

/** Los cachés de paquetes: lo único de afuera del worktree que un worker que escribe necesita escribir. */
const CACHES = ["~/.npm", "~/.cargo/registry", "~/.cargo/git"];
const INICIO = "# >>> trama";
const FIN = "# <<< trama";

/** Un perfil en TOML. `JSON.stringify` da un string básico de TOML válido (mismos escapes). */
export function textoPerfil(nombre: string, leer: boolean, deny: string[], cachesQueHay: string[] = []): string {
  const lista = (xs: string[]) => `[${xs.map((x) => JSON.stringify(x).replace(/\x7f/g, "\\u007f")).join(", ")}]`;
  return [
    `[profiles.${nombre}]`,
    // Sin permiso sobre la carpeta de trabajo: si igual quedara escribible (un proyecto en /tmp), Grok se niega a arrancar.
    ...(leer ? ['extends = "read-only"', "workspace_write = false"] : ['extends = "workspace"', `read_write = ${lista(cachesQueHay)}`]),
    `deny = ${lista(deny)}`,
  ].join("\n");
}

/** Pone (o reemplaza) el bloque de `nombre` en el texto de `sandbox.toml`, sin tocar lo de la persona, y saca los de carpetas que ya no están. */
export function ponerPerfil(toml: string, nombre: string, carpeta: string, perfil: string, hay: (f: string) => boolean = existsSync): string {
  const re = new RegExp(`^${INICIO} (\\S+) (.*)\\n[\\s\\S]*?^${FIN}\\n?`, "gm");
  const limpio = toml.replace(re, (bloque, n: string, c: string) => (n === nombre || !hay(c) ? "" : bloque));
  return `${limpio}${limpio && !limpio.endsWith("\n") ? "\n" : ""}${INICIO} ${nombre} ${carpeta}\n${perfil}\n${FIN}\n`;
}

/** Los nombres de `d`; con `hondo`, también los de sus carpetas, menos los paquetes instalados y lo de git. */
function nombresEn(d: string, hondo: boolean, r: string[] = []): string[] {
  try {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      r.push(path.join(d, e.name));
      if (hondo && e.isDirectory() && e.name !== "node_modules" && e.name !== ".git") nombresEn(path.join(d, e.name), true, r);
    }
  } catch {
    /* no está o no se puede mirar */
  }
  return r;
}

/**
 * Lo que el perfil tapa: los `tapados` que existen hoy, sin lo de la casa de Grok (la necesita para entrar). Los comodines se resuelven acá: Grok recorre entera la carpeta personal por cada uno y, pasadas 2 000 000 de entradas, no arranca. Y
 * una ruta que no existe no va, porque dejaría ahí un archivo vacío para poder taparla. Un secreto que aparezca a mitad de la corrida no queda tapado.
 */
export function denyDe(secretos: string[], casaGrok: string): string[] {
  const r = new Set<string>();
  const vistas = new Map<string, string[]>();
  for (const s of secretos) {
    const base = path.basename(s);
    const hondo = path.basename(path.dirname(s)) === "**";
    if (!hondo && !base.includes("*")) {
      if (existsSync(s)) r.add(s);
      continue;
    }
    const d = hondo ? path.dirname(path.dirname(s)) : path.dirname(s);
    const k = `${hondo} ${d}`;
    if (!vistas.has(k)) vistas.set(k, nombresEn(d, hondo));
    const re = new RegExp(`^${base.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*")}$`);
    for (const f of vistas.get(k)!) if (re.test(path.basename(f))) r.add(f);
  }
  return [...r].filter((f) => f !== casaGrok && !f.startsWith(`${casaGrok}/`));
}

/** Deja el perfil de esta corrida en `$GROK_HOME/sandbox.toml` y devuelve su nombre. Si no puede, tira: sin perfil no se lanza. */
export async function prepararPerfil(o: { rutaTrabajo: string; leer: boolean; secretos: string[]; env: Env; plat?: Plataforma }): Promise<string> {
  const plat = o.plat ?? plataformaActual();
  const home = homeDe(o.env, plat);
  const casa = grokHome(o.env, home, plat);
  const nombre = perfilGrok(o.rutaTrabajo, o.leer);
  const archivo = caminoDe(plat).join(casa, "sandbox.toml");
  const caches = CACHES.filter((c) => existsSync(path.join(home, c.slice(2))));
  mkdirSync(casa, { recursive: true });
  // un `sandbox.toml` enlazado (dotfiles) se escribe en su lugar de verdad: el enlace queda
  const real = existsSync(archivo) ? realpathSync(archivo) : archivo;
  const lock = await tomar(archivo, { esperarMs: 10_000 });
  if (!lock) throw new Error(`no pude tomar el turno para escribir ${archivo}`);
  try {
    const antes = existsSync(archivo) ? readFileSync(archivo, "utf8") : "";
    const ahora = ponerPerfil(antes, nombre, o.rutaTrabajo, textoPerfil(nombre, o.leer, denyDe(o.secretos, casa), caches));
    if (ahora !== antes) {
      const tmp = `${real}.${process.pid}.tmp`;
      writeFileSync(tmp, ahora, { mode: 0o600 });
      renameSync(tmp, real);
    }
  } finally {
    await lock.liberar().catch(() => {});
  }
  return nombre;
}
