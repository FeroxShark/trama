// Ejecutor mínimo del examen de obediencia (pedazo 3): corre los casos de `obediencia-casos.ts` contra cada modelo habilitado,
// guarda `obediencia.json` tras cada modelo y se detiene si el cupo del grupo queda bajo el 20 %. Apagado y sin cablear a
// `reparto` (eso es el pedazo 4). El motor se inyecta: el test nunca lanza un modelo real. Diseño: docs/diseno/examen-obediencia.md (§3, §6).
import { spawn } from "node:child_process";
import os from "node:os";
import { paraLanzar, resolverClaude } from "../binario.ts";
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
 * Motor real por suscripción (sólo Claude por ahora): `claude -p` sin API key. Gemini/agy, Codex y OpenCode no tienen ejecutor
 * todavía: tiran y el modelo queda saltado. Sin usar en `reparto` hasta el pedazo 4.
 */
export const ejecutorClaude: Ejecutor = (p) =>
  new Promise<string>((resolver, rechazar) => {
    if (!p.modelo.startsWith("claude-")) return rechazar(new Error("motor sin ejecutor mínimo todavía"));
    const home = os.homedir();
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
      ...(p.modo === "un-turno" ? ["--tools", "", "--max-turns", "1"] : ["--tools", "Read,Edit,Write,Bash", "--max-turns", String(p.topeTurnos)]),
    ];
    const l = paraLanzar(resolverClaude(process.env, home), args);
    const env = { ...process.env };
    for (const k of ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "OPENAI_API_KEY", "CODEX_API_KEY"]) delete env[k];
    const hijo = spawn(l.file, l.args, { cwd: p.cwd, env, windowsHide: true, windowsVerbatimArguments: l.verbatim, stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    let err = "";
    hijo.stdout.on("data", (d: Buffer) => (out += d.toString()));
    hijo.stderr.on("data", (d: Buffer) => (err += d.toString()));
    const reloj = setTimeout(() => {
      hijo.kill();
      rechazar(new Error(`tiempo agotado (${p.timeoutS} s)`));
    }, p.timeoutS * 1000);
    hijo.on("error", (e) => {
      clearTimeout(reloj);
      rechazar(e);
    });
    hijo.on("close", (code) => {
      clearTimeout(reloj);
      if (code !== 0 && !out.trim()) return rechazar(new Error(err.split("\n")[0] || `sale con código ${code}`));
      resolver(textoFinal(out));
    });
    hijo.stdin.end(p.prompt);
  });
