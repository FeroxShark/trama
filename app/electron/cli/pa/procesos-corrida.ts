// Los procesos que una corrida dejó vivos después de terminar (Linux). Un worker que lanza algo en segundo plano (un servidor de
// prueba, un `vigilar.py`, un `sleep` de espera) y cierra su respuesta lo deja corriendo: el Bash de Claude corre cada comando en su
// propia sesión (setsid), así que no cuelga del árbol del claude y nadie lo ve. Medido el 2026-11-25: dos `vigilar.py` de un worker de
// `shell` seguían vivos dos días después, adentro del servicio del motor.
// Cada worker sale con `PA_CORRIDA=<id>` en el entorno, que se hereda aunque el hijo haga setsid (la misma idea que
// `TRAMA_LIDER_ETIQUETA` en electron/huerfanos.ts). Al terminar la corrida `pa` BAJA lo que quedó con la etiqueta de ESA corrida y en
// el MISMO cgroup que `pa` (2026-12-09: un test dejó 20 PipeWire/WirePlumber vivos); lo que otro lanzó (un servicio reiniciado con
// `systemctl`, un `systemd-run`) vive en otro cgroup y no se toca. `PA_DEJAR_PROCESOS=1` vuelve a sólo avisar.
// Sólo Linux (lee /proc): en Windows no hay cómo leer el entorno de otro proceso y todo devuelve vacío.
import { appendFileSync, readFileSync, readdirSync, readlinkSync, statSync } from "node:fs";
import path from "node:path";
import { entornos } from "../../huerfanos.ts";
import { plataformaActual, type Plataforma } from "../../rutas.ts";

/** La variable con el id de la corrida que lleva todo worker (claude, agy, codex, opencode, local). */
export const VAR_CORRIDA = "PA_CORRIDA";

/** Un proceso que sigue vivo con la etiqueta de una corrida. */
export interface Quedo {
  pid: number;
  /** Su línea de comando, en una línea y recortada. */
  cmd: string;
}

export type OpcionesProc = { procDir?: string; plat?: Plataforma };

const ID = /^[A-Za-z0-9._-]+$/;
const LARGO_CMD = 70;

/** La línea de comando de un pid, en una línea y recortada ("" si no se puede leer). */
export function cmdDe(pid: number, procDir: string): string {
  try {
    const t = readFileSync(path.join(procDir, String(pid), "cmdline"), "latin1").replace(/\0+$/, "").replace(/\0/g, " ").replace(/\s+/g, " ").trim();
    return t.length > LARGO_CMD ? `${t.slice(0, LARGO_CMD - 1)}…` : t;
  } catch {
    return "";
  }
}

/** Los procesos vivos de cada corrida, por id (todas las etiquetas que hay en el sistema). Vacío fuera de Linux. */
export function procesosPorCorrida(o: OpcionesProc = {}): Map<string, Quedo[]> {
  const r = new Map<string, Quedo[]>();
  if ((o.plat ?? plataformaActual()) !== "linux") return r;
  const procDir = o.procDir ?? "/proc";
  const prefijo = `${VAR_CORRIDA}=`;
  for (const e of entornos(procDir)) {
    const v = e.vars.find((x) => x.startsWith(prefijo));
    const id = v ? v.slice(prefijo.length) : "";
    if (!ID.test(id)) continue;
    const lista = r.get(id) ?? [];
    lista.push({ pid: e.pid, cmd: cmdDe(e.pid, procDir) });
    r.set(id, lista);
  }
  return r;
}

/** Los procesos vivos con la etiqueta de esa corrida. */
export function procesosDeCorrida(id: string, o: OpcionesProc = {}): Quedo[] {
  return ID.test(id) ? (procesosPorCorrida(o).get(id) ?? []) : [];
}

/**
 * Al terminar la corrida: lo que sigue vivo con su etiqueta. Lo que está saliendo (los servidores MCP del claude, un hijo que recibe
 * la señal) tiene hasta `graciaMs` para irse: sólo se informa lo que queda después. Sin nada vivo no espera.
 */
export async function quedaronAlTerminar(id: string, o: OpcionesProc & { graciaMs?: number; pasoMs?: number; dormir?: (ms: number) => Promise<void> } = {}): Promise<Quedo[]> {
  const dormir = o.dormir ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const paso = o.pasoMs ?? 250;
  let q = procesosDeCorrida(id, o);
  for (let t = 0; q.length && t < (o.graciaMs ?? 2000); t += paso) {
    await dormir(paso);
    q = procesosDeCorrida(id, o);
  }
  return q;
}

/** «1234 python3 vigilar.py; 1240 sleep 600» (hasta 5; el resto se cuenta). */
export function listaDe(q: Quedo[]): string {
  const ver = q.slice(0, 5).map((p) => (p.cmd ? `${p.pid} ${p.cmd}` : String(p.pid)));
  return ver.join("; ") + (q.length > 5 ? `; y ${q.length - 5} más` : "");
}

/** El aviso de una línea para stderr al terminar la corrida, o "" si no quedó nada. */
export function avisoQuedaron(id: string, q: Quedo[]): string {
  if (!q.length) return "";
  const n = q.length === 1 ? "1 proceso" : `${q.length} procesos`;
  return `pa: aviso: la corrida ${id} terminó y dejó ${n} corriendo: ${listaDe(q)}. No los bajo (pueden ser a propósito); si sobran: kill ${q.map((p) => p.pid).join(" ")}\n`;
}

const leerProc = (procDir: string, ...p: string[]) => {
  try {
    return readFileSync(path.join(procDir, ...p), "latin1");
  } catch {
    return "";
  }
};

/** El propio `pa` y sus padres: nunca se bajan. */
function ancestros(procDir: string, propio: number): Set<number> {
  const r = new Set<number>([propio]);
  for (let p = propio; p > 1; ) {
    // `pid (comm) estado ppid …`: comm puede traer espacios y paréntesis
    const stat = leerProc(procDir, String(p), "stat");
    p = Number(stat.slice(stat.lastIndexOf(")") + 2).split(" ")[1]) || 0;
    if (r.has(p)) break;
    r.add(p);
  }
  return r;
}

/** Los de esa corrida que están en el cgroup de `pa`. Sin cgroup legible no se puede asegurar: ninguno. */
export function bajables(id: string, o: OpcionesProc & { propio?: number } = {}): Quedo[] {
  const procDir = o.procDir ?? "/proc";
  const mio = leerProc(procDir, "self", "cgroup");
  if (!mio) return [];
  const no = ancestros(procDir, o.propio ?? process.pid);
  return procesosDeCorrida(id, o).filter((q) => !no.has(q.pid) && leerProc(procDir, String(q.pid), "cgroup") === mio);
}

/**
 * TERM a lo bajable de la corrida y, `esperaMs` después, KILL a lo que siga (se vuelve a mirar etiqueta y cgroup: un pid reciclado no
 * los tiene). Devuelve lo que se bajó.
 */
export async function bajarDeCorrida(
  id: string,
  o: OpcionesProc & { propio?: number; esperaMs?: number; pasoMs?: number; kill?: (pid: number, senal: NodeJS.Signals) => void; dormir?: (ms: number) => Promise<void> } = {},
): Promise<Quedo[]> {
  const kill = o.kill ?? ((pid, senal) => process.kill(pid, senal));
  const dormir = o.dormir ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const senal = (q: Quedo[], s: NodeJS.Signals) => {
    for (const p of q) {
      try {
        kill(p.pid, s);
      } catch {
        /* ya salió */
      }
    }
  };
  const bajados = bajables(id, o);
  senal(bajados, "SIGTERM");
  let siguen = bajados.length ? bajables(id, o) : [];
  for (let t = 0; siguen.length && t < (o.esperaMs ?? 3000); t += o.pasoMs ?? 100) {
    await dormir(o.pasoMs ?? 100);
    siguen = bajables(id, o);
  }
  senal(siguen, "SIGKILL");
  return bajados;
}

/** El aviso de lo que se bajó, o "". */
export function avisoBajados(id: string, q: Quedo[]): string {
  if (!q.length) return "";
  return `pa: aviso: la corrida ${id} dejó ${q.length === 1 ? "1 proceso" : `${q.length} procesos`} corriendo y ${q.length === 1 ? "lo" : "los"} bajé: ${listaDe(q)}\n`;
}

// ---------------------------------------------------------------------------------------------------------------------------------
// Cierre de sobrantes: lo que una corrida TERMINADA dejó vivo y que es de su worktree o de un /tmp/pa-prueba-* se baja solo.

/** El servicio de systemd de un cgroup («…/app.slice/api.service» → «api.service»), o "". Los `user@1000.service` son el gestor, no un servicio. */
const servicioDe = (cgroup: string): string => {
  const u = cgroup.trim().split("\n").pop()!.split("/").reverse().find((x) => x.endsWith(".service")) ?? "";
  return /^user@\d+\.service$/.test(u) ? "" : u;
};

/**
 * Los servicios de systemd que arrancó el worker (`systemd-run`, `systemctl start`): viven en otro cgroup y sin la etiqueta de la corrida, así
 * que no se bajan solos, pero su proceso corre en el worktree o lo nombra. `propios`: los que no cuentan (el servicio donde corre `pa`).
 */
export function serviciosDeCorrida(worktree: string, o: OpcionesProc & { propios?: string[] } = {}): string[] {
  if ((o.plat ?? plataformaActual()) !== "linux" || !worktree) return [];
  const procDir = o.procDir ?? "/proc";
  const propios = o.propios ?? [servicioDe(leerProc(procDir, "self", "cgroup"))];
  const out = new Set<string>();
  let pids: string[] = [];
  try {
    pids = readdirSync(procDir).filter((x) => /^\d+$/.test(x));
  } catch {
    return [];
  }
  const adentro = (p: string) => p === worktree || p.startsWith(`${worktree}/`);
  for (const pid of pids) {
    const s = servicioDe(leerProc(procDir, pid, "cgroup"));
    if (!s || propios.includes(s)) continue;
    let cwd = "";
    try {
      cwd = readlinkSync(path.join(procDir, pid, "cwd"));
    } catch {
      /* de otro usuario */
    }
    if (adentro(cwd) || leerProc(procDir, pid, "cmdline").split("\0").some(adentro)) out.add(s);
  }
  return [...out].sort();
}

/** El aviso de los servicios que quedaron, por nombre, o "". */
export function avisoServicios(id: string, s: string[]): string {
  return s.length ? `pa: aviso: la corrida ${id} dejó ${s.length === 1 ? "un servicio" : `${s.length} servicios`} de systemd con su worktree: ${s.join(", ")}. Para bajarlos: systemctl --user stop ${s.join(" ")}\n` : "";
}

/** Los directorios de prueba que dejan los workers en /tmp (un `watch.py /tmp/pa-prueba-*` de un worker de wallpaper). */
const TMP_PRUEBA = "/tmp/pa-prueba-";
/** Un proceso sólo se cierra si lleva ese tiempo vivo (no se mata lo que acaba de lanzar alguien). */
const EDAD_MIN_MS = 600_000;
/** Cuánto se espera al SIGTERM antes del SIGKILL. */
const ESPERA_SOBRANTES_MS = 5000;

/** Una corrida del estado: su worktree (`ruta_trabajo`) y su puesto (`aca` = tree principal, nunca se cierra nada ahí). */
export interface CorridaEnEstado {
  slug: string;
  ruta: string;
  puesto: string;
}

/** Un proceso sobrante: de qué corrida es, y su comando corto. */
export interface Sobrante extends Quedo {
  id: string;
  slug: string;
}

/** Las corridas del estado (`<slug>/<id>.corrida`), por id. */
export function corridasEnEstado(state: string): Map<string, CorridaEnEstado> {
  const r = new Map<string, CorridaEnEstado>();
  let slugs: string[] = [];
  try {
    slugs = readdirSync(state).filter((n) => {
      try {
        return statSync(path.join(state, n)).isDirectory();
      } catch {
        return false;
      }
    });
  } catch {
    return r;
  }
  for (const slug of slugs) {
    let nombres: string[] = [];
    try {
      nombres = readdirSync(path.join(state, slug));
    } catch {
      continue;
    }
    for (const n of nombres) {
      if (!n.endsWith(".corrida")) continue;
      const id = n.slice(0, -".corrida".length);
      if (!ID.test(id)) continue;
      const campos: Record<string, string> = {};
      for (const l of readFileSync(path.join(state, slug, n), "utf8").split("\n")) {
        const i = l.indexOf("=");
        if (i > 0) campos[l.slice(0, i)] = l.slice(i + 1);
      }
      r.set(id, { slug, ruta: campos.ruta_trabajo ?? "", puesto: campos.puesto ?? "" });
    }
  }
  return r;
}

/** ¿`p` es `dir` o está dentro de `dir`? (`dir` ya resuelto; sin `dir` no hay nada adentro). */
const dentro = (p: string, dir: string) => dir !== "" && (p === dir || p.startsWith(dir.endsWith("/") ? dir : `${dir}/`));

/** Los argumentos de un pid (cmdline completo, sin recortar). */
function argvDe(pid: number, procDir: string): string[] {
  return leerProc(procDir, String(pid), "cmdline").split("\0").filter(Boolean);
}

/** El directorio de trabajo de un pid ("" si no se puede leer). */
function cwdDe(pid: number, procDir: string): string {
  try {
    return readlinkSync(path.join(procDir, String(pid), "cwd"));
  } catch {
    return "";
  }
}

/** Cuántos ms lleva vivo un pid (campo 22 de /proc/<pid>/stat, en ticks de 100 Hz). 0 si no se puede leer (no se cierra). */
function edadMsDe(pid: number, procDir: string): number {
  const stat = leerProc(procDir, String(pid), "stat");
  const ticks = Number(stat.slice(stat.lastIndexOf(")") + 2).split(" ")[19]);
  const uptime = Number(leerProc(procDir, "uptime").split(" ")[0]);
  if (!Number.isFinite(ticks) || !Number.isFinite(uptime) || ticks <= 0) return 0;
  return uptime * 1000 - ticks * 10;
}

export interface OpcionesSobrantes extends OpcionesProc {
  /** El estado de pa (`$STATE`): de ahí salen las corridas y sus logs. */
  state: string;
  /** Ids de las corridas que siguen vivas: sus procesos no se tocan, y su worktree no se usa para cerrar nada. */
  vivas: Set<string>;
  /** El propio `pa` y sus padres (por defecto, este proceso). */
  propio?: number;
  /** Edad mínima para cerrar (ms). Por defecto 10 min. */
  edadMinMs?: number;
  esperaMs?: number;
  pasoMs?: number;
  kill?: (pid: number, senal: NodeJS.Signals) => void;
  dormir?: (ms: number) => Promise<void>;
}

/**
 * Lo que sigue vivo con la etiqueta de una corrida TERMINADA (de este estado, con su `.corrida`) y que es de su worktree (su cwd o
 * algún argumento dentro de él, si ninguna otra corrida viva usa ese worktree) o de un /tmp/pa-prueba-*, y lleva `edadMinMs` vivo.
 * Nunca la corrida del puesto `aca` (el tree principal) ni lo que está en la cadena de `pa`.
 */
export function sobrantesDe(o: OpcionesSobrantes): Sobrante[] {
  const procDir = o.procDir ?? "/proc";
  const corridas = corridasEnEstado(o.state);
  const rutasVivas = new Set<string>();
  for (const id of o.vivas) {
    const ruta = corridas.get(id)?.ruta;
    if (ruta) rutasVivas.add(path.resolve(ruta));
  }
  const no = ancestros(procDir, o.propio ?? process.pid);
  const edadMin = o.edadMinMs ?? EDAD_MIN_MS;
  const r: Sobrante[] = [];
  for (const [id, lista] of procesosPorCorrida({ procDir, plat: o.plat })) {
    const c = corridas.get(id);
    if (!c || o.vivas.has(id) || c.puesto === "aca") continue;
    const ruta = c.ruta ? path.resolve(c.ruta) : "";
    const worktreeLibre = ruta !== "" && !rutasVivas.has(ruta);
    for (const { pid } of lista) {
      if (no.has(pid)) continue;
      const argv = argvDe(pid, procDir);
      const cwd = cwdDe(pid, procDir);
      const lugares = [cwd, ...argv];
      const enWorktree = worktreeLibre && lugares.some((p) => dentro(p, ruta));
      const enPrueba = lugares.some((p) => p.startsWith(TMP_PRUEBA));
      if (!enWorktree && !enPrueba) continue;
      if (edadMsDe(pid, procDir) < edadMin) continue;
      r.push({ id, slug: c.slug, pid, cmd: cmdDe(pid, procDir) });
    }
  }
  return r;
}

/**
 * Baja lo sobrante (SIGTERM; a los `esperaMs` SIGKILL a lo que siga) y deja una línea en el log de la corrida por cada uno que
 * salió. Devuelve lo que salió. Lo que no sale sigue apareciendo como «QUEDÓ VIVO» en `pa --estado`. Sólo Linux.
 */
export async function cerrarSobrantes(o: OpcionesSobrantes): Promise<Sobrante[]> {
  if ((o.plat ?? plataformaActual()) !== "linux") return [];
  const procDir = o.procDir ?? "/proc";
  const kill = o.kill ?? ((pid: number, senal: NodeJS.Signals) => process.kill(pid, senal));
  const dormir = o.dormir ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const paso = o.pasoMs ?? 100;
  const primera = sobrantesDe(o);
  if (!primera.length) return [];
  const senal = (lista: Sobrante[], s: NodeJS.Signals) => {
    for (const p of lista) {
      try {
        kill(p.pid, s);
      } catch {
        /* ya salió */
      }
    }
  };
  const pids = new Set(primera.map((p) => p.pid));
  const siguen = () => sobrantesDe(o).filter((p) => pids.has(p.pid));
  senal(primera, "SIGTERM");
  let quedan = siguen();
  for (let t = 0; quedan.length && t < (o.esperaMs ?? ESPERA_SOBRANTES_MS); t += paso) {
    await dormir(paso);
    quedan = siguen();
  }
  senal(quedan, "SIGKILL");
  if (quedan.length) await dormir(paso);
  const salieron = primera.filter((p) => !procesosDeCorrida(p.id, { procDir, plat: o.plat }).some((q) => q.pid === p.pid));
  for (const p of salieron) {
    try {
      appendFileSync(path.join(o.state, p.slug, `${p.id}.log`), `procesos sobrantes cerrados: ${p.pid} ${p.cmd}\n`);
    } catch {
      /* sin log no se cae: el proceso ya salió */
    }
  }
  return salieron;
}
