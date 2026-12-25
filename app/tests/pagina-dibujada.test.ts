// Actualizar seguro: una versión cuenta como buena recién cuando la página dibujó. `did-finish-load` se dispara aunque la interfaz
// se rompa al pintar; el aviso lo da la propia página, desde adentro del ErrorBoundary (src/avisar-dibujada.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

const leer = (f: string) => readFileSync(path.join(import.meta.dirname, "..", f), "utf8");

test("main marca la ventana lista por el aviso de su página, no porque cargó", () => {
  const main = leer("electron/main.ts");
  assert.equal(main.match(/versionAnterior\.alVentanaLista\(\)/g)?.length, 1);
  assert.match(main, /ipcMain\.on\("pagina:dibujada"[\s\S]{0,200}versionAnterior\.alVentanaLista\(\)/);
  assert.doesNotMatch(main, /did-finish-load[^}]{0,120}alVentanaLista/);
});

test("la página avisa desde adentro del ErrorBoundary: con el cartel de error no avisa", () => {
  const pagina = leer("src/main.tsx");
  assert.match(pagina, /<ErrorBoundary>\s*<App \/>\s*<AvisarDibujada \/>\s*<\/ErrorBoundary>/);
  assert.match(leer("electron/preload.cts"), /ipcRenderer\.send\("pagina:dibujada"\)/);
});
