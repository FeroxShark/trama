// Los modos de permisos de un chat de Privado con Claude Code: el chip de la caja y el orden de Shift+Tab. Es la tabla de
// hilo/modos.ts, copiada porque la frontera de imports no deja cargar `hilo/` (privado-vista.test.ts controla que sigan iguales).
export const MODOS = ["default", "acceptEdits", "plan", "bypassPermissions"] as const;
export type Modo = (typeof MODOS)[number];

export const MODO_DEFAULT: Modo = "bypassPermissions";

export function siguienteModo(m: Modo): Modo {
  return MODOS[(MODOS.indexOf(m) + 1) % MODOS.length]!;
}

export const ASPECTO: Record<Modo, { clave: "modo.default" | "modo.acceptEdits" | "modo.plan" | "modo.bypass"; icono: "pausa" | "avance"; color: string }> = {
  default: { clave: "modo.default", icono: "pausa", color: "rgb(153,153,153)" },
  acceptEdits: { clave: "modo.acceptEdits", icono: "avance", color: "rgb(175,135,255)" },
  plan: { clave: "modo.plan", icono: "pausa", color: "rgb(72,150,140)" },
  bypassPermissions: { clave: "modo.bypass", icono: "avance", color: "rgb(255,107,128)" },
};
