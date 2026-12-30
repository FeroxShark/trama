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
// último que dijo cada una (para que no se pierda con la máquina caída); `anclados_relojes`, su hora más alta. De los chats de acá,
// `anclados_soltados` recuerda cuándo se soltó cada uno: un «fijar» repetido o viejo que llega tarde de otra máquina no lo revive. Sin imports
// locales (el archivo y la escritura atómica vienen de nucleo.ts): lo prueba
// `tests/nombres.test.ts`.
import { readFile } from "node:fs/promises";
import { conReintento } from "./reintento.ts";

const VERSION = 1;
/** Un título más largo que esto se corta: es una fila de la barra, no un párrafo. */
export const TITULO_MAX = 200;

/** Lo que el usuario reordenó arrastrando: lo listado va primero y en ese orden (`src/barra/orden.ts`). */
export type Orden = { carpetas: string[]; lideres: Record<string, string[]> };
export type Nombres = { titulos: Record<string, string>; proyectos: Record<string, string>; fijadas: Record<string, string>; ocultos: string[]; anclados: string[]; orden: Orden; anclados_ts?: Record<string, number>; anclados_reloj?: number; ilegible?: true };
/**
 * Un chat fijado en otra máquina, con su id de allá. `ts` (epoch ms): cuándo se fijó; 0, no se sabe (una versión que no lo anota).
 * `crudo`: la hora como la dijo ella, si estaba tan adelantada que acá se recortó.
 */
export type Fijado = { id: string; ts: number; crudo?: number };
/** Lo fijado en una máquina. `reloj`: la hora del último que soltó; lo que se fije después tiene que ser mayor. */
export type FijadosDichos = { lista: Fijado[]; reloj: number };
/** Lo que falta hacer en la dueña del chat, y cuándo se hizo: gana lo último. */
export type FijadoPendiente = Fijado & { si: boolean };
/** Las otras máquinas: su id es el prefijo de sus chats. `mandar`: hay algo pendiente para esa. */
export type OtrasMaquinas = { esta: string; ids: readonly string[]; mandar(maquina: string): void };
/** Lo que se guarda y no sale del almacén. */
type Guardado = Nombres & { anclados_ts: Record<string, number>; anclados_soltar: Record<string, number>; anclados_otras: Record<string, Fijado[]>; anclados_relojes: Record<string, number>; anclados_soltados: Record<string, Soltado>; anclados_pedidos: Record<string, number> };
/** Uno de acá que se soltó. `pedido`: la hora adelantada con que otra máquina lo había fijado (`anclados_pedidos`), por si la repite.
 * `crudo`: lo mismo con la hora del «soltar», si se recortó. */
type Soltado = { ts: number; pedido?: number; crudo?: number };
/** Cuánto puede adelantarse la hora que dice otra máquina: más que esto se recorta. */
export const MARGEN_HORA = 60_000;
/** Cuántos soltados se recuerdan: los últimos. */
export const SOLTADOS_MAX = 500;
/** La hora más grande que entiende `Date`. */
const HORA_MAX = 8.64e15;
/** Un id de chat, como en el resto del motor (historial.ts, consumo.ts). El de otra máquina lleva una sola vez su prefijo. */
const SID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const SID_GUARDADO = /^(?:[a-z][a-z0-9-]{0,15}:)?[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;/** Lo que se les avisa a las otras ventanas cuando cambia (el orden va aparte, en `nombres:orden`). */
export type CambioNombres = Omit<Nombres, "orden">;
/** Tope de una lista del orden: lo que mande de más un cliente roto no llena el archivo. */
export const ORDEN_MAX = 2000;

const texto = (x: unknown): x is string => typeof x === "string" && x !== "";
const mapa = (x: unknown): Record<string, string> =>
  x && typeof x === "object" && !Array.isArray(x)
    ? Object.fromEntries(Object.entries(x).filter((e): e is [string, string] => texto(e[1])))
    : {};

const lista = (x: unknown): string[] => (Array.isArray(x) ? [...new Set(x.filter(texto))].slice(0, ORDEN_MAX) : []);

const hora = (x: unknown): number => (typeof x === "number" && Number.isFinite(x) && x > 0 ? Math.min(x, HORA_MAX) : 0);
const recortar = (ts: number) => Math.min(ts, Date.now() + MARGEN_HORA);
const crudo = (f: Fijado) => f.crudo ?? f.ts;
const horas = (x: unknown): Record<string, number> =>
  x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).flatMap(([k, v]) => (typeof v === "number" && SID_GUARDADO.test(k) ? [[k, hora(v)]] : []))) : {};
const fijados = (x: unknown): Fijado[] =>
  Array.isArray(x) ? x.flatMap((f) => (texto(f?.id) && SID.test(f.id) ? [{ id: f.id, ts: hora(f.ts), ...(hora(f.crudo) ? { crudo: hora(f.crudo) } : {}) }] : [])).slice(0, ORDEN_MAX) : [];
const soltados = (x: unknown): Record<string, Soltado> =>
  x && typeof x === "object" && !Array.isArray(x)
    ? Object.fromEntries(Object.entries(x).flatMap(([k, v]) => (SID.test(k) && hora(v?.ts) ? [[k, { ts: hora(v.ts), ...(hora(v.pedido) ? { pedido: hora(v.pedido) } : {}), ...(hora(v.crudo) ? { crudo: hora(v.crudo) } : {}) }]] : [])).slice(-SOLTADOS_MAX))
    : {};
/** Los fijados del archivo con su hora. Los de una versión que no la anotaba se numeran: quedan en el orden que se veía, antes que todo lo nuevo. */
function conHoras(ids: string[], ts: Record<string, number>): Record<string, number> {
  let antes = 0;
  return Object.fromEntries(ids.map((id) => [id, (antes = ts[id] || antes + 1)]));
}

/** Lo fijado en la máquina que contesta (`nombres:leer`, `nombres:cambio`): sólo lo suyo, no lo que juntó de otras. `null`: no lo dice, o no pudo leerlo. */
export function fijadosDe(x: unknown): FijadosDichos | null {
  const n = x as { anclados?: unknown; anclados_ts?: unknown; anclados_reloj?: unknown; ilegible?: unknown } | null;
  if (!n || !Array.isArray(n.anclados) || n.ilegible) return null;
  const ts = horas(n.anclados_ts);
  return { lista: lista(n.anclados).filter((id) => SID.test(id)).map((id) => ({ id, ts: ts[id] ?? 0 })), reloj: hora(n.anclados_reloj) };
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

const VACIO = (): Guardado => ({ titulos: {}, proyectos: {}, fijadas: {}, ocultos: [], anclados: [], anclados_ts: {}, anclados_soltar: {}, anclados_otras: {}, anclados_relojes: {}, anclados_soltados: {}, anclados_pedidos: {}, orden: { carpetas: [], lideres: {} } });

/** Lo que hay en el archivo, o `null` si no es un nombres.json de esta versión. */
function deTexto(crudo: string): Guardado | null {
  try {
    const j = JSON.parse(crudo);
    if (j?.version !== VERSION) return null;
    const anclados = lista(j.anclados).filter((id) => SID_GUARDADO.test(id));
    return { titulos: mapa(j.titulos), proyectos: mapa(j.proyectos), fijadas: mapa(j.fijadas), ocultos: Array.isArray(j.ocultos) ? j.ocultos.filter(texto) : [], anclados, anclados_ts: conHoras(anclados, horas(j.anclados_ts)), anclados_soltar: horas(j.anclados_soltar),
      anclados_otras: j.anclados_otras && typeof j.anclados_otras === "object" ? Object.fromEntries(Object.entries(j.anclados_otras).map(([m, v]) => [m, fijados(v)])) : {}, anclados_relojes: horas(j.anclados_relojes), anclados_soltados: soltados(j.anclados_soltados), anclados_pedidos: horas(j.anclados_pedidos), orden: limpiarOrden(j.orden) };
  } catch {
    return null;
  }
}

export function almacenNombres(archivo: string, escribir: (archivo: string, texto: string) => Promise<void>, reintento?: number) {
  let nombres: Guardado | null = null;
  let avisar: ((c: CambioNombres, junto: boolean) => void) | null = null;
  let otras: OtrasMaquinas | null = null;
  /** El archivo estaba roto y sin respaldo: que no haya fijados no quiere decir que no los hubiera. */
  let perdido = false;

  /** La otra máquina (de las configuradas) dueña de ese chat; `null`: es de acá, o de una que ya no está. */
  const maquinaDe = (id: string) => otras?.ids.find((m) => id.startsWith(`${m}:`)) ?? null;
  const conocido = (n: Guardado, m: string, pid: string) => n.anclados_otras[m]?.find((f) => `${m}:${f.id}` === pid);
  /** ¿Se puede guardar? Uno de acá, o de una máquina configurada con su prefijo una sola vez. */
  const valido = (id: string) => SID.test(id) || SID.test(id.slice((maquinaDe(id)?.length ?? -1) + 1));
  /** ¿Lo tapa un soltado que falta mandar? No, si allá lo fijaron después. */
  const tapado = (n: Guardado, pid: string, f: Fijado) => crudo(f) <= (n.anclados_soltar[pid] ?? -1);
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
        if (!tapado(n, `${m}:${f.id}`, f)) sumar(`${m}:${f.id}`, f.ts, m);
      }
    for (const id of n.anclados) sumar(id, n.anclados_ts[id] ?? 0, id.includes(":") ? id.slice(0, id.indexOf(":")) : otras.esta);
    return [...todos.values()].sort((a, b) => a.ts - b.ts || (a.m < b.m ? -1 : a.m > b.m ? 1 : a.lugar - b.lugar)).map(({ id, ts }) => ({ id, ts }));
  }
  function ver(n: Guardado, ilegible = perdido): Nombres {
    const { titulos, proyectos, fijadas, ocultos, orden } = n;
    const f = vistos(n);
    const conHora = f.filter((x) => x.ts);
    const reloj = Object.values(n.anclados_soltados).reduce((t, s) => Math.max(t, s.ts), 0);
    return { titulos, proyectos, fijadas, ocultos, anclados: f.map((x) => x.id), ...(conHora.length ? { anclados_ts: Object.fromEntries(conHora.map((x) => [x.id, x.ts])) } : {}), ...(reloj ? { anclados_reloj: reloj } : {}), ...(ilegible ? { ilegible } : {}), orden };
  }
  /** `junto`: lo que cambió es de otra máquina (a las demás no se les devuelve). */
  const cambio = (n: Guardado, junto = false) => {
    if (!avisar) return;
    const { orden: _, ...c } = ver(n);
    avisar(c, junto);
  };
  /** La hora de uno que se fija ahora: después de todo lo fijado (que ya viene recortado), salvo lo que quedó anotado con un reloj de acá muy adelantado. */
  const ahora = (n: Guardado) => vistos(n).reduce((t, f) => Math.max(t, Math.min(f.ts + 1, Date.now() + 2 * MARGEN_HORA)), Date.now());
  /** La hora de algo que se hace ahora con un chat de otra máquina: después de todo lo que ella dijo, según su propio reloj. */
  function ahoraAlla(n: Guardado, m: string, pid: string) {
    const dichas = [...(n.anclados_otras[m] ?? []).map(crudo), n.anclados_relojes[m] ?? 0, n.anclados_soltar[pid] ?? 0, n.anclados_ts[pid] ?? 0];
    return dichas.reduce((t, x) => Math.max(t, x + 1), ahora(n));
  }
  /** Recuerda que uno de acá se soltó. `ts`: la hora sin recortar. `deAfuera`: la dijo otra máquina; si no, se conserva la que ella había dicho antes. */
  function recordar(n: Guardado, id: string, ts: number, deAfuera = false) {
    const antes = n.anclados_soltados[id];
    const pedido = n.anclados_pedidos[id] ?? antes?.pedido;
    delete n.anclados_pedidos[id];
    delete n.anclados_soltados[id];
    const adelantada = deAfuera && recortar(ts) < ts ? ts : antes?.crudo;
    n.anclados_soltados[id] = { ts: Math.max(recortar(ts), antes?.ts ?? 0), ...(pedido ? { pedido } : {}), ...(adelantada ? { crudo: adelantada } : {}) };
    for (const viejo of Object.keys(n.anclados_soltados).slice(0, -SOLTADOS_MAX)) delete n.anclados_soltados[viejo];
  }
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
      if (versionAjena(crudo)) return (perdido = true), { n: (nombres = VACIO()), fiel: true };
    }
    const bak = await readFile(`${archivo}.bak`, "utf8").then(
      deTexto,
      () => null,
    );
    if (crudo === null && codigo !== "ENOENT") return { n: bak ?? VACIO(), fiel: false };
    perdido = crudo !== null && !bak;
    return { n: (nombres = bak ?? VACIO()), fiel: true };
  }

  async function leer(): Promise<Nombres> {
    const { n, fiel } = await cargar();
    return ver(n, perdido || !fiel);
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
    const seVe = falta || (!!alla && !tapado(n, pid, alla));
    if (seVe === si || (si && !valido(pid))) return;
    const ts = ahoraAlla(n, m, pid);
    if (si) {
      delete n.anclados_soltar[pid];
      poner(n, pid, ts);
    } else {
      // Uno pendiente puede estar yendo en este momento: también se suelta allá.
      n.anclados_soltar[pid] = ts;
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
    async conocer(m: string, dichos: Fijado[], reloj = 0) {
      if (!otras?.ids.includes(m)) return;
      const n = await paraEscribir();
      const previos = n.anclados_otras[m];
      const lista = fijados(dichos).map((f, i): Fijado => {
        const pid = `${m}:${f.id}`;
        const previo = conocido(n, m, pid);
        // Una versión que no dice la hora: la que ya se le tenía acá o, si es nuevo, su lugar.
        if (!f.ts) return { id: f.id, ts: previo?.ts || n.anclados_ts[pid] || (previos ? ahora(n) : i + 1) };
        if (previo && crudo(previo) === f.ts) return previo;
        const ts = recortar(f.ts);
        return ts < f.ts ? { id: f.id, ts, crudo: f.ts } : { id: f.id, ts };
      });
      if (reloj === (n.anclados_relojes[m] ?? 0) && JSON.stringify(previos) === JSON.stringify(lista)) return;
      if (reloj) n.anclados_relojes[m] = hora(reloj);
      else delete n.anclados_relojes[m];
      const antes = JSON.stringify(vistos(n));
      n.anclados_otras[m] = lista;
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
    /**
     * Ya se hizo allá. Lo que cambió mientras viajaba sigue pendiente. `releido`: `conocer` ya lo sabe; si no se pudo releer
     * (se cortó recién), se anota acá como quedó, así no se manda dos veces.
     */
    async cumplir(m: string, hechos: readonly FijadoPendiente[], releido = true) {
      const n = await paraEscribir();
      const antes = JSON.stringify(vistos(n));
      for (const h of hechos) {
        const pid = `${m}:${h.id}`;
        if (!releido) {
          const resto = (n.anclados_otras[m] ?? []).filter((f) => f.id !== h.id);
          n.anclados_otras[m] = h.si ? [...resto, conocido(n, m, pid) ?? { id: h.id, ts: h.ts }] : resto;
        }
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
     * (`FijadoPendiente`): cuándo se hizo. Llega tarde y puede repetirse, así que no pisa algo posterior; lo hecho a mano acá, sí.
     */
    async anclar(sid: unknown, si: unknown, ts?: unknown) {
      if (!texto(sid) || typeof si !== "boolean") return;
      const m = maquinaDe(sid);
      if (m) return anclarAlla(m, sid, si);
      const n = await paraEscribir();
      const esta = n.anclados.includes(sid);
      const deAfuera = typeof ts === "number" ? hora(ts) || 1 : null;
      const suelto = n.anclados_soltados[sid];
      if (si) {
        if (!valido(sid) || (!esta && n.anclados.length >= ORDEN_MAX)) return;
        if (!esta && deAfuera !== null && suelto && (deAfuera <= suelto.ts || deAfuera === suelto.pedido)) return;
        // Con la hora adelantada, soltarlo ahora quedaría «antes» de ese pedido: se recuerda cuál era.
        const adelantado = deAfuera !== null && deAfuera > Date.now();
        if (adelantado) n.anclados_pedidos[sid] = deAfuera;
        if (!esta) poner(n, sid, deAfuera !== null ? recortar(deAfuera) : Math.max(ahora(n), (suelto?.ts ?? 0) + 1));
        else if (!adelantado) return;
        perdido = false;
      } else {
        // El mismo «soltar» otra vez: lo que se fijó acá después queda.
        if (deAfuera !== null && deAfuera === suelto?.crudo) return;
        const suyo = n.anclados_ts[sid] ?? 0;
        if (deAfuera === null ? !esta : esta && suyo > deAfuera) return;
        if (SID.test(sid)) recordar(n, sid, deAfuera === null ? Math.max(Date.now(), suyo) : deAfuera, deAfuera !== null);
        sacar(n, sid);
      }
      if (esta !== si) cambio(n);
      await guardar();
    },
    /** Ese «fijar» o «soltar» de otra máquina, ¿es uno repetido (se cortó antes de la respuesta) o anterior a que el chat se soltara acá? */
    async yaSoltado(sid: string, ts: number): Promise<boolean> {
      const s = (await cargar()).n.anclados_soltados[sid];
      const t = hora(ts) || 1;
      return !!s && (t <= s.ts || t === s.pedido || t === s.crudo);
    },
    /** La conversación sigue en otro session_id: si estaba fijada, el nuevo ocupa su lugar. */
    async relevarAnclado(de: unknown, a: unknown) {
      if (!texto(de) || !texto(a) || de === a) return;
      if (!valido(a) || maquinaDe(de) !== maquinaDe(a)) return;
      const n = await paraEscribir();
      // De un chat de otra máquina, lo ya fijado lo releva ella; acá, sólo lo que falta mandarle.
      const soltar = n.anclados_soltar[de];
      if (soltar !== undefined) {
        delete n.anclados_soltar[de];
        n.anclados_soltar[a] = soltar;
      } else if (!n.anclados.includes(de)) return;
      const ts = n.anclados_ts[n.anclados.find((x) => x === de || x === a) ?? ""];
      // Un «fijar» repetido del de antes no lo trae de vuelta al lado del nuevo.
      const pedido = n.anclados_pedidos[de];
      if (SID.test(de)) recordar(n, de, n.anclados_ts[de] ?? 0);
      if (pedido) n.anclados_pedidos[a] = pedido;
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
