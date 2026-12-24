// Que reintentar una llamada del MCP de Trama no cree dos cosas (tablero #3071). Son las dos puntas de la misma clave:
//  - `llamadasEnDisco`, del lado de la herramienta (cli/mcp-trama.ts): la clave de una llamada que quedó sin respuesta (cortó por
//    tiempo, la cancelaron, se cerró el chat) se guarda, y la misma llamada otra vez la vuelve a usar. Con respuesta se olvida: pedir
//    lo mismo de nuevo ya es a propósito;
//  - `porClaveUnica`, del lado del motor (nucleo.ts): una clave repetida devuelve lo que creó la primera, esté lista o en curso.
// Lo prueba tests/mcp-trama.test.ts.
import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";

/** Cuánto se recuerda una llamada sin respuesta. El motor recuerda el doble: nunca olvida antes que la herramienta. */
export const VIGENCIA_LLAMADA_MS = 60 * 60_000;

export type Llamadas = {
  /** La clave de la llamada `huella` (hex): la que ya tenía si quedó sin respuesta, o `nueva()`. */
  clave(huella: string, nueva: () => string): { clave: string; repetida: boolean };
  /** La llamada tuvo respuesta: la próxima igual es otra. */
  cerrar(huella: string, clave: string): void;
};

export function llamadasEnDisco(carpeta: string, ahora: () => number = Date.now): Llamadas {
  const archivoDe = (huella: string) => path.join(carpeta, `${huella}.json`);
  const leer = (archivo: string): string | null => {
    try {
      const j = JSON.parse(readFileSync(archivo, "utf8")) as { clave?: unknown; ts?: unknown };
      return typeof j.clave === "string" && j.clave && typeof j.ts === "number" && ahora() - j.ts < VIGENCIA_LLAMADA_MS ? j.clave : null;
    } catch {
      return null;
    }
  };
  function podar() {
    for (const n of readdirSync(carpeta)) {
      const f = path.join(carpeta, n);
      try {
        if (n.endsWith(".json") && ahora() - statSync(f).mtimeMs > VIGENCIA_LLAMADA_MS) rmSync(f, { force: true });
      } catch {
        // Lo borró otro proceso.
      }
    }
  }
  return {
    clave(huella, nueva) {
      const archivo = archivoDe(huella);
      const clave = nueva();
      try {
        mkdirSync(carpeta, { recursive: true });
        podar();
        // `wx`: de dos procesos que piden lo mismo a la vez, uno la anota y el otro la lee.
        for (let i = 0; i < 2; i++) {
          try {
            writeFileSync(archivo, JSON.stringify({ clave, ts: ahora() }), { flag: "wx" });
            return { clave, repetida: false };
          } catch (e) {
            if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
            const previa = leer(archivo);
            if (previa) return { clave: previa, repetida: true };
            rmSync(archivo, { force: true }); // vencida o ilegible
          }
        }
      } catch {
        // Sin disco la llamada sale igual, con su clave recién hecha.
      }
      return { clave, repetida: false };
    },
    cerrar(huella, clave) {
      const archivo = archivoDe(huella);
      if (leer(archivo) !== clave) return;
      try {
        rmSync(archivo, { force: true });
      } catch {
        // Vence sola.
      }
    },
  };
}

/** Corre `hacer` una sola vez por clave: repetida, devuelve la misma promesa. Lo que falló se olvida; sin clave, corre siempre. */
export function porClaveUnica(ahora: () => number = Date.now) {
  const vistas = new Map<string, { ts: number; p: Promise<unknown> }>();
  return <T>(clave: unknown, hacer: () => Promise<T>): Promise<T> => {
    if (typeof clave !== "string" || !clave) return hacer();
    for (const [k, v] of vistas) if (ahora() - v.ts > 2 * VIGENCIA_LLAMADA_MS) vistas.delete(k);
    const ya = vistas.get(clave);
    if (ya) return ya.p as Promise<T>;
    const p = hacer();
    vistas.set(clave, { ts: ahora(), p });
    p.catch(() => vistas.delete(clave));
    return p;
  };
}

/** Cuántos envíos de una persona se recuerdan por líder; al pasarse se olvida el más viejo. */
export const TOPE_ENVIOS = 100;

/**
 * Lo mismo que `porClaveUnica` para lo que manda la persona (el celular que reintenta tras un corte): la clave vale por líder,
 * con tope y vencimiento. `repetida`: ese envío ya estaba (hecho o en curso) y `p` es lo del primero. Sin clave, o si el primero
 * falló, se hace de nuevo.
 */
export function porClaveDeLider(ahora: () => number = Date.now) {
  const lideres = new Map<string, Map<string, { ts: number; p: Promise<unknown> }>>();
  return <T>(sid: string, clave: unknown, hacer: () => Promise<T>): { p: Promise<T>; repetida: boolean } => {
    if (typeof clave !== "string" || !clave || clave.length > 100) return { p: hacer(), repetida: false };
    for (const [l, vistas] of lideres) {
      for (const [k, v] of vistas) if (ahora() - v.ts > VIGENCIA_LLAMADA_MS) vistas.delete(k);
      if (!vistas.size) lideres.delete(l);
    }
    const vistas = lideres.get(sid) ?? new Map<string, { ts: number; p: Promise<unknown> }>();
    const ya = vistas.get(clave);
    if (ya) return { p: ya.p as Promise<T>, repetida: true };
    const p = hacer();
    const esta = { ts: ahora(), p };
    lideres.set(sid, vistas.set(clave, esta));
    if (vistas.size > TOPE_ENVIOS) vistas.delete(vistas.keys().next().value!);
    p.catch(() => vistas.get(clave) === esta && vistas.delete(clave));
    return { p, repetida: false };
  };
}
