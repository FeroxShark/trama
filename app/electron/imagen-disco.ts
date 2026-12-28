// Lo ya visto de otra máquina, guardado en el disco de la que mira (la usa imagen-remota.ts). Un archivo por imagen, con
// un renglón de cabecera (`mtime` del archivo de allá y tipo) y los bytes detrás. Nunca se muestra sin que el host
// confirme antes que la fecha no cambió: acá sólo se ahorra transferir. Tope por tamaño total: se van las menos usadas
// (la fecha del archivo se toca en cada acierto). Todo falla callado: sin disco, se pide como siempre.
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, rename, rm, stat, utimes, writeFile } from "node:fs/promises";
import path from "node:path";

/** Tope del total guardado en disco, en bytes. */
export const DISCO_REMOTAS_MAX = 200 * 1024 * 1024;

export type GuardadaEnDisco = { mtime: number; tipo: string; datos: string };

const EXTENSION = ".img";
/** El resto de una escritura cortada (se apagó a mitad). Sólo con la forma de los propios: nada más se toca. */
const RESTO = /^[0-9a-f]{64}\.img\.[0-9a-f-]{36}\.tmp$/;
/** Recién pasado este rato es un resto: antes puede estar escribiéndose. */
const RESTO_VIEJO_MS = 60 * 60 * 1000;

export function crearDiscoImagenes(dir: string, opciones: { maxBytes?: number } = {}) {
  const maxBytes = opciones.maxBytes ?? DISCO_REMOTAS_MAX;
  const archivo = (clave: string) => path.join(dir, createHash("sha256").update(clave).digest("hex") + EXTENSION);
  // Las escrituras y la poda van de a una: dos podas a la vez contarían mal el total.
  let cola: Promise<unknown> = Promise.resolve();
  const enCola = (tarea: () => Promise<unknown>): Promise<void> => (cola = cola.then(tarea).catch(() => {})) as Promise<void>;

  async function podar() {
    const hay = await readdir(dir);
    for (const n of hay.filter((x) => RESTO.test(x))) {
      const s = await stat(path.join(dir, n)).catch(() => null);
      if (s && Date.now() - s.mtimeMs > RESTO_VIEJO_MS) await rm(path.join(dir, n), { force: true });
    }
    const nombres = hay.filter((n) => n.endsWith(EXTENSION));
    const todos = (
      await Promise.all(nombres.map((n) => stat(path.join(dir, n)).then((s) => ({ n, peso: s.size, usado: s.mtimeMs }), () => null)))
    ).filter((x) => x !== null);
    let total = todos.reduce((a, x) => a + x.peso, 0);
    for (const x of todos.sort((a, b) => a.usado - b.usado)) {
      if (total <= maxBytes) break;
      await rm(path.join(dir, x.n), { force: true });
      total -= x.peso;
    }
  }

  return {
    async leer(clave: string): Promise<GuardadaEnDisco | null> {
      try {
        await cola;
        const f = archivo(clave);
        const b = await readFile(f);
        const corte = b.indexOf(10);
        const cab = JSON.parse(b.subarray(0, corte).toString("utf8")) as { mtime?: unknown; tipo?: unknown; largo?: unknown };
        // `largo`: un archivo cortado (disco lleno, apagón) no se usa.
        if (typeof cab.mtime !== "number" || typeof cab.tipo !== "string" || b.length - corte - 1 !== cab.largo) return null;
        const ahora = new Date();
        void utimes(f, ahora, ahora).catch(() => {});
        return { mtime: cab.mtime, tipo: cab.tipo, datos: b.subarray(corte + 1).toString("base64") };
      } catch {
        return null;
      }
    },
    guardar(clave: string, x: GuardadaEnDisco): Promise<void> {
      return enCola(async () => {
        const datos = Buffer.from(x.datos, "base64");
        if (datos.length > maxBytes) return;
        await mkdir(dir, { recursive: true, mode: 0o700 });
        const f = archivo(clave);
        const tmp = `${f}.${randomUUID()}.tmp`;
        const cab = JSON.stringify({ mtime: x.mtime, tipo: x.tipo, largo: datos.length }) + "\n";
        await writeFile(tmp, Buffer.concat([Buffer.from(cab), datos]), { mode: 0o600 });
        await rename(tmp, f).catch(async (e) => {
          await rm(tmp, { force: true });
          throw e;
        });
        await podar();
      });
    },
    borrar(clave: string): Promise<void> {
      return enCola(() => rm(archivo(clave), { force: true }));
    },
    /** Para las pruebas: espera a que termine lo que se esté escribiendo. */
    listo: (): Promise<unknown> => cola,
  };
}

export type DiscoImagenes = ReturnType<typeof crearDiscoImagenes>;
