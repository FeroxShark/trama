// Cómo se tapan claves, tokens y credenciales antes de mostrarlos. Puro y sin imports: lo usan la ventana (la línea de estado,
// actividad-logica.ts; la escena de trabajo, trabajando.ts) y el main antes de mandar lo que escribe el modelo (trabajo-stream.ts).

const OCULTO = "••••";
const NOMBRE_SECRETO = "(?:(?:api|access|private|secret)[-_]?key|token|secret|passw(?:or)?d|passwd|auth(?:orization)?|bearer|credential|cookie)";
const FORMA_CLAVE = /\b(?:sk-ant-|sk-|pk-|rk-|gh[pousr]_|github_pat_|xox[abprs]-|glpat-|AKIA|AIza|nvapi-)[A-Za-z0-9_-]{10,}|\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g;
// Lo que puede haber entre el nombre y el valor. El tipo (`const token: string = "x"`) va primero; con uno que no es de los comunes el
// valor tiene que venir entre comillas (`password: hunter2=x` no es un tipo). `==` y `=>` piden comillas: `x => x.id` no asigna nada.
const TIPO = "&?(?:'\\w+\\s+)?[A-Za-z_$][\\w$.]*(?:<[^<>=\\n]{0,60}>|\\[[^\\[\\]=\\n]{0,60}\\])?(?:\\s*\\|\\s*[A-Za-z_$][\\w$.]*){0,4}\\??";
const COMILLA = "[\"'`]";
const ASIGNA = [
  `:\\s*${TIPO}\\s*=(?![=>])(?=\\s*${COMILLA})`,
  ":\\s*&?(?:string|str|String|number|int|bytes)\\s*=(?![=>])",
  `(?:===?|!==?|=>)(?=\\s*${COMILLA})`,
  ":=",
  "(?<=\\s)(?:string|String)\\s*=(?![=>])",
].join("|");
/** El nombre, lo que le sigue en la misma palabra y la comilla o el corchete que cierran la clave (`env["API_KEY"]`). */
const CON_NOMBRE = `${NOMBRE_SECRETO}[\\w.-]*["'\`]?\\]?`;
/** Una cadena entre comillas, con sus escapes (o la que ya se tapó sin cerrar). */
const CADENA = `"(?:[^"\\\\\\r\\n]|\\\\.)*"|'(?:[^'\\\\\\r\\n]|\\\\.)*'|\`(?:[^\`\\\\\\r\\n]|\\\\.)*\`|["'\`]••••`;
/** Sin comillas. Un `=` o `>` suelto es parte del operador: sin esto, `:= "abc` tapaba el `=` y dejaba el valor. */
const SUELTO = "(?![=>]+(?:\\s|[\"'`]|$))[^\\s&\"'`\\\\\\],;}]+";
// Empiezan en el nombre y no en el principio de la palabra (lo de adelante queda igual): con `\b[\w.-]*` un renglón minificado tardaba decenas de ms.
const RE_ASIGNACION = new RegExp(`(${CON_NOMBRE})(\\s*(?:${ASIGNA}|[=:])\\s*)((?:(?:bearer|basic)\\s+)?(?:${CADENA}|${SUELTO}))`, "gi");
// En castellano `clave:` es prosa: sólo cuenta con las formas de asignar.
const RE_CLAVE_ENV = new RegExp(`(clave[\\w.-]*["'\`]?\\]?)(\\s*(?:${ASIGNA}|=)\\s*)(?:${CADENA}|${SUELTO})`, "gi");
const BANDERA = `(^|\\s)(--?[\\w-]*(?:${NOMBRE_SECRETO}|clave)[\\w-]*)(\\s+)`;
const RE_BANDERA = new RegExp(`${BANDERA}(?:${CADENA}|(?!--)[^\\s"'\`&;|]+)`, "gi");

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
/** De la comilla que abrió (grupo `n`) al final del renglón sin que vuelva a aparecer: la otra comilla es parte del valor. */
const sinCerrar = (n: number) => `(["'\`])(?!••••)(?:\\\\.|(?!\\${n})[^\\\\])+\\\\?$`;
/** Un valor con nombre de secreto, o el de una bandera, cuya comilla todavía no cerró (se está escribiendo, o el renglón se recortó). */
const RE_SIN_CERRAR = new RegExp(`((?:${CON_NOMBRE}|clave[\\w.-]*["'\`]?\\]?)\\s*(?:${ASIGNA}|[=:])\\s*(?:(?:bearer|basic)\\s+)?)${sinCerrar(2)}`, "i");
const RE_BANDERA_SIN_CERRAR = new RegExp(`${BANDERA}${sinCerrar(4)}`, "i");
/** Una clave privada escrita en un renglón (con `\n` literales), o su principio. */
const PEM_EN_LINEA = /-----BEGIN [A-Z ]*PRIVATE KEY[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g;

/**
 * `ocultarSecretos` para un renglón que puede estar a medio escribir o recortado: además tapa la clave que recién empieza, la
 * comilla sin cerrar, la clave privada en un renglón, la contraseña de una URL antes de la `@` y lo que sigue a `bearer`/`basic`.
 */
export function ocultarSecretosCortado(s: string): string {
  // Lo sin cerrar primero: después, las reglas comunes podrían tomar el tipo o el operador como si fuera el valor.
  const abierto = s.replace(PEM_EN_LINEA, OCULTO).replace(RE_SIN_CERRAR, `$1$2${OCULTO}`).replace(RE_BANDERA_SIN_CERRAR, `$1$2$3$4${OCULTO}`);
  return (
    ocultarSecretos(abierto)
      // Un puerto al final (`http://localhost:5173`) no es una contraseña.
      .replace(/(:\/\/(?!\[)[^/\s:@]+:)(?!••••)(?!\d{1,5}["'`)\]}>.,;]*$)[^@\s/]+$/, `$1${OCULTO}`)
      .replace(/\b(bearer|basic)\s+(?!••••)[A-Za-z0-9._~+/=-]+$/i, `$1 ${OCULTO}`)
      .replace(CLAVE_A_MEDIAS, OCULTO)
  );
}

// El valor puede venir en el renglón de abajo. Una clave con `:` sola cuenta si abre el renglón (YAML, JSON): `if not token:` no.
const PIDE = new RegExp(
  `(?:(?:${CON_NOMBRE}|clave[\\w.-]*["'\`]?\\]?)\\s*(?::\\s*${TIPO}\\s*=|${ASIGNA}|=)|^\\s*(?:-\\s+)?["'\`]?[\\w.-]*${NOMBRE_SECRETO}[\\w.-]*["'\`]?\\s*:)\\s*(?:\\(\\s*)?$`,
  "i",
);
const ABRE = new RegExp(`(?:${CON_NOMBRE}|clave[\\w.-]*["'\`]?\\]?)\\s*(?:${ASIGNA}|[=:])\\s*(?:\\(\\s*)?(["'\`])`, "i");

/** Cuántas veces aparece la comilla sin escapar. */
export function comillas(s: string, c: string): number {
  let n = 0;
  for (let i = s.indexOf(c); i >= 0; i = s.indexOf(c, i + 1)) if (s[i - 1] !== "\\") n++;
  return n;
}

/**
 * Lo que un renglón deja abierto para los de abajo: `""` si sólo anuncia el valor (`API_KEY =`), la comilla si el valor empezó y no
 * cerró, o `null` si no deja nada.
 */
export function valorAbajo(renglon: string): string | null {
  const s = renglon.trimEnd();
  if (PIDE.test(s)) return "";
  const c = ABRE.exec(s)?.[1];
  return c && comillas(s, c) % 2 ? c : null;
}
