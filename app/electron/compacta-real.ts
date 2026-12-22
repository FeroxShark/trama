// Cuándo compacta DE VERDAD un chat: el número lo dice el propio Claude Code (`get_context_usage`), no una cuenta nuestra. Se lanza un
// `claude` de un rato con el entorno y los argumentos de un líder (`opcionesLider`, `argvLider`), se le pregunta y se cierra: no manda ningún
// mensaje al modelo, no deja transcript, no levanta MCP ni corre hooks. Nunca con una clave de API: `entornoLider` saca todo `ANTHROPIC_*`.
// - Lo medido se guarda en `<estado>/compacta-real.json` por versión de Claude Code + modelo + tope, y vale mientras no cambie la
//   configuración que puede mover el número (`huella`) y por un día: abrir Ajustes no lanza un proceso cada vez.
// - Si algo pisa o apaga el tope, que pasa lo dice la medición; acá sólo se busca QUÉ fue y en qué archivo, para poder decirlo.
// - Si no se pudo medir, se devuelve el motivo y ningún número. Lo prueba tests/compacta-real.test.ts.
import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, realpathSync, renameSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { envDeSettings } from "./advisor.ts";
import { type TopeEntorno } from "./autocompact-tope.ts";
import { paraLanzar, resolverClaude } from "./binario.ts";
import { errorT } from "./errores.ts";
import { argvLider, lineaContexto, opcionesLider } from "./lider-arma.ts";
import { autocompactValido } from "./modelos-tipos.ts";
import { hijoEnGrupo, matarArbol } from "./procesos.ts";
import { plataformaActual, type Plataforma } from "./rutas.ts";
import { ajustesDeClaude } from "./skills-lider.ts";
import { cuentasClaude, entornoCuenta, preferidaClaude } from "./uso-cuentas.ts";

type Env = Record<string, string | undefined>;

/** Lo que se quiere saber: un modelo de Claude con el tope elegido (`null`: nativo). */
export type PedidoCompacta = { modelo: string; tope: number | null };
/**
 * Lo que manda sobre el tope elegido. `que`: el nombre de la variable o del ajuste; `null` si la medición dice que algo manda y no se encontró
 * qué. `archivo`: dónde está escrito (con `~`); `null` si viene del entorno con que se abrió Trama.
 */
export type CausaCompacta = { que: string | null; archivo: string | null };
export type MedidaCompacta = {
  ok: true;
  version: string;
  /** Con cuántos tokens compacta sola; `null`: no compacta sola. */
  umbral: number | null;
  /** El tamaño de contexto que Claude Code tomó para ese chat. */
  ventana: number | null;
  causa: CausaCompacta | null;
};
export type Compacta = MedidaCompacta | { ok: false; motivo: "sin-claude" | "tiempo" | "sin-respuesta" };

/** Más que esto no se espera (en la práctica contesta en menos de un segundo). */
export const TOPE_MS = 12_000;
const VALE_MS = 24 * 3_600_000;
const MAX_GUARDADAS = 60;
const MAX_PEDIDOS = 8;
const A_LA_VEZ = 3;
const MODELO = /^claude-[a-z0-9][a-z0-9.[\]-]{0,79}$/;
const ID = "trama-compacta";

type Lanzar = { file: string; args: string[]; verbatim: boolean };
export type DepsCompacta = {
  /** Carpeta de estado de Trama: ahí queda `compacta-real.json`. */
  estado: string;
  env: Env;
  home: string;
  /** `PA_AUTOCOMPACT` ya leído (`topeEntorno`): en un líder le gana a lo elegido. */
  topeEnv?: TopeEntorno;
  /** Lo que `lanzar` le suma al entorno de un líder por la terminal de los agentes (Windows). */
  envExtra?: Env;
  plat?: Plataforma;
  topeMs?: number;
  ahora?: () => number;
  /** El `claude` que corre un líder y cómo se lanza: inyectables para las pruebas. */
  binario?: string;
  comando?: (args: string[]) => Lanzar;
  /** Los ajustes que impone la organización. */
  administrado?: string;
};

const objeto = (x: unknown): Record<string, unknown> => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : {});
const leer = (f: string): string | null => {
  try {
    return readFileSync(f, "utf8");
  } catch {
    return null;
  }
};
const json = (texto: string | null): Record<string, unknown> => {
  try {
    return texto ? objeto(JSON.parse(texto)) : {};
  } catch {
    return {};
  }
};

/** Los ajustes que impone la organización (`managed-settings.json`): mandan sobre todos los demás. */
const administradoDe = (plat: Plataforma, env: Env): string =>
  plat === "win32"
    ? path.win32.join(env.ProgramFiles || "C:\\Program Files", "ClaudeCode", "managed-settings.json")
    : plat === "darwin"
      ? "/Library/Application Support/ClaudeCode/managed-settings.json"
      : "/etc/claude-code/managed-settings.json";

type Capa = { archivo: string; ajustes: Record<string, unknown>; env: Record<string, string> };
type Contexto = { capas: Capa[]; global: Capa; env: Env; home: string };

/** Los ajustes que lee ese líder, del que más manda al que menos, y el `.claude.json` donde `/config` guarda los suyos. */
function contexto(d: DepsCompacta, env: Env, cwd: string): Contexto {
  const plat = d.plat ?? plataformaActual();
  const config = env.CLAUDE_CONFIG_DIR ?? path.join(d.home, ".claude");
  const capa = (archivo: string): Capa => {
    const texto = leer(archivo);
    return { archivo, ajustes: json(texto), env: envDeSettings(texto) };
  };
  const rutas = [...new Set([d.administrado ?? administradoDe(plat, d.env), ...ajustesDeClaude(config, cwd).reverse()])];
  return { capas: rutas.map(capa), global: capa(path.join(env.CLAUDE_CONFIG_DIR ?? d.home, ".claude.json")), env, home: d.home };
}

const conTilde = (f: string, home: string) => (f === home || f.startsWith(home + path.sep) ? `~${f.slice(home.length)}` : f);
const prendida = (v: string | undefined) => v !== undefined && /^(1|true|yes|on)$/i.test(v.trim());

/** Qué manda sobre lo elegido, según lo que midió Claude Code. Lo que no se encuentra queda sin nombre: no se adivina. */
function causaDe(c: Contexto, r: { umbral: number | null; ventana: number | null; fuente: string | null }, elegido: number | null, pisaPa: boolean): CausaCompacta | null {
  const variable = (n: string): { valor: string; archivo: string | null } | null => {
    const capa = c.capas.find((x) => n in x.env);
    if (capa) return { valor: capa.env[n]!, archivo: conTilde(capa.archivo, c.home) };
    return c.env[n] !== undefined ? { valor: c.env[n]!, archivo: null } : null;
  };
  if (r.umbral === null) {
    for (const n of ["DISABLE_COMPACT", "DISABLE_AUTO_COMPACT"]) {
      const v = variable(n);
      if (v && prendida(v.valor)) return { que: n, archivo: v.archivo };
    }
    const capa = [...c.capas, c.global].find((x) => typeof x.ajustes.autoCompactEnabled === "boolean");
    if (capa?.ajustes.autoCompactEnabled === false) return { que: "autoCompactEnabled", archivo: conTilde(capa.archivo, c.home) };
    return { que: null, archivo: null };
  }
  if (r.fuente === "env") return { que: "CLAUDE_CODE_AUTO_COMPACT_WINDOW", archivo: variable("CLAUDE_CODE_AUTO_COMPACT_WINDOW")?.archivo ?? null };
  if (pisaPa) return { que: "PA_AUTOCOMPACT", archivo: null };
  return elegido !== null && r.ventana !== null && r.ventana !== elegido ? { que: null, archivo: null } : null;
}

/** Lo que puede mover el número, resumido: si la persona cambia algo de esto, lo guardado no vale y se mide de nuevo. No guarda valores. */
function huella(c: Contexto): string {
  const toca = (k: string) => /compact|context|^CLAUDE_CONFIG_DIR$/i.test(k);
  const filtrar = (o: Record<string, unknown>) => Object.entries(o).filter(([k]) => toca(k)).sort(([a], [b]) => (a < b ? -1 : 1));
  const datos = [filtrar(c.env), ...[...c.capas, c.global].map((x) => [x.archivo, filtrar(x.ajustes), x.ajustes.modelSettings ?? null, filtrar(x.env)])];
  return createHash("sha1").update(JSON.stringify(datos)).digest("hex").slice(0, 16);
}

type Salida = { linea?: string; motivo?: "sin-claude" | "tiempo" | "sin-respuesta" };

/** Lanza `claude`, le escribe `entrada` y espera la primera línea que sirva (`buena`), con tope de tiempo. Nunca rechaza. */
function correr(l: Lanzar, o: { env: Env; cwd: string; ms: number; plat: Plataforma; entrada?: string; buena: (linea: string) => boolean }): Promise<Salida> {
  return new Promise((ok) => {
    let hijo: ReturnType<typeof spawn>;
    try {
      hijo = spawn(l.file, l.args, { cwd: o.cwd, env: o.env as NodeJS.ProcessEnv, stdio: ["pipe", "pipe", "ignore"], detached: hijoEnGrupo(o.plat), windowsHide: true, ...(l.verbatim ? { windowsVerbatimArguments: true } : {}) });
    } catch {
      return ok({ motivo: "sin-claude" });
    }
    let resto = "";
    let hecho = false;
    const fin = (s: Salida) => {
      if (hecho) return;
      hecho = true;
      clearTimeout(reloj);
      hijo.stdin?.destroy();
      if (hijo.exitCode === null && hijo.signalCode === null) matarArbol(hijo.pid, s.motivo === "tiempo" ? "SIGKILL" : "SIGTERM");
      ok(s);
    };
    const reloj = setTimeout(() => fin({ motivo: "tiempo" }), o.ms);
    const mirar = (linea: string) => {
      if (!hecho && linea.trim() && o.buena(linea)) fin({ linea });
    };
    hijo.stdout!.setEncoding("utf8");
    hijo.stdout!.on("data", (d: string) => {
      const partes = (resto + d).split("\n");
      resto = partes.pop() ?? "";
      partes.forEach(mirar);
    });
    hijo.stdin!.on("error", () => {});
    hijo.on("error", (e: NodeJS.ErrnoException) => fin({ motivo: e.code === "ENOENT" ? "sin-claude" : "sin-respuesta" }));
    hijo.on("close", () => {
      mirar(resto);
      fin({ motivo: "sin-respuesta" });
    });
    if (o.entrada) hijo.stdin!.write(o.entrada);
    else hijo.stdin!.end();
  });
}

const respuestaDe = (linea: string): Record<string, unknown> | null => {
  const j = json(linea);
  const r = objeto(j.response);
  return j.type === "control_response" && r.request_id === ID ? r : null;
};

/** Los argumentos de un líder con ese modelo y ese tope, sin transcript, MCP ni hooks (nada de eso mueve cuándo compacta). */
export const argvMedir = (modelo: string, tope: number | null): string[] => [
  ...argvLider({ modelo, effort: "high", sid: randomUUID(), nombre: ID, resume: false, autocompact: tope }),
  "--no-session-persistence",
  "--strict-mcp-config",
  "--settings",
  JSON.stringify({ disableAllHooks: true }),
];

type Guardada = { ts: number; huella: string; r: MedidaCompacta };
type Almacen = { version: 1; claude: { archivo: string; marca: string; version: string } | null; medidas: Record<string, Guardada> };
export const archivoCompacta = (estado: string) => path.join(estado, "compacta-real.json");

const enteroONulo = (x: unknown): x is number | null => x === null || (typeof x === "number" && Number.isInteger(x) && x > 0);

/** Lo guardado; lo que no tiene la forma se descarta y se vuelve a medir. */
function leerAlmacen(estado: string): Almacen {
  const j = json(leer(archivoCompacta(estado)));
  const vacio: Almacen = { version: 1, claude: null, medidas: {} };
  if (j.version !== 1) return vacio;
  const c = objeto(j.claude);
  if (typeof c.archivo === "string" && typeof c.marca === "string" && typeof c.version === "string") vacio.claude = { archivo: c.archivo, marca: c.marca, version: c.version };
  for (const [k, v] of Object.entries(objeto(j.medidas))) {
    const g = objeto(v);
    const r = objeto(g.r);
    if (typeof g.ts !== "number" || typeof g.huella !== "string" || r.ok !== true || typeof r.version !== "string" || !enteroONulo(r.umbral) || !enteroONulo(r.ventana)) continue;
    const q = r.causa === null ? null : objeto(r.causa);
    const texto = (x: unknown) => (typeof x === "string" ? x : null);
    vacio.medidas[k] = { ts: g.ts, huella: g.huella, r: { ok: true, version: r.version, umbral: r.umbral, ventana: r.ventana, causa: q && { que: texto(q.que), archivo: texto(q.archivo) } } };
  }
  return vacio;
}

function guardarAlmacen(estado: string, a: Almacen): void {
  const medidas = Object.fromEntries(Object.entries(a.medidas).sort(([, x], [, y]) => y.ts - x.ts).slice(0, MAX_GUARDADAS));
  const f = archivoCompacta(estado);
  const tmp = `${f}.${process.pid}.tmp`;
  try {
    mkdirSync(estado, { recursive: true });
    writeFileSync(tmp, JSON.stringify({ ...a, medidas }) + "\n", { mode: 0o600 });
    renameSync(tmp, f);
  } catch {
    /* sin poder guardar se vuelve a medir la próxima */
  }
}

/** Lo que distingue a un `claude` instalado de otro sin correrlo: a dónde apunta, su fecha y su tamaño. `null`: no hay archivo que mirar. */
function marcaDe(binario: string): string | null {
  try {
    const real = realpathSync(binario);
    const s = statSync(real);
    return `${real}|${Math.floor(s.mtimeMs)}|${s.size}`;
  } catch {
    return null;
  }
}

/** Valida lo que manda la ventana; tira con el motivo si no tiene la forma. */
export function pedidosCompacta(x: unknown): PedidoCompacta[] {
  if (!Array.isArray(x) || x.length > MAX_PEDIDOS) throw errorT("main.modeloRaro", { v: "" });
  return x.map((p) => {
    const { modelo, tope } = objeto(p);
    if (typeof modelo !== "string" || !MODELO.test(modelo) || !(tope === null || autocompactValido(tope))) throw errorT("main.modeloRaro", { v: String(modelo).slice(0, 80) });
    return { modelo, tope };
  });
}

/** Una tanda a la vez: dos pedidos iguales seguidos no miden dos veces (el segundo encuentra lo que guardó el primero). */
let cola: Promise<unknown> = Promise.resolve();

/** Con cuántos tokens compacta un líder nuevo con cada modelo y tope, en el orden pedido. */
export function medirCompacta(pedidos: readonly PedidoCompacta[], d: DepsCompacta): Promise<Compacta[]> {
  const esta = cola.then(() => tanda(pedidos, d));
  cola = esta.catch(() => {});
  return esta;
}

async function tanda(pedidos: readonly PedidoCompacta[], d: DepsCompacta): Promise<Compacta[]> {
  if (!pedidos.length) return [];
  const plat = d.plat ?? plataformaActual();
  const ms = d.topeMs ?? TOPE_MS;
  const ahora = d.ahora ?? Date.now;
  // Como `lanzar` (lider.ts): el entorno del líder y, si hay una cuenta agregada como preferida, el de esa cuenta.
  const base = opcionesLider(d.env, d.home) as { cwd: string; env: Env };
  const pref = preferidaClaude(d.env, d.home, plat);
  const cuenta = pref ? cuentasClaude(d.env, d.home, plat).find((c) => c.id === pref) : undefined;
  const env: Env = { ...(cuenta ? entornoCuenta(base.env as NodeJS.ProcessEnv, cuenta.dir) : base.env), ...d.envExtra };
  const binario = d.binario ?? resolverClaude(d.env, d.home, undefined, plat);
  const comando = d.comando ?? ((args: string[]) => paraLanzar(binario, args, env, plat));
  const almacen = leerAlmacen(d.estado);

  const marca = marcaDe(binario);
  let version = marca && almacen.claude?.archivo === binario && almacen.claude.marca === marca ? almacen.claude.version : null;
  if (!version) {
    const NUMERO = /\b\d+\.\d+\.\d+(?:[-+][\w.]+)?\b/;
    const s = await correr(comando(["--version"]), { env, cwd: base.cwd, ms, plat, buena: (l) => NUMERO.test(l) });
    if (!s.linea) return pedidos.map(() => ({ ok: false, motivo: s.motivo ?? "sin-respuesta" }));
    version = NUMERO.exec(s.linea)![0];
    if (marca) almacen.claude = { archivo: binario, marca, version };
  }

  const ctx = contexto(d, env, base.cwd);
  const h = huella(ctx);
  const topeEnv = d.topeEnv ?? null;
  const topeDe = (p: PedidoCompacta) => (topeEnv === null ? p.tope : topeEnv === "nativo" ? null : topeEnv);
  const claveDe = (p: PedidoCompacta) => [version, p.modelo, topeDe(p) ?? "nativo", topeEnv === null ? "" : "pa"].join("|");

  const nuevas = new Map<string, Compacta>();
  const falta: [string, PedidoCompacta][] = [];
  for (const p of pedidos) {
    const k = claveDe(p);
    const g = almacen.medidas[k];
    if (nuevas.has(k) || falta.some(([x]) => x === k)) continue;
    const edad = g ? ahora() - g.ts : 0;
    if (g && g.huella === h && edad >= 0 && edad < VALE_MS) nuevas.set(k, g.r);
    else falta.push([k, p]);
  }
  const huboFalta = falta.length > 0;
  const medirUna = async (k: string, p: PedidoCompacta) => {
    const tope = topeDe(p);
    const s = await correr(comando(argvMedir(p.modelo, tope)), { env, cwd: base.cwd, ms, plat, entrada: lineaContexto(ID), buena: (l) => respuestaDe(l) !== null });
    const r = s.linea ? objeto(respuestaDe(s.linea)?.response) : {};
    const activo = r.isAutoCompactEnabled;
    const umbral = activo === false ? null : r.autoCompactThreshold;
    const ventana = r.rawMaxTokens ?? r.maxTokens ?? null;
    if (typeof activo !== "boolean" || !enteroONulo(umbral) || (activo && umbral === null) || !enteroONulo(ventana)) {
      nuevas.set(k, { ok: false, motivo: s.motivo ?? "sin-respuesta" });
      return;
    }
    const causa = causaDe(ctx, { umbral, ventana, fuente: typeof r.autocompactSource === "string" ? r.autocompactSource : null }, tope, topeEnv !== null);
    const medida: MedidaCompacta = { ok: true, version: version!, umbral, ventana, causa };
    nuevas.set(k, medida);
    almacen.medidas[k] = { ts: ahora(), huella: h, r: medida };
  };
  await Promise.all(Array.from({ length: Math.min(A_LA_VEZ, falta.length) }, async () => {
    for (let x = falta.shift(); x; x = falta.shift()) await medirUna(...x);
  }));
  if (huboFalta) guardarAlmacen(d.estado, almacen);
  return pedidos.map((p) => nuevas.get(claveDe(p))!);
}
