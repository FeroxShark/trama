// Copiar un texto al portapapeles. `navigator.clipboard` sólo existe en un contexto seguro: en la
// ventana anda, pero por la tailnet la página llega por http pelado (docs/remoto.md) y no está.
// Ahí queda el camino viejo: un campo fuera de la vista, seleccionado, y `execCommand("copy")`.
import { t, type ClaveSola } from "./i18n";
import { esAnimadaDatos, extensionAnimada } from "./imagen-animada";

/** `true` si se copió. */
export async function copiar(texto: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext !== false) {
      await navigator.clipboard.writeText(texto);
      return true;
    }
  } catch {
    // Sin permiso o sin foco: se prueba el otro camino.
  }
  const campo = document.createElement("textarea");
  campo.value = texto;
  // Sólo lectura: en un teléfono no abre el teclado. Fuera de la vista y sin mover el scroll.
  campo.readOnly = true;
  campo.setAttribute("aria-hidden", "true");
  campo.style.cssText = "position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;pointer-events:none";
  const antes = document.activeElement as HTMLElement | null;
  document.body.appendChild(campo);
  try {
    campo.focus({ preventScroll: true });
    campo.setSelectionRange(0, texto.length);
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    campo.remove();
    antes?.focus?.({ preventScroll: true });
  }
}

// La confirmación: una cápsula que dice qué pasó y se va sola. Un solo elemento y un solo timeout (nada queda corriendo); sólo
// `transform` y `opacity`. Es de acá y no de cada botón porque algunos copian desde un menú que se cierra al elegir y no queda
// dónde mostrar nada. Un texto avisa abajo al medio; una imagen, arriba de la foto y con su miniatura.
const AVISO_MS = 1400;
/** La de la imagen dura más: es la que se busca con los ojos. Lo mismo dura la tilde del botón (VisorImagen.tsx). */
export const AVISO_IMAGEN_MS = 2200;
let aviso: HTMLElement | null = null;
let reloj = 0;

// Los dibujos de lucide (check y triangle-alert): acá no hay React.
const icono = (trazos: string) =>
  `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${trazos}</svg>`;
const TILDE = icono('<path d="M20 6 9 17l-5-5"/>');
const ALERTA = icono('<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>');

function elemento(): HTMLElement {
  if (!aviso || !aviso.isConnected) {
    aviso = document.createElement("div");
    aviso.className = "copia-aviso";
    aviso.setAttribute("role", "status");
    document.body.appendChild(aviso);
  }
  return aviso;
}

/** Deja puesto el aviso, vacío: un lector de pantalla anuncia lo que cambia en un `status` que ya estaba (lo llama el visor). */
export const prepararAviso = (): void => void elemento();

type Cosas = { miniatura?: string; detalle?: string; foto?: Element | null };

function mostrar(ok: boolean, texto: string, ms: number, { miniatura, detalle, foto }: Cosas = {}): void {
  const caja = elemento();
  const parte = (clase: string, contenido = "") => {
    const e = document.createElement("span");
    e.className = clase;
    e.textContent = contenido;
    return e;
  };
  const marca = parte("copia-marca");
  marca.innerHTML = ok ? TILDE : ALERTA;
  const palabras = parte("copia-palabras");
  palabras.append(parte("copia-texto", texto), ...(detalle ? [parte("copia-detalle", detalle)] : []));
  let mini: HTMLImageElement | null = null;
  if (miniatura) {
    mini = document.createElement("img");
    mini.className = "copia-mini";
    mini.alt = "";
    mini.src = miniatura;
  }
  // Sin transición mientras vuelve al principio: un aviso pegado a otro entra de nuevo, y es uno solo.
  caja.style.transition = "none";
  caja.removeAttribute("data-visto");
  caja.replaceChildren(...(mini ? [mini] : []), marca, palabras);
  caja.dataset.ok = ok ? "" : "no";
  // Sobre el visor va con sus colores (siempre oscuro) y, si es de texto, por encima de los botones de zoom.
  const visor = document.querySelector(".visor-img");
  if (visor) caja.setAttribute("data-tema", "grafito");
  else caja.removeAttribute("data-tema");
  if (visor && !foto) caja.setAttribute("data-visor", "");
  else caja.removeAttribute("data-visor");
  caja.style.removeProperty("--copia-x");
  caja.style.removeProperty("--copia-y");
  if (foto?.isConnected) {
    caja.setAttribute("data-foto", "");
    ubicar(caja, foto);
  } else caja.removeAttribute("data-foto");
  void caja.offsetWidth;
  caja.style.transition = "";
  caja.setAttribute("data-visto", "");
  clearTimeout(reloj);
  reloj = window.setTimeout(() => aviso?.removeAttribute("data-visto"), ms);
}

/** Arriba al medio de lo que se ve de la foto, sin meterse en la barra del visor ni salirse de la pantalla. */
function ubicar(caja: HTMLElement, foto: Element): void {
  const r = foto.getBoundingClientRect();
  const barra = document.querySelector(".visor-img-barra")?.getBoundingClientRect().bottom ?? 0;
  const medio = (Math.max(r.left, 0) + Math.min(r.right, window.innerWidth)) / 2;
  const borde = caja.offsetWidth / 2 + 12;
  caja.style.setProperty("--copia-x", `${Math.round(Math.min(Math.max(medio, borde), window.innerWidth - borde))}px`);
  caja.style.setProperty("--copia-y", `${Math.round(Math.max(r.top, barra) + 12)}px`);
}

/** Dice, un momento, que se copió o que no se pudo. */
export function avisarCopia(ok: boolean, claveOk: ClaveSola = "codigo.copiado"): void {
  if (typeof document === "undefined") return;
  mostrar(ok, t(ok ? claveOk : "codigo.noCopio"), AVISO_MS);
}

/** El de una imagen: con la miniatura de lo copiado y, si no se pudo, qué hacer. */
function avisarCopiaImagen(ok: boolean, v: { mime: string; datos: string }, foto?: Element | null): void {
  if (typeof document === "undefined") return;
  mostrar(ok, t(ok ? "visor.copiada" : "visor.noCopioImagen"), AVISO_IMAGEN_MS, {
    miniatura: ok ? `data:${v.mime};base64,${v.datos}` : undefined,
    detalle: ok ? undefined : t("visor.noCopioImagenQueHacer"),
    foto,
  });
}

type Tecla = { key: string; code?: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean };

/** Ctrl+C (Cmd+C en Mac) sin nada seleccionado: con una foto abierta, se copia la foto. Con texto marcado, copia el navegador. */
export function esCopiarFoto(e: Tecla, seleccionado: string): boolean {
  if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || seleccionado) return false;
  // Con un teclado que no es latino la letra es otra: vale el lugar de la tecla.
  return e.key.toLowerCase() === "c" || (e.code === "KeyC" && !/^[a-z]$/i.test(e.key));
}

/** Copia y lo dice. Lo que se copia sale siempre por acá. `true` si se copió. */
export async function copiarConAviso(texto: string): Promise<boolean> {
  const ok = await copiar(texto);
  avisarCopia(ok);
  return ok;
}

/** Decodifica una imagen en base64 a un Blob PNG (si ya es PNG, usa sus bytes; si no, la dibuja en un canvas). */
export async function imagenAPngBlob(v: { mime: string; datos: string }, el?: HTMLImageElement | null): Promise<Blob> {
  const mime = v.mime.split(";")[0].trim().toLowerCase();
  if (mime === "image/png") {
    const bin = atob(v.datos);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], { type: "image/png" });
  }
  const img =
    el && el.complete && el.naturalWidth > 0
      ? el
      : await new Promise<HTMLImageElement>((resolve, reject) => {
          const i = new Image();
          i.onload = () => resolve(i);
          i.onerror = () => reject(new Error("no se pudo cargar la imagen"));
          i.src = `data:${v.mime};base64,${v.datos}`;
        });
  const canvas = document.createElement("canvas");
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("sin contexto 2d");
  ctx.drawImage(img, 0, 0);
  return await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("sin png"))), "image/png");
  });
}

/** Lo que pasó al compartir: `compartido`, `cancelado` por la persona, o `no` si el navegador no deja (y hay que bajarla). */
export type ResultadoCompartir = "compartido" | "cancelado" | "no";

/**
 * Comparte un GIF o WebP animado con su archivo original (`navigator.share`, si el navegador deja compartir archivos).
 * Nunca manda un cuadro quieto.
 */
export async function compartirAnimada(v: { mime: string; datos: string }): Promise<ResultadoCompartir> {
  if (typeof navigator === "undefined" || typeof navigator.share !== "function" || typeof navigator.canShare !== "function") return "no";
  try {
    const bytes = Uint8Array.from(atob(v.datos), (c) => c.charCodeAt(0));
    const archivo = new File([bytes], `imagen.${extensionAnimada(v.mime)}`, { type: v.mime.split(";")[0].trim() });
    if (!navigator.canShare({ files: [archivo] })) return "no";
    await navigator.share({ files: [archivo] });
    return "compartido";
  } catch (e) {
    return (e as Error)?.name === "AbortError" ? "cancelado" : "no";
  }
}

/** Copia una imagen al portapapeles como `image/png` y avisa sobre ella (`el`) que se copió o que no se pudo. */
export async function copiarImagen(v: { mime: string; datos: string }, el?: HTMLImageElement | null): Promise<boolean> {
  // Un GIF o WebP animado no se copia como cuadro quieto: `compartirAnimada` o Descargar.
  if (esAnimadaDatos(v)) return false;
  let ok = false;
  try {
    const seguro = typeof window === "undefined" || window.isSecureContext !== false;
    if (typeof navigator !== "undefined" && navigator.clipboard?.write && typeof ClipboardItem !== "undefined" && seguro) {
      const blob = await imagenAPngBlob(v, el);
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
      ok = true;
    }
  } catch {
    ok = false;
  }
  avisarCopiaImagen(ok, v, el);
  return ok;
}
