// Lo que una corrida deja vivo al terminar, dentro de SU scope de systemd (Linux). El worker sale con `systemd-run --user --scope`
// (prioridad.ts) con nombre `pa-corrida-<id>.scope`: todo lo que lanzó (mpv, un overlay de prueba, un servidor) queda en ese
// cgroup, y sólo ahí. Al terminar la corrida se manda SIGTERM al scope, se espera hasta 5 s y se manda SIGKILL a lo que quede.
// Por qué no alcanza el cgroup de `pa` (procesos-corrida.ts): el scope es hermano de `pa`, no hijo; por eso la limpieza de
// `bajarDeCorrida` no veía lo del worker (2026-12-11: 12 procesos de un worker de shark quedaron 3 horas).
// `PA_DEJAR_VIVOS=1` (o `PA_DEJAR_PROCESOS=1`) en el lanzamiento o en el entorno del worker: no se baja nada. Sin systemd,
// sin scope o fuera de Linux: no hace nada.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { cmdDe, listaDe, type Quedo } from "./procesos-corrida.ts";
import { plataformaActual, type Plataforma } from "../../rutas.ts";

type Env = Record<string, string | undefined>;
export type ResultadoSistema = { status: number | null; stdout: string };

const ID = /^[A-Za-z0-9._-]+$/;

/** El nombre del scope de una corrida (`pa-corrida-<id>.scope`), o "" si el id no sirve. */
export function unidadDeCorrida(id: string): string {
  return ID.test(id) ? `pa-corrida-${id}.scope` : "";
}

/** ¿El entorno pide dejar vivos los procesos de la corrida? */
export function dejarVivos(env: Env): boolean {
  return env.PA_DEJAR_VIVOS === "1" || env.PA_DEJAR_PROCESOS === "1";
}

/** Los procesos (de todo el sistema) que están en el cgroup `cg` (ruta de /proc/<pid>/cgroup, v2). */
function enCgroup(cg: string, procDir: string): Quedo[] {
  let pids: string[] = [];
  try {
    pids = readdirSync(procDir).filter((x) => /^\d+$/.test(x));
  } catch {
    return [];
  }
  const r: Quedo[] = [];
  for (const p of pids) {
    try {
      const linea = readFileSync(path.join(procDir, p, "cgroup"), "latin1").split("\n").find((l) => l.startsWith("0::"));
      if (linea !== undefined && linea.slice(3) === cg) r.push({ pid: Number(p), cmd: cmdDe(Number(p), procDir) });
    } catch {
      /* el pid salió mientras leíamos */
    }
  }
  return r;
}

function correrSystemctl(args: string[], env: Env): ResultadoSistema {
  try {
    const r = spawnSync("systemctl", ["--user", ...args], { env: env as NodeJS.ProcessEnv, encoding: "utf8", timeout: 10_000, windowsHide: true });
    return { status: r.status, stdout: r.stdout ?? "" };
  } catch {
    return { status: null, stdout: "" };
  }
}

export interface OpcionesLimpieza {
  plat?: Plataforma;
  /** Nombre del scope (`unidadDeCorrida`). */
  unidad: string;
  /** Entorno del lanzamiento y del worker (para `PA_DEJAR_VIVOS`). */
  env?: Env;
  /** Raíz de /proc (pruebas). */
  procDir?: string;
  /** Corre `systemctl --user <args>` (pruebas). */
  systemctl?: (args: string[]) => ResultadoSistema;
  /** Espera total antes del SIGKILL (ms). Por defecto 5000. */
  esperaMs?: number;
  pasoMs?: number;
  dormir?: (ms: number) => Promise<void>;
}

/**
 * Baja lo que quedó vivo en el scope de la corrida. Devuelve lo que había al empezar (vacío si no se bajó nada).
 */
export async function limpiarScope(o: OpcionesLimpieza): Promise<Quedo[]> {
  if ((o.plat ?? plataformaActual()) !== "linux") return [];
  if (!o.unidad || !ID.test(o.unidad.replace(/\.scope$/, "")) || dejarVivos(o.env ?? {})) return [];
  const procDir = o.procDir ?? "/proc";
  const sys = o.systemctl ?? ((args: string[]) => correrSystemctl(args, o.env ?? {}));
  const dormir = o.dormir ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const paso = o.pasoMs ?? 100;

  // ControlGroup de la unidad: vacío si el scope no existe (sin systemd, o el worker salió sin scope).
  const cg = sys(["show", "-p", "ControlGroup", "--value", o.unidad]).stdout.trim();
  if (!cg.startsWith("/")) return [];
  const lista = enCgroup(cg, procDir);
  if (!lista.length) return [];

  sys(["kill", "--kill-whom=all", "--signal=SIGTERM", o.unidad]);
  let siguen = enCgroup(cg, procDir);
  for (let t = 0; siguen.length && t < (o.esperaMs ?? 5000); t += paso) {
    await dormir(paso);
    siguen = enCgroup(cg, procDir);
  }
  if (siguen.length) sys(["kill", "--kill-whom=all", "--signal=SIGKILL", o.unidad]);
  sys(["stop", o.unidad]); // ya vacío: systemd lo saca; si no existe, no importa
  return lista;
}

/** La línea de log al limpiar, o "" si no se bajó nada. */
export function avisoLimpiados(q: Quedo[]): string {
  if (!q.length) return "";
  return `pa: limpié ${q.length} proceso(s) que quedaron vivos: ${listaDe(q)}\n`;
}
