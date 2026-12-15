// Ventana translúcida: se ve el escritorio detrás de los paneles. Lo decide esta función pura al crear la ventana
// (no se puede cambiar con la ventana abierta: por eso el ajuste «se aplica al reiniciar»).
// Sin el desenfoque que pone el compositor, el texto no se lee sobre un fondo que se mueve: por defecto sólo con
// Hyprland (que desenfoca lo que hay detrás). Windows (acrílico o mica) queda pendiente: ver `soportaVidrio`.

/** El ajuste vale (se muestra) en esta plataforma. En Windows todavía no: el material del sistema va en `windows/src/main.js`. */
export const soportaVidrio = (plataforma: NodeJS.Platform): boolean => plataforma === "linux";

/** Hyprland a la vista en el entorno (lo exporta la sesión; un proceso relanzado sin sesión gráfica no lo trae). */
export const hayHyprland = (env: NodeJS.ProcessEnv): boolean => !!env.HYPRLAND_INSTANCE_SIGNATURE;

/** El valor que vale cuando la persona no eligió nada. */
export const vidrioPorDefecto = (plataforma: NodeJS.Platform, env: NodeJS.ProcessEnv): boolean => soportaVidrio(plataforma) && hayHyprland(env);

/** ¿Se crea la ventana transparente? `ajuste`: lo guardado (`undefined` = sin elegir). Sin soporte en la plataforma, nunca. */
export function ventanaTranslucida(o: { plataforma: NodeJS.Platform; env: NodeJS.ProcessEnv; ajuste?: boolean | null }): boolean {
  if (!soportaVidrio(o.plataforma)) return false;
  return typeof o.ajuste === "boolean" ? o.ajuste : vidrioPorDefecto(o.plataforma, o.env);
}

/** Las opciones del BrowserWindow que cambian con el vidrio: vacías (y el fondo de siempre) cuando la ventana es opaca. */
export function opcionesVidrio(translucida: boolean, opaco: string): { transparent?: true; backgroundColor: string } {
  return translucida ? { transparent: true, backgroundColor: "#00000000" } : { backgroundColor: opaco };
}
