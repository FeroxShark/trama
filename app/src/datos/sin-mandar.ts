// Lo adjunto que todavía no llegó a ningún lado, en IndexedDB: las fotos sin mandar de cada caja (también las que están viajando) y la
// copia de los archivos a medio subir. Sobrevive a que la página se recargue o el teléfono la cierre. Con tope de peso y de días, que se
// limpian solos al abrir. Lo que no entra, o sin IndexedDB, se dice (`fotosSinGuardar`, `sinCopia` en la tira): nada se descarta callado.
// Lo prueban tests/fotos-recarga.test.ts y tests/compartir-recarga.test.ts.
import type { Imagen } from "../../electron/imagenes";

const BASE = "trama-sin-mandar";
const ALMACENES = ["fotos", "subidas"] as const;
type Almacen = (typeof ALMACENES)[number];

/** Lo que nadie tocó en este tiempo se borra (lo mismo que la PC guarda un adjunto). */
export const VENCE_MS = 7 * 24 * 60 * 60_000;
/** Cuánto puede ocupar todo junto (caracteres de base64 y bytes de archivos). */
export const TOPE = 100 * 1024 * 1024;

type Fila = { id: string; clave: string; ts: number; peso: number };
type FotosDe = Fila & { imagenes: Imagen[] };
/** `como`: el nombre con el que se sube, si no es el elegido (un video achicado). `perdida`: no entró, queda sólo el nombre. */
export type CopiaSubida = Fila & { nombre: string; tipo: string; datos: Blob; maquina?: string; como?: string; perdida?: boolean };
/** Lo más que puede pesar una copia: un video enorme no puede llenar el lugar de todas las demás. */
export const COPIA_MAX = 64 * 1024 * 1024;

const nuevoId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

// --- La base --------------------------------------------------------------------------

let base: Promise<IDBDatabase> | null = null;

function abrir(): Promise<IDBDatabase> {
  if (typeof indexedDB === "undefined") return Promise.reject(new Error("sin IndexedDB"));
  base ??= new Promise<IDBDatabase>((ok, mal) => {
    const p = indexedDB.open(BASE, 1);
    p.onupgradeneeded = () => ALMACENES.forEach((a) => p.result.createObjectStore(a));
    p.onsuccess = () => ok(p.result);
    p.onerror = () => mal(p.error);
  });
  base.catch(() => (base = null));
  return base;
}

async function con<T>(almacen: Almacen, modo: IDBTransactionMode, hacer: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await abrir();
  return new Promise<T>((ok, mal) => {
    const tx = db.transaction(almacen, modo);
    const r = hacer(tx.objectStore(almacen));
    tx.oncomplete = () => ok(r.result);
    tx.onerror = tx.onabort = () => mal(tx.error);
  });
}

/** De a una y en orden: un borrado pedido después de una escritura no le gana. */
let cola: Promise<unknown> = Promise.resolve();
function enOrden<T>(f: () => Promise<T>): Promise<T> {
  const r = cola.then(f);
  cola = r.catch(() => {});
  return r;
}

/** Cuánto pesa cada fila guardada, para no traer todo en cada escritura. `null`: todavía no se leyó. */
let pesos: Map<string, number> | null = null;

/** Lee un almacén y, de paso, borra lo vencido. */
async function vivas<T extends Fila>(almacen: Almacen): Promise<T[]> {
  const todas = (await con(almacen, "readonly", (s) => s.getAll())) as T[];
  const r: T[] = [];
  for (const f of todas)
    if (Date.now() - f.ts < VENCE_MS) r.push(f);
    else await con(almacen, "readwrite", (s) => s.delete(f.id) as IDBRequest<unknown>);
  return r;
}

const poner = (almacen: Almacen, fila: Fila) =>
  enOrden(async () => {
    if (!pesos) {
      const m = new Map<string, number>();
      for (const a of ALMACENES) for (const f of await vivas(a)) m.set(`${a}/${f.id}`, f.peso);
      pesos = m;
    }
    const k = `${almacen}/${fila.id}`;
    let total = fila.peso;
    for (const [otra, p] of pesos) if (otra !== k) total += p;
    if (total > TOPE) throw new Error("no entra");
    await con(almacen, "readwrite", (s) => s.put(fila, fila.id) as IDBRequest<unknown>);
    pesos.set(k, fila.peso);
  });

const borrar = (almacen: Almacen, id: string) =>
  enOrden(async () => {
    await con(almacen, "readwrite", (s) => s.delete(id) as IDBRequest<unknown>);
    pesos?.delete(`${almacen}/${id}`);
  });

// --- Las fotos ------------------------------------------------------------------------

const sinGuardar = new Map<string, number>();
const oyentes = new Set<() => void>();
function anotarSinGuardar(clave: string, n: number) {
  if ((sinGuardar.get(clave) ?? 0) === n) return;
  if (n) sinGuardar.set(clave, n);
  else sinGuardar.delete(clave);
  oyentes.forEach((f) => f());
}
/** Cuántas fotos de cada caja no se pudieron guardar, para decirlo en la caja. */
export const fotosSinGuardar = {
  escuchar(fn: () => void) {
    oyentes.add(fn);
    return () => void oyentes.delete(fn);
  },
  cuantas: (clave: string) => sinGuardar.get(clave) ?? 0,
};

type Mia = { id: string; dice: readonly string[]; entera: boolean };

export function crearFotosGuardadas(d: {
  /** Las fotos de cada caja de esta página: las que viajan y las que están adentro. */
  leer: () => Record<string, readonly Imagen[]>;
  /** Suma fotos guardadas a una caja. */
  poner: (clave: string, imagenes: Imagen[]) => void;
}) {
  /** La fila de cada caja en esta página, y qué fotos lleva. */
  const mias = new Map<string, Mia>();

  async function escribir(clave: string, mia: Mia, imagenes: readonly Imagen[]) {
    let n = imagenes.length;
    // Si no entran todas, las que entren.
    for (; n > 0 && mias.get(clave) === mia; n--) {
      const van = imagenes.slice(0, n).map(({ tipo, datos }) => ({ tipo, datos }));
      try {
        await poner("fotos", { id: mia.id, clave, ts: Date.now(), peso: van.reduce((s, i) => s + i.datos.length, 0), imagenes: van } as FotosDe);
        break;
      } catch {
        // Lleno, bloqueado o sin IndexedDB.
      }
    }
    if (mias.get(clave) !== mia) return; // ya cambió: decide la escritura que sigue
    if (!n) await borrar("fotos", mia.id).catch(() => {});
    mia.entera = n === imagenes.length;
    anotarSinGuardar(clave, imagenes.length - n);
  }

  return {
    /** Escribe las cajas cuyas fotos cambiaron. */
    guardar() {
      const hay = d.leer();
      for (const clave of new Set([...mias.keys(), ...Object.keys(hay)])) {
        const l = hay[clave] ?? [];
        const m = mias.get(clave);
        if (!l.length) {
          if (m) {
            mias.delete(clave);
            void borrar("fotos", m.id).catch(() => {});
          }
          anotarSinGuardar(clave, 0);
          continue;
        }
        if (m && m.dice.length === l.length && l.every((i, k) => i.datos === m.dice[k])) continue;
        const mia = { id: m?.id ?? nuevoId(), dice: l.map((i) => i.datos), entera: false };
        mias.set(clave, mia);
        void escribir(clave, mia, l);
      }
    },
    /** ¿Están guardadas todas las fotos que hay ahora en esa caja? */
    guardada: (clave: string) => mias.get(clave)?.entera === true,
    /** Al abrir: trae lo guardado a las cajas. */
    async abrir(): Promise<void> {
      let filas: FotosDe[];
      try {
        filas = await enOrden(() => vivas<FotosDe>("fotos"));
      } catch {
        return this.guardar(); // sin IndexedDB: lo que haya se anota como sin guardar
      }
      for (const f of filas.sort((a, b) => b.ts - a.ts)) {
        if (mias.has(f.clave) || !f.imagenes?.length) continue;
        const hay = (d.leer()[f.clave] ?? []).map((i) => i.datos);
        const guardadas = f.imagenes.map((i) => i.datos);
        // La caja ya tiene otras (se pegaron mientras se leía): la fila queda para la próxima, no se mezcla.
        if (!hay.every((x) => guardadas.includes(x)) && !guardadas.every((x) => hay.includes(x))) continue;
        mias.set(f.clave, { id: f.id, dice: guardadas, entera: true });
        const faltan = f.imagenes.filter((i) => !hay.includes(i.datos));
        if (faltan.length) d.poner(f.clave, faltan);
      }
      this.guardar();
    },
  };
}

// --- Las subidas ----------------------------------------------------------------------

/** La copia de lo que se está subiendo (lo usa `colaDeSubidas`). */
export const copiasDeSubidas = {
  /** `null`: no se pudo guardar. */
  poner(clave: string, f: File, maquina?: string): Promise<string | null> {
    if (f.size > COPIA_MAX) return Promise.resolve(null);
    const id = nuevoId();
    const fila: CopiaSubida = { id, clave, ts: Date.now(), peso: f.size, nombre: f.name, tipo: f.type, datos: f, ...(maquina ? { maquina } : {}) };
    return poner("subidas", fila).then(
      () => id,
      () => null,
    );
  },
  soltar: (id: string) => void borrar("subidas", id).catch(() => {}),
  /** De un video que no entró: sólo su nombre, para pedirlo de nuevo tras una recarga. */
  avisar(clave: string, f: File, maquina?: string): Promise<string | null> {
    const id = nuevoId();
    const fila: CopiaSubida = { id, clave, ts: Date.now(), peso: 0, nombre: f.name, tipo: f.type, datos: new Blob(), perdida: true, ...(maquina ? { maquina } : {}) };
    return poner("subidas", fila).then(
      () => id,
      () => null,
    );
  },
  /** El video achicado, en el lugar de la copia `id` (o en una nueva). `null`: no entró y queda lo que había. */
  achicada(id: string | null, clave: string, original: File, chico: File, maquina?: string): Promise<string | null> {
    const propio = id ?? nuevoId();
    const fila: CopiaSubida = { id: propio, clave, ts: Date.now(), peso: chico.size, nombre: original.name, como: chico.name, tipo: chico.type, datos: chico, ...(maquina ? { maquina } : {}) };
    return poner("subidas", fila).then(
      () => propio,
      () => null,
    );
  },
  /** La copia pasa a otra caja. */
  mudar: (id: string, clave: string) =>
    void enOrden(async () => {
      const f = (await con("subidas", "readonly", (s) => s.get(id))) as CopiaSubida | undefined;
      if (f) await con("subidas", "readwrite", (s) => s.put({ ...f, clave }, id) as IDBRequest<unknown>);
    }).catch(() => {}),
  /** Las que quedaron de antes. */
  quedadas: (): Promise<CopiaSubida[]> => enOrden(() => vivas<CopiaSubida>("subidas")).catch(() => []),
};

// --- Los mensajes que todavía no salieron (hilo/salida.ts) ----------------------------

/** En su propia base: sumarle un almacén a la de arriba dejaría esperando a una pestaña vieja que la tenga abierta. */
const BASE_SALIDA = "trama-salida";
let baseSalida: Promise<IDBDatabase> | null = null;

async function conSalida<T>(modo: IDBTransactionMode, hacer: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  if (typeof indexedDB === "undefined") throw new Error("sin IndexedDB");
  baseSalida ??= new Promise<IDBDatabase>((ok, mal) => {
    const p = indexedDB.open(BASE_SALIDA, 1);
    p.onupgradeneeded = () => p.result.createObjectStore("mensajes");
    p.onsuccess = () => ok(p.result);
    p.onerror = () => mal(p.error);
  });
  baseSalida.catch(() => (baseSalida = null));
  const db = await baseSalida;
  return new Promise<T>((ok, mal) => {
    const tx = db.transaction("mensajes", modo);
    const r = hacer(tx.objectStore("mensajes"));
    tx.oncomplete = () => ok(r.result);
    tx.onerror = tx.onabort = () => mal(tx.error);
  });
}

export type FilaSalida = { id: string; ts: number };

export const salidasGuardadas = {
  poner: (fila: FilaSalida) => enOrden(() => conSalida("readwrite", (s) => s.put(fila, fila.id) as IDBRequest<unknown>)).then(() => {}),
  borrar: (id: string) => void enOrden(() => conSalida("readwrite", (s) => s.delete(id) as IDBRequest<unknown>)).catch(() => {}),
  /** Las que quedaron, sin las vencidas (que se borran). */
  quedadas<T extends FilaSalida>(): Promise<T[]> {
    return enOrden(async () => {
      const todas = (await conSalida("readonly", (s) => s.getAll())) as T[];
      const vivas: T[] = [];
      for (const f of todas)
        if (Date.now() - f.ts < VENCE_MS) vivas.push(f);
        else await conSalida("readwrite", (s) => s.delete(f.id) as IDBRequest<unknown>);
      return vivas;
    }).catch(() => [] as T[]);
  },
};
