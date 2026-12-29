// La tabla de los modos que el logo muestra: de acá salen los interruptores del menú (MenuModelo) y el gesto (ModosLogo).
// Sumar el modo de otro proveedor es una entrada más (y decirle al motor cómo se prende, que va aparte).
import { Columns2, Workflow, Zap, type LucideIcon } from "lucide-react";
import { esClaudeOficial, soportaFast, soportaFastCodex } from "../../electron/esfuerzo-extras.ts";

export type GestoLogo = "equipo" | "estela" | "plan";

/** `permiso`: no es de un proveedor, es el modo de permisos de cualquier motor que lo deje cambiar. */
export type ProveedorModo = "claude" | "chatgpt" | "permiso";

export type ModoLogo = {
  /** Lo que se prende: el mismo entre proveedores si es el mismo interruptor. */
  id: "ultracode" | "fast" | "plan";
  proveedor: ProveedorModo;
  /** La clave de i18n de su palabra. */
  palabra: "esfuerzo.ultracode" | "esfuerzo.fast" | "modo.plan";
  icono: LucideIcon;
  gesto: GestoLogo;
  /** Se prende con un interruptor del menú (el plan es un permiso y ya tiene el suyo). */
  interruptor: boolean;
  /** La caja ya la escribe en otro lado (el renglón del permiso): sobre el botón no se repite. */
  palabraAfuera?: boolean;
  /** La explicación del interruptor. */
  ayuda?: "esfuerzo.ultracodeTip" | "esfuerzo.fastTip" | "modosLogo.fastCodexTip";
  /** Modelos que el proveedor tiene para este modo. */
  permite: (modelo: string) => boolean;
};

export const MODOS_LOGO: readonly ModoLogo[] = [
  { id: "ultracode", proveedor: "claude", palabra: "esfuerzo.ultracode", icono: Workflow, gesto: "equipo", interruptor: true, ayuda: "esfuerzo.ultracodeTip", permite: esClaudeOficial },
  { id: "fast", proveedor: "claude", palabra: "esfuerzo.fast", icono: Zap, gesto: "estela", interruptor: true, ayuda: "esfuerzo.fastTip", permite: soportaFast },
  { id: "fast", proveedor: "chatgpt", palabra: "esfuerzo.fast", icono: Zap, gesto: "estela", interruptor: true, ayuda: "modosLogo.fastCodexTip", permite: soportaFastCodex },
  { id: "plan", proveedor: "permiso", palabra: "modo.plan", icono: Columns2, gesto: "plan", interruptor: false, palabraAfuera: true, permite: () => true },
];

/** De quién son los interruptores de un modelo. */
export const proveedorDe = (modelo: string): ProveedorModo | null => (esClaudeOficial(modelo) ? "claude" : soportaFastCodex(modelo) ? "chatgpt" : null);

/** Los modos prendidos que el modelo permite, en el orden de la tabla. */
export const prendidos = (estado: Partial<Record<ModoLogo["id"], boolean>>, modelo: string): ModoLogo[] => MODOS_LOGO.filter((m) => estado[m.id] && m.permite(modelo));
