// Guardias que necesitan los argumentos de la herramienta o la configuración local.
import { readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { coincide, mensaje, patron } from "./reglas-worker.mjs";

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

/** Separa comandos y conserva los valores entre comillas, sin expandir ni ejecutar nada. */
function comandos(texto) {
  const piezas = /\$'(?:\\.|[^'\\])*'|'(?:[^']|'')*'|"(?:\\.|[^"\\])*"|\\[ \t'"]|[^\s'";&|()<>=]+|[\n;&|()<>]|[=]|[ \t\r]+/gs;
  const grupos = [[]];
  let palabra = "";
  let hayPalabra = false;
  let fin = 0;
  const guardar = () => {
    if (hayPalabra) grupos.at(-1).push(palabra);
    palabra = "";
    hayPalabra = false;
  };
  for (const pieza of texto.matchAll(piezas)) {
    if (pieza.index !== fin) return grupos;
    fin += pieza[0].length;
    const t = pieza[0];
    if (/^[\n;&|()]$/.test(t)) {
      guardar();
      grupos.push([]);
    } else if (/^\s+$/.test(t)) {
      guardar();
    } else if (t === "<" || t === ">") {
      guardar();
      grupos.at(-1).push(t);
    } else {
      hayPalabra = true;
      if (t.startsWith("$'")) palabra += t.slice(2, -1).replace(/\\[nr'\\]/g, (m) => ({ "\\n": "\n", "\\r": "\r", "\\'": "'", "\\\\": "\\" })[m]);
      else if (t.startsWith("'")) palabra += t.slice(1, -1).replaceAll("''", "'");
      else if (t.startsWith('"')) palabra += t.slice(1, -1).replace(/\\(["\\])/g, "$1");
      else if (/^\\[ \t'"]$/.test(t)) palabra += t[1];
      else palabra += t;
    }
  }
  guardar();
  return grupos.filter((g) => g.length > 0);
}

const binario = (s) => path.win32.basename(s).toLowerCase().replace(/\.(exe|cmd)$/, "");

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

/** Mensajes entregados a git con -m/--message y archivos de mensaje con -F/--file/--template. */
export function firmaEnCommit(args, cwd = process.cwd()) {
  const { sub, resto } = subcomandoGit(args);
  if (sub !== "commit") return false;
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
    const texto = esMensaje ? valor : valor === "-" ? "" : leer(path.resolve(conGitCwd(args, cwd), valor));
    if (texto.split(/\r?\n/).some((linea) => coincide("codex", "firma", "linea", linea))) return true;
  }
  return false;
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

const FAMILIAS = ["haiku", "sonnet", "opus", "fable", "flash", "pro", "neon", "argon", "hydrogen", "gpt-oss", "astra", "sol", "luna", "terra"];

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

function rutasLeidas(args) {
  if (args.length === 0) return [];
  const programa = binario(args[0]);
  const lee = /^(cat|bat|head|tail|less|more|sed|awk|rg|grep|type|get-content|gc|select-string|sls)$/.test(programa);
  const git = programa === "git" && /^(show|diff|log|grep|blame|cat-file)$/.test(subcomandoGit(args.slice(1)).sub);
  const rutas = lee || git ? args.slice(1) : [];
  for (let i = 1; i < args.length - 1; i++) {
    if (args[i] === "<" && args[i + 1] !== "<") rutas.push(args[i + 1]);
  }
  return rutas;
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

/** Devuelve el motivo de las reglas nuevas para PreToolUse, sin mostrar rutas ni valores de Ajustes. */
export function guardiasWorker(motor, doc, env = process.env) {
  const herramienta = doc?.tool_name ?? "";
  const entrada = doc?.tool_input ?? {};
  const cwd = doc?.cwd || process.cwd();
  const config = configTrama(env);
  const grupos = typeof entrada.command === "string" ? comandos(entrada.command) : [];

  if (coincide(motor, "senuelo", "herramienta", herramienta)) {
    const rutas = [entrada.file_path, entrada.path, ...grupos.flatMap(rutasLeidas)].filter((r) => typeof r === "string" && r);
    if (esSenuelo(rutas, cwd, env, path.join(config, "senuelos"))) return mensaje(motor, "senuelo");
  }

  const modelos = grupos.flatMap(([programa, ...args]) => {
    const bin = binario(programa);
    return coincide(motor, "modelo-apagado", "comando", bin) ? pedidoModelo(bin, args, env) : [];
  });
  if (modelos.length) {
    let ajustes;
    try { ajustes = JSON.parse(leer(env.TRAMA_MODELOS || path.join(config, "modelos.json"))); } catch {}
    if (ajustes && modelos.some(([modelo, esfuerzo]) => modeloApagado(ajustes, modelo, esfuerzo))) return mensaje(motor, "modelo-apagado");
  }

  for (const [programa, ...args] of grupos) {
    if (binario(programa) === "git" && firmaEnCommit(args, cwd)) return mensaje(motor, "firma");
  }
  return null;
}

// Entrada de los hooks de shell y de PreToolUse de Codex: JSON por stdin, código 2 y motivo por stderr.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  let doc;
  try { doc = JSON.parse(leer(0)); } catch {}
  const motor = process.argv[2];
  const motivo = guardiasWorker(motor, doc);
  if (motivo) {
    process.stderr.write(`BLOQUEADO: ${motivo}\n`);
    process.exitCode = 2;
  }
}
