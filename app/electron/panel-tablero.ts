// Con qué panel del celular habla el tablero, si habla con alguno. Trama no trae ninguna dirección puesta: sin una que haya
// configurado la persona no sale nada a la red. La usan el CLI (`cli/tablero.ts`) y el motor (`tablero.ts`); `motor/bin/tablero` repite
// la misma regla (`panel_url`). Lo cubre tests/tablero-guardas.test.ts.
import { readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { caminoDe, estadoHilos, homeDe, plataformaActual, type Plataforma } from "./rutas.ts";
import { direccionPanel } from "./sin-contestar.ts";

type Env = Record<string, string | undefined>;

/** ¿`dir` es el ~/tablero del usuario? El home sale del sistema y no de $HOME: una prueba con HOME de mentira tampoco cuenta. */
function dirDeSiempre(dir: string): boolean {
  let casa: string;
  try {
    casa = os.userInfo().homedir;
  } catch {
    return false;
  }
  // Sólo se comparan las rutas: ni se mira el disco.
  return path.resolve(dir) === path.resolve(casa, "tablero");
}

/** La dirección puesta en Ajustes (`sinContestar.panel` de preferencias.json); "" si no hay o no vale. `activo` no cuenta: es de otro aviso. */
function panelDeAjustes(env: Env, home: string, plat: Plataforma): string {
  try {
    const p = JSON.parse(readFileSync(caminoDe(plat).join(estadoHilos(env, home, plat), "preferencias.json"), "utf8")) as { sinContestar?: { panel?: unknown } } | null;
    return direccionPanel(p?.sinContestar?.panel);
  } catch {
    return "";
  }
}

/**
 * La dirección del panel, sin barra al final; "" = apagado. `TABLERO_PANEL=0` apaga siempre; si no, `TABLERO_PANEL_URL`; si no, y sólo con
 * el ~/tablero de siempre (una prueba o un ensayo con otro `TABLERO_DIR` no habla con el panel de verdad), la de Ajustes.
 */
export function panelDelTablero(env: Env = process.env, plat: Plataforma = plataformaActual()): string {
  if (env.TABLERO_PANEL === "0") return "";
  if (env.TABLERO_PANEL_URL) return env.TABLERO_PANEL_URL.replace(/\/+$/, "");
  const home = homeDe(env, plat);
  return dirDeSiempre(env.TABLERO_DIR || path.join(home, "tablero")) ? panelDeAjustes(env, home, plat) : "";
}
