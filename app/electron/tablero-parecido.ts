// Cuándo dos items del tablero dicen lo mismo, mirado en local y sin ningún modelo. Lo usan `tablero agregar` (cli/tablero.ts, para no
// anotar dos veces lo mismo) y el repaso de ideas de la ventana (src/datos/tablero-repaso.ts, para contestar juntas las parecidas).
// Puro y sin imports: corre igual en Node y en la ventana. `motor/bin/tablero` lleva la misma regla en Python (la paridad los compara).

const VACIAS = new Set(["a", "al", "con", "de", "del", "el", "en", "es", "la", "las", "lo", "los", "o", "para", "por", "que", "se", "si", "sin", "su", "sus", "un", "una", "unas", "unos", "y", "ya"]);

/** Minúsculas, sin tildes ni signos, con un solo espacio entre palabras. Las versiones quedan: «Probar v0.3.4» no es «Probar v0.3.5». */
export const normal = (t: string): string =>
  t
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/** El mismo texto salvo mayúsculas, tildes, signos y espacios. Sin ninguna letra ni número no se puede saber: no. */
export function titulosIguales(a: string, b: string): boolean {
  const na = normal(a);
  return na !== "" && na === normal(b);
}

/** Las palabras que dicen algo de un título. */
export const palabras = (t: string): Set<string> => new Set(normal(t).split(" ").filter((w) => w && !VACIAS.has(w)));

/** Se parecen con tres palabras en común o más, si son la mitad de las de los dos juntos o casi todas las del más corto. */
export const COMUNES_MIN = 3;
export const PARECIDO_MIN = 0.5;
export const CONTENIDO_MIN = 0.75;

export function sonParecidas(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  let comunes = 0;
  for (const w of a) if (b.has(w)) comunes++;
  return comunes >= COMUNES_MIN && (comunes / (a.size + b.size - comunes) >= PARECIDO_MIN || comunes / Math.min(a.size, b.size) >= CONTENIDO_MIN);
}
