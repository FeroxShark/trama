// La llave del socket local del motor (electron/local.ts). La carpeta del socket es 0700, pero adentro de la cuenta cualquier proceso
// podía llamar a cualquier canal (guardar ajustes, instalar plugins, quitar cuentas). Ahora todo pedido trae una llave en `x-trama-llave`,
// y la llave dice quién es:
//   ventana.llave   la ventana de Trama (ventana-cliente.ts): todos los canales y los eventos.
//   pa.llave        `pa` y el MCP de Trama (cli/mcp-trama.ts `motorReal`): sólo `CANALES_PA`. Nunca puede pasar por ventana.
// Son dos archivos 0600 en la carpeta del socket, nuevos en cada arranque del motor (y se borran al salir): lo que quedó de otro no sirve.
// Límite conocido: un proceso del mismo usuario puede leer los archivos, igual que puede leer cualquier otra cosa suya. Lo delicado (sudo,
// actualizar desde el celular) pide además la contraseña. Node puro y sin `.js`: lo usan el motor, la ventana y `pa`.
// Lo prueban tests/llave.test.ts y tests/local.test.ts.
import { randomBytes, timingSafeEqual } from "node:crypto";
import { chmodSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

/** Quién habla por el socket local, según su llave. */
export type RolLocal = "ventana" | "pa";
export const CABECERA_LLAVE = "x-trama-llave";

/**
 * Lo único que puede pedir `pa` (y el MCP de Trama): lo que usan sus herramientas. Un canal nuevo de `cli/` va acá; si falta,
 * tests/llave.test.ts lo dice. Nada que cambie ajustes, cuentas o plugins, ni que apruebe por la persona.
 */
export const CANALES_PA: ReadonlySet<string> = new Set([
  "lider:abrirAgente",
  "lider:contestarAgente",
  "lider:encolarAgente",
  "lider:leerAgente",
  "lider:listarAgente",
  "memoria:buscar",
  "orquestador:encargar",
  "sudo:pedir",
  "workers:entreMaquinas",
]);

export const rutaLlave = (rol: RolLocal, carpeta: string) => path.join(carpeta, `${rol}.llave`);

/** La llave de ahora, o "" si no hay (motor apagado, o uno de antes de las llaves: ése no la mira). Se lee en cada uso: cambia con cada motor. */
export function leerLlave(rol: RolLocal, carpeta: string): string {
  try {
    const t = readFileSync(rutaLlave(rol, carpeta), "utf8").trim();
    return /^[0-9a-f]{64}$/.test(t) ? t : "";
  } catch {
    return "";
  }
}

/** Lo que lleva `remoto:conexion` (que si no es `true` o `false`) cuando reintentar no alcanza: hay que cerrar y abrir Trama. */
export const VENTANA_VIEJA = "vieja";

/**
 * Lo que se le contesta a quien no trae una llave buena. En palabras y no como clave de i18n: lo lee un `pa` o una ventana de antes,
 * que no tienen la traducción (por eso `falta`, que es la que les llega, va en los dos idiomas).
 */
export const SIN_LLAVE = {
  falta: "Trama se actualizó: cerrá y abrí Trama. Si esto es un chat o un worker, abrí uno nuevo. / Trama was updated: close and reopen Trama. If this is a chat or a worker, start a new one.",
  otra: "la llave no es la de este motor de Trama: se reinició hace un momento. Probá de nuevo",
} as const;

const igual = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

/** Las llaves de este arranque. Se guardan recién cuando el socket ya es nuestro: un segundo motor que no arranca no pisa las del que anda. */
export function crearLlaves(carpeta: string) {
  const llaves: Record<RolLocal, string> = { ventana: randomBytes(32).toString("hex"), pa: randomBytes(32).toString("hex") };
  const roles = Object.keys(llaves) as RolLocal[];
  return {
    guardar() {
      for (const rol of roles) {
        const destino = rutaLlave(rol, carpeta);
        const tmp = `${destino}.${process.pid}`;
        rmSync(tmp, { force: true });
        writeFileSync(tmp, `${llaves[rol]}\n`, { mode: 0o600, flag: "wx" });
        chmodSync(tmp, 0o600);
        renameSync(tmp, destino);
      }
    },
    /** De quién es esa cabecera; `null` si no es ninguna de las dos. */
    rolDe(cabecera: string | string[] | undefined): RolLocal | null {
      if (typeof cabecera !== "string" || !cabecera) return null;
      return roles.find((rol) => igual(cabecera, llaves[rol])) ?? null;
    },
    /** Al cerrar: sólo si siguen siendo las nuestras. */
    borrar() {
      for (const rol of roles) if (leerLlave(rol, carpeta) === llaves[rol]) rmSync(rutaLlave(rol, carpeta), { force: true });
    },
  };
}
