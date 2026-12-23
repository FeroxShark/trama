// Preparar la versión nueva de Trama de fondo, antes de que alguien toque Actualizar (Linux, instalación en carpeta). Deja en
// `~/.local/share/trama/preparada/vX.Y.Z` la app de ese tag ya compilada, con sus paquetes; después Actualizar sólo la cambia por la instalada
// y reinicia (actualizacion-trama.ts, `pasosAplicar`). No toca lo instalado, ni el checkout (sólo le trae el tag), ni reinicia nada.
//
// Los pasos, por argv y sin shell:
//   git fetch <tag> (si no está)  ·  git rev-parse  ·  git archive <commit>  ·  tar  ·  bash <esa fuente>/instalar-producto.sh --preparar
// - Una vez por versión: si la compilación falla no se insiste (Actualizar va por el camino de siempre y muestra el motivo). Sin red no
//   cuenta, y un corte (la PC se apagó) se retoma hasta `INTENTOS` veces.
// - Con prioridad baja: en `trama-workers.slice` (el que `trama-tope-juego` limita si se abre un juego en el medio), nice 10 y disco en
//   reposo; sin systemd de usuario, nice 19. No arranca con un juego o un Moonlight andando, ni si no se puede saber.
// - El compilado corre suelto: sobrevive a un reinicio del motor, y el motor nuevo lo sigue por su pid.
// - Sólo se borran carpetas con la marca `.trama-preparada`, que se escribe al crearlas.
// Qué quedó listo lo dice `lista`, lo último que escribe el instalador (tag, commit y huellas); acá se mira que sea de ese tag y ese
// commit, y el instalador vuelve a mirar las huellas antes de usarla.
import { existsSync, readFileSync } from "node:fs";
import { lstat, mkdir, readdir, readFile, rm, rmdir, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Correr, Paso } from "./actualizacion-trama.js";
import { silencio } from "./log.js";
import { escribirAtomico } from "./pa.js";
import { matarArbol } from "./procesos.js";

export const MARCA = ".trama-preparada";
/** Cuántas veces se vuelve a empezar una preparación que se cortó. */
export const INTENTOS = 3;
/** Con lo que sale instalar-producto.sh si otro instalador no terminó a tiempo: no tocó nada y no dice nada de esa versión, se reintenta. */
export const SALIDA_OCUPADO = 75;
/**
 * El `git` que trae sólo esa etiqueta (ya validada), pisando la de acá si en GitHub la movieron. `git fetch --tags` sale 1 si cualquiera de las
 * etiquetas de acá cambió de commit, y deja la vieja: con eso Actualizar fallaba siempre.
 */
export const argsTraerTag = (tag: string): string[] => ["fetch", "--force", "--no-tags", "origin", `refs/tags/${tag}:refs/tags/${tag}`];
export type FasePreparacion = "preparando" | "lista";
export type Preparacion = { version: string; fase: FasePreparacion };
type Guardado = { version: string; fase: FasePreparacion | "falla"; intentos: number; pid?: number };

export type DepsPreparador = {
  /** `~/.local/share/trama`. */
  datos: string;
  /** Dónde se anota en qué quedó (sobrevive al reinicio del motor) y la salida del compilado. */
  archivo: string;
  registro: string;
  correr: Correr;
  /** La validación del tag (`tagValido`, actualizacion-trama.ts): nada llega a git ni a una ruta sin pasar por acá. */
  tagValido: (s: unknown) => s is string;
  vivo: (pid: number) => boolean;
  /** Lo que dice `trama-tope-juego --json`; null si no se pudo correr. */
  juego: () => Promise<string | null>;
  /** El argv que baja la prioridad del compilado. */
  prefijo: () => Promise<string[]>;
  /** Cada cuánto mira si terminó un compilado que lanzó otro motor (ms). */
  miraMs?: number;
  matar?: (pid: number, senal: NodeJS.Signals) => void;
};

/** `lista`: un «dato valor» por renglón. */
export function leerLista(texto: string): Record<string, string> {
  return Object.fromEntries(texto.split("\n").map((l) => l.trim().split(/\s+/, 2)).filter((p) => p.length === 2));
}

export type Preparador = ReturnType<typeof crearPreparador>;

export function crearPreparador(d: DepsPreparador) {
  const base = path.join(d.datos, "preparada");
  const matar = d.matar ?? ((pid, senal) => matarArbol(pid, senal));
  const oyentes = new Set<() => void>();
  let g: Guardado | null | undefined;
  /** Lo que se está haciendo ahora, y un pedido de cortarlo. */
  let enCurso: { version: string; fin: Promise<void>; cortado: boolean } | null = null;

  const carpeta = (tag: string): string => {
    if (!d.tagValido(tag)) throw new Error(`tag inválido: ${String(tag)}`);
    return path.join(base, tag);
  };
  function guardado(): Guardado | null {
    if (g !== undefined) return g;
    g = null;
    try {
      const j = JSON.parse(readFileSync(d.archivo, "utf8")) as Partial<Guardado>;
      if (typeof j.version === "string" && d.tagValido(`v${j.version}`) && (j.fase === "preparando" || j.fase === "lista" || j.fase === "falla"))
        g = { version: j.version, fase: j.fase, intentos: Number(j.intentos) || 0, ...(typeof j.pid === "number" && j.pid > 1 ? { pid: j.pid } : {}) };
    } catch {}
    return g;
  }
  async function poner(n: Guardado | null): Promise<void> {
    g = n;
    if (n) await escribirAtomico(d.archivo, JSON.stringify(n)).catch(silencio("preparar-trama"));
    else await rm(d.archivo, { force: true }).catch(silencio("preparar-trama"));
    for (const f of oyentes) f();
  }

  /**
   * Borra una carpeta de trabajo si la creó Trama. La marca se va al final: si esto se corta, lo que quede se sigue pudiendo borrar. Un enlace
   * no es nuestro aunque lleve a una carpeta con la marca: vaciaría lo que haya del otro lado (`es_preparada`, instalar-producto.sh).
   */
  async function borrar(dir: string): Promise<boolean> {
    if (!(await lstat(dir).then((e) => e.isDirectory(), () => false)) || !existsSync(path.join(dir, MARCA))) return false;
    for (const n of await readdir(dir)) if (n !== MARCA) await rm(path.join(dir, n), { recursive: true, force: true });
    await rm(dir, { recursive: true, force: true });
    return true;
  }
  /** Las `vX.Y.Z` que dejó Trama, salvo una. `directa` es del instalador, que puede estar usándola. */
  async function borrarViejas(salvo: string | null): Promise<void> {
    for (const n of await readdir(base).catch(() => [] as string[]))
      if (d.tagValido(n) && n !== salvo) await borrar(path.join(base, n)).catch(silencio("preparar-trama"));
  }

  const commitDe = async (tag: string, checkout: string): Promise<string | null> => {
    if (!d.tagValido(tag)) return null;
    const r = await d.correr({ cmd: "git", args: ["rev-parse", "--verify", "--quiet", `refs/tags/${tag}^{commit}`], cwd: checkout, timeoutMs: 15_000 });
    const sha = (r.stdout ?? r.salida).trim();
    return r.code === 0 && /^[0-9a-f]{40,64}$/.test(sha) ? sha : null;
  };

  /** ¿Terminó bien? Lo dice `lista`, que se escribe al final de todo. */
  const terminada = (tag: string) => existsSync(path.join(carpeta(tag), "lista"));

  /** Cierra un compilado que terminó: lista, o falla (no se insiste). Uno que se cortó queda «preparando» sin pid y se retoma. */
  async function cerrar(version: string, intentos: number, code: number | null): Promise<void> {
    if (terminada(`v${version}`)) return poner({ version, fase: "lista", intentos });
    await borrar(carpeta(`v${version}`)).catch(silencio("preparar-trama"));
    // Había otro instalador andando: ni falla ni intento gastado, se prueba en la próxima vuelta.
    if (code === SALIDA_OCUPADO) return poner({ version, fase: "preparando", intentos: intentos - 1 });
    await poner(code === null && intentos < INTENTOS ? { version, fase: "preparando", intentos } : { version, fase: "falla", intentos });
  }

  async function hacer(tag: string, checkout: string, pedida: boolean, yo: { cortado: boolean }): Promise<void> {
    const version = tag.slice(1);
    const dir = carpeta(tag);
    const intentos = (g?.version === version ? g.intentos : 0) + 1;
    // Quien tocó Actualizar ya decidió; sola, nunca con un juego (ni sin saber si hay).
    if (!pedida && (await d.juego()) !== "no") return;
    let commit = await commitDe(tag, checkout);
    if (!commit && !yo.cortado) {
      const r = await d.correr({ cmd: "git", args: argsTraerTag(tag), cwd: checkout, timeoutMs: 2 * 60_000 });
      if (r.code !== 0) return; // sin red: se prueba en la próxima vuelta
      commit = await commitDe(tag, checkout);
    }
    if (!commit || yo.cortado) return;
    await borrarViejas(null);
    await mkdir(base, { recursive: true });
    // Una carpeta con ese nombre que no es nuestra no se usa ni se toca.
    if (existsSync(dir) && !(await rmdir(dir).then(() => true, () => false))) return poner({ version, fase: "falla", intentos });
    await mkdir(dir);
    await writeFile(path.join(dir, MARCA), "");
    await poner({ version, fase: "preparando", intentos });
    const prefijo = await d.prefijo();
    const pasos = pasosPreparar(tag, commit, checkout, dir, prefijo, d.registro);
    await mkdir(path.join(dir, "fuente"));
    for (const paso of pasos) {
      if (yo.cortado) break;
      const r = await d.correr({ ...paso, alPid: (pid) => void (paso.registro && poner({ version, fase: "preparando", intentos, pid })) });
      if (yo.cortado) break;
      if (paso.registro || r.code !== 0) return cerrar(version, intentos, r.code);
    }
    // Cortada a propósito (se tocó Actualizar, o salió otra): no cuenta como intento.
    await borrar(dir).catch(silencio("preparar-trama"));
    await poner(null);
  }

  /** Sigue un compilado que lanzó el motor anterior hasta que termine. */
  async function seguir(version: string, pid: number, intentos: number, yo: { cortado: boolean }): Promise<void> {
    while (d.vivo(pid)) await new Promise<void>((r) => void setTimeout(r, d.miraMs ?? 2000).unref());
    if (!yo.cortado) return cerrar(version, intentos, null);
    await borrar(carpeta(`v${version}`)).catch(silencio("preparar-trama"));
    await poner(null);
  }

  function empezar(version: string, f: (yo: { cortado: boolean }) => Promise<void>): Promise<void> {
    const yo = { version, cortado: false, fin: Promise.resolve() };
    enCurso = yo;
    yo.fin = f(yo)
      .catch(silencio("preparar-trama"))
      .finally(() => {
        if (enCurso === yo) enCurso = null;
        for (const o of oyentes) o();
      });
    return yo.fin;
  }

  /**
   * Prepara ese tag si hace falta. `pedida`: alguien tocó Actualizar y espera (no mira si hay un juego). Nunca rechaza. `corriendo()` vale
   * desde que se la llama.
   */
  function preparar(tag: string, checkout: string, pedida = false): Promise<void> {
    if (!d.tagValido(tag) || !path.isAbsolute(checkout)) return Promise.resolve();
    const version = tag.slice(1);
    if (enCurso) return enCurso.version === version ? enCurso.fin : cortar().then(() => (enCurso ? undefined : preparar(tag, checkout, pedida)));
    const e = guardado();
    if (e?.version === version) {
      if (e.fase === "falla" || (e.fase === "lista" && terminada(tag))) return Promise.resolve();
      if (e.fase === "preparando" && e.pid && d.vivo(e.pid)) return empezar(version, (yo) => seguir(version, e.pid!, e.intentos, yo));
      if (e.fase === "preparando" && e.intentos >= INTENTOS) return poner({ ...e, fase: "falla" });
    } else if (e?.pid && e.fase === "preparando" && d.vivo(e.pid)) {
      // La que dejó corriendo el motor anterior es de una versión que ya no va.
      return cortar().then(() => (enCurso ? undefined : preparar(tag, checkout, pedida)));
    }
    return empezar(version, (yo) => hacer(tag, checkout, pedida, yo));
  }

  /** Corta lo que se esté preparando y espera a que se haya ido (con tope). Sin nada en curso, nada. */
  async function cortar(): Promise<void> {
    const e = guardado();
    const c = enCurso;
    const pid = e?.fase === "preparando" && e.pid && d.vivo(e.pid) ? e.pid : null;
    if (c) c.cortado = true;
    if (pid) matar(pid, "SIGTERM");
    const fin = c?.fin ?? (pid && e ? empezar(e.version, (yo) => ((yo.cortado = true), seguir(e.version, pid, e.intentos, yo))) : null);
    if (!fin) return;
    const reloj = setTimeout(() => pid && matar(pid, "SIGKILL"), 5000);
    await fin.finally(() => clearTimeout(reloj));
  }

  /** La carpeta lista para aplicar ese tag, o null: es de ese tag, de ese mismo commit y está entera. */
  async function lista(tag: string, checkout: string): Promise<string | null> {
    // Recién terminada y todavía anotándose: ya se muestra lista, así que se la espera (es escribir un archivo) en vez de compilar de nuevo.
    if (enCurso && d.tagValido(tag) && enCurso.version === tag.slice(1) && guardado()?.fase === "lista" && terminada(tag)) await enCurso.fin;
    const e = guardado();
    if (!d.tagValido(tag) || enCurso || e?.version !== tag.slice(1) || e.fase !== "lista") return null;
    const dir = carpeta(tag);
    try {
      const l = leerLista(await readFile(path.join(dir, "lista"), "utf8"));
      const paquete = JSON.parse(await readFile(path.join(dir, "app", "package.json"), "utf8")) as { version?: unknown };
      const entera = [MARCA, "app/dist-electron/motor.js", "app/dist/index.html", "app/node_modules"].every((p) => existsSync(path.join(dir, p)));
      return entera && l.tag === tag && paquete.version === tag.slice(1) && !!l.commit && l.commit === (await commitDe(tag, checkout)) ? dir : null;
    } catch {
      return null;
    }
  }

  return {
    preparar,
    cortar,
    lista,
    corriendo: () => enCurso !== null,
    /** En qué está, para mostrarlo (null: nada preparado ni preparándose, o no se pudo). */
    estado(): Preparacion | null {
      const e = guardado();
      if (!e || e.fase === "falla") return null;
      return e.fase === "lista" || enCurso ? { version: e.version, fase: e.fase } : null;
    },
    /** ¿Ya se probó preparar esa versión y no se pudo? */
    fallo: (tag: string) => guardado()?.fase === "falla" && guardado()?.version === tag.slice(1),
    /** Lo preparado se quiso aplicar y no anduvo: para esa versión se va por el camino de siempre. */
    async descartar(tag: string): Promise<void> {
      if (!d.tagValido(tag)) return;
      await borrar(carpeta(tag)).catch(silencio("preparar-trama"));
      await poner({ version: tag.slice(1), fase: "falla", intentos: guardado()?.intentos ?? 0 });
    },
    /** No hay versión nueva (o se dijo «Ahora no»): fuera todo lo preparado. */
    async limpiar(): Promise<void> {
      await cortar();
      await borrarViejas(null);
      if (guardado()) await poner(null);
    },
    alCambiar: (f: () => void) => void oyentes.add(f),
  };
}

/**
 * Los pasos de preparar, como argv. La fuente sale de `git archive` del commit ya resuelto (el checkout no se mueve) y la compila el
 * instalador de ESA versión. Sólo el último corre suelto y con su salida a un archivo.
 */
export function pasosPreparar(tag: string, commit: string, checkout: string, dir: string, prefijo: readonly string[], registro: string): Paso[] {
  if (!/^[0-9a-f]{40,64}$/.test(commit)) throw new Error("commit inválido");
  if (![checkout, dir].every((p) => path.isAbsolute(p) && !p.includes("\0"))) throw new Error("ruta inválida");
  const fuente = path.join(dir, "fuente");
  const tar = path.join(fuente, ".fuente.tar");
  const compilar = [...prefijo, "bash", path.join(fuente, "motor", "scripts", "instalar-producto.sh"), "--fuente", fuente, "--preparar", dir, "--tag", tag, "--commit", commit];
  return [
    { cmd: "git", args: ["archive", "--format=tar", `--output=${tar}`, commit], cwd: checkout, timeoutMs: 2 * 60_000 },
    { cmd: "tar", args: ["-C", fuente, "-xf", tar], cwd: dir, timeoutMs: 2 * 60_000 },
    { cmd: compilar[0], args: compilar.slice(1), cwd: dir, timeoutMs: 60 * 60_000, registro },
  ];
}
