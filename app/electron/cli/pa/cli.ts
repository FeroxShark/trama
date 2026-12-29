// El CLI de `pa` en TypeScript (etapa 5 del port, motor/docs/port-windows-plan.md): el despacho de los subcomandos globales
// (`pa --estado`, `pa --plan`…), el parseo de `pa <proyecto> [opciones] "<tarea>"`, la política de modelos y lo que pasa antes de
// lanzar (AGENTS.md, lecciones, --olvidar, --actualizar, --auditar, falta la tarea, avisos al jefe). Misma salida y mismos códigos
// que motor/bin/pa.
//
// Lo que hacen las etapas 6-10 (lanzar, puestos y worktrees, async/esperar/parar/matar, hilos/ramas/integrar/lecciones/auditar,
// otros motores) entra por `Deps`: cada subcomando es una función con su firma. Uno que todavía no está portado explica eso por
// stderr y sale 70, sin hacer nada a medias.
import { huecoDelBrief, verificarSinComando } from "./verificar.ts";
import { sinVentanasAbiertas } from "./ventana.ts";
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { caminoDe, estadoPa, homeDe, plataformaActual, type Plataforma } from "../../rutas.ts";
import { enPath, esEjecutable } from "../base/buscar.ts";
import { resolverClaude } from "../../binario.ts";
import { haySesionClaude } from "../../credenciales-claude.ts";
import { git } from "../base/git.ts";
import { cmdRitmo, relanzamiento, textoRitmo } from "./ritmo.ts";
import { main as proyectoRutaMain, resolverProyecto } from "../proyecto-ruta.ts";
import { AYUDA } from "./ayuda.ts";
import { avisoMuertasEnCola, ENV_AUDITAR_SHA, ENV_PEDIDOS_ASYNC, ENV_TAREA_ASYNC } from "./async.ts";
import { avisoModo, modoDePa, planDePa } from "./aviso-modo.ts";
import { anotarMuerte, tieneCierre } from "./muerte.ts";
import { cmdSesion } from "./sesion.ts";
import { Salida, conDueno, jefeId, nombreDueno, paqueteApp, prologo, salir, type Env, type Io, type Pa } from "./entorno.ts";
import { Modelos } from "./modelos.ts";
import { correrLista, escanear, legible, opcionesIniciales, parsearOpciones } from "./opciones.ts";
import { correrObjetivo, type DepsObjetivo } from "./objetivo.ts";
import { armarSeguirCon, secretoDelResumen } from "./seguir-con.ts";
import { archivosDe, MAX_ARCHIVOS_PEDAZO, variasPartes } from "./tipo-tarea.ts";
import { aplicarPolitica, exigirTipo, leerCampo, llamadaDe, modeloFlojo, slugDe, type DepsPolitica, type Llamada, type Motores } from "./politica.ts";
import { entornoPrivado, esRutaPrivada, MENSAJE_PRIVADO } from "./privado.ts";
import { cuentasProceso, repartoProceso, type Cuentas, type Reparto } from "./programas.ts";
import { datoDelMasCaro } from "./rinde.ts";
import { cmdRubrica } from "./rubrica.ts";

// ------------------------------------------------------------------------------------------- puntos de entrada

/** Un subcomando global (`pa --estado`, `pa --esperar <proy> …`): recibe los argumentos que siguen al flag. Devuelve el código. */
export type Subcomando = (args: string[], pa: Pa) => number | Promise<number>;

/** Los subcomandos globales, por el nombre de su `cmd_*` del bash. */
export interface Globales {
  estado: Subcomando;
  esperar: Subcomando;
  esperarTodos: Subcomando;
  revisarCorrida: Subcomando;
  bien: Subcomando;
  bienAuto: Subcomando;
  rinde: Subcomando;
  registro: Subcomando;
  cupoGemini: Subcomando;
  modelos: Subcomando;
  geminiProyectos: Subcomando;
  revertir: Subcomando;
  parar: Subcomando;
  archivar: Subcomando;
  hilos: Subcomando;
  hilo: Subcomando;
  /** `pa --descartar <id>` (cmd_descartar_id). */
  descartarId: Subcomando;
  traspaso: Subcomando;
  proyectos: Subcomando;
  renombrar: Subcomando;
  proyectoAlta: Subcomando;
  limpiar: Subcomando;
  /** `pa --comprimir`: los transcripts de workers viejos (comprimir.ts). */
  comprimir: Subcomando;
  /** `pa --descomprimir`: los devuelve como estaban. */
  descomprimir: Subcomando;
}

/** Un proyecto ya resuelto (`fijar_proyecto`): las rutas de estado de `pa <proyecto> …`. */
export interface Proyecto {
  ruta: string;
  slug: string;
  /** `$STATE/<slug>` (ya creada). */
  dir: string;
  sfile: string;
  run: string;
  hb: string;
  ult: string;
  lock: string;
}

/** Un subcomando de `pa <proyecto> …` (ya pasó por el parseo y la política). Devuelve el código. */
export type DeProyecto = (l: Llamada, pa: Pa, p: Proyecto) => number | Promise<number>;

export interface DeProyectoTodos {
  matar: DeProyecto;
  /** `--integrar <id>` (el id está en `l.integrar`; `l.integrarTests`). */
  integrar: DeProyecto;
  /** `<proy> --descartar <id>` (cmd_descartar). */
  descartar: DeProyecto;
  /** `--no-integrar <id> "<motivo>"` y `--no-integrar <id> --sacar`. */
  noIntegrar: DeProyecto;
  ramas: DeProyecto;
  ramasPodar: DeProyecto;
  instalado: DeProyecto;
  agentsMd: DeProyecto;
  unificarMd: DeProyecto;
  leccion: DeProyecto;
  lecciones: DeProyecto;
  leccionesPodar: DeProyecto;
  /** Lanzar el worker: todo lo que sigue a «Avisos al jefe» en el bash (--leer --seguir, sesión, async, puesto, worktree, correr…). */
  lanzar: DeProyecto;
}

export interface Deps {
  globales?: Partial<Globales>;
  proyecto?: Partial<DeProyectoTodos>;
  /** `--auditar <id|rama>`: arma la tarea del auditor (o corta con `Salida`). */
  auditar?: (l: Llamada, pa: Pa, p: Proyecto) => string | Promise<string>;
  reparto?: (pa: Pa) => Reparto;
  cuentas?: (pa: Pa) => Cuentas;
  motores?: Partial<Motores> | ((pa: Pa) => Partial<Motores>);
  /** Corre otro `pa` con esos argumentos y variables extra (los intentos de -m a,b,c); devuelve su código. */
  relanzar?: (argv: string[], extra: Env) => number | Promise<number>;
  esEjecutable?: (f: string) => boolean;
  /** ¿Hay sesión de Claude? (los tests lo reemplazan; por defecto mira las credenciales y el entorno). */
  claudeConSesion?: () => boolean;
  plat?: Plataforma;
  /** El modo Objetivo (`--objetivo`): con qué se relanza `pa` para --async y cuánto esperar a que tome puesto (los tests lo ajustan). */
  objetivo?: Partial<Pick<DepsObjetivo, "comando" | "vueltasAsync" | "pausaAsyncMs">>;
}

/** Lo que dice un subcomando que todavía vive sólo en el bash. */
export function noPortado(pa: Pa, que: string): number {
  pa.io.err(`pa: ${que} todavía no está en el pa de TypeScript (etapas 6-10 del port); por ahora va por el de bash.\n`);
  return 70;
}

// ------------------------------------------------------------------------------------------- piezas chicas del bash

/** La plantilla del brief (`pa --brief`). */
export const BRIEF_PLANTILLA = [
  "Objetivo: <qué tiene que quedar distinto, en 1-2 oraciones>",
  "Archivos: <rutas o carpetas donde trabajar, y qué leer primero>",
  "Listo cuando: <criterio observable de terminado>",
  "Cómo verificar: <comando exacto a correr y qué salida esperás>",
  "No tocar: <archivos, áreas o comportamientos que no se cambian>",
];

const dos = (n: number) => String(n).padStart(2, "0");
/** `date '+%Y-%m-%d %H:%M'`. */
const fechaMinuto = (d = new Date()) => `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())} ${dos(d.getHours())}:${dos(d.getMinutes())}`;
/** `date +%Y%m%d-%H%M%S`. */
const sello = (d = new Date()) => `${d.getFullYear()}${dos(d.getMonth() + 1)}${dos(d.getDate())}-${dos(d.getHours())}${dos(d.getMinutes())}${dos(d.getSeconds())}`;

/** `notas_de_jefe`: el archivo de notas del jefe de esta sesión. */
export function notasDeJefe(pa: Pa): string {
  const i = jefeId(pa).replace(/[^A-Za-z0-9._-]/g, "-");
  return path.join(pa.state, "jefe", `${i || "sin-jefe"}.notas`);
}

/** `anotar`: una línea con fecha en las notas del jefe (nada si el texto es sólo espacios). */
export function anotar(pa: Pa, texto: string): void {
  if (!texto.replace(/ /g, "")) return;
  const f = notasDeJefe(pa);
  mkdirSync(path.dirname(f), { recursive: true });
  appendFileSync(f, `${fechaMinuto()} · ${`${texto}\n`.replace(/\n/g, " ").replace(/ +$/, "")}\n`);
}

/** `brief_avisar`: lo que le falta al brief, por stderr. Nunca bloquea. */
export function avisarBrief(io: Io, tarea: string, existe?: (nombre: string) => boolean): void {
  const hueco = huecoDelBrief(tarea);
  if (hueco) io.err(`pa: aviso: en «Cómo verificar» falta completar ${hueco}. Así pa no lo corre (el shell lo leería como redirección) y la corrida queda sin comando verificable. No bloqueo.\n`);
  if (verificarSinComando(tarea, existe)) io.err("pa: aviso: «Cómo verificar» no se lee como un comando: pa no lo va a correr al cerrar (sin comando verificable). No bloqueo.\n");
  const falta: string[] = [];
  if (!/listo\s+cuando/iu.test(tarea)) falta.push('"Listo cuando" (cómo se sabe que terminó)');
  if (!/c\S{1,2}mo\s+verificar/iu.test(tarea)) falta.push('"Cómo verificar" (el comando que prueba que anda)');
  if (!falta.length) return;
  io.err(
    `pa: aviso: a la tarea le falta ${falta.join(" y ")}. Sin eso el worker adivina y vos no podés comprobar su trabajo. Brief: Objetivo / Archivos / Listo cuando / Cómo verificar / No tocar (plantilla: pa --brief; desde un archivo: --brief-archivo F). No bloqueo.\n`,
  );
}

/** Los tipos que el tope de turnos corta en 50 (ver `topeDeTurnos`): ahí un pedido grande se parte. */
export const TIPOS_GRANDES = ["frontend", "codigo-multi", "diseno"];

/**
 * ¿Pinta grande el pedido de un tipo grande? Devuelve el motivo, o "" si no (o si va con `--indivisible`).
 * Heurística pura: más de 3 rutas distintas en `Archivos:` (sin contar lo de `No tocar:`; sin esa sección, en todo el
 * texto) o más de un «Objetivo:».
 */
export function pintaGrande(tarea: string, tipo: string, indivisible = ""): string {
  if (indivisible.trim() || !TIPOS_GRANDES.includes(tipo)) return "";
  const objetivos = (tarea.match(/^\s*objetivo\s*:/gimu) ?? []).length;
  if (objetivos > 1) return `trae ${objetivos} «Objetivo»`;
  const cabecera = /^\s*(objetivo|archivos|listo\s+cuando|c\S{1,2}mo\s+verificar|no\s+tocar)\s*:/gimu;
  const secciones = [...tarea.matchAll(cabecera)];
  const ini = secciones.find((m) => m[1]!.toLowerCase() === "archivos");
  let texto = tarea;
  if (ini) {
    const fin = secciones.find((m) => m.index! > ini.index!);
    texto = tarea.slice(ini.index!, fin?.index ?? tarea.length);
  } else {
    const nt = secciones.find((m) => /^no\s+tocar$/i.test(m[1]!));
    if (nt) texto = tarea.slice(0, nt.index!);
  }
  const rutas = archivosDe(texto);
  return rutas.length > MAX_ARCHIVOS_PEDAZO ? `nombra ${rutas.length} archivos` : "";
}

/**
 * El pedido que son varias partes, por stderr y sin bloquear: con cualquier tipo (cambiar el tipo no lo hace más chico), con los pedazos que se ven.
 * Con `--indivisible` no dice nada: ya lo decidió quien lanza.
 */
export function avisarTamano(io: Io, tarea: string, tipo: string, indivisible = ""): void {
  if (indivisible.trim()) return;
  const m = pintaGrande(tarea, tipo);
  const v = variasPartes(tarea);
  if (!m && !v) return;
  const lista = v ? `\n    Pedazos posibles:\n${v.pedazos.slice(0, 8).map((x, i) => `    ${i + 1}. ${x}\n`).join("")}${v.pedazos.length > 8 ? `    … y ${v.pedazos.length - 8} más\n` : ""}` : "\n";
  if (m)
    io.err(
      `pa: aviso: el pedido ${m} y el tipo ${tipo} corta a los 50 turnos: partilo en pedazos (un objetivo, hasta ${MAX_ARCHIVOS_PEDAZO} archivos escritos, archivos disjuntos entre workers vivos) o, si no se puede, lanzá con --indivisible "<motivo>". No bloqueo.${lista}`,
    );
  else
    io.err(
      `pa: aviso: el pedido ${v!.porque}: parecen varias tareas juntas, y así salen bien menos seguido que de a una. Lanzá un worker por pedazo o, si es una sola cosa, decilo con --indivisible "<motivo>". No bloqueo.${lista}`,
    );
}

/** El perfil de reparto de modelos.json (`perfil`), o "" sin archivo válido. Sin avisos: los da quien carga el archivo de verdad. */
export const perfilDeReparto = (pa: Pa): string => new Modelos(pa.env, { out: () => {}, err: () => {} }, pa.home, pa.plat).clave("perfil");

/** El recordatorio de `pa` al lanzar con el perfil ahorro o agresivo (el reparto puede elegir un modelo chico); espejo de `aviso_perfil_ahorro` del bash. */
export const avisoPerfilAhorro = (perfil: string): string =>
  `pa: aviso: perfil ${perfil}: reparto elige el modelo más barato que alcance, a veces uno chico. El brief tiene que llevar pasos numerados, los archivos, "Listo cuando" y el comando de chequeo; si el worker falla el chequeo, subí un escalón una sola vez (skill trama-orquestar).\n`;

/** Los tipos donde `reparto` descarta a Opus como candidato (`TIPOS_SIN_OPUS` en `cli/reparto.ts`): con `-m` entra igual. */
export const TIPOS_OPUS_CARO = ["frontend", "codigo-multi"];

/**
 * El aviso de una sola línea cuando se pide Opus a mano (`-m claude-opus-…`, `agy:claude-opus-…` o el alias `opus`) en `frontend` o `codigo-multi`
 * (medido en 30 días con `pa --rinde`: 17 a 30 % integrada sin retrabajo y US$ 21 a 47 por corrida buena). No bloquea ni cambia el modelo.
 * Vacío si no aplica: otro modelo o tipo, o la corrida retoma otra (`--seguir`, `--seguir-con`, `--actualizar`), donde el modelo ya venía dado.
 */
export function avisoOpusAMano(modelo: string, tipo: string, o: { seguir?: boolean; seguirCon?: string; actualizar?: string } = {}): string {
  if (o.seguir || o.seguirCon || o.actualizar) return "";
  if (!TIPOS_OPUS_CARO.includes(tipo) || !/^(agy:)?(claude-)?opus(-|$)/i.test(modelo)) return "";
  return `pa: aviso: pediste ${modelo} con --tipo ${tipo}: lo medido en 30 días es 17 a 30 % integrada sin retrabajo y US$ 21 a 47 por corrida buena (reparto lo descarta acá). No lo cambio ni te freno: partí la tarea o dejá que elija reparto (sin -m).\n`;
}

/**
 * Una línea con el dato cuando `-m` pide para diseño el modelo que más gasta por corrida según medicion.tsv (30 días): el reparto no lo elige
 * solo (`sacarElMasCaro`, cli/reparto.ts). Nunca cambia ni frena lo que eligió la persona.
 */
export function avisoCaroAMano(pa: Pa, modelo: string, tipo: string, ahora = new Date()): string {
  if (!modelo || tipo !== "diseno") return "";
  let texto: string;
  try {
    texto = readFileSync(path.join(pa.state, "medicion.tsv"), "utf8");
  } catch {
    return "";
  }
  const dato = datoDelMasCaro(sinVentanasAbiertas(texto, pa.state, pa.env ?? {}, ahora), new Date(ahora.getTime() - 30 * 86400_000).toISOString().slice(0, 10), tipo, modelo);
  return dato ? `pa: aviso: es el modelo que más gasta en ${tipo}: ${dato} (30 días). Va igual con el que pediste.\n` : "";
}

/** Rechaza la bóveda antes de lanzar procesos y conserva el momento en que se informa un error de resolución. */
function prepararRuta(pa: Pa, proyecto: string): () => string {
  let out = "";
  let err = "";
  const rc = proyectoRutaMain([proyecto], pa.env, { out: (s) => (out += s), err: (s) => (err += s) });
  const ruta = out.replace(/\n+$/, "");
  if (rc === 0 && esRutaPrivada(ruta, pa.env, pa.home)) {
    pa.io.err(`${MENSAJE_PRIVADO}\n`);
    salir(2);
  }
  return () => {
    if (rc !== 0) {
      if (err) pa.io.err(err);
      salir(rc);
    }
    return ruta;
  };
}

/** `fijar_proyecto`. */
export function fijarProyecto(pa: Pa, ruta: string): Proyecto {
  const slug = slugDe(ruta);
  const dir = path.join(pa.state, slug);
  mkdirSync(dir, { recursive: true });
  return {
    ruta,
    slug,
    dir,
    sfile: path.join(pa.state, `${slug}.session`),
    run: path.join(pa.state, `${slug}.running`),
    hb: path.join(pa.state, `${slug}.heartbeat`),
    ult: path.join(pa.state, `${slug}.ultimo`),
    lock: path.join(pa.lockdir, slug),
  };
}

/** `espejo_colocar`: mueve el espejo a `<estado del proyecto>/espejos/<id>/` (donde el worker no lo ve) y devuelve la ruta final. */
function colocarEspejo(pa: Pa, rutaOSalir: () => string, src: string): string {
  if (!legible(src)) {
    pa.io.err(`pa: --espejo '${src}' no es un archivo legible.\n`);
    salir(2);
  }
  const p = fijarProyecto(pa, rutaOSalir());
  // Ya colocado: está bajo `<dir>/espejos/` (en Windows, con cualquier barra y sin distinguir mayúsculas).
  const w = pa.plat === "win32";
  const norm = (x: string) => (w ? x.replace(/\\/g, "/").toLowerCase() : x);
  if (norm(src).startsWith(`${norm(p.dir)}/espejos/`)) return src;
  const dest = path.join(p.dir, "espejos", `${sello()}-${process.pid}`, path.basename(src));
  try {
    mkdirSync(path.dirname(dest), { recursive: true });
  } catch {
    salir(1);
  }
  try {
    try {
      renameSync(src, dest);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EXDEV") throw e;
      copyFileSync(src, dest);
      unlinkSync(src);
    }
  } catch {
    pa.io.err(`pa: no pude mover el espejo '${src}' a ${dest}.\n`);
    salir(1);
  }
  pa.io.err(`pa: espejo movido fuera de tareas/: ${dest} (pasale esta ruta al gate).\n`);
  return dest;
}

/** `pa --version`: la de app/package.json. */
function version(): string {
  try {
    const v = (JSON.parse(readFileSync(paqueteApp(), "utf8")) as { version?: unknown }).version;
    if (v !== null && v !== undefined && v !== false && v !== "") return typeof v === "string" ? v : JSON.stringify(v);
  } catch {
    /* sin package.json */
  }
  return "desconocida";
}

// ------------------------------------------------------------------------------------------- main

const GLOBALES: Record<string, keyof Globales> = {
  "--estado": "estado",
  "--esperar": "esperar",
  "--esperar-todos": "esperarTodos",
  "--bien": "bien",
  "--bien-auto": "bienAuto",
  "--rinde": "rinde",
  "--registro": "registro",
  "--cupo-gemini": "cupoGemini",
  "--modelos": "modelos",
  "--gemini-proyectos": "geminiProyectos",
  "--revertir": "revertir",
  "--parar": "parar",
  "--archivar": "archivar",
  "--hilos": "hilos",
  "--hilo": "hilo",
  "--descartar": "descartarId",
  "--traspaso": "traspaso",
  "--proyectos": "proyectos",
  "--renombrar": "renombrar",
  "--proyecto-alta": "proyectoAlta",
  "--limpiar": "limpiar",
  "--comprimir": "comprimir",
  "--descomprimir": "descomprimir",
  "--revisar-corrida": "revisarCorrida", // lo lanza `pa` solo (revisor.ts)
};
/** Los que no reciben argumentos (el bash no hace `shift; cmd "$@"`). */
const SIN_ARGS = new Set(["--estado", "--traspaso"]);

/** `pa …` entero. Devuelve el código de salida (nunca llama a `process.exit`). */
export async function main(argv: string[], env: Env, io: Io, deps: Deps = {}): Promise<number> {
  if (entornoPrivado(env) && !["-h", "--help", "--ayuda", "--version"].includes(argv[0] ?? "")) {
    io.err(`${MENSAJE_PRIVADO}\n`);
    return 2;
  }
  const asyncId = env.PA_ASYNC && env.PA_TS ? env.PA_TS : "";
  const plat = deps.plat ?? plataformaActual();
  let dijo = "";
  const conCopia: Io = asyncId ? { ...io, err: (s) => ((dijo = s.trim() || dijo), io.err(s)) } : io;
  // El hijo de `--async` que se va sin haber arrancado ni dejar su `.listo` deja escrito por qué (muerte.ts).
  const anotarSiNoArranco = (que: string) => {
    const dir = asyncId && argv[0] && !argv[0].startsWith("-") ? dirDeProyecto(argv[0], env, plat) : "";
    if (dir && existsSync(path.join(dir, `${asyncId}.pid`)) && !tieneCierre(dir, asyncId)) anotarMuerte(dir, asyncId, "error", que);
  };
  let rc: number;
  try {
    rc = await correrPa(argv, env, conCopia, deps);
  } catch (e) {
    if (!(e instanceof Salida)) {
      anotarSiNoArranco(`falló por dentro: ${e instanceof Error ? e.message : String(e)}`);
      throw e;
    }
    rc = e.codigo;
  }
  if (rc !== 0 && rc !== 2) anotarSiNoArranco(`salió con código ${rc}${dijo ? `: ${dijo.split("\n").at(-1)!.replace(/^pa: /, "").replace(/[.]$/, "")}` : ""}`);
  // El hijo de `--async` que se va con un error de uso (2) antes de tomar puesto no deja una corrida «muerta en cola» en `pa --estado`.
  if (rc === 2 && asyncId && argv[0] && !argv[0].startsWith("-")) cerrarRastroRechazado(argv[0], asyncId, env, plat);
  return rc;
}

/** `$STATE/<slug>` de un proyecto por su nombre, o "" si no se resuelve. */
function dirDeProyecto(proyecto: string, env: Env, plat: Plataforma): string {
  try {
    const r = resolverProyecto(proyecto, env);
    return r.ok ? path.join(estadoPa(env, homeDe(env, plat), plat), slugDe(r.ruta)) : "";
  } catch {
    return "";
  }
}

/**
 * El pedido de un `--async` lo rechazó el hijo (error de uso, rc 2) sin llegar a tomar puesto: `lanzarAsync` ya dejó `.jefe`, `.pid` (y `.leer`)
 * antes del fork, y sin ellos `pa --estado` la lista para siempre como «MURIÓ EN COLA … nunca tomó puesto». Se borran; el `.log` se queda con lo que
 * dijo el hijo (si el padre sigue esperando, lo lee y lo muestra; si ya volvió, queda ahí). Con `.puesto`, `.corrida`, `.listo`, `.entregado`
 * o `.hilo` la corrida ya existía y su cierre es otro: no se toca. Nunca tira.
 */
export function cerrarRastroRechazado(proyecto: string, id: string, env: Env, plat: Plataforma = plataformaActual()): void {
  try {
    if (!/^[A-Za-z0-9._-]+$/.test(id)) return;
    const dir = dirDeProyecto(proyecto, env, plat);
    if (!dir) return;
    const x = (e: string) => path.join(dir, `${id}.${e}`);
    if (["puesto", "corrida", "listo", "entregado", "hilo"].some((e) => existsSync(x(e)))) return;
    for (const e of ["pid", "jefe", "leer", "cola", "tarea", "pedidos-async", "original", "pedidos"]) rmSync(x(e), { force: true });
  } catch {
    /* sin rastro que cerrar */
  }
}

/** Comprueba que la ruta de `PA_TAREA_ARCHIVO` (o `PA_PEDIDOS_ARCHIVO`) sea el `<id>.<ext>` de esta corrida dentro del estado de `pa`. */
function esArchivoDeCorrida(ruta: string, ext: string, env: Env, plat: Plataforma): boolean {
  if (!ruta || !env.PA_TS || !/^[A-Za-z0-9._-]+$/.test(env.PA_TS)) return false;
  const cam = caminoDe(plat);
  if (cam.basename(ruta) !== `${env.PA_TS}.${ext}`) return false;
  const base = cam.resolve(estadoPa(env, homeDe(env, plat), plat));
  const real = cam.resolve(ruta);
  const prefijo = base.endsWith(cam.sep) ? base : base + cam.sep;
  return plat === "win32" ? real.toLowerCase().startsWith(prefijo.toLowerCase()) : real.startsWith(prefijo);
}

async function correrPa(argv: string[], env: Env, io: Io, deps: Deps): Promise<number> {
  const plat = deps.plat ?? plataformaActual();
  // El padre de `--async` pasa la tarea por un archivo 0600 de la corrida en vez de por argumento: se lee y se borra al instante.
  if (env.PA_ASYNC && env[ENV_TAREA_ASYNC]) {
    const archivo = env[ENV_TAREA_ASYNC];
    delete env[ENV_TAREA_ASYNC];
    if (!esArchivoDeCorrida(archivo, "tarea", env, plat)) {
      io.err(`pa: ruta inválida para la tarea de la corrida (${archivo}).\n`);
      return 2;
    }
    let tareaArchivo = "";
    try {
      tareaArchivo = readFileSync(archivo, "utf8");
    } catch (e) {
      io.err(`pa: no pude leer la tarea de la corrida (${archivo}): ${(e as Error).message}\n`);
      return 1;
    } finally {
      rmSync(archivo, { force: true });
    }
    if (!argv.includes("--")) argv = [...argv, "--", tareaArchivo];
  }
  let pedidosHeredados: string[] | undefined;
  if (env.PA_ASYNC && env[ENV_PEDIDOS_ASYNC]) {
    const archivo = env[ENV_PEDIDOS_ASYNC];
    delete env[ENV_PEDIDOS_ASYNC];
    if (!esArchivoDeCorrida(archivo, "pedidos-async", env, plat)) {
      io.err(`pa: ruta inválida para los pedidos de la corrida (${archivo}).\n`);
      return 2;
    }
    try {
      pedidosHeredados = JSON.parse(readFileSync(archivo, "utf8")) as string[];
    } catch (e) {
      io.err(`pa: no pude leer los pedidos de la corrida (${archivo}): ${(e as Error).message}\n`);
      return 1;
    } finally {
      rmSync(archivo, { force: true });
    }
  }
  const entradaHijo = env.PA_ASYNC ? { ...env } : null; // antes de que la política lo toque
  // Queda en `entradaHijo` (para volver a elegir) pero no en el entorno: los workers no lo heredan.
  const auditadoPorElPadre = env.PA_ASYNC ? (env[ENV_AUDITAR_SHA] ?? "") : "";
  delete env[ENV_AUDITAR_SHA];
  const pa = prologo(argv, env, io, plat);
  if (deps.esEjecutable) pa.esEjecutable = deps.esEjecutable;
  const modelos = new Modelos(env, io, pa.home, plat);
  const reparto = (deps.reparto ?? repartoProceso)(pa);
  const global = (k: keyof Globales, flag: string, args: string[]) => {
    const f = deps.globales?.[k];
    return f ? f(args, pa) : noPortado(pa, `pa ${flag}`);
  };

  const a0 = argv[0] ?? "";
  if (a0 in GLOBALES) return global(GLOBALES[a0]!, a0, SIN_ARGS.has(a0) ? [] : argv.slice(1));
  switch (a0) {
    case "--brief":
      io.out(`${BRIEF_PLANTILLA.join("\n")}\n`);
      return 0;
    case "--plan": {
      // `pa --plan max|pro`: lo corre el jefe cuando el dueño cambió de suscripción. Sin argumento dice el vigente.
      if (!argv[1]) {
        io.out(`plan: ${pa.plan}\n`);
        return 0;
      }
      const sub = argv[1].toLowerCase();
      if (sub === "ritmo") return cmdRitmo(pa, argv.slice(2), io);
      if (["ausente", "presente", "ahorrar", "ahorro", "gastar", "normal", "gastar-hoy", "ahorrar-hoy", "ver", "borrar"].includes(sub)) {
        if (!reparto.ejecutable()) {
          io.err(`pa: no encuentro ${reparto.ruta}.\n`);
          return 1;
        }
        const rc = reparto.plan(sub, argv.slice(2));
        const ritmo = sub === "ver" && argv.length === 2 ? textoRitmo(planDePa(pa)) : "";
        if (ritmo) io.out(`${ritmo}\n`);
        return rc;
      }
      if (sub === "pro" || sub === "max") {
        writeFileSync(path.join(pa.state, "plan"), `${sub}\n`);
        io.out(
          `pa: plan ${sub} guardado en ${path.join(pa.state, "plan")}${sub === "pro" ? " (modo ahorro: opus effort medium, tope de turnos hasta 100)" : " (opus con el effort de settings, tope de turnos por tipo: 30 a 120)"}.\n`,
        );
        if (env.PA_PLAN && env.PA_PLAN.toLowerCase() !== sub) io.err(`pa: ojo, PA_PLAN=${env.PA_PLAN} en este entorno le gana al archivo.\n`);
        return 0;
      }
      io.err("uso: pa --plan [pro|max] | ausente <fecha>[,..] | ahorrar|gastar [hoy|<fecha>|reinicio] | normal | ver | borrar\n");
      return 2;
    }
    case "--rubrica":
      return cmdRubrica(argv.slice(1), modelos, io);
    case "--sesion":
      return cmdSesion(pa, argv.slice(1));
    case "--nota":
      if (!argv[1]) {
        io.err(`uso: pa --nota "<texto>"  (pedido de ${nombreDueno(env, pa.home, pa.plat)}, decisión, qué sigue)\n`);
        return 2;
      }
      anotar(pa, argv[1]);
      io.out("pa: anotado.\n");
      return 0;
    case "--version":
      io.out(`pa ${version()}\n`);
      return 0;
    case "-h":
    case "--help":
    case "--ayuda":
      io.out(`${AYUDA.join("\n")}\n`);
      return 0;
  }

  if (argv.length < 1) {
    io.err('uso: pa <proyecto> "<tarea>"  |  pa --estado  |  pa --esperar <proyecto>\n');
    return 2;
  }
  const proyecto = argv[0]!;
  const rutaOSalir = prepararRuta(pa, proyecto);
  let args = argv.slice(1);
  // Forma documentada `pa <proyecto> --revertir|--parar|--archivar <id>`: resuelven el proyecto por el id.
  if (["--revertir", "--parar", "--archivar"].includes(args[0] ?? "")) return global(GLOBALES[args[0]!]!, args[0]!, args.slice(1));

  // Lo que le queda a una corrida --async de su lista -m (lo pasa el padre; no se hereda a los procesos del worker).
  const fbResto = env.PA_FALLBACK_RESTO ?? "";
  delete env.PA_FALLBACK_RESTO;
  const dueno = nombreDueno(env, pa.home, pa.plat);
  const esc = escanear(args, env, dueno);
  // --espejo se mueve una sola vez, antes de cualquier intento de -m a,b,c (los intentos reciben la ruta ya movida).
  if (esc.esp >= 0) {
    args = [...args];
    args[esc.esp] = colocarEspejo(pa, rutaOSalir, args[esc.esp]!);
  }
  if (esc.ti >= 0 && !legible(args[esc.ti]!)) {
    io.err(`pa: --test-inline '${args[esc.ti]}' no se puede leer.\n`);
    return 2;
  }
  if (esc.m >= 0 && args[esc.m]!.includes(",")) {
    const relanzar = deps.relanzar;
    return correrLista(args, esc, modelos, io, {
      env,
      enfriado: (m) => reparto.enfriado(m),
      intento: (a, resto) => (relanzar ? relanzar([proyecto, ...a], { PA_FALLBACK_RESTO: resto }) : noPortado(pa, "relanzar pa (-m a,b,c)")),
    });
  }

  const o = parsearOpciones(args, opcionesIniciales(proyecto, env, pa.plan), { env, io, dueno, anotar: (t) => anotar(pa, t) });
  const l = llamadaDe(o);
  if (pedidosHeredados) l.pedidos = pedidosHeredados;
  l.fbResto = fbResto;
  // Modo Objetivo: un bucle de intentos (cada uno es un `pa` entero) con su verificador; no pasa por la política de este proceso.
  // Con --rubrica el tipo lo pone cada intento, que es quien resuelve la fila.
  if (l.objetivo && !l.rubrica) exigirTipo(l, pa, `${l.objetivo}\n${l.tarea}`);
  if (l.objetivo) return correrObjetivo(l, pa, fijarProyecto(pa, rutaOSalir()), { relanzar: deps.relanzar, reparto, ...deps.objetivo });
  const motores = (typeof deps.motores === "function" ? deps.motores(pa) : deps.motores) ?? {};
  const sinMotor = (que: string) => async () => {
    salir(noPortado(pa, que));
    return "";
  };
  const depsPol: DepsPolitica = {
    modelos,
    reparto,
    cuentas: (deps.cuentas ?? cuentasProceso)(pa),
    motores: {
      chequearGemini: motores.chequearGemini ?? sinMotor("el chequeo de agy"),
      chequearCodex: motores.chequearCodex ?? sinMotor("el chequeo de codex"),
      chequearGrok: motores.chequearGrok ?? sinMotor("el chequeo de grok"),
      chequearDsh: motores.chequearDsh ?? sinMotor("el chequeo de dsh/opencode"),
      estadoLocal: motores.estadoLocal ?? sinMotor("el chequeo del servidor local"),
    },
    proyectoRuta: (p) => {
      try {
        const r = resolverProyecto(p, env);
        return r.ok ? r.ruta : null;
      } catch {
        return null;
      }
    },
    claudeEnPath: () => resolverClaude(env, pa.home, pa.esEjecutable ?? ((f) => esEjecutable(f, plat)), plat) !== "claude",
    claudeConSesion: deps.claudeConSesion ?? (() => Boolean(env.ANTHROPIC_API_KEY || env.CLAUDE_CODE_OAUTH_TOKEN) || haySesionClaude(env.CLAUDE_CONFIG_DIR || path.join(pa.home, ".claude"))),
  };
  // Un proyecto que no existe se dice antes que lo que falte en la llamada (p. ej. --tipo): si no, hacen falta dos intentos.
  if (l.lanza) rutaOSalir();
  const effortDado = l.esfuerzoPedido; // la política lo borra cuando el esfuerzo pasa al nombre del modelo
  l.auditarSha = auditadoPorElPadre;
  l.pedido = { m: l.modelo, exacto: l.exacto, effort: effortDado, envEffort: env.PA_EFFORT ?? null };
  // El hijo de --async que esperó por el ritmo de 5 h (ritmo.ts) elige como un lanzamiento nuevo: la política corre como en el padre.
  const eligeDeNuevo = Boolean(env.PA_ASYNC && env.PA_RITMO_ESPERO);
  if (eligeDeNuevo) delete env.PA_ASYNC;
  try {
    await aplicarPolitica(l, pa, depsPol);
  } finally {
    if (eligeDeNuevo) env.PA_ASYNC = "1";
  }
  if (eligeDeNuevo) {
    // lo que el padre le pasaría al hijo por el entorno
    l.async = false;
    l.esperaHasta = env.PA_ESPERA_HASTA ?? "";
    l.esperaMotivo = env.PA_ESPERA_MOTIVO ?? "";
    l.esperaTipo = env.PA_ESPERA_TIPO ?? "";
    l.repartoEsperar = Boolean(env.PA_REPARTO_ESPERAR);
    for (const k of ["PA_ESPERA_HASTA", "PA_ESPERA_MOTIVO", "PA_ESPERA_TIPO", "PA_REPARTO_ESPERAR", "PA_CREDITOS_CLAUDE"]) delete env[k];
  }
  if (entradaHijo)
    l.reelegir = (esperado, oir) => {
      const r = relanzamiento(argv, entradaHijo, esperado);
      return correrPa(r.argv, r.env, { ...io, err: (s) => (oir(s), io.err(s)) }, deps);
    };
  // Un líder de agy (Gemini) corta lo que sigue vivo al terminar la llamada de su herramienta de comandos o el turno: un worker en primer plano
  // moría con `error: interrupted` a los 3 min. Desde ahí todo worker sale `--async` (el aviso de Trama le dice al líder cuándo terminó).
  if (liderAgy(env) && l.lanza && !l.leer && !l.actualizar && !l.async && !env.PA_ASYNC) {
    l.async = true;
    io.err("pa: tu líder corre dentro de agy, que corta lo que sigue vivo al terminar la llamada o el turno: el worker sale en background (--async). Traé el resultado con pa --esperar.\n");
  }

  const p = fijarProyecto(pa, rutaOSalir());
  const dp = (k: keyof DeProyectoTodos, que: string) => {
    const f = deps.proyecto?.[k];
    return f ? f(l, pa, p) : noPortado(pa, que);
  };
  if (l.matar) return dp("matar", "pa <proyecto> --matar");
  if (l.integrar) return dp("integrar", "pa <proyecto> --integrar");
  if (l.noIntegrar) return dp("noIntegrar", "pa <proyecto> --no-integrar");
  if (l.descartar) return dp("descartar", "pa <proyecto> --descartar");
  if (l.ramas) return dp("ramas", "pa <proyecto> --ramas");
  if (l.ramasPodar) return dp("ramasPodar", "pa <proyecto> --ramas-podar");
  if (l.instalado) return dp("instalado", "pa <proyecto> --instalado");
  if (l.agentsMd) return dp("agentsMd", "pa <proyecto> --agents-md");
  if (l.unificarMd) return dp("unificarMd", "pa <proyecto> --unificar-md");
  if (l.aplicar) {
    io.err("pa: --aplicar va con --unificar-md: pa <proy> --unificar-md --aplicar\n");
    return 2;
  }
  if (l.leccion) return dp("leccion", "pa <proyecto> --leccion");
  if (l.lecciones) return dp("lecciones", "pa <proyecto> --lecciones");
  if (l.leccionesPodar) return dp("leccionesPodar", "pa <proyecto> --lecciones-podar");
  if (l.olvidar) {
    rmSync(p.sfile, { force: true });
    io.out(`pa: sesión de '${p.slug}' descartada.\n`);
    return 0;
  }

  if (l.baseRama && (await git(["-C", p.ruta, "rev-parse", "-q", "--verify", `refs/heads/${l.baseRama}^{commit}`], { env })).codigo !== 0) {
    io.err(`pa: no existe la rama local '${l.baseRama}' en '${p.slug}' (--base). No lancé nada.\n`);
    return 2;
  }

  if (l.actualizar) {
    if (l.seguir || l.leer || l.aca) {
      io.err("pa: --actualizar no va con --seguir, --leer ni --aca: es una corrida limpia sobre la rama de esa corrida.\n");
      return 2;
    }
    const c = path.join(p.dir, `${l.actualizar}.corrida`);
    const rama = leerCampo(c, "rama");
    if (!legible(c) || !rama) {
      io.err(`pa: no hay una corrida '${l.actualizar}' de '${p.slug}' con rama propia (falta ${c} o corrió en el tree principal).\n`);
      return 2;
    }
    if ((await git(["-C", p.ruta, "rev-parse", "-q", "--verify", `refs/heads/${rama}`], { env })).codigo !== 0) {
      io.err(`pa: la rama ${rama} ya no existe (¿integrada o descartada?).\n`);
      return 2;
    }
  } else if (l.seguirCon) {
    // --seguir-con <modelo> --id <id>: el resumen de esa corrida es la tarea (el pedido extra va al final); el puesto y la rama, los suyos
    const r = await armarSeguirCon(pa, p, l.runId, l.seguirCon, l.tarea);
    if (!r.ok) {
      io.err(r.mensaje);
      return r.codigo;
    }
    // La política ya resolvió el alias de modelos.json en `localModelo`: puede llevar a un `…-cloud`.
    const secreto = secretoDelResumen(l.motor, l.modelo, r.tarea, l.localModelo ?? "");
    if (secreto) {
      io.err(`pa: no lanzo '${l.modelo}': ${secreto} (no se manda a otra empresa). Seguí con un modelo de Claude o un local.\n`);
      return 96;
    }
    if (r.aviso) io.err(r.aviso);
    l.tarea = r.tarea;
    l.pedidos = r.pedidos;
    l.retomaDe = l.runId;
  } else if (l.auditar) {
    if (!deps.auditar) return noPortado(pa, "pa <proyecto> --auditar");
    l.tarea = await deps.auditar(l, pa, p);
  } else if (!l.tarea) {
    io.err("pa: falta la tarea.\n");
    return 2;
  }

  // Avisos al jefe (stderr, nunca bloquean): brief incompleto y modelo de poca inteligencia. No los repite el hijo de --async.
  const calidad = l.lanza && !l.leer ? await modeloFlojo(pa, depsPol, l.modelo) : null;
  l.flojo = calidad !== null;
  const muertas = l.lanza && !env.PA_ASYNC ? avisoMuertasEnCola(pa) : "";
  if (muertas) io.err(muertas);
  // Un `--seguir` conserva el modelo de su corrida: ahí el modo no elige nada.
  if (l.lanza && !l.seguir && !l.seguirCon && !l.retomaDe && !l.actualizar && !env.PA_ASYNC)
    io.err(await avisoModo(pa, reparto, { tipo: l.tipo || (l.leer ? "lectura" : "codigo-acotado"), modeloDado: l.modeloPedido, effortDado, modelo: l.modelo, effort: l.esfuerzo, cuenta: l.cuenta }));
  if (l.lanza && !l.leer && !l.actualizar && !env.PA_ASYNC) {
    if (!l.seguir && !l.retomaDe) {
      avisarBrief(io, l.tarea, (n) => Boolean(enPath(/[/\\]/.test(n) ? path.resolve(p.ruta, n) : n, [], env, pa.plat)));
      avisarTamano(io, l.tarea, l.tipo ?? "", l.indivisible);
    }
    const perfil = modoDePa(pa) === "ahorrar" ? "ahorro" : perfilDeReparto(pa);
    if (!l.seguir && !l.retomaDe && (perfil === "ahorro" || perfil === "agresivo")) io.err(avisoPerfilAhorro(perfil));
    const opus = avisoOpusAMano(l.modeloPedido, l.tipo ?? "", { seguir: l.seguir, seguirCon: l.seguirCon, actualizar: l.actualizar });
    if (opus && !l.retomaDe) io.err(opus);
    if (!l.seguir && !l.seguirCon && !l.retomaDe) io.err(avisoCaroAMano(pa, l.modeloPedido, l.tipo));
    if (calidad !== null)
      io.err(
        `pa: aviso: '${l.modelo}' tiene inteligencia ${calidad} (< ${env.PA_CALIDAD_BAJA || "46"}, reparto --tabla): dale pasos numerados, comandos explícitos, un solo archivo o área, y partí lo grande en varias tareas. El worker recibe además la consigna de trabajar en pasos chicos y verificar tras cada cambio.\n`,
      );
  }
  return dp("lanzar", "lanzar un worker");
}

/** ¿`pa` lo llamó el líder de Gemini (agy-puente.ts pone `TRAMA_LIDER_AGY=1` en el entorno de agy)? */
export const liderAgy = (env: Env): boolean => env.TRAMA_LIDER_AGY === "1";

/** `D` del bash, para los módulos de las otras etapas. */
export const D = (pa: Pa, t: string) => conDueno(t, pa.env, pa.home);
