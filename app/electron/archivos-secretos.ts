// Qué archivos son claves o credenciales: la única lista. La usan el encierro de los lectores (cli/pa/encierro.ts), que los tapa para la
// terminal, y los canales que entregan un archivo por su ruta (archivo-ver.ts, archivo-existe.ts, imagen-local.ts), que no los muestran.
// La regla por nombre es la de `esArchivoSecreto` (cli/pa/motores/privacidad.ts). Nada de acá lee el contenido de una credencial.
import { readFileSync, realpathSync } from "node:fs";
import { realpath } from "node:fs/promises";
import path from "node:path";
import { esArchivoSecreto, EXT_CODIGO } from "./cli/pa/motores/privacidad.ts";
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
  .gemini/oauth_creds.json .gemini/antigravity-cli/antigravity-oauth-token .local/share/opencode/auth.json .grok/auth.json`
  .trim()
  .split(/\s+/);

/** Las claves que guarda Trama en su carpeta de configuración. */
export const CLAVES_DE_TRAMA = ["claves.env", "token", "cuentas", "maquinas-sudo*"];

/** El formato de secretos de la casa. Con comodín: así queda tapado también uno que aparezca a mitad de la corrida. */
export const FORMATOS = [".secretos", "*.secreto"];

/**
 * ¿Se tapa por el nombre? La regla de `esArchivoSecreto`, salvo el código que se llama así (`secrets.py`, `credentials.ts`). Claude Code no la puede
 * decir en su configuración (sólo entiende `*` y `**`, y recorre el proyecto por cada `**` en cada comando): `pa` busca los archivos al lanzar.
 */
export const seTapa = (nombre: string): boolean => esArchivoSecreto(nombre) && !(/^(secrets|credentials)/.test(nombre) && EXT_CODIGO.test(nombre));

/** Dónde guarda la sesión cada proveedor, adentro de la carpeta propia de una cuenta agregada (`entorno`, cli/cuentas.ts). */
const CLAVES_DE_CUENTA: Record<string, string[]> = {
  claude: [".credentials.json", ".claude.json"],
  chatgpt: ["auth.json"],
  google: [".gemini/oauth_creds.json", ".gemini/antigravity-cli/antigravity-oauth-token", ".local/share/keyrings"],
  opencode: ["data/opencode/auth.json"],
};

/** Las claves de las cuentas agregadas (cuentas.json): las que tienen `dir` propio quedan fuera de la carpeta de Trama. */
export function clavesDeCuentas(o: { env: Env; home: string }): string[] {
  const f = path.resolve(o.env.TRAMA_CUENTAS || path.join(o.env.TRAMA_CUENTAS_HOME || o.home, ".config", "trama", "cuentas.json"));
  try {
    const j = JSON.parse(readFileSync(f, "utf8")) as { cuentas?: { id?: unknown; proveedor?: unknown; dir?: unknown }[] };
    return (j.cuentas ?? []).flatMap((c) => {
      const claves = CLAVES_DE_CUENTA[String(c?.proveedor)];
      const dir = typeof c?.dir === "string" && c.dir ? c.dir.replace(/^~(?=[\\/]|$)/, () => o.home) : typeof c?.id === "string" && c.id ? path.join(path.dirname(f), "cuentas", c.id) : "";
      if (!claves || !dir) return [];
      // Con su ruta y con la real: la carpeta puede ser un enlace.
      const carpetas = new Set([path.resolve(dir)]);
      try {
        carpetas.add(realpathSync(path.resolve(dir)));
      } catch {
        /* todavía no existe */
      }
      return [...carpetas].flatMap((d) => claves.map((x) => path.join(d, x)));
    });
  } catch {
    return [];
  }
}

// ---- Lo que no se muestra (los canales que entregan un archivo por su ruta) ----

/** Una ruta en partes, en minúsculas y con cualquiera de las dos barras: en Windows (y en macOS) `CLAVES.ENV` es el mismo archivo. */
const partesDe = (ruta: string): string[] => ruta.toLowerCase().split(/[\\/]/).filter(Boolean);

/**
 * Se buscan en cualquier parte de la ruta y no sólo en la carpeta personal: así valen igual `C:\Users\ana`, `/mnt/c/Users/ana` y una copia de
 * respaldo. Además de lo compartido, lo que en el encierro tapa Claude Code por su cuenta y los lugares de Windows.
 */
const NO_SE_MUESTRAN: string[][] = [
  ...CLAVES_DE_CASA,
  ...FORMATOS,
  ...[".config/trama", "appdata/local/trama/config"].flatMap((d) => CLAVES_DE_TRAMA.map((f) => `${d}/${f}`)),
  ".credentials.json",
  ".config/gcloud",
  ".azure",
  "appdata/roaming/gcloud",
  "appdata/roaming/github cli/hosts.yml",
].map(partesDe);

/** ¿`parte` cumple con `patron`, que puede llevar un `*` al principio o al final? */
const cumple = (parte: string, patron: string): boolean =>
  patron.startsWith("*") ? parte.endsWith(patron.slice(1)) : patron.endsWith("*") ? parte.startsWith(patron.slice(0, -1)) : parte === patron;

const contiene = (partes: string[], patron: string[]): boolean => partes.some((_, i) => i + patron.length <= partes.length && patron.every((p, k) => cumple(partes[i + k]!, p)));

/** De la carpeta de agy sólo se muestra `brain/`, donde deja sus planes e imágenes. */
function esDeAgy(partes: string[]): boolean {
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
    ...CLAVES_DE_TRAMA.map((f) => path.join(trama, f)),
    ...(env.TRAMA_CLAVES ? [path.resolve(env.TRAMA_CLAVES)] : []),
    ...[env.CODEX_HOME, env.GROK_HOME].flatMap((d) => (d ? [path.resolve(d, "auth.json")] : [])),
    ...clavesDeCuentas({ env, home }),
  ];
}

/** ¿Esa ruta es de claves o credenciales? Sólo mira el texto de la ruta: para un enlace está `rutaMostrable`. */
export function esSecreto(ruta: string, movidas: readonly string[] = clavesMovidas()): boolean {
  const partes = partesDe(ruta);
  const nombre = partes[partes.length - 1] ?? "";
  return (
    seTapa(nombre) ||
    (/^(credential|secret)(\.|$)/.test(nombre) && !EXT_CODIGO.test(nombre)) ||
    esDeAgy(partes) ||
    NO_SE_MUESTRAN.some((p) => contiene(partes, p)) ||
    movidas.some((m) => {
      const p = partesDe(m);
      return p.length <= partes.length && p.every((x, i) => cumple(partes[i]!, x));
    })
  );
}

/**
 * La ruta real de `ruta`, sin enlaces, o `null` si la pedida o la real son un secreto. Quien la llama lee la que devuelve y no la pedida: si el
 * enlace cambia en el medio, no se lee otra cosa. Lanza si el archivo no está.
 */
export async function rutaMostrable(ruta: string, movidas: readonly string[] = clavesMovidas()): Promise<string | null> {
  if (esSecreto(ruta, movidas)) return null;
  const real = await realpath(ruta);
  return esSecreto(real, movidas) ? null : real;
}
