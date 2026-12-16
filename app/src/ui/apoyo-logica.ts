// Lo que deciden las piezas de apoyo (src/ui/apoyo.tsx), sin React ni DOM: cuándo se abre y se cierra un tooltip, dónde va y el tono
// automático de un anillo. Puro: lo prueba `tests/apoyo.test.ts`.
import { nivelBarra } from "./barra-cupo-logica.ts";

/** Lo que tarda en salir con el mouse encima (al foco sale sin demora). */
export const DEMORA_MS = 700;
/** Cuánto sigue «caliente» después de cerrarse uno: en ese rato los vecinos salen al instante. */
export const ENFRIA_MS = 300;
/** El rato para cruzar del disparador a la burbuja sin que se cierre. */
export const CRUCE_MS = 100;

/** Cuánto hay que mantener apretado con el dedo, cuánto se puede correr sin que deje de serlo y cuánto queda la burbuja a la vista. */
export const LARGO_MS = 450;
export const CORRE_PX = 10;
export const QUEDA_MS = 4000;
/** Si el navegador no manda clic después de un toque largo, que no se trague uno de más tarde. */
const TRAGA_MS = 400;

/** Lo que hace algo al tocarlo: en eso, o adentro de eso, un toque simple es su acción y la burbuja sale sólo manteniendo apretado. */
export const CON_ACCION = "a[href], button, input, select, textarea, summary, label, [role=button], [role=link], [role=option], [role=menuitem], [role=tab], [role=switch], [role=checkbox], [role=radio]";

/** `instante`: sin animación (se pasa de un tooltip a otro). */
export type AlCambiar = (abierto: boolean, instante: boolean) => void;

export interface ControlTip {
  /** El mouse entró al disparador o a la burbuja. */
  entrar(): void;
  /** El mouse salió de cualquiera de los dos. */
  salir(): void;
  /** Sin demora: llegó el foco del teclado o se tocó el ⓘ. */
  abrirYa(): void;
  /** Se abrió con el dedo: sale ya y se va sola a los `QUEDA_MS`. */
  tocar(): void;
  cerrarYa(): void;
  /** Esc: `true` si había una burbuja a la vista (la tecla queda consumida). Lo que estaba por salir ya no sale. */
  escape(): boolean;
  /** Se desmontó: sin relojes ni burbuja. El control se puede volver a usar. */
  soltar(): void;
}

/** Lo que comparten las que no pueden verse juntas: cuál está a la vista y si sigue «caliente». */
export type Grupo = { actual: { cerrar(instante: boolean): void } | null; caliente: boolean; reloj: ReturnType<typeof setTimeout> | undefined };
export const grupoTip = (): Grupo => ({ actual: null, caliente: false, reloj: undefined });
// El de los tooltips es de toda la app: hay una sola burbuja a la vez y «caliente» vale para todos.
const TIPS = grupoTip();

/** `demora` y `cruce`: otros tiempos de salida y de cruce. `grupo`: otro conjunto (las tarjetas de Misión no cierran sus propios tooltips). */
export function controlTip(alCambiar: AlCambiar, { demora = DEMORA_MS, cruce = CRUCE_MS, grupo = TIPS }: { demora?: number; cruce?: number; grupo?: Grupo } = {}): ControlTip {
  let abierto = false;
  let abre: ReturnType<typeof setTimeout> | undefined;
  let cierra: ReturnType<typeof setTimeout> | undefined;
  const frenar = () => {
    clearTimeout(abre);
    clearTimeout(cierra);
    abre = cierra = undefined;
  };
  const yo = {
    cerrar(instante: boolean) {
      frenar();
      if (!abierto) return;
      abierto = false;
      grupo.actual = null;
      grupo.caliente = true;
      clearTimeout(grupo.reloj);
      grupo.reloj = setTimeout(() => (grupo.caliente = false), ENFRIA_MS);
      alCambiar(false, instante);
    },
  };
  const abrir = () => {
    frenar();
    if (abierto) return;
    grupo.actual?.cerrar(true);
    const instante = grupo.caliente;
    clearTimeout(grupo.reloj);
    grupo.caliente = true;
    abierto = true;
    grupo.actual = yo;
    alCambiar(true, instante);
  };
  return {
    entrar() {
      clearTimeout(cierra);
      if (abierto || abre !== undefined) return;
      if (grupo.caliente) abrir();
      else abre = setTimeout(abrir, demora);
    },
    salir() {
      frenar();
      if (abierto) cierra = setTimeout(() => yo.cerrar(false), cruce);
    },
    abrirYa: abrir,
    tocar() {
      abrir();
      cierra = setTimeout(() => yo.cerrar(false), QUEDA_MS);
    },
    cerrarYa: () => yo.cerrar(false),
    escape() {
      const habia = abierto;
      yo.cerrar(false);
      return habia;
    },
    soltar: () => yo.cerrar(true),
  };
}

export interface Dedo {
  apretar(x: number, y: number): void;
  mover(x: number, y: number): void;
  /** Se levantó el dedo: `true` si fue un toque simple (ni largo ni corrido). */
  soltar(): boolean;
  /** El navegador se quedó el gesto (se está scrolleando) o se desmontó. */
  cancelar(): void;
  /** Llegó `contextmenu`: `true` si es de este dedo (no va el menú del sistema); Android avisa así el toque largo. */
  menu(): boolean;
  /** Llegó un clic: `true` si es el que sigue a un toque largo y no tiene que hacer nada. */
  clic(): boolean;
}

/** El mantener apretado de UN disparador (la misma regla que `barra/tooltip.ts`): `alLargo` se llama una vez por toque. */
export function toqueLargo(alLargo: () => void): Dedo {
  let desde: { x: number; y: number } | null = null;
  let corrido = false;
  let largo = false;
  let tragar = false;
  let espera: ReturnType<typeof setTimeout> | undefined;
  let olvida: ReturnType<typeof setTimeout> | undefined;
  const salta = () => {
    clearTimeout(espera);
    if (largo) return;
    largo = tragar = true;
    alLargo();
  };
  const terminar = () => {
    clearTimeout(espera);
    desde = null;
    if (tragar) olvida = setTimeout(() => (tragar = false), TRAGA_MS);
  };
  return {
    apretar(x, y) {
      clearTimeout(espera);
      clearTimeout(olvida);
      desde = { x, y };
      corrido = largo = tragar = false;
      espera = setTimeout(salta, LARGO_MS);
    },
    mover(x, y) {
      if (!desde || largo || corrido || Math.hypot(x - desde.x, y - desde.y) <= CORRE_PX) return;
      corrido = true;
      clearTimeout(espera);
    },
    soltar() {
      const simple = desde !== null && !largo && !corrido;
      terminar();
      return simple;
    },
    cancelar: terminar,
    menu() {
      if (!desde && !tragar) return false;
      if (desde && !corrido) salta();
      return true;
    },
    clic() {
      const si = tragar;
      tragar = false;
      return si;
    },
  };
}

/**
 * Esc para quien lo escucha antes que la burbuja (`useFoco`: su oyente se anotó primero y se comería la tecla): cierra la que esté a la
 * vista y devuelve `true`.
 */
export function escaparTip(): boolean {
  if (!TIPS.actual) return false;
  TIPS.actual.cerrar(false);
  return true;
}

/** Si hay algo para decir: sin texto, el `Tooltip` no dibuja burbuja (el 0 sí se dice). */
export const hayTexto = (texto: unknown): boolean => texto !== null && texto !== undefined && texto !== false && texto !== "";

/**
 * Con qué atributos se le cuenta la burbuja al lector de pantalla. Si dice lo mismo que el `aria-label`, ninguno (lo leería dos
 * veces). Mientras la burbuja no está montada no hay a qué apuntar: un texto plano va en `aria-description`.
 */
export function describir(texto: unknown, hijo: { "aria-label"?: string; "aria-describedby"?: string }, id: string, montada: boolean): { "aria-describedby"?: string; "aria-description"?: string } {
  const plano = typeof texto === "string" || typeof texto === "number" ? String(texto) : null;
  if (plano !== null && plano === hijo["aria-label"]) return {};
  if (montada) return { "aria-describedby": [hijo["aria-describedby"], id].filter(Boolean).join(" ") };
  return plano === null ? {} : { "aria-description": plano };
}

export type Lado = "arriba" | "abajo";

interface Caja {
  left: number;
  top: number;
  bottom: number;
  width: number;
}

const BORDE = 8;
const SEPARA = 6;

/**
 * Dónde va la burbuja: centrada en el disparador, del lado pedido, y del otro si ahí no entra; nunca cortada por la ventana.
 * `origen` es el x (dentro de la burbuja) desde donde crece: el centro del disparador.
 */
export function ubicar(de: Caja, tam: { ancho: number; alto: number }, vista: { ancho: number; alto: number }, pedido: Lado = "arriba") {
  const entra = { arriba: de.top - SEPARA - tam.alto >= BORDE, abajo: de.bottom + SEPARA + tam.alto <= vista.alto - BORDE };
  const otro: Lado = pedido === "arriba" ? "abajo" : "arriba";
  const lado = entra[pedido] || !entra[otro] ? pedido : otro;
  const centro = de.left + de.width / 2;
  const x = Math.round(Math.max(BORDE, Math.min(centro - tam.ancho / 2, vista.ancho - tam.ancho - BORDE)));
  const libre = lado === "arriba" ? de.top - SEPARA - tam.alto : de.bottom + SEPARA;
  const y = Math.round(Math.max(BORDE, Math.min(libre, vista.alto - tam.alto - BORDE)));
  return { x, y, lado, origen: Math.round(Math.max(0, Math.min(centro - x, tam.ancho))) };
}

/**
 * Dónde va una tarjeta que sale del costado de un panel, alineada con la fila que la abre: del lado pedido y, si ahí no entra, del que
 * tenga más lugar; se angosta hasta `minimo` y nunca se sale de la ventana. `alto` es el de la tarjeta, ya topado por la ventana.
 */
export function ubicarAlCostado(
  panel: { left: number; right: number },
  fila: { top: number },
  tam: { ancho: number; alto: number },
  vista: { ancho: number; alto: number },
  pedido: Costado = "izquierda",
  minimo = 320,
): { x: number; y: number; ancho: number; lado: Costado } {
  const libre = { izquierda: panel.left - SEPARA - BORDE, derecha: vista.ancho - panel.right - SEPARA - BORDE };
  const otro: Costado = pedido === "izquierda" ? "derecha" : "izquierda";
  const piso = Math.min(minimo, tam.ancho);
  const lado = libre[pedido] >= piso || libre[pedido] >= libre[otro] ? pedido : otro;
  const ancho = Math.round(Math.min(tam.ancho, Math.max(libre[lado], Math.min(minimo, vista.ancho - 2 * BORDE))));
  const ideal = lado === "izquierda" ? panel.left - SEPARA - ancho : panel.right + SEPARA;
  const x = Math.round(Math.max(BORDE, Math.min(ideal, vista.ancho - ancho - BORDE)));
  const y = Math.round(Math.max(BORDE, Math.min(fila.top, vista.alto - tam.alto - BORDE)));
  return { x, y, ancho, lado };
}
export type Costado = "izquierda" | "derecha";

export type Tono = "ok" | "aviso" | "error" | "neutro" | "acento";

/** El tono de un anillo de cupo, con los cortes de las barras de cupo: neutro, ámbar desde 80 % y coral al 100 %. */
export function tonoAuto(fraccion: number | null): Tono {
  const nivel = nivelBarra(fraccion === null ? null : fraccion * 100);
  return nivel === "sin" ? "error" : nivel === "poco" ? "aviso" : "neutro";
}
