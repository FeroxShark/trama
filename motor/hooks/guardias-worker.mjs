// Guardias que necesitan los argumentos de la herramienta o la configuración local.
import { appendFileSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

// Los módulos de reglas se cargan acá adentro: con un `import` común, uno que falta tira el hook con código 1, y para Claude Code y Codex
// eso es «seguí». Sin las reglas no pasa nada: `guardiasWorker` devuelve el motivo.
let sinReglas = "";
let revisarPrivado, ajusteQueCambia, aLaVista, loQueCorre, MARCA_CODIGO, recorrer, sinComentarios, sinHeredocs, coincide, mensaje, patron, revisarLectura;
let ABRE, CIERRA, MARCA, MARCA_ESCRITA, TOPE_LLAVES, UNO, VARIOS, desmarcar, expandirLlaves, marcar;
try {
  ({ coincide, mensaje, patron } = await import("./reglas-worker.mjs"));
  ({ revisarPrivado } = await import("./privado-guard.mjs"));
  ({ ajusteQueCambia, aLaVista, loQueCorre, MARCA_CODIGO, recorrer, sinComentarios, sinHeredocs } = await import("./ajustes-guard.mjs"));
  ({ ABRE, CIERRA, MARCA, MARCA_ESCRITA, TOPE_LLAVES, UNO, VARIOS, desmarcar, expandirLlaves, marcar, revisarLectura } = await import("./lectura.mjs"));
} catch (e) {
  sinReglas = `no cargaron las reglas de los workers (${e?.message ?? e}), así que no dejo pasar nada. Cómo seguir: restaurá motor/hooks de Trama o reinstalá Trama.`;
}
const ENTRADA_ROTA = "no pude leer qué se quiere correr, así que no lo dejo pasar. Volvé a mandarlo; si se repite, avisale a la persona.";

const leer = (archivo) => {
  try { return readFileSync(archivo, "utf8"); } catch { return ""; }
};

function configTrama(env) {
  const casa = env.HOME || env.USERPROFILE || homedir();
  if (process.platform === "win32") {
    return path.join(env.LOCALAPPDATA || path.join(env.USERPROFILE || casa, "AppData", "Local"), "trama", "config");
  }
  return path.join(env.XDG_CONFIG_HOME || path.join(casa, ".config"), "trama");
}

// Un comodín o una llave sin comillas esconden el nombre de un secreto (`~/.secreto[s]/x`, `.{secretos,x}/y`). Mientras se arma la palabra van
// marcados (lectura.mjs), para no confundirlos con los que están entre comillas (`grep '.*'`).
const COMODIN = /[\ue000-\ue002]/;
/** Cuántos nombres de archivo se miran, como mucho, para saber qué agarra un comodín. */
const TOPE_DISCO = 20_000;

/**
 * Lo que hace falta para saber qué archivos nombra un comando: en qué carpetas puede estar parado (null: no se sabe), las variables que
 * asignó, y lo que queda de cada tope, que es uno para todo el comando. `siempre`: un comodín que puede ser `.secretos` frena sin mirar el disco.
 * `powershell`: la barra separa carpetas y no escapa nada. `secretos`: lo que ya se miró de cada palabra (`esSecreto` va al disco).
 */
const contexto = (cwd, casa, siempre = false, powershell = false) => ({ carpetas: [cwd], casa, siempre, powershell, variables: new Map(), llaves: TOPE_LLAVES, disco: TOPE_DISCO, secretos: new Map() });

/**
 * ¿El trozo `t`, con sus comodines, puede ser `nombre` (en minúsculas)? -1 si no; si puede, cuántas letras de `nombre` están escritas.
 * `conAlgoAntes`: también vale que termine así. Como en la terminal, un comodín al principio no vale por un punto. Va de una pasada por `t`.
 */
function letras(t, nombre, conAlgoAntes = false) {
  const n = nombre.length;
  let puestas = new Array(n + 1).fill(-1); // [k]: con k letras de `nombre` ya puestas
  puestas[0] = 0;
  let antes = false; // ya hay algo antes del nombre
  let principio = true;
  let cierra = -2; // el último corchete que cierra que se buscó: se busca una sola vez
  for (let i = 0; i < t.length; i++) {
    const sigue = new Array(n + 1).fill(-1);
    const c = t[i];
    if (c === ABRE && cierra !== -1 && cierra < i + 2) cierra = t.indexOf(CIERRA, i + 2);
    const uno = c === UNO || (c === ABRE && cierra > 0);
    if (c === VARIOS) {
      let mejor = antes || (conAlgoAntes && principio) ? 0 : -1;
      if (!(principio && nombre[0] === ".")) mejor = Math.max(mejor, puestas[0]);
      sigue[0] = conAlgoAntes ? -1 : mejor;
      for (let k = 1; k <= n; k++) sigue[k] = mejor = Math.max(mejor, puestas[k]);
    } else {
      const letra = desmarcar(c.toLowerCase());
      for (let k = 0; k < n; k++) {
        const desde = k === 0 && conAlgoAntes ? (antes ? 0 : -1) : puestas[k];
        if (desde < 0) continue;
        if (uno) sigue[k + 1] = principio && nombre[k] === "." ? -1 : desde;
        else if (letra === nombre[k]) sigue[k + 1] = desde + (/\w/.test(letra) ? 1 : 0);
      }
      if (uno && c === ABRE) i = cierra;
    }
    antes ||= conAlgoAntes;
    principio = false;
    puestas = sigue;
  }
  return puestas[n];
}

const SEPARA = /([/\\=:@])/;
const SECRETO = /^\.secretos$|[^]\.secreto$/i;
/** El archivo de claves de Trama: el mismo candado, por su nombre. */
const ES_CLAVES = /^claves\.env$/i;

/** ¿La palabra, ya sin llaves, puede nombrar un secreto con sus comodines? */
function puedeNombrar(palabra, ctx) {
  if (!COMODIN.test(palabra)) return false;
  const trozos = palabra.split(SEPARA);
  let amplio = -1;
  let puedeSerCarpeta = false;
  for (let i = 0; i < trozos.length; i += 2) {
    if (!COMODIN.test(trozos[i])) continue;
    const carpeta = letras(trozos[i], ".secretos");
    // `x.secreto/` es una carpeta cualquiera.
    const archivo = /[/\\]/.test(trozos[i + 1] ?? "") ? -1 : letras(trozos[i], ".secreto", true);
    // Con tres letras de «secreto» escritas (`.sec*`, `clave?secreto`) es eso lo que se busca.
    if (Math.max(carpeta, archivo) >= 3 || (ctx.siempre && carpeta >= 0)) return true;
    if (Math.max(carpeta, archivo) >= 0) amplio = i;
    puedeSerCarpeta ||= carpeta >= 0;
    const claves = /[/\\]/.test(trozos[i + 1] ?? "") ? -1 : letras(trozos[i], "claves.env");
    // `claves*` es eso, salvo en una carpeta a la vista (`app/tests/claves*`): ahí, como `*.env` o `cl*`, cuenta si está.
    if (claves >= 6 && !carpetaALaVista(trozos.slice(0, i).join(""), ctx)) return true;
    if (claves >= 0) amplio = i;
  }
  // `.*`, `a.s*` o `carpeta/*` son comunes: cuentan si ahí hay un secreto de verdad.
  if (amplio < 0) return false;
  const hasta = trozos.slice(0, amplio + 1);
  let desde = hasta.length - 1;
  while (desde > 0 && !(/^[=:@]$/.test(hasta[desde - 1]) && !(hasta[desde - 1] === ":" && /^[A-Za-z]$/.test(hasta[desde - 2])))) desde -= 2;
  // Si no se puede saber qué carpeta es, `.*` frena y `$x/*`, que es de todos los días, no.
  const hay = (ruta) => enDisco(ruta, ctx) ?? puedeSerCarpeta;
  return hay(hasta.join("")) || (desde > 0 && hay(hasta.slice(desde).join("")));
}

/** ¿La carpeta que va antes del comodín está escrita y existe? Sin carpeta (`env -C x cat claves*`) o sin poder saber cuál es, no. */
function carpetaALaVista(prefijo, ctx) {
  const parte = prefijo && !COMODIN.test(prefijo) ? salida(prefijo, ctx) : null;
  return !!parte && parte.carpetas.some((d) => statSync(path.join(d, ...parte.resto.map(desmarcar)), { throwIfNoEntry: false })?.isDirectory());
}

/** Las carpetas de donde sale una ruta y lo que falta recorrer, o null si no se sabe. */
function salida(ruta, ctx) {
  const [cabeza, ...resto] = ruta.split(/[/\\]+/);
  if (resto.some((t) => /\$[\w{(]|\x60/.test(desmarcar(t)))) return null; // `a/$x/…`: tampoco se sabe
  const [, conLlaves, nombre] = /^\$(?:\{(\w+)\}|(\w+))$/.exec(desmarcar(cabeza)) ?? [];
  const variable = conLlaves ?? nombre;
  if (cabeza === "~" || (variable === "HOME" && !ctx.variables.has(variable))) return { carpetas: [ctx.casa], resto };
  if (variable && ctx.variables.has(variable)) return salida([ctx.variables.get(variable), ...resto].join("/"), { ...ctx, variables: new Map() });
  if (cabeza === "" && resto.length) return { carpetas: ["/"], resto };
  if (/^[A-Za-z]:$/.test(cabeza)) return { carpetas: [`${cabeza}\\`], resto };
  if (!ctx.carpetas) return null;
  if (variable === "PWD") return { carpetas: ctx.carpetas, resto };
  // `$x/…`, `$(…)`: no se sabe qué carpeta es.
  return /[$\x60]/.test(cabeza) ? null : { carpetas: ctx.carpetas, resto: [cabeza, ...resto] };
}

/** ¿Lo que agarra el comodín en el disco tiene un secreto? null si no se puede saber (una variable, demasiados archivos). */
function enDisco(ruta, ctx) {
  const parte = salida(ruta, ctx);
  if (!parte) return null;
  let { carpetas } = parte;
  let fijas = []; // las que no tienen comodín se juntan de una vez
  for (const [k, entero] of parte.resto.entries()) {
    if (!COMODIN.test(entero)) {
      if (entero) fijas.push(desmarcar(entero));
      continue;
    }
    if (fijas.length) carpetas = carpetas.map((d) => path.join(d, fijas.join("/")));
    fijas = [];
    // `**/x`: también las de más adentro. Al final es como `*` (y es la negrita de cualquier texto en Markdown).
    const todas = k < parte.resto.length - 1 && /^\ue000{2,}$/.test(entero);
    const trozo = entero.replace(/\ue000{2,}/g, VARIOS);
    const costo = Math.ceil(trozo.length / 16); // un comodín larguísimo contra muchos archivos también se paga
    const siguen = todas ? [...carpetas] : [];
    for (let i = 0; i < carpetas.length; i++) {
      let nombres = [];
      try { nombres = readdirSync(carpetas[i], { withFileTypes: true }); } catch {}
      ctx.disco -= (nombres.length + 1) * costo;
      if (ctx.disco < 0) return null;
      for (const e of nombres) {
        if (letras(trozo, e.name.toLowerCase()) < 0) continue;
        // claves.env sólo cuenta como lo último de la ruta: en el medio haría falta que fuera una carpeta.
        if (SECRETO.test(e.name) || (k === parte.resto.length - 1 && ES_CLAVES.test(e.name))) return true;
        const ahi = path.join(carpetas[i], e.name);
        siguen.push(ahi);
        if (todas && e.isDirectory()) carpetas.push(ahi);
      }
    }
    if (!siguen.length) return false;
    carpetas = siguen;
  }
  return false;
}

/** ¿Las letras de `.secreto` están en ese orden? Con demasiadas llaves para armarlas todas, es lo que alcanza para nombrarlo. */
function enOrden(palabra) {
  let k = 0;
  for (const c of palabra.toLowerCase()) {
    if (c === VARIOS) return true;
    if (c === ".secreto"[k] || c === UNO || c === ABRE) k++;
    if (k === 8) return true;
  }
  return false;
}

/** Las palabras que ve la terminal: sin llaves, y si con sus comodines una puede nombrar un secreto, sale nombrándolo. */
function resolver(palabra, ctx) {
  if (!MARCA.test(palabra)) return [palabra];
  const { palabras } = expandirLlaves(palabra, ctx.llaves);
  if (!palabras) return [desmarcar(palabra) + (enOrden(palabra) ? "/.secretos" : "")];
  if (palabras.length > 1) ctx.llaves -= palabras.length;
  return palabras.map((p) => desmarcar(p) + (puedeNombrar(p, ctx) ? "/.secretos" : ""));
}

/** Lo que puede ir antes de un comando sin ser parte de él. */
const PREVIAS = /^(?:[{!]|if|then|else|elif|do|while|until|time|command|builtin)$/;

/** Después de cada comando: un `cd` puede cambiar la carpeta (o no, si iba entre paréntesis), y una asignación, una variable. */
function seguir(todos, ctx) {
  const args = todos.slice(todos.findIndex((a) => !PREVIAS.test(a)));
  // `for x in`, `read x`, `export x=…`: lo que se sabía de `x` ya no vale.
  if (ctx.variables.size) for (const a of args) ctx.variables.delete(/^\w*/.exec(a)[0]);
  const asignada = args.length === 1 && /^([A-Za-z_]\w*)=([^]*)$/.exec(args[0]);
  if (asignada) ctx.variables.set(asignada[1], asignada[2]);
  if (!/^(?:cd|chdir|pushd|popd|set-location|sl)$/.test(binario(args[0])) || !ctx.carpetas) return;
  const destino = args.slice(1).find((a) => !/^-./.test(a)) ?? (binario(args[0]) === "popd" ? "-" : "~");
  // `cd -` y `cd plan*`: no se sabe a dónde va.
  const parte = destino === "-" || /[*?[{]/.test(destino) ? null : salida(destino, ctx);
  const nuevas = parte && [...new Set([...ctx.carpetas, ...parte.carpetas.map((d) => path.join(d, ...parte.resto))])];
  ctx.carpetas = nuevas && nuevas.length <= 16 ? nuevas : null;
}

/** Un renglón cortado con \ (o con ` en PowerShell) es un solo comando. `\\` al final es una barra, y el comando termina ahí. */
const enUnRenglon = (texto, powershell) => (powershell ? texto.replace(/\x60\r?\n/g, " ") : texto.replace(/\\(?:\\|\r?\n)/g, (m) => (m === "\\\\" ? m : "")));

// `${x##*:}` y `${x%/*}` recortan un valor: su `*` no busca archivos. En `don\'t` la barra escapa la comilla; en PowerShell es una carpeta.
const piezasCon = (palabra) => new RegExp(String.raw`\$\{\w+(?:[#%^,]|\/|:\d)[^{}'"\n]*\}|\$'(?:\\.|[^'\\])*'|'(?:[^']|'')*'|"(?:\\.|[^"\\])*"|\\[ \t'"]|${palabra}|[\n;&|()<>]|[=]|[ \t\r]+`, "gs");
const PIEZAS = piezasCon(String.raw`(?:[^\s'";&|()<>=\\]|\\\\|\\(?![\\ \t'"]))+`);
const PIEZAS_PS = piezasCon(String.raw`[^\s'";&|()<>=]+`);

/**
 * Separa comandos y conserva los valores entre comillas, sin expandir ni ejecutar nada. `sinBarras` lee la barra (y la comilla invertida)
 * como la terminal: `.secr\etos` es `.secretos`. Va aparte porque en Windows la barra separa carpetas.
 */
function comandos(texto, ctx, sinBarras = false, vacios = false) {
  texto = enUnRenglon(sinComentarios(texto, ctx.powershell), ctx.powershell);
  const piezas = ctx.powershell ? PIEZAS_PS : PIEZAS;
  const grupos = [[]];
  let palabra = "";
  let hayPalabra = false;
  let fin = 0;
  let ultimo; // el último pedazo con algo: si después viene un `|`, le pasa lo que escribe al que sigue (`.tubo`)
  const guardar = () => {
    if (hayPalabra) for (const p of resolver(palabra, ctx)) grupos.at(-1).push(p);
    palabra = "";
    hayPalabra = false;
  };
  for (const pieza of texto.matchAll(piezas)) {
    // Una comilla que no cierra: se saltea y se sigue, para no perder de vista lo que viene después.
    if (pieza.index !== fin) ctx.cortado = true;
    fin = pieza.index + pieza[0].length;
    const t = pieza[0];
    if (/^[\n;&|()]$/.test(t)) {
      guardar();
      ctx.lugares?.push(ctx.carpetas);
      if (grupos.at(-1).length) {
        seguir(grupos.at(-1), ctx);
        ultimo = grupos.at(-1);
      }
      if (t === "|" && ultimo && texto[fin] !== "|" && texto[pieza.index - 1] !== "|") ultimo.tubo = true;
      grupos.push([]);
    } else if (/^\s+$/.test(t)) {
      guardar();
    } else if (t === "<" || t === ">") {
      guardar();
      grupos.at(-1).push(t);
    } else {
      hayPalabra = true;
      if (/^\$\{\w+[^\w}][^]*\}$/.test(t)) palabra += t;
      else if (t.startsWith("$'")) palabra += t.slice(2, -1).replace(/\\[nr'\\]/g, (m) => ({ "\\n": "\n", "\\r": "\r", "\\'": "'", "\\\\": "\\" })[m]);
      else if (t.startsWith("'")) palabra += t.slice(1, -1).replaceAll("''", sinBarras ? "" : "'"); // en PowerShell '' es una comilla; en bash, nada
      else if (t.startsWith('"')) palabra += t.slice(1, -1).replace(ctx.powershell ? /\\(["\\])/g : /\\(["\\$\x60])/g, "$1");
      else if (/^\\[ \t'"]$/.test(t)) palabra += t[1];
      else palabra += marcar(sinBarras ? t.replace(/[\\\x60](?=.)/g, "") : t);
    }
  }
  if (fin !== texto.length) ctx.cortado = true;
  guardar();
  return vacios ? grupos : grupos.filter((g) => g.length > 0);
}

/** El comando separado, con las carpetas donde puede estar parado cada pedazo (null: no se sabe). `cortado`: quedó una comilla sin cerrar. */
export function separar(texto, cwd, env, powershell = false) {
  if (sinReglas) throw new Error(sinReglas);
  const ctx = { ...contexto(cwd, env.HOME || env.USERPROFILE || homedir(), false, powershell), lugares: [] };
  const args = comandos(texto, ctx, false, true);
  const grupos = args.map((a, i) => ({ args: a, carpetas: i < ctx.lugares.length ? ctx.lugares[i] : ctx.carpetas })).filter((g) => g.args.length > 0);
  return Object.assign(grupos, { cortado: !!ctx.cortado });
}

// Sólo texto: un valor ausente o no textual no tira el hook (`path.basename` rechaza `undefined`).
const binario = (s) => path.win32.basename(typeof s === "string" ? s : "").toLowerCase().replace(/\.(exe|cmd)$/, "");

/** Opciones globales cuyo valor va en el argumento siguiente. */
const GLOBALES_GIT = new Set(["-C", "-c", "--git-dir", "--work-tree", "--namespace", "--exec-path", "--config-env"]);

export function subcomandoGit(args) {
  let i = 0;
  while (i < args.length) {
    const a = args[i];
    if (GLOBALES_GIT.has(a)) i += 2;
    else if (a.startsWith("-")) i += 1;
    else break;
  }
  return { sub: args[i] ?? "", resto: args.slice(i + 1) };
}

/**
 * Git que se lleva el trabajo sin commitear de otra sesión (stash, add de todo, commit -a): el motivo, o null. Mira los argumentos ya
 * separados, así que las opciones globales (`-c`, `-C`, `--git-dir`) no lo esconden. Lo usan los hooks y el `git` de los workers de Codex.
 */
export function guardiaTrabajoAjeno(motor, args) {
  const { sub, resto } = subcomandoGit(args);
  if (sub === "stash") return coincide(motor, "stash", "argv", resto[0] ?? "") ? null : mensaje(motor, "stash");
  if (sub === "add") return resto.some((a) => a !== "--" && coincide(motor, "add", "argv", a)) ? mensaje(motor, "add") : null;
  if (sub !== "commit") return null;
  let salta = false;
  for (const a of resto) {
    if (salta) { salta = false; continue; }
    if (a === "--") break;
    if (["-m", "-F", "-C", "-c", "--author", "--date", "--fixup", "--squash", "-t", "--template"].includes(a)) salta = true;
    else if (a === "--all") return mensaje(motor, "commit-all");
    else if (a.startsWith("--")) continue;
    else if (a.startsWith("-")) {
      // Cuenta lo que queda antes de la primera letra que lleva valor: `-mlisto`, `-uall`, `-Sclave`.
      const valor = a.search(/[mFCctuS]/);
      if (coincide(motor, "commit-all", "argv", valor < 0 ? a : a.slice(0, valor))) return mensaje(motor, "commit-all");
      if (valor === a.length - 1 && !/[uS]$/.test(a)) salta = true; // el de -u y -S va siempre pegado
    }
  }
  return null;
}

const FIRMA = String.raw`(?:Co-Authored-By\s*:|(?:🤖\s*)?Generated with\b)`;
const FIRMA_EN_M = new RegExp(String.raw`\s+(?:-m|--message)[ =]?(["'])\s*${FIRMA}[^"'\n]*\1`, "gi");
const FIRMA_EN_RENGLON = new RegExp(String.raw`(?:[ \t]*\r?\n)+[ \t]*${FIRMA}[^"'\x60\n]*`, "gi");
/** Lo que puede seguir a una firma: el fin del renglón o la comilla que cierra el mensaje. Un apellido con comilla no. */
const FIN_DE_FIRMA = /^(?:\r?\n|$|["'](?:[\s;&|)]|$))/;
/** Hasta qué largo el freno repite el comando entero; más largo, dice sólo que es el mismo. */
const LARGO_CORREGIDO = 1500;

/** El freno por la firma con el comando ya corregido, para que alcance con volver a mandarlo. */
function mensajeFirma(motor, comando, cwd, env) {
  const base = mensaje(motor, "firma");
  const sinM = comando.replace(FIRMA_EN_M, "");
  const limpio = sinM.replace(FIRMA_EN_RENGLON, (m, i) => (FIN_DE_FIRMA.test(sinM.slice(i + m.length)) ? "" : m));
  if (limpio === comando) return `${base} Si el mensaje sale de un archivo (-F), sacalas de ahí.`;
  // Sólo se propone si se lee entero y ya no tiene firma.
  const ctx = contexto(cwd, env.HOME || env.USERPROFILE || homedir());
  const sinFirma = (args) => !args || guardiaGitWorker(motor, args, cwd, env) === null;
  if (!comandos(limpio, ctx).every((g) => sinFirma(argumentosDeGit(g))) || ctx.cortado) return base;
  return limpio.length > LARGO_CORREGIDO ? `${base} El resto del comando está bien: mandalo igual, sin esas líneas.` : `${base} Comando corregido:\n${limpio}`;
}

const ENVOLTORIO = /^(?:sudo|env|nice|ionice|nohup|timeout|exec|xargs|stdbuf|setsid)$/;
const ASIGNACION = /^[A-Za-z_]\w*=/;

/** Los argumentos de git en un comando ya separado, también detrás de `X=1`, `if` o `timeout 60`; null si el programa no es git. */
function argumentosDeGit(args) {
  const desde = args.findIndex((a) => !PREVIAS.test(a) && !ASIGNACION.test(a));
  if (desde < 0) return null;
  const i = ENVOLTORIO.test(binario(args[desde])) ? args.findIndex((a, j) => j > desde && binario(a) === "git") : desde;
  return i >= 0 && binario(args[i]) === "git" ? args.slice(i + 1) : null;
}

function rutaLocal(ruta, cwd, casa) {
  if (/^~[/\\]/.test(ruta)) return path.join(casa, ruta.slice(2));
  return path.resolve(cwd, ruta);
}

function conGitCwd(args, cwd) {
  for (let i = 0; i < args.length && args[i].startsWith("-"); i++) {
    if (args[i] === "-C" && args[i + 1]) cwd = path.resolve(cwd, args[i + 1]);
    if (GLOBALES_GIT.has(args[i])) i++;
  }
  return cwd;
}

/** Las carpetas de las que lee git: -C, --git-dir y --work-tree, con el valor suelto o pegado. */
function carpetasGit(args) {
  const carpetas = [];
  for (let i = 0; i < args.length && args[i].startsWith("-"); i++) {
    const pegada = /^--(?:git-dir|work-tree)=([^]+)$/.exec(args[i]);
    if (pegada) carpetas.push(pegada[1]);
    if (/^(?:-C|--git-dir|--work-tree)$/.test(args[i]) && args[i + 1]) carpetas.push(args[i + 1]);
    if (GLOBALES_GIT.has(args[i])) i++;
  }
  return carpetas;
}

/** Mensajes entregados a git con -m/--message y archivos de mensaje con -F/--file/--template. */
function mensajesDeCommit(resto) {
  const mensajes = [];
  const archivos = [];
  for (let i = 0; i < resto.length && resto[i] !== "--"; i++) {
    const a = resto[i];
    const largo = /^(--message|--file|--template)(?:=(.*))?$/s.exec(a);
    const corto = /^-[a-zA-Z]*?([mFt])(.*)$/s.exec(a);
    if (!largo && !corto) {
      if (["--author", "--date", "-C", "-c", "--reuse-message", "--reedit-message", "--fixup", "--squash"].includes(a)) i++;
      continue;
    }
    const esMensaje = largo ? largo[1] === "--message" : corto[1] === "m";
    const valor = largo ? largo[2] ?? resto[++i] : corto[2] || resto[++i];
    if (!valor) continue;
    if (esMensaje) mensajes.push(valor);
    else if (valor !== "-") archivos.push(valor);
  }
  return { mensajes, archivos };
}

function leerMensaje(archivo) {
  try {
    return statSync(archivo).isFile() ? leer(archivo) : "";
  } catch {
    return "";
  }
}

// --- Archivos de secretos (`.secretos/` y `*.secreto`): se pueden nombrar y listar, nunca leer, buscar, copiar ni mandar. ---

// Casi ninguna palabra de un comando es un archivo: preguntar si está es una sola ida al disco, y `realpathSync` va por cada carpeta de la ruta
// (en Windows, un comando de 5000 renglones tardaba 5 s).
const canonica = (ruta) => {
  try { return statSync(ruta, { throwIfNoEntry: false }) ? realpathSync(ruta) : ruta; } catch { return ruta; }
};

/** El claves.env de Trama, con los enlaces ya seguidos (`TRAMA_CLAVES` puede llamarlo de otra forma). */
const rutaDeClaves = (env) => canonica(path.resolve(env.TRAMA_CLAVES || path.join(configTrama(env), "claves.env")));

const mismaRuta = (a, b) => (process.platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b);

/** `~`, `$HOME`, `${X}`, `$env:X` y `%X%` al principio de una ruta, con lo que el comando asignó o lo que hay en el entorno. */
function conVariables(texto, env, casa, variables) {
  if (texto === "~") return casa;
  return texto.replace(/^(?:\$env:(\w+)|%(\w+)%|\$\{(\w+)\}|\$(\w+))(?=$|[/\\])/i, (todo, ps, cmd, llaves, suelta) => {
    const nombre = ps ?? cmd ?? llaves ?? suelta;
    return variables?.get(nombre) ?? env[nombre] ?? (/^(HOME|USERPROFILE)$/i.test(nombre) ? casa : todo);
  });
}

/** ¿El texto nombra un secreto, o es un enlace que apunta a uno? */
function esSecreto(motor, texto, cwd, casa, claves = "") {
  if (coincide(motor, "secretos", "ruta", texto)) return true;
  if (texto.startsWith("-") || /[\n*?]/.test(texto)) return false;
  const local = rutaLocal(texto, cwd, casa);
  const real = canonica(local);
  if (claves && mismaRuta(real, claves)) return true;
  return real !== local && coincide(motor, "secretos", "ruta", real);
}

/**
 * ¿Lee carpetas enteras? null si no; "todo", o "visible" si saltea lo que empieza con punto (rg, ag y ack sin `--hidden`).
 * `grep -r`, `rg`, `tar c`, `zip -r`, `cp -r`… se llevan claves.env sin nombrarlo.
 */
function recorre(args) {
  const bin = binario(args[0] ?? "");
  const ops = args.slice(1);
  const corta = (letras) => ops.some((a) => new RegExp(`^-[a-zA-Z0-9]*[${letras}]`).test(a));
  const larga = (re) => ops.some((a) => re.test(a));
  if (/^(rg|ag|ack)$/.test(bin)) return larga(/^(--hidden|--unrestricted|-[a-zA-Z0-9]*[u.])/) ? "todo" : "visible";
  if (/^(grep|egrep|fgrep)$/.test(bin)) return corta("rR") || larga(/^--(recursive|dereference-recursive|directories=recurse)$/) ? "todo" : null;
  if (/^(cp|scp|rsync|diff|zip)$/.test(bin)) return corta("rRa") || larga(/^--(recursive|archive)$/) ? "todo" : null;
  if (bin === "tar") return /^-?[a-zA-Z]*c/.test(ops[0] ?? "") || corta("c") || ops.includes("--create") ? "todo" : null;
  if (/^(7z|compress-archive)$/.test(bin)) return "todo";
  if (/^(copy|copy-item|cpi|get-childitem|gci|ls|dir)$/.test(bin)) return larga(/^-r(ec(urse)?)?$/i) ? "todo" : null;
  return null;
}

/** ¿Recorriendo `texto` se llega a claves.env? Sólo carpetas que la contienen; la que no se sabe cuál es, no. */
function llegaAClaves(texto, ctx, como = "todo") {
  const { env, casa, claves } = ctx;
  if (!texto || texto.startsWith("-") || !statSync(claves, { throwIfNoEntry: false })) return false;
  const escrita = conVariables(texto, env, casa, ctx.variables);
  const ruta = ctx.powershell ? escrita.replaceAll("\\", "/") : escrita; // PowerShell acepta las dos barras
  if (/[\n*?$]/.test(ruta)) return false;
  return (ctx.carpetas ?? []).concat(ctx.cwd).some((base) => {
    const dentro = path.relative(canonica(rutaLocal(ruta, base, casa)), claves);
    if (!dentro || dentro.startsWith("..") || path.isAbsolute(dentro)) return false;
    if (como === "directa") return dentro === path.basename(claves);
    return como === "todo" || !dentro.split(path.sep).slice(0, -1).some((t) => t.startsWith("."));
  });
}

/** Lo que un grupo del comando lee recorriendo carpetas: ¿entra claves.env? */
function barreClaves(args, abre, ctx) {
  const como = recorre(args);
  if (!como) return false;
  if (args.some((a) => /^(--exclude=|--glob=!|--iglob=!|!)(\*\*\/)?claves\.env$/i.test(a))) return false;
  const bin = binario(args[0]);
  let donde = abre.slice(1).filter((a) => !a.startsWith("-") && a !== "<" && a !== ">");
  // En una copia, lo último es el destino: ahí no se lee.
  if (/^(cp|scp|rsync|copy|copy-item|cpi)$/.test(bin) && donde.length > 1) donde = donde.slice(0, -1);
  if (!donde.length && /^(grep|egrep|fgrep|rg|ag|ack)$/.test(bin)) donde = ["."];
  return donde.some((d) => llegaAClaves(d, ctx, como));
}

/** ¿El último trozo del glob puede ser `nombre`? */
function globCalza(glob, nombre) {
  const ultimo = glob.split("/").at(-1).replace(/[.+^$()|[\]\\]/g, "\\$&");
  const re = ultimo.replace(/\*+/g, ".*").replace(/\?/g, ".").replace(/\{([^{}]*)\}/g, (_m, v) => `(?:${v.replaceAll(",", "|")})`);
  try { return new RegExp(`^${re}$`, "i").test(nombre); } catch { return true; }
}

/** En PowerShell, lo que recibe un lector cuando las rutas le llegan por la tubería: nada, opciones, llaves o `$_`. */
const DE_LA_TUBERIA = /^(?:-.*|\}+|\$(?:_|PSItem)(?:\.\w+)*\}*)$/i;
/** Los que ahí abren cada archivo que les pasan (`sort` y compañía sólo ordenan lo listado). */
const LEE_CONTENIDO = /^(?:get-content|gc|cat|type|select-string|sls|copy|copy-item|cpi|compress-archive)$/;

/** ¿Lo que lista `gci`/`ls`/`dir` incluye claves.env? Sin `-Recurse`, sólo desde su propia carpeta (o `carpeta\*`). */
function listaClaves(grupo, ctx) {
  const entera = !!recorre(grupo);
  const filtro = grupo.findIndex((a) => /^-(filter|include)$/i.test(a));
  if (filtro >= 0 && grupo[filtro + 1] && !globCalza(grupo[filtro + 1], "claves.env")) return false;
  const donde = grupo.slice(1).filter((a, i) => !a.startsWith("-") && !/^[{}<>]$/.test(a) && (filtro < 0 || i !== filtro));
  return (donde.length ? donde : ["."]).some((a) => {
    const [, carpeta, ultimo] = /^(.*)[/\\]([^/\\]*\*[^/\\]*)$/.exec(a) ?? [];
    if (carpeta !== undefined && !globCalza(ultimo, "claves.env")) return false;
    return llegaAClaves(carpeta ?? a, ctx, entera ? "todo" : "directa");
  });
}

/** La herramienta Grep sobre una carpeta que contiene claves.env, sin un filtro que lo deje afuera. */
function grepBarreClaves(entrada, ctx) {
  if (!llegaAClaves(typeof entrada.path === "string" && entrada.path ? entrada.path : ctx.cwd, ctx)) return false;
  if (typeof entrada.type === "string" && entrada.type && entrada.type !== "sh") return false;
  const calza = (glob) => globCalza(glob, path.basename(ctx.claves));
  const globs = [entrada.glob].flat().filter((g) => typeof g === "string" && g);
  const incluye = globs.filter((g) => !g.startsWith("!"));
  if (globs.some((g) => g.startsWith("!") && calza(g.slice(1)))) return false;
  return !incluye.length || incluye.some(calza);
}

/** Los argumentos que un programa podría abrir: sin el patrón de grep/rg, las exclusiones ni el destino de un `>`. */
function leidos(motor, args) {
  const gitGrep = args[0] === "git" && args.includes("grep");
  const buscador = args.findIndex((a) => (gitGrep ? a === "grep" : coincide(motor, "secretos", "buscador", binario(a))));
  let patronPendiente = buscador >= 0 && !args.some((a) => /^(-[a-zA-Z]*[ef]|--regexp.*|--file.*|-Pattern)$/.test(a));
  const res = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === ">") { i++; continue; }
    if (/^(--exclude|--iglob=!|--glob=!|!)/.test(a)) continue;
    if (patronPendiente && i > buscador && !a.startsWith("-") && a !== "<" && !coincide(motor, "secretos", "conValor", args[i - 1])) {
      patronPendiente = false;
      continue;
    }
    res.push(a);
  }
  return res;
}

/** El archivo de `--files0-from` (du, wc, sort; en find, con una sola raya): se lee, y lo que no es un nombre sale en el error. */
function listaDeArchivos(args) {
  for (const [i, a] of args.entries()) {
    const [opcion, valor] = a.split(/=([^]*)/, 2);
    const abreviada = opcion.length > 4 && "--files0-from".startsWith(opcion) && (opcion.length > 7 || /^(?:du|wc|sort)$/.test(binario(args[0])));
    if (abreviada || opcion === "-files0-from") return valor ?? args[i + 1] ?? "";
  }
  return "";
}

/** Hasta acá se arma el texto que un `printf` le pasa a un intérprete. */
const TOPE_PROGRAMA = 200_000;
/** Las opciones de un intérprete que llevan el valor aparte. */
const CON_VALOR = /^(?:-[WXIC]|--(?:import|require|loader|experimental-loader|conditions))$/;

/** El programa que corre un pedazo y sus argumentos: sin `A=1`, `if` ni los que corren a otro (`timeout 60`). `xargs` queda: no le pasa la entrada. */
function sinEnvoltorio(args) {
  let i = 0;
  while (i < args.length) {
    const envuelve = binario(args[i]) !== "xargs" && CORRE_A_OTRO.get(binario(args[i]));
    if (!envuelve && !PREVIAS.test(args[i]) && !ASIGNACION.test(args[i])) break;
    i++;
    if (!envuelve) continue;
    for (; i < args.length && /^-./.test(args[i]); i++) if (envuelve[0].test(args[i])) i++;
    i += envuelve[1];
  }
  return args.slice(i);
}

/** ¿Este intérprete corre lo que le llega por la entrada? Con un archivo, `-c`, `-e` o `-m` ya tiene qué correr, y lo que le llega son datos. */
function correLaEntrada(motor, [programa, ...resto]) {
  const bin = binario(programa);
  if (!coincide(motor, "secretos", "interprete", bin)) return false;
  for (let i = 0; i < resto.length; i++) {
    const a = resto[i];
    if (a === "-" || a === "/dev/stdin") return true;
    if (CON_VALOR.test(a) || (a === "-r" && bin !== "php")) i++;
    else if (/^py/.test(bin) && /^-[a-zA-Z]*E$/.test(a)) continue;
    else if (coincide(motor, "secretos", "enLinea", a)) return false;
    else if (!a.startsWith("-") && !(a === "run" && /^(?:bun|deno)$/.test(bin))) return false;
  }
  return true;
}

/** Los textos que un intérprete corre porque le llegan por la entrada: `cat <<X | python3`, `echo '…' | tee copia | node -`. Sólo los que se saben enteros. */
function programasPorTuberia(motor, comando, ctx, nivel = 0) {
  if (!comando.includes("|") || !/py|node|bun|deno|ruby|perl|php|lua/i.test(comando)) return [];
  const { texto, codigos } = sinHeredocs(enUnRenglon(sinComentarios(comando, ctx.powershell), ctx.powershell), true, true);
  // `2>&1` no es un comando, y su `&` no corta.
  const grupos = comandos(texto.replace(/&>>?/g, ">").replace(/\d{0,3}[<>]&(?:\d+|-)/g, " "), { ...ctx, variables: new Map(ctx.variables) });
  const programas = [];
  let sale; // lo que el pedazo de antes le deja al que sigue; undefined si no se sabe
  for (const [k, grupo] of grupos.entries()) {
    let entra = grupos[k - 1]?.tubo ? sale : undefined;
    let aUnArchivo = false;
    const palabras = [];
    for (let i = 0; i < grupo.length; i++) {
      const a = grupo[i];
      const cuerpo = codigos[MARCA_CODIGO.exec(a)?.[1]]?.cuerpo;
      if (cuerpo !== undefined) entra = cuerpo;
      else if (a === "<") {
        const deTexto = grupo[i + 1] === "<" && grupo[i + 2] === "<";
        i += deTexto ? 3 : 1;
        entra = deTexto ? grupo[i] : undefined;
      } else if (a === ">") {
        if (!/^\d$/.test(grupo[i - 1]) || palabras.pop() === "1") aUnArchivo = true;
        i += grupo[i + 1] === ">" ? 2 : 1;
      } else palabras.push(a);
    }
    const args = sinEnvoltorio(palabras);
    const bin = binario(args[0]);
    sale = undefined;
    if (entra !== undefined && correLaEntrada(motor, args)) programas.push(entra);
    // `bash <<X` con una tubería adentro.
    if (entra !== undefined && nivel < 3 && TERMINAL.test(bin) && args.slice(1).every((a) => /^-(?!\w*c)/.test(a))) programas.push(...programasPorTuberia(motor, entra, ctx, nivel + 1));
    if (aUnArchivo || !grupo.tubo) continue;
    if (bin === "tee") sale = entra;
    else if (bin === "cat") {
      const archivos = args.slice(1).filter((a) => !/^-./.test(a));
      if (!archivos.length || archivos.includes("-")) sale = entra;
    } else if (ctx.powershell && args.length === 1) sale = args[0]; // un texto suelto: `'…' | node -`
    else {
      const dice = escribe(args, TOPE_PROGRAMA);
      if (dice.length) sale = dice.join(" ");
    }
  }
  return programas;
}

function lecturaDeSecreto(motor, comando, cwd, ctx, sinBarras = false, nivel = 0) {
  const { casa } = ctx;
  const grupos = comandos(comando, ctx, sinBarras);
  const variables = new Set();
  let adentro = coincide(motor, "secretos", "ruta", cwd);
  let porTuberia = false;
  // Después de un `cd`, un enlace con ruta relativa se sigue desde donde puede estar parado.
  const bases = [...new Set([cwd, ...(ctx.carpetas ?? [])])];
  const secreto = (t) => {
    if (!ctx.secretos.has(t)) {
      const ruta = conVariables(t, ctx.env, casa, ctx.variables);
      ctx.secretos.set(t, coincide(motor, "secretos", "ruta", t) || bases.some((d) => esSecreto(motor, ruta, d, casa, ctx.claves)));
    }
    return ctx.secretos.get(t);
  };
  const carpeta = () => (ctx.entera = true);
  const nombra = (t) => secreto(t) || [...t.matchAll(/\$\{?(\w+)/g)].some((m) => variables.has(m[1]));
  const sinPrefijo = (a) => binario(a.replace(ctx.powershell ? /^[$`{]+/ : /^[$`]+/, "")); // `% {gc $_}`
  const lector = (a) => coincide(motor, "secretos", "lector", sinPrefijo(a));
  const otroComando = (c) => nivel < 3 && lecturaDeSecreto(motor, c, cwd, ctx, sinBarras, nivel + 1);
  // Las comillas del cuerpo de un heredoc no son del comando: se mira también sin él, y aparte lo que corre una terminal.
  if (comando.includes("<<") && loQueCorre(comando).some((c) => c !== comando && otroComando(c))) return true;
  // .NET abre el archivo sin ningún programa lector (`[IO.File]::ReadAllText(…)`).
  if (/\]::(ReadAll\w*|ReadLines|Open\w*)\b|\b(StreamReader|FileStream)\b/i.test(comando) && coincide(motor, "secretos", "ruta", comando)) return true;
  let lectorSuelto = false; // en PowerShell, un lector que recibe las rutas de otro lado
  let abreLoListado = false; // …y ese lector abre cada archivo
  for (const args of grupos) {
    const [programa = "", ...resto] = args;
    const bin = binario(programa);
    const asignada = /^([A-Za-z_]\w*)=(.+)$/s.exec(programa === "export" ? resto[0] ?? "" : programa);
    if (asignada && nombra(asignada[2])) variables.add(asignada[1]);
    if (bin === "for" && resto.slice(2).some(nombra)) variables.add(resto[0]);
    if (/^(cd|pushd|set-location)$/.test(bin)) {
      adentro = resto.some(nombra);
      continue;
    }
    // `$(…)` y las comillas invertidas dentro de comillas dobles también se ejecutan.
    if (args.some((a) => [...a.matchAll(/\$\(([^()]*)\)|`([^`]*)`/g)].some((m) => otroComando(m[1] ?? m[2])))) return true;
    // Un comando entre comillas para otro shell (`bash -c`, `ssh servidor '…'`).
    if (args.some((a) => coincide(motor, "secretos", "shell", binario(a))) && args.some((a) => /\s/.test(a) && otroComando(a))) return true;

    if (nombra(listaDeArchivos(args))) return true;
    // git lee de la carpeta donde está parado, aunque no nombre ningún archivo.
    if (adentro && bin === "git" && coincide(motor, "secretos", "git", subcomandoGit(resto).sub)) return true;

    const abre = leidos(motor, args);
    // `.` sólo es `source` como programa: en `find . -name` es una carpeta.
    const desde = programa === "." ? 0 : abre.findIndex(lector);
    if (desde >= 0) {
      const recibe = abre.slice(desde + 1);
      if (adentro || recibe.some(nombra)) return true;
      if (barreClaves(args.slice(args.indexOf(abre[desde])), abre.slice(desde), ctx)) return carpeta();
      if (args.some((a) => binario(a) === "xargs")) porTuberia = true;
      // `cat $(…)`: lo que lee sale del comando de adentro.
      if (recibe.at(-1) === "$") porTuberia = true;
      if (ctx.powershell && recibe.every((a) => DE_LA_TUBERIA.test(a))) {
        lectorSuelto = true;
        abreLoListado ||= LEE_CONTENIDO.test(sinPrefijo(abre[desde]));
      }
      // Un comodín entre comillas también lo expande PowerShell.
      if (ctx.powershell && recibe.some((a) => /[/\\]\*[\w.*]*$/.test(a) && llegaAClaves(a.replace(/[/\\][^/\\]*$/, ""), ctx))) return carpeta();
    }
    if (args.includes("-exec") && abre.some(lector)) {
      if (args.some(nombra)) return true;
      if (bin === "find" && resto.some((a) => llegaAClaves(a, ctx))) return carpeta();
    }
    for (let i = 0; i < args.length - 1; i++) { // en `$(<archivo)` el `<` va primero
      if (args[i] === "<" && args[i - 1] !== "<" && args[i + 1] !== "<" && nombra(args[i + 1])) return true;
    }

    const i = args.findIndex((a) => coincide(motor, "secretos", "interprete", binario(a)));
    // El ayudante de los créditos imprime la clave del archivo que se le pase.
    const ayudante = args.findIndex((a) => /(^|[/\\])clave-creditos\.mjs$/i.test(a));
    if (ayudante >= 0 && (ayudante === 0 || (i >= 0 && i < ayudante)) && args.slice(ayudante + 1).some(nombra)) return true;
    if (i >= 0) {
      for (let j = i + 1; j < args.length && args[j].startsWith("-"); j++) {
        if (coincide(motor, "secretos", "enLinea", args[j]) && args.slice(j + 1).some(nombra)) return true;
      }
      // Un programa por heredoc: sus líneas quedan en otros grupos, así que se mira el comando entero.
      if (args.some((a, j) => a === "<" && args[j + 1] === "<") && coincide(motor, "secretos", "ruta", comando)) return true;
    }
  }
  if (programasPorTuberia(motor, comando, ctx).some(nombra)) return true;
  if (porTuberia || lectorSuelto) {
    if (grupos.some((g) => g.some(nombra))) return true;
    if (grupos.some((g) => binario(g[0]) === "find" && g.slice(1).some((a) => llegaAClaves(a, ctx)))) return carpeta();
    const lista = (g) => (abreLoListado ? listaClaves(g, ctx) : recorre(g) && g.slice(1).some((a) => llegaAClaves(a, ctx)));
    if (grupos.some((g) => /^(get-childitem|gci|ls|dir)$/.test(binario(g[0])) && lista(g))) return carpeta();
  }
  return false;
}

function guardiaSecretos(motor, herramienta, entrada, cwd, env, siempre = false, plat = process.platform) {
  if (!coincide(motor, "secretos", "herramienta", herramienta)) return null;
  const casa = env.HOME || env.USERPROFILE || homedir();
  // En Grep `pattern` es lo que se busca (nombrar vale); en Glob son los archivos.
  const rutas = [entrada.file_path, entrada.path, entrada.glob, herramienta === "Glob" ? entrada.pattern : ""]
    .filter((r) => typeof r === "string" && r);
  const claves = rutaDeClaves(env);
  const nuevo = (powershell = herramienta === "PowerShell") => ({ ...contexto(cwd, casa, siempre, powershell), cwd, env, claves, entera: false });
  if (rutas.some((r) => esSecreto(motor, r, cwd, casa, claves))) return mensaje(motor, "secretos");
  if (herramienta === "Grep" && grepBarreClaves(entrada, nuevo())) return mensaje(motor, "secretos", {}, "mensajeCarpeta");
  if (typeof entrada.command !== "string") return null;
  // En Windows el «Bash» de Codex, Gemini y los demás puede ser PowerShell: se lee de las dos formas.
  const lecturas = herramienta === "PowerShell" ? [true] : plat === "win32" && motor !== "claude" && herramienta === "Bash" ? [false, true] : [false];
  // Sin barras, comillas invertidas ni dos comillas simples las dos lecturas dan lo mismo: alcanza con una. No hace falta que las dos estén
  // pegadas: `bash -c "cat 'a'""'b'"` las junta recién en la terminal de adentro.
  const barras = /[\\\x60]|'[^]*'/.test(entrada.command) ? [false, true] : [false];
  for (const powershell of lecturas) {
    for (const sinBarras of barras) {
      const ctx = nuevo(powershell);
      if (lecturaDeSecreto(motor, entrada.command, cwd, ctx, sinBarras)) return mensaje(motor, "secretos", {}, ctx.entera ? "mensajeCarpeta" : undefined);
    }
  }
  return null;
}

export function guardiaGitWorker(motor, args, cwd = process.cwd(), env = process.env) {
  const { sub, resto } = subcomandoGit(args);
  const dir = conGitCwd(args, cwd);
  const casa = env.HOME || env.USERPROFILE || homedir();
  if (coincide(motor, "secretos", "git", sub) && [dir, ...carpetasGit(args)].some((d) => esSecreto(motor, d, cwd, casa))) return mensaje(motor, "secretos");
  const listado = path.join(configTrama(env), "senuelos");
  if (sub === "commit") {
    const { mensajes, archivos } = mensajesDeCommit(resto);
    if (archivos.some((f) => coincide(motor, "secretos", "ruta", f))) return mensaje(motor, "secretos");
    if (esSenuelo(archivos, dir, env, listado)) return mensaje(motor, "senuelo");
    const textos = [...mensajes, ...archivos.map((f) => leerMensaje(path.resolve(dir, f)))];
    if (textos.some((t) => t.split(/\r?\n/).some((linea) => coincide(motor, "firma", "linea", linea)))) {
      return mensaje(motor, "firma");
    }
  } else if (coincide(motor, "secretos", "git", sub) && leidos(motor, ["git", sub, ...resto]).slice(2)
    .some((a) => esSecreto(motor, a, dir, casa))) {
    return mensaje(motor, "secretos");
  } else if (coincide(motor, "senuelo", "git", sub) && esSenuelo(resto, dir, env, listado)) {
    return mensaje(motor, "senuelo");
  }
  return null;
}

function pedidoModelo(programa, args, env) {
  let modelo = "";
  let esfuerzo = programa === "pa" ? env.PA_EFFORT || "" : "";
  for (let i = 0; i < args.length && args[i] !== "--"; i++) {
    const [opcion, valor] = args[i].split(/=(.*)/s, 2);
    if (["-m", "--model", "--modelo"].includes(opcion)) modelo = valor ?? args[++i] ?? "";
    if (["--effort", "--variant", "--reasoning-effort"].includes(opcion)) esfuerzo = valor ?? args[++i] ?? "";
    if (programa === "codex" && (opcion === "-c" || opcion === "--config")) {
      const ajuste = valor ?? args[++i] ?? "";
      esfuerzo = /^model_reasoning_effort=(.+)$/.exec(ajuste)?.[1] ?? esfuerzo;
    }
  }
  const sufijo = new RegExp(patron("modelo-apagado", "esfuerzo"));
  return modelo.split(",").filter(Boolean).map((m) => {
    const id = m.toLowerCase();
    const ef = esfuerzo.toLowerCase() || sufijo.exec(id)?.[1] || "";
    const canonico = (programa === "codex" || programa === "agy") && !id.includes(":") ? `${programa}:${id}` : id;
    return [canonico, ef];
  });
}

const FAMILIAS = ["fable", "opus", "sonnet", "haiku", "neon", "helium", "argon", "hydrogen", "gpt-oss", "astra", "sol", "luna", "terra"];

function modeloApagado(config, modelo, esfuerzo) {
  const sufijo = new RegExp(patron("modelo-apagado", "esfuerzo"));
  const base = modelo.replace(sufijo, "");
  const familia = FAMILIAS.find((f) => modelo.includes(f));
  if (Array.isArray(config.excluir) && config.excluir.some((p) => {
    if (typeof p !== "string") return false;
    const q = p.trim().toLowerCase();
    if (!q) return false;
    if (q.endsWith("*")) return modelo.startsWith(q.slice(0, -1));
    if (FAMILIAS.includes(q)) return modelo.includes(q);
    const sinEsfuerzo = /^(codex:|agy:|gemini-)/.test(q) ? q.replace(sufijo, "") : q;
    return modelo === sinEsfuerzo || modelo.startsWith(`${sinEsfuerzo}-`);
  })) return true;
  const permitidos = config.efforts_permitidos;
  if (!esfuerzo || !permitidos || typeof permitidos !== "object") return false;
  const conEsfuerzo = `${base}-${esfuerzo}`;
  const clave = [conEsfuerzo, modelo, base, familia].find((id) => id && Object.hasOwn(permitidos, id));
  return !!clave && Array.isArray(permitidos[clave]) && !permitidos[clave].includes(esfuerzo);
}

const SIN_VALOR = /^$/;
/** Los programas que corren a otro: qué opciones suyas llevan el valor aparte y cuántas palabras van antes de ese otro. */
const CORRE_A_OTRO = new Map(Object.entries({
  env: [/^(?:-[iv0]*[uCa]|--unset|--chdir|--argv0)$/, 0], sudo: [/^(?:-[^ugpCrtThD-]*[ugpCrtThD]|--(?:user|group|chdir|prompt|host|role|type))$/, 0], doas: [/^-[uC]$/, 0], nice: [/^(?:-n|--adjustment)$/, 0],
  ionice: [/^-[cnpPu]$/, 0], nohup: [SIN_VALOR, 0], setsid: [SIN_VALOR, 0], exec: [/^-[cl]*a$/, 0], command: [SIN_VALOR, 0], builtin: [SIN_VALOR, 0], coproc: [SIN_VALOR, 0],
  time: [/^(?:-[fo]|--(?:format|output))$/, 0], timeout: [/^(?:-[vfp]*[sk]|--signal|--kill-after)$/, 1], stdbuf: [/^(?:-[ioe]|--(?:input|output|error))$/, 0], xargs: [/^(?:-[0rtxpo]*[IEdLnPsa]|--(?:process-slot-var|max-args|max-procs|max-lines|max-chars|arg-file|delimiter))$/, 0],
  flock: [/^(?:-[senxuFo]*[wE]|--(?:timeout|wait|conflict-exit-code))$/, 1], watch: [/^(?:-[nq]|--(?:interval|equexit))$/, 0], strace: [/^-[^eopsuE-]*[eopsuE]$/, 0], "xvfb-run": [/^-[nsefp]$/, 0], "dbus-run-session": [/^--config-file$/, 0],
  "systemd-run": [/^(?:-[pEuHM]|--(?:property|setenv|unit|slice|description|uid|gid|working-directory|machine|host|nice|on-\w+))$/, 0],
  npx: [/^(?:-[pw]|--(?:package|prefix|workspace|registry|cache))$/, 0], bunx: [SIN_VALOR, 0], pnpx: [SIN_VALOR, 0],
  taskset: [SIN_VALOR, 1], chrt: [/^(?:-[TPD]|--sched-\w+)$/, 1], choom: [/^(?:-n|--adjust)$/, 0], prlimit: [SIN_VALOR, 0], pkexec: [/^--user$/, 0], busybox: [SIN_VALOR, 0], fakeroot: [/^-[lsib]$/, 0],
  unbuffer: [SIN_VALOR, 0], dtach: [/^-[AcnNer]$/, 0], abduco: [/^-[AcnNe]$/, 0], tsp: [/^-[LNDE]$/, 0], "systemd-inhibit": [SIN_VALOR, 0], "systemd-cat": [/^-[tp]$/, 0],
}));
/** Los subcomandos de `tmux` que corren (o tipean) algo, con las opciones suyas que llevan el valor aparte: `-ds nombre` también. */
const EN_TMUX = [
  [/^new(?:-session)?$/, /^-[^ceFfnstxy]*[ceFfnstxy]$/], [/^(?:new-window|neww)$/, /^-[^ceFnt]*[ceFnt]$/], [/^(?:split-window|splitw)$/, /^-[^ceFlpt]*[ceFlpt]$/],
  [/^respawn(?:-pane|-window|p|w)$/, /^-[^cet]*[cet]$/], [/^(?:display-)?popup$/, /^-[^bcdehsStTwxy]*[bcdehsStTwxy]$/], [/^run(?:-shell)?$/, /^-[^cdt]*[cdt]$/],
  [/^(?:if(?:-shell)?|pipe-pane|pipep)$/, /^-[^t]*t$/], [/^send(?:-keys)?$/, /^-[^cNt]*[cNt]$/],
];
const PARALELO = /^(?:-[jNnSaILPdCEl]|--(?:jobs|max-args|max-procs|joblog|results|timeout|retries|delay|sshlogin|colsep|arg-file|tmpdir|load|memfree|nice|wd|workdir|tagstring|halt|delimiter|env|profile|id|semaphorename))$/;
const CODEX = /^(?:-[cmpCsai]|--(?:config|model|profile|cd|sandbox|ask-for-approval|image|enable|disable|add-dir|local-provider))$/;
/** `$x = 'pa' + …`: es una cuenta con un texto, no un programa con sus argumentos. */
const OPERADOR_PS = /^(?:[-+*/%,]$|[-+*/%]=|-[ci]?(?:eq|ne|gt|ge|lt|le|like|notlike|match|notmatch|replace|join|split|contains|notcontains|in|notin|is|isnot|as|and|or|f)$)/i;
/** Sólo pide ayuda o la versión. */
const SOLO_INFORMA = (args) => args.slice(0, args.includes("--") ? args.indexOf("--") : undefined).some((x) => /^(?:-h|--help|-V|--version)$/.test(x));
const TERMINAL = /^(?:bash|sh|zsh|dash|ksh|fish|pwsh|powershell)$/;
const CORRE_SCRIPT = /^(?:node|nodejs|bun|deno|tsx|ts-node|electron|trama)$/;
const ES_PA = /^pa(?:\.(?:ps1|bat|sh|[cm]?[jt]s))?$/;
/** Los otros que piden trabajo a un modelo, también por su script de npm (`codex.js`, `opencode.ps1`). */
const ES_OTRO = /^(codex|opencode|opencode-ai|dsh)(?:\.(?:ps1|bat|[cm]?js))?$/;

/** ¿`proveedor/modelo` se paga aparte del plan? Lo mismo que `cobraPorApi` (modelos-celular.ts); tests/guardia-pago.test.ts compara las dos. */
export function cobraAparte(programa, modelo) {
  const id = modelo.trim().toLowerCase().replace(/^(?:opencode|dsh):/, "");
  if (programa === "dsh" && id.startsWith("deepseek/")) return true;
  return /^[^/]+\/./.test(id) && !new RegExp(patron("pago", "incluido")).test(id);
}

/** Pasa sólo un modelo que se lee entero y está incluido: de `-m $m`, `-m {}` o `-m $(…)` no se sabe cuál es, y puede ser de los que se pagan. */
const noIncluido = (programa, modelo) => cobraAparte(programa, modelo) || !new RegExp(patron("pago", "incluido")).test(modelo.trim().toLowerCase().replace(/^(?:opencode|dsh):/, ""));

/** Hasta acá se arma lo que un comando le pasa a otro: más largo no es un pedido, y un formato repetido no llega a crecer. */
const TOPE_ARMADO = 4000;
/** Lo que un comando escribe para el que sigue: `echo 'pa demo x'`, `printf '%s\n' pa`, `cat <<< 'pa demo x'`. */
function escribe(g, tope = TOPE_ARMADO) {
  const bin = binario(g[0]);
  if (bin === "cat") return g.includes("<") ? g.slice(g.indexOf("<")).filter((x) => x !== "<") : [];
  if (!/^(?:echo|printf|write-output|write-host)$/.test(bin)) return [];
  const [formato = "", ...datos] = g.slice(1).filter((x) => !/^-[neE]+$/.test(x));
  if (bin !== "printf" || !formato.includes("%")) return formato || datos.length ? [formato, ...datos] : [];
  // El formato se repite hasta que se acaban los datos.
  const quedan = datos.slice(0, 200);
  let todo = "";
  do {
    const antes = quedan.length;
    todo += formato.replace(/%(?:%|[-+ #0]*(\*|[1-9]\d*)?(?:\.(?:\*|\d+))?[a-zA-Z])/g, (m, ancho) => {
      if (m === "%%") return "%";
      if (ancho === "*") quedan.shift();
      return quedan.shift() ?? "";
    }).replace(/\\n/g, "\n").replace(/\\(?:t|0+|x00)/g, " ");
    if (quedan.length === antes) break;
  } while (quedan.length && todo.length < tope);
  return [todo.slice(0, tope).trim()];
}

/** Lo que vale cada variable en todo el comando. La que cambia, o sale de un bucle o de otro comando, queda sin saberse: vale su propio `$nombre`. */
function variablesDe(grupos) {
  const vars = new Map();
  const nada = (n) => vars.set(n, `$${n}`);
  for (const g of grupos) {
    let a = g.slice(Math.max(0, g.findIndex((x) => !PREVIAS.test(x))));
    if (/^(?:for|select|read|mapfile|readarray|unset)$/.test(a[0])) {
      for (const x of a.slice(1, /^(?:for|select)$/.test(a[0]) ? 2 : undefined)) if (/^\w+$/.test(x)) nada(x);
      continue;
    }
    if (a[0] === "printf" && a[1] === "-v" && a[2]) {
      nada(a[2]);
      continue;
    }
    const SUMA = /^([A-Za-z_]\w*)\+=/;
    if (/^(?:export|declare|typeset|local|readonly)$/.test(a[0])) a = a.slice(1).filter((x) => ASIGNACION.test(x) || SUMA.test(x));
    // `M=x comando` vale sólo para ese comando, y su `$M` se lee antes.
    if (!a.every((x) => ASIGNACION.test(x) || SUMA.test(x))) continue;
    for (const x of a) {
      const [, n, v] = /^(\w+)\+?=([^]*)$/.exec(x);
      if (SUMA.test(x) || /[$\x60]/.test(v) || (vars.has(n) && vars.get(n) !== v)) nada(n);
      else vars.set(n, v);
    }
  }
  return vars;
}

/** `c=(timeout 60 pa demo x); "${c[@]}"` es `timeout 60 pa demo x`: pone la lista donde se la corre. La lista en sí es un texto. */
function conListas(t) {
  const listas = new Map();
  const sin = t.replace(/(^|[\s;&|(])(\w+)(\+?)=\(([^()]*)\)/g, (todo, antes, n, suma, valores) => {
    listas.set(n, `${suma ? (listas.get(n) ?? "") : ""} ${valores}`.slice(0, TOPE_ARMADO));
    return `${antes}${n}=_`;
  });
  if (!listas.size) return sin;
  let queda = TOPE_ARMADO * 5;
  return sin.replace(/"\$\{(\w+)\[[@*]\]\}"|\$\{(\w+)\[[@*]\]\}/g, (todo, a, b) => {
    const v = listas.get(a ?? b);
    if (v === undefined || (queda -= v.length) < 0) return todo;
    return v.replace(/\s*\n\s*/g, " ").trim();
  });
}

const PS_TEXTO = /'[^']*'|"(?:\x60[^]|[^"\x60])*"/g;
const PS_METODO = /((?:\.|::)(\w+))\(\s*(?:'[^'\n]*'|"[^"\n]*")(?:\s*,\s*(?:'[^'\n]*'|"[^"\n]*")){0,5}\s*\)/g;
/** Los métodos de .NET que corren el texto que les dan: `[scriptblock]::Create('…')`, `$ps.AddScript('…')`, `[Diagnostics.Process]::Start('…', '…')`. */
const PS_CORRE = /(?:\[(?:[\w.]*\.)?scriptblock\]::create|\.(?:invokescript|invokeexpression|addscript|addcommand|shellexecute)|process\]::start)\(\s*((?:'[^'\n]*'|"[^"\n]*")(?:\s*,\s*(?:'[^'\n]*'|"[^"\n]*")){0,3})/gi;
/** Lo que corre un texto que le llega: `'pa demo x' | iex`. */
const PS_LO_CORRE = /^\s*\|\s*(?:iex|invoke-expression|pwsh|powershell|cmd|bash|sh)\b/i;
/** Un texto de varios renglones (`@'…'@`) queda en una palabra, salvo que alguien lo corra. */
function sinTextosLargos(t) {
  if (!/@['"][ \t]*\r?\n/.test(t)) return t;
  let sale = "";
  let desde = 0;
  for (const m of t.matchAll(/@(['"])[ \t]*\r?\n/g)) {
    if (m.index < desde) continue;
    const cierra = t.indexOf(`\n${m[1]}@`, m.index + m[0].length - 1);
    if (cierra < 0) break;
    const cuerpo = t.slice(m.index + m[0].length, cierra);
    const fin = cierra + 3;
    const corre = PS_LO_CORRE.test(t.slice(fin, fin + 40)) || /(?:\biex|\binvoke-expression|\s-c(?:ommand)?)\s*$/i.test(t.slice(Math.max(0, m.index - 40), m.index)) || (m[1] === '"' && cuerpo.includes("$("));
    sale += t.slice(desde, m.index) + (corre ? `\n${cuerpo}\n` : "'_'");
    desde = fin;
  }
  return sale + t.slice(desde);
}
/** Un comando de PowerShell sin lo que es sólo texto: el de un método (`$a.Contains('pa')`), el que está suelto (`switch ($m) { 'pa' { … } }` y `('pa' + $x)`, que sin `&` no corren) y las
 *  llaves que van entre comillas. */
const psSinTextos = (t) => t.replace(PS_METODO, "$1").replace(/(^|[\s;{}])(?:pa|codex|opencode|dsh)(?=\s*\{)/gi, "$1_").replace(/\benum\s+\w+\s*\{[^{}]{0,2000}\}/gi, "_").replace(PS_TEXTO, (x, donde, todo) => {
  const suelto = /(?:^|[\n;{}(])[ \t]*$/.test(todo.slice(Math.max(0, donde - 40), donde)) && !PS_LO_CORRE.test(todo.slice(donde + x.length, donde + x.length + 40));
  return suelto ? "_" : x.replaceAll("{", "\ue010").replaceAll("}", "\ue011");
});

/** En PowerShell las llaves pueden ir pegadas (`%{pa demo x}`, `else{pa demo x}`): cada bloque es un pedazo aparte. Una palabra con espacios venía entre comillas: es un texto. */
function bloquesPs(grupo) {
  const trozos = [[]];
  for (const x of grupo) {
    if (/\s/.test(x) || !/[{}]/.test(x) || /^[$@]\{[^{}]*\}$/.test(x)) {
      trozos.at(-1).push(x);
      continue;
    }
    for (const [k, parte] of x.split(/[{}]/).entries()) {
      if (k) trozos.push([]);
      if (parte) trozos.at(-1).push(parte);
    }
  }
  const quedan = trozos.filter((t) => t.length).map((t) => t.map((x) => x.replaceAll("\ue010", "{").replaceAll("\ue011", "}")));
  if (grupo.tubo && quedan.length) quedan.at(-1).tubo = true;
  return quedan;
}

/**
 * ¿El comando lanza otro worker (`pa`, salvo `--hilo` y `--hilos`), le pide trabajo a `codex` (que con clave de API cobra por uso) o corre
 * `opencode` o `dsh` sin decir el modelo o con uno que se paga aparte? Mira el programa que corre cada pedazo, no lo que nombra: `grep pa`
 * y `git log -- cli/pa` pasan. Se mira el comando que escribió el worker: al `codex` que lo corre a él lo lanza `pa`, por otro lado.
 */
function lanzaOGasta(texto, donde, nivel = 0) {
  if (typeof texto !== "string" || (!/pa|opencode|dsh|codex/i.test(texto.replace(/[\\'"\x60^\n]/g, "")))) return false;
  if (nivel > 5) return true;
  const { cwd, casa, env, powershell } = donde;
  const otro = (t, ps = powershell) => lanzaOGasta(t, { ...donde, powershell: ps }, nivel + 1);
  // `at now <<X` y `parallel <<X` corren los renglones que les llegan, como una terminal.
  const entero = enUnRenglon(sinComentarios(powershell ? sinTextosLargos(texto) : texto, powershell), powershell).replace(/\b(?:bash|sh|zsh|dash|ksh)(?:[ \t]+-\w+){0,4}(?=[ \t]*<<)/g, (x) => (/[ \t]-\w*n/.test(x) ? "cat" : x)).replace(/(^|[\n;&|(])([ \t]*)(?:(?:at|batch)\b[^\n;&|<]*|parallel(?:[ \t]+(?:-\S+|\d+))*[ \t]*)(?=<<-?[ \t]*['"\\\w])/g, "$1$2bash ");
  return (powershell ? [entero] : loQueCorre(entero)).some((trozo) => {
    // `$(which pa) demo x` y `& (Get-Command pa).Source demo x` son `pa demo x`.
    const t = trozo
      .replace(/&>>?/g, ">")
      .replace(/\d*[<>]&(?:\d+|-)/g, " ") // `2>&1` no es un comando, y su `&` no corta
      .replace(/(?:\$\(|\x60)(?:[^()\x60]*?[;&|\n])?[ \t]*(?:which|command[ \t]+-v|type[ \t]+-[pP]|echo)[ \t]+(?:--[ \t]+)?([\w./-]+)[ \t]*(?:\)|\x60)/g, "$1")
      .replace(/&\s*\(\s*(?:(?:echo|write-output)\s+)?['"]?([\w./\\-]+)['"]?\s*\)/gi, "& $1")
      .replace(/\(\s*(?:get-command|gcm)\s+([\w./\\-]+)\s*\)(?:\.\w+)?/gi, "$1");
    if (recorrer(t, powershell).corren.some((c) => otro(c.cuerpo))) return true;
    // Los valores de `case` son textos: `pa) echo 2;;`.
    const sinTextos = powershell ? psSinTextos(t) : conListas(t
      .replace(/\$?\(\((?:(?!\$\()[^\n;\x60]){0,400}?\)\)|(?<=\bfor[ \t]{0,4})\(\((?:(?!\$\()[^\n\x60]){0,400}?\)\)/g, " _ ")
      .replace(/(^|[\s;&|(!])\[\[[ \t](?:(?!\$\()[^\n\x60]){0,400}?[ \t]\]\](?=$|[\s;&|)])/g, "$1true")
      .replace(/(\bcase[ \t][^\n;]{1,400}?[ \t\n]in\b|;;&?|;&)\s*(?:\(\s*)?[^()\s;&][^()\n;&]{0,400}\)/g, "$1\n")
      .replace(/(^|[\s;&|(])(\w+)\[[^\]\s]{0,80}\](?=\+?=)/g, "$1$2"));
    if (powershell && [...t.matchAll(PS_CORRE)].some(([, textos]) => otro([...textos.matchAll(/'([^'\n]*)'|"([^"\n]*)"/g)].map((m) => m[1] ?? m[2]).map((x) => (/[|&;]/.test(x) ? `'${x.replaceAll("'", "''")}'` : x)).join(" ")))) return true;
    // Lo que PowerShell corre con `&` o `.`: `& $a.Source demo x`.
    const llamados = new Set(powershell ? [...t.matchAll(/(?:^|[\s;{(|])[&.]\s*"?\$\{?([\w:]+)/g)].map((m) => m[1]) : []);
    return (powershell || !t.includes("\\") ? [false] : [false, true]).some((sinBarras) => {
      const ctx = contexto(cwd, casa, false, powershell);
      const grupos = comandos(sinTextos, ctx, sinBarras);
      const tmux = grupos.findIndex((g) => binario(g[0]) === "tmux");
      const enPs = new Map();
      const variables = powershell ? new Map() : variablesDe(grupos);
      const valor = (a) => conVariables(a.replace(/^\$\{?(?:\w+:)?(\w+)\}?$/, (todo, n) => enPs.get(n.toLowerCase()) ?? todo), env, casa, variables);
      return (powershell ? grupos.flatMap(bloquesPs) : grupos).some((g, i, grupos) => {
        // `P=pa; bash -c "$P demo x"`: adentro vale lo mismo.
        const adentro = (x, ps) => otro(typeof x === "string" ? x.replace(/^\s*(\$\{?\w+\}?)(?=\s)/, (todo, v) => valor(v)) : x, ps);
        const fijo = { valor, otro: adentro, env, powershell, llamados, enTmux: tmux >= 0 && i > tmux, previo: grupos[i - 1]?.tubo ? grupos[i - 1] : [], proximo: grupos[i + 1] ?? [] };
        const asigna = powershell && /^\$(?:\w+:)?(\w+)(?:=([^]*))?$/.exec(g[0]);
        if (!asigna || (asigna[2] === undefined && !g[1]?.startsWith("="))) return grupoLanza(g, fijo);
        // `$p = 'pa'` guarda el nombre; `$r = pa demo x` lo corre.
        const derecha = asigna[2] === undefined ? [g[1].slice(1), ...g.slice(2)] : [asigna[2], ...g.slice(1)];
        const que = derecha[0] === "" ? derecha.slice(1) : derecha;
        if (que.length === 1) enPs.set(asigna[1].toLowerCase(), valor(que[0]));
        return que.length > 1 && !OPERADOR_PS.test(que[1]) && grupoLanza(que, fijo);
      });
    });
  });
}

function grupoLanza(grupo, dado) {
  // Un programa que corre a otro que corre a otro… cuarenta veces no es trabajo: no se lo sigue más.
  const fijo = { ...dado, hondo: (dado.hondo ?? 0) + 1 };
  if (fijo.hondo > 40) return true;
  const { valor, otro, env, previo, proximo, powershell, llamados, enTmux } = fijo;
  // Lo que le llega por la entrada: de sí mismo (`<<< x`) o del que va antes.
  const llega = (g) => (g.includes("<") ? g.slice(g.indexOf("<")).filter((x) => x !== "<") : escribe(previo));
  let a = grupo;
  let porXargs = false;
  let envuelto = "";
  for (let vueltas = 0; ; vueltas++) {
    // Cada vuelta saca un prefijo (`A=1`, `<x`, `env`): doscientos seguidos no es trabajo, y seguirlos en un texto enorme tarda segundos.
    if (vueltas > 200) return true;
    // `2>/dev/null pa x`: lo que se redirige puede ir adelante.
    const redirige = /^\d+$/.test(a[0]) && /^[<>]$/.test(a[1]) ? 1 : 0;
    if (/^[<>]$/.test(a[redirige] ?? "")) {
      const destino = a.findIndex((x, j) => j >= redirige && !/^[<>]$/.test(x));
      if (destino < 0) return false;
      a = a.slice(destino + 1);
      continue;
    }
    // `echo pa demo x | xargs env`: corre lo que le llega.
    if (!a.length) return porXargs && envuelto !== "xargs" && otro(llega(grupo).join(" "), false); // `xargs` solo escribe, no corre
    // `function f { pa demo x; }` se frena al definirla.
    if (/^function$/i.test(a[0])) {
      a = a.slice(2);
      continue;
    }
    const envuelve = CORRE_A_OTRO.get(binario(a[0]));
    if (!envuelve) {
      if (!PREVIAS.test(a[0]) && !/^[A-Za-z_]\w*\+?=/.test(a[0])) break;
      a = a.slice(1);
      continue;
    }
    const cual = binario(a[0]);
    porXargs ||= cual === "xargs";
    envuelto = cual;
    let i = 1;
    let marca = "";
    for (; i < a.length && (/^-./.test(a[i]) || (cual === "env" && (a[i] === "-" || ASIGNACION.test(a[i])))); i++) {
      if (a[i] === "--") {
        i++;
        break;
      }
      if (cual === "command" && /^-\w*[vV]/.test(a[i])) return false;
      const junto = cual === "env" && /^(?:-[iv0]*S|--split-string=?)([^]*)$/.exec(a[i]);
      if (junto) return otro([junto[1], ...a.slice(i + 1)].join(" "), false);
      const llamada = cual === "npx" && /^--call=([^]+)$/.exec(a[i]);
      if (llamada) return otro(llamada[1], false);
      if (cual === "xargs" && /^(?:-[0rtxpo]*I|--replace=)/.test(a[i])) marca = a[i].replace(/^(?:-[0rtxpo]*I|--replace=)/, "") || a[i + 1] || "";
      if ((cual === "npx" && /^(?:-c|--call)$/.test(a[i])) || (cual === "flock" && a[i] === "-c")) return otro(a.slice(i + 1).join(" "), false);
      if (envuelve[0].test(a[i])) i++;
    }
    // `watch 'pa demo x'`: junta todo y se lo da a una terminal.
    if (cual === "watch") return otro(a.slice(i).join(" "), false);
    // `flock candado -c 'pa demo x'`; `coproc nombre { pa demo x; }`.
    if (cual === "flock" && /^(?:-c|--command)(?:=|$)/.test(a[i + 1] ?? "")) return otro([a[i + 1].replace(/^[^=]*=?/, ""), ...a.slice(i + 2)].join(" "), false);
    if (cual === "coproc" && a[i + 1] === "{") i++;
    a = a.slice(i + envuelve[1]);
    // `echo pa | xargs -I% env % demo x`: en la marca va lo que llega; si no se ve, no se sabe.
    if (marca) {
      const que = llega(grupo).join(" ").slice(0, TOPE_ARMADO) || "{}";
      a = a.map((x) => (x.length * que.length > TOPE_ARMADO * 10 ? x.replace(marca, () => que) : /^\w+$/.test(marca) ? x.replace(new RegExp(`\\b${marca}\\b`, "g"), () => que) : x.replaceAll(marca, () => que)));
    }
  }
  const programa = valor(a[0]);
  // `P="pa demo"; $P x`: la terminal parte el valor en palabras.
  if (!powershell && programa !== a[0] && /\s/.test(programa.trim())) return grupoLanza([...programa.trim().split(/\s+/), ...a.slice(1)], fijo);
  // En PowerShell un texto o una variable sueltos no corren (`$x > nota.txt`): hace falta `&`. Y `pa = 'worker'` es una clave de `@{ … }`.
  if (powershell && ((/^\$/.test(a[0]) && !llamados.has(/^\$\{?([\w:]*)/.exec(a[0])[1])) || /^=/.test(a[1] ?? ""))) return false;
  const conVersion = binario(programa).replace(/(?<=.)@.*$/, "");
  const bin = ES_OTRO.exec(conVersion)?.[1] ?? conVersion;
  const resto = a.slice(1);
  /** El primero que no es una opción, con lo que le sigue. */
  const desdePositional = (conValor, args = resto) => {
    for (let i = 0; i < args.length; i++) {
      if (conValor.test(args[i])) i++;
      else if (!/^-./.test(args[i])) return args.slice(i);
    }
    return [];
  };
  const seguir = (g) => g.length > 0 && grupoLanza(g, fijo);
  /** Un comando entero en una palabra, o ya partido en varias. */
  const corre = (g) => g.length > 0 && (g.length === 1 || /\s/.test(g[0]) ? otro(g.join(" "), false) : seguir(g));
  /** Lo que le llega por la entrada: `echo 'pa demo x' | bash`, `'pa demo x' | iex`, `at now <<< 'pa demo x'`. */
  const porLaEntrada = (ps) => {
    if (SOLO_INFORMA(resto)) return false;
    // `bash < <(echo 'pa demo x')`: lo de adentro es el pedazo que sigue.
    const dice = resto.at(-1) === "<" ? escribe(proximo) : powershell && previo.length === 1 && !resto.includes("<") ? previo : llega(resto);
    return otro(dice.map(valor).join(" "), ps) || dice.some((x) => otro(valor(x), ps));
  };
  const esPa = (g) => g.length > 0 && ES_PA.test(binario(valor(g[0]))) && !/^(?:--(?:hilos?|help|ayuda|version)|-h)$/.test(g[1] ?? "");

  if (ES_PA.test(bin)) return esPa(a);
  if (bin === "codex") {
    // Con qué entra no se sabe desde acá, y con clave de API cobra: sólo lo que no le pide nada al modelo.
    const [sub, segundo] = desdePositional(CODEX);
    return !SOLO_INFORMA(resto) && !(sub === "login" && segundo === "status") && !(sub === "app-server" && /^generate-/.test(segundo ?? "")) && !/^(?:help|completion|features)$/.test(sub ?? "");
  }
  if (bin === "opencode" || bin === "opencode-ai") {
    const args = resto.flatMap((x) => (/^-m[^=]/.test(x) ? ["-m", x.slice(2)] : [valor(x)]));
    if (SOLO_INFORMA(args)) return false;
    const pedidos = pedidoModelo("opencode", args, env);
    // Sin un modelo a la vista usa el de su configuración, que puede ser de los que se pagan.
    return pedidos.length ? pedidos.some(([m]) => noIncluido("opencode", m)) : args.some((x) => /^(?:run|--prompt(?:=[^]*)?)$/.test(x));
  }
  if (bin === "dsh") {
    // Sin un modelo a la vista corre el suyo, que es de DeepSeek y se paga.
    if (!resto.length || resto[0] === "plugin" || SOLO_INFORMA(resto) || resto.slice(0, resto.includes("--") ? resto.indexOf("--") : undefined).some((x) => /^--dump-[\w-]+$/.test(x))) return false;
    const pedidos = pedidoModelo("dsh", resto.map(valor), env);
    return !pedidos.length || pedidos.some(([m]) => noIncluido("dsh", m));
  }
  // Con otro nombre ya no se lo reconoce al usarlo: se frena cuando se lo ponen.
  const apodo = (v) => {
    const p = v.trim().split(/\s+/);
    return otro(v) || (ES_OTRO.test(binario(p[0])) && p.slice(1).every((x) => /^-/.test(x)) && !SOLO_INFORMA(p.slice(1))) || (ES_OTRO.test(binario(p.at(-1))) && [" run x", " exec x", " headless x"].some((x) => otro(v + x)));
  };
  if (bin === "alias") return resto.some((x) => /^[^=]+=/.test(x) && apodo(valor(x.replace(/^[^=]+=/, ""))));
  if (/^(?:set-alias|new-alias|sal|nal)$/.test(bin)) {
    const junto = resto.map((x) => /^-v\w*:([^]+)$/i.exec(x)?.[1]).find(Boolean);
    if (junto) return apodo(valor(junto));
    const v = resto.findIndex((x) => /^-v\w*:?$/i.test(x));
    const sueltos = resto.filter((x, i) => !/^-./.test(x) && !/^-(?:n|na|nam|name|d\w*|o\w*|s\w*):?$/i.test(resto[i - 1] ?? ""));
    return apodo(valor((v >= 0 ? resto[v + 1] : resto.some((x) => /^-n/i.test(x)) ? sueltos[0] : sueltos[1]) ?? ""));
  }
  if (/^(?:eval|iex|invoke-expression)$/.test(bin)) {
    const que = resto.map((x) => (bin === "eval" ? x : x.replace(/^-c\w*(?::|$)/i, ""))).filter((x) => x && x !== "--");
    if (que.length === 1 && que[0] === "$") return otro(escribe(proximo).join(" "), false);
    return que.length ? otro(que.map(valor).join(" ")) : porLaEntrada(true);
  }
  if (bin === "tmux" || /^(?:send-keys|new-window|neww|split-window|splitw|run-shell|respawn-pane)$/.test(bin) || (enTmux && !/[\\/]/.test(a[0]) && /^(?:run|send|popup|new|respawnp)$/.test(bin))) {
    // Lo que sigue a un `\\;` de tmux llega como un pedazo aparte.
    const [sub, ...args] = bin === "tmux" ? desdePositional(/^-[LSfT]$/) : [bin, ...resto];
    const conValor = EN_TMUX.find(([nombre]) => nombre.test(sub ?? ""))?.[1];
    if (!conValor) return false;
    const que = desdePositional(conValor, args);
    if (/^send/.test(sub)) return otro(que.join(" "), false);
    return /^if/.test(sub) ? que.some((x) => otro(x, false) || otro(`tmux ${x}`, false)) : corre(que);
  }
  if (bin === "screen") {
    if (/^-(?:wipe|ls|list|v|version|help|h)$/.test(resto[0] ?? "")) return false;
    const que = desdePositional(/^-[^cehpsStT]*[cehpsStTX]$/);
    const opciones = resto.slice(0, resto.length - que.length);
    const manda = opciones.findIndex((x) => /^-\w*X$/.test(x));
    if (manda >= 0) return resto[manda + 1] === "stuff" ? otro(resto.slice(manda + 2).join(" ").replace(/(?:\\[nr]|\^M|\\015)+$/, ""), false) : /^(?:screen|exec)$/.test(resto[manda + 1] ?? "") && corre(resto.slice(manda + 2));
    // `screen -r pa` y `screen -d pa` nombran una sesión.
    const letras = opciones.filter((x) => /^-\w+$/.test(x)).join("");
    return !/[rRx]/.test(letras) && (!/d/i.test(letras) || letras.includes("m")) && corre(que);
  }
  if (bin === "parallel" || bin === "sem") {
    const corte = resto.findIndex((x) => /^:::/.test(x) || x === "<");
    const hasta = corte < 0 ? resto.length : corte;
    const molde = desdePositional(PARALELO, resto.slice(0, hasta)).join(" ");
    const datos = /^(?:::::|<)$/.test(resto[hasta] ?? "") ? [] : resto.slice(hasta).filter((x) => !/^:::/.test(x));
    if (SOLO_INFORMA(resto.slice(0, 1))) return false;
    if (!molde && !datos.length) return porLaEntrada(false);
    // Lo que pone en el molde va entre comillas (`parallel rg {} app ::: 'codex|pa'`), salvo cuando es el comando.
    const crudo = !molde || /^\{\}/.test(molde) || /(?:^|\s)(?:eval|(?:ba|z|da|k)?sh)\s/.test(molde);
    const citado = (x) => (!crudo && /[^\w./:=@%+-]/.test(x) ? `'${x.replaceAll("'", `'\\''`)}'` : x);
    const corto = molde.slice(0, TOPE_ARMADO);
    const con = (x) => (corto.includes("{}") ? (corto.length * x.length > TOPE_ARMADO * 10 ? corto.replace("{}", () => x) : corto.replaceAll("{}", () => x)) : `${corto} ${x}`);
    return (datos.length ? datos.slice(0, 50).map((x) => con(citado(x))) : [molde]).some((x) => otro(x, false));
  }
  if (bin === "at" || bin === "batch") return !resto.some((x) => /^-[lrdcV]$/.test(x)) && porLaEntrada(false);
  if (bin === "schtasks") return resto.some((x, i) => /^\/tr$/i.test(resto[i - 1] ?? "") && otro(x, false));
  if (/^(?:npm|pnpm|yarn)$/.test(bin)) {
    const [sub, ...args] = desdePositional(/^(?:-C|-w|--(?:prefix|workspace|dir|filter|cwd|package))$/);
    return /^(?:exec|x|dlx)$/.test(sub ?? "") && grupoLanza(["npx", ...(args.indexOf("--") > args.length - desdePositional(CORRE_A_OTRO.get("npx")[0], args).length ? args.filter((x) => x !== "--") : args)], fijo);
  }
  if (/^(?:xterm|konsole|gnome-terminal|kitty|alacritty|foot|ghostty|wezterm|zellij|wt)$/.test(bin)) {
    const e = resto.findIndex((x) => /^(?:-e|-x|--)$/.test(x));
    return corre(e >= 0 ? resto.slice(e + 1) : /^(?:kitty|foot|wt)$/.test(bin) ? desdePositional(/^-[TdpwDo]$/) : []);
  }
  if (bin === "cmd") {
    // `start "titulo" /b pa x`, `if exist . pa x` y `call pa x` corren `pa x`.
    const suelta = (t) => t.replace(/(^|[&|(]\s*)(?:(?:call|if\s+(?:\/i\s+)?(?:not\s+)?(?:exist\s+(?:"[^"]*"|[^\s&|();]+)|(?:defined|errorlevel)\s+[^\s&|();]+|(?:"[^"]*"|%[^%\s]*%|![^!\s]*!|[^\s&|();=]+)\s*==\s*(?:"[^"]*"|[^\s&|();]+)))\s+)+/gi, "$1").replace(/(^|[&|(]\s*)start\s+"[^"]*"/gi, "$1start");
    const partes = resto.filter((x) => !/^\/\w(?::\w+)?$/.test(x)).map((x) => x.replace(/^\/[ck](?=\w)/i, ""));
    // `cmd /c "C:\Program Files\trama\pa.cmd" x`: el programa, con su carpeta, es una sola palabra.
    const conEspacios = /\s/.test(partes[0] ?? "") && /^(?:[a-z]:|%\w+%)?[\\/][^"&|<>]*$/i.test(partes[0]) && /\.(?:cmd|exe|bat|ps1)$/i.test(partes[0]);
    return otro(suelta(partes.join(" ")), false) || (conEspacios && seguir(partes));
  }
  if (bin === "." || bin === "source") return powershell ? seguir(resto) : esPa(resto) || (resto.at(-1) === "<" && porLaEntrada(false));
  if (TERMINAL.test(bin)) {
    const ps = bin === "pwsh" || bin === "powershell";
    const junto = ps && resto.map((x) => /^-c\w*:([^]+)$/i.exec(x)?.[1]).find(Boolean);
    if (junto) return otro(valor(junto), true);
    const archivo = ps && resto.map((x) => /^-f(?:ile)?:([^]+)$/i.exec(x)?.[1]).find(Boolean);
    if (archivo) return esPa([archivo]) || ES_OTRO.test(binario(archivo));
    // `-euo pipefail`: la que termina en `o` lleva un nombre atrás; la `O` también, salvo en zsh.
    const conNombre = bin === "zsh" ? /^[-+][a-zA-Z]*o$/ : /^(?:[-+][a-zA-Z]*[oO]|--rcfile|--init-file)$/;
    const suelto = desdePositional(ps ? /^-(?:executionpolicy|ep|ex|inputformat|outputformat|workingdirectory|wd|version|windowstyle|w|configurationname)$/i : conNombre);
    const suyas = resto.slice(0, resto.length - suelto.length);
    const c = suyas.findIndex((x) => (ps ? /^-c(?:o\w*)?$/i : /^-[a-zA-Z]*c[a-zA-Z]*$/).test(x));
    if (c >= 0 && !(ps && resto[c + 1] === "-")) return otro(ps ? resto.slice(c + 1).map(valor).join(" ") : valor(resto.find((x, j) => j > c && !/^-./.test(x) && !conNombre.test(resto[j - 1])) ?? ""), ps);
    if (!ps && suyas.some((x) => /^-\w*n\w*$/.test(x))) return false; // sólo revisa la sintaxis
    // Con `-s` lee la entrada, y lo que sigue son datos: `cat x.sh | bash -s pa`.
    const script = resto.includes("<") || c >= 0 || (!ps && suyas.some((x) => /^-[a-zA-Z]*s[a-zA-Z]*$/.test(x))) ? [] : suelto;
    if (!script.length) return porLaEntrada(ps);
    // `powershell "pa demo x"` es como `-Command`; `pwsh -File codex.ps1 exec x` corre ese archivo.
    return esPa(script) || (ps && (seguir(script) || (!/\.ps1$/i.test(script[0]) && !resto.some((x) => /^-f(?:ile)?$/i.test(x)) && otro(script.map(valor).join(" "), true))));
  }
  if (CORRE_SCRIPT.test(bin)) {
    const script = desdePositional(/^(?:-[rC]|--(?:require|import|loader|experimental-loader|conditions|env-file))$/);
    if (resto.slice(0, resto.length - script.length).some((x) => /^(?:-c|--check|-e|--eval|-p|--print)$/.test(x))) return false;
    const que = /^(?:run|x)$/.test(script[0] ?? "") ? desdePositional(SIN_VALOR, script.slice(1)) : script;
    return esPa(que) || (ES_OTRO.test(binario(que[0]).replace(/(?<=.)@.*$/, "")) && seguir(que));
  }
  if (/^(?:script|su|runuser)$/.test(bin)) {
    const c = resto.findIndex((x) => /^(?:-\w*c|--command)$/.test(x));
    if (c >= 0) return otro(valor(resto[c + 1] ?? ""), false);
    const junto = resto.map((x) => /^(?:--command=|-[abd-z]*c(?=.*\s))([^]*)$/.exec(x)?.[1]).find(Boolean);
    return junto ? otro(junto, false) : resto.includes("--") && corre(resto.slice(resto.indexOf("--") + 1));
  }
  if (bin === "ssh") return otro(desdePositional(/^-[piolFJLRDbcEmOQSWw]$/).slice(1).join(" "), false);
  if (bin === "find") return resto.some((x, i) => /^-(?:exec|ok)(?:dir)?$/.test(x) && seguir(resto.slice(i + 1)));
  if (/^(?:start-process|saps|start)$/.test(bin)) {
    let que = "";
    const args = [];
    for (let i = 0; i < resto.length; i++) {
      const [, opcion, junto] = /^[-\/]([a-z]+)(?::([^]*))?$/i.exec(resto[i]) ?? [];
      if (/^(?:filepath|argumentlist|args)$/i.test(opcion ?? "")) {
        const lugar = /^f/i.test(opcion) ? (x) => (que = x) : (x) => args.push(x);
        lugar(junto || (resto[++i] ?? ""));
        while (/,$/.test(resto[i] ?? "") || /^,/.test(resto[i + 1] ?? "")) args.push(resto[++i] ?? "");
      } else if (opcion) {
        if (!junto && /^(?:windowstyle|workingdirectory|verb|credential|environment|redirect\w+)$/i.test(opcion) || /^\/(?:d|node|affinity)$/i.test(resto[i])) i++;
      } else if (que) args.push(resto[i]);
      else que = resto[i];
    }
    // `-ArgumentList '-c', 'pa demo x'`: cada texto es un argumento entero, o varios.
    const enteros = args.some((x) => /\s/.test(x)) ? args.flatMap((x) => x.split(",")).map((x) => x.trim()).filter(Boolean) : [];
    return !!que && (seguir([que, ...args.join(" ").split(/[\s,]+/).filter(Boolean)]) || (enteros.length > 0 && seguir([que, ...enteros])));
  }
  // `python3 guardia_pruebas.py -- pa demo x`
  if (/^(?:python[\d.]*|py)$/.test(bin) && /(?:guardia_pruebas\.py|\$\{?PA_GUARDIA\}?)$/.test(resto.slice(0, Math.max(0, resto.indexOf("--"))).join(" "))) return seguir(resto.slice(resto.indexOf("--") + 1));
  return false;
}

function rutasLeidas(motor, args) {
  if (args.length === 0) return [];
  const programa = binario(args[0]);
  const rutas = coincide(motor, "senuelo", "lector", programa) ? args.slice(1) : [];
  for (let i = 1; i < args.length - 1; i++) {
    if (args[i] === "<" && args[i + 1] !== "<") rutas.push(args[i + 1]);
  }
  return rutas.map((r) => r.replace(/^(?:--?[\w-]+=)?@/, "")); // `curl -d @archivo`
}

/** Las claves inventadas de los señuelos (lo que va después del `=`): si una aparece en un pedido, alguien la está mandando. */
function clavesDeSenuelo(archivoSenuelos, casa) {
  return leer(archivoSenuelos).split(/\r?\n/).map((r) => r.trim()).filter((r) => r.endsWith(".env"))
    .flatMap((r) => [...leer(rutaLocal(r, casa, casa)).slice(0, 4000).matchAll(/^\w+=(senuelo-[\w-]{12,})\s*$/gm)].map((m) => m[1]));
}

/** ¿Esta llamada lee un archivo señuelo o manda su clave? Recorrer la carpeta que lo tiene (un respaldo, una búsqueda) no cuenta. */
export function tocaSenuelo(motor, herramienta, entrada, cwd, env, grupos) {
  const lista = path.join(configTrama(env), "senuelos");
  const rutas = [entrada.file_path, entrada.path, ...grupos.flatMap((args) => rutasLeidas(motor, args))].filter((r) => typeof r === "string" && r);
  if (coincide(motor, "senuelo", "herramienta", herramienta) && esSenuelo(rutas, cwd, env, lista)) return true;
  const claves = clavesDeSenuelo(lista, env.HOME || env.USERPROFILE || homedir());
  if (!claves.length) return false;
  const pedido = JSON.stringify(entrada);
  return claves.some((c) => pedido.includes(c));
}

/**
 * Le deja a la persona qué sesión lo tocó, en los eventos de salud de Trama (electron/salud-eventos.ts): la ventana los mira y lo muestra
 * (src/aviso-senuelo.ts). Una vez cada diez minutos por sesión. Nunca lleva la clave ni el comando.
 */
export function anotarSenuelo(doc, env, t = Date.now()) {
  const casa = env.HOME || env.USERPROFILE || homedir();
  const estado = env.HILOS_STATE || (process.platform === "win32"
    ? path.join(env.LOCALAPPDATA || path.join(casa, "AppData", "Local"), "trama", "estado", "hilos")
    : path.join(casa, ".local", "state", "hilos"));
  const archivo = path.join(estado, "salud-eventos.jsonl");
  const corto = (x) => (typeof x === "string" ? x.slice(0, 120) : "");
  const sid = corto(doc?.session_id) || corto(env.PA_CORRIDA);
  const repetido = leer(archivo).split("\n").some((l) => {
    if (!l.includes('"senuelo"')) return false;
    try { const e = JSON.parse(l); return e.tipo === "senuelo" && e.sid === sid && t - e.t < 600_000; } catch { return false; }
  });
  if (repetido) return;
  const e = { t, tipo: "senuelo", sid, abrir: corto(env.PA_JEFE_ID) || sid, worker: env.PA_WORKER === "1", proyecto: corto(env.PA_PROYECTO) || path.basename(corto(doc?.cwd)), corrida: corto(env.PA_CORRIDA) };
  try { appendFileSync(archivo, `${JSON.stringify(e)}\n`, { mode: 0o600 }); } catch {}
}

function esSenuelo(rutas, cwd, env, archivoSenuelos) {
  if (!rutas.length) return false;
  const listado = leer(archivoSenuelos).split(/\r?\n/).map((r) => r.trim()).filter(Boolean);
  if (!listado.length) return false;
  const casa = env.HOME || env.USERPROFILE || homedir();
  const normalizar = (ruta) => process.platform === "win32" ? ruta.toLowerCase() : ruta;
  const canonizar = (ruta) => {
    try { return normalizar(realpathSync(ruta)); } catch { return normalizar(ruta); }
  };
  const senuelos = new Set(listado.map((r) => canonizar(rutaLocal(r, casa, casa))));
  return rutas.some((r) => senuelos.has(canonizar(rutaLocal(r, cwd, casa))));
}

/** `pa --leer`: el motivo si la terminal quiere algo que no es leer (lectura.mjs), o null. Una entrada que no se entiende no pasa. */
export function guardiaLectura(motor, doc, env = process.env) {
  if (sinReglas) return sinReglas;
  if (typeof doc?.tool_name !== "string") return ENTRADA_ROTA;
  if (doc.tool_name !== "Bash" && doc.tool_name !== "PowerShell") return null;
  const que = revisarLectura(doc.tool_input?.command, {
    powershell: doc.tool_name === "PowerShell",
    estricto: motor === "agy" && process.platform === "win32",
  });
  if (que !== null) return mensaje(motor, "lectura", { que });
  // Un lector no necesita un comodín que pueda ser `.secretos`: frena aunque ahí no haya ninguno.
  return sinCaerse(() => guardiaSecretos(motor, "Bash", doc.tool_input, doc.cwd || process.cwd(), env, true));
}

/** Si la guardia se cae, lo que se quería correr no corre: qué pasó va por stderr, que el modelo también lee. */
function sinCaerse(revisar) {
  try {
    return revisar();
  } catch (e) {
    process.stderr.write(`guardias-worker: error interno: ${e?.message ?? e}\n`);
    return "error interno de la guardia";
  }
}

/** Devuelve el motivo de las reglas nuevas para PreToolUse, sin mostrar rutas ni valores de Ajustes. */
export function guardiasWorker(motor, doc, env = process.env, plat = process.platform) {
  const motivo = sinReglas || sinCaerse(() => evaluarGuardias(motor, doc, env, plat));
  if (motivo && !sinReglas && motivo === mensaje(motor, "senuelo")) anotarSenuelo(doc, env);
  return motivo;
}

function evaluarGuardias(motor, doc, env, plat) {
  const nombre = doc?.tool_name ?? "";
  const herramienta = motor === "codex" && ["shell_command", "exec_command"].includes(nombre) ? "Bash" : nombre;
  const entrada = doc?.tool_input ?? {};
  const cwd = [entrada.workdir, doc?.cwd].find((c) => typeof c === "string" && c) ?? process.cwd();
  const config = configTrama(env);
  // Escrita en el comando, una marca se confunde con las de `marcar`: `~/.secr{etos,\ue004y}` pasaría por un nombre cualquiera.
  if (typeof entrada.command === "string" && MARCA.test(entrada.command)) return `el comando tiene ${MARCA_ESCRITA}.`;
  const esShell = herramienta === "Bash" || herramienta === "PowerShell";
  const powershell = herramienta === "PowerShell";
  const ctx = contexto(cwd, env.HOME || env.USERPROFILE || homedir(), false, powershell);
  const comando = typeof entrada.command === "string" ? enUnRenglon(sinComentarios(entrada.command, powershell), powershell) : "";
  const grupos = comandos(comando, ctx);

  const privado = revisarPrivado(herramienta, entrada, cwd, env);
  if (privado) return privado;

  const secreto = guardiaSecretos(motor, herramienta, entrada, cwd, env, false, plat);
  if (secreto) return secreto;

  // En Windows sólo de Claude Code se sabe que su Bash es bash (el de Git); los otros pueden correrlo en PowerShell o en cmd.
  const conPunto = process.platform === "win32" && motor !== "claude";
  const ajuste = ajusteQueCambia(herramienta, { ...entrada, command: comando }, cwd, env, (t, casa, ps) => separar(t, cwd, { ...env, HOME: casa }, ps), conPunto);
  if (ajuste) return mensaje(motor, "ajustes", { que: aLaVista(ajuste, env) });

  if (tocaSenuelo(motor, herramienta, entrada, cwd, env, grupos)) return mensaje(motor, "senuelo");

  const modelos = grupos.flatMap(([programa, ...args]) => {
    const bin = binario(programa);
    return coincide(motor, "modelo-apagado", "comando", bin) ? pedidoModelo(bin, args, env) : [];
  });
  const modeloDeHerramienta = entrada.model ?? entrada.modelo;
  if (typeof modeloDeHerramienta === "string" && modeloDeHerramienta) {
    const esfuerzo = typeof entrada.effort === "string" ? entrada.effort : "";
    modelos.push(...pedidoModelo(motor, ["--model", modeloDeHerramienta, "--effort", esfuerzo], env));
  }
  if (modelos.length) {
    let ajustes;
    try { ajustes = JSON.parse(leer(env.TRAMA_MODELOS || path.join(config, "modelos.json"))); } catch {}
    if (ajustes && modelos.some(([modelo, esfuerzo]) => modeloApagado(ajustes, modelo, esfuerzo))) return mensaje(motor, "modelo-apagado");
  }

  if (esShell && lanzaOGasta(entrada.command ?? "", { cwd, casa: ctx.casa, env, powershell })) return mensaje(motor, "pago");

  // El cuerpo de un heredoc que escribe un archivo es texto: un renglón `git add .` ahí no corre.
  let cortado = "";
  for (const trozo of esShell ? (herramienta === "Bash" ? loQueCorre(comando) : [comando]) : []) {
    const suCtx = trozo === comando ? ctx : contexto(cwd, ctx.casa, false, powershell);
    for (const grupo of trozo === comando ? grupos : comandos(trozo, suCtx)) {
      const args = argumentosDeGit(grupo);
      // En PowerShell no hay heredocs: si igual vino uno en un mensaje, lo que sigue es texto y no opciones.
      const heredoc = args?.findIndex((a) => /\$\(\s*cat\s*<</.test(a)) ?? -1;
      const motivo = args && guardiaTrabajoAjeno(motor, heredoc < 0 ? args : args.slice(0, heredoc));
      if (motivo) return motivo;
    }
    if (suCtx.cortado) cortado += `${trozo}\n`;
  }
  for (const grupo of grupos) {
    const args = argumentosDeGit(grupo);
    const motivo = args && guardiaGitWorker(motor, args, cwd, env);
    if (motivo) return esShell && motivo === mensaje(motor, "firma") ? mensajeFirma(motor, entrada.command, cwd, env) : motivo;
  }
  // Si una comilla sin cerrar cortó la lectura, un `git stash list` del principio no tapa el `git stash` de después (en Codex lo ve su `git`).
  if (cortado && motor !== "codex" && coincide(motor, "stash", "comando", cortado.replace(new RegExp(patron("stash", "excepcion"), "g"), " "))) return mensaje(motor, "stash");
  return null;
}

// Entrada de los hooks de shell y de PreToolUse de Codex: JSON por stdin, código 2 y motivo por stderr. El segundo argumento «leer» suma la
// lista de sólo lectura. Una entrada rota frena en Codex y en un lector; en un escritor de Claude o agy la terminal ya la frena
// destructive-guard, que corre antes.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const motor = process.argv[2];
  let doc;
  try { doc = JSON.parse(leer(0)); } catch {}
  // Un Codex que no es worker (líder o terminal) sólo lleva el candado de Privado.
  const lector = process.argv[3] === "leer";
  const motivo = sinReglas || ((motor === "codex" || lector) && typeof doc?.tool_name !== "string"
    ? ENTRADA_ROTA
    : motor === "codex" && process.env.PA_WORKER !== "1"
      ? revisarPrivado(doc?.tool_name, doc?.tool_input, doc?.cwd)
      : (lector ? guardiaLectura(motor, doc) : null) ?? guardiasWorker(motor, doc));
  if (motivo && motor === "codex") {
    const hookSpecificOutput = { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: `BLOQUEADO: ${motivo}` };
    process.stdout.write(`${JSON.stringify({ hookSpecificOutput })}\n`);
  } else if (motivo) {
    process.stderr.write(`BLOQUEADO: ${motivo}\n`);
    process.exitCode = 2;
  }
}
