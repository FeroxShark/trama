// Lo que ve y hace el MCP de Trama sobre los líderes (canales `lider:*Agente` de nucleo.ts): listarlos, leerlos, encontrarlos
// por nombre y abrir uno. Puro (lo de afuera llega por parámetro): lo prueba tests/lideres-mcp.test.ts.
// Privado: los chats de la bóveda no están en `lideres.json`; además se descarta todo líder cuya carpeta caiga dentro de ella.
// No importa nada de `privado/`.
import { cobraPorApi } from "./modelos-celular.ts";
import path from "node:path";
import type { Remitente } from "./mensaje-lider.ts";
import { reglaDeExcluir } from "./reparto-claude.ts";

type Env = Record<string, string | undefined>;

/** Dónde se monta la bóveda (la misma ruta que privado-canales.ts y cli/pa/privado.ts). */
export const carpetaBoveda = (env: Env, home: string): string => path.join(env.XDG_DATA_HOME || path.join(home, ".local", "share"), "trama", "boveda");

export const enBoveda = (cwd: string | null | undefined, boveda: string): boolean => {
  if (!cwd) return false;
  const r = path.relative(boveda, path.resolve(cwd));
  return r === "" || (!r.startsWith("..") && !path.isAbsolute(r));
};

/** Un líder de la app como lo sabe el motor. `actividad` en epoch s. */
/** `remota`: se maneja desde el celular (Remote Control): se lee, no se le escribe. */
export type LiderVisto = { sid: string; nombre: string; proyecto: string; modelo: string; cwd?: string; ocupado: boolean; pide: boolean; vivo: boolean; actividad: number; remota?: boolean; /** El chat limpio en que siguió (chat-limpio.ts). */ sigue?: string };

/** Un mensaje de `conversacionLider`. */
/** `origen`: el `origin.kind` del transcript (`peer`: lo mandó otra sesión, no el dueño). */
export type MensajeCrudo = { rol?: string; texto?: string; ts?: unknown; meta?: boolean; resumen?: boolean; error?: unknown; imagenes?: unknown[]; origen?: unknown; remitente?: Remitente; propio?: true };

export type Autor = "dueño" | "lider" | "aviso";
export type MensajeAgente = { hora: string | null; autor: Autor; texto: string };

export type DepsLideres = {
  /** Sólo líderes de la app (sin el analista). */
  lideres(): Promise<LiderVisto[]>;
  /** Los últimos mensajes de su conversación, del más viejo al más nuevo. */
  mensajes(sid: string): Promise<MensajeCrudo[]>;
  boveda: string;
  ahora(): number;
};

export const RECIENTE_MS = 48 * 3600_000;
export const TOPE_LISTA = 60;
export const TOPE_TEXTO = 2000;

/** Los marcadores con que empieza lo que Trama u otro agente meten como si fuera un mensaje del usuario. */
const DE_AVISO = /^\s*(?:\[Aviso automático de Trama\]|\[\[[a-z-]+[ \]]|Mensaje de [^\n]* \(por el MCP de Trama\))/;

export function autorDe(m: MensajeCrudo): Autor {
  if (m.rol === "assistant") return m.error != null ? "aviso" : "lider";
  return m.remitente || m.meta || m.resumen || m.origen === "peer" || m.origen === "otro-chat" || (!m.propio && DE_AVISO.test(m.texto ?? "")) ? "aviso" : "dueño";
}

const hora = (ts: unknown): string | null => {
  const t = typeof ts === "string" || typeof ts === "number" ? new Date(ts).getTime() : NaN;
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
};

/** Sólo lo que se dijo: sin herramientas (no viajan) ni mensajes vacíos, con tope por texto. */
export function mensajesDichos(ms: readonly MensajeCrudo[]): MensajeAgente[] {
  return ms.flatMap((m) => {
    const dicho = (m.texto ?? "").trim() || (m.imagenes?.length ? "(imagen)" : "");
    const r = m.remitente;
    const t = r && dicho ? `Mensaje de ${r.nombre ? `«${r.nombre}»` : r.worker ? "un worker de pa" : "otro líder"} (otro agente):\n\n${dicho}` : dicho;
    return t ? [{ hora: hora(m.ts), autor: autorDe(m), texto: t.length > TOPE_TEXTO ? `${t.slice(0, TOPE_TEXTO - 1)}…` : t }] : [];
  });
}

export type Estado = "trabajando" | "esperando_al_dueño" | "inactivo";

/** Espera al dueño: tiene un pedido sin contestar, o terminó su turno con la última palabra (vivo, o hace menos de 48 h). */
export function estadoDe(l: Pick<LiderVisto, "ocupado" | "pide" | "vivo">, dichos: readonly MensajeAgente[], ahora: number): Estado {
  if (l.pide) return "esperando_al_dueño";
  if (l.ocupado) return "trabajando";
  const u = dichos.at(-1);
  if (u?.autor !== "lider") return "inactivo";
  return l.vivo || (u.hora !== null && ahora - Date.parse(u.hora) < RECIENTE_MS) ? "esperando_al_dueño" : "inactivo";
}

/** Los líderes que el MCP puede ver: sin lo de la bóveda, los más recientes primero. */
export async function visibles(d: DepsLideres): Promise<LiderVisto[]> {
  return (await d.lideres()).filter((l) => !enBoveda(l.cwd, d.boveda)).sort((a, b) => b.actividad - a.actividad);
}

export async function listarLideres(d: DepsLideres, x: { proyecto?: unknown; todos?: unknown } = {}) {
  const proyecto = typeof x.proyecto === "string" ? x.proyecto.trim().toLowerCase() : "";
  const ahora = d.ahora();
  const elegidos = (await visibles(d))
    .filter((l) => !proyecto || l.proyecto.toLowerCase() === proyecto)
    .filter((l) => x.todos === true || l.vivo || ahora - l.actividad * 1000 < RECIENTE_MS)
    .slice(0, TOPE_LISTA);
  return Promise.all(
    elegidos.map(async (l) => {
      const dichos = mensajesDichos(await d.mensajes(l.sid).catch(() => []));
      return {
        sid: l.sid,
        nombre: l.nombre,
        proyecto: l.proyecto,
        modelo: l.modelo,
        estado: estadoDe(l, dichos, ahora),
        ultimo_lider: dichos.findLast((m) => m.autor === "lider")?.hora ?? null,
        ultima_respuesta: dichos.findLast((m) => m.autor === "dueño")?.hora ?? null,
        ...(l.remota ? { desde_celular: true } : {}),
      };
    }),
  );
}

/** Sin mayúsculas, tildes ni espacios de más: como se comparan los nombres. */
export const plano = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();

const SID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const fila = (l: LiderVisto) => `- «${l.nombre}» (proyecto ${l.proyecto}): ${l.sid}`;
const candidatos = (ls: readonly LiderVisto[]) => (ls.length ? `\n${ls.slice(0, 20).map(fila).join("\n")}${ls.length > 20 ? `\n… y ${ls.length - 20} más` : ""}` : " (no hay ninguno)");

/** El líder que nombra `quien` (sid, o nombre igual; si no hay igual, el único que lo contiene). Con cero o varios, tira con los candidatos. */
export async function resolverLider(d: DepsLideres, quien: unknown): Promise<LiderVisto> {
  const pedido = typeof quien === "string" ? quien.trim() : "";
  if (!pedido) throw new Error("falta el líder (sid o nombre)");
  const todos = await visibles(d);
  if (SID.test(pedido)) {
    const l = todos.find((x) => x.sid === pedido.toLowerCase());
    if (l) return l;
    throw new Error(`no hay un líder de Trama con ese sid. Los que hay:${candidatos(todos)}`);
  }
  const n = plano(pedido);
  const iguales = todos.filter((l) => plano(l.nombre) === n);
  const crudos = iguales.length ? iguales : n ? todos.filter((l) => plano(l.nombre).includes(n)) : [];
  // Un chat y el limpio en que siguió se llaman casi igual: el nombre lleva al nuevo.
  const hallados = crudos.filter((l) => !l.sigue || !crudos.some((x) => x.sid === l.sigue));
  if (hallados.length === 1) return hallados[0]!;
  const corto = pedido.slice(0, 60);
  if (!hallados.length) throw new Error(`ningún líder se llama «${corto}». Los que hay:${candidatos(todos)}`);
  throw new Error(`«${corto}» es ambiguo, usá el sid:${candidatos(hallados)}`);
}

export const LEER_DEFECTO = 6;
export const LEER_TOPE = 30;

export async function leerLider(d: DepsLideres, x: { lider?: unknown; n?: unknown }) {
  const n = x.n === undefined ? LEER_DEFECTO : Number(x.n);
  if (!Number.isInteger(n) || n < 1 || n > LEER_TOPE) throw new Error(`n inválido: tiene que ser un número entero de 1 a ${LEER_TOPE}`);
  const l = await resolverLider(d, x.lider);
  return { sid: l.sid, nombre: l.nombre, proyecto: l.proyecto, mensajes: mensajesDichos(await d.mensajes(l.sid)).slice(-n) };
}

// ---------------------------------------------------------------- abrir

export const TOPE_APERTURAS = 5;
export const VENTANA_APERTURAS_MS = 3600_000;
const EFFORTS = ["off", "low", "medium", "high", "xhigh", "max"];

/** Un modelo con el que se puede abrir. `familia`: la de `excluir`. `modo`: el de permisos con que nace; sin él, ese motor no tiene modos. */
export type ModeloAbrible = { id: string; familia: string; modo?: "auto" | "default"; effort: string };

export type DepsAbrir = {
  proyectos(): Promise<{ slug: string; nombre: string; alias: string[]; ruta: string }[]>;
  modelos(): Promise<ModeloAbrible[]>;
  /** Las reglas de Ajustes > Modelos que apagan modelos. */
  excluir(): string[];
  /** El mismo camino que `lider:nuevo`. */
  /** `de`: quién lo manda, como llegó del MCP (mensaje-lider.ts). */
  nuevo(x: { modelo: string; effort: string; texto: string; modo?: string; carpeta: string; de?: unknown }): Promise<string>;
  titular(sid: string, nombre: string): Promise<void>;
  /** Cuándo se abrió cada uno (epoch ms), en disco: el tope es del motor entero y sobrevive a un reinicio. */
  aperturas: { leer(): Promise<number[]>; guardar(l: number[]): Promise<void> };
  boveda: string;
  ahora(): number;
};

export function crearAbridor(d: DepsAbrir) {
  let cola: Promise<unknown> = Promise.resolve();
  // De a una: dos pedidos juntos no pasan los dos por el último lugar del tope.
  const enFila = <T>(f: () => Promise<T>): Promise<T> => {
    const r = cola.then(f, f);
    cola = r.catch(() => {});
    return r;
  };
  return (x: { proyecto?: unknown; modelo?: unknown; mensaje?: unknown; effort?: unknown; nombre?: unknown; modo?: unknown; permisos?: unknown; de?: unknown }) =>
    enFila(async () => {
      const t = (v: unknown) => (typeof v === "string" ? v.trim() : "");
      if (x.modo !== undefined || x.permisos !== undefined) throw new Error("los permisos no se eligen: el líder nace en modo auto (o el de la app sin preguntar nada de más), nunca en bypass");
      const mensaje = t(x.mensaje);
      if (!mensaje) throw new Error("falta el mensaje");

      const proyectos = (await d.proyectos()).filter((p) => !enBoveda(p.ruta, d.boveda));
      const pedido = plano(t(x.proyecto));
      const proyecto = proyectos.find((p) => plano(p.slug) === pedido || plano(p.nombre) === pedido) ?? proyectos.find((p) => p.alias.some((a) => plano(a) === pedido));
      if (!pedido || !proyecto) throw new Error(`proyecto desconocido: «${t(x.proyecto).slice(0, 60)}». Sirven: ${proyectos.map((p) => p.slug).join(", ") || "ninguno (el registry está vacío)"}`);

      const reglas = d.excluir();
      const prendidos = (await d.modelos()).filter((m) => !reglaDeExcluir(reglas, m.id, m.familia));
      const modelo = prendidos.find((m) => m.id === t(x.modelo));
      if (!modelo) throw new Error(`modelo desconocido o apagado en Ajustes: «${t(x.modelo).slice(0, 60)}». Sirven: ${prendidos.map((m) => m.id).join(", ")}`);
      // Abrir un chat es automático: uno que se paga aparte lo elige sólo la persona.
      if (cobraPorApi(modelo.id)) throw new Error(`«${modelo.id}» se paga aparte del plan: un líder no abre un chat con él. Avisale al dueño, que lo elija él en un chat.`);
      const effort = t(x.effort) || modelo.effort;
      if (!EFFORTS.includes(effort)) throw new Error(`effort inválido: «${effort.slice(0, 20)}». Sirven: ${EFFORTS.join(", ")}`);

      const ahora = d.ahora();
      const recientes = (await d.aperturas.leer()).filter((h) => ahora - h < VENTANA_APERTURAS_MS);
      if (recientes.length >= TOPE_APERTURAS) {
        const min = Math.ceil((Math.min(...recientes) + VENTANA_APERTURAS_MS - ahora) / 60_000);
        throw new Error(`tope de ${TOPE_APERTURAS} líderes abiertos por hora: probá de nuevo en ${min} min`);
      }
      // El lugar se anota antes de abrir: si la apertura falla a medias, no queda un líder sin contar.
      await d.aperturas.guardar([...recientes, ahora]);
      const sid = await d.nuevo({ modelo: modelo.id, effort, texto: mensaje, carpeta: proyecto.ruta, ...(modelo.modo ? { modo: modelo.modo } : {}), ...(x.de !== undefined ? { de: x.de } : {}) });
      const nombre = t(x.nombre);
      if (nombre) await d.titular(sid, nombre);
      return { sid, proyecto: proyecto.slug, modelo: modelo.id };
    });
}
