// Qué comandos puede correr un worker de `pa --leer`: los que sólo leen. Es una lista de lo PERMITIDO: lo que no se reconoce no pasa.
// El comando se parte como lo parte la terminal (comillas, `|`, `&&`, `||`, `;`, saltos de línea) y se revisa CADA pedazo. No pasa nada que
// la terminal reemplace por otra cosa antes de correr ($(…), comillas invertidas, <(…), variables que no sean carpetas conocidas) ni una
// redirección a un archivo (sólo a /dev/null o entre la salida y los errores).
//
// La regla de fondo: si la terminal podría leer algo distinto de lo que se lee acá, no pasa, y el mensaje dice cómo escribirlo. Bash, zsh,
// PowerShell y cmd no parten igual: por eso después de una variable o de un `$` va una lista de lo que puede seguir, los espacios raros no
// pasan, y un comodín sólo vale donde van archivos que se leen (se vuelve varias palabras, o una opción si está al principio).
//
// Una variable sin definir desaparece: sin comillas sólo valen $HOME y $PWD, y las otras van entre comillas dobles y se revisan dos veces,
// con ella y sin ella. El costo es lineal en el largo: cada letra se mira una vez (las llaves, en `expandirLlaves`), y hay un tope de largo.
//
// Un programa que tiene alguna opción que escribe o ejecuta (find -exec, sort -o, sed w, awk system) va con la lista de las opciones que
// valen; los de LIBRES no tienen ninguna. Lo que la persona configuró en SU git (un diff externo, textconv) corre como en su terminal: lo que
// no pasa es pedirlo desde el comando. Lo usan latido.mjs y, por guardias-worker.mjs, latido.sh. Pruebas: tests/lectura-permitida.test.ts.

/**
 * Lo más largo que se acepta. De las 3.800 corridas de lectores guardadas, la lectura más larga que pasa tiene 1.463 letras (2026-12-22): lo que
 * es mucho más largo es un programa pegado, no una lectura.
 */
export const LARGO_MAXIMO = 6000;
/** Cuántas palabras pueden salir de las llaves de todo un comando. */
export const TOPE_LLAVES = 200;

// Un comodín o una llave sin comillas van marcados con caracteres de uso privado, para no confundirlos con los que están entre comillas.
const ABIERTOS = "*?[]{},";
export const marcar = (t) => t.replace(/[*?[\]{},]/g, (c) => String.fromCharCode(0xe000 + ABIERTOS.indexOf(c)));
export const desmarcar = (t) => t.replace(/[\ue000-\ue006]/g, (c) => ABIERTOS[c.charCodeAt(0) - 0xe000]);
export const [VARIOS, UNO, ABRE, CIERRA, LLAVE, FIN_LLAVE, COMA] = [...marcar(ABIERTOS)];
/** Una marca escrita en el comando pasaría por un comodín o una llave que la terminal no ve (y taparía a los de verdad): se frena antes de marcar. */
export const MARCA = /[\ue000-\ue006]/;
export const MARCA_ESCRITA = "un carácter reservado (U+E000 a U+E006, no se ve en pantalla: sacalo)";

/** `{1..3}` y `{a..c}`: las puntas de los números, o «cualquier letra» (zsh acepta también signos, y entonces puede ser un punto o una barra). */
function rango(t) {
  const [, a, b] = /^(-?\d+|[^])\.\.(-?\d+|[^])(?:\.\.-?\d+)?$/u.exec(t) ?? [];
  if (a === undefined) return [`{${t}}`];
  if (/\d$/.test(a) && /\d$/.test(b)) return [a, b];
  return /^[a-z\d]{2}$/i.test(a + b) ? [UNO] : [UNO, ".", "/"];
}

/**
 * Las palabras que salen de las llaves marcadas de una palabra, como las arma bash. `llave`: hay alguna que se expande. `palabras` es null si
 * salen más de `tope`. Va de una pasada, con una pila: la llave que cierra es la primera `}` de su nivel después de una `,` o de `..` (por eso
 * `{0},x}` se expande y `HEAD@{1}..HEAD@{0}` no).
 */
export function expandirLlaves(t, tope = TOPE_LLAVES) {
  if (!t.includes(FIN_LLAVE)) return { palabras: [t], llave: false };
  const limite = Math.max(1, tope);
  const nivel = () => ({ partes: [], ultima: [""], puntos: false });
  const pila = [nivel()];
  let llave = false;
  /** Pega cada una de `mas` a cada una de `lista`; null si son demasiadas. */
  const cruzar = (lista, mas) => (lista.length * mas.length > limite ? null : mas.length === 1 ? lista.map((x) => x + mas[0]) : lista.flatMap((x) => mas.map((y) => x + y)));
  const poner = (mas) => {
    const n = pila.at(-1);
    n.ultima = n.ultima && mas && cruzar(n.ultima, mas);
    return n.ultima !== null;
  };
  const demasiadas = { palabras: null, llave: true };
  for (const [pieza] of t.matchAll(/[\ue004-\ue006]|[^\ue004-\ue006]+/g)) {
    const n = pila.at(-1);
    if (pieza === LLAVE) pila.push(nivel());
    else if (pieza === COMA && pila.length > 1) {
      n.partes.push(n.ultima);
      n.ultima = [""];
    } else if (pieza === FIN_LLAVE && pila.length > 1) {
      if (n.partes.length || n.puntos) {
        const salen = n.partes.length ? [...n.partes, n.ultima].flat() : n.ultima.flatMap(rango);
        if (salen.length > limite) return demasiadas;
        llave = true;
        pila.pop();
        if (!poner(salen)) return demasiadas;
      } else if (pila.length > 2) {
        pila.pop();
        if (!poner(n.ultima.map((x) => `{${x}}`))) return demasiadas;
      } else if (!poner(["}"])) return demasiadas;
    } else {
      if (pieza.includes("..")) n.puntos = true;
      if (!poner([desmarcarLlaves(pieza)])) return demasiadas;
    }
  }
  // Las que no cerraron son texto.
  while (pila.length > 1) {
    const n = pila.pop();
    let junta = ["{"];
    for (const [i, parte] of [...n.partes, n.ultima].entries()) {
      junta = cruzar(junta, i ? parte.map((x) => `,${x}`) : parte);
      if (!junta) return demasiadas;
    }
    if (!poner(junta)) return demasiadas;
  }
  return { palabras: pila[0].ultima, llave };
}
const desmarcarLlaves = (t) => (t === COMA ? "," : t === FIN_LLAVE ? "}" : t);

/** Las que siempre están definidas: sin comillas valen, pero con un espacio en la carpeta dan varias palabras. */
const FIJAS = /^(?:HOME|PWD)$/;
const VARIABLES = new Set(["HOME", "PWD", "USER", "TMPDIR", "XDG_CONFIG_HOME", "XDG_STATE_HOME", "XDG_DATA_HOME", "XDG_CACHE_HOME"]);
const VARIABLES_PS = new Set(["userprofile", "localappdata", "appdata", "temp", "tmp", "username", "programfiles", "home"]);
/** Los espacios que no son espacio, tab ni salto de línea: PowerShell los toma como separador y otras terminales como texto. */
const ESPACIO_RARO = /[\u0080-\u00a0\u1680\u180e\u2000-\u200f\u2028-\u202f\u205f-\u206f\u3000\ufeff]/;

/** `$\⏎(x)` y `$HOME\⏎_X` se unen antes de leerse: la barra al final del renglón va sola, después de un espacio. */
const CORTADA = "una palabra cortada con \\ al final del renglón (dejá un espacio antes de la \\)";

/** Un pedazo que no se puede leer con seguridad: el texto dice qué fue. */
class NoVale extends Error {}
const no = (que) => {
  throw new NoVale(que);
};

/**
 * Parte el comando en pedazos: listas de palabras `{ t, fijo, citada, glob, comodin, llave, varias, variable, pegada }`. `fijo`: el texto si las
 * variables que pueden no estar definidas no están; `glob`: tiene un comodín sin comillas; `comodin`: ese comodín puede volverse una opción;
 * `llave`: se vuelve varias palabras; `varias`: tiene $HOME o $PWD sin comillas (con un espacio en la carpeta son varias); `pegada`: en
 * PowerShell son dos (`'a'b`). Tira `NoVale` con lo que no se acepta en ningún lado.
 */
export function partir(texto, ps) {
  if (MARCA.test(texto)) no(MARCA_ESCRITA);
  // Para bash y zsh el \r es una letra más: en `uniq a.txt ⏎` con CR+LF, un segundo archivo, que se escribe.
  if (!ps && texto.includes("\r")) no("un retorno de carro (\\r: mandá los renglones cortados sólo con \\n)");
  const s = texto.replace(/\r\n/g, "\n");
  if (/[\0-\x08\x0b-\x1f\x7f]/.test(s)) no("un carácter de control");
  // PowerShell toma las comillas y las rayas tipográficas como las comunes.
  if (ps && /[\u2018-\u201E\u2013-\u2015]/.test(s)) no("comillas o rayas tipográficas");
  if (ps && ESPACIO_RARO.test(s)) no("un espacio raro (usá el común)");
  if (ps && /,[ \t]*\n/.test(s)) no("una coma al final del renglón (PowerShell sigue en el de abajo: ponelo todo en uno)");
  const pedazos = [[]];
  let p = null; // la palabra abierta
  let espera = ""; // "salida" | "entrada": la próxima palabra es el archivo de una redirección
  let cerroEn = -1; // PowerShell: dónde cerró una comilla que abrió la palabra
  let quedan = TOPE_LLAVES;
  const palabra = () => (p ??= { t: "", fijo: "", marcado: "", citada: false, glob: false, comodin: false, llave: false, varias: false, variable: false, pegada: false });
  const poner = (texto, marcado = texto) => {
    palabra().t += texto;
    p.fijo += texto;
    p.marcado += marcado;
  };
  const cerrar = () => {
    if (!p) return;
    const { palabras, llave } = expandirLlaves(p.marcado, quedan);
    if (!palabras) no(`llaves que dan más de ${TOPE_LLAVES} palabras (escribí menos por comando)`);
    if (palabras.length > 1) quedan -= palabras.length;
    p.llave = llave;
    // `{x}>` y `{x[0]}>`: el nombre donde guardar el número de la salida. `{}` y `{a,b}` no son un nombre.
    p.nombre = p.marcado.length > 2 && p.marcado.startsWith(LLAVE) && p.marcado.endsWith(FIN_LLAVE) && (!llave || p.marcado.includes(ABRE));
    // En PowerShell '$null' entre comillas es un archivo que se llama así.
    if (espera === "salida" && (p.t !== (ps ? "$null" : "/dev/null") || (ps && p.citada))) no("una redirección a un archivo");
    if (ps && p.t.startsWith("--%")) no("--% (PowerShell deja de leer las comillas: escribí el comando sin eso)");
    if (espera === "entrada" && (p.glob || p.llave || [p.t, p.fijo].some((t) => /^\/+dev\/+(?!null$|stdin$)/.test(t)))) no("esa redirección de entrada");
    if (!espera) pedazos.at(-1).push(p);
    espera = "";
    p = null;
  };
  /**
   * Antes de una redirección sin número: la terminal se come la palabra que parece ser parte de ella, y lo que sigue ocupa su lugar
   * (`xargs -I {x}>/dev/null cat sh`). zsh también se la come con un espacio en el medio.
   */
  const cerrarAntesDe = (que) => {
    if (p && !p.citada && /^\d+$/.test(p.t)) no(`${p.t.slice(0, 40)} pegado a ${que} (dejá un espacio)`);
    cerrar();
    const ultima = pedazos.at(-1).at(-1);
    if (ultima?.nombre) no(`${ultima.t.slice(0, 40)} antes de ${que} (la terminal lo toma como el nombre de esa salida: ponelo entre comillas)`);
  };
  const cortar = () => {
    cerrar();
    if (espera) no("una redirección sin archivo");
    pedazos.push([]);
  };
  /** Una variable en `i` (sobre el `$`): la agrega sin expandir y devuelve dónde sigue. */
  const variable = (i, enComillas) => {
    const resto = s.slice(i + 1);
    const m = ps ? /^(?:env:)?(\w+)/i.exec(resto) : /^(?:\{(\w+)\}|(\w+))/.exec(resto); // m[1]: entre llaves (o PowerShell)
    if (!m) {
      if (!/^(?:$|[\s|)\]/\\;,.])/.test(resto) && !(enComillas && /^["']/.test(resto))) no("una sustitución ($…; si es texto, va entre comillas simples)");
      poner("$");
      return i + 1;
    }
    const nombre = m[1] ?? m[2];
    const vale = !ps
      ? VARIABLES.has(nombre)
      : /^env:/i.test(m[0]) ? VARIABLES_PS.has(nombre.toLowerCase()) : /^(?:home|pwd)$/i.test(nombre) || (/^null$/i.test(nombre) && espera === "salida");
    if (!vale) no(`la variable $${nombre}`);
    // Sin definir y sin comillas desaparece, y la palabra que sigue ocupa su lugar.
    const fija = FIJAS.test(ps ? nombre.toUpperCase() : nombre) && !/^env:/i.test(m[0]);
    if (!enComillas && !fija && espera !== "salida") no(`la variable $${nombre} sin comillas (puede no estar definida: escribila entre comillas dobles: "$${m[0]}")`);
    // Lo pegado puede cambiar el valor: zsh aplica `$HOME:s,a,b,` y `$HOME[1]` (también entre comillas), y PowerShell `$HOME.Length`.
    const sigue = resto.slice(m[0].length);
    if (!m[1] || ps) {
      if (!/^(?:$|[\s/\\;|])/.test(sigue) && !((!ps || enComillas) && /^[."',&<>)-]/.test(sigue)))
        no(`$${nombre} con «${sigue[0]}» pegado (${ps ? "escribí la ruta entera" : `usá \${${nombre}} o la ruta entera`})`);
    }
    const valor = `$${ps && /^null$/i.test(nombre) ? "null" : nombre}`;
    palabra().t += valor;
    p.marcado += valor;
    p.variable = true;
    if (fija) p.fijo += valor;
    if (!ps && !enComillas) p.varias = true;
    return i + 1 + m[0].length;
  };
  for (let i = 0; i < s.length; ) {
    const c = s[i];
    const sig = s[i + 1];
    // PowerShell corta en dos lo que sigue a una comilla que abrió la palabra: 'a'b son dos.
    if (ps && p && cerroEn === i && !/[\s;|]/.test(c)) p.pegada = true;
    if (c === " " || c === "\t") {
      cerrar();
      i++;
    } else if (c === "\n" || c === ";") {
      cortar();
      i++;
    } else if (c === "'") {
      let j = i + 1;
      for (;;) {
        j = s.indexOf("'", j);
        if (j < 0) no("una comilla sin cerrar");
        if (!ps || s[j + 1] !== "'") break;
        j += 2; // PowerShell: '' es una comilla
      }
      if (!p) cerroEn = j + 1;
      poner(ps ? s.slice(i + 1, j).replaceAll("''", "'") : s.slice(i + 1, j));
      p.citada = true;
      i = j + 1;
    } else if (c === '"') {
      const abre = !p;
      palabra().citada = true;
      i++;
      for (;;) {
        if (i >= s.length) no("una comilla sin cerrar");
        const d = s[i];
        if (d === '"') {
          i++;
          if (!ps || s[i] !== '"') break;
          poner('"');
          i++;
        } else if (d === "`") no("comillas invertidas");
        else if (d === "$") i = variable(i, true);
        else if (d === "\\" && !ps && /["\\$\x60\n]/.test(s[i + 1] ?? "")) {
          if (s[i + 1] === "\n") no(CORTADA);
          poner(s[i + 1]);
          i += 2;
        } else {
          poner(d);
          i++;
        }
      }
      if (abre) cerroEn = i;
    } else if (c === "\\" && !ps) {
      if (sig === undefined) no("una barra suelta al final");
      if (sig === "\n" && p) no(CORTADA);
      if (sig !== "\n") {
        poner(sig);
        p.citada = true;
      }
      i += 2;
    } else if (c === "`") no("comillas invertidas");
    else if (c === "$") i = variable(i, false);
    else if (c === "(" || c === ")") no("paréntesis sin comillas");
    else if (c === "#" && !p) {
      // Un comentario, sólo en su propia línea y sin nada que otra terminal pudiera correr.
      const linea = /^[^\n]*/.exec(s.slice(i))[0];
      if (pedazos.at(-1).length || espera || /[;&|<>$\x60'"(){}\\]/.test(linea)) no("un comentario en el medio");
      i += linea.length;
    } else if (c === "&") {
      if (sig === "&") {
        cortar();
        i += 2;
      } else if (sig === ">" && !ps) {
        cerrarAntesDe("&>"); // zsh lee `5&>` como la salida 5
        espera = "salida";
        i += s[i + 2] === ">" ? 3 : 2;
      } else no("un & suelto");
    } else if (c === "|") {
      if (sig === "&") no("|&");
      cortar();
      i += sig === "|" ? 2 : 1;
    } else if (c === ">" || c === "<") {
      if (/^<\d*-\d*>/.test(s.slice(i))) no("un rango <…> de zsh");
      // El número de la salida. `12>` es la salida 12 para bash y un argumento más para zsh; `7>`, un argumento para PowerShell.
      if (p && !p.citada && (ps ? /^[1-6*]$/ : /^\d$/).test(p.t)) p = null;
      else cerrarAntesDe(c);
      if (espera) no("dos redirecciones seguidas");
      if (c === "<") {
        if (ps || /[<(&>]/.test(sig ?? "")) no("esa redirección de entrada");
        espera = "entrada";
        i++;
        continue;
      }
      const dup = /^>&\d(?=[ \t\n;&|]|$)/.exec(s.slice(i));
      if (dup) {
        i += dup[0].length;
        continue;
      }
      espera = "salida";
      i += sig === ">" ? 2 : 1;
    } else {
      if (ps && /[{}]/.test(c)) no("llaves");
      if (ps && c === "@" && !p) no("un @ al principio");
      if (ESPACIO_RARO.test(c)) no("un espacio raro (usá el común, o comillas)");
      const w = palabra();
      if (/[*?[]/.test(c)) {
        // Un archivo puede llamarse «-delete»: `*` y `-*` pueden ser una opción; en `--glob=*.ts` la opción ya está escrita. Con mirar el
        // primero alcanza.
        if (!w.glob && (w.fijo === "" || /^-[^=]*$/.test(w.fijo))) w.comodin = true;
        w.glob = true;
      }
      poner(c, marcar(c));
      i++;
    }
  }
  cerrar();
  if (espera) no("una redirección sin archivo");
  return pedazos.filter((x) => x.length > 0);
}

// ---------------------------------------------------------------- programas

const lista = (t) => t.trim().split(/\s+/);

/** Ninguna opción de estos escribe un archivo ni corre otro programa. */
const LIBRES = new Set(lista(`
  cat head tail wc cut tr nl tac rev fold column paste comm join cmp diff expand unexpand basename dirname realpath readlink
  stat du df ls grep egrep fgrep jq echo pwd true false seq nproc free uptime uname whoami id which type strings od
  sha256sum sha1sum md5sum b2sum cksum`));
/** Los cmdlets de PowerShell que sólo leen o acomodan lo leído (sin llaves ni paréntesis no hay bloque de código que correr). */
const LIBRES_PS = new Set(lista(`
  get-content gc type cat get-childitem gci ls dir select-string sls measure-object measure select-object select sort-object sort
  group-object group get-item gi get-itemproperty gp test-path resolve-path rvpa get-filehash format-table ft format-list fl out-string
  compare-object compare diff split-path join-path get-location gl pwd get-date write-output write echo set-location sl cd where-object
  where convertfrom-json get-unique gu`));
/** Los que se pueden escribir con `.exe` sin que en Windows sea otro programa (`sort.exe /O` escribe). */
const CON_EXE = /^(git|rg|jq|grep|wc|head|tail|cut|cat)\.exe$/;

/** En Windows ese nombre es otro programa: expand.exe escribe el segundo archivo y el `date` de cmd cambia la fecha. */
const OTRO_EN_WINDOWS = { posix: [], ps: ["expand"], cmd: ["expand", "date"] };
const libre = (programa, terminal) => LIBRES.has(programa) && !OTRO_EN_WINDOWS[terminal].includes(programa);
/** Los que guardan una variable de PowerShell, y así cambiarían lo que vale `$pwd` después (-OutVariable, -ov, también abreviados). */
const GUARDA_VARIABLE = /^-(?:[oewip]v|out\w*|pi\w*|(?:error|warning|information)v\w*)(?::|$)/i;

const FIND = new Set(lista(`
  -H -L -P -name -iname -path -ipath -wholename -iwholename -regex -iregex -regextype -type -xtype -size -empty -mtime -mmin -atime -amin
  -ctime -cmin -newer -anewer -cnewer -newermt -newerct -newerat -maxdepth -mindepth -depth -not -a -and -o -or -prune -print -print0
  -printf -ls -quit -perm -user -group -uid -gid -nouser -nogroup -links -inum -samefile -lname -ilname -xdev -mount -follow -readable
  -writable -executable -true -false -daystart -noleaf -fstype -used -ignore_readdir_race`));
const RG = new Set(lista(`
  --files --glob --iglob --type --type-not --type-list --count --count-matches --context --after-context --before-context --max-count
  --max-depth --hidden --no-hidden --no-ignore --no-ignore-vcs --no-ignore-parent --ignore-file --line-number --no-line-number --heading
  --no-heading --with-filename --no-filename --only-matching --ignore-case --smart-case --case-sensitive --fixed-strings --word-regexp
  --line-regexp --invert-match --files-with-matches --files-without-match --multiline --multiline-dotall --json --stats --sort --sortr
  --replace --pcre2 --text --null --color --colors --column --trim --max-columns --max-columns-preview --max-filesize --passthru --quiet
  --regexp --file --follow --unrestricted --vimgrep --no-messages --no-config --threads --version --help`));

const nombreLargo = (t) => t.split("=", 1)[0];
/** Todas las palabras que empiezan con `-` tienen que estar en la lista. */
const opciones = (args, vale) => {
  const mala = args.find((a) => a.t.startsWith("-") && a.t !== "-" && a.t !== "--" && !vale(a.t));
  if (mala) no(`${mala.t.slice(0, 40)}`);
};

/** Donde el lugar de cada palabra importa (un programa, un destino), un comodín no pasa: puede volverse varias. */
const sinComodin = (args, donde) => {
  const mala = args.find((a) => a.glob);
  if (mala?.windows) no(`${donde} con un comodín (${mala.t.slice(0, 40)}: en Windows el programa lo expande aunque vaya entre comillas; escribí el nombre entero)`);
  if (mala) no(`${donde} con un comodín sin comillas (${mala.t.slice(0, 40)}: escribí el nombre entero, o entre comillas si es texto)`);
};

/**
 * El valor de una opción, en la palabra que sigue, no puede parecer otra opción: `git branch --format --list x` y `awk -F -v 1` se leen distinto
 * según quién los lea. `opcion` dice cuáles toman el valor así.
 */
const sinOpcionPorValor = (args, opcion, donde) => {
  const i = args.findIndex((a, j) => j > 0 && /^-\D/.test(a.t) && opcion.test(args[j - 1].t));
  if (i > 0) no(`${donde} ${args[i - 1].t.slice(0, 40)} seguido de ${args[i].t.slice(0, 40)} (pegá el valor a la opción)`);
};

/** `s` y `p`/`q`/`d`/`=` con sus direcciones, sueltos o entre llaves. Un `[` tiene que cerrar antes del separador: si no, otro sed lo parte distinto. */
const CUERPO = (d) => String.raw`(?:\\[^\n]|\[[^\]\n${d}]*\]|[^\[${d}\\\n])*`;
const DIRECCION = String.raw`(?:\d+(?:~\d+)?|\$|/${CUERPO("/")}/I?)`;
const DIRECCIONES = String.raw`(?:${DIRECCION}(?:\s*,\s*(?:${DIRECCION}|[+~]\d+))?\s*!?\s*)?`;
const CAMBIO = ["/", "#", ",", "@", "|"].map((d) => (d === "|" ? "\\|" : d)).map((d) => `${d}${CUERPO(d)}${d}${CUERPO(d)}${d}`).join("|");
const SED = new RegExp(String.raw`^[\s;]*(?:(\})|${DIRECCIONES}(?:(\{)|(?:[pdq=]|s(?:${CAMBIO})[gpI0-9]*)))\s*`);
function programaSed(t) {
  let resto = t;
  let abiertas = 0;
  while (/[^\s;]/.test(resto)) {
    const m = SED.exec(resto);
    const sigue = m && resto.slice(m[0].length);
    if (m?.[2]) abiertas++;
    else if (m?.[1]) abiertas--;
    // Después de un comando va `;`, `}`, otro renglón o el final.
    if (!m || abiertas < 0 || (!m[2] && !/^(?:[;}]|$)/.test(sigue) && !/\n\s*$/.test(m[0]))) no("ese programa de sed (valen p, d, q, = y s/…/…/ con g, p o I, también entre llaves)");
    resto = sigue;
  }
  if (abiertas) no("un programa de sed con una llave sin cerrar");
}

const PROGRAMAS = {
  // Ninguna opción de find empieza con un número: `-1` y `-10k` son los valores de -mtime y -size.
  find: (args) => opciones(args, (t) => FIND.has(t) || /^-\d/.test(t)),
  sort: (args) =>
    opciones(args, (t) => /^-[bdfgiMhnRrVzucCms]*(?:k[\d.,bdfgiMhnRrV]*|t.{0,2}|S\w*)?$/.test(t) || /^--(?:key|field-separator|reverse|unique|numeric-sort|general-numeric-sort|human-numeric-sort|version-sort|month-sort|random-sort|ignore-case|ignore-leading-blanks|dictionary-order|stable|check|merge|zero-terminated|parallel|buffer-size)(?:=.*)?$/.test(t)),
  uniq: (args) => {
    if (args.some((a) => a.t === "--")) no("uniq --");
    sinComodin(args, "uniq");
    opciones(args, (t) => /^-[cdDuiz]*(?:[fsw]\d*)?$/.test(t) || /^--(?:count|repeated|all-repeated|unique|ignore-case|zero-terminated|group|skip-fields|skip-chars|check-chars)(?:=.*)?$/.test(t));
    // El segundo archivo de uniq es la salida; el 1 de `-f 1` no es un archivo.
    const conValor = /^-[cdDuiz]*[fsw]$|^--(?:skip-fields|skip-chars|check-chars)$/;
    if (args.some((a, i) => conValor.test(args[i - 1]?.t ?? "") && !/^\d+$/.test(a.t))) no("uniq con un valor que no es un número");
    if (args.filter((a, i) => (!a.t.startsWith("-") || a.t === "-") && !conValor.test(args[i - 1]?.t ?? "")).length > 1) no("uniq con dos archivos (el segundo se escribe)");
  },
  sed: (args) => {
    if (args.some((a) => a.t === "--")) no("sed --");
    opciones(args, (t) => /^-[nErszu]*e?$/.test(t) || /^--(?:quiet|silent|regexp-extended|null-data|separate|expression=.*)$/s.test(t));
    const conE = args.flatMap((a, i) => (/^-[nErszu]*e$/.test(a.t) ? args.slice(i + 1, i + 2) : /^--expression=/.test(a.t) ? [{ ...a, t: a.t.slice(13) }] : []));
    const programas = conE.length ? conE : args.filter((a) => !a.t.startsWith("-")).slice(0, 1);
    sinComodin(programas, "sed");
    programas.forEach((a) => programaSed(a.t));
  },
  awk: (args) => {
    let i = 0;
    sinOpcionPorValor(args, /^-[Fv]$/, "awk");
    for (; i < args.length && args[i].t.startsWith("-"); i++) {
      if (args[i].t === "-F" || args[i].t === "-v") i++;
      else if (!/^-[Fv]./.test(args[i].t)) no(`awk ${args[i].t.slice(0, 40)}`);
    }
    const programa = args[i]?.t ?? "";
    sinComodin(args.slice(0, i + 1), "awk");
    // Sin `>` ni `|` no puede escribir ni abrir otro programa; `@` carga extensiones o llama por nombre. gawk abre una conexión si el
    // archivo es /inet/…, y con ARGV (también por SYMTAB, donde el nombre puede ir en pedazos) el programa cambia qué archivos lee.
    if (/system|getline|@|ARGV|SYMTAB|\/inet/.test(programa)) no("un awk con system, getline, ARGV, SYMTAB, @ o /inet");
    if (args.some((a) => a.t.startsWith("/inet"))) no("awk con /inet (gawk abre una conexión)");
    if (/[>|]/.test(programa.replace(/\|\||>=/g, ""))) {
      const [, a, b] = /([$\w.]+)\s*>\s*([$\w.]+)/.exec(programa) ?? ["", "$3", "100"];
      no(`un awk con > o | (si es una comparación, dala vuelta: ${b} < ${a})`);
    }
  },
  tree: (args) => opciones(args, (t) => /^-[adfhisDpCnLIP]+$/.test(t) || /^--(?:noreport|gitignore|du|dirsfirst|filelimit|charset)(?:[= ].*)?$/.test(t)),
  file: (args) => opciones(args, (t) => /^-[biLhkr]+$/.test(t) || /^--(?:brief|mime|mime-type|mime-encoding|dereference)$/.test(t)),
  rg: (args) => opciones(args, (t) => (t.startsWith("--") ? RG.has(nombreLargo(t)) : !/^-[^eEfgjmrtTABCMd]*z/.test(t))),
  date: (args) => {
    sinComodin(args, "date");
    sinOpcionPorValor(args, /^-[dr]$/, "date");
    args.forEach((a, i) => {
      if (!/^(?:\+|-u$|-R$|-I\w*$|-d|-r|--date=|--iso-8601|--utc$|--rfc-)/.test(a.t) && !/^-[dr]$/.test(args[i - 1]?.t ?? "")) no("date con otra cosa que un formato o -d");
    });
  },
  xargs: (args, terminal) => {
    let i = 0;
    sinOpcionPorValor(args, /^-[nLPsId]$/, "xargs");
    for (; i < args.length && args[i].t.startsWith("-"); i++) {
      const t = args[i].t;
      if (/^-[nLPsId]$/.test(t)) i++;
      else if (!/^(?:-[0rx]+|-[nLPs]\d+|-[Id].+|--null|--no-run-if-empty|--max-(?:args|procs|lines)=\d+|--delimiter=.*)$/s.test(t)) no(`xargs ${t.slice(0, 40)}`);
    }
    // Lo que llega por la tubería puede ser una opción: sólo programas sin ninguna peligrosa.
    const programa = args[i]?.t ?? "echo";
    sinComodin(args.slice(0, i + 1), "xargs");
    if (!libre(programa, terminal)) no(`xargs ${programa.slice(0, 40)}`);
  },
  pa: (args) => {
    sinComodin(args, "pa");
    const [que, ...resto] = args.map((a) => a.t);
    if (que === "--hilos" && resto.every((a) => a === "--json" || a === "--todo")) return;
    if (que === "--hilo" && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(resto[0] ?? "")) {
      let i = 1;
      while (i < resto.length && (resto[i] === "--json" || (/^(?:-n|--antes|--tope)$/.test(resto[i]) && /^\d+$/.test(resto[i + 1] ?? "")))) i += resto[i] === "--json" ? 1 : 2;
      if (i >= resto.length) return;
    }
    no("pa con otra cosa que --hilos o --hilo <id>");
  },
  tablero: (args) => {
    if (!/^(?:listar|ver)$/.test(args[0]?.t ?? "")) no("tablero con otra cosa que listar o ver");
  },
  git: revisarGit,
};
for (const [alias, de] of [["gawk", "awk"], ["mawk", "awk"], ["gsed", "sed"]]) PROGRAMAS[alias] = PROGRAMAS[de];

// ---------------------------------------------------------------- git

const GIT_LEE = new Set(lista(`
  log diff show status rev-list rev-parse merge-base ls-files ls-tree blame shortlog describe cat-file grep for-each-ref show-ref name-rev
  count-objects diff-tree diff-index diff-files whatchanged range-diff cherry check-ignore check-attr version`));
/** `-c` que sólo cambia cómo se ve la salida. */
const GIT_CONFIG = /^(?:color\.[a-z.]+|core\.(?:quotepath|abbrev)|log\.(?:date|decorate|abbrevcommit)|diff\.(?:renames|renamelimit|algorithm|context|noprefix)|grep\.(?:patterntype|linenumber|extendedregexp))=/i;
/** Escriben un archivo o corren otro programa. git acepta la opción abreviada (`--ext`), así que cuenta cualquier comienzo. */
const GIT_NEGADAS = ["--output", "--ext-diff", "--textconv", "--open-files-in-pager", "--filters", "--show-signature", "--exec", "--upload-pack"];
const GIT_EXACTAS = new Set(["--text", "--filter"]);
const negadaDeGit = (t) => {
  const n = nombreLargo(t);
  return /^-O/.test(t) || (n.length > 2 && n.startsWith("--") && !GIT_EXACTAS.has(n) && GIT_NEGADAS.some((x) => x.startsWith(n))) || /%[-+ ]?(?:G|\(\*?signature)/.test(t);
};
/** Ordenar por la firma corre gpg, igual que `%(signature)`: `--sort=-v:signature`, abreviada o con el valor aparte. */
const ORDEN = /^--s(?:o|or|ort)?(?:=([^]*))?$/;
const ordenaPorFirma = (textos) => textos.some((t, i) => {
  const m = ORDEN.exec(t);
  return m && /^-?(?:v(?:ersion)?:)?\*?signature/.test(m[1] ?? textos[i + 1] ?? "");
});
const RAMA_LISTA = /^--(?:list|all|remotes|verbose|show-current|merged|no-merged|contains|no-contains|points-at)(?:=.*)?$/;
/** Con éstas un nombre suelto es un filtro; con `-v` o `--all`, git crea la rama. */
const RAMA_CON_NOMBRE = /^--(?:list|merged|no-merged|contains|no-contains|points-at)(?:=.*)?$/;
/** `--sort` y `--format` toman la palabra que sigue, aunque sea `--list`: van con el valor pegado. */
const RAMA_FORMA = /^--(?:(?:sort|format)=[^]*|(?:column|color|abbrev)(?:=.*)?|no-column|no-color|no-abbrev|ignore-case)$/;
const RAMA_VALOR = /^--(?:merged|no-merged|contains|no-contains|points-at)$/;

function revisarGit(args) {
  let i = 0;
  for (; i < args.length && args[i].t.startsWith("-"); i++) {
    const t = args[i].t;
    if (t === "-C" || t === "-c") {
      sinOpcionPorValor(args.slice(i, i + 2), /^-[Cc]$/, "git");
      i++;
      if (!args[i] || (t === "-c" && !GIT_CONFIG.test(args[i].t))) no(`git ${t} ${args[i]?.t.slice(0, 40) ?? ""}`);
    } else if (!/^(?:--no-pager|-P|--no-optional-locks|--literal-pathspecs|--glob-pathspecs|--icase-pathspecs|--version)$/.test(t)) no(`git ${t.slice(0, 40)}`);
  }
  sinComodin(args.slice(0, i + 1), "git"); // `git -C a* log`: con dos carpetas, la segunda sería el comando
  if (i >= args.length && args.at(-1)?.t === "--version") return;
  const sub = args[i]?.t ?? "";
  const resto = args.slice(i + 1);
  const textos = resto.map((a) => a.t);
  // También después de `--`: en `git log -S -- --output=x` el `--` es el texto que busca -S.
  const mala = textos.find((t) => negadaDeGit(t) || (sub === "grep" && /^-[^-]*O/.test(t)));
  if (mala !== undefined) no(`git ${sub} ${mala.slice(0, 40)}`);
  if (ordenaPorFirma(textos)) no(`git ${sub} --sort=signature (corre gpg)`);
  if (GIT_LEE.has(sub)) return;
  // Los que siguen también escriben: cuenta todo, y lo que va después de `--` es un nombre (`git branch -- nueva` crea la rama).
  if (sub === "branch" || sub === "tag") {
    const suelta = textos.find((t) => t === "--sort" || t === "--format");
    if (suelta) no(`git ${sub} ${suelta} sin el valor pegado (escribí ${suelta}=…)`);
    sinOpcionPorValor(resto, RAMA_VALOR, `git ${sub}`);
  }
  const primero = textos[0] ?? "";
  const fin = textos.indexOf("--");
  const sueltos = textos.some((t) => !t.startsWith("-")) || (fin >= 0 && fin < textos.length - 1);
  const vale = {
    worktree: () => primero === "list",
    stash: () => primero === "list" || primero === "show",
    notes: () => resto.length === 0 || primero === "list" || primero === "show",
    reflog: () => textos.every((t) => t.startsWith("-") || /^(?:show|list|exists|\d+|(?:HEAD|refs\/).*)$/.test(t)),
    remote: () => resto.length === 0 || (primero === "get-url" && !textos.some((t) => /^--(?!all$|push$)/.test(t))) || textos.every((t) => t === "-v" || t === "--verbose"),
    config: () => /^(?:--get|--get-all|--get-regexp|--list|-l)$/.test(textos.find((t) => !/^--(?:global|local|system|worktree|show-origin|show-scope|name-only|null)$|^-z$/.test(t)) ?? "") && textos.filter((t) => t.startsWith("-")).every((t) => /^(?:--(?:get|get-all|get-regexp|list|global|local|system|worktree|show-origin|show-scope|name-only|null)|-l|-z)$/.test(t)),
    // Sin argumentos lista. Con un nombre suelto crea, salvo que esté en modo lista; toda opción tiene que ser de listar.
    tag: () => textos.every((t) => !t.startsWith("-") || t === "--" || /^(?:-l|-n\d*|-i)$/.test(t) || RAMA_LISTA.test(t) || RAMA_FORMA.test(t)) && (!sueltos || textos.some((t) => t === "-l" || RAMA_CON_NOMBRE.test(t))),
    branch: () => textos.every((t) => !t.startsWith("-") || t === "--" || /^-[lavrqi]+$/.test(t) || RAMA_LISTA.test(t) || RAMA_FORMA.test(t)) && (!sueltos || textos.some((t) => /^-[avrqi]*l/.test(t) || RAMA_CON_NOMBRE.test(t))),
  };
  if (!Object.hasOwn(vale, sub) || !vale[sub]()) no(`git ${sub} ${primero}`.trim().slice(0, 60));
}

/** Las opciones de git cuyo valor es la palabra que sigue: ahí un `--` no separa los archivos. */
const CON_VALOR = /^-(?:[SGefCABUmLOlXxI]|-(?!stat$|name-only$|name-status$|oneline$|cached$|staged$|all$|patch$|numstat$|shortstat$|summary$|follow$|reverse$|no-)[a-z-]+)$/;
/** ¿La opción en `j` toma la palabra que sigue? En `git grep`, -I no lleva valor (saltea los binarios). */
const conValor = (args, j) => CON_VALOR.test(args[j]?.t ?? "") && !(args[j].t === "-I" && args.find((a, k) => !a.t.startsWith("-") && !/^-[Cc]$/.test(args[k - 1]?.t ?? ""))?.t === "grep");

/** `\\\\servidor\\x` y `//servidor/x` son otra máquina en Windows: leerlos sale a la red. `// TODO` no. */
const OTRA_MAQUINA = /(?:^|[=,]|::|^-\w+:)[\\/]{2}(?!\s|$)/;

/** `terminal`: "posix" (bash o zsh), "ps" (PowerShell) o "cmd". */
function revisarPedazo(palabras, terminal) {
  // Una variable que puede no estar definida: tiene que valer con ella y sin ella.
  if (palabras.some((w) => w.fijo !== w.t)) revisarLeido(palabras.map((w) => ({ ...w, t: w.fijo })), terminal);
  revisarLeido(palabras, terminal);
}

function revisarLeido(palabras, terminal) {
  const ps = terminal === "ps";
  if (terminal !== "posix" || process.platform === "win32") {
    const afuera = palabras.find((w) => OTRA_MAQUINA.test(w.t));
    if (afuera) no(`${afuera.t.slice(0, 40)} (en Windows, lo que empieza con dos barras es otra máquina)`);
  }
  let i = 0;
  while (terminal === "posix" && /^(?:(?:LC_[A-Z]+|LANG)=[\w.@-]*|TZ=[\w/+:-]*)$/.test(palabras[i]?.t ?? "")) i++;
  if (!palabras[i]) return;
  let programa = palabras[i].t;
  if (ps) programa = programa.toLowerCase();
  if (CON_EXE.test(programa)) programa = programa.slice(0, -4);
  let args = palabras.slice(i + 1);
  if (ps && LIBRES_PS.has(programa)) {
    const guarda = args.find((a) => GUARDA_VARIABLE.test(a.t));
    if (guarda) no(`${guarda.t.slice(0, 40)} (guarda una variable)`);
    return;
  }
  if (!Object.hasOwn(PROGRAMAS, programa)) {
    if (libre(programa, terminal) || (!ps && programa === "cd")) return;
    no(programa.slice(0, 60));
  }
  if (OTRO_EN_WINDOWS[terminal].includes(programa)) no(`${programa} (en Windows es otro programa)`);
  // PowerShell 5.1 arma una sola línea para el programa sin escapar esto, y el programa la parte en otros argumentos.
  if (ps && args.some((a) => a.pegada || a.t === "" || a.t.includes('"') || (a.t.endsWith("\\") && (a.variable || /\s/.test(a.t)))))
    no(`${programa} con comillas dobles adentro de un texto, un texto vacío, una \\ antes de cerrar la comilla o algo pegado después (PowerShell lo pasa distinto: un solo par de comillas por argumento)`);
  // Las herramientas de Git para Windows expanden los comodines ellas mismas, también los que venían entre comillas.
  if (terminal !== "posix") args = args.map((a) => (!a.glob && /[*?[]/.test(a.t) ? { ...a, glob: true, windows: true } : a));
  // Un comodín al principio puede volverse una opción (un archivo que se llame «-delete»); una llave o una carpeta con espacios, varias palabras.
  const fin = programa === "git" ? args.findIndex((a, j) => a.t === "--" && !conValor(args, j - 1)) : -1;
  const antes = fin < 0 ? args : args.slice(0, fin);
  if (antes.some((a) => a.comodin || a.llave)) no(`${programa} con un comodín al principio o llaves sin comillas (usá ./* o comillas)`);
  if (antes.some((a) => a.varias)) no(`${programa} con $HOME o $PWD sin comillas (con un espacio en la carpeta son varias palabras: ponela entre comillas dobles)`);
  PROGRAMAS[programa](args, terminal);
}

/**
 * null si el comando sólo lee; si no, qué parte no se acepta. `estricto`: no se sabe qué terminal lo corre (agy en Windows puede usar cmd,
 * que no entiende las comillas simples), así que nada especial pasa ni entre comillas y tiene que valer leído de las tres maneras. `largo`:
 * el tope de letras (lo cambian sólo las pruebas, para medir el costo).
 */
export function revisarLectura(comando, { powershell = false, estricto = false, largo = LARGO_MAXIMO } = {}) {
  try {
    if (typeof comando !== "string") no("un comando que no es texto");
    if (comando.length > largo) no(`un comando de más de ${largo} letras de largo (partilo en varios)`);
    if (estricto) {
      if (/[;&<>\x60^%\n\r]/.test(comando)) no("un carácter especial");
      if (comando.includes("'")) no("una comilla simple (cmd no la entiende: usá comillas dobles)");
      // Entre comillas dobles, sin ninguna adentro ni nada pegado después: es lo único que cmd, PowerShell y bash leen igual.
      if (!/^(?:[^"]|"(?:[^"\\]|\\(?!"))*"(?=[\s|]|$))*$/.test(comando)) no("comillas que cada terminal lee distinto (usá un solo par por argumento, sin \\ antes de cerrar)");
      const [a, b] = [partir(comando, false), partir(comando, true)];
      const tubos = comando.split("|").length;
      if (a.length !== tubos || b.length !== tubos) no("un | entre comillas");
      if (b.flat().some((p) => /^\/[A-Za-z?+]/.test(p.t))) no("algo que empieza con / (en Windows es una opción: sort /O escribe; usá C:/…)");
      for (const p of a) revisarPedazo(p, "posix");
      for (const p of b) for (const terminal of ["ps", "cmd"]) revisarPedazo(p, terminal);
      return null;
    }
    const pedazos = partir(comando, powershell);
    if (!pedazos.length) no("un comando vacío");
    for (const p of pedazos) revisarPedazo(p, powershell ? "ps" : "posix");
    return null;
  } catch (e) {
    return e instanceof NoVale ? e.message : `error interno (${e?.message ?? e})`;
  }
}
