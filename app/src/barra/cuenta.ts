/** Una cuenta a la vista en la barra: desde 100 dice «99+», así no empuja a lo que tiene al lado. El nombre accesible lleva el número entero. */
export const cuentaCorta = (n: number): string => (n > 99 ? "99+" : String(n));
