// Adónde va un pedido nuevo: a un chat abierto si el texto lo nombra sin dudas; si no, a un chat nuevo en el proyecto que se entiende
// (la regla de carpeta-auto.ts). Lo elegido a mano gana siempre. Puro: sin React ni Node. Lo prueba tests/recorrido.test.ts.
import { proyectoEnTexto } from "../../electron/proyecto-texto.ts";
import type { Lider } from "../datos/contrato.ts";
import { sinAcentos } from "./pasos.ts";

/** A un chat abierto (su session_id) o a uno nuevo en un proyecto (su ruta; `null`: la carpeta personal, como hoy). */
export type Destino = { tipo: "chat"; sid: string } | { tipo: "nuevo"; proyecto: string | null };

/** Un proyecto del registry con lo que el texto puede nombrarlo. */
export type ProyectoDestino = { slug: string; ruta: string; nombre: string; titulo?: string | null; alias?: readonly string[] };

export type EntradaDestino = {
  texto: string;
  /** Los líderes que están en la lista. Sólo cuentan los de la app que no se cayeron (en una terminal se leen nomás). */
  lideres: readonly Lider[];
  /** Los proyectos vivos (quien llama ya sacó los retirados y los que no existen en el disco). */
  proyectos: readonly ProyectoDestino[];
  /** Lo que la persona eligió a mano: gana siempre, aunque después siga escribiendo. */
  elegidoAMano: Destino | null;
  /** Cómo se entiende el proyecto de un texto. Por defecto, `proyectoQueNombra`. */
  proyectoDe?: (texto: string, proyectos: readonly ProyectoDestino[]) => ProyectoDestino | null;
};

/** Palabras de todos los días que no nombran a un chat ni a un proyecto. */
const VACIAS = new Set(["chat", "chats", "nuevo", "nueva", "nuevos", "para", "como", "sobre", "algo", "esto", "esta", "este", "pero", "cuando", "donde", "todo", "todos", "desde", "hasta", "tengo", "quiero", "hacer", "hace", "pedir", "pedido", "favor", "bien", "mismo", "misma", "otro", "otra"]);

const escapar = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** `s` aparece en `t` como palabra o frase entera (sin letras ni números pegados). */
const frase = (t: string, s: string): boolean => new RegExp(`(?<![a-z0-9])${escapar(s)}(?![a-z0-9])`).test(t);

/** Las palabras de un texto que pueden nombrar algo: de 4 letras o más, sin las de todos los días. */
const palabrasDe = (s: string): Set<string> => new Set(sinAcentos(s).split(/[^a-z0-9]+/).filter((p) => p.length >= 4 && !VACIAS.has(p)));

/**
 * El chat que el texto nombra sin dudas: uno solo cuyo nombre entero aparece; si no hay ninguno, uno solo del que aparecen dos o más
 * palabras del título. Una sola palabra suelta del título no alcanza: es común que caiga en un pedido de otra cosa. Dos chats que
 * cumplen, o ninguno: `null`.
 */
function chatNombrado(texto: string, chats: readonly Lider[]): Lider | null {
  const t = sinAcentos(texto);
  const enteros = chats.filter((l) => {
    const n = sinAcentos(l.nombre.trim());
    return n.length >= 4 && frase(t, n);
  });
  if (enteros.length) return enteros.length === 1 ? enteros[0] : null;
  const dichas = palabrasDe(t);
  const por = chats.filter((l) => [...palabrasDe(l.nombre)].filter((p) => dichas.has(p)).length >= 2);
  return por.length === 1 ? por[0] : null;
}

/** El proyecto que nombra el texto, con la misma regla que la carpeta «Auto» de un chat nuevo (electron/carpeta-auto.ts). */
export function proyectoQueNombra(texto: string, proyectos: readonly ProyectoDestino[]): ProyectoDestino | null {
  const slug = proyectoEnTexto(texto, proyectos.map((p) => ({ ...p, alias: p.alias ? [...p.alias] : [] })), "");
  return proyectos.find((p) => p.slug === slug) ?? null;
}

/** Adónde va el pedido nuevo: un chat abierto que el texto nombra sin dudas, o un chat nuevo en el proyecto que se entiende. */
export function elegirDestino(e: EntradaDestino): Destino {
  if (e.elegidoAMano) return e.elegidoAMano;
  const chats = e.lideres.filter((l) => !l.caido && l.origen === "app");
  const chat = chatNombrado(e.texto, chats);
  if (chat) return { tipo: "chat", sid: chat.id };
  const proyecto = (e.proyectoDe ?? proyectoQueNombra)(e.texto, e.proyectos);
  return { tipo: "nuevo", proyecto: proyecto?.ruta ?? null };
}
