// Qué entorno le llega a un worker (idea 84). Hereda el de `pa` MENOS lo que tiene pinta de clave: `*_API_KEY`, `*_TOKEN`, `*SECRET*`,
// `*PASSWORD*` y parecidos, los valores con forma de clave conocida aunque la variable se llame de otra forma, y `SSH_AUTH_SOCK` si el
// proyecto no usa SSH.
//
// Por qué una lista de prohibidas y no una de permitidas: un worker corre las herramientas de cualquier proyecto (cargo, CUDA, Java, nix,
// Wayland, proxies, D-Bus, `systemctl --user`, MSVC en Windows…) y cada una lee variables propias que nadie enumeró; una lista corta
// rompía callada la primera que faltara, y el worker perdía la corrida buscando por qué. Lo que importa (que no viajen claves) se
// reconoce por el nombre y por la forma del valor.
//
// Salida de emergencia, por proyecto: `env_worker` en su entrada del registry (`["MI_API_KEY", "AWS_*"]` o "MI_API_KEY AWS_*"), y por
// corrida `PA_ENV_WORKER="MI_API_KEY"`. ANTHROPIC_API_KEY no la abre nadie: el `claude` oficial corre con la suscripción, nunca con API.
//
// Lo que `pa` pone a propósito en el proceso del motor (la cuenta elegida, la key de NVIDIA para opencode, las ANTHROPIC_* de un modelo
// local) se suma DESPUÉS de este filtro.
import { spawnSync } from "node:child_process";
import type { Env, Pa } from "./entorno.ts";
import { registryPorSlug } from "./ramas.ts";

/** Nombres que nunca se sacan: las de `pa`, Trama y su motor, y dos ajustes que parecen clave y no lo son. */
const SIEMPRE = /^(PA|TRAMA|HILOS)_|^AGY_CLI_FORCE_FILE_TOKEN_STORAGE$/i;
/** `TOKENS` en plural es un número (CLAUDE_CODE_MAX_OUTPUT_TOKENS): sólo cuenta el singular al final. */
const NOMBRE_CLAVE =
  /SECRET|PASSWORD|PASSWD|PASSPHRASE|CREDENTIALS?$|API_?KEY|(ACCESS|PRIVATE|ENCRYPTION|SIGNING|MASTER|AUTH|DEPLOY|SERVICE_ROLE)_?KEY(_ID)?$|(^|[^A-Z])TOKEN$|AUTH_?TOKEN$|(^|_)(PAT|PASS)$/i;
/** Claves conocidas por su forma: Anthropic/OpenAI, GitHub, GitLab, Slack, AWS, Google, npm, Hugging Face y una clave privada entera. */
const VALOR_CLAVE =
  /^(sk-[A-Za-z0-9_-]{20,}|gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}|glpat-[A-Za-z0-9_-]{18,}|xox[abeoprs]-[A-Za-z0-9-]{10,}|(AKIA|ASIA)[A-Z0-9]{16}|AIza[A-Za-z0-9_-]{30,}|npm_[A-Za-z0-9]{30,}|hf_[A-Za-z0-9]{30,})$|-----BEGIN [A-Z ]*PRIVATE KEY-----/;

export const pareceClave = (nombre: string, valor = ""): boolean => !SIEMPRE.test(nombre) && (NOMBRE_CLAVE.test(nombre) || VALOR_CLAVE.test(valor.trim()));

export interface OpcionesEntornoWorker {
  /** Nombres (o `PREFIJO_*`) que el proyecto o la corrida dejan pasar igual. */
  permitidas?: string[];
  /** ¿El proyecto usa SSH (un remoto `git@…` o commits firmados con SSH)? Sólo entonces va SSH_AUTH_SOCK. */
  usaSsh?: boolean;
  /** El `claude` oficial entra con CLAUDE_CODE_OAUTH_TOKEN si la persona inició sesión así: es su propio login, no una clave ajena. */
  claude?: boolean;
}

/** El entorno del worker y los nombres (nunca los valores) que quedaron afuera. */
export function entornoWorker(env: Env, o: OpcionesEntornoWorker = {}): { env: Env; sacadas: string[] } {
  const permitidas = (o.permitidas ?? []).map((p) => new RegExp(`^${p.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*")}$`, "i"));
  const r: Env = {};
  const sacadas: string[] = [];
  for (const [k, v] of Object.entries(env)) {
    if (v === undefined) continue;
    const n = k.toUpperCase();
    const pasa =
      n === "ANTHROPIC_API_KEY"
        ? false
        : permitidas.some((p) => p.test(k)) ||
          (n === "SSH_AUTH_SOCK" ? o.usaSsh === true : (o.claude === true && n === "CLAUDE_CODE_OAUTH_TOKEN") || !pareceClave(k, v));
    if (pasa) r[k] = v;
    else sacadas.push(k);
  }
  return { env: r, sacadas: sacadas.sort() };
}

const lista = (x: unknown): string[] =>
  (Array.isArray(x) ? x : typeof x === "string" ? x.split(/[\s,]+/) : []).filter((s): s is string => typeof s === "string" && /^[A-Za-z_][A-Za-z0-9_]*\*?$/.test(s));

/** Lo que dejan pasar el registry (`env_worker` del proyecto) y `PA_ENV_WORKER`. Sin registry: sólo la variable. */
export function permitidasDe(pa: Pa, slug: string): string[] {
  const crudo = registryPorSlug(pa, slug, "env_worker");
  let campo: unknown = crudo;
  try {
    if (crudo.startsWith("[")) campo = JSON.parse(crudo);
  } catch {
    /* vale como texto */
  }
  return [...lista(pa.env.PA_ENV_WORKER), ...lista(campo)];
}

/** ¿El git de `ruta` habla SSH? Un remoto `git@host:…` o `ssh://`, una reescritura `url.…insteadOf`, o commits firmados con SSH. */
export function proyectoUsaSsh(ruta: string, env: Env): boolean {
  try {
    const r = spawnSync("git", ["-C", ruta, "config", "--get-regexp", "^(remote\\..*\\.(push)?url|url\\..*\\.(push)?insteadof|gpg\\.format)$"], {
      env: env as NodeJS.ProcessEnv, encoding: "utf8", timeout: 5000, windowsHide: true,
    });
    return (r.stdout ?? "").split("\n").some((l) => /^gpg\.format ssh$/i.test(l) || /(^|[\s.])ssh:\/\//i.test(l) || /(^url\.|\s)([^\s/@:]+@)?[A-Za-z0-9_.-]{2,}:(?!\/\/)/.test(l));
  } catch {
    return false;
  }
}

/** El entorno de la corrida, ya filtrado (lo usan todos los motores). */
export function entornoDeCorrida(pa: Pa, c: { slug: string; ruta: string; motor?: string }): { env: Env; sacadas: string[] } {
  return entornoWorker(pa.env, {
    permitidas: permitidasDe(pa, c.slug),
    usaSsh: Boolean(pa.env.SSH_AUTH_SOCK) && proyectoUsaSsh(c.ruta, pa.env),
    claude: (c.motor ?? "claude") === "claude",
  });
}

/** La línea para el jefe cuando algo quedó afuera (sólo nombres), o "". */
export function avisoSacadas(sacadas: string[], slug: string): string {
  const s = sacadas.filter((x) => x.toUpperCase() !== "SSH_AUTH_SOCK" && x.toUpperCase() !== "ANTHROPIC_API_KEY");
  if (!s.length) return "";
  return `pa: el worker de '${slug}' no recibe ${s.length === 1 ? "una variable" : `${s.length} variables`} con pinta de clave: ${s.join(", ")}. Si el proyecto la necesita: env_worker en su entrada del registry, o PA_ENV_WORKER=<nombre>.\n`;
}
