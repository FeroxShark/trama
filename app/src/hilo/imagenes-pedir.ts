// Pedir una imagen que nombra el chat (canal `imagen:leer`): qué tamaño se pide, las ya leídas en memoria y cuándo está cerca
// de la pantalla. Lo usan el hilo (Imagenes.tsx), las miniaturas de cada paso (VerArchivo.tsx) y el visor.
import { useEffect, useState } from "react";
import { esEnPc, esFalloImagen, type EnPc, type FalloImagen, type Imagen } from "../../electron/imagenes";
import { esAngosto } from "../angosto";
import { fuente } from "../datos/fuente";
import { esVentana } from "../puente";
import { crearColaImagenes, type PedidoEnCola } from "./cola-imagenes";

export { TURNO } from "./cola-imagenes";

/** Lo que llega del host: `animada` si es el primer cuadro de algo que se mueve; `medida`, el ancho y el alto del archivo. */
export type ImagenVista = Imagen & { animada?: true; medida?: readonly [number, number] };

/** Lo que puede devolver pedir una imagen local: sus bytes, `enPc` (fuera de zona), un motivo simple o `null`. */
export type ImagenLocalResultado = ImagenVista | EnPc | FalloImagen | null;

export const esImagenVista = (x: unknown): x is ImagenVista => !!x && !esEnPc(x) && !esFalloImagen(x);

/** Con red de por medio (un chat de otra máquina, o el navegador): ahí se pide achicada y sólo lo que se ve. */
export const hayRed = (maquina: string | null) => !!maquina || !esVentana();

const rem = () => (typeof getComputedStyle === "function" && parseFloat(getComputedStyle(document.documentElement).fontSize)) || 16;
const enPixeles = (css: number) => Math.ceil((css * (globalThis.devicePixelRatio || 1)) / 64) * 64;

/**
 * El lado más largo de la miniatura que pide el hilo: lo que la figura mide en píxeles de esta pantalla (28rem, o el ancho
 * entero en el celular), de a 64 para que la caché sirva. Más grande sería traer píxeles que no se van a ver.
 */
export const anchoMiniatura = (): number => Math.min(1024, Math.max(384, enPixeles(esAngosto() ? window.innerWidth : 28 * rem())));

/** El de las miniaturas de un paso (`.arch-mini`): el ancho con que una captura apaisada llena su caja (16:9 del alto). */
export const anchoIcono = (lado: "chica" | "grande"): number => Math.max(64, enPixeles((lado === "chica" ? 2 : 12) * rem()));

/** Las ya leídas, para que repintar el mensaje no las vuelva a pedir: hasta 48, o 24 millones de caracteres. */
const LEIDAS_MAX = 48;
const LEIDAS_PESO = 24_000_000;
const leidas = new Map<string, ImagenVista>();
let peso = 0;

const claveImagen = (ruta: string, maquina: string | null) => (maquina ? `${maquina}\0${ruta}` : ruta);
const variante = (clave: string, ancho: number | undefined, quieta: boolean) => `${clave}\0${ancho ?? 0}\0${quieta ? 1 : 0}`;

function olvidar(k: string): void {
  peso -= leidas.get(k)?.datos.length ?? 0;
  leidas.delete(k);
}

function anotar(k: string, img: ImagenVista): void {
  olvidar(k);
  leidas.set(k, img);
  peso += img.datos.length;
  while (leidas.size > 1 && (leidas.size > LEIDAS_MAX || peso > LEIDAS_PESO)) olvidar(leidas.keys().next().value!);
}

/** Con red de por medio, las del hilo y las miniaturas esperan su turno (el visor no: ahí la persona está mirando). */
const cola = crearColaImagenes();

export type Pide = PedidoEnCola & {
  /** El lado más largo que se va a mostrar; sin él, el del hilo (y en la ventana de la PC, el original). */
  ancho?: number;
  /** De algo que se mueve, alcanza con el primer cuadro. */
  cuadro?: boolean;
};

/** La que ya se leyó, para mostrarla en el acto: la entera o, si no, su primer cuadro. */
export function imagenYaLeida(ruta: string, maquina: string | null = null, pide: Pide = {}): ImagenVista | undefined {
  const clave = claveImagen(ruta, maquina);
  const ancho = pide.ancho ?? (hayRed(maquina) ? anchoMiniatura() : undefined);
  return leidas.get(variante(clave, ancho, false)) ?? leidas.get(variante(clave, ancho, true));
}

/** La copia más grande ya leída de `ruta`, del tamaño que sea: lo que el visor muestra mientras llega la original. */
export function mayorYaLeida(ruta: string, maquina: string | null = null): ImagenVista | undefined {
  const comienzo = `${claveImagen(ruta, maquina)}\0`;
  let mayor: ImagenVista | undefined;
  for (const [k, img] of leidas) if (k.startsWith(comienzo) && img.datos.length > (mayor?.datos.length ?? 0)) mayor = img;
  return mayor;
}

export function pedirImagen(ruta: string, maquina: string | null = null, sid: string | null = null, pide: Pide = {}): Promise<ImagenLocalResultado> {
  const clave = claveImagen(ruta, maquina);
  const ancho = pide.ancho ?? (hayRed(maquina) ? anchoMiniatura() : undefined);
  const cuadro = !!pide.cuadro && ancho !== undefined;
  if (!maquina) {
    const ya = leidas.get(variante(clave, ancho, false)) ?? (cuadro ? leidas.get(variante(clave, ancho, true)) : undefined);
    if (ya) return Promise.resolve(ya);
  }
  const pedir = (): Promise<ImagenLocalResultado> => fuente.imagenLocal(ruta, maquina ?? undefined, sid ?? undefined, ancho, cuadro);
  const prom = hayRed(maquina) ? cola.pedir(`${variante(clave, ancho, cuadro)}\0${sid ?? ""}`, pedir, pide).then((x) => x ?? null) : pedir();
  return prom.then(
    (img: ImagenLocalResultado) => {
      // Sacada de la cola sin pedirse: no dice nada de la imagen.
      if (pide.señal?.aborted && img === null) return null;
      if (esImagenVista(img)) anotar(variante(clave, ancho, !!img.animada), img);
      else if (maquina) for (const k of [...leidas.keys()]) if (k.startsWith(`${clave}\0`)) olvidar(k);
      return img;
    },
    () => null,
  );
}

/** ¿`e` se está viendo ahora? (no sólo cerca). */
export function enPantalla(e: Element): boolean {
  const r = e.getBoundingClientRect();
  return r.bottom > 0 && r.top < window.innerHeight && r.right > 0 && r.left < window.innerWidth;
}

/** Cuánto antes de entrar en pantalla se pide. */
const MARGEN = "50% 0px";

/**
 * ¿`e` está en pantalla o por entrar? Cambia en las dos direcciones, para soltar lo que ya salió. Sin `activo` o sin
 * IntersectionObserver, siempre.
 */
export function useCerca(e: Element | null, activo = true): boolean {
  const mira = activo && typeof IntersectionObserver !== "undefined";
  const [cerca, setCerca] = useState(false);
  useEffect(() => {
    if (!mira || !e) return;
    // `scrollMargin`: sin él, el margen no cuenta adentro de la caja que desliza (el chat).
    const o = new IntersectionObserver((es) => setCerca(es[es.length - 1]!.isIntersecting), { rootMargin: MARGEN, scrollMargin: MARGEN } as IntersectionObserverInit);
    o.observe(e);
    return () => o.disconnect();
  }, [e, mira]);
  return !mira || cerca;
}

/** Decodificada antes de ponerla: cambiar una imagen por otra no parpadea. */
export function decodificar(src: string): Promise<void> {
  if (typeof Image === "undefined") return Promise.resolve();
  const i = new Image();
  i.src = src;
  return i.decode().catch(() => undefined);
}
