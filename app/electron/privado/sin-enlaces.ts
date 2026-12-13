// Tocar la bóveda desde el host. Adentro manda el agente: cualquier nombre puede ser un enlace que lleve afuera, y puede
// cambiarlo mientras el host lo recorre. Por eso acá cada carpeta se abre con `O_DIRECTORY|O_NOFOLLOW` y se sigue por su
// descriptor (`/proc/self/fd/N`), y los archivos con `O_NOFOLLOW` exigiendo que sean regulares y con tope de tamaño.
// Es el único módulo de Privado que puede abrir rutas de la bóveda (tests/privado-frontera.test.ts). `raiz` es de
// confianza: es la raíz del montaje, que el agente no puede cambiar. Fuera de Linux Privado no existe: se mira con `lstat`.
import { closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync, readdirSync, readSync, renameSync, rmdirSync, unlinkSync } from "node:fs";
import { join } from "node:path";

/** Lo más que el host lee de `registro.json` o de un `mcp.json`. */
export const TOPE_ARCHIVO = 16 * 1024 * 1024;

const codigo = (error: unknown) => (error as NodeJS.ErrnoException)?.code;
const CARPETA = constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW;

/**
 * Crea la carpeta si falta. Si en su lugar hay un enlace (o un archivo), se renombra ahí mismo a `<nombre>.enlace-<ts>`
 * y se crea la de verdad: si no, el agente dejaría la bóveda sin abrir. `ruta` cuelga del descriptor de su carpeta, y
 * renombrar un enlace lo mueve a él, no a su destino.
 */
function crearCarpeta(ruta: string): void {
  try {
    mkdirSync(ruta, { mode: 0o700 });
  } catch (error) {
    if (codigo(error) !== "EEXIST") throw error;
    if (lstatSync(ruta).isDirectory()) return;
    apartar(ruta);
    mkdirSync(ruta, { mode: 0o700 });
  }
}

const apartar = (ruta: string) => renameSync(ruta, `${ruta}.enlace-${Date.now()}`);

/**
 * Lo mismo para un archivo que el host espera leer: si `ruta` existe y no es un archivo regular (un enlace, un FIFO, una
 * carpeta) la aparta y devuelve `true`. Se mira sin seguirlo, y se abre después con `O_NOFOLLOW`.
 */
export function apartarSiNoEsArchivo(ruta: string): boolean {
  try {
    if (lstatSync(ruta).isFile()) return false;
  } catch (error) {
    if (codigo(error) === "ENOENT") return false;
    throw error;
  }
  apartar(ruta);
  return true;
}

/**
 * Corre `hacer` con una ruta que apunta a `raiz/parte/parte…` sin haber seguido ningún enlace. Con `crear`, las carpetas
 * que faltan se crean (0700), y lo que ocupe su lugar sin ser una carpeta se aparta (ver {@link crearCarpeta}). Si `hacer` devuelve una promesa, los descriptores se cierran cuando termina.
 */
export function enCarpetaSinEnlaces<T>(raiz: string, partes: readonly string[], crear: boolean, hacer: (ruta: string) => T): T {
  if (!partes.length) return hacer(raiz);
  const [parte, ...resto] = partes;
  if (!parte || parte === "." || parte === ".." || parte.includes("/")) throw new Error("componente raro");
  const ruta = join(raiz, parte);
  if (crear) crearCarpeta(ruta);
  if (process.platform !== "linux") {
    if (!lstatSync(ruta).isDirectory()) throw new Error("no es una carpeta");
    return enCarpetaSinEnlaces(ruta, resto, crear, hacer);
  }
  const fd = openSync(ruta, CARPETA);
  let salida: T;
  try {
    salida = enCarpetaSinEnlaces(`/proc/self/fd/${fd}`, resto, crear, hacer);
  } catch (error) {
    closeSync(fd);
    throw error;
  }
  if (salida instanceof Promise) return salida.finally(() => closeSync(fd)) as T;
  closeSync(fd);
  return salida;
}

/**
 * Abre un archivo regular sin seguir un enlace en la última componente (las anteriores las tiene que haber dado
 * {@link enCarpetaSinEnlaces}). Un FIFO, una carpeta o algo más grande que `tope` tiran. Quien llama cierra el descriptor.
 */
export function abrirArchivoSinEnlaces(ruta: string, flags: number, tope = Infinity): number {
  if (process.platform !== "linux") {
    try {
      if (!lstatSync(ruta).isFile()) throw new Error("no es un archivo");
    } catch (error) {
      if (codigo(error) !== "ENOENT") throw error;
    }
  }
  const fd = openSync(ruta, flags | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0), 0o600);
  try {
    const estado = fstatSync(fd);
    if (!estado.isFile()) throw new Error("no es un archivo");
    if (estado.size > tope) throw new Error("archivo demasiado grande");
  } catch (error) {
    closeSync(fd);
    throw error;
  }
  return fd;
}

function leerDesde(fd: number, desde: number, largo: number): Buffer {
  const datos = Buffer.alloc(largo);
  let leido = 0;
  while (leido < largo) {
    const n = readSync(fd, datos, leido, largo - leido, desde + leido);
    if (!n) break;
    leido += n;
  }
  return datos.subarray(0, leido);
}

/** El texto de un archivo de no más de `tope` bytes (el tamaño se vuelve a cortar al leer: puede crecer mientras tanto). */
export function leerArchivoSinEnlaces(ruta: string, tope = TOPE_ARCHIVO): string {
  const fd = abrirArchivoSinEnlaces(ruta, constants.O_RDONLY, tope);
  try {
    return leerDesde(fd, 0, Math.min(fstatSync(fd).size, tope)).toString("utf8");
  } finally {
    closeSync(fd);
  }
}

/** Las últimas líneas enteras de un archivo que no para de crecer (un historial): como mucho `tope` bytes. */
export function leerColaSinEnlaces(ruta: string, tope: number): string {
  const fd = abrirArchivoSinEnlaces(ruta, constants.O_RDONLY);
  try {
    const { size } = fstatSync(fd);
    if (size <= tope) return leerDesde(fd, 0, size).toString("utf8");
    // Un byte de más, para saber si el corte cayó justo al principio de una línea.
    const cola = leerDesde(fd, size - tope - 1, tope + 1);
    const salto = cola.indexOf(10);
    return salto < 0 ? "" : cola.subarray(salto + 1).toString("utf8");
  } finally {
    closeSync(fd);
  }
}

/**
 * Borra `ruta` entera (su carpeta la tiene que haber dado {@link enCarpetaSinEnlaces}). Un enlace, un archivo, un FIFO
 * o un socket se borran ellos. Si no está, no hace nada. Sólo Linux.
 */
export function borrarSinEnlaces(ruta: string): void {
  let fd: number;
  try {
    fd = openSync(ruta, CARPETA);
  } catch (error) {
    if (codigo(error) === "ENOENT") return;
    if (codigo(error) !== "ENOTDIR" && codigo(error) !== "ELOOP") throw error;
    unlinkSync(ruta);
    return;
  }
  try {
    borrarArbolSinEnlaces(fd);
  } finally {
    closeSync(fd);
  }
  rmdirSync(ruta);
}

/**
 * Vacía la carpeta abierta en `fd` (con `O_DIRECTORY|O_NOFOLLOW`): baja por descriptor y borra por nombre, así un enlace
 * se borra él y nunca su destino. Sólo Linux.
 */
export function borrarArbolSinEnlaces(fd: number): void {
  const base = `/proc/self/fd/${fd}`;
  for (const nombre of readdirSync(base)) borrarSinEnlaces(join(base, nombre));
}
