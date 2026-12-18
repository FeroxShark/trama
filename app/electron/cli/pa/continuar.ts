// Seguir en la MISMA rama una tarea que se cortó por cupo a la mitad (2026-12-17): se commitea lo suelto del worktree y el motor siguiente
// recibe la tarea entera más qué quedó hecho. Antes sólo se relanzaba si el corte era al arrancar, y lo hecho se perdía en una rama suelta.
import { git } from "../base/git.ts";
import { resumenDeTranscript } from "../../resumen-traspaso.ts";
import type { Pa } from "./entorno.ts";
import type { Corrida, Lanzamiento } from "./lanzar.ts";
import { secretoDelResumen } from "./seguir-con.ts";
import { commitearCambiosDelWorker } from "./worktrees.ts";

const TOPE_LISTA = 3000;

async function salida(pa: Pa, c: Corrida, args: string[]): Promise<string> {
  const r = await git(["-C", c.rutaTrabajo, ...args], { env: pa.env });
  return r.codigo === 0 ? r.salida.trimEnd() : "";
}

/** Lo que quedó de un intento cortado: "nada", "rama" (commits en la rama, y lo que no se pudo commitear) o "ajeno" (cambios sueltos en el tree principal: pueden ser de otro). */
export type Hecho = "nada" | "rama" | "ajeno";

/** Guarda en la rama lo que el intento cortado dejó sin commitear y dice si hay algo hecho. */
export async function guardarLoHecho(pa: Pa, lz: Lanzamiento): Promise<Hecho> {
  const c = lz.c;
  if (c.leer) return "nada";
  if (await salida(pa, c, ["status", "--porcelain"])) {
    if (!c.usaWorktree || !c.tengoLock) return "ajeno";
    try {
      await commitearCambiosDelWorker({ pa, proyecto: c.proyecto, ruta: c.ruta, slug: c.slug, dir: lz.dir, ts: c.ts }, c.rutaTrabajo, c.rama);
    } catch (e) {
      pa.io.err(`pa: no pude commitear lo que dejó el intento cortado: ${(e as Error).message}. Queda suelto en el worktree.\n`);
    }
  }
  return (await salida(pa, c, ["rev-list", "--count", `${c.base || "HEAD"}..HEAD`])) !== "0" || (await salida(pa, c, ["status", "--porcelain"])) ? "rama" : "nada";
}

/**
 * La nota para el motor que sigue: quién empezó, los commits, los archivos y, si el cortado era Claude, el resumen de su conversación. Se
 * pide ANTES de cambiar `lz.c`; `aplicar` la pone en la tarea del motor nuevo (sin el resumen si trae un secreto y el motor es de otra empresa).
 */
export async function notaDeLoHecho(pa: Pa, lz: Lanzamiento): Promise<{ aplicar: () => void }> {
  const c = lz.c;
  const base = c.base || "HEAD";
  const anterior = c.modelo;
  const commits = (await salida(pa, c, ["log", "--oneline", "--no-decorate", "-n", "30", `${base}..HEAD`])).slice(0, TOPE_LISTA);
  const archivos = (await salida(pa, c, ["diff", "--stat", base])).slice(-TOPE_LISTA);
  const resumen = !c.motor || c.motor === "claude" || c.motor === "ollama" ? await resumenDeTranscript(lz.transcript, { modeloAnterior: anterior, motivo: "sin cupo" }).catch(() => null) : null;
  lz.tareaEntera ??= c.tarea;
  const entera = lz.tareaEntera;
  const nota = `\n\n---\nESTA TAREA YA ESTÁ EMPEZADA. La hacía ${anterior}, que se cortó por cupo, en esta misma rama y esta misma carpeta (${c.rama || "sin rama propia"}).\nNo arranques de cero ni lo rehagas: mirá lo hecho (git log ${base}..HEAD, git diff ${base}), compará con la tarea de arriba y hacé sólo lo que falta. El último commit puede haber quedado a medio hacer: verificalo.\n\nCommits hechos:\n${commits || "(ninguno)"}\n\nArchivos tocados:\n${archivos || "(ninguno)"}\n`;
  return {
    aplicar: () => {
      const conResumen = resumen ? `${nota}\nDe la conversación anterior:\n${resumen}\n` : nota;
      c.tarea = entera + (secretoDelResumen(c.motor ?? "claude", c.modelo, conResumen) ? nota : conResumen);
    },
  };
}
