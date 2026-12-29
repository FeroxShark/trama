// Instalar el `agy` oficial de Google en la carpeta de la persona (Linux), sin contraseña ni terminal: para cuando el que
// se usa es del sistema (paquete de la distribución, de root) y `agy update` no lo puede pisar. Hace lo mismo que
// https://antigravity.google/cli/install.sh sin bash: lee el manifiesto, baja el .tar.gz, comprueba el sha512, saca
// `antigravity` con tar, lo prueba con `--version` y recién ahí lo deja en `<destino>/agy` con un `rename`. Sólo pisa
// otro Antigravity: cualquier otra cosa con ese nombre se deja como está. No toca la configuración de la consola (no
// corre `agy install`) ni el paquete del sistema. Si algo falla, no queda nada.
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { chmod, lstat, mkdir, mkdtemp, readdir, realpath, rename, rm } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { versionDe } from "./actualizador.js";
import { textoT } from "./errores.js";
import { normal } from "./version.js";

/** De dónde puede salir la descarga, además del actualizador: sólo esa carpeta de ese bucket (la de sus manifiestos). */
const ALMACEN = "storage.googleapis.com";
const RUTA_ALMACEN = "/antigravity-public/antigravity-cli/";
const RESTO = ".agy-nuevo-";
/** Un resto más viejo que esto no es de una instalación en curso (bajar y abrir tienen topes de 10 y 5 min). */
const RESTO_VIEJO_MS = 60 * 60_000;
const TOPE_MANIFIESTO = 64 * 1024;
/** El paquete de la 1.6.4 pesa 133 MB (x64) y 122 MB (arm64). */
export const TOPE_DESCARGA = 512 * 1024 * 1024;
/** La dirección de su actualizador, que todo `agy` oficial trae adentro. */
const SENA = Buffer.from("antigravity-cli-auto-updater");
const ELF = Buffer.from([0x7f, 0x45, 0x4c, 0x46]);
/** Donde dejan `agy` los paquetes del sistema: un enlace hacia ahí se puede reemplazar. */
const DEL_SISTEMA = ["/usr/bin/agy", "/usr/local/bin/agy"];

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

/** ¿Es https, sin usuario ni puerto, y del actualizador o de la carpeta oficial del almacén de Google? */
export function esOficial(url: string, base: string): boolean {
  // Sobre el texto tal cual llegó: `new URL` resuelve los `..` (y `%2e`) antes de que se puedan ver.
  if (/[\s\\\x00-\x1f]|\.\.|%2e/i.test(url)) return false;
  try {
    const u = new URL(url);
    if (!url.startsWith(`https://${u.hostname}/`)) return false;
    return u.hostname === new URL(base).hostname || (u.hostname === ALMACEN && u.pathname.startsWith(RUTA_ALMACEN));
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

/** El cuerpo de un manifiesto (o de la respuesta de la última), cortado apenas pasa el tope (venga o no `content-length`). */
export async function textoAcotado(r: Response): Promise<string> {
  const trozos: Uint8Array[] = [];
  let van = 0;
  for await (const t of r.body ?? []) {
    van += t.length;
    if (van > TOPE_MANIFIESTO) throw new FalloInstalar("main.agyDemasiado");
    trozos.push(t);
  }
  return Buffer.concat(trozos).toString("utf8");
}

/** ¿Es el binario oficial de Antigravity? Se lee, no se ejecuta: un ELF con la dirección de su actualizador adentro. */
export async function esAntigravity(ruta: string): Promise<boolean> {
  let cola = Buffer.alloc(0);
  let primero = true;
  try {
    for await (const t of createReadStream(ruta, { highWaterMark: 1024 * 1024 }) as AsyncIterable<Buffer>) {
      if (primero && !t.subarray(0, ELF.length).equals(ELF)) return false;
      primero = false;
      const junto = Buffer.concat([cola, t]);
      if (junto.includes(SENA)) return true;
      cola = junto.subarray(-(SENA.length - 1));
    }
  } catch {
    return false;
  }
  return false;
}

/** ¿Se puede dejar `agy` en `final`? Si no hay nada, si es Antigravity, o si es un enlace al del sistema. Un enlace colgante es ajeno. */
async function sePuedePisar(final: string, delSistema: string[]): Promise<boolean> {
  // Libre es sólo que no haya nada: el ENOENT de un enlace sin destino (más abajo) no cuenta.
  const s = await lstat(final).catch((e: NodeJS.ErrnoException) => e.code);
  if (typeof s !== "object") return s === "ENOENT";
  try {
    if (s.isSymbolicLink()) {
      const real = await realpath(final);
      for (const d of delSistema) if ((await realpath(d).catch(() => null)) === real) return true;
      return esAntigravity(real);
    }
    return s.isFile() && (await esAntigravity(final));
  } catch {
    return false;
  }
}

/** Qué decir cuando no se pudo escribir: falta de lugar, falta de permiso, u otra cosa (null). */
function motivoDeDisco(e: unknown): string | null {
  const dijo = `${(e as NodeJS.ErrnoException)?.code ?? ""} ${(e as Error)?.message ?? ""}`;
  if (/ENOSPC|EDQUOT|No space left|Disk quota/.test(dijo)) return "main.agySinLugar";
  if (/EACCES|EPERM|EROFS|Permission denied|Operation not permitted|Read-only file system/.test(dijo)) return "main.agySinPermiso";
  return null;
}

export type Pedido = {
  /** El actualizador oficial (`https://…`). */
  base: string;
  /** La carpeta donde queda `agy` (`~/.local/bin`). */
  destino: string;
  arch?: string;
  traer?: typeof fetch;
  /** El tope de la descarga (en las pruebas, chico). */
  tope?: number;
  /** Los `agy` del sistema (en las pruebas, el falso). */
  delSistema?: string[];
};

/** Baja, comprueba e instala el último `agy`. Devuelve la ruta que quedó o tira `FalloInstalar`. */
export async function instalarAgy({ base, destino, arch = process.arch, traer = fetch, tope = TOPE_DESCARGA, delSistema = DEL_SISTEMA }: Pedido): Promise<string> {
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

  const noGuardo = (causa: unknown) => new FalloInstalar(motivoDeDisco(causa) ?? "main.agyNoGuardo", { dir: destino }, causa);
  const final = path.join(destino, "agy");
  const mirarDestino = async () => {
    if (!(await sePuedePisar(final, delSistema))) throw new FalloInstalar("main.agyOcupado", { dir: destino }, final);
  };

  // Antes de bajar nada: si ahí hay otra cosa, no se va a poder instalar.
  await mirarDestino();
  const respuesta = await pedir(deManifiesto, 15_000);
  const texto = await textoAcotado(respuesta).catch((e) => {
    throw e instanceof FalloInstalar ? e : new FalloInstalar("main.agySinRed", undefined, e);
  });
  const manifiesto = manifiestoDe(texto);
  if (!manifiesto) throw new FalloInstalar("main.agySinRed", undefined, `manifiesto ilegible: ${deManifiesto}`);
  const descarga = await pedir(manifiesto.url, 10 * 60_000);

  let dir: string;
  try {
    await mkdir(destino, { recursive: true });
    // Lo que haya dejado una instalación cortada (Trama cerrado en el medio). Lo reciente puede ser de otra que sigue.
    for (const n of await readdir(destino)) {
      if (!n.startsWith(RESTO)) continue;
      const resto = path.join(destino, n);
      const s = await lstat(resto).catch(() => null);
      if (s && Date.now() - s.mtimeMs > RESTO_VIEJO_MS) await rm(resto, { recursive: true, force: true });
    }
    // Al lado del destino: el `rename` final sólo es atómico dentro del mismo disco.
    dir = await mkdtemp(path.join(destino, RESTO));
  } catch (e) {
    throw noGuardo(e);
  }
  try {
    const paquete = path.join(dir, "agy.tar.gz");
    const hash = createHash("sha512");
    let van = 0;
    try {
      await pipeline(
        Readable.fromWeb(descarga.body as Parameters<typeof Readable.fromWeb>[0]),
        async function* (trozos: AsyncIterable<Buffer>) {
          for await (const t of trozos) {
            van += t.length;
            if (van > tope) throw new FalloInstalar("main.agyDemasiado", undefined, manifiesto.url);
            hash.update(t);
            yield t;
          }
        },
        createWriteStream(paquete),
      );
    } catch (e) {
      if (e instanceof FalloInstalar) throw e;
      throw motivoDeDisco(e) ? noGuardo(e) : new FalloInstalar("main.agySinRed", undefined, e);
    }
    if (hash.digest("hex") !== manifiesto.sha512) throw new FalloInstalar("main.agyDanado", undefined, manifiesto.url);

    const nuevo = path.join(dir, "antigravity");
    await new Promise<void>((listo, fallo) =>
      // En inglés, para reconocer si fue el disco.
      execFile("tar", ["-xzf", paquete, "-C", dir, "antigravity"], { timeout: 5 * 60_000, windowsHide: true, env: { ...process.env, LC_ALL: "C" } }, (err) =>
        err ? fallo(motivoDeDisco(err) ? noGuardo(err) : new FalloInstalar("main.agyPaquete", undefined, err)) : listo(),
      ),
    );
    // Ni un enlace ni un hardlink (tar sí los crea si apuntan adentro de la carpeta).
    const sacado = await lstat(nuevo);
    if (!sacado.isFile() || sacado.nlink !== 1) throw new FalloInstalar("main.agyPaquete");
    await chmod(nuevo, 0o755);
    if (!(await versionDe(nuevo, ["--version"], 15_000))) throw new FalloInstalar("main.agyNoArranca");

    // Otra vez: pudo aparecer algo mientras se bajaba.
    await mirarDestino();
    await rename(nuevo, final);
    return final;
  } catch (e) {
    throw e instanceof FalloInstalar ? e : noGuardo(e);
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}
