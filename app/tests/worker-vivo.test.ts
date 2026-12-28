// electron/worker-vivo.ts: el último paso de un worker para la escena del chat, leído sólo cuando se pide, con tope y tapado como lo
// del líder. Con transcripts, streams y `.sid` inventados en un tmp.
import { test } from "node:test";
import assert from "node:assert/strict";
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { crearWorkerVivo, OLVIDO_MS } from "../electron/worker-vivo.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const tmp = carpetaTemporal("hilos-worker-vivo-");
const proyectos = path.join(tmp, "claude", "projects");
const paState = path.join(tmp, "pa");
const obra = path.join(tmp, "obra");
for (const c of [path.join(proyectos, "-tmp-x"), path.join(paState, "atlas"), obra]) mkdirSync(c, { recursive: true });
const l = (o: object) => JSON.stringify(o) + "\n";
const SECRETO = "sk-ant-api03-" + "A1b2C3d4".repeat(6);
let n = 0;
const uso = (name: string, input: object, id = `t${++n}`) => l({ type: "assistant", timestamp: new Date(1_700_000_000_000 + n * 1000).toISOString(), message: { id: `m${n}`, content: [{ type: "tool_use", id, name, input }] } });
const res = (id: string, content: string, mas: object = {}) => l({ type: "user", timestamp: new Date(1_700_000_000_000 + n * 1000).toISOString(), message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content, ...mas }] } });

function worker(id: string, sid: string, contenido: string) {
  writeFileSync(path.join(paState, "atlas", `${id}.sid`), sid);
  writeFileSync(path.join(paState, "atlas", `${id}.hilo`), `tarea=x\ninicio=1700000000\nruta_trabajo=${obra}\n`);
  const ruta = path.join(proyectos, "-tmp-x", `${sid}.jsonl`);
  writeFileSync(ruta, contenido);
  return ruta;
}

const ID = "20260310-100000-111";
const ruta = worker(ID, "sid-1", "");
const v = crearWorkerVivo({ proyectos, paState });

test("sin pedirlo no se lee ni se guarda nada; un id que no es de worker no se lee", async () => {
  assert.deepEqual(v.recordados(), []);
  for (const id of ["privado", "sub:sid-1:x", "../x", 7, null]) assert.equal(await v.leer(id), null);
  assert.deepEqual(v.recordados(), []);
});

test("lo que escribe: los renglones que cambian, con la clave tapada", async () => {
  appendFileSync(ruta, uso("Edit", { file_path: path.join(obra, "a.ts"), old_string: "const x = 1;", new_string: `const x = 2;\nconst API_KEY = "${SECRETO}";` }));
  const p = (await v.leer(ID))!.paso!;
  assert.equal(p.nombre, "Edit");
  assert.equal(p.evento?.tipo, "escribe");
  assert.match(JSON.stringify(p), /const x = 2;/);
  assert.doesNotMatch(JSON.stringify(p), new RegExp(SECRETO));
});

test("la salida de un comando y el comando, tapados; el sello cambia cuando contesta", async () => {
  appendFileSync(ruta, uso("Bash", { command: `echo TOKEN=${SECRETO}`, description: "Probar la clave" }, "c1"));
  const antes = (await v.leer(ID))!;
  assert.equal(antes.paso!.evento, null);
  appendFileSync(ruta, res("c1", `ok\nTOKEN=${SECRETO}\nfin`));
  const despues = (await v.leer(ID))!;
  assert.notEqual(antes.sello, despues.sello);
  assert.equal(despues.paso!.evento?.tipo, "salida");
  assert.match(JSON.stringify(despues), /fin/);
  assert.doesNotMatch(JSON.stringify(despues), new RegExp(SECRETO));
});

test("de un archivo de claves no sale contenido: ni al leer, ni al escribir, ni por un comando", async () => {
  for (const [nombre, input] of [
    ["Read", { file_path: path.join(obra, ".env") }],
    ["Write", { file_path: path.join(obra, ".env"), content: "CLAVE=muysecreta123" }],
    ["Bash", { command: "cat .env" }],
  ] as const) {
    appendFileSync(ruta, uso(nombre, input, `s${++n}`) + res(`s${n}`, "CLAVE=muysecreta123"));
    const p = (await v.leer(ID))!.paso!;
    assert.equal(p.nombre, nombre);
    assert.doesNotMatch(JSON.stringify(p), /muysecreta/);
  }
});

test("lo que lee: el principio del archivo; una imagen, con su ruta; lo último que dijo no tapa lo que hizo", async () => {
  appendFileSync(ruta, uso("Read", { file_path: path.join(obra, "b.ts") }, "r1") + res("r1", "1\tuno\n2\tdos"));
  assert.match((await v.leer(ID))!.paso!.resultado!.texto, /uno[\s\S]*dos/);
  appendFileSync(ruta, uso("Read", { file_path: path.join(obra, "foto.png") }, "r2"));
  appendFileSync(ruta, l({ type: "assistant", message: { id: "z", content: [{ type: "text", text: "miro" }] } }));
  const p = (await v.leer(ID))!.paso!;
  assert.equal(p.detalle, path.join(obra, "foto.png"));
});

test("con un transcript enorme sólo se lee el final", async () => {
  const id = "20260310-100100-222";
  const viejo = uso("Bash", { command: "ls viejo" }, "v1");
  const relleno = l({ type: "system", x: "y".repeat(900) }).repeat(200);
  worker(id, "sid-2", viejo + relleno);
  const corto = crearWorkerVivo({ proyectos, paState, maximo: 4096 });
  assert.equal((await corto.leer(id))!.paso, null);
  appendFileSync(path.join(proyectos, "-tmp-x", "sid-2.jsonl"), relleno + uso("Bash", { command: "ls nuevo" }, "v2"));
  assert.equal((await corto.leer(id))!.paso!.detalle, "ls nuevo");
});

test("lo de un worker que ya no se pide se olvida", async () => {
  let t = 1_000;
  const w = crearWorkerVivo({ proyectos, paState, ahora: () => t });
  await w.leer(ID);
  worker("20260310-100200-333", "sid-3", uso("Bash", { command: "ls" }));
  t += OLVIDO_MS + 1;
  await w.leer("20260310-100200-333");
  assert.deepEqual(w.recordados(), ["20260310-100200-333"]);
});

test("un worker de otro motor sale de su stream, igual de tapado", async () => {
  const id = "20260310-100300-444";
  writeFileSync(path.join(paState, "atlas", `${id}.stream.jsonl`), l({ type: "item.completed", item: { id: "1", type: "command_execution", command: "npm test", aggregated_output: `TOKEN=${SECRETO}\n12 pasan`, exit_code: 0 } }));
  const p = (await v.leer(id))!.paso!;
  assert.equal(p.nombre, "Bash");
  assert.match(JSON.stringify(p), /12 pasan/);
  assert.doesNotMatch(JSON.stringify(p), new RegExp(SECRETO));
});

test("una tarea de fondo: el final de su salida, tapado; si su comando lee claves, nada", async () => {
  const raiz = path.join(tmp, "tmpdir");
  const dir = path.join(raiz, "claude-1000", "p", "sid", "tasks");
  mkdirSync(dir, { recursive: true });
  const salida = path.join(dir, "b1.output");
  writeFileSync(salida, `compilando\nTOKEN=${SECRETO}\n`);
  const w = crearWorkerVivo({ proyectos, paState, tmp: raiz });
  const x = (await w.leer({ id: "lider", salida, comando: "npm run build" }))!;
  assert.match(JSON.stringify(x), /compilando/);
  assert.doesNotMatch(JSON.stringify(x), new RegExp(SECRETO));
  assert.equal(await w.leer({ id: "lider", salida, comando: "cat .env" }), null);
  assert.equal(await w.leer({ id: "lider", salida: path.join(tmp, "otro.txt"), comando: null }), null);
});
