// "Integrar solo lo seguro" (B22): cada lista nueva de `pa --hilos` se barre y
// lo seguro (seguro.ts) se integra con `pa <proy> --integrar <id> --tests` y
// `PA_AUTO=1` (así `pa` anota auto=1 en integradas.tsv, que lee salud.ts), de a una por proyecto
// (la misma cola que las acciones de Ramas). Si da 80 (conflicto con main), un
// `pa <proy> --actualizar <id> --async` y, cuando esa corrida termina (lo dice
// la lista siguiente: sin polling), un solo reintento. Un 75 (otra integración
// corriendo, a mano o de un líder) no es una falla: se vuelve a barrer al rato.
// Cualquier otro rc, o el segundo 80, queda para el analista con el error corto.
// Lo integrado solo y lo que falló se recuerda en `~/.local/state/hilos/auto.json`.
// La rama de un líder es de ese líder: sola entra sólo si está archivado o sin
// actividad desde hace más de 48 h (`estadosDe`). Lo frenado con `pa
// --no-integrar` no entra nunca, ni lo que quedó con la prueba del encargo en
// rojo hasta que otra corrida de la rama la deje en verde (`ramasEnRojo`).
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { frenoDe, RC_FRENADA } from "./cli/pa/freno.ts";
import { crearRegistroCierres } from "./historial-chats.ts";
import { lideresApp, procDe, transcriptDe } from "./lider.js";
import { leerPreferencias } from "./preferencias.js";
import { argvIntegrarPa, ENV, ESTADO, escribirAtomico, nombrePa, PA_STATE } from "./pa.js";
import { enCola, ejecutar } from "./paneles.js";
import { registro } from "./registro.js";
import { mientrasIntegra } from "./salud.js";
import {
  estadoLider, idLanzado, lideresPorRama, motivoAjena, motivoAlTerminar, motivoNoReintentar, ramasEnRojo, RC_CONFLICTO, RC_OCUPADO, RESUELTO, seguras, ultimasPorRama, vivo,
  type Contexto, type EstadoLider, type HiloSeguro,
} from "./seguro.js";
import { sesiones } from "./sesiones.js";
import { silencio } from "./log.js";

const ARCHIVO = path.join(ESTADO, "auto.json");
/** Cuántas integradas solas se recuerdan. */
const TOPE = 50;

type HiloAuto = HiloSeguro & { tarea?: string };

export type Integrada = { id: string; proyecto: string; tarea: string; ts: number };
export type Falla = { id: string; rama: string; proyecto: string; error: string; rc: number; ts: number };
export type EnCurso = { id: string; rama: string; fase: "integrando" | "actualizando" };

/** Lo que ve el panel de Ramas. */
export type EstadoAuto = { version: 1; prendido: boolean; enCurso: EnCurso[]; integradas: Integrada[]; fallas: Falla[] };

type Marcha = EnCurso & { proyecto: string; tarea: string; desde?: number; lanzada?: string | null };

type Guardado = { version: 1; integradas: Integrada[]; fallas: Falla[] };

let guardado: Guardado | null = null;
/** rama → lo que se está haciendo con ella; `desde`: cuándo se lanzó el `--actualizar`. */
const enCurso = new Map<string, Marcha>();
let avisar: (e: EstadoAuto) => void = () => {};
let prendido = true;

/** En bench y capturas no se toca nada. */
const apagado = () => !!(process.env.HILOS_BENCH || process.env.HILOS_CAPTURA || process.env.HILOS_CAPTURA_PNG);

async function leer(): Promise<Guardado> {
  if (guardado) return guardado;
  try {
    const j = JSON.parse(await readFile(ARCHIVO, "utf8"));
    guardado = {
      version: 1,
      integradas: j?.version === 1 && Array.isArray(j.integradas) ? j.integradas : [],
      fallas: j?.version === 1 && Array.isArray(j.fallas) ? j.fallas : [],
    };
  } catch {
    guardado = { version: 1, integradas: [], fallas: [] };
  }
  return guardado;
}

const guardar = () => (guardado ? escribirAtomico(ARCHIVO, JSON.stringify(guardado) + "\n").catch(silencio("autointegrar")) : Promise.resolve());

export async function estadoAuto(): Promise<EstadoAuto> {
  const g = await leer();
  prendido = (await leerPreferencias()).autoIntegrar !== false;
  return {
    version: 1,
    prendido: prendido && !apagado(),
    enCurso: [...enCurso.values()].map(({ id, rama, fase }) => ({ id, rama, fase })),
    integradas: g.integradas,
    fallas: g.fallas,
  };
}

const emitir = () => void estadoAuto().then(avisar, () => {});

/** Recibe cada cambio (para mandarlo al renderer). */
export function alCambiarAuto(fn: (e: EstadoAuto) => void) {
  avisar = fn;
}

/** El usuario prendió o apagó el toggle: si lo prendió, se barre la última lista. */
export function cambioPrendido() {
  emitir();
  if (ultimaLista) void barrer(ultimaLista);
}

let ultimaLista: HiloAuto[] | null = null;
/** Lo que se supo del registro y de los líderes en la última barrida con el toggle prendido (para decir por qué una rama espera). */
let ultimoContexto: Contexto | null = null;
const ahora = () => Math.floor(Date.now() / 1000);

async function fallo(e: EnCurso & { proyecto: string }, rc: number, dijo: string) {
  const g = await leer();
  g.fallas = [...g.fallas.filter((f) => f.rama !== e.rama), { id: e.id, rama: e.rama, proyecto: e.proyecto, error: dijo || `rc ${rc}`, rc, ts: ahora() }];
  enCurso.delete(e.rama);
  await guardar();
  emitir();
}

/** Cómo y cuándo salió de la barra cada chat: lo anota nucleo.ts; acá sólo se lee, de nuevo cada vez. */
const leerCierres = () =>
  crearRegistroCierres({ leer: () => readFile(path.join(ESTADO, "historial-chats.json"), "utf8").catch(() => null), guardar: async () => {}, ahora: Date.now }).leer();

const mtimeS = (f: string | null) => (f ? stat(f).then((s) => s.mtimeMs / 1000, () => 0) : 0);

/**
 * Qué es de cada líder, con lo que Trama ya guarda: su proceso o su sesión de Claude Code, `lideres.json` (el último turno; `dormido`,
 * cuando se cortó con él abierto), el historial de chats archivados y, si con eso no alcanza, su statusline y su transcript.
 */
async function estadosDe(sids: Iterable<string>): Promise<Map<string, EstadoLider>> {
  const [app, { vivas, muertas }, cierres] = await Promise.all([lideresApp(), sesiones(), leerCierres()]);
  const deApp = new Map(app.map((g) => [g.sid, g]));
  const conProceso = new Set(vivas.map((s) => s.id));
  const cortadas = new Map(muertas.map((s) => [s.id, s.actividad]));
  const t = ahora();
  const uno = async (sid: string): Promise<EstadoLider> => {
    const g = deApp.get(sid);
    const base = { vivo: conProceso.has(sid) || !!procDe(sid), archivado: !g && cierres.get(sid)?.como === "archivado" };
    const sabida = Math.max(g?.ultimo ?? 0, g?.creado ?? 0, g?.retomado ?? 0, g?.dormido ?? 0, g?.murio ?? 0, cortadas.get(sid) ?? 0);
    const e = estadoLider({ ...base, actividad: sabida }, t);
    // Un id que no es de una sesión (un nombre a secas) no tiene archivos que mirar.
    if ((e !== "desconocido" && e !== "inactivo") || !/^[\w-]+$/.test(sid)) return e;
    const transcript = await transcriptDe(sid, g?.cwd).catch(() => null);
    const actividad = Math.max(sabida, await mtimeS(transcript), await mtimeS(path.join(PA_STATE, "statusline", `${sid}.json`)));
    return estadoLider({ ...base, actividad }, t);
  };
  return new Map(await Promise.all([...new Set(sids)].map(async (sid) => [sid, await uno(sid)] as const)));
}

/** La carpeta del proyecto en el estado de `pa` es su slug, que es lo que trae la lista. */
const frenoDeHilo = (h: HiloSeguro) => frenoDe(path.join(PA_STATE, h.proyecto), h)?.motivo ?? null;

/**
 * Lo mismo que mira la barrida, vuelto a mirar justo antes de actuar: entre la lista y ahora (en la cola del proyecto puede esperar un rato)
 * pudo volver su líder, alguien pudo frenarla u otra corrida de la rama pudo terminar en rojo.
 */
async function frenadaAhora(h: HiloAuto): Promise<string | null> {
  if (ramasEnRojo(ultimaLista ?? [h]).has(h.rama!)) return "en rojo";
  const lideres = lideresPorRama(ultimaLista ?? [h]).get(h.rama!) ?? (h.jefe_id ? [h.jefe_id] : []);
  const estados = await estadosDe(lideres);
  return motivoAjena(h, { tests: () => true, lider: (sid) => estados.get(sid) ?? "desconocido", freno: frenoDeHilo }, lideres);
}

const REPASO_MS = 60_000;
let repaso: NodeJS.Timeout | null = null;
/** Había otra integración corriendo: se barre de nuevo al rato, aunque no llegue una lista nueva. */
function repasarLuego() {
  if (repaso) return;
  repaso = setTimeout(() => {
    repaso = null;
    if (ultimaLista) void barrer(ultimaLista).catch(silencio("autointegrar"));
  }, REPASO_MS);
  repaso.unref?.();
}

/** Ya no le toca a Trama (la frenaron, volvió su líder): se olvida sin anotar una falla; la próxima barrida dice por qué. */
function soltar(rama: string) {
  enCurso.delete(rama);
  emitir();
}

/** `pa <proy> --integrar <id> --tests` con PA_AUTO=1; `previo`: es el reintento, después del `--actualizar` que dejó anotado. */
async function integrar(h: HiloAuto, previo: Marcha | null) {
  const e = { id: h.id, rama: h.rama!, fase: "integrando" as const, proyecto: h.proyecto, tarea: h.tarea ?? "" };
  enCurso.set(e.rama, e);
  emitir();
  const r = await enCola(h.proyecto, async () => {
    if (await frenadaAhora(h)) return null;
    return mientrasIntegra(h.proyecto, async () => ejecutar(await argvIntegrarPa(h.proyecto, h.id), { ...ENV, PA_AUTO: "1" }));
  }).catch((err) => ({ rc: -1, out: "", dijo: String(err?.message ?? err) }));
  if (!r || r.rc === RC_FRENADA) return soltar(e.rama);
  if (r.rc === RC_OCUPADO) {
    // El reintento sigue siendo el reintento: vuelve a quedar como estaba, esperando la barrida.
    if (previo) enCurso.set(e.rama, previo);
    else enCurso.delete(e.rama);
    repasarLuego();
    return emitir();
  }
  if (r.rc === 0) {
    const g = await leer();
    g.integradas = [{ id: h.id, proyecto: h.proyecto, tarea: e.tarea, ts: ahora() }, ...g.integradas.filter((x) => x.id !== h.id)].slice(0, TOPE);
    g.fallas = g.fallas.filter((f) => f.rama !== e.rama);
    enCurso.delete(e.rama);
    await guardar();
    return emitir();
  }
  if (r.rc !== RC_CONFLICTO || previo) return fallo(e, r.rc, r.dijo);
  // Conflicto: que un worker rebasee la rama sobre main, y se reintenta cuando termine.
  const nombre = await nombrePa(h.proyecto);
  const a = await enCola(h.proyecto, async () => ((await frenadaAhora(h)) ? null : ejecutar([nombre, "--actualizar", h.id, "--async"], { ...ENV, PA_AUTO: "1" })));
  if (!a) return soltar(e.rama);
  if (a.rc !== 0) return fallo(e, a.rc, a.dijo);
  enCurso.set(e.rama, { ...e, fase: "actualizando", desde: ahora(), lanzada: idLanzado(a.out) });
  emitir();
}

/**
 * Una lista nueva de `pa --hilos`: los `--actualizar` que terminaron se
 * reintentan una vez y lo seguro que nadie tocó todavía se integra.
 */
export async function barrer(hilos: HiloAuto[]) {
  ultimaLista = hilos;
  if (apagado()) return;
  prendido = (await leerPreferencias()).autoIntegrar !== false;
  const ultimas = ultimasPorRama(hilos);
  const rojas = ramasEnRojo(hilos);

  for (const e of [...enCurso.values()]) {
    if (e.fase !== "actualizando") continue;
    const u = ultimas.get(e.rama);
    const lanzada = e.lanzada ? hilos.find((h) => h.id === e.lanzada) : u && u.id !== e.id && u.inicio >= (e.desde ?? 0) - 5 ? u : undefined;
    if (!lanzada || vivo(lanzada)) continue;
    if (lanzada.estado === "murio") {
      await fallo(e, -1, `--actualizar ${lanzada.id}: murio`);
      continue;
    }
    // Si después del `--actualizar` ya terminó otra corrida de la rama, la que vale es ésa.
    const cierre = u && !vivo(u) ? u : lanzada;
    if (motivoNoReintentar(cierre, rojas.has(e.rama))) {
      soltar(e.rama);
      continue;
    }
    const original = hilos.find((h) => h.id === e.id);
    if (original && prendido) void integrar({ ...original, tarea: e.tarea }, e);
    else soltar(e.rama);
  }

  // Lo que falló y después se resolvió a mano (o ya no está en la lista) no se recuerda más.
  const g = await leer();
  const sigue = g.fallas.filter((f) => {
    const h = hilos.find((x) => x.id === f.id);
    return h && !RESUELTO.has(h.estado);
  });
  if (sigue.length !== g.fallas.length) {
    g.fallas = sigue;
    await guardar();
    emitir();
  }

  if (!prendido) return;
  const lideres = lideresPorRama(hilos);
  // Sólo los de las ramas que siguen pendientes: buscar un transcript recorre carpetas.
  const pendientes = [...ultimas.values()].filter((h) => !RESUELTO.has(h.estado) && ((h.commits ?? 0) > 0 || vivo(h)));
  const [reg, estados] = await Promise.all([registro(), estadosDe(pendientes.flatMap((h) => lideres.get(h.rama!) ?? []))]);
  const conTests = new Set(reg.filter((p) => p.tests).flatMap((p) => [p.slug, p.nombre]));
  const ctx: Contexto = { tests: (p) => conTests.has(p), lider: (sid) => estados.get(sid) ?? "desconocido", freno: frenoDeHilo };
  ultimoContexto = ctx;
  const yaFallo = new Set(g.fallas.map((f) => f.rama));
  for (const h of seguras(hilos, ctx)) {
    if (enCurso.has(h.rama!) || yaFallo.has(h.rama!) || g.integradas.some((x) => x.id === h.id)) continue;
    void integrar(h, null);
  }
}

/**
 * Cómo está la integración de la rama de un worker, para el aviso al líder (electron/avisos-worker.ts): «integrada sola» si esto
 * la integró, o «espera integración: <motivo corto>». Sólo lo que ya se sabe (no lanza nada; del disco, el freno).
 */
export function integracionDe(id: string): string {
  if (guardado?.integradas.some((x) => x.id === id)) return "integrada sola";
  const curso = [...enCurso.values()].find((e) => e.id === id);
  if (curso) return `espera integración: ${curso.fase === "integrando" ? "se está integrando sola" : "se está actualizando contra main para integrarla sola"}`;
  const falla = guardado?.fallas.find((f) => f.id === id);
  if (falla) return `espera integración: la integración sola falló (${(falla.error || `rc ${falla.rc}`).replace(/\s+/g, " ").slice(0, 80)})`;
  if (apagado() || !prendido) return "espera integración: integrar solo está apagado";
  const h = ultimaLista?.find((x) => x.id === id);
  const rama = h?.rama ?? "";
  const motivo = h && ultimoContexto ? motivoAlTerminar(h, ultimasPorRama(ultimaLista!).get(rama), ultimoContexto, lideresPorRama(ultimaLista!).get(rama), ramasEnRojo(ultimaLista!).has(rama)) : null;
  return `espera integración: ${motivo ?? (h ? "la barrida todavía no la tomó" : "la integra el líder (`pa --integrar`)")}`;
}
