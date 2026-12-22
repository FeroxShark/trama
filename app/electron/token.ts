// El secreto de cada instalación para el modo local (`TRAMA_LOCAL=1`): sin él, cualquier proceso que pueda abrir
// 127.0.0.1:8791 (otro usuario del sistema, o en WSL2 cualquier programa de Windows por el reenvío de localhost)
// manejaría agentes que corren comandos como el usuario. El navegador entra con un código de un solo uso (`/?e=`) y recibe una cookie
// con una sesión propia (sesiones-web.ts): el token no va en la dirección ni en la cookie. El enlace viejo (`/?t=<token>`) sigue entrando.
// Node puro (sin `electron`): lo prueba tests/modo-local.test.ts.
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { configTrama } from "./rutas.ts";

type Env = Record<string, string | undefined>;

/** ¿Se exige el token? Siempre salvo `TRAMA_TOKEN=0` (la excepción de WSL mientras la carcasa de Windows no lo mande). */
export const tokenExigido = (env: Env = process.env) => env.TRAMA_TOKEN !== "0";

/** `~/.config/trama/token` (`XDG_CONFIG_HOME` lo mueve). */
export const rutaToken = (env: Env = process.env) => path.join(configTrama(env), "token");

const valido = (t: string) => /^[0-9a-f]{64}$/.test(t);

/** Lee el token; si no está (o no sirve) crea uno nuevo de 32 bytes en hex, archivo 0600 y carpeta 0700. */
export function leerOCrearToken(env: Env = process.env): string {
  const archivo = rutaToken(env);
  try {
    const t = readFileSync(archivo, "utf8").trim();
    if (valido(t)) {
      // Por si alguien lo dejó abierto a otros.
      try {
        chmodSync(archivo, 0o600);
      } catch {}
      return t;
    }
  } catch {}
  const t = randomBytes(32).toString("hex");
  mkdirSync(path.dirname(archivo), { recursive: true, mode: 0o700 });
  writeFileSync(archivo, `${t}\n`, { mode: 0o600 });
  // `mode` no cambia el de un archivo que ya existía (el inválido que se reemplaza).
  chmodSync(archivo, 0o600);
  return t;
}

/** Comparación en tiempo constante (con largos distintos no hay nada que ocultar). */
export function mismoToken(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Los valores de la cookie `trama` que trae la cabecera `Cookie` (casi siempre uno). */
export function cookiesTrama(cabecera: string | undefined): string[] {
  const valores: string[] = [];
  for (const par of (cabecera ?? "").split(";")) {
    const i = par.indexOf("=");
    if (i > 0 && par.slice(0, i).trim() === "trama") valores.push(par.slice(i + 1).trim());
  }
  return valores;
}

/** Cuánto vale un código de entrada desde que se hizo. */
export const ENTRADA_MS = 2 * 60_000;
/** Cuánto dura la cookie sin abrir Trama: se renueva en cada carga, así la dirección limpia que alguien guardó sigue andando. */
export const COOKIE_S = 30 * 24 * 60 * 60;

/** La cabecera `Set-Cookie` con la sesión: fuera del alcance de la página y de cualquier otro sitio. */
export const cookieDe = (sesion: string) => `trama=${sesion}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${COOKIE_S}`;

// El token va al final: con SHA-256 y el secreto adelante, quien viera un código podría alargarlo.
const firmaEntrada = (ts: string, azar: string, token: string) => createHash("sha256").update(`trama-entrada:${ts}:${azar}:${token}`).digest("hex");

/**
 * El código de `/?e=`: `<ms>.<32 hex al azar>.<sha256 de «trama-entrada:<ms>:<azar>:<token>»>`. Lo arma quien puede leer el token
 * (`motor/bin/trama-motor` y `windows/src/pasos-nativo.js`, con esta misma cuenta) y no sirve para sacarlo.
 */
export function codigoEntrada(token: string, ahora = Date.now(), azar = randomBytes(16).toString("hex")): string {
  return `${ahora}.${azar}.${firmaEntrada(String(ahora), azar, token)}`;
}

/**
 * Quién acepta los códigos: cada uno entra una vez y dentro de `ENTRADA_MS`. Los usados se recuerdan en memoria, así que uno hecho antes de
 * que arrancara este proceso no vale: pudo haberse gastado con el motor anterior. `vivoMs` es hace cuánto arrancó (y no a qué hora: un
 * cambio del reloj del sistema no deja a nadie afuera).
 */
export function crearEntradas(token: string, { vivoMs = () => performance.now(), ahora = Date.now }: { vivoMs?: () => number; ahora?: () => number } = {}) {
  const usados = new Map<string, number>();
  return (codigo: string): boolean => {
    const m = /^(\d{13})\.([0-9a-f]{32})\.([0-9a-f]{64})$/.exec(codigo);
    if (!m || !mismoToken(m[3], firmaEntrada(m[1], m[2], token))) return false;
    const t = ahora();
    const ts = Number(m[1]);
    for (const [azar, vence] of usados) if (vence < t) usados.delete(azar);
    if (ts < t - vivoMs() || ts > t + 5000 || t - ts > ENTRADA_MS || usados.has(m[2])) return false;
    usados.set(m[2], ts + ENTRADA_MS);
    return true;
  };
}
