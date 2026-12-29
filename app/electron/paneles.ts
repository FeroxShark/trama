// Lo que piden los tres paneles del pie de la barra: Ajustes (sólo lectura),
// Ramas (integrar, descartar, deshacer) y Estadísticas (`medicion.tsv`). Node
// puro, como pa.ts, para probarlo desde la terminal con el `pa` falso:
//   HILOS_PA=scripts/pa-falso.sh node -e 'import("./dist-electron/paneles.js").then(m => m.accionRama(…))'
import { baseDeRama, sinBase } from "./cli/pa/base-rama.ts";
import { tituloTarea } from "./titulo-tarea.ts";
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { decisionDeConversacion, resultadoDeConversacion, type DatosPasar, type RamaBrief } from "./asistente.js";
import { leerUmbral } from "./contexto.js";
import { errorT, textoT } from "./errores.ts";
import { cobraPorApi } from "./modelos-celular.ts";
import { dichoPorStderr } from "./pa-error.ts";
import { lanzarCmd } from "./binario.js";
import { argvIntegrarPa, ENV, ID, nombrePa, PA, PA_CMD, PA_STATE, PROYECTO, proyectoPa } from "./pa.js";
import { sinVentanasAbiertas } from "./cli/pa/ventana.js";
import { registro } from "./registro.js";
import { leerRouting, type Routing } from "./routing.js";
import { mientrasIntegra, estadoSalud, type Chequeo, type FilaIntegrada } from "./salud.js";
import { sesionesVivas } from "./sesiones.js";
import { RESUELTO } from "./seguro.js";
import { silencio } from "./log.js";

/** Integrar corre los tests del proyecto: tope largo, pero tope (un `pa` colgado no puede dejar la cola de integración trabada). */
const TOPE_EJECUTAR_MS = 20 * 60_000;

/**
 * Corre `pa` (execFile, sin shell) y cuenta cómo terminó en vez de rechazar: el
 * código de salida importa (93 son tests rojos) y un `Error` no lo cruzaría por IPC.
 */
export function ejecutar(args: string[], env: NodeJS.ProcessEnv = ENV, tope = TOPE_EJECUTAR_MS): Promise<{ rc: number; out: string; dijo: string }> {
  return new Promise((ok) => {
    lanzarCmd(PA_CMD, args, { env, maxBuffer: 8 * 1024 * 1024, timeout: tope, killSignal: "SIGKILL" }, (err, stdout, stderr) => {
      const dijo = dichoPorStderr(stderr, PA);
      if (!err) return ok({ rc: 0, out: stdout, dijo });
      if (err.killed) return ok({ rc: -1, out: stdout, dijo: `${path.basename(PA)} ${args[0]}: sin respuesta en ${Math.round(tope / 1000)} s` });
      ok({
        rc: typeof err.code === "number" ? err.code : -1,
        out: stdout,
        dijo: dijo || `${path.basename(PA)} ${args[0]}: ${err.message}`,
      });
    });
  });
}

// --- Ajustes ---------------------------------------------------------------------

export type Ajustes = {
  version: 1;
  /** `pa --plan`: "pro" o "max". `null` si `pa` no lo dijo (el porqué va en `plan_error`). */
  plan: string | null;
  plan_error: string | null;
  /** `autoCompactWindow` de `~/.claude/settings.json`; `null` si no está. */
  red_seguridad: number | null;
  /** Las filas de worker de la tabla de routing de `~/CLAUDE.md` (electron/routing.ts). */
  routing: Routing;
};

export async function leerAjustes(): Promise<Ajustes> {
  const [p, red, routing] = await Promise.all([ejecutar(["--plan"], ENV, 60_000), leerUmbral(), leerRouting()]);
  const plan = p.rc === 0 ? (/^plan:\s*(\w+)/m.exec(p.out)?.[1] ?? null) : null;
  return {
    version: 1,
    plan,
    plan_error: plan ? null : p.dijo || textoT("main.planNoDijo"),
    red_seguridad: red,
    routing,
  };
}

// --- Estadísticas ----------------------------------------------------------------

/**
 * Cuánto para atrás se manda al frontend: el panel muestra 7 o 30 días, el
 * consumo diario de 60 y compara contra la semana y los 7 días anteriores.
 */
const DIAS = 60;
/** El historial de la cuota llega más lejos: las semanas anteriores son lo que importa. */
const DIAS_CUOTA = 120;

/** Una corrida de `medicion.tsv`. `costo_usd` no cruza: El usuario paga suscripción. */
export type Corrida = {
  /** Cuándo terminó (epoch, segundos). */
  ts: number;
  proyecto: string;
  modelo: string;
  duracion_s: number;
  /** input + cache_read + output (así lo anota `pa`). */
  tokens: number;
  /** La columna `bien`, que es texto libre: se clasifica por cómo empieza. */
  bien: "si" | "parcial" | "no" | null;
  /** `null` en las corridas de antes de que existiera la columna. */
  compactaciones: number | null;
  cache_read: number | null;
  /** Segundos que esperó un puesto o lugar del tope antes de arrancar (0: no esperó); `null` en las corridas de antes. */
  espera_s: number | null;
};

/** Un `-m claude-*` que pa pasó a agy porque allá había más cupo libre (una línea de `reparto/sustituciones.jsonl`). */
export type Sustitucion = { ts: number; de: string; a: string };

/**
 * Una línea de `statusline/historial.jsonl` (la escribe el espejo del statusline
 * cada vez que cambia algo): % real de la cuota de 5 h y de la semanal, y cuándo
 * se renueva cada una (epoch, segundos).
 */
export type Muestra = { ts: number; h5: number; h5_reset: number; sem: number; sem_reset: number };

export type Medicion =
  | {
      version: 1;
      corridas: Corrida[];
      /** La primera fila de todo el archivo (antes de cortar a 60 días); `null` si no hay ninguna. */
      desde: number | null;
      /** `null` si todavía no existe `historial.jsonl`. */
      cuota: Muestra[] | null;
      /** Las sustituciones de los últimos 60 días; falta si no hubo ninguna. */
      sustituciones?: Sustitucion[];
    }
  | { version: 1; error: string }
  // Sin `medicion.tsv` todavía: ningún worker corrió. No es un error: Estadísticas lo muestra como estado vacío.
  | { version: 1; vacia: true };

const numero = (s: string | undefined) => (s === undefined || s.trim() === "" || isNaN(Number(s)) ? null : Number(s));

function clasificar(bien: string | undefined): Corrida["bien"] {
  const b = (bien ?? "").trim().toLowerCase();
  if (/^s[ií]\b/.test(b)) return "si";
  if (b.startsWith("parcial")) return "parcial";
  if (/^no\b/.test(b)) return "no";
  return null;
}

const esNumero = (x: unknown): x is number => typeof x === "number" && isFinite(x);

/** `historial.jsonl` de los últimos 120 días; las líneas rotas se saltean. */
export async function leerCuota(ahora = Date.now() / 1000): Promise<Muestra[] | null> {
  let texto: string;
  try {
    texto = await readFile(path.join(PA_STATE, "statusline", "historial.jsonl"), "utf8");
  } catch {
    return null;
  }
  const muestras: Muestra[] = [];
  for (const l of texto.split("\n")) {
    if (!l.trim()) continue;
    let m: Record<string, unknown>;
    try {
      m = JSON.parse(l);
    } catch {
      continue;
    }
    const { ts, h5, h5_reset, sem, sem_reset } = m ?? {};
    if (![ts, h5, h5_reset, sem, sem_reset].every(esNumero)) continue;
    if ((ts as number) < ahora - DIAS_CUOTA * 86400) continue;
    muestras.push({ ts, h5, h5_reset, sem, sem_reset } as Muestra);
  }
  return muestras.sort((a, b) => a.ts - b.ts);
}

/** `reparto/sustituciones.jsonl` de los últimos 60 días (reparto las anota con `--sustituir --registrar`); las líneas rotas se saltean. */
export async function leerSustituciones(ahora = Date.now() / 1000): Promise<Sustitucion[]> {
  let texto: string;
  try {
    texto = await readFile(path.join(process.env.REPARTO_STATE || path.join(PA_STATE, "reparto"), "sustituciones.jsonl"), "utf8");
  } catch {
    return [];
  }
  const filas: Sustitucion[] = [];
  for (const l of texto.split("\n")) {
    if (!l.trim()) continue;
    let j: Record<string, unknown>;
    try {
      j = JSON.parse(l);
    } catch {
      continue;
    }
    const ts = typeof j?.ts === "string" ? Date.parse(j.ts) / 1000 : NaN;
    if (!isFinite(ts) || ts < ahora - DIAS * 86400 || typeof j.de !== "string" || typeof j.a !== "string") continue;
    filas.push({ ts, de: j.de, a: j.a });
  }
  return filas.sort((a, b) => a.ts - b.ts);
}

/**
 * `medicion.tsv` de los últimos 60 días, con el historial de la cuota. Las
 * columnas se buscan por el nombre del encabezado: las filas viejas son más
 * cortas (`pa` fue sumando columnas).
 */
export async function leerMedicion(ahora = Date.now() / 1000): Promise<Medicion> {
  let texto: string;
  try {
    texto = await readFile(path.join(PA_STATE, "medicion.tsv"), "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException)?.code === "ENOENT") return { version: 1, vacia: true };
    return { version: 1, error: textoT("main.medicionNoLee", { que: (e as NodeJS.ErrnoException)?.code ?? "error" }) };
  }
  // la misma ventana que `reparto` y `pa --rinde`: lo recién integrado todavía no cuenta como acierto ni como retrabajo
  const [cab, ...lineas] = sinVentanasAbiertas(texto, PA_STATE, process.env, new Date(ahora * 1000)).split("\n");
  const col = new Map(cab.split("\t").map((n, i) => [n.trim(), i]));
  const faltan = ["fecha", "proyecto", "modelo", "duration_s", "tokens"].filter((c) => !col.has(c));
  if (faltan.length) return { version: 1, error: textoT("main.medicionColumnas", { c: faltan.join(", ") }) };

  const corridas: Corrida[] = [];
  let desde: number | null = null;
  for (const l of lineas) {
    if (!l) continue;
    const c = l.split("\t");
    const campo = (n: string) => (col.has(n) ? c[col.get(n)!] : undefined);
    const ts = Date.parse(campo("fecha") ?? "") / 1000;
    if (isNaN(ts)) continue;
    if (desde === null || ts < desde) desde = ts;
    if (ts < ahora - DIAS * 86400) continue;
    corridas.push({
      ts,
      proyecto: campo("proyecto") || "?",
      modelo: campo("modelo") || "?",
      duracion_s: numero(campo("duration_s")) ?? 0,
      tokens: numero(campo("tokens")) ?? 0,
      bien: clasificar(campo("bien")),
      compactaciones: numero(campo("compactaciones")),
      cache_read: numero(campo("cache_read")),
      espera_s: numero(campo("espera_s")),
    });
  }
  const sustituciones = await leerSustituciones(ahora);
  return { version: 1, corridas, desde, cuota: await leerCuota(ahora), ...(sustituciones.length ? { sustituciones } : {}) };
}

// --- Ramas -----------------------------------------------------------------------

/** La última acción de rama encolada de cada proyecto: van de a una (dos `--integrar` a la vez, `pa` sale 75). */
const colas = new Map<string, Promise<unknown>>();

/** Corre `fn` cuando terminen las acciones de rama anteriores del mismo proyecto (las del usuario y las solas). */
export function enCola<T>(proyecto: string, fn: () => Promise<T>): Promise<T> {
  const antes = colas.get(proyecto) ?? Promise.resolve();
  const esta = antes.catch(silencio("paneles")).then(fn);
  colas.set(proyecto, esta);
  void esta.finally(() => {
    if (colas.get(proyecto) === esta) colas.delete(proyecto);
  }).catch(silencio("paneles"));
  return esta;
}

export type AccionRama = "integrar" | "descartar" | "revertir";

/**
 * Integrar: `pa <proy> --integrar <id> [--tests]` (93: tests rojos, main sin
 * tocar). Descartar: `pa --descartar <id>`. Deshacer: `pa --revertir <id>`.
 * Id y proyecto se validan: van como argumentos y un "-" adelante sería un flag.
 */
export async function accionRama(accion: AccionRama, h: { id: string; proyecto: string }) {
  if (!ID.test(String(h.id))) throw errorT("main.idRaro", { v: String(h.id) });
  let args: string[];
  if (accion === "integrar") {
    if (!PROYECTO.test(String(h.proyecto))) throw errorT("main.proyectoRaro", { v: String(h.proyecto) });
    // `pa --hilos` dice la carpeta ("atlas"); `pa <proy>` quiere el nombre del registry ("Atlas Web").
    // `--tests` sólo si el registry le da `tests` al proyecto (si no, `pa` sale 2 sin integrar).
    args = await argvIntegrarPa(h.proyecto, h.id);
  } else if (accion === "descartar") args = ["--descartar", h.id];
  else if (accion === "revertir") args = ["--revertir", h.id];
  else throw errorT("main.accionRara", { v: String(accion) });
  const { rc, dijo } = await enCola(String(h.proyecto), () =>
    // Un chequeo de salud (B25) no corre mientras alguien mueve main.
    accion === "descartar" ? ejecutar(args) : mientrasIntegra(String(h.proyecto), () => ejecutar(args)),
  );
  return { rc, dijo };
}

/** Lo que se le puede pedir a un worker desde Ramas: hoy rebasear una rama que chocó con main (`pa --actualizar`). */
export type LanzarRama = {
  accion: "actualizar";
  id: string;
  proyecto: string;
  /** El modelo de `pa -m` (`pa` rechaza el que no va y su mensaje vuelve tal cual). */
  modelo: string;
  effort: string;
  /** Contexto opcional para el worker (`pa` lo agrega como "Contexto del jefe"). */
  texto?: string;
  /** Comando que verifica el trabajo (opcional): activa el modo Objetivo de `pa` (`--objetivo … --verificar …`, hasta 3 intentos). */
  verificar?: string;
};

/** La meta que se le da a `pa --objetivo` al actualizar una rama (el worker ya sabe el detalle por `--actualizar`). */
export const OBJETIVO_ACTUALIZAR = "Dejar la rama rebaseada sobre main, sin conflictos.";

/** El comando verificador va como un solo argumento a `pa` (que lo corre con el intérprete de la plataforma): una línea, sin NUL. */
const VERIFICAR_PA = /^[^\0\r\n]{1,500}$/;

/** Clase de tarea de cada acción, para `pa --tipo` (agrupa `pa --rinde`). Rebasear es mecánico. */
export const TIPO_DE: Record<LanzarRama["accion"], string> = { actualizar: "mecanico" };

const MODELO_PA = /^[A-Za-z0-9][\w.\[\]-]*$/;
const EFFORT_PA = /^(low|medium|high|xhigh|max)$/;

/** Los argumentos de `pa` para lanzar un worker de rama: modelo, effort y tipo siempre; validados porque van como argumentos. */
export async function argvLanzarRama(x: LanzarRama): Promise<string[]> {
  if (!ID.test(String(x.id))) throw errorT("main.idRaro", { v: String(x.id) });
  if (!PROYECTO.test(String(x.proyecto))) throw errorT("main.proyectoRaro", { v: String(x.proyecto) });
  if (!(x.accion in TIPO_DE)) throw errorT("main.accionRara", { v: String(x.accion) });
  if (!MODELO_PA.test(String(x.modelo))) throw errorT("main.modeloRaro", { v: String(x.modelo) });
  if (!EFFORT_PA.test(String(x.effort))) throw errorT("main.effortRaro", { v: String(x.effort) });
  const texto = typeof x.texto === "string" ? x.texto.trim() : "";
  const verificar = typeof x.verificar === "string" ? x.verificar.trim() : "";
  if (verificar && !VERIFICAR_PA.test(verificar)) throw errorT("main.verificarRaro");
  const nombre = await nombrePa(x.proyecto);
  return [
    nombre,
    "--actualizar",
    x.id,
    "--async",
    "-m",
    x.modelo,
    "--effort",
    x.effort,
    "--tipo",
    TIPO_DE[x.accion],
    ...(verificar ? ["--objetivo", OBJETIVO_ACTUALIZAR, "--verificar", verificar] : []),
    ...(texto ? ["--", texto] : []),
  ];
}

/**
 * "Actualizar" una rama con el modelo y el effort que eligió el usuario: `pa <proy> --actualizar <id> --async -m … --effort … --tipo mecanico`.
 * Va por la cola del proyecto (como el `--actualizar` de integrar solo) y vuelve en cuanto `pa` lo deja corriendo.
 */
/** Lo que la persona eligió a mano en la ventana: si se paga aparte (Codex, sólo con clave de API), `pa` sabe que no lo puso un líder solo (cli/pa/politica.ts). */
const elegidoAMano = (modelo: string, env: NodeJS.ProcessEnv = { ...ENV }): NodeJS.ProcessEnv => (cobraPorApi(modelo) || /^codex:/i.test(modelo) ? { ...env, PA_PAGO_OK: modelo } : env);

export async function lanzarRama(x: LanzarRama) {
  const args = await argvLanzarRama(x);
  const { rc, dijo } = await enCola(String(x.proyecto), () => ejecutar(args, elegidoAMano(x.modelo)));
  return { rc, dijo };
}

/** Lo que hace falta de un worker caído para volver a lanzar su tarea. */
export type Relanzable = { id: string; proyecto: string; tarea?: string | null; jefe?: string | null; jefe_id?: string | null };

/**
 * Relanzar un worker que se cayó por cupo: la misma tarea, sin `-m`, para que `reparto` elija entre lo que tiene cupo (ya sabe
 * cuál se agotó: `pa` lo marcó al fallar), y colgada del mismo líder (`PA_JEFE`/`PA_JEFE_ID`) para que él se entere del nuevo.
 */
export async function argvRelanzar(h: Relanzable): Promise<{ args: string[]; env: NodeJS.ProcessEnv }> {
  if (!ID.test(String(h.id))) throw errorT("main.idRaro", { v: String(h.id) });
  if (!PROYECTO.test(String(h.proyecto))) throw errorT("main.proyectoRaro", { v: String(h.proyecto) });
  const tarea = typeof h.tarea === "string" ? h.tarea.trim() : "";
  if (!tarea) throw errorT("main.sinTarea", { v: String(h.id) });
  const nombre = await nombrePa(h.proyecto);
  const env: NodeJS.ProcessEnv = { ...ENV };
  if (h.jefe_id) (env.PA_JEFE_ID = String(h.jefe_id)), (env.PA_JEFE = String(h.jefe ?? ""));
  return { args: [nombre, "--async", "--tipo", "codigo-acotado", "--", tarea], env };
}

export async function relanzarWorker(h: Relanzable) {
  const { args, env } = await argvRelanzar(h);
  const { rc, dijo } = await enCola(String(h.proyecto), () => ejecutar(args, env));
  return { rc, dijo };
}

/** El modelo de `--seguir-con`: uno solo (sin coma ni espacios) y de cualquier motor (`opencode:<proveedor>/<modelo>`, `dsh:…`); no empieza con `-`. */
export const MODELO_SEGUIR = /^[A-Za-z0-9][\w.:/\[\]-]*$/;

/**
 * «Seguir con otro modelo» (#1791, parte 3) de un worker: `pa <proy> --seguir-con <modelo> --id <id> --async`. La corrida nueva sigue la
 * misma conversación (resumen de traspaso del transcript de la anterior) en su mismo puesto y rama; la anterior tiene que haber terminado
 * (`pa` sale 75 si sigue viva y su mensaje vuelve tal cual). Colgada del mismo líder, como un relanzo. Validado: va como argumentos.
 */
export async function argvSeguirCon(h: Relanzable, modelo: string): Promise<{ args: string[]; env: NodeJS.ProcessEnv }> {
  if (!ID.test(String(h.id))) throw errorT("main.idRaro", { v: String(h.id) });
  if (!PROYECTO.test(String(h.proyecto))) throw errorT("main.proyectoRaro", { v: String(h.proyecto) });
  if (!MODELO_SEGUIR.test(String(modelo))) throw errorT("main.modeloRaro", { v: String(modelo) });
  const nombre = await nombrePa(h.proyecto);
  const env: NodeJS.ProcessEnv = { ...ENV };
  if (h.jefe_id) (env.PA_JEFE_ID = String(h.jefe_id)), (env.PA_JEFE = String(h.jefe ?? ""));
  return { args: [nombre, "--seguir-con", modelo, "--id", h.id, "--async"], env: elegidoAMano(modelo, env) };
}

export async function seguirConWorker(h: Relanzable, modelo: string) {
  const { args, env } = await argvSeguirCon(h, modelo);
  const { rc, dijo } = await enCola(String(h.proyecto), () => ejecutar(args, env));
  return { rc, dijo };
}

/** Lo que se le dice a un worker que cortó el límite de Claude, al seguirlo. */
export const TEXTO_SIGUE_TRAS_CUPO =
  "Se renovó el cupo de Claude: tu corrida se había cortado a la mitad por el límite. Seguí la tarea desde donde quedó: mirá lo que ya hiciste (git log, git status, git diff), no lo rehagas, hacé lo que falta y terminá con tu bloque RESULTADO.";

export type SeguibleTrasCupo = Relanzable & { modelo?: string | null; effort?: string | null; cuenta?: string | null; titulo?: string | null; leer?: boolean; /** El corte por el que se la relanza (`retomas` de su `.cupo`): `pa` no la sigue si ya no espera ése. */ espera_vez?: number };

/**
 * Seguir un worker que cortó el límite de Claude: `pa <proy> --async --seguir --id <id>`, en su misma rama, con el mismo modelo, effort y cuenta, y
 * colgado del mismo líder. Lo pide electron/retomar-workers.ts. Lleva el título de la corrida cortada: la nueva la reemplaza en la lista.
 */
export async function argvSeguirTrasCupo(h: SeguibleTrasCupo): Promise<{ args: string[]; env: NodeJS.ProcessEnv }> {
  if (!ID.test(String(h.id))) throw errorT("main.idRaro", { v: String(h.id) });
  if (!PROYECTO.test(String(h.proyecto))) throw errorT("main.proyectoRaro", { v: String(h.proyecto) });
  if (!MODELO_SEGUIR.test(String(h.modelo))) throw errorT("main.modeloRaro", { v: String(h.modelo) });
  const nombre = await nombrePa(h.proyecto);
  const env: NodeJS.ProcessEnv = { ...ENV };
  if (h.jefe_id) (env.PA_JEFE_ID = String(h.jefe_id)), (env.PA_JEFE = String(h.jefe ?? ""));
  env.PA_SIGUE_ESPERA = String(h.espera_vez ?? 1);
  const titulo = (h.titulo || tituloTarea(h.tarea, 60)).replace(/\s+/g, " ").trim();
  return {
    args: [
      nombre, "--async", "--seguir", "--id", h.id, "-m", String(h.modelo),
      ...(EFFORT_PA.test(String(h.effort)) ? ["--effort", String(h.effort)] : []),
      ...(h.cuenta && h.cuenta !== "claude" && /^[A-Za-z0-9][\w.-]*$/.test(h.cuenta) ? ["--cuenta", h.cuenta] : []),
      ...(h.leer ? ["--leer"] : []),
      ...(titulo ? ["--titulo", titulo] : []),
      "--", TEXTO_SIGUE_TRAS_CUPO,
    ],
    env,
  };
}

export async function seguirTrasCupo(h: SeguibleTrasCupo) {
  const { args, env } = await argvSeguirTrasCupo(h);
  const { rc, dijo } = await enCola(String(h.proyecto), () => ejecutar(args, env));
  return { rc, dijo };
}

// Tareas de instrucciones (AGENTS.md, CLAUDE.md, GEMINI.md)

export type TipoTareaMd = "acortar" | "fusionar";

export const MARCADOR_MD_ACORTAR = "[instrucciones:acortar]";
export const MARCADOR_MD_FUSIONAR = "[instrucciones:fusionar]";

export function briefTareaMd(tipo: TipoTareaMd, tope = 20_000): string {
  if (tipo === "fusionar") {
    return `${MARCADOR_MD_FUSIONAR}
Objetivo: Unificar las instrucciones del proyecto en AGENTS.md sin perder reglas (fusión de CLAUDE.md y GEMINI.md).
Archivos: AGENTS.md, CLAUDE.md, GEMINI.md
Listo cuando: AGENTS.md contiene todas las reglas de los archivos de instrucciones sin duplicar (deduplicar sólo lo idéntico; ante contradicciones dejar las dos versiones marcadas con un comentario HTML para el dueño); CLAUDE.md y GEMINI.md quedan como stubs que importan @AGENTS.md (con el comentario estándar); si AGENTS.md supera el tope (${tope} caracteres), avisarlo en RESULTADO; y los cambios están commiteados en su rama.
Cómo verificar: git status; git diff; wc -m AGENTS.md
No tocar: código de la aplicación, dependencias ni configuración fuera de los archivos de instrucciones.`;
  }
  return `${MARCADOR_MD_ACORTAR}
Objetivo: Acortar AGENTS.md para que quede por debajo del tope de caracteres sin perder reglas.
Archivos: AGENTS.md, docs/
Listo cuando: AGENTS.md queda por debajo del tope (${tope} caracteres) SIN perder ninguna regla: deduplicar, compactar redacción, y mover secciones de referencia larga a docs enlazados (docs/...md citado desde AGENTS.md); y los cambios están commiteados en su rama.
Cómo verificar: wc -m AGENTS.md; git status; git diff
No tocar: código de la aplicación, tests, dependencias ni archivos fuera de las instrucciones y su documentación enlazada.`;
}

export async function argvTareaMd(slug: string, tipo: TipoTareaMd, opts?: { tope?: number }): Promise<string[]> {
  if (!PROYECTO.test(String(slug))) throw errorT("main.proyectoRaro", { v: String(slug) });
  if (tipo !== "acortar" && tipo !== "fusionar") throw errorT("main.accionRara", { v: String(tipo) });
  const nombre = await nombrePa(slug);
  const brief = briefTareaMd(tipo, opts?.tope);
  return [nombre, "--async", "--tipo", "codigo-acotado", brief];
}

const enCursoMd = new Set<string>();

export function reiniciarTareasMd() {
  enCursoMd.clear();
}

export function tareaMdEnCurso(slug: string, hilos?: readonly unknown[] | null): TipoTareaMd | null {
  if (enCursoMd.has(`${slug}:acortar`)) return "acortar";
  if (enCursoMd.has(`${slug}:fusionar`)) return "fusionar";
  if (Array.isArray(hilos)) {
    for (const h of hilos as any[]) {
      if (!h || (h.proyecto !== slug && h.proyecto !== path.basename(slug))) continue;
      const tarea = String(h.tarea ?? "");
      const esAcortar = tarea.includes(MARCADOR_MD_ACORTAR) || (tarea.includes("Acortar AGENTS.md") && tarea.includes("tope"));
      const esFusionar = tarea.includes(MARCADOR_MD_FUSIONAR) || (tarea.includes("Unificar las instrucciones") && tarea.includes("fusión"));
      if (!esAcortar && !esFusionar) continue;
      const tipo: TipoTareaMd = esAcortar ? "acortar" : "fusionar";
      const estaVivo = h.estado === "trabajando" || h.estado === "colgado" || h.en_cola === true;
      const ramaPendiente = !RESUELTO.has(h.estado) && !!h.rama && ((h.commits ?? 0) > 0 || estaVivo);
      if (estaVivo || ramaPendiente) return tipo;
    }
  }
  return null;
}

export async function lanzarTareaMd(slug: string, tipo: TipoTareaMd = "fusionar", opts?: { hilos?: readonly unknown[]; tope?: number }) {
  if (!PROYECTO.test(String(slug))) throw errorT("main.proyectoRaro", { v: String(slug) });
  if (tipo !== "acortar" && tipo !== "fusionar") throw errorT("main.accionRara", { v: String(tipo) });
  const enCurso = tareaMdEnCurso(slug, opts?.hilos);
  if (enCurso) throw errorT("main.tareaMdEnCurso", { p: slug });
  const args = await argvTareaMd(slug, tipo, opts);
  const clave = `${slug}:${tipo}`;
  enCursoMd.add(clave);
  try {
    const { rc, dijo } = await enCola(String(slug), () => ejecutar(args));
    if (rc !== 0) {
      enCursoMd.delete(clave);
    }
    return { rc, dijo };
  } catch (e) {
    enCursoMd.delete(clave);
    throw e;
  }
}

// --- Asistente de Ramas ----------------------------------------------------------

/** Cuántos commits de la rama van en el prompt (el asistente ve el resto con git). */
const COMMITS = 20;

/** Los commits de la rama que no están en el HEAD del proyecto (`git log`, sin shell); `null` si git no pudo. */
async function commitsDe(ruta: string, rama: string): Promise<string[] | null> {
  const deLaBase = await sinBase(ruta, rama);
  return new Promise((ok) => {
    execFile(
      "git",
      ["-C", ruta, "log", "--oneline", "--no-decorate", `-${COMMITS + 1}`, `HEAD..${rama}`, ...deLaBase, "--"],
      { maxBuffer: 1024 * 1024, windowsHide: true },
      (err, out) => ok(err ? null : String(out).split("\n").filter(Boolean)),
    );
  });
}

/** La conversación del final (`pa --hilo <id> --json -n 6`), sin validar; `null` si `pa` no pudo. */
async function finalDe(id: string): Promise<unknown> {
  const r = await ejecutar(["--hilo", id, "--json", "--tope", "0", "-n", "6"], ENV, 60_000);
  if (r.rc !== 0) return null;
  try {
    return JSON.parse(r.out);
  } catch {
    return null;
  }
}

/**
 * "Pasárselo a un líder": lo que lleva el primer mensaje del líder nuevo al que
 * El usuario le pasa un worker sin líder que quedó esperando una decisión (RESULTADO
 * y DECISION enteros por `pa --hilo`; los recortados de `pa --hilos` son el
 * respaldo). El texto lo arma src/datos/asistente.ts.
 */
export async function pasarALider(h: {
  id: string;
  proyecto: string;
  rama: string | null;
  commits: number;
  tarea: string;
  resultado: string | null;
  decision: string | null;
}): Promise<DatosPasar> {
  if (!ID.test(String(h.id))) throw errorT("main.idRaro", { v: String(h.id) });
  const rama = h.rama && /^[\w./-]+$/.test(String(h.rama)) && !String(h.rama).startsWith("-") ? String(h.rama) : null;
  const nombre = await nombrePa(h.proyecto);
  const p = (await registro()).find((x) => x.nombre === nombre);
  const [lista, conv] = await Promise.all([p && rama ? commitsDe(p.ruta, rama) : null, finalDe(h.id)]);
  return {
    id: h.id,
    proyecto: nombre,
    ruta: p?.ruta ?? null,
    rama,
    commits: lista ?? (Number(h.commits) || 0),
    tope: COMMITS,
    tarea: String(h.tarea ?? ""),
    resultado: resultadoDeConversacion(conv) ?? (h.resultado ? String(h.resultado) : null),
    decision: decisionDeConversacion(conv) ?? (h.decision ? String(h.decision) : null),
  };
}

/** "Retomar" (B22): lo de "Pasárselo" más cómo terminó y si el proyecto tiene `tests`. El texto, src/datos/retomar.ts. */
export async function retomarDatos(h: Parameters<typeof pasarALider>[0] & { estado: string }) {
  const [d, p] = await Promise.all([pasarALider(h), proyectoPa(h.proyecto)]);
  return { ...d, estado: String(h.estado ?? ""), tests: p.tests };
}

/** Los archivos que toca la rama (`git diff --name-only HEAD...rama`); `null` si git no pudo. */
async function archivosDe(ruta: string, rama: string): Promise<string[] | null> {
  const deLaBase = await baseDeRama(ruta, rama);
  // con --base se compara contra su punta: sus archivos no son de la rama
  const rango = deLaBase ? [deLaBase, rama] : [`HEAD...${rama}`];
  return new Promise((ok) => {
    execFile("git", ["-C", ruta, "diff", "--name-only", ...rango, "--"], { maxBuffer: 1024 * 1024, windowsHide: true }, (err, out) =>
      ok(err ? null : String(out).split("\n").filter(Boolean)),
    );
  });
}

/**
 * El brief del analista de Ramas (B22): por cada rama sin integrar, sus commits y
 * archivos (git, sin shell), cuánto hace que terminó y si su líder sigue vivo.
 * Lo que no tiene forma de id o de rama se descarta. El texto, src/datos/analista.ts.
 */
export async function briefRamas(
  hs: {
    id: string;
    proyecto: string;
    rama: string;
    estado: string;
    commits: number;
    tarea: string;
    resultado: string | null;
    decision: string | null;
    fin: number;
    jefe_id: string | null;
  }[],
): Promise<RamaBrief[]> {
  const lista = (Array.isArray(hs) ? hs : []).filter(
    (h) => ID.test(String(h?.id)) && /^[\w./-]+$/.test(String(h?.rama)) && !String(h.rama).startsWith("-"),
  );
  const [reg, sesiones] = await Promise.all([registro(), sesionesVivas()]);
  const vivas = new Set(sesiones.map((s) => s.id));
  const ahora = Math.floor(Date.now() / 1000);
  return Promise.all(
    lista.map(async (h) => {
      const nombre = await nombrePa(h.proyecto);
      const p = reg.find((x) => x.nombre === nombre);
      const rama = String(h.rama);
      const [commits, archivos] = p ? await Promise.all([commitsDe(p.ruta, rama), archivosDe(p.ruta, rama)]) : [null, null];
      return {
        id: h.id,
        proyecto: nombre,
        ruta: p?.ruta ?? null,
        rama,
        estado: String(h.estado ?? ""),
        tarea: String(h.tarea ?? ""),
        resultado: h.resultado ? String(h.resultado) : null,
        decision: h.decision ? String(h.decision) : null,
        commits: commits ?? (Number(h.commits) || 0),
        archivos,
        edad_s: Math.max(0, ahora - (Number(h.fin) || ahora)),
        lider_vivo: h.jefe_id ? vivas.has(String(h.jefe_id)) : null,
      };
    }),
  );
}

// --- Salud de lo integrado (B25) -------------------------------------------------

/** Cuántos commits de la integración van en el prompt de "Mandar a verificar y arreglar". */
const COMMITS_ARREGLAR = 30;

/** `git log --oneline antes..despues` (sin shell); `null` si git no pudo o los heads no tienen forma. */
function commitsEntre(ruta: string, antes: string, despues: string): Promise<string[] | null> {
  if (!/^[0-9a-f]{7,64}$/.test(antes) || !/^[0-9a-f]{7,64}$/.test(despues)) return Promise.resolve(null);
  return new Promise((ok) => {
    execFile(
      "git",
      ["-C", ruta, "log", "--oneline", "--no-decorate", `-${COMMITS_ARREGLAR + 1}`, `${antes}..${despues}`, "--"],
      { maxBuffer: 1024 * 1024, windowsHide: true },
      (err, out) => ok(err ? null : String(out).split("\n").filter(Boolean)),
    );
  });
}

/**
 * "Mandar a verificar y arreglar" (B25): lo que sabe la app de una integración
 * que salió mal (su fila de `integradas.tsv`, el chequeo de los tests, `bien=no`,
 * sus commits). El texto lo arma src/datos/arreglar.ts.
 */
export async function arreglarDatos(h: { id: string; proyecto: string; rama: string | null }): Promise<{
  id: string;
  proyecto: string;
  ruta: string | null;
  rama: string | null;
  fila: FilaIntegrada | null;
  chequeo: Chequeo | null;
  bienNo: boolean;
  commits: string[] | null;
  tope: number;
  tests: string | null;
}> {
  if (!ID.test(String(h.id))) throw errorT("main.idRaro", { v: String(h.id) });
  const [s, nombre] = await Promise.all([estadoSalud(), nombrePa(h.proyecto)]);
  const p = (await registro()).find((x) => x.nombre === nombre);
  const fila = s.integradas[h.id] ?? null;
  const commits = p && fila ? await commitsEntre(p.ruta, fila.head_antes, fila.head_despues) : null;
  return {
    id: h.id,
    proyecto: nombre,
    ruta: p?.ruta ?? null,
    rama: fila?.rama || (h.rama ? String(h.rama) : null),
    fila,
    chequeo: s.chequeos[h.id] ?? null,
    bienNo: s.bienNo.includes(h.id),
    commits,
    tope: COMMITS_ARREGLAR,
    tests: p?.tests ?? null,
  };
}
