// La lógica de «el logo sale a trabajar» (src/hilo/LogoTrabaja.tsx), sin React ni DOM: la cola de escenas, el viaje del logo
// desde la caja y de vuelta, cuánto mide el panel, qué renglones entran en la ventana y la geometría de los hilos. La prueba `tests/logo-trabaja.test.ts`.
import type { EstadoTrabajo, RenglonTrabajo, Trabajando } from "./trabajando-tipos.ts";

/** Cada escena está en pantalla al menos esto, aunque el motor cambie diez veces en dos segundos (ms). */
export const MINIMO_MS = 900;
/** Lo que tarda en irse la escena anterior (ms). */
export const SALIDA_MS = 240;
/** Cuánto separa una palabra de la siguiente al entrar (ms): 90, menos si son muchas; las `n` nunca tardan más de 900 en aparecer. */
export const pasoPalabra = (n: number): number => Math.min(90, 900 / Math.max(1, n));

// ---------- el tamaño del panel ----------

/** Lo que mide la escena arriba de la caja, en rem: el renglón del título, el aire de abajo, cada renglón y el logo; `plegada`,
 *  el renglón solo (el mismo alto que la línea del techo). Con la letra
 *  de fábrica son 147 px en la PC (el tope es 170) y 96 en el celular (112); con letra 15, 170 y 111. */
export const TALLE = {
  // `vivoCab` y `quien`: con la escena de otro («Falta N»), el título y el renglón de su nombre; suman lo mismo que `cab` y `pie`.
  pc: { cab: 2.125, pie: 0.5, vivoCab: 1.625, quien: 1, lh: 1.3125, logo: 2, plegada: 2.5, cerrado: 5, abierto: 14 },
  celu: { cab: 2.25, pie: 0.375, vivoCab: 1.625, quien: 1, lh: 1.125, logo: 1.5, plegada: 2.75, cerrado: 3, abierto: 8 },
} as const;
/** Plegada porque el teclado del celular está abierto: no se toca, va más baja (rem). */
export const CON_TECLADO = 2.25;
export type Talle = (typeof TALLE)[keyof typeof TALLE];

/** La parte de la ventana que puede ocupar la escena con «Ver más», como el techo abierto. */
const PARTE = 0.42;
export const renglonesQueEntran = (altoVentana: number, lh: number) => Math.floor((altoVentana * PARTE) / lh);

/** Cuántos renglones mide la escena. No depende del estado: el chat no sube ni baja con cada paso. */
export const filasDe = (t: Talle, abierto: boolean, entran = Infinity): number => (abierto ? Math.max(t.cerrado, Math.min(t.abierto, entran)) : t.cerrado);

/** Cuántos workers o páginas entran: en el celular, uno por renglón; en la PC, de a dos renglones cortos (el nombre y cómo va). */
const entranPiezas = (filas: number, angosto: boolean) => (angosto ? filas : filas === TALLE.pc.cerrado ? 3 : Math.floor(filas / 1.75));

/** Qué se muestra de `n` workers o páginas: cuántos, si va un «N más» al final (abierta y sin que entren todos) y cuántos renglones ocupa
 *  cada uno. Con lugar de sobra se separan un poco. */
export function piezas(n: number, filas: number, angosto: boolean): { ver: number; otros: number; paso: number } {
  const entran = entranPiezas(filas, angosto);
  const abierta = filas > (angosto ? TALLE.celu : TALLE.pc).cerrado;
  const ver = n <= entran ? n : abierta ? entran - 1 : entran;
  const lugares = Math.min(n, entran);
  return { ver, otros: abierta ? n - ver : 0, paso: angosto ? 1 : Math.min(2.5, filas / Math.max(1, lugares)) };
}

/** Cuánto aguanta el panel con lo último que mostró antes de achicarse (ms): así no sube y baja entre un comando y el siguiente. */
export const ESPERA_ACHICAR_MS = 4000;

/** ¿Hay algo que poner debajo del título (código, salida, razonamiento, una imagen, páginas o workers)? Sin nada, el panel es un renglón. */
export function hayQueMostrar(d: Trabajando): boolean {
  const escrito = () => d.renglones.some((r) => r.texto.trim() !== "");
  switch (d.estado) {
    case "buscando":
      return d.paginas.length > 0;
    case "delegando":
      return d.workers.length > 0;
    case "mirando":
      return !!d.imagen || escrito();
    case "pensando":
      return escrito();
    default:
      return d.renglones.length > 0;
  }
}

// ---------- la cola de escenas ----------

export type Cola = {
  visible: Trabajando;
  /** Cuándo entró a pantalla la escena visible. */
  entro: number;
  /** La última que llegó mientras la visible no cumplía el mínimo: las del medio se saltean. */
  pendiente: Trabajando | null;
  /** La que se está yendo. */
  anterior: Trabajando | null;
};

export const claveEscena = (d: Trabajando) => `${d.clave}:${d.estado}`;

export const colaInicial = (d: Trabajando, ahora: number): Cola => ({ visible: d, entro: ahora, pendiente: null, anterior: null });

const pasarA = (c: Cola, d: Trabajando, ahora: number): Cola => ({ visible: d, entro: ahora, pendiente: null, anterior: c.visible });

/** «Te necesita», «terminó» o un error nuevo entran al instante, sin esperar al mínimo. */
const esInmediato = (c: Cola, d: Trabajando): boolean =>
  d.estado === "esperando" ||
  d.estado === "termino" ||
  (d.golpe?.tipo === "fallo" && d.golpe.id !== c.visible.golpe?.id) ||
  d.renglones.some((r) => r.k === "mal");

/** Llegan datos nuevos. De la misma escena, entran en el acto; «te necesita», «terminó», un error o con movimiento reducido también; de otra, esperan a que la visible cumpla el mínimo. */
export function recibir(c: Cola, d: Trabajando, ahora: number, sinRetener = false): Cola {
  if (claveEscena(d) === claveEscena(c.visible)) return d === c.visible && !c.pendiente ? c : { ...c, visible: d, pendiente: null };
  if (sinRetener || esInmediato(c, d) || ahora - c.entro >= MINIMO_MS) return pasarA(c, d, ahora);
  return { ...c, pendiente: d };
}

/** Cuánto falta para mostrar la pendiente (ms); `null` si no hay. */
export const falta = (c: Cola, ahora: number): number | null => (c.pendiente ? Math.max(0, MINIMO_MS - (ahora - c.entro)) : null);

export const avanzar = (c: Cola, ahora: number): Cola => (c.pendiente && ahora - c.entro >= MINIMO_MS ? pasarA(c, c.pendiente, ahora) : c);

export const olvidarAnterior = (c: Cola): Cola => (c.anterior ? { ...c, anterior: null } : c);

// ---------- el viaje del logo ----------

/** Estados donde el logo sale a trabajar en la escena (código, ojo, salida, hilos). */
export const esTrabajando = (e: EstadoTrabajo): boolean => e !== "termino" && e !== "sigue" && e !== "esperando";

/** `casa`: en la caja · `sale`: volando hacia la escena · `fuera`: trabajando · `despide`: marca que terminó · `vuelve`: volando a la caja. */
export type Fase = "casa" | "sale" | "fuera" | "despide" | "vuelve";

/** Al entrar a un chat que ya está trabajando (sin plegar), la escena aparece de una sin volar desde la caja. */
export const faseInicial = (estado: EstadoTrabajo, plegada: boolean, deEntrada: boolean): Fase => (deEntrada && !plegada && esTrabajando(estado) ? "fuera" : "casa");

/** El turno terminó, quedó en espera/sigue solo, volvió a haber trabajo o la escena se plegó: a qué fase pasa el logo. */
export function alCambiar(f: Fase, enCasa: boolean, plegada = false): Fase {
  if (plegada || enCasa) return f === "fuera" || f === "despide" ? "vuelve" : f === "sale" ? "casa" : f;
  return f === "casa" || f === "vuelve" ? "sale" : "fuera";
}

/** Llegó al final de un tramo (el vuelo o la despedida). */
export const alLlegar = (f: Fase): Fase => (f === "sale" ? "fuera" : f === "despide" ? "vuelve" : f === "vuelve" ? "casa" : f);

/** La despedida: se abre el check, da un saltito y arranca para la caja (ms desde que terminó). */
export const DESPEDIDA = { check: 120, salto: 260, sinCheck: 820, sale: 900 } as const;
export const VUELO_IDA_MS = 420;
export const VUELO_VUELTA_MS = 460;

// ---------- los renglones ----------

/** El primer renglón a la vista: con punta, la deja adentro (abajo si hace falta); sin ella, van los últimos. */
export function primerRenglon(total: number, filas: number, punta: number | null): number {
  const tope = Math.max(0, total - filas);
  return punta === null ? tope : Math.min(tope, Math.max(0, punta - filas + 1));
}

/** El renglón donde escribe: el que diga el dato; si no se sabe, el último agregado; si no hay, ninguno. */
export function puntaDe(renglones: readonly RenglonTrabajo[], punta: number | null): number | null {
  if (punta !== null && punta >= 0 && punta < renglones.length) return punta;
  const i = renglones.findLastIndex((r) => r.k === "mas");
  return i < 0 ? null : i;
}

/** Hasta dónde llega la ventana al leer el renglón `i`: el que se mira queda con uno debajo. */
export const corridaAlLeer = (i: number, total: number, filas: number) => (i < filas - 2 ? 0 : Math.max(0, Math.min(i + 1, total - 1) - filas + 1));

/** El número de línea si el texto ya lo trae (la herramienta de leer lo manda con tabulación). No se inventa. */
export function separarNumero(texto: string): { n: number | null; texto: string } {
  const m = /^\s{0,6}(\d{1,6})(?:\t|→)(.*)$/s.exec(texto);
  return m ? { n: Number(m[1]), texto: m[2]! } : { n: null, texto };
}

/** La sangría y las palabras (cada una con los espacios que la siguen), para que entren de a una. */
export function enPalabras(texto: string): { sangria: string; palabras: string[] } {
  const sangria = /^\s*/.exec(texto)![0];
  return { sangria, palabras: texto.slice(sangria.length).match(/\S+\s*/g) ?? [] };
}

/** Si esta escena tiene algo más que mostrar con «Ver más». */
export function hayMas(d: Trabajando, t: Talle): boolean {
  if (d.estado === "leyendo" || d.estado === "escribiendo" || d.estado === "corriendo") return d.renglones.length > t.cerrado - (d.estado === "corriendo" ? 1 : 0);
  if (d.estado === "buscando") return d.paginas.length > 3;
  if (d.estado === "delegando") return d.workers.length > 3;
  return false;
}

// ---------- hilos ----------

export type Punto = { x: number; y: number };

/** Los dos controles de la curva de un hilo (la misma para dibujarlo y para lo que viaja por él). */
const controles = (a: Punto, b: Punto): [Punto, Punto] => [
  { x: a.x + (b.x - a.x) * 0.55, y: a.y },
  { x: a.x + (b.x - a.x) * 0.45, y: b.y },
];

export function curva(a: Punto, b: Punto): string {
  const [c, d] = controles(a, b);
  return `M${a.x} ${a.y}C${c.x} ${c.y} ${d.x} ${d.y} ${b.x} ${b.y}`;
}

/** `n + 1` puntos de la curva, con arranque y frenada suaves. */
export function puntosDeCurva(a: Punto, b: Punto, n = 12): Punto[] {
  const [c, d] = controles(a, b);
  return Array.from({ length: n + 1 }, (_, k) => {
    const u = k / n;
    const t = u < 0.5 ? 2 * u * u : 1 - (2 - 2 * u) ** 2 / 2;
    const s = 1 - t;
    const en = (p: number, q: number, r: number, v: number) => Math.round((s ** 3 * p + 3 * s * s * t * q + 3 * s * t * t * r + t ** 3 * v) * 10) / 10;
    return { x: en(a.x, c.x, d.x, b.x), y: en(a.y, c.y, d.y, b.y) };
  });
}

/** El centro de cada una de `n` piezas de alto `paso`, juntas en el medio de `alto`. */
export const alturas = (n: number, paso: number, alto: number): number[] => Array.from({ length: n }, (_, i) => (alto - n * paso) / 2 + paso * (i + 0.5));

// ---------- el logo partido en rayos ----------

/** Dónde arranca cada rayo del logo de Claude (grados), medidos sobre su dibujo. */
const SECTORES = [6.5, 27, 48, 73, 98.5, 126, 157, 187, 229, 271.5, 297, 342];

/** El recorte (`clip-path`) de cada rayo, en % de la caja del logo (24 × 24). */
export const RAYOS: readonly string[] = SECTORES.map((a, i) => {
  const b = SECTORES[(i + 1) % SECTORES.length]! + (i === SECTORES.length - 1 ? 360 : 0);
  const p = (grados: number, r: number) => {
    const t = (grados * Math.PI) / 180;
    const pct = (v: number) => `${((v / 24) * 100).toFixed(1)}%`;
    return `${pct(12 + r * Math.cos(t))} ${pct(12 + r * Math.sin(t))}`;
  };
  return `polygon(50% 50%, ${p(a - 0.4, 19)}, ${p((a + b) / 2, 21)}, ${p(b + 0.4, 19)})`;
});

// ---------- el resumen y el reloj ----------

export type Cuenta = { que: "lineas" | "archivos" | "comandos" | "workers"; n: number; en?: number };

/** Qué se cuenta al terminar: sólo lo que pasó. Los archivos se dicen junto con las líneas, o solos si no hay líneas. */
export function cuentas(r: Trabajando["resumen"]): Cuenta[] {
  if (!r) return [];
  const salen: Cuenta[] = [];
  if (r.lineas > 0) salen.push({ que: "lineas", n: r.lineas, ...(r.archivos > 1 ? { en: r.archivos } : {}) });
  else if (r.archivos > 0) salen.push({ que: "archivos", n: r.archivos });
  if (r.comandos > 0) salen.push({ que: "comandos", n: r.comandos });
  if (r.workers > 0) salen.push({ que: "workers", n: r.workers });
  return salen;
}

export function mmss(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** La onda de los rayos: cuánto está abierto cada uno (0 a 1) en los cuatro momentos de la vuelta (`--o0` a `--o3`, los usa `lt-rayo`).
 *  Todos arrancan juntos y la diferencia va en los valores: con un `animation-delay` por rayo, Chromium recalculaba estilos 57 veces
 *  por segundo en vez de 13 (scripts/prueba-reposo.mjs). */
export const ondaDeRayo = (i: number): Record<string, number> =>
  Object.fromEntries(["--o0", "--o1", "--o2", "--o3"].map((o, k) => [o, +((1 - Math.cos(2 * Math.PI * (i / RAYOS.length + k / 4))) / 2).toFixed(3)]));
