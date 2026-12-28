// Cómo se tapan claves, tokens y credenciales antes de mostrarlos. Puro y sin imports: lo usan la ventana (la línea de estado,
// actividad-logica.ts; la escena de trabajo, trabajando.ts) y el main antes de mandar lo que escribe el modelo (trabajo-stream.ts).

const OCULTO = "••••";
const NOMBRE_SECRETO = "(?:(?:api|access|private|secret)[-_]?key|token|secret|passw(?:or)?d|passwd|auth(?:orization)?|bearer|credential|cookie)";
const FORMA_CLAVE = /\b(?:sk-ant-|sk-|pk-|rk-|gh[pousr]_|github_pat_|xox[abprs]-|glpat-|AKIA|AIza|nvapi-)[A-Za-z0-9_-]{10,}|\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g;
// Empiezan en el nombre y no en el principio de la palabra (lo de adelante queda igual): con `\b[\w.-]*` un renglón minificado tardaba decenas de ms.
const RE_ASIGNACION = new RegExp(`(${NOMBRE_SECRETO}[\\w.-]*["']?)(\\s*[=:]\\s*)((?:(?:bearer|basic)\\s+)?(?:"[^"\\r\\n]*"|'[^'\\r\\n]*'|[^\\s&"'\\],;}]+))`, "gi");
const RE_CLAVE_ENV = /(clave[\w.-]*["']?)(\s*=\s*)(?:"[^"\r\n]*"|'[^'\r\n]*'|[^\s&"'\],;}]+)/gi;
const RE_BANDERA = new RegExp(`(^|\\s)(--?[\\w-]*(?:${NOMBRE_SECRETO}|clave)[\\w-]*)(\\s+)(?:"[^"\\r\\n]*"|'[^'\\r\\n]*'|(?!--)[^\\s"'&;|]+)`, "gi");

/** Enmascara claves, tokens y credenciales antes de mostrarlos en la línea de estado, su tooltip o sus pasos. */
export function ocultarSecretos(s: string): string {
  return s
    .replace(RE_ASIGNACION, (_m, k: string, sep: string) => `${k}${sep}${OCULTO}`)
    .replace(RE_CLAVE_ENV, (_m, k: string, sep: string) => `${k}${sep}${OCULTO}`)
    .replace(RE_BANDERA, `$1$2$3${OCULTO}`)
    .replace(/\b(bearer|basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi, (_m, k: string) => `${k} ${OCULTO}`)
    .replace(/(:\/\/[^/\s:@]+:)[^@\s/]+@/g, `$1${OCULTO}@`)
    .replace(FORMA_CLAVE, OCULTO);
}

/** Las formas de una clave que todavía no llegó al largo que pide `FORMA_CLAVE`, al final de un renglón. */
const CLAVE_A_MEDIAS = /\b(?:sk-|pk-|rk-|gh[pousr]_|github_pat_|xox[abprs]-|glpat-|AKIA|AIza|nvapi-|eyJ)[A-Za-z0-9_.-]*$/;
/** Un valor con nombre de secreto cuya comilla todavía no cerró (se está escribiendo, o el renglón sigue abajo). */
const RE_SIN_CERRAR = new RegExp(`((?:${NOMBRE_SECRETO}|clave)[\\w.-]*["'\`]?\\s*[=:]\\s*(?:(?:bearer|basic)\\s+)?)(["'\`])(?!••••)[^"'\`]+$`, "i");

/**
 * `ocultarSecretos` para un renglón que puede estar a medio escribir o recortado: además tapa la clave que recién empieza, la
 * comilla sin cerrar, la contraseña de una URL antes de la `@` y lo que sigue a `bearer`/`basic`.
 */
export function ocultarSecretosCortado(s: string): string {
  return ocultarSecretos(s)
    .replace(RE_SIN_CERRAR, `$1$2${OCULTO}`)
    .replace(/(:\/\/[^/\s:@]+:)(?!••••)[^@\s/]+$/, `$1${OCULTO}`)
    .replace(/\b(bearer|basic)\s+(?!••••)[A-Za-z0-9._~+/=-]+$/i, `$1 ${OCULTO}`)
    .replace(CLAVE_A_MEDIAS, OCULTO);
}
