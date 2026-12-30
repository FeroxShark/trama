// Cómo se tapan claves, tokens y credenciales antes de mostrarlos. Puro y sin imports: lo usan la ventana (la línea de estado,
// actividad-logica.ts; la escena de trabajo, trabajando.ts) y el main antes de mandar lo que escribe el modelo (trabajo-stream.ts).

// Que no se muestre nada que ya se tapaba sale de cómo está armado: la regla anterior (`reglaDeMain`) y las nuevas corren cada una
// sobre el renglón original, sin mover nada de lugar (cada carácter tapado pasa a ser un `•`), y queda tapado lo que tape cualquiera.

const OCULTO = "••••";
/** Tapa sin cambiar el largo: así se pueden juntar dos tapados del mismo renglón. */
const tachar = (t: string) => "•".repeat(t.length);
// Una cuenta (`max_tokens: 4096`) no es un valor: sólo en plural, con ese prefijo y con un número (`admin_token` e `input_token` se
// tapan). `author`, `authPage` y `authSep` no son claves. `pass` cuenta suelta o detrás de `_` (`DB_PASS`, no `compass`); `pwd`, sólo
// con algo adelante (`DB_PWD`, no `PWD`). Las excepciones se miran después de hallar la palabra: por delante se probaban en cada
// posición del renglón.
const CUENTA = "(?<=(?:^|[^a-z])(?:max|min|num|total|input|output|prompt|completion)[-_]?token)s";
const ES_CUENTA = `${CUENTA}["'\`]?\\]?(?:\\s*:\\s*(?:int|number))?(?:\\s*[:=]\\s*|\\s+)["'\`]?\\d[\\d_]*(?![\\w.-])`;
/** `tokens = [1, 2, 3]`: una lista de números de hasta 4 cifras tampoco es un valor (con más puede ser un código de un solo uso). */
const LISTA_DE_NUMEROS = "s[\"'`]?\\s*[:=]\\s*\\[\\s*\\d{1,4}(?:\\s*,\\s*\\d{1,4})*\\s*(?:,\\s*)?\\]";
const NOMBRE_SECRETO = `(?:(?:api|access|private|secret)[-_]?key|token(?!${ES_CUENTA})|secret|p(?:ass(?:w(?:or)?d|(?<![a-z]pass)(?![a-z_-]))|wd(?<=[a-z0-9][_-]pwd)(?![a-z]))|auth(?!or(?!i[sz])|page|sep)(?:orization)?|bearer|credential|cookie)`;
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
const CADENA = `"(?:[^"\\\\\\r\\n]|\\\\.)*"|'(?:[^'\\\\\\r\\n]|\\\\.)*'|\`(?:[^\`\\\\\\r\\n]|\\\\.)*\`|["'\`]•+`;
/**
 * Sin comillas. Un `=` o `>` suelto es parte del operador: sin esto, `:= "abc` tapaba el `=` y dejaba el valor. Una barra invertida
 * (menos la que escapa una comilla) y una comilla invertida seguida de texto son parte del valor.
 */
const LISO = "[^\\s&\"'`\\\\\\],;}]";
const RARO = "(?:\\\\(?![\"'`\\\\])|(?<=[^\\s=:])`(?=\\w))";
const SUELTO = `(?![=>]+(?:\\s|[\"'\`]|$))(?:${LISO}|${RARO})${LISO}*(?:${RARO}${LISO}*)*`;
// Empiezan en el nombre y no en el principio de la palabra (lo de adelante queda igual): con `\b[\w.-]*` un renglón minificado tardaba decenas de ms.
// La salvedad de la lista de números va sólo acá: para lo que sigue en el renglón, `tokens` cuenta como cualquier nombre.
const RE_ASIGNACION = new RegExp(`((?!token${LISTA_DE_NUMEROS})${CON_NOMBRE})(\\s*(?:${ASIGNA}|[=:])\\s*)((?:(?:bearer|basic)\\s+)?(?:${CADENA}|${SUELTO}))`, "gi");
// En castellano `clave:` es prosa: sólo cuenta con las formas de asignar.
const RE_CLAVE_ENV = new RegExp(`(clave[\\w.-]*["'\`]?\\]?)(\\s*(?:${ASIGNA}|=)\\s*)(?:${CADENA}|${SUELTO})`, "gi");
const BANDERA = `(^|\\s)(--?[\\w-]*(?:${NOMBRE_SECRETO}|clave)[\\w-]*)(\\s+)`;
const RE_BANDERA = new RegExp(`${BANDERA}(?:${CADENA}|(?!--)(?:[^\\s"'\`&;|]|(?<=\\S)\`(?=\\w))+)`, "gi");
/** Un tipo a secas después de `:` (`token: string`), o `true` y `false`, no es un valor. */
const SOLO_TIPO = /^(?:true|false|string|str|String|number|boolean|bool|int|bytes|any|unknown|never|null|undefined|None)(?:\[\])?[)|>]*$/;
/** Sin ninguna de estas letras no hay nombre de clave en el renglón, y las reglas por nombre ni se prueban (la mayoría del código). */
export const PINTA = /key|token|secret|pass|pwd|auth|bearer|credential|cookie|clave/i;
const ES_NOMBRE = new RegExp(NOMBRE_SECRETO, "i");
/** Cada nombre del renglón; el grupo 1 es «clave», que sólo cuenta con las formas de asignar. */
const NOMBRES = new RegExp(`${NOMBRE_SECRETO}|(clave)`, "gi");
const RESTO_DE_PALABRA = /[\w.-]*/y;
const ES_AUTORIZACION = /authorization/i;
const ES_CLAVE = /clave/i;

/**
 * Dónde termina la asignación a la primera palabra que pinta de clave (`de` y, para «clave», `deClave`: con la marca `y`), o -1. De a
 * una palabra y no con una sola expresión: en un renglón minificado, ésa volvía a recorrer el resto por cada nombre.
 */
function asignacion(s: string, de: RegExp, deClave: RegExp): number {
  // Sin `=` ni `:` no hay asignación que buscar.
  if (!asigna(s)) return -1;
  NOMBRES.lastIndex = 0;
  for (let m = NOMBRES.exec(s); m; m = NOMBRES.exec(s)) {
    RESTO_DE_PALABRA.lastIndex = NOMBRES.lastIndex;
    RESTO_DE_PALABRA.exec(s);
    const fin = RESTO_DE_PALABRA.lastIndex;
    const re = m[1] && !ES_NOMBRE.test(s.slice(m.index, fin)) ? deClave : de;
    re.lastIndex = fin;
    if (re.test(s)) return re.lastIndex;
    NOMBRES.lastIndex = fin;
  }
  return -1;
}
const ASIGNA_ACA = new RegExp(`${CIERRE}\\s*(?:${ASIGNA}|[=:])`, "iy");
const ASIGNA_CLAVE_ACA = new RegExp(`${CIERRE}\\s*(?:${ASIGNA}|=)`, "iy");
/** `Authorization: <tipo> <credencial>`, con cualquier tipo. */
const RE_AUTORIZACION = /(authorization(?:\\*["'`])?\]?\s*[:=]\s*(?:\\*["'`])?[A-Za-z][\w.-]*[ \t]+)(?!•)[A-Za-z0-9._~+/=-]+/gi;
/** Una etiqueta XML con nombre de secreto. */
const ETIQUETA = `<[\\w.:-]*?(?:${NOMBRE_SECRETO}|clave)[\\w.:-]*(?:\\s[^<>\\n]{0,200})?>`;
const RE_ETIQUETA = new RegExp(`(${ETIQUETA})[^<\\n]+(?=</)`, "gi");
/** La misma sin cerrar todavía, abriendo el renglón (`Array<Token>` en código no cuenta). */
const RE_ETIQUETA_ABIERTA = new RegExp(`^(\\s*${ETIQUETA})(?!\\s*$)(?!•)[^<\\n]+(?:</?[\\w.:-]*)?$`, "i");

// La salida de `grep -rn` o `rg` trae adelante `ruta:renglón:` (o `ruta-renglón-` en el contexto, o `ruta:` sin número). Esa parte no
// es una asignación aunque el archivo se llame `auth.yaml`: se aparta y las reglas miran lo que sigue.
/** Sin espacios, o con ellos si la ruta empieza por una unidad o una barra. Sin `=` ni comillas: eso ya es contenido. */
const RUTA_DE_GREP = /^(?:(?:[A-Za-z]:|\.{0,2})[\\/][^:\n="'`]*|[^\s:="'`]*)(?::\d+){1,2}:/;
const RUTA_DE_CONTEXTO = /^[^\s:="'`]*?\.[A-Za-z]\w{0,7}-\d+-/;
const RUTA_SIN_NUMERO = /^[^\s:="'`]*\.(?:env|ya?ml|json|toml|ini|conf|cfg|properties|txt|md|sh|py|rb|go|rs|java|php|[cm]?[jt]sx?):(?=\s*["']?[\w.-]+["']?\s*[:=])/;

const PUEDE_HABER_RUTA = /:\d+:|-\d+-|\.[A-Za-z]+:/;

/** Cuánto ocupa la ruta que grep puso adelante del renglón (0 si no hay). */
function rutaDeGrep(s: string): number {
  // Sin `=` ni `:` no hay asignación que confundir.
  return asigna(s) ? largoDeRuta(s) : 0;
}

function largoDeRuta(s: string): number {
  // Sin lo que exigen las tres formas no se prueba ninguna.
  if (!PUEDE_HABER_RUTA.test(s)) return 0;
  const numerada = RUTA_DE_GREP.exec(s)?.[0];
  // `password:12:…` no es una ruta: tiene que parecer un archivo.
  // Con espacios y una bandera es un comando (`./entrar --password x db.local:22:`), no una ruta.
  if (numerada && /[./\\]/.test(numerada) && !/\s-/.test(numerada)) return numerada.length;
  return (RUTA_DE_CONTEXTO.exec(s) ?? RUTA_SIN_NUMERO.exec(s))?.[0].length ?? 0;
}

const COMILLAS = `"'\``;
const LETRA = /\p{L}/u;

const empiezaComentario = (s: string, i: number) => (s[i] === "#" || (s[i] === "/" && s[i + 1] === "/")) && (i === 0 || /\s/.test(s[i - 1]!));

/** La comilla que ya venía abierta en `desde` (el nombre está adentro de un texto: `-H "token: x"`), o `""`. Con `ini` y `q` sigue de ahí. */
function comillaDeAfuera(s: string, desde: number, ini = 0, q = ""): string {
  for (let i = ini; i < desde; i++) {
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
    out += s.slice(desde, a) + tachar(s.slice(a, b));
    desde = b;
  }
  return out + s.slice(desde);
}

// La regla que tapaba antes de las nuevas, con sus expresiones tal cual. No se toca: lo que ella tapa no se muestra nunca.
const NOMBRE_DE_MAIN = "(?:(?:api|access|private|secret)[-_]?key|token|secret|passw(?:or)?d|passwd|auth(?:orization)?|bearer|credential|cookie)";
const MAIN_ASIGNACION = new RegExp(`(\\b[\\w.-]*${NOMBRE_DE_MAIN}[\\w.-]*["']?)(\\s*[=:]\\s*)((?:(?:bearer|basic)\\s+)?(?:"[^"\\r\\n]*"|'[^'\\r\\n]*'|[^\\s&"'\\],;}]+))`, "gi");
const MAIN_CLAVE_ENV = /(\b[\w.-]*clave[\w.-]*["']?)(\s*=\s*)(?:"[^"\r\n]*"|'[^'\r\n]*'|[^\s&"'\],;}]+)/gi;
const MAIN_BANDERA = new RegExp(`(^|\\s)(--?[\\w-]*(?:${NOMBRE_DE_MAIN}|clave)[\\w-]*)(\\s+)(?:"[^"\\r\\n]*"|'[^'\\r\\n]*'|(?!--)[^\\s"'&;|]+)`, "gi");

/** `tapa` recibe lo que se tapa: por defecto da `••••`, como siempre; con `tachar` conserva el largo. */
export function reglaDeMain(s: string, tapa: (tapado: string) => string = () => OCULTO): string {
  return s
    .replace(MAIN_ASIGNACION, (m, k: string, sep: string) => `${k}${sep}${tapa(m.slice(k.length + sep.length))}`)
    .replace(MAIN_CLAVE_ENV, (m, k: string, sep: string) => `${k}${sep}${tapa(m.slice(k.length + sep.length))}`)
    .replace(MAIN_BANDERA, (m, a: string, b: string, c: string) => `${a}${b}${c}${tapa(m.slice(a.length + b.length + c.length))}`)
    .replace(/\b(bearer|basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi, (m, k: string) => `${k} ${tapa(m.slice(k.length + 1))}`)
    .replace(/(:\/\/[^/\s:@]+:)[^@\s/]+@/g, (m, k: string) => `${k}${tapa(m.slice(k.length, -1))}@`)
    .replace(FORMA_CLAVE, tapa);
}

// Las únicas salvedades a la regla de antes, por nombre exacto y entero: `author`, `authPage`, `authSep`, `max_tokens` (y `maxTokens`)
// con un número, `tokens` con una lista de números y un tipo, `true` o `false` (`token: string`). Se le esconde el nombre (con `_`, del mismo largo) sólo para que no lo tome. El número o el tipo tienen
// que ser todo el valor que ella habría tomado: en `token: any|loquesea` no hay salvedad.
const FIN_DE_VALOR = "[)>|]*(?:$|(?=[\\s,;\\]}&\"']))";
const SALVEDAD = new RegExp(`(?<![\\w.-])(?:author|authPage|authSep|tokens(?=${LISTA_DE_NUMEROS.slice(1)})|max(?:_t|T)okens(?=["']?(?:\\s*:\\s*int)?\\s*[:=]\\s*(?:"\\d[\\d_]*"|'\\d[\\d_]*'|\\d[\\d_]*${FIN_DE_VALOR})))(?![\\w.-])`, "g");
const SALVEDAD_TIPO = new RegExp(`(?<![\\w.-])[\\w.-]+(?=["']?\\s*:\\s*(?:true|false|string|str|String|number|boolean|bool|int|bytes|any|unknown|never|null|undefined|None)(?:\\[\\])?${FIN_DE_VALOR})`, "g");
const guion = (t: string) => "_".repeat(t.length);
/** Sin `=`, `:`, una bandera ni `bearer`/`basic`, la regla de antes no tiene de dónde agarrarse (las formas las mira la nueva). */
const PUEDE_MAIN = /[=:]|(?:^|\s)-|(?:bearer|basic)\s/i;

function segunMain(s: string): string {
  if (!PINTA.test(s) || !PUEDE_MAIN.test(s)) return s;
  return reglaDeMain(s.replace(SALVEDAD, guion).replace(SALVEDAD_TIPO, guion), tachar);
}

/** Junta lo que tapó cada una sobre `s` y deja `••••` por cada tramo. */
function juntar(s: string, a: string, b: string): string {
  if (a === s && b === s) return s;
  if (!s.includes("•")) {
    if (a === s || a === b || !a.includes("•")) return b.replace(/•+/g, OCULTO);
  }
  let out = "";
  let desde = 0;
  let tapando = false;
  for (let i = 0; i < s.length; i++) {
    const tapado = s[i] !== "•" && (a[i] === "•" || b[i] === "•");
    if (tapado === tapando) continue;
    if (tapado) out += s.slice(desde, i) + OCULTO;
    desde = i;
    tapando = tapado;
  }
  return tapando ? out : out + s.slice(desde);
}

/** Enmascara claves, tokens y credenciales antes de mostrarlos en la línea de estado, su tooltip o sus pasos. */
export function ocultarSecretos(s: string): string {
  return juntar(s, segunMain(s), nuevas(s));
}

function nuevas(s: string): string {
  if (!PINTA.test(s)) return reglasComunes(s);
  const n = rutaDeGrep(s);
  return reglasComunes(n ? s.slice(0, n) + porNombre(s.slice(n)) : porNombre(s));
}

// Cada regla, sólo si el renglón tiene lo que ella exige: es más barato preguntarlo que probarla en cada posición.
const asigna = (s: string) => s.includes("=") || s.includes(":");

/** Lo que se tapa por el nombre que tiene al lado. */
function porNombre(s: string): string {
  let t = s;
  if (t.includes("<")) t = t.replace(RE_ETIQUETA, tras);
  if (asigna(t)) {
    t = taparTextos(t);
    t = taparLista(t);
    if (ES_AUTORIZACION.test(t)) t = t.replace(RE_AUTORIZACION, tras);
    t = t.replace(RE_ASIGNACION, (m, k: string, sep: string, v: string) => (sep.trim() === ":" && SOLO_TIPO.test(v) ? m : `${k}${sep}${tachar(v)}`));
    if (ES_CLAVE.test(t)) t = t.replace(RE_CLAVE_ENV, (m, k: string, sep: string) => `${k}${sep}${tachar(m.slice(k.length + sep.length))}`);
  }
  return t.includes("-") ? t.replace(RE_BANDERA, (m, a: string, b: string, c: string) => `${a}${b}${c}${tachar(m.slice(a.length + b.length + c.length))}`) : t;
}

function reglasComunes(s: string): string {
  return s
    .replace(/\b(bearer|basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi, (m, k: string) => `${k} ${tachar(m.slice(k.length + 1))}`)
    .replace(/(:\/\/[^/\s:@]*:)[^@\s/]+@/g, (m, k: string) => `${k}${tachar(m.slice(k.length, -1))}@`)
    .replace(FORMA_CLAVE, tachar);
}

/** Las formas de una clave que todavía no llegó al largo que pide `FORMA_CLAVE`, al final de un renglón. */
const CLAVE_A_MEDIAS = /\b(?:sk-|pk-|rk-|gh[pousr]_|github_pat_|xox[abprs]-|glpat-|AKIA|AIza|nvapi-|eyJ)[A-Za-z0-9_.-]*$/;
/** De la comilla que abrió (grupo `n`) al final del renglón sin que vuelva a aparecer: la otra comilla es parte del valor. */
const sinCerrar = (n: number) => `(["'\`])(?!•)(?:\\\\.|(?!\\${n})[^\\\\])+\\\\?$`;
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
  return juntar(s, segunMain(s), cortadas(s));
}

/** Un prefijo que queda (`$1`) y el resto tapado. */
const tras = (m: string, k: string) => k + tachar(m.slice(k.length));

function cortadas(s: string): string {
  const n = PINTA.test(s) ? rutaDeGrep(s) : 0;
  return n ? reglasComunes(s.slice(0, n)) + abiertas(s.slice(n)) : abiertas(s);
}

function abiertas(s: string): string {
  // Lo sin cerrar primero: después, las reglas comunes podrían tomar el tipo o el operador como si fuera el valor.
  let abierto = s.replace(PEM_EN_LINEA, tachar);
  if (PINTA.test(abierto)) {
    if (abierto.includes("<")) abierto = abierto.replace(RE_ETIQUETA_ABIERTA, tras);
    if (asigna(abierto)) abierto = abierto.replace(RE_SIN_CERRAR, (m, k: string) => `${k}${m[k.length]}${tachar(m.slice(k.length + 1))}`);
    if (abierto.includes("-")) abierto = abierto.replace(RE_BANDERA_SIN_CERRAR, (m, a: string, b: string, c: string) => `${a}${b}${c}${m[a.length + b.length + c.length]}${tachar(m.slice(a.length + b.length + c.length + 1))}`);
  }
  return (
    reglasComunes(PINTA.test(abierto) ? porNombre(abierto) : abierto)
      // Un puerto al final (`http://localhost:5173`) no es una contraseña.
      .replace(/(:\/\/(?!\[)[^/\s:@]*:)(?!•)(?!\d{1,5}["'`)\]}>.,;]*$)[^@\s/]+$/, tras)
      .replace(/\b(bearer|basic)\s+(?!•)[A-Za-z0-9._~+/=-]+$/i, (m, k: string) => `${k} ${tachar(m.slice(k.length + 1))}`)
      .replace(CLAVE_A_MEDIAS, tachar)
  );
}

/** El renglón sin lo que grep le puso adelante (ruta y número, o el número solo): la sangría de un bloque se mide desde ahí. */
export function sinRutaDeGrep(s: string): string {
  const n = /^\d+[:-]/.exec(s)?.[0].length ?? largoDeRuta(s);
  return n ? s.slice(n) : s;
}

// El valor puede venir en el renglón de abajo. Una clave con `:` sola cuenta si abre el renglón (YAML, JSON): `if not token:` no.
// Un color (`--token-fondo: #111;`) no es un comentario: ahí el valor ya vino.
const HASTA_EL_FINAL = "\\s*(?:\\(\\s*)?(?:(?://|#(?![\\dA-Fa-f]{3,8}\\s*;)|/\\*).*)?$";
const PIDE_ACA = new RegExp(`${CIERRE}\\s*(?::\\s*${TIPO}\\s*=|${ASIGNA}|=)${HASTA_EL_FINAL}`, "iy");
/** Con el ancla o el tipo de YAML que puede ir antes de la lista (`tokens: &todos`). */
const PIDE_SOLA = new RegExp(`["'\`]?\\s*:(?:\\s+(?:&[\\w-]+|!!\\w+)(?!\\S))*${HASTA_EL_FINAL}`, "y");
/** Un bloque de YAML (`token: |`): el valor es todo lo de abajo con más sangría. */
const BLOQUE = /["'`]?\s*:\s*[|>][+-]?\d?\s*(?:#.*)?$/y;
/** Para que algo lo anuncie, el renglón tiene que terminar en `=` o `:` (con su paréntesis o su comentario). */
const ACABA_ASIGNANDO = /[=:]\s*(?:\(\s*)?(?:(?:\/\/|#|\/\*).*)?$/;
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
 * Lo que un renglón deja abierto para los de abajo: `""` si sólo anuncia el valor (`API_KEY =`), `":"` si además puede ser una lista o
 * un objeto de YAML (`passwords:`), `"|"` si abre un bloque de YAML, la
 * comilla si el valor empezó y no cerró, o `null` si no deja nada.
 */
export function valorAbajo(renglon: string): string | null {
  if (!PINTA.test(renglon)) return null;
  const s = sinRutaDeGrep(renglon).trimEnd();
  const primera = PRIMERA.exec(s);
  if (primera) {
    const [todo, palabra] = primera as unknown as [string, string];
    const nombre = ES_NOMBRE.test(palabra);
    BLOQUE.lastIndex = PIDE_SOLA.lastIndex = todo.length;
    if ((nombre || ES_CLAVE.test(palabra)) && BLOQUE.test(s)) return "|";
    if (nombre && PIDE_SOLA.test(s)) return ":";
  }
  if ((ACABA_ASIGNANDO.test(s) && asignacion(s, PIDE_ACA, PIDE_ACA) >= 0) || (s.endsWith(">") && ETIQUETA_SOLA.test(s))) return "";
  const fin = asignacion(s, ASIGNA_ACA, ASIGNA_CLAVE_ACA);
  return fin < 0 ? null : textos(s, fin).abierta;
}

// Una lista o un objeto con nombre de clave (`API_KEYS = [`, `"tokens": {`) se tapa entero, hasta que cierra.

/** Lo que puede ir entre el `=` y el corchete: `new Set(`, `frozenset(`, `vec!`, `[]string`, `map[string]string`. */
const CONSTRUYE =
  "(?:(?:new\\s+)?(?:Object\\.freeze|(?:Weak)?(?:Set|Map)|frozenset|set|list|dict|tuple|array|List\\.of|Set\\.of|Map\\.of|Array\\.(?:of|from)|Arrays\\.asList|vec!)\\s*(?:<[^<>\\n]{0,60}>\\s*)?(?=[\\[{(])|\\[\\d*\\][\\w.*]+\\s*(?=\\{)|map\\[[\\w.]+\\][\\w.*]+\\s*(?=\\{)|&(?:mut\\s+)?(?=\\[))?";
const TIPO_LARGO = ":[\\w$.\\s|<>\\[\\],&?']{1,120}=(?![=>])";
/** Después de un nombre de clave: la asignación y el corchete que abre. El paréntesis, sólo con `=` (`token: (ver abajo` es prosa). */
const ABRE_ACA = new RegExp(`[?!]?${CIERRE}\\s*(?:(?:${TIPO_LARGO}|:=|(?:\\+|\\|\\||\\?\\?)?=(?![=>]))\\s*${CONSTRUYE}[\\[{(]|(?::|(?<=["'\`]\\s*)=>)\\s*[\\[{])`, "iy");
const EMPIEZA_LISTA = new RegExp(`^\\s*${CONSTRUYE}[\\[{(]`);
const TIPOS = "(?:string|str|String|number|boolean|bool|int|bytes|any|unknown|never|null|undefined|None|true|false)";
const CON_TIPO = new RegExp(`(?<![\\w$.-])(?:[A-Za-z_$]+\\??\\s*:\\s*)?${TIPOS}(?![\\w$.-])`, "g");
const NUMERO_CORTO = /(?<![\w$.-])\d{1,4}(?![\w$.-])/g;
const PUNTUACION = /^[\s[\]{}(),;|+]*$/;
/** ¿Un pedazo de lista sin nada que tapar? Corchetes, tipos y, si se llama `tokens`, números cortos. */
function inofensivo(s: string, numeros: boolean): boolean {
  if (PUNTUACION.test(s)) return true;
  const sin = s.replace(CON_TIPO, "");
  return PUNTUACION.test(numeros ? sin.replace(NUMERO_CORTO, "") : sin);
}

const PAREJA: Record<string, string> = { "]": "[", "}": "{", ")": "(" };
const EN_COMENTARIO = /^\s*(?:\/\/|#|\*|\/\*)/;
/** Lo que puede ir pegado adelante de una comilla que abre (`b"x"`); con otra letra es un apóstrofo (`don't`). */
const PREFIJO = /^(?:[bfru]|br|rb|fr|rf)$/i;

/** Una expresión regular más larga no se espera. */
const EXPRESION_MAX = 4096;

/**
 * Una lista u objeto abierto: recorre lo que sigue de a un carácter, una sola vez, hasta el corchete que lo cierra. Los corchetes de
 * adentro de un texto o de un comentario no cuentan.
 */
export class Lista {
  /** Dónde cerró, contando desde el principio del renglón, o -1. */
  fin = -1;
  /** Los renglones enteros que lleva abierta. */
  renglones = 0;
  readonly numeros: boolean;
  /** El archivo que grep puso adelante del renglón que la abrió. */
  readonly archivo: string;
  private readonly afuera: string;
  private readonly comentada: boolean;
  private pila: string[] = [];
  private cuantos: Record<string, number> = { "[": 0, "{": 0, "(": 0 };
  private comilla = "";
  private comentario: "" | "renglon" | "bloque" = "";
  private escapa = false;
  private palabra = "";
  private previo = "";
  /** El último que no es un espacio: después de `[` o `,`, una barra empieza una expresión regular. */
  private firme = "";
  private recien = false;
  /** Lo leído desde la barra que abrió la expresión, y dónde estaba: si no termina, era una ruta (`[/api]`) y se lee de nuevo. */
  private dudoso = "";
  private desdeDudoso = 0;
  private sinExpresiones = false;
  /** El último es una barra de `://`, o lo era el anterior. */
  private url = false;
  private urlAntes = false;
  /** Adentro de una expresión: `/`, o `[` en una de sus clases (ahí la barra no la termina). */
  private expresion: "" | "/" | "[" = "";
  private leido = 0;
  private desdeTexto = false;

  constructor(o: { numeros?: boolean; archivo?: string; afuera?: string; comentada?: boolean } = {}) {
    this.numeros = o.numeros ?? false;
    this.archivo = o.archivo ?? "";
    this.afuera = o.afuera ?? "";
    this.comentada = o.comentada ?? false;
  }

  /** Lee `s` de `desde` a `hasta`; si cierra, se queda ahí. */
  leer(s: string, desde: number, hasta = s.length): void {
    for (let i = desde; i < hasta && this.fin < 0; i++) {
      this.uno(s[i]!);
      this.leido++;
      if (!this.expresion) continue;
      this.dudoso += s[i]!;
      if (this.dudoso.length > EXPRESION_MAX) this.releer();
    }
  }

  /**
   * ¿Con `c` empieza un comentario? El `#` puede venir pegado a una comilla, una coma o un corchete; a una palabra, sólo con un espacio
   * detrás (`abc#1` es un valor). Las barras de `https://x.com` no son uno.
   */
  private comenta(c: string, previo: string): boolean {
    if (c === "#") return /^[\s,"'`()[\]{}]?$/.test(previo);
    if (c === "/") return previo === "/" && !this.url;
    return /\s/.test(c) && (previo === "#" || (previo === "/" && this.urlAntes));
  }

  private uno(c: string): void {
    const previo = this.previo;
    const palabra = this.palabra;
    const firme = this.firme;
    if (/\S/.test(c)) this.firme = c;
    this.previo = c;
    this.palabra = LETRA.test(c) ? (palabra + c).slice(0, 3) : "";
    if (this.comentario) {
      if (this.comentario === "bloque" && previo === "*" && c === "/") this.comentario = "";
      return;
    }
    // `://`: la primera barra detrás de los dos puntos, y la segunda detrás de ésa.
    this.urlAntes = this.url && previo === "/";
    this.url = c === "/" && (previo === ":" || this.url);
    if (this.escapa) this.escapa = false;
    else if (c === "\\") this.escapa = true;
    else if (this.expresion && !(this.recien && (c === "/" || c === "*"))) {
      this.recien = false;
      if (c === "[") this.expresion = "[";
      else if (c === "]") this.expresion = "/";
      else if (c === "/" && this.expresion === "/") this.expresion = "";
    } else if (this.comilla) {
      if (c === this.comilla) this.comilla = "";
    } else if (c === this.afuera) this.fin = this.leido;
    else if (COMILLAS.includes(c)) {
      if (!palabra || PREFIJO.test(palabra)) this.comilla = c;
    } else if (!this.comentada && this.comenta(c, previo)) {
      this.comentario = "renglon";
      this.expresion = "";
    } else if (c === "*" && previo === "/") {
      this.comentario = "bloque";
      this.previo = this.expresion = "";
    } else if (c === "/" && !this.sinExpresiones && /^[[,(]?$/.test(firme)) {
      this.expresion = "/";
      this.dudoso = "";
      this.desdeDudoso = this.leido;
      this.recien = true;
    } else if (c === "[" || c === "{" || c === "(") {
      this.pila.push(c);
      this.cuantos[c]!++;
    } else if (this.cuantos[PAREJA[c]!]) {
      // Uno suelto que no abrió nada no cierra; uno de afuera cierra también los de adentro que quedaron abiertos.
      for (let x = ""; x !== PAREJA[c]; ) {
        x = this.pila.pop()!;
        this.cuantos[x]!--;
      }
      if (!this.pila.length) this.fin = this.leido + 1;
    }
  }

  /** No hay más renglón: una expresión regular que no terminó no era una expresión. */
  terminoRenglon(): void {
    if (this.expresion) this.releer();
  }

  private releer(): void {
    const s = this.dudoso;
    this.dudoso = this.expresion = this.previo = this.palabra = "";
    this.escapa = this.recien = false;
    this.sinExpresiones = true;
    this.leido = this.desdeDudoso;
    this.leer(s, 0);
  }

  /** Terminó el renglón y sigue abierta. */
  otroRenglon(): void {
    if (this.comentario === "renglon") this.comentario = "";
    this.escapa = false;
    this.previo = this.palabra = this.firme = this.expresion = this.dudoso = "";
    this.sinExpresiones = this.url = this.urlAntes = false;
    this.leido = 0;
    this.renglones++;
    this.desdeTexto = this.comilla !== "" || this.comentario !== "";
  }

  /** ¿El renglón es de otro archivo que el que la abrió (la salida de grep)? */
  ajeno(renglon: string): boolean {
    if (!this.archivo) return false;
    const otro = archivoDeGrep(renglon);
    return otro !== "" && otro !== this.archivo;
  }

  /** ¿De este renglón, hasta donde cierra, no hay nada que tapar? */
  seVe(renglon: string): boolean {
    return !this.desdeTexto && inofensivo(sinRutaDeGrep(this.fin < 0 ? renglon : renglon.slice(0, this.fin)), this.numeros);
  }
}

const archivoDeGrep = (s: string) => s.slice(0, largoDeRuta(s)).replace(/(?::\d+){0,2}:$|-\d+-$/, "");

/** Cada lista con nombre de clave del renglón, ya leída hasta donde cierra: dónde abre, con qué y dónde termina. `sigue`: el renglón no termina ahí. */
function* listas(s: string, sigue = false): Generator<{ abre: number; lista: Lista; fin: number }> {
  if (!PINTA.test(s) || !/[[{(]/.test(s) || !asigna(s)) return;
  let desde = 0;
  let mirado = 0;
  let afuera = "";
  for (;;) {
    NOMBRES.lastIndex = desde;
    const m = NOMBRES.exec(s);
    if (!m) return;
    RESTO_DE_PALABRA.lastIndex = NOMBRES.lastIndex;
    RESTO_DE_PALABRA.exec(s);
    desde = ABRE_ACA.lastIndex = RESTO_DE_PALABRA.lastIndex;
    if (!ABRE_ACA.test(s)) continue;
    const abre = ABRE_ACA.lastIndex - 1;
    // Sigue desde la lista anterior: volver al principio por cada una era cuadrático.
    afuera = comillaDeAfuera(s, abre, mirado, afuera);
    const lista = new Lista({
      numeros: s[abre] === "[" && /^tokens$/i.test(s.slice(m.index, RESTO_DE_PALABRA.lastIndex)),
      archivo: archivoDeGrep(s),
      afuera,
      comentada: EN_COMENTARIO.test(sinRutaDeGrep(s)),
    });
    lista.leer(s, abre);
    if (!sigue) lista.terminoRenglon();
    desde = mirado = lista.fin < 0 ? s.length : abre + lista.fin;
    yield { abre, lista, fin: desde };
  }
}

const SOLO_NUMEROS = /^[\s\d,]*$/;
/**
 * Lo suelto de una lista en un renglón. En YAML y JSON los valores pueden ir sin comillas (`passwords: [uno, dos]`); con `=` lo suelto es
 * código, y sólo se tapan los números (`tokens = [482913, 771204]`): los textos ya van tapados.
 */
function taparLista(s: string): string {
  const primera = PRIMERA.exec(s);
  const dato = primera && ES_NOMBRE.test(primera[1]!) ? primera[0].length : -1;
  let out = "";
  let desde = 0;
  for (const { abre, lista, fin } of listas(s)) {
    const hasta = lista.fin < 0 ? fin : fin - 1;
    const adentro = s.slice(abre + 1, hasta);
    const suelto = dato >= 0 && !desde && s[abre] !== "(" && /^["'`]?\s*:\s*.$/.test(s.slice(dato, abre + 1));
    if (inofensivo(adentro, lista.numeros) || !(suelto || SOLO_NUMEROS.test(adentro))) continue;
    out += s.slice(desde, abre + 1) + tachar(adentro);
    desde = hasta;
  }
  return out + s.slice(desde);
}

/** La lista u objeto con nombre de clave que el renglón deja abierto, o `null`. */
export function listaAbierta(renglon: string, sigue = false): Lista | null {
  for (const { lista } of listas(renglon, sigue)) if (lista.fin < 0) return lista;
  return null;
}

/** Lo mismo cuando el nombre quedó en un renglón de arriba (`API_KEYS =` y abajo `[`). */
export function listaSuelta(renglon: string, sigue = false): Lista | null {
  const s = sinRutaDeGrep(renglon);
  const m = EMPIEZA_LISTA.exec(s);
  if (!m) return null;
  const lista = new Lista({ archivo: archivoDeGrep(renglon) });
  lista.leer(s, m[0].length - 1);
  if (!sigue) lista.terminoRenglon();
  return lista.fin < 0 ? lista : null;
}
