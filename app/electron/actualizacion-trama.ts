// El aviso de "hay una Trama nueva" (pie de la barra, hermano de los de Claude Code y agy): la instalada es la
// `version` de app/package.json; la última, el release más nuevo de GitHub (`releases/latest` del repo que dice el campo
// `repository` de app/package.json: ni el dueño ni el repo van escritos en el código), API pública, sin token. La interfaz lo pide al
// abrir, al enfocar la ventana, al volver la red y al volver a mostrarse (`leerAvisoTrama`); además el ciclo del motor lo mira cada 2
// min, sin bloquear nada. La consulta va con ETag (un 304 no gasta el límite de la API sin token); si GitHub limita (403/429) se espera
// lo que dice y no se muestra nada. Sin red o con GitHub caído, silencio: queda lo último que se supo y nunca se muestra un error por eso.
//
// Actualizar corre en el checkout de donde se instaló Trama, que anota `instalar-producto.sh` en
// `~/.config/trama/checkout` (una línea: la ruta). Sin ese archivo (instalación que no viene de un checkout git,
// como el payload de Windows) no hay aviso: no hay de dónde actualizar. Los pasos, por argv y sin shell:
//   git fetch <tag> (`argsTraerTag`)  ·  git checkout --detach refs/tags/<tag>  ·  bash motor/scripts/instalar-producto.sh
// El tag sale del release consultado y pasa por `TAG_RE` antes de llegar a git; el IPC de Actualizar no recibe
// argumentos. También se pide por la tailnet (no está en SOLO_PC_TAILNET). Con cambios sin commitear en el checkout no
// se toca nada. La instalada es la del proceso que corre (se lee una vez, al cargar): hasta reiniciar Trama sigue diciendo la vieja,
// aunque el disco ya tenga otra.
//
// Lo largo (bajar y compilar) va antes, de fondo: apenas se sabe de una versión nueva, `preparar-trama.ts` la deja compilada en una carpeta
// aparte. Actualizar entonces mira que la etiqueta siga en ese commit (`pasoTraerTag`; sin red, sigue), pone el checkout en el tag, cambia la
// app por la preparada y reinicia (`pasosAplicar`). Si no hay nada preparado para ese tag exacto, quedó a medias o no sirve, van los tres
// pasos de arriba. Las dos maneras arman la versión nueva entera
// fuera de la instalada, así que una falla o un corte deja andando la de antes; el checkout vuelve a donde estaba (`vuelta`).
//
// El instalador reinicia `trama-motor.service`: los líderes con turno en curso se cortan (quedan `dormido` y vuelven con
// `--resume`, sin perder historial): se pierde la respuesta que estaban escribiendo y lo que corrían por su cuenta (comandos,
// subagentes). Los workers no: corren aparte del motor, su resultado queda en disco y al volver se lo entrega al chat que los
// lanzó (leído para Linux; en Windows no está comprobado). Actualizar tiene dos modos (`pedir`): "ya"
// (la UI lo confirma diciendo qué se corta) y "esperar" (prepara si hace falta y recién para aplicar espera a que no haya líder trabajando
// ni worker vivo, dos miradas seguidas). "ya" también vale mientras espera, desde el primer momento: es «Reiniciar igual».
// El instalador corre suelto (detached, su salida a un archivo): el motor que lo lanzó muere a
// mitad, así que el estado (`trama-actualizacion.json`: esperando / instalando / hecho / error) vive en disco y el motor nuevo
// lo cierra (`estadoActual`: si el instalador ya no corre, mira su salida) para que la ventana avise "Trama X.Y.Z instalada".
//
// Lo que lee la interfaz (`trama:actualizacion`, `EstadoAct`). Las `fase` son las de siempre, para que una ventana vieja siga entendiendo;
// lo nuevo va en campos aparte, que ella ignora:
//   preparando          { fase: "nada", preparacion: "preparando", version }          de fondo: nadie la pidió, no hay nada que mostrar trabado
//   lista para aplicar  { fase: "nada", preparacion: "lista", version }
//   esperando a         { fase: "esperando", version, espera: ["nombre del chat", …], preparacion? }   sin `espera` y «preparando»: falta compilar
//   preparando (pedida) { fase: "instalando", paso: "bajando" | "compilando", … }     no había nada preparado: el camino de siempre
//   aplicando           { fase: "instalando", paso: "motor" | "ventana", … }          con lo preparado empieza directo acá
//   hecha               { fase: "hecho", version }
//   error               { fase: "error", error }
// En la ventana, `etapaTrama` (src/barra/version-pagina.ts) lo da en una palabra. Los nombres de `espera` no se guardan en el disco.
//   TRAMA_RELEASES_URL   la URL de `releases/latest` (en la prueba, un servidor local).
import { execFile, spawn } from "node:child_process";
import { closeSync, existsSync, openSync, readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ESTADO, escribirAtomico } from "./pa.js";
import { crearAlmacen, conRechazada } from "./arranque-seguro.js";
import { carpetaCopias, crearVersionAnterior, instalacionDe } from "./version-anterior.js";
import { textoT } from "./errores.js";
import { configTrama } from "./rutas.js";
import { hijoEnGrupo, matarArbol } from "./procesos.js";
import { silencio } from "./log.js";
import { comandosGpu, estadoJuego } from "./memoria-gpu.ts";
import { prefijoBajaPrioridad, SLICE_WORKERS } from "./cli/pa/prioridad.ts";
import { argsTraerTag, crearPreparador, SALIDA_OCUPADO, type FasePreparacion, type Preparador } from "./preparar-trama.js";
import { comparar, desdeArchivo, hayQueConsultar, normal, type Chequeo } from "./version.js";
import { historiaValida, previstoDe, sumarCorrida, tiemposValidos, totalPrevisto, vinetasDe, type Tiempos } from "./actualizacion-tiempos.ts";
import { textoConReintento } from "./reintento.ts";

const URL_RELEASE = (repo: string | null) => process.env.TRAMA_RELEASES_URL ?? (repo ? `https://api.github.com/repos/${repo}/releases/latest` : null);
/** Un tag de versión estricto: es lo único que llega a `git`. */
export const TAG_RE = /^v\d+\.\d+\.\d+$/;
export const tagValido = (s: unknown): s is string => typeof s === "string" && TAG_RE.test(s);

/** Lo que dijo GitHub → el tag ("v0.1.4"), o null si no es un release publicado con un tag como los nuestros. */
export function tagDeRelease(j: unknown): string | null {
  if (!j || typeof j !== "object") return null;
  const o = j as { tag_name?: unknown; draft?: unknown; prerelease?: unknown };
  if (o.draft === true || o.prerelease === true) return null;
  return tagValido(o.tag_name) ? o.tag_name : null;
}

/** "v0.1.4" → "0.1.4". */
export const versionDeTag = (tag: string) => tag.slice(1);

/** ¿La del release es más nueva que la instalada? Por semver (número a número), nunca por texto. */
export const esMasNueva = (instalada: string | null, tag: string | null) => !!tag && tagValido(tag) && normal(instalada) !== null && comparar(versionDeTag(tag), instalada) > 0;

/** "dueño/repo" de GitHub, de la URL o la abreviatura de `repository` ("https://github.com/o/r.git", "github:o/r"); null si no es de GitHub. */
export function repoDe(r: unknown): string | null {
  const url = typeof r === "string" ? r : r && typeof r === "object" ? (r as { url?: unknown }).url : null;
  const m = typeof url === "string" ? /^(?:github:|(?:git\+)?https:\/\/github\.com\/)([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/.exec(url.trim()) : null;
  return m ? m[1] : null;
}

/** Las notas del release (un link para el navegador); sólo de un tag y un repo válidos. */
export const urlNotas = (tag: string, repo: string | null) => (tagValido(tag) && repo && repoDe(`github:${repo}`) ? `https://github.com/${repo}/releases/tag/${tag}` : null);

/** `registro`: el paso corre suelto (detached) con su salida a ese archivo, para sobrevivir al motor que reinicia (ver arriba). */
export type Paso = { cmd: string; args: string[]; cwd: string; env?: Record<string, string>; timeoutMs: number; registro?: string };

/**
 * Los pasos de Actualizar, como argv (nada de shell). Tira si el tag no es `vX.Y.Z` o la ruta no es absoluta: el que
 * llama ya validó, esto es la última puerta antes de git. `--detach refs/tags/…` no puede leerse como opción ni como rama.
 * `TRAMA_SIN_REINICIO_VENTANA=1`: el instalador no reinicia la ventana (sería matar a quien lo corre): el usuario la reinicia.
 */
export function pasosActualizar(tag: string, checkout: string, registro?: string): Paso[] {
  if (!tagValido(tag)) throw new Error(`tag inválido: ${String(tag)}`);
  if (!path.isAbsolute(checkout) || checkout.includes("\0")) throw new Error("checkout inválido");
  return [
    { cmd: "git", args: argsTraerTag(tag), cwd: checkout, timeoutMs: 2 * 60_000 },
    { cmd: "git", args: ["-c", "advice.detachedHead=false", "checkout", "--detach", `refs/tags/${tag}`], cwd: checkout, timeoutMs: 2 * 60_000 },
    // `--fuente` explícito: la raíz del checkout, nunca lo que el script crea ser (así compila la app y anota el checkout).
    { cmd: "bash", args: [path.join(checkout, "motor", "scripts", "instalar-producto.sh"), "--fuente", checkout], cwd: checkout, env: { TRAMA_SIN_REINICIO_VENTANA: "1" }, timeoutMs: 30 * 60_000, ...(registro ? { registro } : {}) },
  ];
}

/**
 * El primer paso de Actualizar (traer la etiqueta) suelto, para antes de aplicar lo preparado y con un tope corto: sin red se aplica igual, con
 * lo que ya se sabía.
 */
export const pasoTraerTag = (tag: string, checkout: string): Paso => ({ ...pasosActualizar(tag, checkout)[0], timeoutMs: 15_000 });

/**
 * Los pasos de Actualizar con la versión ya preparada en `dir`: el checkout al tag (de ahí salen `pa`, los hooks y las skills) y el
 * instalador, que cambia la app por la preparada. Sin `fetch`: el que llama ya trajo la etiqueta (`pasoTraerTag`) y comprobó que es el mismo commit.
 */
export function pasosAplicar(tag: string, checkout: string, dir: string, registro?: string): Paso[] {
  if (!path.isAbsolute(dir) || dir.includes("\0")) throw new Error("carpeta inválida");
  const [, mover, instalar] = pasosActualizar(tag, checkout, registro);
  return [mover, { ...instalar, args: [...instalar.args, "--preparada", dir] }];
}

/** En qué está parado el checkout: la rama o el commit, para volver si la instalación no llega a cambiar nada. Null si no se entiende. */
export function dondeEsta(checkout: string): string | null {
  try {
    const l = readFileSync(path.join(checkout, ".git", "HEAD"), "utf8").trim();
    return vueltaValida(l.replace(/^ref: refs\/heads\//, "")) ?? null;
  } catch {
    return null;
  }
}
/** Un commit, o un nombre de rama que git no puede leer como opción. */
const vueltaValida = (x: unknown): string | undefined => (typeof x === "string" && /^[\w][\w./-]{0,200}$/.test(x) && !x.includes("..") ? x : undefined);

/** El checkout anotado por el instalador, si sigue siendo un checkout de Trama; si no, null. */
export function leerCheckout(env: NodeJS.ProcessEnv = process.env): string | null {
  try {
    const l = readFileSync(path.join(configTrama(env), "checkout"), "utf8").split("\n")[0].trim();
    if (!l || l.includes("\0") || !path.isAbsolute(l)) return null;
    return existsSync(path.join(l, ".git")) && existsSync(path.join(l, "motor", "scripts", "instalar-producto.sh")) ? l : null;
  } catch {
    return null;
  }
}

/** app/package.json (el del proceso que corre: electron/ y dist-electron/ están a la misma profundidad). */
function paquete(): { version?: unknown; repository?: unknown } {
  try {
    return JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  } catch {
    return {};
  }
}
/** La versión que dice el disco ahora: distinta de la que corre si la app ya se cambió y el motor todavía no se reinició. */
const versionEnDisco = (): string | null => normal(paquete().version);
const DEL_PROCESO = versionEnDisco();
export const versionInstalada = (): string | null => DEL_PROCESO;
export const repoDelPaquete = (): string | null => repoDe(paquete().repository);

export type Corrida = { code: number | null; salida: string; stdout?: string };
export type Correr = (paso: Pick<Paso, "cmd" | "args" | "cwd" | "timeoutMs" | "registro"> & { env?: Record<string, string>; alPid?: (pid: number) => void }) => Promise<Corrida>;

/** execFile (argv, sin shell) con el PATH de siempre; nunca rechaza. */
export const correrReal: Correr = (p) =>
  p.registro ? correrSuelto(p) : new Promise((listo) =>
    execFile(p.cmd, p.args, { cwd: p.cwd, windowsHide: true, timeout: p.timeoutMs, maxBuffer: 8 * 1024 * 1024, env: { ...process.env, ...p.env, GIT_TERMINAL_PROMPT: "0" } }, (err, stdout, stderr) => {
      const code = err ? (typeof (err as { code?: unknown }).code === "number" ? ((err as { code: number }).code) : null) : 0;
      listo({ code, stdout: String(stdout ?? ""), salida: `${String(stderr ?? "")}\n${String(stdout ?? "")}${err && code === null ? `\n${err.message}` : ""}` });
    }),
  );

/**
 * Un paso suelto: detached, con su salida a un archivo (no a un pipe: si muere quien lo lanzó, un pipe roto lo mataría por SIGPIPE).
 * Si el motor sigue vivo espera el final; si no, lo cierra `estadoActual` mirando el archivo. Nunca rechaza.
 */
function correrSuelto(p: Parameters<Correr>[0]): Promise<Corrida> {
  return new Promise((listo) => {
    let fd = -1;
    try {
      fd = openSync(p.registro!, "w");
      const hijo = spawn(p.cmd, p.args, { cwd: p.cwd, detached: hijoEnGrupo(), windowsHide: true, stdio: ["ignore", fd, fd], env: { ...process.env, ...p.env, GIT_TERMINAL_PROMPT: "0" } });
      const reloj = setTimeout(() => matarArbol(hijo.pid, "SIGTERM"), p.timeoutMs);
      const leer = () => { try { return readFileSync(p.registro!, "utf8"); } catch { return ""; } };
      hijo.on("error", (e) => (clearTimeout(reloj), listo({ code: null, salida: e.message })));
      hijo.on("exit", (code) => (clearTimeout(reloj), listo({ code, salida: leer() })));
      if (hijo.pid) p.alPid?.(hijo.pid);
      hijo.unref();
    } catch (e) {
      listo({ code: null, salida: e instanceof Error ? e.message : String(e) });
    } finally {
      if (fd >= 0) closeSync(fd);
    }
  });
}

/** La última línea con algo (el motivo corto de una falla). */
export const ultimaLinea = (s: string) => s.split("\n").map((l) => l.trim()).filter(Boolean).pop()?.slice(0, 200) ?? null;

/**
 * El instalador sale 0 aunque algo no se haya podido: las líneas `AVISO  app…` son la app que no quedó. «saqué X (ya no está en esta
 * versión)» es sólo informativo (instaladores hasta 0.2.61 lo marcaban AVISO): no es falla. Incidente 2026-11-10: 0.2.61 volvió atrás por eso.
 */
export const falloDelInstalador = (salida: string): string | null => {
  const l = salida.split("\n").find((x) => /^AVISO\s+app/.test(x) && !/^AVISO\s+app: saqué /.test(x));
  return l ? l.replace(/^AVISO\s+/, "").trim().slice(0, 200) : null;
};

/** ¿El instalador volvió a la versión de antes porque la nueva no arrancó? (`volver_atras` de instalar-producto.sh). */
export const volvioAtras = (salida: string): boolean => /^AVISO\s+app: la versión nueva no arrancó/m.test(salida);

/** `cambios`: las primeras viñetas de las notas; `tardaMs`: lo que tardó en las últimas veces (sin medidas, no está). */
export type Aviso = { instalada: string; ultima: string; sucio: boolean; notas: string | null; cambios?: string[]; tardaMs?: number };
/** Ajustes > "Check for updates": lo último que dijo GitHub (null si no se pudo saber) y si es más nueva que la instalada. */
export type Buscada = { ultima: string | null; nueva: boolean };
export type Actualizado = { ok: true; version: string } | { ok: false; error: string };
/** Lo que un reinicio del motor cortaría: líderes con un turno o un mensaje saliendo, workers vivos, integraciones; `leyendo`: la lista de workers se está releyendo (no se sabe). `nombres`: los chats que se esperan. */
export type Ocupacion = { lideres: number; workers: number; otras: number; leyendo: boolean; nombres?: string[]; detalle?: Corriendo[] };
/** Cada cosa que está corriendo, con su nombre, para decir qué le pasa a cada una. `chat`: el nombre del chat que lanzó a ese worker. */
export type Corriendo = { tipo: "chat" | "worker" | "integracion"; id: string; nombre: string; chat?: string; enCola?: true };
type HiloCorriendo = { id?: unknown; estado?: unknown; en_cola?: unknown; jefe_id?: unknown; titulo?: unknown; tarea?: unknown; proyecto?: unknown };
/** `chats`: los líderes cuya respuesta se cortaría. `workers`: los hilos que frenan un reinicio (relanzar.ts `frenaReinicio`). */
export function detalleDe(chats: Iterable<string>, workers: readonly HiloCorriendo[], integraciones: number, nombreDe: (sid: string) => string | null, corto: (tarea: string) => string): Corriendo[] {
  const texto = (x: unknown) => (typeof x === "string" ? x.trim() : "");
  return [
    ...[...chats].map((id): Corriendo => ({ tipo: "chat", id, nombre: nombreDe(id) ?? id.slice(0, 8) })),
    ...workers.map((h): Corriendo => {
      const id = texto(h.id);
      const chat = texto(h.jefe_id) ? nombreDe(texto(h.jefe_id)) : null;
      const nombre = texto(h.titulo) || (texto(h.tarea) && corto(texto(h.tarea))) || texto(h.proyecto) || id.slice(0, 8);
      return { tipo: "worker", id, nombre, ...(chat ? { chat } : {}), ...(h.en_cola === true && h.estado !== "trabajando" ? { enCola: true as const } : {}) };
    }),
    ...Array.from({ length: integraciones }, (_, i): Corriendo => ({ tipo: "integracion", id: `integracion-${i}`, nombre: "" })),
  ];
}
export const total = (o: Ocupacion) => o.lideres + o.workers + o.otras + (o.leyendo ? 1 : 0);
/**
 * En qué paso real va la instalación (`instalando`): bajando (git, y los paquetes y Electron si cambiaron), compilando (el build de la app),
 * motor (se reinicia con la versión nueva) y ventana (lanzador y unidad). `desde`: ms desde epoch en que empezó ese paso. `ultima`: ms desde epoch de la última
 * línea nueva que se vio en el log (con resolución de {@link RESOLUCION_ULTIMA_MS}); `registro`: la ruta de ese log (para «Ver registro»). Todos opcionales: un JSON viejo no los trae.
 */
export type PasoAct = "bajando" | "compilando" | "motor" | "ventana";
/** Cada cuánto se republica `ultima` mientras el log sigue creciendo (el aviso de «tarda de más» salta a los 3 min: 30 s alcanzan). */
export const RESOLUCION_ULTIMA_MS = 30_000;
export const PASOS_ACT: readonly PasoAct[] = ["bajando", "compilando", "motor", "ventana"];
export const pasoActValido = (x: unknown): x is PasoAct => typeof x === "string" && (PASOS_ACT as readonly string[]).includes(x);

/**
 * El último paso que marca el log del instalador (`trama-actualizacion.log`): `paso   compilando` (o el `hecho  app: instalando
 * dependencias y compilando…` de siempre), `paso   motor` y `paso   ventana` (los `echo` de instalar-producto.sh) abren cada uno. Sin marca: null (todavía
 * «bajando»; lo decide quien llama). El log no trae hora: `desde` es la de `previo` si el paso no cambió, y si no `ahora` (el momento en que se lo vio).
 */
export function pasoDesdeLog(texto: string, previo?: { paso?: PasoAct; desde?: number }, ahora: number = Date.now()): { paso: PasoAct; desde: number } | null {
  let paso: PasoAct | null = null;
  for (const l of texto.split("\n")) {
    if (/^paso\s+compilando\s*$/.test(l.trim()) || /^hecho\s+app: instalando dependencias y compilando/.test(l)) paso = "compilando";
    else if (/^paso\s+motor\s*$/.test(l.trim())) paso = "motor";
    else if (/^paso\s+ventana\s*$/.test(l.trim())) paso = "ventana";
  }
  if (!paso) return null;
  return { paso, desde: previo?.paso === paso && typeof previo.desde === "number" ? previo.desde : ahora };
}

/** En qué anda Actualizar (sobrevive al reinicio del motor; la tabla de lo que ve la persona está arriba). */
export type EstadoAct =
  | { fase: "nada"; preparacion?: FasePreparacion; version?: string }
  | { fase: "esperando"; version: string; preparacion?: FasePreparacion; espera?: string[] }
  | { fase: "instalando"; version: string; paso?: PasoAct; desde?: number; ultima?: number; registro?: string; /** Cuánto tardó cada paso las últimas veces. */ previsto?: Tiempos }
  | { fase: "hecho"; version: string }
  | { fase: "error"; error: string };
/** Lo que se guarda además: el pid del instalador y a dónde vuelve el checkout si no llega a cambiar la app. */
/** `tiempos`: lo que tardó cada paso ya terminado de esta instalación. */
type Interno = EstadoAct & { pid?: number; vuelta?: string; tiempos?: Tiempos; /** La versión de una instalación que quedó cortada. */ cortada?: string };
export type Modo = "ya" | "esperar";
export const modoValido = (x: unknown): x is Modo => x === "ya" || x === "esperar";

type Respuesta = { ok: boolean; status?: number; headers?: { get(nombre: string): string | null }; json(): Promise<unknown> };
type Traer = (url: string, init: { signal: AbortSignal; headers: Record<string, string> }) => Promise<Respuesta>;

export type Deps = {
  archivo?: string;
  traer?: Traer;
  correr?: Correr;
  checkout?: () => string | null;
  instalada?: () => string | null;
  ahora?: () => number;
  repo?: () => string | null;
  /** El ciclo del aviso y el reintento tras una falla de red (default: timers reales, sin retener el proceso). */
  cada?: (f: () => void, ms: number) => void;
  despues?: (f: () => void, ms: number) => void;
  /** Qué cortaría reiniciar el motor ahora (lo arma nucleo.ts). Sin esto, nada ocupa. */
  ocupacion?: () => Ocupacion;
  /** Dónde se anota el estado de Actualizar y la salida del instalador (default: junto a `archivo`). */
  archivoAct?: string;
  registro?: string;
  /** ¿Sigue vivo ese pid? */
  vivo?: (pid: number) => boolean;
  /** Cada cuánto mira el log del instalador para saber en qué paso va (ms; default 2000). */
  pasoMs?: number;
  /** Cada cuánto mira la espera (ms); tiene que ver `quietas` miradas seguidas sin nada ocupado. */
  esperaMs?: number;
  quietas?: number;
  /** Actualizar seguro: guarda la versión que corre antes de correr el instalador (default: la copia de version-anterior.ts, que sólo existe en una instalación). */
  antes?: () => Promise<void>;
  /** La versión que arranque-seguro desechó: no se ofrece otra vez (default: la del archivo de arranque). */
  rechazada?: () => string | null;
  /** Anota como desechada la versión que el instalador sacó (default: en el archivo de arranque). */
  rechazar?: (version: string) => Promise<unknown>;
  /** Quien compila de fondo la versión nueva (preparar-trama.ts). Sin él, Actualizar baja y compila después de tocar, como siempre. */
  preparador?: Preparador;
  /** La versión del disco (default: la de app/package.json, leída ahora). */
  enDisco?: () => string | null;
};

/** El respaldo de la versión instalada, antes de pisarla. Fuera de una instalación (desarrollo, pruebas) no hace nada. */
const antesReal = async () => {
  // La app ya se cambió y falta sólo reiniciar (un corte en el medio): lo del disco no es la que corre, no se guarda con su nombre.
  if (versionEnDisco() !== versionInstalada()) return;
  await crearVersionAnterior({
    almacen: crearAlmacen(path.join(ESTADO, "arranque.json")),
    version: versionInstalada() ?? "",
    inst: instalacionDe(process.env, fileURLToPath(new URL("..", import.meta.url)), os.homedir()),
    base: carpetaCopias(os.homedir()),
    reiniciar: () => {},
  }).guardarAntes();
};
const rechazadaReal = () => crearAlmacen(path.join(ESTADO, "arranque.json")).leer().rechazada;
const rechazarReal = (version: string) => crearAlmacen(path.join(ESTADO, "arranque.json")).cambiar((e) => conRechazada(e, version));

const SIN_OCUPAR: Ocupacion = { lideres: 0, workers: 0, otras: 0, leyendo: false };
const vivoReal = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as { code?: string }).code === "EPERM";
  }
};

/** Lo que contestó GitHub: un release (con su ETag), lo mismo que antes (304), un límite (403/429), otra falla o sin red. */
export type Consulta = { estado: "nueva"; tag: string; etag: string | null; cambios?: string[] } | { estado: "igual" } | { estado: "limite"; retryAfter: string | null; reset: string | null } | { estado: "fallo" } | { estado: "red" };

/**
 * Pregunta a GitHub por el último release. Con el ETag de la última respuesta va condicional: el 304 no gasta el límite de la API
 * sin token. Nunca rechaza ni muestra nada: sin red es "red", un límite es "limite" (se espera), lo demás es "fallo".
 */
export async function consultarRelease(traer: Traer = fetch, repo: string | null = repoDelPaquete(), etag: string | null = null): Promise<Consulta> {
  const url = URL_RELEASE(repo);
  if (!url) return { estado: "fallo" };
  try {
    const headers: Record<string, string> = { accept: "application/vnd.github+json", "user-agent": "trama" };
    if (etag) headers["if-none-match"] = etag;
    const r = await traer(url, { signal: AbortSignal.timeout(15_000), headers });
    if (r.status === 304) return { estado: "igual" };
    if (r.status === 403 || r.status === 429) return { estado: "limite", retryAfter: r.headers?.get("retry-after") ?? null, reset: r.headers?.get("x-ratelimit-reset") ?? null };
    if (!r.ok) return { estado: "fallo" };
    const j = (await r.json().catch(() => null)) as { body?: unknown } | null;
    const tag = tagDeRelease(j);
    const cambios = vinetasDe(j?.body);
    return tag ? { estado: "nueva", tag, etag: r.headers?.get("etag") ?? null, ...(cambios.length ? { cambios } : {}) } : { estado: "fallo" };
  } catch {
    return { estado: "red" };
  }
}

/** Cuánto esperar tras un límite de GitHub: Retry-After (segundos) o hasta x-ratelimit-reset (epoch); sin dato, 15 min. Entre 1 min y 1 h. */
export function pausaDeLimite(retryAfter: string | null, reset: string | null, ahora: number): number {
  const ra = Number(retryAfter);
  const rs = Number(reset);
  const ms = retryAfter && ra > 0 ? ra * 1000 : reset && rs > 0 ? rs * 1000 - ahora : PAUSA_LIMITE_MS;
  return Math.min(PAUSA_MAX_MS, Math.max(60_000, ms));
}

const PAUSA_LIMITE_MS = 15 * 60_000;
const PAUSA_MAX_MS = 60 * 60_000;
/** Cada cuánto se mira si hay una Trama nueva (los releases salen varias veces por día; CADA_MS de version.ts es el de Claude Code). */
export const CADA_TRAMA_MS = 2 * 60_000;
/** Entre dos consultas que salieron, como mínimo esto: los focos seguidos no martillan a GitHub. */
export const MINIMO_TRAMA_MS = 15_000;
/** Tras un fallo de red se reintenta a este plazo: la vuelta de la red se nota sin esperar al ciclo. */
export const REINTENTO_RED_MS = 30_000;
/** El ciclo corre un poco antes que la cadencia: setInterval y Date.now no siempre coinciden al milisegundo. */
const TOLERANCIA_MS = 5_000;

export function crearActualizacionTrama(deps: Deps = {}) {
  const archivo = deps.archivo ?? path.join(ESTADO, "trama-version.json");
  const correr = deps.correr ?? correrReal;
  const checkoutDe = deps.checkout ?? (() => leerCheckout());
  const instaladaDe = deps.instalada ?? versionInstalada;
  const ahora = deps.ahora ?? Date.now;
  const repoDeAqui = deps.repo ?? repoDelPaquete;
  let estado: Chequeo | null = null;
  let enCurso: Promise<Aviso | null> | null = null;
  let actualizando: Promise<Actualizado> | null = null;
  /** El resultado ya se mostró y falta sólo guardarlo: quien reintenta en ese momento espera eso, no recibe «ya en curso». */
  let cerrando = false;
  let armado = false;
  // La consulta a GitHub: el ETag va con `ultima` (es del mismo release); la pausa y el mínimo entre intentos espacian sin mostrar nada.
  let etag: string | null = null;
  let cambios: string[] = [];
  let intentoEn = 0;
  let pausaHasta = 0;
  let reintentoArmado = false;
  const cada = deps.cada ?? ((f: () => void, ms: number) => void setInterval(f, ms).unref());
  const despues = deps.despues ?? ((f: () => void, ms: number) => void setTimeout(f, ms).unref());
  const oyentes = new Set<(a: Aviso | null) => void>();
  // --- Actualizar: la espera y el estado que sobrevive al reinicio del motor ---
  const archivoAct = deps.archivoAct ?? path.join(path.dirname(archivo), "trama-actualizacion.json");
  const registro = deps.registro ?? path.join(path.dirname(archivo), "trama-actualizacion.log");
  const ocupacion = deps.ocupacion ?? (() => SIN_OCUPAR);
  const vivo = deps.vivo ?? vivoReal;
  const antes = deps.antes ?? antesReal;
  const rechazadaDe = deps.rechazada ?? rechazadaReal;
  const rechazar = deps.rechazar ?? rechazarReal;
  const esperaMs = deps.esperaMs ?? 5000;
  const quietas = deps.quietas ?? 2;
  const prep = deps.preparador;
  const enDiscoDe = deps.enDisco ?? versionEnDisco;
  let act: Interno | null = null;
  /** Los chats que se esperan, la última vez que se miró. */
  let esperaA: string[] = [];
  let reloj: NodeJS.Timeout | null = null;
  const oyentesAct = new Set<(e: EstadoAct) => void>();
  // --- Cuánto tardó cada paso las últimas veces que salió bien ---
  const archivoTiempos = path.join(path.dirname(archivoAct), "trama-tiempos.json");
  let historia: Tiempos[] | null = null;
  async function cargarHistoria(): Promise<Tiempos[]> {
    historia ??= await readFile(archivoTiempos, "utf8").then((t) => historiaValida(JSON.parse(t)), () => []);
    return historia;
  }
  /** Lo medido hasta acá más el paso que venía andando, cerrado ahora. */
  const cerrarPaso = (tiempos: Tiempos | undefined, paso: PasoAct | undefined, desde: number | undefined): Tiempos =>
    paso && typeof desde === "number" ? tiemposValidos({ ...tiempos, [paso]: ahora() - desde }) : (tiempos ?? {});
  /** La instalación salió bien: sus tiempos pasan a la historia. */
  async function anotarTiempos(t: Tiempos): Promise<void> {
    historia = sumarCorrida(await cargarHistoria(), t);
    await escribirAtomico(archivoTiempos, JSON.stringify(historia)).catch(silencio("actualizacion-trama"));
  }

  async function cargar(): Promise<Chequeo> {
    if (estado) return estado;
    try {
      const j = JSON.parse(await readFile(archivo, "utf8")) as Record<string, unknown>;
      estado = desdeArchivo(j, 1);
      etag = typeof j.etag === "string" ? j.etag : null;
      cambios = Array.isArray(j.cambios) ? j.cambios.filter((x): x is string => typeof x === "string") : [];
    } catch {
      estado = desdeArchivo(null, 1);
    }
    return estado;
  }
  // El chequeo lleva el «Dismiss» de la persona, y la instalación, que la haya dejado para después: si fallan, se reintentan.
  const escribirChequeo = textoConReintento((json) => escribirAtomico(archivo, json), { fallo: silencio("actualizacion-trama") });
  const escribirAct = textoConReintento((json) => escribirAtomico(archivoAct, json), { fallo: silencio("actualizacion-trama") });
  const guardar = (c: Chequeo) => escribirChequeo(JSON.stringify({ version: 1, ...c, etag, cambios })).catch(() => {});

  /** ¿El checkout tiene cambios sin commitear? (Lo sin seguimiento no cuenta: no frena un checkout de tag.) */
  async function sucioEn(checkout: string): Promise<boolean> {
    const r = await correr({ cmd: "git", args: ["status", "--porcelain", "--untracked-files=no"], cwd: checkout, timeoutMs: 15_000 });
    return r.code === 0 && (r.stdout ?? r.salida).trim() !== "";
  }

  /** El aviso de ahora a partir de lo guardado (sin red). */
  async function avisoDeEstado(c: Chequeo, checkout: string): Promise<Aviso | null> {
    const instalada = normal(instaladaDe());
    const ultima = normal(c.ultima);
    if (!instalada || !ultima || comparar(ultima, instalada) <= 0) return null;
    if (c.descartada && comparar(ultima, c.descartada) <= 0) return null;
    // La que arranque-seguro desechó por no arrancar bien no se ofrece de nuevo: se espera a una más nueva.
    if (normal(rechazadaDe()) === ultima) return null;
    const tardaMs = totalPrevisto(previstoDe(await cargarHistoria()), !!(await prep?.lista(`v${ultima}`, checkout)));
    return { instalada, ultima, sucio: await sucioEn(checkout), notas: urlNotas(`v${ultima}`, repoDeAqui()), ...(cambios.length ? { cambios } : {}), ...(tardaMs ? { tardaMs } : {}) };
  }

  /**
   * Una consulta a GitHub si toca: la cadencia (salvo `forzar`), la pausa de un límite y un mínimo entre intentos. Lo que contesta se
   * guarda (con su ETag); un límite espera; una falla de red reintenta pronto. Nunca rechaza ni muestra nada. Null: no salió.
   */
  async function consultar(forzar: boolean): Promise<Consulta | null> {
    const c = await cargar();
    const t = ahora();
    if (t < pausaHasta || t - intentoEn < MINIMO_TRAMA_MS) return null;
    if (!forzar && !hayQueConsultar(c.chequeado, t, CADA_TRAMA_MS - TOLERANCIA_MS)) return null;
    intentoEn = t;
    const r = await consultarRelease(deps.traer, repoDeAqui(), etag);
    if (r.estado === "nueva") {
      etag = r.etag;
      cambios = r.cambios ?? [];
      estado = { ...c, ultima: versionDeTag(r.tag), chequeado: t };
      await guardar(estado);
    } else if (r.estado === "igual") {
      estado = { ...c, chequeado: t };
      await guardar(estado);
    } else if (r.estado === "limite") pausaHasta = t + pausaDeLimite(r.retryAfter, r.reset, t);
    else if (r.estado === "red") reintentarEnRed();
    return r;
  }

  /** Un solo reintento armado a la vez: sin red, la vuelta se nota a los 30 s (no hace falta esperar al ciclo). */
  function reintentarEnRed() {
    if (reintentoArmado) return;
    reintentoArmado = true;
    despues(() => {
      reintentoArmado = false;
      void refrescar(true);
    }, REINTENTO_RED_MS);
  }

  /** El aviso de ahora (consulta si toca). Sin checkout anotado, nada. Nunca rechaza ni muestra errores. */
  function chequear(forzar: boolean): Promise<Aviso | null> {
    enCurso ??= (async () => {
      const checkout = checkoutDe();
      if (!checkout) return null;
      await consultar(forzar);
      const a = await avisoDeEstado(estado ?? (await cargar()), checkout);
      await quizasPreparar(a, checkout);
      return a;
    })()
      .catch(() => null)
      .finally(() => (enCurso = null));
    return enCurso;
  }

  /**
   * Con una versión nueva a la vista la prepara de fondo (sin esperarla); sin ninguna, limpia lo que haya quedado. Durante una
   * instalación no toca nada. Si no se pudo (sin red, un juego andando), lo vuelve a intentar la próxima vuelta del ciclo.
   */
  async function quizasPreparar(a: Aviso | null, checkout: string): Promise<void> {
    if (!prep) return;
    const e = await cargarAct();
    if (e.fase === "instalando" || actualizando) return;
    if (a && !a.sucio) void prep.preparar(`v${a.ultima}`, checkout, e.fase === "esperando");
    else if (!a && e.fase !== "esperando") void prep.limpiar().catch(silencio("actualizacion-trama"));
  }

  /** Lo que dispara una consulta sin que nadie la pida (el ciclo, el foco, la suspensión, el reintento): avisa a la barra. */
  function refrescar(forzar: boolean): Promise<Aviso | null> {
    return chequear(forzar).then((a) => (oyentes.forEach((f) => f(a)), a));
  }

  /** La primera vez que alguien pide el aviso (o el foco) arma el ciclo, cada 2 min. */
  function armar() {
    if (armado) return;
    armado = true;
    cada(() => void refrescar(false), CADA_TRAMA_MS);
  }

  /**
   * El aviso de ahora (o null). Lo pide la interfaz al abrir, al enfocar la ventana, al volver la red y al volver a mostrarse: consulta
   * ya (salvo el mínimo entre intentos) y avisa a la barra si cambió.
   */
  function leerAviso(): Promise<Aviso | null> {
    armar();
    return refrescar(true);
  }

  /**
   * Ajustes > "Check for updates": consulta ya (ni el ciclo ni el reintento) y avisa a la barra. Con un límite o sin consulta, lo
   * último que se supo; sin red o si GitHub no contesta bien, null (no sabe). Nunca rechaza.
   */
  async function buscar(): Promise<Buscada> {
    const checkout = checkoutDe();
    if (!checkout) return { ultima: null, nueva: false };
    const r = await consultar(true);
    if (r?.estado === "red" || r?.estado === "fallo") return { ultima: null, nueva: false };
    const c = estado ?? (await cargar());
    const a = await avisoDeEstado(c, checkout);
    await quizasPreparar(a, checkout);
    for (const f of oyentes) f(a);
    const ultima = normal(c.ultima);
    return { ultima, nueva: esMasNueva(instaladaDe(), ultima ? `v${ultima}` : null) };
  }

  /** "Ahora no": no avisar de esta versión (sí de la próxima). */
  async function descartar(): Promise<void> {
    const c = await cargar();
    if (!c.ultima || c.descartada === c.ultima) return;
    estado = { ...c, descartada: c.ultima };
    await guardar(estado);
    for (const f of oyentes) f(null);
  }

  const publico = (e: Interno): EstadoAct => {
    const { pid: _pid, vuelta: _vuelta, tiempos: _tiempos, cortada: _cortada, ...resto } = e;
    const p = prep?.estado() ?? null;
    if (resto.fase === "nada") return p && comparar(p.version, normal(instaladaDe())) > 0 ? { fase: "nada", preparacion: p.fase, version: p.version } : { fase: "nada" };
    if (resto.fase === "esperando") return { ...resto, ...(p?.version === resto.version ? { preparacion: p.fase } : {}), ...(esperaA.length ? { espera: esperaA } : {}) };
    if (resto.fase === "instalando") {
      const previsto = previstoDe(historia ?? []);
      return Object.keys(previsto).length ? { ...resto, previsto } : resto;
    }
    return resto as EstadoAct;
  };
  const avisarAct = (e: Interno) => oyentesAct.forEach((f) => f(publico(e)));
  // Lo que avanza la preparación se ve sólo donde se cuenta: con una instalación en curso o terminada no cambia nada.
  prep?.alCambiar(() => void cargarAct().then((e) => (e.fase === "nada" || e.fase === "esperando") && avisarAct(e)));
  async function poner(e: Interno): Promise<void> {
    act = e;
    await escribirAct(JSON.stringify({ version: 1, ...e })).catch(() => {});
    avisarAct(e);
  }
  async function cargarAct(): Promise<Interno> {
    if (act) return act;
    await cargarHistoria();
    try {
      const j = JSON.parse(await readFile(archivoAct, "utf8")) as Record<string, unknown>;
      const v = typeof j.version === "string" ? j.version : "";
      const pid = typeof j.pid === "number" ? j.pid : undefined;
      if (j.fase === "esperando" && v) act = { fase: "esperando", version: v };
      else if (j.fase === "instalando" && v) act = { fase: "instalando", version: v, ...(pid ? { pid } : {}), ...(vueltaValida(j.vuelta) ? { vuelta: vueltaValida(j.vuelta) } : {}), ...(pasoActValido(j.paso) ? { paso: j.paso } : {}), ...(typeof j.desde === "number" && Number.isFinite(j.desde) ? { desde: j.desde } : {}), ...(typeof j.ultima === "number" && Number.isFinite(j.ultima) ? { ultima: j.ultima } : {}), ...(typeof j.registro === "string" && j.registro ? { registro: j.registro } : {}), ...(j.tiempos ? { tiempos: tiemposValidos(j.tiempos) } : {}) };
      else if (j.fase === "hecho" && v) act = { fase: "hecho", version: v, ...(vueltaValida(j.vuelta) ? { vuelta: vueltaValida(j.vuelta) } : {}) };
      else if (j.fase === "error" && typeof j.error === "string") act = { fase: "error", error: j.error, ...(typeof j.cortada === "string" && j.cortada ? { cortada: j.cortada } : {}), ...(vueltaValida(j.vuelta) ? { vuelta: vueltaValida(j.vuelta) } : {}) };
      else act = { fase: "nada" };
    } catch {
      act = { fase: "nada" };
    }
    return act;
  }

  /** La instalación no llegó a cambiar la app: el checkout vuelve a donde estaba, así `pa` y los hooks siguen siendo los de la que corre. */
  async function volverCheckout(version: string, vuelta: string | undefined): Promise<void> {
    const checkout = checkoutDe();
    if (!vuelta || !checkout || enDiscoDe() === version) return;
    await correr({ cmd: "git", args: ["-c", "advice.detachedHead=false", "checkout", ...(/^[0-9a-f]{40,64}$/.test(vuelta) ? ["--detach"] : []), vuelta], cwd: checkout, timeoutMs: 2 * 60_000 });
  }

  /**
   * El estado de Actualizar. Un "instalando" que dejó un motor anterior (el instalador lo reinició) se cierra acá, mire lo
   * que mire la memoria o el disco (`cargarAct`): con el pid muerto, si es de una versión anterior a la instalada se descarta
   * sin avisar (es un estado viejo); si no, la salida del instalador dice si quedó (`AVISO app…` = no; sin el «listo.» del final y con
   * este motor todavía en la de antes, se cortó) y la ventana avisa "instalada" o el motivo. Con el instalador vivo no se toca.
   */
  async function estadoActual(): Promise<EstadoAct> {
    const e = await cargarAct();
    // Un "hecho" que nadie cerró y después se instaló otra más nueva (desde una terminal): ya no pide nada.
    if (e.fase === "hecho" && comparar(e.version, normal(instaladaDe())) < 0) await poner({ fase: "nada" });
    if (e.fase === "instalando" && !actualizando && !(e.pid && vivo(e.pid))) {
      const instalada = normal(instaladaDe());
      if (instalada && comparar(e.version, instalada) < 0) {
        await poner({ fase: "nada" });
      } else {
        let salida = "";
        try {
          salida = await readFile(registro, "utf8");
        } catch {}
        const falla = falloDelInstalador(salida);
        // Antes de cerrar con el error: así el aviso que sigue ya no la ofrece.
        if (volvioAtras(salida)) await rechazar(e.version).catch(silencio("actualizacion-trama"));
        const llego = !falla && !!e.pid && (e.version === instalada || /^listo\./m.test(salida));
        if (llego) await anotarTiempos(cerrarPaso(e.tiempos, e.paso, e.desde));
        // Cortada sin saber cómo terminó: se anota cuál era, por si la vuelta atrás se cuenta después.
        const cortada = !llego && !falla ? { cortada: e.version, ...(e.vuelta ? { vuelta: e.vuelta } : {}) } : {};
        const hecho = { fase: "hecho" as const, version: e.version, ...(e.vuelta ? { vuelta: e.vuelta } : {}) };
        await poner(llego ? hecho : { fase: "error", error: falla ?? textoT("main.tramaInterrumpida"), ...cortada });
        if (!llego) await volverCheckout(e.version, e.vuelta);
      }
    } else if ((e.fase === "error" && e.cortada) || (e.fase === "hecho" && comparar(e.version, normal(instaladaDe())) > 0)) {
      // trama-confirmar.service suma su aviso al registro cuando termina, que puede ser después de que un motor ya la cerró.
      const version = e.fase === "hecho" ? e.version : e.cortada!;
      const salida = await readFile(registro, "utf8").catch(() => "");
      if (volvioAtras(salida)) {
        await rechazar(version).catch(silencio("actualizacion-trama"));
        await volverCheckout(version, e.vuelta);
        await poner({ fase: "error", error: falloDelInstalador(salida) ?? textoT("main.tramaInterrumpida") });
      }
    }
    return publico(act ?? e);
  }

  function pararEspera() {
    if (reloj) clearInterval(reloj);
    reloj = null;
  }
  /** Mira qué hay ocupado; si cambiaron los chats que se esperan, lo dice. */
  function mirarOcupado(): boolean {
    const o = ocupacion();
    const antes = esperaA.join("\n");
    // Releyendo la lista de workers no se sabe quién es: valen los de recién.
    if (!o.leyendo) esperaA = total(o) > 0 ? (o.nombres ?? []) : [];
    if (act?.fase === "esperando" && esperaA.join("\n") !== antes) avisarAct(act);
    return total(o) > 0;
  }
  /** La espera: mira cada `esperaMs`; con la versión preparada (o sin poder prepararla) y `quietas` miradas seguidas sin nada ocupado, actualiza. */
  function armarEspera() {
    pararEspera();
    let seguidas = 0;
    reloj = setInterval(() => {
      // Cancelada mientras se armaba la espera: este reloj sobra.
      if (act?.fase !== "esperando") return pararEspera();
      if (mirarOcupado() || prep?.corriendo()) {
        seguidas = 0;
        return;
      }
      if (++seguidas < quietas) return;
      pararEspera();
      void actualizar();
    }, esperaMs);
    reloj.unref();
  }

  /** Lo que se puede decir ya, sin tocar nada: el checkout anotado, una versión nueva y limpio. */
  async function validar(): Promise<{ checkout: string; tag: string } | { error: string }> {
    const checkout = checkoutDe();
    if (!checkout) return { error: textoT("main.tramaSinCheckout") };
    const c = await cargar();
    const ultima = normal(c.ultima);
    const tag = ultima ? `v${ultima}` : null;
    if (!tag || !tagValido(tag) || !esMasNueva(instaladaDe(), tag)) return { error: textoT("main.tramaSinNueva") };
    if (await sucioEn(checkout)) return { error: textoT("main.tramaSucio", { ruta: checkout }) };
    return { checkout, tag };
  }

  /**
   * Lo que pide la UI. "ya": actualiza ahora, también si estaba esperando («Reiniciar igual»); "esperar": espera a que no haya líder
   * trabajando ni worker vivo, y mientras prepara la versión si no lo estaba. Con todo quieto y la versión lista (o sin poder prepararla)
   * es lo mismo que "ya". Contesta en cuanto arranca (el instalador reinicia al motor: la respuesta no puede esperar al final); el
   * progreso es el estado (`estadoActual`, `alCambiarActualizacion`). Nunca rechaza.
   */
  async function pedir(modo: Modo): Promise<Actualizado> {
    try {
      // Un "instalando" de un instalador que murió después de que arrancó este motor (seguía vivo al reiniciarlo) se cierra acá:
      // si no, Actualizar quedaba trabado en "ya en curso" para siempre.
      await estadoActual();
      if (cerrando) await actualizando;
      const e = await cargarAct();
      if ((e.fase === "esperando" && modo === "esperar") || e.fase === "instalando" || actualizando) return { ok: false, error: textoT("main.tramaYaEnCurso") };
      const v = await validar();
      if ("error" in v) return { ok: false, error: v.error };
      const version = versionDeTag(v.tag);
      const falta = modo === "esperar" && !!prep && !prep.fallo(v.tag) && !(await prep.lista(v.tag, v.checkout));
      if (modo === "esperar" && (mirarOcupado() || falta)) {
        // Mientras se validaba, otro pedido («ya», desde la otra pantalla) pudo arrancar la instalación: no se pisa con una espera.
        if (actualizando) return { ok: false, error: textoT("main.tramaYaEnCurso") };
        if (falta) void prep!.preparar(v.tag, v.checkout, true);
        await poner({ fase: "esperando", version });
        armarEspera();
      } else void actualizar();
      return { ok: true, version };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  /** Se arrepintió mientras esperaba. */
  async function cancelarEspera(): Promise<void> {
    if ((await cargarAct()).fase !== "esperando") return;
    pararEspera();
    await poner({ fase: "nada" });
  }

  /** Reconoció el "instalada" (o el error): vuelve a nada. No toca una espera ni una instalación en curso. */
  async function limpiar(): Promise<void> {
    const e = await cargarAct();
    if (e.fase === "hecho" || e.fase === "error") await poner({ fase: "nada" });
  }

  let siguiendo: NodeJS.Timeout | null = null;
  /**
   * El motor que arrancó a mitad de la instalación que lo reinició la sigue: anota el paso que marca el log y la cierra apenas muere el
   * instalador. Sin esto el paso quedaba en el último que vio el motor anterior, y «Actualizando…» hasta la próxima pregunta de la
   * ventana (cada 30 s; 27 s de más el 2026-12-23).
   */
  function seguirInstalador() {
    if (siguiendo) return;
    const parar = () => {
      if (siguiendo) clearInterval(siguiendo);
      siguiendo = null;
    };
    const mirar = async () => {
      const e = await cargarAct();
      if (e.fase !== "instalando" || actualizando) return parar();
      if (!(e.pid && vivo(e.pid))) return parar(), void (await estadoActual());
      const n = pasoDesdeLog(await readFile(registro, "utf8").catch(() => ""), e, ahora());
      if (n && n.paso !== e.paso && act === e) await poner({ ...e, ...n, ultima: n.desde, tiempos: cerrarPaso(e.tiempos, e.paso, e.desde) });
    };
    siguiendo = setInterval(() => void mirar().catch(silencio("actualizacion-trama")), deps.pasoMs ?? 2000);
    siguiendo.unref();
  }

  /** Al arrancar el motor: una espera que dejó el anterior sigue; una instalación que dejó el anterior se cierra, o se sigue hasta que termine. */
  async function retomar(): Promise<void> {
    const e = await cargarAct();
    if (e.fase === "esperando") {
      const v = prep ? await validar() : null;
      if (v && !("error" in v) && !(await prep!.lista(v.tag, v.checkout))) void prep!.preparar(v.tag, v.checkout, true);
      armarEspera();
    } else if ((await estadoActual()).fase === "instalando") seguirInstalador();
  }

  /** Actualizar: valida, mira que el checkout esté limpio y aplica lo preparado, o corre los tres pasos si no hay nada que sirva. Nunca rechaza. */
  function actualizar(): Promise<Actualizado> {
    actualizando ??= (async (): Promise<Actualizado> => {
      pararEspera();
      const deEspera = act?.fase === "esperando";
      const v = await validar();
      if ("error" in v) {
        if ((act?.fase ?? "nada") === "esperando") await poner({ fase: "error", error: v.error });
        return { ok: false, error: v.error };
      }
      const { checkout, tag } = v;
      const version = versionDeTag(tag);
      // El estado que se va armando mientras instala: el pid y el paso (git baja primero; el log del instalador marca los demás).
      let pidAct: number | undefined;
      let lista = (await prep?.lista(tag, checkout)) ?? null;
      let pasoAct: { paso: PasoAct; desde: number } = { paso: lista ? "motor" : "bajando", desde: ahora() };
      let ultimaAct = ahora();
      let vuelta: string | undefined;
      let tiempos: Tiempos = {};
      await cargarHistoria();
      // Venía de una espera y la cancelaron mientras se miraba: no se instala.
      if (deEspera && act?.fase !== "esperando") return { ok: false, error: "" };
      const instalando = () => poner({ fase: "instalando", version, ...(pidAct ? { pid: pidAct } : {}), ...(vuelta ? { vuelta } : {}), ...pasoAct, ultima: ultimaAct, registro, tiempos });
      await instalando();
      // La etiqueta pudo cambiar de commit desde que se preparó: entonces lo preparado es de otra cosa y va el camino de siempre.
      if (lista) {
        await correr(pasoTraerTag(tag, checkout));
        lista = (await prep?.lista(tag, checkout)) ?? null;
        if (!lista) {
          pasoAct = { paso: "bajando", desde: ahora() };
          await instalando();
        }
      }
      // Lo que estaba a medias no sirve y competiría por la CPU con la compilación de verdad.
      if (!lista) await prep?.cortar();
      // Actualizar seguro: la versión que corre queda guardada antes de pisarla (si algo sale mal, no frena la actualización).
      await antes().catch(silencio("actualizacion-trama"));
      const fallo = async (error: string, ocupado = false): Promise<Actualizado> => {
        await volverCheckout(version, vuelta);
        // Si no llegó a empezar porque había otro instalador andando, lo preparado sigue sirviendo para el próximo intento.
        if (lista && !ocupado) await prep?.descartar(tag);
        cerrando = true;
        await poner({ fase: "error", error });
        return { ok: false, error };
      };
      for (const paso of lista ? pasosAplicar(tag, checkout, lista, registro) : pasosActualizar(tag, checkout, registro)) {
        // Anotado antes de mover el checkout: si se corta la luz, el próximo motor sabe a dónde volverlo.
        if (paso.cmd === "git" && paso.args.includes("checkout")) {
          vuelta = dondeEsta(checkout) ?? undefined;
          if (vuelta) await instalando();
        }
        // El instalador reinicia al motor: este proceso puede morir acá. El pid queda anotado para que el motor nuevo sepa si sigue.
        // Con el instalador corriendo se mira su log cada tanto: si marcó otro paso, se anota con la hora en que se lo vio.
        let largo = -1;
        const mirar = paso.registro ? setInterval(() => {
          void readFile(paso.registro!, "utf8").then((t) => {
            const n = pasoDesdeLog(t, pasoAct, ahora());
            const ya = ahora();
            const creció = largo >= 0 && t.length !== largo;
            largo = t.length;
            if (n && n.paso !== pasoAct.paso) { tiempos = cerrarPaso(tiempos, pasoAct.paso, pasoAct.desde); pasoAct = n; ultimaAct = ya; void instalando(); }
            else if (creció && ya - ultimaAct >= RESOLUCION_ULTIMA_MS) { ultimaAct = ya; void instalando(); }
          }).catch(silencio("actualizacion-trama"));
        }, deps.pasoMs ?? 2000) : null;
        mirar?.unref();
        const r = await correr({ ...paso, alPid: (pid) => { pidAct = pid; void instalando(); } }).finally(() => { if (mirar) clearInterval(mirar); });
        // Si este proceso sobrevivió a la vuelta atrás del instalador, lo anota él.
        if (paso.cmd === "bash" && volvioAtras(r.salida)) await rechazar(version).catch(silencio("actualizacion-trama"));
        if (r.code !== 0) return fallo(ultimaLinea(r.salida) ?? `${paso.cmd} ${paso.args[0]}`, paso.cmd === "bash" && r.code === SALIDA_OCUPADO);
        const falla = paso.cmd === "bash" ? falloDelInstalador(r.salida) : null;
        if (falla) return fallo(falla);
      }
      cerrando = true;
      await anotarTiempos(cerrarPaso(tiempos, pasoAct.paso, pasoAct.desde));
      await poner({ fase: "hecho", version });
      return { ok: true, version };
    })()
      .catch(async (e: unknown): Promise<Actualizado> => {
        const error = e instanceof Error ? e.message : String(e);
        cerrando = true;
        await poner({ fase: "error", error });
        return { ok: false, error };
      })
      .finally(() => {
        actualizando = null;
        cerrando = false;
      });
    return actualizando;
  }

  return {
    leerAviso,
    buscar,
    descartar,
    actualizar,
    pedir,
    cancelarEspera,
    limpiar,
    retomar,
    estadoActual,
    instalando: () => act?.fase === "instalando",
    ocupacion,
    alCambiarAviso: (f: (a: Aviso | null) => void) => void oyentes.add(f),
    alCambiarActualizacion: (f: (e: EstadoAct) => void) => void oyentesAct.add(f),
  };
}

let ocupacionDelMotor: () => Ocupacion = () => SIN_OCUPAR;
/** nucleo.ts le da la ocupación del motor (líderes, workers); sin llamarla nada ocupa. */
export const armarActualizacionTrama = (ocupacion: () => Ocupacion) => void (ocupacionDelMotor = ocupacion);

/** El que compila de fondo: sólo en Linux y en una Trama instalada en su carpeta (ni un checkout de desarrollo, ni una AppImage, ni una prueba). */
function preparadorReal(): Preparador | undefined {
  if (process.platform !== "linux") return undefined;
  const inst = instalacionDe(process.env, fileURLToPath(new URL("..", import.meta.url)), os.homedir());
  if (inst?.tipo !== "carpeta") return undefined;
  const aqui = { cwd: os.homedir(), timeoutMs: 15_000 };
  return crearPreparador({
    datos: path.dirname(inst.app),
    archivo: path.join(ESTADO, "trama-preparacion.json"),
    registro: path.join(ESTADO, "trama-preparacion.log"),
    correr: correrReal,
    tagValido,
    // Vivo y además suyo: tras un apagón ese número puede ser de otro programa, y a éste se lo corta.
    vivo: (pid) => {
      try {
        return readFileSync(`/proc/${pid}/cmdline`, "utf8").split("\0").includes("--preparar");
      } catch {
        return false;
      }
    },
    juego: async () => estadoJuego((await correrReal({ ...aqui, cmd: comandosGpu(process.env, os.homedir()).tope, args: ["--json"] })).stdout ?? ""),
    prefijo: async () => {
      const slice = (await correrReal({ ...aqui, cmd: "systemd-run", args: ["--user", "--scope", "--quiet", `--slice=${SLICE_WORKERS}`, "true"] })).code === 0;
      return slice ? prefijoBajaPrioridad(process.env, "linux", () => true, { ignorarSinSlice: true }) : ["nice", "-n", "19", "ionice", "-c", "3"];
    },
  });
}
const trama = crearActualizacionTrama({ ocupacion: () => ocupacionDelMotor(), preparador: preparadorReal() });
export const leerAvisoTrama = () => trama.leerAviso();
export const buscarTrama = () => trama.buscar();
export const descartarTrama = () => trama.descartar();
/** Un modo que no es "ya" se toma como "esperar": lo que no se entiende nunca corta nada. */
export const pedirTrama = (modo: unknown) => trama.pedir(modoValido(modo) ? modo : "esperar");
export const cancelarEsperaTrama = () => trama.cancelarEspera();
export const limpiarTrama = () => trama.limpiar();
export const retomarTrama = () => trama.retomar();
export const estadoActualizacionTrama = () => trama.estadoActual();
/** ¿Actualizar está instalando ahora? Sin leer el disco: vale desde que el motor llamó a `retomarTrama`. */
export const instalandoTrama = () => trama.instalando();
export const ocupacionTrama = () => trama.ocupacion();
export const alCambiarAvisoTrama = (f: (a: Aviso | null) => void) => trama.alCambiarAviso(f);
export const alCambiarActualizacionTrama = (f: (e: EstadoAct) => void) => trama.alCambiarActualizacion(f);
