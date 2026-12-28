// Lo que el motor le manda a la ventana mientras el modelo trabaja. Sin imports: lo leen trabajo-stream.ts y lider.ts. Es el espejo
// de `EventoTrabajo` y los topes de src/hilo/trabajando-tipos.ts (el contrato); `trabajando.ts` no compila si se desparejan.

export const TOPE_RENGLONES = 40;
export const TOPE_LARGO = 300;

export type EventoTrabajo =
  | { tipo: "escribe"; id: string; herramienta: string; archivo: string | null; viejo: string[]; nuevo: string[]; entero: boolean }
  | { tipo: "salida"; id: string; lineas: string[]; error: boolean };
