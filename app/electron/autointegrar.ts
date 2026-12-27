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
// Una rama sensible (cli/pa/sensible.ts) entra sola sólo con una auditoría buena de ese mismo commit (cli/pa/auditoria.ts): si nadie lo
// miró se lanza una, una sola vez por commit, y se espera; con un veredicto malo o dudoso queda para el líder. No se audita lo que ya
// está en main (`git cherry`) ni lo que sólo coincide en título; va de a una en total y sólo con cupo ahora, y la que no sale se archiva.
import { readFileSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { comandoPropio, lanzarCmd } from "./binario.js";
import { git, gitOk, operacionAMedias } from "./cli/base/git.ts";
import { conContinuaciones, lectorAuditorias, type EstadoAuditoria } from "./cli/pa/auditoria.ts";
import { leerCampo } from "./cli/pa/corridas.ts";
import { leerEspera } from "./cli/pa/espera-cupo.ts";
import { frenoDe, RC_FRENADA } from "./cli/pa/freno.ts";
import { huellaSinCommitear } from "./cli/pa/rescate.ts";
import { decirMotivos, sensibleEntre, type Motivo } from "./cli/pa/sensible.ts";
import { crearRegistroCierres } from "./historial-chats.ts";
import { lideresApp, procDe, transcriptDe } from "./lider.js";
import { argvAuditarSensible } from "./orquestacion.ts";
import { leerPreferencias } from "./preferencias.js";
import { argvIntegrarPa, ENV, ESTADO, escribirAtomico, nombrePa, PA_STATE } from "./pa.js";
import { enCola, ejecutar } from "./paneles.js";
import { registro } from "./registro.js";
import { mientrasIntegra } from "./salud.js";
import {
  estadoLider, idLanzado, lideresPorRama, motivoAjena, motivoAlTerminar, motivoNoReintentar, ramasEnRojo, ramasSinComprobar, RC_CONFLICTO, RC_OCUPADO, RESUELTO, seguras, ultimasPorRama, vivo,
  type Contexto, type EstadoLider, type HiloSeguro,
} from "./seguro.js";
import { sesiones } from "./sesiones.js";
import { silencio } from "./log.js";

const ARCHIVO = path.join(ESTADO, "auto.json");
/** Cuántas integradas solas se recuerdan. */
const TOPE = 50;
/** Cuántas veces se intenta archivar la auditoría que no salió. */
const TOPE_ARCHIVAR = 3;

type HiloAuto = HiloSeguro & { tarea?: string; titulo?: string | null };

export type Integrada = { id: string; proyecto: string; tarea: string; ts: number };
export type Falla = { id: string; rama: string; proyecto: string; error: string; rc: number; ts: number; /** El commit cuya auditoría no salió bien: si la rama cambia, o se la audita de nuevo, se vuelve a mirar. */ sha?: string; /** Frenó por trabajo sin commitear (86): cómo estaba eso. Cuando cambia, se vuelve a probar. */ huella?: string };
/** Una auditoría que lanzó Trama; `reintento`: la rama ya gastó su `--actualizar`, otro conflicto es una falla. */
type Pedida = { rama: string; proyecto: string; sha: string; id: string | null; ts: number; reintento?: boolean; /** No salió y ya se archivó (o se dejó de intentar). */ retirada?: boolean; /** Ya dio veredicto: no se vuelve a leer. */ cerrada?: boolean; /** Las veces que `--archivar` falló. */ intentos?: number };
export type EnCurso = { id: string; rama: string; fase: "integrando" | "actualizando" };

/** Un proyecto donde no entra nada desde hace más de `TRABA_MS`. `que`: lo de git que quedó a medias, o "" si no está en ninguna rama. */
export type Traba = { proyecto: string; que: string; desde: number };

/** Lo que ve el panel de Ramas; `trabas`, el aviso de la barra (src/barra/AvisoTrabas.tsx). */
export type EstadoAuto = { version: 1; prendido: boolean; enCurso: EnCurso[]; integradas: Integrada[]; fallas: Falla[]; trabas: Traba[] };

type Marcha = EnCurso & { proyecto: string; tarea: string; desde?: number; lanzada?: string | null };

/** `reintentadas`: las ramas que ya gastaron su `--actualizar`, aunque el reintento todavía no haya podido pedir su auditoría. */
type Guardado = { version: 1; integradas: Integrada[]; fallas: Falla[]; auditorias: Pedida[]; reintentadas: string[] };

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
      auditorias: j?.version === 1 && Array.isArray(j.auditorias) ? j.auditorias : [],
      reintentadas: j?.version === 1 && Array.isArray(j.reintentadas) ? j.reintentadas : [],
    };
  } catch {
    guardado = { version: 1, integradas: [], fallas: [], auditorias: [], reintentadas: [] };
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
    trabas: [...trabas].filter(([, x]) => x.avisada).map(([proyecto, { que, desde }]) => ({ proyecto, que, desde })),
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

/** `pa --integrar` se negó: quedó trabajo sin commitear de esa rama. */
const RC_SIN_COMMITEAR = 86;
const repoDe = async (proyecto: string) => (await registro()).find((p) => p.slug === proyecto || p.nombre === proyecto)?.ruta;
/** Cómo está ahora lo que hace frenar a esa rama con 86; `undefined` si no se pudo mirar. */
async function huellaDe(x: { proyecto: string; rama: string }): Promise<string | undefined> {
  try {
    const repo = await repoDe(x.proyecto);
    return repo ? await huellaSinCommitear((cwd, args) => git(args, { cwd, env: ENV }), repo, path.join(PA_STATE, x.proyecto), x.rama) : undefined;
  } catch {
    return undefined;
  }
}

async function fallo(e: EnCurso & { proyecto: string }, rc: number, dijo: string) {
  const huella = rc === RC_SIN_COMMITEAR ? await huellaDe(e) : undefined;
  const g = await leer();
  g.fallas = [...g.fallas.filter((f) => f.rama !== e.rama), { id: e.id, rama: e.rama, proyecto: e.proyecto, error: dijo || `rc ${rc}`, rc, ts: ahora(), ...(huella ? { huella } : {}) }];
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
  if (ramasSinComprobar(ultimaLista ?? [h]).has(h.rama!)) return "sin comprobar";
  const lideres = lideresPorRama(ultimaLista ?? [h]).get(h.rama!) ?? (h.jefe_id ? [h.jefe_id] : []);
  const estados = await estadosDe(lideres);
  return motivoAjena(h, { tests: () => true, lider: (sid) => estados.get(sid) ?? "desconocido", freno: frenoDeHilo }, lideres);
}

/** Lo sensible de cada commit ya mirado (`<repo> <sha>`): una barrida no repite el diff. */
const sensibles = new Map<string, Motivo[]>();
/** rama → por qué espera (una auditoría en curso, o no se pudo mirar), para `integracionDe`. */
const esperas = new Map<string, string>();
/** Cuánto se espera en silencio a que alguien termine lo que dejó a medias en la carpeta del proyecto. */
const TRABA_MS = 10 * 60_000;
/** proyecto → desde cuándo sus ramas esperan por el estado de la carpeta (algo a medias o HEAD suelto), y si ya se avisó. */
const trabas = new Map<string, { que: string; desde: number; avisada: boolean }>();
let vigia: NodeJS.Timeout | null = null;

/** Por qué `pa` se negaría a mover la rama de esa carpeta: lo que quedó a medias, "" si no está en ninguna rama, o null si se puede. */
async function trabaDe(repo: string): Promise<string | null> {
  const que = operacionAMedias(await gitOk(["rev-parse", "--absolute-git-dir"], { cwd: repo, env: ENV }));
  if (que) return que;
  return (await git(["symbolic-ref", "-q", "HEAD"], { cwd: repo, env: ENV })).codigo !== 0 ? "" : null;
}

/** Anota lo que frena a un proyecto (null: nada). Avisa una sola vez, al pasar `TRABA_MS`, y otra al destrabarse. */
function anotarTraba(proyecto: string, que: string | null) {
  const t = trabas.get(proyecto);
  if (que === null) {
    trabas.delete(proyecto);
    if (t?.avisada) emitir();
  } else if (!t) trabas.set(proyecto, { que, desde: Date.now(), avisada: false });
  else {
    const cambia = t.avisada ? t.que !== que : Date.now() - t.desde >= TRABA_MS;
    t.que = que;
    if (cambia) {
      t.avisada = true;
      emitir();
    }
  }
  if (trabas.size && !vigia) {
    vigia = setInterval(() => void mirarTrabas().catch(silencio("autointegrar")), REPASO_MS);
    vigia.unref?.();
  } else if (!trabas.size && vigia) {
    clearInterval(vigia);
    vigia = null;
  }
}

let mirandoTrabas: Promise<void> | null = null;
/** Mientras algo esté trabado se vuelve a mirar cada minuto, sin esperar otra lista: para avisar a tiempo y para integrar apenas se arregle. */
export function mirarTrabas(): Promise<void> {
  return (mirandoTrabas ??= (async () => {
    let libre = false;
    for (const proyecto of [...trabas.keys()]) {
      const repo = await repoDe(proyecto);
      // Si no se puede mirar (la carpeta ya no está), eso no frena nada: lo dice la barrida, y se sigue con los demás.
      const que = repo ? await trabaDe(repo).catch(() => null) : null;
      if (!trabas.has(proyecto)) continue;
      anotarTraba(proyecto, que);
      libre ||= que === null;
    }
    if (libre && ultimaLista) await barrer(ultimaLista);
  })().finally(() => (mirandoTrabas = null)));
}

type Aporte = "nada" | "titulo" | "algo";
/** Lo ya preguntado (`<repo> <HEAD> <commit>`): mientras no cambie ninguno de los dos, la respuesta es la misma. */
const aportes = new Map<string, Aporte>();

/**
 * Qué le falta a main de lo que trae `sha`: "nada" (todo está por contenido), "titulo" (lo que falta tiene el mismo título que commits de
 * main: no se sabe) o "algo". Un merge propio puede traer cambios que `git cherry` no mira: cuenta como algo.
 */
async function aporte(repo: string, head: string, sha: string): Promise<Aporte> {
  const opts = { cwd: repo, env: ENV };
  if (await gitOk(["rev-list", "--merges", `${head}..${sha}`], opts)) return "algo";
  const faltan = (await gitOk(["cherry", "-v", head, sha], opts)).split("\n").filter((l) => l.startsWith("+ "));
  if (!faltan.length) return "nada";
  const enMain = new Set((await gitOk(["log", "--format=%s", `${sha}..${head}`], opts)).split("\n"));
  return faltan.every((l) => enMain.has(l.replace(/^\+ \S+ /, ""))) ? "titulo" : "algo";
}

/** Cuántas veces se lanzó una auditoría: desde otra, lo leído de las carpetas ya no alcanza. */
let lanzadas = 0;
type Auditorias = (a: { proyecto: string; rama: string; sha: string }) => EstadoAuditoria;
/** Cómo están las auditorías, leyendo cada carpeta una sola vez: uno por barrida (o por integración, que puede esperar en la cola). */
function auditorias(): Auditorias {
  const lectores = new Map<string, ReturnType<typeof lectorAuditorias>>();
  let desde = lanzadas;
  return (a) => {
    if (desde !== lanzadas) {
      desde = lanzadas;
      lectores.clear();
    }
    let l = lectores.get(a.proyecto);
    if (!l) lectores.set(a.proyecto, (l = lectorAuditorias(path.join(PA_STATE, a.proyecto))));
    return l(a.rama, a.sha);
  };
}

/** ¿`id` es la corrida que lanzó Trama o una que la continuó? */
function esDe(a: Pedida, id: string | null): boolean {
  const vistas = new Set<string>();
  while (id && id !== a.id && !vistas.has(id)) {
    vistas.add(id);
    id = leerCampo(path.join(PA_STATE, a.proyecto, `${id}.hilo`), "origen");
  }
  return id === a.id;
}

/**
 * Las que pidió Trama y todavía pueden cambiar. Con veredicto propio quedan cerradas: ni frenan a otra ni hay nada que retirar (el de
 * una lanzada a mano no dice que la de Trama haya terminado). La marca se guarda con lo próximo que se escriba.
 */
function abiertas(g: Guardado, mirar: Auditorias): { a: Pedida; e: EstadoAuditoria }[] {
  const r: { a: Pedida; e: EstadoAuditoria }[] = [];
  for (const a of g.auditorias.slice(0, 10)) {
    if (!a.id || a.retirada || a.cerrada) continue;
    const e = mirar(a);
    const veredicto = e.estado === "buena" || e.estado === "mala" || (e.estado === "dudosa" && !e.sinResultado);
    if (veredicto && esDe(a, e.id)) a.cerrada = true;
    else r.push({ a, e });
  }
  return r;
}
const noSalio = (id: string) => `toca algo sensible y la auditoría ${id} no salió (terminó sin resultado): la integra quien la lanzó`;

/** Lo más que se deja de preguntar por cupo: con hora de `reparto` (puede volver antes) y sin ella. */
const TOPE_CON_HORA_MS = 60 * 60_000;
const TOPE_SIN_HORA_MS = 30 * 60_000;
/** Cuántas veces seguidas `reparto` dijo que no hay cupo. */
let sinCupo = 0;

/**
 * ¿Hay algún modelo con cupo ahora para auditar? Si no (o si `reparto` no contesta: no se lanza a ciegas), deja agendado el repaso, a la
 * hora que dio `reparto` o cada vez más espaciado.
 */
async function hayCupo(): Promise<boolean> {
  const env = { ...ENV, REPARTO_SIN_DSH: "1" };
  const salida = await new Promise<string>((ok) => {
    lanzarCmd(comandoPropio("reparto", process.env, os.homedir()), ["--tipo", "debug", "--json"], { env, timeout: 20_000, maxBuffer: 1 << 20 }, (e, o) => ok(e ? "" : String(o)));
  });
  let vuelve = NaN;
  try {
    const j = JSON.parse(salida);
    if (j?.modelo && j.todo_lleno !== true && !j.espera?.vuelve) {
      sinCupo = 0;
      return true;
    }
    vuelve = Date.parse(j?.vuelve_antes ?? j?.espera?.vuelve);
  } catch {
    /* sin respuesta: se espacia igual */
  }
  const falta = vuelve - Date.now();
  // Sin workers vivos no llega otra lista: se vuelve a mirar solo.
  repasarLuego(falta > 0 ? Math.min(Math.max(falta, REPASO_MS), TOPE_CON_HORA_MS) : Math.min(REPASO_MS * 2 ** sinCupo, TOPE_SIN_HORA_MS));
  sinCupo++;
  return false;
}

/** ¿Esa corrida está parada esperando cupo? Puede ser por días (un semanal). */
function soloEsperaCupo(dir: string, id: string): boolean {
  if (leerEspera(dir, id)?.esperando) return true;
  try {
    return readFileSync(path.join(dir, `${id}.cola`), "utf8").startsWith("sin cupo:");
  } catch {
    return false;
  }
}
/** Hay una auditoría pedida por Trama trabajando o en cola (de cualquier proyecto). Las que sólo esperan cupo no frenan a las demás. */
const hayOtra = (g: Guardado, mirar: Auditorias) =>
  abiertas(g, mirar).some(({ a, e }) => {
    if (soloEsperaCupo(path.join(PA_STATE, a.proyecto), e.id ?? a.id!)) return false;
    return e.estado === "en-curso" || !!ultimaLista?.some((h) => h.id === a.id && vivo(h));
  });
/** Entre mirar si hay otra y anotar la nueva pasan `await`: sin esto, dos proyectos a la vez lanzarían dos. */
let pidiendo = false;

/**
 * La auditoría de Trama que no salió (o la que la continuó) se saca de la vista (`pa --archivar`); las que lanzó otro quedan. Se anota como
 * falla de la rama sólo si eso todavía dice algo de ella: sin resolver, en el mismo commit y sin una falla de integración ya anotada.
 */
async function retirarFallidas(hilos: HiloAuto[], mirar: Auditorias) {
  const g = await leer();
  for (const { a, e } of abiertas(g, mirar)) {
    if (!e.sinResultado) continue;
    const id = conContinuaciones(path.join(PA_STATE, a.proyecto), a.id!).at(-1)!;
    if (hilos.some((h) => h.id === id && vivo(h))) continue;
    if ((await ejecutar(["--archivar", id], { ...ENV, PA_AUTO: "1" })).rc !== 0 && (a.intentos = (a.intentos ?? 0) + 1) < TOPE_ARCHIVAR) {
      await guardar();
      continue;
    }
    a.retirada = true;
    const h = ultimasPorRama(hilos).get(a.rama);
    const repo = await repoDe(a.proyecto);
    const punta = repo ? await gitOk(["rev-parse", "--verify", "--end-of-options", `refs/heads/${a.rama}`], { cwd: repo, env: ENV }).catch(() => null) : null;
    if (h && !RESUELTO.has(h.estado) && punta === a.sha && !g.fallas.some((f) => f.rama === a.rama && !f.sha))
      g.fallas = [...g.fallas.filter((f) => f.rama !== a.rama), { id: h.id, rama: a.rama, proyecto: a.proyecto, error: noSalio(id), rc: -1, ts: ahora(), sha: a.sha }];
    await guardar();
    emitir();
  }
}

/** Las ramas que otra barrida está mirando ahora: así nadie lanza dos auditorías del mismo commit. */
const mirando = new Set<string>();

/**
 * ¿Puede entrar sola por lo que trae? Lo no sensible pasa sin más. Lo sensible, sólo con una auditoría buena del commit que tiene hoy la
 * rama: si falta la lanza (una vez por commit), si corre la espera, y si salió mal o dudosa lo deja anotado para el líder.
 */
async function puedeEntrar(h: HiloAuto, reintento = false, conCupo = hayCupo, mirar = auditorias()): Promise<boolean> {
  const rama = h.rama!;
  const esperar = (motivo: string) => (esperas.set(rama, motivo), false);
  let repo: string;
  let sha: string;
  let head: string;
  let motivos: Motivo[] | null | undefined;
  try {
    const ruta = await repoDe(h.proyecto);
    if (!ruta) return esperar("no se encontró la carpeta del proyecto para mirar qué cambia");
    repo = ruta;
    // `pa` se negaría: no es una falla de la rama, se vuelve a mirar en cada barrida.
    const que = await trabaDe(repo).catch((e) => {
      anotarTraba(h.proyecto, null);
      throw e;
    });
    anotarTraba(h.proyecto, que);
    if (que !== null) return esperar(que ? `en la carpeta del proyecto hay un ${que} a medias` : "la carpeta del proyecto no está en ninguna rama");
    sha = await gitOk(["rev-parse", "--verify", "--end-of-options", `refs/heads/${rama}`], { cwd: repo, env: ENV });
    head = await gitOk(["rev-parse", "--verify", "HEAD"], { cwd: repo, env: ENV });
    const clave = `${repo} ${sha}`;
    motivos = sensibles.get(clave) ?? (await sensibleEntre(repo, "HEAD", sha, ENV));
    if (motivos) sensibles.set(clave, motivos);
  } catch {
    return esperar("no se pudo mirar qué cambia la rama");
  }
  if (!motivos) return esperar("no se pudo mirar qué cambia la rama");
  const g = await leer();
  if (!motivos.length) {
    esperas.delete(rama);
    return true;
  }
  const e = mirar({ proyecto: h.proyecto, rama, sha });
  const pedida = g.auditorias.find((a) => a.rama === rama && a.proyecto === h.proyecto && a.sha === sha);
  if (e.estado === "buena") {
    esperas.delete(rama);
    return true;
  }
  const paraElLider = async (error: string) => {
    esperas.delete(rama);
    if (g.fallas.some((f) => f.rama === rama && f.sha === sha && f.error === error)) return false;
    g.fallas = [...g.fallas.filter((f) => f.rama !== rama), { id: h.id, rama, proyecto: h.proyecto, error, rc: -1, ts: ahora(), sha }];
    await guardar();
    emitir();
    return false;
  };
  const olvidar = async (vieja: (f: Falla) => boolean) => {
    if (!g.fallas.some(vieja)) return;
    g.fallas = g.fallas.filter((f) => !vieja(f));
    await guardar();
    emitir();
  };
  const conDictamen = e.estado === "mala" || e.estado === "dudosa" || (e.estado === "falta" && !!pedida);
  // Lo que se dijo de un commit anterior (o antes de auditarlo de nuevo) ya no vale.
  if (!conDictamen) await olvidar((f) => f.rama === rama && !!f.sha && (f.sha !== sha || e.estado === "en-curso"));
  if (e.estado === "en-curso") return esperar(`toca algo sensible y la está revisando otro worker (${e.id})`);
  const turno = "toca algo sensible y espera turno: hay otra revisión en curso";
  const clave = `${repo} ${head} ${sha}`;
  let trae = aportes.get(clave);
  if (!trae) {
    // Sin turno no hay nada que lanzar: no vale la pena preguntarle a git todavía.
    if (!conDictamen && (pidiendo || hayOtra(g, mirar))) return esperar(turno);
    trae = await aporte(repo, head, sha).catch(() => undefined);
    if (trae) {
      if (aportes.size >= 500) aportes.clear();
      aportes.set(clave, trae);
    }
  }
  if (trae === "nada") {
    // Lo que se anotó antes de que entraran a main (por el camino que sea) ya no corre.
    await olvidar((f) => f.rama === rama && !!f.sha);
    return esperar("toca algo sensible, pero sus cambios ya están en main: no hay nada que revisar");
  }
  if (e.estado === "mala") return paraElLider(`toca algo sensible y la auditoría ${e.id} pide cambios`);
  if (e.sinResultado) return paraElLider(noSalio(e.id!));
  if (e.estado === "dudosa") return paraElLider(`toca algo sensible y la auditoría ${e.id} no dio un veredicto claro`);
  if (pedida) return paraElLider(`toca algo sensible y la auditoría ${pedida.id ?? "que pidió Trama"} no llegó a correr`);
  if (!trae) return esperar("no se pudo mirar qué le falta a main de la rama");
  if (trae === "titulo") return paraElLider("toca algo sensible y main ya tiene commits con el mismo título: no la audito sola, la mira quien la lanzó");
  if (pidiendo || hayOtra(g, mirar)) return esperar(turno);
  pidiendo = true;
  try {
    if (!(await conCupo())) {
      return esperar("toca algo sensible y espera que haya cupo para revisarla");
    }
    const nueva: Pedida = { rama, proyecto: h.proyecto, sha, id: null, ts: ahora(), ...(reintento || g.auditorias.some((a) => a.rama === rama && a.reintento) ? { reintento: true } : {}) };
    // Se anota antes de lanzarla: si Trama se cierra en el medio, no se pide dos veces.
    g.auditorias = [nueva, ...g.auditorias].slice(0, TOPE);
    await guardar();
    const r = await ejecutar(argvAuditarSensible(h.id, await nombrePa(h.proyecto), decirMotivos(motivos), h.titulo || h.tarea || ""), { ...ENV, PA_AUTO: "1" });
    if (r.rc !== 0) return paraElLider(`toca algo sensible y no se pudo lanzar su auditoría: ${r.dijo || `rc ${r.rc}`}`);
    nueva.id = idLanzado(r.out);
    lanzadas++;
    await guardar();
    return esperar(`toca algo sensible y la está revisando otro worker${nueva.id ? ` (${nueva.id})` : ""}`);
  } finally {
    pidiendo = false;
  }
}

const REPASO_MS = 60_000;
let repaso: NodeJS.Timeout | null = null;
let repasoA = 0;
/**
 * Había otra integración corriendo, o no hay cupo para revisar: se barre de nuevo al rato, aunque no llegue una lista nueva. Queda un solo
 * repaso pendiente, el que venza antes.
 */
function repasarLuego(ms = REPASO_MS) {
  const a = Date.now() + ms;
  if (repaso) {
    if (a >= repasoA) return;
    clearTimeout(repaso);
  }
  repasoA = a;
  repaso = setTimeout(() => {
    repaso = null;
    if (ultimaLista) void barrer(ultimaLista).catch(silencio("autointegrar"));
  }, ms);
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
    if ((await frenadaAhora(h)) || !(await puedeEntrar(h, !!previo))) return null;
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
    g.reintentadas = g.reintentadas.filter((x) => x !== e.rama);
    enCurso.delete(e.rama);
    await guardar();
    return emitir();
  }
  const gastado = await leer();
  if (r.rc !== RC_CONFLICTO || previo || gastado.reintentadas.includes(e.rama) || gastado.auditorias.some((a) => a.rama === e.rama && a.reintento)) return fallo(e, r.rc, r.dijo);
  // Conflicto: que un worker rebasee la rama sobre main, y se reintenta cuando termine.
  const nombre = await nombrePa(h.proyecto);
  const a = await enCola(h.proyecto, async () => ((await frenadaAhora(h)) ? null : ejecutar([nombre, "--actualizar", h.id, "--async"], { ...ENV, PA_AUTO: "1" })));
  if (!a) return soltar(e.rama);
  if (a.rc !== 0) return fallo(e, a.rc, a.dijo);
  const g = await leer();
  g.reintentadas = [e.rama, ...g.reintentadas.filter((x) => x !== e.rama)].slice(0, TOPE);
  await guardar();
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
  const sinComprobar = ramasSinComprobar(hilos);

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
    if (motivoNoReintentar(cierre, rojas.has(e.rama), sinComprobar.has(e.rama))) {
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

  if (!prendido) {
    for (const p of [...trabas.keys()]) anotarTraba(p, null);
    return;
  }
  const lideres = lideresPorRama(hilos);
  // Sólo los de las ramas que siguen pendientes: buscar un transcript recorre carpetas.
  const pendientes = [...ultimas.values()].filter((h) => !RESUELTO.has(h.estado) && ((h.commits ?? 0) > 0 || vivo(h)));
  const [reg, estados] = await Promise.all([registro(), estadosDe(pendientes.flatMap((h) => lideres.get(h.rama!) ?? []))]);
  const conTests = new Set(reg.filter((p) => p.tests).flatMap((p) => [p.slug, p.nombre]));
  const ctx: Contexto = { tests: (p) => conTests.has(p), lider: (sid) => estados.get(sid) ?? "desconocido", freno: frenoDeHilo };
  ultimoContexto = ctx;
  const mirar = auditorias();
  await retirarFallidas(hilos, mirar);
  // Lo que frenó por trabajo sin commitear se vuelve a probar cuando eso cambió: entró en la rama, o alguien dijo que no hacía falta.
  for (const f of g.fallas.filter((x) => x.rc === RC_SIN_COMMITEAR && !enCurso.has(x.rama))) {
    const hoy = await huellaDe(f);
    if (!hoy || hoy === f.huella) continue;
    g.fallas = g.fallas.filter((x) => x !== f);
    await guardar();
    emitir();
  }
  // Lo que frenó una auditoría se vuelve a mirar: la rama pudo cambiar, o alguien la auditó de nuevo.
  const yaFallo = new Set(g.fallas.filter((f) => !f.sha).map((f) => f.rama));
  const porEntrar = seguras(hilos, ctx);
  // Sin ninguna rama esperando en ese proyecto, cómo está su carpeta no frena nada.
  const esperan = new Set(porEntrar.filter((h) => !yaFallo.has(h.rama!) && !g.integradas.some((x) => x.id === h.id)).map((h) => h.proyecto));
  for (const p of [...trabas.keys()]) if (!esperan.has(p)) anotarTraba(p, null);
  // `reparto` se consulta a lo sumo una vez por barrida, y sólo si alguna rama lo necesita.
  let cupo: Promise<boolean> | undefined;
  const conCupo = () => (cupo ??= hayCupo());
  for (const h of porEntrar) {
    if (enCurso.has(h.rama!) || yaFallo.has(h.rama!) || g.integradas.some((x) => x.id === h.id) || mirando.has(h.rama!)) continue;
    mirando.add(h.rama!);
    try {
      if (await puedeEntrar(h, false, conCupo, mirar)) void integrar(h, null);
    } finally {
      mirando.delete(h.rama!);
    }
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
  if (falla?.sha) return `espera integración: ${falla.error}: la integra el líder`;
  if (falla) return `espera integración: la integración sola falló (${(falla.error || `rc ${falla.rc}`).replace(/\s+/g, " ").slice(0, 80)})`;
  if (apagado() || !prendido) return "espera integración: integrar solo está apagado";
  const h = ultimaLista?.find((x) => x.id === id);
  const rama = h?.rama ?? "";
  const motivo = h && ultimoContexto ? motivoAlTerminar(h, ultimasPorRama(ultimaLista!).get(rama), ultimoContexto, lideresPorRama(ultimaLista!).get(rama), ramasEnRojo(ultimaLista!).has(rama), ramasSinComprobar(ultimaLista!).has(rama)) : null;
  return `espera integración: ${motivo ?? esperas.get(rama) ?? (h ? "la barrida todavía no la tomó" : "la integra el líder (`pa --integrar`)")}`;
}
