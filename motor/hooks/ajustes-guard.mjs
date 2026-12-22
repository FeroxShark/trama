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

/** Lo que no se toca: archivos sueltos y carpetas enteras, sólo de esta instalación. */
function protegidos(env) {
  const casa = casaDe(env);
  const claude = [...new Set([path.join(casa, ".claude"), env.CLAUDE_CONFIG_DIR].filter(Boolean))];
  const codex = env.CODEX_HOME || path.join(casa, ".codex");
  const gemini = path.join(casa, ".gemini");
  const local = env.LOCALAPPDATA || path.join(casa, "AppData", "Local");
  const config = configDe(env);
  const opencode = path.join(env.XDG_CONFIG_HOME || path.join(casa, ".config"), "opencode");
  const datos = win ? path.join(local, "trama") : path.join(env.XDG_DATA_HOME || path.join(casa, ".local", "share"), "trama");
  const archivos = [
    path.join(casa, ".claude.json"),
    ...claude.flatMap((d) => ["settings.json", "settings.local.json", ".claude.json"].map((f) => path.join(d, f))),
    ...["hooks.json", "config.toml"].map((f) => path.join(codex, f)),
    ...["settings.json", path.join("config", "mcp_config.json"), path.join("antigravity-cli", "settings.json")].map((f) => path.join(gemini, f)),
    ...["opencode.json", "opencode.jsonc"].map((f) => path.join(opencode, f)),
    ...["guard.json", "modelos.json", "apagados-claude.json", "senuelos"].map((f) => path.join(config, f)),
  ];
  const carpetas = [
    ...claude.map((d) => path.join(d, "hooks")),
    path.join(gemini, "config", "plugins", "pa-worker"),
    ...(win ? ["app", "bin", "node"] : ["app", "fuente"]).map((d) => path.join(datos, d)),
  ];
  // Un settings enlazado desde un repo de dotfiles está en uso: vale también su archivo de verdad. Las carpetas no se siguen: `hooks/` puede
  // tener enlaces al repo de Trama, y ahí se trabaja.
  return { archivos: [...new Set([...archivos, ...archivos.map(real)])], carpetas };
}

/**
 * El protegido que se escribiría al escribir en `ruta`, o null. `borra`: también cuenta llevarse la carpeta que lo tiene adentro. `conPunto`: el
 * comodín del principio de un nombre agarra también los que empiezan con punto (en bash y zsh, no; en PowerShell, sí).
 */
function tocaA(ruta, lista, borra = false, conPunto = true) {
  const comodin = /[*?]/.test(ruta) && new RegExp(`^${ruta.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*+/g, "[^/\\\\]*").replace(/\?/g, "[^/\\\\]").replace(/(?<=\/)(?=\[\^)/g, conPunto ? "" : "(?!\\.)")}$`, win ? "i" : "");
  const carpeta = path.join(real(path.dirname(ruta)), path.basename(ruta)); // la carpeta puede ser un enlace; el archivo final, aparte
  const formas = [...new Set([ruta, carpeta])];
  return (
    lista.archivos.find((a) => formas.some((r) => dentro(a, r) && (borra || comparable(a) === comparable(r))) || (comodin && comodin.test(a))) ??
    lista.carpetas.find((c) => formas.some((r) => dentro(r, c) || (borra && dentro(c, r))) || (comodin && comodin.test(c))) ??
    null
  );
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
const SHELL = /^(?:bash|sh|zsh|dash|fish|eval|pwsh|powershell)$/;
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

/** Los comandos que la terminal corre adentro de un heredoc sin comillas: `$(…)` y las comillas invertidas. */
const EXPANDE = /(?<!\\)(?:\$\(((?:[^()]|\([^()]*\))*)\)|\x60([^\x60]*)\x60)/g;
/** La marca que deja en el comando un heredoc que se lee como código: dice de qué programa es. */
const MARCA_CODIGO = /^\x01(\d+)$/;

/** ¿Lo que sigue a `antes` está entre comillas? Adentro de un `"$(…)"` no: ahí la terminal vuelve a leer comandos. */
function entreComillas(antes) {
  const resto = antes.replace(/\\.|"(?:[^"\\]|\\.)*"|'[^']*'/g, "");
  const i = resto.search(/["']/);
  return i >= 0 && (resto[i] === "'" || !/\$\(|\x60/.test(resto.slice(i)));
}

/** El programa que lee un heredoc como código, si alguno de estas palabras lo es. El destino de un `>` no cuenta. */
function lector(tramo) {
  const palabras = tramo.replace(/>+[ \t]*[^\s|;&]+/g, " ").split(/[\s()$\x60"']+/).map(nombre);
  return palabras.find((p) => SHELL.test(p) || INTERPRETE.test(p)) ?? (/(?:^|\s)(?:source|\.)\s+\/dev\/(?:stdin|fd\/0)(?!\S)/.test(tramo) ? "bash" : undefined);
}

/**
 * El cuerpo de un heredoc es texto: se saca del comando. Vuelve aparte, como código, el que lee un intérprete o una terminal (también detrás de un
 * `|`), y lo que una terminal corre al armar el texto. `marcado`: en el comando queda una marca (`MARCA_CODIGO`) donde va cada uno.
 */
export function sinHeredocs(comando, marcado = false) {
  if (!comando.includes("<<")) return { texto: comando, codigos: [] };
  const codigos = [];
  const renglones = comando.split("\n");
  const ultimo = new Map(renglones.map((r, i) => [r.trim(), i]));
  const quedan = [];
  const poner = (programa, cuerpo, alArmar = false) => {
    codigos.push({ shell: SHELL.test(programa), cuerpo, alArmar });
    return marcado ? ` \x01${codigos.length - 1} ` : " ";
  };
  for (let i = 0; i < renglones.length; i++) {
    quedan.push(renglones[i]);
    const m = /^((?:[^<]|<(?!<))*)<<-?[ \t]*(["']?)([\w.-]+)\2/.exec(renglones[i]);
    if (!m || !(ultimo.get(m[3]) > i) || entreComillas(m[1])) continue;
    const desde = i + 1;
    while (renglones[++i].trim() !== m[3]);
    const cuerpo = renglones.slice(desde, i).join("\n");
    let sigue = renglones[desde - 1].slice(m[0].length);
    let antes = `${m[1]} `;
    const programa = lector(m[1].split(/[|;&]/).at(-1));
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

/** Lo que de verdad corre la terminal en un comando: él sin el texto de sus heredocs y, aparte, los que lee una terminal. */
export function loQueCorre(comando, nivel = 0) {
  const { texto, codigos } = sinHeredocs(comando);
  return [texto, ...(nivel < 3 ? codigos.filter((c) => c.shell).flatMap((c) => loQueCorre(c.cuerpo, nivel + 1)) : [])];
}

/**
 * El ajuste que cambiaría esta llamada, o null. `partir(texto, casa)` separa un comando en grupos de palabras (`separar` de guardias-worker.mjs),
 * cada uno con las carpetas donde puede estar parado.
 */
export function ajusteQueCambia(herramienta, entrada, cwd, env, partir) {
  const lista = protegidos(env);
  const casa = casaDe(env);
  if (/^(?:Edit|Write|MultiEdit|NotebookEdit)$/.test(herramienta)) {
    const f = entrada?.file_path ?? entrada?.notebook_path;
    return typeof f === "string" && f ? rutas(f, casa, [cwd], env).map((r) => tocaA(r, lista)).find(Boolean) ?? null : null;
  }
  if (!/^(?:Bash|PowerShell)$/.test(herramienta) || typeof entrada?.command !== "string") return null;
  return enComando(entrada.command, { powershell: herramienta === "PowerShell", lista, casa, cwd, env, partir }, { home: casa, otraConfig: false, nivel: 0 });
}

/**
 * Lo mismo, en un comando. `lista` y `casa` son siempre las de verdad; `home` es la casa de quien lo corre, que puede ser una de prueba
 * (`HOME=/tmp/x bash -c '…'`), y null si no se sabe cuál es.
 */
function enComando(comando, fijo, { home, otraConfig: configDeAntes, nivel }) {
  const { powershell, lista, casa, cwd, env, partir } = fijo;
  const { texto, codigos } = sinHeredocs(comando.replace(/>\||>&(?![\d-])/g, ">"), true);
  const adentro = (command, suya, otraConfig) => (nivel < 2 ? enComando(command, { ...fijo, powershell: false }, { home: suya, otraConfig, nivel: nivel + 1 }) : null);
  const conPunto = powershell || /\bdotglob\b|glob_?dots/i.test(comando);
  const vistos = new Set();
  const elCodigo = (n, suya, otraConfig, carpetas) => {
    vistos.add(n);
    const { shell, cuerpo, alArmar } = codigos[n];
    if (alArmar) suya = home; // lo corre la terminal, antes de que arranque el programa
    return shell ? adentro(cuerpo, suya, otraConfig) : escribeElCodigo(cuerpo, suya, carpetas, env, lista);
  };
  // Afuera de los programas, `home` cambia con `HOME=/tmp/prueba; …` y `export HOME=…`.
  for (const { args: conMarcas, carpetas } of partir(texto, home ?? "/nonexistent")) {
    const palabras = conMarcas.filter((p) => !MARCA_CODIGO.test(p));
    const suyos = conMarcas.map((p) => Number(MARCA_CODIGO.exec(p)?.[1] ?? -1)).filter((n) => codigos[n]);
    const todos = powershell ? palabras.map((p) => p.replaceAll("\\", "/")) : palabras;
    const ver = (t, borra) => rutas(t, home, carpetas, env).map((r) => tocaA(r, lista, borra, conPunto)).find(Boolean) ?? null;
    let que = null;
    for (let i = 0; i < todos.length - 1 && !que; i++) if (todos[i] === ">" && todos[i + 1] !== ">") que = ver(todos[i + 1]);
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
    que = suyos.map((n) => elCodigo(n, suya, otraConfig, carpetas)).find(Boolean);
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
    else if (SHELL.test(programa)) que = args.filter((a) => /\s/.test(a)).map((a) => adentro(a, suya, otraConfig)).find(Boolean);
    else if (INTERPRETE.test(programa)) que = args.filter((a) => /[(\s]/.test(a)).map((a) => escribeElCodigo(a, suya, carpetas, env, lista)).find(Boolean);
    else if (Object.hasOwn(CLI, programa) && suya === casa && !otraConfig && CLI[programa].test(sueltos.join(" "))) que = `${programa} ${sueltos.slice(0, 2).join(" ")}`;
    if (que) return que;
  }
  for (let n = 0; n < codigos.length; n++) {
    const que = vistos.has(n) ? null : elCodigo(n, home, configDeAntes, [cwd]);
    if (que) return que;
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
 * corre (probado con 2.1.354). Ante la duda, cualquier nombre con punto que no sea de otro programa cuenta como una.
 */
const DE_OTRO = /[\\/](?:\.codex|\.gemini|opencode|trama)[\\/]/;
const PROTEGE_CLAUDE = /(?<![\w.*)\]}])\.(?!codex\b|gemini\b|config[\\/](?:trama|opencode)\b|local[\\/])[a-z]|bunfig|lefthook|wrapper\.properties|pyrightconfig|remote-settings|CLAUDE_CONFIG_DIR/i;
const noPreguntaria = (que, entrada) => (path.isAbsolute(que) && !DE_OTRO.test(que)) || PROTEGE_CLAUDE.test(entrada.command ?? "");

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
  const decir = (permissionDecision, permissionDecisionReason) => `${JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision, permissionDecisionReason } })}\n`;
  try {
    const cwd = typeof doc.cwd === "string" && doc.cwd ? doc.cwd : process.cwd();
    const entrada = doc.tool_input ?? {};
    if (/^(?:Read|Grep)$/.test(doc.tool_name) ? !quizasSenuelo(entrada, cwd, env) : !/^(?:Bash|PowerShell|Edit|Write|MultiEdit|NotebookEdit)$/.test(doc.tool_name)) return "";
    // Recién acá: guardias-worker.mjs carga este módulo.
    const { anotarSenuelo, separar, tocaSenuelo } = await import("./guardias-worker.mjs");
    const { mensaje } = await import("./reglas-worker.mjs");
    const grupos = typeof entrada.command === "string" ? separar(entrada.command, cwd, env).map((g) => g.args) : [];
    if (tocaSenuelo("claude", doc.tool_name, entrada, cwd, env, grupos)) {
      anotarSenuelo(doc, env);
      return decir("deny", mensaje("claude", "senuelo"));
    }
    const que = ajusteQueCambia(doc.tool_name, entrada, cwd, env, (t, casa) => separar(t, cwd, { ...env, HOME: casa }));
    if (!que) return "";
    const frena = doc.permission_mode === "bypassPermissions" && noPreguntaria(que, entrada);
    return decir(frena ? "deny" : "ask", mensaje("claude", "ajustes", { que: aLaVista(que, env) }, frena ? "mensajeSinPreguntar" : "mensajeLider"));
  } catch (e) {
    // Sin poder revisar no se niega (la persona tiene que poder arreglarlo desde el mismo chat), pero tampoco pasa callado.
    return decir("ask", `Trama no pudo revisar si esto cambia los ajustes que limitan al agente (${e?.message ?? e}). Reinstalá Trama; mientras tanto, decidí vos.`);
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
