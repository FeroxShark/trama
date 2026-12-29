// Qué entorno le llega a un worker (idea 84). Hereda el de `pa` MENOS lo que tiene pinta de clave: `*_API_KEY`, `*_TOKEN`, `*SECRET*`,
// `*PASSWORD*`, `*_KEY` y parecidos, los valores con forma de clave conocida aunque la variable se llame de otra forma, las URL con
// contraseña y `SSH_AUTH_SOCK` si el proyecto no usa SSH.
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
import { ENV_PAGO_OK } from "./pago.ts";
import { registryPorSlug } from "./ramas.ts";

/** Las de `pa`, Trama y su motor: pasan todas menos las que se llaman como una clave (`TRAMA_REPORTES_CLAVE`, `TRAMA_TOKEN`). */
const PROPIA = /^(PA|TRAMA|HILOS)_/i;
/** Un interruptor (`TRAMA_TOKEN=0`) o un valor vacío no es una clave. */
const APAGADOR = /^(|0|1|true|false)$/i;
/** `TOKENS` en plural es un número (CLAUDE_CODE_MAX_OUTPUT_TOKENS): sólo cuenta el singular al final. */
const NOMBRE_CLAVE =
  /SECRET|PASSWORD|PASSWD|PASSPHRASE|CREDENTIALS?$|API_?KEY|(ACCESS|PRIVATE|ENCRYPTION|SIGNING|MASTER|AUTH|DEPLOY|SERVICE_ROLE)_?KEY(_ID)?$|(^|[^A-Z])TOKEN$|AUTH_?TOKEN$|(^|_)(PAT|PASS|CLAVE)$/i;
/** Cualquier otro nombre que termine en `_KEY` (`STRIPE_KEY`), salvo los que no guardan un secreto y un build puede necesitar: los públicos
 * (también los que un bundler mete en la página: `VITE_*`, `NEXT_PUBLIC_*`…), los de caché u orden y la huella de GPG. */
const TERMINA_KEY = /_KEY$/i;
const KEY_LIBRE = /(^|_)(PUBLIC|PUBLISHABLE)(_|$)|^(VITE|REACT_APP|GATSBY)_|(^|_)(CACHE|SORT|PARTITION|PRIMARY|FOREIGN|HOT|COMPOSE|MODIFIER|GPG)_KEY$/i;
/** `SSL_KEY=/etc/ssl/x.pem`, `C:/claves/x.pem`: el valor es dónde está, no la clave. */
const ES_RUTA = /^(~|\.{1,2})?\/[\w. @-]+(\/[\w. @-]+)+$|^[A-Za-z]:[\\/][^*?"<>|]+$/;
/** Claves conocidas por su forma: Anthropic/OpenAI, Stripe, GitHub, GitLab, Slack, AWS, Google, npm, Hugging Face y una clave privada entera. */
const VALOR_CLAVE =
  /^(sk-[A-Za-z0-9_-]{20,}|[sr]k_(?:live|test)_[A-Za-z0-9]{10,}|whsec_[A-Za-z0-9+/=]{16,}|gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}|glpat-[A-Za-z0-9_-]{18,}|xox[abeoprs]-[A-Za-z0-9-]{10,}|(AKIA|ASIA)[A-Z0-9]{16}|AIza[A-Za-z0-9_-]{30,}|npm_[A-Za-z0-9]{30,}|hf_[A-Za-z0-9]{30,})$|-----BEGIN [A-Z ]*PRIVATE KEY-----/;

/** Una URL con contraseña (`postgres://ana:clave@host/base`, `redis://:clave@host`), esté donde esté en el valor. */
const URL_CON_CLAVE = /[a-z][a-z0-9+.-]*:\/\/[^\s/?#@:]*:[^\s/?#@]+@/i;
/** `HTTPS_PROXY`, `npm_config_proxy`, `GOPROXY`: sin el proxy no hay red ni build, así que pasan con su contraseña. */
const ES_PROXY = /PROXY$/i;

export function pareceClave(nombre: string, valor = ""): boolean {
  const v = valor.trim();
  if (VALOR_CLAVE.test(v)) return true;
  if (PROPIA.test(nombre)) return NOMBRE_CLAVE.test(nombre) && !APAGADOR.test(v);
  if (NOMBRE_CLAVE.test(nombre)) return true;
  if (TERMINA_KEY.test(nombre) && !KEY_LIBRE.test(nombre) && !APAGADOR.test(v) && !ES_RUTA.test(v)) return true;
  return URL_CON_CLAVE.test(v) && !ES_PROXY.test(nombre);
}

const GIT_CONFIG_PAR = /^GIT_CONFIG_(KEY|VALUE)_\d+$/;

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
    // el ritmo de 5 h es de este lanzamiento: un `pa` que corra adentro decide por su cuenta
    if (n === "PA_SIN_RITMO" || n === "PA_RITMO_PEDIDO" || n === "PA_RITMO_ESPERO") continue;
    // «soy el hijo de --async» y lo aprobado para pagar aparte (pago.ts) son de este `pa`, no de su worker
    if (n === "PA_ASYNC" || n === ENV_PAGO_OK) continue;
    // lo mismo que este lanzamiento pague con créditos (creditos-claude.ts)
    if (n === "PA_CREDITOS_CLAUDE") continue;
    const pasa =
      n === "ANTHROPIC_API_KEY" || n === "TRAMA_CREDITOS_CLAUDE_KEY" // la de los créditos sólo se lee de claves.env
        ? false
        : permitidas.some((p) => p.test(k)) ||
          (n === "SSH_AUTH_SOCK" ? o.usaSsh === true : (o.claude === true && n === "CLAUDE_CODE_OAUTH_TOKEN") || !pareceClave(k, v));
    if (pasa) r[k] = v;
    else sacadas.push(k);
  }
  // git lee GIT_CONFIG_COUNT pares y, si falta uno, no corre ningún comando: si cae uno, caen todos
  if (sacadas.some((k) => GIT_CONFIG_PAR.test(k)))
    for (const k of Object.keys(r)) if (GIT_CONFIG_PAR.test(k) || k === "GIT_CONFIG_COUNT") delete r[k], sacadas.push(k);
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
  // las que no abre nadie no se nombran: el aviso ofrece cómo dejarlas pasar
  const s = sacadas.filter((x) => !["SSH_AUTH_SOCK", "ANTHROPIC_API_KEY", "TRAMA_CREDITOS_CLAUDE_KEY"].includes(x.toUpperCase()));
  const ssh = !sacadas.some((x) => x.toUpperCase() === "SSH_AUTH_SOCK") ? "" : `pa: el worker de '${slug}' va sin SSH_AUTH_SOCK: el git del proyecto no usa SSH. Si despliega por ssh con el agente: env_worker en su entrada del registry, o PA_ENV_WORKER=SSH_AUTH_SOCK.\n`;
  if (!s.length) return ssh;
  return `${ssh}pa: el worker de '${slug}' no recibe ${s.length === 1 ? "una variable" : `${s.length} variables`} con pinta de clave: ${s.join(", ")}. Si el proyecto la necesita: env_worker en su entrada del registry, o PA_ENV_WORKER=<nombre>.\n`;
}
