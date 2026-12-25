// Lo escrito sin mandar en el celular, en `localStorage`: el teléfono puede cerrar la app sin avisar y ahí el `sessionStorage` se pierde
// (la ventana de la PC lo guarda en disco: electron/borradores.ts). Va el texto, lo elegido y la ruta de los archivos; las imágenes no entran.
//
// Cada caja guardada es un papel aparte (`trama:caja:<id>`), y cada pestaña recuerda cuál es el suyo y qué decía la última vez:
//  - si nadie más lo tocó, lo actualiza (o lo borra al mandar);
//  - si otra pestaña lo cambió o lo mandó y acá no se escribió nada, esta caja la sigue: lo mandado no vuelve;
//  - si se escribió en las dos, cada una se queda con su papel: ninguna pisa a la otra.
// Lo prueba tests/borrador-celular.test.ts.

export type CajaGuardada = { texto: string; extra?: Record<string, string>; archivos?: { nombre: string; ruta: string }[] };
type Papel = { v: 1; clave: string; ts: number; caja: CajaGuardada };
export type Almacen = Pick<Storage, "length" | "key" | "getItem" | "setItem" | "removeItem">;

const PREFIJO = "trama:caja:";
const DIA_MS = 24 * 60 * 60_000;
/** Lo que nadie tocó en este tiempo se borra. */
export const VENCE_MS = 30 * DIA_MS;
/** La PC guarda siete días un archivo adjunto (electron/archivos.ts): una ruta más vieja ya no sirve. */
const ARCHIVOS_MS = 7 * DIA_MS;
export const CAJAS_MAX = 50;

/** Siempre con el mismo orden, para comparar por texto; `null` si no hay nada. */
function normal(c: CajaGuardada | undefined): string | null {
  if (!c) return null;
  const extra = Object.entries(c.extra ?? {}).filter(([, v]) => v).sort(([a], [b]) => (a < b ? -1 : 1));
  const archivos = (c.archivos ?? []).map((a) => ({ nombre: a.nombre, ruta: a.ruta }));
  if (!c.texto && !extra.length && !archivos.length) return null;
  return JSON.stringify({ texto: c.texto, ...(extra.length ? { extra: Object.fromEntries(extra) } : {}), ...(archivos.length ? { archivos } : {}) });
}

const esTexto = (x: unknown): x is string => typeof x === "string";
function leerPapel(crudo: string | null): Papel | null {
  try {
    const p = JSON.parse(crudo ?? "") as Partial<Papel> | null;
    if (p?.v !== 1 || !esTexto(p.clave) || typeof p.ts !== "number" || !esTexto(p.caja?.texto)) return null;
    const { texto, extra, archivos } = p.caja;
    return {
      v: 1,
      clave: p.clave,
      ts: p.ts,
      caja: {
        texto,
        ...(extra && typeof extra === "object" ? { extra: Object.fromEntries(Object.entries(extra).filter(([, v]) => esTexto(v))) } : {}),
        ...(Array.isArray(archivos) ? { archivos: archivos.filter((a) => esTexto(a?.nombre) && esTexto(a?.ruta)) } : {}),
      },
    };
  } catch {
    return null;
  }
}

/** El `localStorage` si de verdad se puede escribir (en modo privado o bloqueado, no). */
export function almacenLocal(): Almacen | null {
  try {
    const a = globalThis.localStorage;
    a.setItem(`${PREFIJO}prueba`, "1");
    a.removeItem(`${PREFIJO}prueba`);
    return a;
  } catch {
    return null;
  }
}

export type Deps = {
  almacen: Almacen;
  /** Lo que hay ahora en cada caja de esta pestaña. */
  leer: () => Record<string, CajaGuardada>;
  /** Deja la caja así (`null`: vacía) y avisa a la vista. */
  poner: (clave: string, caja: CajaGuardada | null) => void;
  /** Hay algo saliendo de esa caja: no se la cambia desde afuera. */
  ocupada?: (clave: string) => boolean;
  ahora?: () => number;
  nuevoId?: () => string;
};

export function crearCajasLocales(d: Deps) {
  const ahora = d.ahora ?? Date.now;
  const nuevoId = d.nuevoId ?? (() => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`);
  /** El papel de cada caja en esta pestaña, y qué decía la última vez que se lo leyó o escribió. */
  const mios = new Map<string, { id: string; dice: string }>();

  const papel = (id: string) => leerPapel(d.almacen.getItem(PREFIJO + id));
  const dice = (id: string) => normal(papel(id)?.caja);
  function todos(): (Papel & { id: string })[] {
    const ids: string[] = [];
    for (let i = 0; i < d.almacen.length; i++) {
      const k = d.almacen.key(i);
      if (k?.startsWith(PREFIJO)) ids.push(k.slice(PREFIJO.length));
    }
    return ids
      .flatMap((id) => {
        const p = papel(id);
        if (p && ahora() - p.ts < VENCE_MS) return [{ ...p, id }];
        d.almacen.removeItem(PREFIJO + id); // vencido o roto
        return [];
      })
      .sort((a, b) => b.ts - a.ts);
  }
  /** Con el lugar lleno se van los papeles más viejos que no son de esta pestaña. */
  function escribir(id: string, clave: string, json: string): boolean {
    const crudo = `{"v":1,"clave":${JSON.stringify(clave)},"ts":${ahora()},"caja":${json}}`;
    for (;;) {
      try {
        d.almacen.setItem(PREFIJO + id, crudo);
        return true;
      } catch {
        const propios = new Set([...mios.values()].map((m) => m.id));
        const viejo = todos().filter((p) => p.id !== id && !propios.has(p.id)).at(-1);
        if (!viejo) return false;
        d.almacen.removeItem(PREFIJO + viejo.id);
      }
    }
  }

  /** Otra pestaña cambió (o mandó) lo de esta caja: si acá no se tocó nada, la sigue. */
  function mirar(clave: string) {
    const m = mios.get(clave);
    if (!m || d.ocupada?.(clave)) return;
    const hay = papel(m.id);
    const otro = normal(hay?.caja);
    if (otro === m.dice || normal(d.leer()[clave]) !== m.dice) return;
    if (otro === null) mios.delete(clave);
    else mios.set(clave, { id: m.id, dice: otro });
    d.poner(clave, hay?.caja ?? null);
  }

  return {
    /** Al abrir: limpia lo vencido y trae lo último de cada caja que acá esté vacía. */
    abrir() {
      const vivos = todos();
      for (const p of vivos.splice(CAJAS_MAX)) d.almacen.removeItem(PREFIJO + p.id);
      const vistos = new Set<string>();
      for (const p of vivos) {
        const json = normal(p.caja);
        const igual = `${p.clave}\n${json}`;
        if (json === null || vistos.has(igual)) {
          d.almacen.removeItem(PREFIJO + p.id);
          continue;
        }
        vistos.add(igual);
        if (mios.has(p.clave) || normal(d.leer()[p.clave]) !== null) continue;
        mios.set(p.clave, { id: p.id, dice: json });
        const { archivos, ...resto } = p.caja;
        d.poner(p.clave, archivos && ahora() - p.ts < ARCHIVOS_MS ? p.caja : resto);
      }
    },
    /** Escribe lo que cambió en esta pestaña. Devuelve las cajas que no entraron. */
    guardar(): string[] {
      const hay = d.leer();
      const sin: string[] = [];
      for (const clave of new Set([...mios.keys(), ...Object.keys(hay)])) {
        const mia = normal(hay[clave]);
        const m = mios.get(clave);
        if (mia === (m?.dice ?? null)) continue;
        // Sólo se toca el papel que sigue como esta pestaña lo dejó; si no, es de la otra.
        const en = m ? dice(m.id) : null;
        const propio = m && (en === m.dice || en === mia) ? m.id : null;
        if (mia === null) {
          if (propio) d.almacen.removeItem(PREFIJO + propio);
          mios.delete(clave);
          continue;
        }
        const id = propio ?? nuevoId();
        if (escribir(id, clave, mia)) mios.set(clave, { id, dice: mia });
        else sin.push(clave);
      }
      return sin;
    },
    /** El evento `storage` (otra pestaña escribió), o la vuelta a la app (`null`: se miran todas). */
    alCambiar(k: string | null) {
      for (const [clave, m] of [...mios]) if (k === null || k === PREFIJO + m.id) mirar(clave);
    },
  };
}
