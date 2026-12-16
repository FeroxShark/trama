// Ventana translúcida: se ve el escritorio detrás de los paneles. Lo decide esta función pura al crear la ventana
// (no se puede cambiar con la ventana abierta: por eso el ajuste «se aplica al reiniciar»).
// Sin el desenfoque que pone el sistema, el texto no se lee sobre un fondo que se mueve: en Linux, por defecto sólo con
// Hyprland (que desenfoca lo que hay detrás); en Windows, desde 11 22H2 con el acrílico del sistema.
// La ventana de Windows la crea la carcasa, que no puede importar esto: repite la regla en `windows/src/vidrio.js`.

/** Windows 11 22H2: la primera compilación con `backgroundMaterial`. */
export const COMPILACION_ACRILICO = 22621;

/** `os.release()` de Windows es «10.0.22631»; sin número, 0. */
export const compilacionDe = (release: string): number => Number(release.split(".")[2]) || 0;

/** El ajuste vale (se muestra) en esta plataforma. */
export const soportaVidrio = (plataforma: NodeJS.Platform, compilacion = 0): boolean =>
  plataforma === "linux" || (plataforma === "win32" && compilacion >= COMPILACION_ACRILICO);

/** Hyprland a la vista en el entorno (lo exporta la sesión; un proceso relanzado sin sesión gráfica no lo trae). */
export const hayHyprland = (env: NodeJS.ProcessEnv): boolean => !!env.HYPRLAND_INSTANCE_SIGNATURE;

/** El valor que vale cuando la persona no eligió nada. */
export const vidrioPorDefecto = (plataforma: NodeJS.Platform, env: NodeJS.ProcessEnv, compilacion = 0): boolean =>
  soportaVidrio(plataforma, compilacion) && (plataforma === "win32" || hayHyprland(env));

/** ¿Se crea la ventana translúcida? `ajuste`: lo guardado (`undefined` = sin elegir). `efectos`: `false` con «Efectos de transparencia» apagado (Windows). */
export function ventanaTranslucida(o: { plataforma: NodeJS.Platform; env: NodeJS.ProcessEnv; ajuste?: boolean | null; compilacion?: number; efectos?: boolean }): boolean {
  if (!soportaVidrio(o.plataforma, o.compilacion) || o.efectos === false) return false;
  return typeof o.ajuste === "boolean" ? o.ajuste : vidrioPorDefecto(o.plataforma, o.env, o.compilacion);
}

/** Las opciones del BrowserWindow de Linux (main.ts) que cambian con el vidrio: vacías (y el fondo de siempre) cuando la ventana es opaca. */
export function opcionesVidrio(translucida: boolean, opaco: string): { transparent?: true; backgroundColor: string } {
  return translucida ? { transparent: true, backgroundColor: "#00000000" } : { backgroundColor: opaco };
}
