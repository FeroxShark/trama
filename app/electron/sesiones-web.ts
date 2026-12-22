// Las sesiones del navegador en el modo local (la cookie `trama`, remoto.ts). La cookie lleva un valor al azar y no el token de la
// instalación: quien la lea no puede armar enlaces de entrada (`/?e=`) ni usarla en `/?t=`, y se puede cortar sin cambiar el token.
// En disco queda sólo su SHA-256, en `sesiones-web.json` al lado del token (0600). Vale `COOKIE_S` desde la última vez que se usó.
// Cómo se cortan: `revocar(valor)` una, `revocarTodas()` o borrar el archivo todas (se mira en cada pedido, con el motor andando), y
// cambiar el token también las corta a todas: el archivo dice de cuál son. Node puro; lo prueba tests/modo-local.test.ts.
import { createHash, randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { COOKIE_S, rutaToken } from "./token.ts";

export const rutaSesiones = (env: Record<string, string | undefined> = process.env) => path.join(path.dirname(rutaToken(env)), "sesiones-web.json");

/** Las que se guardan a la vez: pasado esto se va la que hace más que no se usa. */
export const MAX_SESIONES = 100;
/** Cada cuánto se anota que una sigue en uso (no en cada pedido). */
const ANOTAR_MS = 60 * 60_000;

const huella = (t: string) => createHash("sha256").update(t).digest("hex");

export function crearSesiones(token: string, archivo: string, ahora: () => number = Date.now) {
  const deToken = huella(`trama-sesiones:${token}`);
  /** Huella de la cookie → la última vez que se usó. */
  let usos = new Map<string, number>();
  let firma = "";
  /** No se pudo escribir (disco lleno, permisos): se sigue de memoria, sin mirar el archivo. */
  let soloMemoria = false;

  const firmar = () => {
    const s = statSync(archivo);
    return `${s.mtimeMs}:${s.size}:${s.ino}`;
  };
  function leer() {
    if (soloMemoria) return;
    let nueva: string;
    try {
      nueva = firmar();
    } catch {
      // Sin archivo no hay sesiones: o nunca hubo, o lo borraron para cortarlas.
      firma = "";
      return void usos.clear();
    }
    if (nueva === firma) return;
    firma = nueva;
    usos = new Map();
    try {
      const j = JSON.parse(readFileSync(archivo, "utf8")) as { version?: unknown; token?: unknown; sesiones?: unknown };
      if (j?.version !== 1 || j.token !== deToken || !Array.isArray(j.sesiones)) return;
      for (const x of j.sesiones as unknown[]) if (Array.isArray(x) && typeof x[0] === "string" && typeof x[1] === "number") usos.set(x[0], x[1]);
    } catch {}
  }
  function guardar() {
    const t = ahora();
    const vivas = [...usos].filter(([, uso]) => t - uso < COOKIE_S * 1000).sort((a, b) => b[1] - a[1]);
    usos = new Map(vivas.slice(0, MAX_SESIONES));
    const tmp = `${archivo}.${process.pid}`;
    try {
      mkdirSync(path.dirname(archivo), { recursive: true, mode: 0o700 });
      rmSync(tmp, { force: true });
      writeFileSync(tmp, JSON.stringify({ version: 1, token: deToken, sesiones: [...usos] }) + "\n", { mode: 0o600, flag: "wx" });
      renameSync(tmp, archivo);
      firma = firmar();
      soloMemoria = false;
    } catch {
      soloMemoria = true;
    }
  }

  return {
    /** Una nueva: el valor para la cookie. */
    nueva(): string {
      leer();
      const valor = randomBytes(32).toString("hex");
      usos.set(huella(valor), ahora());
      guardar();
      return valor;
    },
    vale(valor: string): boolean {
      leer();
      const h = huella(valor);
      const uso = usos.get(h);
      const t = ahora();
      if (uso === undefined || t - uso >= COOKIE_S * 1000) return false;
      // Un uso anotado en el futuro (corrigieron la hora) también se anota de nuevo: si no, duraría de más.
      if (Math.abs(t - uso) >= ANOTAR_MS) {
        usos.set(h, t);
        guardar();
      }
      return true;
    },
    revocar(valor: string): void {
      leer();
      if (usos.delete(huella(valor))) guardar();
    },
    revocarTodas(): void {
      usos.clear();
      guardar();
    },
  };
}
export type Sesiones = ReturnType<typeof crearSesiones>;
