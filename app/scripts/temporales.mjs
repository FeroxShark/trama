// Carpetas temporales de las pruebas que se borran solas al salir el proceso, también si la prueba falla (tablero #3190).
// Vale corriendo por scripts/test.mjs o con `node --test <archivo>` a secas, que no tiene quién le limpie /tmp.
// test.mjs además falla el archivo si al terminar le queda una de estas en su temporal (`sobrasEn`).
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

/** Los prefijos que se crean con `carpetaTemporal`: ninguno puede quedar después de un archivo de pruebas. */
export const PREFIJOS = ["cli-pa-", "trama-memoria-", "trama-medir-cel-", "pa-puestos-", "pa-meminfo-", "pa-tope-", "pa-juego-", "pa-grok-"];

const creadas = [];
function borrarCreadas() {
  for (const d of creadas.splice(0)) {
    try {
      rmSync(d, { recursive: true, force: true, maxRetries: 3 });
    } catch {
      /* si queda, la ve `sobrasEn` */
    }
  }
}

/** `mkdtemp` en el temporal del sistema, con uno de PREFIJOS; se borra al salir (también por SIGTERM o Ctrl-C). */
export function carpetaTemporal(prefijo) {
  if (!PREFIJOS.some((p) => prefijo.startsWith(p))) throw new Error(`carpetaTemporal: sumá «${prefijo}» a PREFIJOS (scripts/temporales.mjs)`);
  if (!process.listeners("exit").includes(borrarCreadas)) {
    process.on("exit", borrarCreadas);
    for (const señal of ["SIGINT", "SIGTERM"]) {
      process.once(señal, () => {
        borrarCreadas();
        process.kill(process.pid, señal); // ya sin este oyente: termina como sin él
      });
    }
  }
  const d = mkdtempSync(path.join(os.tmpdir(), prefijo));
  creadas.push(d);
  return d;
}

/** Las carpetas nuestras que quedaron en `dir`. */
export const sobrasEn = (dir) => readdirSync(dir).filter((n) => PREFIJOS.some((p) => n.startsWith(p)));
