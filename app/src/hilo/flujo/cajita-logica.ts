// Qué muestra la cajita en vivo de cada worker en Flow: código (al leer o escribir), consola (al correr), el comando entero (mientras
// no hay otra cosa) o imagen (al mirar).
// Puro y sin React ni DOM: lo prueba `tests/cajita-flow.test.ts`.
import { unaLinea } from "../actividad-logica.ts";
import type { RenglonTrabajo, Trabajando } from "../trabajando-tipos.ts";

export type TipoCajita = "codigo" | "consola" | "comando" | "imagen" | "nada";

export type Cajita = {
  tipo: TipoCajita;
  renglones: readonly RenglonTrabajo[];
  /** Índice del renglón activo en `renglones` (donde está escribiendo); `null` si no aplica. */
  punta: number | null;
  imagen: string | null;
  titulo: string | null;
  /** Verdadero cuando quedó lo del paso anterior (ahora piensa, el paso nuevo todavía no trajo contenido o la imagen no cumplió su mínimo). */
  calma: boolean;
  clave: string;
  /** Cuándo empezó a mostrarse esta escena en la cajita (epoch ms), para sostener las imágenes al menos `MINIMO_IMAGEN_MS`. */
  desde: number;
};

/** Tiempo mínimo que una imagen queda a la vista aunque el worker ya haya empezado otro paso (ms). */
export const MINIMO_IMAGEN_MS = 2500;

const nada = (ahora: number): Cajita => ({
  tipo: "nada",
  renglones: [],
  punta: null,
  imagen: null,
  titulo: null,
  calma: false,
  clave: "",
  desde: ahora,
});

const hayTexto = (renglones: readonly RenglonTrabajo[]): boolean => renglones.some((r) => r.texto.trim() !== "");

const nombreDeRuta = (ruta: string): string | null => ruta.split(/[\\/]/).filter(Boolean).pop() ?? null;

/** El renglón activo al escribir: el que trae la escena o, si llegó el cambio entero, el último renglón agregado (o sacado). */
function puntaDeCodigo(renglones: readonly RenglonTrabajo[], punta: number | null): number | null {
  if (punta !== null && punta >= 0 && punta < renglones.length) return punta;
  const mas = renglones.findLastIndex((r) => r.k === "mas");
  if (mas >= 0) return mas;
  const menos = renglones.findLastIndex((r) => r.k === "menos");
  return menos >= 0 ? menos : null;
}

const NUMERO = /^\s*\d+(?:\t|→)/;

/** Claude lee con el número adelante (`12⇥texto`): en la cajita va el texto solo, y sólo si todos lo traen. */
const sinNumeros = (renglones: readonly RenglonTrabajo[]): readonly RenglonTrabajo[] =>
  renglones.every((r) => NUMERO.test(r.texto)) ? renglones.map((r) => ({ ...r, texto: r.texto.replace(NUMERO, "") })) : renglones;

/** El comando entero, desde el primer renglón; `null` si la escena no trae ninguno. */
function deComando(escena: Trabajando, ahora: number): Cajita | null {
  const renglones: RenglonTrabajo[] = (escena.comando ?? []).map((texto) => ({ k: "salida", texto }));
  if (!hayTexto(renglones)) return null;
  return { tipo: "comando", renglones, punta: null, imagen: null, titulo: escena.que, calma: false, clave: escena.clave, desde: ahora };
}

/** Lo nuevo que trae `escena`, o `null` si está pensando o el paso todavía no trajo contenido mostrable. */
function deEscena(escena: Trabajando | null, ahora: number): Cajita | null {
  if (!escena || escena.estado === "pensando") return null;
  if (escena.estado === "mirando") {
    if (!escena.imagen) return null;
    return {
      tipo: "imagen",
      renglones: [],
      punta: null,
      imagen: escena.imagen,
      titulo: escena.que ?? nombreDeRuta(escena.imagen),
      calma: false,
      clave: escena.clave,
      desde: ahora,
    };
  }
  if (escena.estado === "escribiendo") {
    if (!hayTexto(escena.renglones)) return deComando(escena, ahora);
    return {
      tipo: "codigo",
      renglones: escena.renglones,
      punta: puntaDeCodigo(escena.renglones, escena.punta),
      imagen: null,
      titulo: escena.que,
      calma: false,
      clave: escena.clave,
      desde: ahora,
    };
  }
  if (escena.estado === "leyendo") {
    if (escena.imagen) {
      return {
        tipo: "imagen",
        renglones: [],
        punta: null,
        imagen: escena.imagen,
        titulo: escena.que ?? nombreDeRuta(escena.imagen),
        calma: false,
        clave: escena.clave,
        desde: ahora,
      };
    }
    const renglones = sinNumeros(escena.renglones);
    if (!hayTexto(renglones)) return null;
    const punta = escena.punta !== null && escena.punta >= 0 && escena.punta < escena.renglones.length ? escena.punta : null;
    return {
      tipo: "codigo",
      renglones,
      punta,
      imagen: null,
      titulo: escena.que,
      calma: false,
      clave: escena.clave,
      desde: ahora,
    };
  }
  if (escena.estado === "corriendo") {
    if (!hayTexto(escena.renglones)) return deComando(escena, ahora);
    return {
      tipo: "consola",
      renglones: escena.renglones,
      punta: null,
      imagen: null,
      titulo: escena.comando?.length ? unaLinea(escena.comando.join(" ")) : escena.que,
      calma: false,
      clave: escena.clave,
      desde: ahora,
    };
  }
  return null;
}

const tieneAlgo = (c: Cajita | null | undefined): c is Cajita => !!c && c.tipo !== "nada";

/**
 * Calcula qué mostrar en la cajita del worker a partir de lo que mostraba antes y la escena actual.
 * - Si piensa o el paso nuevo todavía no trae contenido: queda lo anterior con `calma: true`.
 * - Una imagen se queda al menos `MINIMO_IMAGEN_MS` (2,5 s) aunque ya haya empezado otro paso.
 * - Un worker que nunca mostró nada devuelve `tipo: "nada"`.
 */
export function cajitaDe(anterior: Cajita | null, escena: Trabajando | null, ahora: number): Cajita {
  const nueva = deEscena(escena, ahora);
  if (!tieneAlgo(anterior)) return nueva ?? nada(ahora);

  // Piensa o el paso nuevo todavía no trajo contenido: queda lo de antes en calma.
  if (!nueva) return anterior.calma ? anterior : { ...anterior, calma: true };

  // Mismo paso: actualiza el contenido sin reiniciar `desde` (así la retención de imágenes no se reinicia en cada lectura).
  if (nueva.tipo === anterior.tipo && nueva.clave === anterior.clave && (nueva.tipo !== "imagen" || nueva.imagen === anterior.imagen)) {
    return { ...nueva, desde: anterior.desde, calma: false };
  }

  // Una imagen se sostiene al menos 2,5 s aunque ya haya empezado otro paso.
  if (anterior.tipo === "imagen" && ahora >= anterior.desde && ahora - anterior.desde < MINIMO_IMAGEN_MS) {
    return anterior.calma ? anterior : { ...anterior, calma: true };
  }

  return nueva;
}

/** Los renglones que entran en `cuantos` filas, junto al índice inicial y la `punta` relativa a esa ventana. */
export function ventanaDeRenglones(cajita: Cajita, cuantos: number): { desde: number; renglones: RenglonTrabajo[]; punta: number | null } {
  const n = Math.floor(cuantos);
  if (n <= 0 || cajita.tipo === "imagen" || cajita.tipo === "nada" || !cajita.renglones.length) {
    return { desde: 0, renglones: [], punta: null };
  }
  const total = cajita.renglones.length;
  if (cajita.tipo === "consola") {
    const desde = Math.max(0, total - n);
    return { desde, renglones: cajita.renglones.slice(desde), punta: null };
  }
  if (cajita.punta !== null) {
    const p = Math.max(0, Math.min(total - 1, cajita.punta));
    const tope = Math.max(0, total - n);
    const desde = Math.min(tope, Math.max(0, p - n + 1));
    return { desde, renglones: cajita.renglones.slice(desde, desde + n), punta: p - desde };
  }
  return { desde: 0, renglones: cajita.renglones.slice(0, n), punta: null };
}

/** Los renglones que entran en la cajita: siempre con la `punta` adentro en código, y en consola los últimos. */
export function renglonesALaVista(cajita: Cajita, cuantos: number): RenglonTrabajo[] {
  return ventanaDeRenglones(cajita, cuantos).renglones;
}
