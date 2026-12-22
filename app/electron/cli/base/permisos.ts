// La configuración de Trama y las sesiones guardadas sólo las lee su dueño: 700 las carpetas y 600 los archivos (idea 94). Se corrige lo viejo
// al arrancar el motor y se crea bien lo nuevo. En Windows no aplica: %LOCALAPPDATA% ya es de la persona.
//
// Sólo esas tres carpetas, sin seguir enlaces, y nunca una copia de un proyecto, con sus ejecutables: `<estado de pa>/worktrees` y cualquier otra
// carpeta de ahí que tenga un `.git`.
import { chmodSync, constants, existsSync, lstatSync, mkdirSync } from "node:fs";
import { lstat, open, opendir } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { configTrama, estadoHilos, estadoPa, plataformaActual, type Plataforma } from "../../rutas.ts";

type Env = Record<string, string | undefined>;

const AFUERA = ["worktrees"];

/** Las carpetas propias de Trama. Una que sea la casa o la contenga (un `PA_STATE` raro) no cuenta. */
export function carpetasPropias(env: Env = process.env, home = env.HOME || os.homedir()): string[] {
  const casa = path.resolve(home);
  const raices = [configTrama(env, home), estadoHilos(env, home), estadoPa(env, home)].map((d) => path.resolve(d));
  return [...new Set(raices)].filter((d) => casa !== d && !casa.startsWith(d.endsWith(path.sep) ? d : d + path.sep));
}

/** ¿`carpeta` es un repo o un worktree de git? (en un worktree `.git` es un archivo) */
const esDeGit = (carpeta: string): boolean => existsSync(path.join(carpeta, ".git"));

/** ¿`ruta` es algo que Trama guarda para sí (y no un worktree)? */
export function esPropia(ruta: string, env: Env = process.env): boolean {
  const r = path.resolve(ruta);
  const pa = path.resolve(estadoPa(env));
  if (AFUERA.some((d) => r === path.join(pa, d) || r.startsWith(path.join(pa, d) + path.sep))) return false;
  if (r.startsWith(pa + path.sep)) for (let d = r; d !== pa; d = path.dirname(d)) if (esDeGit(d)) return false;
  return carpetasPropias(env).some((d) => r === d || r.startsWith(d + path.sep));
}

/** Los modos con los que se crea algo en `ruta`; vacío si no es de Trama (manda la umask, como siempre) o en Windows. */
export const modosPara = (ruta: string, plat: Plataforma = plataformaActual()): { carpeta?: number; archivo?: number } =>
  plat !== "win32" && esPropia(ruta) ? { carpeta: 0o700, archivo: 0o600 } : {};

/**
 * Las carpetas de arriba, cerradas: lo primero que hacen `pa` y el motor. Con esto lo de adentro ya no lo lee nadie más. `crear`: las que
 * falten (el motor las va a usar todas).
 */
export function cerrarRaices(env: Env = process.env, plat: Plataforma = plataformaActual(), crear = false): void {
  if (plat === "win32") return;
  for (const d of carpetasPropias(env)) {
    try {
      if (crear) mkdirSync(d, { recursive: true, mode: 0o700 });
      const st = lstatSync(d);
      if (st.isDirectory() && st.uid === process.getuid?.() && st.mode & 0o077) chmodSync(d, 0o700);
    } catch {
      /* no está, es de otro usuario o en un disco de sólo lectura: queda como estaba */
    }
  }
}

/**
 * Cierra también lo de adentro, de lo que quedó de antes. Le saca a cada archivo lo que tienen el grupo y los demás, y al dueño le deja lo suyo
 * (un guion ejecutable sigue siéndolo). No toca enlaces, ni archivos con otro nombre (el otro puede estar afuera), ni lo de otro usuario.
 * Devuelve cuántos cambió.
 */
export async function cerrarPermisos(env: Env = process.env, plat: Plataforma = plataformaActual()): Promise<number> {
  if (plat === "win32") return 0;
  cerrarRaices(env, plat);
  const yo = process.getuid?.();
  const pa = path.resolve(estadoPa(env));
  const saltar = new Set(AFUERA.map((d) => path.join(pa, d)));
  let cambiados = 0;
  const pendientes = carpetasPropias(env);
  while (pendientes.length) {
    const carpeta = pendientes.pop()!;
    try {
      if (!(await lstat(carpeta)).isDirectory()) continue; // la raíz misma puede ser un enlace
      for await (const e of await opendir(carpeta)) {
        const ruta = path.join(carpeta, e.name);
        if (saltar.has(ruta) || (!e.isDirectory() && !e.isFile()) || (e.isDirectory() && ruta.startsWith(pa + path.sep) && esDeGit(ruta))) continue;
        try {
          const st = await lstat(ruta);
          if (st.isDirectory()) pendientes.push(ruta);
          if (!(st.mode & 0o077) || st.uid !== yo || (st.isFile() && st.nlink > 1)) continue;
          // Por el descriptor y sin seguir enlaces: entre mirar y cambiar, la ruta podría pasar a ser otra cosa.
          const f = await open(ruta, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
          try {
            await f.chmod(st.mode & 0o700);
            cambiados++;
          } finally {
            await f.close();
          }
        } catch {
          /* se borró mientras tanto, o no se puede leer: sigue con el resto */
        }
      }
    } catch {
      /* no está o no se puede abrir */
    }
  }
  return cambiados;
}
