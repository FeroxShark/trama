// Instalar el `agy` oficial de Google en la carpeta de la persona (Linux), sin contraseña ni terminal: para cuando el que
// se usa es del sistema (paquete de la distribución, de root) y `agy update` no lo puede pisar. Hace lo mismo que
// https://antigravity.google/cli/install.sh sin bash: lee el manifiesto, baja el .tar.gz, comprueba el sha512, saca
// `antigravity` con tar, lo prueba con `--version` y recién ahí lo deja en `<destino>/agy` con un `rename`. No toca la
// configuración de la consola (no corre `agy install`) ni el paquete del sistema. Si algo falla, no queda nada.
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import { chmod, lstat, mkdir, mkdtemp, readdir, rename, rm } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { versionDe } from "./actualizador.js";
import { textoT } from "./errores.js";
import { normal } from "./version.js";

/** De dónde puede salir la descarga, además del actualizador. */
const ALMACEN = "storage.googleapis.com";
const RESTO = ".agy-nuevo-";
/** Fallas del disco (no de la red) mientras se baja. */
const DE_DISCO = new Set(["ENOSPC", "EACCES", "EPERM", "EROFS", "EDQUOT"]);

export type Manifiesto = { version: string; url: string; sha512: string };

/** La URL del manifiesto de este procesador, o null si Google no publica para él. */
export function urlManifiesto(base: string, arch: string): string | null {
  const a = arch === "x64" ? "amd64" : arch === "arm64" ? "arm64" : null;
  return a ? `${base.replace(/\/+$/, "")}/manifests/linux_${a}.json` : null;
}

/** El manifiesto leído y validado, o null. */
export function manifiestoDe(texto: string): Manifiesto | null {
  try {
    const j = JSON.parse(texto) as Partial<Record<keyof Manifiesto, unknown>>;
    const version = normal(j.version);
    if (!version || typeof j.url !== "string" || typeof j.sha512 !== "string" || !/^[0-9a-f]{128}$/i.test(j.sha512)) return null;
    return { version, url: j.url, sha512: j.sha512.toLowerCase() };
  } catch {
    return null;
  }
}

/** ¿Es https y de un host oficial (el del actualizador o el almacén de Google)? */
export function esOficial(url: string, base: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && (u.host === new URL(base).host || u.host === ALMACEN);
  } catch {
    return false;
  }
}

/** Un motivo para la persona (`message`, traducible) y el detalle técnico para el log (`cause`). */
export class FalloInstalar extends Error {
  constructor(clave: string, vars?: Record<string, string>, causa?: unknown) {
    super(textoT(clave, vars), { cause: causa });
  }
}

export type Pedido = {
  /** El actualizador oficial (`https://…`). */
  base: string;
  /** La carpeta donde queda `agy` (`~/.local/bin`). */
  destino: string;
  arch?: string;
  traer?: typeof fetch;
};

/** Baja, comprueba e instala el último `agy`. Devuelve la ruta que quedó o tira `FalloInstalar`. */
export async function instalarAgy({ base, destino, arch = process.arch, traer = fetch }: Pedido): Promise<string> {
  const deManifiesto = urlManifiesto(base, arch);
  if (!deManifiesto) throw new FalloInstalar("main.agyArquitectura");

  /** Sólo https de un host oficial, y sin seguir redirecciones (podrían llevar a otro). */
  const pedir = async (url: string, ms: number) => {
    if (!esOficial(url, base)) throw new FalloInstalar("main.agyNoOficial", undefined, url);
    let r: Response;
    try {
      r = await traer(url, { signal: AbortSignal.timeout(ms), redirect: "error" });
    } catch (e) {
      throw new FalloInstalar("main.agySinRed", undefined, e);
    }
    if (!r.ok || !r.body) throw new FalloInstalar("main.agySinRed", undefined, `${url}: ${r.status}`);
    return r;
  };

  const respuesta = await pedir(deManifiesto, 15_000);
  const manifiesto = manifiestoDe(await respuesta.text().catch(() => ""));
  if (!manifiesto) throw new FalloInstalar("main.agySinRed", undefined, `manifiesto ilegible: ${deManifiesto}`);
  const descarga = await pedir(manifiesto.url, 10 * 60_000);

  const noGuardo = (causa: unknown) => new FalloInstalar("main.agyNoGuardo", { dir: destino }, causa);
  let dir: string;
  try {
    await mkdir(destino, { recursive: true });
    // Lo que haya dejado una instalación cortada (Trama cerrado en el medio).
    for (const n of await readdir(destino)) if (n.startsWith(RESTO)) await rm(path.join(destino, n), { recursive: true, force: true });
    // Al lado del destino: el `rename` final sólo es atómico dentro del mismo disco.
    dir = await mkdtemp(path.join(destino, RESTO));
  } catch (e) {
    throw noGuardo(e);
  }
  try {
    const paquete = path.join(dir, "agy.tar.gz");
    const hash = createHash("sha512");
    try {
      await pipeline(
        Readable.fromWeb(descarga.body as Parameters<typeof Readable.fromWeb>[0]),
        async function* (trozos: AsyncIterable<Buffer>) {
          for await (const t of trozos) {
            hash.update(t);
            yield t;
          }
        },
        createWriteStream(paquete),
      );
    } catch (e) {
      throw DE_DISCO.has((e as NodeJS.ErrnoException).code ?? "") ? noGuardo(e) : new FalloInstalar("main.agySinRed", undefined, e);
    }
    if (hash.digest("hex") !== manifiesto.sha512) throw new FalloInstalar("main.agyDanado", undefined, manifiesto.url);

    const nuevo = path.join(dir, "antigravity");
    await new Promise<void>((listo, fallo) =>
      execFile("tar", ["-xzf", paquete, "-C", dir, "antigravity"], { timeout: 5 * 60_000, windowsHide: true }, (err) => (err ? fallo(noGuardo(err)) : listo())),
    );
    // Un enlace con ese nombre adentro del paquete no se instala.
    if (!(await lstat(nuevo)).isFile()) throw new FalloInstalar("main.agyNoArranca");
    await chmod(nuevo, 0o755);
    if (!(await versionDe(nuevo, ["--version"], 15_000))) throw new FalloInstalar("main.agyNoArranca");

    const final = path.join(destino, "agy");
    await rename(nuevo, final).catch((e) => {
      throw noGuardo(e);
    });
    return final;
  } catch (e) {
    throw e instanceof FalloInstalar ? e : noGuardo(e);
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}
