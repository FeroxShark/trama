// Una respuesta del dueño tiene que llegar a quien preguntó y a la pregunta que contestó: lo que se toca en el celular
// vuelve como TEXTO de la opción (así lo guarda el panel de casa), y una pregunta nueva no hereda la respuesta de otra.
// Lista de juguete en una carpeta temporal y panel falso en 127.0.0.1; los mismos casos en TS y en Python.
import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, readFileSync, rmSync } from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { POSIX } from "./plataforma.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const TMP = carpetaTemporal("tablero-respuestas-");
const CLI = fileURLToPath(new URL("../../motor/bin/tablero", import.meta.url));
const hayCli = POSIX && existsSync(CLI);
const CLI_TS = fileURLToPath(new URL("../dist-electron/cli/tablero.js", import.meta.url));

let respuestasGet: unknown[] = [];
const servidor = http.createServer((req, res) => {
  req.resume();
  req.on("end", () => {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(req.method === "GET" ? JSON.stringify(respuestasGet) : "{}");
  });
});
let urlPanel = "";
before(async () => {
  await new Promise<void>((ok) => servidor.listen(0, "127.0.0.1", () => ok()));
  urlPanel = `http://127.0.0.1:${(servidor.address() as { port: number }).port}`;
});
after(() => {
  servidor.closeAllConnections();
  servidor.close();
  rmSync(TMP, { recursive: true, force: true });
});

let lista = 0;
let DIR = "";
beforeEach(() => {
  DIR = path.join(TMP, `tablero-${++lista}`);
  respuestasGet = [];
});

type Rt = "ts" | "py";
function correr(rt: Rt, ...args: string[]) {
  const env: NodeJS.ProcessEnv = {
    ...process.env, TABLERO_DIR: DIR, PA_STATE: path.join(TMP, "pa"), PROYECTOS_REGISTRY: path.join(TMP, "registry.json"),
    TRAMA_TABLERO: rt, TABLERO_PANEL: "1", TABLERO_PANEL_URL: urlPanel,
  };
  delete env.TABLERO_VISTA;
  return new Promise<{ rc: number | null; out: string; err: string }>((resolver) => {
    const p = spawn(rt === "ts" ? process.execPath : CLI, rt === "ts" ? [CLI_TS, ...args] : args, { env, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    let out = "", err = "";
    p.stdout.on("data", (c) => { out += c; });
    p.stderr.on("data", (c) => { err += c; });
    p.on("close", (rc) => resolver({ rc, out: out.trim(), err: err.trim() }));
  });
}
async function bien(rt: Rt, ...args: string[]) {
  const r = await correr(rt, ...args);
  assert.equal(r.rc, 0, r.err);
  return r;
}
function items(): any[] {
  const ruta = path.join(DIR, "items.jsonl");
  if (!existsSync(ruta)) return [];
  return readFileSync(ruta, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
}
const itemDe = (id: string) => items().find((it) => it.id === Number(id));
const pregunta = (a: string, b: string) => ["--columna", "espera-dueno", "--tipo", "pregunta", "--proyecto", "juguete", "--opcion", a, "--opcion", b, "--defecto", "a"];

for (const rt of ["ts", "py"] as const) {
  const opciones = { skip: rt === "py" && !hayCli };

  test(`[${rt}] celular: la opción llega como texto y queda guardada en su pregunta`, opciones, async () => {
    const id = (await bien(rt, "agregar", "Publicar la versión nueva", ...pregunta("Sí, publicar", "No, esperar"))).out;
    respuestasGet = [{ id: Number(id), opcion: "No, esperar", hora: 1_800_000_000 }];
    await bien(rt, "respuestas");
    assert.equal(itemDe(id).respuesta?.opcion, "b");
    assert.equal(itemDe(id).respuesta?.opcion_texto, "No, esperar");
  });

  test(`[${rt}] celular: una opción que es un número no se toma como posición`, opciones, async () => {
    const id = (await bien(rt, "agregar", "Cuántas copias guardamos", ...pregunta("2", "1"))).out;
    respuestasGet = [{ id: Number(id), opcion: "1", hora: 1 }];
    await bien(rt, "respuestas");
    assert.equal(itemDe(id).respuesta?.opcion_texto, "1");
  });

  test(`[${rt}] celular: si las opciones cambiaron, lo contestado queda anotado y no cuenta como respuesta de la nueva`, opciones, async () => {
    const id = (await bien(rt, "agregar", "Elegir cuándo publicar", ...pregunta("Hoy", "Mañana"))).out;
    await bien(rt, "editar", id, "--opcion", "El lunes", "--opcion", "Nunca", "--defecto", "a");
    respuestasGet = [{ id: Number(id), opcion: "Mañana", hora: 1 }];
    await bien(rt, "respuestas");
    assert.equal(itemDe(id).respuesta, undefined);
    assert.match(itemDe(id).detalle, /«Mañana»/);
  });

  test(`[${rt}] una pregunta reabierta por su clave no vuelve ya contestada`, opciones, async () => {
    const id = (await bien(rt, "agregar", "Publicar la primera versión", "--clave", "juguete:q", ...pregunta("Sí", "No"))).out;
    await bien(rt, "responder", id, "--opcion", "a");
    await bien(rt, "cerrar", id);
    assert.equal((await bien(rt, "agregar", "Borrar la base de datos vieja", "--clave", "juguete:q", ...pregunta("Sí", "No"))).out, id);
    assert.equal(itemDe(id).columna, "espera-dueno");
    assert.equal(itemDe(id).respuesta, undefined);
  });

  test(`[${rt}] cambiar la pregunta de una clave abierta saca la respuesta vieja y la deja anotada`, opciones, async () => {
    const id = (await bien(rt, "agregar", "Publicar la primera versión", "--clave", "juguete:q", ...pregunta("Sí", "No"))).out;
    await bien(rt, "responder", id, "--opcion", "a");
    await bien(rt, "agregar", "Borrar la base de datos vieja", "--clave", "juguete:q", "--detalle", "detalle nuevo", ...pregunta("Sí", "No"));
    assert.equal(itemDe(id).respuesta, undefined);
    assert.match(itemDe(id).detalle, /^detalle nuevo\n.*«Publicar la primera versión».*a\) Sí/);
  });

  test(`[${rt}] celular: un «Sí» a la pregunta anterior de la clave no contesta la nueva`, opciones, async () => {
    const id = (await bien(rt, "agregar", "Publicar la primera versión", "--clave", "juguete:q", ...pregunta("Sí", "No"))).out;
    await bien(rt, "agregar", "Borrar la base de datos vieja", "--clave", "juguete:q", ...pregunta("Sí", "No"));
    respuestasGet = [{ id: Number(id), opcion: "Sí", hora: 1 }];
    await bien(rt, "respuestas");
    assert.equal(itemDe(id).respuesta, undefined);
    assert.match(itemDe(id).detalle, /«Sí»/);
  });

  test(`[${rt}] repetir la misma pregunta por su clave conserva la respuesta`, opciones, async () => {
    const args = ["agregar", "Publicar la primera versión", "--clave", "juguete:q", ...pregunta("Sí", "No")];
    const id = (await bien(rt, ...args)).out;
    await bien(rt, "responder", id, "--opcion", "b");
    await bien(rt, ...args);
    assert.equal(itemDe(id).respuesta?.opcion, "b");
  });

  test(`[${rt}] una pregunta parecida a una ya contestada entra aparte`, opciones, async () => {
    const base = ["--columna", "espera-dueno", "--proyecto", "juguete", "--origen", "pa"];
    const vieja = (await bien(rt, "agregar", "Publicar la versión 0.3.34", ...base)).out;
    await bien(rt, "responder", vieja, "Sí, dale");
    const nueva = (await bien(rt, "agregar", "Publicar la versión 0.3.35", ...base)).out;
    assert.notEqual(nueva, vieja);
    assert.equal(itemDe(nueva).titulo, "Publicar la versión 0.3.35");
  });

  test(`[${rt}] una pregunta con opciones no se traga en otra parecida`, opciones, async () => {
    const vieja = (await bien(rt, "agregar", "Publicar la versión 0.3.34", ...pregunta("Sí", "No"))).out;
    const nueva = (await bien(rt, "agregar", "Publicar la versión 0.3.35", ...pregunta("Sí", "No"))).out;
    assert.notEqual(nueva, vieja);
    const otra = (await bien(rt, "agregar", "Publicar la versión 0.3.35", ...pregunta("A la tienda", "Sólo al grupo"))).out;
    assert.notEqual(otra, nueva);
  });

  test(`[${rt}] la misma pregunta con las mismas opciones no se duplica`, opciones, async () => {
    const args = ["agregar", "Publicar la versión 0.3.34", ...pregunta("Sí", "No")];
    const id = (await bien(rt, ...args)).out;
    assert.equal((await bien(rt, ...args)).out, id);
    await bien(rt, "responder", id, "--opcion", "a");
    assert.equal((await bien(rt, ...args)).out, id, "contestada y sin cerrar: la misma pregunta devuelve la misma");
    assert.equal(items().length, 1);
  });
}
