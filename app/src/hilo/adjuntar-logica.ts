// Lo que decide adjuntar (Adjuntar.tsx): qué selector abre cada opción, la imagen del portapapeles y la cola de lo que
// se está preparando o falló. Puro (sin React ni DOM): lo prueba `tests/adjuntar.test.ts`.
import { ARCHIVO_MAX } from "../../electron/imagenes.ts";
import { esVideo } from "../datos/achicar-video-tipos.ts";
import type { Control } from "../datos/subir-por-partes.ts";

/**
 * Los atributos de cada `<input type="file">`. Chrome en Android abre el selector de fotos del sistema (la galería, sin cámara ni archivos) sólo
 * si no hay `capture` y TODOS los tipos aceptados son de imagen o video (`shouldUsePhotoPicker` e `isSupportedPhotoPickerTypes`):
 * https://chromium.googlesource.com/chromium/src/+/main/ui/android/java/src/org/chromium/ui/base/SelectFileDialog.java (leído el 2026-12-22).
 * Con `capture` y sólo imagen abre la cámara directo. Sin `accept` sale el menú de cámara, video y archivos: por eso «Archivos»
 * usa antes `elegirConSistema`. En iPhone, un `accept` de imagen y video abre Fototeca / Sacar foto o video y sin `accept` suma «Elegir archivo».
 * «Fotos y videos» acepta las dos cosas; la cámara queda sólo para fotos (con video en el `accept`, `capture` puede abrir la filmadora).
 */
export const SELECTORES = {
  /** La computadora: igual que siempre. */
  escritorio: { multiple: true },
  fotos: { accept: "image/*,video/*", multiple: true },
  camara: { accept: "image/*", capture: "environment" },
  archivos: { multiple: true },
} as const satisfies Record<string, { accept?: string; capture?: "environment"; multiple?: boolean }>;

export type Selector = keyof typeof SELECTORES;

/** La hoja de opciones es sólo del celular: angosto y con el dedo. */
export const conHoja = (angosto: boolean, tactil: boolean): boolean => angosto && tactil;

// --- «Archivos» sin el menú de cámara ------------------------------------------------------------------------------------------------------

type ConSelector = { showOpenFilePicker?: (o: { multiple: boolean }) => Promise<readonly { getFile(): Promise<File> }[]> };

/**
 * El explorador de archivos del sistema, directo (Chrome de Android desde la 132, sólo con https). `null`: el navegador no lo tiene y va el
 * `<input>`. Cancelar da una lista vacía; cualquier otro error se lanza. Hay que llamarlo dentro del toque.
 */
export function elegirConSistema(ventana: object): Promise<File[]> | null {
  const v = ventana as ConSelector;
  if (typeof v.showOpenFilePicker !== "function") return null;
  return v.showOpenFilePicker({ multiple: true }).then(
    (hs) => Promise.all(hs.map((h) => h.getFile())),
    (e: unknown) => {
      if ((e as { name?: string } | null)?.name === "AbortError") return [];
      throw e;
    },
  );
}

// --- «Pegar imagen» ----------------------------------------------------------------------------------------------------------------------

type Portapapeles = {
  clipboard?: { read?: () => Promise<readonly { types: readonly string[]; getType(t: string): Promise<Blob> }[]> };
  permissions?: { query(d: { name: PermissionName }): Promise<{ state: string }> };
};

/**
 * Las imágenes del portapapeles, si el navegador deja leerlas con el toque que abre la hoja; si no, ninguna (y «Pegar imagen» no se muestra).
 * Sólo donde existe el permiso `clipboard-read` (Chrome: pregunta una vez). Safari y Firefox mostrarían su propio globo «Pegar» en cada
 * toque del clip: ahí no se lee.
 */
export async function imagenesDelPortapapeles(nav: object): Promise<File[]> {
  const n = nav as Portapapeles;
  if (!n.clipboard?.read || !n.permissions) return [];
  try {
    if ((await n.permissions.query({ name: "clipboard-read" as PermissionName })).state === "denied") return [];
    const fs: File[] = [];
    for (const item of await n.clipboard.read()) {
      const tipo = item.types.find((t) => t.startsWith("image/"));
      if (tipo) fs.push(new File([await item.getType(tipo)], `pegada.${tipo.slice(6).split("+")[0]}`, { type: tipo }));
    }
    return fs;
  } catch {
    return [];
  }
}

// --- Formatos -----------------------------------------------------------------------------------------------------------------------------

/** HEIC o HEIF (la foto de un iPhone): ningún modelo la lee. Por el tipo o, cuando llega sin él, por el nombre. */
export const esHeic = (f: { name: string; type: string }): boolean => /^image\/hei[cf]/i.test(f.type) || /\.hei[cf]$/i.test(f.name);

// --- La cola de lo que se prepara o falló ----------------------------------------------------------------------------------------------------

/** Algo elegido que todavía no está en la caja: se prepara (se achica o se sube) o falló. */
export type Subida = {
  id: number;
  nombre: string;
  esImagen: boolean;
  /** Para la miniatura al instante (URL local); `null`: no es imagen. */
  vista: string | null;
  /** `pausa`: un video que se dejó de achicar al cancelar el mensaje; sigue con «Seguir» o al enviar. */
  estado: "preparando" | "listo" | "falla" | "pausa";
  motivo: string;
  /** Si tiene sentido volver a probar (un archivo demasiado grande, no). */
  reintentable: boolean;
  /** No se pudo guardar la copia: si la página se va ahora, se pierde. */
  sinCopia?: boolean;
  /** Lo que ya llegó al otro lado, en bytes. Sólo lo que se sube como archivo. */
  hecho?: number;
  total: number;
  /** Un video que no entra: cuánto va achicado (0 a 1); `null`, esperando su turno. */
  achicando?: number | null;
  /** Ya se achicó: `hecho` y `total` son de lo achicado. */
  achicado?: boolean;
  /** Un video de más de ARCHIVO_MAX: no se sube tal cual. */
  grande?: boolean;
};

/** Cuánto va, de 0 a 1, sin volver atrás: en un video que se achica, la primera mitad es achicar y la segunda subir. */
export function avanceDe(s: Subida): number | undefined {
  if (typeof s.achicando === "number") return s.achicando / 2;
  if (s.hecho === undefined || !s.total) return undefined;
  const parte = Math.min(1, s.hecho / s.total);
  return s.achicado ? 0.5 + parte / 2 : parte;
}

/** Dónde queda la copia de lo que se sube, para que una recarga no lo pierda (datos/sin-mandar.ts). `null`: no se pudo. */
export type Copias = {
  poner: (clave: string, f: File, maquina?: string) => Promise<string | null>;
  soltar: (id: string) => void;
  /** La copia pasa a ser de otra caja (el mensaje se mandó con la subida a medias: salida.ts). */
  mudar?: (id: string, clave: string) => void;
  /** Un video que no entra en las copias: se anota su nombre, para pedirlo de nuevo tras una recarga. */
  avisar?: (clave: string, f: File, maquina?: string) => Promise<string | null>;
  /** El video achicado reemplaza a la copia `id` del original (o se guarda de cero). `null`: no entró. */
  achicada?: (id: string | null, clave: string, original: File, chico: File, maquina?: string) => Promise<string | null>;
};

export type AlSubir = {
  /** Guardar copia: sólo las cajas de un chat (el editor de un mensaje no vuelve tras recargar). */
  copia?: { maquina?: string };
  /** Cada archivo ya tiene su copia, o ya salió de la cola: el original se puede soltar. */
  alAsegurar?: () => void;
};

export type Fallo = { motivo: string; reintentable: boolean };

/** ¿Falló por la red (se puede volver a probar solo) y no porque lo rechazaron? */
export const deRed = (motivo: string): boolean => /failed to fetch|fetch failed|networkerror|network error|load failed|subida-sin-avance|^HTTP 50[234]$|ECONNRESET|ECONNREFUSED|ETIMEDOUT|ENETUNREACH|EHOSTUNREACH/i.test(motivo);

export type Tarea<T> = {
  preparar: (f: File, control: Control) => Promise<T>;
  /** Lo que ya está en la caja: el mismo archivo no entra dos veces. */
  adjuntas?: () => readonly File[];
  /** Se soltó algo que ya estaba. */
  repetido?: (nombre: string) => void;
  /** Lo que salió bien de una tanda, en el orden elegido; `ids`, el de cada uno. */
  entregar: (listos: T[], ids: number[]) => void;
  explicar: (e: unknown) => Fallo;
};

export type Vistas = { crear: (f: File) => string; soltar: (url: string) => void };

const VISTAS: Vistas = { crear: (f) => URL.createObjectURL(f), soltar: (u) => URL.revokeObjectURL(u) };

/** El mismo archivo: nombre, tamaño y contenido. */
async function mismo(a: File, b: File): Promise<boolean> {
  if (a === b) return true;
  if (a.name !== b.name || a.size !== b.size) return false;
  // Un video grande no se carga entero en memoria para compararlo.
  if (a.size > ARCHIVO_MAX) return a.lastModified === b.lastModified;
  try {
    const [x, y] = await Promise.all([a.arrayBuffer(), b.arrayBuffer()]).then((l) => l.map((d) => new Uint8Array(d)));
    return x.every((v, i) => v === y[i]);
  } catch {
    return false;
  }
}

/** Lo que falta subir, en bytes, de todo lo que sigue en camino. */
export const falta = (l: readonly Subida[]): number => l.reduce((n, x) => n + (x.estado === "preparando" && x.hecho !== undefined ? x.total - x.hecho : 0), 0);

/** «4» de «12» MB, o en KB si es chico. `idioma`: para la coma o el punto. */
export function medida(hecho: number, total: number, idioma: string): { hecho: string; total: string; unidad: string } {
  const [en, unidad] = total < 1024 * 1024 ? [1024, "KB"] : [1024 * 1024, "MB"];
  const n = (v: number) => (v / en).toLocaleString(idioma, { maximumFractionDigits: total < 10 * en ? 1 : 0 });
  return { hecho: n(hecho), total: n(total), unidad };
}

export function colaDeSubidas(vistas: Vistas = VISTAS, copias?: Copias) {
  /** `nota`: lo anotado de un video que no entró en las copias. */
  type Item = Subida & { archivo: File; copia?: Promise<string | null>; nota?: Promise<string | null>; maquina?: string };
  /** Quién espera que cada uno quede a salvo (`alAsegurar`). */
  const asegurados = new Map<number, () => void>();
  /** Lo que se está preparando: sacarlo lo da por terminado, aunque no conteste nunca. */
  const cortes = new Map<number, () => void>();
  const cajas = new Map<string, readonly Item[]>();
  const tareas = new Map<number, Tarea<unknown>>();
  /** A qué caja pasó cada una que se mudó a mitad de camino (`mover`). */
  const mudadas = new Map<number, string>();
  const oyentes = new Set<() => void>();
  const VACIO: readonly Item[] = [];
  let n = 0;

  const leer = (clave: string): readonly Subida[] => cajas.get(clave) ?? VACIO;
  const poner = (clave: string, l: readonly Item[]) => {
    if (l.length) cajas.set(clave, l);
    else cajas.delete(clave);
    oyentes.forEach((f) => f());
  };
  const fallas = new Map<string, { n: number; motivo: string }>();
  const SIN_FALLAS = { n: 0, motivo: "" };
  const esta = (clave: string, id: number) => (cajas.get(clave) ?? VACIO).some((x) => x.id === id);
  const cambiar = (clave: string, id: number, cambio: Partial<Item>) => {
    if (esta(clave, id)) poner(clave, (cajas.get(clave) ?? VACIO).map((x) => (x.id === id ? { ...x, ...cambio } : x)));
  };
  const sacar = (clave: string, ids: readonly number[]) => {
    const l = cajas.get(clave) ?? VACIO;
    for (const x of l)
      if (ids.includes(x.id)) {
        if (x.vista) vistas.soltar(x.vista);
        tareas.delete(x.id);
        mudadas.delete(x.id);
        cortes.get(x.id)?.();
        soltarCopia(x);
      }
    poner(clave, l.filter((x) => !ids.includes(x.id)));
  };

  const asegurar = (id: number) => {
    asegurados.get(id)?.();
    asegurados.delete(id);
  };
  /** Ya no hace falta la copia: subió, se sacó o no tiene arreglo. */
  function soltarCopia(x: Item) {
    asegurar(x.id);
    void x.copia?.then((id) => id && copias?.soltar(id));
    void x.nota?.then((id) => id && copias?.soltar(id));
  }
  const actual = (clave: string, id: number) => (cajas.get(clave) ?? VACIO).find((x) => x.id === id);
  /** La copia no entró: se dice, y de un video grande queda el nombre (lo compartido no: su original sigue guardado). */
  const vigilarCopia = (clave: () => string, x: Item) =>
    void x.copia?.then((copia) => {
      const hay = copia === null ? actual(clave(), x.id) : undefined;
      if (!hay) return;
      const nota = hay.grande && hay.estado !== "falla" && !asegurados.has(x.id) ? copias?.avisar?.(clave(), hay.archivo, hay.maquina) : undefined;
      cambiar(clave(), x.id, { sinCopia: true, ...(nota ? { nota } : {}) });
    });
  /** Lo achicado pesa poco: es lo que conviene tener guardado si la página se va mientras sube. */
  function guardarAchicado(clave: string, id: number, chico: File) {
    const x = actual(clave, id);
    if (!x?.copia || !copias?.achicada) return;
    const antes = x.copia;
    const copia = (async () => {
      const vieja = (await antes) ?? (await x.nota) ?? null;
      const nueva = await copias.achicada!(vieja, clave, x.archivo, chico, x.maquina);
      // Se sacó mientras se guardaba: no queda nada suelto.
      if (nueva && ![...cajas.values()].some((l) => l.some((y) => y.id === id))) copias.soltar(nueva);
      if (!nueva) return antes;
      cambiar(mudadas.get(id) ?? clave, id, { sinCopia: false, nota: undefined });
      asegurar(id);
      return nueva;
    })();
    cambiar(clave, id, { copia });
  }
  const item = (archivo: File, extra: Partial<Item> = {}): Item => {
    const esImagen = archivo.type.startsWith("image/") || esHeic(archivo);
    const grande = archivo.size > ARCHIVO_MAX && esVideo(archivo);
    return { id: ++n, archivo, total: archivo.size, nombre: archivo.name || "archivo", esImagen, vista: esImagen && !esHeic(archivo) ? vistas.crear(archivo) : null, estado: "preparando", motivo: "", reintentable: false, ...(grande ? { grande } : {}), ...extra };
  };

  /** Prepara una tanda; cuando terminaron todas, entrega las que salieron (sin las que se sacaron en el camino). */
  async function correr<T>(clave: string, items: readonly Item[], tarea: Tarea<T>, nuevos = false) {
    // Contra qué se compara cada uno, visto antes de esperar nada: lo de la caja, lo que viene en camino y los de su tanda.
    const enCaja = nuevos ? (tarea.adjuntas?.() ?? []) : [];
    const antes = nuevos ? (cajas.get(clave) ?? VACIO) : [];
    // La caja de cada uno puede cambiar mientras se prepara.
    const de = (x: Item) => mudadas.get(x.id) ?? clave;
    const salidas = await Promise.all(
      items.map(async (x) => {
        const aborto = new AbortController();
        let corte!: () => void;
        const sacada = new Promise<null>((ok) => {
          corte = () => {
            // Primero se da por terminado y después se corta: así el corte no se toma como una falla.
            ok(null);
            aborto.abort();
          };
          cortes.set(x.id, corte);
        });
        try {
          const previos = antes.filter((y) => y.id < x.id);
          const gemelos = [...enCaja, ...previos.filter((y) => y.estado !== "falla").map((y) => y.archivo)];
          if ((await Promise.all(gemelos.map((g) => mismo(g, x.archivo)))).includes(true)) {
            tarea.repetido?.(x.nombre);
            sacar(de(x), [x.id]);
            return null;
          }
          // Uno igual que había fallado: lo reemplaza éste.
          for (const y of previos) if (y.estado === "falla" && (await mismo(y.archivo, x.archivo))) sacar(clave, [y.id]);
          if (!esta(de(x), x.id)) return null;
          const vivo = () => !aborto.signal.aborted;
          const control: Control = {
            senal: aborto.signal,
            avance: (hecho, total) => void (vivo() && cambiar(de(x), x.id, { hecho, total })),
            cortado: () => !vivo() || !esta(de(x), x.id),
            achicando: (parte) => void (vivo() && cambiar(de(x), x.id, { achicando: parte })),
            achicado: (chico) => {
              if (!vivo()) return;
              cambiar(de(x), x.id, { achicando: undefined, achicado: true, hecho: 0, total: chico.size });
              guardarAchicado(de(x), x.id, chico);
            },
          };
          const salio = await Promise.race([tarea.preparar(x.archivo, control).then((ok) => ({ x, ok })), sacada]);
          if (salio) cambiar(de(x), x.id, { estado: "listo" });
          return salio;
        } catch (e) {
          // Sacado mientras subía: no es una falla.
          if (!esta(de(x), x.id)) return null;
          const fallo = tarea.explicar(e);
          fallas.set(de(x), { n: (fallas.get(de(x))?.n ?? 0) + 1, motivo: fallo.motivo });
          cambiar(de(x), x.id, { estado: "falla", hecho: undefined, achicando: undefined, ...fallo });
          if (!fallo.reintentable) soltarCopia(actual(de(x), x.id) ?? x);
          return null;
        } finally {
          // Uno pausado puede haber arrancado de nuevo: su corte es otro.
          if (cortes.get(x.id) === corte) cortes.delete(x.id);
        }
      }),
    );
    const vivas = salidas.flatMap((s) => (s && esta(de(s.x), s.x.id) ? [s] : []));
    if (!vivas.length) return;
    // Los de una misma caja van juntos, a quien la atiende hoy.
    const porCaja = new Map<string, typeof vivas>();
    for (const s of vivas) porCaja.set(de(s.x), [...(porCaja.get(de(s.x)) ?? []), s]);
    for (const [donde, l] of porCaja) {
      const quien = (tareas.get(l[0]!.x.id) as Tarea<T> | undefined) ?? tarea;
      const ids = l.map((s) => s.x.id);
      // Primero a destino y después se van de acá: así la miniatura no desaparece ni un cuadro.
      quien.entregar(l.map((s) => s.ok), ids);
      sacar(donde, ids);
    }
  }

  return {
    leer,
    fallas: (clave: string) => fallas.get(clave) ?? SIN_FALLAS,
    escuchar(fn: () => void) {
      oyentes.add(fn);
      return () => void oyentes.delete(fn);
    },
    subir<T>(clave: string, archivos: readonly File[], tarea: Tarea<T>, { copia, alAsegurar }: AlSubir = {}): Promise<void> {
      if (!archivos.length) return Promise.resolve();
      const items = archivos.map((archivo) => {
        const x = item(archivo);
        tareas.set(x.id, tarea as Tarea<unknown>);
        if (copia) {
          x.maquina = copia.maquina;
          x.copia = copias?.poner(clave, archivo, copia.maquina);
        }
        return x;
      });
      if (alAsegurar)
        void Promise.all(
          items.map(
            (x) =>
              new Promise<void>((ok) => {
                asegurados.set(x.id, ok);
                void x.copia?.then((id) => id && asegurar(x.id));
              }),
          ),
        ).then(alAsegurar);
      poner(clave, [...(cajas.get(clave) ?? VACIO), ...items]);
      for (const x of items) vigilarCopia(() => mudadas.get(x.id) ?? clave, x);
      return correr(clave, items, tarea, true);
    },
    /** Lo que una recarga dejó a medio subir: aparece fallado, con su «Reintentar». `copia`: el id de la suya. */
    restaurar<T>(clave: string, archivo: File, copia: string, motivo: string, tarea: Tarea<T>, reintentable = true): number {
      const x = item(archivo, { estado: "falla", motivo, reintentable, copia: Promise.resolve(copia) });
      tareas.set(x.id, tarea as Tarea<unknown>);
      poner(clave, [...(cajas.get(clave) ?? VACIO), x]);
      return x.id;
    },
    reintentar(clave: string, id: number): Promise<void> {
      const x = (cajas.get(clave) ?? VACIO).find((y) => y.id === id);
      const tarea = tareas.get(id);
      if (!x || !tarea || (x.estado !== "falla" && x.estado !== "pausa")) return Promise.resolve();
      cambiar(clave, id, { estado: "preparando", motivo: "", hecho: undefined, total: x.archivo.size, achicando: undefined, achicado: undefined });
      return correr(clave, [x], tarea);
    },
    /** Deja de achicar un video sin sacarlo: queda «En pausa» hasta `reintentar`. A lo demás no lo toca. */
    pausar(clave: string, id: number): void {
      const x = actual(clave, id);
      if (!x || x.estado !== "preparando" || x.achicando === undefined) return;
      cambiar(clave, id, { estado: "pausa", achicando: undefined });
      cortes.get(id)?.();
    },
    /**
     * Lo que sigue en camino pasa de una caja a otra sin frenarse: lo que termine se le entrega a `tarea`. Con `copiar`, se le guarda una
     * copia a lo que no la tenía; con `conFallas`, también va lo que falló. Devuelve lo que se mudó.
     */
    mover<T>(de: string, a: string, tarea: Tarea<T>, { copiar, conFallas }: { copiar?: { maquina?: string }; conFallas?: boolean } = {}): { id: number; archivo: File; nombre: string; esImagen: boolean }[] {
      const l = cajas.get(de) ?? VACIO;
      const va = (x: Item) => conFallas || x.estado !== "falla";
      const van = l.filter(va).map((x) => ({ ...x }));
      if (!van.length) return [];
      for (const x of van) {
        mudadas.set(x.id, a);
        tareas.set(x.id, tarea as Tarea<unknown>);
        for (const c of [x.copia, x.nota]) void c?.then((id) => id && copias?.mudar?.(id, a));
      }
      const sinPedir = copiar ? van.filter((x) => !x.copia) : [];
      for (const x of sinPedir) {
        x.maquina = copiar!.maquina;
        x.copia = copias?.poner(a, x.archivo, copiar!.maquina);
      }
      poner(a, [...(cajas.get(a) ?? VACIO), ...van]);
      poner(de, l.filter((x) => !va(x)));
      for (const x of sinPedir) vigilarCopia(() => mudadas.get(x.id) ?? a, x);
      return van.map((x) => ({ id: x.id, archivo: x.archivo, nombre: x.nombre, esImagen: x.esImagen }));
    },
    quitar: (clave: string, id: number) => sacar(clave, [id]),
    vaciar: (clave: string) => sacar(clave, (cajas.get(clave) ?? VACIO).map((x) => x.id)),
  };
}

/** ¿Queda algo en camino? Lo que falló no cuenta. */
export const preparando = (l: readonly Subida[]): boolean => l.some((x) => x.estado !== "falla");
