#!/usr/bin/env node
// PreToolUse hook: bloquea comandos Bash catastróficos aunque la sesión corra con --dangerously-skip-permissions.
// Port a Node (sin python, sin bash, sin jq) de destructive-guard.sh: mismo JSON por stdin, mismo stderr (con el patrón
// que disparó), mismo código de salida. Exit 2 = bloquear + devolverle el motivo al modelo.
//
// Los porqués de cada bloque (backups, directorios de build en RAM, congelado del USB, sesión gráfica…) están en el .sh; acá
// van las mismas listas, en el mismo orden, y los patrones son los mismos textos (se imprimen en el motivo). Las guardas
// que parsean el comando (docker-guard.mjs) viven al lado de este archivo y se cargan sólo si el comando nombra su palabra.
//
// Diferencias conocidas con el .sh: \w, \b y \s son los de JavaScript (ASCII para \w y \b; un acento pegado a «rm» no cuenta
// como letra); y si falta docker-guard.mjs el aviso nombra a este archivo en lugar de al .sh.
//
// FALLA CERRADO (2026-12-21): un comando de terminal que no se pudo revisar (entrada ilegible, sin comando, módulo de reglas que
// no carga, error de la guardia) se bloquea, y el motivo dice qué falló y cómo seguir. Las demás herramientas siguen pasando.
import { readFileSync, readSync, statSync, existsSync, writeSync, lstatSync, readdirSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const env = process.env;
const AQUI = path.dirname(fileURLToPath(import.meta.url));

function escribirErr(texto) {
  const buf = Buffer.from(texto);
  let off = 0;
  let intentos = 0;
  while (off < buf.length && intentos < 2000) {
    try {
      off += writeSync(2, buf, off);
    } catch (e) {
      if (e.code !== "EAGAIN") return;
      intentos++;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5);
    }
  }
}

const casa = () => (process.platform === "win32" ? env.USERPROFILE || env.HOME || homedir() : env.HOME || homedir());
const expandir = (p) => (p === "~" || p.startsWith("~/") ? casa() + p.slice(1) : p);
/** re.escape de Python 3.7+: sólo los caracteres con significado especial (el texto sale en el motivo). */
const escapar = (s) => s.replace(/[()[\]{}?*+\-|^$\\.&~# \t\n\r\v\f]/g, (c) => `\\${c}`);
const esObjeto = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const R = String.raw;
// Un mismo valor puede combinar tramos citados y caracteres escapados.
const valorPrivado = /(?:"(?:[^"\\\x60]|[\\\x60][\s\S])*(?:"|[\\\x60]?$)|'[^']*(?:'|$)|[\\\x60](?:[\s\S]|$)|[^\s;|&"'\\\x60])+/;
const asignacionPrivada = new RegExp(/(?<![-\w./])((?:[A-Z_][A-Z0-9_]*|[A-Za-z_]*(?:token|key|secret|pass(?:word)?|auth|cred|clave|priv)[A-Za-z0-9_]*)\s*=\s*)/.source + valorPrivado.source, "g");
const argumentoPrivado = new RegExp(/((?:--?(?:token|api[-_]?key|secret|password|pass|auth|clave|credential)|bearer)\s*[=:\s]\s*)/.source + valorPrivado.source, "gi");
const redactarCmd = (s) =>
  s
    .replace(asignacionPrivada, (m, pre) =>
      /^(?:CARGO_(?:BUILD_)?TARGET_DIR|LABEL|X)\s*=$/.test(pre) ? m : `${pre}<redactado>`,
    )
    .replace(argumentoPrivado, "$1<redactado>")
    .replace(/\b(sk-[A-Za-z0-9_-]{8,}|gh[pousr]_[A-Za-z0-9]{8,}|AKIA[A-Z0-9]{8,})\b/g, "<redactado>");

/** Lo que llegó por stdin; si no se puede leer, tira el error (no es lo mismo que una entrada vacía). */
function leerStdin() {
  const trozos = [];
  const buf = Buffer.alloc(65536);
  let intentos = 0;
  for (;;) {
    let n;
    try {
      n = readSync(0, buf, 0, buf.length, null);
    } catch (e) {
      if (e.code === "EOF") break; // Windows: el otro lado cerró
      if (e.code !== "EAGAIN" || ++intentos > 400) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5);
      continue;
    }
    if (n === 0) break;
    trozos.push(Buffer.from(buf.subarray(0, n)));
  }
  return Buffer.concat(trozos).toString("utf8");
}

const TERMINAL = new Set(["Bash", "PowerShell"]);
/** Entrada que no se entiende: ¿dice claramente que es de otra herramienta? (dentro de un comando, las comillas van escapadas). */
const esDeOtraHerramienta = (crudo) => {
  const nombres = [...crudo.matchAll(/(?<!\\)"tool_name"\s*:\s*"([^"\\]*)"/g)].map((m) => m[1]);
  return nombres.length > 0 && nombres.every((n) => !TERMINAL.has(n));
};
/** Bloquea un comando que no se pudo revisar: no afirma que sea peligroso. */
function sinRevisar(que, como) {
  escribirErr(`GUARD: no pude revisar este comando, así que no lo dejo pasar (no quiere decir que sea peligroso). Qué falló: ${que}. Cómo seguir: ${como}\n`);
  return 2;
}
const COMO_ENTRADA = "volvé a mandar el comando; si se repite, avisale a la persona, que puede correrlo en su propia terminal.";
const comoModulo = (archivo) => `restaurá ${archivo} desde motor/hooks de Trama (o reinstalá Trama); mientras tanto la persona puede correrlo en su propia terminal.`;

/** guard.json: `rota` dice qué tiene mal (vacío si está bien o si no hay archivo). */
function configGuard() {
  const config =
    process.platform === "win32"
      ? path.win32.join(env.LOCALAPPDATA || path.win32.join(casa(), "AppData", "Local"), "trama", "config")
      : path.join(env.XDG_CONFIG_HOME || path.join(casa(), ".config"), "trama");
  const ruta = env.TRAMA_GUARD_CONFIG || path.join(config, "guard.json");
  const rota = (que) => ({ cfg: {}, ruta, rota: que });
  let texto;
  try {
    texto = readFileSync(ruta, "utf8");
  } catch (e) {
    return noEsta(e) ? { cfg: {}, ruta, rota: "" } : rota("no se puede leer");
  }
  let c;
  try {
    c = JSON.parse(texto);
  } catch {
    return rota("no es un JSON válido");
  }
  if (!esObjeto(c)) return rota("no es un objeto JSON");
  const esLista = (v) => v === undefined || v === null || (Array.isArray(v) && v.every((x) => typeof x === "string"));
  for (const k of ["etiquetas_usb", "montajes"]) if (!esLista(c[k])) return rota(`«${k}» no es una lista de textos`);
  const g = c.congelado;
  if (g !== undefined && g !== null && !esObjeto(g)) return rota("«congelado» no es un objeto");
  if (esObjeto(g) && !esLista(g.patrones)) return rota("«congelado.patrones» no es una lista de textos");
  return { cfg: c, ruta, rota: "" };
}
const listaCfg = (c, clave) => (Array.isArray(c[clave]) ? c[clave].filter((x) => typeof x === "string" && x) : []);

// TEXTO QUE NO SE EJECUTA (2026-11-29): mismo criterio que el .sh (los porqués están allá). Cuerpo de heredoc de cat/tee con
// delimitador citado y `>` en la línea; argumento citado de grep/echo/printf/awk; `git rm` con cualquier flag; `rm` sólo sobre
// /tmp, $TMPDIR o $VAR de mktemp (sin ..). Con barra invertida o backtick no se toca nada.
const HEREDOC_TEXTO = /^[ \t]*(?:cat|tee)\b[^|\n]*<<-?[ \t]*(['"])(\w+)\1[^|\n]*\n(?:([\s\S]*?)\n)?[ \t]*\2[ \t]*(?=\n|$)/gm;
const TEXTO_SIN_EJEC = new Set(["grep", "egrep", "fgrep", "echo", "printf", "awk", "gawk"]);
const RM_ARGS = /(?<![\w-])rm\b([^|;&\n]*)/g;

function quitarCitasDeTexto(c) {
  const out = [];
  let i = 0;
  let inicio = true;
  let palabra = "";
  while (i < c.length) {
    const ch = c[i];
    if (ch === "\\" || ch === "`") return c;
    if ("|;&\n".includes(ch)) {
      out.push(ch);
      i++;
      inicio = true;
      palabra = "";
      continue;
    }
    if (inicio && !/\s/.test(ch)) {
      const m = /^[^\s|;&'"\\`]+/.exec(c.slice(i));
      palabra = m ? m[0] : ch;
      out.push(palabra);
      i += palabra.length;
      inicio = false;
      continue;
    }
    if (ch === "'" || ch === '"') {
      const j = c.indexOf(ch, i + 1);
      if (j < 0) {
        out.push(c.slice(i));
        break;
      }
      const span = c.slice(i, j + 1);
      if (ch === '"' && span.includes("\\")) return c;
      const antes = out.join("").trimEnd();
      const awk = palabra === "awk" || palabra === "gawk";
      const inerte =
        TEXTO_SIN_EJEC.has(palabra) &&
        !/[<>]$/.test(antes) &&
        !(ch === '"' && /[$`]/.test(span)) &&
        !(awk && /system|getline|[|>]/.test(span));
      out.push(inerte ? "''" : span);
      i = j + 1;
      inicio = false;
      continue;
    }
    out.push(ch);
    i++;
    if (!/\s/.test(ch)) inicio = false;
  }
  return out.join("");
}

// Los enlaces se resuelven antes de comparar con el prefijo temporal: `/tmp/enlace/x` puede estar en cualquier lado. Los destinos
// con `..` y los relativos nunca están exentos (la carpeta en la que corre el rm no se sabe). El mismo recorrido está en el .sh.
const TOPE_RUTAS = 5000;
const DISCO = { lstat: (p) => lstatSync(p), realpath: (p) => realpathSync(p), readdir: (p) => readdirSync(p) };
/** Por ahí no se llega a ningún lado: no existe, no es carpeta o es un enlace en círculo. */
const noEsta = (e) => ["ENOENT", "ENOTDIR", "ELOOP"].includes(e?.code);
/** Con comodines, además, el shell no expande lo que no puede leer. */
const noExpande = (e) => noEsta(e) || e?.code === "EACCES" || e?.code === "EPERM";

/** `{a,b}` como lo expande el shell (también la ruta tal cual, por si iba entre comillas); null si son demasiadas. */
function expandirLlaves(t) {
  const hechas = [t];
  const cola = [t];
  while (cola.length) {
    const x = cola.pop();
    const m = /\{([^{}]*,[^{}]*)\}/.exec(x);
    if (!m) hechas.push(x);
    else for (const o of m[1].split(",")) cola.push(x.slice(0, m.index) + o + x.slice(m.index + m[0].length));
    if (hechas.length + cola.length > 500) return null;
  }
  return hechas;
}

/** Un tramo con comodines como expresión regular (de más ante la duda: `[…]` vale por cualquier cosa). */
function regexDelComodin(tramo) {
  const corte = tramo.indexOf("[");
  return new RegExp(`^${(corte < 0 ? tramo : `${tramo.slice(0, corte)}*`).replace(/[()[\]{}+\-|^$\\.]/g, "\\$&").replace(/\*+/g, ".*").replace(/\?/g, ".")}$`, "s");
}

/** Los nombres de una carpeta que puede tomar un tramo con comodines. */
function nombresDelComodin(tramo, nombres) {
  const re = regexDelComodin(tramo);
  const punto = tramo.startsWith(".");
  return [...nombres.filter((n) => punto || !n.startsWith(".")), ...(punto ? [".."] : [])].filter((n) => re.test(n));
}

/** ¿`resto` (con barras `/`), colgado de la carpeta temporal `base`, termina de verdad adentro de una temporal? */
function quedaEnTemporal(base, resto, raices, cam, disco, win) {
  const real = (p) => {
    try {
      return disco.realpath(p);
    } catch (e) {
      if (noEsta(e)) return p;
      throw e;
    }
  };
  const igualar = (p) => (win ? p.toLowerCase() : p);
  const reales = raices.map((r) => igualar(real(r)));
  const adentro = (p) => reales.some((r) => igualar(p).startsWith(r.endsWith(cam.sep) ? r : r + cam.sep));
  let vistas = 0;
  const recorrer = (aqui, tramos, porComodin) => {
    if (++vistas > TOPE_RUTAS) return false;
    if (tramos.length === 0) return adentro(aqui);
    const [tramo, ...siguen] = tramos;
    if (tramo === "..") return false;
    if (/[*?[]/.test(tramo)) {
      // El último tramo sin barra final no sigue enlaces: rm borra el enlace, no lo de adentro.
      if (siguen.length === 0 && !resto.endsWith("/")) return adentro(cam.join(aqui, "x"));
      let nombres;
      try {
        nombres = disco.readdir(aqui);
      } catch (e) {
        if (noExpande(e)) return porComodin || adentro(cam.join(aqui, "x"));
        throw e;
      }
      return nombresDelComodin(tramo, nombres).every((n) => recorrer(aqui, [n, ...siguen], true));
    }
    let p = cam.join(aqui, tramo);
    try {
      if (disco.lstat(p).isSymbolicLink()) p = real(p);
    } catch (e) {
      if (porComodin && noExpande(e)) return true;
      if (noEsta(e)) return adentro(p); // no hay enlaces que seguir
      throw e;
    }
    return recorrer(p, siguen, porComodin);
  };
  try {
    return recorrer(real(base), resto.split("/").filter((x) => x && x !== "."), false);
  } catch {
    return false; // sin permiso para mirar: no se puede asegurar que sea temporal
  }
}

const MKTEMP = /("?)(?:\$\(\s*mktemp\b(?:[^()`;|&\n]|\([^()`\n]*\)|>&\d|\|\|\s*(?:exit|return|true)\b)*\)|`\s*mktemp\b[^`;|&\n]*`)((?:\/[\w.@%+-]+)*)\1/y;
const LITERAL = /(?:"[^"$`\\]*"|'[^']*'|[^\s;&|"'$`()\\])+/y;

/**
 * Qué vale cada variable según el propio comando: "mktemp", "entorno" (el comando no la toca), { literal } o null (no se sabe:
 * se asigna más de una vez, a otra cosa, o la cambia un `unset`, un `read`, un `for`…). `previo` = "además tiene que valer el entorno".
 */
export function variablesDelComando(c) {
  const vistas = new Map();
  for (const m of c.matchAll(/(?<![\w$./-])([A-Za-z_]\w*)(\+?=)|\$\{(\w+):?=/g)) {
    const nombre = m[1] ?? m[3];
    const desde = m.index + m[0].length;
    let valor = null;
    let fin = desde;
    if (m[2] === "=") {
      MKTEMP.lastIndex = LITERAL.lastIndex = desde;
      const mk = MKTEMP.exec(c);
      const li = mk ? null : LITERAL.exec(c);
      if (mk && !mk[2].includes("..")) valor = "mktemp";
      else if (li) valor = { literal: li[0].replace(/["']/g, "") };
      fin = mk ? MKTEMP.lastIndex : li ? LITERAL.lastIndex : desde;
      if (!/^(?:[\s;&|)]|$)/.test(c.slice(fin, fin + 1))) valor = null;
    }
    // `D=x programa …`: la asignación vale sólo para ese programa.
    const declara = /(?<![\w-])(?:export|declare|local|readonly|typeset)\s[^;&|\n]*$/.test(c.slice(Math.max(0, m.index - 200), m.index));
    if (valor && !declara && /^[ \t]+(?![A-Za-z_]\w*\+?=|\d*[<>])[^\s;&|#)]/.test(c.slice(fin, fin + 200))) valor = valor === "mktemp" ? null : { ...valor, previo: true };
    vistas.set(nombre, vistas.has(nombre) ? null : valor);
  }
  const ultimoRm = c.search(/(?<![\w-])rm\b(?![\s\S]*(?<![\w-])rm\b)/);
  const antes = ultimoRm < 0 ? c : c.slice(0, ultimoRm);
  for (const m of antes.matchAll(/(?<![\w-])(?:(?:unset|read|mapfile|readarray|getopts)\s([^;&|\n]*)|(?:for|select)\s+(\w+)|printf\s+-v\s*(\w+))/g)) {
    for (const n of (m[1] ?? m[2] ?? m[3]).match(/[A-Za-z_]\w*/g) ?? []) vistas.set(n, null);
  }
  return (nombre) => (vistas.has(nombre) ? vistas.get(nombre) : "entorno");
}

/** La carpeta de $TMPDIR si sirve de temporal: definida, absoluta y que no sea la raíz, la carpeta personal ni un padre de ella. */
function carpetaTmpdir(valor, tmp, casas, cam, disco, win) {
  if (!valor || valor.includes("..")) return null;
  let v = valor;
  if (win) {
    if (/^\/tmp(?=\/|$)/.test(v)) v = tmp + v.slice(4);
    else if (/^\/[a-z](?=\/|$)/i.test(v)) v = `${v[1]}:${v.slice(2) || "/"}`;
    if (!/^[a-z]:[\\/]/i.test(v)) return null;
  } else if (!v.startsWith("/")) return null;
  const real = (p) => {
    try {
      return disco.realpath(p);
    } catch (e) {
      if (noEsta(e)) return p;
      throw e;
    }
  };
  try {
    v = cam.resolve(v);
    const igualar = (p) => (win ? p.toLowerCase() : p);
    const r = igualar(real(v));
    if (r === cam.parse(r).root) return null;
    if (r === igualar(real(tmp))) return v; // es la misma carpeta que ya vale escrita a mano
    return casas.filter((h) => h && cam.isAbsolute(h)).some((h) => `${igualar(real(cam.resolve(h)))}${cam.sep}`.startsWith(r + cam.sep)) ? null : v;
  } catch {
    return null;
  }
}

/** ¿El destino de un rm es temporal? `valorDe` es lo que devuelve variablesDelComando; `ctx` (plataforma, entorno, disco, herramienta) se inyecta en los tests. */
export function destinoTemporal(t, valorDe, ctx = {}) {
  const { plat = process.platform, entorno = env, disco = DISCO, powershell = false } = ctx;
  const win = plat === "win32";
  const cam = win ? path.win32 : path.posix;
  if (t.includes("..")) return false;
  t = win && powershell ? t.replaceAll("\\", "/") : t.replace(/\\(.)/g, "$1"); // `\.\.` también es `..`
  // En Windows, el /tmp de Git Bash es %TEMP%; en PowerShell es una carpeta de la unidad.
  const perfil = entorno.USERPROFILE || entorno.HOME || homedir();
  const tmp = !win ? "/tmp" : powershell ? cam.resolve("\\tmp") : entorno.TEMP || entorno.TMP || cam.join(perfil, "AppData", "Local", "Temp");
  let base = tmp;
  let resto;
  const conDefecto = /^\$\{TMPDIR:-\/tmp\/?\}(.*)$/s.exec(t);
  const m = conDefecto ? [t, "TMPDIR", conDefecto[1]] : /^\$\{?(\w+)\}?(.*)$/s.exec(t);
  if (m) {
    const variable = m[1];
    resto = m[2];
    if (resto.includes("$") || resto.includes("`") || resto.includes("..")) return false;
    const valor = valorDe(variable);
    if (valor === "mktemp") return resto === "" || (resto.startsWith("/") && resto.length > 1);
    // En PowerShell, $TMPDIR no es la variable de entorno.
    if (variable !== "TMPDIR" || valor === null || powershell || !(resto.startsWith("/") && resto.length > 1)) return false;
    const casas = [entorno.HOME, entorno.USERPROFILE, homedir()];
    const delEntorno = conDefecto && !entorno.TMPDIR ? tmp : carpetaTmpdir(entorno.TMPDIR, tmp, casas, cam, disco, win);
    if (valor === "entorno") base = delEntorno;
    else {
      const { literal, previo } = valor;
      if (literal.replace(/\/+$/, "") !== "/tmp" && !destinoTemporal(literal, () => null, ctx)) return false;
      base = previo ? delEntorno : tmp + literal.replace(/\/+$/, "").slice(4);
    }
    if (!base) return false;
  } else {
    if (!(t.startsWith("/tmp/") && t.length > 5 && !t.includes("$") && !t.includes("`"))) return false;
    resto = t.slice(4);
  }
  const rutas = expandirLlaves(resto);
  return rutas !== null && rutas.every((r) => !r.includes("..") && quedaEnTemporal(base, r, [tmp, base], cam, disco, win));
}

/** Las palabras de los argumentos de un comando, sin comillas ni redirecciones. */
const palabrasDe = (args) =>
  (args.replace(/\d*[<>]+&?\s*\S*/g, " ").match(/(?:"[^"]*"|'[^']*'|[^\s"'])+/g) || []).map((t) => t.replace(/["']/g, "")).filter(Boolean);

/** Una ruta en tramos, con la personal expandida; `raiz` es "/", la variable con la que empieza o "" si es relativa. */
function enTramos(p) {
  const t = p.replace(/\\(.)/g, "$1").replace(/\$\{(\w+)\}/g, "$$$1").replace(/^(?:~|\$HOME)(?=\/|$)/, () => casa());
  const tramos = t.split("/").filter((x) => x && x !== ".");
  return t.startsWith("/") ? { raiz: "/", tramos } : t.startsWith("$") ? { raiz: tramos[0], tramos: tramos.slice(1) } : { raiz: "", tramos };
}

/** Los enlaces simbólicos que crea el comando (`ln -s`): dónde aparece y en qué rutas pueden quedar. */
function enlacesDelComando(c) {
  const hechos = [];
  for (const m of c.matchAll(/(?<![\w-])ln\b([^|;&\n]*)/g)) {
    const toks = palabrasDe(m[1]);
    if (!toks.some((t) => /^-[A-Za-z]*s[A-Za-z]*$/.test(t) || t === "--symbolic")) continue;
    let carpeta = null;
    const nombres = [];
    for (let i = 0; i < toks.length; i++) {
      const dir = /^--target-directory=(.*)$/.exec(toks[i]);
      if (dir) carpeta = dir[1];
      else if (toks[i] === "--target-directory" || /^-[A-Za-z]*t$/.test(toks[i])) carpeta = toks[++i] ?? "";
      else if (!toks[i].startsWith("-")) nombres.push(toks[i]);
    }
    const enCarpeta = (dir, de) => de.map((x) => `${dir}/${x.split("/").filter(Boolean).pop() ?? ""}`);
    let rutas;
    if (carpeta !== null) rutas = enCarpeta(carpeta, nombres);
    else if (nombres.length < 2) rutas = enCarpeta(".", nombres);
    else {
      const ultimo = nombres.pop();
      let esCarpeta = nombres.length > 1 || ultimo.endsWith("/");
      try {
        esCarpeta ||= ultimo.startsWith("/") && process.platform !== "win32" && lstatSync(ultimo).isDirectory();
      } catch {}
      rutas = esCarpeta ? enCarpeta(ultimo, nombres) : [ultimo];
    }
    hechos.push({ desde: m.index, rutas });
  }
  return hechos;
}

/** ¿El destino de un rm es ese enlace o algo de adentro? Borrar la carpeta que lo contiene no lo sigue. */
function pasaPorEnlace(destino, enlace) {
  const l = enTramos(enlace);
  const coincide = (tramo, nombre) => tramo === nombre || /[$`*?[{]/.test(nombre) || tramo.includes("$") || (/[*?[]/.test(tramo) && regexDelComodin(tramo).test(nombre));
  return (expandirLlaves(destino) ?? [enlace]).some((x) => {
    const d = enTramos(x);
    if (l.tramos.includes("..")) return true;
    if (l.raiz && l.raiz === d.raiz) {
      if (d.tramos.length < l.tramos.length) return false;
      if (d.tramos.length === l.tramos.length && /[*?[]/.test(d.tramos.at(-1) ?? "") && !x.endsWith("/")) return false;
      return l.tramos.every((n, i) => coincide(d.tramos[i], n));
    }
    const nombre = l.tramos.at(-1) ?? l.raiz;
    return d.tramos.some((t) => coincide(t, nombre));
  });
}

function rmSoloTemporal(c, ctx) {
  const invocaciones = [...c.matchAll(RM_ARGS)];
  if (invocaciones.length === 0) return false;
  const valorDe = variablesDelComando(c);
  const enlaces = enlacesDelComando(c);
  for (const { 1: args, index } of invocaciones) {
    if (/[()`]/.test(args)) return false;
    const dests = palabrasDe(args).filter((t) => !t.startsWith("-"));
    if (dests.length === 0 || !dests.every((t) => destinoTemporal(t, valorDe, ctx))) return false;
    // Un enlace creado antes en el mismo comando todavía no está en el disco cuando se revisa.
    if (enlaces.some((e) => e.desde < index && e.rutas.some((l) => dests.some((t) => pasaPorEnlace(t, l))))) return false;
  }
  return true;
}

function normalizarTexto(cmd) {
  const sinCuerpos = cmd.replace(HEREDOC_TEXTO, (m) => {
    const cab = m.split("\n", 1)[0];
    return cab.includes(">") ? cab : m;
  });
  return quitarCitasDeTexto(sinCuerpos).replace(/(?<![\w-])git\s+rm\b/g, "git_rm");
}

// El candado de Privado (privado-guard.mjs, al lado). Si falta o se rompe, no pasa ningún comando de terminal; en las demás
// herramientas (y en Windows, donde no hay Privado) se niega SÓLO lo que nombra sus rutas.
async function candadoPrivado(d) {
  let motivo = null;
  try {
    const mod = await import(pathToFileURL(path.join(AQUI, "privado-guard.mjs")).href);
    motivo = mod.revisarPrivado(d.tool_name, d.tool_input, d.cwd);
  } catch (e) {
    escribirErr(`privado-guard.mjs: ${e?.message ?? e}\n`);
    if (/\/proc\/\S*\/(root|cwd)|nsenter|trama\/boveda/.test(JSON.stringify(d.tool_input ?? ""))) motivo = "Privado: fuera del alcance de los agentes";
    else if (TERMINAL.has(d.tool_name) && process.platform !== "win32") return sinRevisar("no cargó privado-guard.mjs, el módulo de reglas de Privado", comoModulo(path.join(AQUI, "privado-guard.mjs")));
  }
  if (!motivo) return 0;
  escribirErr(`BLOQUEADO: ${motivo}\n`);
  return 2;
}

/** La herramienta es de terminal (o todavía no se sabe): si la guardia revienta, no pasa. */
let terminal = true;

async function main() {
  let crudo;
  try {
    crudo = leerStdin();
  } catch (e) {
    return sinRevisar(`no se pudo leer la entrada del hook (${e?.message ?? e})`, COMO_ENTRADA);
  }
  let d;
  try {
    d = JSON.parse(crudo);
  } catch {
    if (esDeOtraHerramienta(crudo)) return 0;
    return sinRevisar(crudo.trim() ? "la entrada del hook no es un JSON válido" : "la entrada del hook llegó vacía", COMO_ENTRADA);
  }
  if (!esObjeto(d) || typeof d.tool_name !== "string") return sinRevisar("la entrada del hook no dice qué herramienta es", COMO_ENTRADA);
  terminal = TERMINAL.has(d.tool_name);
  // `PowerShell` es la herramienta de shell de Claude Code en Windows (terminal por defecto de Trama); el .sh sólo mira Bash.
  const esPowerShell = d.tool_name === "PowerShell";
  // Privado mira además Read, Grep y Glob, y el comando crudo (también el texto que no se ejecuta).
  if ((await candadoPrivado(d)) === 2) return 2;
  if (!terminal) return 0;
  // Se aplica en todos lados (ver el .sh): los patrones son sólo de cosas catastróficas, así que no cuesta falsos positivos.
  const cmd = esObjeto(d.tool_input) ? d.tool_input.command : undefined;
  if (typeof cmd !== "string") return sinRevisar("la entrada del hook no trae el comando", COMO_ENTRADA);
  const corto = () => [...redactarCmd(cmd)].slice(0, 300).join("");

  const patrones = [
    R`(?<![\w-])rm\s+(-[a-zA-Z]*\s+)*-?[a-zA-Z]*[rf][a-zA-Z]*\b.*\s[\"\x27]?(/|~|\$\{?HOME\}?|\.config|\.claude)`,
    R`(?<![\w-])rm\s+-[a-zA-Z]*r[a-zA-Z]*f|(?<![\w-])rm\s+-[a-zA-Z]*f[a-zA-Z]*r`,
    R`(?<![\w-])rm\s+-[rf]{1,2}\s+/`,
    R`\bdd\b.*\bof=/dev/`,
    R`\bof=/dev/(sd|nvme|disk|mmcblk)`,
    R`>\s*/dev/(sd|nvme|disk|mmcblk)`,
    R`\bmkfs(\.\w+)?\b`,
    R`\bwipefs\b`,
    R`\b(parted|fdisk|sgdisk)\b.*\b/dev/`,
    R`\bshred\b`,
    R`\btruncate\s+-s\s*0\b`,
    R`\bpacman\s+-R`,
    R`\byay\s+-R`,
    R`\bparu\s+-R`,
    R`\bgit\s+push\b.*(--force\b|-f\b)`,
    R`\bchmod\s+-R\s+0*777\s+/`,
    R`\bchown\s+-R\b.*\s/(\s|$)`,
    R`:\(\)\s*\{\s*:\s*\|\s*:\s*&\s*\}\s*;\s*:`,
  ];
  // Los tres primeros son el rm genérico: se saltean si todos los destinos del rm son temporales (ver normalizarTexto).
  const RM_GENERICOS = new Set(patrones.slice(0, 3));
  const cmdT = normalizarTexto(cmd);
  const rmExento = rmSoloTemporal(cmdT, { powershell: esPowerShell });

  // BACKUPS: cualquier VERBO destructivo cuyo objetivo caiga en un destino de backup. Leer pasa siempre. Lo propio de cada
  // instalación (etiquetas de los USB, montajes, el congelado) sale de ~/.config/trama/guard.json (TRAMA_GUARD_CONFIG).
  const { cfg: CFG, ruta: rutaCfg, rota } = configGuard();
  if (rota) {
    // Sin sus reglas no se sabe qué discos y carpetas de backup hay que cuidar: hasta que se arregle no pasa lo que borra o formatea.
    const borra = new RegExp(R`(?<![\w-])(?:rm|dd|mkfs(?:\.\w+)?|wipefs|btrfs${esPowerShell ? "|remove-item|ri|del|erase|rd|rmdir|format-volume|clear-disk" : ""})(?![\w.-])`, esPowerShell ? "i" : "").test(cmdT);
    escribirErr(`GUARD: la configuración de la guardia está rota: ${rutaCfg} ${rota}. Hasta que se arregle no valen sus reglas de backups, así que bloqueo SOLO rm, dd, mkfs, wipefs y btrfs; el resto pasa. Cómo seguir: corregí ese archivo (o que lo corrija la persona).${borra ? ` | cmd: ${corto()}` : ""}\n`);
    if (borra) return 2;
  }
  const ETIQUETAS_USB = listaCfg(CFG, "etiquetas_usb");
  const MONTAJES = listaCfg(CFG, "montajes");
  const CONGELADO = esObjeto(CFG.congelado) ? CFG.congelado : {};

  const DESTINOS_BACKUP =
    R`(?:/run/media/[^\s]*` +
    MONTAJES.map((m) => `|${escapar(m)}`).join("") +
    R`|/media/[^\s]*` +
    R`|~/backups|\$HOME/backups|/home/[^/\s]+/backups` +
    R`|\.papelera` +
    (ETIQUETAS_USB.length ? `|by-label/(?:${ETIQUETAS_USB.map(escapar).join("|")})` : "") +
    ")";

  patrones.push(
    // rm / mv / shred / truncate apuntando a un destino de backup
    R`(?<![\w-])rm\b[^|;&]*` + DESTINOS_BACKUP,
    R`\bmv\b[^|;&]*` + DESTINOS_BACKUP,
    R`\bshred\b[^|;&]*` + DESTINOS_BACKUP,
    R`\btruncate\b[^|;&]*` + DESTINOS_BACKUP,
    // find ... -delete / -exec rm
    R`\bfind\b[^|;&]*` + DESTINOS_BACKUP + R`[^|;&]*(-delete|-exec\s+rm)`,
    R`\bfind\b[^|;&]*(-delete|-exec\s+rm)[^|;&]*` + DESTINOS_BACKUP,
    // rsync --delete con un destino de backup
    R`\brsync\b[^|;&]*--delete[^|;&]*` + DESTINOS_BACKUP,
    // redirección que PISA un archivo de backup (el destino del > es lo que importa)
    R`>\s*\"?\x27?` + DESTINOS_BACKUP,
    // dd escribiendo sobre el USB
    R`\bdd\b[^|;&]*\bof=[^\s]*` + DESTINOS_BACKUP,
  );
  if (ETIQUETAS_USB.length) {
    // desmontar/apagar el USB de backups
    patrones.push(R`\budisksctl\s+(unmount|power-off)\b[^|;&]*(?:` + ETIQUETAS_USB.map(escapar).join("|") + ")");
  }

  // DIRECTORIOS DE BUILD EN RAM: un directorio de salida de build (cargo target-dir) que apunte a tmpfs se bloquea.
  const TMPFS_RAM = R`(?:/tmp|/dev/shm|\$TMPDIR)`;
  patrones.push(
    R`CARGO_TARGET_DIR\s*=\s*[\"\x27]?` + TMPFS_RAM,
    R`--target-dir(?:\s+|=)[\"\x27]?` + TMPFS_RAM,
    R`CARGO_BUILD_TARGET_DIR\s*=\s*[\"\x27]?` + TMPFS_RAM,
  );

  // CONGELADO TEMPORAL DE UN USB DE BACKUPS: lo manda el MARCADOR (borrarlo descongela); TRAMA_GUARD_FORZAR_CONGELADO=1
  // AGREGA el congelado, nunca lo saca. `bash -n <script>` solo (fullmatch) queda exento.
  const MARCADOR_CONGELADO = expandir(typeof CONGELADO.marcador === "string" ? CONGELADO.marcador : "");
  const ETIQUETA_CONGELADA = typeof CONGELADO.etiqueta === "string" ? CONGELADO.etiqueta : "";
  const usbCongelado = Object.keys(CONGELADO).length > 0 && ((MARCADOR_CONGELADO !== "" && existsSync(MARCADOR_CONGELADO)) || env.TRAMA_GUARD_FORZAR_CONGELADO === "1");
  const esChequeoSintaxis = /^\s*bash\s+-n\s+\S+\s*$/.test(cmd);
  if (usbCongelado && !esChequeoSintaxis) {
    if (ETIQUETA_CONGELADA) patrones.push(R`\budisksctl\s+mount\b[^|;&]*` + escapar(ETIQUETA_CONGELADA), R`\bmount\b[^|;&]*` + escapar(ETIQUETA_CONGELADA));
    patrones.push(...listaCfg(CONGELADO, "patrones"));
  }

  // Guardas que necesitan PARSEAR el comando (no alcanza un regex): módulos al lado de este archivo con revisar(d) -> 0|2.
  // Si un módulo falta, no carga o se rompe, se bloquean SOLO los comandos de su disparo.
  const guardiaExterna = async (archivo, disparo) => {
    if (!new RegExp(disparo).test(cmd)) return 0;
    const ruta = path.join(AQUI, archivo);
    let existe = false;
    try {
      existe = statSync(ruta).isFile();
    } catch {}
    if (!existe) {
      escribirErr(
        `GUARD: falta ${ruta} (lo carga destructive-guard.mjs; se copio el hook sin sus modulos o se movio?). Hasta que vuelva, bloqueo SOLO los comandos que nombran ${disparo}; el resto pasa. Restauralo desde motor/hooks de Trama. | cmd: ${corto()}`,
      );
      return 2;
    }
    let rc;
    try {
      const mod = await import(pathToFileURL(ruta).href);
      rc = mod.revisar(d);
    } catch (e) {
      return sinRevisar(`no cargó ${archivo}, el módulo de reglas de los comandos que nombran ${disparo} (${e?.message ?? e})`, comoModulo(ruta));
    }
    if (rc !== 0 && rc !== 2) return sinRevisar(`${archivo} no dio una respuesta válida`, comoModulo(ruta));
    return rc;
  };
  if ((await guardiaExterna("docker-guard.mjs", "docker|podman")) === 2) return 2;

  // SESION GRAFICA: matar o cortar la sesión gráfica (compositor, login manager, audio). Un worker mata sólo los PIDs que
  // lanzó él mismo, con kill $PID. Pasan: kill 12345, pkill -f "^mpv ..." y todo lo de LEER.
  const SESION_NOMBRES = R`(?:hyprland|sway|wayfire|river|gnome-shell|plasmashell|kwin(?:_wayland|_x11)?|xorg|xwayland|sddm|gdm3?|lightdm|pipewire|wireplumber|caelestia|quickshell)`;
  const cmdMin = cmdT.toLowerCase(); // Sway y sway dan lo mismo
  const sesionPatrones = [
    // pkill / killall con un patron que nombra la sesion
    R`(?<![\w-])(?:pkill|killall)\b[^|;&]*` + SESION_NOMBRES,
    // `qs` pelado (quickshell): sin `-c <nombre>` mata TODAS las shells; `qs -c <nombre>` es una shell puntual y pasa
    R`(?<![\w-])(?:pkill|killall)\b[^|;&]*(?<![\w-])qs(?![\w-])(?!\s+-c\s+\S)`,
    // kill -9 -1: todos los procesos del usuario (`kill -1 1234` es SIGHUP a un pid y pasa)
    R`\bkill\s+(?:-\w+\s+)*-1\s*(?:$|[;&|)])`,
    // pgrep / pidof / ps / grep canalizado a xargs kill
    R`(?<![\w-])(?:pgrep|pidof|ps|grep)\b[^;&]*` + SESION_NOMBRES + R`[^;&]*\|[^;&]*\bxargs\b[^;&]*\bkill\b`,
    // kill con $(...) o `...` que busca la sesion
    R`\bkill\b[^;&|]*(?:\$\(|` + "`" + R`)[^)` + "`" + R`;&]*` + SESION_NOMBRES,
    // cortar la sesion desde adentro
    R`\bhyprctl\s+dispatch\s+exit\b`,
    R`\bswaymsg\s+exit\b`,
    R`\bloginctl\s+(?:terminate|kill)-(?:session|user)\b`,
    R`\bsystemctl\b[^|;&]*\b(?:stop|restart|kill)\b[^|;&]*\b(?:sddm|gdm3?|lightdm|display-manager)(?:\.service)?\b`,
    // parar la sesion grafica de systemd o el audio desde el administrador de servicios
    R`\bsystemctl\b[^|;&]*\b(?:stop|restart|kill|isolate)\b[^|;&]*\b(?:graphical-session|graphical|pipewire(?:-pulse)?|wireplumber)(?:\.target|\.service|\.socket)?(?![\w-])`,
  ];
  for (const p of sesionPatrones) {
    if (new RegExp(p).test(cmdMin)) {
      escribirErr(
        `GUARD: esto mata o corta la sesion grafica (compositor, login manager, audio). Matá sólo PIDs que lanzaste vos (kill $PID). Patron: ${p} | cmd: ${corto()}`,
      );
      return 2;
    }
  }

  // PowerShell: los mismos patrones y, además, los de sus cmdlets (sin distinguir mayúsculas, como PowerShell).
  const patronesPS = esPowerShell
    ? [
        // Remove-Item (y sus alias) con -Recurse y -Force, en cualquier orden y abreviados (-r, -fo): el borrado recursivo de PowerShell.
        R`(?<![\w-])(?:remove-item|ri|rm|del|erase|rd|rmdir)\b(?=[^|;&]*\s-r(?:e(?:c(?:u(?:r(?:s(?:e)?)?)?)?)?)?(?![\w-]))(?=[^|;&]*\s-fo(?:r(?:c(?:e)?)?)?(?![\w-]))`,
        // cmd.exe desde PowerShell: borrado recursivo con /s
        R`(?<![\w-])(?:rd|rmdir|del|erase)\s+(?:/\w+\s+)*/s\b`,
        R`\b(?:format-volume|clear-disk|remove-partition|initialize-disk|diskpart)\b`,
        R`(?<![\w-])format\s+[a-z]:`,
      ]
    : [];
  for (const p of [...patrones, ...patronesPS]) {
    let re;
    try {
      re = new RegExp(p, patronesPS.includes(p) ? "i" : "");
    } catch {
      continue; // un patrón de la config que JavaScript no entiende: no frena nada por eso
    }
    if (rmExento && RM_GENERICOS.has(p)) continue;
    if (re.test(patronesPS.includes(p) ? cmd : cmdT)) {
      escribirErr(
        `GUARD: comando potencialmente destructivo bloqueado por seguridad (modo asistente sin prompts). Confirma EXPLICITAMENTE con el usuario en voz/texto antes de ejecutarlo. Patron: ${p} | cmd: ${corto()}`,
      );
      return 2;
    }
  }
  return 0;
}

// Importado (los tests) no corre. Ante la duda corre: una guardia que no arranca deja pasar todo.
const importado = (() => {
  try {
    const programa = realpathSync(process.argv[1]);
    return programa !== realpathSync(fileURLToPath(import.meta.url)) && path.basename(programa) !== "destructive-guard.mjs";
  } catch {
    return false;
  }
})();
if (!importado) {
  try {
    process.exitCode = await main();
  } catch (e) {
    if (terminal) process.exitCode = sinRevisar(`error interno de destructive-guard.mjs (${e?.message ?? e})`, comoModulo("destructive-guard.mjs"));
    else throw e;
  }
}
