// El nivel que de verdad usa el modelo para un esfuerzo guardado: el aceptado más cercano y, en empate, el mayor. Es
// `effortLocal` (electron/lider-arma.ts), copiado porque la vista no carga código del main (privado-modos.test.ts controla
// que sigan iguales). Puro.
const ESCALA: readonly string[] = ["minimal", "low", "medium", "high", "xhigh", "max"];

export function effortCercano(effort: string, niveles?: readonly string[]): string {
  if (!niveles?.length || niveles.includes(effort)) return effort;
  const idx = ESCALA.indexOf(effort);
  if (idx < 0) return effort;
  const orden = niveles.filter((n) => ESCALA.includes(n))
    .sort((a, b) => Math.abs(ESCALA.indexOf(a) - idx) - Math.abs(ESCALA.indexOf(b) - idx) || ESCALA.indexOf(b) - ESCALA.indexOf(a));
  return orden[0] ?? effort;
}
