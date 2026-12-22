// El freno de una rama (`pa <proyecto> --no-integrar <id> "<motivo>"`, sólo en el TS): `<id>.no-integrar` al lado de la corrida, con
// `rama=`, `motivo=`, `fecha=` y `quien=`. Vale para la rama, no para la corrida: un `--seguir` o un `--actualizar` posterior sigue
// frenado. Lo respetan `--integrar` (ramas.ts) y «Integrar solo lo seguro» (electron/autointegrar.ts). Sin imports de `pa`: lo lee el main.
import { readdirSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { escribirAtomicoSync } from "../base/archivo.ts";

export const EXT_FRENO = ".no-integrar";
/** Con este código `pa --integrar` se niega por el freno. */
export const RC_FRENADA = 74;

export type Freno = { id: string; rama: string; motivo: string; fecha: string; quien: string };

const linea = (s: string) => s.replace(/\s+/g, " ").trim();

/** Los frenos de un proyecto (`dir`: su carpeta en el estado de `pa`). Uno ilegible frena igual, por su id. */
export function frenos(dir: string): Freno[] {
  let ns: string[];
  try {
    ns = readdirSync(dir).filter((n) => n.endsWith(EXT_FRENO) && n.length > EXT_FRENO.length);
  } catch {
    return [];
  }
  return ns.sort().map((n) => {
    const c: Record<string, string> = {};
    try {
      for (const l of readFileSync(path.join(dir, n), "utf8").split("\n")) {
        const i = l.indexOf("=");
        if (i > 0) c[l.slice(0, i)] = l.slice(i + 1).trim();
      }
    } catch {
      /* ilegible: queda el id */
    }
    return { id: n.slice(0, -EXT_FRENO.length), rama: c.rama ?? "", motivo: c.motivo || "sin motivo anotado", fecha: c.fecha ?? "", quien: c.quien ?? "" };
  });
}

/** El freno que alcanza a esa rama (o a esa corrida), o null. */
export const frenoDe = (dir: string, x: { rama?: string | null; id?: string }): Freno | null =>
  frenos(dir).find((f) => (!!x.rama && f.rama === x.rama) || (!!x.id && f.id === x.id)) ?? null;

export function ponerFreno(dir: string, f: Freno): void {
  escribirAtomicoSync(path.join(dir, `${f.id}${EXT_FRENO}`), `rama=${linea(f.rama)}\nmotivo=${linea(f.motivo)}\nfecha=${f.fecha}\nquien=${linea(f.quien)}\n`);
}

/** Saca todos los frenos de esa rama (y el de esa corrida). Cuántos sacó. */
export function sacarFreno(dir: string, x: { rama?: string | null; id?: string }): number {
  let n = 0;
  for (let f = frenoDe(dir, x); f; f = frenoDe(dir, x)) {
    rmSync(path.join(dir, `${f.id}${EXT_FRENO}`));
    n++;
  }
  return n;
}
