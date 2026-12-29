// La tabla de los modos que el logo muestra: de acá salen los interruptores del menú (MenuModelo) y el gesto (ModosLogo).
// Sumar el modo de otro proveedor es una entrada más (y decirle al motor cómo se prende, que va aparte).
import { Columns2, Workflow, Zap, type LucideIcon } from "lucide-react";
import { esClaudeOficial, soportaFast } from "../../electron/esfuerzo-extras.ts";

export type GestoLogo = "equipo" | "estela" | "plan";

export type ModoLogo = {
  id: "ultracode" | "fast" | "plan";
  proveedor: "claude";
  /** La clave de i18n de su palabra. */
  palabra: "esfuerzo.ultracode" | "esfuerzo.fast" | "modo.plan";
  icono: LucideIcon;
  gesto: GestoLogo;
  /** Se prende con un interruptor del menú (el plan es un permiso y ya tiene el suyo). */
  interruptor: boolean;
  /** Modelos que el proveedor tiene para este modo. */
  permite: (modelo: string) => boolean;
};

export const MODOS_LOGO: readonly ModoLogo[] = [
  { id: "ultracode", proveedor: "claude", palabra: "esfuerzo.ultracode", icono: Workflow, gesto: "equipo", interruptor: true, permite: esClaudeOficial },
  { id: "fast", proveedor: "claude", palabra: "esfuerzo.fast", icono: Zap, gesto: "estela", interruptor: true, permite: soportaFast },
  { id: "plan", proveedor: "claude", palabra: "modo.plan", icono: Columns2, gesto: "plan", interruptor: false, permite: esClaudeOficial },
];

/** Los modos prendidos, en el orden de la tabla. */
export const prendidos = (estado: Partial<Record<ModoLogo["id"], boolean>>): ModoLogo[] => MODOS_LOGO.filter((m) => estado[m.id]);
