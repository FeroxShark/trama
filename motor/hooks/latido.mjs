#!/usr/bin/env node
// latido.mjs <archivo-heartbeat> <pre|post> [leer] — port a Node (sin jq, sin bash, sin flock) de latido.sh: mismo JSON por
// stdin, mismo stdout/stderr, mismo código de salida (2 = bloquear + devolverle el motivo al modelo) y mismos archivos de
// estado (`<hb>` y `<hb>.turnos`). Hook de PreToolUse/PostToolUse para los workers de `pa`. Dos trabajos:
//
// 1. LATIDO: una línea por campo en un archivo chico que `workers` lee sin abrir el transcript. `envuelo=1` lo escribe
//    PreToolUse (la herramienta arranca), `envuelo=0` PostToolUse (terminó).
// 2. GUARDIAS: git que se come el trabajo de otra sesión (stash, add -A, commit -a), run_in_background, builds de release,
//    comandos largos sin `timeout`, cargo clean, instalar dependencias con otro writer vivo, la allowlist de `--leer` y el
//    recorte de la salida de los tests. Más el aviso de turnos (PostToolUse).
//
// El comportamiento es el del .sh línea por línea; los comentarios largos de los porqués viven allá.
// Diferencias conocidas: `desc` se corta a 160 BYTES como `cut -c` de GNU (igual que el .sh); el candado de `.turnos` es una
// carpeta (`<hb>.turnos.lock.d`) en lugar de flock, así que no excluye a un latido.sh corriendo a la vez sobre el mismo archivo.
import { execFileSync } from "node:child_process";
import { mkdirSync, openSync, closeSync, readFileSync, readdirSync, renameSync, rmSync, rmdirSync, statSync, writeFileSync, accessSync, constants, writeSync } from "node:fs";
import { homedir, uptime, userInfo } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { randomBytes } from "node:crypto";
import { coincide, mensaje } from "./reglas-worker.mjs";
import { guardiasWorker } from "./guardias-worker.mjs";

const env = process.env;
const dormir = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const hb = process.argv[2] ?? "";
const fase = process.argv[3] || "pre";
const modo = process.argv[4] ?? ""; // "leer" en los workers de `pa --leer`

function leerStdin() {
  try {
    return readFileSync(0, "utf8");
  } catch {
    return "";
  }
}
// `entrada="$(cat)"`: sin los saltos de línea del final.
const entrada = leerStdin().replace(/\n+$/, "");
let doc;
try {
  doc = JSON.parse(entrada);
} catch {
  doc = undefined;
}

/** Un texto entre comillas simples de PowerShell (la comilla simple se duplica). */
const comillasPS = (t) => `'${String(t).replace(/'/g, "''")}'`;
/** Texto como lo deja `$(...)`: sin los saltos de línea del final. */
const sinFinales = (s) => s.replace(/\n+$/, "");
/** `a.b.c` de jq: null si falta o pasa por null; tira si pasa por algo que no es objeto. */
function ruta(o, ...claves) {
  for (const k of claves) {
    if (o === null || o === undefined) return null;
    if (typeof o !== "object" || Array.isArray(o)) throw new Error("jq");
    o = Object.hasOwn(o, k) ? o[k] : null;
  }
  return o === undefined ? null : o;
}
/** `jq -r "<ruta> // empty"` dentro de `$(...)`: "" si no hay, es false o no se puede leer. */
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

/** Escribe todo en un fd (stdout/stderr son pipes no bloqueantes: EAGAIN se reintenta). */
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
      dormir(5);
    }
  }
}
const err = (texto) => escribir(2, texto);
const salir = (codigo) => process.exit(codigo);
const bloquear = (texto) => {
  err(`${texto}\n`);
  salir(2);
};

/** Nombre del dueño: TRAMA_DUENO -> `dueno` de perfil.json -> $USER con mayúscula inicial -> "el usuario". */
function nombreDueno() {
  let n = env.TRAMA_DUENO || "";
  if (!n) {
    const casa = process.platform === "win32" ? env.USERPROFILE || env.HOME || homedir() : env.HOME || homedir();
    const config =
      process.platform === "win32"
        ? path.win32.join(env.LOCALAPPDATA || path.win32.join(casa, "AppData", "Local"), "trama", "config")
        : path.join(env.XDG_CONFIG_HOME || path.join(casa, ".config"), "trama");
    const p = env.TRAMA_PERFIL || path.join(config, "perfil.json");
    try {
      accessSync(p, constants.R_OK);
      const d = JSON.parse(readFileSync(p, "utf8"));
      const v = alt(d && typeof d === "object" && !Array.isArray(d) ? d.dueno : null, null);
      if (v !== null) n = typeof v === "string" ? sinFinales(v) : String(v);
    } catch {}
  }
  if (!n) {
    let u = env.USER || env.USERNAME || "";
    if (!u) {
      try {
        u = userInfo().username;
      } catch {}
    }
    if (u) n = u.charAt(0).toUpperCase() + u.slice(1);
  }
  return n || "el usuario";
}
const alt = (a, b) => (a === null || a === undefined || a === false ? b : a);

// 3. GUARDIA DE --leer. Es una ALLOWLIST: lo que no está acá se bloquea, incluido todo lo que no se reconoce.
function palabras(s) {
  const res = [];
  let cur = "";
  let hay = false;
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (/[ \t\n]/.test(c)) {
      if (hay) res.push(cur);
      cur = "";
      hay = false;
      i++;
    } else if (c === "'") {
      const j = s.indexOf("'", i + 1);
      if (j < 0) return [];
      cur += s.slice(i + 1, j);
      hay = true;
      i = j + 1;
    } else if (c === '"') {
      i++;
      for (;;) {
        if (i >= s.length) return [];
        if (s[i] === '"') {
          i++;
          break;
        }
        if (s[i] === "\\" && i + 1 < s.length && '"\\'.includes(s[i + 1])) {
          cur += s[i + 1];
          i += 2;
        } else {
          cur += s[i++];
        }
      }
      hay = true;
    } else if (c === "\\" && i + 1 < s.length && /[ \t'"\\]/.test(s[i + 1])) {
      cur += s[i + 1];
      hay = true;
      i += 2;
    } else {
      cur += c;
      hay = true;
      i++;
    }
  }
  if (hay) res.push(cur);
  return res;
}
function paDeLectura(t) {
  if (t[1] === "--hilos") {
    for (let i = 2; i < t.length; i++) {
      if (t[i] !== "--json" && t[i] !== "--todo") return false;
    }
    return true;
  }
  if (t[1] === "--hilo") {
    if (!t[2] || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(t[2])) return false;
    for (let i = 3; i < t.length; i++) {
      if (t[i] === "--json") continue;
      if (t[i] === "-n" || t[i] === "--antes" || t[i] === "--tope") {
        if (!t[i + 1] || !/^[0-9]+$/.test(t[i + 1])) return false;
        i++;
        continue;
      }
      return false;
    }
    return true;
  }
  return false;
}
function gitDeLectura(c) {
  if (!c || c.includes("\n") || c.includes("||") || c.includes("$(")) return false;
  // nada de encadenar, redirigir ni sustituir. Sobre-bloquea un `;` entre comillas: aceptable.
  if (/[;&<>`]/.test(c)) return false;
  const segs = c.split("|");
  if (segs.length > 1 && segs[segs.length - 1] === "") segs.pop(); // `read` con IFS='|' no deja un campo vacío al final
  if (segs.length === 0) return false;
  let primero = true;
  for (const seg of segs) {
    const t = palabras(seg);
    if (t.length === 0) return false;
    if (!primero) {
      // sort -o y uniq <in> <out> escriben; sed tiene `w`. Quedan los que no pueden escribir.
      if (calza("lectura", "filtros", t[0])) continue;
      return false;
    }
    primero = false;
    if (t[0] === "pa") {
      if (!paDeLectura(t)) return false;
      continue;
    }
    if (t[0] !== "git") return false;
    let i = 1;
    while (t[i] === "-C" || t[i] === "--no-pager") {
      if (t[i] === "-C" && i + 1 >= t.length) return false;
      i += t[i] === "-C" ? 2 : 1;
    }
    const sub = t[i] ?? "";
    const resto = t.slice(i + 1);
    for (const a of resto) {
      // --output escribe un archivo; -O abre un pager (ejecuta); --ext-diff corre un programa.
      if (calza("lectura", "flags", a)) return false;
    }
    if (calza("lectura", "git", sub)) continue;
    switch (sub) {
      case "worktree":
        if (resto[0] !== "list") return false;
        break;
      case "stash":
        if (!calza("lectura", "stash", resto[0] ?? "")) return false;
        break;
      case "branch": {
        // Sin argumentos lista. Con argumentos, sólo en modo lista y sin ningún flag que borre, mueva, copie o toque el upstream.
        let lista = resto.length === 0;
        for (const a of resto) {
          if (calza("lectura", "branchNegar", a)) return false;
          if (calza("lectura", "branchLista", a)) lista = true;
          else if (a.startsWith("--")) continue;
          else if (a.startsWith("-")) {
            if (calza("lectura", "branchCortoNegar", a)) return false;
            if (calza("lectura", "branchCortoLista", a)) lista = true;
          }
        }
        if (!lista) return false;
        break;
      }
      default:
        return false;
    }
  }
  return true;
}

const MARGEN_PID_MS = 2000;
function camposStat(stat) {
  const i = stat.lastIndexOf(")");
  if (i < 0) return null;
  const r = stat.slice(i + 1).trim().split(/\s+/);
  return r.length >= 20 ? r : null;
}
function pidWriterValido(pid, escritoMs) {
  if (!pid || pid <= 0 || !Number.isInteger(pid)) return false;
  try {
    process.kill(pid, 0);
  } catch (e) {
    if (e?.code !== "EPERM") return false;
  }
  if (process.platform === "linux") {
    try {
      const c = camposStat(readFileSync(`/proc/${pid}/stat`, "utf8"));
      if (!c || c[0] === "Z" || c[0] === "X") return false;
      const st = readFileSync(`/proc/${pid}/status`, "utf8");
      const tgid = /^Tgid:\s*(\d+)/m.exec(st)?.[1];
      const id = /^Pid:\s*(\d+)/m.exec(st)?.[1];
      if (tgid && id && tgid !== id) return false;
      const ini = Date.now() - uptime() * 1000 + Number(c[19]) * 10;
      if (Number.isFinite(ini) && ini > escritoMs + MARGEN_PID_MS) return false;
    } catch {
      return false;
    }
  } else if (process.platform === "win32") {
    try {
      const t = execFileSync(
        "powershell",
        ["-NoProfile", "-NonInteractive", "-Command", `$ErrorActionPreference='SilentlyContinue'; $p = Get-Process -Id ${pid} -ErrorAction SilentlyContinue; if ($p) { try { $p.StartTime.ToFileTimeUtc() } catch {} }`],
        // Sin error en stderr: un pid que ya no existe no debe mostrar nada en la consola (`SilentlyContinue` + StartTime nulo = sin dato).
        { encoding: "utf8", windowsHide: true, timeout: 10_000, stdio: ["ignore", "pipe", "pipe"] },
      ).trim();
      if (/^\d+$/.test(t)) {
        const ini = Number(t) / 10_000 - 11_644_473_600_000;
        if (Number.isFinite(ini) && ini > escritoMs + MARGEN_PID_MS) return false;
      }
    } catch {}
  }
  return true;
}

/** Otro worker que ESCRIBE vivo en el mismo proyecto (los --leer no cuentan). */
function otroWriterVivo() {
  if (!hb) return false;
  const propio = `${hb.endsWith(".heartbeat") ? hb.slice(0, -".heartbeat".length) : hb}.running`;
  const st = path.dirname(hb);
  const valor = (texto, clave) => {
    for (const l of texto.split("\n")) if (l.startsWith(`${clave}=`)) return l.slice(clave.length + 1);
    return "";
  };
  let slug;
  try {
    slug = valor(readFileSync(propio, "utf8"), "proyecto");
  } catch {
    return false;
  }
  if (!slug) return false;
  let candidatos = [path.join(st, `${slug}.running`)];
  try {
    candidatos = candidatos.concat(
      readdirSync(st)
        .filter((n) => n.startsWith(`${slug}@`) && n.endsWith(".running"))
        .sort()
        .map((n) => path.join(st, n)),
    );
  } catch {}
  for (const r of candidatos) {
    let texto;
    let stR;
    try {
      stR = statSync(r);
      if (!stR.isFile() || r === propio) continue;
      texto = readFileSync(r, "utf8");
    } catch {
      continue;
    }
    if (valor(texto, "leer") === "1") continue;
    for (const campoPid of ["pid", "pa_pid"]) {
      const pid = valor(texto, campoPid);
      if (/^\d+$/.test(pid) && pidWriterValido(Number(pid), stR.mtimeMs)) return true;
    }
  }
  return false;
}

const herramienta = campo("tool_name");
// La herramienta de shell: `Bash`, y en Windows `PowerShell` (la terminal por defecto de Trama allá). Las mismas guardias para las dos.
const esShell = herramienta === "Bash" || herramienta === "PowerShell";
const cmd = campo("tool_input", "command");
let desc = campo("tool_input", "description");
if (!desc) desc = cmd;
if (!desc) desc = campo("tool_input", "file_path");
if (!desc) desc = campo("tool_input", "pattern");
const bg = campo("tool_input", "run_in_background");

// --- latido -------------------------------------------------------------------------------
// Va ANTES de las guardias: si una guardia bloquea, igual queremos que el .heartbeat diga qué intentó el worker.
if (hb) {
  const envuelo = fase === "pre" ? 1 : 0;
  // El temporal es propio de esta llamada (mismo dir, para que el rename sea atómico): dos hooks a la vez no se pisan.
  const tmp = `${hb}.${randomBytes(4).toString("hex").slice(0, 6)}`;
  try {
    const fd = openSync(tmp, "wx", 0o600);
    closeSync(fd);
    const d = Buffer.from(desc.replace(/[\n\r\t]/g, " ")).subarray(0, 160); // cut -c1-160 de GNU cuenta bytes
    const cuerpo = Buffer.concat([
      Buffer.from(`epoch=${Math.floor(Date.now() / 1000)}\ntool=${herramienta || "?"}\nenvuelo=${envuelo}\ndesc=`),
      d,
      Buffer.from("\n"),
    ]);
    writeFileSync(tmp, cuerpo);
    renombrar(tmp, hb);
  } catch {
    try {
      rmSync(tmp, { force: true });
    } catch {}
  }
}

function renombrar(de, a) {
  const fin = Date.now() + 2000;
  let espera = 10;
  for (;;) {
    try {
      renameSync(de, a);
      return;
    } catch (e) {
      if (!["EBUSY", "EPERM", "EACCES"].includes(e.code) || Date.now() + espera > fin) throw e;
      dormir(espera);
      espera = Math.min(espera * 2, 250);
    }
  }
}

const motor = process.argv[5] === "agy" ? "agy" : "claude";
const calza = (id, campo, texto = cmd) => coincide(motor, id, campo, texto);
const negar = (id, variables) => bloquear(`BLOQUEADO: ${mensaje(motor, id, variables)}`);

// El latido se escribe aunque la herramienta quede bloqueada.
if (fase === "pre") {
  if (modo === "leer" && esShell && !gitDeLectura(cmd)) negar("lectura");
  const motivo = guardiasWorker(motor, doc);
  if (motivo) bloquear(`BLOQUEADO: ${motivo}`);
}

if (fase === "pre" && esShell && cmd) {
  if (calza("background", "valor", bg)) negar("background");
  // --aca y --sucio-mio compilan en el árbol principal.
  if (!hb.endsWith("@aca.heartbeat")) {
    for (const id of ["release", "cargo-install"]) {
      if (calza(id, "comando")) negar(id, { dueno: nombreDueno() });
    }
  }
  if (!campo("tool_input", "timeout") && calza("timeout", "comando")) negar("timeout");
  if (calza("stash", "comando") && !calza("stash", "excepcion")) negar("stash");
  for (const id of ["add", "commit-all", "cargo-clean"]) {
    if (calza(id, "comando")) negar(id);
  }
  if (calza("dependencias", "comando") && otroWriterVivo()) negar("dependencias");
  // Recorte de la salida de los TESTS (plan pro). PA_RECORTE lo exporta `pa`: 150 en plan pro, 0 (apagado) en max.
  const recorte = env.PA_RECORTE || "0";
  if (
    /^[1-9][0-9]*$/.test(recorte) &&
    modo !== "leer" &&
    /^\s*(cargo\s+(test|nextest)|(npm|pnpm|yarn|bun)\s+(run\s+)?test|npx\s+(vitest|jest)|vitest|jest|pytest|python[0-9.]*\s+-m\s+pytest|go\s+test|make\s+test|(\.\/)?tests\/run\.sh)(\s|$)/.test(cmd) &&
    !/[|><;&`]/.test(cmd) &&
    !cmd.includes("$(") &&
    !cmd.includes("\n")
  ) {
    // Bash: awk con pipefail (el .sh). PowerShell no tiene ni uno ni otro: lo recorta `recortar-salida.mjs` (Node), que devuelve el código del comando.
    const nuevo =
      herramienta === "PowerShell"
        ? `& ${comillasPS(process.execPath)} ${comillasPS(path.join(path.dirname(fileURLToPath(import.meta.url)), "recortar-salida.mjs"))} ${recorte} ${comillasPS(cmd)}`
        : `set -o pipefail; ( ${cmd} ) 2>&1 | awk -v n=${recorte} '{a[NR%n]=$0} END{if(NR>n) print "[recortado por el hook: se omitieron las primeras " NR-n " líneas; si te falta algo, volvé a correr filtrando con grep]"; s=(NR>n)?NR-n+1:1; for(i=s;i<=NR;i++) print a[i%n]}'`;
    const ti = doc && typeof doc === "object" && doc.tool_input && typeof doc.tool_input === "object" ? doc.tool_input : {};
    escribir(1, `${JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", updatedInput: { ...ti, command: nuevo } } })}\n`);
    salir(0);
  }
}

// --- aviso de turnos ----------------------------------------------------------------------
// Se cuentan acá: un PostToolUse por herramienta, que es aproximadamente un turno.
let aviso = "";

// El harness puede mandar a background un comando que el modelo pidió en foreground: el aviso tiene que salir del RESULTADO.
// Se mira SÓLO el principio del .tool_response de un Bash, y con la frase entera del harness.
let respuestaHead = "";
if (fase === "post" && esShell) {
  let r = null;
  try {
    r = doc === undefined ? null : ruta(doc, "tool_response");
  } catch {}
  const texto = typeof r === "string" ? r : JSON.stringify(r ?? null);
  respuestaHead = Buffer.from(texto).subarray(0, 300).toString("utf8"); // head -c 300
}
if (/did not complete within its [\s\S]*timeout and was moved to the background/.test(respuestaHead)) {
  aviso =
    "AVISO DEL ORQUESTADOR: el harness mandó ese comando a background porque le faltó el parámetro 'timeout' del tool. NO lo pollees (ni sleep, ni cat de la salida, ni jobs: cada vuelta es un turno y nadie te va a despertar cuando termine). Relanzá el MISMO comando en foreground agregando timeout: 600000.";
}

/** leer-sumar-escribir del contador bajo un candado (los post de subagentes en paralelo perdían cuentas). */
function sumarTurno() {
  const archivo = `${hb}.turnos`;
  const candado = `${archivo}.lock.d`;
  const fin = Date.now() + 5000;
  for (;;) {
    try {
      mkdirSync(candado);
      break;
    } catch (e) {
      if (e.code !== "EEXIST") break;
      try {
        if (Date.now() - statSync(candado).mtimeMs > 30_000) rmSync(candado, { recursive: true, force: true });
      } catch {}
      if (Date.now() >= fin) break;
      dormir(10);
    }
  }
  let m = 1;
  try {
    // `$(( $(cat) + 1 ))` con `set -u`: un contador con algo que no es un número aborta la cuenta (n = 1) y no reescribe el archivo.
    let texto = "";
    try {
      texto = readFileSync(archivo, "utf8").replace(/\n+$/, "").trim();
    } catch {}
    let previo = 0;
    if (/^0[0-9]+$/.test(texto)) previo = /^[0-7]+$/.test(texto) ? parseInt(texto, 8) : NaN; // aritmética de bash: 0NN es octal
    else if (/^[0-9]+$/.test(texto)) previo = parseInt(texto, 10);
    else if (texto !== "") previo = NaN;
    if (!Number.isNaN(previo)) {
      m = previo + 1;
      writeFileSync(archivo, String(m));
    }
  } catch {}
  try {
    rmdirSync(candado);
  } catch {}
  return m;
}

if (fase === "post" && hb && /^[0-9]+$/.test(env.PA_MAX_TURNS ?? "")) {
  const n = sumarTurno();
  const tope = parseInt(env.PA_MAX_TURNS, 10);
  const quedan = tope - n;
  // Una sola vez, al pasar el 80 % del tope: el contador pasa por cada número una vez (va bajo candado). Con un tope chico ya cae
  // en el aviso de los últimos 5.
  if (quedan > 5 && n === Math.floor((tope * 8 + 9) / 10)) {
    aviso = `${aviso ? `${aviso} ` : ""}AVISO DEL ORQUESTADOR: ya usaste el 80 % de los turnos (${n} de ${tope}). No empieces nada nuevo: cerrá lo que tenés a medias, commiteá y escribí el RESULTADO con lo que haya; lo que falte va en SIGUE.`;
  }
  if (quedan <= 5 && quedan >= 0) {
    aviso = `${aviso ? `${aviso} ` : ""}AVISO DEL ORQUESTADOR: te quedan como mucho ${quedan} turnos. Commiteá lo que hiciste (archivo por archivo) y respondé YA con RESULTADO/ARCHIVOS/DECISION, aunque falte algo: decilo en DECISION.`;
  }
}

// Un solo JSON: dos objetos seguidos harían que el CLI lea sólo el primero.
if (aviso) {
  escribir(1, `${JSON.stringify({ hookSpecificOutput: { hookEventName: "PostToolUse", additionalContext: aviso } })}\n`);
}
salir(0);
