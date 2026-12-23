// «Los que más usás» del menú del modelo (MenuModelo.tsx): qué pares de modelo y esfuerzo se ofrecen a un clic. Cuenta lo que se mandó desde
// esta ventana y lo que ya usan los chats de la lista; si no alcanza, completa con los de fábrica. Puro salvo `leerUsos` y `anotarUso`.
export type Combinacion = { modelo: string; effort: string };

const CLAVE = "trama:combinaciones";
const TOPE = 60;
export const claveDe = (c: Combinacion) => `${c.modelo}|${c.effort}`;

/** Las `n` más usadas que `sirve` deja pasar (modelo conectado, nivel que existe), sin repetir. Con empate, la que se vio primero. */
export function masUsadas(usos: Readonly<Record<string, number>>, chats: readonly Combinacion[], relleno: readonly Combinacion[], sirve: (c: Combinacion) => boolean, n = 4): Combinacion[] {
  const cuenta = new Map<string, { c: Combinacion; n: number }>();
  const sumar = (c: Combinacion, cuanto: number) => {
    const k = claveDe(c);
    const x = cuenta.get(k);
    if (x) x.n += cuanto;
    else cuenta.set(k, { c, n: cuanto });
  };
  for (const [k, v] of Object.entries(usos)) {
    const i = k.lastIndexOf("|");
    if (i > 0 && Number.isFinite(v) && v > 0) sumar({ modelo: k.slice(0, i), effort: k.slice(i + 1) }, v);
  }
  for (const c of chats) sumar(c, 1);
  for (const c of relleno) sumar(c, 0);
  return [...cuenta.values()].filter((x) => sirve(x.c)).sort((a, b) => b.n - a.n).slice(0, n).map((x) => x.c);
}

export function leerUsos(): Record<string, number> {
  try {
    const x: unknown = JSON.parse(localStorage.getItem(CLAVE) ?? "{}");
    return x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, number>) : {};
  } catch {
    return {};
  }
}

/** Un mensaje salió con esta combinación. Guarda sólo las más usadas. */
export function anotarUso(c: Combinacion): void {
  const u = leerUsos();
  u[claveDe(c)] = (Number(u[claveDe(c)]) || 0) + 1;
  try {
    localStorage.setItem(CLAVE, JSON.stringify(Object.fromEntries(Object.entries(u).sort((a, b) => b[1] - a[1]).slice(0, TOPE))));
  } catch {
    // Sin lugar para guardar: la lista sale de los chats.
  }
}
