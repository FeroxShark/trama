// Abrir «Programar o posponer» de un chat desde afuera de su botón: el menú del modelo y el «⋯» de la cabecera.
const oyentes = new Map<string, Set<() => void>>();
export const abrirProgramar = (sid: string): void => oyentes.get(sid)?.forEach((f) => f());
export function escucharProgramar(sid: string, f: () => void): () => void {
  const s = oyentes.get(sid) ?? new Set();
  oyentes.set(sid, s.add(f));
  return () => {
    s.delete(f);
    if (!s.size) oyentes.delete(sid);
  };
}
