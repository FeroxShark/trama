#!/usr/bin/env node
// nota-compactar.mjs — hook de Claude Code para líderes de la app y workers de `pa`:
//   - PostToolUse / UserPromptSubmit («pedir»): si el contexto pasó `--umbral <tokens>`, pide UNA vez por ciclo (marca
//     `<estado>/notas/<session_id>.pedida` creada con `wx`) que el modelo escriba su nota entre `[[nota-compactar]]` y
//     `[[/nota-compactar]]`. Si el uso bajó de la mitad del umbral y la marca existe, la borra.
//   - PostToolUse / UserPromptSubmit / PreCompact («copiar»): guarda el último bloque `[[nota-compactar]]…[[/nota-compactar]]`
//     del asistente en `<estado>/notas/<session_id>.md` (modo 0600) si difiere de lo guardado. En PreCompact comprueba además que la nota
//     haya quedado en disco; si no, lo avisa en la bitácora (sección Pendiente) y en `<estado>/notas/avisos.log`.
//   - PreCompact («instrucciones»): lo que imprime es lo que Claude Code le pide al resumen (https://code.claude.com/docs/en/hooks, «PreCompact
//     output»: salida 0 y stdout en texto plano, hasta 10 000 caracteres): ids de los workers vivos y por cobrar, ramas sin integrar, reglas
//     anotadas y qué no hacer. Sale de la bitácora y de la nota; sin ninguna de las dos no imprime nada. Nunca frena la compactación.
//   - PostToolUse / UserPromptSubmit salen sin leer el transcript si no cambió desde la última vez (`<session_id>.visto`).
//   - SessionStart con `source === "compact"` («devolver»): devuelve la bitácora de la sesión del líder (`<estado>/sesiones/<session_id>.md`,
//     la arma `pa --sesion`; recortada a 8 000 caracteres) y, si hay, la nota (de `.md` o, si falta, de la cola del transcript) recortada a
//     12 000 caracteres, y borra `.pedida`. Si el candado de la nota no se libera, devuelve la bitácora y dónde quedó la nota, y lo anota en
//     `avisos.log`; uno de más de un minuto quedó huérfano y se descarta. Suma el pedido de contar en una frase qué se está haciendo, salvo en un worker,
//     sin una persona en la conversación o si el turno que se compactó a la mitad lo abrió un aviso automático. Con bitácora, y en los workers (`PA_WORKER=1`), el pedido de nota es más corto. Otros `source`: no hace nada.
// Barato (lee sólo los últimos ~256 KB del transcript), ignora subagentes (`isSidechain`), nunca bloquea y siempre sale con 0.
import { appendFileSync, chmodSync, closeSync, existsSync, fstatSync, mkdirSync, openSync, readFileSync, readSync, renameSync, rmSync, rmdirSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const env = process.env;
export const TAIL_BYTES = 256 * 1024;
export const MAX_COLA_BYTES = 16 * 1024 * 1024;
export const SESION_OK = /^[A-Za-z0-9._-]{1,128}$/;

/** Estado de la app (`HILOS_STATE` o el default por plataforma; misma regla que `cierre-cupo.mjs` / `rutas.ts`). */
export function estadoHilos(e = env, plat = process.platform) {
  if (e.HILOS_STATE) return e.HILOS_STATE;
  const win = plat === "win32";
  const casa = win ? e.USERPROFILE || e.HOME || homedir() : e.HOME || homedir();
  return win
    ? path.win32.join(e.LOCALAPPDATA || path.win32.join(casa, "AppData", "Local"), "trama", "estado", "hilos")
    : path.posix.join(casa, ".local", "state", "hilos");
}

const leerJson = (f) => {
  try {
    return JSON.parse(readFileSync(f, "utf8"));
  } catch {
    return null;
  }
};

/** El idioma de la app (`preferencias.json` de su estado); sin él, el de la terminal; por defecto `es`. */
function idiomaDeLaApp(hilos = estadoHilos()) {
  const p = leerJson(path.join(hilos, "preferencias.json"));
  if (p && (p.idioma === "es" || p.idioma === "en")) return p.idioma;
  return /^en/i.test(env.LC_ALL || env.LANG || "") ? "en" : "es";
}

/** Parsea `--umbral`, `--umbral-tarea` y `--base` (el techo en tokens de la ocupación) de argv; `null` si falta o no es un entero positivo. */
export function parsearArgs(argv = process.argv.slice(2)) {
  let umbral = null;
  let umbralTarea = null;
  let base = null;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--umbral" && i + 1 < argv.length) {
      const n = Number(argv[++i]);
      if (Number.isFinite(n) && n > 0) umbral = Math.floor(n);
    } else if (typeof a === "string" && a.startsWith("--umbral=")) {
      const n = Number(a.slice("--umbral=".length));
      if (Number.isFinite(n) && n > 0) umbral = Math.floor(n);
    } else if (a === "--umbral-tarea" && i + 1 < argv.length) {
      const n = Number(argv[++i]);
      if (Number.isFinite(n) && n > 0) umbralTarea = Math.floor(n);
    } else if (typeof a === "string" && a.startsWith("--umbral-tarea=")) {
      const n = Number(a.slice("--umbral-tarea=".length));
      if (Number.isFinite(n) && n > 0) umbralTarea = Math.floor(n);
    } else if (a === "--base" && i + 1 < argv.length) {
      const n = Number(argv[++i]);
      if (Number.isFinite(n) && n > 0) base = Math.floor(n);
    } else if (typeof a === "string" && a.startsWith("--base=")) {
      const n = Number(a.slice("--base=".length));
      if (Number.isFinite(n) && n > 0) base = Math.floor(n);
    }
  }
  return { umbral, umbralTarea, base };
}

const rutaEsSubagente = (ruta) => typeof ruta === "string" && /(?:^|[\\/])subagents[\\/]/.test(ruta);

function ultimaLineaEsSubagente(lineas) {
  for (let i = lineas.length - 1; i >= 0; i--) {
    let o;
    try {
      o = JSON.parse(lineas[i]);
    } catch {
      continue;
    }
    if (!o || typeof o !== "object") continue;
    return o.isSidechain === true;
  }
  return false;
}

function tieneAsistentePrincipal(lineas) {
  for (let i = lineas.length - 1; i >= 0; i--) {
    try {
      const o = JSON.parse(lineas[i]);
      if (!o || typeof o !== "object" || o.isSidechain === true) continue;
      if (o.type === "assistant" && o.isApiErrorMessage !== true && o.message?.model !== "<synthetic>") return true;
    } catch {}
  }
  return false;
}

function leerTramoCola(fd, size, maxBytes) {
  const start = Math.max(0, size - maxBytes);
  const leerDesde = start > 0 ? start - 1 : 0;
  const len = size - leerDesde;
  const buf = Buffer.allocUnsafe(len);
  let off = 0;
  while (off < len) {
    const n = readSync(fd, buf, off, len - off, leerDesde + off);
    if (n <= 0) break;
    off += n;
  }
  const real = buf.subarray(0, off);
  const alineado = start === 0 || (real.length > 0 && real[0] === 0x0a);
  let texto = (start > 0 ? real.subarray(1) : real).toString("utf8");
  if (!alineado) {
    // Sin el comienzo del registro no se conoce su tipo ni el autor.
    const nl = texto.indexOf("\n");
    texto = nl < 0 ? "" : texto.slice(nl + 1);
  }
  return { start, lineas: texto.split(/\r?\n/).filter(Boolean) };
}

/** Lee sólo los últimos `maxBytes` del transcript (expandiendo si una línea grande oculta al último asistente) y conserva líneas alineadas al offset. */
export function leerColaTranscript(ruta, maxBytes = TAIL_BYTES) {
  if (typeof ruta !== "string" || !ruta) return [];
  let fd;
  try {
    fd = openSync(ruta, "r");
    const size = fstatSync(fd).size;
    if (size <= 0) return [];
    let ventana = Math.max(1, maxBytes);
    const tope = maxBytes >= TAIL_BYTES ? Math.max(maxBytes, MAX_COLA_BYTES) : maxBytes;
    let tramo = leerTramoCola(fd, size, ventana);
    while (!tieneAsistentePrincipal(tramo.lineas) && tramo.start > 0 && ventana < tope) {
      ventana = Math.min(tope, ventana * 2);
      tramo = leerTramoCola(fd, size, ventana);
    }
    return tramo.lineas;
  } catch {
    return [];
  } finally {
    if (fd !== undefined) {
      try {
        closeSync(fd);
      } catch {
        /* nada */
      }
    }
  }
}

const num = (x) => (typeof x === "number" && Number.isFinite(x) && x >= 0 ? x : 0);

/**
 * El `usage` que dice cuánto ocupa el contexto. Un mensaje con varias llamadas (el advisor: llamada, asesor, llamada) trae arriba la
 * SUMA de todas (dos llamadas de 140k = 280k); la ocupación es la de la última `iterations[]` de tipo `message`. Sin `iterations`, la de arriba.
 */
export function ocupacionDeUsage(u) {
  if (!u || typeof u !== "object") return null;
  const its = Array.isArray(u.iterations) ? u.iterations.filter((i) => i && typeof i === "object" && i.type === "message") : [];
  return its.length ? its[its.length - 1] : u;
}

/**
 * Tokens de contexto del último mensaje del asistente (sin subagentes ni sintéticos):
 * `input_tokens + cache_read_input_tokens + cache_creation_input_tokens`.
 * Si después de él hay un `compact_boundary`, el uso quedó viejo y devuelve `{ tokens: null, compactada: true }`.
 */
export function ultimoUsoDeLineas(lineas) {
  for (let i = lineas.length - 1; i >= 0; i--) {
    let o;
    try {
      o = JSON.parse(lineas[i]);
    } catch {
      continue;
    }
    if (!o || typeof o !== "object" || o.isSidechain === true) continue;
    if (o.type === "system" && o.subtype === "compact_boundary") return { tokens: null, compactada: true };
    if (o.type !== "assistant") continue;
    if (o.isApiErrorMessage === true || o.message?.model === "<synthetic>") continue;
    const u = ocupacionDeUsage(o.message?.usage);
    if (!u) continue;
    const tiene = ["input_tokens", "cache_read_input_tokens", "cache_creation_input_tokens"].some(
      (k) => typeof u[k] === "number" && Number.isFinite(u[k]) && u[k] >= 0,
    );
    if (!tiene) continue;
    return {
      tokens: num(u.input_tokens) + num(u.cache_read_input_tokens) + num(u.cache_creation_input_tokens),
      compactada: false,
    };
  }
  return { tokens: null, compactada: false };
}

const textoDeContenido = (c) =>
  typeof c === "string"
    ? c
    : Array.isArray(c)
      ? c
          .filter((b) => b && b.type === "text" && typeof b.text === "string")
          .map((b) => b.text)
          .join("\n")
      : "";

const TAG_NOTA_ABRE = "[[nota-compactar]]";
const TAG_NOTA_CIERRA = "[[/nota-compactar]]";

function abrirCerca(linea) {
  const m = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(linea);
  if (!m) return null;
  const char = m[1][0];
  if (char === "`" && m[2].includes("`")) return null;
  return { char, largo: m[1].length };
}

function cierraCerca(linea, cerca) {
  return new RegExp(`^ {0,3}${cerca.char}{${cerca.largo},}[ \\t]*$`).test(linea);
}

function buscarTagFueraDeCodigo(texto, objetivo, desde = 0) {
  let i = desde;
  let cerca = null;
  while (i < texto.length) {
    const enInicioLinea = i === 0 || texto[i - 1] === "\n";
    if (enInicioLinea) {
      const finLinea = texto.indexOf("\n", i);
      const corte = finLinea === -1 ? texto.length : finLinea;
      const linea = texto.slice(i, corte).replace(/\r$/, "");
      if (cerca) {
        if (cierraCerca(linea, cerca)) cerca = null;
        i = finLinea === -1 ? texto.length : finLinea + 1;
        continue;
      }
      const nueva = abrirCerca(linea);
      if (nueva) {
        cerca = nueva;
        i = finLinea === -1 ? texto.length : finLinea + 1;
        continue;
      }
    }
    if (!cerca && texto[i] === "`") {
      let largo = 1;
      while (i + largo < texto.length && texto[i + largo] === "`") largo++;
      let j = i + largo;
      let encontroCierre = false;
      while (j < texto.length) {
        if (texto[j] === "`") {
          let cierreLargo = 1;
          while (j + cierreLargo < texto.length && texto[j + cierreLargo] === "`") cierreLargo++;
          if (cierreLargo === largo) {
            i = j + cierreLargo;
            encontroCierre = true;
            break;
          }
          j += cierreLargo;
          continue;
        }
        j++;
      }
      if (encontroCierre) continue;
      i += largo;
      continue;
    }
    if (texto.startsWith(objetivo, i)) return i;
    i++;
  }
  return -1;
}

/** Extrae el último bloque no vacío entre `[[nota-compactar]]` y `[[/nota-compactar]]` de un texto (ignorando código inline y cercas). */
export function extraerNotaDeTexto(texto) {
  if (typeof texto !== "string" || !texto.includes(TAG_NOTA_ABRE)) return null;
  let hallada = null;
  let desde = 0;
  while (desde < texto.length) {
    const ini = buscarTagFueraDeCodigo(texto, TAG_NOTA_ABRE, desde);
    if (ini === -1) break;
    const despuesAbre = ini + TAG_NOTA_ABRE.length;
    const fin = buscarTagFueraDeCodigo(texto, TAG_NOTA_CIERRA, despuesAbre);
    if (fin === -1) break;
    const limpio = texto.slice(despuesAbre, fin).trim();
    if (limpio) hallada = limpio;
    desde = fin + TAG_NOTA_CIERRA.length;
  }
  return hallada;
}

const tsDe = (o) => {
  const t = typeof o?.timestamp === "string" ? Date.parse(o.timestamp) : NaN;
  return Number.isFinite(t) ? t : null;
};

/**
 * Última nota escrita por el asistente en la cola del transcript (ignora subagentes y sintéticos).
 * `trasCompact`: en `SessionStart(compact)`, el `compact_boundary` de esta compactación ya está al final y se salta una vez.
 */
export function ultimaNotaDeLineas(lineas, { trasCompact = false } = {}) {
  let vioCompact = false;
  let idActual = null;
  let acum = "";
  let tsActual = null;
  const contarBoundariesHasta = (hasta) => {
    let n = 0;
    for (let k = 0; k <= hasta && k < lineas.length; k++) {
      try {
        const x = JSON.parse(lineas[k]);
        if (x && typeof x === "object" && x.isSidechain !== true && x.type === "system" && x.subtype === "compact_boundary") n++;
      } catch {}
    }
    return n;
  };
  const revisarAcum = (hastaIdx) => {
    const n = extraerNotaDeTexto(acum);
    return n ? { texto: n, tsMs: tsActual, ciclo: contarBoundariesHasta(hastaIdx) } : null;
  };
  for (let i = lineas.length - 1; i >= 0; i--) {
    let o;
    try {
      o = JSON.parse(lineas[i]);
    } catch {
      continue;
    }
    if (!o || typeof o !== "object" || o.isSidechain === true) continue;
    if (o.type === "system" && o.subtype === "compact_boundary") {
      const r = revisarAcum(i);
      if (r) return r;
      idActual = null;
      acum = "";
      tsActual = null;
      if (trasCompact && !vioCompact) {
        vioCompact = true;
        continue;
      }
      return null;
    }
    if (o.type !== "assistant" || o.isApiErrorMessage === true || o.message?.model === "<synthetic>") continue;
    const t = textoDeContenido(o.message?.content);
    if (!t) continue;
    const mid = typeof o.message?.id === "string" && o.message.id ? o.message.id : null;
    if (mid !== null && mid === idActual) {
      acum = `${t}\n${acum}`;
      tsActual ??= tsDe(o);
    } else {
      const r = revisarAcum(i);
      if (r) return r;
      idActual = mid;
      acum = t;
      tsActual = tsDe(o);
    }
  }
  return revisarAcum(-1);
}

/** El texto de un archivo, o `""` si no está o no se puede leer. */
const leerTexto = (f) => {
  try {
    return readFileSync(f, "utf8");
  } catch {
    return "";
  }
};

/** Escribe `destino` de una (temporal en su carpeta y `rename`), en 0600. `mtime`: la fecha que tiene que conservar. */
function escribirAtomico(destino, texto, mtime = null) {
  const dir = path.dirname(destino);
  mkdirSync(dir, { recursive: true });
  const tmp = path.join(dir, `.tmp-${process.pid}-${Math.random().toString(36).slice(2, 8)}`);
  try {
    writeFileSync(tmp, texto, { mode: 0o600 });
    try {
      chmodSync(tmp, 0o600);
    } catch {
      /* en Windows el modo POSIX no aplica */
    }
    if (mtime) utimesSync(tmp, mtime, mtime);
    renameSync(tmp, destino);
  } catch (e) {
    try {
      rmSync(tmp, { force: true });
    } catch {
      /* nada */
    }
    throw e;
  }
}

function guardarNota(archivoNota, nota) {
  if (leerTexto(archivoNota) !== nota) escribirAtomico(archivoNota, nota);
}

const TOPE_AVISOS_BYTES = 64 * 1024;

/** Deja una línea en `<estado>/notas/avisos.log` (lo que el hook no pudo hacer). Al pasar el tope queda la mitad más nueva. */
function registrarAviso(dirNotas, sesion, ahoraMs, motivo) {
  try {
    const archivo = path.join(dirNotas, "avisos.log");
    mkdirSync(dirNotas, { recursive: true });
    const previo = leerTexto(archivo);
    if (previo.length > TOPE_AVISOS_BYTES) escribirAtomico(archivo, previo.slice(previo.indexOf("\n", previo.length / 2) + 1));
    appendFileSync(archivo, `${new Date(ahoraMs).toISOString()} ${sesion} ${motivo}\n`, { mode: 0o600 });
  } catch {
    /* mejor esfuerzo */
  }
}

/**
 * El nombre del lock con el que `pa --sesion` escribe la bitácora (`nombreLock` de app/electron/cli/base/lock.ts: el que lo tiene escucha en
 * ese socket o pipe, y se libera solo si muere). El hook no puede importar el TS; tests/nota-compactar-hook.test.ts compara los dos.
 */
export async function nombreLockBitacora(ruta, plat = process.platform, e = env) {
  const { createHash } = await import("node:crypto");
  const sha1 = (t) => createHash("sha1").update(t).digest("hex");
  if (plat !== "win32") return `\0trama-${sha1(path.posix.resolve(ruta))}`;
  const usuario = (e.USERNAME ?? e.USER ?? "usuario").toLowerCase().replace(/[^a-z0-9_-]/g, "-") || "usuario";
  return `\\\\.\\pipe\\trama-${usuario}-${sha1(path.win32.resolve(ruta).replace(/\//g, "\\").toLowerCase())}`;
}

/** Corre `hacer` con el lock de `ruta` tomado (el de `tomar`, base/lock.ts: se suelta solo si el proceso muere). `false` si siguió ocupado. */
async function conLock(ruta, esperaMs, hacer) {
  const net = await import("node:net");
  const nombre = await nombreLockBitacora(ruta);
  let lock = null;
  for (let quedan = Math.ceil(esperaMs / 50); ; quedan--) {
    lock = await new Promise((resolve, reject) => {
      const srv = net.createServer((s) => s.destroy());
      srv.once("error", (e) => (e.code === "EADDRINUSE" || e.code === "EACCES" ? resolve(null) : reject(e)));
      srv.listen(nombre, () => resolve(srv));
    });
    if (lock) break;
    if (quedan <= 0) return false;
    await new Promise((r) => setTimeout(r, 50));
  }
  try {
    return hacer();
  } finally {
    await new Promise((r) => lock.close(r));
  }
}

/** Cambia la bitácora con el lock de `pa` tomado, sin tocar su fecha (es la de lo último que anotó el líder). `false` si siguió ocupado. */
const cambiarBitacora = (archivo, cambiar, esperaMs) =>
  conLock(archivo, esperaMs, () => {
    const antes = readFileSync(archivo, "utf8");
    const despues = cambiar(antes);
    if (despues !== antes) escribirAtomico(archivo, despues, statSync(archivo).mtime);
    return true;
  });

/** El candado de devolución se tiene unos milisegundos: uno de más de un minuto es de un proceso que murió sin soltarlo. */
const CANDADO_VIEJO_MS = 60_000;

/** Qué carpeta es el candado (si otro lo soltó y lo volvió a tomar, cambia); `null` si no está. */
function huellaCandado(candado) {
  try {
    const st = statSync(candado);
    return { id: `${st.ino}:${st.mtimeMs}`, viejo: Date.now() - st.mtimeMs > CANDADO_VIEJO_MS };
  } catch {
    return null;
  }
}

/**
 * Descarta el candado si quedó huérfano. Se vuelve a mirar y se borra con el lock de su ruta tomado: de a un proceso, así ninguno borra el
 * candado nuevo que otro tomó después de descartar el viejo. `true` si lo descartó.
 */
export async function descartarCandadoViejo(candado) {
  if (!huellaCandado(candado)?.viejo) return false;
  return conLock(candado, 0, () => {
    if (!huellaCandado(candado)?.viejo) return false;
    rmdirSync(candado);
    return true;
  }).catch(() => false);
}

/** Qué transcript se miró y con qué umbrales: si no cambió, el hook ya hizo todo lo que tenía para hacer. `null` si no se puede saber. */
function huellaDe(transcript, umbrales) {
  try {
    const st = statSync(transcript);
    return [st.ino, st.size, st.mtimeMs, ...umbrales].join(":");
  } catch {
    return null;
  }
}

/** Cómo empieza lo que Trama le manda solo al líder (`MARCA_AVISO_TRAMA` de app/electron/avisos-worker.ts; los compara nota-compactar-hook.test.ts). */
export const MARCA_AVISO = "[Aviso automático de Trama]";
const ORIGEN_AUTOMATICO = new Set(["task-notification", "peer", "auto-continuation"]);

/** ¿Lo escribió la persona (`false`) o llegó solo (`true`)? `null` si esa línea no es un mensaje que abra o siga un turno. */
function mensajeAutomatico(o) {
  const encolado = o.type === "attachment" && o.attachment?.type === "queued_command" ? o.attachment : null;
  if (!encolado && (o.type !== "user" || o.isMeta === true || o.isCompactSummary === true)) return null;
  const contenido = encolado ? encolado.prompt : o.message?.content;
  if (Array.isArray(contenido) && contenido.some((b) => b?.type === "tool_result")) return null;
  const texto = textoDeContenido(contenido).trimStart();
  if (!texto || /^(?:<(?:command-|local-command)|\/compact\b|\[Request interrupted)/.test(texto)) return null;
  const origen = (encolado?.origin ?? o.origin)?.kind;
  return encolado?.commandMode === "task-notification" || ORIGEN_AUTOMATICO.has(origen) || texto.startsWith(MARCA_AVISO) || texto.replace(/^(?:\[trama\] [\s\S]*?\n\n)+/, "").startsWith("[[mensaje-de-lider ") || /^<(?:task-notification|cross-session-message)\b/.test(texto);
}

/**
 * ¿Se pide la frase de qué se está haciendo? Sólo si hay una persona en la conversación. Si Claude Code compactó a mitad de un turno
 * (`trigger: "auto"`), el turno sigue solo: cuenta quién lo abrió, y a un aviso automático no se le contesta. Con `/compact` todavía no se sabe
 * qué viene; el mismo pedido vale sólo si se le escribe a la persona. `null`: en estas líneas no se ve.
 */
export function pideRetomo(lineas) {
  let trigger = null;
  for (let i = lineas.length - 1; i >= 0; i--) {
    let o;
    try {
      o = JSON.parse(lineas[i]);
    } catch {
      continue;
    }
    if (!o || typeof o !== "object" || o.isSidechain === true) continue;
    if (o.type === "system" && o.subtype === "compact_boundary") trigger ??= o.compactMetadata?.trigger ?? "";
    const automatico = mensajeAutomatico(o);
    if (automatico === false) return true;
    if (automatico && trigger === "auto") return false;
  }
  return null;
}

/** `pideRetomo` sobre la cola del transcript; un turno largo puede tener el mensaje que lo abrió bastante más atrás. */
function pideRetomoEn(transcript, lineas) {
  let r = pideRetomo(lineas);
  for (const bytes of [2 * 1024 * 1024, MAX_COLA_BYTES]) if (r === null) r = pideRetomo(leerColaTranscript(transcript, bytes));
  return r === true;
}

/** Lo que el resumen tiene que conservar (texto plano para el stdout de PreCompact), o `""` si no hay bitácora ni nota de donde sacarlo. */
export async function instruccionesResumen({ sesion, hilos = estadoHilos(), idioma, esSubagente = false }) {
  if (esSubagente || !SESION_OK.test(sesion || "")) return "";
  const bitacora = leerTexto(path.join(hilos, "sesiones", `${sesion}.md`)).trim();
  const nota = leerTexto(path.join(hilos, "notas", `${sesion}.md`)).trim();
  if (!bitacora && !nota) return "";
  const { textoInstruccionesResumen } = await cargarTextos();
  return textoInstruccionesResumen({ idioma: idioma ?? idiomaDeLaApp(hilos), bitacora, nota });
}

const cargarTextos = () => import(pathToFileURL(path.join(path.dirname(fileURLToPath(import.meta.url)), "nota-compactar-textos.mjs")).href);

/** Lógica principal separada para tests (sin stdin ni salida del proceso). */
export async function decidir({
  evento,
  source,
  sesion,
  transcript,
  umbral = null,
  umbralTarea = null,
  base = null,
  hilos = estadoHilos(),
  ahoraMs = Date.now(),
  idioma,
  tailBytes = TAIL_BYTES,
  esSubagente = false,
  esWorker = false,
  esperaLockMs = 3000,
}) {
  if (!SESION_OK.test(sesion || "")) return null;
  if (evento === "SessionStart" && source !== "compact") return null;
  if (!["PostToolUse", "UserPromptSubmit", "PreCompact", "SessionStart"].includes(evento)) return null;

  const dirNotas = path.join(hilos, "notas");
  const archivoMarca = path.join(dirNotas, `${sesion}.pedida`);
  const archivoSugerida = path.join(dirNotas, `${sesion}.sugerida`);
  const archivoNota = path.join(dirNotas, `${sesion}.md`);
  // La bitácora de la sesión del líder (`pa --sesion`): la arma `pa`, no este hook; acá sólo se lee.
  const archivoSesion = path.join(hilos, "sesiones", `${sesion}.md`);
  const archivoDevuelta = path.join(dirNotas, `${sesion}.devuelta.md`);
  const archivoFirma = path.join(dirNotas, `${sesion}.devuelta.firma`);
  const candadoDevuelta = path.join(dirNotas, `${sesion}.devuelta.lock.d`);
  const archivoVisto = path.join(dirNotas, `${sesion}.visto`);
  const limpiarMarcas = () => {
    try {
      rmSync(archivoMarca, { force: true });
    } catch {
      /* nada */
    }
    try {
      rmSync(archivoSugerida, { force: true });
    } catch {
      /* nada */
    }
  };

  if (evento === "SessionStart") {
    limpiarMarcas();
    try {
      rmSync(archivoVisto, { force: true });
    } catch {
      /* nada */
    }
    const lineas = leerColaTranscript(transcript, tailBytes);
    const hallada = ultimaNotaDeLineas(lineas, { trasCompact: true });
    let hayArchivo = false;
    try {
      hayArchivo = statSync(archivoNota).isFile();
    } catch {}
    let sesionTxt = "";
    let sesionMin = null;
    try {
      sesionTxt = readFileSync(archivoSesion, "utf8").trim();
      sesionMin = Math.max(0, Math.floor((ahoraMs - statSync(archivoSesion).mtimeMs) / 60_000));
    } catch {
      sesionTxt = "";
    }
    if (!hayArchivo && !hallada && !sesionTxt) return null;

    let nota = "";
    let minutos = null;
    let archivo = "";
    let sinCandado = "";
    let mio = null;
    const retomo = !esWorker && pideRetomoEn(transcript, lineas);
    try {
      mkdirSync(dirNotas, { recursive: true });
      const fin = Date.now() + 2000;
      for (;;) {
        try {
          mkdirSync(candadoDevuelta);
          mio = huellaCandado(candadoDevuelta);
          break;
        } catch (e) {
          if (e?.code !== "EEXIST") throw e;
          if (await descartarCandadoViejo(candadoDevuelta)) continue;
          if (Date.now() >= fin) throw e;
          Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
        }
      }
    } catch (e) {
      sinCandado = e?.code || "error";
    }
    if (sinCandado) {
      // Sin el candado la nota no se toca (otra ejecución la está devolviendo, o quedó trabado), pero la bitácora es de sólo lectura.
      registrarAviso(dirNotas, sesion, ahoraMs, `no se tomó el candado de la nota al volver de compactar (${sinCandado}): ${sesionTxt ? "se devolvió sólo la bitácora" : "no había bitácora que devolver"}`);
      if (!sesionTxt) return null;
      const { textoDevolucionSesion, textoNotaSinDevolver, TOPE_SESION } = await cargarTextos();
      const idiomaFinal = idioma ?? idiomaDeLaApp(hilos);
      const partes = [textoDevolucionSesion({ idioma: idiomaFinal, sesion: sesionTxt, minutos: sesionMin, archivo: archivoSesion, retomo, tope: TOPE_SESION })];
      if (existsSync(archivoNota)) partes.push(textoNotaSinDevolver({ idioma: idiomaFinal, archivo: archivoNota }));
      return { hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: partes.join("\n\n---\n\n") } };
    }
    try {
      try {
        const guardada = readFileSync(archivoNota, "utf8").trim();
        let mtime = null;
        try {
          mtime = statSync(archivoNota).mtimeMs;
        } catch {
          mtime = null;
        }
        if (guardada) {
          nota = guardada;
          minutos = mtime !== null ? Math.max(0, Math.floor((ahoraMs - mtime) / 60_000)) : null;
          try {
            rmSync(archivoDevuelta, { force: true });
            renameSync(archivoNota, archivoDevuelta);
            archivo = archivoDevuelta;
          } catch {
            archivo = archivoNota;
          }
          try {
            const firma = hallada ? `${hallada.ciclo ?? 0}:${hallada.texto}` : `md:${nota}`;
            writeFileSync(archivoFirma, firma, { mode: 0o600 });
          } catch {}
        } else {
          try {
            rmSync(archivoNota, { force: true });
          } catch {
            /* nada */
          }
        }
      } catch {
        /* sin archivo: cae al transcript */
      }
      if (!nota && !hallada && !sesionTxt) return null;
      if (!nota && hallada) {
        const firma = `${hallada.ciclo ?? 0}:${hallada.texto}`;
        let previa = null;
        try {
          previa = readFileSync(archivoFirma, "utf8");
        } catch {
          previa = null;
        }
        if (previa !== firma) {
          try {
            mkdirSync(dirNotas, { recursive: true });
            writeFileSync(archivoFirma, firma, { mode: 0o600 });
          } catch {}
          nota = hallada.texto;
          let refMs = hallada.tsMs;
          if (refMs === null && typeof transcript === "string" && transcript) {
            try {
              refMs = statSync(transcript).mtimeMs;
            } catch {
              refMs = null;
            }
          }
          minutos = refMs !== null ? Math.max(0, Math.floor((ahoraMs - refMs) / 60_000)) : null;
        }
      }
      if (!nota && !sesionTxt) return null;
    } finally {
      try {
        if (huellaCandado(candadoDevuelta)?.id === mio?.id) rmdirSync(candadoDevuelta);
      } catch {}
    }
    const { textoDevolucionNota, textoDevolucionSesion, TOPE_HOOK, TOPE_SESION } = await cargarTextos();
    const idiomaFinal = idioma ?? idiomaDeLaApp(hilos);
    // La bitácora va primero (es la fuente de verdad de lo pendiente); la nota queda como complemento de lo que falte.
    // Claude Code corta `additionalContext` en 10 000 caracteres: entre las dos nunca pasan `TOPE_HOOK` (9 500).
    let texto = "";
    if (sesionTxt && nota) {
      const sep = "\n\n---\n\n";
      const disp = TOPE_HOOK - sep.length;
      const baseSesion = 6_000;
      const baseNota = disp - baseSesion;
      const sPrueba = textoDevolucionSesion({ idioma: idiomaFinal, sesion: sesionTxt, minutos: sesionMin, archivo: archivoSesion, retomo, tope: Math.min(TOPE_SESION, disp) });
      const nPrueba = textoDevolucionNota({ idioma: idiomaFinal, nota, minutos, archivo, tope: disp });
      let sFinal = sPrueba;
      let nFinal = nPrueba;
      if (sPrueba.length + sep.length + nPrueba.length > TOPE_HOOK) {
        const topeS = nPrueba.length <= baseNota ? Math.min(TOPE_SESION, disp - nPrueba.length) : Math.min(baseSesion, sPrueba.length);
        sFinal = sPrueba.length <= topeS ? sPrueba : textoDevolucionSesion({ idioma: idiomaFinal, sesion: sesionTxt, minutos: sesionMin, archivo: archivoSesion, retomo, tope: topeS });
        const topeN = Math.max(0, disp - sFinal.length);
        nFinal = nPrueba.length <= topeN ? nPrueba : textoDevolucionNota({ idioma: idiomaFinal, nota, minutos, archivo, tope: topeN });
      }
      texto = `${sFinal}${sep}${nFinal}`;
    } else if (sesionTxt) {
      texto = textoDevolucionSesion({ idioma: idiomaFinal, sesion: sesionTxt, minutos: sesionMin, archivo: archivoSesion, retomo, tope: Math.min(TOPE_SESION, TOPE_HOOK) });
    } else if (nota) {
      texto = textoDevolucionNota({ idioma: idiomaFinal, nota, minutos, archivo, retomo, tope: TOPE_HOOK });
    }
    return { hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: texto } };
  }

  // El `PostToolUse` de un subagente no debe copiar notas ajenas ni gastar `.pedida`/`.sugerida`.
  if (esSubagente || rutaEsSubagente(transcript)) return null;

  // La huella se saca antes de leer: si el transcript crece mientras tanto, la próxima vez se vuelve a mirar.
  const huella = evento === "PreCompact" ? null : huellaDe(transcript, [umbral, umbralTarea]);
  if (huella && leerTexto(archivoVisto) === huella) return null;

  const lineas = leerColaTranscript(transcript, tailBytes);
  const hallada = ultimaNotaDeLineas(lineas);
  let guardada = true;
  if (hallada) {
    try {
      guardarNota(archivoNota, hallada.texto);
    } catch {
      guardada = false; // mejor esfuerzo: sin `.visto` se reintenta en el próximo evento
    }
  }
  if (evento === "PreCompact") {
    const enDisco = leerTexto(archivoNota).trim();
    const falta = hallada ? enDisco !== hallada.texto : !enDisco;
    if (falta) registrarAviso(dirNotas, sesion, ahoraMs, hallada ? "se compacta y la última nota no se pudo guardar en disco" : "se compacta sin nota en disco");
    const bitacora = leerTexto(archivoSesion);
    if (!bitacora) return null;
    const { ponerAvisoSinNota, textoAvisoSinNota } = await cargarTextos();
    const aviso = falta ? textoAvisoSinNota({ idioma: idioma ?? idiomaDeLaApp(hilos), ahoraMs, transcript }) : null;
    const cambiar = (texto) => ponerAvisoSinNota(texto, aviso);
    if (cambiar(bitacora) === bitacora) return null;
    const puesto = await cambiarBitacora(archivoSesion, cambiar, esperaLockMs).catch(() => false);
    if (!puesto) registrarAviso(dirNotas, sesion, ahoraMs, "no se pudo actualizar el aviso de la nota en la bitácora");
    return null;
  }
  if (evento === "PostToolUse" && ultimaLineaEsSubagente(lineas)) return null;
  if (huella && guardada) {
    try {
      mkdirSync(dirNotas, { recursive: true });
      writeFileSync(archivoVisto, huella, { mode: 0o600 });
    } catch {
      /* sin huella se vuelve a leer */
    }
  }

  const conFuerte = typeof umbral === "number" && Number.isFinite(umbral) && umbral > 0;
  const conSuave = typeof umbralTarea === "number" && Number.isFinite(umbralTarea) && umbralTarea > 0;
  if (!conFuerte && !conSuave) return null;

  const uso = ultimoUsoDeLineas(lineas);
  if (
    uso.compactada ||
    (uso.tokens !== null && ((conFuerte && uso.tokens < umbral / 2) || (conSuave && uso.tokens < umbralTarea / 2)))
  ) {
    limpiarMarcas();
    return null;
  }
  if (uso.tokens === null) return null;

  const idiomaFinal = idioma ?? idiomaDeLaApp(hilos);
  const hookEventName = evento === "UserPromptSubmit" ? "UserPromptSubmit" : "PostToolUse";

  if (conFuerte && uso.tokens >= umbral) {
    try {
      mkdirSync(dirNotas, { recursive: true });
      writeFileSync(archivoMarca, `${Math.floor(ahoraMs / 1000)}\n`, { flag: "wx", mode: 0o600 });
    } catch {
      return null; // ya pedida en este ciclo (o sin dónde marcar: no repetir en cada turno)
    }
    const { textoPedidoNota } = await cargarTextos();
    return {
      hookSpecificOutput: {
        hookEventName,
        additionalContext: textoPedidoNota({ idioma: idiomaFinal, sesion: existsSync(archivoSesion), worker: esWorker }),
      },
    };
  }

  if (conSuave && uso.tokens >= umbralTarea) {
    try {
      mkdirSync(dirNotas, { recursive: true });
      writeFileSync(archivoSugerida, `${Math.floor(ahoraMs / 1000)}\n`, { flag: "wx", mode: 0o600 });
    } catch {
      return null;
    }
    // Sin `--base` (el techo con el que se midió el umbral) no se sabe cuánto es el 100 %: el aviso no dice un porcentaje inventado.
    const pct = typeof base === "number" && Number.isFinite(base) && base > 0 ? Math.min(99, Math.max(1, Math.round((uso.tokens * 100) / base))) : null;
    const { textoPedidoNotaSuave } = await cargarTextos();
    return {
      hookSpecificOutput: {
        hookEventName,
        additionalContext: textoPedidoNotaSuave({ idioma: idiomaFinal, pct, sesion: existsSync(archivoSesion), worker: esWorker }),
      },
    };
  }

  return null;
}

function main() {
  const { umbral, umbralTarea, base } = parsearArgs();
  let doc = {};
  try {
    doc = JSON.parse(readFileSync(0, "utf8"));
  } catch {
    return;
  }
  if (!doc || typeof doc !== "object") return;
  // Trama pasa su propia copia (`--de-trama`, con el umbral del modelo) y la de la persona sigue registrada: en la sesión que Trama
  // lanzó corre sólo la suya. La variable guarda el id de la sesión: un `claude` abierto a mano desde adentro la hereda y no le toca.
  if (!process.argv.includes("--de-trama") && env.TRAMA_NOTA_SESION && env.TRAMA_NOTA_SESION === doc.session_id) return;
  const esSubagente = Boolean(doc.agent_id || doc.parent_tool_use_id || rutaEsSubagente(doc.transcript_path));
  const listo = decidir({
    evento: doc.hook_event_name,
    source: doc.source,
    sesion: doc.session_id,
    transcript: doc.transcript_path,
    umbral,
    umbralTarea,
    base,
    esSubagente,
    esWorker: env.PA_WORKER === "1",
  }).then((r) => {
    if (r) process.stdout.write(JSON.stringify(r) + "\n");
  });
  if (doc.hook_event_name !== "PreCompact") return listo;
  // Después de `decidir`, que es quien deja la última nota en disco (y si falla, las instrucciones salen igual).
  return listo
    .catch(() => {})
    .then(() => instruccionesResumen({ sesion: doc.session_id, esSubagente }))
    .then((t) => {
      if (t) process.stdout.write(t + "\n");
    });
}

// Como programa corre; importado (los tests) no hace nada.
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  Promise.resolve()
    .then(main)
    .catch(() => {})
    .finally(() => process.exit(0));
}
