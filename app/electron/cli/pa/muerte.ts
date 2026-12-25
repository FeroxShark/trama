// Por qué murió una corrida `--async` antes de arrancar (en cola, o rechazada al salir). Queda en `<id>.muerte` (`clase=`, `motivo=`, `ts=`)
// y en el `.log`, que si no queda vacío; y en el `.err`, de donde lo toma el aviso al líder (avisos-worker-disco.ts). Escribe el primero
// que lo sabe: el que la baja (`--parar`, `--matar`), la propia corrida (una señal, un error) y, si murió de golpe, el que la encuentra.
import { appendFileSync, existsSync, rmSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { ahoraS, fechaHora, leerCampo, leerTexto } from "./corridas.ts";

/** `parada`: la bajaron a propósito; `senal`: la cerró el sistema; `error`: salió sola con un código; `golpe`: desapareció sin decir nada. */
export type ClaseMuerte = "parada" | "senal" | "error" | "golpe";
export interface Muerte {
  clase: ClaseMuerte;
  motivo: string;
  /** Cuándo murió (epoch en segundos). */
  ts: number;
}

const enUnaLinea = (t: string) => t.replace(/\s+/g, " ").trim().slice(0, 400);
const mtimeS = (f: string): number => {
  try {
    return Math.floor(statSync(f).mtimeMs / 1000);
  } catch {
    return 0;
  }
};

/** Lo que se anotó de esa corrida, o null. */
export function leerMuerte(dir: string, id: string): Muerte | null {
  const f = path.join(dir, `${id}.muerte`);
  const motivo = leerCampo(f, "motivo");
  return motivo ? { clase: (leerCampo(f, "clase") || "golpe") as ClaseMuerte, motivo, ts: Number(leerCampo(f, "ts")) || mtimeS(f) } : null;
}

/** Anota la causa si nadie la anotó antes (la primera es la que más sabe). Nunca tira. */
export function anotarMuerte(dir: string, id: string, clase: ClaseMuerte, motivo: string, ts = ahoraS()): void {
  const m = enUnaLinea(motivo);
  try {
    writeFileSync(path.join(dir, `${id}.muerte`), `clase=${clase}\nmotivo=${m}\nts=${ts}\n`, { flag: "wx" });
  } catch {
    return;
  }
  for (const e of ["log", "err"]) {
    const f = path.join(dir, `${id}.${e}`);
    try {
      // con un error, el `.log` ya tiene lo que dijo la corrida
      if (!(clase === "error" && leerTexto(f))) appendFileSync(f, `pa: no llegó a arrancar: ${m}.\n`);
    } catch {
      /* el `.muerte` ya lo dice */
    }
  }
}

/** No murió al final (no se la pudo bajar): lo anotado no vale. */
export const olvidarMuerte = (dir: string, id: string) => rmSync(path.join(dir, `${id}.muerte`), { force: true });

/** Con qué estaba esperando, para sumarlo al motivo. */
const esperaba = (dir: string, id: string) => {
  const c = enUnaLinea(leerTexto(path.join(dir, `${id}.cola`)));
  return c ? `; esperaba: ${c}` : "";
};

/**
 * La causa de una corrida muerta sin arrancar: lo anotado o, si nadie anotó nada, lo que se puede deducir (y queda anotado). El `.cola`
 * se reescribe mientras espera, así que su hora es la última señal de vida. No se inventa: de golpe es de golpe.
 */
export function muerteDe(dir: string, id: string, arranqueS = ahoraS() - Math.floor(os.uptime())): Muerte {
  const ya = leerMuerte(dir, id);
  if (ya) return ya;
  const ts = Math.max(mtimeS(path.join(dir, `${id}.cola`)), mtimeS(path.join(dir, `${id}.pid`)));
  // un `fin=` sin `.muerte` es de un `--parar` de antes de que se anotara
  const parada = leerCampo(path.join(dir, `${id}.hilo`), "fin");
  if (parada) anotarMuerte(dir, id, "parada", `la bajaron a mano${esperaba(dir, id)}`, Number(parada) || ts);
  else {
    const reinicio = ts > 0 && arranqueS > ts && arranqueS - ts < 15 * 60;
    const como = reinicio ? "la PC se apagó o se reinició mientras esperaba" : "se cortó de golpe, sin avisar (la mataron a la fuerza o faltó memoria)";
    anotarMuerte(dir, id, "golpe", `${como}; última señal ${fechaHora(new Date(ts * 1000))}${esperaba(dir, id)}`, ts);
  }
  return leerMuerte(dir, id) ?? { clase: "golpe", motivo: "se cortó de golpe, sin avisar", ts };
}

/** La anotación de quien la baja a propósito. */
export const anotarParada = (dir: string, id: string, quien: string, comando: string) =>
  anotarMuerte(dir, id, "parada", `${quien ? `la bajó «${quien}»` : "la bajaron"} con ${comando}${esperaba(dir, id)}`);

/** ¿Llegó a arrancar o ya tiene su cierre? */
export const tieneCierre = (dir: string, id: string) => ["puesto", "corrida", "listo", "entregado"].some((e) => existsSync(path.join(dir, `${id}.${e}`)));

const SENALES: NodeJS.Signals[] = ["SIGTERM", "SIGHUP", "SIGINT"];
const vigiladas = new Map<string, () => void>();
/**
 * Mientras la corrida espera, una señal que la cierra deja escrito cuál fue y sigue su curso. Devuelve cómo sacar la vigilancia: desde que
 * toma puesto las señales son de `lanzar.ts`. Una vigilancia nueva de la misma corrida releva a la anterior (el hijo que vuelve a elegir
 * tras el ritmo de 5 h): sin hueco en el medio y sin que la vieja siga escuchando con la corrida ya andando.
 */
export function vigilarCola(dir: string, id: string): () => void {
  const alLlegar = (s: NodeJS.Signals) => {
    sacar();
    anotarMuerte(dir, id, "senal", `la cerró el sistema u otro programa (señal ${s}: un kill, el cierre de sesión o el apagado)${esperaba(dir, id)}`);
    process.kill(process.pid, s);
  };
  const sacar = () => SENALES.forEach((s) => process.off(s, alLlegar));
  for (const s of SENALES) process.on(s, alLlegar);
  const clave = path.join(dir, id);
  vigiladas.get(clave)?.();
  vigiladas.set(clave, sacar);
  return sacar;
}
