// Un logo anotado que no se puede leer (ruta `icono` a un archivo que ya no existe, o un `logo` que no vale) no tapa el ícono
// que el buscador encuentra en la carpeta del proyecto: cae a ese ícono, y el logo bueno sigue ganando. Todo en un tmp.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { iconoDe, iconosDe } from "../electron/iconos.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const tmp = carpetaTemporal("iconos-roto-");
after(() => rmSync(tmp, { recursive: true, force: true }));
let n = 0;
function proyecto(archivos: Record<string, string>): string {
  const dir = path.join(tmp, `r${n++}`);
  mkdirSync(dir, { recursive: true });
  for (const [rel, datos] of Object.entries(archivos)) {
    mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    writeFileSync(path.join(dir, rel), datos);
  }
  return dir;
}
const svg = (marca: string) => `<svg xmlns="http://www.w3.org/2000/svg"><title>${marca}</title></svg>`;
const url = (tipo: string, b: string) => `data:${tipo};base64,${Buffer.from(b).toString("base64")}`;

test("el icono anotado apunta a un archivo que no existe: cae al ícono que hay en la carpeta", async () => {
  const dir = proyecto({ "favicon.svg": svg("propio") });
  assert.equal(await iconoDe({ ruta: dir, icono: "logo-borrado.png" }), url("image/svg+xml", svg("propio")));
  const mapa = await iconosDe([{ ruta: dir, icono: "logo-borrado.png", slug: "roto" }]);
  assert.equal(mapa.roto, url("image/svg+xml", svg("propio")));
});

test("el logo guardado que no vale y el icono anotado roto: cae al ícono de la carpeta", async () => {
  const dir = proyecto({ "icon.svg": svg("hallado") });
  assert.equal(await iconoDe({ ruta: dir, icono: "no-esta.svg", logo: "data:image/png;base64,AAAA" }), url("image/svg+xml", svg("hallado")));
});

test("el logo anotado válido sigue ganando sobre el ícono hallado en la carpeta", async () => {
  const dir = proyecto({ "favicon.svg": svg("hallado") });
  const elegido = url("image/svg+xml", svg("elegido"));
  assert.equal(await iconoDe({ ruta: dir, icono: null, logo: elegido }), elegido);
  assert.equal((await iconosDe([{ ruta: dir, icono: null, logo: elegido, slug: "ok" }])).ok, elegido);
});

test("sin logo válido y sin ícono en la carpeta: null (va la inicial)", async () => {
  const dir = proyecto({ "README.md": "nada" });
  assert.equal(await iconoDe({ ruta: dir, icono: "no-esta.png", logo: "/ruta/que/no/existe.png" }), null);
});
