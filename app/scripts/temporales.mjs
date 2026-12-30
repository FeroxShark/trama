// Carpetas temporales de las pruebas que se borran solas al salir el proceso, también si la prueba falla (tablero #3190).
// Vale corriendo por scripts/test.mjs o con `node --test <archivo>` a secas, que no tiene quién le limpie /tmp.
// test.mjs además falla el archivo si al terminar le queda una de estas en su temporal (`sobrasEn`).
import { chmodSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

/** Ninguna carpeta con estos prefijos puede quedar después de un archivo de pruebas, la cree la prueba o el código que prueba. */
export const PREFIJOS = ["cli-pa-", "trama-memoria-", "trama-medir-cel-", "pa-puestos-", "pa-meminfo-", "pa-tope-", "pa-juego-", "pa-grok-"];

/** Deja entrar en todas las carpetas de `d` (sin seguir enlaces): podman, cortado a la mitad, deja un `work/work` sin ningún permiso. */
function abrirCarpetas(d) {
  chmodSync(d, 0o700);
  for (const e of readdirSync(d, { withFileTypes: true })) if (e.isDirectory()) abrirCarpetas(path.join(d, e.name));
}

const creadas = [];
function borrarCreadas() {
  for (const d of creadas.splice(0)) {
    try {
      // Un hijo que está terminando puede escribir mientras se borra (ENOTEMPTY): hasta unos 5 s.
      try {
        rmSync(d, { recursive: true, force: true, maxRetries: 10 });
      } catch (e) {
        if (e.code !== "EACCES" || process.platform === "win32") throw e;
        abrirCarpetas(d);
        rmSync(d, { recursive: true, force: true, maxRetries: 10 });
      }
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

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
function sigueVivo(p) {
  if (typeof p !== "number") return p.pid !== undefined && p.exitCode === null && p.signalCode === null;
  try {
    process.kill(p, 0);
    return true;
  } catch (e) {
    return e.code === "EPERM";
  }
}

/**
 * El cierre de una prueba de ventana: espera a que terminen los `procesos` que escriben en `dir` (hijos de `spawn` o pids, ya
 * avisados por quien llama) y recién ahí la borra. Al hijo que pasado `tope` sigue vivo lo corta; a un pid suelto no, que puede ser
 * ya de otro. `rmSync` no espera a nadie: con un proceso todavía escribiendo ahí gasta todos sus `maxRetries` (ENOTEMPTY).
 * Si igual no se puede, avisa y devuelve `false`: un resto en /tmp no es una falla de lo que se prueba.
 */
export async function esperarYBorrar(dir, procesos = [], { tope = 8000, topeBorrar = 5000, borrar = (d) => rm(d, { recursive: true, force: true }) } = {}) {
  const lista = [procesos].flat().filter(Boolean);
  const esperar = async (ms) => {
    for (const fin = Date.now() + ms; lista.some(sigueVivo) && Date.now() < fin; ) await dormir(50);
  };
  await esperar(tope);
  const colgados = lista.filter((p) => typeof p !== "number" && sigueVivo(p));
  if (colgados.length) {
    for (const p of colgados) p.kill("SIGKILL");
    await esperar(2000);
  }
  // Los ayudantes del navegador salen un instante después que él: se vuelve a vaciar entera cada vez.
  for (const fin = Date.now() + topeBorrar; ; ) {
    try {
      await borrar(dir);
      return true;
    } catch (e) {
      if (Date.now() >= fin) {
        process.stderr.write(`aviso: no se pudo borrar ${dir}: ${e.message}\n`);
        // Si salió de `carpetaTemporal`, que al salir no lo cuente como falla.
        const i = creadas.indexOf(path.resolve(dir));
        if (i >= 0) creadas.splice(i, 1);
        return false;
      }
      await dormir(200);
    }
  }
}

/** Las carpetas nuestras que quedaron en `dir`. */
export const sobrasEn = (dir) => readdirSync(dir).filter((n) => PREFIJOS.some((p) => n.startsWith(p)));
