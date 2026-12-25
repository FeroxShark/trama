// Un `spawn` que falla con ENOENT quiere decir dos cosas distintas: el programa no está instalado, o la carpeta donde había que
// correrlo ya no existe. Acá se distinguen y se dicen en palabras simples (clave de i18n: la ventana la traduce con `textoMain`).
// Lo usan el líder de Claude (lider.ts) y los puentes. Sin `electron`: lo prueba tests/falta-programa.test.ts.
import { existsSync } from "node:fs";
import { textoT } from "./errores.ts";

/** `null` si el fallo no es un ENOENT. `conectable`: el programa tiene su lugar en Ajustes > Plan y cupos. */
export function textoSinArranque(e: unknown, programa: string, cwd: string | undefined, conectable = true): string | null {
  if ((e as NodeJS.ErrnoException | undefined)?.code !== "ENOENT") return null;
  if (cwd && !existsSync(cwd)) return textoT("main.chatSinCarpeta", { carpeta: cwd });
  return textoT(conectable ? "main.chatSinPrograma" : "main.chatSinProgramaSuelto", { programa });
}
