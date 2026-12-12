// Lógica pura de la entrada «Privado» de la barra: cuándo aparece su botón, qué texto dice, y qué se anota
// para «Volver como estaba» y para «Reportar un bug» cuando la bóveda está abierta. Sin imports: se prueba sola.

/** El botón del pie sólo existe donde Privado anda (Linux, con su estado `disponible`). */
export function mostrarBotonPrivado(estado: { disponible: boolean } | null | undefined): boolean {
  return estado?.disponible === true;
}

/** El texto del botón (aria-label y tooltip): siempre con la palabra, además del ícono. */
export function claveBotonPrivado(abierta: boolean): "privado.pie.abierto" | "privado.pie.bloqueado" {
  return abierta ? "privado.pie.abierto" : "privado.pie.bloqueado";
}

/** «Volver como estaba» no guarda el panel Privado: vuelve como si no hubiera panel abierto. */
export function panelParaVolver(panel: string | null): string | null {
  return panel === "privado" ? null : panel;
}

/** «Reportar un bug» no saca captura con la bóveda abierta (la captura se llevaría el chat privado). */
export function puedeReportar(privadoAbierta: boolean): boolean {
  return !privadoAbierta;
}
