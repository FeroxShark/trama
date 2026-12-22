// A qué líder le corresponden los workers de un chat que siguió en uno limpio (`<estado>/sigue-en.json`): los que ese chat había lanzado
// hasta ese momento pasan al nuevo, y los que lance después (si la persona vuelve a usarlo) son suyos. No se toca ninguna corrida: quien
// lee un `jefe_id` lo pasa por acá (`pa --hilos`, `--sesion`, `--esperar`, los avisos). Sin el archivo todo queda igual.
// Lo escribe sólo el motor (lider.ts, `seguirLimpio`). Lo prueba tests/chat-limpio.test.ts.
import { mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { estadoHilos } from "./rutas.ts";

/** `de` siguió en `a`; `ts`: cuándo (epoch s). */
export type Sigue = { de: string; a: string; ts: number };

const MAX = 500;
const ID = /^[A-Za-z0-9._-]{1,128}$/;
export const archivoSigue = (estado: string) => path.join(estado, "sigue-en.json");

const esSigue = (x: unknown): x is Sigue => {
  const s = x as Sigue;
  return !!s && ID.test(String(s.de)) && ID.test(String(s.a)) && s.de !== s.a && Number.isFinite(s.ts) && s.ts > 0;
};

let leido: { archivo: string; marca: string; lista: readonly Sigue[] } | null = null;

/** Lo guardado, del más viejo al más nuevo. Se relee sólo si el archivo cambió. */
export function leerSigue(estado: string): readonly Sigue[] {
  const archivo = archivoSigue(estado);
  let marca: string;
  try {
    const s = statSync(archivo);
    marca = `${s.ino}|${s.mtimeMs}|${s.size}`;
  } catch {
    return [];
  }
  if (leido?.archivo === archivo && leido.marca === marca) return leido.lista;
  let lista: Sigue[] = [];
  try {
    const j = JSON.parse(readFileSync(archivo, "utf8")) as { version?: unknown; sigue?: unknown };
    if (j?.version === 1 && Array.isArray(j.sigue)) lista = j.sigue.filter(esSigue).sort((a, b) => a.ts - b.ts);
  } catch {
    // Roto: como si no hubiera nada.
  }
  leido = { archivo, marca, lista };
  return lista;
}

/** Anota que `de` siguió en `a`. Falla si no se pudo escribir: sin esto los avisos irían al chat viejo. */
export function anotarSigue(estado: string, s: Sigue): void {
  if (!esSigue(s)) throw new Error("sigue-en: dato raro");
  const archivo = archivoSigue(estado);
  mkdirSync(estado, { recursive: true });
  const tmp = `${archivo}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify({ version: 1, sigue: [...leerSigue(estado), s].slice(-MAX) }) + "\n", { mode: 0o600 });
  renameSync(tmp, archivo);
}

/** Deshace lo último que se anotó hacia `a` (el chat nuevo no llegó a abrirse). */
export function quitarSigue(estado: string, a: string): void {
  const queda = leerSigue(estado).filter((s) => s.a !== a);
  const archivo = archivoSigue(estado);
  const tmp = `${archivo}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify({ version: 1, sigue: queda }) + "\n", { mode: 0o600 });
  renameSync(tmp, archivo);
}

/** Cuándo se pidió una corrida (epoch s), de su id (`20261222-032806-2415733`, con o sin la máquina adelante); `null` si no lo dice. */
export function tsDeCorrida(id: string): number | null {
  const m = /(?:^|:)(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})(?:-|$)/.exec(id);
  if (!m) return null;
  const t = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6])).getTime() / 1000;
  return Number.isFinite(t) ? t : null;
}

/** El líder al que hoy le corresponde la corrida `id` que lanzó `jefe`. Un id que no dice cuándo se pidió va con el último. */
export function jefeVigente(sigue: readonly Sigue[], jefe: string, id: string): string {
  if (!jefe || !sigue.length) return jefe;
  const t = tsDeCorrida(id);
  let quien = jefe;
  for (const visto = new Set<string>(); !visto.has(quien); ) {
    visto.add(quien);
    const suyos = sigue.filter((s) => s.de === quien);
    const s = t === null ? suyos.at(-1) : suyos.find((x) => t <= x.ts);
    if (!s) break;
    quien = s.a;
  }
  return quien;
}

/** Lo mismo, para `pa`: el estado de la app sale de su entorno. */
export const jefeDePa = (pa: { env: Record<string, string | undefined>; home: string; plat: NodeJS.Platform | "win32" }, jefe: string, id: string): string =>
  jefe ? jefeVigente(leerSigue(estadoHilos(pa.env, pa.home, pa.plat as never)), jefe, id) : jefe;
