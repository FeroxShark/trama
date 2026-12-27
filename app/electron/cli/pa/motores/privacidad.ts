// Los candados de contenido antes de mandar una tarea a otra empresa (agy, codex, opencode remotos, dsh): un pedido con pinta de
// secreto y un repo que trackea archivos de secretos. Copia de gemini_secreto_en, gemini_secreto_trackeado y gemini_privacidad de
// motor/bin/pa. Un falso positivo no manda nada a otra empresa. Desde 2026-12-09 (decisión del dueño) los motores tienen las mismas
// capacidades que Claude: red, URLs, rutas de afuera e instalar paquetes ya no son candado (`afueraEn` se borró). Qué pasa cuando salta
// (B152, política en `politica.ts`; el bash congelado cae siempre a Claude): con un `-m` explícito a otro motor la corrida sale 96
// diciendo qué lo disparó (sacarlo del brief, o relanzar con `-m claude-…` o sin `-m`), sin pasar a Claude por su cuenta; si el modelo
// lo eligió reparto o una sustitución, cae a Claude con el motivo en el aviso, pero sólo con Claude instalado y con sesión (si no, 96).
// `chequeo.ts` devuelve el motivo con su clase (`Motivo.candado`): no se decide por el texto.
import { spawnSync } from "node:child_process";

/** grep -E mira línea por línea: `^`/`$` son los bordes de cada línea y ningún patrón cruza un salto. */
const enAlgunaLinea = (re: RegExp, t: string) => t.split("\n").some((l) => re.test(l));

const CLAVE_API = /(^|[^A-Za-z0-9])sk-[A-Za-z0-9_-]{4,}|gh[pousr]_[A-Za-z0-9]{6,}|github_pat_[A-Za-z0-9_]{6,}|AIza[0-9A-Za-z_-]{8,}|xox[abprs]-[A-Za-z0-9-]{4,}|AKIA[0-9A-Z]{12,}/;
const MAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/;
const TELEFONO = /(^|[^0-9])(\+[0-9]{1,3}[ -]?[0-9]{2,4}[ -]?[0-9]{3,4}[ -]?[0-9]{3,4}|\(?0?[0-9]{2,4}\)?[ -][0-9]{3,4}[ -][0-9]{4})([^0-9]|$)/;

const HASH_GIT = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
/** Deja pasar únicamente `auditado`, entero y como palabra suelta, y sólo si es un commit del repo. */
const elAuditado = (repo: string, auditado: string) => (tok: string) =>
  tok === auditado && HASH_GIT.test(tok) && spawnSync("git", ["-C", repo, "cat-file", "-e", `${tok}^{commit}`], { windowsHide: true }).status === 0;

/** Qué encontró el pedido con pinta de secreto («una clave de API», «un mail»…), o "" si nada. */
export function secretoEn(t: string, permitido?: (tok: string) => boolean): string {
  if (enAlgunaLinea(CLAVE_API, t)) return "una clave de API";
  if (t.includes("-----BEGIN")) return "una clave privada (-----BEGIN)";
  if (enAlgunaLinea(MAIL, t)) return "un mail";
  if (enAlgunaLinea(TELEFONO, t)) return "un teléfono";
  for (const l of t.split("\n")) {
    for (const tok of l.match(/[A-Za-z0-9_+=]{32,}/g) ?? []) {
      // `permitido` sólo llega en una corrida de `--auditar`: el hash del commit que se audita no es un secreto
      if (permitido?.(tok)) continue;
      if (/[0-9]/.test(tok) && /[A-Za-z]/.test(tok)) return "un token largo";
    }
  }
  return "";
}

/** Una regla por el nombre y los patrones de Grok que la dicen (`electron/grok-lider.ts`): van juntos para que no se desparejen. */
export type ReglaDeNombre = { re: RegExp; globs: string[] };

/** El formato de secretos de la casa: la extensión `.secreto` o cualquier cosa dentro de una carpeta `.secretos/`. */
const FORMATO_SECRETO = /(^|[\\/])\.secretos[\\/]|\.secreto$/i;

const exacto = (s: string) => s.replace(/\./g, "\\.");
const EXTENSIONES = ["pem", "key", "p12", "pfx", "kdbx", "keystore", "llave"];
const PREFIJOS = ["id_rsa", "id_dsa", "id_ecdsa", "id_ed25519", "credentials", "secrets"];

/** Las de `esArchivoSecreto` que miran sólo el nombre. */
export const REGLAS_ESENCIALES: ReglaDeNombre[] = [
  ...[".env", ".netrc", "claves.env"].map((n) => ({ re: new RegExp(`^${exacto(n)}$`), globs: [`**/${n}`] })),
  { re: /^\.env\./, globs: ["**/.env.*"] },
  { re: new RegExp(`\\.(${EXTENSIONES.join("|")})$`), globs: EXTENSIONES.map((x) => `**/*.${x}`) },
  { re: new RegExp(`^(${PREFIJOS.join("|")})`), globs: PREFIJOS.map((x) => `**/${x}*`) },
  // Un `id_…` sin punto. El patrón no puede decir «sin punto» y tapa de más.
  { re: /^id_[^.]*$/, globs: ["**/id_*"] },
];

/** ¿Es de secretos? Recibe un nombre o una ruta (el `case` del bash, en orden, más el formato `.secreto`/`.secretos/`). */
export function esArchivoSecreto(ruta: string): boolean {
  if (FORMATO_SECRETO.test(ruta)) return true;
  const nombre = ruta.slice(Math.max(ruta.lastIndexOf("/"), ruta.lastIndexOf("\\")) + 1);
  if (/\.(example|sample|template|dist|pub)$/.test(nombre)) return false;
  return REGLAS_ESENCIALES.some((r) => r.re.test(nombre));
}

// Nombre de secretos con extensión de código (`secrets.py`, `credentials.ts`): ahí el nombre no alcanza, mira el contenido.
export const EXT_CODIGO = /\.(py|ts|tsx|js|jsx|mjs|cjs|rs|go|rb|java|kt|sh|qml)$/;
const PREFIJO_SECRETO_CODIGO = /(^|[^A-Za-z0-9])sk-[A-Za-z0-9_-]{4,}|sk_live_[A-Za-z0-9]{4,}|gh[pousr]_[A-Za-z0-9]{6,}|github_pat_[A-Za-z0-9_]{6,}|AIza[0-9A-Za-z_-]{8,}|xox[abp]-[A-Za-z0-9-]{4,}|AKIA[0-9A-Z]{12,}|-----BEGIN[A-Z ]*PRIVATE KEY/;
const ASIGNA_SECRETO = /(key|token|secret|password|pass)[A-Za-z0-9_]*["'`]?\s*[:=]\s*["'`][A-Za-z0-9+/=_-]{32,}["'`]/i;
const BYTES_LEIDOS = 64 * 1024;

/** ¿El contenido del HEAD de un archivo de código con nombre de secretos pinta de secreto? No se puede leer → sí (sólo cuesta cupo). */
function contenidoParecidoASecreto(repo: string, ruta: string): boolean {
  const r = spawnSync("git", ["-C", repo, "show", `HEAD:${ruta}`], { maxBuffer: 256 * 1024 * 1024, windowsHide: true });
  if (r.error || r.status !== 0) return true;
  const t = (r.stdout ?? Buffer.alloc(0)).subarray(0, BYTES_LEIDOS).toString("utf8");
  return PREFIJO_SECRETO_CODIGO.test(t) || ASIGNA_SECRETO.test(t);
}

/** El primer archivo de secretos trackeado en el HEAD del repo (de ahí sale el worktree), o "". */
export function secretoTrackeado(repo: string): string {
  const r = spawnSync("git", ["-C", repo, "ls-tree", "-r", "--name-only", "HEAD"], { encoding: "utf8", maxBuffer: 256 * 1024 * 1024, windowsHide: true });
  if (r.error) return "";
  for (const f of (r.stdout ?? "").split("\n")) {
    if (!f) continue;
    const nombre = f.slice(f.lastIndexOf("/") + 1);
    if (!esArchivoSecreto(f)) continue;
    if (!FORMATO_SECRETO.test(f) && /^(secrets|credentials)/.test(nombre) && EXT_CODIGO.test(nombre) && !contenidoParecidoASecreto(repo, f)) continue;
    return f;
  }
  return "";
}

/** A quién no se le manda, según el motor: el texto que dice el motivo de la caída. */
export type Destino = "Google" | "OpenAI" | "OpenCode" | string;

/**
 * ¿Es un modelo de nube de Ollama (`gpt-oss:120b-cloud`, `kimi-k2.5:cloud`)? Se pide al Ollama de la máquina, pero corre en
 * ollama.com: el pedido y el código salen, así que pasa por los candados como cualquier otro remoto.
 */
export const esOllamaNube = (modelo: string): boolean => /[:-]cloud$/i.test(modelo);

/** Los dos candados juntos → el motivo de la caída a Claude ("" = puede ir). `ruta` es la carpeta real del proyecto. */
export function privacidad(ruta: string, tarea: string, destino: Destino = "Google", auditado = ""): string {
  const m = secretoEn(tarea, auditado ? elAuditado(ruta, auditado) : undefined);
  if (m) return `el pedido parece traer ${m} (no se manda a ${destino})`;
  const f = secretoTrackeado(ruta);
  if (f) return `el repo trackea un archivo de secretos (${f})`;
  return "";
}
