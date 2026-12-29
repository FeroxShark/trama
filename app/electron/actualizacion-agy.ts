// El aviso de Antigravity CLI (`agy`) nuevo, hermano del de Claude Code (electron/actualizador.ts): la instalada sale
// de `agy --version` y la última del mismo servicio que usa `agy update` (en Linux el manifiesto de este procesador,
// que es lo que se puede instalar; sin él, el paquete AUR `antigravity-cli` de respaldo. En Windows la raíz del
// actualizador, "Stable Version: x.y.z"). Sin `agy` instalado no se muestra nada ni se consulta nada.
// Actualizar no pide contraseña ni abre nada: si el `agy` que se usa es de la persona corre `agy update` (siempre en
// Windows). Si en Linux es del sistema (root, paquete de la distribución), se instala el oficial en ~/.local/bin
// (electron/instalar-agy.ts), que desde ahí gana sobre el del sistema (`resolverAgy`).
// Las fuentes (actualizador y AUR) son fijas: ninguna variable las cambia; las pruebas inyectan `base` o `fetch`.
//   HILOS_AGY             el `agy` que se usa (en la prueba, uno falso o uno que no existe).
import { accessSync, constants, realpathSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { resolverAgy } from "./binario.ts";
import { ESTADO } from "./pa.js";
import { crearActualizador, entorno, type Orden } from "./actualizador.js";
import { FalloInstalar, instalarAgy, manifiestoDe, textoAcotado, urlManifiesto } from "./instalar-agy.js";
import { log } from "./log.js";
import { carpetaBin, esWindows, plataformaActual, type Plataforma } from "./rutas.ts";
import { ultimaDeActualizador, ultimaDeAur } from "./version.js";

const AGY_WINDOWS = esWindows() ? resolverAgy(process.env, os.homedir()) : "";
/** En Linux se resuelve cada vez: después de Actualizar puede ser otro archivo. */
const elAgy = () => AGY_WINDOWS || resolverAgy(entorno(), os.homedir());
const ACTUALIZADOR = "https://antigravity-cli-auto-updater-974169037036.us-central1.run.app";
const AUR = "https://aur.archlinux.org/rpc/v5/info?arg[]=antigravity-cli";

type Traer = (url: string, init: { signal: AbortSignal; redirect: "error" }) => Promise<Response>;

/**
 * La última de agy: la del actualizador oficial. En Linux, si no contesta, la de AUR. En Windows no hay AUR (es el
 * paquete de Arch). null si ninguno.
 */
export async function ultimaAgy(traer: Traer = fetch, plat: Plataforma = plataformaActual(), arch: string = process.arch, base = ACTUALIZADOR): Promise<string | null> {
  /** Con tiempo máximo (también para el cuerpo), sin seguir redirecciones y con tope de bytes. */
  const pedir = async (url: string) => {
    const r = await traer(url, { signal: AbortSignal.timeout(15_000), redirect: "error" });
    return r.ok ? textoAcotado(r) : null;
  };
  if (esWindows(plat)) return pedir(base).then(ultimaDeActualizador, () => null);
  const url = urlManifiesto(base, arch);
  const oficial = url ? await pedir(url).then((t) => (t ? (manifiestoDe(t)?.version ?? null) : null), () => null) : null;
  return oficial ?? pedir(AUR).then((t) => (t ? ultimaDeAur(JSON.parse(t)) : null)).catch(() => null);
}

/** ¿La persona puede reemplazar ese `agy`? Siguiendo enlaces: el archivo y su carpeta. */
function esPropio(bin: string): boolean {
  try {
    const real = realpathSync(bin);
    accessSync(real, constants.W_OK);
    accessSync(path.dirname(real), constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

/**
 * Cómo se actualiza este `agy`: `agy update` si es de la persona (en Windows siempre); si no, instalar el oficial en
 * `destino`. `plat` e `instalar` inyectables para las pruebas.
 */
export function actualizarDe(
  bin: string,
  plat: Plataforma = plataformaActual(),
  instalar: () => Promise<string> = () => instalarAgy({ base: ACTUALIZADOR, destino: carpetaBin(process.env, os.homedir(), plat) }),
): Orden {
  if (esWindows(plat)) return { args: ["update"] };
  if (esPropio(bin)) return { args: ["update"], bin };
  return {
    propia: async () => {
      try {
        return { err: null, dijo: null, bin: await instalar() };
      } catch (e) {
        if (!(e instanceof FalloInstalar)) throw e;
        log.escribir("aviso", "actualizacion-agy", `instalar: ${e.message} ${String(e.cause ?? "")}`);
        return { err: e.message, dijo: e.message };
      }
    },
  };
}

/** El entorno de Actualizar. En Linux sin el freno que pone el paquete del sistema, o `agy update` no hace nada. */
export function entornoActualizarAgy(plat: Plataforma = plataformaActual()): NodeJS.ProcessEnv {
  const env = entorno();
  if (!esWindows(plat)) delete env.AGY_CLI_DISABLE_AUTO_UPDATE;
  return env;
}

const agy = crearActualizador({
  archivo: path.join(ESTADO, "agy-version.json"),
  bin: elAgy,
  nombre: "actualizacion-agy",
  ultima: () => ultimaAgy(),
  actualizar: (bin) => actualizarDe(bin),
  entornoActualizar: () => entornoActualizarAgy(),
  olvidarSiFalta: true,
});

export const { leerAviso: leerAvisoAgy, descartar: descartarAgy, alCambiarAviso: alCambiarAvisoAgy, actualizar: actualizarAgy } = agy;
