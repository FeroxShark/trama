// Trama en dos máquinas, la unión en sólo lectura: la trama
// de la PC junta a lo suyo las filas del motor de cada otra máquina (`maquinas.json`). Cada fila de allá lleva
// su `maquina` y el id con prefijo (`servidor:…`, también el `jefe_id`), así nunca choca con uno de acá. Lo que
// difunde el motor de allá y es `reenviar` en `EVENTOS` sale de acá con los ids ya con prefijo; lo que es de
// una fila de allá y sólo se lee (su conversación) va a su motor. **Nada más se le manda**, salvo lo que se le hace
// a un item de su tablero (M5): una acción sobre una fila de allá falla con un texto claro (las acciones son M4).
// M4: con el mismo build (`acceso: si`) las acciones (lanzar, escribir, parar, integrar, archivar, retomar, la cola)
// también van al motor de la fila, con el id de allá; con otro build o caído se rechazan con aviso, nunca se hacen acá.
// Con la otra máquina caída, o sin saludo que se entienda, sus filas no están y todo queda como hoy. La excepción, con
// `TRAMA_WORKERS_REMOTOS=1`: las de los encargos de esta máquina (`workers-encargos.json`) quedan, con `sin_conexion`.
// Sin otra máquina configurada no se arma (`crearMaquinas` da null): ni sockets ni relojes ni nada que recorrer.
// Sin `electron`: lo prueba tests/maquinas.test.ts con un segundo motor de verdad en 127.0.0.2.
import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import path from "node:path";
import { armarClienteMaquina, type ClienteMaquina, type EstadoMaquina, type OpcionesMaquina } from "./maquina-cliente.ts";
import type { ConfigMaquinas, Maquina } from "./maquinas-config.ts";
import { EVENTOS, type Encargo } from "./maquinas-contrato.ts";
import { crearDiscoImagenes } from "./imagen-disco.ts";
import { crearCacheImagenesRemotas } from "./imagen-remota.ts";
import type { PedidoRemoto } from "./workers-remotos.ts";
import { aplicarDif, type Dif, type Hilo } from "./hilos-dif.ts";
import type { TableroCrudo } from "./tablero.ts";
import { fijadosDe, type Fijado, type FijadoPendiente } from "./nombres.ts";
import type { ResultadoMemoria } from "./memoria-hibrida.ts";
import { esperanJuntas, esPropia, juntarTableros, propias } from "./tablero-junto.ts";
import { errorT } from "./errores.ts";
import { estadoHilos } from "./rutas.ts";
import { jefeVigente, leerSigue, type Sigue } from "./jefe-vigente.ts";
import { workersRemotosActivos } from "./cli/pa/async.ts";
import { log, silencio } from "./log.ts";

type Lectura = { n: number; datos: unknown } | { n: number; error: string };
type Fila = { id: string } & Record<string, unknown>;
type Sl = { uso: unknown; lideres: { version: number; lideres: Fila[]; analista?: unknown; caidos?: Fila[] } };
type Cola = { sid: string } & Record<string, unknown>;

/** Lo que se le pide a la otra máquina aunque tenga otro build: sólo lecturas. Lo demás (M4) pide el mismo build. */
const LECTURAS: ReadonlySet<string> = new Set(["lider:conversacion", "lider:marcas", "lider:mirar", "lider:pendientes", "lider:foto", "lider:visto", "pa:hilo", "proyectos:lista", "proyectos:carpetas", "memoria:buscar", "imagen:leer", "sesion:leer", "contexto:desglose", "contexto:subagentes", "worker:vivo"]);

/** Cuánto se espera la búsqueda de la otra máquina antes de contestar sin ella (su primera consulta puede tener que levantar el embebedor). */
const ESPERA_MEMORIA_MS = 8000;

/** Lo que contesta `memoria:buscar`. `sin_respuesta`: nombres de las máquinas que no contestaron. */
export type AciertoMemoria = ResultadoMemoria & { maquina: string };
export type RespuestaBusqueda = { activa: boolean; modo: "hibrido" | "palabras"; resultados: AciertoMemoria[]; sin_respuesta: string[] };

/** Los canales cuya máquina no la dice un id sino el selector (`maquina` en lo que se manda; en `tablero:agregar`, el 3.º argumento). */
const POR_SELECTOR: ReadonlySet<string> = new Set(["lider:nuevo", "lider:archivo", "tablero:agregar", "proyectos:lista", "proyectos:carpetas"]);

/** Qué cambió de lo juntado: quien junta (nucleo.ts) lo vuelve a difundir con lo suyo. */
export type Cambio = "hilos" | "statusline" | "compactando" | "colas" | "tablero";
const TODOS: readonly Cambio[] = ["hilos", "statusline", "compactando", "colas", "tablero"];

export type OpcionesMaquinas = {
  /** Dónde guardar las imágenes ya vistas de otras máquinas; sin esto, sólo en memoria. */
  dirImagenes?: string;
  config: ConfigMaquinas;
  /** Un evento de allá, ya con los ids con prefijo, que no se junta con nada de acá (sale tal cual). */
  alEvento(canal: string, dato: unknown): void;
  /** Cambió lo que se junta de allá (llegó, cambió, o la máquina se cayó): hay que difundir lo junto. */
  alCambio(que: Cambio): void;
  /** Cambió cómo está una máquina (conectó, se cayó, otra versión): la barra lo dice (`estados`). */
  alEstado?(): void;
  /** Un chat de allá sigue en otro (ids con prefijo): para pasarle lo que acá se guarda de él. */
  alSeguir?(de: string, a: string): void;
  /** Los chats fijados arriba (nombres.ts): lo que dice cada máquina de los suyos y lo que falta mandarle. */
  fijados?: {
    conocer(maquina: string, lista: Fijado[], reloj: number): Promise<void>;
    pendientes(maquina: string): Promise<FijadoPendiente[]>;
    cumplir(maquina: string, hechos: readonly FijadoPendiente[], releido: boolean): Promise<void>;
  };
  /** Para probar: cómo se arma el cliente de cada máquina. */
  cliente?: (o: OpcionesMaquina) => ClienteMaquina;
};

/** Lo de una otra máquina que se tiene. `hilos.n`: la lectura de su motor (sus diferencias parten de ahí). */
type Otra = {
  m: Maquina;
  c: ClienteMaquina;
  e: EstadoMaquina;
  hilos: { n: number; lista: Hilo[] } | null;
  /** La lista que tenía al caerse: de ahí sale el último estado de los encargos de esta máquina. */
  ultimas: Hilo[];
  sl: Sl | null;
  comp: Record<string, number> | null;
  colas: Cola[] | null;
  /** El color que esa máquina tiene elegido: lo dice su saludo. */
  color?: string;
  /** Su tablero (`tablero:leer` de su motor); null si no se pudo leer. */
  tb: TableroCrudo | null;
  /** Una lectura de su tablero en curso: si cambia otra vez mientras tanto, se vuelve a leer al terminar. */
  leyendoTb: Promise<void> | null;
  otraTb: boolean;
  /** Una carga completa en curso: lo que llegue mientras tanto la vuelve a pedir al terminar. */
  cargando: Promise<void> | null;
  otraVez: boolean;
  /** Cuántas lecturas de su lista pidió esta trama y cuántos empujes (`hilos:cambio`) llegaron de su motor: ver `pedirHilos`. */
  pedido: number;
  empuje: number;
  /** Cuántas veces dijo sola qué tiene fijado (`nombres:cambio`): ver `leerFijados`. */
  dijoFijados: number;
  /** Se le están mandando los fijados pendientes; `otroEnvio`: hay más desde que empezó. */
  mandando: boolean;
  otroEnvio: boolean;
};

export type EstadoOtra = { id: string; nombre: string; color?: string; fase: EstadoMaquina["fase"]; acceso: EstadoMaquina["acceso"] };

/** Los canales que devuelven el id de un líder nuevo de esa máquina: vuelve con su prefijo. */
const ABREN: ReadonlySet<string> = new Set(["lider:nuevo", "lider:seguirCon", "lider:limpio"]);
/** Los que, si devuelven un sid, es porque el chat del pedido sigue en ese otro (no ramificar: ahí el de antes queda). */
const SIGUEN: ReadonlySet<string> = new Set(["lider:seguirCon", "lider:limpio", "lider:rebobinar", "lider:mandar", "lider:mandarYa"]);

export function crearMaquinas(o: OpcionesMaquinas) {
  if (!o.config.maquinas.length) return null;
  const armar = o.cliente ?? armarClienteMaquina;
  const otras = new Map<string, Otra>();
  const cacheImagenes = crearCacheImagenesRemotas({ disco: o.dirImagenes ? crearDiscoImagenes(o.dirImagenes) : undefined });
  const pre = (m: string, id: unknown) => (typeof id === "string" && id ? `${m}:${id}` : id);
  const sinPre = (m: string, id: string) => (id.startsWith(`${m}:`) ? id.slice(m.length + 1) : id);
  // Workers en otra máquina (`TRAMA_WORKERS_REMOTOS=1` o `workers-remotos.json`): sólo con la capacidad encendida se proyecta el jefe remoto.
  // Sin ella no cambia nada de lo de siempre y no se mira `jefe_maquina`.
  const proyectar = workersRemotosActivos(process.env);
  /** Los chats de esa máquina que siguieron en uno limpio (chat-limpio.ts), como los cuenta su lista de líderes. */
  const sigueDe = (m: string): Sigue[] =>
    propias<Fila>(otras.get(m)?.sl?.lideres.lideres).flatMap((l) => {
      const s = l.sigueEn as { sid?: unknown; ts?: unknown } | undefined;
      return typeof s?.sid === "string" && typeof s.ts === "number" ? [{ de: l.id, a: s.sid, ts: s.ts }] : [];
    });
  /** El líder de acá al que hoy le corresponde la corrida `id` de la máquina `m`: lo dice el encargo, y si ya no está, la hora de su id. */
  const jefeDeAca = (m: string | null, jefe: string, id: string): string => {
    const e = m === null ? undefined : encargos().find((x) => x.maquina === m && x.corrida === id);
    return e?.jefe_ahora ?? (e ? jefe : jefeVigente(leerSigue(estadoHilos()), jefe, id));
  };
  /**
   * `jefe_id` en la vista juntada. Con jefe de otra máquina (`jefe_maquina`, el nombre que le da el motor que corre la
   * corrida): va con el prefijo de esa máquina, o sin prefijo si es esta (el líder es de acá). Lo demás, como antes:
   * el id con el prefijo de la fila (`quien`), o el de acá tal cual si `quien` es null.
   */
  const jefeEn = (f: Fila, quien: string | null): unknown => {
    const jm = proyectar && typeof f.jefe_maquina === "string" ? f.jefe_maquina : "";
    if (jm && typeof f.jefe_id === "string" && f.jefe_id) {
      // Puede llegar ya proyectado por el motor de allá: el prefijo no se repite (ni queda el de esta máquina).
      const jid = sinPre(jm, f.jefe_id);
      return jm === o.config.esta ? jefeDeAca(quien, jid, f.id) : `${jm}:${jefeVigente(sigueDe(jm), jid, f.id)}`;
    }
    return quien ? pre(quien, f.jefe_id) : f.jefe_id;
  };
  /** Las filas de acá con su jefe remoto proyectado; el resto, tal cual. */
  const localesProy = (hs: unknown): unknown => (Array.isArray(hs) ? hs.map((h) => (esObjeto(h) && proyectar && typeof h.jefe_maquina === "string" && h.jefe_maquina ? { ...h, jefe_id: jefeEn(h as Fila, null) } : h)) : hs);
  /** La fila de allá con su máquina y los ids con prefijo. */
  const fila = (m: string, f: Fila): Fila => ({ ...f, id: pre(m, f.id) as string, ...("jefe_id" in f ? { jefe_id: jefeEn(f, m) } : {}), maquina: m });
  /** El enlace al chat limpio en que siguió un líder de allá, con el prefijo de su máquina. */
  const enlace = (m: string, l: Fila) => (esObjeto(l.sigueEn) ? { sigueEn: { ...l.sigueEn, sid: pre(m, l.sigueEn.sid) } } : {});
  /** Se ven sus filas: conectada (o reconectando en silencio tras un corte) y con un saludo que se entiende. */
  const visible = (x: Otra) => x.e.fase !== "caida" && x.e.acceso !== "no";
  const visibles = () => [...otras.values()].filter(visible);
  /** Lo anotado de los encargos a otras máquinas (lo escribe nucleo.ts). Sin archivo, o roto: nada. */
  let leidos: { marca: string; lista: Anotado[] } | null = null;
  const encargos = (): Anotado[] => {
    try {
      const archivo = path.join(estadoHilos(), "workers-encargos.json");
      const s = statSync(archivo);
      const marca = `${archivo}|${s.ino}|${s.mtimeMs}|${s.size}`;
      if (leidos?.marca === marca) return leidos.lista;
      const j = JSON.parse(readFileSync(archivo, "utf8")) as { version?: unknown; encargos?: unknown };
      const lista = j?.version === 1 && Array.isArray(j.encargos) ? (j.encargos as Anotado[]) : [];
      leidos = { marca, lista };
      return lista;
    } catch {
      return [];
    }
  };
  /**
   * Las filas de las otras máquinas, ya con prefijo. De una sin lista (caída, o todavía cargando) no queda ninguna,
   * salvo los encargos de esta: la última fila que se le vio o, sin haberla visto, una armada con lo anotado.
   */
  const filasDeOtras = (): Fila[] => {
    let anotados: Anotado[] | null = null;
    return [...otras.values()].flatMap((x) => {
      if (visible(x) && x.hilos) return propias<Fila>(x.hilos.lista).map((h) => fila(x.m.id, h));
      if (!proyectar) return [];
      const suyos = (anotados ??= encargos()).filter((e) => e?.maquina === x.m.id && e.corrida && e.estado !== "cancelado");
      const vistas = new Map(propias<Fila>(x.ultimas).map((h) => [h.id, h]));
      return suyos.map((e) => {
        const v = vistas.get(e.corrida);
        return { ...(v ? fila(x.m.id, v) : anotada(x.m.id, e, o.config.esta)), sin_conexion: true };
      });
    });
  };
  const tablerosVisibles = () => visibles().map((x) => ({ id: x.m.id, nombre: x.m.nombre, tb: x.tb }));

  // La última de acá que pasó por la unión: con un cambio de allá se vuelve a juntar con esto.
  let local: { hilos: Lectura | null; sl: Sl | null; comp: Record<string, number> | null; colas: Cola[] | null } = { hilos: null, sl: null, comp: null, colas: null };
  // Lo junto de los hilos, memorizado: la misma lectura de acá con lo mismo de allá es el mismo objeto y el mismo `n`.
  let vuelta = 0;
  let junto: { de: Lectura; vuelta: number; l: Lectura } | null = null;
  let n = 0;
  const cambio = (que: Cambio) => {
    if (que === "hilos") vuelta++;
    o.alCambio(que);
  };

  async function cargar(x: Otra) {
    if (x.cargando) return void (x.otraVez = true);
    x.cargando = (async () => {
      // `hilos:leer` también hace que su motor mire `eventos.jsonl` y difunda sus cambios.
      const [h, s, c, k] = await Promise.allSettled([
        pedirHilos(x, "hilos:leer"),
        x.c.pedir("statusline:leer"),
        x.c.pedir("compactando:leer"),
        x.c.pedir("lider:colas"),
        leerTablero(x),
        leerFijados(x),
      ]);
      if (s.status === "fulfilled") x.sl = esSl(s.value) ? s.value : null;
      if (c.status === "fulfilled") x.comp = esObjeto(c.value) ? (c.value as Record<string, number>) : null;
      if (k.status === "fulfilled") x.colas = Array.isArray(k.value) ? (k.value as Cola[]) : null;
      for (const r of [h, s, c, k]) if (r.status === "rejected") silencio("maquinas")(r.reason);
      // Su motor se reinició (o es la primera vez): lo que se miraba allá se vuelve a pedir.
      const sid = mirandoEn(x.m.id);
      if (sid) await x.c.pedir("lider:mirar", [sid]).catch(silencio("maquinas"));
    })().finally(() => {
      x.cargando = null;
      if (x.otraVez) {
        x.otraVez = false;
        void cargar(x);
      }
    });
    await x.cargando;
    for (const q of TODOS) cambio(q);
  }

  /**
   * Lo que tiene fijado. Si mientras volvía la respuesta lo dijo sola, no se sabe cuál es más nueva: se vuelve a pedir.
   * `false`: no se pudo saber (caída, no pudo leer lo suyo, o una versión que no lo tiene) y queda lo que ya se conocía.
   */
  async function leerFijados(x: Otra): Promise<boolean> {
    if (!o.fijados) return false;
    try {
      for (let i = 0; i < 4; i++) {
        const dijo = x.dijoFijados;
        const f = fijadosDe(await x.c.pedir("nombres:leer"));
        if (!f) return false;
        if (dijo !== x.dijoFijados) continue;
        await o.fijados.conocer(x.m.id, f.lista, f.reloj);
        return true;
      }
    } catch (e) {
      silencio("maquinas")(e);
    }
    return false;
  }

  /**
   * Le manda lo que se fijó o soltó acá de sus chats. Cada cosa deja de estar pendiente recién cuando se releyó lo de allá con
   * eso hecho: así no parpadea. Lo que no se pudo queda para la próxima conexión.
   */
  async function mandarFijados(x: Otra): Promise<void> {
    if (!o.fijados) return;
    if (x.mandando) return void (x.otroEnvio = true);
    x.mandando = true;
    try {
      do {
        x.otroEnvio = false;
        const hechos: FijadoPendiente[] = [];
        const sePuede = () => x.e.fase === "conectada" && x.e.acceso === "si";
        for (const p of await o.fijados.pendientes(x.m.id)) {
          if (!sePuede()) break;
          await pasar(x, "nombres:anclar", [p.id, p.si, p.ts]).then(() => hechos.push(p), silencio("maquinas"));
        }
        // Lo que contestó está hecho, aunque se haya cortado a mitad de la tanda y no se pueda releer.
        if (hechos.length) await o.fijados.cumplir(x.m.id, hechos, sePuede() && (await leerFijados(x)));
        if (!sePuede()) return;
      } while (x.otroEnvio);
    } catch (e) {
      silencio("maquinas")(e);
    } finally {
      x.mandando = false;
    }
  }

  /** Su tablero, que su motor lee del CLI de allá. Sin vista (no hay tablero allá) queda en null. */
  function leerTablero(x: Otra): Promise<void> {
    if (x.leyendoTb) {
      x.otraTb = true;
      return x.leyendoTb;
    }
    x.leyendoTb = x.c
      .pedir("tablero:leer")
      .then((d) => void (x.tb = esObjeto(d) && d.version === 1 ? (d as TableroCrudo) : null))
      .catch((e) => void ((x.tb = null), silencio("maquinas")(e)))
      .finally(() => {
        x.leyendoTb = null;
        if (x.otraTb) {
          x.otraTb = false;
          void leerTablero(x).then(() => cambio("tablero"));
        }
      });
    return x.leyendoTb;
  }

  /**
   * Pide la lista de allá y la pone al llegar. Su respuesta puede llegar después de un empuje más nuevo (su motor la
   * difunde en cuanto la lee, y la respuesta viaja por otra conexión): pisarlo la dejaba vieja hasta el próximo cambio.
   * Vale sólo si es la última pedida y no llegó ningún empuje mientras volvía (el empuje ya traía esa lista, o una más
   * nueva); por eso se pone acá, en el momento, y no cuando terminan las demás lecturas de `cargar`.
   */
  async function pedirHilos(x: Otra, canal: "hilos:leer" | "hilos:completa"): Promise<void> {
    const mio = ++x.pedido;
    const empuje = x.empuje;
    const r = await x.c.pedir(canal);
    if (mio === x.pedido && empuje === x.empuje) ponerHilos(x, r);
  }

  /** Una lectura (entera o diferencia) de la lista de allá. Si no cierra, la entera. */
  function ponerHilos(x: Otra, l: unknown) {
    const v = l as { n?: unknown; datos?: { version?: unknown; hilos?: unknown }; dif?: Dif };
    if (typeof v?.n !== "number") return;
    if (v.dif) {
      const lista = x.hilos && x.hilos.n === v.dif.base ? aplicarDif(x.hilos.lista, v.dif) : null;
      if (!lista) {
        void pedirHilos(x, "hilos:completa").then(() => cambio("hilos"), silencio("maquinas"));
        return false;
      }
      x.hilos = { n: v.n, lista };
      return true;
    }
    // Un error de su `pa`: queda lo que había (como acá, la vista no pierde la lista por una corrida mala).
    if (v.datos?.version !== 1 || !Array.isArray(v.datos.hilos)) return false;
    x.hilos = { n: v.n, lista: (v.datos.hilos as unknown[]).filter((h): h is Hilo => typeof (h as Hilo)?.id === "string") };
    return true;
  }

  /** Su tablero cambió: se relee una vez. Si ya hay una lectura en vuelo, la vuelve a pedir al terminar y avisa una sola vez. */
  function releerTablero(x: Otra) {
    if (x.leyendoTb) return void (x.otraTb = true);
    void leerTablero(x).then(() => cambio("tablero"));
  }

  function alEvento(x: Otra, canal: string, d: unknown) {
    if (EVENTOS[canal] !== "reenviar" || !visible(x)) return;
    const m = x.m.id;
    // Lo que allá ya venía de otra máquina (id con prefijo, `esPropia`) no se reenvía: era nuestro (o de una tercera) y
    // devuelto; reenviarlo armaba el eco `laptop:pc:laptop:…` con un motor que todavía no distingue lo junto.
    const propio = (id: unknown) => typeof id === "string" && !id.includes(":");
    switch (canal) {
      case "hilos:cambio":
        x.empuje++;
        if (ponerHilos(x, d)) cambio("hilos");
        return;
      case "statusline:cambio":
        if (esSl(d)) (x.sl = d), cambio("statusline");
        return;
      case "compactando:cambio":
        if (esObjeto(d)) (x.comp = d as Record<string, number>), cambio("compactando");
        return;
      case "lider:cola": {
        const a = d as Cola;
        if (!propio(a?.sid)) return;
        // Lo que ya salió y espera entrar también está en la bandeja: se pasa tal cual, con el error y de quién es.
        x.colas = [...(x.colas ?? []).filter((c) => c.sid !== a.sid), ...((a.lista && (a.lista as unknown[]).length) || (a.camino && (a.camino as unknown[]).length) ? [{ sid: a.sid, lista: a.lista, error: a.error ?? null, ...(a.errorId !== undefined ? { errorId: a.errorId } : {}), ...(a.camino ? { camino: a.camino } : {}) }] : [])];
        return o.alEvento(canal, { ...a, sid: pre(m, a.sid) });
      }
      case "eventos:ids":
        if (Array.isArray(d)) {
          const ids = d.filter(propio);
          if (ids.length) o.alEvento(canal, ids.map((id) => pre(m, id)));
        }
        return;
      case "eventos:pa":
        if (Array.isArray(d)) {
          const es = d.filter((e) => esObjeto(e) && !("maquina" in e) && propio(e.id));
          // El líder del evento, con el mismo prefijo que en la fila de la lista: sin él no encuentra su chat y se dibuja suelto.
          if (es.length) o.alEvento(canal, es.map((e) => ({ ...(e as object), id: pre(m, (e as Fila).id), ...("jefe_id" in (e as object) ? { jefe_id: jefeEn(e as Fila, m) } : {}) })));
        }
        return;
      case "lider:evento": {
        const v = d as { sid?: unknown; e?: unknown };
        if (propio(v?.sid)) o.alEvento(canal, { ...v, sid: pre(m, v.sid) });
        return;
      }
      case "lider:transcript":
        if (propio(d)) o.alEvento(canal, pre(m, d));
        return;
      case "tablero:cambio":
        releerTablero(x);
        return;
      case "nombres:cambio": {
        const f = fijadosDe(d);
        if (!f) return;
        x.dijoFijados++;
        void o.fijados?.conocer(m, f.lista, f.reloj).catch(silencio("maquinas"));
        return;
      }
    }
  }

  for (const m of o.config.maquinas) {
    let u: URL;
    try {
      u = new URL(m.url);
    } catch {
      continue;
    }
    // El transporte es http pelado por la tailnet (Tailscale ya cifra); https (un `tailscale serve` de la otra máquina) todavía no.
    if (u.protocol !== "http:") {
      log.escribir("error", "maquinas", `${m.id}: sólo http (${u.protocol})`);
      continue;
    }
    const x: Otra = {
      m,
      c: null as unknown as ClienteMaquina,
      e: { fase: "conectando", saludo: null, acceso: "no" },
      hilos: null,
      ultimas: [],
      sl: null,
      comp: null,
      colas: null,
      tb: null,
      leyendoTb: null,
      otraTb: false,
      cargando: null,
      otraVez: false,
      pedido: 0,
      empuje: 0,
      dijoFijados: 0,
      mandando: false,
      otroEnvio: false,
    };
    x.c = armar({
      ip: u.hostname.replace(/^\[|\]$/g, ""),
      puerto: Number(u.port) || 80,
      host: u.hostname,
      alEvento: (canal, d) => alEvento(x, canal, d),
      alCambiar(e) {
        const antes = visible(x);
        x.e = e;
        // Sin conexión no hay saludo: queda el último color que dijo.
        if (e.saludo) x.color = typeof e.saludo.color === "string" && /^#[0-9a-f]{6}$/i.test(e.saludo.color) ? e.saludo.color : undefined;
        o.alEstado?.();
        const ahora = visible(x);
        if (e.fase === "conectada" && e.acceso === "si") void mandarFijados(x);
        if (ahora && (!antes || !x.hilos)) void cargar(x);
        if (antes && !ahora) {
          // Se cayó (o dejó de entenderse): sus filas se van y la barra queda como hoy (los encargos de acá, aparte).
          if (x.hilos) x.ultimas = x.hilos.lista;
          x.hilos = x.sl = x.comp = x.colas = x.tb = null;
          log.escribir("aviso", "maquinas", `${m.id}: sin conexión (o no se entiende): sus filas (salvo los encargos de acá) y su tablero no aparecen`);
          for (const q of TODOS) cambio(q);
        }
      },
      alResincronizar: () => void (visible(x) && cargar(x)),
    });
    otras.set(m.id, x);
  }
  if (!otras.size) return null;

  // Qué líder de allá mira cada vista (`quien`). El motor de allá ve un solo cliente (esta trama): mira el último pedido.
  const mirando = new Map<string, { m: string; sid: string }>();
  const mirandoEn = (m: string) => [...mirando.values()].reverse().find((v) => v.m === m)?.sid ?? null;
  async function mirar(vista: string, m: string | null, sid: string | null) {
    const antes = mirando.get(vista);
    if (m && sid) {
      mirando.delete(vista);
      mirando.set(vista, { m, sid });
    } else mirando.delete(vista);
    const tocadas = new Set([antes?.m, m].filter((v): v is string => !!v));
    for (const t of tocadas) {
      const x = otras.get(t);
      if (x && visible(x)) await x.c.pedir("lider:mirar", [mirandoEn(t)]).catch(silencio("maquinas"));
    }
  }

  /** De qué otra máquina es lo que nombran los argumentos de un pedido (`sid`, `id`, o el id suelto), y el id de allá. */
  function deQuien(args: unknown[]): { x: Otra; id: string } | null {
    const a = args[0];
    const id = typeof a === "string" ? a : esObjeto(a) ? ((a as { sid?: unknown }).sid ?? (a as { id?: unknown }).id) : null;
    if (typeof id !== "string") return null;
    const i = id.indexOf(":");
    const x = i > 0 ? otras.get(id.slice(0, i)) : undefined;
    return x ? { x, id: id.slice(i + 1) } : null;
  }

  /**
   * El panel de contexto nombra la fila en `lider`, `worker` o `subagente.lider` (no en `id`): de qué otra máquina es y lo mismo con el
   * id de allá. `null`: es de acá.
   */
  function porContexto(args: unknown[]): { x: Otra; args: unknown[] } | null {
    const a = args[0];
    if (!esObjeto(a)) return null;
    const o = a as Record<string, unknown>;
    const sub = esObjeto(o.subagente) ? (o.subagente as Record<string, unknown>) : null;
    const clave = sub ? "lider" : typeof o.worker === "string" ? "worker" : "lider";
    const q = deQuien([(sub ?? o)[clave]]);
    if (!q) return null;
    const propio = sub ? { ...o, subagente: { ...sub, lider: q.id } } : { ...o, [clave]: q.id };
    return { x: q.x, args: [propio, ...args.slice(1)] };
  }

  /** La otra máquina de un id de máquina (el del selector); `""`/undefined/la de acá: null. Una que no existe: falla, no se hace acá. */
  function dePor(id: unknown): Otra | null {
    if (id === undefined || id === null || id === "" || id === o.config.esta) return null;
    const x = typeof id === "string" ? otras.get(id) : undefined;
    if (!x) throw errorT("main.maquinaDesconocida", { maquina: String(id) });
    return x;
  }
  /** Lo que se le pide a una máquina por su selector: el campo `maquina` del pedido (o el 3.º argumento de `tablero:agregar`). */
  function porSelector(canal: string, args: unknown[]): { x: Otra; args: unknown[] } | null {
    if (canal === "tablero:agregar") {
      const x = dePor(args[2]);
      return x ? { x, args: [args[0], args[1]] } : null;
    }
    const a = args[0];
    const x = dePor(esObjeto(a) ? a.maquina : undefined);
    if (!x) return null;
    const { maquina: _, ...resto } = a as Record<string, unknown>;
    return { x, args: [resto, ...args.slice(1)] };
  }
  /** Lo que se le hace a una fila: el id (de `deQuien`, o el 2.º argumento de `pa:rama`) dice la máquina; allá va el de allá. */
  function porId(canal: string, args: unknown[]): { x: Otra; args: unknown[] } | null {
    const i = canal === "pa:rama" ? 1 : 0;
    const q = deQuien(args.slice(i));
    if (!q) return null;
    const a = args[i];
    const propio = typeof a === "string" ? q.id : { ...(a as object), ...("sid" in (a as object) ? { sid: q.id } : { id: q.id }) };
    return { x: q.x, args: [...args.slice(0, i), propio, ...args.slice(i + 1)] };
  }
  /** El pedido a su motor, si se puede: caída → sin conexión; otro build → sólo lo que se lee. */
  function pasar(x: Otra, canal: string, args: unknown[]): Promise<unknown> {
    if (!visible(x)) return Promise.reject(errorT("main.maquinaSinConexion", { maquina: x.m.nombre }));
    if (!LECTURAS.has(canal) && x.e.acceso !== "si") return Promise.reject(errorT("main.maquinaSoloLectura", { maquina: x.m.nombre }));
    return x.c.pedir(canal, args);
  }
  /** `ramas:brief`: las filas de cada máquina a la suya (las de allá con su id de allá y de vuelta con el prefijo), y se juntan. */
  function briefs(args: unknown[], hacerLocal?: (args: unknown[]) => Promise<unknown>): Promise<unknown> | null {
    const lista = args[0];
    if (!Array.isArray(lista)) return null;
    const grupos = new Map<Otra, Fila[]>();
    const locales: unknown[] = [];
    for (const h of lista) {
      const q = deQuien([h]);
      if (!q) locales.push(h);
      else grupos.set(q.x, [...(grupos.get(q.x) ?? []), { ...(h as Fila), id: q.id, ...(typeof (h as Fila).jefe_id === "string" ? { jefe_id: sinPre(q.x.m.id, (h as Fila).jefe_id as string) } : {}) }]);
    }
    if (!grupos.size) return null;
    if (!hacerLocal && locales.length) return null;
    return Promise.all([
      locales.length && hacerLocal ? hacerLocal([locales, ...args.slice(1)]) : [],
      ...[...grupos].map(async ([x, hs]) => {
        // Las filas conservadas de una caída no tienen brief que pedir: no voltean el de las demás.
        if (proyectar && !visible(x)) return [];
        const r = await pasar(x, "ramas:brief", [hs, ...args.slice(1)]);
        return Array.isArray(r) ? r.map((b) => (esObjeto(b) ? { ...b, id: pre(x.m.id, b.id) } : b)) : r;
      }),
    ]).then((rs) => rs.flat());
  }

  /**
   * Renombrar un chat de allá. Sólo un líder que su statusline devuelve saca el nombre puesto en su motor (`statusline.ts`):
   * queda allá y acá se borra la copia, que lo taparía. Un worker (o un chat que allá ya no sale) no: se guarda además acá.
   * Y si allá no se puede (caída, u otro build y sólo lectura), se guarda acá: el nombre no se pierde al reiniciar.
   */
  function titular(d: { x: Otra; args: unknown[] }, args: unknown[], hacerLocal: (args: unknown[]) => Promise<unknown>): Promise<unknown> {
    return pasar(d.x, "nombres:titulo", d.args).then(
      async (r) => {
        const sl = d.x.sl?.lideres;
        const loDice = [...(sl?.lideres ?? []), ...(sl?.caidos ?? [])].some((l) => (l as Fila).id === d.args[0]);
        await hacerLocal(loDice ? [args[0], ""] : args);
        return r;
      },
      (e) => (silencio("maquinas")(e), hacerLocal(args)),
    );
  }

  return {
    /** Las otras máquinas y cómo están (para la UI de M3). */
    estados: (): EstadoOtra[] => [...otras.values()].map((x) => ({ id: x.m.id, nombre: x.m.nombre, ...(x.color ? { color: x.color } : {}), fase: x.e.fase, acceso: x.e.acceso })),

    /** La lista de `pa --hilos` de acá con las filas de allá al final. Mismo `n` mientras no cambie nada. */
    hilos(l: Lectura): Lectura {
      local.hilos = l;
      if (junto && junto.de === l && junto.vuelta === vuelta) return junto.l;
      let sale: Lectura;
      if (!("datos" in l)) sale = { n: ++n, error: l.error };
      else {
        const d = l.datos as { hilos?: unknown } | null;
        const otrasFilas = filasDeOtras();
        sale = { n: ++n, datos: d && Array.isArray(d.hilos) ? { ...d, hilos: [...(localesProy(d.hilos) as unknown[]), ...otrasFilas] } : d };
      }
      junto = { de: l, vuelta, l: sale };
      return sale;
    },
    /** Los eventos de acá con el jefe remoto proyectado, como las filas. */
    eventos: <E>(es: readonly E[]): E[] => localesProy(es) as E[],
    /** La última lectura de acá (con lo de allá), o null si todavía no hubo. */
    ultimaHilos: () => local.hilos,
    /** La lista guardada de acá (para pintar al abrir) con lo que se tenga de allá. */
    guardados(d: unknown): unknown {
      const otrasFilas = filasDeOtras();
      const proy = esObjeto(d) && Array.isArray(d.hilos) ? { ...d, hilos: localesProy(d.hilos) } : d;
      if (!otrasFilas.length) return proy;
      const g = (esObjeto(proy) ? proy : { version: 1, hilos: [] }) as { hilos?: unknown };
      return { ...g, hilos: [...(Array.isArray(g.hilos) ? g.hilos : []), ...otrasFilas] };
    },
    /** El statusline de acá con los líderes de allá. El uso es de la misma cuenta: el de acá. */
    statusline(s: unknown): unknown {
      if (!esSl(s)) return s;
      local.sl = s;
      let lideres = s.lideres.lideres;
      let caidos = s.lideres.caidos;
      /** Las que contestaron con su lista, aunque esté vacía: de ésas se sabe qué chats ya no están. */
      const contestaron: string[] = [];
      for (const x of visibles()) {
        if (!x.sl) continue;
        if (x.e.fase === "conectada" && x.sl.lideres.version === 1) contestaron.push(x.m.id);
        // Su pid es de allá: acá no sirve para nada (ni Ir a la ventana).
        lideres = [...lideres, ...propias<Fila>(x.sl.lideres.lideres).map((l) => ({ ...fila(x.m.id, l), ...enlace(x.m.id, l), pid: null }))];
        const cs = propias<Fila>(x.sl.lideres.caidos);
        if (cs.length) caidos = [...(caidos ?? []), ...cs.map((c) => fila(x.m.id, c))];
      }
      return { ...s, lideres: { ...s.lideres, lideres, ...(caidos ? { caidos } : {}), ...(contestaron.length ? { maquinas: contestaron } : {}) } };
    },
    /** Lo de acá que está compactando con lo de allá (ids con prefijo). */
    compactando(c: unknown): unknown {
      if (!esObjeto(c)) return c;
      local.comp = c as Record<string, number>;
      const sale: Record<string, unknown> = { ...(c as object) };
      for (const x of visibles()) for (const [id, v] of Object.entries(x.comp ?? {})) if (esPropia({ id })) sale[`${x.m.id}:${id}`] = v;
      return sale;
    },
    /** Las colas de los líderes de acá y de allá. */
    colas(c: unknown): unknown {
      if (!Array.isArray(c)) return c;
      local.colas = c as Cola[];
      return [...c, ...visibles().flatMap((x) => propias<Cola>(x.colas, "sid").map((k) => ({ ...k, sid: `${x.m.id}:${k.sid}` })))];
    },
    /** El tablero de acá con el de cada otra máquina; con una caída, sus items no aparecen y `caidas` trae su nombre. */
    tablero(local: unknown): unknown {
      if (!esObjeto(local) || local.version !== 1) return local;
      const caidas = [...otras.values()].filter((x) => !visible(x)).map((x) => x.m.nombre);
      return juntarTableros(local as TableroCrudo, tablerosVisibles(), caidas);
    },
    /**
     * `memoria:buscar` en esta máquina y en las otras a la vez. `maquina`: "todas" (defecto), "local" o el id de una.
     * Se intercalan por posición (los puntajes de máquinas distintas no se comparan) y un mismo contenido sale una vez.
     * A la otra se le pide siempre "local": nunca rebota. Con la memoria apagada acá no se le pregunta nada a nadie.
     */
    async buscarMemoria(consulta: unknown, buscarAca: (c: unknown) => Promise<RespuestaBusqueda>): Promise<RespuestaBusqueda> {
      const q = esObjeto(consulta) ? consulta : {};
      const cual = typeof q.maquina === "string" && q.maquina ? q.maquina : "todas";
      const pedido = { ...q, maquina: "local" };
      if (cual === "local" || cual === o.config.esta) return buscarAca(pedido);
      const destinos = cual === "todas" ? [...otras.values()] : [dePor(cual)!];
      const propia = await buscarAca(pedido);
      if (!propia.activa) return propia;
      const sin: string[] = [];
      const allas = await Promise.all(
        destinos.map(async (x) => {
          let reloj: NodeJS.Timeout | undefined;
          try {
            const tope = new Promise<never>((_, mal) => (reloj = setTimeout(() => mal(new Error("sin respuesta a tiempo")), ESPERA_MEMORIA_MS)));
            const r = (await Promise.race([pasar(x, "memoria:buscar", [pedido]), tope])) as RespuestaBusqueda;
            if (!Array.isArray(r?.resultados)) throw new Error("respuesta que no se entiende");
            return { modo: r.modo, resultados: r.resultados.filter(esObjeto).map((h) => ({ ...(h as unknown as AciertoMemoria), maquina: x.m.id })) };
          } catch (e) {
            silencio("maquinas")(e);
            sin.push(x.m.nombre);
            return null;
          } finally {
            clearTimeout(reloj);
          }
        }),
      );
      const respondieron = [...(cual === "todas" ? [propia] : []), ...allas.filter((r) => r !== null)];
      const vistos = new Map<string, number>();
      const juntos: AciertoMemoria[] = [];
      const largo = Math.max(0, ...respondieron.map((r) => r.resultados.length));
      for (let i = 0; i < largo; i++)
        respondieron.forEach((r, lista) => {
          const h = r.resultados[i];
          if (!h) return;
          const huella = createHash("sha256").update(String(h.fragmento)).digest("hex");
          if ((vistos.get(huella) ?? lista) !== lista) return;
          vistos.set(huella, lista);
          juntos.push({ ...h, puntaje: 1 / (60 + i + 1) });
        });
      const limite = Math.min(25, Math.max(1, Math.floor(Number(q.limite) || 8)));
      return { activa: true, modo: respondieron.some((r) => r.modo === "hibrido") ? "hibrido" : "palabras", resultados: juntos.slice(0, limite), sin_respuesta: sin };
    },
    /** El número del botón del pie con lo que espera de allá. */
    esperan: (local: number | null): number | null => esperanJuntas(local, tablerosVisibles()),
    /** Lo último de acá, para volver a juntar cuando cambia algo de allá (null: nadie lo pidió todavía). */
    ultimo: <K extends "sl" | "comp" | "colas">(k: K) => local[k],

    /**
     * Un pedido de un canal que va a la máquina de la fila. Si es de acá, null (lo contesta acá).
     * Si es de allá: con el mismo build va a su motor con los ids de allá (y lo que devuelve, con el prefijo); con otro
     * build sólo pasan las lecturas; caída, falla. Nunca se hace acá lo que se pidió para allá.
     * `hacerLocal` es para lo que mezcla filas de las dos (`ramas:brief`): lo de acá, con los argumentos que se le den.
     */
    enrutar(canal: string, args: unknown[], vista: string, hacerLocal?: (args: unknown[]) => Promise<unknown>): Promise<unknown> | null {
      if (canal === "imagen:leer") {
        // El 2.º argumento es la máquina remota (`"pc"`, …); sin él, si no es texto (p. ej. `{ siMtime }` al revalidar en el host) o si es esta máquina, se atiende local.
        const maquina = args[1];
        if (typeof maquina !== "string" || maquina === "" || maquina === o.config.esta) return null;
        if (typeof args[0] !== "string") return Promise.resolve(null);
        const x = otras.get(maquina);
        if (!x || !visible(x)) return Promise.resolve(null);
        const ruta = args[0];
        // El chat, worker o subagente que la muestra va con su id de allá: el host decide con su conversación.
        const sidCrudo = typeof args[2] === "string" && args[2] ? args[2] : "";
        const sid = sidCrudo.startsWith(`sub:${x.m.id}:`) ? `sub:${sidCrudo.slice(`sub:${x.m.id}:`.length)}` : sinPre(x.m.id, sidCrudo);
        // `{ ancho, conMotivo }`: la miniatura del hilo y el motivo en palabras simples si no se puede ver. Un motor viejo los ignora.
        const pedido = esObjeto(args[3]) && typeof args[3].ancho === "number" && args[3].ancho > 0 ? args[3].ancho : 0;
        const conMotivo = esObjeto(args[3]) && args[3].conMotivo === true;
        return cacheImagenes.obtener(
          x.m.id,
          ruta,
          (siMtime) => {
            const extra = { conMeta: true, ...(siMtime !== undefined ? { siMtime } : {}), ...(pedido ? { ancho: pedido } : {}), ...(conMotivo ? { conMotivo: true } : {}) };
            return pasar(x, "imagen:leer", sid ? [ruta, extra, sid] : [ruta, extra]);
          },
          sid,
          pedido,
        );
      }
      if (canal === "lider:mirar") {
        // Mirar uno de acá (o ninguno) suelta el de allá de esta vista.
        const q = deQuien(args);
        if (!q) return mirando.has(vista) ? (void mirar(vista, null, null), null) : null;
        return mirar(vista, q.x.m.id, q.id);
      }
      if (canal === "ramas:brief") return briefs(args, hacerLocal);
      // Fijar o soltar uno de allá lo resuelve nombres.ts, que lo deja pendiente y lo manda (`mandarFijados`).
      if (canal === "nombres:anclar") return null;
      const d = POR_SELECTOR.has(canal) ? porSelector(canal, args) : canal === "contexto:desglose" || canal === "contexto:subagentes" ? porContexto(args) : porId(canal, args);
      if (!d) return null;
      if (canal === "nombres:titulo" && hacerLocal) return titular(d, args, hacerLocal);
      // Uno que se maneja desde la app de Claude queda en uso allá: el nuevo no le saca el lugar en Fijados.
      const queda = canal === "lider:seguirCon" && propias<Fila>(d.x.sl?.lideres.lideres).some((l) => l.id === (d.args[0] as { sid?: unknown } | null)?.sid && l.remota === true);
      return pasar(d.x, canal, d.args).then((r) => {
        if (SIGUEN.has(canal) && typeof r === "string") {
          const x = d.args[0];
          const de = typeof x === "string" ? x : (x as { sid?: unknown } | null)?.sid;
          if (typeof de === "string" && !queda) o.alSeguir?.(`${d.x.m.id}:${de}`, `${d.x.m.id}:${r}`);
        }
        return ABREN.has(canal) && typeof r === "string" ? pre(d.x.m.id, r) : r;
      });
    },
    /** Hay fijados pendientes para esa máquina. Si ahora no se puede, van al reconectar. */
    mandarFijados(id: string) {
      const x = otras.get(id);
      if (x) void mandarFijados(x);
    },
    /** Una vista que se fue: deja de mirar lo de allá. */
    soltar: (vista: string) => void (mirando.has(vista) && mirar(vista, null, null)),
    cerrar() {
      for (const x of otras.values()) x.c.cerrar();
    },
  };
}

export type Maquinas = NonNullable<ReturnType<typeof crearMaquinas>>;

/** Un encargo como está en `workers-encargos.json` (`Anotado` de nucleo.ts), lo que se usa para pintar su fila. */
type Anotado = Pick<Encargo, "maquina" | "corrida" | "estado" | "actualizado"> & { pedido: PedidoRemoto; jefe_ahora?: string };

/** La fila de un encargo del que no se llegó a ver ninguna: lo anotado y lo demás vacío. */
function anotada(m: string, e: Anotado, esta: string): Fila {
  const p = e.pedido;
  const estado = e.estado === "terminado" ? "entregado" : e.estado === "cortado" || e.estado === "rechazado" ? "murio" : "trabajando";
  return {
    id: `${m}:${e.corrida}`,
    maquina: m,
    proyecto: p.proyecto,
    tarea: p.tarea,
    modelo: p.modelo ?? "",
    effort: p.effort ?? "",
    origen: "jefe",
    jefe: p.jefe.nombre || null,
    jefe_id: e.jefe_ahora ?? p.jefe.sid,
    jefe_maquina: esta,
    sigue_de: p.seguir ?? null,
    estado,
    en_cola: e.estado === "en-cola" || e.estado === "aceptado",
    inicio: Math.floor(e.actualizado / 1000),
    duracion_s: null,
    puesto: null,
    rama: null,
    commits: 0,
    decision: null,
    decision_nada: null,
    resultado: null,
    archivado: null,
    leer: !!p.leer,
    cache_ttl_s: null,
    cache_vence: null,
    cache_frio: null,
    cache_modelo: null,
  };
}

const esObjeto = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
function esSl(v: unknown): v is Sl {
  const l = (v as Sl | null)?.lideres;
  return esObjeto(v) && esObjeto(l) && Array.isArray(l.lideres);
}
