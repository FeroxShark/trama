// La bandeja de salida de cada chat: se toca Enviar con fotos, videos o archivos a medio subir y el mensaje pasa de la caja acá. Sale solo
// cuando todo lo suyo terminó, en el orden en que se mandó, se mire el chat que se mire. Puro (sin React ni DOM): lo que sube lo lleva la
// cola de adjuntos (adjuntar-logica.ts) en la caja `salida:<id>`, y mandar, guardar y la conexión se inyectan (salida-app.ts).
// Lo prueba tests/salida.test.ts.
import type { Imagen } from "../../electron/imagenes";
import { deRed, type Subida } from "./adjuntar-logica.ts";
import type { Archivo } from "./adjuntos.ts";

export type Clase = "foto" | "video" | "archivo";
export const claseDe = (nombre: string, esImagen: boolean): Clase => (esImagen ? "foto" : /\.(mp4|m4v|mov|webm|mkv|avi|3gp)$/i.test(nombre) ? "video" : "archivo");

/** Un adjunto de un mensaje que todavía no salió. `listo`: ya está preparado o subido. `sub`: su id en la cola de adjuntos. */
export type Pieza = { nombre: string; clase: Clase; vista: string | null; listo?: Imagen | Archivo; sub?: number; perdida?: boolean };

/** `cargando`: le falta algo suyo. `espera`: está listo, detrás de otro. `conexion`: se corta la red; sigue solo. */
export type Estado = "cargando" | "espera" | "mandando" | "conexion" | "falla";

/** Lo que salió hacia el motor y no se confirmó: para saber, tras una recarga, si llegó. */
export type Intento = { t: string; desde: number | null };

export type PorSalir<D = unknown> = {
  /** Propio y para siempre: es la clave del envío, así que repetirlo no lo duplica. */
  id: string;
  clave: string;
  texto: string;
  ts: number;
  datos: D;
  piezas: readonly Pieza[];
  estado: Estado;
  motivo: string;
  /** Volvió tras cerrarse la página: se dice en el globo. */
  retomado: boolean;
  /** No se pudo guardar: si la página se va, se pierde. */
  sinCopia?: boolean;
  intento?: Intento;
  /** El envío falló (con todo ya listo). */
  falla?: { motivo: string; red: boolean };
};

export type Registro<D = unknown> = { id: string; ts: number; clave: string; texto: string; datos: D; piezas: { nombre: string; clase: Clase; listo?: Imagen | Archivo }[]; intento?: Intento };

export const claveSubidas = (id: string) => `salida:${id}`;
export const esClaveDeSalida = (clave: string) => clave.startsWith("salida:");

export type Deps<D> = {
  subidas: {
    leer: (clave: string) => readonly Subida[];
    escuchar: (fn: () => void) => () => void;
    reintentar: (clave: string, id: number) => unknown;
    quitar: (clave: string, id: number) => void;
    vaciar: (clave: string) => void;
  };
  /** Manda un mensaje con todo listo. `anotar`, justo antes de que viaje. */
  entregar: (m: PorSalir<D>, anotar: (i: Intento) => Promise<void>) => Promise<void>;
  /** ¿Lo de un intento anterior está en el chat o en la cola? */
  yaLlego: (m: PorSalir<D>) => Promise<boolean>;
  /** Devuelve a la caja un mensaje cancelado. */
  devolver: (m: PorSalir<D>) => void;
  guardar: (r: Registro<D>) => Promise<void>;
  olvidar: (id: string) => void;
  enLinea: () => boolean;
  error: (e: unknown) => string;
  poner: (ms: number, f: () => void) => unknown;
  soltar: (reloj: unknown) => void;
  soltarVista?: (url: string) => void;
};

/** Cuánto se espera antes de volver a probar solo, sin conexión. */
export const ESPERAS_MS = [3000, 6000, 12_000, 30_000];

export function crearSalida<D>(d: Deps<D>) {
  const cajas = new Map<string, readonly PorSalir<D>[]>();
  const oyentes = new Set<() => void>();
  const VACIO: readonly PorSalir<D>[] = [];
  let reloj: unknown = null;
  let vueltas = 0;

  const leer = (clave: string): readonly PorSalir<D>[] => cajas.get(clave) ?? VACIO;
  const todos = () => [...cajas.values()].flat();
  const buscar = (id: string) => todos().find((m) => m.id === id);
  const avisar = () => oyentes.forEach((f) => f());
  const poner = (clave: string, l: readonly PorSalir<D>[]) => {
    if (l.length) cajas.set(clave, l);
    else cajas.delete(clave);
    avisar();
  };
  const cambiar = (id: string, c: Partial<PorSalir<D>>) => {
    const m = buscar(id);
    if (!m || (Object.keys(c) as (keyof PorSalir<D>)[]).every((k) => m[k] === c[k])) return;
    poner(m.clave, leer(m.clave).map((x) => (x.id === id ? { ...x, ...c } : x)));
  };

  const registro = (m: PorSalir<D>): Registro<D> => ({
    id: m.id,
    ts: m.ts,
    clave: m.clave,
    texto: m.texto,
    datos: m.datos,
    piezas: m.piezas.map(({ nombre, clase, listo }) => ({ nombre, clase, ...(listo ? { listo } : {}) })),
    ...(m.intento ? { intento: m.intento } : {}),
  });
  /** Las que ya se sacaron no se vuelven a escribir. */
  const guardar = (id: string): Promise<void> => {
    const m = buscar(id);
    if (!m) return Promise.resolve();
    return d.guardar(registro(m)).then(
      () => {
        if (!buscar(id)) d.olvidar(id);
      },
      () => cambiar(id, { sinCopia: true }),
    );
  };

  /** `antes`: con el mensaje ya fuera de la lista y todo lo suyo en la cola de adjuntos. */
  const sacar = (id: string, antes?: (m: PorSalir<D>) => void) => {
    const m = buscar(id);
    if (!m) return;
    // Primero fuera de la lista: lo que se mueva de sus adjuntos no lo hace salir.
    poner(m.clave, leer(m.clave).filter((x) => x.id !== id));
    antes?.(m);
    for (const p of m.piezas) if (p.vista?.startsWith("blob:")) d.soltarVista?.(p.vista);
    d.subidas.vaciar(claveSubidas(id));
    d.olvidar(id);
  };

  async function mandar(id: string) {
    cambiar(id, { estado: "mandando", motivo: "" });
    const m = buscar(id)!;
    try {
      if (!(m.intento && (await d.yaLlego(m))))
        await d.entregar(m, (intento) => {
          cambiar(id, { intento });
          return guardar(id);
        });
      vueltas = 0;
      sacar(id);
    } catch (e) {
      const motivo = d.error(e);
      const red = deRed(motivo) || !d.enLinea();
      cambiar(id, { estado: red ? "conexion" : "falla", motivo, falla: { motivo, red } });
    }
    avanzar();
  }

  /** En qué está cada uno. Sale el primero de cada chat que tenga todo listo. */
  function avanzar() {
    for (const clave of [...cajas.keys()]) {
      for (const [i, { id }] of leer(clave).entries()) {
        const m = buscar(id);
        if (!m || m.estado === "mandando") continue;
        const subs = d.subidas.leer(claveSubidas(id));
        // Lo que ya no está en la cola ni quedó listo se sacó (o era el mismo archivo dos veces).
        const piezas = m.piezas.filter((p) => p.listo || p.perdida || subs.some((s) => s.id === p.sub));
        if (piezas.length !== m.piezas.length) {
          if (!piezas.length && !m.texto.trim()) {
            sacar(id);
            return avanzar();
          }
          cambiar(id, { piezas });
          void guardar(id);
        }
        const faltan = piezas.filter((p) => !p.listo);
        const malas = subs.filter((s) => s.estado === "falla");
        if (subs.some((s) => s.estado !== "falla")) cambiar(id, { estado: "cargando", motivo: "" });
        else if (faltan.length) {
          const red = !faltan.some((p) => p.perdida) && malas.length > 0 && malas.every((s) => deRed(s.motivo));
          cambiar(id, { estado: red ? "conexion" : "falla", motivo: malas[0]?.motivo ?? "" });
        } else if (m.falla) cambiar(id, { estado: m.falla.red ? "conexion" : "falla", motivo: m.falla.motivo });
        else if (i > 0) cambiar(id, { estado: "espera", motivo: "" });
        else if (!d.enLinea()) cambiar(id, { estado: "conexion", motivo: "" });
        else void mandar(id);
      }
    }
    programar();
  }

  /** Con algo esperando conexión se prueba solo, cada vez más espaciado. */
  function programar() {
    const hay = todos().some((m) => m.estado === "conexion");
    if (!hay) {
      if (reloj !== null) d.soltar(reloj);
      reloj = null;
      return;
    }
    if (reloj !== null) return;
    reloj = d.poner(ESPERAS_MS[Math.min(vueltas, ESPERAS_MS.length - 1)]!, () => {
      reloj = null;
      vueltas++;
      despertar();
    });
  }

  function reintentar(id: string) {
    const m = buscar(id);
    if (!m || m.estado === "mandando") return;
    cambiar(id, { falla: undefined, motivo: "" });
    for (const s of d.subidas.leer(claveSubidas(id))) if (s.estado === "falla" && s.reintentable) void d.subidas.reintentar(claveSubidas(id), s.id);
    avanzar();
  }

  /** Volvió la conexión. */
  function despertar() {
    for (const m of todos()) if (m.estado === "conexion") reintentar(m.id);
    avanzar();
  }

  d.subidas.escuchar(() => avanzar());

  return {
    leer,
    claves: () => [...cajas.keys()],
    hay: (clave: string) => cajas.has(clave),
    buscar,
    escuchar(fn: () => void) {
      oyentes.add(fn);
      return () => void oyentes.delete(fn);
    },
    avanzar,
    reintentar,
    despertar,
    /** Pone un mensaje al final de su chat. Lo que sube tiene que estar ya en `claveSubidas(id)`. */
    agregar(x: { id: string; clave: string; texto: string; datos: D; piezas: readonly Pieza[]; ts?: number; retomado?: boolean; intento?: Intento }): Promise<void> {
      const m: PorSalir<D> = { ts: Date.now(), retomado: false, ...x, estado: "espera", motivo: "" };
      poner(x.clave, [...leer(x.clave), m].sort((a, b) => a.ts - b.ts));
      const guardado = guardar(x.id);
      avanzar();
      return guardado;
    },
    /** Terminó de prepararse o subir algo de un mensaje: `ids` son los de la cola de adjuntos. */
    subio(id: string, listos: readonly (Imagen | Archivo)[], ids: readonly number[]) {
      const m = buscar(id);
      if (!m) return;
      cambiar(id, { piezas: m.piezas.map((p) => (p.sub !== undefined && ids.includes(p.sub) ? { ...p, listo: listos[ids.indexOf(p.sub)] } : p)) });
      void guardar(id);
    },
    /** «Mandar sin los adjuntos que faltan». */
    sinEso(id: string) {
      const m = buscar(id);
      if (!m || m.estado === "mandando") return;
      const subs = d.subidas.leer(claveSubidas(id));
      // Lo que ya terminó y todavía no se entregó (espera a los de su tanda) se queda.
      const terminadas = new Set(subs.filter((s) => s.estado === "listo").map((s) => s.id));
      const piezas = m.piezas.filter((p) => p.listo || (p.sub !== undefined && terminadas.has(p.sub)));
      if (!piezas.length && !m.texto.trim()) return sacar(id);
      cambiar(id, { piezas, falla: undefined });
      void guardar(id);
      for (const s of subs) if (s.estado !== "listo") d.subidas.quitar(claveSubidas(id), s.id);
      avanzar();
    },
    /** Vuelve a la caja. Lo que ya está viajando no se puede parar. */
    cancelar(id: string): boolean {
      const m = buscar(id);
      if (!m || m.estado === "mandando") return false;
      sacar(id, d.devolver);
      avanzar();
      return true;
    },
    /** El chat nuevo ya existe: lo que se escribió después lo sigue. `menos`: el que lo creó. */
    mudar(de: string, a: string, datos: (x: D) => D, menos: string) {
      const van = leer(de).filter((m) => m.id !== menos);
      if (!van.length) return;
      poner(de, leer(de).filter((m) => m.id === menos));
      poner(a, [...leer(a), ...van.map((m) => ({ ...m, clave: a, datos: datos(m.datos) }))]);
      for (const m of van) void guardar(m.id);
    },
    /** Se cerró el chat: lo suyo se va. */
    soltar(clave: string) {
      for (const m of leer(clave)) sacar(m.id);
    },
  };
}

/** ¿Ya está ese texto en el chat, dicho después de mandarlo? Para no dibujarlo dos veces mientras se confirma. */
export const yaEnElChat = (m: Pick<PorSalir, "intento">, dichos: readonly { texto: string; ts: number }[]): boolean =>
  !!m.intento && m.intento.desde !== null && dichos.some((x) => x.ts > m.intento!.desde! && `\n${x.texto}\n`.includes(`\n${m.intento!.t}\n`));

/**
 * ¿`m`, que se estaba mandando a la vista, ya salió pero todavía no aparece en la conversación? `lista`: los que siguen por salir;
 * `vistos`: los de ésos que se dibujan. Uno que falló o volvió a esperar no es de éstos, ni uno cuyo texto ya estaba (no se sabría cuál es).
 */
export const enPuente = <D>(m: PorSalir<D>, clave: string, lista: readonly PorSalir<D>[], vistos: readonly PorSalir<D>[], conversacion: readonly { texto: string; ts: number }[]): boolean =>
  m.clave === clave &&
  !!m.intento &&
  m.intento.desde !== null &&
  !vistos.some((x) => x.id === m.id) &&
  !lista.some((x) => x.id === m.id && x.estado !== "mandando") &&
  !yaEnElChat(m, conversacion);
