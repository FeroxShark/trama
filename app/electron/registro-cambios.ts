// El registro de cambios y uso por proyecto (contrato: registro-contrato.ts). Junta git de cada carpeta del registry, lo que anotó
// `pa --integrar`, el historial de tokens y pacman.log, sin llamar a ningún modelo. (`registro.ts` es otra cosa: leer el registry.)
// El caché queda en `$PA_STATE/registro-cambios/cache.json`: lo comparten la app y `pa --registro`.
import { readFile, realpath, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { escribirAtomico } from "./cli/base/archivo.ts";
import { registro as proyectosDelRegistry, slug as slugDe, type Proyecto } from "./registro.ts";
import { anotados, carpetaRegistro, renglonesDe, type Anotado } from "./registro-anotado.ts";
import { claveMasivo, conteoVacio, contar, crearDia, diasEntre, DIAS, estadoDe, masivos, repartirUso, sumarConteo, sumarUso, usoVacio, type Cambios, type FilaUso } from "./registro-calculo.ts";
import type { CambioProyecto, CambiosProyecto, GrupoFuera, Paquetes, ProyectoRegistro, Registro, RenglonChat, TipoCambio, UsoTokens } from "./registro-contrato.ts";
import { leerPaquetes, leerUso, type PaqueteLeido, type Resumido } from "./registro-fuera.ts";
import { correrGit, enTandas, headDe, leerRepo, type RepoLeido } from "./registro-git.ts";
import { estadoHilos, estadoPa, registroProyectos } from "./rutas.ts";

export type OpcionesRegistro = {
  registry: string;
  paState: string;
  hilosState: string;
  /** null: no se miran paquetes. */
  pacman: string | null;
  casa?: string;
  ahora?: () => number;
  /** Zona horaria para cortar los días (sin decir: la local). */
  zona?: string;
  /** Repos que se leen a la vez. */
  aLaVez?: number;
  /** Atrás se leyó algo distinto de lo que se contestó. */
  alCambiar?: () => void;
};

export function opcionesRegistro(env: NodeJS.ProcessEnv = process.env): OpcionesRegistro {
  return {
    registry: registroProyectos(env),
    paState: estadoPa(env),
    hilosState: estadoHilos(env),
    pacman: env.TRAMA_PACMAN_LOG ?? (process.platform === "linux" ? "/var/log/pacman.log" : null),
    casa: env.HOME || os.homedir(),
  };
}

type Entrada = RepoLeido & { excluidas: string[] };
type Cache = {
  version: 1;
  repos: Record<string, Entrada>;
  uso: Record<string, Resumido<FilaUso>>;
  paquetes: Resumido<PaqueteLeido> | null;
};
type Grupo = "proyecto" | "server" | "configuracion";
type Carpeta = { p: Proyecto; dir: string; grupo: Grupo; excluidas: string[] };

const cacheVacio = (): Cache => ({ version: 1, repos: {}, uso: {}, paquetes: null });
const CACHE_MAX = 16 * 1024 * 1024;
/** Un repo que falló no se reintenta hasta que se mueva o pase esto. */
const REINTENTO_MS = 600_000;
/** Con caché, lo que se espera a la lectura de atrás antes de contestar con lo sabido. */
const ESPERA_MS = 25;

export const archivoCache = (paState: string) => path.join(carpetaRegistro(paState), "cache.json");

async function cargarCache(paState: string): Promise<Cache | null> {
  const archivo = archivoCache(paState);
  try {
    if ((await stat(archivo)).size > CACHE_MAX * 2) return null;
    const c = JSON.parse(await readFile(archivo, "utf8")) as Cache;
    return c?.version === 1 && c.repos && typeof c.repos === "object" ? { ...cacheVacio(), ...c } : null;
  } catch {
    return null;
  }
}

const bajo = (dir: string, raiz: string) => dir === raiz || dir.startsWith(raiz + path.sep);

const casaDe = (o: OpcionesRegistro) => realpath(o.casa ?? os.homedir()).catch(() => o.casa ?? os.homedir());

async function carpetas(o: OpcionesRegistro, casa: string): Promise<Carpeta[]> {
  const vistas = new Map<string, Carpeta>();
  for (const p of await proyectosDelRegistry(o.registry)) {
    const s = await stat(p.ruta).catch(() => null);
    if (!s) continue;
    const dir = s.isDirectory() ? p.ruta : path.dirname(p.ruta); // el registry a veces anota el archivo principal
    if (dir === casa || vistas.has(dir)) continue;
    const grupo: Grupo = bajo(dir, path.join(casa, "servicios")) ? "server" : bajo(dir, path.join(casa, "dotfiles")) || bajo(dir, path.join(casa, ".config")) ? "configuracion" : "proyecto";
    vistas.set(dir, { p, dir, grupo, excluidas: [] });
  }
  const todas = [...vistas.values()];
  for (const c of todas) c.excluidas = todas.filter((x) => x !== c && bajo(x.dir, c.dir)).map((x) => path.relative(c.dir, x.dir).split(path.sep).join("/")).sort();
  return todas;
}

/** El HEAD de la carpeta; si el disco no alcanza para saberlo, se le pregunta a git. */
async function headActual(dir: string, casa: string): Promise<string | null> {
  const h = await headDe(dir, casa);
  return h === "?" ? correrGit(dir, ["rev-parse", "HEAD"]).then((s) => s.trim(), () => "?") : h;
}

const vigente = (e: Entrada | undefined, c: Carpeta, head: string) => !!e && e.head === head && e.excluidas.join("\0") === c.excluidas.join("\0");

export function crearRegistro(o: OpcionesRegistro) {
  const ahora = o.ahora ?? Date.now;
  const dia = crearDia(o.zona);
  let cache: Cache | null = null;
  let enVuelo: Promise<boolean> | null = null;
  /** Las carpetas de la última lectura: armar la respuesta no vuelve a recorrer el registry si acaba de hacerse. */
  let ultimas: { lista: Carpeta[]; ts: number } | null = null;
  const fallos = new Map<string, { head: string; ts: number }>();
  const sinGit = new Set<string>();
  const rotos = new Set<string>();
  const rangos = new Map<string, string[]>();

  async function refrescarYa(): Promise<boolean> {
    cache ??= (await cargarCache(o.paState)) ?? cacheVacio();
    const c = cache;
    const casa = await casaDe(o);
    const lista = await carpetas(o, casa);
    ultimas = { lista, ts: ahora() };
    let cambio = false;
    await enTandas(lista, o.aLaVez ?? 6, async (x) => {
      const head = await headActual(x.dir, casa);
      if (!head) {
        sinGit.add(x.dir);
        rotos.delete(x.dir);
        if (c.repos[x.dir]) cambio = delete c.repos[x.dir];
        return;
      }
      sinGit.delete(x.dir);
      if (vigente(c.repos[x.dir], x, head)) return void rotos.delete(x.dir);
      const f = fallos.get(x.dir);
      if (f && f.head === head && ahora() - f.ts < REINTENTO_MS) return;
      try {
        c.repos[x.dir] = { ...(await leerRepo(x.dir, x.excluidas, head, ahora())), excluidas: x.excluidas };
        fallos.delete(x.dir);
        rotos.delete(x.dir);
        cambio = true;
      } catch {
        fallos.set(x.dir, { head, ts: ahora() });
        if (!rotos.has(x.dir)) cambio = true;
        rotos.add(x.dir);
        delete c.repos[x.dir];
      }
    });
    const dirs = new Set(lista.map((x) => x.dir));
    for (const d of Object.keys(c.repos)) if (!dirs.has(d)) cambio = delete c.repos[d];
    const uso = await leerUso(o.hilosState, ahora(), c.uso);
    if (Object.keys(uso).some((m) => uso[m] !== c.uso[m]) || Object.keys(uso).length !== Object.keys(c.uso).length) {
      c.uso = uso;
      cambio = true;
    }
    const paquetes = o.pacman ? await leerPaquetes(o.pacman, c.paquetes) : null;
    if (paquetes !== c.paquetes) {
      c.paquetes = paquetes;
      cambio = true;
    }
    if (cambio) {
      const texto = JSON.stringify(c);
      // El tope de disco: si algún día no entra, la próxima vez se vuelve a leer git.
      if (texto.length <= CACHE_MAX) await escribirAtomico(archivoCache(o.paState), texto).catch(() => {});
    }
    return cambio;
  }

  /** Una sola lectura a la vez. */
  const refrescar = () => (enVuelo ??= refrescarYa().finally(() => (enVuelo = null)));

  async function armar(actualizando: boolean): Promise<Registro> {
    const c = cache ?? cacheVacio();
    const lista = ultimas && ahora() - ultimas.ts < 1000 ? ultimas.lista : await carpetas(o, await casaDe(o));
    const anot = await anotados(o.paState);
    const tipos = tiposPorHash(anot);
    const ms = ahora();
    const hoy = dia(ms);
    const enMasa = masivos(lista.flatMap((x) => (c.repos[x.dir] ? [c.repos[x.dir]!.commits] : [])), dia);

    // Del nombre que trae el historial de tokens a la carpeta.
    const duenos = new Map<string, string>();
    for (const x of lista) for (const n of [slugDe(x.dir), slugDe(x.p.ruta), x.p.nombre, ...x.p.alias]) if (!duenos.has(n.toLowerCase())) duenos.set(n.toLowerCase(), x.dir);
    const filas = Object.values(c.uso).flatMap((m) => m.filas);
    const duenoDe = (p: string) => duenos.get(p.toLowerCase()) ?? null;
    const uso7 = repartirUso(filas, hoy, 7, duenoDe);
    const uso30 = repartirUso(filas, hoy, DIAS, duenoDe);

    const proyectos: ProyectoRegistro[] = [];
    const grupo = (): GrupoFuera => ({ dias: new Array<number>(DIAS).fill(0), total7: 0, total30: 0, lugares: [], uso7: usoVacio(), uso30: usoVacio() });
    const fuera = { server: grupo(), configuracion: grupo() };
    const sumarA = (u: UsoTokens, v: UsoTokens | undefined) => {
      if (!v) return;
      for (const rol of ["lider", "worker", "subagente"] as const) sumarUso(u, rol, v.porRol[rol]);
      u.parte += v.parte;
    };
    for (const x of lista) {
      const e = c.repos[x.dir];
      if (!e || !e.commits.length) continue;
      const n: Cambios = contar(e.commits, { hoy, dia, masivos: enMasa, tipoDe: (h) => tipos.get(h) ?? null });
      if (x.grupo !== "proyecto") {
        const g = fuera[x.grupo];
        n.dias.forEach((v, i) => (g.dias[i]! += v));
        g.total7 += n.total7;
        g.total30 += n.total30;
        g.lugares.push({ nombre: x.p.nombre, total7: n.total7, total30: n.total30, diasSinTocar: n.diasSinTocar });
        sumarA(g.uso7, uso7.get(x.dir));
        sumarA(g.uso30, uso30.get(x.dir));
        continue;
      }
      const primerCambio = e.primero ? e.primero * 1000 : null;
      proyectos.push({
        nombre: x.p.nombre,
        slug: slugDe(x.dir),
        ruta: x.dir,
        estadoRegistry: x.p.estado,
        ...n,
        estado: estadoDe(n.total7, n.anterior7),
        nuevo: primerCambio !== null && diasEntre(dia(primerCambio), hoy) < DIAS,
        primerCambio,
        uso7: uso7.get(x.dir) ?? usoVacio(),
        uso30: uso30.get(x.dir) ?? usoVacio(),
      });
    }
    proyectos.sort((a, b) => b.total7 - a.total7 || b.total30 - a.total30 || (b.ultimoCambio ?? 0) - (a.ultimoCambio ?? 0));
    for (const g of Object.values(fuera)) g.lugares.sort((a, b) => b.total7 - a.total7 || b.total30 - a.total30);

    const total = { total7: 0, anterior7: 0, total30: 0, tocados7: 0, tipos7: conteoVacio(), tipos30: conteoVacio() };
    for (const p of proyectos) {
      total.total7 += p.total7;
      total.anterior7 += p.anterior7;
      total.total30 += p.total30;
      if (p.total7) total.tocados7++;
      sumarConteo(total.tipos7, p.tipos7);
      sumarConteo(total.tipos30, p.tipos30);
    }

    return {
      version: 1,
      generado: ms,
      hoy,
      actualizando,
      total,
      proyectos,
      fuera: { ...fuera, paquetes: c.paquetes ? resumenPaquetes(c.paquetes.filas, hoy) : null, sueltos: { uso7: uso7.get("") ?? usoVacio(), uso30: uso30.get("") ?? usoVacio() } },
      sinGit: lista.filter((x) => sinGit.has(x.dir) || c.repos[x.dir]?.commits.length === 0).map((x) => x.p.nombre),
      rotos: lista.filter((x) => rotos.has(x.dir)).map((x) => x.p.nombre),
    };
  }

  return {
    refrescar,
    /**
     * `esperar`: contesta con git al día (así lo usa `pa`). Sin eso, con caché contesta enseguida: si la lectura de atrás tarda,
     * sale lo sabido con `actualizando` y después avisa `alCambiar`. La primera vez, sin caché, hay que esperar.
     */
    async leer(q: { esperar?: boolean } = {}): Promise<Registro> {
      cache ??= await cargarCache(o.paState);
      const habia = cache !== null;
      const lectura = refrescar();
      if (q.esperar || !habia) {
        await lectura;
        return armar(false);
      }
      let reloj: NodeJS.Timeout | undefined;
      const llego = await Promise.race([lectura.then(() => true, () => true), new Promise<boolean>((r) => (reloj = setTimeout(() => r(false), ESPERA_MS)))]);
      clearTimeout(reloj);
      if (!llego) void lectura.then((cambio) => cambio && o.alCambiar?.(), () => {});
      return armar(!llego);
    },

    /** Los últimos cambios de un proyecto, con el chat de cada uno cuando se sabe. */
    async cambios(proyecto: string, cuantos = 20): Promise<CambiosProyecto | null> {
      const q = proyecto.toLowerCase();
      const lista = await carpetas(o, await casaDe(o));
      const x = lista.find((y) => y.p.nombre.toLowerCase() === q) ?? lista.find((y) => slugDe(y.dir) === q || y.p.alias.some((a) => a.toLowerCase() === q));
      if (!x) return null;
      await refrescar();
      const c = cache ?? cacheVacio();
      const enMasa = masivos(lista.flatMap((y) => (c.repos[y.dir] ? [c.repos[y.dir]!.commits] : [])), dia);
      const ultimos = [...(c.repos[x.dir]?.commits ?? [])]
        .sort((a, b) => b[1] - a[1])
        .filter(([, ts, asunto]) => !enMasa.has(claveMasivo(dia(ts * 1000), asunto)))
        .slice(0, Math.min(100, Math.max(1, Math.floor(cuantos) || 20)));
      const anot = await anotados(o.paState);
      const deCommit = new Map<string, Anotado>();
      for (const a of anot) for (const h of a.commits) deCommit.set(h, a);
      const viejos = await deIntegradas(slugDe(x.dir), x.dir, ultimos.filter(([h]) => !deCommit.has(h)));
      return {
        proyecto: x.p.nombre,
        cambios: ultimos.map(([hash, ts, asunto, regla]): CambioProyecto => {
          const a = deCommit.get(hash);
          const v = a ? { corrida: a.corrida, jefe: a.jefe, jefeId: a.jefeId } : viejos.get(hash);
          return {
            hash,
            ts: ts * 1000,
            asunto,
            tipo: a?.tipo ?? (regla || null),
            frase: a?.frase ?? null,
            chat: v?.jefeId ? { id: v.jefeId, nombre: v.jefe } : null,
            corrida: v?.corrida ?? null,
          };
        }),
      };
    },

    /** Lo que integraron los workers de un chat. */
    async delChat(jefeId: string): Promise<RenglonChat[]> {
      const revertidas = new Set<string>();
      for (const f of await integradas()) {
        if (f[9] === "revertida") revertidas.add(f[1]!);
        else revertidas.delete(f[1]!);
      }
      return renglonesDe(await anotados(o.paState), jefeId, revertidas);
    },

    /** Para `tablero ficha`: la semana de una carpeta según el caché (null: no hay dato, y no se lee todo git por una ficha). */
    async semana(ruta: string): Promise<{ total7: number; ultimo: string } | null> {
      cache ??= await cargarCache(o.paState);
      const dir = await realpath(ruta).catch(() => ruta);
      let e = cache?.repos[dir];
      if (!cache || !e) return null;
      const head = await headActual(dir, await casaDe(o));
      if (head && head !== e.head) e = { ...(await leerRepo(dir, e.excluidas, head, ahora())), excluidas: e.excluidas };
      const enMasa = masivos(Object.values({ ...cache.repos, [dir]: e }).map((r) => r.commits), dia);
      const n = contar(e.commits, { hoy: dia(ahora()), dia, masivos: enMasa, tipoDe: () => null });
      const ultimo = [...e.commits].sort((a, b) => b[1] - a[1]).find(([, ts, asunto]) => !enMasa.has(claveMasivo(dia(ts * 1000), asunto)));
      return n.total7 && ultimo ? { total7: n.total7, ultimo: ultimo[2] } : null;
    },
  };

  async function integradas(): Promise<string[][]> {
    const t = await readFile(path.join(o.paState, "integradas.tsv"), "utf8").catch(() => "");
    return t.split("\n").slice(1).filter(Boolean).map((l) => l.split("\t"));
  }

  /** Para lo integrado antes de que existiera el registro: de qué corrida es cada commit, por integradas.tsv. */
  async function deIntegradas(slug: string, dir: string, faltan: readonly (readonly [string, number, ...unknown[]])[]) {
    const r = new Map<string, { corrida: string; jefe: string; jefeId: string }>();
    if (!faltan.length) return r;
    const buscados = new Set(faltan.map(([h]) => h));
    // Se integra después de commitear: una fila anterior al más viejo de los buscados no puede traerlo.
    const desde = (Math.min(...faltan.map(([, ts]) => ts)) - 86_400) * 1000;
    const filas = (await integradas())
      .filter((f) => f[2] === slug && f[9] === "integrada" && Number(f[7]) > 0 && Date.parse(f[0]!) >= desde)
      .reverse()
      .slice(0, 80);
    for (const [, id, , , , antes, despues] of filas) {
      if (!buscados.size) break;
      if (!/^[0-9A-Za-z._-]+$/.test(id!) || !/^[0-9a-f]+$/.test(antes!) || !/^[0-9a-f]+$/.test(despues!)) continue;
      const k = `${antes}..${despues}`;
      let hashes = rangos.get(k);
      if (!hashes) {
        hashes = await correrGit(dir, ["rev-list", "--max-count=200", k]).then((s) => s.split("\n").filter(Boolean), () => []);
        if (rangos.size > 500) rangos.clear();
        rangos.set(k, hashes);
      }
      const mios = hashes.filter((h) => buscados.has(h));
      if (!mios.length) continue;
      const jefe = await jefeDe(path.join(o.paState, slug, id!));
      for (const h of mios) {
        r.set(h, { corrida: id!, ...jefe });
        buscados.delete(h);
      }
    }
    return r;
  }
}

/** El chat que lanzó una corrida, por lo que `pa` dejó escrito. */
export async function jefeDe(base: string): Promise<{ jefe: string; jefeId: string }> {
  for (const ext of ["corrida", "jefe", "hilo"]) {
    const t = await readFile(`${base}.${ext}`, "utf8").catch(() => "");
    const jefeId = /^jefe_id=(.*)$/m.exec(t)?.[1]?.trim() ?? "";
    if (jefeId) return { jefeId, jefe: /^jefe=(.*)$/m.exec(t)?.[1]?.trim() ?? "" };
  }
  return { jefe: "", jefeId: "" };
}

function tiposPorHash(anot: readonly Anotado[]): Map<string, TipoCambio> {
  const r = new Map<string, TipoCambio>();
  for (const a of anot) if (a.tipo) for (const h of a.commits) r.set(h, a.tipo);
  return r;
}

function resumenPaquetes(filas: readonly PaqueteLeido[], hoy: string): Paquetes {
  const r: Paquetes = { puestos7: 0, sacados7: 0, puestos30: 0, sacados30: 0, ultimos: [] };
  for (const [d, accion, nombre] of filas) {
    const hace = diasEntre(d, hoy);
    if (hace >= DIAS) continue;
    r[accion === "puesto" ? "puestos30" : "sacados30"]++;
    if (hace < 7) r[accion === "puesto" ? "puestos7" : "sacados7"]++;
    r.ultimos.push({ dia: d, accion, nombre });
  }
  r.ultimos = r.ultimos.slice(-40).reverse();
  return r;
}
