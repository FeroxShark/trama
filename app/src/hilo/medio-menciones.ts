// Un agente también nombra un audio o un video como ruta entre comillas invertidas («- **A:** `/ruta/musica_A.mp4`»). Acá se
// decide debajo de qué renglón, punto de lista o tabla va su reproductor, y con qué descripción: lo que dice ese renglón. Cada
// archivo una sola vez por mensaje; lo que ya va con `![…](…)`, los bloques de código y las citas no cuentan. Puro: lo pinta Texto.tsx.
import { nombreDe } from "../../electron/imagen-ruta.ts";
import { trozos, type Bloque, type Lista } from "../../electron/markdown.ts";
import { rutaMedio } from "../../electron/medio-ruta.ts";

export type Mencion = { ruta: string; alt: string };
/** Por el objeto del renglón (párrafo, título o tabla) o del punto de lista: son los mismos que pinta Texto.tsx. */
export type Menciones = ReadonlyMap<object, readonly Mencion[]>;
export const SIN_MENCIONES: Menciones = new Map();

type Hallado = { rutas: string[]; dibujadas: string[] };

/** Las rutas de audio y video de un renglón: las de código y las que ya se dibujan con `![…](…)`. */
function mirar(texto: string, en: Hallado = { rutas: [], dibujadas: [] }): Hallado {
  for (const t of trozos(texto)) {
    if (t.tipo === "code") {
      const r = rutaMedio(t.texto);
      if (r) en.rutas.push(r.ruta);
    } else if (t.tipo === "img") {
      const r = rutaMedio(t.url);
      if (r) en.dibujadas.push(r.ruta);
    } else if (t.tipo === "b" || t.tipo === "i" || t.tipo === "s") mirar(t.texto, en);
  }
  return en;
}

const BORDES = /^[\s:;,.·—–\-|()>→]+|[\s:;,·—–\-|(<→]+$/g;

/** El renglón sin marcas de formato; la ruta nombrada sale (al medio de una frase queda el nombre del archivo). */
function descripcion(renglon: string, ruta: string): string {
  const limpio = renglon
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\*\*|__|~~|(?<![\w/])[*_]|[*_](?![\w/])/g, "");
  const [antes = "", ...resto] = limpio.split(`\`${ruta}\``);
  const a = antes.replace(/`/g, "").replace(BORDES, "").trim();
  const d = resto.join("").replace(/`/g, "").replace(BORDES, "").trim();
  return a && d ? `${a} ${nombreDe(ruta)} ${d}` : a || d;
}

/** La descripción según el renglón de `texto` que nombra `ruta`; si ahí no hay más que la ruta, el renglón de arriba. */
function altDe(texto: string, ruta: string): string {
  const renglones = texto.split("\n");
  const i = renglones.findIndex((r) => r.includes(ruta));
  if (i < 0) return "";
  return descripcion(renglones[i]!, ruta) || (i ? descripcion(renglones[i - 1]!, ruta) : "");
}

export function mencionesDeMedio(bs: readonly Bloque[]): Menciones {
  const unidades: { de: object; renglones: string[] }[] = [];
  const lista = (l: Lista) => {
    for (const x of l.items) {
      unidades.push({ de: x, renglones: [x.texto] });
      if (x.bloques) recorrer(x.bloques);
      if (x.sub) lista(x.sub);
    }
  };
  const recorrer = (lo: readonly Bloque[]) => {
    for (const b of lo) {
      if (b.tipo === "p" || b.tipo === "h") unidades.push({ de: b, renglones: [b.texto] });
      else if (b.tipo === "ol" || b.tipo === "ul") lista(b);
      else if (b.tipo === "tabla") unidades.push({ de: b, renglones: [b.cabeza, ...b.filas].map((f) => f.join(" · ")) });
    }
  };
  recorrer(bs);
  const hallados = unidades.map((u) => u.renglones.map((r) => mirar(r)));
  const vistas = new Set(hallados.flat().flatMap((h) => h.dibujadas));
  const por = new Map<object, Mencion[]>();
  unidades.forEach((u, i) => {
    hallados[i]!.forEach((h, k) => {
      for (const ruta of h.rutas) {
        if (vistas.has(ruta)) continue;
        vistas.add(ruta);
        por.set(u.de, [...(por.get(u.de) ?? []), { ruta, alt: altDe(u.renglones[k]!, ruta) }]);
      }
    });
  });
  return por.size ? por : SIN_MENCIONES;
}
