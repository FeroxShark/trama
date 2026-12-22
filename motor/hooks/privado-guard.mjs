#!/usr/bin/env node
// Privado fuera del alcance de los agentes (líderes y workers de cualquier motor). La bóveda abierta se monta en un namespace
// aparte: desde afuera sólo se ve por /proc/<pid>/root (o cwd) del guardián, entrando con nsenter o por la ruta del montaje.
// Además, mientras exista la bandera $XDG_RUNTIME_DIR/trama/privado-visible no se captura la pantalla.
// Es un candado contra accidentes sobre el TEXTO del pedido: no frena a quien lo quiera esquivar adrede.
// Lo cargan destructive-guard (.mjs y .sh) y guardias-worker.mjs. Sólo Linux: en Windows no hay Privado.
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

export const MENSAJE = "Privado: fuera del alcance de los agentes";

const SHELL = new Set(["Bash", "PowerShell", "shell_command", "exec_command"]);
const ARCHIVOS = new Set(["Read", "Grep", "Glob"]);

// Un tramo de ruta: texto, `$VAR`, `${VAR}`, `$(…)` o comillas invertidas.
const TRAMO = String.raw`(?:\$\([^)]*\)|\x60[^\x60]*\x60|\$\{[^}]*\}|\$(?![({])|[^\s;|&()<>\x60$/])+`;
const PROC = new RegExp(String.raw`/proc/+(?:${TRAMO}/+)+?(?:root|cwd|\{[^}\s]*(?:root|cwd)[^}\s]*\})(?![\w.-])`);
const BOVEDA = /(?:\.local\/share|\$\{?XDG_DATA_HOME\}?)\/+trama\/+boveda(?![\w-])/;
const NSENTER = /(?<![\w.-])nsenter(?![\w.-])/;

// Dónde empieza un programa: inicio o separador, o detrás de un envoltorio (`sudo`, `timeout 5`, `bash -c`, `find -exec`…).
const PROGRAMA =
  String.raw`(?:^|[;&|(){\n\x60]|(?<![\w-])(?:sudo|env|nohup|setsid|time|timeout|nice|xargs|exec|command|then|do|else|-exec|(?:ba|z|da)?sh(?:\s+-\w+)*\s+-\w*c)(?![\w-])(?:\s+(?:-\S+|\d+[smhd]?))*)` +
  String.raw`\s*(?:[A-Za-z_]\w*=\S*\s+)*(?:[^\s;&|]*/)?`;
const CAPTURAS = [
  new RegExp(String.raw`${PROGRAMA}(?:grim|grimblast|wayshot|hyprshot|spectacle|gnome-screenshot|flameshot|wf-recorder|obs)(?![\w./=-])`),
  // `import` de ImageMagick: sobre una ventana o a un archivo de imagen (un `import … from` de código no lo es).
  new RegExp(String.raw`${PROGRAMA}(?:magick\s+)?import(?![\w./=-])(?![^;|&\n]*\sfrom\s)[^;|&\n]*?(?:\s-(?:window|screen)(?![\w-])|\.(?:png|jpe?g|webp|bmp|gif|tiff?|ppm|miff)(?!\w)|(?<!\w)(?:png|jpe?g):)`),
  /(?<![\w-])ffmpeg(?![\w-])[^;|&\n]*?\s-f\s*(?:kmsgrab|x11grab|pipewire)(?![\w-])/,
];

/** Sin comillas, barras de escape ni `//` o `/./`: así `/proc/"$pid"/root` o `ns\enter` se leen igual. */
const normalizar = (s) => s.replace(/\\\r?\n/g, " ").replace(/["'\\]/g, "").replace(/\/(?:\.?\/)+/g, "/");

const casaDe = (env) => env.HOME || homedir();

function fuera(texto, env) {
  if (PROC.test(texto) || BOVEDA.test(texto)) return true;
  const datos = env.XDG_DATA_HOME;
  return !!datos && texto.includes(normalizar(path.posix.join(datos, "trama", "boveda")));
}

/** Una ruta de Read/Grep/Glob como está escrita, resuelta desde `cwd` y, si es un enlace, adonde apunta. */
function rutaFuera(ruta, cwd, env) {
  const expandida = ruta === "~" || ruta.startsWith("~/") ? casaDe(env) + ruta.slice(1) : ruta;
  const absoluta = path.posix.resolve(cwd, expandida);
  let real = absoluta;
  try {
    real = realpathSync(absoluta);
  } catch {
    /* no existe o no se puede mirar */
  }
  return [ruta, absoluta, real].some((r) => fuera(normalizar(r), env));
}

/** ¿Está abierto Privado? La ventana deja la bandera mientras la bóveda se ve. */
export function privadoVisible(env = process.env) {
  const runtime = env.XDG_RUNTIME_DIR || `/run/user/${process.getuid?.() ?? 0}`;
  return existsSync(path.posix.join(runtime, "trama", "privado-visible"));
}

/** El mensaje si la herramienta toca Privado, o null. */
export function revisarPrivado(herramienta, entrada, cwd, env = process.env, plataforma = process.platform) {
  if (plataforma === "win32" || !entrada || typeof entrada !== "object") return null;
  const dir = [entrada.workdir, cwd].find((d) => typeof d === "string" && d) ?? process.cwd();
  if (SHELL.has(herramienta)) {
    const crudo = entrada.command ?? entrada.cmd;
    const comando = normalizar(Array.isArray(crudo) ? crudo.join(" ") : typeof crudo === "string" ? crudo : "");
    if (!comando) return null;
    if (NSENTER.test(comando) || fuera(comando, env) || fuera(normalizar(`${dir}/`), env)) return MENSAJE;
    return privadoVisible(env) && CAPTURAS.some((re) => re.test(comando)) ? MENSAJE : null;
  }
  if (!ARCHIVOS.has(herramienta)) return null;
  const texto = (v) => (typeof v === "string" ? v : "");
  const base = texto(entrada.path);
  // En Grep `pattern` es lo que se busca (nombrar vale); en Glob son los archivos.
  const filtros = [texto(entrada.glob), herramienta === "Glob" ? texto(entrada.pattern) : ""].filter(Boolean);
  const rutas = [texto(entrada.file_path), base, ...filtros, ...filtros.filter((f) => !f.startsWith("/")).map((f) => (base ? `${base}/${f}` : f))];
  return rutas.some((r) => r && rutaFuera(r, dir, env)) ? MENSAJE : null;
}

/**
 * Lo que la guardia de los ajustes le contesta a un líder (`ajustes-guard.mjs`, `paraLider`), o "". Va acá porque es el Node que
 * `destructive-guard` ya corre con cada herramienta. Si ese archivo no carga, un comando se le pregunta a la persona.
 */
export async function preguntaDeLider(doc, env = process.env) {
  if (env.PA_WORKER === "1") return "";
  try {
    const { paraLider } = await import("./ajustes-guard.mjs");
    return await paraLider(doc, env);
  } catch (e) {
    if (!SHELL.has(doc?.tool_name)) return "";
    const permissionDecisionReason = `Trama no pudo revisar si esto cambia los ajustes que limitan al agente (${e?.message ?? e}). Reinstalá Trama; mientras tanto, decidí vos.`;
    return `${JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "ask", permissionDecisionReason } })}\n`;
  }
}

// Suelto (lo usa destructive-guard.sh): JSON del hook por stdin, código 2 y motivo por stderr. Por stdout, lo de los ajustes de un líder: si
// después el .sh frena, su código 2 manda.
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  let doc;
  try {
    doc = JSON.parse(readFileSync(0, "utf8"));
  } catch {}
  const motivo = revisarPrivado(doc?.tool_name, doc?.tool_input, doc?.cwd);
  if (motivo) {
    process.stderr.write(`BLOQUEADO: ${motivo}\n`);
    process.exitCode = 2;
  } else {
    // Sin `await` acá: guardias-worker.mjs importa este archivo, y se esperarían uno al otro.
    void preguntaDeLider(doc).then((t) => process.stdout.write(t));
  }
}
