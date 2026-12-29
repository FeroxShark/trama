#!/usr/bin/env node
// Los ajustes que limitan a un agente (settings, hooks, lista de MCP y permisos) no los cambia él por su cuenta. A un worker se le niega
// (lo llama `guardias-worker.mjs`); a un líder se le pide el sí a la persona (`paraLider`: lo llaman `destructive-guard` y, para lo que edita,
// este archivo como hook PreToolUse de `~/.claude/settings.json`).
//
// Se protege lo INSTALADO y en uso. Los mismos archivos en un repo, o en un HOME de prueba, se editan como cualquiera. Cubre los caminos
// comunes (Edit, Write, redirecciones, cp, sed -i, un open() de Python…), no es una caja cerrada: `pa`, Trama y sus instaladores son
// programas aparte y siguen escribiendo ahí. Leer y copiar para respaldo pasa siempre.
import { readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const win = process.platform === "win32";
const comparable = (p) => (win || process.platform === "darwin" ? p.toLowerCase() : p);
const real = (p) => {
  try { return realpathSync(p); } catch { return p; }
};
/** ¿`hijo` es `padre` o está adentro? */
const dentro = (hijo, padre) => {
  const [h, p] = [comparable(hijo), comparable(padre)];
  return h === p || h.startsWith(p.endsWith(path.sep) ? p : p + path.sep);
};

const casaDe = (env) => env.HOME || env.USERPROFILE || homedir();

/** La carpeta de configuración de Trama. */
const configDe = (env) => (win ? path.join(env.LOCALAPPDATA || path.join(casaDe(env), "AppData", "Local"), "trama", "config") : path.join(env.XDG_CONFIG_HOME || path.join(casaDe(env), ".config"), "trama"));

/** Lo que no se toca: archivos sueltos y carpetas enteras, sólo de esta instalación. `deClaude`: los que son de Claude Code. */
function protegidos(env) {
  const casa = casaDe(env);
  const claude = [...new Set([path.join(casa, ".claude"), env.CLAUDE_CONFIG_DIR].filter(Boolean))];
  const codex = env.CODEX_HOME || path.join(casa, ".codex");
  const gemini = path.join(casa, ".gemini");
  const local = env.LOCALAPPDATA || path.join(casa, "AppData", "Local");
  const config = configDe(env);
  const opencode = path.join(env.XDG_CONFIG_HOME || path.join(casa, ".config"), "opencode");
  const datos = win ? path.join(local, "trama") : path.join(env.XDG_DATA_HOME || path.join(casa, ".local", "share"), "trama");
  const deClaude = [path.join(casa, ".claude.json"), ...claude.flatMap((d) => ["settings.json", "settings.local.json", ".claude.json"].map((f) => path.join(d, f)))];
  const archivos = [
    ...deClaude,
    ...["hooks.json", "config.toml"].map((f) => path.join(codex, f)),
    ...["settings.json", path.join("config", "mcp_config.json"), path.join("antigravity-cli", "settings.json")].map((f) => path.join(gemini, f)),
    ...["opencode.json", "opencode.jsonc"].map((f) => path.join(opencode, f)),
    ...["guard.json", "modelos.json", "apagados-claude.json", "senuelos"].map((f) => path.join(config, f)),
  ];
  const hooks = claude.map((d) => path.join(d, "hooks"));
  const carpetas = [
    ...hooks,
    path.join(gemini, "config", "plugins", "pa-worker"),
    ...(win ? ["app", "bin", "node"] : ["app", "fuente"]).map((d) => path.join(datos, d)),
  ];
  // Un settings enlazado desde un repo de dotfiles está en uso: vale también su archivo de verdad. Las carpetas no se siguen: `hooks/` puede
  // tener enlaces al repo de Trama, y ahí se trabaja.
  return { archivos: [...new Set([...archivos, ...archivos.map(real)])], carpetas, deClaude: new Set([...deClaude, ...deClaude.map(real), ...hooks]) };
}

/** Un comodín al principio de un nombre, en el patrón de `tocaA`: en Windows lo de antes es una barra invertida. */
const EMPIEZA_NOMBRE = win ? /(?<=[/\\])(?=\[\^)/g : /(?<=\/)(?=\[\^)/g;

/**
 * El protegido que se escribiría al escribir en `ruta`, o null. `borra`: también cuenta llevarse la carpeta que lo tiene adentro. `conPunto`: el
 * comodín del principio de un nombre agarra también los que empiezan con punto (en bash y zsh, no; en PowerShell y cmd, sí).
 */
function tocaA(ruta, lista, borra = false, conPunto = true) {
  const comodin = /[*?]/.test(ruta) && new RegExp(`^${ruta.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*+/g, "[^/\\\\]*").replace(/\?/g, "[^/\\\\]").replace(EMPIEZA_NOMBRE, conPunto ? "" : "(?!\\.)")}$`, win ? "i" : "");
  const carpeta = path.join(carpetaReal(path.dirname(ruta), lista), path.basename(ruta)); // la carpeta puede ser un enlace; el archivo final, aparte
  const formas = [...new Set([ruta, carpeta])];
  return (
    lista.archivos.find((a) => formas.some((r) => dentro(a, r) && (borra || comparable(a) === comparable(r))) || (comodin && comodin.test(a))) ??
    lista.carpetas.find((c) => formas.some((r) => dentro(r, c) || (borra && dentro(c, r))) || (comodin && comodin.test(c))) ??
    null
  );
}

/** `real`, una vez por carpeta en cada revisión: las palabras de un comando están casi todas en la misma, y en Windows cada ida al disco se paga. */
function carpetaReal(carpeta, lista) {
  const reales = (lista.reales ??= new Map());
  if (!reales.has(carpeta)) reales.set(carpeta, real(carpeta));
  return reales.get(carpeta);
}

const nombre = (s) => path.win32.basename(typeof s === "string" ? s : "").toLowerCase().replace(/\.(exe|cmd)$/, "");
const PREVIAS = /^(?:[{!]|if|then|else|elif|do|while|until|time|command|builtin)$/;
const ENVOLTORIO = /^(?:sudo|env|nice|ionice|nohup|timeout|exec|xargs|stdbuf|setsid)$/;
const ASIGNACION = /^([A-Za-z_]\w*)=([^]*)$/;
/** Cambian (o sacan) los archivos que se les nombra. */
const CAMBIA = /^(?:tee|sponge|truncate|touch|chmod|chown|patch|nano|vi|vim|nvim|ed|ex|dos2unix|set-content|sc|add-content|ac|clear-content|clc|out-file|new-item|ni)$/;
const SACA = /^(?:rm|unlink|shred|rmdir|del|erase|remove-item|ri|rd)$/;
/** Sacan el origen y escriben el destino. */
const MUEVE = /^(?:mv|move|move-item|mi|rename-item|rni|ren)$/;
/** Escriben sólo en el destino: copiar un ajuste para afuera es un respaldo. */
const COPIA = /^(?:cp|install|ln|rsync|scp|copy|copy-item|cpi|xcopy|robocopy)$/;
const SHELL = /^(?:bash|sh|zsh|dash|ksh|fish|eval|pwsh|powershell)$/;
const ES_POWERSHELL = /^(?:pwsh|powershell)$/;
const INTERPRETE = /^(?:python[0-9.]*|py|node|bun|deno|ruby|perl)$/;
/** Los comandos de cada CLI que cambian su lista de MCP, sus permisos o sus plugins (que traen hooks). */
const CLI = {
  claude: /^(?:mcp (?:add|add-json|add-from-claude-desktop|remove|reset-project-choices)|config (?:set|add|remove|rm)|plugins? (?:install|i|uninstall|remove|enable|disable|update|marketplace (?:add|remove|rm|update)))(?: |$)/,
  codex: /^(?:mcp (?:add|remove)|features (?:enable|disable)|plugin (?:add|remove|install))(?: |$)/,
  gemini: /^(?:mcp (?:add|remove|enable|disable)|extensions (?:install|uninstall|enable|disable))(?: |$)/,
  agy: /^(?:mcp (?:add|remove|enable|disable)|plugins? (?:install|uninstall|enable|disable))(?: |$)/,
  opencode: /^mcp (?:add|remove)(?: |$)/,
};

/** Las rutas absolutas que puede ser una palabra del comando; vacía si no se sabe (una variable sin valor conocido). */
function rutas(palabra, casa, carpetas, env) {
  const fijas = { HOME: casa, USERPROFILE: casa, LOCALAPPDATA: env.LOCALAPPDATA, CLAUDE_CONFIG_DIR: env.CLAUDE_CONFIG_DIR, CODEX_HOME: env.CODEX_HOME, XDG_CONFIG_HOME: env.XDG_CONFIG_HOME, XDG_DATA_HOME: env.XDG_DATA_HOME };
  let falta = false;
  const poner = (m, a, b, c) => {
    const v = fijas[(a ?? b ?? c).toUpperCase()];
    if (!v) falta = true;
    return v ?? "";
  };
  const t = palabra.replace(/^~(?=$|[/\\])/, () => casa ?? ((falta = true), "")).replace(/\$(?:env:)?(?:\{(\w+)\}|(\w+))|%(\w+)%/gi, poner);
  if (falta || !t || /[$\x60\n]/.test(t)) return [];
  if (path.isAbsolute(t)) return [path.resolve(t)];
  return (carpetas ?? []).map((d) => path.resolve(d, t));
}

/** Las rutas de un programa en línea (`python -c`, un heredoc) que escribe: el literal va adentro de la llamada o en una variable que ella usa. */
function escribeElCodigo(codigo, casa, carpetas, env, lista) {
  for (const m of codigo.matchAll(/(["'\x60])((?:~|\/|[A-Za-z]:|\$\{?\w|\{)[^"'\x60\n]{1,300})\1/g)) {
    // `f"{home}/.claude/…"`, `${process.env.HOME}/…`: lo de adelante cuenta como la casa sólo si nombra a la casa.
    const antes = codigo.slice(Math.max(0, m.index - 80), m.index);
    let texto = m[2].replace(/^\$?\{[^}]*(?:home|casa)[^}]*\}/i, "~");
    if (/^\/\./.test(texto) && /(?:HOME|home\(\)|homedir\(\)|expanduser\([^)]*\))[^\n]{0,12}$/.test(antes)) texto = `~${texto}`;
    const que = rutas(texto, casa, carpetas, env).map((r) => tocaA(r, lista)).find(Boolean);
    if (!que) continue;
    const despues = codigo.slice(m.index + m[0].length, m.index + m[0].length + 80);
    const variable = /(?:^|[\n;])\s*(?:const |let |var )?(\w+)\s*=[^\n;=]*$/.exec(codigo.slice(Math.max(0, m.index - 160), m.index))?.[1];
    const LLAMADA = String.raw`(?:(?:write|append|copy|rename|rm|unlink|truncate|chmod)\w*|os\.(?:remove|unlink|replace|rename)|shutil\.\w+)\(`;
    if (/open\([^\n]{0,60}$/.test(antes) && /^\)*\s*,\s*(?:mode\s*=\s*)?["'][rb]*[wax+]/.test(despues)) return que;
    if (new RegExp(`${LLAMADA}[^\\n;]{0,60}$`).test(antes)) return que;
    if (/^\)*\.(?:write_text|write_bytes|unlink|rename|replace)\(/.test(despues)) return que;
    if (variable && new RegExp(String.raw`open\(\s*${variable}\b[^\n)]*,\s*(?:mode\s*=\s*)?["'][rb]*[wax+]|\b${variable}\.(?:write_|unlink|rename|replace\()|${LLAMADA}\s*(?:[^\n;()]*,\s*)?${variable}\b`).test(codigo)) return que;
  }
  return null;
}

const ABRE_HEREDOC = /<<(-?)[ \t]*(?:'([^'\n]+)'|"([^"\n]+)"|\\?([\w.+-]+))/y;
const PALABRA_CASE = /(?:(case)(?=\s)|(esac)(?![\w-]))/y;
/** `(#i)a`, `*(#qN)`: en zsh es una opción del comodín, no un comentario. */
const OPCION_ZSH = /#[^\s()]*\)/y;
/** Letras que no cambian nada: se saltean juntas. */
const COMUN = /[^\s\\'"\x60$()<#;&|]+/y;

/**
 * Recorre un comando como la terminal, siguiendo comillas, `$(…)`, `${…}` y heredocs. Devuelve los tramos `[desde, hasta]` de sus comentarios y lo
 * que `corren` unas comillas dobles o invertidas (`cuerpo`, y en `fin` dónde termina la palabra que lo tiene). Ante la duda no es un comentario:
 * sacar de más escondería un comando. Por eso, si algo queda sin cerrar, sólo valen los de antes de eso.
 */
export function recorrer(c, powershell) {
  const comentarios = [];
  const corren = [];
  let dentro = null; // el que se está leyendo: lo de más adentro va con él
  let deLaPalabra = [];
  const cerrarPalabra = (i) => {
    if (dentro) return;
    for (const x of deLaPalabra) x.fin = i;
    deLaPalabra = [];
  };
  /** Un contexto nuevo que corre comandos, o el final de uno. */
  const entra = (x, desde) => {
    if (!dentro) dentro = { x, desde };
  };
  const sale = (x, hasta) => {
    if (dentro?.x !== x) return;
    const cuerpo = c.slice(dentro.desde, hasta);
    const corre = { cuerpo: x.tipo === "\x60" ? cuerpo.replace(/\\([\x60$\\])/g, "$1") : cuerpo, fin: c.length };
    corren.push(corre);
    deLaPalabra.push(corre);
    dentro = null;
  };
  // `tipo`: "(" lee comandos (la raíz también), "`" lo mismo hasta la otra comilla invertida, '"' un texto, "{" un `${…}`.
  // `sin`: en "`echo \"a # b\"`" las comillas valen aunque lleven barra; ahí no se saca nada.
  const pila = [];
  const abrir = (tipo, desde) => {
    const de = pila.at(-1);
    return { tipo, desde, inicio: true, casos: 0, heredocs: [], dobles: tipo === '"' || (tipo === "{" && de.dobles), sin: !!de && (de.sin || (tipo === "\x60" && de.dobles)) };
  };
  pila.push(abrir("(", 0));
  const escape = powershell ? "\x60" : "\\";
  let renglones; // de cada renglón, dónde empieza cada vez que aparece
  const finDeHeredoc = (desde, { guion, palabra }) => {
    if (!renglones) {
      renglones = new Map();
      for (let i = 0; i <= c.length; ) {
        const j = c.indexOf("\n", i);
        const r = c.slice(i, j < 0 ? c.length : j).replace(/\r$/, "");
        for (const clave of r[0] === "\t" ? [r, `\t-${r.replace(/^\t+/, "")}`] : [r]) renglones.get(clave)?.push(i) ?? renglones.set(clave, [i]);
        i = j < 0 ? c.length + 1 : j + 1;
      }
    }
    // Los heredocs se leen en orden: lo que quedó atrás no vuelve a servir.
    const proximo = (clave) => {
      const lista = renglones.get(clave) ?? [];
      while (lista.length && lista[0] < desde) lista.shift();
      return lista[0] ?? Infinity;
    };
    const en = Math.min(proximo(palabra), guion ? proximo(`\t-${palabra}`) : Infinity);
    if (en === Infinity) return desde; // sin su final no se sabe qué es texto
    const j = c.indexOf("\n", en);
    return j < 0 ? c.length : j + 1;
  };
  let i = 0;
  while (i < c.length) {
    const x = pila.at(-1);
    const ch = c[i];
    const lee = x.tipo === "(" || x.tipo === "\x60"; // acá se leen comandos
    if (ch === escape) {
      if (c[i + 1] !== "\n") x.inicio = false;
      i += 2;
    } else if (ch === '"') {
      if (x.tipo === '"') pila.pop();
      else pila.push(abrir('"', i));
      x.inicio = pila.at(-1).inicio = false;
      i++;
    } else if (ch === "$" && (c[i + 1] === "(" || c[i + 1] === "{")) {
      x.inicio = false;
      pila.push(abrir(c[i + 1], i));
      if (c[i + 1] === "(" && x.dobles) entra(pila.at(-1), i + 2);
      i += 2;
    } else if (ch === "\x60") {
      if (x.tipo === "\x60") sale(pila.pop(), i);
      else {
        pila.push(abrir("\x60", i));
        entra(pila.at(-1), i + 1);
      }
      x.inicio = false;
      i++;
    } else if (x.tipo === "{" && ch === "}") {
      pila.pop();
      i++;
    } else if (ch === "'" && !x.dobles) {
      x.inicio = false;
      const ansi = !powershell && c[i - 1] === "$" && c[i - 2] !== "$";
      let j = i + 1;
      // `@'` y el renglón siguiente, en PowerShell: hasta un `'@` al principio de otro.
      if (powershell && c[i - 1] === "@" && /^\r?\n/.test(c.slice(j, j + 2))) j = c.indexOf("\n'@", j) + 1 || c.length;
      while (j < c.length && c[j] !== "'") j += ansi && c[j] === "\\" ? 2 : 1;
      if (j >= c.length) {
        pila.push(abrir("'", i));
        break;
      }
      i = j + 1;
    } else if (!lee) i++;
    else if (ch === "(") {
      cerrarPalabra(i);
      x.inicio = false;
      pila.push(abrir("(", i));
      i++;
    } else if (ch === ")") {
      cerrarPalabra(i);
      if (x.tipo === "(" && pila.length > 1 && x.casos <= 0) sale(pila.pop(), i);
      else x.inicio = true; // el de `case x in a)`
      i++;
    } else if (powershell && ch === "<" && c[i + 1] === "#") {
      const j = c.indexOf("#>", i + 2);
      if (j < 0) break;
      comentarios.push([i, (i = j + 2)]);
    } else if (ch === "#" && x.inicio && !x.sin && !(c[i - 1] === "(" && ((OPCION_ZSH.lastIndex = i), OPCION_ZSH.test(c)))) {
      // Entre comillas invertidas termina con ellas, aunque siga el renglón.
      const acento = pila.some((p) => p.tipo === "\x60");
      let j = i;
      while (j < c.length && c[j] !== "\n" && !(acento && c[j] === "\x60")) j += acento && c[j] === "\\" ? 2 : 1;
      comentarios.push([i, (i = Math.min(j, c.length))]);
    } else if (ch === "\n") {
      cerrarPalabra(i);
      i++;
      for (const h of x.heredocs) i = finDeHeredoc(i, h);
      x.heredocs = [];
      x.inicio = true;
    } else if (!powershell && ch === "<" && c[i + 1] === "<") {
      ABRE_HEREDOC.lastIndex = i;
      const m = c[i + 2] === "<" ? null : ABRE_HEREDOC.exec(c);
      if (m) x.heredocs.push({ guion: m[1] !== "", palabra: m[2] ?? m[3] ?? m[4] });
      i += m ? m[0].length : c[i + 2] === "<" ? 3 : 2;
      x.inicio = false;
    } else if (/[ \t;&|]/.test(ch)) {
      cerrarPalabra(i);
      x.inicio = true;
      i++;
    } else {
      if (x.inicio) {
        PALABRA_CASE.lastIndex = i;
        const m = PALABRA_CASE.exec(c);
        if (m) x.casos += m[1] ? 1 : -1;
      }
      x.inicio = false;
      COMUN.lastIndex = i;
      i += COMUN.exec(c)?.[0].length ?? 1;
    }
  }
  const roto = pila[1]?.desde ?? Infinity;
  // Lo que quedó abierto también se mira: hasta donde llega.
  if (dentro) corren.push({ cuerpo: c.slice(dentro.desde), fin: c.length });
  return { comentarios: comentarios.filter(([desde]) => desde < roto), corren };
}

/**
 * Un comando sin sus comentarios: un apóstrofo en uno (`# don't`) parece una comilla que abre y tapa todo lo que sigue. El `#` de `a#b`, el que
 * va entre comillas y el del cuerpo de un heredoc quedan.
 */
export function sinComentarios(comando, powershell = false) {
  if (!comando.includes("#")) return comando;
  let texto = "";
  let fin = 0;
  for (const [desde, hasta] of recorrer(comando, powershell).comentarios) {
    texto += comando.slice(fin, desde);
    fin = hasta;
  }
  return texto + comando.slice(fin);
}

/** Los comandos que la terminal corre adentro de un heredoc sin comillas: `$(…)` y las comillas invertidas. */
const EXPANDE = /(?<!\\)(?:\$\(((?:[^()]|\([^()]*\))*)\)|\x60([^\x60]*)\x60)/g;
/** La marca que deja en el comando un heredoc que se lee como código: dice de qué programa es. */
export const MARCA_CODIGO = /^\x01(\d+)$/;

/** ¿Lo que sigue a `antes` está entre comillas? Adentro de un `"$(…)"` no: ahí la terminal vuelve a leer comandos. */
function entreComillas(antes) {
  const resto = antes.replace(/\\.|"(?:[^"\\]|\\.)*"|'[^']*'/g, "");
  const i = resto.search(/["']/);
  return i >= 0 && (resto[i] === "'" || !/\$\(|\x60/.test(resto.slice(i)));
}

/** El programa que lee un heredoc como código, si alguno de estas palabras lo es. El destino de un `>` no cuenta. */
function lector(tramo) {
  // `grep bash` busca una palabra, y `bash -c 'grep x'` ya tiene qué correr: ninguno corre lo que le llega.
  if (/^\s*(?:e|f)?grep\s/.test(tramo) || /^\s*(?:ba|z|da|k)?sh\s+-l?c\s+(["'])(?:grep|wc|sort|head|tail|jq)\b[^|;&$\x60"']*\1\s*$/.test(tramo)) return undefined;
  const palabras = tramo.replace(/>+[ \t]*[^\s|;&]+/g, " ").split(/[\s()$\x60"']+/).map(nombre);
  return palabras.find((p) => SHELL.test(p) || INTERPRETE.test(p)) ?? (/(?:^|\s)(?:source|\.)\s+\/dev\/(?:stdin|fd\/0)(?!\S)/.test(tramo) ? "bash" : undefined);
}

/**
 * El cuerpo de un heredoc es texto: se saca del comando. Vuelve aparte, como código, el que lee un intérprete o una terminal (también detrás de un
 * `|`), y lo que una terminal corre al armar el texto. `marcado`: en el comando queda una marca (`MARCA_CODIGO`) donde va cada uno. `todos`: vuelve
 * cada cuerpo, lo lea quien lo lea, con su marca en el comando que lo recibe.
 */
export function sinHeredocs(comando, marcado = false, todos = false) {
  if (!comando.includes("<<")) return { texto: comando, codigos: [] };
  const codigos = [];
  const renglones = comando.split("\n");
  const ultimo = new Map(renglones.map((r, i) => [r.trim(), i]));
  const quedan = [];
  const poner = (programa, cuerpo, alArmar = false) => {
    codigos.push({ shell: SHELL.test(programa), cuerpo, alArmar, conPunto: ES_POWERSHELL.test(programa) });
    return marcado ? ` \x01${codigos.length - 1} ` : " ";
  };
  for (let i = 0; i < renglones.length; i++) {
    quedan.push(renglones[i]);
    const m = /^((?:[^<]|<(?!<))*)<<-?[ \t]*(\\|(["']?))([\w.-]+)\3/.exec(renglones[i]);
    if (!m || !(ultimo.get(m[4]) > i) || entreComillas(m[1])) continue;
    const desde = i + 1;
    while (renglones[++i].trim() !== m[4]);
    const cuerpo = renglones.slice(desde, i).join("\n");
    let sigue = renglones[desde - 1].slice(m[0].length);
    let antes = `${m[1]} `;
    const programa = todos ? "texto" : lector(m[1].split(/[|;&]/).at(-1));
    if (programa) antes += poner(programa, cuerpo);
    else {
      // `cat <<X | bash`: lo lee el que está del otro lado, en esta misma tubería.
      let k = 0;
      for (const [j, tramo] of sigue.split(/(\|\|?|;|&&)/).entries()) {
        if (j % 2 && tramo !== "|") break;
        const otro = j > 0 && j % 2 === 0 ? lector(tramo) : undefined;
        k += tramo.length;
        if (!otro) continue;
        sigue = `${sigue.slice(0, k)} ${poner(otro, cuerpo)}${sigue.slice(k)}`;
        break;
      }
      if (!m[2]) for (const x of cuerpo.matchAll(EXPANDE)) antes += poner("bash", x[1] ?? x[2], true);
    }
    quedan[quedan.length - 1] = antes + sigue;
  }
  return { texto: quedan.join("\n"), codigos };
}

/** Le agrega a `codigos` lo que corren las comillas dobles y las invertidas de `texto`, con su marca al final de la palabra. */
function marcarLoQueCorren(texto, codigos, powershell) {
  if (!/\$\(|\x60/.test(texto)) return texto;
  let marcado = "";
  let hasta = 0;
  for (const { cuerpo, fin } of recorrer(texto, powershell).corren) {
    codigos.push({ shell: true, cuerpo, alArmar: true, powershell });
    marcado += `${texto.slice(hasta, fin)} \x01${codigos.length - 1} `;
    hasta = fin;
  }
  return marcado + texto.slice(hasta);
}

/** Lo que de verdad corre la terminal en un comando: él sin el texto de sus heredocs y, aparte, los que lee una terminal. */
export function loQueCorre(comando, nivel = 0) {
  const { texto, codigos } = sinHeredocs(sinComentarios(comando));
  return [texto, ...(nivel < 3 ? codigos.filter((c) => c.shell).flatMap((c) => loQueCorre(c.cuerpo, nivel + 1)) : [])];
}

/**
 * El ajuste que cambiaría esta llamada, o null. `partir(texto, casa, powershell)` separa un comando en grupos de palabras (`separar` de guardias-worker.mjs),
 * cada uno con las carpetas donde puede estar parado. `conPunto`: lo corre una terminal donde `*` agarra también los que empiezan con punto, o no se
 * sabe cuál es.
 */
export function ajusteQueCambia(herramienta, entrada, cwd, env, partir, conPunto = false) {
  const lista = protegidos(env);
  const casa = casaDe(env);
  if (/^(?:Edit|Write|MultiEdit|NotebookEdit)$/.test(herramienta)) {
    const f = entrada?.file_path ?? entrada?.notebook_path;
    return typeof f === "string" && f ? rutas(f, casa, [cwd], env).map((r) => tocaA(r, lista)).find(Boolean) ?? null : null;
  }
  if (!/^(?:Bash|PowerShell)$/.test(herramienta) || typeof entrada?.command !== "string") return null;
  return enComando(entrada.command, { powershell: herramienta === "PowerShell", conPunto, lista, casa, cwd, env, partir }, { home: casa, otraConfig: false, nivel: 0 });
}

/**
 * Lo mismo, en un comando. `lista` y `casa` son siempre las de verdad; `home` es la casa de quien lo corre, que puede ser una de prueba
 * (`HOME=/tmp/x bash -c '…'`), y null si no se sabe cuál es.
 */
function enComando(comando, fijo, { home, otraConfig: configDeAntes, nivel }) {
  const { powershell, lista, casa, cwd, env, partir } = fijo;
  const { texto: sinCuerpos, codigos } = sinHeredocs(sinComentarios(comando, powershell).replace(/>\||>&(?![\d-])/g, ">"), true);
  const texto = marcarLoQueCorren(sinCuerpos, codigos, powershell);
  const adentro = (command, suya, otraConfig, ps = false, suPunto = false) =>
    nivel < 4 ? enComando(command, { ...fijo, powershell: ps, conPunto: fijo.conPunto || suPunto }, { home: suya, otraConfig, nivel: nivel + 1 }) : null;
  const conPunto = fijo.conPunto || powershell || /\bdotglob\b|glob_?dots/i.test(comando);
  const vistos = new Set();
  const elCodigo = (n, suya, otraConfig, carpetas) => {
    vistos.add(n);
    const { shell, cuerpo, alArmar, powershell: ps, conPunto: suPunto } = codigos[n];
    if (alArmar) suya = home; // lo corre la terminal, antes de que arranque el programa
    return shell ? adentro(cuerpo, suya, otraConfig, ps, suPunto) : escribeElCodigo(cuerpo, suya, carpetas, env, lista);
  };
  // Afuera de los programas, `home` cambia con `HOME=/tmp/prueba; …` y `export HOME=…`.
  const homeAlEmpezar = home;
  const grupos = partir(texto, home ?? "/nonexistent", powershell);
  for (const { args: conMarcas, carpetas } of grupos) {
    const palabras = conMarcas.filter((p) => !MARCA_CODIGO.test(p));
    const suyos = conMarcas.map((p) => Number(MARCA_CODIGO.exec(p)?.[1] ?? -1)).filter((n) => codigos[n]);
    const todos = powershell ? palabras.map((p) => p.replaceAll("\\", "/")) : palabras;
    const ver = (t, borra) => rutas(t, home, carpetas, env).map((r) => tocaA(r, lista, borra, conPunto)).find(Boolean) ?? null;
    let que = null;
    for (let i = 0; i < todos.length - 1 && !que; i++) if (todos[i] === ">" && todos[i + 1] !== ">") que = ver(todos[i + 1]);
    que ??= suyos.filter((n) => codigos[n].alArmar).map((n) => elCodigo(n, home, configDeAntes, carpetas)).find(Boolean);
    if (que) return que;

    let i = 0;
    let suya = home; // la casa de ESTE programa: `HOME=/tmp/prueba claude mcp add …`
    let otraConfig = configDeAntes;
    for (; i < todos.length; i++) {
      const asignada = ASIGNACION.exec(todos[i]);
      if (asignada) {
        const valor = rutas(asignada[2], home, carpetas, env)[0] ?? null;
        if (asignada[1] === "HOME") suya = valor;
        if (/^(?:CLAUDE_CONFIG_DIR|CODEX_HOME)$/.test(asignada[1]) && valor !== path.join(casa, ".claude") && valor !== env[asignada[1]]) otraConfig = true;
      } else if (!(PREVIAS.test(todos[i]) || ENVOLTORIO.test(nombre(todos[i])) || (i > 0 && /^(?:-|\d+[smh]?$)/.test(todos[i])))) break;
    }
    if (i >= todos.length) {
      home = suya;
      continue;
    }
    que = suyos.filter((n) => !vistos.has(n)).map((n) => elCodigo(n, suya, otraConfig, carpetas)).find(Boolean);
    if (que) return que;
    const programa = nombre(todos[i]);
    const args = todos.slice(i + 1);
    if (programa === "export") {
      for (const a of args) if (a.startsWith("HOME=")) home = rutas(a.slice(5), home, carpetas, env)[0] ?? null;
      continue;
    }
    const sueltos = args.filter((a) => !a.startsWith("-"));
    const enLugar = (programa === "sed" && args.some((a) => /^(?:-[a-zA-Z]*i|--in-place)/.test(a))) || (programa === "perl" && args.some((a) => /^-[a-zA-Z]*i/.test(a))) || (/awk$/.test(programa) && args.includes("inplace"));
    if (CAMBIA.test(programa) || enLugar) que = sueltos.map((a) => ver(a)).find(Boolean);
    else if (SACA.test(programa)) que = sueltos.map((a) => ver(a, true)).find(Boolean);
    else if (COPIA.test(programa) || MUEVE.test(programa)) {
      const t = args.findIndex((a) => /^(?:-t|--target-directory|-destination)$/i.test(a));
      const pegado = args.map((a) => /^--target-directory=([^]+)$/.exec(a)?.[1]).find(Boolean);
      const destino = pegado ?? (t >= 0 ? args[t + 1] : sueltos.length > 1 ? sueltos.at(-1) : undefined);
      if (MUEVE.test(programa)) que = sueltos.filter((a) => a !== destino).map((a) => ver(a, true)).find(Boolean);
      if (destino && !que) {
        que = ver(destino);
        // `mv tmp/* ~`: en la casa hay de todo, y no se sabe qué trae el comodín.
        const enLaCasa = rutas(destino, home, carpetas, env).some((r) => dentro(casa, r));
        for (const o of que ? [] : sueltos.filter((a) => a !== destino)) {
          // `cp x/settings.json ~/.claude/` cae en `~/.claude/settings.json`; `cp -r x/. ~/.claude` puede pisar todo.
          if (enLaCasa && /[*?]|(?:^|[/\\])\.?$/.test(o)) continue;
          que = /(?:[/\\]|^)(?:\.|\*)?$/.test(o) ? ver(destino, true) : ver(`${destino}/${path.win32.basename(o)}`);
          if (que) break;
        }
      }
    } else if (programa === "dd") que = args.map((a) => /^of=([^]+)$/.exec(a)?.[1]).filter(Boolean).map((a) => ver(a)).find(Boolean);
    else if (programa === "curl" || programa === "wget") {
      const o = args.findIndex((a) => /^(?:-[a-zA-Z]*[oO]|--output|--output-document)$/.test(a));
      if (o >= 0 && args[o + 1]) que = ver(args[o + 1]);
    } else if (programa === "find" && args.some((a) => a === "-delete" || (/^-(?:exec|execdir|ok)$/.test(a) && args.some((b) => SACA.test(nombre(b)) || MUEVE.test(nombre(b)) || CAMBIA.test(nombre(b)))))) que = ver(args[0] ?? "");
    else if (SHELL.test(programa)) que = args.filter((a) => /\s/.test(a)).map((a) => adentro(a, suya, otraConfig, false, ES_POWERSHELL.test(programa))).find(Boolean);
    else if (INTERPRETE.test(programa)) que = args.filter((a) => /[(\s]/.test(a)).map((a) => escribeElCodigo(a, suya, carpetas, env, lista)).find(Boolean);
    else if (Object.hasOwn(CLI, programa) && suya === casa && !otraConfig && CLI[programa].test(sueltos.join(" "))) que = `${programa} ${sueltos.slice(0, 2).join(" ")}`;
    if (que) return que;
  }
  for (let n = 0; n < codigos.length; n++) {
    const que = vistos.has(n) ? null : elCodigo(n, home, configDeAntes, [cwd]);
    if (que) return que;
  }
  if (!grupos.cortado) return null;
  // No se pudo leer hasta el final (comillas anidadas): si nombra un ajuste, cuenta como que lo cambia.
  const palabras = texto.split(/[\s'"\x60;&|()<>=]+/).filter(Boolean);
  const borra = palabras.some((p) => SACA.test(nombre(p)) || MUEVE.test(nombre(p)));
  const carpetas = [cwd, ...palabras.flatMap((p, i) => (/^(?:cd|pushd|set-location|sl)$/i.test(palabras[i - 1] ?? "") ? rutas(p, homeAlEmpezar, [cwd], env) : []))].slice(0, 16);
  for (const [i, p] of palabras.entries()) {
    const que = rutas(p, homeAlEmpezar, carpetas, env).map((r) => tocaA(r, lista, borra, conPunto)).find(Boolean);
    if (que) return que;
    const programa = nombre(p);
    const args = palabras.slice(i + 1, i + 4).filter((a) => !a.startsWith("-")).join(" ");
    if (Object.hasOwn(CLI, programa) && homeAlEmpezar === casa && !configDeAntes && CLI[programa].test(args)) return `${programa} ${args.split(" ").slice(0, 2).join(" ")}`;
  }
  return null;
}

/** Cómo se le nombra a la persona: `~/.claude/settings.json`. */
export const aLaVista = (que, env) => {
  const casa = casaDe(env);
  return path.isAbsolute(que) && dentro(que, casa) ? `~${que.slice(casa.length)}` : que;
};

/**
 * En `bypassPermissions`, Claude Code no pregunta nada sobre sus rutas protegidas (`.claude`, `.git`, `.bashrc`…): se come el `ask` de un hook y
 * corre (probado con 2.1.354). En `auto` (los líderes que abre el MCP de Trama) no: si su clasificador lo deja, le pregunta a la persona, y si no,
 * no corre (probado con la misma versión). Ante la duda, cualquier nombre con punto que no sea de otro programa cuenta como una.
 */
const DE_OTRO = /[\\/](?:\.codex|\.gemini|opencode|trama)[\\/]/;
/** El nombre solo no alcanza: una cuenta agregada vive en `~/.config/trama/cuentas/<id>`, y el usuario del sistema puede llamarse «trama». */
const esDeOtro = (que, env) => !protegidos(env).deClaude.has(que) && DE_OTRO.test(que);
const PROTEGE_CLAUDE = /(?<![\w.*)\]}])\.(?!codex\b|gemini\b|config[\\/](?:trama|opencode)\b|local[\\/])[a-z]|bunfig|lefthook|wrapper\.properties|pyrightconfig|remote-settings|CLAUDE_CONFIG_DIR/i;
const noPreguntaria = (que, entrada, env) => (path.isAbsolute(que) && !esDeOtro(que, env)) || PROTEGE_CLAUDE.test(entrada.command ?? "");

/** Lo mismo sin las reglas a mano: ¿el archivo es de Claude Code, o el comando nombra una ruta de las que protege? */
function quizasDeClaude(entrada, cwd, env) {
  const f = entrada.file_path ?? entrada.notebook_path;
  if (typeof f !== "string") return PROTEGE_CLAUDE.test(entrada.command ?? "");
  const { deClaude } = protegidos(env);
  return rutas(f, casaDe(env), [typeof cwd === "string" && cwd ? cwd : process.cwd()], env).some((r) => !!tocaA(r, { archivos: [...deClaude], carpetas: [...deClaude] }));
}

/** ¿Puede ser el señuelo lo que pide un Read o un Grep? Mirarlo acá evita cargar todas las reglas en cada lectura. */
function quizasSenuelo(entrada, cwd, env) {
  let lista;
  try {
    lista = readFileSync(path.join(configDe(env), "senuelos"), "utf8").split(/\r?\n/).map((r) => r.trim()).filter(Boolean);
  } catch {
    return false; // no hay señuelos
  }
  const casa = casaDe(env);
  const suyos = new Set(lista.flatMap((r) => rutas(r, casa, [casa], env)).map((r) => comparable(real(r))));
  return JSON.stringify(entrada).includes("senuelo-") || [entrada.file_path, entrada.path].some((r) => typeof r === "string" && rutas(r, casa, [cwd], env).some((x) => suyos.has(comparable(real(x)))));
}

/**
 * Lo que hay que contestarle a Claude Code por esta llamada de un líder, o "": la pregunta a la persona si cambia los ajustes, el freno (y el aviso)
 * si toca un archivo señuelo. Un worker ya lo tiene en `latido`, y ahí es un no.
 */
export async function paraLider(doc, env = process.env) {
  if (env.PA_WORKER === "1" || typeof doc?.tool_name !== "string") return "";
  const sePierde = doc.permission_mode === "bypassPermissions"; // la pregunta, si es sobre una ruta que Claude Code protege
  const decir = (permissionDecision, permissionDecisionReason) => `${JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision, permissionDecisionReason } })}\n`;
  try {
    const cwd = typeof doc.cwd === "string" && doc.cwd ? doc.cwd : process.cwd();
    const entrada = doc.tool_input ?? {};
    if (/^(?:Read|Grep)$/.test(doc.tool_name) ? !quizasSenuelo(entrada, cwd, env) : !/^(?:Bash|PowerShell|Edit|Write|MultiEdit|NotebookEdit)$/.test(doc.tool_name)) return "";
    // Recién acá: guardias-worker.mjs carga este módulo.
    const { anotarSenuelo, separar, tocaSenuelo } = await import("./guardias-worker.mjs");
    const { mensaje } = await import("./reglas-worker.mjs");
    const grupos = typeof entrada.command === "string" ? separar(entrada.command, cwd, env, doc.tool_name === "PowerShell").map((g) => g.args) : [];
    if (tocaSenuelo("claude", doc.tool_name, entrada, cwd, env, grupos)) {
      anotarSenuelo(doc, env);
      return decir("deny", mensaje("claude", "senuelo"));
    }
    const que = ajusteQueCambia(doc.tool_name, entrada, cwd, env, (t, casa, ps) => separar(t, cwd, { ...env, HOME: casa }, ps));
    if (!que) return "";
    const frena = sePierde && noPreguntaria(que, entrada, env);
    return decir(frena ? "deny" : "ask", mensaje("claude", "ajustes", { que: aLaVista(que, env) }, frena ? "mensajeSinPreguntar" : "mensajeLider"));
  } catch (e) {
    // Sin poder revisar no se niega (la persona tiene que poder arreglarlo desde el mismo chat), pero tampoco pasa callado. Se niega sólo donde
    // la pregunta no le llegaría.
    const frena = sePierde && quizasDeClaude(doc.tool_input ?? {}, doc.cwd, env);
    return decir(frena ? "deny" : "ask", `Trama no pudo revisar si esto cambia los ajustes que limitan al agente (${e?.message ?? e}). Reinstalá Trama; mientras tanto, ${frena ? "que lo haga la persona, o que pase este chat a un modo que pregunte" : "decidí vos"}.`);
  }
}

// Suelto, como hook de las herramientas que editan. Lo de la terminal y las lecturas lo llama destructive-guard, que ya corre ahí: así un
// líder no arranca otro Node por cada comando.
if (process.argv[1] && real(process.argv[1]) === real(fileURLToPath(import.meta.url))) {
  let doc;
  try {
    doc = JSON.parse(readFileSync(0, "utf8"));
  } catch {} // una entrada rota la frena destructive-guard, si es de la terminal
  // Sin `await` acá: guardias-worker.mjs importa este archivo, y se esperarían uno al otro.
  void paraLider(doc).then((t) => process.stdout.write(t));
}
