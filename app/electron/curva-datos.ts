// El canal `curva:leer`: Artificial Analysis (la caché; sin ella, la foto `aa-foto.json` que viaja con Trama) y la vista de planes.
// Sólo lee: no sale a la red (la caché la refresca el motor, ver nucleo.ts) ni guarda nada.
import { readFile } from "node:fs/promises";
import { leerCacheAA, modeloDe, rutaCacheAA, type ModeloAA } from "./artificial-analysis.ts";
import { vistaPlanes } from "./costo-planes.ts";
import type { VistaCurva } from "./curva-modelos.ts";
import { caminoDe, plataformaActual, type Plataforma } from "./rutas.ts";

type Env = Record<string, string | undefined>;

/**
 * Dónde puede estar la foto, desde la carpeta de este módulo compilado (`app/dist-electron`): en el paquete de Windows va en
 * `app\datos` (windows/src/payload-nativo.js); en el repo, en `motor/datos`. `REPARTO_AA_FOTO` la cambia y "0" la apaga.
 */
export function rutasFotoAA(desde: string, env: Env = process.env, plat: Plataforma = plataformaActual()): string[] {
  if (env.REPARTO_AA_FOTO === "0") return [];
  if (env.REPARTO_AA_FOTO) return [env.REPARTO_AA_FOTO];
  const c = caminoDe(plat);
  return [c.join(desde, "..", "datos", "aa-foto.json"), c.join(desde, "..", "..", "motor", "datos", "aa-foto.json")];
}

export type DepsCurva = {
  rutaCache?: string | null;
  rutasFoto?: string[];
  leer?: (ruta: string) => Promise<string>;
  planes?: () => Promise<VistaCurva["planes"]>;
};

async function leerFoto(rutas: string[], leer: (r: string) => Promise<string>): Promise<VistaCurva["aa"]> {
  for (const r of rutas) {
    try {
      const j = JSON.parse(await leer(r)) as { fecha?: unknown; modelos?: unknown };
      const modelos = Array.isArray(j.modelos) ? j.modelos.map(modeloDe).filter((m): m is ModeloAA => m !== null) : [];
      if (modelos.length) return { modelos, fecha: typeof j.fecha === "string" ? j.fecha : null, foto: true };
    } catch {
      // No está ahí o está rota: se prueba la siguiente.
    }
  }
  return null;
}

export async function vistaCurva(d: DepsCurva = {}): Promise<VistaCurva> {
  const ruta = d.rutaCache === undefined ? rutaCacheAA() : d.rutaCache;
  const [cache, planes] = await Promise.all([leerCacheAA(ruta), (d.planes ?? (() => vistaPlanes({ sinRed: true })))()]);
  const aa = cache?.modelos.length
    ? { modelos: cache.modelos, fecha: cache.fetched, foto: false }
    : await leerFoto(d.rutasFoto ?? rutasFotoAA(import.meta.dirname), d.leer ?? ((r) => readFile(r, "utf8")));
  return { aa, planes };
}
