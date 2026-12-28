// Las reglas que la persona cambió o agregó para sus líderes, en `<config de Trama>/reglas-lider.json` (Linux:
// `~/.config/trama`). Sólo guarda lo que se tocó: con todo de fábrica la línea de sistema del líder sale igual que sin archivo.
// El prendido de `avances` NO vive acá: es `avances_vivo` de modelos.json. Un archivo roto se lee como vacío y leer
// nunca lo pisa. Lo prueba tests/reglas-lider.test.ts.
import { readFileSync } from "node:fs";
import { mkdir, realpath, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { errorT } from "./errores.ts";
import { avancesVivoGuardado, enFilaModelos, ponerAvancesVivoGuardado, tmpModelos } from "./modelos-config.ts";
import type { CambioReglas, ReglaLider, ReglasLinea } from "./reglas-lider-tipos.ts";
import { configTrama, plataformaActual, type Plataforma } from "./rutas.ts";
import { LINEA_AVANCES, lineaCache } from "./terminal-agentes.ts";

export * from "./reglas-lider-tipos.ts";

export const MIAS_MAX = 20;
export const TITULO_MAX = 80;
export const TEXTO_MAX = 1000;
/** El de una regla de fábrica cambiada: la de caché ya viene con casi 1000. */
export const TEXTO_FABRICA_MAX = 2000;
const ID = /^[a-z0-9-]{1,60}$/;
const DE_FABRICA = ["cache", "avances"] as const;
type IdFabrica = (typeof DE_FABRICA)[number];

export type Mia = { id: string; titulo: string; texto: string; activa: boolean };
export type Guardadas = { cache: { activa?: false; texto?: string }; avances: { texto?: string }; mias: Mia[] };

export function rutaReglas(env: NodeJS.ProcessEnv = process.env, home?: string, plat: Plataforma = plataformaActual()): string {
  return (plat === "win32" ? path.win32 : path.posix).join(configTrama(env, home, plat), "reglas-lider.json");
}

const esObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
/** Una sola línea: los saltos y demás caracteres de control pasan a espacios. */
const unaLinea = (s: string) => s.replace(/[\p{Cc}\u2028\u2029]+/gu, " ").trim();
const vacias = (): Guardadas => ({ cache: {}, avances: {}, mias: [] });

/** Un texto de una línea de hasta `max`, o `null` si no es texto o se pasa. */
function texto(x: unknown, max: number): string | null {
  if (typeof x !== "string") return null;
  const s = unaLinea(x);
  return s.length <= max ? s : null;
}

function mia(x: unknown): Mia | null {
  if (!esObj(x) || typeof x.id !== "string" || !ID.test(x.id) || (DE_FABRICA as readonly string[]).includes(x.id)) return null;
  if (Object.keys(x).some((k) => !["id", "titulo", "texto", "activa"].includes(k)) || typeof x.activa !== "boolean") return null;
  const titulo = texto(x.titulo, TITULO_MAX);
  const cuerpo = texto(x.texto, TEXTO_MAX);
  return titulo === null || cuerpo === null ? null : { id: x.id, titulo, texto: cuerpo, activa: x.activa };
}

/** Lo guardado. Sin archivo, roto o con algo que no vale: eso no está (y no se escribe nada). */
export function leerReglas(ruta = rutaReglas()): Guardadas {
  let j: unknown;
  try {
    j = JSON.parse(readFileSync(ruta, "utf8"));
  } catch {
    return vacias();
  }
  const g = vacias();
  if (!esObj(j)) return g;
  const fabrica = esObj(j.fabrica) ? j.fabrica : {};
  for (const id of DE_FABRICA) {
    const f = fabrica[id];
    if (!esObj(f)) continue;
    const t = texto(f.texto, TEXTO_FABRICA_MAX);
    if (t) g[id].texto = t;
    if (id === "cache" && f.activa === false) g.cache.activa = false;
  }
  for (const x of Array.isArray(j.mias) ? j.mias : []) {
    const m = mia(x);
    if (m && g.mias.length < MIAS_MAX && !g.mias.some((o) => o.id === m.id)) g.mias.push(m);
  }
  return g;
}

export const reglasDeLinea = (g: Guardadas): ReglasLinea => ({
  cache: { activa: g.cache.activa !== false, ...(g.cache.texto ? { texto: g.cache.texto } : {}) },
  ...(g.avances.texto ? { avances: g.avances.texto } : {}),
  propias: g.mias.filter((m) => m.activa && m.texto).map((m) => m.texto),
});

/** Lo que se lee al abrir un líder (no en cada turno). */
export const reglasParaLinea = (ruta?: string): ReglasLinea => reglasDeLinea(leerReglas(ruta));

/** Las reglas como las muestra la pantalla: primero las de fábrica. */
export function reglasVista(g: Guardadas, plat: string, avances: boolean): ReglaLider[] {
  const fabrica: Record<IdFabrica, string> = { cache: lineaCache(plat), avances: LINEA_AVANCES };
  return [
    ...DE_FABRICA.map((id): ReglaLider => ({ id, texto: g[id].texto ?? fabrica[id], textoFabrica: fabrica[id], activa: id === "cache" ? g.cache.activa !== false : avances, mia: false })),
    ...g.mias.map((m): ReglaLider => ({ ...m, mia: true })),
  ];
}

export const reglasActuales = (plat: string): ReglaLider[] => reglasVista(leerReglas(), plat, avancesVivoGuardado());

/** El pedido limpio; rechaza (sin escribir nada) lo que no conoce o no vale. */
export function validarCambio(x: unknown): CambioReglas {
  const mal = () => errorT("main.modelosForma");
  if (!esObj(x) || Object.keys(x).some((k) => k !== "fabrica" && k !== "mias")) throw mal();
  const r: CambioReglas = {};
  if (x.fabrica !== undefined) {
    if (!esObj(x.fabrica)) throw mal();
    r.fabrica = {};
    for (const [id, f] of Object.entries(x.fabrica)) {
      if (!(DE_FABRICA as readonly string[]).includes(id) || !esObj(f) || Object.keys(f).some((k) => k !== "activa" && k !== "texto")) throw mal();
      if (f.activa !== undefined && typeof f.activa !== "boolean") throw mal();
      const t = f.texto === undefined || f.texto === null ? f.texto : texto(f.texto, TEXTO_FABRICA_MAX);
      if (f.texto !== undefined && f.texto !== null && t === null) throw mal();
      r.fabrica[id] = { ...(f.activa !== undefined ? { activa: f.activa as boolean } : {}), ...(t !== undefined ? { texto: t as string | null } : {}) };
    }
  }
  if (x.mias !== undefined) {
    if (!Array.isArray(x.mias) || x.mias.length > MIAS_MAX) throw mal();
    r.mias = x.mias.map((m) => {
      const v = mia(m);
      if (!v) throw mal();
      return v;
    });
    if (new Set(r.mias.map((m) => m.id)).size !== r.mias.length) throw mal();
  }
  return r;
}

/** Aplica un cambio: el archivo de reglas (atómico, 600) y, para el prendido de `avances`, `avances_vivo` de modelos.json. */
export async function guardarReglas(x: unknown, ruta = rutaReglas(), rutaModelos?: string, plat: string = plataformaActual()): Promise<void> {
  const c = validarCambio(x);
  const avances = c.fabrica?.avances?.activa;
  // Primero modelos.json: si no se puede leer, no queda el cambio a medias.
  if (avances !== undefined) await ponerAvancesVivoGuardado(avances, rutaModelos);
  const tocaArchivo = c.mias !== undefined || c.fabrica?.cache !== undefined || c.fabrica?.avances?.texto !== undefined;
  if (!tocaArchivo) return;
  await enFilaModelos(path.resolve(ruta), async () => {
    const g = leerReglas(ruta);
    const fabrica: Record<IdFabrica, string> = { cache: lineaCache(plat), avances: LINEA_AVANCES };
    for (const id of DE_FABRICA) {
      const f = c.fabrica?.[id];
      if (f?.texto === undefined) continue;
      // Vacío, `null` o igual al de fábrica: no se guarda nada y vuelve a valer el de fábrica (también cuando cambie).
      if (!f.texto || f.texto === fabrica[id]) delete g[id].texto;
      else g[id].texto = f.texto;
    }
    const cache = c.fabrica?.cache?.activa;
    if (cache === false) g.cache.activa = false;
    else if (cache === true) delete g.cache.activa;
    if (c.mias) g.mias = c.mias;
    await mkdir(path.dirname(ruta), { recursive: true });
    // Si es un enlace (dotfiles), se escribe el archivo al que apunta.
    const real = await realpath(ruta).catch(() => ruta);
    const tmp = tmpModelos(real);
    try {
      await writeFile(tmp, JSON.stringify({ version: 1, fabrica: { cache: g.cache, avances: g.avances }, mias: g.mias }, null, 2) + "\n", { mode: 0o600 });
      await rename(tmp, real);
    } catch (e) {
      await rm(tmp, { force: true }).catch(() => {});
      throw e;
    }
  });
}
