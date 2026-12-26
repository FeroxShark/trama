// Lo que el usuario tocó en el tablero nuevo y todavía no mandó: `$HILOS_STATE/pendientes.json`. Por id de item,
// la opción que marcó o lo que escribió (preguntas) y Anda / No anda con su nota (pruebas). Sobrevive a un
// reinicio; al mandar, el renderer lo vacía de esos ids. Lo tocan varias pantallas a la vez (la PC, el celular):
// cada una manda sólo lo que cambió, con su antigüedad, y acá se junta por pregunta. Sin imports locales (la
// escritura atómica viene de nucleo.ts): lo prueba tests/pendientes-almacen.test.ts.
import { readFile } from "node:fs/promises";

const VERSION = 1;
/** Un campo libre más largo que esto se corta (lo que mande de más un cliente roto no llena el archivo). */
export const TEXTO_MAX = 2000;
/** Cuántos items se guardan como mucho. */
export const ITEMS_MAX = 500;

export type Tocado = {
  q: Record<string, { op: string; otra: string }>;
  p: Record<string, { res: "anda" | "no-anda"; nota: string }>;
};

const vacio = (): Tocado => ({ q: {}, p: {} });
const LADOS = ["q", "p"] as const;
const objeto = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
// Un item de este tablero (`12`) o de otro (`servidor:12`).
const id = (k: string) => /^(?:[a-z][a-z0-9-]{0,15}:)?\d{1,9}$/.test(k);
const texto = (x: unknown) => (typeof x === "string" ? x.slice(0, TEXTO_MAX) : "");

type Pregunta = Tocado["q"][string];
type Prueba = Tocado["p"][string];

/** Una pregunta contestada (una opción, o un texto en "otra"), o `null`. */
function pregunta(v: Record<string, unknown>): Pregunta | null {
  if (typeof v.op !== "string" || !v.op || v.op.length > 40) return null;
  const otra = texto(v.otra);
  return v.op === "otra" && !otra.trim() ? null : { op: v.op, otra };
}
const prueba = (v: Record<string, unknown>): Prueba | null => (v.res === "anda" || v.res === "no-anda" ? { res: v.res, nota: texto(v.nota) } : null);
const MIRAR = { q: pregunta, p: prueba };

/** Lo guardado, mirado: lo que no se entiende no entra. Sólo cuenta lo contestado. */
export function limpiarTocado(x: unknown): Tocado {
  const r = vacio();
  if (!objeto(x)) return r;
  for (const lado of LADOS) {
    const m = x[lado];
    if (!objeto(m)) continue;
    for (const [k, v] of Object.entries(m).slice(0, ITEMS_MAX)) {
      const limpio = id(k) && objeto(v) ? MIRAR[lado](v) : null;
      if (limpio) (r[lado] as Record<string, Pregunta | Prueba>)[k] = limpio;
    }
  }
  return r;
}

/** Una respuesta guardada: `en` es la hora (de esta máquina) en que se tocó; 0, de antes de que se anotara. */
type Entrada = { v: Pregunta | Prueba; en: number };
type Estado = {
  q: Map<string, Entrada>;
  p: Map<string, Entrada>;
  /** `q:<id>` / `p:<id>` → cuándo se borró: un cambio anterior que llegue tarde no la revive. */
  borradas: Map<string, number>;
};

const hora = (x: unknown) => (typeof x === "number" && Number.isFinite(x) && x > 0 ? x : 0);

/** Pasado el tope se va lo más viejo. */
function recortar<T>(m: Map<string, T>, en: (x: T) => number) {
  if (m.size <= ITEMS_MAX) return;
  for (const [k] of [...m].sort((a, b) => en(a[1]) - en(b[1])).slice(0, m.size - ITEMS_MAX)) m.delete(k);
}

/** El archivo, sea el de ahora o el de antes (sin horas ni borradas). */
function desdeArchivo(j: unknown): Estado {
  const r: Estado = { q: new Map(), p: new Map(), borradas: new Map() };
  if (!objeto(j) || j.version !== VERSION) return r;
  const limpio = limpiarTocado(j);
  for (const lado of LADOS) {
    const crudo = j[lado];
    for (const [k, v] of Object.entries(limpio[lado])) r[lado].set(k, { v, en: hora((crudo as Record<string, { en?: unknown }>)[k]?.en) });
  }
  if (objeto(j.borradas))
    for (const [k, v] of Object.entries(j.borradas)) if (/^[qp]:/.test(k) && id(k.slice(2)) && hora(v)) r.borradas.set(k, hora(v));
  recortar(r.borradas, (en) => en);
  return r;
}

export function almacenPendientes(archivo: string, escribir: (archivo: string, texto: string) => Promise<void>, ahora: () => number = Date.now) {
  // Una sola lectura para todos: dos pedidos a la vez al arrancar no se pisan la copia.
  let cargado: Promise<Estado> | null = null;
  const cargar = () =>
    (cargado ??= readFile(archivo, "utf8")
      .then((t) => desdeArchivo(JSON.parse(t)))
      .catch(() => desdeArchivo(null)));

  const comoTexto = (e: Estado) => {
    const lado = (m: Map<string, Entrada>) => Object.fromEntries([...m].map(([k, x]) => [k, x.en ? { ...x.v, en: x.en } : x.v]));
    // `version` no cambia: una Trama anterior (volver atrás) sigue leyendo lo contestado.
    return JSON.stringify({ version: VERSION, q: lado(e.q), p: lado(e.p), borradas: Object.fromEntries(e.borradas) });
  };

  return {
    /** Todo lo contestado; `hace` es cuánto hace que se tocó (la pantalla puede tener otro reloj). */
    async leer() {
      const e = await cargar();
      const t = ahora();
      const lado = <T>(m: Map<string, Entrada>) => Object.fromEntries([...m].map(([k, x]) => [k, x.en ? { ...x.v, hace: Math.max(0, t - x.en) } : x.v])) as unknown as Record<string, T & { hace?: number }>;
      return { q: lado<Pregunta>(e.q), p: lado<Prueba>(e.p) };
    },
    /**
     * Junta los cambios de una pantalla: `{ cambios: true, q, p }`, cada uno con su `hace` en ms; `op: null` (pregunta) o
     * `res: null` (prueba) borra. Gana el que se tocó más tarde. Devuelve si lo guardado cambió.
     * Sin `cambios` es una pantalla de antes que manda la foto entera: sólo suma lo que no se conocía.
     */
    async guardar(x: unknown): Promise<boolean> {
      if (!objeto(x)) return false;
      const e = await cargar();
      const t = ahora();
      let cambio = false;
      let escribe = false;
      if (x.cambios === true) {
        for (const lado of LADOS) {
          const m = x[lado];
          if (!objeto(m)) continue;
          for (const [k, v] of Object.entries(m).slice(0, ITEMS_MAX)) {
            if (!id(k) || !objeto(v)) continue;
            const nuevo = MIRAR[lado](v);
            if (!nuevo && v[lado === "q" ? "op" : "res"] !== null) continue;
            const en = t - (typeof v.hace === "number" && v.hace > 0 ? v.hace : 0);
            const marca = `${lado}:${k}`;
            const antes = e[lado].get(k);
            if (en < (antes?.en ?? e.borradas.get(marca) ?? 0)) continue;
            escribe = true;
            if (nuevo) {
              e[lado].set(k, { v: nuevo, en });
              e.borradas.delete(marca);
              cambio ||= JSON.stringify(antes?.v) !== JSON.stringify(nuevo);
            } else {
              cambio = e[lado].delete(k) || cambio;
              e.borradas.set(marca, en);
            }
          }
        }
      } else {
        const foto = limpiarTocado(x);
        for (const lado of LADOS)
          for (const [k, v] of Object.entries(foto[lado])) {
            if (e[lado].has(k) || e.borradas.has(`${lado}:${k}`)) continue;
            e[lado].set(k, { v, en: 0 });
            cambio = escribe = true;
          }
      }
      if (!escribe) return cambio;
      recortar(e.q, (a) => a.en);
      recortar(e.p, (a) => a.en);
      recortar(e.borradas, (en) => en);
      await escribir(archivo, comoTexto(e));
      return cambio;
    },
  };
}
