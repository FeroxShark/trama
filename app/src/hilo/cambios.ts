// "Algo de lo que hay que recordar cambió" (un borrador, un adjunto, el scroll de una conversación, lo abierto):
// quien guarda en disco (src/volver.ts) o le avisa al motor (escribiendo.ts) se registra acá y programa lo suyo, demorado. Aparte de
// borradores.ts, adjuntos.ts y scrollGuardado.ts para que ninguno de ellos importe a volver.ts (que los importa).
const oyentes = new Set<() => void>();

export function alHaberCambios(fn: () => void) {
  oyentes.add(fn);
  return () => void oyentes.delete(fn);
}

export const huboCambio = () => oyentes.forEach((f) => f());
