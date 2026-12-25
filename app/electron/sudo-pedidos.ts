// Pedidos de sudo de un líder: el líder pide correr un comando con sudo, la persona lo ve (cambia el comando si quiere) y aprueba con
// su clave o rechaza. Puro (la guardia, el ejecutor, la auditoría, las máquinas y el reloj se inyectan; el vencimiento usa setTimeout):
// lo prueba tests/sudo-pedidos.test.ts. Forma igual a preguntas-chat.ts.
//
// Reglas: la guardia de destructive-guard corre antes de crear la tarjeta y de nuevo sobre el texto editado. Un solo uso: lo que
// resuelve (ejecutar, rechazar, vencer) cierra el pedido. La clave sólo viaja por stdin (`correrSudo`), nunca en argv ni en env, y
// no se guarda: ni la auditoría, ni la vista, ni el resultado la llevan. Lo único que va a disco es la auditoría JSONL.
// La contraseña se comprueba ANTES de llamar a sudo (`comprobar`, clave-pc.ts): una mala por `sudo -S` suma dos fallos en pam_faillock y a
// los tres la cuenta queda bloqueada. El tope es el mismo de actualizar desde el celular. Si acá dio bien y sudo la rechaza al correr, queda
// trabado (`trabar`), y hasta que sudo la acepta no se comprueba otra: dos comandos a la vez serían dos rechazos.
//
// Todo corre adentro de un solo sudo (sudo-comando.ts): el programa ve el `SUDO_USER` de la persona, y el comando que no se puede dejar así,
// o que no se lee como es (caracteres invisibles), no se corre. Lo que corre como root no puede leer la contraseña (la entrada es `/dev/null` y
// lo que sudo no haya leído se tira antes), usa el PATH del sistema y, si es un guion, es el que se leyó (sudo-archivos.ts).
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { resolverMotor } from "./cli/pa/entorno.ts";
import { recursosDe } from "./comandos-instalar.ts";
import { configTrama } from "./rutas.ts";
import { SIN_PERMISO, type ResultadoClave } from "./clave-pc.ts";
import { cambioAlguno, leidoDe, type Leido, type Mirador, type VistaArchivos } from "./sudo-archivos.ts";
import { citado, porQueNoCorre, sinSudo, type NoCorre } from "./sudo-comando.ts";
import { archivosQueCorre, esGuion } from "./sudo-corre.ts";
import { cerrarAuditoria, rutaAuditoria } from "./sudo-historial.ts";

export type Maquina = { host?: string };
export type Maquinas = Record<string, Maquina>;
/** Las máquinas, fijas o leídas en cada uso (el núcleo relee el archivo: un cambio vale sin reiniciar). */
export type FuenteMaquinas = Maquinas | (() => Maquinas);
const maquinaDe = (f: FuenteMaquinas, nombre: string): Maquina | null => {
  const m = typeof f === "function" ? f() : f;
  return Object.hasOwn(m, nombre) ? m[nombre]! : null;
};

/**
 * Lo que devuelve el ejecutor: un comando que corrió, o por qué no llegó a correr (`error`; `clave_trabada`: sudo no aceptó la contraseña).
 * `sin respuesta`: se cortó la conexión, o no contestó a tiempo, antes de saber si arrancó. `sin final`: arrancó y no se sabe cómo terminó.
 */
export type Salida = { codigo: number; salida: string; stderr: string; error?: string };
/** `huellas`: los guiones que corre (ruta → sha256). Si alguno cambió, no corre. `alEntrar`: sudo aceptó la contraseña y el comando arrancó. */
export type Ejecutor = (maquina: string, comando: string, clave: string, huellas?: Record<string, string>, alEntrar?: () => void) => Promise<Salida>;
/** La guardia: el motivo si bloquea, `null` si el comando pasa. */
export type Guardia = (comando: string) => Promise<string | null> | string | null;
/**
 * Quién pide, según el núcleo. `comprobado`: el pedido trajo la etiqueta de un líder que está corriendo, y `nombre`/`proyecto` son los de
 * ese líder. Si no, son los del sid que el pedido dice ser (vacíos si no hay ninguno así): cualquiera puede decirlo.
 */
export type OrigenSudo = { comprobado: boolean; nombre: string; proyecto: string };
const SIN_ORIGEN: OrigenSudo = { comprobado: false, nombre: "", proyecto: "" };
export type Registro = { id: string; lider: string; origen?: OrigenSudo; maquina: string; comandoPedido: string; comandoFinal: string; editado: boolean; estado: string; codigo: number | null; ts: number };

/** Lo que el líder recibe cuando su pedido termina (una sola vez). */
export type ResultadoSudo =
  | { estado: "ejecutado"; salida: string; codigo: number; editado: boolean; comando: string }
  | { estado: "rechazado" }
  | { estado: "vencido" }
  | { estado: "bloqueado"; motivo: string }
  | { estado: "error"; motivo: string };

/** Lo que devuelve aprobar(): o el resultado final, o un error (el pedido sigue pendiente salvo que diga lo contrario). */
export type ResultadoAprobar = ResultadoSudo | ErrorClave | { error: "no pendiente" | "en curso" | "vacío" | string };
/** No se corrió nada por la contraseña. `clave_incorrecta`: con `quedan` intentos. `clave_tope`: frenado, faltan `minutos`. */
export type ErrorClave = { error: "clave_incorrecta"; quedan?: number; minutos?: number } | { error: "clave_tope"; minutos: number } | { error: "clave_en-curso" | "clave_sin-clave" | "clave_sin-sudo" | "clave_fallo" | "clave_vacia" | "clave_trabada" };

/** Lo que contesta `clave-pc.ts` como lo recibe la ventana (que lo pone en palabras); `null` si la contraseña es buena. */
export function errorDeClave(r: ResultadoClave): ErrorClave | null {
  if (r.ok) return null;
  if (r.motivo === "mal") return { error: "clave_incorrecta", quedan: r.quedan, minutos: r.minutos };
  if (r.motivo === "tope") return { error: "clave_tope", minutos: r.minutos };
  if (r.motivo === "trabado") return { error: "clave_trabada" };
  return { error: `clave_${r.motivo}` };
}

/** `host`: a dónde va la máquina, si no es ésta. */
export type PedidoSudoVista = { id: string; lider: string; maquina: string; host?: string; comando: string; motivo: string; creado: number; vence: number; origen: OrigenSudo; error?: string };

type Pendiente = PedidoSudoVista & { comandoPedido: string; resolver: (r: ResultadoSudo) => void; timer: ReturnType<typeof setTimeout>; enCurso: boolean; /** Lo que se le dice al líder si se rechaza o vence: pudo haber corrido. */ incierto?: string };


export { citado };

const HOST_OK = /^[A-Za-z0-9][\w.@:-]*$/;

/** Las máquinas de `~/.config/trama/maquinas-sudo.json`; sin archivo (o roto), sólo esta. Un host raro se tira. */
export const MAQUINAS_DEFAULT: Maquinas = { local: {} };
export function leerMaquinas(ruta = path.join(configTrama(), "maquinas-sudo.json")): Maquinas {
  let j: unknown;
  try {
    j = JSON.parse(readFileSync(ruta, "utf8"));
  } catch {
    return { ...MAQUINAS_DEFAULT };
  }
  if (!j || typeof j !== "object" || Array.isArray(j)) return { ...MAQUINAS_DEFAULT };
  const r: Maquinas = {};
  for (const [nombre, v] of Object.entries(j as Record<string, unknown>)) {
    if (!/^[\w-]+$/.test(nombre) || !v || typeof v !== "object") continue;
    const host = (v as { host?: unknown }).host;
    if (host === undefined) r[nombre] = {};
    else if (typeof host === "string" && HOST_OK.test(host)) r[nombre] = { host };
  }
  return Object.keys(r).length ? r : { ...MAQUINAS_DEFAULT };
}

/** Binarios por defecto: fuera de Windows, rutas absolutas (un PATH ajeno no cambia qué sudo corre). */
export function binariosPorDefecto(plat: NodeJS.Platform = process.platform): { sudo: string; ssh: string } {
  return plat === "win32" ? { sudo: "sudo", ssh: "ssh" } : { sudo: "/usr/bin/sudo", ssh: "/usr/bin/ssh" };
}

const LIMITE_SEG_DEFAULT = 900;
/** De más sobre `limiteSeg`, que lo corta allá: pasado eso no se espera más de este lado. */
const MARGEN_MS = 30_000;
/** ssh se da cuenta solo de que la red se colgó: a los 10 s al conectar, y al minuto sin que la otra máquina conteste. */
const SSH_VIVO = ["-o", "ConnectTimeout=10", "-o", "ServerAliveInterval=15", "-o", "ServerAliveCountMax=4"];
const LIMITE_SALIDA_DEFAULT = 1_000_000;
const MARCA_CORTE = "\n[salida cortada]";

/** El PATH de lo que corre como root: el del sistema, sin nada que la persona pueda escribir. */
export const PATH_ROOT = "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin";
/**
 * Lo primero que corre como root: `sh -c ADENTRO sh <segundos> <marca> [<guion> <huella>]… <comando>`. Tira lo que sudo no leyó de la entrada
 * (la contraseña, si no la pidió), mira que cada guion sea el que se leyó, avisa por stderr si el comando corre (`<marca>:corre`) o no
 * (`<marca>:cambio`; `<marca>:falta`, sin `/usr/bin/timeout`) y lo corre con la entrada en `/dev/null`. `timeout` corta desde adentro de sudo: un proceso sin root no lo mata.
 */
const ADENTRO = `PATH=${PATH_ROOT}; export PATH; /usr/bin/cat >/dev/null; exec </dev/null; s=$1; m=$2; shift 2; [ -x /usr/bin/timeout ] || { echo "$m:falta" >&2; exit 96; }; while [ $# -gt 1 ]; do [ "$(/usr/bin/sha256sum <"$1" | /usr/bin/cut -c1-64)" = "$2" ] || { echo "$m:cambio" >&2; exit 97; }; shift 2; done; echo "$m:corre" >&2; exec /usr/bin/timeout -k 5 "$s" /bin/sh -c "$1"`;

/**
 * El ejecutor real. `local`: `sudo -S -k -p "" -- /bin/sh -c ADENTRO …` con un entorno mínimo; otra máquina: lo mismo por ssh con BatchMode, y
 * el comando remoto empieza con `LC_ALL=C LANG=C /usr/bin/sudo`. La clave va sólo por stdin (+ salto de línea) y se cierra stdin. Cada
 * salida guarda hasta `limiteSalida` caracteres.
 * Del comando se saca el `sudo` de cada tramo (`sinSudo`) y corre en la carpeta personal (`CARPETA_SUDO`), acá y donde deja ssh.
 * De este lado espera hasta `esperaMs`: a un sudo colgado no lo puede matar nadie sin root, y ssh puede no enterarse de que se cortó.
 * En Windows no hay `local` (no se ejecuta sudo ahí).
 */
export function correrSudo(maquinas: FuenteMaquinas, bins: { sudo?: string; ssh?: string; plataforma?: NodeJS.Platform; limiteSeg?: number; esperaMs?: number; limiteSalida?: number } = {}): Ejecutor {
  const plat = bins.plataforma ?? process.platform;
  const porDefecto = binariosPorDefecto(plat);
  const seg = bins.limiteSeg ?? LIMITE_SEG_DEFAULT;
  const esperaMs = bins.esperaMs ?? seg * 1000 + MARGEN_MS;
  const tope = bins.limiteSalida ?? LIMITE_SALIDA_DEFAULT;
  return (maquina, comando, clave, huellas = {}, alEntrar = () => {}) => {
    const m = maquinaDe(maquinas, maquina);
    if (!m) return Promise.resolve({ codigo: -1, salida: "", stderr: "", error: "maquina desconocida" });
    if (!m.host && plat === "win32") return Promise.resolve({ codigo: -1, salida: "", stderr: "", error: "no disponible" });
    // Los que llaman ya lo miraron para decirlo antes de pedir la contraseña; acá no pasa ninguno igual.
    const raiz = sinSudo(comando);
    const no = porQueNoCorre(comando);
    if (raiz === null || no) return Promise.resolve({ codigo: -1, salida: "", stderr: "", error: no ?? "sudo adentro" });
    const marca = `trama-${randomUUID()}`;
    const deSudo = ["-S", "-k", "-p", "", "--", "/bin/sh", "-c", ADENTRO, "sh", String(seg), marca, ...Object.entries(huellas).flat(), raiz];
    // Lo justo del entorno: sin `env_reset`, sudo le pasa al comando el que recibe.
    const suyo = Object.fromEntries(["HOME", "USER", "LOGNAME"].flatMap((k) => (process.env[k] ? [[k, process.env[k]]] : [])));
    const [bin, args, env] = m.host
      ? [bins.ssh ?? porDefecto.ssh, ["-T", "-o", "BatchMode=yes", ...SSH_VIVO, m.host, `LC_ALL=C LANG=C /usr/bin/sudo ${deSudo.map(citado).join(" ")}`], undefined]
      : [bins.sudo ?? porDefecto.sudo, deSudo, { ...suyo, PATH: PATH_ROOT, LC_ALL: "C", LANG: "C" }];
    return new Promise<Salida>((resolver) => {
      let salida = "";
      let stderr = "";
      let cortada = false;
      let hecho = false;
      let entro = false;
      // Agrega d hasta el tope; lo que sobra se descarta y marca la salida como cortada.
      const añadir = (actual: string, d: string): string => {
        const falta = tope - actual.length;
        if (d.length <= falta) return actual + d;
        cortada = true;
        return actual + d.slice(0, Math.max(0, falta));
      };
      const salidaFinal = () => (cortada ? salida + MARCA_CORTE : salida);
      const fin = (r: Salida) => {
        clearTimeout(reloj);
        if (!hecho) resolver(r);
        hecho = true;
      };
      const p = spawn(bin, args, { windowsHide: true, stdio: ["pipe", "pipe", "pipe"], env, cwd: homedir() });
      p.stdout.setEncoding("utf8").on("data", (d: string) => (salida = añadir(salida, d)));
      p.stderr.setEncoding("utf8").on("data", (d: string) => {
        stderr = añadir(stderr, d);
        if (!entro && stderr.includes(`${marca}:`)) {
          entro = true;
          alEntrar();
        }
      });
      p.on("error", (e) => fin({ codigo: -1, salida: "", stderr: e.message, error: "no llegó a correr" }));
      /** `c`: con qué salió; `undefined`, no salió y no se espera más. */
      const terminar = (c: number | null | undefined) => {
        const codigo = c ?? -1;
        // La primera marca es la de `ADENTRO`: lo que escriba el comando viene después.
        const dice = new RegExp(`${marca}:(corre|cambio|falta)\\n`).exec(stderr)?.[1];
        const deEllos = stderr.replace(`${marca}:${dice}\n`, "");
        // Con 255 el que salió es ssh, y no se sabe qué pasó del otro lado. Un comando que sale con 255 se ve igual: también hay que fijarse.
        const cortado = c === undefined || (m.host && (c === null || c === 255));
        if (dice === "cambio") fin({ codigo, salida: "", stderr: "", error: "guion_cambio" });
        else if (dice === "falta") fin({ codigo, salida: "", stderr: "", error: "falta timeout" });
        else if (cortado || (c === null && !dice)) fin({ codigo, salida: "", stderr: "", error: dice === "corre" ? "sin final" : "sin respuesta" });
        else if (dice === "corre" || codigo === 0) fin({ codigo, salida: salidaFinal(), stderr: deEllos });
        // Sudo salió sin correrlo. Si no dice que este usuario no puede, no aceptó la contraseña: el texto cambia entre sudo y sudo-rs.
        else fin({ codigo, salida: "", stderr: deEllos, error: SIN_PERMISO.test(deEllos) ? "no llegó a correr" : "clave_trabada" });
      };
      // `exit` sin `close`: terminó, y algo que dejó corriendo tiene la salida abierta.
      let salio: number | null | undefined;
      p.on("exit", (c) => (salio = c));
      p.on("close", terminar);
      const reloj = setTimeout(() => {
        terminar(salio);
        p.kill("SIGKILL");
        for (const s of [p.stdin, p.stdout, p.stderr]) s.destroy();
        p.unref();
      }, esperaMs);
      p.stdin.on("error", () => {});
      p.stdin.end(clave + "\n");
      clave = "";
    });
  };
}

/** Cuánto se espera a la guardia antes de darla por colgada. */
export const TOPE_GUARDIA_MS = 5_000;
/** El motivo cuando la guardia no pudo opinar: el comando queda bloqueado. */
const sinRevisar = (porque: string): string => `no se pudo revisar el comando (${porque}): queda bloqueado por seguridad`;

/**
 * Dónde está destructive-guard en esta instalación; `null` si no está. En la AppImage (`app.asar`) es el que viaja en
 * `resources/comandos/motor`; en lo demás (checkout, `~/.local/share/trama`, Windows) lo resuelve `resolverMotor`, como los otros hooks.
 */
export function rutaGuardia(env: NodeJS.ProcessEnv = process.env, desde = path.dirname(fileURLToPath(import.meta.url))): string | null {
  const recursos = recursosDe(path.join(desde, "sudo-pedidos.js"));
  const hooks = recursos ? path.join(recursos, "motor", "hooks") : resolverMotor(env, { desde: path.join(desde, "cli", "pa") }).hooks;
  const hook = path.join(hooks, "destructive-guard.mjs");
  return existsSync(hook) ? hook : null;
}

/**
 * La guardia de destructive-guard: corre el hook con el comando por stdin. Falla cerrada: sólo un 0 deja pasar; 2 bloquea con el motivo
 * del hook, y si el hook no está, no arranca, no lee el pedido, sale con otro código o pasa de `topeMs`, bloquea diciendo que no se pudo
 * revisar. `process.execPath` puede ser Electron: `ELECTRON_RUN_AS_NODE` lo hace correr como node.
 */
export function guardiaDestructiva(hook?: string, env: NodeJS.ProcessEnv = process.env, topeMs = TOPE_GUARDIA_MS): Guardia {
  return (comando) =>
    new Promise((resolver) => {
      try {
        // Se busca en cada pedido: una actualización puede mover el motor con Trama abierta.
        const ruta = hook ?? rutaGuardia(env);
        if (!ruta || !existsSync(ruta)) return resolver(sinRevisar("no encuentro destructive-guard"));
        const p = spawn(process.execPath, [ruta], { windowsHide: true, env: { ...env, ELECTRON_RUN_AS_NODE: "1" }, stdio: ["pipe", "pipe", "pipe"] });
        const timer = setTimeout(() => {
          resolver(sinRevisar("destructive-guard no contestó a tiempo"));
          p.kill("SIGKILL");
        }, topeMs);
        const fin = (motivo: string | null) => {
          clearTimeout(timer);
          resolver(motivo);
        };
        let err = "";
        let sinLeer = false;
        p.stderr.setEncoding("utf8").on("data", (d: string) => (err += d));
        p.stdout.resume();
        p.on("error", () => fin(sinRevisar("destructive-guard no arrancó")));
        p.on("close", (codigo) => {
          if (codigo === 2) fin(err.trim() || "bloqueado por destructive-guard");
          else if (codigo !== 0) fin(sinRevisar(`destructive-guard falló, código ${codigo ?? "ninguno"}`));
          else fin(sinLeer ? sinRevisar("destructive-guard no leyó el pedido") : null);
        });
        p.stdin.on("error", () => (sinLeer = true));
        p.stdin.end(JSON.stringify({ tool_name: "Bash", tool_input: { command: comando } }));
      } catch {
        resolver(sinRevisar("destructive-guard no arrancó"));
      }
    });
}

/** La auditoría en disco (JSONL, en el directorio de estado de la app). Sin clave, nunca. */
export function auditorEnDisco(ruta = rutaAuditoria()): (r: Registro) => void {
  return (r) => {
    try {
      mkdirSync(path.dirname(ruta), { recursive: true });
      // Sólo para su dueño: lleva los comandos enteros. La que ya estaba se cierra antes de sumarle nada.
      cerrarAuditoria(ruta);
      appendFileSync(ruta, JSON.stringify(r) + "\n", { encoding: "utf8", mode: 0o600 });
    } catch {
      // la auditoría no puede tirar el pedido: si falla, se sigue
    }
  };
}

export type DepSudo = {
  ahora: () => number;
  correr: Ejecutor;
  auditar: (r: Registro) => void;
  guardia: Guardia;
  /** Los guiones que corre un comando en esa máquina. */
  archivos: Mirador;
  /** Comprueba la contraseña en esa máquina antes de llamar a sudo. */
  comprobar: (maquina: string, clave: string) => Promise<ResultadoClave>;
  /** Sudo no aceptó una contraseña que `comprobar` dio por buena: que no se pruebe ninguna más. */
  trabar: () => Promise<void>;
  maquinas: FuenteMaquinas;
  venceMs?: number;
};

/** Tope de pedidos de sudo pendientes a la vez: lo que pase se rechaza en pedir(). */
export const MAX_PENDIENTES = 5;

/** `null` si se sabe qué pasó. */
const dudaDe = (error: string | undefined, maquina: string): string | null =>
  error === "sin respuesta"
    ? `no sé si llegó a correr en ${maquina}: se cortó la conexión o no contestó a tiempo. Fijate antes de repetirlo`
    : error === "sin final"
      ? `empezó a correr en ${maquina} y no sé cómo terminó: se cortó la conexión o no contestó a tiempo. Fijate antes de repetirlo`
      : null;

/** Lo que se le contesta al líder: lo puede escribir de nuevo. */
const SE_DEVUELVE: Partial<Record<NoCorre, string>> = {
  "sudo adentro": "el comando ya corre entero como root: mandalo sin `sudo` adentro (ni con opciones, ni entre comillas)",
  "barra suelta": "hay una barra invertida con espacios después, al final de una línea: no une las líneas y lo de abajo corre aparte. Sacá esos espacios",
  "sin ruta": "no se puede saber qué archivo corre: escribí su ruta entera, sin variables, comodines ni `~` (como root es otra carpeta)",
};

export function crearSudoPedidos(d: DepSudo) {
  const venceMs = d.venceMs ?? 10 * 60_000;
  const pendientes_ = new Map<string, Pendiente>();
  const oyentes = new Set<(v: PedidoSudoVista[]) => void>();
  let probando = false;

  /** Comprueba la contraseña y corre. De a una hasta que sudo la acepta; si no la acepta, queda trabado. */
  async function conClave(maquina: string, comando: string, clave: string, huellas: Record<string, string>): Promise<{ mal: ErrorClave; rechazada?: true } | Salida> {
    if (probando) return { mal: { error: "clave_en-curso" } };
    probando = true;
    const soltar = () => void (probando = false);
    try {
      const c = await d.comprobar(maquina, clave);
      const mal = errorDeClave(c);
      if (mal) return { mal, ...(!c.ok && c.motivo === "trabado" && c.recien ? { rechazada: true as const } : {}) };
      const r = await d.correr(maquina, comando, clave, huellas, soltar);
      if (r.error !== "clave_trabada") return r;
      await d.trabar();
      return { mal: { error: "clave_trabada" }, rechazada: true };
    } finally {
      clave = "";
      soltar();
    }
  }

  const hostDe = (maquina: string) => maquinaDe(d.maquinas, maquina)?.host;
  const vista = (p: Pendiente): PedidoSudoVista => ({ id: p.id, lider: p.lider, maquina: p.maquina, ...(hostDe(p.maquina) ? { host: hostDe(p.maquina) } : {}), comando: p.comando, motivo: p.motivo, creado: p.creado, vence: p.vence, origen: p.origen, ...(p.error ? { error: p.error } : {}) });
  const avisar = () => {
    const v = pendientes();
    for (const cb of oyentes) cb(v);
  };
  const auditar = (p: Pendiente, estado: string, comandoFinal: string, codigo: number | null) =>
    d.auditar({ id: p.id, lider: p.lider, origen: p.origen, maquina: p.maquina, comandoPedido: p.comandoPedido, comandoFinal, editado: comandoFinal !== p.comandoPedido, estado, codigo, ts: d.ahora() });
  /** Cierra el pedido con su resultado: se saca de pendientes, se audita y se libera la promesa (una sola vez). */
  const cerrar = (p: Pendiente, r: ResultadoSudo, estado: string, codigo: number | null = null, comandoFinal = p.comandoPedido) => {
    clearTimeout(p.timer);
    pendientes_.delete(p.id);
    auditar(p, estado, comandoFinal, codigo);
    p.resolver(p.incierto && r.estado !== "ejecutado" ? { estado: "error", motivo: p.incierto } : r);
    avisar();
  };
  const vencer = (p: Pendiente) => {
    if (p.enCurso || !pendientes_.has(p.id)) return;
    cerrar(p, { estado: "vencido" }, "vencido");
  };

  /**
   * Los guiones que corre ese pedido con `comando`. `deLejos` (quien pide no está en la PC) dice si un archivo que el comando del pedido no
   * nombraba (o no corría) se puede mirar: sin eso, editar el comando leería cualquier archivo que se escriba, o diría si está.
   */
  async function mirar(p: Pendiente, comando: string, deLejos?: (ruta: string) => Promise<boolean>): Promise<VistaArchivos> {
    if (!deLejos || comando === p.comando) return d.archivos(p.maquina, comando);
    const corre = (c: string) => archivosQueCorre(sinSudo(c) ?? c);
    const { archivos: van, dudoso } = corre(comando);
    if (dudoso !== null) return { error: "sin ruta" };
    const delPedido = corre(p.comando).archivos;
    const nombrados = new Set(delPedido.map((a) => a.ruta));
    // Uno que el pedido sólo nombraba como dato (`nginx -c X`) no vale para pasar a correrlo (`bash X`): eso lo muestra entero.
    const corridos = new Set(delPedido.filter(esGuion).map((a) => a.ruta));
    const nuevos = van.filter((a) => !(esGuion(a) ? corridos : nombrados).has(a.ruta)).map((a) => a.ruta);
    if (!nuevos.length) return d.archivos(p.maquina, comando);
    // En otra máquina no hay cómo saber qué es cada archivo.
    if (hostDe(p.maquina)) return { error: "en pc" };
    // Como los va a mirar la sonda: desde la carpeta personal, y uno sin carpeta, en las del sistema.
    const enteras = nuevos.map((r) => (r.startsWith("/") ? r : r.includes("/") ? `${homedir()}/${r}` : null));
    // Antes de mirar: si no, la respuesta diría si el archivo está.
    for (const r of enteras) if (r === null || !(await deLejos(r))) return { error: "en pc" };
    const v = await d.archivos(p.maquina, comando);
    if ("error" in v) return v;
    // Y después, por si un enlace cambió en el medio.
    for (const a of v.archivos) if (enteras.includes(a.ruta) && !(await deLejos(a.real))) return { error: "en pc" };
    return v;
  }

  /** Que lo que va a correr sea lo que se leyó: el mismo host y los mismos guiones. Da sus huellas, o por qué no corre. */
  async function revisar(maquina: string, comando: string, leido: Leido, mirarlos = () => d.archivos(maquina, comando)): Promise<{ huellas: Record<string, string> } | { error: string }> {
    // Una página vieja no dice el host: en ésta da igual; en otra no se sabe a dónde creyó la persona que iba.
    if ((leido.host ?? "") !== (hostDe(maquina) ?? "")) return { error: "cambio" };
    const v = await mirarlos();
    if ("error" in v) return v;
    return cambioAlguno(v.archivos, leido) ? { error: "guion_cambio" } : { huellas: Object.fromEntries(v.archivos.map((a) => [a.ruta, a.huella])) };
  }

  function pendientes(): PedidoSudoVista[] {
    return [...pendientes_.values()].map(vista);
  }

  return {
    /** Un líder pide correr `comando` con sudo en `maquina`. Resuelve cuando el pedido termina (una sola vez). */
    pedir(p: { lider: string; comando: string; motivo: string; maquina: string; origen?: OrigenSudo }): Promise<ResultadoSudo> {
      return (async (): Promise<ResultadoSudo> => {
        // Uno con caracteres invisibles, o que corre algo de una carpeta temporal, entra igual: la persona lo ve y no lo puede aprobar.
        const no = porQueNoCorre(p.comando);
        const devuelto = no && SE_DEVUELVE[no];
        if (devuelto) return { estado: "error", motivo: devuelto };
        let motivoBloqueo: string | null;
        try {
          motivoBloqueo = await d.guardia(p.comando);
        } catch {
          motivoBloqueo = sinRevisar("la guardia falló");
        }
        if (motivoBloqueo) return { estado: "bloqueado", motivo: motivoBloqueo };
        if (!maquinaDe(d.maquinas, p.maquina)) return { estado: "error", motivo: `máquina desconocida: ${p.maquina}` };
        if (pendientes_.size >= MAX_PENDIENTES) return { estado: "error", motivo: "demasiados pedidos de sudo pendientes" };
        const creado = d.ahora();
        const id = randomUUID();
        return new Promise<ResultadoSudo>((resolver) => {
          const pend: Pendiente = {
            id,
            lider: p.lider,
            maquina: p.maquina,
            comando: p.comando,
            comandoPedido: p.comando,
            motivo: p.motivo,
            creado,
            vence: creado + venceMs,
            origen: p.origen ?? SIN_ORIGEN,
            resolver,
            enCurso: false,
            timer: setTimeout(() => vencer(pend), venceMs),
          };
          pendientes_.set(id, pend);
          avisar();
        });
      })();
    },

    pendientes,

    /** Los guiones que corre ese pedido, con el comando como lo dejó la persona (`mirar`). */
    async archivos(id: string, comando: string, deLejos?: (ruta: string) => Promise<boolean>): Promise<VistaArchivos | null> {
      const p = pendientes_.get(id);
      return p ? mirar(p, comando, deLejos) : null;
    },

    /** La persona aprueba (con el comando como lo dejó, o editado) lo que leyó (`leido`) y pone su clave. Un error con clave mal deja el pedido pendiente. */
    async aprobar(id: string, comandoFinal: string, clave: string, leido?: unknown, deLejos?: (ruta: string) => Promise<boolean>): Promise<ResultadoAprobar> {
      const p = pendientes_.get(id);
      if (!p) return { error: "no pendiente" };
      if (p.enCurso) return { error: "en curso" };
      const final = comandoFinal.trim();
      if (!final) return { error: "vacío" };
      const no = porQueNoCorre(final);
      if (no) return { error: no };
      // Sin contraseña no hay nada que probar: no gasta un intento.
      if (!clave) return { error: "clave_vacia" };
      // Se marca antes del primer await: una segunda aprobación que llegue ahora ve "en curso".
      p.enCurso = true;
      /** Deja el pedido pendiente de nuevo. Si el plazo venció mientras tanto, se cierra (vencer no actúa con enCurso). */
      const soltar = () => {
        p.enCurso = false;
        if (d.ahora() >= p.vence) vencer(p);
      };
      /** La guardia o el lanzador tiraron: el texto fijo, nunca el mensaje de la excepción. El pedido sigue pendiente. */
      const noLanzo = (): ResultadoAprobar => {
        p.error = "no se pudo lanzar";
        soltar();
        avisar();
        return { error: "no se pudo lanzar" };
      };
      let motivoBloqueo: string | null;
      try {
        motivoBloqueo = await d.guardia(final);
      } catch {
        return noLanzo();
      }
      if (motivoBloqueo) {
        p.error = "bloqueado: " + motivoBloqueo;
        soltar();
        avisar();
        return { estado: "bloqueado", motivo: motivoBloqueo };
      }
      p.error = undefined;
      let r: Salida;
      try {
        const visto = await revisar(p.maquina, final, leidoDe(leido), () => mirar(p, final, deLejos));
        if ("error" in visto) {
          clave = "";
          soltar();
          avisar();
          return visto;
        }
        const x = await conClave(p.maquina, final, clave, visto.huellas);
        clave = "";
        if ("mal" in x) {
          // A las otras ventanas les llega sólo la mala: el resto (frenado, trabado, sin conexión) lo dice la lista o es de quien lo intentó.
          if (x.mal.error === "clave_incorrecta") p.error = x.mal.error;
          if (x.mal.error === "clave_incorrecta" || x.rechazada) auditar(p, x.rechazada ? "clave_rechazada" : "clave_incorrecta", final, null);
          soltar();
          avisar();
          return x.mal;
        }
        r = x;
      } catch {
        clave = "";
        return noLanzo();
      }
      clave = "";
      if (r.error) {
        // No llegó a correr (sudo no lo dejó, cambió un guion, Windows sin `local`): el pedido sigue pendiente, sin reintento automático.
        p.error = r.error;
        const duda = dudaDe(r.error, p.maquina);
        if (duda) {
          p.incierto = duda;
          auditar(p, "sin_respuesta", final, null);
          // Esperar la respuesta pudo gastar el plazo: queda a la vista para que la persona se entere.
          clearTimeout(p.timer);
          p.vence = d.ahora() + venceMs;
          p.timer = setTimeout(() => vencer(p), venceMs);
        }
        soltar();
        avisar();
        return { error: r.error };
      }
      // La salida que ve el líder: stdout y, si hay, stderr (si no, un comando que falla no explica por qué).
      const salida = r.stderr ? `${r.salida}\n${r.stderr}` : r.salida;
      const res: ResultadoSudo = { estado: "ejecutado", salida, codigo: r.codigo, editado: final !== p.comandoPedido, comando: final };
      cerrar(p, res, "ejecutado", r.codigo, final);
      return res;
    },

    /**
     * Un comando que no pidió un líder (uno del tablero, sudo-espera.ts): la misma guardia, la misma contraseña y la misma auditoría, sin
     * pedido pendiente. La persona ya lo leyó y lo aprobó.
     */
    async correrSuelto(x: { id: string; origen: OrigenSudo; maquina: string; comando: string; clave: string; leido?: unknown }): Promise<ResultadoAprobar> {
      let { clave } = x;
      const anotar = (estado: string, codigo: number | null) =>
        d.auditar({ id: x.id, lider: "", origen: x.origen, maquina: x.maquina, comandoPedido: x.comando, comandoFinal: x.comando, editado: false, estado, codigo, ts: d.ahora() });
      if (!maquinaDe(d.maquinas, x.maquina)) return { error: "maquina desconocida" };
      const no = porQueNoCorre(x.comando);
      if (no) return { error: no };
      if (!clave) return { error: "clave_vacia" };
      try {
        const motivo = await d.guardia(x.comando);
        if (motivo) return { estado: "bloqueado", motivo };
        const visto = await revisar(x.maquina, x.comando, leidoDe(x.leido));
        if ("error" in visto) return visto;
        const r = await conClave(x.maquina, x.comando, clave, visto.huellas);
        if ("mal" in r) {
          if (r.mal.error === "clave_incorrecta" || r.rechazada) anotar(r.rechazada ? "clave_rechazada" : "clave_incorrecta", null);
          return r.mal;
        }
        if (dudaDe(r.error, x.maquina)) anotar("sin_respuesta", null);
        if (r.error) return { error: r.error };
        anotar("ejecutado", r.codigo);
        return { estado: "ejecutado", salida: r.stderr ? `${r.salida}\n${r.stderr}` : r.salida, codigo: r.codigo, editado: false, comando: x.comando };
      } catch {
        // El texto fijo, nunca el de la excepción.
        return { error: "no se pudo lanzar" };
      } finally {
        clave = "";
      }
    },

    /** La persona rechaza: el pedido se cierra y el líder recibe `rechazado`. */
    rechazar(id: string): { ok: true } | { error: "no pendiente" | "en curso" } {
      const p = pendientes_.get(id);
      if (!p) return { error: "no pendiente" };
      if (p.enCurso) return { error: "en curso" };
      cerrar(p, { estado: "rechazado" }, "rechazado");
      return { ok: true };
    },

    /** Cada cambio de la lista de pendientes (para la ventana). Devuelve cómo dejar de escuchar. */
    alCambiar(cb: (v: PedidoSudoVista[]) => void): () => void {
      oyentes.add(cb);
      return () => oyentes.delete(cb);
    },
  };
}

export type SudoPedidos = ReturnType<typeof crearSudoPedidos>;
