// Qué archivos son claves o credenciales: la única lista. La usan el encierro de los lectores (cli/pa/encierro.ts), que los tapa para la
// terminal, y los canales que entregan un archivo por su ruta (archivo-ver.ts, archivo-existe.ts, imagen-local.ts), que no los muestran.
// La regla por nombre es la de `esArchivoSecreto` (cli/pa/motores/privacidad.ts). Nada de acá lee el contenido de una credencial.
import { readFileSync, realpathSync, statSync } from "node:fs";
import { open, readlink, realpath, type FileHandle } from "node:fs/promises";
import path from "node:path";
import { esArchivoSecreto, EXT_CODIGO, REGLAS_ESENCIALES, type ReglaDeNombre } from "./cli/pa/motores/privacidad.ts";
import { configTrama, homeDe, plataformaActual, type Plataforma } from "./rutas.ts";

type Env = Record<string, string | undefined>;

/**
 * Los archivos y carpetas de claves de la carpeta personal. Los de Google Cloud, Azure y la sesión de Claude los tapa Claude Code
 * (`credentials.preset`, desde la 2.1.341); los de SSH, AWS y GnuPG también, pero van nombrados para no depender de su versión. Tapar uno que
 * no existe no molesta, y así queda tapado si aparece a mitad de la corrida.
 */
export const CLAVES_DE_CASA = `
  .ssh .aws .gnupg .secretos .netrc .git-credentials .config/git/credentials .npmrc .yarnrc.yml .pypirc .cargo/credentials .cargo/credentials.toml
  .config/gh/hosts.yml .docker/config.json .kube .pgpass .my.cnf .password-store .local/share/keyrings .claude.json .codex/auth.json
  .gemini/oauth_creds.json .gemini/antigravity-cli/antigravity-oauth-token .local/share/opencode/auth.json .grok/auth.json .grok/mcp_credentials.json`
  .trim()
  .split(/\s+/);

/** Las claves que guarda Trama en su carpeta de configuración. */
export const CLAVES_DE_TRAMA = ["claves.env", "token", "cuentas", "maquinas-sudo*"];

/** El formato de secretos de la casa. Con comodín: así queda tapado también uno que aparezca a mitad de la corrida. */
export const FORMATOS = [".secretos", "*.secreto"];

/** Una plantilla de `.env`, sin valores de verdad: `ejemplo.env`, `web.example.env`. */
const PLANTILLA_ENV = /(^|[._-])(example|ejemplo|sample|template|plantilla)\.env$/i;

/**
 * Los nombres que se tapan además de los de `esArchivoSecreto`: cualquier `*.env`, las claves de PuTTY, los historiales de las terminales y de los
 * intérpretes (ahí quedan claves escritas a mano) y lo que guarda Firefox. Van acá y no en `esArchivoSecreto` porque aquélla decide además qué
 * repos no se mandan a otra empresa: sumarlos cambiaría a qué motor va un repo.
 */
const NOMBRES: ReglaDeNombre[] = [
  { re: /\.env$/i, globs: ["**/*.env"] },
  { re: /^\.envrc$/i, globs: ["**/.envrc"] },
  { re: /\.ppk$/i, globs: ["**/*.ppk"] },
  { re: /^\.\w+[_-]history([.-].*)?$/i, globs: ["_", "-"].flatMap((u) => ["", ".*", "-*"].map((cola) => `**/.*${u}history${cola}`)) },
  // Con las mayúsculas con las que se escriben: en Linux el patrón las distingue.
  { re: /^(\.[rz]history|\.histfile|fish_history|consolehost_history\.txt)$/i, globs: [".rhistory", ".Rhistory", ".zhistory", ".histfile", "fish_history", "ConsoleHost_history.txt"].map((n) => `**/${n}`) },
  { re: /^(logins(-backup)?\.json|key[34]\.db|cookies\.sqlite(-wal)?)$/i, globs: ["logins.json", "logins-backup.json", "key3.db", "key4.db", "cookies.sqlite", "cookies.sqlite-wal"].map((n) => `**/${n}`) },
];

/** `credentials` o `secret` a secas o con una extensión que no es de código. */
const SUELTOS: ReglaDeNombre = { re: /^(credential|secret)(\.|$)/, globs: ["credential", "secret"].flatMap((n) => [`**/${n}`, `**/${n}.*`]) };

/** Todas las reglas que tapan por el nombre, para quien no puede correr `esSecreto` (las reglas de Grok). */
export const REGLAS_DE_NOMBRE: ReglaDeNombre[] = [...REGLAS_ESENCIALES, ...NOMBRES, SUELTOS];

/**
 * ¿Se tapa por el nombre? La regla de `esArchivoSecreto` más `NOMBRES`, salvo las plantillas y el código que se llama así (`secrets.py`,
 * `credentials.ts`). Claude Code no la puede decir en su configuración (sólo entiende `*` y `**`, y recorre el proyecto por cada `**` en cada
 * comando): `pa` busca los archivos al lanzar.
 */
export const seTapa = (nombre: string): boolean =>
  (esArchivoSecreto(nombre) && !(/^(secrets|credentials)/.test(nombre) && EXT_CODIGO.test(nombre))) || (NOMBRES.some((r) => r.re.test(nombre)) && !PLANTILLA_ENV.test(nombre));

/** Dónde guarda la sesión cada proveedor, adentro de la carpeta propia de una cuenta agregada (`entorno`, cli/cuentas.ts). */
const CLAVES_DE_CUENTA: Record<string, string[]> = {
  claude: [".credentials.json", ".claude.json"],
  chatgpt: ["auth.json"],
  google: [".gemini/oauth_creds.json", ".gemini/antigravity-cli/antigravity-oauth-token", ".local/share/keyrings"],
  opencode: ["data/opencode/auth.json"],
};

/** Lo leído de `cuentas.json`, para no releerlo en cada pedido. La ruta real de cada carpeta NO se guarda: puede pasar a ser un enlace. */
let cacheCuentas: { f: string; firma: string; declaradas: { proveedor: string; dir: string }[] } | null = null;

function cuentasDeclaradas(o: { env: Env; home: string }): { proveedor: string; dir: string }[] {
  const f = path.resolve(o.env.TRAMA_CUENTAS || path.join(o.env.TRAMA_CUENTAS_HOME || o.home, ".config", "trama", "cuentas.json"));
  try {
    const s = statSync(f, { bigint: true });
    const firma = `${o.home}\0${s.ino}\0${s.mtimeNs}\0${s.size}`;
    if (cacheCuentas?.f === f && cacheCuentas.firma === firma) return cacheCuentas.declaradas;
    const j = JSON.parse(readFileSync(f, "utf8")) as { cuentas?: { id?: unknown; proveedor?: unknown; dir?: unknown }[] };
    const declaradas = (j.cuentas ?? []).flatMap((c) => {
      const dir = typeof c?.dir === "string" && c.dir ? c.dir.replace(/^~(?=[\\/]|$)/, () => o.home) : typeof c?.id === "string" && c.id ? path.join(path.dirname(f), "cuentas", c.id) : "";
      return dir ? [{ proveedor: String(c?.proveedor), dir: path.resolve(dir) }] : [];
    });
    cacheCuentas = { f, firma, declaradas };
    return declaradas;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return [];
    // No se pudo leer (a medio escribir, sin permiso): nada se guarda, y vale lo último que sí se leyó de ese archivo.
    return cacheCuentas?.f === f ? cacheCuentas.declaradas : [];
  }
}

/** Las cuentas agregadas (cuentas.json) con su carpeta: con su ruta y, si es un enlace, también con la real. */
export function carpetasDeCuentas(o: { env: Env; home: string }): { proveedor: string; dir: string }[] {
  return cuentasDeclaradas(o).flatMap(({ proveedor, dir }) => {
    const carpetas = new Set([dir]);
    try {
      carpetas.add(realpathSync(dir));
    } catch {
      /* todavía no existe */
    }
    return [...carpetas].map((d) => ({ proveedor, dir: d }));
  });
}

/** Las claves de las cuentas agregadas: las que tienen `dir` propio quedan fuera de la carpeta de Trama. */
export function clavesDeCuentas(o: { env: Env; home: string }): string[] {
  return carpetasDeCuentas(o).flatMap((c) => (CLAVES_DE_CUENTA[c.proveedor] ?? []).map((x) => path.join(c.dir, x)));
}

// ---- Lo que no se muestra (los canales que entregan un archivo por su ruta) ----

/** Para las reglas: en qué sistema se mira y cómo se saca la ruta real (en las pruebas, inyectados). */
export type Reglas = { plat?: Plataforma; real?: (ruta: string) => string };

const esDeWindows = (ruta: string, o: Reglas): boolean => (o.plat ? o.plat === "win32" : plataformaActual() === "win32" || /^[A-Za-z]:[\\/]/.test(ruta));

/**
 * Una ruta en partes, en minúsculas y con cualquiera de las dos barras: en Windows (y en macOS) `CLAVES.ENV` es el mismo archivo. En Windows,
 * además, `.ssh.`, `claves.env ` y `.netrc::$DATA` abren `.ssh`, `claves.env` y `.netrc`: se sacan los puntos y espacios finales y el flujo.
 */
function partesDe(ruta: string, win = false): string[] {
  const partes = ruta.toLowerCase().split(/[\\/]/).filter(Boolean);
  if (!win) return partes;
  return partes.map((x, i) => {
    if (x === "." || x === "..") return x;
    const sinFlujo = i > 0 && x.includes(":") ? x.slice(0, x.indexOf(":")) : x;
    return sinFlujo.replace(/[. ]+$/, "") || x;
  });
}

/** Un tramo que puede ser un nombre corto de Windows (`_SSH~1`, `CLAVES~1.ENV`). */
const CORTO = /~\d/;

/**
 * La ruta con los nombres largos, para una que trae un tramo con `~N`: la real de lo que está y el resto pegado. `null` si un tramo con `~N`
 * no se puede resolver (no está, no se puede leer): no hay cómo saber a qué nombre lleva.
 */
function rutaLarga(ruta: string, real: (ruta: string) => string): string | null {
  const p = /^[A-Za-z]:|\\/.test(ruta) ? path.win32 : path.posix;
  const cola: string[] = [];
  for (let actual = ruta; ; ) {
    try {
      return cola.length ? p.join(real(actual), ...cola) : real(actual);
    } catch {
      const padre = p.dirname(actual);
      const tramo = p.basename(actual);
      if (padre === actual || CORTO.test(tramo)) return null;
      cola.unshift(tramo);
      actual = padre;
    }
  }
}

/**
 * Lo de Trama. De `cuentas` se tapan las claves y no la carpeta entera: ahí adentro cada cuenta agregada guarda también sus planes y sus
 * imágenes, que se ven como los de la principal.
 */
const TRAMA_NO_SE_MUESTRA = [...CLAVES_DE_TRAMA.filter((f) => f !== "cuentas"), ...Object.values(CLAVES_DE_CUENTA).flatMap((l) => l.map((f) => `cuentas/*/${f}`))];

/**
 * Los lugares de claves. Se buscan en cualquier parte de la ruta y no sólo en la carpeta personal: así valen igual `C:\Users\ana`,
 * `/mnt/c/Users/ana` y una copia de respaldo. Además de lo compartido, lo que en el encierro tapa Claude Code por su cuenta y los lugares de
 * Windows.
 */
export const LUGARES: string[] = [
  ...[".config/trama", "AppData/Local/trama/config"].flatMap((d) => TRAMA_NO_SE_MUESTRA.map((f) => `${d}/${f}`)),
  ".credentials.json",
  ".config/gcloud",
  ".azure",
  "AppData/Roaming/gcloud",
  "AppData/Roaming/GitHub CLI/hosts.yml",
  // El historial de PowerShell, en Windows y en Linux.
  "PSReadLine",
  "psreadline",
];
const NO_SE_MUESTRAN: string[][] = [...CLAVES_DE_CASA, ...FORMATOS, ...LUGARES].map((x) => partesDe(x));

/** ¿`parte` cumple con `patron`, que puede llevar un `*` al principio o al final? */
const cumple = (parte: string, patron: string): boolean =>
  patron.startsWith("*") ? parte.endsWith(patron.slice(1)) : patron.endsWith("*") ? parte.startsWith(patron.slice(0, -1)) : parte === patron;

const contiene = (partes: string[], patron: string[]): boolean => partes.some((_, i) => i + patron.length <= partes.length && patron.every((p, k) => cumple(partes[i + k]!, p)));

/**
 * Todo lo anterior como patrones (`**`, `*`), relativos a cualquier carpeta: para Grok, que sólo entiende reglas (grok-lider.ts). Lo de agy va
 * entero, con `brain/`: no se puede decir «menos ésa» y Grok no tiene qué leer ahí. Las claves que están movidas salen de `clavesMovidas`.
 */
export function globsSecretos(): string[] {
  const lugares = [...CLAVES_DE_CASA, ...FORMATOS, ...LUGARES, ...CLAVES_DE_TRAMA.map((f) => `.config/trama/${f}`)];
  const agy = ["**/.gemini/mcp_config.json", "**/.gemini/**/mcp_config.json", "**/.gemini/antigravity-cli/**"];
  return [...new Set([...REGLAS_DE_NOMBRE.flatMap((r) => r.globs), ...lugares.flatMap((l) => [`**/${l}`, `**/${l}/**`]), ...agy])];
}

/** El mismo patrón sin distinguir mayúsculas, con una clase por letra: en Linux Grok las distingue y `esSecreto` no. */
export const sinMayusculas = (glob: string): string => glob.replace(/[a-z]/gi, (l) => `[${l.toLowerCase()}${l.toUpperCase()}]`);

/** De la carpeta de agy sólo se muestra `brain/`, donde deja sus planes e imágenes. Su `mcp_config.json` (con claves de servidores) va en `.gemini`. */
function esDeAgy(partes: string[]): boolean {
  if (partes.includes(".gemini") && partes[partes.length - 1] === "mcp_config.json") return true;
  const i = partes.findIndex((p, k) => p === ".gemini" && partes[k + 1] === "antigravity-cli");
  return i >= 0 && partes.length > i + 2 && partes[i + 2] !== "brain";
}

/** Las claves que esta máquina tiene en otro lugar porque una variable o una cuenta agregada las mueve. */
export function clavesMovidas(o: { env?: Env; home?: string; plat?: Plataforma } = {}): string[] {
  const env = o.env ?? process.env;
  const plat = o.plat ?? plataformaActual();
  const home = o.home ?? homeDe(env, plat);
  const trama = configTrama(env, home, plat);
  return [
    ...TRAMA_NO_SE_MUESTRA.map((f) => path.join(trama, f)),
    ...(env.TRAMA_CLAVES ? [path.resolve(env.TRAMA_CLAVES)] : []),
    ...(env.CODEX_HOME ? [path.resolve(env.CODEX_HOME, "auth.json")] : []),
    ...(env.GROK_HOME ? ["auth.json", "mcp_credentials.json"].map((f) => path.resolve(env.GROK_HOME!, f)) : []),
    ...(env.XDG_DATA_HOME ? [path.resolve(env.XDG_DATA_HOME, "opencode", "auth.json")] : []),
    ...clavesDeCuentas({ env, home }),
  ];
}

/** ¿Esa ruta está en un lugar de claves? Vale para una carpeta (`~/.ssh`), que por el nombre solo no se tapa: `src/secrets/` es código. */
export function enLugarSecreto(ruta: string, movidas: readonly string[] = clavesMovidas(), o: Reglas = {}): boolean {
  return segunRutas(ruta, o, (partes) => lugarDeClaves(partes, movidas, esDeWindows(ruta, o)));
}

function lugarDeClaves(partes: string[], movidas: readonly string[], win: boolean): boolean {
  return (
    esDeAgy(partes) ||
    NO_SE_MUESTRAN.some((p) => contiene(partes, p)) ||
    movidas.some((m) => {
      const p = partesDe(m, win);
      return p.length <= partes.length && p.every((x, i) => cumple(partes[i]!, x));
    })
  );
}

/** `tapa` sobre la ruta como vino y, en Windows con nombres cortos, también sobre la larga; si no se puede saber cuál es, se tapa. */
function segunRutas(ruta: string, o: Reglas, tapa: (partes: string[]) => boolean): boolean {
  const win = esDeWindows(ruta, o);
  const partes = partesDe(ruta, win);
  if (tapa(partes)) return true;
  if (!win || !partes.some((x) => CORTO.test(x))) return false;
  const larga = rutaLarga(ruta, o.real ?? realpathSync.native);
  return larga === null || tapa(partesDe(larga, true));
}

/** ¿Ese archivo es de claves o credenciales? Sólo mira el texto de la ruta: para un enlace está `rutaMostrable`. */
export function esSecreto(ruta: string, movidas: readonly string[] = clavesMovidas(), o: Reglas = {}): boolean {
  const win = esDeWindows(ruta, o);
  return segunRutas(ruta, o, (partes) => {
    const nombre = partes.at(-1) ?? "";
    return seTapa(nombre) || (/^(credential|secret)(\.|$)/.test(nombre) && !EXT_CODIGO.test(nombre)) || lugarDeClaves(partes, movidas, win);
  });
}

/**
 * La ruta real de `ruta`, sin enlaces, o `null` si la pedida o la real son un secreto (`es`: cómo se decide; para una carpeta, `enLugarSecreto`).
 * Es una foto de ese momento: después alguien puede cambiar el archivo, o una carpeta del camino, por un enlace. Por eso se abre con `abrirReal`.
 * Lanza si el archivo no está.
 */
export async function rutaMostrable(ruta: string, movidas: readonly string[] = clavesMovidas(), es: typeof esSecreto = esSecreto): Promise<string | null> {
  if (es(ruta, movidas)) return null;
  const real = await realpath(ruta);
  return es(real, movidas) ? null : real;
}

export type Apertura = {
  plat?: NodeJS.Platform;
  abrir?: (ruta: string) => Promise<FileHandle>;
  real?: (ruta: string) => Promise<string>;
};

/**
 * Abre para leer una ruta que dio `rutaMostrable`. Con el archivo ya abierto comprueba que sea ése y no otro al que llevó un enlace puesto en el
 * medio; si no, lanza. En Linux, con `/proc`. En Windows, la ruta tiene que seguir siendo la real y abrirla de nuevo tiene que dar el mismo
 * archivo (se comparan dos abiertos: `stat` por nombre no siempre numera igual que `fstat`). En macOS no hay con qué y esa carrera queda.
 * Un enlace duro no se detecta en ninguno.
 */
export async function abrirReal(real: string, o: Apertura = {}): Promise<FileHandle> {
  const plat = o.plat ?? process.platform;
  const abrir = o.abrir ?? ((r: string) => open(r, "r"));
  const f = await abrir(real);
  if (plat !== "linux" && plat !== "win32") return f;
  const esElMismo = async (): Promise<boolean> => {
    if (plat === "linux") return (await readlink(`/proc/self/fd/${f.fd}`)) === real;
    if ((await (o.real ?? realpath)(real)).toLowerCase() !== real.toLowerCase()) return false;
    const otro = await abrir(real);
    try {
      const [a, b] = await Promise.all([f.stat({ bigint: true }), otro.stat({ bigint: true })]);
      return a.ino === b.ino && a.dev === b.dev;
    } finally {
      await otro.close();
    }
  };
  if (await esElMismo().catch(() => false)) return f;
  await f.close();
  throw new Error("el archivo cambió mientras se abría");
}
