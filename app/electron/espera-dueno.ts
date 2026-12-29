// Qué preguntas del tablero esperan a la persona EN UN CHAT. Es la única cuenta: la usan «Misión» (mision-logica.ts), «Cómo va»
// (estado-chat-logica.ts), la mano de la lista de chats y la nota que acompaña lo que escribe la persona (nucleo.ts). Puro y sin imports
// de Node (lo comparte la ventana): lo prueba tests/espera-dueno.test.ts.
//
// Una pregunta deja de esperar sólo por lo que dice el tablero (respuesta guardada, cerrada, tirada, en curso o pospuesta): quien llama
// pasa nada más que las abiertas de `espera-dueno`. Que se integre la corrida o que la persona escriba otra cosa NO la contesta.

/** Sin objetivo anotado (o sin su hora), la misión son las últimas horas. */
export const MISION_SIN_OBJETIVO_S = 12 * 3600;
/** Desde cuándo corre la misión actual (epoch s): desde que se anotó el objetivo vigente. */
export const desdeMision = (objetivoEn: number | null, ahora: number): number => objetivoEn ?? ahora - MISION_SIN_OBJETIVO_S;

export type PreguntaDeTablero = { id: number | string; clave: string; proyecto: string; creado: string; maquina?: string };

export type DatosDelChat = {
  /** Las corridas que lanzó este chat (con o sin la máquina adelante) y el proyecto de cada una. */
  corridas: readonly { id: string; proyecto: string }[];
  /** Los pendientes de su bitácora. */
  pendientes: readonly { hecho: boolean; tablero: number | null }[];
  /** Lo que además se sabe que es suyo: sus `tablero agregar` y lo que la ventana mostró (número del item)… */
  ids?: Iterable<number>;
  /** …y los workers de sus avisos. */
  workers?: Iterable<string>;
  /** Nombre del proyecto en el tablero → carpeta. */
  slugs: Record<string, string>;
  /** Desde cuándo corre la misión (`desdeMision`). */
  desde: number;
  maquina?: string;
};

const sinMaquina = (id: string) => id.slice(id.indexOf(":") + 1);

/**
 * Parte las preguntas abiertas en las del chat (`suyas`) y las que sólo son de sus proyectos (`otras`), en el orden en que llegan.
 * Suyas: las de sus corridas (caigan en el proyecto que caigan), las de su bitácora, sus llamadas y avisos, y las de sus proyectos que
 * nacieron durante la misión sin corrida (a mano o por el líder). La de una corrida de otro no es suya.
 */
export function preguntasDelDueno<T extends PreguntaDeTablero>(abiertas: readonly T[], o: DatosDelChat): { suyas: T[]; otras: T[] } {
  const res: { suyas: T[]; otras: T[] } = { suyas: [], otras: [] };
  const conMaquina = (n: number) => (o.maquina ? `${o.maquina}:${n}` : String(n));
  const ids = new Set<string>();
  for (const p of o.pendientes) if (!p.hecho && p.tablero !== null) ids.add(conMaquina(p.tablero));
  for (const n of o.ids ?? []) ids.add(conMaquina(n));
  const claves = [...o.corridas.map((h) => sinMaquina(h.id)), ...(o.workers ?? [])].map((w) => `pa:${w}`);
  const proyectos = new Set(o.corridas.map((h) => h.proyecto).filter((p) => p && p !== "general"));
  for (const i of abiertas) {
    if ((i.maquina ?? "") !== (o.maquina ?? "")) continue;
    const nombre = i.proyecto.trim();
    const directa = ids.has(String(i.id)) || claves.some((c) => i.clave === c || i.clave.startsWith(`${c}:`));
    const delProyecto = !directa && nombre !== "" && proyectos.has(o.slugs[nombre] ?? nombre);
    if (directa || (delProyecto && !i.clave.startsWith("pa:") && (Date.parse(i.creado) || 0) >= o.desde * 1000)) res.suyas.push(i);
    else if (delProyecto) res.otras.push(i);
  }
  return res;
}

const igual = (x: string) => x.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/**
 * La misma pregunta que llegó por dos caminos (dos items, o el chat y el tablero) cuenta una vez. `yaEstan`: las que el chat ya
 * muestra como pedido abierto. Sólo el texto igual (sin mirar mayúsculas ni signos): ante la duda se cuentan las dos.
 */
export function sinRepetir<T>(lista: readonly T[], texto: (x: T) => string, yaEstan: readonly string[] = []): T[] {
  const vistas = new Set(yaEstan.map(igual).filter(Boolean));
  return lista.filter((x) => {
    const k = igual(texto(x));
    if (!k) return true;
    if (vistas.has(k)) return false;
    vistas.add(k);
    return true;
  });
}
