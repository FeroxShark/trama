// Contextos del chat o hilo que se está mostrando (carpeta de trabajo y máquina remota).
// Viven en un módulo hoja para evitar ciclos entre Texto, Imagenes, TarjetaRuta y VerArchivo.
import { createContext } from "react";

/** La carpeta del chat que se está leyendo (`Lider.cwd`): contra ella se abren las carpetas relativas que nombra (`prompts/x/`). */
export const CarpetaDelChat = createContext<string | null>(null);

/** El id de la máquina remota del chat o hilo abierto (`"pc"`, `"dell"`, …), o `null` si corre en esta máquina. */
export const MaquinaDelChat = createContext<string | null>(null);
