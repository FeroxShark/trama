// Lo que el usuario le cambia a la barra a mano (B20): `~/.local/state/hilos/nombres.json`,
// archivo propio de la app (`pa` no tiene títulos). `titulos`: id de un run o
// session_id de un líder → título que gana sobre la tarea o el nombre;
// `proyectos`: session_id → carpeta (slug) a la que se movió un líder (elegida a mano: nunca se pierde);
// `fijadas`: session_id → carpeta que la barra decidió sola (por sus workers o su primer mensaje) y que, ya decidida,
// no se recalcula (`armarArbol`); mover a mano la pisa;
// `ocultos`: carpetas con los workers terminados escondidos; `orden`: el orden
// que puso arrastrando (carpetas, y líderes por carpeta); `anclados`: los session_id
// fijados arriba de la barra, en el orden en que se fijaron (nada que ver con `fijadas`); `anclados_ts`: cuándo.
// Con otras máquinas (`conMaquinas`) el fijado vive en la dueña del chat: `anclados` se ve con lo de todas, y en el archivo
// un id con prefijo es uno que todavía no se le pudo mandar; `anclados_soltar`, los que falta soltar allá; `anclados_otras`, lo
// último que dijo cada una (para que no se pierda con la máquina caída). Sin imports
// locales (el archivo y la escritura atómica vienen de nucleo.ts): lo prueba
// `tests/nombres.test.ts`.
import { readFile } from "node:fs/promises";
import { conReintento } from "./reintento.ts";

const VERSION = 1;
/** Un título más largo que esto se corta: es una fila de la barra, no un párrafo. */
export const TITULO_MAX = 200;

/** Lo que el usuario reordenó arrastrando: lo listado va primero y en ese orden (`src/barra/orden.ts`). */
export type Orden = { carpetas: string[]; lideres: Record<string, string[]> };
export type Nombres = { titulos: Record<string, string>; proyectos: Record<string, string>; fijadas: Record<string, string>; ocultos: string[]; anclados: string[]; orden: Orden; anclados_ts?: Record<string, number> };
/** Un chat fijado en otra máquina, con su id de allá. `ts` (epoch ms): cuándo se fijó; 0, no se sabe (una versión que no lo anota). */
export type Fijado = { id: string; ts: number };
/** Lo que falta hacer en la dueña del chat. Al soltar, `ts` es el del fijado que se soltó: si allá lo volvieron a fijar después, queda. */
export type FijadoPendiente = Fijado & { si: boolean };
/** Las otras máquinas: su id es el prefijo de sus chats. `mandar`: hay algo pendiente para esa. */
export type OtrasMaquinas = { esta: string; ids: readonly string[]; mandar(maquina: string): void };
/** Lo que se guarda y no sale del almacén. */
type Guardado = Nombres & { anclados_ts: Record<string, number>; anclados_soltar: Record<string, number>; anclados_otras: Record<string, Fijado[]> };
/** Lo que se les avisa a las otras ventanas cuando cambia (el orden va aparte, en `nombres:orden`). */
export type CambioNombres = Omit<Nombres, "orden">;
/** Tope de una lista del orden: lo que mande de más un cliente roto no llena el archivo. */
export const ORDEN_MAX = 2000;

const texto = (x: unknown): x is string => typeof x === "string" && x !== "";
const mapa = (x: unknown): Record<string, string> =>
  x && typeof x === "object" && !Array.isArray(x)
    ? Object.fromEntries(Object.entries(x).filter((e): e is [string, string] => texto(e[1])))
    : {};

const lista = (x: unknown): string[] => (Array.isArray(x) ? [...new Set(x.filter(texto))].slice(0, ORDEN_MAX) : []);

const hora = (x: unknown): number => (typeof x === "number" && Number.isFinite(x) && x > 0 ? x : 0);
const horas = (x: unknown): Record<string, number> =>
  x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).flatMap(([k, v]) => (typeof v === "number" ? [[k, hora(v)]] : []))) : {};
const fijados = (x: unknown): Fijado[] =>
  Array.isArray(x) ? x.flatMap((f) => (texto(f?.id) ? [{ id: f.id, ts: hora(f.ts) }] : [])).slice(0, ORDEN_MAX) : [];

/** Lo fijado en la máquina que contesta (`nombres:leer`, `nombres:cambio`): sólo lo suyo, no lo que juntó de otras. `null`: no lo dice. */
export function fijadosDe(x: unknown): Fijado[] | null {
  const n = x as { anclados?: unknown; anclados_ts?: unknown } | null;
  if (!n || !Array.isArray(n.anclados)) return null;
  const ts = horas(n.anclados_ts);
  return lista(n.anclados).filter((id) => !id.includes(":")).map((id) => ({ id, ts: ts[id] ?? 0 }));
}

/** El orden como se guarda: listas de textos sin repetir; una carpeta sin líderes listados no queda. */
export function limpiarOrden(x: unknown): Orden {
  const o = x && typeof x === "object" && !Array.isArray(x) ? (x as { carpetas?: unknown; lideres?: unknown; prioridad?: unknown; modo?: unknown }) : {};
  const lideres: Record<string, string[]> = {};
  if (o.lideres && typeof o.lideres === "object" && !Array.isArray(o.lideres))
    for (const [p, v] of Object.entries(o.lideres).slice(0, ORDEN_MAX)) {
      const ids = lista(v);
      if (ids.length) lideres[p] = ids;
    }
  return { carpetas: lista(o.carpetas), lideres, ...(typeof o.prioridad === "boolean" ? { prioridad: o.prioridad } : {}), ...(o.modo === "az" || o.modo === "recientes" || o.modo === "proyecto" ? { modo: o.modo } : {}) };
}

/** Un título como se guarda: una línea, sin espacios de más, corto. */
export const limpiarTitulo = (t: string) => t.replace(/\s+/g, " ").trim().slice(0, TITULO_MAX);

/** ¿Es un JSON válido de otra `version`? (Distinto de un archivo roto.) */
function versionAjena(crudo: string): boolean {
  try {
    const v = JSON.parse(crudo)?.version;
    return v !== undefined && v !== VERSION;
  } catch {
    return false;
  }
}

const VACIO = (): Guardado => ({ titulos: {}, proyectos: {}, fijadas: {}, ocultos: [], anclados: [], anclados_ts: {}, anclados_soltar: {}, anclados_otras: {}, orden: { carpetas: [], lideres: {} } });

/** Lo que hay en el archivo, o `null` si no es un nombres.json de esta versión. */
function deTexto(crudo: string): Guardado | null {
  try {
    const j = JSON.parse(crudo);
    if (j?.version !== VERSION) return null;
    return { titulos: mapa(j.titulos), proyectos: mapa(j.proyectos), fijadas: mapa(j.fijadas), ocultos: Array.isArray(j.ocultos) ? j.ocultos.filter(texto) : [], anclados: Array.isArray(j.anclados) ? [...new Set<string>(j.anclados.filter(texto))] : [], anclados_ts: horas(j.anclados_ts), anclados_soltar: horas(j.anclados_soltar),
      anclados_otras: j.anclados_otras && typeof j.anclados_otras === "object" ? Object.fromEntries(Object.entries(j.anclados_otras).map(([m, v]) => [m, fijados(v)])) : {}, orden: limpiarOrden(j.orden) };
  } catch {
    return null;
  }
}

export function almacenNombres(archivo: string, escribir: (archivo: string, texto: string) => Promise<void>, reintento?: number) {
  let nombres: Guardado | null = null;
  let avisar: ((c: CambioNombres, junto: boolean) => void) | null = null;
  let otras: OtrasMaquinas | null = null;

  /** La otra máquina (de las configuradas) dueña de ese chat; `null`: es de acá, o de una que ya no está. */
  const maquinaDe = (id: string) => otras?.ids.find((m) => id.startsWith(`${m}:`)) ?? null;
  const conocido = (n: Guardado, m: string, pid: string) => n.anclados_otras[m]?.find((f) => `${m}:${f.id}` === pid);
  /**
   * Lo que se ve fijado: lo de acá, lo de las otras y lo que falta mandarles. El mismo orden en todos los aparatos: por
   * la hora en que se fijó y, sin hora, por máquina y lugar en su lista.
   */
  function vistos(n: Guardado): Fijado[] {
    const todos = new Map<string, Fijado & { m: string; lugar: number }>();
    const sumar = (id: string, ts: number, m: string) => void (todos.has(id) || todos.set(id, { id, ts, m, lugar: todos.size }));
    if (!otras) return n.anclados.map((id) => ({ id, ts: n.anclados_ts[id] ?? 0 }));
    for (const m of otras.ids)
      for (const f of n.anclados_otras[m] ?? []) {
        const suelto = n.anclados_soltar[`${m}:${f.id}`];
        if (suelto === undefined || (suelto && f.ts && suelto !== f.ts)) sumar(`${m}:${f.id}`, f.ts, m);
      }
    for (const id of n.anclados) sumar(id, n.anclados_ts[id] ?? 0, id.includes(":") ? id.slice(0, id.indexOf(":")) : otras.esta);
    return [...todos.values()].sort((a, b) => a.ts - b.ts || (a.m < b.m ? -1 : a.m > b.m ? 1 : a.lugar - b.lugar)).map(({ id, ts }) => ({ id, ts }));
  }
  function ver(n: Guardado): Nombres {
    const { titulos, proyectos, fijadas, ocultos, orden } = n;
    const f = vistos(n);
    const conHora = f.filter((x) => x.ts);
    return { titulos, proyectos, fijadas, ocultos, anclados: f.map((x) => x.id), ...(conHora.length ? { anclados_ts: Object.fromEntries(conHora.map((x) => [x.id, x.ts])) } : {}), orden };
  }
  /** `junto`: lo que cambió es de otra máquina (a las demás no se les devuelve). */
  const cambio = (n: Guardado, junto = false) => {
    if (!avisar) return;
    const { orden: _, ...c } = ver(n);
    avisar(c, junto);
  };
  /** La hora de uno que se fija ahora: después de todo lo fijado, aunque el reloj de otra máquina esté adelantado. */
  const ahora = (n: Guardado) => vistos(n).reduce((t, f) => Math.max(t, f.ts + 1), Date.now());
  /** Suma uno en su lugar según la hora. */
  function poner(n: Guardado, id: string, ts: number) {
    const k = n.anclados.findIndex((x) => (n.anclados_ts[x] ?? 0) > ts);
    n.anclados = k < 0 ? [...n.anclados, id] : [...n.anclados.slice(0, k), id, ...n.anclados.slice(k)];
    if (ts) n.anclados_ts[id] = ts;
  }
  function sacar(n: Guardado, id: string) {
    n.anclados = n.anclados.filter((x) => x !== id);
    delete n.anclados_ts[id];
  }

  /**
   * Lo guardado. Un archivo que falta es "todavía nada" (se recuerda); uno que no se pudo leer (bloqueado un instante, roto a
   * medias) NO se da por vacío para siempre: se lee el `.bak`, y no se recuerda, así la próxima lectura vuelve a intentar.
   * Si no hay de dónde leer, `fiel` es false: escribir encima borraría lo que el usuario eligió a mano.
   */
  /** Una sola lectura a la vez: dos pedidos juntos al arrancar no arman dos copias y se pisan los cambios del otro. */
  let leyendo: Promise<{ n: Guardado; fiel: boolean }> | null = null;
  function cargar(): Promise<{ n: Guardado; fiel: boolean }> {
    if (nombres) return Promise.resolve({ n: nombres, fiel: true });
    return (leyendo ??= leerDisco().finally(() => (leyendo = null)));
  }

  async function leerDisco(): Promise<{ n: Guardado; fiel: boolean }> {
    let crudo: string | null = null;
    let codigo: string | undefined;
    try {
      crudo = await readFile(archivo, "utf8");
    } catch (e) {
      codigo = (e as NodeJS.ErrnoException)?.code;
    }
    if (crudo !== null) {
      const n = deTexto(crudo);
      if (n) {
        return { n: (nombres = n), fiel: true };
      }
      // De otra versión: vacío, como siempre. Roto: se prueba el respaldo.
      if (versionAjena(crudo)) return { n: (nombres = VACIO()), fiel: true };
    }
    const bak = await readFile(`${archivo}.bak`, "utf8").then(
      deTexto,
      () => null,
    );
    if (crudo === null && codigo !== "ENOENT") return { n: bak ?? VACIO(), fiel: false };
    return { n: (nombres = bak ?? VACIO()), fiel: true };
  }

  async function leer(): Promise<Nombres> {
    return ver((await cargar()).n);
  }

  /** Para escribir: el estado real, o nada (se rechaza) si no se pudo leer, antes que pisar lo elegido a mano. */
  async function paraEscribir(): Promise<Guardado> {
    let c = await cargar();
    if (!c.fiel) c = await cargar();
    if (!c.fiel) throw new Error("nombres.json no se pudo leer");
    nombres = c.n;
    return c.n;
  }

  /**
   * Una escritura a la vez y en orden (reintento.ts): dos cambios juntos no pueden pisarse en disco ni ganar el más viejo, cualquiera sea `escribir`.
   * El texto se arma recién al escribir: lleva todo lo cambiado hasta ahí. Una escritura que falla se la dice a quien la pidió y se reintenta.
   */
  const guardar = conReintento(async () => {
    const texto = JSON.stringify({ version: VERSION, ...nombres });
    await escribir(archivo, texto);
    // El respaldo es igual a lo último que se escribió bien: si el archivo se rompe después (cortado a medias, truncado),
    // se vuelve a eso sin perder lo elegido a mano.
    await escribir(`${archivo}.bak`, texto).catch(() => {});
  }, { reintento });

  /** Fijar o soltar uno de otra máquina: queda pendiente (se ve ya) y se le manda; si no se puede ahora, al reconectar. */
  async function anclarAlla(m: string, pid: string, si: boolean) {
    const n = await paraEscribir();
    const alla = conocido(n, m, pid);
    const falta = n.anclados.includes(pid);
    const suelto = n.anclados_soltar[pid] !== undefined;
    if (si) {
      if (falta || (alla && !suelto)) return;
      delete n.anclados_soltar[pid];
      poner(n, pid, alla?.ts || ahora(n));
    } else {
      if (!falta && (!alla || suelto)) return;
      // Uno pendiente puede estar yendo en este momento: también se suelta allá.
      n.anclados_soltar[pid] = alla?.ts ?? n.anclados_ts[pid] ?? 0;
      sacar(n, pid);
    }
    cambio(n, true);
    otras?.mandar(m);
    await guardar();
  }

  return {
    leer,
    /** Con qué otras máquinas se juntan los fijados (`null`: ninguna, todo es de acá). */
    conMaquinas(o: OtrasMaquinas | null) {
      const habia = otras;
      otras = o;
      if (nombres && (o || habia)) cambio(nombres, true);
    },
    /** Lo que hay fijado ahora en otra máquina, dicho por ella. */
    async conocer(m: string, lista: Fijado[]) {
      const n = await paraEscribir();
      if (JSON.stringify(n.anclados_otras[m] ?? []) === JSON.stringify(lista)) return;
      const antes = JSON.stringify(vistos(n));
      if (lista.length) n.anclados_otras[m] = lista;
      else delete n.anclados_otras[m];
      if (JSON.stringify(vistos(n)) !== antes) cambio(n, true);
      await guardar();
    },
    /** Lo que falta mandarle a otra máquina, con los ids de allá. */
    async pendientes(m: string): Promise<FijadoPendiente[]> {
      const { n } = await cargar();
      const suyos = (ids: string[]) => ids.filter((id) => maquinaDe(id) === m);
      return [
        ...suyos(Object.keys(n.anclados_soltar)).map((id) => ({ id: id.slice(m.length + 1), si: false, ts: n.anclados_soltar[id]! })),
        ...suyos(n.anclados).map((id) => ({ id: id.slice(m.length + 1), si: true, ts: n.anclados_ts[id] ?? 0 })),
      ];
    },
    /** Ya se hizo allá (y `conocer` ya lo sabe). Lo que cambió mientras viajaba sigue pendiente. */
    async cumplir(m: string, hechos: readonly FijadoPendiente[]) {
      const n = await paraEscribir();
      const antes = JSON.stringify(vistos(n));
      for (const h of hechos) {
        const pid = `${m}:${h.id}`;
        if (!h.si) n.anclados_soltar[pid] === h.ts && delete n.anclados_soltar[pid];
        else if (n.anclados.includes(pid) && (n.anclados_ts[pid] ?? 0) === h.ts) sacar(n, pid);
      }
      if (JSON.stringify(vistos(n)) !== antes) cambio(n, true);
      await guardar();
    },
    /** Quién reparte lo que cambió (nucleo.ts): sale de acá, así vale para todo el que escriba. Con el cambio ya en memoria, antes del disco. */
    alCambiar(fn: (c: CambioNombres, junto: boolean) => void) {
      avisar = fn;
    },
    /** El título de un run o un líder; vacío lo borra (vuelve la tarea o el nombre de siempre). */
    async titulo(id: unknown, titulo: unknown) {
      if (!texto(id) || typeof titulo !== "string") return;
      const n = await paraEscribir();
      const t = limpiarTitulo(titulo);
      const antes = n.titulos[id];
      if (t) n.titulos[id] = t;
      else delete n.titulos[id];
      if (n.titulos[id] !== antes) cambio(n);
      await guardar();
    },
    /**
     * La carpeta de un líder (Mover a proyecto…); `null` la vuelve a la de sus workers o su primer mensaje (también
     * olvida la que se había fijado sola). Con `fijada`, no es una elección: es la que decidió la barra y ya no se recalcula;
     * nunca pisa lo elegido a mano.
     */
    async proyecto(sid: unknown, slug: unknown, fijada?: unknown) {
      if (!texto(sid) || (slug !== null && !texto(slug))) return;
      const n = await paraEscribir();
      const antes = JSON.stringify([n.proyectos[sid], n.fijadas[sid]]);
      if (fijada === true) {
        if (!slug || n.proyectos[sid] || n.fijadas[sid] === slug) return;
        n.fijadas[sid] = slug;
      } else {
        delete n.fijadas[sid];
        if (slug) n.proyectos[sid] = slug;
        else delete n.proyectos[sid];
      }
      if (JSON.stringify([n.proyectos[sid], n.fijadas[sid]]) !== antes) cambio(n);
      await guardar();
    },
    /** Esconder (o volver a mostrar) los workers terminados de una carpeta. */
    async oculto(slug: unknown, si: unknown) {
      if (!texto(slug) || typeof si !== "boolean") return;
      const n = await paraEscribir();
      const estaba = n.ocultos.includes(slug);
      n.ocultos = n.ocultos.filter((x) => x !== slug);
      if (si) n.ocultos.push(slug);
      if (estaba !== si) cambio(n);
      await guardar();
    },
    /**
     * Fijar un chat arriba (`si`) o soltarlo. El nuevo va al final; repetir no cambia nada. `ts` lo manda otra máquina
     * (`FijadoPendiente`): cuándo se fijó, o cuál es el fijado que se soltó.
     */
    async anclar(sid: unknown, si: unknown, ts?: unknown) {
      if (!texto(sid) || typeof si !== "boolean") return;
      const m = maquinaDe(sid);
      if (m) return anclarAlla(m, sid, si);
      const n = await paraEscribir();
      if (n.anclados.includes(sid) === si) return;
      if (si) poner(n, sid, typeof ts === "number" ? hora(ts) : ahora(n));
      else {
        const suyo = n.anclados_ts[sid];
        if (suyo && hora(ts) && suyo !== ts) return;
        sacar(n, sid);
      }
      cambio(n);
      await guardar();
    },
    /** La conversación sigue en otro session_id: si estaba fijada, el nuevo ocupa su lugar. */
    async relevarAnclado(de: unknown, a: unknown) {
      if (!texto(de) || !texto(a) || de === a) return;
      const n = await paraEscribir();
      // De un chat de otra máquina, lo ya fijado lo releva ella; acá, sólo lo que falta mandarle.
      const soltar = n.anclados_soltar[de];
      if (soltar !== undefined) {
        delete n.anclados_soltar[de];
        n.anclados_soltar[a] = soltar;
      } else if (!n.anclados.includes(de)) return;
      const ts = n.anclados_ts[n.anclados.find((x) => x === de || x === a) ?? ""];
      n.anclados = [...new Set(n.anclados.map((x) => (x === de ? a : x)))];
      delete n.anclados_ts[de];
      if (ts) n.anclados_ts[a] = ts;
      const m = maquinaDe(a);
      cambio(n, m !== null);
      if (m) otras?.mandar(m);
      await guardar();
    },
    /** El orden entero que quedó tras arrastrar (ya sin lo que no existe); devuelve lo guardado. */
    async orden(orden: unknown): Promise<Nombres> {
      const n = await paraEscribir();
      n.orden = limpiarOrden(orden);
      await guardar();
      return ver(n);
    },
  };
}
