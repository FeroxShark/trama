// Qué contar de un `pa` o un `tablero` que terminó mal: lo que dijo por stderr, sin el ruido de Node. Una sola función para pa.ts,
// paneles.ts y tablero.ts. Lo prueba tests/pa-error.test.ts.

/** Lo último que imprime Node cuando se cae: no dice nada de qué pasó. */
const VERSION_NODE = /^Node\.js v\d/;
const RENGLON_ERROR = /^(?:Uncaught )?[A-Za-z]*Error(?: \[[A-Z0-9_]+\])?(?::|$)/;
/**
 * Lo que dijo `programa` por stderr, para mostrar. Si Node se
 * cayó, el renglón del error; si no, los dos últimos renglones. `""`: no dijo nada.
 */
export function dichoPorStderr(stderr: string, _programa?: string): string {
  const texto = String(stderr);
  const renglones = texto.split("\n").map((r) => r.trimEnd()).filter(Boolean);
  const utiles = renglones.filter((r) => !VERSION_NODE.test(r));
  const error = utiles.length < renglones.length ? utiles.find((r) => RENGLON_ERROR.test(r)) : undefined;
  return error ?? utiles.slice(-2).join(" · ").trim();
}
