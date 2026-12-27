// Una sola medida de cuadros por segundo puede salir baja en un runner cargado y volver a 60 Hz al repetir la vista.
// Si sale del rango, se repite esa vista una sola vez y sólo falla si la repetición vuelve a dar mal, mostrando las dos
// medidas (tarjeta 3412). Las demás comprobaciones del reposo siguen igual. Lo usa scripts/prueba-reposo.mjs.

/** Motivos por los que una medición sale del rango de cuadros por segundo. */
function fallosDe(fps, min, max) {
  const fallos = [];
  for (const [que, v] of [
    ["luz del canto", fps.canto_fps],
    ["spinner", fps.gira_fps],
  ])
    if (typeof v === "number" && (v < min || v > max)) fallos.push(`${que} a ${v} fps`);
  return fallos;
}

/**
 * Mide una vista y, si algún fps sale del rango, repite esa vista una sola vez.
 * `medir()` devuelve una medición con `canto_fps?`, `gira_fps` y `rafs_s`; `min` puede ser una función de la medición
 * (el piso se ajusta si rAF baja de 58 Hz) y `max` es el techo.
 * Devuelve { medidas, repeticiones, pasa, mensaje }, con el rango y todas las medidas hechas en el mensaje.
 */
export async function fpsConReintento(medir, { min, max, reintentar = true }) {
  const medidas = [await medir()];
  const piso = (m) => (typeof min === "function" ? min(m) : min);
  const fallos = (m) => fallosDe(m, piso(m), max);
  let mal = fallos(medidas[0]);
  if (reintentar && mal.length) {
    medidas.push(await medir());
    mal = fallos(medidas[1]);
  }
  const detalle = (m) =>
    [
      typeof m.canto_fps === "number" ? `luz del canto a ${m.canto_fps} fps` : "",
      `spinner a ${m.gira_fps} fps`,
      `rango ${piso(m)}-${max}, rAF ${m.rafs_s}`,
    ]
      .filter(Boolean)
      .join("; ");
  return {
    medidas,
    repeticiones: medidas.length - 1,
    pasa: mal.length === 0,
    mensaje: `${mal.length ? mal.join(" y ") : "adentro del rango"}: ${medidas.map(detalle).join(" → ")}`,
  };
}
