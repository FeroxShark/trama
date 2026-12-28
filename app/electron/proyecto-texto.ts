// Qué proyecto nombra un mensaje: la regla de la carpeta «Auto» (carpeta-auto.ts) y de la barra (tema.ts). Puro, sin Node: la
// ventana la usa también para decir a dónde va un pedido del Recorrido antes de mandarlo. Lo prueban tests/tema.test.ts y
// tests/carpeta-auto.test.ts.
import { separarAdjuntos } from "./adjunto.ts";
import type { Plataforma } from "./rutas.ts";

/** Otros nombres con que se conoce a un proyecto aunque el registry no los diga. */
export const ALIAS_DEFECTO: Record<string, string[]> = {
  "asistente-voz": ["shark"],
};

export type ProyectoTexto = { nombre: string; slug: string; ruta: string; alias?: string[]; /** El nombre para mostrar del registry (`titulo`): también cuenta como nombre del proyecto. */ titulo?: string | null };

export const escapar = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * El patrón de una ruta: los separadores valen "/" o "\" (en Windows la app las guarda con "\" y el texto puede traerlas con
 * "/", o al revés). El resto va escapado.
 */
const patronDeRuta = (ruta: string): string => ruta.split(/[\\/]/).map(escapar).join("[\\\\/]");

/**
 * La plataforma que parece tener una ruta: de Windows si tiene unidad ("C:\…") o es UNC ("\\servidor\…"); de POSIX si
 * arranca con "/"; si no, la de acá. Un transcript puede traer rutas de otra máquina: la forma de la ruta manda.
 */
export const platDeRuta = (ruta: string, plat: Plataforma): Plataforma => {
  if (/^[A-Za-z]:[\\/]/.test(ruta) || ruta.startsWith("\\\\")) return "win32";
  if (ruta.startsWith("/")) return plat === "win32" ? "linux" : plat;
  return plat;
};

/** La ruta del proyecto con "~" en vez del home, si está dentro de él (`null` si no). En Windows, sin distinguir mayúsculas. */
export const conTilde = (ruta: string, home: string, plat: Plataforma): string | null => {
  const h = home.replace(/[\\/]+$/, "");
  if (!h || ruta.length <= h.length) return null;
  const igual = plat === "win32" ? (a: string, b: string) => a.toLowerCase() === b.toLowerCase() : (a: string, b: string) => a === b;
  if (!igual(ruta.slice(0, h.length), h)) return null;
  const c = ruta[h.length];
  if (c !== "/" && !(plat === "win32" && c === "\\")) return null;
  return "~" + ruta.slice(h.length);
};

/**
 * El proyecto del que habla un mensaje: el que aparece primero, por nombre del
 * registry, slug o ruta (la real, con `~/` o por el último pedazo). Devuelve el
 * slug (la carpeta de la barra) o `null`. Un nombre suelto cuenta como palabra
 * entera ("omc" sí en "Retomá omc v2", no en "nomcito").
 */
const DETERMINANTE_PREVIO = new RegExp("(?:^|\\s)(?:el|la|los|las|un|una|unos|unas|al|del|su|sus|mi|mis|tu|tus|nuestr[oa]s?|vuestr[oa]s?|este|esta|est[oe]s|esas?|aquell[oa]s?|the|a|an|my|your|his|her|its|our|their|this|that|these|those)\\s+$", "i");
const PREFIJO_EXPLICITO = new RegExp("(?:^|\\s)(?:proyecto|repo|carpeta|project|repository)\\s+(?:de\\s+)?$", "i");
// Un proyecto que se llama como una palabra de todos los días («que me des ideas») sólo se nombra si se dice que es un
// proyecto, o con «en»; su ruta vale siempre.
const NOMBRES_COMUNES = new Set(["idea", "ideas"]);
const PREFIJO_LUGAR = new RegExp("(?:^|\\s)(?:en|in)\\s+$", "i");

type Coincidencia = {
  slug: string;
  i: number;
  largo: number;
  peso: number;
};

/** Por dónde se corta una ruta para su último pedazo: en una de Windows valen las dos barras. */
const plataformaDe = (ruta: string): RegExp => (/^[A-Za-z]:|^\\\\/.test(ruta) ? /[\\/]/ : /\//);

export const nombresDe = (p: ProyectoTexto) => {
  const alias = [...(p.alias ?? []), ...(ALIAS_DEFECTO[p.slug] ?? ALIAS_DEFECTO[p.nombre] ?? [])];
  return [...new Set([p.nombre, p.slug, p.ruta.split(plataformaDe(p.ruta)).filter(Boolean).pop() ?? "", ...(p.titulo ? [p.titulo] : []), ...alias])].filter((x) => x.length >= 2);
};

export function proyectoEnTexto(texto: string, proyectos: ProyectoTexto[], home: string, plataforma: Plataforma = "linux"): string | null {
  let mejor: Coincidencia | null = null;
  const textoLimpio = separarAdjuntos(texto).texto;
  const bajo = textoLimpio.toLowerCase();

  for (const p of proyectos) {
    const plat = platDeRuta(p.ruta, plataforma);
    const rutas = [p.ruta, conTilde(p.ruta, home, plat)].filter((x): x is string => !!x);
    const nombres = nombresDe(p);

    for (const r of rutas) {
      const re = new RegExp(patronDeRuta(r.toLowerCase()) + "(?![\\w.-])", "g");
      for (const m of bajo.matchAll(re)) {
        if (m.index === undefined) continue;
        const largo = m[0].length;
        const c: Coincidencia = { slug: p.slug, i: m.index, largo, peso: 2 };
        if (!mejor || c.peso > mejor.peso || (c.peso === mejor.peso && (c.i < mejor.i || (c.i === mejor.i && c.largo > mejor.largo)))) {
          mejor = c;
        }
      }
    }

    for (const n of nombres) {
      const re = new RegExp("(?<![\\w./-])" + escapar(n.toLowerCase()) + "(?![\\w-])", "g");
      for (const m of bajo.matchAll(re)) {
        if (m.index === undefined) continue;
        const largo = m[0].length;
        const antes = textoLimpio.slice(0, m.index);
        const original = textoLimpio.slice(m.index, m.index + largo);
        if (NOMBRES_COMUNES.has(n.toLowerCase()) && !PREFIJO_EXPLICITO.test(antes) && !PREFIJO_LUGAR.test(antes)) continue;
        const esPalabraComun = original === original.toLowerCase() && DETERMINANTE_PREVIO.test(antes) && !PREFIJO_EXPLICITO.test(antes);
        const peso = esPalabraComun ? 1 : 2;
        const c: Coincidencia = { slug: p.slug, i: m.index, largo, peso };
        if (!mejor || c.peso > mejor.peso || (c.peso === mejor.peso && (c.i < mejor.i || (c.i === mejor.i && c.largo > mejor.largo)))) {
          mejor = c;
        }
      }
    }
  }
  return mejor?.slug ?? null;
}
