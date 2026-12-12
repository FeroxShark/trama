// Lo puro del dictado de Privado: el estado del botón, la clave de su etiqueta, el mensaje de un fallo del puente
// y cómo se une lo dictado al borrador. Sin React ni puente: lo prueba tests/privado-dictado-vista.test.ts.

/** Lo que muestra el botón: listo para grabar, grabando o transcribiendo lo grabado. */
export type EstadoDictado = "reposo" | "grabando" | "transcribiendo";

/** La clave i18n de la etiqueta del botón según su estado. */
export function claveEtiqueta(estado: EstadoDictado) {
  if (estado === "grabando") return "privado.dictado.parar" as const;
  if (estado === "transcribiendo") return "privado.dictado.transcribiendo" as const;
  return "privado.dictado.dictar" as const;
}

/** El código de error que devuelve `privado:transcribir` → la clave del mensaje. Lo que no se conoce cae en el genérico. */
export function claveError(codigo: string) {
  if (codigo === "dictado") return "privado.dictado.error.dictado" as const;
  if (codigo === "falta") return "privado.dictado.error.falta" as const;
  if (codigo === "cerrada") return "privado.dictado.error.cerrada" as const;
  return "privado.dictado.error.generico" as const;
}

/** Lo dictado al final del borrador: con un espacio entre los dos si el borrador no termina en blanco. Lo dictado vacío no suma nada. */
export function unirDictado(borrador: string, dictado: string): string {
  const d = dictado.trim();
  if (!d) return borrador;
  if (!borrador || /\s$/.test(borrador)) return borrador + d;
  return `${borrador} ${d}`;
}
