// electron/worker-vivo.ts: el último paso de un worker para la escena del chat, leído sólo cuando se pide, con tope y tapado como lo
// del líder. Con transcripts, streams y `.sid` inventados en un tmp.
import { mock, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { appendFileSync, lstatSync, mkdirSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { herramientaDeClaves } from "../electron/claves-herramienta.ts";
import { crearWorkerVivo, OLVIDO_MS } from "../electron/worker-vivo.ts";
import { textoDelDisco } from "../electron/worker-vivo-disco.ts";
import { zonaRemota } from "../electron/zona-remota.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";
import { testPosix } from "./plataforma.ts";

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

/** La salida de una tarea del chat `sid`, lanzada desde `obra` según su transcript. */
function tarea(sid: string, texto: string, carpeta: string | null = obra) {
  const raiz = path.join(tmp, "tmpdir");
  const dir = path.join(raiz, "claude-1000", "p", sid, "tasks");
  mkdirSync(dir, { recursive: true });
  const salida = path.join(dir, "b1.output");
  writeFileSync(salida, texto);
  if (carpeta)
    writeFileSync(path.join(proyectos, "-tmp-x", `${sid}.jsonl`), l({ type: "user", cwd: carpeta, message: { role: "user", content: [{ type: "tool_result", tool_use_id: "f", content: `Output is being written to: ${salida}` }] } }) + l({ type: "user", cwd: path.join(tmp, "despues"), message: { role: "user", content: "cd" } }));
  return { raiz, salida };
}

test("una tarea de fondo: el final de su salida, tapado; si su comando lee claves, nada", async () => {
  const { raiz, salida } = tarea("sid-f1", `compilando\nTOKEN=${SECRETO}\n`);
  const w = crearWorkerVivo({ proyectos, paState, tmp: raiz });
  const x = (await w.leer({ id: "lider", salida, comando: "npm run build" }))!;
  assert.match(JSON.stringify(x), /compilando/);
  assert.doesNotMatch(JSON.stringify(x), new RegExp(SECRETO));
  assert.equal(await w.leer({ id: "lider", salida, comando: "cat .env" }), null);
  assert.equal(await w.leer({ id: "lider", salida: path.join(tmp, "otro.txt"), comando: null }), null);
});

test("una tarea de fondo se mira desde la carpeta en la que se lanzó; sin saberla, no se muestra", async () => {
  writeFileSync(path.join(obra, "claves.env"), "CLAVE=muysecreta123\n");
  symlinkSync("claves.env", path.join(obra, "notas.txt"));
  const { raiz, salida } = tarea("sid-f2", "muysecreta123\n");
  const w = crearWorkerVivo({ proyectos, paState, tmp: raiz });
  for (const comando of ["cat claves.env", "cat notas.txt"]) assert.equal(await w.leer({ id: "lider", salida, comando }), null, comando);
  assert.ok(await w.leer({ id: "lider", salida, comando: "npm run build" }));
  const sin = tarea("sid-f3", "compilando\n", null);
  assert.equal(await w.leer({ id: "lider", salida: sin.salida, comando: "npm run build" }), null);
});

test("una clave que cruza el tope no deja ningún pedazo: comando, descripción, patrón y prompt", async () => {
  const id = "20260310-100400-555";
  const ruta = worker(id, "sid-4", "");
  /** El secreto empieza 12 caracteres antes del corte. */
  const cruza = (tope: number) => `${"x ".repeat((tope - 12) / 2)}${SECRETO} fin`;
  for (const [nombre, input] of [
    ["Bash", { command: cruza(600), description: "Probar" }],
    ["Bash", { command: cruza(4000), description: "Probar" }],
    ["Bash", { command: "ls", description: cruza(600) }],
    ["Grep", { pattern: cruza(600) }],
    ["Agent", { description: cruza(600), prompt: "Revisá" }],
    ["Agent", { prompt: cruza(120) }],
  ] as const) {
    appendFileSync(ruta, uso(nombre, input, `k${++n}`));
    const p = (await v.leer(id))!.paso!;
    assert.equal(p.nombre, nombre);
    assert.doesNotMatch(JSON.stringify(p), /sk-ant/, JSON.stringify(input).slice(0, 30));
  }
});

test("lo leído se suelta solo cuando vence, sin que nadie vuelva a pedir", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    let t = 1_000;
    const w = crearWorkerVivo({ proyectos, paState, ahora: () => t });
    await w.leer(ID);
    assert.deepEqual(w.recordados(), [ID]);
    t += OLVIDO_MS + 1;
    mock.timers.tick(OLVIDO_MS + 1);
    assert.deepEqual(w.recordados(), []);
  } finally {
    mock.timers.reset();
  }
});

// ---------- Antigravity: su registro trae la ruta, no el texto ----------

const agy = (i: number, state: string, name: string, parameters: object, output?: string) => l({ event: "step_update", step_update: { conversation_id: "c", step_index: i, state, step_type: "tool", tool_name: name, ...(state === "DONE" ? { duration_seconds: 1 } : {}), tool_info: { name, parameters, ...(output ? { output } : {}) } } });
const nuevoAgy = (id: string) => {
  const stream = path.join(paState, "atlas", `${id}.stream.jsonl`);
  writeFileSync(stream, "");
  writeFileSync(path.join(paState, "atlas", `${id}.hilo`), `inicio=1700000000\nruta_trabajo=${obra}\n`);
  return { id, sumar: (s: string) => appendFileSync(stream, s) };
};

test("agy: lo que lee sale del archivo, desde el renglón que pidió y con la clave tapada", async () => {
  const w = nuevoAgy("20260310-100400-501");
  const f = path.join(obra, "largo.ts");
  writeFileSync(f, Array.from({ length: 100 }, (_, i) => (i === 51 ? `const API_KEY = "${SECRETO}";` : `renglon ${i + 1}`)).join("\n"));
  w.sumar(agy(1, "DONE", "read_file", { Path: f, StartLine: 50, EndLine: 90 }, "41 lines, 400 bytes"));
  const t = (await v.leer(w.id))!.paso!.resultado!.texto;
  assert.equal(t.split("\n")[0], "renglon 50");
  assert.equal(t.split("\n").length, 40);
  assert.doesNotMatch(t, new RegExp(SECRETO));
});

test("agy: lo que edita es el último cambio contra la foto de antes; lo que crea, entero", async () => {
  const w = nuevoAgy("20260310-100500-502");
  const f = path.join(obra, "edita.ts");
  const base = Array.from({ length: 30 }, (_, i) => `r${i}`);
  writeFileSync(f, base.join("\n"));
  w.sumar(agy(1, "ACTIVE", "edit_file", { Path: f }));
  assert.deepEqual((await v.leer(w.id))!.paso!.evento, { tipo: "escribe", id: "ac:1", herramienta: "Edit", archivo: f, viejo: [], nuevo: [], entero: true });
  writeFileSync(f, base.with(3, "primero").with(20, "segundo").join("\n"));
  w.sumar(agy(1, "DONE", "edit_file", { Path: f }));
  const e = (await v.leer(w.id))!.paso!.evento!;
  assert.ok(e.tipo === "escribe");
  assert.deepEqual([e.viejo, e.nuevo], [["r18", "r19", "r20", "r21", "r22"], ["r18", "r19", "segundo", "r21", "r22"]]);

  const g = path.join(obra, "nuevo.ts");
  writeFileSync(g, "uno\ndos\n");
  w.sumar(agy(2, "DONE", "write_file", { Path: g }));
  const c = (await v.leer(w.id))!.paso!.evento!;
  assert.ok(c.tipo === "escribe");
  assert.deepEqual([c.viejo, c.nuevo], [[], ["uno", "dos"]]);
});

test("agy: ni un archivo de claves ni un enlace a uno se abren, y el resumen no se muestra como si fuera el texto", async () => {
  const w = nuevoAgy("20260310-100600-503");
  const env = path.join(obra, ".env");
  writeFileSync(env, "CLAVE=muysecreta123");
  const rutas = [env];
  if (process.platform !== "win32") {
    symlinkSync(env, path.join(obra, "enlace.txt"));
    rutas.push(path.join(obra, "enlace.txt"));
  }
  let i = 0;
  for (const r of [...rutas, path.join(obra, "ya-no-esta.ts")])
    for (const [nombre, salida] of [["read_file", "1 lines, 19 bytes"], ["write_file", undefined]] as const) {
      w.sumar(agy(++i, "DONE", nombre, { Path: r }, salida));
      const p = (await v.leer(w.id))!.paso!;
      assert.doesNotMatch(JSON.stringify(p), /muysecreta|19 bytes/);
      if (p.evento?.tipo === "escribe") assert.deepEqual(p.evento.nuevo, []);
    }
});

test("agy: una clave privada y un `token: |` no se ven aunque el tramo empiece adentro, tampoco en una edición", async () => {
  const w = nuevoAgy("20260310-100700-504");
  const f = path.join(obra, "pegado.yaml");
  const pem = ["-----BEGIN RSA PRIVATE KEY-----", ...Array.from({ length: 6 }, (_, i) => `MIIcuerpo${i}`), "-----END RSA PRIVATE KEY-----"];
  // La segunda clave empieza pasado lo que se guarda de un renglón.
  const antes = ["uno", ...pem, "token: |", "  valorabajo1", "  valorabajo2", "sigue: si", "x".repeat(1500) + pem[0], "MIIlejos", pem.at(-1)!, "fin"];
  writeFileSync(f, antes.join("\n"));
  const secreto = /MII|valorabajo/;
  for (const [i, desde] of [1, 4, 11, 14].entries()) {
    w.sumar(agy(i + 1, "DONE", "read_file", { Path: f, StartLine: desde, EndLine: 90 }, "16 lines, 400 bytes"));
    const t = (await v.leer(w.id))!.paso!.resultado!.texto.split("\n");
    assert.doesNotMatch(t.join("\n"), secreto);
    // Los renglones no se corren.
    assert.equal(t.length, antes.length - desde + 1);
    assert.equal(t[antes.indexOf("sigue: si") - desde + 1], desde <= 13 ? "sigue: si" : undefined);
    assert.equal(t.at(-1), "fin");
  }
  w.sumar(agy(8, "ACTIVE", "edit_file", { Path: f }));
  await v.leer(w.id);
  writeFileSync(f, antes.with(5, "MIInuevo").with(10, "  valorabajo3").with(12, "sigue: no").join("\n"));
  w.sumar(agy(8, "DONE", "edit_file", { Path: f }));
  const e = (await v.leer(w.id))!.paso!.evento!;
  assert.ok(e.tipo === "escribe");
  assert.ok(e.viejo.includes("sigue: si") && e.nuevo.includes("sigue: no"));
  assert.doesNotMatch(JSON.stringify(e), secreto);
});

test("agy: una lista de claves no se ve aunque el tramo empiece adentro, y los renglones no se corren", async () => {
  const f = path.join(obra, "listas.yaml");
  const todo = ["uno", "tokens: [", "  hunter1,", `  ${"x".repeat(1500)}, hunter2,`, "  hunter3", "]", "dos", "passwords:", "  - hunter4", "  - hunter5", "tres"];
  writeFileSync(f, todo.join("\n"));
  const w = nuevoAgy("20260310-100750-514");
  for (const [i, desde] of [1, 3, 5, 10].entries()) {
    w.sumar(agy(i + 1, "DONE", "read_file", { Path: f, StartLine: desde, EndLine: 90 }, "11 lines, 400 bytes"));
    const t = (await v.leer(w.id))!.paso!.resultado!.texto.split("\n");
    assert.doesNotMatch(t.join("\n"), /hunter|xxx/);
    assert.equal(t.length, todo.length - desde + 1);
    for (const l of ["]", "dos", "tres"]) if (todo.indexOf(l) >= desde - 1) assert.equal(t[todo.indexOf(l) - desde + 1], l);
  }
});

test("agy: una ruta de red o de dispositivo no se toca, en ninguna de las dos plataformas, ni por un enlace", async () => {
  const enlace = { isSymbolicLink: () => true, isFile: () => false } as ReturnType<typeof lstatSync> & object;
  for (const plat of ["linux", "win32"] as const) {
    const cwd = plat === "win32" ? "C:\\obra" : "/obra";
    const tocadas: string[] = [];
    const nada = { lstat: (r: string) => (tocadas.push(r), enlace), readlink: (r: string) => (tocadas.push(r), "x") } as const;
    for (const r of ["\\\\servidor\\c\\a.ts", "//servidor/c/a.ts", "\\\\.\\PhysicalDrive0", "\\\\?\\UNC\\servidor\\c\\a.ts", "\\??\\UNC\\servidor\\c\\a.ts"])
      assert.equal(await textoDelDisco(r, cwd, { plat, disco: nada as never }), null, r);
    assert.deepEqual(tocadas, []);
    for (const destino of ["\\\\servidor\\c", "//servidor/c", "\\\\?\\UNC\\servidor\\c"]) {
      const vistas: string[] = [];
      const disco = { lstat: (r: string) => (vistas.push(r), enlace), readlink: () => destino };
      assert.equal(await textoDelDisco("a.ts", cwd, { plat, disco: disco as never }), null, destino);
      assert.ok(vistas.length === 1 && !vistas[0]!.includes("servidor"), vistas.join());
    }
  }
  // Un nombre corto en una ruta de red: saber si es de claves pediría resolverla.
  assert.equal(herramientaDeClaves("Read", { file_path: "\\\\servidor\\CLAVES~1\\a.ts" }, { plat: "win32" }), true);
});

testPosix("agy: con dos barras adelante no se lee ni en Linux, directa o por un enlace", async () => {
  const w = nuevoAgy("20260310-100800-505");
  const f = path.join(obra, "doble.ts");
  writeFileSync(f, "contenido a la vista");
  symlinkSync(`/${f}`, path.join(obra, "a-doble.ts"));
  for (const [i, r] of [`/${f}`, path.join(obra, "a-doble.ts")].entries()) {
    w.sumar(agy(i + 1, "DONE", "read_file", { Path: r }, "1 lines, 20 bytes"));
    assert.equal((await v.leer(w.id))!.paso!.resultado!.texto, "", r);
  }
});

test("agy: un renglón enorme no traba", async () => {
  const f = path.join(obra, "minificado.js");
  // Con 500 KB así, lo de antes tardaba minutos: con 60 KB la prueba falla igual y termina.
  for (const kb of [60, 500]) {
    writeFileSync(f, "token: x " + "a-".repeat(kb * 500));
    const t0 = performance.now();
    assert.ok(await textoDelDisco(f, obra));
    const ms = performance.now() - t0;
    assert.ok(ms < 50, `${kb} KB: ${ms.toFixed(0)} ms`);
  }
});

testPosix("agy: un FIFO puesto en lugar del archivo no cuelga la lectura", async () => {
  const f = path.join(realpathSync(obra), "fifo");
  execFileSync("mkfifo", [f]);
  // Cuando se miró era un archivo común; al abrirlo ya es el FIFO.
  const comun = lstatSync(path.join(obra, "nuevo.ts"));
  assert.equal(await textoDelDisco(f, obra, { disco: { lstat: (r) => (r === f ? comun : lstatSync(r)), readlink: () => "" } }), null);
});

test("agy: desde lejos, lo de afuera de la zona no se muestra aunque la PC ya lo haya visto", async () => {
  const w = nuevoAgy("20260310-100900-506");
  const casa = path.join(tmp, "casa");
  const afuera = path.join(tmp, "afuera");
  for (const c of [casa, afuera]) mkdirSync(c, { recursive: true });
  const zona = await zonaRemota({ env: {}, home: casa, registry: path.join(tmp, "no-hay.json"), tmps: [] });
  let i = 0;
  for (const [carpeta, seVe] of [[casa, true], [afuera, false]] as const) {
    const f = path.join(carpeta, "nota.ts");
    writeFileSync(f, "a la vista");
    w.sumar(agy(++i, "DONE", "read_file", { Path: f }, "1 lines, 10 bytes"));
    assert.equal((await v.leer(w.id))!.paso!.resultado!.texto, "a la vista");
    assert.equal((await v.leer(w.id, zona))!.paso!.resultado!.texto, seVe ? "a la vista" : "");
    w.sumar(agy(++i, "DONE", "write_file", { Path: f }));
    // Primero desde lejos: lo que se le niega al celular no se le niega después a la PC.
    for (const [z, ve] of [[zona, seVe], [undefined, true]] as const) {
      const e = (await v.leer(w.id, z))!.paso!.evento!;
      assert.deepEqual(e.tipo === "escribe" && e.nuevo, ve ? ["a la vista"] : []);
    }
  }
});
