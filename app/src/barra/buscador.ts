// Buscar en la lista de chats: la letra se pinta al toque y el filtro corre cuando se deja de teclear un instante, así una tecla nunca espera
// al filtro de la anterior. Y los resultados se dibujan por tandas: primero los que entran a la vista, enseguida el resto. Sin React: lo prueba
// tests/buscar-inmediato.test.ts.

/** Lo que se espera desde la última tecla para filtrar. */
export const ESPERA_FILTRO_MS = 90;
/** Al vaciar el campo no hay más letras que esperar: la lista entera vuelve apenas se pintó el campo vacío. */
export const ESPERA_VACIO_MS = 20;
/** Cuántas ramas (chats) se dibujan de entrada y cuántas se suman por tanda. */
export const TANDA = 24;
export const ESPERA_TANDA_MS = 60;

type Reloj = { poner: (f: () => void, ms: number) => unknown; sacar: (id: unknown) => void };
const RELOJ: Reloj = { poner: (f, ms) => setTimeout(f, ms), sacar: (id) => clearTimeout(id as ReturnType<typeof setTimeout>) };

export type Buscador = ReturnType<typeof crearBuscador>;

/** `filtrar(q, ya)`: `ya` pide que quede aplicado antes de volver (una flecha, Enter, borrar todo). */
export function crearBuscador(filtrar: (q: string, ya: boolean) => void, reloj: Reloj = RELOJ) {
  let texto = "";
  let pendiente: unknown = null;
  const oyentes = new Set<() => void>();
  const soltar = () => {
    if (pendiente !== null) reloj.sacar(pendiente);
    pendiente = null;
  };
  const poner = (q: string) => {
    texto = q;
    for (const f of oyentes) f();
  };
  return {
    /** Lo escrito en el campo (puede ir por delante de lo filtrado). */
    leer: () => texto,
    suscribir: (f: () => void) => {
      oyentes.add(f);
      return () => void oyentes.delete(f);
    },
    escribir(q: string) {
      soltar();
      poner(q);
      pendiente = reloj.poner(() => {
        pendiente = null;
        filtrar(texto, false);
      }, q.trim() ? ESPERA_FILTRO_MS : ESPERA_VACIO_MS);
    },
    /** Lo cambia desde afuera del campo (Esc, una captura): texto y filtro juntos. */
    fijar(q: string) {
      soltar();
      poner(q);
      filtrar(q, true);
    },
    /** Si falta filtrar lo último escrito, lo filtra ya: las teclas que recorren la lista actúan sobre lo que dice el campo. */
    alDia() {
      if (pendiente === null) return;
      soltar();
      filtrar(texto, true);
    },
    soltar,
  };
}

/** Cuántas ramas de cada carpeta entran en las primeras `tope`, en orden: `Infinity` si entra entera, 0 si todavía no se dibuja. */
export function repartirTope(ramas: readonly number[], tope: number): number[] {
  let quedan = tope;
  return ramas.map((n) => {
    if (quedan <= 0) return 0;
    const van = n <= quedan ? Infinity : quedan;
    quedan -= Math.max(1, n);
    return van;
  });
}
