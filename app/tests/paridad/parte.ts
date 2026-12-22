// TRAMA_PARIDAD_PARTE=<i>/<n>: la parte i (de 0 a n-1) de los casos. Pedir una que no existe (8/8, «3») o que no trae ningún caso es un
// error: antes daba verde sin correr nada.
export function casosDeLaParte<T>(casos: T[], pedido: string | undefined): T[] {
  if (!casos.length) throw new Error("paridad: ningún caso coincide con TRAMA_PARIDAD_SOLO / TRAMA_PARIDAD_HERRAMIENTA: no hay nada que correr");
  const valor = pedido?.trim();
  if (!valor) return casos;
  const m = /^(\d+)\/(\d+)$/.exec(valor);
  const [i, n] = [Number(m?.[1]), Number(m?.[2])];
  if (!m || n < 1) throw new Error(`paridad: TRAMA_PARIDAD_PARTE=${valor} no se entiende: va <parte>/<total>, por ejemplo 0/8`);
  if (i >= n) throw new Error(`paridad: la parte ${valor} no existe: las de ${n} van de 0/${n} a ${n - 1}/${n}`);
  const suyos = casos.filter((_, k) => k % n === i);
  if (!suyos.length) throw new Error(`paridad: la parte ${valor} no tiene casos (hay ${casos.length} para repartir)`);
  return suyos;
}
