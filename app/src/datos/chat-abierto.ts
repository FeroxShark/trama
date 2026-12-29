// Lo que sabe una parte de la ventana y otra necesita para contar lo mismo (electron/espera-dueno.ts): lo que la conversación abierta
// dejó en el tablero (lo publica Lider.tsx, lo lee «Misión») y el nombre → carpeta de los proyectos (lo publica la barra).
import type { RefDejado } from "../hilo/tablero-dejado.ts";

const NADA: readonly RefDejado[] = [];
const refs = new Map<string, readonly RefDejado[]>();
const oyentes = new Set<() => void>();
let slugs: Record<string, string> = {};

export function publicarRefs(sid: string, nuevas: readonly RefDejado[]): void {
  const antes = refs.get(sid) ?? NADA;
  if (antes.length === nuevas.length && JSON.stringify(antes) === JSON.stringify(nuevas)) return;
  refs.set(sid, nuevas);
  oyentes.forEach((f) => f());
}
export const refsPublicadas = (sid: string | null): readonly RefDejado[] => (sid ? (refs.get(sid) ?? NADA) : NADA);
export function alCambiarRefs(f: () => void): () => void {
  oyentes.add(f);
  return () => void oyentes.delete(f);
}
export const publicarSlugs = (s: Record<string, string>): void => void (slugs = s);
export const slugsPublicados = (): Record<string, string> => slugs;
