// Ajustes > Privado: lo puro de la sección. La validación de los minutos de bloqueo y de la frase nueva, y las opciones del modelo
// local (el mismo origen que la categoría Locales: los locales declarados). Sin React ni puente: lo prueba
// tests/ajustes-privado.test.ts. La vista está en AjustesPrivado.tsx.

export const MINUTOS_MIN = 1;
export const MINUTOS_MAX = 120;
export const MINUTOS_DEF = 15;

/** Lo mismo que valida el main (electron/privado/boveda.ts): entre 12 y 1024 caracteres, en una sola línea. */
export const FRASE_MIN = 12;
export const FRASE_MAX = 1024;

/** Los minutos que escribió quien usa el campo, si son un entero de 1 a 120 (los espacios alrededor no cuentan); si no, `null`. */
export function minutosValidos(texto: string): number | null {
  const s = texto.trim();
  if (!/^\d{1,3}$/.test(s)) return null;
  const n = Number(s);
  return n >= MINUTOS_MIN && n <= MINUTOS_MAX ? n : null;
}

export type ErrorFrase = "corta" | "larga" | "salto";

/** Qué le falta a la frase nueva para valer; `null` si vale. */
export function errorFraseNueva(frase: string): ErrorFrase | null {
  if (frase.length < FRASE_MIN) return "corta";
  if (frase.length > FRASE_MAX) return "larga";
  if (/[\r\n\u2028\u2029]/.test(frase)) return "salto";
  return null;
}

/** La repetida no coincide con la nueva (sólo se dice cuando ya se escribió algo en la repetida). */
export function frasesDistintas(nueva: string, repetida: string): boolean {
  return repetida.length > 0 && nueva !== repetida;
}

/**
 * Se puede mandar el cambio: hay carpeta, está bloqueada (si no, el main lo rechaza con «abierta»), la frase actual no está
 * vacía, la nueva vale y la repetida es igual a ella.
 */
export function puedeCambiarFrase(x: { existe: boolean; abierta: boolean; vieja: string; nueva: string; repetida: string }): boolean {
  return x.existe && !x.abierta && x.vieja.length > 0 && errorFraseNueva(x.nueva) === null && x.nueva === x.repetida;
}

/** Una opción del selector de modelo local: `id` vacío es «El primero disponible» (que se guarda como `null`). */
export type OpcionLocal = { id: string; nombre: string; desc: string };

/**
 * Los locales declarados más «El primero disponible». Si lo guardado ya no está entre los locales (se quitó), se lo ofrece igual,
 * marcado, para que el selector no quede mostrando otra cosa de la que rige.
 */
export function opcionesLocal(locales: readonly { id: string; nombre: string }[], elegido: string | null, etiquetas: { primero: string; noEsta: string }): OpcionLocal[] {
  const lista: OpcionLocal[] = [{ id: "", nombre: etiquetas.primero, desc: "" }, ...locales.map((l) => ({ id: l.id, nombre: l.nombre, desc: "" }))];
  if (elegido && !locales.some((l) => l.id === elegido)) lista.push({ id: elegido, nombre: elegido, desc: etiquetas.noEsta });
  return lista;
}

/** Del valor del selector al que se guarda: `""` (el primero disponible) es `null`. */
export const localDe = (id: string): string | null => (id === "" ? null : id);

/** Del valor guardado al del selector. */
export const idDeLocal = (local: string | null): string => local ?? "";
