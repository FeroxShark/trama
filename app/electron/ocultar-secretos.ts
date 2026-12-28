// Cómo se tapan claves, tokens y credenciales antes de mostrarlos. Puro y sin imports: lo usan la ventana (la línea de estado,
// actividad-logica.ts; la escena de trabajo, trabajando.ts) y el main antes de mandar lo que escribe el modelo (trabajo-stream.ts).

const OCULTO = "••••";
// `max_tokens` es una cuenta; `author`, `authPage` y `authSep` no son claves.
const NOMBRE_SECRETO =
  "(?:(?:api|access|private|secret)[-_]?key|(?<!(?:max|min|num|total|input|output|prompt|completion)[-_]?)token|secret|passw(?:or)?d|passwd|auth(?!or(?!i[sz])|page|sep)(?:orization)?|bearer|credential|cookie)";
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
/** La comilla (también escapada, `\\"` en un JSON adentro de otro) o el corchete que cierran la clave (`env["API_KEY"]`). */
const CIERRE = "(?:\\\\*[\"'`])?\\]?";
/** El nombre, lo que le sigue en la misma palabra y lo que cierra la clave. */
const CON_NOMBRE = `${NOMBRE_SECRETO}[\\w.-]*${CIERRE}`;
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
/** Un tipo a secas después de `:` (`token: string`) no es un valor. */
const SOLO_TIPO = /^(?:string|str|String|number|boolean|bool|int|bytes|any|unknown|never|null|undefined|None)(?:\[\])?[)|>]*$/;
/** Sin ninguna de estas letras no hay nombre de clave en el renglón, y las reglas por nombre ni se prueban (la mayoría del código). */
const PINTA = /key|token|secret|passw|auth|bearer|credential|cookie|clave/i;
const PALABRA = /[\w.-]+/g;
const ES_NOMBRE = new RegExp(NOMBRE_SECRETO, "i");
const ES_CLAVE = /clave/i;

/**
 * Dónde termina la asignación a la primera palabra que pinta de clave (`de` y, para «clave», `deClave`: con la marca `y`), o -1. Palabra
 * por palabra y no con una sola expresión: en un renglón minificado sin asignaciones, ésa volvía a recorrer el resto por cada nombre.
 */
function asignacion(s: string, de: RegExp, deClave: RegExp): number {
  PALABRA.lastIndex = 0;
  for (let m = PALABRA.exec(s); m; m = PALABRA.exec(s)) {
    const re = ES_NOMBRE.test(m[0]) ? de : ES_CLAVE.test(m[0]) ? deClave : null;
    if (!re) continue;
    re.lastIndex = PALABRA.lastIndex;
    if (re.test(s)) return re.lastIndex;
  }
  return -1;
}
const ASIGNA_ACA = new RegExp(`${CIERRE}\\s*(?:${ASIGNA}|[=:])`, "iy");
const ASIGNA_CLAVE_ACA = new RegExp(`${CIERRE}\\s*(?:${ASIGNA}|=)`, "iy");
/** `Authorization: <tipo> <credencial>`, con cualquier tipo. */
const RE_AUTORIZACION = /(authorization(?:\\*["'`])?\]?\s*[:=]\s*(?:\\*["'`])?[A-Za-z][\w.-]*[ \t]+)(?!••••)[A-Za-z0-9._~+/=-]+/gi;
/** Una etiqueta XML con nombre de secreto. */
const ETIQUETA = `<[\\w.:-]*?(?:${NOMBRE_SECRETO}|clave)[\\w.:-]*(?:\\s[^<>\\n]{0,200})?>`;
const RE_ETIQUETA = new RegExp(`(${ETIQUETA})[^<\\n]+(?=</)`, "gi");
/** La misma sin cerrar todavía, abriendo el renglón (`Array<Token>` en código no cuenta). */
const RE_ETIQUETA_ABIERTA = new RegExp(`^(\\s*${ETIQUETA})(?!\\s*$)(?!••••)[^<\\n]+(?:</?[\\w.:-]*)?$`, "i");

const COMILLAS = `"'\``;
const LETRA = /\p{L}/u;

const empiezaComentario = (s: string, i: number) => (s[i] === "#" || (s[i] === "/" && s[i + 1] === "/")) && (i === 0 || /\s/.test(s[i - 1]!));

/** La comilla que ya venía abierta en `desde` (el nombre está adentro de un texto: `-H "token: x"`), o `""`. */
function comillaDeAfuera(s: string, desde: number): string {
  let q = "";
  for (let i = 0; i < desde; i++) {
    const c = s[i]!;
    if (c === "\\") i++;
    else if (q) {
      if (c === q) q = "";
    } else if (COMILLAS.includes(c) && !(c === "'" && LETRA.test(s[i - 1] ?? "") && LETRA.test(s[i + 1] ?? ""))) q = c;
    // En un comentario no hay texto que venga abierto (`# the users' password`).
    else if (empiezaComentario(s, i)) return "";
  }
  return q;
}

/**
 * Los textos entre comillas de `desde` en adelante: dónde está el contenido de cada uno (hasta el final si no cierra) y la comilla
 * que queda abierta para los renglones de abajo (una de un comentario, o el tiempo de vida de Rust, no deja nada).
 */
function textos(s: string, desde: number): { tramos: [number, number][]; abierta: string | null } {
  const tramos: [number, number][] = [];
  let afuera = comillaDeAfuera(s, desde);
  /** La comilla del texto en el que está, con sus barras si viene escapada. */
  let abre = "";
  let ini = 0;
  let comentario = false;
  let cuenta = true;
  const escapada = /\\+["'`]/y;
  for (let i = desde; i < s.length; i++) {
    const c = s[i]!;
    if (abre) {
      if (abre.length > 1 ? s.startsWith(abre, i) : c === abre) {
        tramos.push([ini, i]);
        i += abre.length - 1;
        abre = "";
      } else if (c === "\\") i++;
    } else if (c === afuera) afuera = "";
    else if (c === "\\") {
      escapada.lastIndex = i;
      const m = escapada.exec(s)?.[0];
      if (m) {
        abre = m;
        ini = i + m.length;
        cuenta = false;
        i = ini - 1;
      } else i++;
    } else if (COMILLAS.includes(c)) {
      abre = c;
      ini = i + 1;
      cuenta = !comentario && !(c === "'" && (s[i - 1] === "&" || s[i - 1] === "<"));
    } else if (empiezaComentario(s, i)) comentario = true;
  }
  if (abre) tramos.push([ini, s.length]);
  return { tramos, abierta: abre && cuenta ? abre : null };
}

/** Tapa todos los textos entre comillas que siguen a un nombre de secreto (`?? "x"`, `"a" + "b"`, `b"x"`, `"""x"""`, `X("x")`). */
function taparTextos(s: string): string {
  const fin = asignacion(s, ASIGNA_ACA, ASIGNA_CLAVE_ACA);
  if (fin < 0) return s;
  const { tramos } = textos(s, fin);
  let out = "";
  let desde = 0;
  for (const [a, b] of tramos) {
    if (a === b) continue;
    out += s.slice(desde, a) + OCULTO;
    desde = b;
  }
  return out + s.slice(desde);
}

/** Enmascara claves, tokens y credenciales antes de mostrarlos en la línea de estado, su tooltip o sus pasos. */
export function ocultarSecretos(s: string): string {
  const porNombre = PINTA.test(s)
    ? taparTextos(s)
        .replace(RE_ETIQUETA, `$1${OCULTO}`)
        .replace(RE_AUTORIZACION, `$1${OCULTO}`)
        .replace(RE_ASIGNACION, (m, k: string, sep: string, v: string) => (sep.trim() === ":" && SOLO_TIPO.test(v) ? m : `${k}${sep}${OCULTO}`))
        .replace(RE_CLAVE_ENV, (_m, k: string, sep: string) => `${k}${sep}${OCULTO}`)
        .replace(RE_BANDERA, `$1$2$3${OCULTO}`)
    : s;
  return porNombre
    .replace(/\b(bearer|basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi, (_m, k: string) => `${k} ${OCULTO}`)
    .replace(/(:\/\/[^/\s:@]*:)[^@\s/]+@/g, `$1${OCULTO}@`)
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
  const sinPem = s.replace(PEM_EN_LINEA, OCULTO);
  const abierto = PINTA.test(sinPem)
    ? sinPem.replace(RE_ETIQUETA_ABIERTA, `$1${OCULTO}`).replace(RE_SIN_CERRAR, `$1$2${OCULTO}`).replace(RE_BANDERA_SIN_CERRAR, `$1$2$3$4${OCULTO}`)
    : sinPem;
  return (
    ocultarSecretos(abierto)
      // Un puerto al final (`http://localhost:5173`) no es una contraseña.
      .replace(/(:\/\/(?!\[)[^/\s:@]*:)(?!••••)(?!\d{1,5}["'`)\]}>.,;]*$)[^@\s/]+$/, `$1${OCULTO}`)
      .replace(/\b(bearer|basic)\s+(?!••••)[A-Za-z0-9._~+/=-]+$/i, `$1 ${OCULTO}`)
      .replace(CLAVE_A_MEDIAS, OCULTO)
  );
}

// El valor puede venir en el renglón de abajo. Una clave con `:` sola cuenta si abre el renglón (YAML, JSON): `if not token:` no.
const HASTA_EL_FINAL = "\\s*(?:\\(\\s*)?(?:(?://|#|/\\*).*)?$";
const PIDE_ACA = new RegExp(`${CIERRE}\\s*(?::\\s*${TIPO}\\s*=|${ASIGNA}|=)${HASTA_EL_FINAL}`, "iy");
const PIDE_SOLA = new RegExp(`["'\`]?\\s*:${HASTA_EL_FINAL}`, "y");
/** Un bloque de YAML (`token: |`): el valor es todo lo de abajo con más sangría. */
const BLOQUE = /["'`]?\s*:\s*[|>][+-]?\d?\s*(?:#.*)?$/y;
const PRIMERA = /^\s*(?:-\s+)?["'`]?([\w.-]+)/;
const ETIQUETA_SOLA = new RegExp(`^\\s*${ETIQUETA}\\s*$`, "i");

/** Cuántas veces aparece la comilla sin escapar. */
export function comillas(s: string, c: string): number {
  let n = 0;
  for (let i = s.indexOf(c); i >= 0; i = s.indexOf(c, i + 1)) {
    let barras = 0;
    while (s[i - 1 - barras] === "\\") barras++;
    if (barras % 2 === 0) n++;
  }
  return n;
}

/**
 * Lo que un renglón deja abierto para los de abajo: `""` si sólo anuncia el valor (`API_KEY =`), `"|"` si abre un bloque de YAML, la
 * comilla si el valor empezó y no cerró, o `null` si no deja nada.
 */
export function valorAbajo(renglon: string): string | null {
  if (!PINTA.test(renglon)) return null;
  const s = renglon.trimEnd();
  const primera = PRIMERA.exec(s);
  if (primera) {
    const [todo, palabra] = primera as unknown as [string, string];
    const nombre = ES_NOMBRE.test(palabra);
    BLOQUE.lastIndex = PIDE_SOLA.lastIndex = todo.length;
    if ((nombre || ES_CLAVE.test(palabra)) && BLOQUE.test(s)) return "|";
    if (nombre && PIDE_SOLA.test(s)) return "";
  }
  if (asignacion(s, PIDE_ACA, PIDE_ACA) >= 0 || ETIQUETA_SOLA.test(s)) return "";
  const fin = asignacion(s, ASIGNA_ACA, ASIGNA_CLAVE_ACA);
  return fin < 0 ? null : textos(s, fin).abierta;
}
