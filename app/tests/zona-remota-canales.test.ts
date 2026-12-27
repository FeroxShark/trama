// Lo que además pasa por la zona remota: sudo, la salida de tareas, los íconos, las instrucciones y el aviso de lo que no se manda.
import { after } from "node:test";
import { testPosix as test } from "./plataforma.ts";
import assert from "node:assert/strict";
import { mkdirSync, realpathSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { realpath } from "node:fs/promises";
import path from "node:path";
import { armarContexto } from "../electron/contexto-local.ts";
import { iconosDe } from "../electron/iconos.ts";
import { crearSudoPedidos } from "../electron/sudo-pedidos.ts";
import { leerSalidaTarea } from "../electron/tarea-salida.ts";
import { seVeDeLejos, zonaRemota } from "../electron/zona-remota.ts";
import { avisoEnPc } from "../src/hilo/punto-logica.ts";
import { es } from "../src/i18n/es.ts";
import { en } from "../src/i18n/en.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const tmp = realpathSync(carpetaTemporal("trama-zona-canales-"));
after(() => rmSync(tmp, { recursive: true, force: true }));
const poner = (rel: string, contenido = "hola\n") => {
  const r = path.join(tmp, rel);
  mkdirSync(path.dirname(r), { recursive: true });
  writeFileSync(r, contenido);
  return r;
};

test("sudo desde lejos: un archivo que el pedido no nombraba, sólo si se puede leer", async () => {
  const mirados: string[] = [];
  const d = crearSudoPedidos({ ahora: Date.now, correr: async () => ({ codigo: 0, salida: "" }), auditar: () => {}, guardia: () => null, archivos: async (_m, c) => (mirados.push(c), { archivos: [] }), trabar: async () => {}, comprobar: async () => ({ ok: true }), maquinas: { local: {} } });
  const fin = d.pedir({ lider: "l", comando: "sudo true", motivo: "m", maquina: "local" });
  while (!d.pendientes().length) await new Promise((r) => setImmediate(r));
  const id = d.pendientes()[0]!.id;
  const no = async () => false;
  assert.deepEqual(await d.archivos(id, "sh /etc/otro.sh", no), { error: "en pc" });
  assert.deepEqual(mirados, []);
  assert.deepEqual(await d.archivos(id, "sudo true", no), { archivos: [] });
  // La ventana de la PC sigue mirando lo que edita.
  await d.archivos(id, "sudo false");
  assert.deepEqual(mirados, ["sudo true", "sudo false"]);
  d.rechazar(id);
  await fin;
});

test("tarea:salida: sin secretos, sin cambiazo y sin tocar una ruta de red", async () => {
  const leer = (r: string, resolver?: (r: string) => Promise<string>) => leerSalidaTarea(r, "linux", tmp, resolver);
  assert.equal(await leer(poner("claude-1/.secretos/tasks/x.output")), null);
  const salida = poner("claude-1/p/tasks/a.output");
  const otra = poner("otra.txt", "OTRA\n");
  if (process.platform === "linux") assert.equal(await leer(salida, async (r) => { const v = await realpath(r); if (r === salida) (unlinkSync(salida), symlinkSync(otra, salida)); return v; }), null);
  const tocadas: string[] = [];
  assert.equal(await leerSalidaTarea("\\\\malo\\x\\claude\\p\\tasks\\a.output", "win32", "C:\\Temp", async (r) => (tocadas.push(r), r)), null);
  assert.deepEqual(tocadas, []);
});

test("iconos y @archivo del prefacio: desde lejos no se sigue un enlace que sale de la zona", async () => {
  const casa = path.join(tmp, "casa");
  const svg = poner("casa/.oculto/i.svg", '<svg xmlns="http://www.w3.org/2000/svg"/>');
  mkdirSync(path.join(casa, "p"), { recursive: true });
  symlinkSync(svg, path.join(casa, "p", "icon.svg"));
  const z = await zonaRemota({ env: {}, home: casa, registry: path.join(tmp, "no.json"), tmps: [] });
  const proyectos = [{ slug: "p", ruta: path.join(casa, "p") }];
  assert.ok((await iconosDe(proyectos)).p);
  assert.deepEqual(await iconosDe(proyectos, null, (a) => seVeDeLejos(a, z)), {});
  poner("casa/p/CLAUDE.md", "@reglas.md\n");
  poner("casa/p/reglas.md", "MARCA-IMPORTADA\n");
  const leer = async (r: string) => (await import("node:fs/promises")).readFile(r, "utf8").catch(() => null);
  const armar = async (puede?: (r: string) => boolean) => JSON.stringify(await armarContexto({ home: casa, cwd: path.join(casa, "p"), ctx: 80000, deps: { leer, hook: async () => "" }, env: {}, puede } as never));
  assert.match(await armar(), /MARCA-IMPORTADA/);
  assert.doesNotMatch(await armar(() => false), /MARCA-IMPORTADA/);
});

test("el aviso se entiende con y sin algo mostrado, en los dos idiomas", () => {
  assert.equal(es[avisoEnPc(0)], "Esto se ve en la PC");
  assert.equal(es[avisoEnPc(3)], "Lo que falta se ve en la PC");
  assert.equal(en[avisoEnPc(0)], "See this on the computer");
});
