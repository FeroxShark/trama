// «De mano en mano», sin React ni DOM: qué viaja, de dónde a dónde y cuándo. La dibuja ./manos.ts; la prueba `tests/manos.test.ts`.
import type { Trabajando } from "./trabajando-tipos.ts";
import type { Fase } from "./logo-trabaja-logica.ts";

/** Ningún vuelo dura más de esto (ms). */
export const TOPE_MS = 1000;
/** Un envío que en este tiempo no encontró al logo (no hubo escena) ya no vuela. */
export const VENCE_MS = 800;
const TOPE_COPIA = 60;

/** La copia corta de lo mandado: su primer renglón. Sin texto (sólo imágenes), `null`: la vista pone su palabra. */
export function copiaCorta(texto: string): string | null {
  const s = (texto.split("\n").find((r) => r.trim()) ?? "").replace(/\s+/g, " ").trim();
  if (!s) return null;
  return s.length > TOPE_COPIA ? `${s.slice(0, TOPE_COPIA - 1).trimEnd()}…` : s;
}

/**
 * Adónde entra la copia del mensaje, según dónde está el logo de verdad. Con el teclado, el que trabaja arriba en la cabecera;
 * plegada, su renglón; desplegada, donde va a estar en la escena (si está saliendo, donde va a aterrizar); `null`: todavía no
 * salió de la caja, se espera.
 */
export function destinoDelMensaje(x: { teclado: boolean; hayCabecera: boolean; plegada: boolean; post: boolean; fase: Fase; deOtro: boolean }): "cabecera" | "renglon" | "escena" | null {
  if (x.teclado && x.hayCabecera) return "cabecera";
  if (x.plegada || x.post) return "renglon";
  if (x.deOtro || x.fase === "sale" || x.fase === "fuera") return "escena";
  return null;
}

/** Lo que mide el viaje: el de la escena llega cuando aterriza el logo. */
export const duracion = (destino: "cabecera" | "renglon" | "escena", vueloDelLogo: number) => Math.min(TOPE_MS, destino === "escena" ? vueloDelLogo + 60 : 460);

/** Un arco de `de` a `a` en `n` pasos: la curva sube (o se abre) antes de llegar. */
export function arco(de: { x: number; y: number }, a: { x: number; y: number }, n = 8): { x: number; y: number; u: number }[] {
  const c = { x: de.x + (a.x - de.x) * 0.25, y: Math.min(de.y, a.y) - Math.abs(a.y - de.y) * 0.12 - 16 };
  return Array.from({ length: n + 1 }, (_, i) => {
    const u = i / n;
    const v = 1 - u;
    return { x: v * v * de.x + 2 * v * u * c.x + u * u * a.x, y: v * v * de.y + 2 * v * u * c.y + u * u * a.y, u };
  });
}

/**
 * El archivo que se terminó de escribir al pasar de una escena a la otra, para que su renglón vaya al hilo de pasos; `null` si no
 * hay nada que llevar: sigue escribiendo el mismo, quedó esperando permiso (todavía no se escribió) o la escritura falló.
 */
export function seGuardo(antes: Trabajando, ahora: Trabajando): { id: string; archivo: string } | null {
  if (antes.estado !== "escribiendo" || !antes.renglones.length || !antes.que) return null;
  if (ahora.clave === antes.clave || ahora.estado === "esperando") return null;
  const id = antes.clave.slice(antes.clave.indexOf(":") + 1);
  if (ahora.golpe?.tipo === "fallo" && ahora.golpe.id === id) return null;
  return { id, archivo: antes.que };
}
