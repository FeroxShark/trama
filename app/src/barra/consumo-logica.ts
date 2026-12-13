/**
 * ¿Se ve el panel de consumo (el de contexto, a la derecha, clases `cs-`)? Sólo con la conversación a la vista: con un panel del
 * pie abierto (Ajustes con sus conectores, Tablero, Ramas o Estadísticas) no ocupa lugar, a ningún ancho. Lo recordado
 * (`consumo`, preferencias.json) no se toca: al volver al chat queda abierto u oculto como estaba.
 */
export function consumoALaVista(consumo: boolean, panel: string | null): boolean {
  // Privado es la excepción: tiene su propio panel de contexto (ContextoPrivado.tsx).
  return consumo && (!panel || panel === "privado");
}

/**
 * ¿Hay que leer los slugs del tablero (nombre del registry → carpeta)? Con el panel «Tablero» (del pie o acoplado) y con «Misión»,
 * que muestra las preguntas del tablero: acoplado (`tableroAcoplado`) o suelto a la derecha (`consumoVista`). Sin ellos, un
 * proyecto cuyo nombre difiere de su carpeta («Atlas Web» y `atlas`) se queda sin sus preguntas.
 */
export function leeSlugsTablero(panel: string | null, tableroAcoplado: boolean, consumoVista: boolean): boolean {
  return panel === "tablero" || tableroAcoplado || consumoVista;
}
