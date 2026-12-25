// Qué archivos ve quien pide desde lejos (el celular, otra máquina): el ÚNICO lugar donde se decide. La ventana de la PC no pasa por acá.
// Se niega por defecto. Se ve: lo que no está oculto en la carpeta personal, los proyectos del registry, lo temporal y la lista corta
// de `permitidas`. Todo se decide con la ruta real (enlaces resueltos), y la lista de secretos (archivos-secretos.ts) vale encima.
import { realpath } from "node:fs/promises";
import os from "node:os";
import { carpetasDeCuentas } from "./archivos-secretos.ts";
import { registro } from "./registro.ts";
import { caminoDe, estadoHilos, estadoPa, homeDe, plataformaActual, registroProyectos, type Plataforma } from "./rutas.ts";

type Env = Record<string, string | undefined>;

export type Zona = {
  plat: Plataforma;
  home: string;
  /** Carpetas que se ven enteras (también lo oculto de adentro): la lista corta y los proyectos. Ya resueltas. */
  libres: string[];
  /** Las carpetas de archivos temporales. */
  tmps: string[];
  real: (ruta: string) => Promise<string>;
};

export type OpcionesZona = { env?: Env; home?: string; plat?: Plataforma; registry?: string; tmps?: string[]; real?: (ruta: string) => Promise<string> };

/**
 * La lista corta: lo de una carpeta oculta que igual se ve desde lejos. Planes y skills de Claude (también de las cuentas agregadas),
 * el `brain/` de Antigravity, las imágenes que genera Codex, `~/.cache`, y los datos y adjuntos de Trama y de `pa` (ahí viven los
 * worktrees de los workers). La configuración de Trama NO va: tiene claves y las carpetas enteras de las cuentas.
 */
function permitidas(env: Env, home: string, plat: Plataforma): string[] {
  const p = caminoDe(plat);
  const cuentas = carpetasDeCuentas({ env, home });
  const de = (proveedor: string, propia: (string | undefined)[], ...adentro: string[][]) =>
    [...propia, ...cuentas.filter((c) => c.proveedor === proveedor).map((c) => c.dir)].flatMap((d) => (d ? adentro.map((a) => p.join(d, ...a)) : []));
  const brain = [".gemini", "antigravity-cli", "brain"];
  return [
    ...de("claude", [p.join(home, ".claude"), env.CLAUDE_CONFIG_DIR], ["plans"], ["skills"]),
    ...de("google", [home], brain),
    ...de("chatgpt", [p.join(home, ".codex"), env.CODEX_HOME], ["generated_images"]),
    ...(env.HILOS_AGY_BRAIN ? [env.HILOS_AGY_BRAIN] : []),
    p.join(home, ".cache"),
    ...(env.XDG_CACHE_HOME ? [env.XDG_CACHE_HOME] : []),
    estadoHilos(env, home, plat),
    estadoPa(env, home, plat),
  ];
}

/** La forma en que se comparan dos rutas. En Windows y macOS no importan las mayúsculas. */
function comparable(ruta: string, plat: Plataforma): string {
  const p = caminoDe(plat);
  const sinPrefijo = plat === "win32" ? ruta.replace(/\//g, "\\").replace(/^\\\\\?\\UNC\\/i, "\\\\").replace(/^\\\\\?\\/, "") : ruta;
  const n = p.normalize(sinPrefijo);
  const sinFinal = n.length > 1 && n.endsWith(p.sep) ? n.slice(0, -1) : n;
  return plat === "linux" ? sinFinal : sinFinal.toLowerCase();
}

/** Las partes de `ruta` adentro de `base` (vacío si es la misma), o `null` si está afuera. Las dos ya comparables. */
function dentro(ruta: string, base: string, sep: string): string[] | null {
  if (ruta === base) return [];
  const raiz = base.endsWith(sep) ? base : base + sep;
  return ruta.startsWith(raiz) ? ruta.slice(raiz.length).split(sep) : null;
}

/** ¿Se ve desde lejos? `real` es una ruta absoluta ya resuelta. */
export function enZona(real: string, z: Zona): boolean {
  const p = caminoDe(z.plat);
  if (!p.isAbsolute(real)) return false;
  const ruta = comparable(real, z.plat);
  // Un flujo alternativo de NTFS (`a.txt:otro`).
  if (z.plat === "win32" && ruta.slice(2).includes(":")) return false;
  const en = (base: string) => dentro(ruta, comparable(base, z.plat), p.sep);
  if (z.libres.some((b) => en(b))) return true;
  const casa = en(z.home);
  if (casa) {
    // Lo temporal de Windows está adentro de la carpeta personal (en AppData).
    if (z.tmps.some((t) => en(t) && dentro(comparable(t, z.plat), comparable(z.home, z.plat), p.sep))) return true;
    if (casa.some((x) => x.startsWith("."))) return false;
    // Ocultas sin punto: las de cada sistema.
    return !(z.plat === "win32" && casa[0] === "appdata") && !(z.plat === "darwin" && casa[0] === "library");
  }
  return z.tmps.some((t) => en(t));
}

/** La ruta real; si no está, la de lo que sí está con el resto pegado. */
async function realDe(ruta: string, z: Pick<Zona, "plat" | "real">): Promise<string> {
  const p = caminoDe(z.plat);
  try {
    return await z.real(ruta);
  } catch {
    const padre = p.dirname(ruta);
    return padre === ruta ? ruta : p.join(await realDe(padre, z), p.basename(ruta));
  }
}

/** ¿Lo que hay en `ruta` (absoluta; esté o no) se ve desde lejos? */
export async function seVeDeLejos(ruta: string, z: Zona): Promise<boolean> {
  const p = caminoDe(z.plat);
  if (!p.isAbsolute(ruta)) return false;
  // Una ruta de red ajena ni se toca: resolverla ya manda las credenciales de Windows a ese servidor.
  if (z.plat === "win32" && /^[\\/]{2}(?![?.][\\/][A-Za-z]:)/.test(ruta) && !enZona(ruta, z)) return false;
  return enZona(await realDe(p.normalize(ruta), z), z);
}

/** La zona de ahora (las cuentas y los proyectos cambian). */
export async function zonaRemota(o: OpcionesZona = {}): Promise<Zona> {
  const env = o.env ?? process.env;
  const plat = o.plat ?? plataformaActual();
  const home = o.home ?? homeDe(env, plat);
  const real = o.real ?? ((r: string) => realpath(r));
  const sep = caminoDe(plat).sep;
  const resolver = (r: string) => realDe(r, { plat, real });
  const casa = await resolver(home);
  // Una raíz que contiene a la carpeta personal (o es ella) abriría todo: no cuenta.
  const abarca = (r: string) => dentro(comparable(casa, plat), comparable(r, plat), sep) !== null;
  const raices = async (l: string[]) => (await Promise.all(l.map(resolver))).filter((r) => !abarca(r));
  const proyectos = (await registro(o.registry ?? registroProyectos(env, home, plat))).map((x) => x.ruta);
  return {
    plat,
    home: casa,
    libres: await raices([...permitidas(env, home, plat), ...proyectos]),
    tmps: await raices(o.tmps ?? [os.tmpdir(), ...(plat === "win32" ? [] : ["/tmp"])]),
    real,
  };
}
