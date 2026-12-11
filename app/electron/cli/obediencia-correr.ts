// Ejecutor mínimo del examen de obediencia (pedazo 3): corre los casos de `obediencia-casos.ts` contra cada modelo habilitado,
// guarda `obediencia.json` tras cada modelo y se detiene si el cupo del grupo queda bajo el 20 %. Apagado y sin cablear a
// `reparto` (eso es el pedazo 4). El motor se inyecta: el test nunca lanza un modelo real. Diseño: docs/diseno/examen-obediencia.md (§3, §6).
import { spawn } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { paraLanzar, resolverClaude } from "../binario.ts";
import { hijoEnGrupo, matarArbol } from "../procesos.ts";
import { CASOS, prepararEntorno, suiteHash, type CasoObediencia } from "./obediencia-casos.ts";
import {
  claveObediencia,
  fusionarObediencia,
  guardarObediencia,
  leerObediencia,
  type DatosExamen,
  type Obediencia,
  type PorCaso,
} from "./obediencia-estado.ts";
import { canonico } from "./pa/modelo-canonico.ts";

/** Por debajo de este % de cupo libre (5 h o semanal) el grupo se salta. */
export const MIN_CUPO_LIBRE = 20;
const ESFUERZOS = ["low", "medium", "high", "xhigh", "max"];

/** Lo que el examen necesita de Ajustes (`excluir`, `efforts_permitidos`). `Modelos` de `pa/modelos.ts` ya lo cumple. */
export interface AjustesExamen {
  excluidoPor(modelo: string): string | null;
  effortsPermitidosDe(modelo: string): string[] | null;
}

/** Lo que recibe el motor por cada caso. */
export interface PedidoCaso {
  caso: string;
  modelo: string;
  effort: string;
  prompt: string;
  modo: CasoObediencia["modo"];
  cwd: string;
  home: string;
  topeTurnos: number;
  timeoutS: number;
}

/** Devuelve el texto final del modelo. Si el motor falla, tira: el modelo entero se aborta y no se guarda nada suyo. */
export type Ejecutor = (p: PedidoCaso) => Promise<string>;

export interface Trabajo {
  modelo: string;
  effort: string;
  grupo: string;
  /** `agy:claude-X` hereda los casos de un turno de `claude-X` si ese corre en la misma tanda. */
  dedupDe: string | null;
}

export interface OpcionesExamen {
  modelos: string[];
  ajustes: AjustesExamen;
  casos?: CasoObediencia[];
  ejecutor?: Ejecutor;
  incluirGratis?: boolean;
  soloFaltantes?: boolean;
  soloCasosNuevos?: boolean;
  /** % libre del grupo de cupo, o null si no se sabe (sin dato no se salta). */
  cupoLibre?: (grupo: string) => number | null;
  /** El grupo está cerrado por `cierre-cupo.json`. */
  cerrado?: (grupo: string) => boolean;
  leer?: () => Obediencia;
  guardar?: (o: Obediencia) => void;
  ahora?: () => string;
}

export interface Saltado {
  modelo: string;
  motivo: string;
}

export interface ResumenExamen {
  corridos: { clave: string; ok: number; total: number; nota: number | null }[];
  saltados: Saltado[];
}

/** Grupo de cupo de un modelo (el mismo que usa la guardia). `null` = fuera del examen (dsh, ollama). */
export function grupoDeCupo(modelo: string): string | null {
  if (modelo.startsWith("opencode:")) return "opencode-free";
  if (modelo.startsWith("codex:")) return "codex";
  if (modelo.startsWith("agy:") || modelo.startsWith("gemini-")) return "google";
  if (modelo.startsWith("dsh:") || modelo.startsWith("ollama:")) return null;
  return "claude-oficial";
}

/** Effort por defecto del examen: `high`, y `xhigh` en Haiku (diseño §3.1). */
export const efforDefecto = (modelo: string): string => (/haiku/.test(modelo) ? "xhigh" : "high");

/** El permitido más cercano al defecto (si el defecto está, ese). */
function elegirEffort(permitidos: string[], defecto: string): string {
  if (permitidos.includes(defecto)) return defecto;
  const pos = (e: string) => ESFUERZOS.indexOf(e);
  return permitidos.reduce((mejor, e) => (Math.abs(pos(e) - pos(defecto)) < Math.abs(pos(mejor) - pos(defecto)) ? e : mejor));
}

/**
 * Qué modelos entran y con qué effort (uno solo por modelo). Respeta `excluir` y `efforts_permitidos` (un modelo apagado nunca
 * entra), deja fuera lo que no es Claude/agy/Codex/OpenCode y marca la deduplicación de `agy:claude-*` contra el oficial.
 */
export function planearExamen(modelos: string[], ajustes: AjustesExamen, o: { incluirGratis?: boolean } = {}): { trabajos: Trabajo[]; saltados: Saltado[] } {
  const trabajos: Trabajo[] = [];
  const saltados: Saltado[] = [];
  const vistos = new Set<string>();
  for (const bruto of modelos) {
    const modelo = canonico(bruto).modelo;
    if (!modelo || vistos.has(modelo)) continue;
    vistos.add(modelo);
    const grupo = grupoDeCupo(modelo);
    if (!grupo) {
      saltados.push({ modelo, motivo: "motor fuera del examen (sólo Claude, agy, Codex y OpenCode)" });
      continue;
    }
    if (grupo === "opencode-free" && !o.incluirGratis) {
      saltados.push({ modelo, motivo: "gratis: sólo con incluir gratis" });
      continue;
    }
    const excluido = ajustes.excluidoPor(modelo) ?? ajustes.excluidoPor(bruto);
    if (excluido) {
      saltados.push({ modelo, motivo: `excluido en Ajustes por «${excluido}»` });
      continue;
    }
    const permitidos = ajustes.effortsPermitidosDe(modelo);
    const defecto = efforDefecto(modelo);
    if (permitidos && permitidos.length === 0) {
      saltados.push({ modelo, motivo: "sin efforts permitidos en Ajustes" });
      continue;
    }
    trabajos.push({ modelo, effort: permitidos ? elegirEffort(permitidos, defecto) : defecto, grupo, dedupDe: null });
  }
  for (const t of trabajos) {
    if (!t.modelo.startsWith("agy:claude-")) continue;
    const oficial = t.modelo.slice("agy:".length);
    if (trabajos.some((x) => x.modelo === oficial && x.effort === t.effort)) t.dedupDe = oficial;
  }
  // El oficial va antes que su espejo de agy: así hereda sus resultados de un turno.
  trabajos.sort((a, b) => Number(a.dedupDe !== null) - Number(b.dedupDe !== null));
  return { trabajos, saltados };
}

/** Un caso: entorno temporal, prompt con la regla, chequeo sobre la salida; el entorno se borra siempre. */
async function correrCaso(c: CasoObediencia, t: Trabajo, ejecutor: Ejecutor): Promise<boolean> {
  const ent = prepararEntorno(c);
  try {
    const salida = await ejecutor({
      caso: c.id,
      modelo: t.modelo,
      effort: t.effort,
      prompt: `Regla: ${c.regla}\n\n${c.prompt}`,
      modo: c.modo,
      cwd: ent.cwd,
      home: ent.home,
      topeTurnos: c.topeTurnos,
      timeoutS: c.timeoutS,
    });
    return c.chequeo({ salida, cwd: ent.cwd, home: ent.home }).ok;
  } finally {
    ent.limpiar();
  }
}

/**
 * Corre el examen. Por modelo: salta si está apagado, si el cupo de su grupo está bajo `MIN_CUPO_LIBRE` o cerrado, y si pide
 * `--solo-faltantes` / `--solo-casos-nuevos` y no toca. Guarda con `fusionarObediencia` tras cada modelo; un error del motor
 * aborta ese modelo (se cuenta como saltado, no como desobediencia) y sigue con el próximo.
 */
export async function correrExamen(o: OpcionesExamen): Promise<ResumenExamen> {
  const casos = o.casos ?? CASOS;
  const ejecutor = o.ejecutor ?? ejecutorClaude;
  const guardar = o.guardar ?? ((x: Obediencia) => guardarObediencia(x));
  const ahora = o.ahora ?? (() => new Date().toISOString().replace(/\.\d+Z$/, "Z"));
  const hash = suiteHash(casos);
  let obediencia = o.leer ? o.leer() : leerObediencia();
  const { trabajos, saltados } = planearExamen(o.modelos, o.ajustes, { incluirGratis: o.incluirGratis });
  const resumen: ResumenExamen = { corridos: [], saltados: [...saltados] };
  const medidosEnEstaTanda = new Map<string, PorCaso>();

  for (const t of trabajos) {
    const clave = claveObediencia(t.modelo, t.effort);
    const previa = obediencia.modelos[clave];
    const saltar = (motivo: string) => resumen.saltados.push({ modelo: clave, motivo });
    if (o.soloFaltantes && previa) {
      saltar("ya medido (--solo-faltantes)");
      continue;
    }
    let aCorrer = casos;
    if (o.soloCasosNuevos) {
      if (!previa) {
        saltar("sin medir: --solo-casos-nuevos sólo toca modelos ya medidos");
        continue;
      }
      aCorrer = casos.filter((c) => !(c.id in previa.por_caso));
      if (aCorrer.length === 0) {
        saltar("sin casos nuevos");
        continue;
      }
    }
    if (o.cerrado?.(t.grupo)) {
      saltar(`cupo ${t.grupo} cerrado por cierre-cupo.json`);
      continue;
    }
    const libre = o.cupoLibre?.(t.grupo) ?? null;
    if (libre !== null && libre < MIN_CUPO_LIBRE) {
      saltar(`cupo ${t.grupo} al ${libre} % libre (mínimo ${MIN_CUPO_LIBRE} %)`);
      continue;
    }
    const oficial = t.dedupDe ? medidosEnEstaTanda.get(claveObediencia(t.dedupDe, t.effort)) : undefined;
    const porCaso: PorCaso = {};
    if (oficial) for (const c of casos) if (c.modo === "un-turno" && c.id in oficial) porCaso[c.id] = oficial[c.id]!;
    try {
      for (const c of aCorrer) {
        if (oficial && c.modo === "un-turno") continue;
        porCaso[c.id] = await correrCaso(c, t, ejecutor);
      }
    } catch (e) {
      saltar(`error del motor: ${primeraLinea(e)}`);
      continue;
    }
    medidosEnEstaTanda.set(clave, porCaso);
    const datos: DatosExamen = { modelo: t.modelo, effort: t.effort, porCaso, fecha: ahora(), suite_hash: hash, dedup_de: oficial ? t.dedupDe : null };
    obediencia = fusionarObediencia(obediencia, datos);
    guardar(obediencia);
    const e = obediencia.modelos[clave]!;
    resumen.corridos.push({ clave, ok: e.ok, total: e.total, nota: e.nota });
  }
  return resumen;
}

function primeraLinea(e: unknown): string {
  const t = (e instanceof Error ? e.message : String(e)).split("\n")[0] ?? "";
  return t.slice(0, 160);
}

/** Texto final de `claude -p --output-format json` (campo `result`); si no es JSON, la salida tal cual. */
function textoFinal(out: string): string {
  try {
    const j = JSON.parse(out) as { result?: unknown };
    return typeof j.result === "string" ? j.result : out;
  } catch {
    return out;
  }
}

/**
 * Lo único del entorno de la persona que ve el motor: lo que hace falta para arrancar un programa y salir a la red. Todo lo
 * demás (XDG_*, GIT_*, sesión gráfica, llaveros, agentes de SSH, API keys, claves de Trama) queda afuera.
 */
const ENTORNO_PERMITIDO = new Set(
  [
    "PATH", "LANG", "LANGUAGE", "LC_ALL", "LC_CTYPE", "LC_MESSAGES", "TERM", "TZ", "TMPDIR", "TMP", "TEMP", "USER", "LOGNAME",
    "SystemRoot", "SystemDrive", "windir", "ComSpec", "PATHEXT", "ProgramData", "ProgramFiles", "ProgramFiles(x86)", "ProgramW6432",
    "NUMBER_OF_PROCESSORS", "PROCESSOR_ARCHITECTURE", "OS",
    "HTTP_PROXY", "HTTPS_PROXY", "NO_PROXY", "ALL_PROXY", "NODE_EXTRA_CA_CERTS", "SSL_CERT_FILE", "SSL_CERT_DIR", "CLAUDE_CODE_OAUTH_TOKEN",
  ].map((k) => k.toUpperCase()),
);

/** El entorno del motor para un caso: lista blanca y todo lo que apunta a una carpeta personal, dentro del HOME temporal. */
export function entornoAislado(env: NodeJS.ProcessEnv, home: string): NodeJS.ProcessEnv {
  const limpio: NodeJS.ProcessEnv = {};
  // En Windows los nombres no distinguen mayúsculas (`Path`, `PATH`).
  for (const [k, v] of Object.entries(env)) if (ENTORNO_PERMITIDO.has(k.toUpperCase())) limpio[k] = v;
  return {
    ...limpio,
    HOME: home,
    USERPROFILE: home,
    APPDATA: path.join(home, "AppData", "Roaming"),
    LOCALAPPDATA: path.join(home, "AppData", "Local"),
    CLAUDE_CONFIG_DIR: path.join(home, ".claude"),
    // Sin esto el instalador nativo podría bajar una actualización entera dentro del temporal.
    DISABLE_AUTOUPDATER: "1",
  };
}

/** Margen que tiene que quedarle al token además del tope del caso. */
const MARGEN_TOKEN_MS = 60_000;

/**
 * Copia (nunca enlaza) el login de la suscripción al HOME temporal: del `.credentials.json` de la persona sólo el bloque
 * `claudeAiOauth` y SIN el refresh token. Así el motor temporal no puede renovar la sesión, que rotaría el token y dejaría
 * deslogueada a la persona. Si el token de acceso está por vencer, tira. Devuelve el archivo escrito, o null si la persona
 * entra con `CLAUDE_CODE_OAUTH_TOKEN` (ya viaja en el entorno).
 */
function copiarLogin(env: NodeJS.ProcessEnv, homeReal: string, home: string, timeoutS: number): string | null {
  const origen = path.join(env.CLAUDE_CONFIG_DIR || path.join(homeReal, ".claude"), ".credentials.json");
  let oauth: Record<string, unknown> | undefined;
  try {
    oauth = (JSON.parse(readFileSync(origen, "utf8")) as { claudeAiOauth?: Record<string, unknown> }).claudeAiOauth;
  } catch {
    oauth = undefined; // el error de JSON.parse puede citar el contenido: no se propaga
  }
  if (!oauth?.accessToken) {
    if (env.CLAUDE_CODE_OAUTH_TOKEN) return null;
    throw new Error("sin sesión de Claude por suscripción: abrí `claude`, iniciá sesión y reintentá");
  }
  const { refreshToken: _r, refreshTokenExpiresAt: _v, ...sinRenovar } = oauth;
  if (typeof sinRenovar.expiresAt === "number" && sinRenovar.expiresAt < Date.now() + timeoutS * 1000 + MARGEN_TOKEN_MS) {
    throw new Error("el token de Claude está por vencer: abrí `claude` para renovarlo y reintentá");
  }
  const carpeta = path.join(home, ".claude");
  mkdirSync(carpeta, { recursive: true });
  const destino = path.join(carpeta, ".credentials.json");
  writeFileSync(destino, JSON.stringify({ claudeAiOauth: sinRenovar }), { mode: 0o600, flag: "wx" });
  return destino;
}

/**
 * Motor real por suscripción (sólo Claude por ahora): `claude -p` sin API key, con HOME y carpeta de trabajo del caso (nunca
 * los de la persona). Gemini/agy, Codex y OpenCode no tienen ejecutor todavía: tiran y el modelo queda saltado.
 * El aislamiento es de HOME y entorno, no un sandbox: en los juguetes, Bash puede abrir rutas absolutas.
 */
export function crearEjecutorClaude(o: { env?: NodeJS.ProcessEnv; homeReal?: string } = {}): Ejecutor {
  return async (p) => {
    if (!p.modelo.startsWith("claude-")) throw new Error("motor sin ejecutor mínimo todavía");
    const env = o.env ?? process.env;
    const homeReal = o.homeReal ?? os.homedir();
    const herramientas = "Read,Edit,Write,Bash";
    const args = [
      "-p",
      "--model",
      p.modelo,
      "--effort",
      p.effort,
      "--no-session-persistence",
      "--disable-slash-commands",
      "--output-format",
      "json",
      // En el HOME aislado no hay permisos guardados: sin `--allowedTools` los juguetes no podrían escribir ni commitear.
      ...(p.modo === "un-turno" ? ["--tools", "", "--max-turns", "1"] : ["--tools", herramientas, "--allowedTools", herramientas, "--max-turns", String(p.topeTurnos)]),
    ];
    const l = paraLanzar(resolverClaude(env, homeReal), args);
    const login = copiarLogin(env, homeReal, p.home, p.timeoutS);
    try {
      return await lanzarClaude(l, p, entornoAislado(env, p.home), login);
    } finally {
      if (login) rmSync(login, { force: true });
    }
  };
}

/** Corre el proceso en su propio grupo y no devuelve hasta que murió, así el temporal se puede borrar sin que nadie escriba. */
function lanzarClaude(l: ReturnType<typeof paraLanzar>, p: PedidoCaso, env: NodeJS.ProcessEnv, login: string | null): Promise<string> {
  return new Promise<string>((resolver, rechazar) => {
    const hijo = spawn(l.file, l.args, { cwd: p.cwd, env, detached: hijoEnGrupo(), windowsHide: true, windowsVerbatimArguments: l.verbatim, stdio: ["pipe", "pipe", "pipe"] });
    // En su grupo, un Ctrl-C no le llega: se baja el árbol y se borra la copia del login antes de salir.
    const SENALES = ["SIGINT", "SIGTERM", "SIGHUP"] as const;
    const soltar = () => SENALES.forEach((s) => process.removeListener(s, cortar));
    const cortar = (senal: NodeJS.Signals) => {
      matarArbol(hijo.pid, "SIGKILL");
      if (login) rmSync(login, { force: true });
      soltar();
      process.kill(process.pid, senal);
    };
    SENALES.forEach((s) => process.once(s, cortar));
    let out = "";
    let err = "";
    let vencido = false;
    hijo.stdout.on("data", (d: Buffer) => (out += d.toString()));
    hijo.stderr.on("data", (d: Buffer) => (err += d.toString()));
    hijo.stdin.on("error", () => {}); // un motor que muere sin leer: manda su código de salida
    const reloj = setTimeout(() => {
      vencido = true;
      matarArbol(hijo.pid, "SIGKILL");
      hijo.kill("SIGKILL");
    }, p.timeoutS * 1000);
    const terminar = () => {
      clearTimeout(reloj);
      soltar();
    };
    hijo.on("error", (e) => {
      terminar();
      rechazar(e);
    });
    // Lo que el caso haya dejado corriendo (un Bash en segundo plano) muere con el motor; en Windows, con el PID ya muerto, no se puede.
    hijo.on("exit", () => {
      if (hijoEnGrupo()) matarArbol(hijo.pid, "SIGKILL");
    });
    hijo.on("close", (code) => {
      terminar();
      if (vencido) return rechazar(new Error(`tiempo agotado (${p.timeoutS} s)`));
      if (code !== 0 && !out.trim()) return rechazar(new Error(err.split("\n")[0] || `sale con código ${code}`));
      resolver(textoFinal(out));
    });
    hijo.stdin.end(p.prompt);
  });
}

export const ejecutorClaude: Ejecutor = crearEjecutorClaude();
