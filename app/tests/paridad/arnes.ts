// Arnés de paridad: corre un caso con el `pa` bash (motor/bin/pa) y con otro `pa` (TRAMA_PA_B), cada uno en su propio
// sandbox (HOME, estado, registry y proyecto git en un tmp) con el claude falso headless (app/scripts/claude-falso.mjs),
// y junta lo observable: stdout, stderr, código de salida, argv que recibió claude y archivos de estado escritos.
import { spawn, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { normalizar, normalizarArgv, type Raices } from "./normalizar.ts";
import { carpetaTemporal } from "../../scripts/temporales.mjs";

const APP = path.join(import.meta.dirname, "..", "..");
export const MOTOR = path.join(APP, "..", "motor");
export const PA_BASH = path.join(MOTOR, "bin", "pa");
const CLI_TS = path.join(APP, "electron", "cli");

/** Los hooks de motor/hooks: el original es el `.sh` (A) y la versión Node es el `.mjs` de al lado (B). */
export const HOOKS = ["latido", "destructive-guard", "statusline-espejo", "agy-pa"] as const;
export type Hook = (typeof HOOKS)[number];
export const esHook = (h: string): h is Hook => (HOOKS as readonly string[]).includes(h);

/** Herramientas del motor que tienen versión bash/python (A) y versión TS (B), y los hooks (`.sh` contra `.mjs`). */
export type Herramienta = "pa" | "proyecto-ruta" | "trama-estado" | "workers" | "tablero" | "cuentas" | Hook | "pa-async" | "pa-cli" | "reparto" | "motores";
const VARIABLE_B: Record<Herramienta, string> = {
  pa: "TRAMA_PA_B",
  "proyecto-ruta": "TRAMA_PROYECTO_RUTA_B",
  "trama-estado": "TRAMA_ESTADO_B",
  workers: "TRAMA_WORKERS_B",
  tablero: "TRAMA_TABLERO_B",
  cuentas: "TRAMA_CUENTAS_B",
  latido: "TRAMA_LATIDO_B",
  "destructive-guard": "TRAMA_GUARD_B",
  "statusline-espejo": "TRAMA_ESPEJO_B",
  "agy-pa": "TRAMA_AGY_PA_B",
  "pa-async": "TRAMA_PA_ASYNC_B",
  // el pa bash contra el pa de TS (electron/cli/pa.ts) en lo que ya está portado (etapa 5: CLI y política)
  "pa-cli": "TRAMA_PA_CLI_B",
  reparto: "TRAMA_REPARTO_B",
  motores: "TRAMA_MOTORES_B",
};

/** El original (bash o python) de la herramienta. */
export const originalDe = (h: Herramienta = "pa"): string =>
  esHook(h) ? path.join(MOTOR, "hooks", `${h}.sh`) : h === "pa-async" || h === "pa-cli" ? PA_BASH : path.join(MOTOR, "bin", h);
/** El comando que corre el original: los hooks `.sh` no son ejecutables sueltos en todos lados, se llaman con bash. */
export const comandoOriginal = (h: Herramienta = "pa"): string[] =>
  h === "motores" ? ["bash", path.join(import.meta.dirname, "motores-bash.sh")] : esHook(h) ? ["bash", originalDe(h)] : [originalDe(h)];
/** La versión TS de las herramientas chicas, corrida directo desde el fuente (Node saca los tipos); para los hooks, el `.mjs`. */
export const tsDe = (h: Exclude<Herramienta, "pa">): string[] =>
  h === "motores"
    ? [process.execPath, path.join(import.meta.dirname, "motores-ts.ts")]
    : esHook(h)
      ? [process.execPath, path.join(MOTOR, "hooks", `${h}.mjs`)]
      : h === "pa-async"
        ? [process.execPath, path.join(CLI_TS, "pa", "async.ts")]
        : [process.execPath, path.join(CLI_TS, `${h === "pa-cli" ? "pa" : h}.ts`)];
const FALSO = path.join(APP, "scripts", "claude-falso.mjs");

/** Contexto que ven `preparar` y los argumentos dinámicos de un caso. */
export interface Contexto {
  raiz: string;
  home: string;
  proyecto: string;
  estado: string;
  /** Lugar para archivos auxiliares del caso (briefs, etc.). */
  aux: string;
}

export interface Paso {
  /** Argumentos de `pa` (o una función si dependen de rutas del sandbox). */
  args: string[] | ((c: Contexto) => string[]);
  /** Variables de entorno extra (o una función si dependen de rutas del sandbox). */
  env?: Record<string, string> | ((c: Contexto) => Record<string, string>);
  stdin?: string | ((c: Contexto) => string);
  /** Código de salida esperado (se comprueba contra el bash; la paridad se compara siempre). */
  rc?: number;
  /** Espera (ms) después del paso: da tiempo a un hijo --async que sigue corriendo (una cola de cupo) antes del paso que lo lee. */
  pausaMs?: number;
}

export interface Caso {
  nombre: string;
  /** Qué herramienta se prueba (default: `pa`). Las demás comparan el original contra su versión TS (app/electron/cli). */
  herramienta?: Herramienta;
  /** Un solo paso (atajo) o varios, en orden, en el mismo sandbox. */
  args?: Paso["args"];
  env?: Paso["env"];
  stdin?: Paso["stdin"];
  rc?: number;
  pasos?: Paso[];
  /** Prepara el sandbox antes de correr (archivos, ramas…). */
  preparar?: (c: Contexto) => void;
  /** Subárboles del estado a comparar (default: todo salvo lock/, worktrees/ y *.log). */
  estadoIgnorar?: RegExp[];
  /**
   * El caso diverge a propósito del original (el bash está congelado y el TS hace otra cosa): no se compara el argv de claude,
   * sólo el código, la salida y el estado. El motivo va acá, para que quede escrito por qué.
   */
  divergencia?: string;
  /** La salida diverge a propósito del python congelado (política de modelos nueva): el código de salida y el estado se comparan, stdout/stderr no. */
  divergenciaSalida?: string;
  /** El stdout es JSON y el TS lo imprime sin sangría a propósito (`pa --hilo`): se compara el JSON, no los espacios. */
  salidaJson?: string;
  /** El código de salida diverge a propósito del bash congelado (el motivo va acá); estado y salida se siguen comparando salvo que se diga lo contrario. */
  divergenciaPasos?: string;
  /** Los archivos de estado divergen a propósito del bash congelado (p. ej. el TS limpia una corrida que murió antes de tomar puesto). */
  divergenciaEstado?: string;
}

export interface Resultado {
  pasos: { rc: number | null; stdout: string; stderr: string }[];
  argvClaude: string[];
  estado: Record<string, string>;
}

// ANTIGRAVITY_: un worker de agy hereda ANTIGRAVITY_CSRF_TOKEN; el TS la filtra avisando por stderr y el bash congelado no.
const PREFIJOS_LIMPIOS = ["PA_", "TRAMA_", "HILOS_", "REPARTO_", "PROYECTOS_", "FALSO_", "CLAUDE", "ANTIGRAVITY_"];

/** Comando de la segunda implementación (TRAMA_PA_B para `pa`, TRAMA_PROYECTO_RUTA_B…): lista JSON o palabras separadas por espacios. null si no está. */
export function comandoB(env = process.env, h: Herramienta = "pa"): string[] | null {
  const v = env[VARIABLE_B[h]]?.trim();
  if (!v) return null;
  if (v.startsWith("[")) return JSON.parse(v) as string[];
  return v.split(/\s+/);
}

/** Hora fija y cupos falsos para los casos que muestran el ritmo de cada suscripción (`pa --plan ver`). Sin esto reparto
 *  lee `agy -p /quota` de la máquina, y ese % cambia entre la corrida de bash y la de TS. */
const AHORA_FALSO = "2026-10-26T12:00:00Z";
const ventana = (id: string, usado: number, vuelve: string) => ({ id, usado, vuelve });
const CUPO_FALSO = {
  version: 1,
  leido: AHORA_FALSO,
  suscripciones: [
    { id: "claude", nombre: "Claude", proveedor: "claude", cuenta: "claude", ventanas: [ventana("5h", 0.2, "2026-10-26T14:00:00Z"), ventana("7d", 0.5, "2026-10-30T00:00:00Z")] },
    {
      id: "google",
      nombre: "Google AI Pro",
      grupos: [
        { id: "gemini", nombre: "Gemini", ventanas: [ventana("5h", 0.1, "2026-10-26T15:00:00Z"), ventana("7d", 0.26, "2026-10-29T00:00:00Z")] },
        { id: "claude-gpt", nombre: "Claude y GPT por Google", ventanas: [ventana("5h", 0, "2026-10-26T15:00:00Z"), ventana("7d", 0.6, "2026-10-29T00:00:00Z")] },
        { id: "gemini-4-argon", nombre: "Gemini 4 Argon", ventanas: [ventana("7d", 0.9, "2026-10-28T00:00:00Z")] },
      ],
    },
  ],
};
/** El `env` de un paso que lee el ritmo: el cupo falso va a `aux` del sandbox y reparto usa esa hora fija. */
export function cupoFalso(c: Contexto): Record<string, string> {
  const f = path.join(c.aux, "cupos-falsos.json");
  writeFileSync(f, JSON.stringify(CUPO_FALSO));
  return { REPARTO_CUPOS_FIJOS: f, REPARTO_AHORA: AHORA_FALSO };
}

/** Un sandbox nuevo en /tmp (`paridad-*`). Si falla a medio armar, borra lo que alcanzó a crear. */
export function crearSandbox(): Contexto {
  const raiz = realpathSync(carpetaTemporal("paridad-"));
  try {
    const c: Contexto = {
      raiz,
      home: path.join(raiz, "home"),
      proyecto: path.join(raiz, "proy"),
      estado: path.join(raiz, "estado"),
      aux: path.join(raiz, "aux"),
    };
    for (const d of [path.join(c.home, ".config", "proyectos"), c.proyecto, c.estado, c.aux, path.join(raiz, "shim")]) mkdirSync(d, { recursive: true });
    writeFileSync(path.join(raiz, "meminfo-sobrada"), "MemTotal:       64000000 kB\nMemAvailable:    48000000 kB\n");
    // una sesión de Claude (sin plan ni tokens) para el claude falso: el pa de TS sólo cae a Claude si hay una con sesión (B152); el de bash
    // no lo mira, así que sin esto los dos lados divergen en todo caso que cae al equivalente Claude
    mkdirSync(path.join(c.home, ".claude"), { recursive: true });
    writeFileSync(path.join(c.home, ".claude", ".credentials.json"), JSON.stringify({ claudeAiOauth: {} }));
    const git = (...a: string[]) => spawnSync("git", ["-C", c.proyecto, "-c", "user.email=a@b", "-c", "user.name=x", ...a], { encoding: "utf8" });
    git("init", "-q", "-b", "main");
    git("commit", "-q", "--allow-empty", "-m", "init");
    writeFileSync(path.join(c.home, ".config", "proyectos", "registry.json"), JSON.stringify({ projects: [{ name: "demo", path: c.proyecto }] }));
    // `claude` en el PATH: el falso headless.
    const shim = path.join(raiz, "shim", "claude");
    writeFileSync(shim, `#!/bin/sh\nexec "${process.execPath}" "${FALSO}" "$@"\n`);
    chmodSync(shim, 0o755);
    return c;
  } catch (e) {
    rmSync(raiz, { recursive: true, force: true });
    throw e;
  }
}

/** Borra el sandbox entero. Sólo toca la raíz que creó `crearSandbox`, nunca otra carpeta de /tmp. */
export function borrarSandbox(c: Contexto): void {
  rmSync(c.raiz, { recursive: true, force: true, maxRetries: 3 });
}

function entorno(c: Contexto, extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  const base: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(process.env)) if (!PREFIJOS_LIMPIOS.some((p) => k.startsWith(p))) base[k] = v;
  return {
    ...base,
    HOME: c.home,
    XDG_CONFIG_HOME: path.join(c.home, ".config"),
    TZ: "UTC",
    // la locale de la máquina cambia el orden de `sort` y si `wc -m`/`cut -c` cuentan bytes o caracteres: fija una UTF-8
    // neutra (orden por código, caracteres) como la TZ; el `cut` de latido.sh pide bytes por su cuenta
    LC_ALL: "C.UTF-8",
    PA_STATE: c.estado,
    STATE: c.estado,
    PA_PROJ: path.join(c.home, "claude-proyectos"),
    PROYECTOS_REGISTRY: path.join(c.home, ".config", "proyectos", "registry.json"),
    TRAMA_MODELOS: path.join(c.home, "no-hay.json"),
    // el pa de bash (congelado) no tiene el tope de workers vivos por grupo (`tope_vivos`): sin esto el TS frenaría lo que el bash deja pasar
    PA_TOPE_VIVOS: "0",
    TRAMA_CLAVES: path.join(c.home, "no-hay.env"),
    // el lado A es el original (bash / python): el default ya es el TS, así que se pide explícito (y los pa que lance también)
    TRAMA_PA: "bash",
    TRAMA_REPARTO: "py",
    TRAMA_TABLERO: "py",
    TRAMA_CUENTAS_CLI: "py",
    REPARTO_STATE: path.join(c.raiz, "rep"),
    REPARTO_CLAUDE: "0",
    // sin el agy de la máquina: reparto lee `agy -p /quota` y, si el agy real tarda o se cuelga, la tubería queda abierta y el caso no termina
    REPARTO_AGY: "0",
    // y sin el opencode de la máquina: `opencode models` con una casa vacía se cuelga hasta el tope de reparto (8 s) en cada invocación; lista vacía fija
    REPARTO_OPENCODE_FIJO: "[]",
    PA_REPARTO: "0",
    PA_CLAUDE_SETTINGS: path.join(c.home, "no-hay-settings.json"),
    // RAM de sobra salvo que el caso pida otra: sin PA_MEMINFO la admisión mira la RAM real y, con otros workers corriendo, un lado puede
    // decir «sin RAM» y el otro «puestos ocupados» (fallas al azar por la carga de la máquina, 2026-11-22)
    PA_MEMINFO: path.join(c.raiz, "meminfo-sobrada"),
    TRAMA_FALSO_LOG: path.join(c.raiz, "claude-argv.jsonl"),
    PATH: `${path.join(c.raiz, "shim")}${path.delimiter}${MOTOR}/bin${path.delimiter}${process.env.PATH}`,
    ...extra,
  };
}

/** medicion.tsv: `duration_s` es el tiempo real del caso (0 o 1 s según la carga de la máquina) y `espera_s` lo que esperó un puesto (idem); se marcan fijos para que no flaqueen. */
function sinDuracion(tsv: string): string {
  const [cab = "", ...filas] = tsv.split("\n");
  const cols = cab.split("\t");
  const idx = ["duration_s", "espera_s"].map((n) => cols.indexOf(n)).filter((i) => i >= 0);
  if (!idx.length) return tsv;
  return [cab, ...filas.map((f) => (f ? f.split("\t").map((c, j) => (idx.includes(j) ? "<N>" : c)).join("\t") : f))].join("\n");
}

/**
 * medicion.tsv: las columnas `pisado` e `indivisible` las agrega el de TypeScript (el bash está congelado y no la tiene): sale de los dos
 * lados para comparar el resto. Sin esto el header y las filas difieren sólo por esa columna.
 */
function sinPisado(tsv: string): string {
  const [cab = "", ...filas] = tsv.split("\n");
  const cols = cab.split("\t");
  // `pisado`, `indivisible` (el motivo de --indivisible) y `corte` (límite de uso) son columnas sólo del TS.
  const quitarIdx = ["pisado", "indivisible", "corte"].map((n) => cols.indexOf(n)).filter((i) => i >= 0);
  if (!quitarIdx.length) return tsv;
  const quitar = (f: string) => {
    if (!f) return f;
    const c = f.split("\t");
    return c.filter((_, j) => !quitarIdx.includes(j)).join("\t");
  };
  return [cols.filter((_, j) => !quitarIdx.includes(j)).join("\t"), ...filas.map(quitar)].join("\n");
}

/**
 * medicion.tsv: las filas se completan hasta el ancho del header. El awk del bash las deja como estaban (y al
 * reescribirlas pierde un vacío final) y el de TypeScript las completa: un vacío al final no es información.
 */
function completaFilas(tsv: string): string {
  const [cab = "", ...filas] = tsv.split("\n");
  const n = cab.split("\t").length;
  const completar = (f: string) => {
    if (!f) return f;
    const c = f.split("\t");
    while (c.length < n) c.push("");
    return c.join("\t");
  };
  return [cab, ...filas.map(completar)].join("\n");
}

/** El `.jefe` del TS suma el pedido (tarea, modelo, effort, cuenta) para mostrar la corrida en cola (B084); el bash congelado no: se saca para comparar. */
const sinPedido = (t: string) => t.split("\n").filter((l) => !/^(tarea|modelo|effort|cuenta)=/.test(l)).join("\n");

/**
 * `.hilo`: `espera=` son los segundos de cola de la corrida (un cruce de segundo, 0 o 1, según la carga): se marca fijo. `autocompact=` es un
 * campo que sólo escribe el TS (el bash está congelado): el anillo y el panel de contexto lo leen (CTX-43); no se compara. Tampoco
 * `verificacion=` (cómo salió el chequeo repetido).
 */
const sinEspera = (hilo: string) => hilo.replace(/^espera=\d+$/m, "espera=<N>").replace(/^(?:autocompact|verificacion)=.*\n/gm, "");

/** Lo que quedó en la casa del `pa` (estado + proyectos), normalizado. Lo usan también lanzar.test.ts (lado B) para que A y B pasen por lo mismo. */
export function recolectarEstado(dir: string, ignorar: RegExp[], r: Raices): Record<string, string> {
  const salida: Record<string, string> = {};
  const caminar = (d: string, rel: string) => {
    for (const nombre of readdirSync(d).sort()) {
      const abs = path.join(d, nombre);
      const rr = rel ? `${rel}/${nombre}` : nombre;
      if (ignorar.some((re) => re.test(rr))) continue;
      const st = statSync(abs);
      if (st.isDirectory()) caminar(abs, rr);
      else if (/\.pid$/.test(nombre)) salida[normalizar(rr, r)] = "<PID>";
      else if (st.size <= 256 * 1024) {
        const texto = normalizar(readFileSync(abs, "utf8"), r);
        salida[normalizar(rr, r)] = rr === "medicion.tsv" ? sinPisado(sinDuracion(completaFilas(texto))) : nombre.endsWith(".hilo") ? sinEspera(texto) : nombre.endsWith(".jefe") ? sinPedido(texto) : texto;
      }
    }
  };
  if (existsSync(dir)) caminar(dir, "");
  return salida;
}

// `<slug>/ruta` es la marca de dueño del estado (PA-CLI-3 / B079): sólo la escribe el TS. Divergencia a propósito: el bash está congelado y no la crea.
// `registro-cambios/`: lo que anota --integrar para el registro, sólo en el TS.
// `hilos-cache.json`: la caché descartable de `--hilos`, sólo en el TS.
const IGNORAR_ESTADO = [/^lock(\/|$)/, /^worktrees(\/|$)/, /\.log$/, /\.lock$/, /^[^/]+\/ruta$/, /^registro-cambios(\/|$)/, /^hilos-cache\.json$/];

/** Corre el caso completo con el `pa` dado (comando + argumentos previos) y devuelve lo observable, ya normalizado.
 *  Sin `sandbox` crea uno propio y lo borra al terminar, también si el caso falla. Con `sandbox`, lo usa y lo deja: lo borra el llamador. */
export function correr(caso: Caso, pa: string[], sandbox?: Contexto): Resultado {
  if (sandbox) return ejecutar(caso, pa, sandbox);
  const c = crearSandbox();
  try {
    return ejecutar(caso, pa, c);
  } finally {
    borrarSandbox(c);
  }
}

/** Igual que `correr`, pero sin bloquear el hilo: permite correr A (original) y B (TS) a la vez en sandboxes propios. */
export async function correrAsync(caso: Caso, pa: string[], sandbox?: Contexto): Promise<Resultado> {
  if (sandbox) return ejecutarAsync(caso, pa, sandbox);
  const c = crearSandbox();
  try {
    return await ejecutarAsync(caso, pa, c);
  } finally {
    borrarSandbox(c);
  }
}

function terminarResultado(caso: Caso, c: Contexto, r: Raices, res: Resultado): Resultado {
  const log = path.join(c.raiz, "claude-argv.jsonl");
  if (existsSync(log)) {
    for (const l of readFileSync(log, "utf8").split("\n").filter(Boolean)) {
      const j = JSON.parse(l) as { args: string[]; cwd?: string };
      res.argvClaude.push(normalizarArgv(j.args, r));
    }
  }
  res.estado = recolectarEstado(c.estado, [...IGNORAR_ESTADO, ...(caso.estadoIgnorar ?? [])], r);
  return res;
}

function ejecutar(caso: Caso, pa: string[], c: Contexto): Resultado {
  const r: Raices = { tmp: [c.raiz] };
  caso.preparar?.(c);
  const pasos = caso.pasos ?? [{ args: caso.args ?? [], env: caso.env, stdin: caso.stdin, rc: caso.rc }];
  const res: Resultado = { pasos: [], argvClaude: [], estado: {} };
  for (const p of pasos) {
    const args = typeof p.args === "function" ? p.args(c) : p.args;
    const dinamico = (e: Paso["env"]) => (typeof e === "function" ? e(c) : e);
    const s = spawnSync(pa[0]!, [...pa.slice(1), ...args], { encoding: "utf8", timeout: 120_000, input: (typeof p.stdin === "function" ? p.stdin(c) : p.stdin) ?? "", env: entorno(c, { ...dinamico(caso.env), ...dinamico(p.env) }) });
    res.pasos.push({ rc: s.status, stdout: normalizar(s.stdout ?? "", r), stderr: normalizar(s.stderr ?? "", r) });
    if (p.pausaMs) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, p.pausaMs);
  }
  return terminarResultado(caso, c, r, res);
}

function correrPasoAsync(cmd: string, args: string[], input: string, env: NodeJS.ProcessEnv): Promise<{ status: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    const hijo = spawn(cmd, args, { env, stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    let cerrado = false;
    const fin = (status: number | null) => {
      if (cerrado) return;
      cerrado = true;
      clearTimeout(reloj);
      resolve({ status, stdout: Buffer.concat(out).toString("utf8"), stderr: Buffer.concat(err).toString("utf8") });
    };
    const reloj = setTimeout(() => { // espera-justificada: mismo tope de 120 s por paso que spawnSync
      try {
        hijo.kill("SIGTERM");
      } catch {}
    }, 120_000);
    hijo.stdout.on("data", (d: Buffer) => out.push(d));
    hijo.stderr.on("data", (d: Buffer) => err.push(d));
    hijo.stdin.on("error", () => {});
    hijo.stdin.end(input);
    hijo.on("error", () => fin(null));
    hijo.on("close", (status) => fin(status));
  });
}

async function ejecutarAsync(caso: Caso, pa: string[], c: Contexto): Promise<Resultado> {
  const r: Raices = { tmp: [c.raiz] };
  caso.preparar?.(c);
  const pasos = caso.pasos ?? [{ args: caso.args ?? [], env: caso.env, stdin: caso.stdin, rc: caso.rc }];
  const res: Resultado = { pasos: [], argvClaude: [], estado: {} };
  for (const p of pasos) {
    const args = typeof p.args === "function" ? p.args(c) : p.args;
    const dinamico = (e: Paso["env"]) => (typeof e === "function" ? e(c) : e);
    const input = (typeof p.stdin === "function" ? p.stdin(c) : p.stdin) ?? "";
    const s = await correrPasoAsync(pa[0]!, [...pa.slice(1), ...args], input, entorno(c, { ...dinamico(caso.env), ...dinamico(p.env) }));
    res.pasos.push({ rc: s.status, stdout: normalizar(s.stdout, r), stderr: normalizar(s.stderr, r) });
    if (p.pausaMs) await new Promise<void>((ok) => setTimeout(ok, p.pausaMs)); // espera-justificada: pausaMs declarada en el caso de paridad
  }
  return terminarResultado(caso, c, r, res);
}

/** `autocompact` de un hilo (`pa --hilos --json`, última clave) sólo lo trae el TS (el bash está congelado; CTX-43): no se compara. */
const sinAutocompact = (texto: string) => texto.replace(/,\s*"autocompact":\s*[^,\n}]*/g, "");

// El bash congelado no genera autopsias. El archivo y el aviso se prueban en tests/autopsia.test.ts.
const sinAutopsia = (texto: string) => texto.replace(/^autopsia: <TMP>[\\/][^\n]+\.autopsia\.md\n/gm, "");

/** ¿Son el mismo JSON (sin mirar la sangría)? Lo que no es JSON se compara como texto. */
function igualJson(a: string, b: string): boolean {
  if (a === b) return true;
  try {
    return JSON.stringify(JSON.parse(a)) === JSON.stringify(JSON.parse(b));
  } catch {
    return false;
  }
}

/** Lo que sólo dice el TS de `cuentas` (el de python está congelado): la fila de Grok, en texto y en JSON, sus líneas de la ayuda y su nombre en un error. */
const sinGrokEnCuentas = (s: string): string =>
  s.replace(/^grok +grok +.*\n/gm, "").replace(/, \{"id": "grok", [^}]*\}/g, "").replace(/^ {2}cuentas login grok {3}.*\n(?: {40,}.*\n)*/gm, "").replaceAll("OpenCode, Grok), cada una", "OpenCode), cada una");
/** Lo que se saca de cada herramienta: en `reparto` y en `pa-cli`, sólo el nombre de Grok en el error que enumera los motores. En las demás no se saca nada: si Grok aparece, es una diferencia. */
const SIN_GROK: Partial<Record<Herramienta, (s: string) => string>> = {
  cuentas: sinGrokEnCuentas,
  reparto: (s) => s.replaceAll("de codex, de grok, de dsh", "de codex, de dsh"),
  "pa-cli": (s) => s.replaceAll("agy:…, codex:… o grok:… de pa", "agy:… o codex:… de pa"),
};

/** Las diferencias entre dos resultados, en texto legible; "" si son iguales. `ignorar` aparta una sección (argv, pasos, estado). */
export function diferencias(a: Resultado, b: Resultado, o: { ignorar?: ("argv" | "pasos" | "estado" | "salida")[]; json?: boolean; herramienta?: Herramienta } = {}): string {
  const sinGrok = SIN_GROK[o.herramienta ?? "pa"] ?? ((t: string) => t);
  const out: string[] = [];
  const ignorar = new Set(o.ignorar ?? []);
  if (!ignorar.has("pasos")) {
    const n = Math.max(a.pasos.length, b.pasos.length);
    for (let i = 0; i < n; i++) {
      const x = a.pasos[i];
      const y = b.pasos[i];
      if (!x || !y) { out.push(`paso ${i + 1}: falta en uno de los dos`); continue; }
      if (x.rc !== y.rc) out.push(`paso ${i + 1}: código de salida ${x.rc} vs ${y.rc}`);
      if (ignorar.has("salida")) continue;
      const sx = sinAutopsia(sinAutocompact(x.stdout));
      const sy = sinGrok(sinAutopsia(sinAutocompact(y.stdout)));
      if (!(o.json ? igualJson(sx, sy) : sx === sy)) out.push(`paso ${i + 1}: stdout\n--- A\n${x.stdout}\n--- B\n${y.stdout}`);
      if (x.stderr !== sinGrok(y.stderr)) out.push(`paso ${i + 1}: stderr\n--- A\n${x.stderr}\n--- B\n${y.stderr}`);
    }
  }
  if (!ignorar.has("argv") && JSON.stringify(a.argvClaude) !== JSON.stringify(b.argvClaude)) out.push(`argv de claude\n--- A\n${a.argvClaude.join("\n==\n")}\n--- B\n${b.argvClaude.join("\n==\n")}`);
  if (!ignorar.has("estado")) {
    const ks = new Set([...Object.keys(a.estado), ...Object.keys(b.estado)]);
    for (const k of [...ks].sort()) {
      if (/^[^/]+\/<ID>\.autopsia\.md$/.test(k)) continue;
      if (a.estado[k] === undefined) out.push(`estado: ${k} sólo en B`);
      else if (b.estado[k] === undefined) out.push(`estado: ${k} sólo en A`);
      else if (a.estado[k] !== b.estado[k]) out.push(`estado: ${k} difiere\n--- A\n${a.estado[k]}\n--- B\n${b.estado[k]}`);
    }
  }
  return out.join("\n");
}
