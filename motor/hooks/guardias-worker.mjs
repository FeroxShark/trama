// Guardias que necesitan los argumentos de la herramienta o la configuración local.
import { readFileSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

// Los módulos de reglas se cargan acá adentro: con un `import` común, uno que falta tira el hook con código 1, y para Claude Code y Codex
// eso es «seguí». Sin las reglas no pasa nada: `guardiasWorker` devuelve el motivo.
let sinReglas = "";
let revisarPrivado, coincide, mensaje, patron, revisarLectura;
try {
  ({ coincide, mensaje, patron } = await import("./reglas-worker.mjs"));
  ({ revisarPrivado } = await import("./privado-guard.mjs"));
  ({ revisarLectura } = await import("./lectura.mjs"));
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
// marcados con caracteres de uso privado, para no confundirlos con los que están entre comillas (`grep '.*'`).
const ABIERTOS = "*?[]{},";
const marcar = (t) => t.replace(/[*?[\]{},]/g, (c) => String.fromCharCode(0xe000 + ABIERTOS.indexOf(c)));
const desmarcar = (t) => t.replace(/[\ue000-\ue006]/g, (c) => ABIERTOS[c.charCodeAt(0) - 0xe000]);
const [VARIOS, UNO, ABRE, CIERRA, LLAVE, FIN_LLAVE, COMA] = [...marcar(ABIERTOS)];

/** Las palabras que salen de las llaves. Con demasiadas, o con un rango, la llave cuenta como un comodín. */
function sinLlaves(t) {
  let listas = [t];
  for (let vuelta = 0; vuelta < 20; vuelta++) {
    if (!listas.some((x) => x.includes(FIN_LLAVE))) break;
    listas = listas.flatMap((x) => {
      const fin = x.indexOf(FIN_LLAVE);
      const ini = fin < 0 ? -1 : x.lastIndexOf(LLAVE, fin);
      if (fin < 0) return [x];
      if (ini < 0) return [`${x.slice(0, fin)}}${x.slice(fin + 1)}`];
      const adentro = x.slice(ini + 1, fin);
      const partes = adentro.includes("..") || listas.length > 200 ? [VARIOS] : adentro.includes(COMA) ? adentro.split(COMA) : [`{${adentro}}`];
      return partes.map((y) => x.slice(0, ini) + y + x.slice(fin + 1));
    });
  }
  return listas;
}

/** ¿El trozo `t`, con sus comodines, puede ser `nombre`? Como en la terminal, un comodín al principio no vale por un punto. */
function puedeSer(t, nombre) {
  let re = "";
  for (let i = 0; i < t.length; i++) {
    const cierra = t[i] === ABRE ? t.indexOf(CIERRA, i + 2) : -1;
    if (t[i] === VARIOS) {
      if (t[i - 1] !== VARIOS) re += "(?!^\\.).*";
    } else if (t[i] === UNO || cierra > 0) {
      re += "(?!^\\.).";
      if (cierra > 0) i = cierra;
    } else re += desmarcar(t[i]).replace(/[^\w]/, "\\$&");
  }
  return new RegExp(`^${re}$`, "i").test(nombre);
}

/** La palabra como la vería la guardia: si con sus comodines o llaves puede nombrar un secreto, sale nombrándolo. */
function resolver(palabra) {
  if (!/[\ue000-\ue006]/.test(palabra)) return palabra;
  for (const alternativa of sinLlaves(palabra)) {
    const trozos = alternativa.split(/([/=:])/);
    for (const [i, t] of trozos.entries()) {
      const punto = t.lastIndexOf(".");
      if (punto === 0 && puedeSer(t, ".secretos")) trozos[i] = ".secretos";
      // `a.*` y `a.s*` (service, socket) son comunes: la extensión tiene que decir al menos tres letras de «secreto».
      else if (punto > 0 && /\w{3}/.test(t.slice(punto)) && puedeSer(t.slice(punto + 1), "secreto")) trozos[i] = `${t.slice(0, punto)}.secreto`;
      else continue;
      return desmarcar(trozos.join(""));
    }
  }
  return desmarcar(palabra);
}

/**
 * Separa comandos y conserva los valores entre comillas, sin expandir ni ejecutar nada. `sinBarras` lee la barra (y la comilla invertida)
 * como la terminal: `.secr\etos` es `.secretos`. Va aparte porque en Windows la barra separa carpetas.
 */
function comandos(texto, sinBarras = false) {
  const piezas = /\$'(?:\\.|[^'\\])*'|'(?:[^']|'')*'|"(?:\\.|[^"\\])*"|\\[ \t'"]|[^\s'";&|()<>=]+|[\n;&|()<>]|[=]|[ \t\r]+/gs;
  const grupos = [[]];
  let palabra = "";
  let hayPalabra = false;
  let fin = 0;
  const guardar = () => {
    if (hayPalabra) grupos.at(-1).push(resolver(palabra));
    palabra = "";
    hayPalabra = false;
  };
  for (const pieza of texto.matchAll(piezas)) {
    if (pieza.index !== fin) return grupos.filter((g) => g.length > 0);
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
      else palabra += marcar(sinBarras ? t.replace(/[\\\x60](?=.)/g, "") : t);
    }
  }
  guardar();
  return grupos.filter((g) => g.length > 0);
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

const canonica = (ruta) => {
  try { return realpathSync(ruta); } catch { return ruta; }
};

/** ¿El texto nombra un secreto, o es un enlace que apunta a uno? */
function esSecreto(motor, texto, cwd, casa) {
  if (coincide(motor, "secretos", "ruta", texto)) return true;
  if (texto.startsWith("-") || /[\n*?]/.test(texto)) return false;
  const local = rutaLocal(texto, cwd, casa);
  const real = canonica(local);
  return real !== local && coincide(motor, "secretos", "ruta", real);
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

function lecturaDeSecreto(motor, comando, cwd, casa, sinBarras = false, nivel = 0) {
  const grupos = comandos(comando, sinBarras);
  const variables = new Set();
  let adentro = coincide(motor, "secretos", "ruta", cwd);
  let porTuberia = false;
  const nombra = (t) => esSecreto(motor, t, cwd, casa) || [...t.matchAll(/\$\{?(\w+)/g)].some((m) => variables.has(m[1]));
  const lector = (a) => coincide(motor, "secretos", "lector", binario(a.replace(/^[$`]+/, "")));
  const otroComando = (c) => nivel < 3 && lecturaDeSecreto(motor, c, cwd, casa, sinBarras, nivel + 1);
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

    const abre = leidos(motor, args);
    // `.` sólo es `source` como programa: en `find . -name` es una carpeta.
    const desde = programa === "." ? 0 : abre.findIndex(lector);
    if (desde >= 0) {
      if (adentro || abre.slice(desde + 1).some(nombra)) return true;
      if (args.some((a) => binario(a) === "xargs")) porTuberia = true;
    }
    if (args.includes("-exec") && abre.some(lector) && args.some(nombra)) return true;
    for (let i = 1; i < args.length - 1; i++) {
      if (args[i] === "<" && args[i - 1] !== "<" && args[i + 1] !== "<" && nombra(args[i + 1])) return true;
    }

    const i = args.findIndex((a) => coincide(motor, "secretos", "interprete", binario(a)));
    if (i >= 0) {
      for (let j = i + 1; j < args.length && args[j].startsWith("-"); j++) {
        if (coincide(motor, "secretos", "enLinea", args[j]) && args.slice(j + 1).some(nombra)) return true;
      }
      // Un programa por heredoc: sus líneas quedan en otros grupos, así que se mira el comando entero.
      if (args.some((a, j) => a === "<" && args[j + 1] === "<") && coincide(motor, "secretos", "ruta", comando)) return true;
    }
  }
  return porTuberia && grupos.some((g) => g.some(nombra));
}

function guardiaSecretos(motor, herramienta, entrada, cwd, env) {
  if (!coincide(motor, "secretos", "herramienta", herramienta)) return null;
  const casa = env.HOME || env.USERPROFILE || homedir();
  // En Grep `pattern` es lo que se busca (nombrar vale); en Glob son los archivos.
  const rutas = [entrada.file_path, entrada.path, entrada.glob, herramienta === "Glob" ? entrada.pattern : ""]
    .filter((r) => typeof r === "string" && r);
  const niega = rutas.some((r) => esSecreto(motor, r, cwd, casa)) ||
    (typeof entrada.command === "string" && [false, true].some((sinBarras) => lecturaDeSecreto(motor, entrada.command, cwd, casa, sinBarras)));
  return niega ? mensaje(motor, "secretos") : null;
}

export function guardiaGitWorker(motor, args, cwd = process.cwd(), env = process.env) {
  const { sub, resto } = subcomandoGit(args);
  const dir = conGitCwd(args, cwd);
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
    .some((a) => esSecreto(motor, a, dir, env.HOME || env.USERPROFILE || homedir()))) {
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

function rutasLeidas(motor, args) {
  if (args.length === 0) return [];
  const programa = binario(args[0]);
  const rutas = coincide(motor, "senuelo", "lector", programa) ? args.slice(1) : [];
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

/** `pa --leer`: el motivo si la terminal quiere algo que no es leer (lectura.mjs), o null. Una entrada que no se entiende no pasa. */
export function guardiaLectura(motor, doc) {
  if (sinReglas) return sinReglas;
  if (typeof doc?.tool_name !== "string") return ENTRADA_ROTA;
  if (doc.tool_name !== "Bash" && doc.tool_name !== "PowerShell") return null;
  const que = revisarLectura(doc.tool_input?.command, {
    powershell: doc.tool_name === "PowerShell",
    estricto: motor === "agy" && process.platform === "win32",
  });
  return que === null ? null : mensaje(motor, "lectura", { que });
}

/** Devuelve el motivo de las reglas nuevas para PreToolUse, sin mostrar rutas ni valores de Ajustes. */
export function guardiasWorker(motor, doc, env = process.env) {
  if (sinReglas) return sinReglas;
  try {
    return evaluarGuardias(motor, doc, env);
  } catch (error) {
    // Si la guardia se cae, nunca se deja pasar un comando que nombre un secreto.
    process.stderr.write(`guardias-worker: error interno: ${error?.message ?? error}\n`);
    let texto = "";
    try { texto = String(doc?.tool_input?.command ?? ""); } catch {}
    return /\.secreto|~\/\.ssh\/id_/.test(texto) ? "error interno de la guardia" : null;
  }
}

function evaluarGuardias(motor, doc, env) {
  const nombre = doc?.tool_name ?? "";
  const herramienta = motor === "codex" && ["shell_command", "exec_command"].includes(nombre) ? "Bash" : nombre;
  const entrada = doc?.tool_input ?? {};
  const cwd = entrada.workdir || doc?.cwd || process.cwd();
  const config = configTrama(env);
  const grupos = typeof entrada.command === "string" ? comandos(entrada.command) : [];

  const privado = revisarPrivado(herramienta, entrada, cwd, env);
  if (privado) return privado;

  const secreto = guardiaSecretos(motor, herramienta, entrada, cwd, env);
  if (secreto) return secreto;

  if (coincide(motor, "senuelo", "herramienta", herramienta)) {
    const rutas = [entrada.file_path, entrada.path, ...grupos.flatMap((args) => rutasLeidas(motor, args))].filter((r) => typeof r === "string" && r);
    if (esSenuelo(rutas, cwd, env, path.join(config, "senuelos"))) return mensaje(motor, "senuelo");
  }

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

  for (const [programa, ...args] of grupos) {
    if (binario(programa) !== "git") continue;
    const motivo = guardiaGitWorker(motor, args, cwd, env);
    if (motivo) return motivo;
  }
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
