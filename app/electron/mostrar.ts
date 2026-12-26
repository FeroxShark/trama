// La marca de «volvé a la vista» (`$HILOS_STATE/mostrar`): con la unidad de systemd Trama arranca escondida, así que quien se va a
// propósito con la ventana a la vista (instalar una versión, `systemctl restart`, `app.relaunch`) la deja para el que viene. También
// la escribe el lanzador (`echo foco`, scripts/instalar.sh). Se gasta al leerla y vence a los minutos: la de ayer no abre nada.
// Sin `electron`: lo prueba tests/mostrar.test.ts. Windows tiene la suya en windows/src/reaparecer.js.
import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";

export const MOSTRAR_VALE_MS = 5 * 60_000;

/** `version`: la que corría al anotarla (la del lanzador no la trae). */
export type Mostrar = { foco: boolean; version: string | null };

/** Sólo una ventana a la vista deja marca: escondida vuelve escondida. */
export function anotarMostrar(archivo: string, v: { visible: boolean; foco: boolean; version: string }): void {
  if (!v.visible) return;
  try {
    mkdirSync(path.dirname(archivo), { recursive: true });
    writeFileSync(archivo, `${v.foco ? "foco" : "sin-foco"}\n${v.version}\n`);
  } catch {
    // Sin disco vuelve escondida; salir no se traba por esto.
  }
}

/** Lee la marca y la borra. Vencida, rota o ausente: `null`. */
export function gastarMostrar(archivo: string, ahora = Date.now()): Mostrar | null {
  try {
    const fresca = ahora - statSync(archivo).mtimeMs < MOSTRAR_VALE_MS;
    const [dice, version] = readFileSync(archivo, "utf8").split("\n").map((l) => l.trim());
    rmSync(archivo, { force: true });
    if (!fresca || (dice !== "foco" && dice !== "sin-foco")) return null;
    return { foco: dice === "foco", version: version || null };
  } catch {
    return null;
  }
}

export const cambioDeVersion = (m: Mostrar | null, actual: string): boolean => !!m?.version && m.version !== actual;
