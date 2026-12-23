// Las otras dos fuentes del registro: los tokens (el historial que ya arma electron/historial.ts) y los paquetes (pacman.log).
// Las dos quedan resumidas en el caché: un archivo que no cambió no se vuelve a leer.
import { open, readFile, stat } from "node:fs/promises";
import path from "node:path";
import type { FilaUso } from "./registro-calculo.ts";

export type Resumido<T> = { marca: string; filas: T[] };
export type PaqueteLeido = [dia: string, accion: "puesto" | "sacado", nombre: string];

const marcaDe = (archivo: string) => stat(archivo).then((s) => ({ marca: `${s.mtimeMs}:${s.size}`, tam: s.size }), () => null);

type Sesion = { proyecto?: unknown; rol?: unknown; dias?: Record<string, { modelos?: Record<string, { entrada?: number; cacheCreado?: number; salida?: number }> }> };

export function filasDeMes(mes: { sesiones?: Record<string, Sesion> }): FilaUso[] {
  const suma = new Map<string, number>();
  for (const s of Object.values(mes?.sesiones ?? {})) {
    for (const [dia, x] of Object.entries(s.dias ?? {})) {
      let n = 0;
      for (const u of Object.values(x.modelos ?? {})) n += (u.entrada ?? 0) + (u.cacheCreado ?? 0) + (u.salida ?? 0);
      const k = `${dia}\n${typeof s.proyecto === "string" ? s.proyecto : ""}\n${String(s.rol)}`;
      suma.set(k, (suma.get(k) ?? 0) + n);
    }
  }
  return [...suma].map(([k, n]) => {
    const [dia, proyecto, rol] = k.split("\n");
    return [dia!, proyecto!, rol!, n];
  });
}

/** Los meses que pueden tener gasto de los últimos 30 días (una sesión se guarda en el mes en que empezó). */
export function mesesDeUso(ahora: number): string[] {
  const d = new Date(ahora);
  return [0, 1, 2].map((i) => {
    const m = new Date(d.getFullYear(), d.getMonth() - i, 1);
    return `${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, "0")}`;
  });
}

export async function leerUso(hilosState: string, ahora: number, previo: Record<string, Resumido<FilaUso>>): Promise<Record<string, Resumido<FilaUso>>> {
  const r: Record<string, Resumido<FilaUso>> = {};
  for (const mes of mesesDeUso(ahora)) {
    const archivo = path.join(hilosState, "historial", `${mes}.json`);
    const s = await marcaDe(archivo);
    if (!s) continue;
    if (previo[mes]?.marca === s.marca) {
      r[mes] = previo[mes];
      continue;
    }
    try {
      r[mes] = { marca: s.marca, filas: filasDeMes(JSON.parse(await readFile(archivo, "utf8"))) };
    } catch {
      if (previo[mes]) r[mes] = previo[mes]; // a medio escribir: vale lo anterior
    }
  }
  return r;
}

/** Del final del log alcanza: 30 días de paquetes entran de sobra. */
const COLA = 4 * 1024 * 1024;
const LINEA = /^\[(\d{4}-\d{2}-\d{2})[^\]]*\] \[ALPM\] (installed|removed) (\S+)/;

export function paquetesDe(texto: string): PaqueteLeido[] {
  const r: PaqueteLeido[] = [];
  for (const l of texto.split("\n")) {
    const m = LINEA.exec(l);
    if (m) r.push([m[1]!, m[2] === "installed" ? "puesto" : "sacado", m[3]!]);
  }
  return r;
}

/** null: no hay log en esta máquina. */
export async function leerPaquetes(archivo: string, previo: Resumido<PaqueteLeido> | null): Promise<Resumido<PaqueteLeido> | null> {
  const s = await marcaDe(archivo);
  if (!s) return null;
  if (previo?.marca === s.marca) return previo;
  const f = await open(archivo, "r").catch(() => null);
  if (!f) return null;
  try {
    const largo = Math.min(s.tam, COLA);
    const b = Buffer.alloc(largo);
    const { bytesRead } = await f.read(b, 0, largo, s.tam - largo);
    return { marca: s.marca, filas: paquetesDe(b.toString("utf8", 0, bytesRead)).slice(-3000) };
  } finally {
    await f.close();
  }
}
