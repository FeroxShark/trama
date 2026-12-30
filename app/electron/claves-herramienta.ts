// ¿Una ruta, un comando o una llamada a una herramienta tocan un archivo de claves? Entonces de su contenido no sale nada a la
// ventana: sólo el nombre. La lista de qué es de claves es la de archivos-secretos.ts; acá se resuelven los enlaces y se parte el comando.
import { lstatSync, readlinkSync, type Stats } from "node:fs";
import os from "node:os";
import path from "node:path";
import { clavesMovidas, enLugarSecreto, esSecreto } from "./archivos-secretos.ts";

/** Enlaces y carpetas que se siguen antes de darlo por dudoso. */
const HONDO = 40;
/** Palabras distintas de un comando que se miran; con más, va como de claves. */
const PALABRAS_MAX = 2000;
/** Largo de un comando que se analiza; con más, va como de claves. */
const COMANDO_MAX = 100_000;
/** Largo de una ruta o de un patrón que se mira. */
const RUTA_MAX = 4096;

/** Las claves movidas, releídas de tanto en tanto: esto corre por cada herramienta de un historial. */
let movidasVistas: { a: number; lista: string[] } | null = null;
function movidasDeAhora(): readonly string[] {
  if (!movidasVistas || Date.now() - movidasVistas.a > 5000) movidasVistas = { a: Date.now(), lista: clavesMovidas() };
  return movidasVistas.lista;
}

/** Lo único que se le pide al disco (las pruebas lo cambian). */
export type Disco = { lstat: (r: string) => Stats; readlink: (r: string) => string };
const DISCO: Disco = { lstat: (r) => lstatSync(r), readlink: (r) => readlinkSync(r) };
/** `disco: null`: no se toca (un chat privado); se decide sólo por el texto de la ruta. */
export type Donde = { plat?: NodeJS.Platform; disco?: Disco | null };

/** Una ruta de red de Windows (`\\servidor\x`, `//servidor/x`, `\\?\UNC\…`): mirarla ya manda las credenciales a ese servidor. */
const deRed = (ruta: string, plat: NodeJS.Platform) => plat === "win32" && /^[\\/]{2}(?![?.][\\/][A-Za-z]:)/.test(ruta);
const caminos = (plat: NodeJS.Platform) => (plat === "win32" ? path.win32 : path.posix);

/**
 * La ruta real de `ruta` (absoluta y resuelta) y qué hay ahí, siguiendo los enlaces de a uno: así ninguno lleva a una ruta de red sin
 * que se vea antes. También de lo que todavía no existe (`hay: null`). `null` si es de red o lleva a una. Lanza si no se puede saber.
 */
function seguir(ruta: string, plat: NodeJS.Platform, disco: Disco, hondo = 0): { real: string; hay: Stats | null } | null {
  if (hondo > HONDO || ruta.length > RUTA_MAX) throw new Error("enlaces");
  if (deRed(ruta, plat)) return null;
  const p = caminos(plat);
  let real = p.parse(ruta).root;
  const partes = ruta.slice(real.length).split(plat === "win32" ? /[\\/]+/ : /\/+/).filter(Boolean);
  let hay: Stats | null = null;
  for (let i = 0; i < partes.length; i++) {
    const r = p.join(real, partes[i]!);
    try {
      hay = disco.lstat(r);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
      return { real: p.join(r, ...partes.slice(i + 1)), hay: null };
    }
    if (hay.isSymbolicLink()) return seguir(p.join(p.resolve(real, disco.readlink(r)), ...partes.slice(i + 1)), plat, disco, hondo + 1);
    real = r;
  }
  return { real, hay: hay ?? disco.lstat(real) };
}

/** Una ruta de red o de dispositivo por cómo está escrita (`\\servidor\x`, `//servidor/x`, `\\.\x`, `\\?\UNC\x`, `\??\x`), en cualquier sistema. */
const DE_RED = /^\s*(?:[\\/]{2}|[\\/]\?\?[\\/])/;
export const escritaDeRed = (ruta: string): boolean => DE_RED.test(ruta);

/**
 * A dónde lleva `ruta` y qué hay ahí, sin tocar nunca una ruta de red o de dispositivo: `null` si lo es o si un enlace lleva a una. Al
 * revés que `rutaDeClaves`, vale igual en Linux. Lanza si no se puede saber.
 */
export function seguirSinRed(ruta: string, cwd: string, { plat = process.platform, disco = DISCO }: { plat?: NodeJS.Platform; disco?: Disco } = {}): { real: string; hay: Stats | null } | null {
  if (escritaDeRed(ruta)) return null;
  const entera = caminos(plat).resolve(cwd, conCasa(ruta));
  if (escritaDeRed(entera)) return null;
  let red = false;
  const readlink = (r: string) => {
    const a = disco.readlink(r);
    // `\\?\C:\x` es un disco de acá: así guarda Windows algunos enlaces.
    red ||= escritaDeRed(a) && !(plat === "win32" && /^\\\\\?\\[A-Za-z]:\\/.test(a));
    if (red) throw new Error("de red");
    return a;
  };
  try {
    return seguir(entera, plat, { lstat: disco.lstat, readlink });
  } catch (e) {
    if (red) return null;
    throw e;
  }
}

const conCasa = (r: string) => r.replace(/^(?:~|\$HOME|\$\{HOME\})(?=[\\/]|$)/, () => os.homedir());

/** ¿De esa ruta no se muestra el contenido? Codex junta varias con coma. Con la duda, no. */
export function rutaDeClaves(ruta: string, movidas: readonly string[] = movidasDeAhora(), cwd: string = os.homedir(), { plat = process.platform, disco = DISCO }: Donde = {}): boolean {
  return ruta.split(", ").some((r) => {
    // Con un nombre corto (`X~1`) en una ruta de red, `esSecreto` la resolvería: no se mira y va como de claves.
    if (deRed(r, plat) && /~\d/.test(r)) return true;
    // Con uno en una ruta de acá también la resuelve, siguiendo enlaces: antes se comprueba que ninguno lleve a la red.
    const corto = plat === "win32" && /~\d/.test(r);
    if (corto && !disco) return true;
    if (!corto && esSecreto(r, movidas)) return true;
    if (!disco) return false;
    try {
      const entera = caminos(plat).resolve(cwd, conCasa(r));
      const visto = seguir(entera, plat, disco);
      if (corto && (!visto || esSecreto(entera, movidas))) return true;
      return visto !== null && esSecreto(visto.real, movidas);
    } catch {
      return true;
    }
  });
}

/** Las variantes de `{a,b}` de un patrón, con tope. */
function abrirLlaves(patron: string): string[] {
  const hechas: string[] = [];
  const faltan = [patron];
  while (faltan.length && hechas.length + faltan.length <= 64) {
    const x = faltan.pop()!;
    const m = /\{([^{}]*)\}/.exec(x);
    if (!m) hechas.push(x);
    else for (const o of m[1]!.split(",")) faltan.push(x.slice(0, m.index) + o + x.slice(m.index + m[0].length));
  }
  return [...hechas, ...faltan];
}

/** Sin los `*` y `?` del final (con una expresión, `/[*?]+$/` era cuadrática). */
function sinComodines(s: string): string {
  let fin = s.length;
  while (fin && (s[fin - 1] === "*" || s[fin - 1] === "?")) fin--;
  return s.slice(0, fin);
}

/** ¿Ese patrón de archivos (`*.env`, `.env*`, `*.{ts,pem}`) alcanza a uno de claves? Sólo mira el texto. */
function patronDeClaves(patron: string, movidas: readonly string[]): boolean {
  if (patron.length > RUTA_MAX) return true;
  return patron
    .split(/\s+/)
    .flatMap(abrirLlaves)
    .flatMap((v) => v.split(","))
    .some((v) => [v, sinComodines(v), v.replace(/[*?]/g, "")].some((x) => x !== "" && esSecreto(x, movidas)));
}

/** Variables de un programa que se llaman como un archivo. */
const NO_SON_ARCHIVOS = /(?:^|\.)(?:process|import\.meta|Deno|Bun)\.env$/;
/** Palabras sueltas que casi siempre son lo que se busca o se cuenta: cuentan si las lee un programa o si el archivo está. */
const AMBIGUA = /^(?:secret|credential)s?$/i;
const LEEN = /^(?:cat|head|tail|less|more|bat|nl|tac|base64|xxd|od|strings|source|type|gc|Get-Content)$/i;

/** `commit:secrets`: un archivo en un commit, aunque acá no esté. */
const EN_UN_COMMIT = /(?:^|\s)[\w./~^@{}-]+:(?:secret|credential)s?(?=$|[\s"'])/i;

/**
 * ¿El comando nombra un archivo de claves (a secas, por un enlace, `HEAD:archivo`, `{a,b}`)? Entonces su salida no se manda. De más
 * antes que de menos, salvo las palabras sueltas que no nombran un archivo.
 */
export function comandoDeClaves(comando: string, movidas: readonly string[] = movidasDeAhora(), cwd: string = os.homedir(), { plat = process.platform, disco = DISCO }: Donde = {}): boolean {
  if (comando.length > COMANDO_MAX) return true;
  const camino = caminos(plat);
  /** Qué hay en esa palabra, vista desde esa carpeta; `null` si no está o no se mira (de red, chat privado). */
  const mirar = (carpeta: string, palabra: string) => {
    const ruta = camino.resolve(carpeta, conCasa(palabra));
    if (!disco || ruta.length > RUTA_MAX) return null;
    try {
      const visto = seguir(ruta, plat, disco);
      return visto?.hay ? { ruta, real: visto.real, hay: visto.hay } : null;
    } catch {
      return null;
    }
  };
  const palabras = comando.split(/[\s;&|<>()=`"':,{}@]+/).filter(Boolean);
  // También desde las carpetas a las que el comando se muda.
  const carpetas = [cwd, ...palabras.flatMap((p, i) => (palabras[i - 1] === "cd" ? [camino.resolve(cwd, conCasa(p))] : [])).slice(0, 4)];
  if (EN_UN_COMMIT.test(comando)) return true;
  const vistas = new Set<string>();
  let programa = "";
  for (const cruda of palabras) {
    const p = sinComodines(cruda);
    // Una bandera, o el resto de una URL (`http://…` queda partido en `//…`).
    if (!p || p.startsWith("-") || p.startsWith("//") || NO_SON_ARCHIVOS.test(p)) continue;
    const lee = LEEN.test(programa);
    programa = cruda;
    if (AMBIGUA.test(p)) {
      if (lee || carpetas.some((c) => mirar(c, p)?.hay.isFile())) return true;
      continue;
    }
    if (vistas.has(p)) continue;
    vistas.add(p);
    if (vistas.size > PALABRAS_MAX) return true;
    let esta: ReturnType<typeof mirar> = null;
    for (let i = 0; i < carpetas.length && !esta; i++) esta = mirar(carpetas[i]!, p);
    // Una carpeta cuenta por dónde está, no por cómo se llama: `src/secrets/` es código.
    if (esta?.hay.isDirectory()) {
      if (enLugarSecreto(esta.ruta, movidas) || enLugarSecreto(esta.real, movidas)) return true;
    } else if (esSecreto(p, movidas) || (esta && (esSecreto(esta.ruta, movidas) || esSecreto(esta.real, movidas)))) return true;
  }
  return false;
}

/** ¿Esa llamada escribe o lee un archivo de claves? `cwd`: la carpeta del chat, desde donde valen los enlaces y las rutas relativas. */
export function herramientaDeClaves(nombre: string, entrada: Record<string, unknown>, { cwd = os.homedir(), ...donde }: Donde & { cwd?: string } = {}): boolean {
  const movidas = movidasDeAhora();
  if (nombre === "Bash" || nombre === "PowerShell") return typeof entrada.command === "string" && comandoDeClaves(entrada.command, movidas, cwd, donde);
  if (nombre === "LS") return false;
  // Grep filtra los archivos con `glob`; en Glob el patrón es `pattern` (en Grep es lo que se busca, no un archivo).
  const patron = nombre === "Grep" ? entrada.glob : nombre === "Glob" ? entrada.pattern : undefined;
  if (typeof patron === "string" && patronDeClaves(patron, movidas)) return true;
  // La carpeta de Glob cuenta por dónde está: de ahí sólo salen nombres.
  if (nombre === "Glob") return typeof entrada.path === "string" && enLugarSecreto(entrada.path, movidas);
  const ruta = entrada.file_path ?? entrada.notebook_path ?? (nombre === "Grep" ? entrada.path : undefined);
  return typeof ruta === "string" && rutaDeClaves(ruta, movidas, cwd, donde);
}
