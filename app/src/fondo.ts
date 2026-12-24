// El fondo del celular: en un navegador no hay escritorio detrás de la ventana, así que la persona elige qué se ve a través de los
// paneles. Una sola capa fija (`#fondo-app`, fuera de React) y la página pasa a `data-vidrio="si"` con los tintes de src/fondo-celular.css:
// ni un `backdrop-filter`, ni un `filter` (el desenfoque es otra imagen, hecha una vez al soltar el deslizador). La elección es de este dispositivo (localStorage) y la foto, ya achicada y con la luz acotada,
// también (IndexedDB, src/fondo-foto.ts): nada de esto viaja al motor. El script de index.html la pone antes del primer pintado.
import { claveBorroso, CLAVE_FONDO, conCambio, escribirEleccion, FONDO_FOTO, leerEleccion, selloFoto, SIN_FONDO, type Eleccion } from "./fondo-puro";
import { esVentana } from "./puente";

/** Las dos versiones de la foto, ya listas para pintar (la del tema oscuro y la del claro). */
export type Foto = { oscuro: Blob; claro: Blob };
export type FotoUrl = { oscuro: string; claro: string };

/** La ventana de la PC tiene el vidrio del sistema: ahí esto no existe. */
export const fondoDisponible = !esVentana();

const ID_CAPA = "fondo-app";
const angosto = typeof matchMedia === "function" ? matchMedia("(max-width: 35rem)") : null;
type Luz = "oscuro" | "claro";
/** Lo que deja el script de index.html: la foto que ya está leyendo, la ilustración y la imagen desenfocada. */
const { __fondo: arranque, __escenaFondo: escenaArranque, __borroso: borrosoArranque } = (typeof window === "undefined" ? {} : window) as {
  __fondo?: Promise<(FotoUrl & { sello: string }) | null>;
  __escenaFondo?: Promise<void>;
  __borroso?: Promise<{ clave: string; luz: Luz; url: string } | null>;
};

let elegido: Eleccion = SIN_FONDO;
try {
  if (fondoDisponible && typeof localStorage !== "undefined") elegido = leerEleccion(localStorage.getItem(CLAVE_FONDO));
} catch {
  // sin almacenamiento: sin fondo
}
let foto: FotoUrl | null = null;
let sello = "";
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

/** Las imágenes desenfocadas de esta sesión, por clave y luz: la elegida y las últimas, para deshacer y comparar sin rehacerlas. */
const borrosas = new Map<string, string>();
const enCurso = new Set<string>();
const recordarBorrosa = (clave: string, url: string) => {
  borrosas.set(clave, url);
  for (const [k, u] of borrosas) {
    if (borrosas.size <= 6) break;
    borrosas.delete(k);
    URL.revokeObjectURL(u);
  }
};

const nitida = (id: Eleccion["id"], luz: Luz) => (id === FONDO_FOTO ? (foto?.[luz] ?? null) : `./fondos/${id}-${luz}.svg`);

/** La imagen propia que va en lugar del dibujo del CSS: la foto o la versión desenfocada. Mientras se hace una nueva queda la última
 *  de ese fondo, así no hay un salto a la nítida. Vacío: el dibujo del CSS. */
export function imagenDelFondo(e: Eleccion, luz: Luz): string {
  if (!e.id) return "";
  if (e.borroso) {
    const prefijo = `${e.id}:`;
    const fin = `:${e.id === FONDO_FOTO ? sello : ""}|${luz}`;
    const justa = borrosas.get(`${claveBorroso(e.id, e.borroso, e.id === FONDO_FOTO ? sello : "")}|${luz}`);
    const ultima = justa ?? [...borrosas].filter(([k]) => k.startsWith(prefijo) && k.endsWith(fin)).at(-1)?.[1];
    if (ultima) return ultima;
  }
  return e.id === FONDO_FOTO ? (foto?.[luz] ?? "") : "";
}

/** Hace la imagen desenfocada que falte: una vez por fondo, porcentaje y luz, nunca al pintar. La elegida queda guardada. */
async function prepararBorrosa(e: Eleccion, luz: Luz) {
  if (!e.id || !e.borroso) return;
  const clave = claveBorroso(e.id, e.borroso, e.id === FONDO_FOTO ? sello : "");
  const k = `${clave}|${luz}`;
  const url = nitida(e.id, luz);
  if (!url || borrosas.has(k) || enCurso.has(k)) return;
  enCurso.add(k);
  try {
    const { hacerBorrosa, guardarBorroso, leerBorroso } = await import("./fondo-foto");
    const guardada = await leerBorroso().catch(() => null);
    const lista = guardada?.clave === clave ? guardada[luz] : undefined;
    const imagen = lista ?? (await hacerBorrosa(url, e.borroso));
    const nueva = URL.createObjectURL(imagen);
    // Decodificada antes de ponerla: aparece entera.
    const img = new Image();
    img.src = nueva;
    await img.decode().catch(() => {});
    recordarBorrosa(k, nueva);
    pintar();
    avisar();
    if (!lista && elegido.id === e.id && elegido.borroso === e.borroso) await guardarBorroso(clave, luz, imagen).catch(() => {});
  } catch {
    // sin lienzo o sin red: queda la imagen nítida
  } finally {
    enCurso.delete(k);
  }
}

const VARIABLES = [["--f-ver", "ver"], ["--f-piezas", "piezas"], ["--f-barras", "barras"]] as const;

function pintar() {
  const elegidoAhora = vista ?? elegido;
  const raiz = document.documentElement;
  let capa = document.getElementById(ID_CAPA);
  if (!elegidoAhora.id || !elegidoAhora.ver || !angosto?.matches) {
    if (raiz.dataset.fondo !== undefined) {
      delete raiz.dataset.fondo;
      delete raiz.dataset.fondoLuz;
      delete raiz.dataset.vidrio;
      for (const [variable] of VARIABLES) raiz.style.removeProperty(variable);
    }
    capa?.remove();
    return;
  }
  const luz = esClaro(raiz) ? "claro" : "oscuro";
  raiz.dataset.fondo = elegidoAhora.id;
  raiz.dataset.fondoLuz = luz;
  raiz.dataset.vidrio = "si";
  // Sólo si cambia: el observador del tema mira el `style` de la raíz.
  for (const [variable, k] of VARIABLES) {
    const valor = `${elegidoAhora[k]}%`;
    if (raiz.style.getPropertyValue(variable) !== valor) raiz.style.setProperty(variable, valor);
  }
  if (!capa) {
    capa = document.createElement("div");
    capa.id = ID_CAPA;
    capa.setAttribute("aria-hidden", "true");
    raiz.appendChild(capa);
  }
  const url = imagenDelFondo(elegidoAhora, luz);
  const imagen = url ? `url("${url}")` : "";
  if (capa.style.backgroundImage !== imagen) capa.style.backgroundImage = imagen;
  void prepararBorrosa(elegidoAhora, luz);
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
  sello = nueva ? selloFoto(nueva) : "";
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
  const conTope = (p: Promise<unknown>) => Promise.race([p, new Promise((r) => setTimeout(r, 500))]);
  const borrosa = borrosoArranque?.then((b) => {
    if (b) recordarBorrosa(`${b.clave}|${b.luz}`, b.url);
    pintar();
  });
  if (elegido.id && elegido.id !== FONDO_FOTO && escenaArranque) await conTope(Promise.all([escenaArranque, borrosa]));
  if (elegido.id !== FONDO_FOTO) return;
  if (!arranque) {
    await traerFoto();
    return;
  }
  const leida = arranque.then((url) => {
    if (foto) return;
    if (url) {
      foto = { oscuro: url.oscuro, claro: url.claro };
      sello = url.sello;
      pintar();
      avisar();
      // Se borraron los datos del sitio a medias: quedó la elección sin la foto.
    } else elegirFondo({ id: null });
  });
  await conTope(Promise.all([leida, borrosa]));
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
