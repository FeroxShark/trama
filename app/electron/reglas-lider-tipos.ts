// Los tipos de las reglas del líder y de la pantalla «Modelos» (orquestación). Puro y sin imports de Node: los usan el
// main (reglas-lider.ts), terminal-agentes.ts y la ventana (sólo como tipos).

/** Una señal de que la persona ya tiene su orquestación en Claude Code (orquestacion-detectar.ts): sólo nombres, nunca contenido. */
export type SeñalOrquestacion = { tipo: "agentes" | "skill" | "hook" | "texto"; nombre: string; donde: "global" | "proyecto" };

/** Una regla como la ve la pantalla. Las de fábrica (`cache`, `avances`) traen `textoFabrica`; las propias, `titulo` y `mia`. */
/** `celular`: cuándo se cambió por última vez desde el celular (ISO); un cambio posterior en la PC la saca. */
export type ReglaLider = { id: string; titulo?: string; texto: string; textoFabrica?: string; activa: boolean; mia: boolean; celular?: string };

export type EstadoOrquestacion = { detectada: { hay: boolean; señales: SeñalOrquestacion[] }; reglas: ReglaLider[] };

/** Lo que se cambia. `texto: null` vuelve al de fábrica; `mias` reemplaza la lista entera de las propias. */
export type CambioReglas = {
  fabrica?: Record<string, { activa?: boolean; texto?: string | null }>;
  mias?: { id: string; titulo: string; texto: string; activa: boolean }[];
};

/** Lo que entra en la línea de sistema del líder: `cache.texto` y `avances` sólo si se cambiaron; `propias`, las prendidas. */
export type ReglasLinea = { cache: { activa: boolean; texto?: string }; avances?: string; propias: string[] };
