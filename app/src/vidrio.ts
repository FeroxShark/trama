// Ventana translúcida en el renderer. Dos cosas distintas:
//  - `vidrioReal`: cómo se creó la ventana (la query `vidrio=si` la pone el main; index.html ya puso `data-vidrio="si"` en <html>
//    antes del primer pintado). No cambia con la ventana abierta.
//  - el ajuste: lo elegido en Ajustes (`vidrioaj=si|no`, sólo donde la sesión lo soporta: electron/vidrio.ts). Se aplica al reiniciar.
// Sin React ni DOM a la fuerza: lo prueba `node --test`.
const q = typeof location === "undefined" ? null : new URLSearchParams(location.search);

/** La ventana se creó transparente. */
export const vidrioReal = q?.get("vidrio") === "si";
/** Este sistema soporta el ajuste (si no, no se muestra). */
export const vidrioSoportado = q?.get("vidrioaj") != null;

let elegido = q?.get("vidrioaj") === "si";
const oyentes = new Set<() => void>();

export const vidrioElegido = () => elegido;

export function cambiarVidrio(si: boolean) {
  if (si === elegido) return;
  elegido = si;
  for (const f of oyentes) f();
}

export function alCambiarVidrio(f: () => void): () => void {
  oyentes.add(f);
  return () => {
    oyentes.delete(f);
  };
}
