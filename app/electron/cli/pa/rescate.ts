// Rescate de sucios huérfanos: lo que quedó sin commitear en un puesto sólo se commitea en la rama donde estaba si todavía es de esa
// rama. Si su dueña ya fue superada (OTRA corrida commiteó después en esa rama: lo sucio es más viejo que la punta) o no se sabe de
// quién es (el puesto estaba en una rama que no es de pa), commitearlo metería archivos viejos encima del trabajo bueno (pasó el
// 2026-11-10: «pa: huérfano de …» deshizo parte de un arreglo). En ese caso se guarda como parche en
// `<estado>/<proy>/rescates/<fecha>-<rama>.patch`, con el parche y su anotación ya en el disco el puesto queda limpio, se avisa por stderr y la rama de la corrida que lo dejó no se
// integra (86) hasta que eso entre o alguien diga que no hace falta. Si algo de eso no se pudo, no se toca nada y no se arranca (87).
import { createHash } from "node:crypto";
import { appendFileSync, closeSync, copyFileSync, cpSync, existsSync, fsyncSync, lstatSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, readlinkSync, readSync, renameSync, rmdirSync, rmSync, statfsSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { claveRuta } from "../../proyectos-auto.ts";
import type { Plataforma } from "../../rutas.ts";
import { borrarSinSeguir } from "../base/enlaces.ts";
import { parsearWorktrees } from "../base/git.ts";
import { hiloPoner, leerCampo } from "./corridas.ts";
import { SOLO_HERRAMIENTA, soloDeFuera } from "./dirs-build.ts";
import { esArchivoSecreto, EXT_CODIGO, secretoEn } from "./motores/privacidad.ts";

/** Un `git -C <puesto> …` ya atado al puesto y al entorno (`extra` se le suma). */
export type GitDe = (args: string[], extra?: Record<string, string>) => Promise<{ codigo: number; salida: string }>;

/** `abc/def` → `abc-def`, para usarlo en un nombre de archivo. */
const aNombre = (rama: string) => rama.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "") || "sin-rama";

/** La hora local `AAAAMMDD-HHMMSS`. */
const marca = (d = new Date()) => {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
};

/** Una corrida anotada en `<estado>/<proy>`: en qué carpeta trabajó, en qué rama y desde cuándo (epoch s). */
type Anotada = { id: string; rama: string; ruta: string; inicio: number };

/** El inicio de una corrida: el del `.hilo` o, sin él, la hora local que lleva en el id. */
export function inicioDe(dir: string, id: string): number {
  const n = Number(leerCampo(path.join(dir, `${id}.hilo`), "inicio"));
  if (n > 0) return n;
  const m = /^(\d{4})(\d\d)(\d\d)-(\d\d)(\d\d)(\d\d)/.exec(id);
  return m ? Math.floor(new Date(+m[1]!, +m[2]! - 1, +m[3]!, +m[4]!, +m[5]!, +m[6]!).getTime() / 1000) : 0;
}

/** Las corridas que cumplen `cual`, de la más vieja a la más nueva. */
function anotadas(dir: string, cual: (c: { rama: string; ruta: string }) => boolean): Anotada[] {
  let ns: string[];
  try {
    ns = readdirSync(dir).filter((n) => n.endsWith(".corrida"));
  } catch {
    return [];
  }
  const r: Anotada[] = [];
  for (const n of ns) {
    const f = path.join(dir, n);
    const c = { rama: leerCampo(f, "rama"), ruta: leerCampo(f, "ruta_trabajo") };
    if (!c.rama || !cual(c)) continue;
    const id = n.slice(0, -".corrida".length);
    r.push({ id, ...c, inicio: inicioDe(dir, id) });
  }
  return r.sort((x, y) => x.inicio - y.inicio || (x.id < y.id ? -1 : 1));
}

/**
 * ¿Lo sucio es de antes que la punta de la rama, y la punta es de OTRA corrida que la que lo dejó (`dueña`)? Que un archivo sea más
 * viejo que el último commit no alcanza: una corrida que toca dos y commitea uno deja justo eso, y es trabajo suyo que falta. De quién
 * es la punta: la última corrida de esa rama que había arrancado cuando se hizo. Si algo no se sabe, no está superado.
 */
async function sucioSuperado(o: { git: GitDe; wt: string; rama: string; dir: string; fuera: string[]; dueña: Anotada | null }): Promise<boolean> {
  const r = await o.git(["log", "-1", "--format=%ct", "HEAD"]);
  const punta = Number(r.salida.trim());
  if (r.codigo !== 0 || !punta) return false;
  const autora = anotadas(o.dir, (c) => c.rama === o.rama).filter((c) => c.inicio <= punta).at(-1);
  if (!autora || autora.id === o.dueña?.id) return false;
  const st = await o.git(["status", "--porcelain=v1", "-z", "--no-renames", "--untracked-files=all", "--", ".", ...o.fuera]);
  if (st.codigo !== 0) return false;
  let vistos = 0;
  for (const l of st.salida.split("\0")) {
    if (!l || l.slice(0, 2).includes("D")) continue; // un borrado no tiene hora
    try {
      if (Math.floor(statSync(path.join(o.wt, l.slice(3))).mtimeMs / 1000) >= punta) return false;
    } catch {
      return false; // no se pudo mirar (en Linux, un nombre que no es UTF-8)
    }
    vistos++;
  }
  return vistos > 0;
}

/** La última corrida que trabajó en ese puesto (y en esa rama, si es de pa): cada una arranca con el puesto limpio, así que lo que hay es de ella. */
function dueñaDe(o: { dir: string; wt: string; rama: string; slug: string; plat: Plataforma }): Anotada | null {
  const aca = claveRuta(o.wt, o.plat);
  const ajena = !esRamaDePa(o.rama, o.slug);
  return anotadas(o.dir, (c) => (ajena || c.rama === o.rama) && c.ruta !== "" && claveRuta(c.ruta, o.plat) === aca).at(-1) ?? null;
}

/** ¿La rama es de pa (`pa/<slug>/…`)? Un puesto parado en `main` o en una rama ajena no tiene dueño conocido. */
export const esRamaDePa = (rama: string, slug: string) => rama.startsWith(`pa/${slug}/`);

/** Lo que hace falta para que el parche salga igual diga lo que diga la configuración de git de la persona. */
const DIFF = ["diff", "--binary", "--full-index", "--no-color", "--no-ext-diff", "--no-textconv", "--no-renames", "--src-prefix=a/", "--dst-prefix=b/"];

/** El primer nombre libre `<fecha>-<rama><ext>`. */
function destinoLibre(carpeta: string, rama: string, ext = ".patch"): string {
  const base = path.join(carpeta, `${marca()}-${aNombre(rama)}`);
  let d = `${base}${ext}`;
  for (let i = 2; existsSync(d); i++) d = `${base}-${i}${ext}`;
  return d;
}

/** Borra lo que quedó a medias; si no se puede, no tapa el error que lo trajo acá. */
function tirar(...archivos: string[]): void {
  for (const f of archivos) {
    try {
      if (f) rmSync(f, { force: true });
    } catch {
      /* la carpeta no es una carpeta, o es de sólo lectura */
    }
  }
}

function bajarUno(ruta: string, modo: string): void {
  const fd = openSync(ruta, modo);
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

/** Baja al disco esos archivos y, en Linux, las carpetas que los nombran (Windows no deja abrir una carpeta). Tira si no se pudo. */
export function bajarAlDisco(archivos: readonly string[], plat: Plataforma): void {
  for (const f of archivos) bajarUno(f, "r+"); // en Windows, sin permiso de escritura no se puede
  if (plat === "win32") return;
  for (const c of new Set(archivos.flatMap((f) => [path.dirname(f), path.dirname(path.dirname(f))]))) bajarUno(c, "r");
}

// ---------------------------------------------------------------- lo que quedó guardado, y de quién es

/** Entre las rutas de un mismo `rescate=` (una corrida puede dejar más de uno). */
const SEP = "\t";
const rescatesDe = (dir: string, id: string) => leerCampo(path.join(dir, `${id}.hilo`), "rescate").split(SEP).filter(Boolean);

/** Suma el parche a los que ya tenía esa corrida. Tira si no quedó escrito (disco lleno): `hiloPoner` se lo calla. */
async function anotarRescate(dir: string, id: string, parche: string): Promise<void> {
  await hiloPoner(dir, id, "rescate", [...rescatesDe(dir, id), parche].join(SEP));
  if (!rescatesDe(dir, id).includes(parche)) throw new Error(`no pude anotarlo en la corrida ${id}`);
}

const desanotarRescate = (dir: string, id: string, parche: string) => hiloPoner(dir, id, "rescate", rescatesDe(dir, id).filter((p) => p !== parche).join(SEP));

const EXT_SUELTO = ".suelto";
/** Algo guardado que no es de ninguna corrida conocida: `<guardado>.suelto` al lado, para que `--ramas` lo muestre. */
function anotarSuelto(guardado: string, rama: string): string {
  const f = `${guardado}${EXT_SUELTO}`;
  writeFileSync(f, `rama=${rama}\n`);
  if (leerCampo(f, "rama") !== rama) throw new Error("no pude anotarlo");
  return f;
}

/** Lo guardado aparte sin dueña que todavía está. Deja de salir cuando alguien borra lo guardado o su `.suelto`. */
export function rescatesSueltos(dir: string): { guardado: string; rama: string }[] {
  const c = path.join(dir, "rescates");
  let ns: string[];
  try {
    ns = readdirSync(c).filter((n) => n.endsWith(EXT_SUELTO));
  } catch {
    return [];
  }
  return ns
    .sort()
    .map((n) => ({ guardado: path.join(c, n.slice(0, -EXT_SUELTO.length)), rama: leerCampo(path.join(c, n), "rama") }))
    .filter((x) => existsSync(x.guardado));
}

/** Al lado de una carpeta guardada: de qué puesto y qué ruta era, para no guardar dos veces lo mismo, y `guardada=1` cuando ya está entera. */
const EXT_PUESTO = ".puesto";
const EXT_PARCIAL = ".parcial";

/** Lo que ocupa `rescates/`: cuántas cosas guardadas y desde qué día (sale del nombre: mudar una carpeta no le cambia la fecha). null si no hay nada. */
export function guardadoAparte(dir: string): { carpeta: string; cuantos: number; desde: string } | null {
  const carpeta = path.join(dir, "rescates");
  let ns: string[];
  try {
    ns = readdirSync(carpeta).filter((n) => !n.endsWith(EXT_SUELTO) && !n.endsWith(EXT_PUESTO));
  } catch {
    return null;
  }
  const dias = ns.flatMap((n) => /^(\d{4})(\d\d)(\d\d)-/.exec(n)?.slice(1).join("-") ?? []).sort();
  return ns.length ? { carpeta, cuantos: ns.length, desde: dias[0] ?? "" } : null;
}

/** Todo lo que cuelga de `raiz`: qué es cada cosa y, si es un archivo, cuánto pesa. Tira si hay algo que no se puede mirar o copiar. */
function inventario(raiz: string): { cosas: Map<string, string>; archivos: string[]; carpetas: string[]; bytes: number } {
  const r = { cosas: new Map<string, string>(), archivos: [] as string[], carpetas: [""], bytes: 0 };
  const caminar = (rel: string) => {
    for (const n of readdirSync(path.join(raiz, rel))) {
      const h = path.join(rel, n);
      const st = lstatSync(path.join(raiz, h));
      if (st.isSymbolicLink()) r.cosas.set(h, `enlace ${readlinkSync(path.join(raiz, h))}`);
      else if (st.isDirectory()) {
        r.cosas.set(h, "carpeta");
        r.carpetas.push(h);
        caminar(h);
      } else if (st.isFile()) {
        r.cosas.set(h, `archivo ${st.size} ${st.mode & 0o777}`);
        r.archivos.push(h);
        r.bytes += st.size;
      } else throw new Error(`'${h}' no es un archivo común`);
    }
  };
  caminar("");
  return r;
}

function mismosBytes(a: string, b: string): boolean {
  const [fa, fb] = [openSync(a, "r"), openSync(b, "r")];
  try {
    const [x, y] = [Buffer.alloc(1 << 16), Buffer.alloc(1 << 16)];
    for (let pos = 0; ; ) {
      const n = readSync(fa, x, 0, x.length, pos);
      // una lectura puede traer menos de lo pedido: la otra se completa hasta ahí
      for (let m = 0; m < n; ) {
        const k = readSync(fb, y, m, n - m, pos + m);
        if (!k) return false;
        m += k;
      }
      if (!n) return readSync(fb, y, 0, 1, pos) === 0;
      if (x.compare(y, 0, n, 0, n) !== 0) return false;
      pos += n;
    }
  } finally {
    closeSync(fa);
    closeSync(fb);
  }
}

/**
 * ¿Son la misma carpeta? Primero lo barato (nombres y tamaños); sólo si todo eso coincide se leen los bytes, porque con un sí se borra una de
 * las dos. Las fechas no cuentan: una herramienta que rearma lo mismo las cambia. Si algo no se pudo mirar, no.
 */
function mismaCarpeta(a: string, b: string): boolean {
  try {
    const [ia, ib] = [inventario(a), inventario(b)];
    if (ia.cosas.size !== ib.cosas.size) return false;
    for (const [k, v] of ia.cosas) if (ib.cosas.get(k) !== v) return false;
    return ia.archivos.every((f) => mismosBytes(path.join(a, f), path.join(b, f)));
  } catch {
    return false;
  }
}

/** Lo último que se guardó de esa ruta de ese puesto, si todavía está. */
function ultimaGuardada(carpeta: string, wt: string, rel: string, plat: Plataforma): string | null {
  let ns: string[];
  try {
    ns = readdirSync(carpeta).filter((n) => n.endsWith(EXT_PUESTO));
  } catch {
    return null;
  }
  const hora = (f: string) => {
    try {
      return statSync(f).mtimeMs;
    } catch {
      return 0;
    }
  };
  const suyas = ns
    .map((n) => path.join(carpeta, n))
    .filter((f) => leerCampo(f, "ruta") === rel && claveRuta(leerCampo(f, "puesto"), plat) === claveRuta(wt, plat))
    .sort((a, b) => hora(a) - hora(b) || (a < b ? -1 : 1));
  const g = suyas.at(-1)?.slice(0, -EXT_PUESTO.length);
  return g && existsSync(g) ? g : null;
}

/** Adentro del puesto: donde espera la carpeta que se está comparando, copiando o por borrar, para que un proceso vivo no escriba en ella por su nombre. */
const APARTANDO = ".pa-apartando";
/** La ruta va en un solo nombre: `sub/dist` → `.pa-apartando/sub%2Fdist/dist`. */
const lugarAparte = (wt: string, rel: string) => path.join(wt, APARTANDO, encodeURIComponent(rel), path.posix.basename(rel));

/** Saca las carpetas vacías que quedaron de `lugarAparte`. */
function sacarLugar(lugar: string): void {
  try {
    rmdirSync(path.dirname(lugar));
    rmdirSync(path.dirname(path.dirname(lugar)));
  } catch {
    /* todavía hay otra */
  }
}

/** Una mudanza cortada dejó la carpeta en `.pa-apartando`: vuelve a su lugar, si nadie puso otra ahí. Va antes de mirar qué hay en el puesto. */
export function devolverApartadas(wt: string): void {
  let ns: string[];
  try {
    ns = readdirSync(path.join(wt, APARTANDO));
  } catch {
    return;
  }
  for (const n of ns) {
    try {
      const rel = decodeURIComponent(n);
      const lugar = lugarAparte(wt, rel);
      if (!existsSync(lugar) || existsSync(path.join(wt, rel))) continue;
      mkdirSync(path.dirname(path.join(wt, rel)), { recursive: true });
      renameSync(lugar, path.join(wt, rel));
      sacarLugar(lugar);
    } catch {
      /* se queda ahí: cuenta como cualquier carpeta sin commitear */
    }
  }
}

/** ¿Esa carpeta anotada no llegó a guardarse (se cortó en el medio) y la original sigue en su puesto? Entonces no falta nada. */
function quedoEnSuLugar(guardada: string): boolean {
  const nota = `${guardada}${EXT_PUESTO}`;
  const [wt, rel] = [leerCampo(nota, "puesto"), leerCampo(nota, "ruta")];
  return !!wt && !!rel && leerCampo(nota, "guardada") !== "1" && !existsSync(guardada) && (existsSync(path.join(wt, rel)) || existsSync(lugarAparte(wt, rel)));
}

/** ¿Todo lo de `pedazo` está en `entera`, con al menos lo mismo? Si no se puede mirar, no. */
function esPedazoDe(pedazo: string, entera: string): boolean {
  try {
    const e = inventario(entera).cosas;
    const pesa = (v: string) => Number(v.split(" ")[1]);
    return [...inventario(pedazo).cosas].every(([k, v]) => {
      const w = e.get(k);
      return w !== undefined && (v === w || (v.startsWith("archivo ") && w.startsWith("archivo ") && pesa(v) <= pesa(w)));
    });
  } catch {
    return false;
  }
}

/** Olvida las mudanzas de `rel` que se cortaron a la mitad: la original sigue ahí y se va a mudar de nuevo. Un pedazo con algo que la original no tiene se queda. */
async function olvidarCortadas(dir: string, wt: string, rel: string, plat: Plataforma): Promise<void> {
  const carpeta = path.join(dir, "rescates");
  let ns: string[];
  try {
    ns = readdirSync(carpeta).filter((n) => n.endsWith(EXT_PUESTO));
  } catch {
    return;
  }
  for (const n of ns) {
    const nota = path.join(carpeta, n);
    const guardada = nota.slice(0, -EXT_PUESTO.length);
    if (leerCampo(nota, "ruta") !== rel || claveRuta(leerCampo(nota, "puesto"), plat) !== claveRuta(wt, plat) || !quedoEnSuLugar(guardada)) continue;
    const parcial = `${guardada}${EXT_PARCIAL}`;
    try {
      if (existsSync(parcial) && esPedazoDe(parcial, path.join(wt, rel))) borrarSinSeguir(parcial);
    } catch {
      /* queda ocupando lugar, y --limpiar lo cuenta */
    }
    for (const c of anotadas(dir, () => true)) if (rescatesDe(dir, c.id).includes(guardada)) await desanotarRescate(dir, c.id, guardada);
    tirar(`${guardada}${EXT_SUELTO}`, nota);
  }
}

/** Cómo está la carpeta ahora, para saber si alguien la tocó después. */
function fotoDe(raiz: string): string {
  const inv = inventario(raiz);
  return JSON.stringify([[...inv.cosas], inv.archivos.map((f) => lstatSync(path.join(raiz, f)).mtimeMs)]);
}

const lleno = (bytes: number, libre?: number) => {
  const mb = (n: number) => `${Math.ceil(n / 1048576)} MB`;
  return new Error(`no entra en el disco: ocupa ${mb(bytes)}${libre === undefined ? "" : ` y quedan ${mb(libre)}`}. Hacé lugar y volvé a probar`);
};

/** Copia una carpeta a otro disco: comprueba que entra, copia con otro nombre, compara byte por byte, la baja al disco y recién ahí le da el suyo. No toca el original. */
function copiarComprobado(de: string, a: string, plat: Plataforma, libreEn: (carpeta: string) => number): void {
  const parcial = `${a}${EXT_PARCIAL}`;
  const inv = inventario(de);
  const libre = libreEn(path.dirname(a));
  if (inv.bytes > libre) throw lleno(inv.bytes, libre);
  try {
    cpSync(de, parcial, { recursive: true, preserveTimestamps: true, verbatimSymlinks: true, errorOnExist: true, force: false });
    if (!mismaCarpeta(de, parcial)) throw new Error("la copia no quedó igual");
    for (const f of inv.archivos) {
      try {
        bajarUno(path.join(parcial, f), plat === "win32" ? "r+" : "r");
      } catch (e) {
        // Windows no deja bajar al disco un archivo de sólo lectura
        if (plat !== "win32" || !/^(EPERM|EACCES)$/.test((e as NodeJS.ErrnoException).code ?? "")) throw e;
      }
    }
    if (plat !== "win32") for (const c of inv.carpetas) bajarUno(path.join(parcial, c), "r");
    renameSync(parcial, a);
    if (plat !== "win32") bajarUno(path.dirname(a), "r");
  } catch (e) {
    try {
      if (existsSync(parcial)) borrarSinSeguir(parcial);
    } catch {
      /* no tapa el error de verdad */
    }
    throw (e as NodeJS.ErrnoException).code === "ENOSPC" ? lleno(inv.bytes) : e;
  }
}

/**
 * Las carpetas que pueden ser trabajo y pasaron el tope (dirs-build.ts): se mudan enteras a `rescates/`, sin borrarlas ni commitearlas, se
 * anotan en la corrida que las dejó (`rescate=`: su rama no se integra, 86) o, si no se sabe cuál fue, al lado, y se avisa. Si es igual a la
 * última que se guardó de ese puesto no se guarda otra. false si alguna no se pudo: no se perdió nada y no se arranca encima.
 */
export async function apartarGrandes(o: {
  wt: string;
  /** "" en HEAD suelto: ahí no se sabe de qué corrida es. */
  rama: string;
  slug: string;
  dir: string;
  rels: readonly string[];
  plat: Plataforma;
  err: (s: string) => void;
  /** Inyectables: mudar en el mismo disco, y los bytes libres donde está esa carpeta. */
  mudar?: (de: string, a: string) => void;
  libreEn?: (carpeta: string) => number;
  /** Para las pruebas: justo antes de borrar la original, ya guardada en otro lado. */
  antesDeBorrar?: (de: string) => void;
}): Promise<boolean> {
  const carpeta = path.join(o.dir, "rescates");
  const puesto = path.basename(o.wt);
  const dueña = o.rama ? dueñaDe(o) : null;
  const libreEn = o.libreEn ?? ((c) => {
    const f = statfsSync(c);
    return f.bavail * f.bsize;
  });
  for (const rel of o.rels) {
    const de = path.join(o.wt, rel);
    await olvidarCortadas(o.dir, o.wt, rel, o.plat);
    const previa = ultimaGuardada(carpeta, o.wt, rel, o.plat);
    // Si puede terminar en un borrado, primero sale de su lugar: lo que un proceso vivo escriba después cae en una carpeta nueva y no se pierde.
    const lugar = lugarAparte(o.wt, rel);
    let origen = de;
    let foto = "";
    const apartarla = () => {
      if (origen === lugar) return;
      mkdirSync(path.dirname(lugar), { recursive: true });
      renameSync(de, lugar);
      origen = lugar;
      foto = fotoDe(lugar);
    };
    const devolverla = () => {
      if (origen === lugar && existsSync(lugar) && !existsSync(de)) renameSync(lugar, de);
      sacarLugar(lugar);
    };
    let repetida = false;
    if (previa !== null) {
      try {
        apartarla();
        repetida = mismaCarpeta(origen, previa);
      } catch {
        /* no se pudo mover o mirar: sigue por el camino de siempre, que lo dice */
      }
    }
    const destino = repetida ? previa! : destinoLibre(carpeta, `${o.rama}-${rel}`, "");
    const notas: string[] = [];
    const yaDeElla = dueña !== null && rescatesDe(o.dir, dueña.id).includes(destino);
    let guardada = repetida;
    try {
      mkdirSync(carpeta, { recursive: true });
      // Primero queda dicho dónde va a estar, y en el disco: si se corta la luz justo después de mudarla, alguien la recuerda.
      if (!repetida) {
        notas.push(`${destino}${EXT_PUESTO}`);
        writeFileSync(notas[0]!, `puesto=${o.wt}\nruta=${rel}\n`);
      }
      if (dueña) {
        if (!yaDeElla) await anotarRescate(o.dir, dueña.id, destino);
      } else if (!existsSync(`${destino}${EXT_SUELTO}`)) {
        notas.push(`${destino}${EXT_SUELTO}`);
        anotarSuelto(destino, o.rama);
      }
      bajarAlDisco(dueña ? [...notas, path.join(o.dir, `${dueña.id}.hilo`)] : notas, o.plat);
      if (!repetida) {
        try {
          (o.mudar ?? renameSync)(origen, destino);
        } catch (e) {
          if ((e as NodeJS.ErrnoException).code !== "EXDEV") throw e;
          apartarla();
          copiarComprobado(origen, destino, o.plat, libreEn);
        }
        guardada = true;
        try {
          appendFileSync(notas[0]!, "guardada=1\n");
        } catch {
          /* sólo sirve para saber, si después falta, que llegó a estar */
        }
      }
      // Mudada en el mismo disco ya no está en `origen`: lo que haya ahora en `de` es nuevo y no se toca.
      if (origen === lugar && existsSync(lugar)) {
        o.antesDeBorrar?.(lugar);
        if (fotoDe(lugar) !== foto) throw new Error("algo la está escribiendo");
        borrarSinSeguir(lugar);
      }
      sacarLugar(lugar);
    } catch (e) {
      try {
        devolverla();
      } catch {
        /* queda en `.pa-apartando`: la próxima vez vuelve sola */
      }
      if (guardada) {
        o.err(`pa: guardé '${rel}' de ${puesto} en ${destino}, pero no la pude sacar del puesto (${(e as Error).message}). No arranco encima: sacala a mano.\n`);
        return false;
      }
      if (dueña && !yaDeElla && rescatesDe(o.dir, dueña.id).includes(destino)) await desanotarRescate(o.dir, dueña.id, destino);
      tirar(...notas);
      o.err(`pa: ${puesto} tiene '${rel}' sin commitear, muy grande para saber si es código o lo armó una herramienta, y no la pude guardar aparte (${(e as Error).message}). No la toco: movela o agregala al .gitignore.\n`);
      return false;
    }
    o.err(
      `pa: ${puesto} tenía '${rel}' sin commitear, muy grande para saber si es código o lo armó una herramienta: no la commiteo ni la borro, ${repetida ? "ya estaba guardada igual" : "quedó"} en ${destino}. Si la arma una herramienta, agregala al .gitignore.\n` +
        (dueña ? `pa: es de la corrida ${dueña.id}: su rama no se integra hasta que se resuelva.\n` : ""),
    );
  }
  return true;
}

// ---------------------------------------------------------------- archivos de claves

/** ¿Es un archivo de claves? Uno de código con ese nombre (`secrets.ts`) lo es sólo si adentro hay algo con pinta de clave. */
function esDeClaves(wt: string, rel: string): boolean {
  // el de Claude Code: su `env` suele llevar claves. No va en `esArchivoSecreto`: uno versionado no vuelve privado al proyecto
  if (/(^|\/)\.claude\/settings\.local\.json$/.test(rel)) return true;
  if (!esArchivoSecreto(rel)) return false;
  if (!EXT_CODIGO.test(rel) || !/^(secrets|credentials)/.test(path.posix.basename(rel))) return true;
  try {
    return /clave|token/.test(secretoEn(readFileSync(path.join(wt, rel), "utf8")));
  } catch {
    return true;
  }
}

/** Lo que git todavía no conoce de `wt`, archivo por archivo: nuevos sin ignorar o recién sumados al índice. null si git no contesta. */
async function nuevosDe(git: GitDe): Promise<string[] | null> {
  const r = await git(["status", "--porcelain=v1", "-z", "--no-renames", "--untracked-files=all"]);
  return r.codigo === 0 ? r.salida.split("\0").filter((l) => /^(\?\?|A)/.test(l)).map((l) => l.slice(3)) : null;
}

/** Los archivos de claves nuevos de `wt`: no van en ningún commit que haga `pa` por su cuenta. null si no se pudo mirar. */
export async function clavesNuevas(git: GitDe, wt: string): Promise<string[] | null> {
  return (await nuevosDe(git))?.filter((r) => esDeClaves(wt, r)) ?? null;
}

export const avisoClaves = (claves: readonly string[], donde: string) =>
  `pa: OJO: ${claves.join(", ")} parece${claves.length > 1 ? "n" : ""} de claves y git no l${claves.length > 1 ? "os" : "o"} ignora: no lo commiteo, queda en ${donde}. Agregalo al .gitignore.\n`;

/** ¿Todo eso que muestra `git status` son sólo esos archivos de claves? Entonces no hay trabajo que guardar. */
export async function soloClaves(git: GitDe, lineas: readonly string[], claves: readonly string[]): Promise<boolean> {
  const son = new Set(claves);
  if (!son.size) return false;
  for (const l of lineas) if (!(await soloDeFuera(git, l, l.slice(3).replace(/^"|"$/g, ""), son))) return false;
  return true;
}

/** La línea del encargo para el worker que arranca en un puesto donde quedaron. */
export const avisoClavesAjenas = (claves: readonly string[]) =>
  `OJO: en tu carpeta hay ${claves.length > 1 ? "archivos" : "un archivo"} sin versionar que no ${claves.length > 1 ? "son tuyos" : "es tuyo"} (${claves.join(", ")}): no ${claves.length > 1 ? "los" : "lo"} agregues a ningún commit ni ${claves.length > 1 ? "los" : "lo"} borres.`;

/** De esas rutas de `git status` (una carpeta nueva termina en `/`), las que tiene sentido pedir que alguien commitee. */
export async function commiteables(git: GitDe, wt: string, rutas: readonly string[]): Promise<string[]> {
  const nuevos = await nuevosDe(git);
  if (!nuevos) return [...rutas];
  const no = new Set(nuevos.filter((r) => r.endsWith(".pyc") || r.split("/").some((s) => SOLO_HERRAMIENTA.has(s)) || esDeClaves(wt, r)));
  const conocidas = new Set(nuevos);
  return rutas.filter((r) => (r.endsWith("/") ? nuevos.some((n) => n.startsWith(r) && !no.has(n)) || !nuevos.some((n) => n.startsWith(r)) : !conocidas.has(r) || !no.has(r)));
}

// ---------------------------------------------------------------- el rescate

/**
 * Si lo sucio no es de la rama actual, lo guarda como parche (incluye los archivos nuevos y los binarios), lo anota en el `.hilo` de la
 * corrida que lo dejó (`rescate=`: con eso `--integrar` frena) o, sin dueña, al lado del parche; con todo en el disco deja el puesto limpio
 * (sin tocar `excluidos`: los dirs de build y los archivos de claves) y avisa. Devuelve la ruta del parche, null si hay que commitearlo como
 * siempre, o false si no se puede usar el puesto: no se pudo guardar (y no tocó nada), o se guardó pero no se pudo limpiar.
 */
export async function rescatarSiAjeno(o: {
  git: GitDe;
  wt: string;
  rama: string;
  slug: string;
  /** `<estado>/<proy>`. */
  dir: string;
  excluidos: string[];
  plat: Plataforma;
  err: (s: string) => void;
  /** `bajarAlDisco`, inyectable. */
  alDisco?: typeof bajarAlDisco;
}): Promise<string | null | false> {
  const ajena = !esRamaDePa(o.rama, o.slug);
  const fuera = o.excluidos.map((r) => `:(exclude,literal)${r}`);
  const dueña = dueñaDe(o);
  if (!ajena && !(await sucioSuperado({ ...o, fuera, dueña }))) return null;
  // Sólo quedaba lo excluido: no hay nada que guardar.
  const queda = await o.git(["status", "--porcelain", "--", ".", ...fuera]);
  if (queda.codigo === 0 && !queda.salida.trim()) return null;
  const carpeta = path.join(o.dir, "rescates");
  let destino = destinoLibre(carpeta, o.rama);
  const tmp = mkdtempSync(path.join(os.tmpdir(), "pa-rescate-"));
  let nota = "";
  let repetido = false;
  try {
    mkdirSync(carpeta, { recursive: true });
    // En una copia del índice: si algo falla, el del puesto está como lo dejó el worker.
    const indice = path.join(tmp, "indice");
    const suyo = await o.git(["rev-parse", "--git-path", "index"]);
    if (suyo.codigo !== 0) throw new Error("git no dice dónde está el índice");
    copyFileSync(path.resolve(o.wt, suyo.salida.replace(/\r?\n$/, "")), indice);
    const env = { GIT_INDEX_FILE: indice };
    // Los archivos nuevos entran en el diff; si esto falla no entrarían, y la limpieza de abajo se los llevaría.
    if ((await o.git(["add", "-N", "--", ".", ...fuera], env)).codigo !== 0) throw new Error("no pude sumar los archivos nuevos");
    // Lo escribe git: pasarlo por texto cambia los bytes que no son UTF-8 (un archivo en latin1).
    const d = await o.git([...DIFF, `--output=${destino}`, "HEAD", "--", ".", ...fuera], env);
    // Antes de limpiar: el parche, al revés, tiene que calzar justo con lo que hay en el puesto.
    const ok = d.codigo === 0 && statSync(destino).size > 0 && (await o.git(["apply", "--check", "-R", "--whitespace=nowarn", destino], env)).codigo === 0;
    if (!ok) throw new Error("el parche no quedó bien");
    // El mismo parche ya guardado (la limpieza de abajo falló la vez pasada): no se guarda otra copia.
    const previos = dueña ? rescatesDe(o.dir, dueña.id) : rescatesSueltos(o.dir).filter((s) => s.rama === o.rama).map((s) => s.guardado);
    const igual = previos.find((p) => existsSync(p) && statSync(p).isFile() && statSync(p).size === statSync(destino).size && mismosBytes(p, destino));
    if (igual) {
      tirar(destino);
      destino = igual;
      repetido = true;
    }
    if (!dueña && !repetido) nota = `${destino}${EXT_SUELTO}`;
    const anotado = dueña ? path.join(o.dir, `${dueña.id}.hilo`) : repetido ? `${destino}${EXT_SUELTO}` : anotarSuelto(destino, o.rama);
    if (dueña && !repetido) await anotarRescate(o.dir, dueña.id, destino);
    // Un corte de luz después de limpiar no puede dejar el parche en cero ni sin quién lo recuerde.
    (o.alDisco ?? bajarAlDisco)([destino, anotado], o.plat);
  } catch (e) {
    if (!repetido) {
      if (dueña && rescatesDe(o.dir, dueña.id).includes(destino)) await desanotarRescate(o.dir, dueña.id, destino);
      tirar(destino, nota);
    }
    o.err(`pa: ${path.basename(o.wt)} tiene en '${o.rama}' cambios sin commitear que no son de esa rama, y no los pude guardar aparte (${(e as Error).message}). No toqué nada.\n`);
    return false;
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
  // El primer reset: lo excluido que estaba en el índice (`git add .env`) deja de estarlo, que el --hard lo borraría. Si uno falla no se sigue.
  // Con un `:(exclude)`, `clean -d` se lleva entera una carpeta toda nueva, con el `.env` excluido adentro. Con `-e` (y sin rutas) lo
  // excluido cuenta como ignorado: git entra a la carpeta y borra de a uno lo demás.
  const conservar = o.excluidos.flatMap((r) => ["-e", `/${r.replace(/[\\*?[\] ]/g, "\\$&")}`]);
  for (const args of [["reset", "-q"], ["reset", "-q", "--hard", "HEAD"], ["clean", "-fdq", ...conservar]]) {
    if ((await o.git(args)).codigo === 0) continue;
    o.err(
      `pa: guardé en ${destino} lo que ${path.basename(o.wt)} tenía sin commitear en '${o.rama}', pero no pude dejar limpio el puesto (falló git ${args.slice(0, 3).filter((a) => a !== "-q").join(" ")}: ¿un archivo abierto o sin permiso?). No arranco encima de esos restos.\n`,
    );
    return false;
  }
  o.err(
    (ajena
      ? `pa: el worktree ${path.basename(o.wt)} estaba en '${o.rama}' (no es una rama de pa) con cambios sin commitear: no los commiteo, quedaron como parche en ${destino}\n`
      : `pa: el worktree ${path.basename(o.wt)} tenía cambios sin commitear más viejos que la punta de '${o.rama}' (otra corrida commiteó después): no los commiteo, quedaron como parche en ${destino}\n`) +
      (dueña ? `pa: son de la corrida ${dueña.id}: su rama no se integra hasta que se resuelva.\n` : "pa: no sé de qué corrida son: los sigue mostrando --ramas.\n"),
  );
  return destino;
}

/** Los parches con trabajo de esa rama que siguen anotados, con la corrida que los dejó. `falta`: el archivo ya no está, y nadie dijo que sobraba. */
export function rescatesDeRama(dir: string, rama: string): { id: string; parche: string; falta: boolean }[] {
  return anotadas(dir, (c) => c.rama === rama).flatMap((c) => rescatesDe(dir, c.id).filter((p) => !quedoEnSuLugar(p)).map((parche) => ({ id: c.id, parche, falta: !existsSync(parche) })));
}

/** Una carpeta enorme que estaba en el puesto, y dónde quedó. */
export type Apartada = { ruta: string; guardada: string };

/** Las carpetas enormes que dejó esa rama y están guardadas aparte. */
export const apartadasDeRama = (dir: string, rama: string): Apartada[] =>
  rescatesDeRama(dir, rama).flatMap(({ parche, falta }) => {
    const ruta = falta ? "" : leerCampo(`${parche}${EXT_PUESTO}`, "ruta"); // los parches no tienen esa nota
    return ruta ? [{ ruta, guardada: parche }] : [];
  });

/** La línea del encargo para el worker que sigue una rama y no va a encontrar en su carpeta lo que había dejado. */
export const avisoApartadas = (xs: readonly Apartada[]) =>
  `OJO: lo que habías dejado sin commitear en ${xs.map((a) => `${a.ruta} (ahora en ${a.guardada})`).join(", ")} ya no está en tu carpeta: era muy grande para commitearlo solo y pa lo guardó aparte. Si te hace falta, copialo de ahí, sin borrarlo. Si lo arma una herramienta, agregalo al .gitignore.`;

/** ¿Lo que guarda el parche ya está entero en `rama`? Lo mira en un índice aparte: no toca ningún árbol. `git` tiene que correr en la raíz del repo: desde una subcarpeta, `apply` se saltea callado lo de afuera. */
export async function parcheEnRama(git: GitDe, rama: string, parche: string): Promise<boolean> {
  const tmp = mkdtempSync(path.join(os.tmpdir(), "pa-rescate-"));
  const env = { GIT_INDEX_FILE: path.join(tmp, "indice") };
  try {
    if ((await git(["read-tree", rama], env)).codigo !== 0) return false;
    return (await git(["apply", "--cached", "--check", "-R", "--whitespace=nowarn", parche], env)).codigo === 0;
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

/** La persona (o su líder) ya miró esos parches: dejan de frenar la rama. El archivo queda. Cuántos soltó. */
export async function soltarRescates(dir: string, rama: string): Promise<number> {
  const rs = rescatesDeRama(dir, rama);
  for (const id of new Set(rs.map((r) => r.id))) await hiloPoner(dir, id, "rescate", "");
  return rs.length - rescatesDeRama(dir, rama).length;
}

/**
 * Lo que decide si `--integrar` frena por trabajo sin commitear (86), en un texto que cambia cuando eso cambia: la punta de la rama, sus
 * parches anotados y lo sucio del worktree que la tiene (o del que quedó en HEAD suelto con commits que nadie más tiene). «Integrar solo lo seguro» vuelve a probar una rama sólo cuando es otro.
 */
export async function huellaSinCommitear(git: (cwd: string, args: string[]) => Promise<{ codigo: number; salida: string }>, repo: string, dir: string, rama: string): Promise<string> {
  const sha = await git(repo, ["rev-parse", "--verify", "--end-of-options", `refs/heads/${rama}`]);
  const wts = parsearWorktrees((await git(repo, ["worktree", "list", "--porcelain"])).salida);
  const mirar = wts.filter((w) => w.rama === `refs/heads/${rama}`);
  // Un puesto en HEAD suelto con commits que no están en otra rama: `--integrar` los toma como de ésta (`buscarWtDetached`) y frena por lo sucio de ahí.
  for (const w of wts.filter((d) => d.detached && d.head)) {
    const en = await git(repo, ["for-each-ref", "--contains", w.head!, "--format=%(refname)", "refs/heads"]);
    if (en.codigo === 0 && !en.salida.split(/\r?\n/).some((r) => r && r !== `refs/heads/${rama}`)) mirar.push(w);
  }
  const sucio: string[] = [];
  for (const w of mirar) sucio.push((await git(w.ruta, ["status", "--porcelain"])).salida, w.detached ? w.head! : "");
  return createHash("sha256").update(JSON.stringify([sha.salida, rescatesDeRama(dir, rama), sucio])).digest("hex");
}
