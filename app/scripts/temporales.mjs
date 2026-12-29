// Carpetas temporales de las pruebas que se borran solas al salir el proceso, también si la prueba falla (tablero #3190).
// Vale corriendo por scripts/test.mjs o con `node --test <archivo>` a secas, que no tiene quién le limpie /tmp.
// test.mjs además falla el archivo si al terminar le queda una de estas en su temporal (`sobrasEn`).
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

/** Ninguna carpeta con estos prefijos puede quedar después de un archivo de pruebas, la cree la prueba o el código que prueba. */
export const PREFIJOS = ["cli-pa-", "trama-memoria-", "trama-medir-cel-", "pa-puestos-", "pa-meminfo-", "pa-tope-", "pa-juego-", "pa-grok-"];

const creadas = [];
function borrarCreadas() {
  for (const d of creadas.splice(0)) {
    try {
      // Un hijo que está terminando puede escribir mientras se borra (ENOTEMPTY): hasta unos 5 s.
      rmSync(d, { recursive: true, force: true, maxRetries: 10 });
    } catch (e) {
      // Que no quede callado, tampoco con un prefijo que `sobrasEn` no mira: el archivo falla. En Windows sólo avisa: ahí un archivo
      // que otro programa todavía tiene abierto (un hijo que termina, el antivirus) no se puede borrar, y daría rojos al azar.
      process.stderr.write(`carpetaTemporal: no se pudo borrar ${d}: ${e.message}\n`);
      if (process.platform !== "win32") process.exitCode = 1;
    }
  }
}

const SEÑALES = ["SIGINT", "SIGTERM"];
let armado = false;
function armar() {
  armado = true;
  process.on("exit", borrarCreadas);
  for (const señal of SEÑALES) {
    const alCortar = () => {
      // Con otro oyente decide él (una prueba puede emitir la señal a mano): si el proceso sale, borra «exit».
      if (process.listenerCount(señal) > 1) return;
      process.removeListener(señal, alCortar);
      borrarCreadas();
      process.kill(process.pid, señal); // ya sin este oyente: termina como sin él
    };
    process.on(señal, alCortar);
  }
}

/**
 * `mkdtemp` para las pruebas: la carpeta se borra al salir el proceso (también por SIGTERM o Ctrl-C).
 * `base`: dónde crearla, si no es el temporal del sistema. Ninguna prueba usa `mkdtemp` directo (tests/temporales.test.ts).
 */
export function carpetaTemporal(prefijo, base = os.tmpdir()) {
  if (!armado) armar();
  const d = mkdtempSync(path.join(base, prefijo));
  // Absoluta: una prueba puede cambiar de carpeta antes de salir.
  creadas.push(path.resolve(d));
  return d;
}

/** Las carpetas nuestras que quedaron en `dir`. */
export const sobrasEn = (dir) => readdirSync(dir).filter((n) => PREFIJOS.some((p) => n.startsWith(p)));
