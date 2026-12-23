// Lo que anota `pa --integrar`: un renglón JSON por corrida integrada, en `$PA_STATE/registro-cambios/AAAA-MM.jsonl`. Con eso se sabe
// qué chat hizo cada commit y de qué tipo dijo el worker que era. Se guardan 12 meses.
import { mkdir, readdir, readFile, rm, stat } from "node:fs/promises";
import path from "node:path";
import { agregarLinea } from "./cli/base/archivo.ts";
import { TIPOS_CAMBIO, type RenglonChat, type TipoCambio } from "./registro-contrato.ts";

export const carpetaRegistro = (paState: string) => path.join(paState, "registro-cambios");

const MESES_GUARDADOS = 12;
const COMMITS_MAX = 200;
const ASUNTOS_MAX = 5;
const MES = /^\d{4}-\d{2}\.jsonl$/;

export type Anotado = {
  v: 1;
  ts: number;
  corrida: string;
  proyecto: string;
  jefe: string;
  jefeId: string;
  commits: string[];
  asuntos: string[];
  tipo: TipoCambio | null;
  frase: string | null;
};

const dos = (n: number) => String(n).padStart(2, "0");

export async function anotar(paState: string, d: Omit<Anotado, "v">): Promise<void> {
  const dir = carpetaRegistro(paState);
  await mkdir(dir, { recursive: true });
  const f = new Date(d.ts);
  const fila: Anotado = { v: 1, ...d, commits: d.commits.slice(0, COMMITS_MAX), asuntos: d.asuntos.slice(0, ASUNTOS_MAX).map((a) => a.slice(0, 160)) };
  await agregarLinea(path.join(dir, `${f.getFullYear()}-${dos(f.getMonth() + 1)}.jsonl`), JSON.stringify(fila));
  const viejos = (await readdir(dir)).filter((n) => MES.test(n)).sort().slice(0, -MESES_GUARDADOS);
  for (const n of viejos) await rm(path.join(dir, n), { force: true });
}

function parsear(linea: string): Anotado | null {
  try {
    const x = JSON.parse(linea) as Partial<Anotado>;
    if (x?.v !== 1 || typeof x.corrida !== "string" || typeof x.proyecto !== "string" || !Array.isArray(x.commits)) return null;
    return {
      v: 1,
      ts: Number(x.ts) || 0,
      corrida: x.corrida,
      proyecto: x.proyecto,
      jefe: typeof x.jefe === "string" ? x.jefe : "",
      jefeId: typeof x.jefeId === "string" ? x.jefeId : "",
      commits: x.commits.filter((c): c is string => typeof c === "string"),
      asuntos: Array.isArray(x.asuntos) ? x.asuntos.filter((c): c is string => typeof c === "string") : [],
      tipo: TIPOS_CAMBIO.includes(x.tipo as TipoCambio) ? (x.tipo as TipoCambio) : null,
      frase: typeof x.frase === "string" && x.frase ? x.frase : null,
    };
  } catch {
    return null; // un renglón roto o a medio escribir
  }
}

const leidos = new Map<string, { marca: string; filas: Anotado[] }>();

/** Todo lo anotado, en orden de escritura. Cada mes se vuelve a leer sólo si cambió. */
export async function anotados(paState: string): Promise<Anotado[]> {
  const dir = carpetaRegistro(paState);
  const nombres = (await readdir(dir).catch(() => [] as string[])).filter((n) => MES.test(n)).sort();
  const r: Anotado[] = [];
  for (const n of nombres) {
    const archivo = path.join(dir, n);
    const s = await stat(archivo).catch(() => null);
    if (!s) continue;
    const marca = `${s.mtimeMs}:${s.size}`;
    let c = leidos.get(archivo);
    if (c?.marca !== marca) {
      const texto = await readFile(archivo, "utf8").catch(() => "");
      c = { marca, filas: texto.split("\n").map(parsear).filter((x): x is Anotado => x !== null) };
      leidos.set(archivo, c);
    }
    r.push(...c.filas);
  }
  return r;
}

/** Los renglones de un chat, lo más nuevo primero. */
export function renglonesDe(filas: readonly Anotado[], jefeId: string, revertidas: ReadonlySet<string>, max = 100): RenglonChat[] {
  if (!jefeId) return [];
  return filas
    .filter((f) => f.jefeId === jefeId)
    .slice(-max)
    .reverse()
    .map((f) => ({ ts: f.ts, corrida: f.corrida, proyecto: f.proyecto, tipo: f.tipo, frase: f.frase, asuntos: f.asuntos, commits: f.commits.length, revertido: revertidas.has(f.corrida) }));
}
