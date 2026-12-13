// Privado: qué modelo usa la bóveda. Sale de locales.json, de modelos.json o de la unit de Qwen 4.
// Sólo habla con el loopback, y antes de usar el modelo le pide a llama-server `/slots`: ese
// endpoint expone los prompts de todos los clientes, así que si contesta 200, Privado no lo usa. También le baja
// al servidor el límite de volcado de memoria: un volcado llevaría el chat en claro al disco. Va fuera de
// electron/privado/ porque lo importa la ventana y la frontera de esa carpeta no deja cargar locales.ts. Sin Electron.
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { localesDe, levantarQwen4Estado, UNIT_QWEN4, UNIT_QWEN4_SC } from "./cli/pa/otros-motores.ts";
import { Modelos } from "./cli/pa/modelos.ts";
import { esQwen4Local, QWEN4_LOCAL } from "./cli/reparto.ts";
import { asegurarLocal, destinoLocal, nivelesDe } from "./locales.ts";
import { localesDeclarados, type LocalDef } from "./locales-config.ts";
import { effortLocal } from "./lider-arma.ts";
import { plataformaActual } from "./rutas.ts";

export type ModeloPrivado = { url: string; ctx: number; modelo: string; effort: string; niveles?: readonly string[] };
export type EstadoModeloPrivado = "apagado" | "cargando" | "listo" | "error";
export type InfoModeloPrivado = {
  opciones: { id: string; nombre: string }[];
  elegido: string | null;
  nombre: string | null;
  estado: EstadoModeloPrivado;
  ctx: number | null;
  usados: number | null;
  /** Los niveles de effort del servidor y el que rige sin elegir uno en el chat. */
  niveles?: string[];
  effort?: string;
};
export type EstadoCargaModelo = {
  cargando?: boolean;
  error?: boolean;
  ctxConocido?: number | null;
  usados?: number | null;
  nivelesConocidos?: readonly string[];
};

export type CodigoErrorModelo = "modelo" | "gpu-ocupada" | "arranque" | "espera" | "slots" | "volcado";

/** El error que llega a la página: sólo un código, nunca el texto, la URL ni el error crudo. */
export class ErrorModelo extends Error {
  readonly codigo: CodigoErrorModelo;

  constructor(codigo: CodigoErrorModelo) {
    super(codigo);
    this.name = "ErrorModelo";
    this.codigo = codigo;
  }
}

type LocalDeclarado = Pick<LocalDef, "id" | "nombre" | "url" | "archivos"> & Partial<Pick<LocalDef, "dshId" | "ctxDefecto" | "unit">>;
type Qwen4 = { url: string; modelo: string };

export const QWEN4_SC = "qwen4-sincensura";
const NOMBRE_QWEN4_SC = "Qwen 4 sin censura";
export const CTX_QWEN4_DEFECTO = 131072;
const REINTENTO_PROPS_MS = 1000;
const TOPE_PROPS_MS = 60_000;

const unitDeQwen = (tipo: "qwen4" | "qwen4-sc") => (tipo === "qwen4-sc" ? UNIT_QWEN4_SC : UNIT_QWEN4);

/** Saca `LLAMA_CTX=<n>` de la salida de `systemctl --user show -p Environment <unit>`. */
export function ctxDeEntornoUnit(salida: string): number | null {
  const texto = salida.replace(/^Environment=/m, "");
  const m = /(?:^|[\s"])LLAMA_CTX=(\d+)(?=$|[\s"])/.exec(texto);
  if (!m) return null;
  const ctx = Number(m[1]);
  return Number.isSafeInteger(ctx) && ctx > 0 ? ctx : null;
}

/** La declaración válida tiene prioridad. En Linux también alcanza con tener instalada la unit. */
export function qwen4Disponible({ declarado, hayUnit, urlEntorno, plat, modelo = "qwen4" }: {
  declarado: Qwen4 | null;
  hayUnit: boolean;
  urlEntorno?: string;
  plat: NodeJS.Platform;
  modelo?: string;
}): Qwen4 | null {
  if (declarado) return declarado;
  if (plat !== "linux" || !hayUnit) return null;
  const url = urlEntorno && puertoLoopback(urlEntorno) !== null ? urlEntorno : "http://127.0.0.1:8080";
  return { url, modelo };
}

function hayUnit(unit: string, env: NodeJS.ProcessEnv, home: string): boolean {
  const carpetas = [
    join(env.XDG_CONFIG_HOME || join(home, ".config"), "systemd", "user"),
    join(home, ".local", "share", "systemd", "user"),
    "/etc/systemd/user",
    "/usr/lib/systemd/user",
  ];
  return carpetas.some((carpeta) => existsSync(join(carpeta, unit)));
}

export type DepsSeleccion = {
  declarados(): readonly LocalDeclarado[];
  existe(rutaRelativaAlHome: string): boolean;
  qwen4(): Qwen4 | null;
  qwen4SinCensura?: () => Qwen4 | null;
};

/** Los archivos, la carga y las consultas al servidor se reemplazan por dobles en los tests. */
export type DepsModelo = DepsSeleccion & {
  asegurar(id: string): Promise<{ url: string; ctx: number; niveles?: readonly string[] }>;
  levantarQwen4(local: Qwen4, unit?: string, alArrancar?: (unit: string) => void): Promise<void>;
  /** `true` si la unit de systemd está activa o arrancando (`active`/`activating`). */
  unitActiva?(unit: string): Promise<boolean>;
  /** Para la unit de systemd (`systemctl --user stop <unit>`). */
  pararUnit?(unit: string): Promise<void>;
  /** GET al servidor: el código de estado, o `null` si no contesta. El cuerpo no se lee. */
  sondear(url: string): Promise<number | null>;
  leerCtx(url: string): Promise<number | null>;
  /** Los niveles de effort de `chat_template_caps.reasoning_effort_levels` de `/props`, o `null` si no los anuncia. */
  leerNiveles?: (url: string) => Promise<string[] | null>;
  /** Lista los ids/alias servidos por `/v1/models`, o `null` si no responde bien. */
  leerModelos?: (url: string) => Promise<string[] | null>;
  /** URL y `ctx` configurados de un local sin cargar el modelo en la GPU. */
  destino?: (id: string) => Promise<{ url: string; ctx: number } | null>;
  /** `LLAMA_CTX` de la unit de systemd de Qwen 4, o `null` si no se puede leer. */
  ctxUnit?: (unit: string) => Promise<number | null>;
  /** Pausa entre reintentos de `/props` mientras el modelo termina de cargar. */
  esperar?: (ms: number) => Promise<void>;
  /**
   * `true` si la unit del modelo o el proceso que escucha en ese puerto llevan una opción que deja los prompts en el
   * disco o en el journal (ver {@link anotaPrompts}).
   */
  anota?(puerto: number, unit?: string): Promise<boolean>;
  /** El proceso que escucha en ese puerto del loopback no puede volcar memoria. */
  sinVolcado(puerto: number): Promise<boolean>;
  /** Las units `qwen-llama-server*` activas o arrancando. */
  unitsQwen?(): Promise<string[]>;
};

/** Los nombres de `systemctl --user list-units --plain --no-legend` (la primera columna de cada línea). */
export function unitsDeLista(salida: string): string[] {
  return salida.split("\n").map((l) => l.trim().split(/\s+/)[0]!).filter((u) => u.endsWith(".service"));
}

/**
 * La precarga al abrir no pisa lo que está andando: las units de Qwen se declaran `Conflicts=`, así que arrancar la del
 * modelo elegido bajaría cualquier otra. Con otra activa (o sin poder mirarlo) no se precarga: se carga con el primer mensaje.
 */
export async function puedePrecargar(local: string | null, d: DepsModelo): Promise<boolean> {
  if (!d.unitsQwen) return true;
  try {
    const elegido = elegirModeloPrivado(local, d);
    const propia = elegido?.tipo === "qwen4" || elegido?.tipo === "qwen4-sc" ? unitDeQwen(elegido.tipo) : undefined;
    return (await d.unitsQwen()).every((u) => u === propia);
  } catch {
    return false;
  }
}

/** Los `pid=<n>` de `ss -H -ltnp "sport = :<puerto>"`, sin repetidos. */
export function pidsQueEscuchan(salidaDeSs: string): number[] {
  return [...new Set(Array.from(salidaDeSs.matchAll(/\bpid=(\d+)/g), (m) => Number(m[1])))];
}

/** El límite blando de `Max core file size` de `/proc/<pid>/limits`, en bytes; `null` sin esa línea. */
export function limiteVolcado(textoDeLimits: string): number | null {
  const blando = /^Max core file size[ \t]+(unlimited|\d+)\b/m.exec(textoDeLimits)?.[1];
  if (blando === undefined) return null;
  return blando === "unlimited" ? Infinity : Number(blando);
}

/** Con un límite menor que una página, ni el kernel ni systemd-coredump guardan nada. */
const PAGINA = 4096;

function salidaDe(cmd: string, args: string[], env?: NodeJS.ProcessEnv): Promise<string> {
  return new Promise((ok, mal) => {
    execFile(cmd, args, { windowsHide: true, timeout: 5000, ...(env ? { env } : {}) }, (error, salida) => (error ? mal(error) : ok(String(salida))));
  });
}

/** `true` si `systemctl --user is-active <unit>` contesta `active` o `activating` (este último sale con código 3). */
function unitEstaActiva(unit: string, env?: NodeJS.ProcessEnv): Promise<boolean> {
  return new Promise((ok, mal) => {
    execFile("systemctl", ["--user", "is-active", unit], { windowsHide: true, timeout: 5000, ...(env ? { env } : {}) }, (error, salida) => {
      const estado = String(salida).trim();
      if (estado === "active" || estado === "activating") return ok(true);
      if (!error || (!error.killed && typeof error.code === "number")) return ok(false);
      mal(error);
    });
  });
}

function pararUnitDeVerdad(unit: string, env?: NodeJS.ProcessEnv): Promise<void> {
  return new Promise((ok, mal) => {
    execFile("systemctl", ["--user", "stop", unit], { windowsHide: true, timeout: 60_000, ...(env ? { env } : {}) }, (error, _salida, stderr) => {
      if (!error) return ok();
      const detalle = String(stderr ?? "").trim();
      mal(detalle ? new Error(`${error.message}: ${detalle}`) : error);
    });
  });
}

async function noVuelca(pid: number): Promise<boolean> {
  const limite = limiteVolcado(await readFile(`/proc/${pid}/limits`, "utf8"));
  return limite !== null && limite < PAGINA;
}

/** Nunca tira: ante cualquier duda, `false`. No anota pid, puerto ni salidas. */
async function protegerDelVolcado(puerto: number): Promise<boolean> {
  try {
    const pids = pidsQueEscuchan(await salidaDe("ss", ["-H", "-ltnp", `sport = :${puerto}`]));
    if (!pids.length) return false;
    for (const pid of pids) {
      if (await noVuelca(pid)) continue;
      // El mismo binario y valor que usa el guardián de la bóveda (privado/boveda.ts).
      await salidaDe("/usr/bin/prlimit", ["--pid", String(pid), "--core=1:1"]);
      if (!(await noVuelca(pid))) return false;
    }
    return true;
  } catch {
    return false;
  }
}

/** Opciones de llama-server que guardan prompts o el estado del chat, sin importar su valor. */
const OPCIONES_QUE_ANOTAN = new Set([
  "-v", "--verbose", "--log-verbose", "--verbose-prompt", "--log-file", "--log-prompts", "--log-prompts-dir", "--slot-save-path",
]);
/** Las que ponen un nivel: hasta 3 (info, el de fábrica) no salen los prompts. */
const OPCIONES_DE_NIVEL = new Set(["-lv", "--verbosity", "--log-verbosity"]);
const VARIABLES_QUE_ANOTAN = ["LLAMA_ARG_SLOT_SAVE_PATH", "LLAMA_ARG_LOG_FILE", "LLAMA_LOG_FILE", "LLAMA_ARG_LOG_PROMPTS_DIR"];
const VARIABLES_DE_NIVEL = ["LLAMA_ARG_LOG_VERBOSITY", "LLAMA_LOG_VERBOSITY"];
const nivelAlto = (valor: string) => !/^-?\d+$/.test(valor) || Number(valor) > 3;

/** `argv` de llama-server y su entorno (`NOMBRE=valor`): `true` si algo de ahí deja los prompts guardados. */
export function anotaPrompts(argv: readonly string[], entorno: readonly string[] = []): boolean {
  const enArgv = argv.some((a, i) => {
    const [opcion, valor] = a.split(/=(.*)/s);
    if (OPCIONES_QUE_ANOTAN.has(opcion!)) return true;
    return OPCIONES_DE_NIVEL.has(opcion!) && nivelAlto(valor ?? argv[i + 1] ?? "");
  });
  return enArgv || entorno.some((v) => {
    const [nombre, valor = ""] = v.split(/=(.*)/s);
    if (!valor) return false;
    return VARIABLES_QUE_ANOTAN.includes(nombre!) || (VARIABLES_DE_NIVEL.includes(nombre!) && nivelAlto(valor));
  });
}

/** El argv y las variables de `systemctl --user show -p ExecStart -p Environment <unit>`. */
export function lineaDeUnit(salida: string): { argv: string[]; entorno: string[] } {
  const argv = Array.from(salida.matchAll(/argv\[\]=(.*?) ; ignore_errors=/g), (m) => m[1]!.split(/\s+/)).flat();
  const entorno = /^Environment=(.*)$/m.exec(salida)?.[1] ?? "";
  return { argv, entorno: Array.from(entorno.matchAll(/(?:^|[\s"])([A-Z_][A-Z0-9_]*=[^\s"]*)/g), (m) => m[1]!) };
}

/** Ante cualquier duda, `true`. Lo de la unit se lee antes que el proceso, que trae las variables ya reemplazadas. */
async function anotaElServidor(puerto: number, unit: string | undefined, env: NodeJS.ProcessEnv): Promise<boolean> {
  try {
    if (unit) {
      const { argv, entorno } = lineaDeUnit(await salidaDe("systemctl", ["--user", "show", "-p", "ExecStart", "-p", "Environment", unit], env));
      if (anotaPrompts(argv, entorno)) return true;
    }
    const pids = pidsQueEscuchan(await salidaDe("ss", ["-H", "-ltnp", `sport = :${puerto}`]));
    if (!pids.length) return true;
    for (const pid of pids) {
      const argv = (await readFile(`/proc/${pid}/cmdline`, "utf8")).split("\0");
      const entorno = (await readFile(`/proc/${pid}/environ`, "utf8")).split("\0");
      if (anotaPrompts(argv, entorno)) return true;
    }
    return false;
  } catch {
    return true;
  }
}

export function depsModeloDeVerdad(env = process.env, home = homedir()): DepsModelo {
  const plat = plataformaActual();
  const ctxUnitCache = new Map<string, Promise<number | null>>();
  return {
    declarados: () => localesDeclarados(env, home),
    existe: (ruta) => existsSync(join(home, ruta)),
    qwen4: () => {
      const declarado = localesDe(new Modelos(env, { out: () => {}, err: () => {} }, home, plat))
        ?.find((l) => esQwen4Local(l) && puertoLoopback(l.url) !== null) ?? null;
      return qwen4Disponible({
        declarado,
        hayUnit: !declarado && process.platform === "linux" && hayUnit(UNIT_QWEN4, env, home),
        urlEntorno: env.HILOS_LLAMA_URL,
        plat: process.platform,
      });
    },
    qwen4SinCensura: () => qwen4Disponible({
      declarado: null,
      hayUnit: process.platform === "linux" && hayUnit(UNIT_QWEN4_SC, env, home),
      urlEntorno: env.HILOS_LLAMA_URL,
      plat: process.platform,
      modelo: QWEN4_SC,
    }),
    asegurar: (id) => asegurarLocal(id),
    levantarQwen4: async (local, unit, alArrancar) => {
      const excluirAlias = unit !== UNIT_QWEN4_SC ? QWEN4_SC : undefined;
      const r = await levantarQwen4Estado({ env, home, plat }, local, { ignorarMoonlight: true, unit, excluirAlias, alArrancar });
      if (!r.ok) throw new ErrorModelo(r.codigo);
    },
    unitActiva: (unit) => (process.platform !== "linux" ? Promise.resolve(false) : unitEstaActiva(unit, env)),
    pararUnit: (unit) => (process.platform !== "linux" ? Promise.resolve() : pararUnitDeVerdad(unit, env)),
    sondear: async (url) => {
      try {
        const res = await fetch(url, { signal: AbortSignal.timeout(2000) });
        // Sólo el código de estado: el cuerpo se descarta sin leerlo.
        await res.body?.cancel().catch(() => {});
        return res.status;
      } catch {
        return null;
      }
    },
    leerCtx: async (url) => {
      try {
        const res = await fetch(url, { signal: AbortSignal.timeout(2000), redirect: "error" });
        if (!res.ok) {
          await res.body?.cancel().catch(() => {});
          return null;
        }
        const props = await res.json() as { default_generation_settings?: { n_ctx?: unknown } } | null;
        const ctx = props?.default_generation_settings?.n_ctx;
        return typeof ctx === "number" && Number.isSafeInteger(ctx) && ctx > 0 ? ctx : null;
      } catch {
        return null;
      }
    },
    leerNiveles: async (url) => {
      try {
        const res = await fetch(url, { signal: AbortSignal.timeout(2000), redirect: "error" });
        if (!res.ok) {
          await res.body?.cancel().catch(() => {});
          return null;
        }
        return nivelesDe(await res.json());
      } catch {
        return null;
      }
    },
    leerModelos: async (url) => {
      try {
        const res = await fetch(url, { signal: AbortSignal.timeout(2000), redirect: "error" });
        if (!res.ok) {
          await res.body?.cancel().catch(() => {});
          return null;
        }
        const j = await res.json() as {
          data?: { id?: unknown; aliases?: unknown }[];
          models?: { name?: unknown; model?: unknown }[];
        } | null;
        const ids = [
          ...(j?.data ?? []).flatMap((m) => [m?.id, ...(Array.isArray(m?.aliases) ? m.aliases : [])]),
          ...(j?.models ?? []).flatMap((m) => [m?.name, m?.model]),
        ].filter((x): x is string => typeof x === "string");
        return [...new Set(ids)];
      } catch {
        return null;
      }
    },
    destino: (id) => destinoLocal(id).catch(() => null),
    ctxUnit: (unit) => {
      if (process.platform !== "linux") return Promise.resolve(null);
      let p = ctxUnitCache.get(unit);
      if (!p) {
        p = salidaDe("systemctl", ["--user", "show", "-p", "Environment", unit], env)
          .then(ctxDeEntornoUnit)
          .catch(() => null);
        ctxUnitCache.set(unit, p);
      }
      return p;
    },
    unitsQwen: async () => process.platform !== "linux" ? [] : unitsDeLista(await salidaDe("systemctl",
      ["--user", "list-units", "--plain", "--no-legend", "--state=active,activating,reloading", "qwen-llama-server*.service"], env)),
    anota: async (puerto, unit) => process.platform !== "linux" || anotaElServidor(puerto, unit, env),
    sinVolcado: async (puerto) => process.platform === "linux" && protegerDelVolcado(puerto),
  };
}

/** El esfuerzo que usa un líder sin esfuerzo elegido (nucleo.ts: `seleccion?.effort || "medium"`). */
const EFFORT = "medium";

/** El puerto de `http://127.0.0.1:<puerto>` o `http://localhost:<puerto>` (sin ruta, usuario ni consulta); `null` si es otra cosa. */
export function puertoLoopback(url: string): number | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  const loopback = u.hostname === "127.0.0.1" || u.hostname === "localhost";
  const limpia = !u.username && !u.password && !u.search && !u.hash && u.pathname === "/";
  if (u.protocol !== "http:" || !loopback || !limpia || !/^\d{1,5}$/.test(u.port)) return null;
  const puerto = Number(u.port);
  return puerto >= 1 && puerto <= 65535 ? puerto : null;
}

/** Con un turno en curso: `false` si `/health` no contesta o contesta un error (503 mientras un servidor reiniciado carga). */
export async function saludModelo(url: string, d: Pick<DepsModelo, "sondear">): Promise<boolean> {
  const estado = await d.sondear(new URL("/health", url).href);
  return estado !== null && estado < 500;
}

/** La misma elección para el chat y para el puerto del relevo de la bóveda. */
export function elegirModeloPrivado(id: string | null, d: DepsSeleccion) {
  const declarados = d.declarados();
  if (id === null || id === QWEN4_SC) {
    const sc = d.qwen4SinCensura?.() ?? null;
    if (sc) return { tipo: "qwen4-sc" as const, local: sc };
    if (id === QWEN4_SC) return null;
  }
  const llama = id === null
    ? declarados.find((l) => l.archivos.every((ruta) => d.existe(ruta)))
    : declarados.find((l) => l.id === id);
  if (llama) return { tipo: "llama" as const, local: llama };
  if (id !== null && id !== QWEN4_LOCAL) return null;
  const qwen4 = d.qwen4();
  return qwen4 ? { tipo: "qwen4" as const, local: qwen4 } : null;
}

/** La vista recibe sólo los ids y nombres de los modelos que puede elegir. */
export function opcionesModeloPrivado(d: DepsSeleccion): { id: string; nombre: string }[] {
  const opciones: { id: string; nombre: string }[] = [];
  if (d.qwen4SinCensura?.()) opciones.push({ id: QWEN4_SC, nombre: NOMBRE_QWEN4_SC });
  for (const { id, nombre } of d.declarados()) opciones.push({ id, nombre });
  if (d.qwen4()) opciones.push({ id: QWEN4_LOCAL, nombre: "Qwen 4" });
  return opciones;
}

/**
 * Consulta el modelo local de Privado sin arrancarlo ni tocar la GPU: opciones disponibles, modelo elegido,
 * estado actual (`apagado` | `cargando` | `listo` | `error`), límite de contexto (`ctx`) y tokens usados del chat.
 */
export async function infoModeloPrivado(
  local: string | null,
  d: DepsModelo = depsModeloDeVerdad(),
  estado: EstadoCargaModelo = {},
): Promise<InfoModeloPrivado> {
  const opciones = opcionesModeloPrivado(d);
  const usados = estado.usados ?? null;
  const sel = elegirModeloPrivado(local, d);
  if (!sel) {
    return {
      opciones,
      elegido: local,
      nombre: null,
      estado: local !== null || estado.error ? "error" : "apagado",
      ctx: null,
      usados,
    };
  }
  const esQwen = sel.tipo === "qwen4" || sel.tipo === "qwen4-sc";
  const elegido = sel.tipo === "qwen4-sc" ? QWEN4_SC : sel.tipo === "qwen4" ? QWEN4_LOCAL : sel.local.id;
  const nombre = sel.tipo === "qwen4-sc" ? NOMBRE_QWEN4_SC : sel.tipo === "qwen4" ? "Qwen 4" : sel.local.nombre;
  let url: string;
  let alias: string;
  let ctxBase: number | null;
  if (esQwen) {
    url = sel.local.url;
    alias = sel.local.modelo;
    ctxBase = estado.ctxConocido ?? await ctxReservaQwen4(sel.tipo, d);
  } else {
    const dest = (await d.destino?.(sel.local.id).catch(() => null)) ?? null;
    url = dest?.url ?? sel.local.url ?? "http://127.0.0.1:8080";
    alias = sel.local.dshId ?? sel.local.id;
    ctxBase = estado.ctxConocido ?? dest?.ctx ?? sel.local.ctxDefecto ?? null;
  }
  if (puertoLoopback(url) === null) {
    return { opciones, elegido, nombre, estado: "error", ctx: ctxBase, usados };
  }
  if (estado.cargando) {
    return { opciones, elegido, nombre, estado: "cargando", ctx: ctxBase, usados, ...conNiveles(estado.nivelesConocidos) };
  }
  const conocidos = conNiveles(estado.nivelesConocidos);
  const salud = await d.sondear(new URL("/health", url).href);
  if (salud === 503) {
    return { opciones, elegido, nombre, estado: "cargando", ctx: ctxBase, usados, ...conocidos };
  }
  if (salud === 200) {
    if (d.leerModelos) {
      const servidos = await d.leerModelos(new URL("/v1/models", url).href);
      const sirveSinCensura = sel.tipo === "qwen4" && servidos !== null && servidos.includes(QWEN4_SC);
      if (servidos !== null && (!servidos.includes(alias) || sirveSinCensura)) {
        return { opciones, elegido, nombre, estado: estado.error ? "error" : "apagado", ctx: ctxBase, usados };
      }
    }
    const props = new URL("/props", url).href;
    const ctxVivo = await d.leerCtx(props);
    const niveles = (await d.leerNiveles?.(props)) ?? estado.nivelesConocidos;
    return { opciones, elegido, nombre, estado: estado.error ? "error" : "listo", ctx: ctxVivo ?? ctxBase, usados, ...conNiveles(niveles) };
  }
  return { opciones, elegido, nombre, estado: estado.error ? "error" : "apagado", ctx: ctxBase, usados, ...conocidos };
}

const conNiveles = (niveles: readonly string[] | null | undefined) =>
  niveles?.length ? { niveles: [...niveles], effort: effortLocal(EFFORT, niveles) } : {};

async function ctxReservaQwen4(tipo: "qwen4" | "qwen4-sc", d: Pick<DepsModelo, "ctxUnit">): Promise<number> {
  const deUnit = (await d.ctxUnit?.(unitDeQwen(tipo)).catch(() => null)) ?? null;
  return deUnit !== null && Number.isSafeInteger(deUnit) && deUnit > 0 ? deUnit : CTX_QWEN4_DEFECTO;
}

async function leerCtxConReintento(propsUrl: string, d: Pick<DepsModelo, "leerCtx" | "esperar">): Promise<number | null> {
  const esperar = d.esperar ?? ((ms: number) => new Promise<void>((ok) => setTimeout(ok, ms)));
  const inicio = Date.now();
  let esperado = 0;
  while (true) {
    const ctx = await d.leerCtx(propsUrl);
    if (ctx !== null) return ctx;
    const transcurrido = Math.max(Date.now() - inicio, esperado);
    const queda = TOPE_PROPS_MS - transcurrido;
    if (queda <= 0) return null;
    const pausa = Math.min(REINTENTO_PROPS_MS, queda);
    await esperar(pausa);
    esperado += pausa;
  }
}

export type OpcionesModeloPrivado = {
  /** Se avisa si Privado arrancó la unit de systemd del modelo (estaba inactiva antes). */
  alArrancar?: (unit: string) => void;
};

/**
 * Para la unit del modelo local si sigue activa o arrancando. Los errores van a `alError` (el log) y nunca
 * rechazan: parar el modelo no puede trabar ni hacer fallar el bloqueo de Privado.
 */
export async function pararModeloPrivado(
  unit: string,
  d: Pick<DepsModelo, "unitActiva" | "pararUnit"> = depsModeloDeVerdad(),
  alError?: (error: unknown) => void,
): Promise<void> {
  if (!unit || !d.pararUnit) return;
  try {
    if (d.unitActiva && !(await d.unitActiva(unit))) return;
    await d.pararUnit(unit);
  } catch (error) {
    alError?.(error);
  }
}

export async function modeloPrivado(
  local: string | null,
  d: DepsModelo = depsModeloDeVerdad(),
  opciones: OpcionesModeloPrivado = {},
): Promise<ModeloPrivado> {
  let resultado: ModeloPrivado;
  let estado: number | null;
  let unit: string | undefined;
  try {
    const elegido = elegirModeloPrivado(local, d);
    if (!elegido) throw new ErrorModelo("modelo");
    if (elegido.tipo === "qwen4" || elegido.tipo === "qwen4-sc") {
      const { url, modelo } = elegido.local;
      if (puertoLoopback(url) === null) throw new ErrorModelo("modelo");
      unit = unitDeQwen(elegido.tipo);
      await d.levantarQwen4(elegido.local, unit, opciones.alArrancar);
      estado = await d.sondear(new URL("/slots", url).href);
      const propsUrl = new URL("/props", url).href;
      const ctx = estado === 200 ? null : await leerCtxConReintento(propsUrl, d);
      const niveles = estado === 200 ? null : (await d.leerNiveles?.(propsUrl)) ?? null;
      const ctxFinal = ctx ?? (estado === 200 ? CTX_QWEN4_DEFECTO : await ctxReservaQwen4(elegido.tipo, d));
      resultado = { url, ctx: ctxFinal, modelo, effort: EFFORT, ...(niveles?.length ? { niveles } : {}) };
    } else {
      const { id, unit: unitLocal } = elegido.local;
      // Si no se puede comprobar si estaba activa, no se asume que la arrancó Privado.
      const yaActiva = unitLocal && d.unitActiva && opciones.alArrancar
        ? await d.unitActiva(unitLocal).catch(() => true)
        : true;
      const { url, ctx, niveles } = await d.asegurar(id);
      if (unitLocal && !yaActiva) opciones.alArrancar?.(unitLocal);
      if (puertoLoopback(url) === null) throw new ErrorModelo("modelo");
      estado = await d.sondear(new URL("/slots", url).href);
      resultado = { url, ctx, modelo: id, effort: EFFORT, ...(niveles?.length ? { niveles } : {}) };
    }
  } catch (error) {
    if (error instanceof ErrorModelo) throw error;
    throw new ErrorModelo("modelo");
  }
  if (estado === 200) throw new ErrorModelo("slots");
  // `resultado.url` ya pasó por puertoLoopback en los dos caminos.
  // Con el mismo código que `/slots`: en los dos casos el modelo deja ver lo que se le manda.
  if (await d.anota?.(puertoLoopback(resultado.url)!, unit)) throw new ErrorModelo("slots");
  if (!(await d.sinVolcado(puertoLoopback(resultado.url)!))) throw new ErrorModelo("volcado");
  return resultado;
}
