// Memoria de los workers: cuánto ocupa cada corrida (se anota al cerrar), cuánto reservar para una nueva según su tipo y qué está
// ocupando la máquina cuando una tiene que esperar. La medición sale del cgroup del scope de la corrida (Linux con systemd); sin él
// (Windows, contenedor, PA_SIN_SLICE) no hay datos y vale el costo fijo de siempre (`PA_RAM_WORKER_MB`).
import { spawnSync } from "node:child_process";
import { appendFileSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

export const ARCHIVO_MEMORIA = "memoria.tsv";
const MUESTRA_MS = 5000;
/** Con menos corridas de ese tipo no hay de qué fiarse: vale el costo fijo. */
const MINIMO_DATOS = 5;
const ULTIMAS = 20;
/** Sobre lo habitual, lo que un worker crece solo (un tsc, un build). Las baterías van aparte: una a la vez, dentro de la reserva. */
const MARGEN_MB = 512;
const PISO_MB = 768;
const TECHO_MB = 6144;

/** El tipo con que se anota y se estima: leer no es lo mismo que escribir código y correr pruebas. */
export const claseDeCorrida = (leer: boolean, tipo: string): string => (leer ? "leer" : tipo.replace(/\s+/g, "-") || "otro");

export interface Medida {
  picoMb: number;
  habitualMb: number;
}

/**
 * Muestrea el scope de la corrida mientras vive `pid`. `terminar()` devuelve la medida, o null si nunca se pudo leer (sin scope).
 * El pico es el `memory.peak` del cgroup y lo habitual, la mediana de la memoria anónima (sin el caché de archivos, que se libera solo).
 */
export function medirScope(pid: number, unidad: string, o: { leer?: (f: string) => string; pasoMs?: number } = {}): { terminar(): Medida | null } {
  const leer = o.leer ?? ((f: string) => readFileSync(f, "latin1"));
  let dir = "";
  let pico = 0;
  const muestras: number[] = [];
  const muestra = () => {
    try {
      if (!dir) {
        // recién lanzado todavía puede estar en el cgroup de pa: se toma recién cuando ya es el suyo
        const cg = leer(`/proc/${pid}/cgroup`).split("\n").find((l) => l.startsWith("0::"))?.slice(3) ?? "";
        if (!unidad || !cg.endsWith(`/${unidad}`)) return;
        dir = `/sys/fs/cgroup${cg}`;
      }
      const anon = Number(/^anon (\d+)$/m.exec(leer(`${dir}/memory.stat`))?.[1] ?? 0);
      if (anon) muestras.push(anon);
      pico = Math.max(pico, Number(leer(`${dir}/memory.peak`)) || 0, anon);
    } catch {
      /* el scope ya cerró, o no hay cgroup v2 */
    }
  };
  const reloj = setInterval(muestra, o.pasoMs ?? MUESTRA_MS);
  reloj.unref();
  const primera = setTimeout(muestra, 300);
  primera.unref();
  return {
    terminar() {
      clearInterval(reloj);
      clearTimeout(primera);
      muestra();
      if (!pico || !muestras.length) return null;
      const orden = [...muestras].sort((a, b) => a - b);
      const mb = (b: number) => Math.round(b / 1048576);
      return { picoMb: mb(pico), habitualMb: mb(orden[Math.floor(orden.length / 2)]!) };
    },
  };
}

export function anotarMemoria(state: string, id: string, clase: string, m: Medida, fecha = new Date().toISOString()): void {
  try {
    appendFileSync(path.join(state, ARCHIVO_MEMORIA), `${fecha}\t${id}\t${clase}\t${m.picoMb}\t${m.habitualMb}\n`);
  } catch {
    /* sin dato: la próxima */
  }
}

/** Cuánto reservar para un worker de esa clase: el percentil 90 de lo habitual de sus últimas corridas más el margen; sin datos, `defecto`. */
export function costoEstimadoMb(state: string, clase: string, defecto: number): number {
  let t: string;
  try {
    t = readFileSync(path.join(state, ARCHIVO_MEMORIA), "utf8");
  } catch {
    return defecto;
  }
  const v: number[] = [];
  for (const l of t.split("\n")) {
    const c = l.split("\t");
    if (c[2] === clase && /^[0-9]+$/.test(c[4] ?? "")) v.push(Number(c[4]));
  }
  const ult = v.slice(-ULTIMAS).sort((a, b) => a - b);
  if (ult.length < MINIMO_DATOS) return defecto;
  const p90 = ult[Math.ceil(ult.length * 0.9) - 1]!;
  return Math.min(TECHO_MB, Math.max(PISO_MB, p90 + MARGEN_MB));
}

/** Las clases con datos suficientes para estimar (las que no llegan a `MINIMO_DATOS` corridas caen al costo fijo, como en `costoEstimadoMb`). */
export function clasesMedidas(state: string): string[] {
  let t: string;
  try {
    t = readFileSync(path.join(state, ARCHIVO_MEMORIA), "utf8");
  } catch {
    return [];
  }
  const n = new Map<string, number>();
  for (const l of t.split("\n")) {
    const c = l.split("\t");
    if (c[2] && /^[0-9]+$/.test(c[4] ?? "")) n.set(c[2], (n.get(c[2]) ?? 0) + 1);
  }
  return [...n].filter(([, k]) => k >= MINIMO_DATOS).map(([clase]) => clase);
}

// ---------------------------------------------------------------- qué ocupa

/** Nombres en palabras simples; lo que no está va con el nombre del programa. */
const NOMBRES: [RegExp, string][] = [
  [/qemu|emulator/i, "el emulador de Android"],
  [/firefox|^zen|chrom|brave|msedge|vivaldi|opera|librewolf|Isolated Web Co|Web Content/i, "el navegador"],
  [/^claude/i, "los agentes de Claude"],
  [/^codex/i, "los agentes de Codex"],
  [/opencode/i, "OpenCode"],
  [/ollama|llama|lmstudio/i, "un modelo de IA local"],
  [/^(trama|trama-motor)/i, "Trama"],
  [/^electron/i, "una app de Electron (pruebas de Trama)"],
  [/^(node|MainThread)/i, "programas de Node (pruebas y herramientas)"],
  [/^(cargo|rustc)/i, "una compilación de Rust"],
  [/^(java|gradle|kotlin)/i, "una compilación de Java o Android"],
  [/^steam|wine|proton|\.exe$/i, "un juego o programa de Windows"],
];

const nombreSimple = (comm: string): string => NOMBRES.find(([re]) => re.test(comm))?.[1] ?? comm.replace(/\.exe$/i, "");

/** Linux: [nombre del programa, MB que ocupa de verdad (anónima y compartida)] de cada proceso. */
function procesosLinux(proc: string): [string, number][] {
  const r: [string, number][] = [];
  for (const n of readdirSync(proc)) {
    if (!/^\d+$/.test(n)) continue;
    try {
      const s = readFileSync(path.join(proc, n, "status"), "latin1");
      const kb = (k: string) => Number(new RegExp(`^${k}:\\s+(\\d+)`, "m").exec(s)?.[1] ?? 0);
      const mb = (kb("RssAnon") + kb("RssShmem")) / 1024;
      if (mb >= 1) r.push([/^Name:\s*(.*)$/m.exec(s)?.[1] ?? "?", mb]);
    } catch {
      /* salió mientras leíamos */
    }
  }
  return r;
}

/** Windows: `tasklist` da nombre y memoria en uso («1.234.567 KB», con los separadores del idioma). */
export function parsearTasklist(salida: string): [string, number][] {
  const r: [string, number][] = [];
  for (const l of salida.split(/\r?\n/)) {
    const c = l.split('","');
    if (c.length < 5) continue;
    const mb = Number(c[4]!.replace(/\D/g, "")) / 1024;
    if (mb >= 1) r.push([c[0]!.replace(/^"/, ""), mb]);
  }
  return r;
}

/** Los tres que más ocupan, en una frase («el emulador de Android, 4,0 GB; …»); "" si no se puede saber. */
export function queOcupa(plat: string, o: { proc?: string; procesos?: [string, number][] } = {}): string {
  let ps: [string, number][] = o.procesos ?? [];
  try {
    if (!o.procesos) {
      if (plat === "linux") ps = procesosLinux(o.proc ?? "/proc");
      else if (plat === "win32") ps = parsearTasklist(spawnSync("tasklist", ["/fo", "csv", "/nh"], { encoding: "utf8", timeout: 10_000, windowsHide: true }).stdout ?? "");
    }
  } catch {
    return "";
  }
  const suma = new Map<string, number>();
  for (const [n, mb] of ps) suma.set(nombreSimple(n), (suma.get(nombreSimple(n)) ?? 0) + mb);
  return [...suma]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([n, mb]) => `${n}, ${(mb / 1024).toFixed(1).replace(".", ",")} GB`)
    .join("; ");
}
