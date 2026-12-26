// Contextos del chat o hilo que se está mostrando (carpeta de trabajo y máquina remota).
// Viven en un módulo hoja para evitar ciclos entre Texto, Imagenes, TarjetaRuta y VerArchivo.
import { createContext } from "react";

/** La carpeta del chat que se está leyendo (`Lider.cwd`): contra ella se abren las carpetas relativas que nombra (`prompts/x/`). */
export const CarpetaDelChat = createContext<string | null>(null);

/** El id de la máquina remota del chat o hilo abierto (`"pc"`, `"dell"`, …), o `null` si corre en esta máquina. */
export const MaquinaDelChat = createContext<string | null>(null);

/** El sid del líder cuyo chat se está leyendo, o `null`: con él el main decide qué imágenes suyas se ven desde lejos. */
export const SidDelChat = createContext<string | null>(null);

/** ¿El texto que se está pintando todavía llega (el stream de un líder)? */
export const TextoVivo = createContext(false);
