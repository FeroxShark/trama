// El Recorrido: lo que pasó mientras no estabas (un chat que terminó, preguntó o falló) y lo que todavía trabaja. Puro: sin React,
// sin Node y sin leer el reloj (`ahora` lo pasa quien llama). La pantalla la arma otro worker sobre esto. Lo prueba tests/recorrido.test.ts.
import type { Lider } from "../datos/contrato.ts";
import type { Foto } from "../datos/tablero.ts";
import type { OpcionTarjeta, Tarjeta } from "../hilo/preguntas-logica.ts";

export type TipoPaso = "pregunta" | "fallo" | "termino";

/** Lo último que dijo un líder: la frase de resultado y las fotos que trae. `frase` es el texto que las acompaña. */
export type Ultimo = { frase: string; fotos?: readonly Foto[] };

/** Una imagen del paso: «antes» y «ahora» sólo si el texto que la acompaña lo dice (`rotulosDe`); si no, `null`. */
export type ImagenPaso = { foto: Foto; rotulo: "antes" | "ahora" | null };

export type Paso = {
  /** El id del líder (su session_id). */
  id: string;
  /** Su nombre; «» si no tiene. */
  titulo: string;
  proyecto: string;
  /** La máquina del líder; `null`: esta. */
  maquina: string | null;
  tipo: TipoPaso;
  /** Cuándo pasó (epoch ms). */
  ts: number;
  /** Hace cuánto, en ms, según `ahora`. */
  hace: number;
  /** La frase de resultado: lo último que dijo el líder; «» si no hay. */
  frase: string;
  /** Sólo en una pregunta: la que espera respuesta (`null` si sólo pide un permiso), sus opciones (con foto si traen) y si se eligen varias. */
  pregunta: string | null;
  opciones: OpcionTarjeta[];
  varias: boolean;
  imagenes: ImagenPaso[];
};

/** Un líder que todavía trabaja: no es un paso, sólo va a la línea «sigue trabajando». */
export type Sigue = { id: string; titulo: string; proyecto: string; maquina: string | null };

export type EntradaPasos = {
  /** Los líderes como los trae el contrato (`RespuestaLideres`). */
  lideres: readonly Lider[];
  /** Las preguntas abiertas de cada líder, por id (`abiertasDelChat`). Sin entrada, ninguna. */
  preguntas: Readonly<Record<string, readonly Tarjeta[]>>;
  /** Lo último que dijo cada líder, por id. Sin entrada, el paso va sin frase ni fotos. */
  ultimos?: Readonly<Record<string, Ultimo>>;
  /**
   * Los ids de los chats de Privado: nunca entran. Privado guarda sus chats aparte (`ChatPrivado`, app/src/privado/tipos.ts) y
   * el contrato de líderes no tiene marca de privado: quien llama saca estos ids de esa lista.
   */
  privados?: ReadonlySet<string>;
  /** Hasta cuándo se vio el Recorrido (epoch ms): lo que pasó después de esto entra. */
  vistoHasta: number;
  /** Ahora (epoch ms). */
  ahora: number;
};

export type Recorrido = { pasos: Paso[]; siguen: Sigue[] };

const ORDEN: Record<TipoPaso, number> = { pregunta: 0, fallo: 1, termino: 2 };

/** Minúsculas y sin acentos, para comparar textos. */
export const sinAcentos = (s: string): string => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** Cuándo pasó lo del líder (epoch ms): el de su turno si espera; si no, su última actividad (en epoch s). */
const cuandoDe = (l: Lider): number => (l.espera ? l.espera.desde : l.actividad * 1000);

/** Un permiso o una pregunta con botones deja el turno abierto (`ocupado`), pero a quien espera es a la persona. */
const pideAlgo = (l: Lider): boolean => !l.caido && (!!l.pide || l.espera?.motivo === "pide");

/** Qué paso es el líder, o `null` si no entra: sigue trabajando, se cerró sin fallar o no espera ni falló. */
export function tipoDe(l: Lider, preguntas: readonly Tarjeta[]): TipoPaso | null {
  if (l.caido === "murio" || (!l.caido && !l.ocupado && l.espera?.motivo === "corto")) return "fallo";
  if (pideAlgo(l)) return "pregunta";
  if (l.caido || l.ocupado) return null;
  if (preguntas.length || l.espera?.motivo === "pide" || l.espera?.motivo === "pregunta") return "pregunta";
  if (l.espera?.motivo === "listo") return "termino";
  return null;
}

/**
 * «Antes» y «ahora» sólo si el texto que acompaña dos fotos lo dice: «antes» aparece antes que «ahora», y las fotos van en ese mismo
 * orden. En cualquier otro caso, ninguna tiene rótulo: no se adivina.
 */
export function rotulosDe(frase: string, fotos: readonly Foto[]): ImagenPaso[] {
  const t = sinAcentos(frase);
  const a = t.search(/\bantes\b/);
  const b = t.search(/\bahora\b/);
  const par = fotos.length === 2 && a >= 0 && b > a;
  return fotos.map((foto, i) => ({ foto, rotulo: par ? (i === 0 ? "antes" : "ahora") : null }));
}

/**
 * ¿Entra como nuevo en este dispositivo? Sólo lo que pasó después de lo último que se vio de ese chat y después de `desde` (la marca
 * de la primera vez: sin ella, estrenar el Recorrido trae todos los chats quietos de semanas). Lo que espera una respuesta entra aunque
 * sea anterior a la marca.
 */
export const esNuevo = (p: Pick<Paso, "id" | "tipo" | "ts">, vistos: Readonly<Record<string, number>>, desde: number): boolean =>
  p.ts > (Object.hasOwn(vistos, p.id) ? vistos[p.id] : 0) && (p.tipo === "pregunta" || p.ts > desde);

/**
 * El Recorrido: lo que terminó, preguntó o falló después de `vistoHasta` (los primeros los que esperan una respuesta, después los fallos,
 * después los que terminaron; dentro de cada grupo, lo más nuevo primero) y los que todavía trabajan. Los chats de Privado no entran.
 */
export function armarPasos(e: EntradaPasos): Recorrido {
  const privados = e.privados ?? new Set<string>();
  const pasos: Paso[] = [];
  const siguen: Sigue[] = [];
  for (const l of e.lideres) {
    if (privados.has(l.id)) continue;
    const ficha = { id: l.id, titulo: l.nombre.trim(), proyecto: l.proyecto, maquina: l.maquina ?? null };
    if (l.ocupado && !l.caido && !pideAlgo(l)) {
      siguen.push(ficha);
      continue;
    }
    const preguntas = Object.hasOwn(e.preguntas, l.id) ? e.preguntas[l.id] : [];
    const tipo = tipoDe(l, preguntas);
    const ts = cuandoDe(l);
    if (!tipo || ts <= e.vistoHasta) continue;
    const u = e.ultimos && Object.hasOwn(e.ultimos, l.id) ? e.ultimos[l.id] : undefined;
    const frase = u?.frase.trim() ?? "";
    const q: Tarjeta | undefined = tipo === "pregunta" ? preguntas[0] : undefined;
    pasos.push({
      ...ficha,
      tipo,
      ts,
      hace: Math.max(0, e.ahora - ts),
      frase,
      pregunta: q?.pregunta ?? null,
      opciones: q?.opciones ?? [],
      varias: q?.varias ?? false,
      imagenes: rotulosDe(frase, u?.fotos ?? []),
    });
  }
  pasos.sort((a, b) => ORDEN[a.tipo] - ORDEN[b.tipo] || b.ts - a.ts);
  return { pasos, siguen };
}

/**
 * La respuesta propia (lo que se escribe además de las opciones): el texto sin espacios de más, o `null` si está vacío (no se manda nada).
 */
export function respuestaPropia(texto: string): string | null {
  const t = texto.trim();
  return t ? t : null;
}
