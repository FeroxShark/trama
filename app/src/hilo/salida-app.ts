// La bandeja de salida (salida.ts) puesta en la app: qué adjuntos se lleva un mensaje al tocar Enviar, por dónde sale, dónde se guarda para
// sobrevivir a una recarga y cómo vuelve a la caja. Vive fuera de la vista: el chat montado sólo se presenta (`atender`).
import { useSyncExternalStore } from "react";
import { copiasDeSubidas, salidasGuardadas, type CopiaSubida } from "../datos/sin-mandar";
import { fuente, type EnvioLider } from "../datos/fuente";
import { mandandoNuevo } from "../datos/pago";
import { MODO } from "../modo";
import { t as tr } from "../i18n";
import { main, mensaje, esVentana } from "../puente";
import type { Modo } from "./modos";
import { agregarAdjuntos, archivosDe, esArchivo, imagenesDe, leerAdjuntos, origenesDe, prepararAdjunto, textoConArchivos, urlDe, type Adjunto, type Archivo } from "./adjuntos";
import { alSoltarBorrador, leerBorrador, llenarBorrador } from "./borradores";
import { cola, enCurso, enviado } from "./vivo";
import { desdeCuando, unir, type Dicho } from "./envios-borrador";
import { marcarSinSalir } from "./salida-marca";
import { claseDe, claveSubidas, crearSalida, esClaveDeSalida, type Pieza, type PorSalir, type Registro } from "./salida";
import { explicarAdjunto, subidas, tareaDeCaja } from "./subidas";
import type { Tarea } from "./adjuntar-logica";
import type { Imagen } from "../../electron/imagenes";

/** Con qué sale: lo que había en la caja al tocar Enviar. Se guarda, así que todo es dato. */
export type Datos = {
  /** `null`: el primer mensaje de un chat nuevo. */
  sid: string | null;
  modelo: string;
  effort: string;
  /** Lo que acompaña al envío (preguntas abiertas; en un chat nuevo, carpeta, máquina, cuenta, modo…). */
  extra: Partial<EnvioLider>;
  empezar?: "resumen";
  /** El líder es de la app (si no, hay que traerlo de la terminal: lo hace la cola). */
  app: boolean;
  nombre?: string;
  modo?: Modo;
  /** Adonde se suben sus archivos. */
  maquina?: string;
  /** Editar o «Volver acá»: desde dónde se sigue. `hasta`: el último mensaje que se sigue viendo mientras tanto. */
  volver?: { uuid: string; n: number; previa?: boolean; hasta: string | null };
};

/** El chat que está a la vista, para mandar como manda él. */
export type VistaDeChat = {
  ocupado: boolean;
  /** Mensajes del transcript; `null`: todavía no se leyó. */
  total: number | null;
  enCola: number;
  dichos: () => readonly Dicho[];
  alCreado: (sid: string, e: EnvioLider) => void;
  alAbrirLider?: (sid: string) => void;
  /** El mensaje entró en la conversación. */
  alSalir: (sid: string, texto: string) => void;
  rebobinar: (v: NonNullable<Datos["volver"]>, e: EnvioLider) => Promise<void>;
};

const vistas = new Map<string, () => VistaDeChat>();
export function atender(clave: string, vista: () => VistaDeChat) {
  vistas.set(clave, vista);
  return () => void (vistas.get(clave) === vista && vistas.delete(clave));
}

const enLinea = () => (typeof navigator === "undefined" ? true : navigator.onLine !== false) && !caida;
let caida = false;

/** Lo de un mensaje listo, como lo manda la caja: las imágenes aparte y cada archivo como una línea con su ruta. */
export function armar(m: Pick<PorSalir, "texto" | "piezas">): { t: string; imagenes?: Imagen[] } {
  const listas = m.piezas.flatMap((p) => (p.listo ? [p.listo] : []));
  const archivos = listas.filter(esArchivo);
  const imagenes = listas.filter((x): x is Imagen => !esArchivo(x)).map(({ tipo, datos }) => ({ tipo, datos }));
  return { t: textoConArchivos(m.texto.trim(), archivos, (ruta) => tr("adjunto.linea", { ruta })), ...(imagenes.length ? { imagenes } : {}) };
}

async function entregar(m: PorSalir<Datos>, anotar: (i: { t: string; desde: number | null }) => Promise<void>) {
  const d = m.datos;
  const { t, imagenes } = armar(m);
  const e = { ...d.extra, texto: t, modelo: d.modelo, effort: d.effort, ...(imagenes ? { imagenes } : {}), clave: m.id } satisfies EnvioLider;
  const v = () => vistas.get(m.clave)?.();
  await anotar({ t, desde: v() ? desdeCuando(t, v()!.dichos()) : null });
  if (!d.sid) {
    const nuevo = await mandandoNuevo(() => fuente.liderNuevo(e));
    enviado(nuevo, t, 0, imagenes);
    salida.mudar(m.clave, `lider:${nuevo}`, (x) => ({ ...x, sid: nuevo, app: true, extra: {} }), m.id);
    v()?.alCreado(nuevo, e);
    return;
  }
  const sid = d.sid;
  if (d.volver) {
    const vista = v();
    if (vista) return vista.rebobinar(d.volver, e);
    await fuente.liderRebobinar(sid, d.volver.uuid, e, d.volver.previa);
    return;
  }
  const vista = v();
  // Sin el chat a la vista no se sabe si está respondiendo: decide la cola del motor, que además trae al de la terminal.
  if (d.empezar || (vista && !vista.ocupado && !vista.enCola && d.app)) {
    const { fines } = enCurso(sid);
    const nuevo = await fuente.liderMandar(sid, d.empezar ? { ...e, empezar: d.empezar } : e);
    const ahora = v();
    if (nuevo) {
      enviado(nuevo, t, 0, imagenes);
      // La conversación sigue en otro líder: queda en la misma carpeta de la barra que ésta.
      ahora?.alCreado(nuevo, { ...e, de: sid });
      ahora?.alAbrirLider?.(nuevo);
    } else if (!d.empezar && vista?.total !== null && enCurso(sid).fines === fines) {
      // Recién ahora entra en la conversación: hasta acá el motor no lo tenía.
      enviado(sid, t, ahora?.total ?? vista?.total ?? 0, imagenes);
      ahora?.alSalir(sid, t);
    }
    return;
  }
  const { extra } = d;
  await fuente.liderEncolar(sid, { texto: t, modelo: d.modelo, effort: d.effort, ...(extra.preguntas ? { preguntas: extra.preguntas } : {}), ...(imagenes ? { imagenes } : {}), ...(d.app ? {} : { modo: d.modo, nombre: d.nombre }), clave: m.id });
}

/** ¿Lo de un intento anterior (se cerró la página antes de la respuesta) está en el chat o en la cola? */
async function yaLlego(m: PorSalir<Datos>): Promise<boolean> {
  const { sid } = m.datos;
  const { t, desde } = m.intento!;
  if (!sid || desde === null) return false;
  const tiene = (x: string) => `\n${x}\n`.includes(`\n${t}\n`);
  try {
    if ([...cola.lista(sid), ...cola.estado(sid).camino].some((x) => tiene(x.texto) && (x.persona ?? 0) > desde)) return true;
    const c = await fuente.liderConversacion(sid, null, { sinImagenes: true, parcial: true });
    return c.mensajes.some((x) => x.rol === "user" && x.ts !== null && Date.parse(x.ts) > desde && tiene(x.texto));
  } catch {
    return false; // Queda la clave del envío: el motor no lo duplica.
  }
}

/** La tarea de lo que se llevó un mensaje: se prepara igual que en su caja y lo que termina va a él. */
const tareaDe = (id: string, maquina?: string): Tarea<Imagen | Archivo> => ({
  preparar: (f, control) => prepararAdjunto(f, (n, datos) => fuente.liderArchivo(n, datos, maquina, control), control),
  entregar: (listos, ids) => salida.subio(id, listos, ids),
  explicar: explicarAdjunto,
});

function devolver(m: PorSalir<Datos>) {
  const caja = m.clave;
  const fotos = new Set(imagenesDe(leerAdjuntos(caja)).map((i) => i.datos));
  const rutas = new Set(archivosDe(leerAdjuntos(caja)).map((a) => a.ruta));
  agregarAdjuntos(caja, m.piezas.flatMap((p) => (!p.listo || (esArchivo(p.listo) ? rutas.has(p.listo.ruta) : fotos.has(p.listo.datos)) ? [] : [p.listo])));
  // Un video que se estaba achicando deja de hacerlo: queda en pausa en la caja hasta «Seguir» o hasta que se envíe.
  for (const s of subidas.mover(claveSubidas(m.id), caja, tareaDeCaja(caja, m.datos.maquina), { conFallas: true })) subidas.pausar(caja, s.id);
  llenarBorrador(caja, unir(m.texto, leerBorrador(caja).texto), leerBorrador(caja).error);
}

export const salida = crearSalida<Datos>({
  subidas,
  entregar,
  yaLlego,
  devolver,
  guardar: (r) => salidasGuardadas.poner(r),
  olvidar: salidasGuardadas.borrar,
  enLinea,
  error: mensaje,
  poner: (ms, f) => setTimeout(f, ms),
  soltar: (r) => clearTimeout(r as ReturnType<typeof setTimeout>),
  soltarVista: (u) => URL.revokeObjectURL(u),
});

export const useSalida = (clave: string): readonly PorSalir<Datos>[] => useSyncExternalStore(salida.escuchar, () => salida.leer(clave));

salida.escuchar(() => marcarSinSalir(salida.claves()));

const nuevoId = () => globalThis.crypto.randomUUID();
/** La copia en el navegador de lo que se sube: en la ventana de la PC sólo hace falta para lo que ya se mandó. */
const vistaLocal = (f: File, esImagen: boolean) => (esImagen && !/\.hei[cf]$/i.test(f.name) ? URL.createObjectURL(f) : null);

/**
 * Enviar: el texto, lo que ya está listo (`listos`) y lo que sigue en camino en la caja `desde` pasan a la salida de `clave`. Quien llama
 * vacía la caja. Devuelve si quedó algo para mandar.
 */
export function mandarPorSalida(x: { clave: string; desde: string; texto: string; listos: readonly Adjunto[]; datos: Datos }): boolean {
  const id = nuevoId();
  const origenes = origenesDe(x.listos);
  const listas: Pieza[] = x.listos.map((a, i) =>
    esArchivo(a)
      ? { nombre: a.nombre, clase: claseDe(a.nombre, false), vista: null, listo: { nombre: a.nombre, ruta: a.ruta } }
      : { nombre: origenes.length === x.listos.length ? origenes[i]!.name : "", clase: "foto", vista: urlDe(a), listo: { tipo: a.tipo, datos: a.datos } },
  );
  const movidas = subidas.mover(x.desde, claveSubidas(id), tareaDe(id, x.datos.maquina), { copiar: { maquina: x.datos.maquina } });
  const piezas: Pieza[] = [...listas, ...movidas.map((s) => ({ nombre: s.nombre, clase: claseDe(s.nombre, s.esImagen), vista: vistaLocal(s.archivo, s.esImagen), sub: s.id }))];
  if (!piezas.length && !x.texto.trim()) return false;
  void salida.agregar({ id, clave: x.clave, texto: x.texto, datos: x.datos, piezas });
  // Lo que estaba en pausa arranca de nuevo con el mensaje.
  for (const s of subidas.leer(claveSubidas(id))) if (s.estado === "pausa") void subidas.reintentar(claveSubidas(id), s.id);
  return true;
}

// --- Al abrir ------------------------------------------------------------------------------------------------------------------------------

/** Cada pestaña se queda con los mensajes que retoma: dos abiertas no suben lo mismo. Sin Web Locks, el motor igual no duplica. */
function tomar(id: string): Promise<boolean> {
  const locks = typeof navigator === "undefined" ? undefined : navigator.locks;
  if (!locks) return Promise.resolve(true);
  return new Promise((ok) => void locks.request(`trama-salida:${id}`, { ifAvailable: true }, (l) => (ok(!!l), l ? new Promise<void>(() => {}) : undefined)).catch(() => ok(true)));
}

export async function retomarSalida(): Promise<void> {
  const filas = await salidasGuardadas.quedadas<Registro<Datos>>();
  const copias = (await copiasDeSubidas.quedadas()).filter((c) => esClaveDeSalida(c.clave)).sort((a, b) => a.ts - b.ts);
  for (const f of filas.sort((a, b) => a.ts - b.ts)) {
    if (salida.buscar(f.id) || !(await tomar(f.id))) continue;
    const caja = claveSubidas(f.id);
    const mias: CopiaSubida[] = copias.filter((c) => c.clave === caja);
    const piezas = f.piezas.map((p): Pieza => {
      if (p.listo) return { ...p, vista: esArchivo(p.listo) ? null : urlDe(p.listo) };
      const i = mias.findIndex((c) => c.nombre === p.nombre);
      if (i < 0) return { ...p, vista: null, perdida: true };
      const [c] = mias.splice(i, 1);
      if (c!.perdida) {
        copiasDeSubidas.soltar(c!.id);
        return { ...p, vista: null, perdida: true };
      }
      const archivo = new File([c!.datos], c!.como ?? c!.nombre, { type: c!.tipo });
      const sub = subidas.restaurar(caja, archivo, c!.id, "", tareaDe(f.id, c!.maquina));
      void subidas.reintentar(caja, sub);
      return { ...p, vista: vistaLocal(archivo, p.clase === "foto"), sub };
    });
    void salida.agregar({ ...f, piezas, retomado: true });
  }
}

alSoltarBorrador((clave) => salida.soltar(clave));

if (!MODO.datosFijos && !MODO.captura && typeof window !== "undefined") {
  void retomarSalida();
  window.addEventListener?.("online", () => salida.despertar());
  main?.conexion?.alCambiar((ok) => {
    caida = !esVentana() && ok === false;
    if (ok === true) salida.despertar();
  });
}
