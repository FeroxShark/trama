// `npm run build:junto`: lo mismo que `npm run build` con los tres pasos a la vez (los tipos de la interfaz, vite y el compilado de
// electron no se leen entre sí). Lo que deja en dist/ y dist-electron/ es idéntico; cambia sólo qué queda si uno falla: con `build` los de
// después no llegan a correr y acá puede quedar lo de los otros. Por eso lo usa el instalador de Linux, que compila en una carpeta aparte
// y la tira si algo sale mal (motor/scripts/instalar-producto.sh, armar_app), y `build` sigue siendo el de un checkout.
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const bin = (...p) => path.join(APP, "node_modules", ...p);
const PASOS = [
  ["tsc", [bin("typescript", "bin", "tsc")]],
  ["vite build", [bin("vite", "bin", "vite.js"), "build"]],
  ["tsc -p tsconfig.electron.json", [bin("typescript", "bin", "tsc"), "-p", "tsconfig.electron.json"]],
];

const hijos = new Set();
let fallo = false;
/** Un paso: su salida entera, junta, al terminar (los tres a la vez se mezclarían). El primero que falla corta a los otros. */
const correr = ([nombre, args]) =>
  new Promise((listo) => {
    const h = spawn(process.execPath, args, { cwd: APP, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    hijos.add(h);
    let salida = "";
    h.stdout.on("data", (d) => (salida += d));
    h.stderr.on("data", (d) => (salida += d));
    h.on("error", (e) => (salida += `${e.message}\n`));
    h.on("close", (codigo) => {
      hijos.delete(h);
      const cortado = fallo;
      if (codigo !== 0 && !fallo) {
        fallo = true;
        for (const otro of hijos) otro.kill();
      }
      process.stdout.write(`> ${nombre}${cortado ? " (cortado)" : codigo === 0 ? "" : ` (falló: ${codigo})`}\n${salida}`);
      listo();
    });
  });

await Promise.all(PASOS.map(correr));
// La marca de «terminó de verdad», sólo si los tres anduvieron.
if (fallo) process.exitCode = 1;
else await import("./build-listo.mjs");
