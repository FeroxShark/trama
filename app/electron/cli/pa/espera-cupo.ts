// `<id>.cupo`: la corrida que cortó el límite de Claude y sigue sola cuando se renueva. La escribe `pa` al cortarse y es lo que sobrevive a
// cerrar Trama y a apagar la máquina: `pa --hilos` la muestra «espera cupo» y Trama (electron/retomar-workers.ts) la relanza si no quedó ningún
// `pa` esperando adentro. Lo prueba tests/espera-cupo.test.ts.
import { closeSync, openSync, readdirSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { escribirAtomicoSync } from "../base/archivo.ts";
import { ajustesCierreDe } from "../../cierre-cupo.ts";
import { leerUsoClaude, volvioAntes, type VentanaCorte } from "../../cupo-volvio.ts";

/** Cuántas veces sigue sola una corrida (con sus continuaciones) después de un corte: a la siguiente queda como fallo. */
export const MAX_RETOMAS = 3;

export type EsperaCupo = {
  version: 1;
  /** ¿Está esperando ahora? `false`: ya siguió, y el registro queda sólo por la cuenta de `retomas`. */
  esperando: boolean;
  /** Epoch s en que vuelve el cupo. */
  vuelve: number;
  /** Las veces que siguió (o va a seguir) sola, contando ésta. */
  retomas: number;
  modelo: string;
  effort: string;
  /** Epoch s del corte y la ventana que lo causó: con eso se nota si el cupo vuelve antes (cupo-volvio.ts). Sin `desde` vale sólo la hora. */
  desde?: number;
  ventana?: VentanaCorte | null;
  /** La corrida nueva que la va a seguir y todavía hace cola: si muere ahí, ésta se vuelve a relanzar. */
  relevo?: string;
};

const archivo = (dir: string, id: string) => path.join(dir, `${id}.cupo`);
/** La marca de que alguien ya se llevó ese corte (`retomas` lo identifica). */
const toma = (dir: string, id: string, retomas: number) => path.join(dir, `${id}.cupo-toma${retomas}`);

export function leerEspera(dir: string, id: string): EsperaCupo | null {
  try {
    const j = JSON.parse(readFileSync(archivo(dir, id), "utf8")) as Partial<EsperaCupo> | null;
    return j && j.version === 1 && typeof j.esperando === "boolean" && typeof j.vuelve === "number" && typeof j.retomas === "number" && typeof j.modelo === "string" && typeof j.effort === "string"
      ? (j as EsperaCupo)
      : null;
  } catch {
    return null;
  }
}

export function ponerEspera(dir: string, id: string, e: Omit<EsperaCupo, "version">): void {
  escribirAtomicoSync(archivo(dir, id), JSON.stringify({ version: 1, ...e }) + "\n");
}

/**
 * Le pone otra hora (y cuenta una vez más) al corte `retomas` de esa corrida, o la saca de la espera (`vuelve: null`). Sólo si en disco sigue esperando ese
 * mismo corte: la lista de quien llama puede ser vieja, y escribir igual revive a una que pararon. `cayo`: la que la iba a seguir murió en cola; si hay una
 * anotada y no se sabe que murió, tampoco se toca. Devuelve si escribió.
 */
export function posponerEspera(dir: string, id: string, retomas: number, vuelve: number | null, cayo = false): boolean {
  const e = leerEspera(dir, id);
  if (!e?.esperando || e.retomas !== retomas || (e.relevo && !cayo)) return false;
  if (vuelve === null) quitarEspera(dir, id);
  else ponerEspera(dir, id, { esperando: true, vuelve, retomas: retomas + 1, modelo: e.modelo, effort: e.effort });
  return true;
}

export function quitarEspera(dir: string, id: string): void {
  for (const f of [archivo(dir, id), ...Array.from({ length: MAX_RETOMAS }, (_, i) => toma(dir, id, i + 1))]) rmSync(f, { force: true });
}

/** ¿Volvió antes de la hora el cupo de esa corrida? Según la última lectura que dejó Trama, posterior al corte. */
export function volvioEspera(e: EsperaCupo | null, paState: string, cuenta: string, env: NodeJS.ProcessEnv, home?: string, ahora = Math.floor(Date.now() / 1000)): boolean {
  return !!e?.esperando && typeof e.desde === "number" && e.vuelve > ahora && volvioAntes(leerUsoClaude(paState, cuenta, env, home), { desde: e.desde, modelo: e.modelo, ventanas: e.ventana ? [e.ventana] : [] }, ahora);
}

/** La que espera cupo y va a seguir `id`, si hay una. */
export function relevadaPor(dir: string, id: string): string | null {
  try {
    for (const f of readdirSync(dir)) if (f.endsWith(".cupo") && leerEspera(dir, f.slice(0, -5))?.relevo === id) return f.slice(0, -5);
  } catch {
    /* sin carpeta no hay ninguna */
  }
  return null;
}

/**
 * Se lleva ese corte para relanzarlo: true a uno solo, aunque lo pidan dos a la vez o Trama se reinicie en el medio. Si ya no espera (la pararon después
 * de leer la lista), a nadie.
 */
export function tomarEspera(dir: string, id: string, retomas: number): boolean {
  const e = leerEspera(dir, id);
  if (!e?.esperando || e.retomas !== retomas) return false;
  try {
    closeSync(openSync(toma(dir, id, retomas), "wx"));
    return true;
  } catch {
    return false;
  }
}

/** `cierre.retomar_solo` de modelos.json: apagado a mano, nada sigue solo. Sin archivo, roto o sin la clave, lo de fábrica. */
export function retomaSolo(archivoModelos: string): boolean {
  try {
    return ajustesCierreDe((JSON.parse(readFileSync(archivoModelos, "utf8")) as { cierre?: unknown } | null)?.cierre).retomar_solo;
  } catch {
    return ajustesCierreDe(undefined).retomar_solo;
  }
}
