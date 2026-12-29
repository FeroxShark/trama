// Lo que dejó un worker que se cayó, para decir por qué: el final de su `.err` y el `result` de su `.json` (en
// `$PA_STATE/<proyecto>/<id>.*`, como los lee cola-pa.ts). Sólo lectura, acotado, y lo que falte es texto vacío.
// Y si el proceso sigue vivo (su `.running` con el pid vivo, o su `.json` vacío recién creado): lo que decide que un
// worker listado como `murio` todavía no se cortó.
import { open, readdir, readFile, stat } from "node:fs/promises";
import { mkdirSync, readdirSync, rmSync, statSync } from "node:fs";
import path from "node:path";
import { escribirAtomicoSync } from "./cli/base/archivo.ts";
import { pidDeRunning } from "./cli/base/proc.ts";
import { leerSalidaOPrimera } from "./cli/pa/resultado-lanzar.ts";

const ID = /^\d{8}-\d{6}-\d+$/;
const SLUG = /^[A-Za-z0-9._][A-Za-z0-9._-]*$/;
/** Del `.err` sólo importa el final (un proceso largo escribe mucho). */
const TOPE_ERR = 4096;
/** El `.json` de resultado es un objeto: más de esto no se parsea (no es un resultado, o es enorme). */
const TOPE_JSON = 512 * 1024;
/** pa crea el `.json` vacío al lanzar y lo llena al terminar: uno vacío de menos de esto es de un worker recién lanzado. */
const JSON_RECIEN_MS = 2 * 60_000;

async function finalDe(archivo: string, bytes: number): Promise<string> {
  const fd = await open(archivo, "r").catch(() => null);
  if (!fd) return "";
  try {
    const { size } = await fd.stat();
    const desde = Math.max(0, size - bytes);
    const buf = Buffer.alloc(size - desde);
    await fd.read(buf, 0, buf.length, desde);
    return buf.toString("utf8");
  } catch {
    return "";
  } finally {
    await fd.close().catch(() => {});
  }
}

/** El texto para entender por qué murió `h`: el final del `.err` y el `result` del `.json`. */
export async function rastroDeWorker(raiz: string, h: { id: string; proyecto: string }): Promise<string> {
  if (!ID.test(h.id) || !SLUG.test(h.proyecto)) return "";
  const base = path.join(raiz, h.proyecto, h.id);
  const err = await finalDe(`${base}.err`, TOPE_ERR);
  let resultado = "";
  const json = `${base}.json`;
  if (((await stat(json).catch(() => null))?.size ?? Infinity) <= TOPE_JSON) {
    try {
      const j = JSON.parse(await readFile(json, "utf8"));
      if (typeof j?.result === "string") resultado = j.result.slice(-TOPE_ERR);
    } catch {}
  }
  return [err, resultado].filter(Boolean).join("\n");
}

/** El `result` completo de `h` (su `.json`), para armar su resultado compacto en el aviso al líder; sin archivo o sin resultado, `""`. */
export async function resultadoDeWorker(raiz: string, h: { id: string; proyecto: string }): Promise<string> {
  if (!ID.test(h.id) || !SLUG.test(h.proyecto)) return "";
  const json = path.join(raiz, h.proyecto, `${h.id}.json`);
  if (((await stat(json).catch(() => null))?.size ?? Infinity) > TOPE_JSON) return "";
  const j = leerSalidaOPrimera(json);
  return typeof j?.result === "string" ? j.result : "";
}

/** Un aviso que nadie recogió vence a los 14 días (avisos-pendientes.ts): su resultado, también. */
const GUARDAR_REMOTOS_MS = 14 * 24 * 3600_000;

/** Deja en `carpeta` el resultado de una corrida de otra máquina, para que el líder lo lea entero. La ruta, o `null` si no se pudo. */
export function guardarResultadoRemoto(carpeta: string, maquina: string, corrida: string, texto: string, ahoraMs = Date.now()): string | null {
  try {
    mkdirSync(carpeta, { recursive: true });
    for (const n of readdirSync(carpeta)) {
      const f = path.join(carpeta, n);
      if (n.endsWith(".md") && ahoraMs - statSync(f).mtimeMs > GUARDAR_REMOTOS_MS) rmSync(f, { force: true });
    }
    const archivo = path.join(carpeta, `${maquina}-${corrida}.md`);
    escribirAtomicoSync(archivo, texto);
    return archivo;
  } catch {
    return null;
  }
}

/**
 * ¿Sigue corriendo `h`? Su `.running` (en la raíz, `<slug>*.running`, con `id=` de la corrida) con el pid vivo (el del claude;
 * sin él, el de pa, como `pid_vivo` de pa), o su `.json` vacío recién creado. Sin nada de eso, no: se cortó.
 */
export async function procesoVivoDe(raiz: string, h: { id: string; proyecto: string }, ahoraMs = Date.now()): Promise<boolean> {
  if (!ID.test(h.id) || !SLUG.test(h.proyecto)) return false;
  const json = await stat(path.join(raiz, h.proyecto, `${h.id}.json`)).catch(() => null);
  if (json?.size === 0 && ahoraMs - json.mtimeMs < JSON_RECIEN_MS) return true;
  for (const f of await readdir(raiz).catch(() => [] as string[])) {
    if (!f.endsWith(".running")) continue;
    const crudo = await readFile(path.join(raiz, f), "utf8").catch(() => "");
    // el pid cuenta sólo si de verdad es esa corrida (no un pid reciclado ni un hilo ajeno): ver `pidDeRunning`
    if (new RegExp(`^id=${h.id}\\s*$`, "m").test(crudo) && pidDeRunning(path.join(raiz, f)) !== null) return true;
  }
  return false;
}

/** Cómo cerró `h` según pa: el `.listo` (o `.entregado` si ya se cobró) y la salida final; `null` sin ninguno (un `.json` solo no cierra nada). */
export async function cierreDeWorker(raiz: string, h: { id: string; proyecto: string }): Promise<{ rc: number; motivo: string; resultado: string; aMedias?: boolean; continua?: string } | null> {
  if (!ID.test(h.id) || !SLUG.test(h.proyecto)) return null;
  const dir = path.join(raiz, h.proyecto);
  let marca: string | null = null;
  // `.listo` primero: cobrarlo lo renombra a `.entregado`, así que en ese orden no se escapa entre los dos
  for (const ext of ["listo", "entregado"]) {
    marca ??= await readFile(path.join(dir, `${h.id}.${ext}`), "utf8").catch(() => null);
  }
  if (marca === null) return null;
  const campo = (k: string) => new RegExp(`^${k}=(.*)$`, "m").exec(marca)?.[1]?.trim() ?? "";
  // la salida que anotó pa, sólo si está en la carpeta de ese proyecto; si no, el `.json` de la corrida
  const salida = campo("salida");
  const json = salida && path.dirname(path.resolve(salida)) === path.resolve(dir) ? path.resolve(salida) : path.join(dir, `${h.id}.json`);
  let resultado = "";
  if (((await stat(json).catch(() => null))?.size ?? Infinity) <= TOPE_JSON) {
    try {
      const j = JSON.parse(await readFile(json, "utf8"));
      if (typeof j?.result === "string") resultado = j.result;
    } catch {}
  }
  // Si quedó a medias lo anota `pa` en el `.hilo` antes del `.listo` (cli/pa/seguir-solo.ts).
  const hilo = await readFile(path.join(dir, `${h.id}.hilo`), "utf8").catch(() => "");
  const deHilo = (k: string) => new RegExp(`^${k}=(.*)$`, "m").exec(hilo)?.[1]?.trim() ?? "";
  const continua = deHilo("continua");
  return { rc: Number(campo("rc")) || 0, motivo: campo("motivo"), resultado, ...(deHilo("a_medias") ? { aMedias: true } : {}), ...(ID.test(continua) ? { continua } : {}) };
}

/** El `.running` de `h`, si tiene uno, y la hora (en segundos) de su último latido, si dejó alguno. */
export async function latidoDeWorker(raiz: string, h: { id: string }): Promise<{ epoch: number | null } | null> {
  if (!ID.test(h.id)) return null;
  for (const f of await readdir(raiz).catch(() => [] as string[])) {
    if (!f.endsWith(".running")) continue;
    const crudo = await readFile(path.join(raiz, f), "utf8").catch(() => "");
    if (!new RegExp(`^id=${h.id}\\s*$`, "m").test(crudo)) continue;
    const latido = await readFile(path.join(raiz, f.replace(/\.running$/, ".heartbeat")), "utf8").catch(() => "");
    const epoch = /^epoch=(\d+)\s*$/m.exec(latido)?.[1];
    return { epoch: epoch ? Number(epoch) : null };
  }
  return null;
}
