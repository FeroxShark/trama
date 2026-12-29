// La llamada a un worker de otro motor: programa, argv, entorno y a dónde va su salida. Copia del armado de agy, codex y dsh
// (armar_llamada) y de `correr` (los `exec` de cada motor) de motor/bin/pa. dsh y opencode corren por su runner node, que ya es
// node (motor/dsh/correr.mjs, motor/opencode/correr.mjs): se lanza ese mismo archivo, no hay copia en TS.
import { statSync } from "node:fs";
import path from "node:path";
import { llamadaAgy } from "../../../agy-llamada.ts";
import { delimitadorDe, homeDe, plataformaActual, type Plataforma } from "../../../rutas.ts";
import { CONTRATO, CONTRATO_AGY, CONTRATO_CODEX, FRASE_DATO, SIN_JEFE } from "../contrato.ts";
import type { Env, Io } from "../entorno.ts";
import { VAR_CORRIDA } from "../procesos-corrida.ts";
import { codexShims, dshBin, dshClave, dshCorrer, localDe, opencodeBin, opencodeCorrer, type Local } from "./chequeo.ts";
import { armarGrok } from "./grok.ts";
import { dshModeloDe, dshProveedor, esNvidia, esOpencode, type Motor } from "./modelos.ts";
import { claudeMdDueno, memoriaDueno, promptOtroMotor } from "./prompt.ts";

/**
 * El contrato de un motor antes de `conDueno`: agy y codex/dsh tienen el suyo y corren sin jefe (no tienen SendMessage).
 * El de Claude NO lleva el bloque del jefe: ése cambia de una sesión a otra y va al final del prompt (el system prompt tiene
 * que quedar idéntico byte a byte entre corridas del mismo plan, para que el caché del prompt se reutilice).
 */
export function contratoBase(motor: Motor): string {
  if (motor === "agy") return `${CONTRATO_AGY}\n${FRASE_DATO}\n${SIN_JEFE}`;
  if (motor === "codex" || motor === "grok" || motor === "dsh") return `${CONTRATO_CODEX}\n${FRASE_DATO}\n${SIN_JEFE}`;
  return CONTRATO;
}

/** El entorno de la cuenta (`cuentas env <id> --json`: `sacar` y `poner`), sólo para el proceso del worker. */
export interface EntornoCuenta {
  sacar?: string[];
  poner?: Record<string, string>;
}
export function conCuenta(env: Env, c?: EntornoCuenta, plat: Plataforma = plataformaActual()): Env {
  if (!c) return env;
  const r: Env = { ...env };
  const sacar = c.sacar ?? [];
  const poner = c.poner ?? {};
  if (plat === "win32") {
    const mayus = new Set([...sacar, ...Object.keys(poner)].map((k) => k.toUpperCase()));
    for (const k of Object.keys(r)) if (mayus.has(k.toUpperCase())) delete r[k];
  } else {
    for (const k of sacar) delete r[k];
  }
  return { ...r, ...poner };
}

/** `cuenta_env` (`env -u A -u B K=V …`) como lo entienden `entornoClaude` y `armarLlamada`. */
export function cuentaEnvDe(a: string[]): { poner: Record<string, string>; quitar: string[] } {
  const poner: Record<string, string> = {};
  const quitar: string[] = [];
  for (let i = a[0] === "env" ? 1 : 0; i < a.length; i++) {
    if (a[i] === "-u" && a[i + 1] !== undefined) quitar.push(a[++i]!);
    else {
      const j = a[i]!.indexOf("=");
      if (j > 0) poner[a[i]!.slice(0, j)] = a[i]!.slice(j + 1);
    }
  }
  return { poner, quitar };
}

export interface DatosLlamada {
  motor: Exclude<Motor, "claude" | "ollama">;
  modelo: string;
  /** El contrato ya armado (contratoBase + agregados + conDueno). */
  contrato: string;
  /** La tarea (con la ficha, si va). */
  prompt: string;
  /** El worktree (o el tree principal) donde corre, y el tree principal. */
  rutaTrabajo: string;
  ruta: string;
  rama: string;
  /** `$STATE/<slug>` y el id de la corrida: de ahí salen el stream, el .json, el .err y los auxiliares. */
  dir: string;
  ts: string;
  /** El archivo de latido (`$hb`) y el del mapa del proyecto. */
  hb: string;
  mapaProy: string;
  leer?: boolean;
  /** --actualizar (rebase). */
  actualizar?: boolean;
  maxTurns?: string;
  /** grok: la sesión (`c.sid`), si se retoma, si es el cierre (va sólo el pedido corto: el contrato ya está en la conversación), el perfil de su sandbox y los archivos de claves que no puede leer (motores/grok.ts). */
  grok?: { sesion: string; resume?: boolean; cierre?: boolean; perfil?: string; secretos: string[]; guardia?: boolean; sinCommit?: boolean };
  /** opencode: el effort pedido (su `--variant`). */
  ocEffort?: string;
  /** `locales` de modelos.json (dsh:ollama sale de ahí, o del Ollama de siempre). */
  locales?: Local[] | null;
  cuenta?: EntornoCuenta;
  /**
   * `memoria_compartida` de modelos.json para el motor de esta corrida (ver `motorMemoria`): prendido (default, también sin la
   * clave) van el CLAUDE.md del dueño y su memoria; apagado, ninguno de los dos.
   */
  compartir?: boolean;
  env: Env;
  /** El entorno que recibe el worker, ya sin claves (entorno-worker.ts). Sin él, `env` tal cual. */
  envWorker?: Env;
  /** `false`: sin búsqueda web (la red de la terminal sigue). Sin el dato, como siempre. */
  web?: boolean;
  io: Pick<Io, "err">;
  plat?: Plataforma;
}

export interface Llamada {
  cmd: string;
  args: string[];
  /** Prompt para los motores que lo leen por stdin. */
  stdin?: string;
  cwd: string;
  /** El entorno completo del proceso del worker. */
  env: Env;
  /** Lo que pa exporta en su propio entorno (lo heredan también los que lance después). */
  exporta: Env;
  /** A dónde va su stdout (agy y codex: el stream) o null (dsh: el runner escribe el stream y el .json). */
  stdout: string | null;
  stderr: string;
  transcript: string;
  /** El .json de estado de la corrida. */
  out: string;
  /** dsh: la tarea va por archivo (cabe cualquier largo y no se ve en `ps`); se escribe con 0600 y se borra al terminar. */
  tareaArchivo?: { ruta: string; texto: string };
  /** Archivos a borrar antes de lanzar (codex: el último mensaje de una corrida anterior). */
  borrarAntes: string[];
  /** codex y dsh no tienen hooks: pa escribe el latido cada `cadaS` segundos. */
  latido?: { tool: "codex" | "grok" | "dsh" | "opencode"; cadaS: number };
  /** Cómo se arma el .json al terminar: agy y codex lo convierte pa; dsh lo deja su runner. */
  json: "agy" | "codex" | "grok" | "runner";
}

const BASE_WORKER: Env = { PA_WORKER: "1", GIT_EDITOR: "true", GIT_SEQUENCE_EDITOR: "true" };
/** Lo de todo worker más la etiqueta de la corrida: lo que deje vivo se encuentra por ella (procesos-corrida.ts). */
const baseDe = (ts: string): Env => (ts ? { ...BASE_WORKER, [VAR_CORRIDA]: ts } : BASE_WORKER);

const segundos = (x: string | undefined, d: number) => (x && /^[0-9]+$/.test(x) && Number(x) > 0 ? Number(x) : d);

/**
 * Los shims de codex/bin primeros en el PATH (las guardias de git y cargo de codex y dsh/opencode). Linux: los scripts de bash
 * (`git`, `cargo`). Windows: `git.cmd` y `cargo.cmd`, que corren `git.mjs` y `cargo.mjs` (la misma lógica en Node) con el node de
 * `pa` (`PA_NODE`; el que lanza la carcasa nativa es el que trae Trama). Cada .cmd cae a `node` del PATH si falta `PA_NODE`.
 */
export function conShims(env: Env, plat: Plataforma): Env {
  // En Windows la variable suele llamarse `Path` y en una copia del entorno (un objeto común) `env.PATH` no la ve.
  const r: Env = { ...env };
  if (plat === "win32") {
    // Una sola: con `Path` y `PATH` juntas, el hijo se queda con una de las dos.
    for (const k of Object.keys(r)) if (k.toUpperCase() === "PATH") delete r[k];
    r.PA_NODE = env.PA_NODE || process.execPath;
  }
  r.PATH = `${codexShims(env)}${delimitadorDe(plat)}${env.PATH ?? env.Path ?? ""}`;
  return r;
}

/** La key que `armarLlamada` le pone a este modelo (sale del entorno de `pa` o de claves.env), o "" si no usa ninguna. */
export function claveDeModelo(motor: Motor | undefined, modelo: string): "" | "NVIDIA_API_KEY" | "OPENCODE_API_KEY" | "DEEPSEEK_API_KEY" {
  if (motor !== "dsh") return "";
  if (esOpencode(modelo)) return esNvidia(modelo) ? "NVIDIA_API_KEY" : "";
  const prov = dshProveedor(modelo);
  return prov === "opencode" ? "OPENCODE_API_KEY" : prov === "deepseek" ? "DEEPSEEK_API_KEY" : "";
}

/** Arma la llamada de agy, codex, grok o dsh/opencode. */
export function armarLlamada(d: DatosLlamada): Llamada {
  const plat = d.plat ?? plataformaActual();
  const home = homeDe(d.env, plat);
  const base: Env = { ...(d.envWorker ?? d.env), ...(d.web === undefined ? {} : { PA_WEB: d.web ? "1" : "0" }) };
  const transcript = path.join(d.dir, `${d.ts}.stream.jsonl`);
  const out = path.join(d.dir, `${d.ts}.json`);
  const stderr = path.join(d.dir, `${d.ts}.err`);
  // Codex lee el AGENTS.md del cwd. Si falta en ese árbol, conservá el respaldo de pa (el principal o un CLAUDE.md).
  const carpetas = d.motor === "codex" && existeArchivo(path.join(d.rutaTrabajo, "AGENTS.md")) ? [] : [d.rutaTrabajo, d.ruta];
  const compartir = d.compartir !== false;
  // La memoria es la del proyecto principal (`d.ruta`), no la del worktree. Lo que va de memoria o del CLAUDE.md del dueño nunca
  // pasa por los candados de privacidad (sólo el pedido): una línea de la memoria con pinta de secreto se saca en `bloqueMemoria`.
  const promptCon = () =>
    promptOtroMotor({
      contrato: d.contrato,
      mds: compartir ? [claudeMdDueno(d.env, home)] : [],
      memoria: compartir ? memoriaDueno(d.env, home, d.ruta) : null,
      carpetas,
      tarea: d.prompt,
      env: d.env,
      io: d.io,
    });

  if (d.motor === "agy") {
    // Mismo formato de entrada que el líder. El plugin pa-worker recibe por entorno los datos del worktree.
    const { args, stdin } = llamadaAgy({
      prompt: promptCon(),
      modelo: d.modelo.startsWith("agy:") ? d.modelo.slice(4) : d.modelo,
      conversacion: null,
      timeout: `${d.env.PA_AGY_TIMEOUT || "3600"}s`,
    });
    const exporta: Env = {
      PA_AGY_HB: d.hb,
      PA_AGY_RAIZ: d.rutaTrabajo,
      PA_AGY_PPAL: d.ruta,
      PA_AGY_RAMA: d.rama,
      PA_AGY_MAPA: d.mapaProy,
      PA_AGY_MODO: d.leer ? "leer" : "",
      PA_AGY_REBASE: d.actualizar ? "1" : "0",
    };
    return {
      cmd: "agy",
      args,
      stdin,
      cwd: d.rutaTrabajo,
      env: conCuenta({ ...base, ...exporta, ...baseDe(d.ts) }, d.cuenta, plat),
      exporta,
      stdout: transcript,
      stderr,
      transcript,
      out,
      borrarAntes: [],
      json: "agy",
    };
  }

  if (d.motor === "codex") {
    const nombre = d.modelo.startsWith("codex:") ? d.modelo.slice(6) : d.modelo;
    const ultimo = path.join(d.dir, `${d.ts}.codex-ultimo`);
    // codex.cmd necesita valores sin comillas internas. Codex los interpreta como texto.
    const q = plat === "win32" ? "" : '"';
    const args = [
      "exec",
      "--json",
      "-m",
      nombre.includes("-") ? nombre.slice(0, nombre.lastIndexOf("-")) : nombre,
      "-c",
      `model_reasoning_effort=${q}${d.modelo.slice(d.modelo.lastIndexOf("-") + 1)}${q}`,
      "-c",
      `approval_policy=${q}never${q}`,
      "--sandbox",
      d.leer ? "read-only" : "danger-full-access",
      // La búsqueda web de Codex funciona aunque la terminal de sólo lectura no tenga red.
      ...(d.leer ? ["-c", "web_search=live"] : d.web === false ? ["-c", "web_search=disabled"] : []),
      "-C",
      d.rutaTrabajo,
      "--output-last-message",
      ultimo,
      "-",
    ];
    return {
      cmd: "codex",
      args,
      stdin: promptCon(),
      cwd: d.rutaTrabajo,
      env: conCuenta(conShims({ ...base, ...baseDe(d.ts) }, plat), d.cuenta, plat),
      exporta: {},
      stdout: transcript,
      stderr,
      transcript,
      out,
      borrarAntes: [ultimo],
      latido: { tool: "codex", cadaS: segundos(d.env.PA_CODEX_LATIDO_S, 15) },
      json: "codex",
    };
  }

  if (d.motor === "grok") {
    // Lo que se escribe afuera del worktree lo frena el sandbox: un `target` compartido con el tree principal no serviría.
    const { CARGO_TARGET_DIR: _, ...deGrok } = conCuenta(conShims({ ...base, ...baseDe(d.ts) }, plat), d.cuenta, plat);
    const g = armarGrok({
      modelo: d.modelo,
      prompt: d.grok?.cierre ? d.prompt : promptCon(),
      rutaTrabajo: d.rutaTrabajo,
      sesion: d.grok?.sesion,
      resume: d.grok?.resume,
      perfil: d.grok?.perfil,
      secretos: d.grok?.secretos,
      guardia: d.grok?.guardia,
      sinCommit: d.grok?.sinCommit,
      leer: d.leer,
      maxTurns: d.maxTurns,
      web: d.web,
      env: deGrok,
      plat,
    });
    return {
      cmd: "grok",
      args: g.args,
      stdin: g.stdin,
      cwd: d.rutaTrabajo,
      env: g.env,
      exporta: {},
      stdout: transcript,
      stderr,
      transcript,
      out,
      borrarAntes: [],
      latido: { tool: "grok", cadaS: segundos(d.env.PA_GROK_LATIDO_S, 15) },
      json: "grok",
    };
  }

  // dsh y opencode: el CLAUDE.md y la memoria del dueño van a todos, con el interruptor por motor como única llave.
  const prov = dshProveedor(d.modelo);
  const p = promptCon();
  const oc = esOpencode(d.modelo);
  const args = ["--modelo", d.modelo, "--cwd", d.rutaTrabajo, "--stream", transcript, "--salida", out];
  if (oc && d.ocEffort) args.push("--effort", d.ocEffort);
  if (prov === "ollama") args.push("--url", `${localDe(`ollama:${dshModeloDe(d.modelo)}`, d.locales ?? null, d.env).url.replace(/\/$/, "")}/v1`);
  const exporta: Env = {};
  if (d.maxTurns) {
    args.push("--max-pasos", d.maxTurns);
    exporta.PA_MAX_TURNS = d.maxTurns;
  }
  const tarea = path.join(d.dir, `${d.ts}.dsh-tarea`);
  args.push("--tarea-archivo", tarea);
  let env = conShims({ ...base, ...exporta, ...baseDe(d.ts) }, plat);
  const k = claveDeModelo(d.motor, d.modelo);
  const clave = k ? dshClave(k, d.env, plat) : "";
  if (oc) {
    // opencode usa el login de la persona (su HOME/XDG): ninguna key de pa viaja. Una cuenta agregada va sólo en este proceso.
    env = conCuenta({ ...(d.web === false ? sinWebOpencode(env) : env), HILOS_OPENCODE: opencodeBin(d.env, plat) }, d.cuenta, plat);
    // NVIDIA NIM: la key de claves.env viaja sólo a este proceso (opencode la toma de NVIDIA_API_KEY); nunca se imprime.
    if (clave) env[k] = clave;
  } else {
    env = { ...env, HILOS_DSH: dshBin(d.env, plat) };
    if (clave) env[k] = clave;
  }
  return {
    cmd: "node",
    args: [oc ? opencodeCorrer(d.env) : dshCorrer(d.env), ...args],
    cwd: d.rutaTrabajo,
    env,
    exporta,
    stdout: null,
    stderr,
    transcript,
    out,
    tareaArchivo: { ruta: tarea, texto: p },
    borrarAntes: [],
    latido: { tool: oc ? "opencode" : "dsh", cadaS: segundos(d.env.PA_DSH_LATIDO_S, 10) },
    json: "runner",
  };
}

/** opencode sin `webfetch` ni `websearch`: va en OPENCODE_CONFIG_CONTENT, que su runner conserva al sumar sus permisos. Una config ilegible no se toca. */
export function sinWebOpencode(env: Env): Env {
  let previo: Record<string, unknown> = {};
  try {
    if (env.OPENCODE_CONFIG_CONTENT) previo = JSON.parse(env.OPENCODE_CONFIG_CONTENT) as Record<string, unknown>;
  } catch {
    return env;
  }
  const permiso = previo?.permission;
  if (!previo || typeof previo !== "object" || Array.isArray(previo) || (permiso !== undefined && (!permiso || typeof permiso !== "object" || Array.isArray(permiso)))) return env;
  return { ...env, OPENCODE_CONFIG_CONTENT: JSON.stringify({ ...previo, permission: { ...(permiso as object | undefined), webfetch: "deny", websearch: "deny" } }) };
}

function existeArchivo(f: string): boolean {
  try {
    return statSync(f).isFile();
  } catch {
    return false;
  }
}

/**
 * El entorno de un worker local (ollama:*): el MISMO claude CLI contra el servidor local. Las ANTHROPIC_* van SÓLO en este proceso
 * (regla de facturación: nunca en otro, nunca en settings.json), y los modelos por defecto y el de subagentes también apuntan al
 * local: nada de lo que lance pide un claude-* a un servidor que no lo tiene. El argv es el de claude (con `--model <modelo local>`).
 */
export function entornoOllama(env: Env, url: string, modeloLocal: string): Env {
  return {
    ...env,
    ...BASE_WORKER,
    ANTHROPIC_BASE_URL: url,
    ANTHROPIC_AUTH_TOKEN: "ollama",
    ANTHROPIC_API_KEY: "",
    ANTHROPIC_DEFAULT_OPUS_MODEL: modeloLocal,
    ANTHROPIC_DEFAULT_SONNET_MODEL: modeloLocal,
    ANTHROPIC_DEFAULT_HAIKU_MODEL: modeloLocal,
    CLAUDE_CODE_SUBAGENT_MODEL: modeloLocal,
  };
}
