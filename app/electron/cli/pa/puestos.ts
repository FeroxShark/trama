// Puestos, tope global y admisión por RAM de `pa` (etapa 7 del port, motor/docs/port-windows-plan.md). Copia de motor/bin/pa
// (puesto_libre, otros_writers, avisar_paralelo, describir_puestos, workers_sueltos, mem_disponible_mb, ram_reservada_mb,
// ram_reservar/soltar, ram_alcanza, tomar_lugar, describir_vivos, tope_lleno_75, escribir_cola, esperar_lugar, tomar_puesto);
// los comentarios largos de por qué están allá.
//
// Los flock del bash son locks por socket (base/lock.ts) con la MISMA ruta como clave: `lock/<slug>[@k]` (el puesto, fd 9),
// `lock/@tope` (el candado del tope, fd 5), `lock/@tope@k` (los lugares, fd 6). Se liberan solos si el proceso muere, igual que
// el flock, pero un `pa` bash y uno de TS no se ven entre ellos (motor/docs/port-windows.md, trampa 2). Los archivos se siguen
// creando: el barrido del "máximo k" de los lugares cuenta los `@tope@k` que existen.
// En Windows no hay /proc/meminfo: la RAM disponible sale de `os.freemem()` (salvo PA_MEMINFO, que usan los tests).
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { tomar, probar, type AlMensaje, type Lock } from "../base/lock.ts";
import { pidDeCampoRunning, pidDeRunning } from "../base/proc.ts";
import { cargaAlcanza } from "./carga.ts";
import { costoEstimadoMb, queOcupa } from "./memoria.ts";
import { salir } from "./entorno.ts";
import { PAUSA_JUEGO_MS, encargoRemoto, motivoPoliticaJuego, motivoSinGarantias, type OpcionesJuego } from "./juego-worker.ts";
import { ENV_JEFE_MAQUINA } from "./async.ts";
import { leerMaquinas } from "../../maquinas-config.ts";
import { lectorRevocados, REVOCADOS_ARCHIVO } from "../../remoto.ts";
import { estadoHilos } from "../../rutas.ts";
import type { ModoGasto } from "../modo-gasto.ts";
import { topeDeGrupo, topeGlobalConModo, topesConModo, type TopeVivos } from "./modelos.ts";
import { leerCampo, puestoActualDeRama, puestoParaRetomar, sufPuesto, tieneHead, tocar, trabaDePuesto, type Proyecto } from "./worktrees.ts";

const dormir = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
/** `sleep 0.$(( 5 + RANDOM % 5 ))`: entre 0,5 y 0,9 s. */
const jitterCola = () => 500 + Math.floor(Math.random() * 5) * 100;

/** `kill -0`: existe (EPERM = de otro usuario, existe igual). */
export function existe(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** `vivo`: el pid del `.running` (el del claude, o el de pa si todavía no hay) es de verdad esa corrida (ver `pidDeRunning`). */
export function runningVivo(run: string): boolean {
  return pidDeRunning(run) !== null;
}

/** Segundos enteros de ahora (`date +%s`). */
const segundos = () => Math.floor(Date.now() / 1000);
/** `${t:0:N}`: los primeros N caracteres. */
const corte = (t: string, n: number) => Array.from(t).slice(0, n).join("");
/** `printf %.Ns`: los primeros N BYTES (sin dejar un carácter partido a la mitad, que el bash sí deja). */
function corteBytes(t: string, n: number): string {
  let s = "";
  let b = 0;
  for (const c of t) {
    b += Buffer.byteLength(c);
    if (b > n) break;
    s += c;
  }
  return s;
}

/** Los `*.running` del estado (todos los proyectos), ordenados como el glob. */
function runnings(state: string, filtro: (nombre: string) => boolean = () => true): string[] {
  let ns: string[];
  try {
    ns = readdirSync(state);
  } catch {
    return [];
  }
  return ns
    .filter((n) => n.endsWith(".running") && filtro(n))
    .sort()
    .map((n) => path.join(state, n));
}

/** `lock_de_puesto`: el lock del puesto k (`lock/<slug>`, `lock/<slug>@k`, `lock/<slug>@aca`). */
export const lockDePuesto = (x: Pick<Proyecto, "pa" | "slug">, k: string) => path.join(x.pa.lockdir, `${x.slug}${sufPuesto(k)}`);

/** `.running` del puesto k (`<slug>.running`, `<slug>@k.running`, `<slug>@aca.running`). */
const runDePuesto = (x: Pick<Proyecto, "pa" | "slug">, k: string) => path.join(x.pa.state, `${x.slug}${sufPuesto(k)}.running`);

/** `puesto_libre`: nadie tiene el lock del puesto ni un proceso vivo en su `.running` (sondeo que no toma nada ni estorba a otro sondeo). */
export const puestoLibre = async (x: Pick<Proyecto, "pa" | "slug">, k: string) =>
  !(await probar(lockDePuesto(x, k), { plat: x.pa.plat, env: x.pa.env })) && !runningVivo(runDePuesto(x, k));

/** ¿El `.running` del puesto k es de un worker vivo que no es la corrida `propia`? Para quien ya tomó el candado (--integrar, --descartar). */
export const workerVivoEn = (x: Pick<Proyecto, "pa" | "slug">, k: string, propia = ""): boolean => {
  const run = runDePuesto(x, k);
  return runningVivo(run) && (!propia || leerCampo(run, "id") !== propia);
};

/** `otros_writers`: los otros writers vivos del proyecto (`<slug>.running` y `<slug>@*.running`), sin la corrida propia. */
export function otrosWriters(x: Proyecto, tsPropio: string): { id: string; puesto: string; jefe: string; tarea: string }[] {
  const out = [];
  const cands = [path.join(x.pa.state, `${x.slug}.running`), ...runnings(x.pa.state, (n) => n.startsWith(`${x.slug}@`))];
  for (const r of cands) {
    if (!existsSync(r) || !runningVivo(r)) continue;
    const id = leerCampo(r, "id");
    if (id === tsPropio) continue;
    out.push({ id, puesto: leerCampo(r, "puesto") || "1", jefe: leerCampo(r, "jefe"), tarea: leerCampo(r, "tarea") });
  }
  return out;
}

/** `avisar_paralelo`: al jefe, por stderr, con quién comparte el repo esta corrida. */
export function avisarParalelo(x: Proyecto, tsPropio: string): void {
  for (const w of otrosWriters(x, tsPropio)) {
    const p = w.puesto === "aca" ? "tree principal" : `puesto ${w.puesto}`;
    x.pa.io.err(`pa: corre en paralelo con ${w.id} (${p}, jefe ${w.jefe || "?"}): ${corte(w.tarea, 100)}\n`);
  }
}

const nombrePuesto = (k: string) => (k === "aca" ? "tree principal" : `puesto ${k}`);

/** `describir_puestos`: qué corre en cada uno de esos puestos, una línea por puesto (para el 75 y la cola). */
export function describirPuestos(x: Proyecto, puestos: string[]): string {
  let s = "";
  for (const k of puestos) {
    const r = path.join(x.pa.state, `${x.slug}${sufPuesto(k)}.running`);
    if (existsSync(r))
      s += `    ${nombrePuesto(k)}: id ${leerCampo(r, "id")} · jefe ${leerCampo(r, "jefe")} · ${corteBytes(leerCampo(r, "tarea"), 80)}\n`;
    else s += `    ${nombrePuesto(k)}: tomado (arrancando)\n`;
  }
  return s;
}

/** `describir_vivos`: los workers vivos de todos los proyectos (para el 75 del tope). */
export function describirVivos(state: string): string {
  let s = "";
  for (const r of runnings(state)) {
    if (!runningVivo(r)) continue;
    let p: string;
    if (leerCampo(r, "leer") === "1") p = "lectura";
    else {
      p = leerCampo(r, "puesto");
      p = p === "aca" ? "tree principal" : `puesto ${p || "1"}`;
    }
    s += `    ${leerCampo(r, "proyecto")} (${p}): id ${leerCampo(r, "id")} · jefe ${leerCampo(r, "jefe")} · ${corteBytes(leerCampo(r, "tarea"), 80)}\n`;
  }
  return s;
}

/** `workers_sueltos`: claudes vivos cuyo pa ya no está (no tienen lugar tomado pero ocupan RAM, así que cuentan). */
export function workersSueltos(state: string): number {
  let n = 0;
  for (const f of runnings(state)) {
    if (!/^[0-9]+$/.test(leerCampo(f, "pid")) || !/^[0-9]+$/.test(leerCampo(f, "pa_pid"))) continue;
    if (pidDeCampoRunning(f, "pa_pid") !== null) continue;
    if (pidDeCampoRunning(f, "pid") !== null) n++;
  }
  return n;
}

/** Las cuentas «de siempre» de cada proveedor: no llevan sufijo en el grupo (la cuenta agregada sí, porque tiene su propia ventana). */
const CUENTAS_DE_SIEMPRE = ["", "claude", "google", "chatgpt", "openai", "grok", "opencode"];
/** Sin tope de workers vivos: corren en la máquina o contra una API por minuto, no contra una ventana de suscripción. */
const GRUPOS_SIN_TOPE = ["dsh-ollama", "nvidia-nim"];

/**
 * El grupo de cupo con que cuenta el tope de vivos (`tope_vivos`): el de reparto (`grupoDeModelo`) más `@<cuenta>` si la cuenta es una
 * agregada. `null` si el modelo no tiene grupo (Ollama, NVIDIA): no se frena ni se cuenta. `grupoDeModelo` viene de afuera para que este
 * archivo no cargue a reparto.
 */
export function grupoDeTope(modelo: string, cuenta: string, grupoDeModelo: (m: string) => string | null): string | null {
  const g = modelo ? grupoDeModelo(modelo) : null;
  if (!g || GRUPOS_SIN_TOPE.includes(g)) return null;
  return CUENTAS_DE_SIEMPRE.includes(cuenta) ? g : `${g}@${cuenta}`;
}

/** Los workers sueltos (su pa ya no está, su claude sigue) de cada grupo, por el `modelo` y la `cuenta` de su `.running`. */
function sueltosPorGrupo(state: string, grupoDe: (modelo: string, cuenta: string) => string | null): Map<string, number> {
  const m = new Map<string, number>();
  for (const f of runnings(state)) {
    if (!/^[0-9]+$/.test(leerCampo(f, "pid")) || !/^[0-9]+$/.test(leerCampo(f, "pa_pid"))) continue;
    if (pidDeCampoRunning(f, "pa_pid") !== null || pidDeCampoRunning(f, "pid") === null) continue;
    const g = grupoDe(leerCampo(f, "modelo"), leerCampo(f, "cuenta"));
    if (g) m.set(g, (m.get(g) ?? 0) + 1);
  }
  return m;
}

// ---------------------------------------------------------------- RAM

/** `mem_disponible_mb`: MemAvailable en MB (PA_MEMINFO o /proc/meminfo; fuera de Linux, `libre()`, que por defecto es `os.freemem()`). -1 si no se puede leer. */
export function memDisponibleMb(
  env: Record<string, string | undefined>,
  plat: string = process.platform,
  libre: () => number = () => os.freemem(),
): number {
  if (!env.PA_MEMINFO && plat !== "linux") return Math.floor(libre() / 1048576);
  let t: string;
  try {
    t = readFileSync(env.PA_MEMINFO || "/proc/meminfo", "utf8");
  } catch {
    return -1;
  }
  for (const l of t.split("\n")) {
    const [k, v] = l.trim().split(/\s+/);
    if (k === "MemAvailable:") return /^[0-9]+$/.test(v ?? "") ? Math.floor(Number(v) / 1024) : -1;
  }
  return -1;
}

const ahoraS = () => Math.floor(Date.now() / 1000);

/** `ram_reservada_mb`: el costo entero de cada worker admitido hace menos de RAM_RECIEN_MIN minutos con su pa vivo; borra los vencidos. */
export function ramReservadaMb(x: Pick<Proyecto, "pa">): number {
  const d = path.join(x.pa.lockdir, "@ram");
  const vence = x.pa.ramRecienMin * 60;
  let n = 0;
  let ns: string[];
  try {
    ns = readdirSync(d);
  } catch {
    return 0;
  }
  for (const p of ns) {
    const f = path.join(d, p);
    let t = "";
    let costo = "";
    try {
      [t = "", costo = ""] = readFileSync(f, "utf8").split("\n").map((l) => l.trim());
    } catch {
      continue;
    }
    if (/^[0-9]+$/.test(t) && ahoraS() - Number(t) < vence && /^[0-9]+$/.test(p) && existe(Number(p))) n += costo && /^[0-9]+$/.test(costo) ? Number(costo) : x.pa.ramWorkerMb;
    else rmSync(f, { force: true });
  }
  return n;
}

let ocupa = { hasta: 0, texto: "" };
/** La cola se mira cada segundo: la lista de programas se rearma cada tanto. */
function ocupantes(plat: string): string {
  if (Date.now() >= ocupa.hasta) ocupa = { hasta: Date.now() + 15_000, texto: queOcupa(plat) };
  return ocupa.texto;
}

const archivoRam = (x: Proyecto) => path.join(x.pa.lockdir, "@ram", String(process.pid));
export function ramReservar(x: Proyecto, costo: number = x.pa.ramWorkerMb): void {
  mkdirSync(path.dirname(archivoRam(x)), { recursive: true });
  // la primera línea es la que lee el pa de bash
  writeFileSync(archivoRam(x), costo === x.pa.ramWorkerMb ? String(ahoraS()) : `${ahoraS()}\n${costo}`);
}
export const ramSoltar = (x: Proyecto) => rmSync(archivoRam(x), { force: true });

export interface Ram {
  disp: number;
  reservada: number;
  haceFalta: number;
  /** Lo que se reserva para este worker (`haceFalta` sin la reserva). */
  costo: number;
  /** Vacío si alcanza. */
  motivo: string;
}

/**
 * `ram_alcanza`: ¿hay RAM para uno más? Con 0 vivos entra siempre (piso 1), y sin dato (-1) no se frena a nadie. Con `clase` cobra el costo
 * medido de esa clase (`costoEstimadoMb`). Es la única cuenta: `pa --estado` y la admisión la usan igual.
 */
export function ramAlcanza(x: Pick<Proyecto, "pa">, vivos: number, clase = ""): Ram {
  const disp = memDisponibleMb(x.pa.env, x.pa.plat);
  const reservada = ramReservadaMb(x);
  // Con `PA_RAM_WORKER_MB` puesto a mano manda ése; si no, lo medido en las corridas de ese tipo.
  const costo = clase && !x.pa.env.PA_RAM_WORKER_MB ? costoEstimadoMb(x.pa.state, clase, x.pa.ramWorkerMb) : x.pa.ramWorkerMb;
  const haceFalta = costo + x.pa.ramReservaMb;
  const r: Ram = { disp, reservada, haceFalta, costo, motivo: "" };
  if (vivos === 0 || disp < 0) return r;
  if (disp - reservada >= haceFalta) return r;
  // Lo que falta libre para que entre uno, sin tocar la reserva (la cola lo muestra; no entra ninguno más hasta juntarlo).
  r.motivo = `RAM: disponible ${disp} MB, reservada ${reservada} MB (workers recién admitidos), hacen falta ${haceFalta} MB (costo ${costo} + reserva ${x.pa.ramReservaMb}); ahora no entra ninguno más: faltan ${haceFalta - (disp - reservada)} MB libres para uno`;
  // Con un meminfo de mentira (las pruebas) no se mira la máquina de verdad.
  const top = x.pa.env.PA_MEMINFO ? "" : ocupantes(x.pa.plat);
  if (top) r.motivo += `; lo que más ocupa: ${top}`;
  return r;
}

// ---------------------------------------------------------------- lugares, puestos y cola

export interface OpcionesPuesto {
  /** --leer: no toma puesto (sólo lugar). */
  leer?: boolean;
  /** --aca / --sucio-mio: el tree principal. */
  aca?: boolean;
  /** El ts de la corrida que se retoma (--seguir), o "-" (sesión guardada sin .ts), o vacío. */
  tsRetomada?: string;
  /** --seguir-con: la rama de esa corrida con sesión nueva; no hace falta volver a su puesto. */
  sesionLimpia?: boolean;
  /** PA_ASYNC: con todo ocupado hace cola en vez de salir 75. */
  async?: boolean;
  /** Canal de control del puesto (`--parar` / `--matar` en Windows, ver base/lock.ts). */
  alMensaje?: AlMensaje;
  /**
   * El tope de workers vivos por grupo de cupo (`tope_vivos` de modelos.json). Sin él no hay tope por grupo. `actual` dice con qué modelo
   * y cuenta corre la corrida AHORA (puede cambiar mientras espera) y `grupoDe` saca el grupo de un modelo y su cuenta (`grupoDeTope`).
   */
  cupo?: {
    topes: TopeVivos;
    /** El modo de gasto de ahora (modo-gasto.ts): se mira en cada intento, porque puede cambiar o vencer mientras se hace cola. */
    modo?: () => ModoGasto;
    grupoDe: (modelo: string, cuenta: string) => string | null;
    actual: () => { modelo: string; cuenta: string };
  };
  /** El tipo de la corrida (`claseDeCorrida`): con datos medidos de ese tipo, reserva eso en vez del costo fijo. */
  clase?: string;
  /** La política de juego de un encargo de otra máquina (juego-worker.ts); en una corrida local no se mira. */
  juego?: OpcionesJuego;
}

/**
 * ¿Se le cortó el acceso a la máquina que encargó esta corrida? El nodo sale del pedido que guardó el motor de la PC
 * (workers-remotos.ts) y, si no está, de `maquinas.json`; sin nodo conocido y habiendo revocados, cuenta como revocada. Se mira
 * desde `pa` porque con el motor apagado nadie cancela lo que está en cola.
 */
function origenRevocado(x: Proyecto): boolean {
  const { env, home, plat } = x.pa;
  if (!encargoRemoto(env)) return false;
  const propio = estadoHilos(env, home, plat);
  const guardados = path.join(propio, "workers-remotos");
  let nodo: string | undefined;
  try {
    for (const n of readdirSync(guardados)) {
      if (!n.endsWith(".json")) continue;
      try {
        const r = JSON.parse(readFileSync(path.join(guardados, n), "utf8")) as { corrida?: unknown; slug?: unknown; nodo?: unknown };
        if (r.corrida === x.ts && r.slug === x.slug && typeof r.nodo === "string") nodo = r.nodo;
      } catch {
        /* otro pedido ilegible no dice nada de éste */
      }
    }
  } catch {
    /* sin pedidos guardados */
  }
  if (!nodo) {
    const c = leerMaquinas(path.join(propio, "maquinas.json"));
    if (!("error" in c)) nodo = c.workers?.pares.find((p) => p.maquina === env[ENV_JEFE_MAQUINA])?.nodo;
  }
  return lectorRevocados(path.join(propio, REVOCADOS_ARCHIVO))(nodo);
}

/**
 * La admisión de una corrida: el lugar global (`@tope@k`), el puesto del proyecto y la cola. Guarda lo que el bash tenía en fds y
 * globales (fd 5, 6 y 9; `motivo_tope`, `ocupados_tope`, `cola_clase`).
 */
export class Admision {
  readonly x: Proyecto;
  readonly o: OpcionesPuesto;
  private candadoTope: Lock | null = null;
  private lugarLock: Lock | null = null;
  private puestoLock: Lock | null = null;
  /** El lugar global tomado (k), o "". */
  lugar = "";
  /** El puesto tomado ("1", "2"…, "aca"), o "". */
  puesto = "";
  motivoTope = "";
  ocupadosTope = 0;
  /** El tope global que rigió en el último intento (en ahorro, la mitad de `PA_TOPE`). */
  private topeGlobal = 0;
  /** El grupo con que se tomó el lugar (el de `<lugar>.grupo`), o "". */
  private grupoTomado = "";
  /** Segundos desde el primer intento fallido de lugar/puesto hasta que lo tomó (0 si no esperó): lo anotan el `.hilo` y `medicion.tsv`. */
  espera = 0;
  /** Cuándo falló el primer intento (0 mientras no falló ninguno: sin espera no hay segundos que contar). */
  private pedidoS = 0;
  /** Con qué modelo y cuenta vuelve a entrar (`reentrar`): pueden no ser los que se pidieron. */
  private vuelveCon: { modelo: string; cuenta: string } | null = null;
  private colaClase = "";
  private colaSeg = 0;

  constructor(x: Proyecto, o: OpcionesPuesto = {}) {
    this.x = x;
    this.o = o;
  }

  private get async() {
    return this.o.async ?? !!this.x.pa.env.PA_ASYNC;
  }
  private lockOpc() {
    return { plat: this.x.pa.plat, env: this.x.pa.env };
  }
  /** `$LOCKDIR/@tope…` */
  private f(n: string) {
    return path.join(this.x.pa.lockdir, n);
  }

  /** `lock/@tope@<k>.grupo`: el grupo de cupo de quien tiene ese lugar. Se escribe y se lee bajo el candado `@tope`. */
  private archivoGrupo(k: string) {
    return this.f(`@tope@${k}.grupo`);
  }

  /** El grupo de cupo de esta corrida ahora ("" = sin grupo o sin tope configurado); con `de`, el de ese modelo y cuenta. */
  private grupoActual(de?: { modelo: string; cuenta: string }): string {
    const c = this.o.cupo;
    if (!c) return "";
    const { modelo, cuenta } = de ?? this.vuelveCon ?? c.actual();
    return c.grupoDe(modelo, cuenta) ?? "";
  }

  /**
   * El modelo cambió con el lugar ya tomado (`cupo.ts` relanzó con otro): reescribe el `.grupo` para que los demás cuenten bien. Va
   * bajo el candado `@tope` (si no, otro podría estar contando justo en el medio).
   */
  async cambiarGrupo(modelo: string, cuenta: string): Promise<void> {
    if (!this.lugar || !this.lugarLock) return;
    const g = this.grupoActual({ modelo, cuenta });
    if (g === this.grupoTomado) return;
    tocar(this.f("@tope"));
    const cand = await tomar(this.f("@tope"), { ...this.lockOpc(), esperarMs: 30_000 });
    try {
      if (g) writeFileSync(this.archivoGrupo(this.lugar), g);
      else rmSync(this.archivoGrupo(this.lugar), { force: true });
      this.grupoTomado = g;
    } finally {
      await cand?.liberar();
    }
  }

  /** ¿Tengo el puesto (el `tengo_lock` del bash)? */
  get tengoLock() {
    return this.puestoLock !== null;
  }
  /** `$lock`, `$run` y `$hb` del puesto tomado. */
  get lock() {
    return lockDePuesto(this.x, this.puesto);
  }
  get run() {
    return path.join(this.x.pa.state, `${this.x.slug}${sufPuesto(this.puesto)}.running`);
  }
  get hb() {
    return path.join(this.x.pa.state, `${this.x.slug}${sufPuesto(this.puesto)}.heartbeat`);
  }

  async soltarTope(): Promise<void> {
    const c = this.candadoTope;
    this.candadoTope = null;
    await c?.liberar();
  }
  async soltarLugar(): Promise<void> {
    const l = this.lugarLock;
    this.lugarLock = null;
    this.lugar = "";
    this.grupoTomado = "";
    // el `.grupo` se queda: sólo se lee con el lugar ocupado y quien lo toma lo reescribe (o lo borra) bajo el candado
    await l?.liberar();
    ramSoltar(this.x);
  }
  async soltarPuesto(): Promise<void> {
    const l = this.puestoLock;
    this.puestoLock = null;
    // Borra su propio `.running` antes de liberar el lock: así un puesto soltado limpiamente queda libre para `puestoLibre` y para
    // la siguiente corrida, mientras que un `pa` muerto a lo bruto conserva el `.running` de su hijo vivo.
    if (l && this.puesto && existsSync(this.run) && leerCampo(this.run, "id") === this.x.ts) {
      rmSync(this.run, { force: true });
      rmSync(this.hb, { force: true });
      rmSync(`${this.hb}.turnos`, { force: true });
    }
    await l?.liberar();
  }
  /** `exec 9>&- 6>&-` (y el candado del tope si quedó): al salir. */
  async soltarTodo(): Promise<void> {
    await this.soltarPuesto();
    await this.soltarLugar();
    await this.soltarTope();
  }

  /**
   * `tomar_lugar`: bajo el candado `@tope`, sondea todos los lugares (el máximo k entre PA_TOPE y los `@tope@k` que existen), se
   * queda el primero libre y cuenta los ocupados más los workers sueltos. true = tomó lugar y el candado del tope QUEDA tomado
   * (hay que llamar a soltarTope); false = tope lleno, sin RAM o la PC muy cargada (`motivoTope` dice cuál), nada tomado.
   */
  async tomarLugar(): Promise<boolean> {
    const pa = this.x.pa;
    tocar(this.f("@tope"));
    this.candadoTope = await tomar(this.f("@tope"), { ...this.lockOpc(), esperarMs: 30_000 });
    if (!this.candadoTope) return false;
    let max = pa.tope;
    try {
      for (const n of readdirSync(pa.lockdir)) {
        if (!n.startsWith("@tope@")) continue;
        const k = n.slice(n.lastIndexOf("@") + 1);
        if (/^[0-9]+$/.test(k) && Number(k) > max) max = Number(k);
      }
    } catch {
      /* sin lockdir no hay otros */
    }
    let mio: Lock | null = null;
    let mioK = "";
    let ocupados = 0;
    const porGrupo = new Map<string, number>();
    for (let k = 1; k <= max; k++) {
      tocar(this.f(`@tope@${k}`));
      const l = await tomar(this.f(`@tope@${k}`), this.lockOpc());
      if (!l) {
        ocupados++;
        // el grupo de quien lo tiene: lo dejó él bajo este mismo candado al tomarlo (un pa bash no lo deja: sólo cuenta para el global)
        let g = "";
        try {
          g = readFileSync(this.archivoGrupo(String(k)), "utf8").trim();
        } catch {
          g = "";
        }
        if (g) porGrupo.set(g, (porGrupo.get(g) ?? 0) + 1);
      } else if (!mio) {
        mio = l;
        mioK = String(k);
      } else await l.liberar();
    }
    const vivos = ocupados + workersSueltos(pa.state);
    // el tope del grupo de cupo: los lugares ocupados de ese grupo más los workers sueltos que corren en él
    const grupo = this.grupoActual();
    const modo = this.o.cupo?.modo?.() ?? "normal";
    this.topeGlobal = topeGlobalConModo(pa.tope, modo);
    const topeGrupo = grupo && this.o.cupo ? topeDeGrupo(topesConModo(this.o.cupo.topes, modo), grupo) : null;
    let enGrupo = 0;
    if (grupo && topeGrupo !== null) {
      enGrupo = (porGrupo.get(grupo) ?? 0) + (sueltosPorGrupo(pa.state, this.o.cupo!.grupoDe).get(grupo) ?? 0);
    }
    if (mio && vivos < this.topeGlobal && !(topeGrupo !== null && enGrupo >= topeGrupo)) {
      const ram = ramAlcanza(this.x, vivos, this.o.clase);
      const freno = ram.motivo || cargaAlcanza(pa, vivos).motivo;
      if (!freno) {
        this.lugarLock = mio;
        this.lugar = mioK;
        this.grupoTomado = grupo;
        if (grupo) writeFileSync(this.archivoGrupo(mioK), grupo);
        else rmSync(this.archivoGrupo(mioK), { force: true });
        ramReservar(this.x, ram.costo);
        return true;
      }
      this.motivoTope = freno;
    } else if (mio && vivos < this.topeGlobal) this.motivoTope = `cupo: ${enGrupo} workers vivos en ${grupo} (tope ${topeGrupo}${modo === "ahorrar" ? " por el modo ahorro" : ""})`;
    else this.motivoTope = `tope global: ${this.topeGlobal} workers vivos${this.topeGlobal < pa.tope ? " por el modo ahorro" : ""}`;
    this.ocupadosTope = vivos;
    await mio?.liberar();
    await this.soltarTope();
    return false;
  }

  /**
   * Vuelve a tomar un lugar con el puesto ya tomado: la que esperaba cupo lo había soltado (`soltarLugar`) para no frenar a los demás. Mira el tope, la
   * RAM y la carga y reserva, todo bajo el candado `@tope`: las que se despiertan a la misma hora entran de a una. "" si entró; si no, por qué.
   */
  async reentrar(modelo: string, cuenta: string): Promise<string> {
    if (this.lugarLock) return "";
    const previa = this.negativaRelanzo(modelo);
    if (previa) return previa;
    this.vuelveCon = { modelo, cuenta };
    this.motivoTope = "";
    if (!(await this.tomarLugar())) return this.motivoTope || "otras corridas están entrando";
    await this.soltarTope();
    return "";
  }

  /** `tope_lleno_75`: en primer plano con el tope lleno o sin RAM. Sale 75. */
  topeLleno75(): never {
    const io = this.x.pa.io;
    if (this.motivoTope.startsWith("juego:")) {
      io.err(`pa: ${this.motivoTope}. No lanzo; con --async queda en cola hasta que se pueda.\n`);
      return salir(75);
    }
    if (this.motivoTope.startsWith("cupo:"))
      io.err(`pa: ${this.motivoTope}. Entre todos los proyectos ya están los que ese cupo aguanta a la vez (tope_vivos de modelos.json; 0 lo apaga):\n`);
    else if (this.motivoTope.startsWith("carga:"))
      io.err(`pa: ${this.motivoTope.replace(/^carga: /, "")} (${this.ocupadosTope} vivos entre todos los proyectos; PA_CARGA_MAX y PA_PRESION_MAX lo cambian, 0 lo apaga).\n`);
    else if (this.motivoTope.startsWith("RAM:"))
      io.err(`pa: sin RAM para otro worker (${this.ocupadosTope} vivos entre todos los proyectos): ${this.motivoTope}.\n`);
    else
      io.err(`pa: tope global: ya hay ${this.ocupadosTope} worker(s) vivos entre todos los proyectos y el tope es ${this.topeGlobal} (${this.topeGlobal < this.x.pa.tope ? `modo ahorro; PA_TOPE dice ${this.x.pa.tope}` : "PA_TOPE"}):\n`);
    io.err(describirVivos(this.x.pa.state));
    io.err("pa: esperá uno con: pa --esperar <proyecto> --id <id>   o lanzalo con --async (hace cola y arranca solo).\n");
    return salir(75);
  }

  /** `escribir_cola`: el motivo de la cola (`<ts>.cola`), atómico, sólo al cambiar de clase o cada 5 s. */
  escribirCola(motivo: string): void {
    const clase = motivo.split(":")[0]!;
    const ahora = Date.now();
    if (clase === this.colaClase && ahora - this.colaSeg < 5000) return;
    const f = path.join(this.x.dir, `${this.x.ts}.cola`);
    try {
      writeFileSync(`${f}.tmp`, motivo);
      renameSync(`${f}.tmp`, f);
    } catch {
      return;
    }
    this.colaClase = clase;
    this.colaSeg = ahora;
  }
  /** Fuerza la próxima escritura de la cola (`cola_clase=""`). */
  reiniciarCola(): void {
    this.colaClase = "";
  }
  private sacarCola(): void {
    rmSync(path.join(this.x.dir, `${this.x.ts}.cola`), { force: true });
  }

  /** Primer intento fallido: desde acá cuenta la espera (lo que pasa antes de la primera vuelta no es cola). */
  private marcarEspera(): void {
    if (!this.pedidoS) this.pedidoS = segundos();
  }

  /** Lo que se sabe sin consultar nada: se mira antes de tomar lugar o puesto. */
  private sinGarantias(): string {
    return motivoSinGarantias(this.x.pa, this.o.cupo?.actual().modelo ?? "", this.o.juego);
  }

  /** Un encargo que todavía no arrancó y perdió la autorización: suelta todo, deja el cierre con su motivo y sale 130. */
  private async cancelarSiRevocado(): Promise<void> {
    if (!origenRevocado(this.x)) return;
    const motivo = `cancelado: se revocó el acceso de la máquina de origen (${this.x.pa.env[ENV_JEFE_MAQUINA]}) antes de arrancar; no corrió nada`;
    await this.soltarTodo();
    mkdirSync(this.x.dir, { recursive: true });
    writeFileSync(path.join(this.x.dir, `${this.x.ts}.listo`), `salida=\nrc=130\nsid=\nmotivo=${motivo}\n`);
    this.sacarCola();
    this.x.pa.io.err(`pa: ${motivo}.\n`);
    salir(130);
  }

  /** Un encargo remoto no entra: en primer plano sale 75; con --async hace cola con el motivo, sin retener lugar ni puesto. */
  private async esperarJuego(motivo: string): Promise<void> {
    if (!this.async) {
      this.motivoTope = motivo;
      this.topeLleno75();
    }
    this.marcarEspera();
    mkdirSync(this.x.dir, { recursive: true });
    this.escribirCola(motivo);
    await dormir(this.o.juego?.pausaMs ?? PAUSA_JUEGO_MS);
  }

  /**
   * Un relanzamiento dentro de la misma corrida (reintento, otra sesión u otro modelo), con el puesto ya tomado, vuelve a pasar la
   * compuerta de los encargos remotos: "" o por qué no. No espera: soltar el puesto le daría a otro la rama de esta corrida.
   */
  negativaRelanzo(modelo: string): string {
    return motivoSinGarantias(this.x.pa, modelo, this.o.juego) || motivoPoliticaJuego(this.x.pa, this.o.juego);
  }

  /** `esperar_lugar`: un --leer no toma puesto pero sí lugar. En primer plano sale 75; con --async hace cola. */
  async esperarLugar(): Promise<void> {
    for (;;) {
      await this.cancelarSiRevocado();
      let negativa = this.sinGarantias();
      if (!negativa) {
        if (!(await this.tomarLugar())) {
          if (!this.async) this.topeLleno75();
          this.marcarEspera();
          this.escribirCola(this.motivoTope);
          await dormir(jitterCola());
          continue;
        }
        // el detector corre sin el candado del tope: no frena la admisión de los demás
        await this.soltarTope();
        negativa = motivoPoliticaJuego(this.x.pa, this.o.juego);
        if (!negativa) break;
        await this.soltarLugar();
      }
      await this.esperarJuego(negativa);
    }
    await this.cancelarSiRevocado();
    this.espera = this.pedidoS ? segundos() - this.pedidoS : 0;
    this.sacarCola();
  }

  /** Todos los puestos que servían tienen algo a medias: deja el cierre con su motivo y sale 87. */
  private async sinPuesto(): Promise<never> {
    const motivo = `no hay puesto libre de '${this.x.slug}': todos los que servían tienen algo a medias (arriba dice cómo liberarlos); no corrió nada`;
    await this.soltarTodo();
    if (this.async) {
      mkdirSync(this.x.dir, { recursive: true });
      writeFileSync(path.join(this.x.dir, `${this.x.ts}.listo`), `salida=\nrc=87\nsid=\nmotivo=${motivo}\n`);
      this.sacarCola();
    }
    this.x.pa.io.err(`pa: ${motivo}.\n`);
    return salir(87);
  }

  /**
   * `tomar_puesto`: el lugar global y después el puesto. Corrida nueva: el primer puesto libre de 1..PA_PUESTOS; --seguir: el de
   * su corrida; --aca: el tree principal; sin git o sin commits: el 1. En primer plano sin lugar o sin puesto sale 75; con --async
   * hace cola. Deja `<ts>.puesto` apenas toma el puesto y limpia el `.running` de un worker muerto de ese puesto.
   * El puesto con algo a medias de otra corrida se saltea diciendo por qué (un --seguir prueba entonces los demás); si no queda
   * ninguno, 87.
   */
  async tomarPuesto(): Promise<void> {
    const x = this.x;
    const conHead = await tieneHead(x);
    const todos = Array.from({ length: x.pa.puestos }, (_, i) => String(i + 1));
    const avisados = new Set<string>();
    for (;;) {
      let motivo: string;
      await this.cancelarSiRevocado();
      const previa = this.sinGarantias();
      if (previa) {
        await this.esperarJuego(previa);
        continue;
      }
      let pedido = "";
      if (!conHead) pedido = "1";
      else if (this.o.aca) pedido = "aca";
      else if (this.o.tsRetomada) pedido = await puestoParaRetomar(x, this.o.tsRetomada, this.o.sesionLimpia);
      const cands = pedido ? [pedido] : [...todos];
      const trabados = new Set<string>();
      const intentados = new Set<string>();
      if (await this.tomarLugar()) {
        for (let i = 0; i < cands.length; i++) {
          const k = cands[i]!;
          intentados.add(k);
          tocar(lockDePuesto(x, k));
          const l = await tomar(lockDePuesto(x, k), { ...this.lockOpc(), alMensaje: this.o.alMensaje });
          if (!l) continue;
          // Con el lock tomado pero un `.running` cuyo hijo sigue vivo: murió el `pa` que lo lanzó y sobrevive su worker. Ese puesto
          // sigue ocupado (otro `pa` le cambiaría la rama y borraría el `.running` con el que se lo encuentra): se suelta y se sigue.
          const run = runDePuesto(x, k);
          if (existsSync(run) && runningVivo(run)) {
            await l.liberar();
            continue;
          }
          const traba = k === "aca" ? "" : await trabaDePuesto(x, k, this.o.tsRetomada ?? "");
          if (traba) {
            await l.liberar();
            trabados.add(k);
            if (!avisados.has(k)) x.pa.io.err(`pa: salteo el puesto ${k}: ${traba}\n`);
            avisados.add(k);
            // el de la corrida que se retoma no sirve: cualquier otro (el `for` recorre también lo que se agrega acá)
            if (k === pedido) cands.push(...todos.filter((j) => !cands.includes(j)));
            continue;
          }
          // Si entramos a otro puesto al retomar, confirmar que otro worker no abrió la rama en otro puesto justo antes.
          if (conHead && !this.o.aca && this.o.tsRetomada && k !== pedido) {
            const donde = await puestoActualDeRama(x, this.o.tsRetomada);
            if (donde && donde !== k) {
              await l.liberar();
              pedido = donde;
              trabados.clear();
              cands.splice(0, cands.length, donde);
              if (intentados.has(donde)) break;
              i = -1;
              continue;
            }
          }
          this.puestoLock = l;
          this.puesto = k;
          break;
        }
        if (this.puestoLock) {
          await this.soltarTope();
          const negativa = motivoPoliticaJuego(x.pa, this.o.juego);
          if (!negativa) break;
          await this.soltarPuesto();
          this.puesto = "";
          await this.soltarLugar();
          await this.esperarJuego(negativa);
          continue;
        }
        await this.soltarLugar();
        await this.soltarTope();
        // nadie va a soltar esos puestos: esperar no sirve
        if (trabados.size === cands.length) await this.sinPuesto();
        const ocupados = cands.filter((k) => !trabados.has(k));
        motivo = pedido && cands.length === 1 ? `esperando ${pedido === "aca" ? "el tree principal" : `el puesto ${pedido}`}` : `los ${ocupados.length} puestos ocupados`;
      } else {
        if (!this.async) this.topeLleno75();
        motivo = this.motivoTope;
      }
      if (!this.async) {
        const io = x.pa.io;
        if (pedido === "aca") io.err(`pa: ya hay un worker corriendo en el tree principal de '${x.slug}' (--aca o sin worktree):\n`);
        else if (pedido && cands.length === 1)
          io.err(`pa: ya hay un worker corriendo en el puesto ${pedido} de '${x.slug}', que es donde vive la rama de la corrida ${this.o.tsRetomada}:\n`);
        else io.err(`pa: ya hay un worker corriendo en cada uno de los ${cands.length - trabados.size} puesto(s) de '${x.slug}':\n`);
        io.err(describirPuestos(x, cands.filter((k) => !trabados.has(k))));
        io.err(`pa: esperá uno con: pa --esperar '${x.proyecto}' --id <id>   o lanzalo con --async (hace cola y arranca solo).\n`);
        salir(75);
      }
      this.marcarEspera();
      this.escribirCola(motivo);
      await dormir(jitterCola());
    }
    await this.cancelarSiRevocado();
    this.espera = this.pedidoS ? segundos() - this.pedidoS : 0;
    mkdirSync(x.dir, { recursive: true });
    writeFileSync(path.join(x.dir, `${x.ts}.puesto`), this.puesto);
    this.sacarCola();
    // el .running de un worker anterior de ESTE puesto que murió sin limpiar: tenemos su lock, no hay nadie vivo ahí
    if (existsSync(this.run)) {
      rmSync(this.run, { force: true });
      rmSync(this.hb, { force: true });
    }
  }
}
