// Guardia GPU del indexado de memoria buscable (memoria-buscable.md §1). Sólo el reindexado masivo puede usar la 3090, y sólo
// si NO hay juego ni Moonlight activos y la VRAM libre alcanza. Todo lo demás (consultas, lotes chicos, Windows, juego, estado
// desconocido, errores de los comandos) cae a CPU: falla cerrado. Lee `trama-tope-juego --json` y `vram --json` por `ejecutar`
// (inyectado: los tests no corren nada real). Pedazo 4: todavía no lo llama nadie (se cablea en el pedazo 5/6).
import path from "node:path";
import { resolverBinario } from "./binario.ts";
import { resolverMotor } from "./cli/pa/entorno.ts";
import { parsearVram } from "./vram.ts";

/** Desde cuántos fragmentos un lote se considera masivo (antes, siempre CPU). */
export const LOTE_MASIVO = 50;
/** VRAM libre mínima para entrar a la GPU: el modelo ocupa ~450 MiB y nunca compite con un LLM cargado. */
export const VRAM_MIN_MIB = 2048;

export type ResultadoGuardia = { gpu: boolean; motivo: string };

/** Lo que la guardia necesita leer del equipo. `juego` es el estado de `trama-tope-juego`: `"si" | "no" | "desconocido"` o `null` si no se pudo leer. */
export type DatosGuardia = {
  plataforma: string;
  lote: number;
  juego: string | null;
  vram: { libreMiB: number } | null;
};

/** Decide GPU o CPU con los datos ya leídos. Puro. El orden importa: lo más barato y lo que prohíbe la política va primero. */
export function decidirGpu(d: DatosGuardia): ResultadoGuardia {
  if (d.plataforma === "win32") return { gpu: false, motivo: "Windows: sin política de juego verificada, siempre CPU" };
  if (d.lote < LOTE_MASIVO) return { gpu: false, motivo: `lote chico (${d.lote} < ${LOTE_MASIVO}): CPU` };
  if (d.juego !== "no") return { gpu: false, motivo: `juego: ${d.juego ?? "sin dato"}, CPU` };
  if (!d.vram) return { gpu: false, motivo: "VRAM sin dato: CPU" };
  if (d.vram.libreMiB < VRAM_MIN_MIB) return { gpu: false, motivo: `VRAM libre ${d.vram.libreMiB} MiB < ${VRAM_MIN_MIB}: CPU` };
  return { gpu: true, motivo: "lote masivo, sin juego y VRAM libre" };
}

/** Los dos comandos de la guardia; por defecto se resuelven en el PATH o `~/.local/bin` (`comandosGpu`). */
export type ComandosGpu = { tope: string; vram: string };

export type DepsGuardia = {
  plataforma: string;
  lote: number;
  comandos: ComandosGpu;
  /** Corre un programa y devuelve su stdout; si falla, rechaza. */
  ejecutar: (bin: string, args: string[], o: { timeout: number }) => Promise<string>;
};

/** Lee `trama-tope-juego --json` → el estado del juego, o `null` si la salida no es la esperada. */
export function estadoJuego(salida: string): string | null {
  try {
    const j = JSON.parse(salida) as { estado?: unknown };
    return j && typeof j.estado === "string" && ["si", "no", "desconocido"].includes(j.estado) ? j.estado : null;
  } catch {
    return null;
  }
}

/**
 * Corre la guardia completa. En Windows no ejecuta nada. Con lote chico tampoco consulta (ahorra dos procesos). Cualquier error
 * de los comandos se toma como «sin dato», o sea CPU. Llamarla en cada tanda, no una vez.
 */
export async function evaluarGuardiaGpu(d: DepsGuardia): Promise<ResultadoGuardia> {
  if (d.plataforma === "win32") return decidirGpu({ plataforma: d.plataforma, lote: d.lote, juego: null, vram: null });
  if (d.lote < LOTE_MASIVO) return decidirGpu({ plataforma: d.plataforma, lote: d.lote, juego: null, vram: null });
  let juego: string | null = null;
  try {
    juego = estadoJuego(await d.ejecutar(d.comandos.tope, ["--json"], { timeout: 10_000 }));
  } catch {
    juego = null;
  }
  let vram: { libreMiB: number } | null = null;
  try {
    const e = parsearVram(await d.ejecutar(d.comandos.vram, ["--json"], { timeout: 15_000 }));
    vram = e ? { libreMiB: e.libreMiB } : null;
  } catch {
    vram = null;
  }
  return decidirGpu({ plataforma: d.plataforma, lote: d.lote, juego, vram });
}

/** El instalador de Linux deja `trama-tope-juego` junto a los binarios del motor, que pueden quedar fuera del PATH. */
export function comandosGpu(env: NodeJS.ProcessEnv, home: string): ComandosGpu {
  const nombreTope = "trama-tope-juego";
  const tope = resolverBinario(nombreTope, "TRAMA_TOPE_JUEGO", env, home);
  return {
    tope: process.platform === "linux" && !env.TRAMA_TOPE_JUEGO && tope === nombreTope
      ? path.join(resolverMotor(env, { home }).bin, nombreTope)
      : tope,
    vram: resolverBinario("vram", "HILOS_VRAM", env, home),
  };
}
