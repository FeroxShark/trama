// Uso del plan y líderes: lo que `statusline-espejo.sh` deja en
// `$PA_STATE/statusline/<session_id>.json` (uno por sesión jefe). Es la única
// lectura directa del estado de `pa` que hace la app (ver "Contrato" en
// CLAUDE.md). El uso sale además del stream de los líderes de la app, que no
// tienen statusline (electron/uso.ts). Los líderes son las sesiones interactivas vivas de Claude Code
// (`~/.claude/sessions/<pid>.json`) y los de la app (lider.ts, `lideres.json`);
// el statusline les pone modelo y caché.
// Node puro: se prueba desde la terminal.
import { readdir, readFile, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { actividadApp } from "./actividad-lider.ts";
import { cacheDe } from "./cache.ts";
import { textoT } from "./errores.ts";
import { ESTADO, escribirAtomico, PA_STATE } from "./pa.js";
import { lideresApp, preguntasChat, procDe, transcriptDe, transcriptDsh, transcriptFamilia, transcriptGemini, transcriptOpencode,
  transcriptCodex, transcriptGrok, transcriptPorDefecto, usoVisto } from "./lider.js";
import { claseDeModelo, familiaDeModelo } from "./modelos-config.js";
import { localDe } from "./locales.js";
import { real, registro, rutasDeBarra, vivosDe, type Proyecto } from "./registro.js";
import { sesiones, type Sesion } from "./sesiones.js";
import { nombreDePedidos } from "./nombre-corto.js";
import { generadorDeNombres } from "./nombre-modelo.ts";
import { nombresChats, titulosFijos } from "./titulo-fijo.js";
import { claveRuta } from "./proyectos-auto.js";
import { creadoEn, nombresDe, proyectoEnTexto, proyectoPorUso, temaDe, tituloDeRama } from "./tema.js";
import { hayClaves, leerClavesSync } from "./claves.ts";
import { cuposActuales, cuposLeyendo, lecturaClaudeDeCupos, type Reinicios, type SuscripcionCupo } from "./cupos.js";
import { modelosNim, TOPE_NIM_MIN } from "./nvidia-nim.ts";
import { marcasOpencode } from "./opencode-agotado.js";
import { hayOpencode, planOpencode } from "./opencode.js";
import { cargarTablaGo, esPlanGo } from "./opencode-go.js";
import { cuentasOpencode, leerPedidos, marcasDeCuenta, sinOpencodeDeReparto, suscripcionNvidia, suscripcionOpencode } from "./opencode-pedidos.js";
import { deStatusline, esCuentaDeSiempre, usoDe, type Ventana, type VentanaModelo } from "./uso.ts";
import { verCaidos, type Caido } from "./vigia.js";
import { silencio } from "./log.js";

export { SESIONES } from "./sesiones.js";
export const DIR = path.join(PA_STATE, "statusline");
const VERSION = 1;
/** Para las barras de uso sólo cuentan los statusline de las últimas 6 h. */
const VIVO_S = 6 * 3600;
const GENERAL = "general";

type Uso =
  | (Reinicios & { version: 1; ts: number; five_hour: Ventana | null; seven_day: Ventana | null; por_modelo?: VentanaModelo[]; suscripciones?: SuscripcionCupo[] })
  | { version: number; error: string };
type Lider = {
  id: string;
  nombre: string;
  proyecto: string;
  titulo: string;
  actividad: number;
  /** Cuándo se creó la conversación (`creadoEn`): su lugar en la barra, que no cambia con la actividad. */
  creado: number;
  cache_ttl_s: number | null;
  /** Cuándo vence su caché (epoch s); `null`: no se sabe (nunca se lo afirma vencido sin dato). */
  cache_vence: number | null;
  origen: "terminal" | "app";
  /** Se maneja desde el celular (Remote Control): `origen` es "terminal" (se lee nomás), con esta marca para pintarlo. */
  remota?: boolean;
  /** La carpeta de la sesión (para abrir sus rutas relativas); sin ella, no. */
  cwd?: string;
  /** El chat limpio en que siguió éste (chat-limpio.ts) y cuándo. */
  sigueEn?: { sid: string; ts: number };
  limpioNo?: number;
  pid: number | null;
  vivo: boolean;
  ocupado: boolean;
  /** Tiene un permiso o una pregunta sin contestar (`espera.ts` lo usa para saber que espera al usuario). */
  pide?: boolean;
  modelo: string | null;
  effort: string | null;
  /** Cuántos subagentes suyos corren (lo suma la ventana desde electron/subagentes.ts; el main no lo manda). */
  subagentes?: number;
  /** El modo de permisos de un líder de la app (los de la terminal no lo dicen). */
  modo?: string;
  /** La cuenta agregada de Claude con que corre un líder de la app (id de `cuentas.json`); sin ella, la de siempre. */
  cuenta?: string;
  /**
   * El proyecto (slug) que nombra su primer mensaje, si nombra uno (B20); si no, y sólo para un líder que arrancó en el home, el que
   * muestra lo que hizo: lanzó `pa <proyecto>` o editó casi todo ahí (`proyectoPorUso`). Nunca pisa lo movido a mano (`armarArbol`).
   */
  inferido: string | null;
  /** Lo mataron y nadie lo retomó: sin proceso y sin caja hasta que el usuario lo retome (`lider.retomar`). */
  caido?: "murio";
  /** Por qué murió, si se supo (lo que dijo su proceso o por qué no se pudo levantar). */
  motivo?: string;
};
/**
 * `analista`: el chat de Ramas (B22), aparte para que no se mezcle con los líderes de la barra.
 * `caidos`: los líderes de terminal que murieron sin cerrar (vigia.ts). Todos van además en
 * `lideres` (con `caido`), para retomarlos; los de más de un día la barra los pliega en "Dormidos".
 */
export type Statusline = {
  uso: Uso | null;
  lideres: { version: number; lideres: Lider[]; analista?: Lider | null; caidos?: Caido[] };
};

const UNIDAD: Record<string, number> = { s: 1, m: 60, h: 3600 };

/** "1h" → 3600, "5m" → 300. */
function ttl(s: unknown): number | null {
  const m = String(s ?? "").match(/^(\d+)([smh])$/);
  return m ? Number(m[1]) * UNIDAD[m[2]] : null;
}

/** Lo que el statusline de una sesión dice de su caché (`cacheDe`). */
const cacheSl = (a: any) =>
  a ? { ttl: ttl(a.prompt_cache?.ttl), vence: typeof a.prompt_cache?.expires_at === "number" ? a.prompt_cache.expires_at : null } : null;

/** "claude-opus-5-5[1m]" → "Opus 5.5". Lo que no reconoce queda como vino (vacío: el renderer pone "Sesión jefe"). */
export function modeloLindo(m: string): string {
  const x = m.match(/^claude-([a-z]+)-(\d+)-(\d+)/);
  return x ? `${x[1][0].toUpperCase()}${x[1].slice(1)} ${x[2]}.${x[3]}` : m;
}

/** La carpeta de Shark (el asistente de voz): `$SHARK_HOME`. Su sesión jefe corre ahí. Sin la variable no hay nada marcado como Shark. */
const SHARK_HOME = process.env.SHARK_HOME || null;
/** `{ shark: true }` si el cwd es el de Shark (o algo adentro); si no, nada. */
/** La carpeta del líder para la interfaz (abre las carpetas relativas que nombra el chat); vacía o sin venir, nada. */
const cwdDe = (cwd: string | null | undefined): { cwd?: string } => (cwd ? { cwd } : {});

async function sharkDe(cwd: string | null | undefined): Promise<{ shark?: true }> {
  if (!cwd || !SHARK_HOME) return {};
  const dentro = (c: string, r: string) => c === r || c.startsWith(r + "/");
  return dentro(cwd, SHARK_HOME) || dentro(await real(cwd), await real(SHARK_HOME)) ? { shark: true } : {};
}

function proyectoDe(cwd: string, rutas: [string, string][]): string {
  for (const [r, nombre] of rutas) if (cwd === r || cwd.startsWith(r + "/")) return nombre;
  return GENERAL;
}

/** El slug del proyecto vivo donde corre (él o una subcarpeta); `regs` viene con la ruta más larga primero. */
function proyectoVivoDe(cwd: string, regs: Proyecto[]): string | null {
  const c = claveRuta(cwd);
  return regs.find((p) => c === claveRuta(p.ruta) || c.startsWith(claveRuta(p.ruta) + path.sep))?.slug ?? null;
}

/**
 * Las sesiones que son líderes: las interactivas de una terminal y las de
 * la app (también `-p`, como los workers de `pa`, que entran por el SDK:
 * `entrypoint: "sdk-cli"`). `caidos`: los de terminal que murieron sin cerrar.
 */
async function lideresVivos(app: Set<string>, ahora: number): Promise<{ vivos: Sesion[]; caidos: Caido[] }> {
  const { vivas, muertas } = await sesiones();
  const vivos: Sesion[] = [];
  for (const s of vivas) {
    if (s.kind !== "interactive") continue;
    // Una remota (el celular) cuenta desde su primer mensaje: los servicios dejan sesiones vacías abiertas. Las muertas nunca son caídas (sdk-cli).
    if (s.entrypoint !== "sdk-cli" || app.has(s.id) || (s.remota && (await conMensajes(s)))) vivos.push(s);
  }
  const terminal = muertas.filter((s) => s.kind === "interactive" && s.entrypoint !== "sdk-cli");
  return { vivos, caidos: await caidosDe(terminal, new Set(vivos.map((s) => s.id)), ahora) };
}

/** Una remota tiene mensajes si su transcript existe y no está vacío. */
async function conMensajes(s: Sesion): Promise<boolean> {
  const f = await transcriptDe(s.id, s.cwd || undefined).catch(() => null);
  if (!f) return false;
  return ((await stat(f).catch(() => null))?.size ?? 0) > 0;
}

const CAIDOS = path.join(ESTADO, "caidos.json");
let caidos: Caido[] | null = null;

/** Los caídos de ahora (`verCaidos`), con `caidos.json` al día: el archivo de la sesión dura poco. */
async function caidosDe(muertas: Sesion[], vivas: Set<string>, ahora: number): Promise<Caido[]> {
  if (!caidos) {
    const g = await readFile(CAIDOS, "utf8").then((t) => JSON.parse(t), () => null);
    caidos =
      g?.version === VERSION && Array.isArray(g.caidos)
        ? g.caidos.filter((c: any) => typeof c?.id === "string" && typeof c.nombre === "string" && typeof c.ts === "number")
        : [];
  }
  const r = verCaidos(caidos!, muertas, vivas, ahora);
  if (r.cambio) {
    caidos = r.caidos;
    await escribirAtomico(CAIDOS, JSON.stringify({ version: VERSION, caidos })).catch(silencio("statusline"));
  }
  return caidos!;
}

const nombrar = generadorDeNombres(titulosFijos);

/** El chat limpio en que siguió, para el enlace, y si se descartó la oferta. */
const enlacesDe = (g: { sigueEn?: { sid: string; ts: number }; limpioNo?: number } | undefined) => ({ ...(g?.sigueEn ? { sigueEn: g.sigueEn } : {}), ...(g?.limpioNo !== undefined ? { limpioNo: g.limpioNo } : {}) });

/**
 * El título y el proyecto que nombra un líder, de su transcript (electron/tema.ts):
 * el de uno de la app está en el home (`null`); el de uno de la terminal, o de uno
 * que se retomó desde la app, en su `cwd`.
 */
async function deQueTrata(sid: string, cwd: string | null, sesion: string, regs: Proyecto[], home: string, origen?: { titulo: string; limpio?: true }, modelo?: string | null) {
  // Un líder de Gemini (o de dsh) no escribe en `~/.claude/projects`: su puente guarda el transcript en `$HILOS_STATE/gemini/` (agy-puente.ts) o `$HILOS_STATE/dsh/` (dsh-puente.ts).
  // `modelo`: el de con que empezó la conversación (si cambió de motor, el título sale del primer transcript, no del último).
  const clase = modelo ? claseDeModelo(modelo) : "claude";
  const archivo = cwd === null ? (clase === "gemini" ? transcriptGemini(sid) : clase === "dsh" ? transcriptDsh(sid) : clase === "opencode" ? transcriptOpencode(sid) : clase === "codex" ? transcriptCodex(sid) : clase === "grok" ? transcriptGrok(sid) : transcriptPorDefecto(sid)) : (await transcriptFamilia(sid, familiaDeModelo(modelo ?? "claude"), cwd).catch(() => null)) ?? (await transcriptDe(sid, cwd).catch(() => null));
  const t = await temaDe(sid, archivo);
  // La «tarea corta» del primer pedido que sirva (nombre-corto.ts); lo ya fijado no se recalcula (titulo-estable.ts).
  const proyectos = regs.flatMap(nombresDe);
  const corto = nombreDePedidos(t.pedidos ?? [], proyectos);
  // El renombre hecho desde Trama sale del motor: así se ve igual en la otra máquina, que no lee nuestro `nombres.json`.
  const aMano = (await nombresChats.leer()).titulos[sid];
  const titulo = aMano || (await titulosFijos.titulo(sid, t, sesion, corto));
  // El nombre lo escribe un modelo barato, una vez y sin esperarlo (nombre-modelo.ts). Lo de un líder local no sale de la máquina.
  if (!aMano && clase !== "ollama" && !(modelo && localDe(modelo))) void nombrar(sid, t.pedidos ?? [], t.respuesta, proyectos);
  // Correr en la carpeta de un proyecto vale más que lo que nombre el texto; lo movido a mano lo pisa después (`armarArbol`).
  const deCwd = cwd ? proyectoVivoDe(await real(cwd), regs) : null;
  return { nombre: aMano || tituloDeRama(titulo, origen?.limpio ? undefined : origen), inferido: deCwd ?? (t.primero ? proyectoEnTexto(t.primero, regs, home) : null) ?? (cwd === null || cwd === home ? proyectoPorUso(t.usos, regs, home) : null), creado: t.creado };
}


/**
 * Lee los statusline (async; los viejos se descartan por mtime sin abrirlos)
 * y las sesiones vivas. Las barras salen de lo más nuevo que se sepa de cada
 * ventana, entre los statusline y el stream de los líderes de la app (`usoDe`;
 * `uso: null` si no hay ninguna fuente); los líderes son las sesiones vivas, con el modelo y el
 * caché de su statusline si lo tienen.
 */
export async function leerStatusline(): Promise<Statusline> {
  const ahora = Date.now() / 1000;
  const app = await lideresApp();
  const [{ vivos: sesiones, caidos }, nombres] = await Promise.all([
    lideresVivos(new Set(app.map((g) => g.sid)), Math.floor(ahora)),
    readdir(DIR).then(
      (ns) => ns.filter((n) => n.endsWith(".json")),
      () => [] as string[],
    ),
  ]);
  const conMtime = (
    await Promise.all(
      nombres.map(async (n) => {
        const f = path.join(DIR, n);
        return stat(f).then(
          (s) => ({ f, id: n.slice(0, -5), mtime: s.mtimeMs / 1000 }),
          () => null,
        );
      }),
    )
  ).filter((x) => x !== null);
  // El más nuevo siempre (de ahí salen las barras), los de las últimas 6 h y los de los líderes vivos o caídos.
  const vivas = new Set(sesiones.map((s) => s.id));
  const deApp = new Map(app.map((g) => [g.sid, g]));
  const mostrados = caidos.filter((c) => !vivas.has(c.id) && !deApp.has(c.id));
  for (const c of mostrados) vivas.add(c.id);
  const nuevo = conMtime.length ? conMtime.reduce((a, b) => (b.mtime > a.mtime ? b : a)) : null;
  const leer = conMtime.filter((x) => x === nuevo || x.mtime > ahora - VIVO_S || vivas.has(x.id));
  const archivos = (
    await Promise.all(leer.map(({ f }) => readFile(f, "utf8").then((t) => JSON.parse(t), () => null)))
  ).filter((a) => a !== null);

  const rara = archivos.find((a) => a.version !== VERSION);
  if (rara) {
    const error = textoT("main.statuslineVersion", { v: String(rara.version) });
    return { uso: { version: Number(rara.version), error }, lideres: { version: Number(rara.version), lideres: [] } };
  }

  archivos.sort((a, b) => (b.ts ?? 0) - (a.ts ?? 0));
  // Para el uso, el más nuevo y los de las últimas 6 h: el de un líder vivo de hace días se lee por su caché, no por esto.
  const recientes = archivos.filter((a, i) => i === 0 || (a.ts ?? 0) > ahora - VIVO_S);
  const visto = await usoVisto();
  const cupos = cuposActuales();
  const tsCupos = cupos ? Math.round(cupos.ts / 1000) : 0;
  const lecturaCupos = lecturaClaudeDeCupos(cupos?.claude, tsCupos);
  // OpenCode, como un proveedor más: con `opencode` instalado (o un plan Go elegido, o algo agotado) va su fila, con los pedidos que contó Trama
  // (los gratis comparten uno; con Go, cada modelo contra su tope de go-topes.json) y las marcas de los 429 (electron/opencode-pedidos.ts).
  // Cada cuenta agregada de OpenCode (CLI `cuentas`) va en su fila, con su plan, sus pedidos y sus marcas (`@<cuenta>`), como las de Claude o Google.
  const marcas = marcasOpencode();
  const plan = planOpencode();
  const otrasOc = cuentasOpencode();
  const deSiempre = marcasDeCuenta(marcas, null);
  const conOpencode = hayOpencode() || esPlanGo(plan) || otrasOc.length > 0 || Object.keys(marcas).length > 0;
  const pedidosOc = conOpencode ? leerPedidos() : [];
  const tablaOc = conOpencode && (esPlanGo(plan) || otrasOc.some((c) => esPlanGo(c.plan))) ? cargarTablaGo() : null;
  const nim = suscripcionNvidia({ hayClave: hayClaves(leerClavesSync()).NVIDIA_API_KEY, modelos: modelosNim(), tope: TOPE_NIM_MIN, pedidos: leerPedidos(), ahoraMs: ahora * 1000 });
  const suscripciones: SuscripcionCupo[] = [
    // La fila de OpenCode la arma Trama (suscripcionOpencode: sus pedidos, su plan, sus marcas). `reparto --cupos` también lista una, vacía y "sin lectura de
    // cupo" (no reparte OpenCode): si pasaban las dos, la barra mostraba OpenCode dos veces y, al contar dos del mismo proveedor, las rotulaba «principal».
    ...sinOpencodeDeReparto(cupos?.suscripciones ?? []),
    ...(conOpencode
      ? [
          suscripcionOpencode({ plan, tabla: tablaOc, pedidos: pedidosOc, ...deSiempre, ahoraMs: ahora * 1000 }),
          ...otrasOc.map((c) => suscripcionOpencode({ cuenta: { id: c.id, nombre: c.nombre }, plan: c.plan ?? "gratis", tabla: tablaOc, pedidos: pedidosOc, ...marcasDeCuenta(marcas, c.id), ahoraMs: ahora * 1000 })),
        ]
      : []),
    // NVIDIA NIM (gratis, con clave propia): su grupo con el tope por minuto, sólo si hay clave y algún modelo prendido.
    ...(nim ? [nim] : []),
  ];
  const leyendo = cuposLeyendo();
  const hayOtras = suscripciones.length > 0;
  const hayFuentes = recientes.length > 0 || !!visto || !!lecturaCupos || hayOtras;
  const baseUso = usoDe([...recientes.filter((a) => esCuentaDeSiempre(a, os.homedir())).map(deStatusline), visto, lecturaCupos], ahora);
  const uso: Uso | null =
    hayFuentes || leyendo
      ? {
          version: 1,
          ...baseUso,
          ts: baseUso.ts || tsCupos || (hayFuentes ? Math.floor(ahora) : 0),
          ...(hayOtras ? { suscripciones } : {}),
          ...(cupos?.claude?.regalo ? { regalo: cupos.claude.regalo } : {}),
          ...(cupos?.claude?.guardados ? { guardados: cupos.claude.guardados } : {}),
          ...(cupos?.claudeNombre ? { claudeNombre: cupos.claudeNombre } : {}),
          ...(leyendo ? { leyendo: true } : {}),
        }
      : null;

  const porSesion = new Map<string, any>();
  for (const a of archivos) if (typeof a.session_id === "string" && !porSesion.has(a.session_id)) porSesion.set(a.session_id, a);
  // Ruta real → nombre en `pa`, del registry. La más larga primero (proyectos anidados).
  const todosRegs = await registro();
  // Para ubicar un cwd: un retirado con reemplazo cae en la carpeta del reemplazo. Para inferir de qué trata un chat: sin retirados.
  const rutas = rutasDeBarra(todosRegs);
  const regs = vivosDe(todosRegs);
  const lideres: Lider[] = [];
  const home = await real(os.homedir());
  const casa = proyectoDe(home, rutas);
  for (const s of sesiones) {
    const a = porSesion.get(s.id);
    const g = deApp.get(s.id);
    const p = procDe(s.id);
    // De la app sólo si el proceso es suyo: si no, está abierto en otro lado y se lee nomás.
    const mia = g && p?.pid != null;
    const modelo = mia ? g.modelo : a?.modelo ? String(a.modelo).replace(/\[.*\]$/, "") : null;
    const t = await deQueTrata(s.id, g ? (g.cwd ?? null) : s.cwd, s.puesto || g?.nombre || "", regs, home, g?.origen, g?.cambios?.[0]?.de ?? g?.modelo);
    lideres.push({
      id: s.id,
      nombre: t.nombre || modeloLindo(String(a?.modelo ?? "")),
      // La de su cwd; la barra la corrige con el proyecto de sus workers.
      proyecto: s.cwd ? proyectoDe(await real(s.cwd), rutas) : GENERAL,
      titulo: modeloLindo(modelo ?? ""),
      // Uno de la app: su último turno real. Que se haya levantado el proceso (`--resume`, un statusline por arrancar) no cuenta (actividad-lider.ts).
      actividad: mia
        ? actividadApp({ ultimo: g.ultimo, creado: g.creado, enCurso: p.ocupado || p.pide, delProceso: [s.actividad, typeof a?.ts === "number" ? a.ts : 0] })
        : Math.max(s.actividad, g?.ultimo ?? 0, typeof a?.ts === "number" ? a.ts : 0),
      creado: creadoEn(t.creado, g?.creado, s.inicio, s.actividad),
      // El statusline de uno que se trajo a la app quedó viejo: vale lo último que se vio, de cualquiera de los dos.
      ...cacheDe(cacheSl(a), g ? { ultimo: g.ultimo, pedido: p?.pedido ?? 0, ttl: g.cache_ttl_s } : null, modelo),
      origen: mia ? "app" : "terminal",
      // Una sesión de la app sigue siendo `app`, aunque también tenga el puente.
      ...(s.remota && !mia ? { remota: true } : {}),
      pid: s.pid,
      vivo: true,
      ocupado: mia ? p.ocupado : s.status === "busy",
      pide: mia ? p.pide : s.pide,
      modelo,
      effort: mia ? g.effort : null,
      ...(mia ? { modo: g.modo, ...(g.cuenta ? { cuenta: g.cuenta } : {}), ...(g.ultracode ? { ultracode: true } : {}), ...(g.fast ? { fast: true } : {}), ...(g.ausencia ? { ausencia: g.ausencia } : {}) } : {}),
      ...enlacesDe(g),
      inferido: t.inferido,
      ...(await sharkDe((g ? (g.cwd ?? null) : s.cwd))),
      ...cwdDe(g ? g.cwd : s.cwd),
    });
    deApp.delete(s.id);
  }
  // Los de la app sin proceso (trama se reinició o salieron): se retoman con `--resume`.
  for (const g of deApp.values()) {
    const p = procDe(g.sid);
    const ultimo = Math.max(g.ultimo, g.creado);
    // Ninguno se esconde por viejo: la barra pliega los de más de una semana sin proceso en "Dormidos" (`MUERTO_S`, arbol.ts).
    const t = await deQueTrata(g.sid, g.cwd ?? null, g.nombre, regs, home, g.origen, g.modelo);
    lideres.push({
      id: g.sid,
      nombre: t.nombre,
      proyecto: g.cwd ? proyectoDe(await real(g.cwd), rutas) : casa,
      titulo: modeloLindo(g.modelo),
      actividad: ultimo,
      creado: creadoEn(t.creado, g.creado),
      ...cacheDe(cacheSl(porSesion.get(g.sid)), { ultimo: g.ultimo, pedido: p?.pedido ?? 0, ttl: g.cache_ttl_s }, g.modelo),
      origen: "app",
      pid: p?.pid ?? null,
      vivo: !!p,
      ocupado: p?.ocupado ?? false,
      pide: p?.pide ?? preguntasChat.haySueltas(g.sid),
      modelo: g.modelo,
      effort: g.effort,
      modo: g.modo,
      ...(g.cuenta ? { cuenta: g.cuenta } : {}),
      ...(g.ultracode ? { ultracode: true } : {}),
      ...(g.fast ? { fast: true } : {}), ...(g.ausencia ? { ausencia: g.ausencia } : {}),
      ...enlacesDe(g),
      inferido: t.inferido,
      ...(await sharkDe(g.cwd)),
      ...cwdDe(g.cwd),
      // Lo mataron (no lo cerró la app) y nadie lo retomó: Murió, con Retomar en vez de la caja.
      ...(g.murio && !p ? { caido: "murio" as const, ...(g.motivo ? { motivo: g.motivo } : {}), ...(g.otraCuenta ? { otraCuenta: g.otraCuenta } : {}) } : {}),
    });
  }
  // Los de terminal que mataron (OOM, kill -9): siguen en la barra para retomarlos desde acá.
  for (const c of mostrados) {
    const a = porSesion.get(c.id);
    const modelo = a?.modelo ? String(a.modelo).replace(/\[.*\]$/, "") : null;
    const t = await deQueTrata(c.id, c.cwd || home, c.puesto ?? "", regs, home);
    lideres.push({
      id: c.id,
      nombre: t.nombre || modeloLindo(String(a?.modelo ?? "")),
      proyecto: c.cwd ? proyectoDe(await real(c.cwd), rutas) : GENERAL,
      titulo: modeloLindo(modelo ?? ""),
      actividad: Math.max(c.actividad ?? 0, typeof a?.ts === "number" ? a.ts : 0) || c.ts,
      creado: creadoEn(t.creado, undefined, c.actividad, c.ts),
      ...cacheDe(cacheSl(a), null, modelo),
      origen: "terminal",
      pid: null,
      vivo: false,
      ocupado: false,
      modelo,
      effort: null,
      inferido: t.inferido,
      ...(await sharkDe(c.cwd)),
      ...cwdDe(c.cwd),
      caido: "murio",
    });
  }
  lideres.sort((a, b) => b.actividad - a.actividad);
  // El analista de Ramas: el más nuevo, fuera de la barra.
  const analistas = new Set(app.filter((g) => g.rol === "analista").map((g) => g.sid));
  const analista = lideres.find((l) => analistas.has(l.id)) ?? null;
  return { uso, lideres: { version: 1, lideres: lideres.filter((l) => !analistas.has(l.id)), analista, caidos } };
}
