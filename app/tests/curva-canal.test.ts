// El canal `curva:leer` (electron/curva-datos.ts): la caché de Artificial Analysis o la foto que viaja con Trama, sin salir a la red,
// las rutas de la foto en Linux y en el paquete de Windows, y que el canal esté registrado en las dos carcasas.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { rutasFotoAA, vistaCurva } from "../electron/curva-datos.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const tmp = carpetaTemporal("curva-canal-");
after(() => rmSync(tmp, { recursive: true, force: true }));
const planes = async () => ({ datos: null, claude: null, agy: false });
const modelo = { slug: "a", name: "A", creator: "X", intelligence: 1, cost: 1 };

test("con caché sale la caché; sin ella, la foto; sin nada, null", async () => {
  const cache = path.join(tmp, "aa-modelos.json");
  const foto = path.join(tmp, "aa-foto.json");
  writeFileSync(foto, JSON.stringify({ fecha: "2026-12-18", modelos: [{ ...modelo, slug: "de-foto" }] }));
  const sin = await vistaCurva({ rutaCache: cache, rutasFoto: [path.join(tmp, "no-esta.json"), foto], planes });
  assert.deepEqual([sin.aa?.foto, sin.aa?.fecha, sin.aa?.modelos[0]?.slug], [true, "2026-12-18", "de-foto"]);
  writeFileSync(cache, JSON.stringify({ version: 2, fetched: "2026-12-21T10:00:00.000Z", modelos: [modelo] }));
  const con = await vistaCurva({ rutaCache: cache, rutasFoto: [foto], planes });
  assert.deepEqual([con.aa?.foto, con.aa?.modelos[0]?.slug], [false, "a"]);
  assert.equal((await vistaCurva({ rutaCache: null, rutasFoto: [], planes })).aa, null);
});

test("la foto del repo se lee", async () => {
  const repo = path.join(import.meta.dirname, "..", "..", "motor", "datos", "aa-foto.json");
  const v = await vistaCurva({ rutaCache: null, rutasFoto: [repo], planes });
  assert.ok(v.aa!.modelos.length > 20);
});

test("rutas de la foto: en Windows las del paquete (app\\datos), en Linux las del repo; la variable la cambia o la apaga", () => {
  assert.deepEqual(rutasFotoAA("C:\\Trama\\app\\dist-electron", {}, "win32")[0], "C:\\Trama\\app\\datos\\aa-foto.json");
  assert.deepEqual(rutasFotoAA("/r/app/dist-electron", {}, "linux")[1], "/r/motor/datos/aa-foto.json");
  assert.deepEqual(rutasFotoAA("x", { REPARTO_AA_FOTO: "0" }, "linux"), []);
  assert.deepEqual(rutasFotoAA("x", { REPARTO_AA_FOTO: "D:\\f.json" }, "win32"), ["D:\\f.json"]);
  // El paquete de Windows lleva motor/datos como app/datos, junto a app/dist-electron.
  const payload = readFileSync(path.join(import.meta.dirname, "..", "..", "windows", "src", "payload-nativo.js"), "utf8");
  assert.match(payload, /\["motor\/datos", "app\/datos"/);
  assert.match(payload, /\["app\/dist-electron", "app\/dist-electron"/);
});

test("el canal está en el núcleo, el preload, los contratos y la carcasa de Windows", () => {
  const app = path.join(import.meta.dirname, "..");
  const leer = (r: string) => readFileSync(path.join(app, r), "utf8");
  assert.match(leer("electron/nucleo.ts"), /manejar\("curva:leer", \(\) => vistaCurva\(\)\)/);
  assert.match(leer("electron/preload.cts"), /invocar\("curva:leer"\)/);
  assert.match(leer("electron/canales/contrato.ts"), /\["curva:leer", "invoke"\]/);
  assert.match(leer("electron/maquinas-contrato.ts"), /"curva:leer": "local"/);
  assert.match(leer("../windows/src/canales.json"), /\["curva:leer","invoke"\]/);
  assert.ok(existsSync(path.join(app, "electron", "curva-datos.ts")));
});
