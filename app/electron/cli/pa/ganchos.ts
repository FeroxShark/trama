// Lo que `al_salir` de motor/bin/pa hace después de la corrida y que `lanzarClaude` recibe como `Ganchos` (etapa 11): la fila de
// medicion.tsv (`medir`), el estado de la tarea madre (`anotar_estado`) y lo que la corrida dejó abierto para el dueño en el tablero
// (`anotar_tablero`: preguntas, DECISION, PROBAR y SIGUE). Cada uno es un `|| true` en el bash: nunca tira.
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { estadoHilos } from "../../rutas.ts";
import { git } from "../base/git.ts";
import { tomar } from "../base/lock.ts";
import { vivo } from "../base/proc.ts";
import type { Pa } from "./entorno.ts";
import type { Ganchos, Lanzamiento } from "./lanzar.ts";
import type { Llamada } from "./politica.ts";
import { isoSegundos, tableroMudo } from "./ramas.ts";
import { prepararFoto } from "../tablero-fotos.ts";
import { bloqueDe, decisionEmpiezaConNada, MOTIVOS_PREGUNTA, motivoPreguntaDe, type Bloque, type MotivoPregunta, type Pregunta } from "./decision-bloque.ts";
import { textoCorte } from "./dato-medicion.ts";
import { frenoEsNada } from "./decision-nada.ts";
import { contarCompactaciones, decisionDe, decisionEsNada, faltaDe, frenoDe, leerSalida, sigueDe, textoResultado, transcriptDe } from "./resultado-lanzar.ts";

export { bloqueDe, decisionEmpiezaConNada, MOTIVOS_PREGUNTA, motivoPreguntaDe, type Bloque, type MotivoPregunta, type Pregunta };

export const MEDICION_HEADER_VIEJO = "fecha\tid\tproyecto\tmodelo\teffort\tleer\tseguir\tis_error\tnum_turns\tduration_s\ttokens\tcosto_usd\tbien";
// Las últimas son `pisado`, `indivisible` y `corte` (límite de uso: ver `textoCorte`, dato-medicion.ts) (el motivo de `--indivisible`; sólo TS). `pisado`: 1 = otra corrida que ya corría en paralelo cuando esta se integró le reescribió
// las líneas (no es retrabajo de esta). Va al final para que un archivo viejo (sin la columna) siga leyéndose.
export const MEDICION_HEADER = `${MEDICION_HEADER_VIEJO}\tplan\tcompactaciones\tautocompact\torigen\tcache_read\tcache_creation\tephemeral_1h\tephemeral_5m\ttipo\tintegrada\tretrabajo\tcuenta\tfase\ttarea\trubrica\trub_fila\trub_modelo\trub_effort\tfreno\tespera_s\tpisado\tindivisible\tcorte`;
export const ESTADO_HEADER = "subtarea\tintento\tid\tmodelo\teffort\texit\tgate\tusd";

type Obj = Record<string, unknown>;
const esObj = (x: unknown): x is Obj => !!x && typeof x === "object" && !Array.isArray(x);
const num = (x: unknown): number | null => (typeof x === "number" ? x : null);

/** `suma(f)` de jq: "" si ninguno trae el dato, si no la suma (los que no lo traen cuentan 0). */
function suma(js: Obj[], f: (j: Obj) => number | null): string {
  const v = js.map(f);
  if (v.every((x) => x === null)) return "";
  return String(v.reduce<number>((a, x) => a + (x ?? 0), 0));
}
/** Suma de un campo sobre los valores de `.modelUsage` (null si la corrida no trae modelUsage). */
const usoModelos = (j: Obj, g: (m: Obj) => number): number | null => {
  const mu = j.modelUsage;
  if (!esObj(mu)) return null;
  return Object.values(mu).reduce<number>((a, m) => a + (esObj(m) ? g(m) : 0), 0);
};
const n0 = (x: unknown) => num(x) ?? 0;
const cc = (j: Obj, k: string): number | null => {
  const u = j.usage;
  const c = esObj(u) ? u.cache_creation : undefined;
  return esObj(c) ? num(c[k]) : null;
};

function leerJson(f: string): Obj | null {
  try {
    if (!statSync(f).size) return null;
    const j = JSON.parse(readFileSync(f, "utf8")) as unknown;
    return esObj(j) ? j : null;
  } catch {
    return null;
  }
}

/** `medicion_header_al_dia`: un header que es prefijo del de hoy se actualiza solo (sobre el mismo archivo). */
function headerAlDia(f: string): void {
  let t: string;
  try {
    t = readFileSync(f, "utf8");
  } catch {
    return;
  }
  if (!t) return;
  const h1 = t.split("\n")[0]!;
  if (h1 === MEDICION_HEADER || !MEDICION_HEADER.startsWith(`${h1}\t`)) return;
  writeFileSync(f, `${MEDICION_HEADER}\n${t.slice(t.indexOf("\n") + 1)}`);
}

/** Lo que el bash saca de variables globales y la rúbrica. */
export interface DatosFila {
  rub?: { fila: string; modelo: string; effort: string };
}

/** `medir`: la fila de medicion.tsv. Devuelve el costo (lo toma `anotar_estado`). */
export async function medir(pa: Pa, l: Lanzamiento, d: DatosFila = {}): Promise<string> {
  const c = l.c;
  const js = [l.jsonPrevio, l.out].map(leerJson).filter((j): j is Obj => j !== null);
  let nums = "\t\t\t\t";
  let cache = "\t\t\t";
  if (js.length) {
    const ultimo = js[js.length - 1]!;
    // un corte por cupo del plan (Codex) no es un fallo del modelo: la columna is_error queda vacía (sin dato)
    const ie = l.cupoCorte ? undefined : ultimo.is_error;
    const dur = js.every((j) => j.duration_ms === undefined || j.duration_ms === null) ? "" : String(Math.floor(js.reduce((a, j) => a + n0(j.duration_ms), 0) / 1000));
    nums = [
      ie === undefined || ie === null ? "" : String(ie),
      suma(js, (j) => num(j.num_turns)),
      dur,
      suma(js, (j) => usoModelos(j, (m) => n0(m.inputTokens) + n0(m.cacheReadInputTokens) + n0(m.outputTokens))),
      suma(js, (j) => num(j.total_cost_usd)),
    ].join("\t");
    cache = [
      suma(js, (j) => usoModelos(j, (m) => n0(m.cacheReadInputTokens))),
      suma(js, (j) => usoModelos(j, (m) => n0(m.cacheCreationInputTokens))),
      suma(js, (j) => cc(j, "ephemeral_1h_input_tokens")),
      suma(js, (j) => cc(j, "ephemeral_5m_input_tokens")),
    ].join("\t");
  }
  const usd = nums.slice(nums.lastIndexOf("\t") + 1);
  // El FRENÓ del último resultado (`freno_de_corrida` del bash): vacío si dice "nada" o no hay.
  const fr = js.length ? frenoDe(textoResultado(js[js.length - 1]!)) : "";
  const freno = frenoEsNada(fr) ? "" : fr;
  const comp = js.length ? contarCompactaciones(transcriptDe(js[js.length - 1]!, path.join(pa.env.PA_PROJ || path.join(pa.home, ".claude", "projects")))) : "";
  const linea = [
    isoSegundos(),
    c.ts,
    c.slug,
    c.modelo,
    c.esfuerzo || c.efVacio || "settings",
    c.leer ? "1" : "0",
    c.resume ? "1" : "0",
  ].join("\t") +
    `\t${nums}\t\t${pa.plan}\t${comp}\t${c.autocompact || "nativo"}\t${c.lanzo || "jefe"}\t${cache}\t${c.tipo ?? ""}\t\t\t${c.cuenta}\t${c.fase ?? ""}\t${c.tareaId ?? ""}\t${c.rubrica ?? ""}\t${d.rub?.fila ?? ""}\t${d.rub?.modelo ?? ""}\t${d.rub?.effort ?? ""}\t${freno}\t${c.espera ?? 0}\t\t${(c.indivisible ?? "").replace(/[\t\r\n]+/g, " ")}\t${textoCorte(l.cupoCorte === true || l.finPorCupo === true, l.cortes ?? [])}`;
  const f = path.join(pa.state, "medicion.tsv");
  mkdirSync(pa.state, { recursive: true });
  const lock = await tomar(f, { plat: pa.plat, env: pa.env, esperarMs: 30_000 });
  try {
    if (!existsSync(f) || !statSync(f).size) writeFileSync(f, `${MEDICION_HEADER}\n`);
    else headerAlDia(f);
    appendFileSync(f, `${linea}\n`);
  } finally {
    await lock?.liberar();
  }
  return usd;
}

/** `anotar_estado`: una fila en `<proyecto>/tareas/<tarea>/estado.tsv` (sólo con --tarea). */
export async function anotarEstado(pa: Pa, l: Lanzamiento, rc: number, usd: string): Promise<void> {
  const c = l.c;
  const dir = path.join(l.dir, "tareas", c.tareaId ?? "");
  const est = path.join(dir, "estado.tsv");
  mkdirSync(dir, { recursive: true });
  const sub = c.subtarea || "-";
  const lock = await tomar(est, { plat: pa.plat, env: pa.env, esperarMs: 30_000 });
  try {
    let previas = 0;
    let vacio = true;
    try {
      const t = readFileSync(est, "utf8");
      vacio = t.length === 0;
      previas = t.split("\n").slice(1).filter((x) => x && x.split("\t")[0] === sub).length;
    } catch {
      /* no existe */
    }
    if (vacio) appendFileSync(est, `${ESTADO_HEADER}\n`);
    appendFileSync(est, `${sub}\t${previas + 1}\t${c.ts}\t${c.modelo || "-"}\t${c.esfuerzo || c.efVacio || "settings"}\t${rc}\t-\t${usd || "-"}\n`);
  } finally {
    await lock?.liberar();
  }
}

// ---------------------------------------------------------------- tablero

/** `prueba_es_comando`: ¿la PROBAR es algo que el worker podría haber corrido él? */
export function pruebaEsComando(texto: string): boolean {
  let t = texto.replace(/^[ \t\n\v\f\r]+/, "");
  t = t.replace(/^\$ /, "").replace(/^`/, "");
  const w = (t.split(/[ \t\n\v\f\r`]/)[0] ?? "").toLowerCase();
  const exactos = "cargo rustc npm npx pnpm yarn bun deno node python python3 pytest uv pip bash sh zsh make just go git curl wget grep rg jq sqlite3 psql systemctl journalctl docker podman".split(" ");
  return exactos.includes(w) || w.startsWith("tests/") || w.startsWith("./") || w.startsWith("bin/") || w.startsWith("scripts/") || w.startsWith("~/") || w.startsWith("/");
}

const corte = (t: string, n: number) => Array.from(t).slice(0, n).join("");

/** El `jefe_id` es el id de una sesión (la que hizo `pa --async` o `lanzar_worker`): hay un líder que recibe el aviso del worker. */
const SESION = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * ¿Sigue existiendo la sesión del líder que lanzó la corrida? Mira `lideres.json` (Trama, Linux y Windows),
 * `PA_JEFE_MAQUINA` (líder remoto: el aviso viaja por la bandeja) y `~/.claude/sessions/<pid>.json` con pid vivo.
 * Si no existe más, una DECISION en prosa cae al tablero para no perderse.
 */
export function sesionLiderExiste(pa: Pa, jefeId: string): boolean {
  const sid = jefeId.trim();
  if (!SESION.test(sid)) return false;
  if (pa.env.PA_JEFE_MAQUINA?.trim()) return true;
  const lideres = path.join(estadoHilos(pa.env, pa.home, pa.plat), "lideres.json");
  try {
    const j = JSON.parse(readFileSync(lideres, "utf8")) as { lideres?: unknown };
    if (Array.isArray(j?.lideres) && j.lideres.some((l) => l && typeof l === "object" && (l as { sid?: unknown }).sid === sid)) return true;
  } catch {
    /* sin lideres.json o ilegible */
  }
  const sesDir = path.join(pa.env.CLAUDE_CONFIG_DIR || path.join(pa.home, ".claude"), "sessions");
  try {
    for (const f of readdirSync(sesDir)) {
      const m = /^(\d+)\.json$/.exec(f);
      if (!m) continue;
      try {
        const j = JSON.parse(readFileSync(path.join(sesDir, f), "utf8")) as { sessionId?: unknown };
        if (j?.sessionId === sid && vivo(Number(m[1]))) return true;
      } catch {
        /* sesión ilegible */
      }
    }
  } catch {
    /* sin carpeta de sesiones */
  }
  return false;
}

/**
 * Sólo-TS: ¿lo que dejó abierto la corrida lo resuelve su líder y no el dueño? Sí cuando frenó por falta de información (FALTA de
 * verdad) y la lanzó una sesión: el líder recibe el aviso «frenó: le falta información», contesta con `pa --seguir --id` (mismo
 * worker), lo relanza con lo que haga falta (`--mcp` si le faltó una herramienta) o lo cierra. Al dueño sólo le llega si el líder lo
 * anota él, siendo una decisión suya de verdad. Sin sesión (un `pa` a mano), como siempre: al tablero.
 */
export function faltaParaLider(res: string, jefeId: string): boolean {
  const f = faltaDe(res);
  return SESION.test(jefeId.trim()) && f.replace(/\*/g, "").trim() !== "" && !decisionEsNada(f);
}

/**
 * Los argumentos de las fotos de una pregunta (`IMAGEN:`). Una ruta relativa es del árbol donde trabajó el worker. La que no sirve se
 * saltea y el motivo queda en el log de la corrida: la pregunta sale igual, sin esa foto.
 */
export function argsFotos(q: Pregunta, base: string, home: string, log: (s: string) => void): string[] {
  const a: string[] = [];
  const sumar = (ruta: string, flag: string) => {
    const r = /^(?:[\\/]|~\/|[A-Za-z]:[\\/])/.test(ruta) ? ruta : `${base}${path.sep}${ruta}`;
    try {
      prepararFoto(r, home);
      a.push(flag + r);
    } catch (e) {
      log(`pa: la pregunta «${corte(q.p, 60)}» va sin una foto: ${(e as Error).message}\n`);
    }
  };
  if (q.f) sumar(q.f, "--imagen=");
  for (const [k, ruta] of Object.entries(q.fo ?? {})) sumar(ruta, `--opcion-imagen=${"abcd"[Number(k)]}=`);
  return a;
}

/**
 * `anotar_tablero`: lo que la corrida dejó abierto entra solo al tablero.
 * - Si frenó por falta de información y tiene líder, no (`faltaParaLider`).
 * - Una DECISION que empieza con «nada» (+ puntuación o fin) nunca crea item.
 * - Con líder vivo (`jefe_id` es una sesión que sigue existiendo): sólo entran bloques PREGUNTA válidos con MOTIVO válido
 *   (`publicar | borrar | plata | alcance | se-ve`); la prosa o una PREGUNTA sin MOTIVO válido van al líder en su aviso.
 *   Si la sesión del líder ya no existe (o no hubo líder), cae al tablero como antes para no perder ninguna.
 */
export async function anotarTablero(pa: Pa, l: Lanzamiento, opts: { sesionExiste?: (sid: string) => boolean } = {}): Promise<void> {
  const c = l.c;
  const res = textoResultado(leerSalida(l.out));
  if (faltaParaLider(res, c.jefeId)) return;
  const d = decisionDe(res);
  const nadaDec = d !== "" && (decisionEsNada(d) || decisionEmpiezaConNada(d));
  const decision = nadaDec ? "" : decisionDe(res, true);
  const s = sigueDe(res);
  const sigue = s && !decisionEsNada(s) ? s : "";
  const bloque = bloqueDe(res);
  const clave = `pa:${c.origen || c.ts}`;
  const t = (topeS: number, args: string[]) => tableroMudo(pa, topeS, args).catch(() => false);
  const sid = c.jefeId.trim();
  const liderVivo = SESION.test(sid) && (opts.sesionExiste ? opts.sesionExiste(sid) : sesionLiderExiste(pa, sid));
  let preguntasOk = false;
  if (!nadaDec && bloque.preguntas) {
    const elegibles = liderVivo ? bloque.preguntas.filter((q) => q.m !== undefined) : bloque.preguntas;
    let ok = 0;
    let n = 0;
    for (const q of elegibles) {
      n++;
      const a = [`--simple=${q.p}`];
      if (decision) a.push(`--detalle=${decision}`);
      if (q.c) a.push(`--contexto=${q.c}`);
      for (const o of q.o) a.push(`--opcion=${o}`);
      if (q.d) a.push(`--defecto=${q.d}`);
      const anotar = (topeS: number, fotos: string[]) => t(topeS, ["agregar", corte(q.p, 90), "--columna", "espera-dueno", "--proyecto", c.slug, "--origen", "pa", "--clave", `${clave}:${n}`, "--tipo", "pregunta", ...a, ...fotos]);
      const fotos = argsFotos(q, c.rutaTrabajo, pa.home, pa.io.err);
      if (fotos.length && (await anotar(20, fotos))) ok++;
      else {
        if (fotos.length) pa.io.err(`pa: el tablero no tomó las fotos de «${corte(q.p, 60)}»; la anoto sin ellas\n`);
        if (await anotar(5, [])) ok++;
      }
    }
    if (ok) {
      await t(5, ["cerrar", "--clave", clave]);
      preguntasOk = true;
    }
  }
  if (!liderVivo && !preguntasOk && decision) {
    const titulo = decision.split("\n")[0]!;
    await t(5, ["agregar", corte(titulo, 90), "--columna", "espera-dueno", "--proyecto", c.slug, "--detalle", decision, "--origen", "pa", "--clave", clave]);
  }
  for (const p of bloque.pruebas) {
    if (!p || pruebaEsComando(p)) continue;
    // Un renglón en «Probar <proyecto> (<plataforma>)», no un item por corrida (`tablero probar`; el bash congelado sigue con `agregar`).
    await t(5, ["probar", c.slug, p, "--plataforma", pa.plat === "win32" ? "windows" : "linux", "--origen", "pa", "--clave", `${clave}:p1`]);
    break;
  }
  if (sigue && !c.leer && !c.usaWorktree) {
    const r = await git(["-C", c.ruta, "rev-parse", "-q", "--verify", "HEAD"], { env: pa.env });
    const cabeza = r.codigo === 0 ? r.salida.replace(/\n+$/, "") : "";
    await t(5, ["sigue", c.slug, sigue, ...(cabeza ? ["--head", cabeza] : [])]);
  }
}

/** Los ganchos de `lanzarClaude` con medicion.tsv, estado de la tarea y tablero. */
export function ganchosDe(pa: Pa, l: Llamada, extra: Ganchos = {}): Ganchos {
  let usd = "";
  const rub = l.rub ? { fila: l.rub.fila, modelo: l.rub.modelo, effort: l.rub.effort } : undefined;
  return {
    ...extra,
    medir: async (_out, lz) => {
      usd = await medir(pa, lz, { rub });
    },
    anotarEstado: (rc, lz) => anotarEstado(pa, lz, rc, usd),
    anotarTablero: (lz) => anotarTablero(pa, lz),
  };
}
