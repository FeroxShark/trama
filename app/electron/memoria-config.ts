// Config de la memoria buscable (`~/.config/trama/memoria.json`; en Windows `%LOCALAPPDATA%\trama\config\memoria.json`).
// Apagada por defecto: `activada` sólo cuenta si es `true` estricto. Las rutas por defecto salen de `rutas.ts`; no se escribe nada acá
// (guardar la config es del cableado, pedazo 6). Sin Electron: `leer` se inyecta en los tests.
import { readFileSync } from "node:fs";
import { caminoDe, configTrama, estadoPa, homeDe, plataformaActual, type Plataforma } from "./rutas.ts";

type Env = Record<string, string | undefined>;

/** Modelos de embeddings admitidos (el nombre es el de `meta.modelo_id`). Un valor fuera de esta lista cae al defecto. */
export const MODELOS_MEMORIA = ["embeddinggemma-300m", "multilingual-e5-small"] as const;
export type ModeloMemoria = (typeof MODELOS_MEMORIA)[number];

export type ConfigMemoria = {
  /** Interruptor general. Apagado: ningún recolector ni motor corre. */
  activada: boolean;
  modelo: ModeloMemoria;
  /** Carpetas extra de documentación `.md` (además de `raices`). */
  carpetasExtra: string[];
  /** Raíces de documentación `.md` (reemplazan las de defecto si el archivo las trae). */
  raices: string[];
  /** `.hilo` de `pa` (`estadoPa()/hilos`). */
  hilosDir: string;
  /** Notas de memoria del líder (`~/.claude/projects/<cwd>/memory`). */
  memoriaDir: string;
  /** Carpeta del tablero: `items.jsonl` y `hecho/*.jsonl`. */
  tableroDir: string;
  /** Minutos sin pedidos antes de apagar el servidor de embeddings que Trama lanzó. Entero de 1 a 30; otra cosa cae a 2. */
  apagarTrasMin: number;
};

export const APAGAR_TRAS_MIN_DEFECTO = 2;

/** Valida `apagarTrasMin` de `memoria.json`: entero de 1 a 30; cualquier otro valor da el defecto. */
export function apagarTrasMinDe(v: unknown): number {
  return typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= 30 ? v : APAGAR_TRAS_MIN_DEFECTO;
}

/** Ruta del archivo de config en esta plataforma. */
export function rutaConfigMemoria(env: Env = process.env, home?: string, plat: Plataforma = plataformaActual()): string {
  return caminoDe(plat).join(configTrama(env, home, plat), "memoria.json");
}

/** Lee la config y arma las rutas. Cualquier error (no existe, JSON roto, tipos raros) da el defecto apagado. */
export function leerConfigMemoria(x: {
  env?: Env;
  home?: string;
  plat?: Plataforma;
  leer?: (ruta: string) => string | null;
}): ConfigMemoria {
  const env = x.env ?? process.env;
  const plat = x.plat ?? plataformaActual();
  const home = x.home ?? homeDe(env, plat);
  const P = caminoDe(plat);
  const leer = x.leer ?? ((r: string) => {
    try {
      return readFileSync(r, "utf8");
    } catch {
      return null;
    }
  });

  // Defecto: todo bajo el home, como en `rutas.ts`.
  const claudeDir = env.CLAUDE_CONFIG_DIR || P.join(home, ".claude");
  const porCwd = home.replace(/[^a-zA-Z0-9]/g, "-");
  const defecto: ConfigMemoria = {
    activada: false,
    modelo: "embeddinggemma-300m",
    carpetasExtra: [],
    raices: [P.join(home, "Proyectos"), P.join(home, "servicios")],
    hilosDir: P.join(estadoPa(env, home, plat), "hilos"),
    memoriaDir: P.join(claudeDir, "projects", porCwd, "memory"),
    tableroDir: env.TABLERO_DIR || P.join(home, "tablero"),
    apagarTrasMin: APAGAR_TRAS_MIN_DEFECTO,
  };

  const crudo = leer(rutaConfigMemoria(env, home, plat));
  if (crudo === null) return defecto;
  let j: unknown;
  try {
    j = JSON.parse(crudo);
  } catch {
    return defecto;
  }
  if (!j || typeof j !== "object" || Array.isArray(j)) return defecto;
  const o = j as Record<string, unknown>;

  const cadenas = (v: unknown): string[] | null =>
    Array.isArray(v) && v.every((s) => typeof s === "string" && s.trim() !== "") ? (v as string[]) : null;
  const enHome = (r: string) => (r === "~" || r.startsWith("~/") ? P.join(home, r.slice(1)) : r);

  const modelo = MODELOS_MEMORIA.includes(o.modelo as ModeloMemoria) ? (o.modelo as ModeloMemoria) : defecto.modelo;
  const extra = cadenas(o.carpetasExtra);
  const raices = cadenas(o.raices);
  return {
    ...defecto,
    activada: o.activada === true,
    modelo,
    carpetasExtra: extra ? extra.map(enHome) : defecto.carpetasExtra,
    raices: raices ? raices.map(enHome) : defecto.raices,
    apagarTrasMin: apagarTrasMinDe(o.apagarTrasMin),
  };
}
