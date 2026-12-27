// La unión de las piezas: `imagen:leer` desde el celular con el `sid`, de quién se aceptan imágenes (`imagenDelLider`) y las
// carpetas de los chats abiertos (`carpetasDeChats`). Con el núcleo de verdad, sobre una casa y unos chats inventados.
import { after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { testPosix as test } from "./plataforma.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

// El núcleo importa a sus vecinos con `.js` (lo compila tsc): acá van al `.ts`, como en nucleo.test.ts.
registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith(".") && spec.endsWith(".js") && ctx.parentURL?.includes("/electron/")) {
      const ts = path.join(path.dirname(fileURLToPath(ctx.parentURL)), spec.slice(0, -3) + ".ts");
      if (existsSync(ts)) return next(spec.slice(0, -3) + ".ts", ctx);
    }
    return next(spec, ctx);
  },
});

const tmp = realpathSync(carpetaTemporal("trama-imagen-nucleo-"));
after(() => rmSync(tmp, { recursive: true, force: true }));
// La casa queda adentro de lo temporal: así lo temporal no cuenta como zona y lo de afuera de la casa está negado.
const casaReal = os.homedir();
process.env.PATH = (process.env.PATH ?? "").split(":").filter((d) => d && d !== casaReal && !d.startsWith(`${casaReal}/`)).join(":");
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

const poner = (ruta: string, contenido: string | Buffer) => {
  mkdirSync(path.dirname(ruta), { recursive: true });
  writeFileSync(ruta, contenido);
  return ruta;
};
const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex");
/** Una imagen en una carpeta oculta: fuera de la zona. */
const foto = (nombre: string) => poner(path.join(casa, ".oculto", `${nombre}.png`), PNG);
const sid = (n: number) => `${n}`.repeat(8) + "-1111-4111-8111-111111111111";
const [APP, OTRO, TERMINAL, WORKER, HISTORIAL, DORMIDO] = [1, 2, 3, 4, 5, 6].map(sid) as [string, string, string, string, string, string];
const cwdDe = (nombre: string) => path.join(tmp, "proyectos", nombre);
const transcript = (id: string, cwd: string, imagen: string, nombre?: string) => {
  mkdirSync(cwd, { recursive: true });
  const lineas = [
    ...(nombre ? [{ type: "custom-title", customTitle: nombre, sessionId: id }] : []),
    { type: "user", uuid: "u1", sessionId: id, cwd, message: { role: "user", content: "mostrame la captura" } },
    { type: "assistant", uuid: "a1", parentUuid: "u1", sessionId: id, cwd, message: { id: "m1", role: "assistant", model: "claude-sonnet-5-6", content: [{ type: "text", text: `![captura](${imagen})` }] } },
  ];
  poner(path.join(process.env.CLAUDE_CONFIG_DIR!, "projects", cwd.replace(/[^A-Za-z0-9]/g, "-"), `${id}.jsonl`), lineas.map((l) => JSON.stringify(l)).join("\n") + "\n");
};

const imagenes = { app: foto("app"), otro: foto("otro"), terminal: foto("terminal"), worker: foto("worker"), historial: foto("historial"), dormido: foto("dormido") };
transcript(APP, cwdDe("app"), imagenes.app);
transcript(OTRO, cwdDe("otro"), imagenes.otro);
transcript(TERMINAL, cwdDe("terminal"), imagenes.terminal);
transcript(WORKER, cwdDe("worker"), imagenes.worker);
transcript(HISTORIAL, cwdDe("historial"), imagenes.historial, "trama-ab12");
transcript(DORMIDO, cwdDe("dormido"), imagenes.dormido);

const ahora = Math.floor(Date.now() / 1000);
const guardado = (id: string, cwd: string, ultimo: number) => ({ sid: id, nombre: "chat", modelo: "claude-sonnet-5-6", effort: "medium", creado: ultimo, ultimo, cache_ttl_s: null, modo: "default", cwd });
poner(
  path.join(process.env.HILOS_STATE, "lideres.json"),
  JSON.stringify({ version: 1, lideres: [guardado(APP, cwdDe("app"), ahora), guardado(OTRO, cwdDe("otro"), ahora), guardado(DORMIDO, cwdDe("dormido"), ahora - 30 * 86400)] }),
);
// Dos procesos vivos (el de la prueba): una terminal y un worker (`claude -p`).
const sesion = (id: string, pid: number, cwd: string, entrypoint: string) =>
  poner(path.join(process.env.HILOS_SESIONES!, `${pid}-${entrypoint}.json`), JSON.stringify({ sessionId: id, pid, cwd, kind: "interactive", entrypoint }));
sesion(TERMINAL, process.pid, cwdDe("terminal"), "cli");
sesion(WORKER, process.ppid, cwdDe("worker"), "sdk-cli");

const nucleo = await import("../electron/nucleo.ts");
const lider = await import("../electron/lider.ts");
nucleo.armarNucleo();

const celu = (...args: unknown[]) => nucleo.llamarRemoto("imagen:leer", args, "cel", "100.64.0.9", { tailnet: true });
const seVe = (r: unknown) => !!r && typeof r === "object" && "datos" in r;

test("imagen:leer desde el celular: la del líder de la app, la de una terminal y la de un chat del historial", async () => {
  assert.deepEqual(await celu(imagenes.app), { enPc: true }, "sin sid, como siempre");
  assert.ok(seVe(await celu(imagenes.app, "", APP)));
  assert.ok(seVe(await celu(imagenes.terminal, "", TERMINAL)));
  assert.ok(seVe(await celu(imagenes.historial, "", HISTORIAL)));
});

test("imagen:leer desde el celular: con el sid de otro chat no, ni con el de un worker o uno inventado", async () => {
  assert.ok(seVe(await celu(imagenes.otro, "", OTRO)));
  assert.deepEqual(await celu(imagenes.otro, "", APP), { enPc: true });
  assert.deepEqual(await celu(imagenes.app, "", OTRO), { enPc: true });
  assert.deepEqual(await celu(imagenes.worker, "", WORKER), { enPc: true });
  assert.deepEqual(await celu(imagenes.app, "", sid(9)), { enPc: true });
  assert.deepEqual(await celu(imagenes.app, "", "../../x"), { enPc: true });
});

test("carpetasDeChats: los de la app que no duermen y las terminales, sin repetir", async () => {
  assert.deepEqual((await lider.carpetasDeChats()).sort(), ["app", "otro", "terminal"].map(cwdDe));
});

test("imagen:leer desde el celular: la carpeta de un chat abierto se ve; la de un worker o un chat dormido, no", async () => {
  const en = (nombre: string) => poner(path.join(cwdDe(nombre), "salida", "x.png"), PNG);
  for (const nombre of ["app", "terminal"]) assert.ok(seVe(await celu(en(nombre))), nombre);
  for (const nombre of ["worker", "dormido", "historial"]) assert.deepEqual(await celu(en(nombre)), { enPc: true }, nombre);
});
