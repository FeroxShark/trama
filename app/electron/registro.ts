// Los proyectos del registry (`~/.config/proyectos/registry.json`, `.projects[]`).
// Aparte y sin imports locales: lo usan pa.ts y statusline.ts, y statusline ya
// importa pa (si pa importara statusline, el ciclo deja PA_STATE sin definir).
import { readFile, realpath, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { claveRuta } from "./proyectos-auto.ts";
import { dondeSeVe, esRetirado, mapaReemplazos } from "./reemplazos.ts";
import { registroProyectos } from "./rutas.ts";
import { esWorktreePa, WORKTREE_PA } from "./worktrees-pa.ts";
import { slugDeNombre } from "./slug.ts";

const rutaRegistry = () => registroProyectos();

const expandir = (p: string) => (p === "~" ? os.homedir() : p.startsWith("~/") ? path.join(os.homedir(), p.slice(2)) : p);

/** Igual que `slug_de` en `pa`: así se llama el proyecto en `pa --hilos`. */
export const slug = (ruta: string) => slugDeNombre(path.basename(ruta));

export const real = (p: string) => realpath(p).catch(() => path.resolve(p));

/** Un proyecto del registry: `nombre` es lo que entiende `pa <proyecto>` (vía `proyecto-ruta`), `slug` lo que devuelve `pa --hilos`. */
/** Alias fijos que Trama reconoce para proyectos conocidos (ej. shark para asistente-voz). */
export const ALIAS_DEFECTO: Record<string, string[]> = {
  "asistente-voz": ["shark"],
};

export type Proyecto = {
  nombre: string;
  slug: string;
  ruta: string;
  desc: string;
  /** Campo opcional `icono` (o `icon`, como ya lo trae el registry): la ruta de su logo, tal cual está escrita. */
  icono: string | null;
  /** Campo opcional `logo`: el logo elegido a mano en Ajustes > Proyectos (una imagen ya achicada en data URL, no una ruta). */
  logo: string | null;
  /** Campo opcional `titulo`: cómo se ve la carpeta en la barra (a `pa` va siempre `nombre`). */
  titulo: string | null;
  /** El `tests` del registry (lo que corre `pa --integrar --tests`); `null` si no tiene: ahí `--tests` sale 2. */
  tests: string | null;
  /** Campo `estado` del registry ("activo", "infra", "retirado"…); `null` si no lo trae. */
  estado: string | null;
  /** Alias opcionales del proyecto para reconocerlo en mensajes (campo `alias` o `aliases` en el registry, o alias fijos de Trama). */
  alias: string[];
  /** El slug del proyecto que lo reemplaza (campo `reemplazado_por` del registry, un nombre, slug o alias); `null` si no lo trae o no está en el registry. */
  reemplazadoPor: string | null;
};

/** El nombre que trae `reemplazado_por`, mientras no se resuelve a un slug (ver `registro`). */
type ConReemplazoCrudo = Proyecto & { reemplazoCrudo?: string | null };

/** La última lectura buena del registry (ver `registro`). */
let ultimoBueno: { archivo: string; proyectos: Proyecto[] } | null = null;

/**
 * Los proyectos del registry, uno por carpeta real (varios nombres para la misma
 * carpeta son alias: gana el que coincide con el slug, si no el más corto). Sin
 * home ni "/". La ruta más larga primero (proyectos anidados).
 */
export async function registro(archivo: string = rutaRegistry()): Promise<Proyecto[]> {
  let regs: {
    name?: unknown;
    path?: unknown;
    desc?: unknown;
    icono?: unknown;
    icon?: unknown;
    logo?: unknown;
    tests?: unknown;
    titulo?: unknown;
    estado?: unknown;
    reemplazado_por?: unknown;
    alias?: unknown;
    aliases?: unknown;
  }[] = [];
  try {
    regs = JSON.parse(await readFile(archivo, "utf8")).projects ?? [];
  } catch (e) {
    // Sin archivo: no hay proyectos. Pero uno bloqueado un instante (Windows, mientras `pa` o un antivirus lo pisan) o a medias
    // no es "sin proyectos": vale la última lectura buena. Si no, todos los líderes perdían su carpeta (`inferido`) hasta el próximo sondeo.
    if ((e as NodeJS.ErrnoException)?.code !== "ENOENT" && ultimoBueno?.archivo === archivo) return ultimoBueno.proyectos.map((p) => ({ ...p, alias: [...p.alias] }));
  }
  const casa = await real(os.homedir());
  const porRuta = new Map<string, ConReemplazoCrudo>();
  for (const r of regs) {
    if (typeof r.path !== "string" || typeof r.name !== "string" || !r.name) continue;
    const ruta = await real(expandir(r.path));
    // Un worktree de `pa` que un registry viejo trae anotado no es un proyecto.
    if (claveRuta(ruta) === claveRuta(casa) || ruta === "/" || esWorktreePa(ruta)) continue;
    const icono = [r.icono, r.icon].find((x): x is string => typeof x === "string" && x !== "") ?? null;
    const logo = typeof r.logo === "string" && r.logo.startsWith("data:image/") ? r.logo : null;
    const tests = typeof r.tests === "string" && r.tests.trim() ? r.tests : null;
    const titulo = typeof r.titulo === "string" && r.titulo.trim() ? r.titulo.trim() : null;
    const estado = typeof r.estado === "string" && r.estado.trim() ? r.estado.trim().toLowerCase() : null;
    const rawAlias = [
      ...(Array.isArray(r.alias) ? r.alias : typeof r.alias === "string" ? [r.alias] : []),
      ...(Array.isArray(r.aliases) ? r.aliases : typeof r.aliases === "string" ? [r.aliases] : []),
    ];
    const aliasPropios = rawAlias.filter((x): x is string => typeof x === "string" && x.trim().length > 0).map((x) => x.trim());
    const s = slug(ruta);
    const defecto = ALIAS_DEFECTO[s] ?? ALIAS_DEFECTO[r.name] ?? [];
    const reemplazoCrudo = typeof r.reemplazado_por === "string" && r.reemplazado_por.trim() ? r.reemplazado_por.trim() : null;
    const p: ConReemplazoCrudo = {
      reemplazoCrudo,
      reemplazadoPor: null,
      nombre: r.name,
      slug: s,
      ruta,
      desc: typeof r.desc === "string" ? r.desc : "",
      icono,
      logo,
      tests,
      titulo,
      estado,
      alias: [...new Set([...aliasPropios, ...defecto])],
    };
    const clave = claveRuta(ruta);
    const ya = porRuta.get(clave);
    const peso = (x: Proyecto) => (x.nombre.toLowerCase() === x.slug ? 0 : 1000) + x.nombre.length;
    if (!ya || peso(p) < peso(ya)) {
      const aliasCombinados = [...new Set([...(ya?.alias ?? []), ...p.alias, ...(ya && ya.nombre !== p.nombre ? [ya.nombre] : [])])];
      porRuta.set(clave, {
        ...p,
        icono: p.icono ?? ya?.icono ?? null,
        logo: p.logo ?? ya?.logo ?? null,
        tests: p.tests ?? ya?.tests ?? null,
        titulo: p.titulo ?? ya?.titulo ?? null,
        estado: p.estado ?? ya?.estado ?? null,
        reemplazoCrudo: p.reemplazoCrudo ?? ya?.reemplazoCrudo ?? null,
        alias: aliasCombinados.filter((a) => a !== p.nombre),
      });
    } else {
      if (!ya.icono && icono) ya.icono = icono;
      if (!ya.logo && logo) ya.logo = logo;
      if (!ya.tests && tests) ya.tests = tests;
      if (!ya.titulo && titulo) ya.titulo = titulo;
      if (!ya.estado && estado) ya.estado = estado;
      if (!ya.reemplazoCrudo && reemplazoCrudo) ya.reemplazoCrudo = reemplazoCrudo;
      const aliasCombinados = [...new Set([...ya.alias, ...p.alias, p.nombre])].filter((a) => a !== ya.nombre);
      ya.alias = aliasCombinados;
    }
  }
  const todos = [...porRuta.values()];
  for (const p of todos) {
    p.reemplazadoPor = slugDeReemplazo(p.reemplazoCrudo, todos, p.slug);
    delete p.reemplazoCrudo;
  }
  const salida = (todos as Proyecto[]).sort((a, b) => b.ruta.length - a.ruta.length);
  ultimoBueno = { archivo, proyectos: salida.map((p) => ({ ...p, alias: [...p.alias] })) };
  return salida;
}

/** El slug del proyecto que nombra `reemplazado_por` (por nombre, slug o alias, sin distinguir mayúsculas), sin ser el mismo; `null` si no está. */
export function slugDeReemplazo(nombre: string | null | undefined, ps: readonly { nombre: string; slug: string; alias: string[] }[], propio: string): string | null {
  const q = nombre?.trim().toLowerCase();
  if (!q) return null;
  const otro = ps.find((x) => x.slug !== propio && (x.nombre.toLowerCase() === q || x.slug === q || x.alias.some((a) => a.toLowerCase() === q)));
  return otro?.slug ?? null;
}

/** Los proyectos que valen para inferir o para ofrecer un líder nuevo: sin los retirados. */
export const vivosDe = <T extends { estado: string | null }>(ps: readonly T[]): T[] => ps.filter((p) => !esRetirado(p));

/**
 * [ruta real, slug donde se ve] de cada proyecto, para ubicar un cwd en la barra: la ruta de un retirado con reemplazo da el slug del
 * reemplazo (lo que corrió ahí se ve en esa carpeta); un retirado sin reemplazo conserva el suyo. Orden de `registro()` (la ruta más larga primero).
 */
export function rutasDeBarra(ps: readonly Proyecto[]): [string, string][] {
  const mapa = mapaReemplazos(ps);
  return ps.map((p): [string, string] => [p.ruta, dondeSeVe(p.slug, mapa)]);
}

/**
 * A qué carpetas puede mandarse un líder desde "Mover a proyecto…": el slug de cada proyecto del registry
 * **que existe**, sin lo retirado, sin los worktrees de `pa` y sin repetidos (dos rutas con el mismo
 * nombre de archivo, como dos `shell.qml`, dan un solo slug: la barra no los distingue). En orden alfabético.
 */
export async function destinos(): Promise<string[]> {
  const buenos: string[] = [];
  await Promise.all(
    (await registro()).map(async (p) => {
      if (esRetirado(p) || WORKTREE_PA.test(p.ruta)) return;
      if (await stat(p.ruta).catch(() => null)) buenos.push(p.slug);
    }),
  );
  return [...new Set(buenos)].sort((a, b) => a.localeCompare(b, "es", { sensitivity: "base" }));
}

/**
 * Cada nombre del registry (los alias también) con el slug de su carpeta: el tablero anota los
 * items con el nombre, la barra los ordena por slug. Sin home ni "/", como `registro`.
 */
export async function slugsPorNombre(): Promise<Record<string, string>> {
  let regs: { name?: unknown; path?: unknown; alias?: unknown; aliases?: unknown }[] = [];
  try {
    regs = JSON.parse(await readFile(rutaRegistry(), "utf8")).projects ?? [];
  } catch {}
  const casa = await real(os.homedir());
  const sale: Record<string, string> = {};
  for (const r of regs) {
    if (typeof r.path !== "string" || typeof r.name !== "string" || !r.name) continue;
    const ruta = await real(expandir(r.path));
    if (ruta !== casa && ruta !== "/") {
      const s = slug(ruta);
      sale[r.name] = s;
      const rawAlias = [
        ...(Array.isArray(r.alias) ? r.alias : typeof r.alias === "string" ? [r.alias] : []),
        ...(Array.isArray(r.aliases) ? r.aliases : typeof r.aliases === "string" ? [r.aliases] : []),
      ];
      for (const a of rawAlias) {
        if (typeof a === "string" && a.trim()) sale[a.trim()] = s;
      }
    }
  }
  const slugsEnRegistry = new Set(Object.values(sale));
  for (const [s, aliases] of Object.entries(ALIAS_DEFECTO)) {
    if (slugsEnRegistry.has(s)) {
      for (const a of aliases) {
        if (!sale[a]) sale[a] = s;
      }
    }
  }
  return sale;
}

