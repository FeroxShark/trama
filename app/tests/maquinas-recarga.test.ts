// electron/nucleo.ts: lo que se guarda en maquinas.json se aplica ya, sin reiniciar Trama. `maquinas:guardar` escribe el archivo y
// `recargarMaquinas()` cierra lo armado y lo arma de nuevo; `estadoMaquinas()` muestra las otras máquinas tal como quedaron.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { carpetaTemporal } from "../scripts/temporales.mjs";

registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith(".") && spec.endsWith(".js") && ctx.parentURL?.includes("/electron/")) {
      const ts = path.join(path.dirname(fileURLToPath(ctx.parentURL)), spec.slice(0, -3) + ".ts");
      if (existsSync(ts)) return next(spec.slice(0, -3) + ".ts", ctx);
    }
    return next(spec, ctx);
  },
});

const tmp = carpetaTemporal("hilos-maquinas-recarga-");
const casa = path.join(tmp, "casa");
mkdirSync(casa);
process.env.HOME = casa;
for (const k of ["XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_CACHE_HOME", "XDG_STATE_HOME"]) delete process.env[k];
process.env.HILOS_STATE = path.join(tmp, "estado");
process.env.HILOS_SESIONES = path.join(tmp, "sesiones");
process.env.CLAUDE_CONFIG_DIR = path.join(tmp, "claude");
process.env.PA_STATE = path.join(tmp, "pa");
process.env.HILOS_PA = path.join(import.meta.dirname, "..", "scripts", "pa-falso.sh");
process.env.HILOS_CLAUDE = path.join(import.meta.dirname, "..", "scripts", "claude-falso.mjs");
process.env.HILOS_HISTORIAL = "0";
process.env.HILOS_CLAUDE_SETTINGS = path.join(tmp, "claude-settings.json");

const nucleo = await import("../electron/nucleo.ts");
const manejador = (canal: string) => new Map(nucleo.manejadoresAnotados()).get(canal)!;
/** Un origen de la ventana de la PC (lo que puede editar Ajustes). */
const ventana = { sender: {} };

after(() => {
  nucleo.correrSalida();
  rmSync(tmp, { recursive: true, force: true });
});

test("guardar en Ajustes aplica las otras máquinas al instante, sin reiniciar", async () => {
  nucleo.armarNucleo();
  assert.deepEqual(nucleo.estadoMaquinas().otras, []);
  const vista = (await manejador("maquinas:guardar")(ventana, {
    esta: "laptop",
    nombre: "Laptop",
    color: "#d9a441",
    maquinas: [{ id: "lejana", nombre: "Lejana", url: "http://127.0.0.1:9" }],
  })) as { esta: string; maquinas: { id: string }[] };
  assert.equal(vista.esta, "laptop");
  assert.equal(nucleo.estadoMaquinas().esta.id, "laptop");
  assert.deepEqual(nucleo.estadoMaquinas().otras.map((o) => o.id), ["lejana"]);
  assert.match(readFileSync(nucleo.ARCHIVO_MAQUINAS, "utf8"), /"lejana"/);
});

test("quitar todas las otras lo desarma; cambiar el nombre de esta se ve", async () => {
  await manejador("maquinas:guardar")(ventana, { esta: "notebook", nombre: "Notebook", maquinas: [] });
  assert.deepEqual(nucleo.estadoMaquinas().otras, []);
  assert.equal(nucleo.estadoMaquinas().esta.id, "notebook");
});

test("un guardado que no vale no toca lo armado ni el archivo", async () => {
  await manejador("maquinas:guardar")(ventana, { esta: "notebook", maquinas: [{ id: "dos", url: "http://127.0.0.1:9" }] });
  const antes = readFileSync(nucleo.ARCHIVO_MAQUINAS, "utf8");
  // El manejador es síncrono: lo que no vale se lanza al llamarlo.
  assert.throws(() => manejador("maquinas:guardar")(ventana, { esta: "Mi PC", maquinas: [] }), /maquinas\.json/);
  assert.equal(readFileSync(nucleo.ARCHIVO_MAQUINAS, "utf8"), antes);
  assert.deepEqual(nucleo.estadoMaquinas().otras.map((o) => o.id), ["dos"]);
});
