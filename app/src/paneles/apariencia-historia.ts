// Deshacer y «mantené: antes» de Ajustes > Apariencia. Puro (lo prueba tests/apariencia-historia.test.ts). Vive mientras la app
// esté abierta: salir de la pantalla (o el Atrás del teléfono) no la borra; «Listo» sí.
export function crearHistoria<T>(ventana = 1000, reloj: () => number = Date.now) {
  let pila: T[] = [];
  let primero: T | null = null;
  let ultimo = { que: "", cuando: 0 };
  const oyentes = new Set<() => void>();
  const avisar = () => {
    for (const f of oyentes) f();
  };
  return {
    /** Guarda lo que había ANTES de un cambio; los cambios seguidos del mismo control cuentan como uno. */
    anotar(que: string, antes: T) {
      const cuando = reloj();
      const seguido = que === ultimo.que && cuando - ultimo.cuando < ventana;
      ultimo = { que, cuando };
      if (seguido) return;
      primero ??= antes;
      pila.push(antes);
      if (pila.length > 50) pila.shift();
      avisar();
    },
    deshacer(): T | null {
      const x = pila.pop() ?? null;
      if (!pila.length) primero = null;
      ultimo = { que: "", cuando: 0 };
      avisar();
      return x;
    },
    /** Cómo estaba antes del primer cambio. */
    inicio: () => primero,
    pasos: () => pila.length,
    borrar() {
      pila = [];
      primero = null;
      ultimo = { que: "", cuando: 0 };
      avisar();
    },
    suscribir(f: () => void) {
      oyentes.add(f);
      return () => void oyentes.delete(f);
    },
  };
}
