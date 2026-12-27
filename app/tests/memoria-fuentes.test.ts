// electron/memoria-config.ts y electron/memoria-fuentes.ts (pedazo 3 de docs/diseno/memoria-buscable.md): la config apagada por
// defecto y el recolector incremental. Temporales reales en os.tmpdir(); la ruta de Windows sólo se mira como texto (plat win32).
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { leerConfigMemoria } from "../electron/memoria-config.ts";
import { aPrevio, recolectar, type Plan, type Previo } from "../electron/memoria-fuentes.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const reales: string[] = [];
function temp(): string {
  const d = carpetaTemporal("memfuentes-");
  reales.push(d);
  return d;
}

test("config: apagada por defecto y rutas de Linux", () => {
  const cfg = leerConfigMemoria({ env: {}, home: "/home/ana", plat: "linux", leer: () => null });
  assert.equal(cfg.activada, false);
  assert.equal(cfg.hilosDir, "/home/ana/.local/state/pa/hilos");
  assert.equal(cfg.memoriaDir, "/home/ana/.claude/projects/-home-ana/memory");
  assert.equal(cfg.tableroDir, "/home/ana/tablero");
  assert.deepEqual(cfg.raices, ["/home/ana/Proyectos", "/home/ana/servicios"]);
});

test("config: sólo activa con true; JSON roto o modelo raro caen al defecto", () => {
  const ok = leerConfigMemoria({ env: {}, home: "/home/ana", plat: "linux", leer: () => '{"activada": true, "modelo": "raro", "carpetasExtra": ["/x"], "raices": ["~/Docs"]}' });
  assert.equal(ok.activada, true);
  assert.equal(ok.modelo, "embeddinggemma-300m");
  assert.deepEqual(ok.carpetasExtra, ["/x"]);
  assert.deepEqual(ok.raices, ["/home/ana/Docs"]);
  const txt = leerConfigMemoria({ env: {}, home: "/home/ana", plat: "linux", leer: () => '{"activada": "si"' });
  assert.equal(txt.activada, false);
  const otra = leerConfigMemoria({ env: {}, home: "/home/ana", plat: "linux", leer: () => '{"activada": "si"}' });
  assert.equal(otra.activada, false);
});

test("config: Windows lee %LOCALAPPDATA%\\trama\\config\\memoria.json", () => {
  let pedida = "";
  leerConfigMemoria({
    env: { LOCALAPPDATA: "C:\\Users\\Ana\\AppData\\Local" },
    home: "C:\\Users\\Ana",
    plat: "win32",
    leer: (r) => ((pedida = r), null),
  });
  assert.equal(pedida, "C:\\Users\\Ana\\AppData\\Local\\trama\\config\\memoria.json");
});

// Guarda el resultado del plan como lo haría el almacén (filas nuevas/cambiadas, borrados fuera).
function aplicar(previos: Map<string, Previo>, plan: Plan): void {
  for (const d of [...plan.nuevos, ...plan.cambiados]) previos.set(d.clave, aPrevio(d));
  for (const c of plan.borrados) previos.delete(c);
}

test("recolector: edita una línea y sólo cambia ese fragmento; purga borrados y no abre secretos ni enlaces", () => {
  const tmp = temp();
  const home = path.join(tmp, "home");
  const env = { PA_STATE: path.join(tmp, "pa"), TABLERO_DIR: path.join(tmp, "tablero") };
  const cfg = leerConfigMemoria({ env, home, plat: "linux", leer: () => '{"activada": true}' });
  mkdirSync(cfg.hilosDir, { recursive: true });
  mkdirSync(cfg.memoriaDir, { recursive: true });
  mkdirSync(cfg.tableroDir, { recursive: true });
  mkdirSync(path.join(home, "Proyectos", "trama"), { recursive: true });
  writeFileSync(path.join(cfg.hilosDir, "a.hilo"), "tarea: x\n");
  const memo = path.join(cfg.memoriaDir, "feedback.md");
  writeFileSync(memo, "# Notas\n## Uno\nalfa\n## Dos\nbeta gamma\n");
  writeFileSync(path.join(cfg.tableroDir, "items.jsonl"), '{"id":"1","titulo":"t1","detalle":"d1"}\n{"id":"2","titulo":"t2","detalle":"d2"}\n');
  const readme = path.join(home, "Proyectos", "trama", "README.md");
  writeFileSync(readme, "# T\nhola\n");
  writeFileSync(path.join(home, "Proyectos", "trama", ".env"), "SECRETO=1\n");
  writeFileSync(path.join(tmp, "afuera.md"), "# fuera\n");
  symlinkSync(path.join(tmp, "afuera.md"), path.join(home, "Proyectos", "trama", "enlace.md"));

  // 0) Apagada: no lee nada.
  const apagada = leerConfigMemoria({ env, home, plat: "linux", leer: () => null });
  const nada = recolectar(apagada, new Map());
  assert.equal(nada.leidos, 0);
  assert.equal(nada.nuevos.length, 0);

  // 1) Primera pasada: todo es nuevo, nada de secretos ni enlaces.
  const previos = new Map<string, Previo>();
  const p1 = recolectar(cfg, previos);
  const claves1 = p1.nuevos.map((d) => d.clave).sort();
  assert.deepEqual(claves1, [
    "doc:" + readme,
    "hilo:" + path.join(cfg.hilosDir, "a.hilo"),
    "memoria:" + memo,
    "tablero:1",
    "tablero:2",
  ].sort());
  aplicar(previos, p1);

  // 2) Cambia una línea de la sección «Dos» (la longitud cambia): sólo ese fragmento se re-embebe.
  writeFileSync(memo, "# Notas\n## Uno\nalfa\n## Dos\nbeta gamma epsilon\n");
  const p2 = recolectar(cfg, previos);
  assert.deepEqual(p2.cambiados.map((d) => d.clave), ["memoria:" + memo]);
  assert.deepEqual(p2.embeber.map((f) => f.encabezado), ["Dos"]);
  assert.equal(p2.huerfanos.length, 1);
  assert.equal(p2.leidos, 1, "los archivos sin cambio de mtime/tamaño no se leen");
  aplicar(previos, p2);

  // 3) Borrar un documento: sale del índice.
  rmSync(readme);
  const p3 = recolectar(cfg, previos);
  assert.deepEqual(p3.borrados, ["doc:" + readme]);
  assert.equal(p3.nuevos.length + p3.cambiados.length, 0);
});

test("recolector: no entra ni indexa nada dentro de .secretos/ ni .secreto; secretos.md sí", () => {
  const tmp = temp();
  const home = path.join(tmp, "home");
  const env = { PA_STATE: path.join(tmp, "pa"), TABLERO_DIR: path.join(tmp, "tablero") };
  const cfg = leerConfigMemoria({ env, home, plat: "linux", leer: () => '{"activada": true}' });
  mkdirSync(cfg.hilosDir, { recursive: true });
  mkdirSync(cfg.memoriaDir, { recursive: true });
  mkdirSync(cfg.tableroDir, { recursive: true });
  const proy = path.join(home, "Proyectos", "trama");
  mkdirSync(path.join(proy, ".secretos"), { recursive: true });
  mkdirSync(path.join(home, "Proyectos", ".secretos"), { recursive: true });
  writeFileSync(path.join(proy, ".secretos", "x.md"), "# x\nhola\n");
  writeFileSync(path.join(home, "Proyectos", ".secretos", "y.md"), "# y\nhola\n");
  writeFileSync(path.join(proy, "x.secreto"), "# z\nhola\n");
  writeFileSync(path.join(proy, "secretos.md"), "# comun\nhola\n");
  const plan = recolectar(cfg, new Map());
  const rutas = plan.nuevos.map((d) => d.ruta);
  assert.ok(!rutas.some((r) => r.includes(".secretos") || r.endsWith(".secreto")), `se indexó: ${rutas}`);
  assert.ok(rutas.some((r) => r.endsWith(path.join("trama", "secretos.md"))), `falta secretos.md: ${rutas}`);
});
