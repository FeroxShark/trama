#!/usr/bin/env node
// agy-pa.mjs <pre|post|inv> — hooks de agy (Antigravity CLI) para los workers Gemini de `pa`. Port a Node (sin jq, sin bash) de
// agy-pa.sh: mismo JSON por stdin (camelCase, `toolCall.name`/`toolCall.args`), misma salida (`{"decision":"deny","reason":…}`)
// y mismo código. Traduce y llama a LAS MISMAS guardias que un worker Claude: destructive-guard (siempre) y latido (sólo en un
// worker de pa: pa exporta PA_AGY_HB). Desde 2026-12-09 un worker Gemini tiene las mismas capacidades que uno Claude: lee,
// escribe y usa la red fuera del worktree. Se quedan: destructive-guard, la allowlist de herramientas, nada de `git push`, nada
// de publicar paquetes (npm/pnpm/yarn/cargo/twine publish|upload), nada de cambiar de rama / merge / reset --hard / worktrees,
// y nada de tocar el árbol principal del proyecto (PA_AGY_PPAL).
//
// Un hook que falla (exit != 0, JSON roto, timeout) hace FALLAR la herramienta en agy: cerrado por defecto. Sin nada que
// decir, PreToolUse no imprime NADA (`{}` sin "decision" agy lo toma como deny). Los porqués largos viven en agy-pa.sh.
import { spawnSync } from "node:child_process";
import { readFileSync, realpathSync, writeSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const env = process.env;
const fase = process.argv[2] || "pre";
const aqui = path.dirname(fileURLToPath(import.meta.url));
const GUARD = env.PA_AGY_GUARD || path.join(aqui, "destructive-guard.mjs");
const LATIDO = env.PA_AGY_LATIDO || path.join(aqui, "latido.mjs");

function leerStdin() {
  try {
    return readFileSync(0, "utf8");
  } catch {
    return "";
  }
}
const entrada = leerStdin().replace(/\n+$/, "");
let doc;
try {
  doc = JSON.parse(entrada);
} catch {
  doc = undefined;
}

function escribir(fd, texto) {
  const buf = Buffer.from(texto);
  let off = 0;
  let intentos = 0;
  while (off < buf.length && intentos < 2000) {
    try {
      off += writeSync(fd, buf, off);
    } catch (e) {
      if (e.code !== "EAGAIN") return;
      intentos++;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5);
    }
  }
}
const nada = () => process.exit(0); // PreToolUse sin opinión: salida vacía
const decir = (obj) => escribir(1, `${JSON.stringify(obj)}\n`);
const negar = (razon) => {
  decir({ decision: "deny", reason: razon });
  process.exit(0);
};

const sinFinales = (s) => s.replace(/\n+$/, "");
function ruta(o, ...claves) {
  for (const k of claves) {
    if (o === null || o === undefined) return null;
    if (typeof o !== "object" || Array.isArray(o)) throw new Error("jq");
    o = Object.hasOwn(o, k) ? o[k] : null;
  }
  return o === undefined ? null : o;
}
/** `jq -r "<ruta> // empty"` dentro de `$(...)`. */
function campo(...claves) {
  if (doc === undefined) return "";
  let v;
  try {
    v = ruta(doc, ...claves);
  } catch {
    return "";
  }
  if (v === null || v === false) return "";
  if (typeof v === "string") return sinFinales(v);
  if (typeof v === "object") return sinFinales(JSON.stringify(v, null, 2));
  return String(v);
}

const plat = env.PA_AGY_PLAT || process.platform;
const win = plat === "win32";
const worker = !!env.PA_AGY_HB;
// agy nuevo: read_file/write_file/edit_file (parámetro `Path`) en vez de view_file/write_to_file/replace_file_content, y `bash`
// como alias de run_command (mismo `CommandLine`). Se normaliza a los nombres de siempre para que valgan todas las guardias.
const ALIAS = { read_file: "view_file", write_file: "write_to_file", edit_file: "replace_file_content", bash: "run_command" };
const herramientaCruda = campo("toolCall", "name");
const herramienta = Object.hasOwn(ALIAS, herramientaCruda) ? ALIAS[herramientaCruda] : herramientaCruda;
const cmd = campo("toolCall", "args", "CommandLine");

/** Corre una guardia (.mjs con node, lo demás con bash). Devuelve {status, signal, error, stdout, stderr}. */
function correrHook(archivo, args, input) {
  const [programa, base] = archivo.endsWith(".mjs") ? [process.execPath, [archivo]] : ["bash", [archivo]];
  const r = spawnSync(programa, [...base, ...args], { input, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
  return { status: r.status, signal: r.signal ?? null, error: r.error ?? null, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
}

// --- PostInvocation: tope de turnos -----------------------------------------------------------
if (fase === "inv") {
  if (!worker) {
    escribir(1, "{}\n");
    process.exit(0);
  }
  const n = campo("invocationNum");
  if (!/^[1-9][0-9]*$/.test(env.PA_MAX_TURNS ?? "") || !/^[0-9]+$/.test(n)) {
    escribir(1, "{}\n");
    process.exit(0);
  }
  const quedan = parseInt(env.PA_MAX_TURNS, 10) - parseInt(n, 10);
  if (quedan < 0) decir({ terminationBehavior: "terminate" });
  else if (quedan <= 5) {
    decir({
      injectSteps: [
        {
          ephemeralMessage: `AVISO DEL ORQUESTADOR: te quedan como mucho ${quedan} turnos. Commiteá lo que hiciste (archivo por archivo) y respondé YA con RESULTADO/ARCHIVOS/DECISION, aunque falte algo: decilo en DECISION.`,
        },
      ],
    });
  } else escribir(1, "{}\n");
  process.exit(0);
}

// El JSON que esperan los hooks de Claude. run_command es Bash; el timeout va puesto porque en agy no existe el corte a los
// 120 s que la guardia de timeout de latido previene.
let archivo = campo("toolCall", "args", "TargetFile");
if (!archivo) archivo = campo("toolCall", "args", "AbsolutePath");
if (!archivo) archivo = campo("toolCall", "args", "Path");
const NOMBRES = {
  run_command: "Bash",
  write_to_file: "Write",
  replace_file_content: "Edit",
  multi_replace_file_content: "Edit",
  sed_file: "Edit",
  notebook_edit: "Edit",
  view_file: "Read",
  grep_search: "Grep",
  find_by_name: "Glob",
  list_dir: "Glob",
  search_web: "WebSearch",
  read_url_content: "WebFetch",
};
const nombre = Object.hasOwn(NOMBRES, herramienta) ? NOMBRES[herramienta] : herramienta;
const claudeJson = JSON.stringify({
  tool_name: nombre,
  tool_input: { ...(cmd !== "" ? { command: cmd, timeout: 600000 } : {}), ...(archivo !== "" ? { file_path: archivo } : {}) },
});

if (fase === "post") {
  if (worker) correrHook(LATIDO, [env.PA_AGY_HB, "post"], claudeJson);
  escribir(1, "{}\n");
  process.exit(0);
}

// --- PreToolUse ------------------------------------------------------------------------------
if (herramienta === "run_command" && cmd) {
  const g = correrHook(GUARD, [], claudeJson);
  if (g.status === 2) negar(sinFinales(g.stderr) || "BLOQUEADO por destructive-guard.");
  if (g.error || g.signal || g.status !== 0) {
    const det = sinFinales(g.stderr) || g.error?.message || (g.signal ? `señal ${g.signal}` : `código ${g.status}`);
    negar(`BLOQUEADO: falló destructive-guard (${path.basename(GUARD)}): ${det}`);
  }
}
if (!worker) nada();

const leer = env.PA_AGY_MODO === "leer";

// Allowlist de herramientas: lo que no está acá no corre. Internet (search_web = WebSearch, read_url_content = WebFetch) vale en
// --leer y en un escritor, igual que en un worker Claude.
const lectura = "view_file|list_dir|find_by_name|grep_search|run_command|command_status|wait|wait_5_seconds|finish";
const escritura = "write_to_file|replace_file_content|multi_replace_file_content|sed_file|notebook_edit|send_command_input|manage_task";
const web = "search_web|read_url_content";
if (leer) {
  if (!new RegExp(`^(${lectura}|${web})$`).test(herramienta)) {
    negar(`BLOQUEADO: estás en modo LECTURA (pa --leer): '${herramientaCruda}' no está permitida. Para leer: view_file, list_dir, find_by_name, grep_search, y run_command sólo con git de lectura. Para internet: search_web y read_url_content.`);
  }
} else if (!new RegExp(`^(${lectura}|${escritura}|${web})$`).test(herramienta)) {
  negar(`BLOQUEADO: '${herramientaCruda}' no está permitida en un worker de pa (ni navegador, ni MCP, ni subagentes, ni mensajes, ni tareas programadas). Hacé el trabajo con los archivos y la terminal; si de verdad hace falta, decilo en DECISION.`);
}

// --- Árbol principal: un worker no lo toca (ni escribe en él ni lo usa como Cwd) --------------
const posix = (p) => p.replaceAll("\\", "/");
const normCmp = (p) => (win ? p.toLowerCase() : p);
const esWinAbs = (p) => /^[A-Za-z]:/.test(posix(p));
const esAbsoluta = (p) => (win ? posix(p).startsWith("/") || esWinAbs(p) : p.startsWith("/"));
const igual = (a, b) => normCmp(a) === normCmp(b);
const dentro = (a, b) => {
  const x = normCmp(a);
  const y = normCmp(b);
  if (!y) return false;
  return x === y || x.startsWith(y.endsWith("/") ? y : `${y}/`);
};
/** `realpath -ms`: ruta absoluta normalizada sin resolver symlinks ni exigir que exista. */
function lex(p) {
  if (!win) {
    const abs = p.startsWith("/") ? p : path.posix.resolve(posix(process.cwd()), p);
    const r = path.posix.normalize(abs);
    return r.length > 1 && r.endsWith("/") ? r.slice(0, -1) : r;
  }
  let s = posix(p);
  if (/^\/\/\?\/[A-Za-z]:\//.test(s)) s = s.slice(4);
  else if (/^\/\/\?\/UNC\//i.test(s)) s = `//${s.slice(8)}`;
  let r;
  if (/^[A-Za-z]:$/.test(s)) {
    r = `${s}/`;
  } else if (/^[A-Za-z]:\//.test(s)) {
    const norm = path.posix.normalize(s.slice(2));
    r = `${s.slice(0, 2)}${norm.startsWith("/") ? norm : `/${norm}`}`;
  } else if (s.startsWith("//")) {
    r = posix(path.win32.normalize(s));
  } else if (s.startsWith("/")) {
    r = path.posix.normalize(s);
  } else {
    const base = env.PA_AGY_CWD || (process.platform === "win32" ? process.cwd() : esWinAbs(env.PA_AGY_RAIZ || "") ? env.PA_AGY_RAIZ : "C:\\");
    r = posix(path.win32.resolve(base, s));
  }
  return r.length > 1 && r.endsWith("/") && !/^[A-Za-z]:\/$/.test(r) ? r.slice(0, -1) : r;
}
/** `realpath -m`: resuelve los symlinks de lo que existe y deja el resto como está. */
function realpathM(p) {
  const abs = lex(p);
  if (win) {
    // En tests con PA_AGY_PLAT=win32 desde Linux o rutas POSIX sintéticas (/tmp/...), no tocar realpathSync del host.
    if (process.platform !== "win32" || (abs.startsWith("/") && !abs.startsWith("//"))) return abs;
    let resto = "";
    let actual = abs;
    for (;;) {
      try {
        return posix(path.win32.join(posix(realpathSync(actual)), resto));
      } catch {
        const padre = posix(path.win32.dirname(actual));
        if (normCmp(padre) === normCmp(actual)) return abs;
        resto = posix(path.win32.join(path.win32.basename(actual), resto));
        actual = padre;
      }
    }
  }
  if (process.platform === "win32") return abs;
  let resto = "";
  let actual = abs;
  for (;;) {
    try {
      return posix(path.posix.join(posix(realpathSync(actual)), resto)) || "/";
    } catch {
      const padre = path.posix.dirname(actual);
      if (padre === actual) return abs;
      resto = path.posix.join(path.posix.basename(actual), resto);
      actual = padre;
    }
  }
}
/** %VAR% y $env:VAR de Windows con el entorno del hook (sólo para saber a dónde apunta una escritura). */
function expandirWin(s) {
  return s
    .replace(/%([A-Za-z_][A-Za-z0-9_]*)%/g, (m, v) => (env[v] ? posix(env[v]) : m))
    .replace(/\$env:([A-Za-z_][A-Za-z0-9_]*)/gi, (m, v) => (env[v] ? posix(env[v]) : m));
}

const raizN = lex(env.PA_AGY_RAIZ || "/nonexistent");
const raizReal = realpathM(env.PA_AGY_RAIZ || "/nonexistent");
const ppal = env.PA_AGY_PPAL || "";
// El árbol principal sólo cuenta si es otro que el worktree (un worker corrido en el principal no se bloquea a sí mismo).
const hayPpal = !!ppal && !igual(lex(ppal), raizN);
const ppalReal = hayPpal ? realpathM(ppal) : "";
/** true si la ruta cae dentro del árbol principal y no dentro del worktree. */
const enPpal = (p) => hayPpal && dentro(p, ppalReal) && !dentro(p, raizReal);

let cwd = raizN;
if (worker) {
  let cwdPedido = campo("toolCall", "args", "Cwd");
  if (cwdPedido.startsWith('"')) cwdPedido = cwdPedido.slice(1);
  if (cwdPedido.endsWith('"')) cwdPedido = cwdPedido.slice(0, -1);
  if (cwdPedido) {
    const x = win ? expandirWin(posix(cwdPedido)) : cwdPedido;
    cwd = lex(esAbsoluta(x) ? x : `${raizN}/${x}`);
    if (enPpal(realpathM(cwd))) negar(`BLOQUEADO: '${cwdPedido}' es el tree principal del proyecto: no se toca desde un worker. Trabajá en tu worktree (${env.PA_AGY_RAIZ || ""}).`);
  }
}

// Escrituras: no al árbol principal. Dentro del worktree, /tmp y fuera de él sí.
if (nombre === "Write" || nombre === "Edit") {
  if (!archivo) negar(`BLOQUEADO: no se pudo saber qué archivo escribe '${herramientaCruda}'.`);
  if (hayPpal) {
    const archExp = win ? expandirWin(posix(archivo)) : archivo;
    const archAbs = esAbsoluta(archExp) ? archExp : `${cwd}/${archExp}`;
    if (enPpal(realpathM(archAbs))) {
      negar(`BLOQUEADO: '${archivo}' está en el tree principal del proyecto (${ppal}): no se escribe desde un worker. Escribí en tu worktree (${env.PA_AGY_RAIZ || ""}).`);
    }
  }
}

if (herramienta === "run_command" && cmd) {
  // Guardia de git que en Claude es sólo contrato: acá no hay forma de saber si el modelo la leyó.
  const g = String.raw`(^|[;&|\s(])git\s+((-C\s+[^\s]+|-c\s+[^\s]+|-[^\s]+)\s+)*`;
  const t = (resto) => new RegExp(g + resto).test(cmd);
  if (t(String.raw`push(\s|$)`)) negar("BLOQUEADO: nada de 'git push' en un worker. La rama la integra el jefe y main se empuja solo al remoto.");
  if (
    t(String.raw`(switch|merge|cherry-pick|update-ref|filter-branch|replace)(\s|$)`) ||
    (t(String.raw`checkout(\s|$)`) && !cmd.includes(" -- ")) ||
    t(String.raw`reset\s+([^;&|]*\s)?--hard`) ||
    t(String.raw`branch\s+([^;&|]*\s)?(-[a-zA-Z]*[dDmMcCf][a-zA-Z]*|--delete|--move|--copy|--force)(\s|$)`) ||
    t(String.raw`worktree\s+(add|remove|move|prune|repair|lock|unlock)(\s|$)`) ||
    (t(String.raw`rebase(\s|$)`) && (env.PA_AGY_REBASE ?? "0") !== "1")
  ) {
    negar(`BLOQUEADO: no cambies de rama, no mergees, no rebasees, no borres ramas, no toques worktrees ni hagas reset --hard: estás en la rama ${env.PA_AGY_RAMA || "de tu worktree"} y la integra el jefe. Para descartar un cambio tuyo de un archivo: git checkout -- <archivo>.`);
  }
  // Publicar paquetes: no sale desde un worker (el jefe integra y publica).
  const rePub = /(^|[^A-Za-z0-9_-])(npm|pnpm|yarn|cargo|twine)\s+(publish|upload)(\s|$)/;
  if (rePub.test(cmd)) negar("BLOQUEADO: no se publican paquetes desde un worker (npm/pnpm/yarn/cargo/twine publish o upload). Eso lo hace el jefe.");
  let ppalTocado = false;
  if (hayPpal) {
    const cmdC = win ? posix(cmd).toLowerCase() : cmd;
    const ppalC = win ? posix(ppal).toLowerCase() : ppal;
    const pres = win ? ["cd ", "cd /d ", "pushd ", "-c "] : ["cd ", "pushd ", "-C "];
    for (const pre of pres) for (const q of ["", '"', "'"]) if (cmdC.includes(pre + q + ppalC)) ppalTocado = true;
  }
  if (ppalTocado) negar(`BLOQUEADO: '${ppal}' es el tree principal del proyecto: no se toca desde un worker. Trabajá en tu worktree (${env.PA_AGY_RAIZ || ""}).`);
}

// latido: el latido, y todas las guardias de un worker Claude (stash, add -A, commit -a, release, cargo clean, dependencias con
// otro writer, allowlist de --leer, recorte de tests).
const argsLatido = [env.PA_AGY_HB, "pre", ...(leer ? ["leer"] : [])];
const l = correrHook(LATIDO, argsLatido, claudeJson);
if (l.status === 2) negar(sinFinales(l.stderr) || "BLOQUEADO por latido.sh.");
if (l.error || l.signal || l.status !== 0) {
  const det = sinFinales(l.stderr) || l.error?.message || (l.signal ? `señal ${l.signal}` : `código ${l.status}`);
  negar(`BLOQUEADO: falló latido (${path.basename(LATIDO)}): ${det}`);
}
let nuevo = "";
try {
  const o = JSON.parse(l.stdout);
  const v = ruta(o, "hookSpecificOutput", "updatedInput", "command");
  if (typeof v === "string") nuevo = sinFinales(v);
} catch {}
if (nuevo && herramienta === "run_command") {
  decir({ decision: "allow", overwrite: { CommandLine: nuevo } });
  process.exit(0);
}
nada();
