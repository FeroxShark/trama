// Qué equipo es éste, para la pantalla de actualizar desde el celular (src/barra/ActualizarCelu.tsx): con qué se lo dibuja
// (monitor, notebook o servidor), qué versión corre y si el motor puede actualizarse solo. El tipo sale del chasis que declara
// el firmware en Linux; si no se sabe (Windows, una máquina virtual, un firmware que dice «otro»), monitor.
import { readFileSync } from "node:fs";
import { leerCheckout, versionInstalada } from "./actualizacion-trama.js";

export type TipoEquipo = "pc" | "laptop" | "servidor";
/** `puede`: hay un checkout desde donde actualizar y el instalador corre acá (Linux). */
export type Equipo = { so: NodeJS.Platform; tipo: TipoEquipo; version: string | null; puede: boolean };

/** Los códigos de SMBIOS «System Enclosure». Lo que no está en ninguna lista es un monitor. */
const PORTATILES = new Set([8, 9, 10, 14, 30, 31, 32]);
const SERVIDORES = new Set([17, 23, 25, 28, 29]);
export function tipoDeChasis(texto: string | null): TipoEquipo {
  const n = Number(texto?.trim());
  return PORTATILES.has(n) ? "laptop" : SERVIDORES.has(n) ? "servidor" : "pc";
}

const chasis = () => {
  try {
    return readFileSync("/sys/class/dmi/id/chassis_type", "utf8");
  } catch {
    return null;
  }
};

export function equipoDeAqui(so: NodeJS.Platform = process.platform, checkout: () => string | null = () => leerCheckout()): Equipo {
  return { so, tipo: so === "linux" ? tipoDeChasis(chasis()) : "pc", version: versionInstalada(), puede: so === "linux" && checkout() !== null };
}
