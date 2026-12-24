// El fondo del celular: en un navegador no hay escritorio detrás de la ventana, así que la persona elige qué se ve a través de los
// paneles. Una sola capa fija (`#fondo-app`, fuera de React) y la página pasa a `data-vidrio="si"` con los tintes de src/fondo-celular.css:
// ni un `backdrop-filter`, ni un `filter`. La elección es de este dispositivo (localStorage) y la foto, ya achicada y con la luz acotada,
// también (IndexedDB, src/fondo-foto.ts): nada de esto viaja al motor. El script de index.html la pone antes del primer pintado.
import { CLAVE_FONDO, conCambio, escribirEleccion, FONDO_FOTO, leerEleccion, SIN_FONDO, type Eleccion } from "./fondo-puro";
import { esVentana } from "./puente";

/** Las dos versiones de la foto, ya listas para pintar (la del tema oscuro y la del claro). */
export type Foto = { oscuro: Blob; claro: Blob };
export type FotoUrl = { oscuro: string; claro: string };

/** La ventana de la PC tiene el vidrio del sistema: ahí esto no existe. */
export const fondoDisponible = !esVentana();

const ID_CAPA = "fondo-app";
const angosto = typeof matchMedia === "function" ? matchMedia("(max-width: 35rem)") : null;
/** Lo que deja el script de index.html: la foto que ya está leyendo. */
const arranque = typeof window === "undefined" ? undefined : (window as unknown as { __fondo?: Promise<FotoUrl | null> }).__fondo;

const escenaArranque = typeof window === "undefined" ? undefined : (window as unknown as { __escenaFondo?: Promise<void> }).__escenaFondo;

let elegido: Eleccion = SIN_FONDO;
try {
  if (fondoDisponible && typeof localStorage !== "undefined") elegido = leerEleccion(localStorage.getItem(CLAVE_FONDO));
} catch {
  // sin almacenamiento: sin fondo
}
let foto: FotoUrl | null = null;
const oyentes = new Set<() => void>();
const avisar = () => {
  for (const f of oyentes) f();
};

export const fondoElegido = () => elegido;
export const fotoLista = () => foto;
export function alCambiarFondo(f: () => void): () => void {
  oyentes.add(f);
  return () => {
    oyentes.delete(f);
  };
}

/** ¿El tema puesto es claro? El tema propio lo dice con su `color-scheme`. */
const esClaro = (raiz: HTMLElement) => raiz.dataset.tema === "claro" || (raiz.dataset.tema === "mio" && raiz.style.colorScheme === "light");

let vista: Eleccion | null = null;
/** «Mantené: antes»: pinta otra elección sin guardarla; con `null` vuelve a la elegida. */
export function verFondo(e: Eleccion | null) {
  vista = e;
  if (fondoDisponible) pintar();
}

function pintar() {
  const elegidoAhora = vista ?? elegido;
  const raiz = document.documentElement;
  let capa = document.getElementById(ID_CAPA);
  if (!elegidoAhora.id || elegidoAhora.paso === "nada" || !angosto?.matches) {
    if (raiz.dataset.fondo !== undefined) {
      delete raiz.dataset.fondo;
      delete raiz.dataset.fondoPaso;
      delete raiz.dataset.fondoLuz;
      delete raiz.dataset.vidrio;
    }
    capa?.remove();
    return;
  }
  const luz = esClaro(raiz) ? "claro" : "oscuro";
  raiz.dataset.fondo = elegidoAhora.id;
  raiz.dataset.fondoPaso = elegidoAhora.paso;
  raiz.dataset.fondoLuz = luz;
  raiz.dataset.vidrio = "si";
  if (!capa) {
    capa = document.createElement("div");
    capa.id = ID_CAPA;
    capa.setAttribute("aria-hidden", "true");
    raiz.appendChild(capa);
  }
  const imagen = elegidoAhora.id === FONDO_FOTO && foto ? `url("${foto[luz]}")` : "";
  if (capa.style.backgroundImage !== imagen) capa.style.backgroundImage = imagen;
}

/** Se ve al toque y queda guardado en este dispositivo. */
export function elegirFondo(cambio: Partial<Eleccion>) {
  elegido = conCambio(elegido, cambio);
  try {
    if (elegido.id) localStorage.setItem(CLAVE_FONDO, escribirEleccion(elegido));
    else localStorage.removeItem(CLAVE_FONDO);
  } catch {
    // sin almacenamiento: rige en esta sesión
  }
  pintar();
  avisar();
}

/** Pone una foto recién hecha (o la guardada) como la que se pinta. */
export function ponerFoto(nueva: Foto | null) {
  if (foto) for (const u of Object.values(foto)) URL.revokeObjectURL(u);
  foto = nueva ? { oscuro: URL.createObjectURL(nueva.oscuro), claro: URL.createObjectURL(nueva.claro) } : null;
  if (document.documentElement.dataset.fondo === FONDO_FOTO) pintar();
  avisar();
}

/** La foto guardada, para su miniatura en Ajustes: sólo se lee si no se leyó al arrancar. */
export async function traerFoto() {
  if (foto) return;
  const { leerFoto } = await import("./fondo-foto");
  const guardada = await leerFoto().catch(() => null);
  if (guardada && !foto) ponerFoto(guardada);
}

/** Antes de dibujar la app se espera, apenas, a que la foto esté leída: así no hay un cuadro sin ella. Sin foto no espera nada. */
export async function fondoListo() {
  if (!angosto?.matches) return;
  if (elegido.id && elegido.id !== FONDO_FOTO && escenaArranque) {
    await Promise.race([escenaArranque, new Promise<void>((r) => setTimeout(r, 500))]);
  }
  if (elegido.id !== FONDO_FOTO) return;
  if (!arranque) {
    await traerFoto();
    return;
  }
  const tope = new Promise<null>((r) => setTimeout(() => r(null), 500));
  void arranque.then((url) => {
    if (foto) return;
    if (url) {
      foto = url;
      pintar();
      avisar();
      // Se borraron los datos del sitio a medias: quedó la elección sin la foto.
    } else elegirFondo({ id: null });
  });
  await Promise.race([arranque, tope]);
}

if (fondoDisponible && typeof document !== "undefined" && typeof MutationObserver !== "undefined") {
  // Al girar o agrandar el navegador, se conserva la elección sin teñir la vista de escritorio.
  angosto?.addEventListener("change", () => {
    pintar();
    if (angosto.matches && elegido.id === FONDO_FOTO && !foto) void traerFoto();
  });
  // El tema puede cambiar por Ajustes o por el sistema: la foto tiene una versión para cada luz.
  new MutationObserver(() => elegido.id && pintar()).observe(document.documentElement, { attributes: true, attributeFilter: ["data-tema", "style"] });
}
