// El tope por carga de la CPU de `pa` (2026-12-21): con la PC ahogada no se admite otro worker; hace cola y entra solo. Va al lado del tope por
// RAM (`ramAlcanza`) y sale de `/proc/loadavg` (1 minuto, por núcleo) y `/proc/pressure/cpu` (`some avg60`, si el kernel la tiene).
// Sin esos datos (Windows, macOS) no frena a nadie. Los archivos se buscan al lado de `PA_MEMINFO`: quien fija la RAM fija también la carga.
import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Pa } from "./entorno.ts";

/** Carga de 1 minuto por núcleo y % del último minuto con tareas esperando CPU, desde donde no entra otro (`PA_CARGA_MAX`, `PA_PRESION_MAX`; 0 apaga ese tope). */
export const CARGA_MAX = 2;
export const PRESION_MAX = 60;
/** Una vez que frenó, vuelve a admitir recién por debajo de esta parte del límite: sin esto entra y sale todo el tiempo en el borde. */
export const VUELVE = 0.75;
/** La marca de «frenado» que nadie renovó en este tiempo no vale: los que esperaban ya no están. */
const MARCA_VENCE_MS = 5 * 60_000;

export interface Carga {
  porNucleo: number | null;
  presion: number | null;
  /** Vacío si entra. */
  motivo: string;
}

const leer = (f: string): string => {
  try {
    return readFileSync(f, "utf8");
  } catch {
    return "";
  }
};
const tope = (v: string | undefined, def: number) => (v !== undefined && /^\d+([.]\d+)?$/.test(v) ? Number(v) : def);
const es = (n: number) => String(Math.round(n * 10) / 10).replace(".", ",");

/** Lo que mide el sistema ahora; null lo que no se sabe. */
export function medirCarga(pa: Pick<Pa, "env" | "plat">, nucleos = os.availableParallelism()): Pick<Carga, "porNucleo" | "presion"> {
  if (pa.plat !== "linux" && !pa.env.PA_MEMINFO) return { porNucleo: null, presion: null };
  const proc = path.dirname(pa.env.PA_MEMINFO || "/proc/meminfo");
  const l = /^(\d+([.]\d+)?)\s/.exec(leer(path.join(proc, "loadavg")));
  const p = /^some\b.*\bavg60=(\d+([.]\d+)?)/m.exec(leer(path.join(proc, "pressure", "cpu")));
  return { porNucleo: l ? Number(l[1]) / Math.max(1, nucleos) : null, presion: p ? Number(p[1]) : null };
}

/**
 * ¿Entra otro worker con esta carga? Sin ninguno corriendo entra siempre (si la carga es de otra cosa, esperar no la baja). La marca
 * `lock/@carga` recuerda que está frenado, para todos los `pa`; con `mirar` (`pa --estado`) no se toca.
 */
export function cargaAlcanza(pa: Pick<Pa, "env" | "plat" | "lockdir">, vivos: number, o: { mirar?: boolean; nucleos?: number } = {}): Carga {
  const marca = path.join(pa.lockdir, "@carga");
  const m = medirCarga(pa, o.nucleos);
  let edad = Infinity;
  try {
    edad = Date.now() - statSync(marca).mtimeMs;
  } catch {
    /* no está frenado */
  }
  const frenado = edad < MARCA_VENCE_MS;
  const maxC = tope(pa.env.PA_CARGA_MAX, CARGA_MAX);
  const maxP = tope(pa.env.PA_PRESION_MAX, PRESION_MAX);
  const k = frenado ? VUELVE : 1;
  const partes: string[] = [];
  if (vivos > 0) {
    if (maxC > 0 && m.porNucleo !== null && m.porNucleo > maxC * k) partes.push(`carga ${es(m.porNucleo)} por núcleo, entra con ${es(maxC * VUELVE)} o menos`);
    if (maxP > 0 && m.presion !== null && m.presion > maxP * k) partes.push(`programas esperando CPU el ${es(m.presion)} % del último minuto, entra con ${es(maxP * VUELVE)} % o menos`);
  }
  if (!o.mirar) {
    if (partes.length && edad > 5000) {
      mkdirSync(pa.lockdir, { recursive: true });
      writeFileSync(marca, "");
    } else if (!partes.length && edad !== Infinity) rmSync(marca, { force: true });
  }
  return { ...m, motivo: partes.length ? `carga: la PC está muy ocupada (${partes.join("; ")}); entra sola cuando afloje o cuando no quede otro worker corriendo` : "" };
}

/** Carga por núcleo, % del último minuto con tareas esperando CPU y % de CPU ocupada desde donde una tarea de fondo (`--fondo`) espera a otro momento. */
export const FONDO_CARGA = 0.7;
export const FONDO_PRESION = 20;
export const FONDO_CPU = 50;

/** El % de CPU ocupada mientras pasa `ms` (sirve en cualquier sistema). */
export async function cpuOcupada(ms = 1000, tomar: () => { times: { idle: number; user: number; nice: number; sys: number; irq: number } }[] = os.cpus): Promise<number> {
  const suma = () => tomar().reduce((a, c) => ({ idle: a.idle + c.times.idle, todo: a.todo + c.times.idle + c.times.user + c.times.nice + c.times.sys + c.times.irq }), { idle: 0, todo: 0 });
  const a = suma();
  await new Promise((r) => setTimeout(r, ms));
  const b = suma();
  const todo = b.todo - a.todo;
  return todo > 0 ? 100 * (1 - (b.idle - a.idle) / todo) : 0;
}

/** ¿La PC está ocupada en otra cosa? Para las limpiezas que corren solas. En Linux, por la carga y la presión; donde no están (Windows), por la CPU de ahora. */
export async function pcCargada(pa: Pick<Pa, "env" | "plat">, o: { nucleos?: number; cpu?: () => Promise<number> } = {}): Promise<boolean> {
  const m = medirCarga(pa, o.nucleos);
  if (m.porNucleo === null && m.presion === null) return (await (o.cpu ?? cpuOcupada)()) > FONDO_CPU;
  return (m.porNucleo ?? 0) > FONDO_CARGA || (m.presion ?? 0) > FONDO_PRESION;
}
