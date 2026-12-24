// ¿Lo que trae una rama es sensible? Lo miran «Integrar solo lo seguro» (electron/autointegrar.ts: no entra sola sin una auditoría
// buena de ese commit, auditoria.ts) y `pa --integrar` a mano (sólo avisa). Sensible: sudo, llaves o contraseñas, hooks que frenan,
// permisos, borrado de archivos, pagos o red expuesta. Se mira por rutas y por las líneas AGREGADAS de código: documentación, estilos,
// textos de la interfaz y pruebas no cuentan, y un comentario tampoco (un README que nombra «sudo» no es sensible).
import { git } from "../base/git.ts";

export type Archivo = {
  ruta: string;
  agregadas: string[];
  /** El archivo entero (como queda, o como estaba si la rama lo borra); sólo se lee para los hooks: tocar cualquier línea de uno que frena cuenta. */
  entero?: string;
};
export type Motivo = { tema: Tema; ruta: string; que: string };
export type Tema = "sudo" | "llaves o contraseñas" | "hooks que frenan" | "permisos" | "borrado de archivos" | "pagos" | "red expuesta";

/** Lo que nunca corre en la máquina de nadie: documentación, estilos, imágenes, textos traducidos, datos de muestra y pruebas. */
const NO_CUENTA =
  /\.(md|mdx|txt|rst|adoc|css|scss|svg|png|jpe?g|webp|gif|ico|woff2?|ttf|map|snap|lock)$|(^|\/)(tests?|__tests__|spec|fixtures?|i18n|locales|docs?|node_modules|dist)\/|(^|\/)(test_|prueba[-_]|medir[-_])[^/]*$|[._-](test|spec)\.[^/]+$|(^|\/)fixtures[^/]*$|(^|\/)package-lock\.json$/i;
export const cuenta = (ruta: string): boolean => !NO_CUENTA.test(ruta);

const RUTAS: readonly [Tema, RegExp][] = [
  ["sudo", /sudo|polkit|(^|\/)pam\.d\/|askpass|(^|\/)doas/i],
  ["llaves o contraseñas", /(^|[/._-])(claves?|llaves?|secretos?|secrets?|credencial(es)?|credentials?|passwords?|contrase[ñn]as?|keyring|llavero|authorized_keys)([/._-]|$)|(^|\/)\.env($|\.)/i],
  ["hooks que frenan", /(^|[/._-])(guard|guardias?|frenos?|candado)([/._-]|$)|(^|\/)\.husky\//i],
  ["permisos", /(^|[/._-])(permisos?|permissions?|autoaprueba)([/._-]|$)|(^|\/)\.claude\/settings[^/]*\.json$|(^|\/)CODEOWNERS$/i],
  ["borrado de archivos", /(^|[/._-])(borrar|borrado|papelera|limpiar|limpieza|podar)([/._-]|$)/i],
  ["pagos", /(^|[/._-])(pagos?|payments?|billing|facturaci[oó]n|cobros?)([/._-]|$)/i],
  ["red expuesta", /(^|[/._-])(sshd?_config|tailnet|tailscale|firewall|nftables|iptables|cloudflared|caddyfile|nginx)([/._-]|$)/i],
];

/** Los hooks de React (`src/hooks/useAlgo.ts`) no son hooks que frenen nada. */
const ES_HOOK = (ruta: string) => /(^|\/)(git)?hooks\//i.test(ruta) && !/(^|\/)src\/|(^|\/)use[A-Z]/.test(ruta);
/** Cómo niega algo un hook: la respuesta de Claude Code o salir con 2 (git: con 1). */
const FRENA = /permissionDecision|["']?decision["']?\s*:\s*["'](block|deny)|["'](deny|block)["']|\bexit(Code)?\s*(\(|=)?\s*[12]\b/;

/** Un borrado recursivo de algo temporal o que se vuelve a generar no es borrar lo de otro. */
const TEMPORAL = /te?mp|cach[eé]|node_modules|\b(dist|build|target)\b|prueba|sandbox/i;

/** Las variables que lo agregado arma como algo temporal (`casa = mkdtempSync(…)`): borrarlas tampoco cuenta. */
const temporales = (lineas: readonly string[]): Set<string> =>
  new Set(lineas.flatMap((l) => { const m = /([\w$]+)(?:\s*:\s*\w+)?\s*=(?!=)\s*(.*)/.exec(l); return m && TEMPORAL.test(m[2]!) ? [m[1]!] : []; }));
const borraTemporal = (l: string, tmp: ReadonlySet<string>) => TEMPORAL.test(l) || (l.match(/[\w$]+/g) ?? []).some((p) => tmp.has(p));

type Regla = { tema: Tema; re: RegExp; sólo?: RegExp; salvo?: RegExp };
const SHELL = /\.(sh|bash|zsh|fish|service|ya?ml)$|(^|\/)[^/.]+$/i;
const CONTENIDO: readonly Regla[] = [
  { tema: "sudo", re: /["'`](\/usr\/bin\/)?(sudo|pkexec|doas|run0)["'`]|\bSUDO_ASKPASS\b|\bNOPASSWD\b|\bpkexec\s/, salvo: /new Set\(/ },
  { tema: "sudo", re: /(^|[;&|(]|\b(then|do|else|if)\s)\s*!?\s*(sudo|doas|run0)\s+\S/, sólo: SHELL },
  { tema: "llaves o contraseñas", re: /-----BEGIN [A-Z ]*PRIVATE KEY|\bsk-[A-Za-z0-9_-]{20}|\bghp_[A-Za-z0-9]{20}|\bAKIA[0-9A-Z]{16}/ },
  { tema: "llaves o contraseñas", re: /claves\.env|\.credentials\.json|oauth_creds|\.ssh\/|authorized_keys|\bsafeStorage\b|\bsecret-tool\b|\b(create(Dec|C)ipheriv|scrypt(Sync)?|pbkdf2(Sync)?|timingSafeEqual|argon2|bcrypt)\b/ },
  { tema: "llaves o contraseñas", re: /(\benv(iron)?(\.|\[["']|\.get\(["'])|\$\{?)[A-Z0-9_]*(API_KEY|SECRET|PASSWORD|PASSWD|ACCESS_TOKEN|AUTH_TOKEN)\b/ },
  { tema: "permisos", re: /dangerously-?skip-?permissions|\bbypassPermissions\b|--allowed-?tools|\ballowedTools\b|\bsetfacl\b/i },
  { tema: "permisos", re: /\bch(mod|own)\b.*(\b0?o?[0-7]?77[0-7]\b|\b0?o?666\b|\b0?o?[2467]7[0-7]{2}\b|[augo]*[ao]\+\w*w|\+s\b|\broot\b)/ },
  { tema: "borrado de archivos", re: /\brm(Sync|dir)?\(.*recursive|\brmtree\(|\bremove_dir_all\(|\bRemove-Item\b.*-Recurse|\brm\s+(-\w+\s+)*-\w*[rR]|["']rm["']\s*,\s*["']-\w*r/ },
  { tema: "borrado de archivos", re: /\bfind\b.*\s-delete\b|\bshred\s|\bmkfs|\bdd\s.*\bof=|\bDROP\s+(TABLE|DATABASE)\b|\bTRUNCATE\s+TABLE\b|\bDELETE\s+FROM\b|\bgit\b.*(\bclean\b.*-\w*f|reset\b.*--hard|\bpush\b.*--force)/ },
  { tema: "pagos", re: /\b(stripe|mercado_?pago|paypal)\b/i },
  { tema: "red expuesta", re: /\b0\.0\.0\.0\b|["']::["']|\bINADDR_ANY\b|\b(ufw|firewall-cmd|iptables|nft)\s|\btailscale\b.*\b(serve|funnel)\b|\b(cloudflared|ngrok)\b|Access-Control-Allow-Origin/i },
  { tema: "red expuesta", re: /\.listen\(\s*[\w.]*(port|puerto|\d{2,5})\w*\s*(\)|,\s*(\(|function|async|\w+\s*=>))/i },
];

const COMENTARIO = /^\s*(\/\/|\/\*|\*|#|<!--|--\s)/;
/** La línea sin el comentario del final (`x(); // dice sudo`); una URL (`https://…`) no es un comentario. */
const sinComentario = (l: string) => (COMENTARIO.test(l) ? "" : l.replace(/\s(\/\/|#)\s.*$/, ""));

/** Por qué es sensible, un motivo por tema (el primero que aparece); `[]`: no lo es. Puro. */
export function motivosSensibles(archivos: readonly Archivo[]): Motivo[] {
  const r = new Map<Tema, Motivo>();
  const sumar = (tema: Tema, ruta: string, que: string) => void (r.has(tema) || r.set(tema, { tema, ruta, que: que.trim().slice(0, 120) }));
  for (const a of archivos) {
    if (!cuenta(a.ruta)) continue;
    for (const [tema, re] of RUTAS) if (re.test(a.ruta)) sumar(tema, a.ruta, "por el archivo que toca");
    if (ES_HOOK(a.ruta) && FRENA.test(a.entero ?? a.agregadas.join("\n"))) sumar("hooks que frenan", a.ruta, "el hook puede frenar una acción");
    const lineas = a.agregadas.map(sinComentario).filter(Boolean);
    const tmp = temporales(lineas);
    for (const l of lineas) {
      for (const g of CONTENIDO) if (!r.has(g.tema) && (!g.sólo || g.sólo.test(a.ruta)) && g.re.test(l) && !g.salvo?.test(l) && !(g.tema === "borrado de archivos" && borraTemporal(l, tmp))) sumar(g.tema, a.ruta, l);
    }
  }
  return [...r.values()];
}

/**
 * Los archivos de un `git diff --unified=0 --no-renames` con sus líneas agregadas. Se cuentan las líneas de cada bloque: una línea
 * agregada que empieza con `++ ` no se confunde con un encabezado. Un archivo sin bloques (binario, sólo el modo) sale igual. Puro.
 */
export function archivosDeDiff(diff: string): Archivo[] {
  const r: Archivo[] = [];
  let a: Archivo | null = null;
  let menos = 0;
  let mas = 0;
  for (const l of diff.split("\n")) {
    if (menos > 0 && l.startsWith("-")) menos--;
    else if (mas > 0 && l.startsWith("+")) {
      mas--;
      a?.agregadas.push(l.slice(1));
    } else if (l.startsWith("diff --git ")) {
      menos = mas = 0;
      // con --no-renames las dos mitades son la misma ruta: `a/<ruta> b/<ruta>`
      const x = l.slice("diff --git ".length).replace(/"/g, "");
      r.push((a = { ruta: x.slice((x.length + 1) / 2 + 2), agregadas: [] }));
    } else {
      const m = /^@@ -\d+(?:,(\d+))? \+\d+(?:,(\d+))? @@/.exec(l);
      if (m) {
        menos = Number(m[1] ?? 1);
        mas = Number(m[2] ?? 1);
      }
    }
  }
  return r;
}

type Env = Record<string, string | undefined>;

/** Los motivos de lo que `hasta` agrega desde que salió de `desde`; `null`: no se pudo mirar, o no trae nada (que decida alguien). */
export async function sensibleEntre(repo: string, desde: string, hasta: string, env?: Env): Promise<Motivo[] | null> {
  const d = await git(["-c", "core.quotePath=false", "diff", "--unified=0", "--no-renames", "--no-color", "--no-ext-diff", "--no-textconv", "--src-prefix=a/", "--dst-prefix=b/", "--end-of-options", `${desde}...${hasta}`, "--"], { cwd: repo, env });
  if (d.codigo !== 0 || !d.salida) return null;
  const archivos = archivosDeDiff(d.salida);
  for (const a of archivos) {
    if (!cuenta(a.ruta) || !ES_HOOK(a.ruta)) continue;
    let f = await git(["show", `${hasta}:${a.ruta}`], { cwd: repo, env });
    if (f.codigo !== 0) f = await git(["show", `${desde}:${a.ruta}`], { cwd: repo, env });
    if (f.codigo === 0) a.entero = f.salida;
  }
  return motivosSensibles(archivos);
}

/** «sudo (app/x.ts) y permisos (app/y.ts)», para un aviso de una línea. */
export const decirMotivos = (ms: readonly Motivo[]): string => ms.map((m) => `${m.tema} (${m.ruta})`).join(", ");
