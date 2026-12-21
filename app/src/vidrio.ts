// Ventana translúcida en el renderer. Dos cosas distintas:
//  - `vidrioReal`: cómo se creó la ventana (en Linux la query `vidrio=si` que pone el main; en Windows `carcasa.vidrio`, del preload;
//    index.html ya puso `data-vidrio="si"` en <html> antes del primer pintado). No cambia con la ventana abierta. Un navegador o
//    el celular no tienen ni una ni otra: siempre opacos.
//  - el ajuste: lo elegido en Ajustes (`vidrioaj=si|no`, sólo donde el sistema lo soporta: electron/vidrio.ts). Se aplica al reiniciar.
// Sin React ni DOM a la fuerza: lo prueba `node --test`.

export type VidrioCarcasa = { real: boolean; soportado: boolean };

/** Lo que la página sabe: la query y, sólo en la ventana de Windows, lo que dice la carcasa. */
export function estadoVidrio(q: URLSearchParams | null, carcasa?: VidrioCarcasa, plataformaCarcasa?: string) {
  const real = q?.get("vidrio") === "si" || carcasa?.real === true;
  const enWindows = q?.get("plataforma") === "win32";
  return {
    real,
    soportado: q?.get("vidrioaj") != null && carcasa?.soportado !== false,
    /** El motor corre en Windows: cerrar la ventana no alcanza para reiniciar (queda en la bandeja). */
    enWindows,
    /** La ventana usa el acrílico nativo de Windows 11 (tintes propios en tokens.css, sin tocar Linux). */
    acrilico: real && (plataformaCarcasa === "win32" || enWindows),
  };
}

const q = typeof location === "undefined" ? null : new URLSearchParams(location.search);
const carcasaGlobal = typeof window === "undefined" ? undefined : (window as unknown as { carcasa?: { vidrio?: VidrioCarcasa; plataforma?: string } }).carcasa;
const estado = estadoVidrio(q, carcasaGlobal?.vidrio, carcasaGlobal?.plataforma);

/** La ventana se creó translúcida. */
export const vidrioReal = estado.real;
/** Este sistema soporta el ajuste (si no, no se muestra). */
export const vidrioSoportado = estado.soportado;
export const vidrioEnWindows = estado.enWindows;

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
