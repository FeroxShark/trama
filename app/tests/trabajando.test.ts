// El chat mientras el modelo trabaja: lo que el motor saca del stream a medio llegar (electron/trabajo-stream.ts) y la escena que arma
// la ventana con eso (src/hilo/trabajando.ts). Los flujos son inventados, con la forma del stream-json de Claude Code.
import assert from "node:assert/strict";
import { mkdirSync, readdirSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { test } from "node:test";
import { decir, dichoDeComando } from "../src/hilo/actividad-logica.ts";
import { cambiarIdioma, idioma as idiomaActual } from "../src/i18n/index.ts";
import { esperarHasta } from "./esperar.ts";
import type { Hilo, HaceLider, Herramienta } from "../src/datos/contrato.ts";
import { herramientaDeClaves, type Disco } from "../electron/claves-herramienta.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";
import { colaDeTexto, comandoDeClaves, Cola, CADA_MS, LectorEntrada, LISTA_MAX, paginasDe, renglonesDeSalida, RENGLONES_SALIDA, rutaDeClaves, Trabajo } from "../electron/trabajo-stream.ts";
import { TOPE_LARGO as LARGO_MOTOR, TOPE_RENGLONES as RENGLONES_MOTOR, type EventoTrabajo } from "../electron/trabajo-tipos.ts";
import { anotar, historial, nuevoChat } from "../electron/privado/registro.ts";
import { avanzarConv, convNueva, parsearLinea } from "../electron/lider-arma.ts";
import { ocultarSecretos, ocultarSecretosCortado, reglaDeMain as reglaDeAntes } from "../electron/ocultar-secretos.ts";
import { crearCanal } from "../electron/remoto.ts";
import { TOPE_LARGO, TOPE_RENGLONES } from "../src/hilo/trabajando-tipos.ts";
import { aplicarTrabajo, armarTrabajando, sinTrabajo, tareasDelTurno, ultimoTurnoDe, type DatosTrabajando, type MemoriaTrabajo } from "../src/hilo/trabajando.ts";

type Escribe = Extract<EventoTrabajo, { tipo: "escribe" }>;

const evento = (event: object) => JSON.stringify({ type: "stream_event", event, parent_tool_use_id: null });
const empieza = (index: number, id: string, name: string) => evento({ type: "content_block_start", index, content_block: { type: "tool_use", id, name, input: {} } });
const pedazo = (index: number, partial_json: string) => evento({ type: "content_block_delta", index, delta: { type: "input_json_delta", partial_json } });
const corta = (index: number) => evento({ type: "content_block_stop", index });
const mensaje = (id: string, name: string, input: object) => JSON.stringify({ type: "assistant", message: { role: "assistant", content: [{ type: "tool_use", id, name, input }] }, parent_tool_use_id: null });
const resultado = (tool_use_id: string, content: string, is_error = false) => JSON.stringify({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id, content, is_error }] }, parent_tool_use_id: null });

/** El JSON de una entrada como lo escribe el modelo: con lo que no es ASCII escapado, para partir también adentro de un `\uXXXX`. */
const json = (x: object) => JSON.stringify(x).replace(/[^\x20-\x7e]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);

/** Un reloj que avanza en cada línea y un motor sin claves movidas. */
function motor(paso = CADA_MS) {
  let t = 1_000_000;
  const trabajo = new Trabajo({ ahora: () => t, movidas: () => [] });
  return (l: string) => {
    t += paso;
    return trabajo.linea(l);
  };
}

/** El bloque entero, partido cada `n` caracteres. */
const flujo = (id: string, name: string, entrada: string, n: number, index = 1) => [empieza(index, id, name), ...Array.from({ length: Math.ceil(entrada.length / n) }, (_, i) => pedazo(index, entrada.slice(i * n, (i + 1) * n))), corta(index)];

const ARCHIVO = ['// Año: "número" de ñandúes 🦆', "export const n = 1;\t// con \\ barra y /", "", ...Array.from({ length: 60 }, (_, i) => `const línea${i} = "áéíóú ${i}";`), "export default n;", ""].join("\n");

test("los topes del motor son los del contrato", () => {
  assert.deepEqual([RENGLONES_MOTOR, LARGO_MOTOR], [TOPE_RENGLONES, TOPE_LARGO]);
});

test("partido en cualquier lado da los mismos renglones que el archivo entero", () => {
  const entrada = json({ file_path: "/p/ñandú.ts", content: ARCHIVO });
  const esperado = ARCHIVO.replace(/\n$/, "").split("\n").slice(-TOPE_RENGLONES);
  assert.deepEqual(colaDeTexto(ARCHIVO), esperado);
  for (const n of [1, 2, 3, 5, 7, 11, 64, 1000, entrada.length]) {
    const linea = motor();
    const salen = flujo("t1", "Write", entrada, n).flatMap(linea) as Escribe[];
    const ultimo = salen.at(-1)!;
    assert.deepEqual(ultimo, { tipo: "escribe", id: "t1", herramienta: "Write", archivo: "/p/ñandú.ts", viejo: [], nuevo: esperado, entero: true }, `cada ${n}`);
    // Lo parcial es siempre un prefijo del archivo, renglón por renglón (el último puede estar a medias).
    for (const e of salen.slice(1, -1)) {
      const todo = ARCHIVO.split("\n");
      const fin = todo.findIndex((l) => l === e.nuevo.at(-2)) + 1;
      assert.ok(todo[fin]!.startsWith(e.nuevo.at(-1)!) || e.nuevo.length < 2, `cada ${n}: ${e.nuevo.at(-1)}`);
    }
  }
});

test("Edit y MultiEdit: el texto viejo y el nuevo; en MultiEdit, el cambio que se escribe", () => {
  const edit = flujo("e1", "Edit", json({ file_path: "/p/a.ts", old_string: "a\nb\nc", new_string: "a\nB\nc" }), 3).flatMap(motor()) as Escribe[];
  assert.deepEqual([edit.at(-1)!.viejo, edit.at(-1)!.nuevo], [["a", "b", "c"], ["a", "B", "c"]]);
  const varios = { file_path: "/p/a.ts", edits: [{ old_string: "uno", new_string: "UNO", replace_all: false }, { old_string: "dos {[\"}", new_string: "DOS" }] };
  const multi = flujo("m1", "MultiEdit", json(varios), 4).flatMap(motor()) as Escribe[];
  assert.deepEqual([multi.at(-1)!.viejo, multi.at(-1)!.nuevo, multi.at(-1)!.entero], [['dos {["}'], ["DOS"], true]);
});

test("como mucho 8 parciales por segundo, y el final entero una sola vez", () => {
  const entrada = json({ file_path: "/p/a.ts", content: ARCHIVO });
  const linea = motor(5);
  const lineas = flujo("t1", "Write", entrada, 4);
  // El mensaje entero llega antes que el cierre del bloque, como lo manda Claude Code.
  lineas.splice(-1, 0, mensaje("t1", "Write", { file_path: "/p/a.ts", content: ARCHIVO }));
  const salen = lineas.flatMap(linea) as Escribe[];
  const segundos = (lineas.length * 5) / 1000;
  assert.ok(salen.length - 2 <= Math.ceil(segundos * 8), `${salen.length} en ${segundos} s`);
  assert.ok(salen.length > 3);
  assert.equal(salen.filter((e) => e.entero).length, 1);
  assert.equal(salen.at(-1)!.entero, true);
});

test("un puente (sin pedazos) manda un solo evento, con la cola del archivo", () => {
  const salen = [mensaje("g1", "Write", { file_path: "/p/a.ts", content: ARCHIVO })].flatMap(motor()) as Escribe[];
  assert.deepEqual(salen, [{ tipo: "escribe", id: "g1", herramienta: "Write", archivo: "/p/a.ts", viejo: [], nuevo: colaDeTexto(ARCHIVO), entero: true }]);
});

test("lo de un subagente no sale", () => {
  const sub = mensaje("s1", "Write", { file_path: "/p/a.ts", content: "x" }).replace('"parent_tool_use_id":null', '"parent_tool_use_id":"padre"');
  assert.deepEqual(motor()(sub), []);
});

const SECRETOS = ["sk-ant-api03-abcdefghij1234567890", "ghp_abcdefghij1234567890", "hunter2supersecreto"];
const CON_CLAVES = [`const a = "${SECRETOS[0]}";`, `GITHUB=${SECRETOS[1]}`, `password = "${SECRETOS[2]}"`, "-----BEGIN PRIVATE KEY-----", "MIIEvQIBADANBgkqhkiG9w0BAQ", "-----END PRIVATE KEY-----", "fin"].join("\n");
const sinSecretos = (x: unknown) => {
  const s = JSON.stringify(x);
  for (const clave of ["abcdefghij", "hunter2", "supersecreto", "MIIEvQ"]) assert.ok(!s.includes(clave), `se coló ${clave}: ${s.slice(0, 200)}`);
};

test("claves tapadas: también a medio escribir, con la comilla sin cerrar", () => {
  const salen = flujo("t1", "Write", json({ file_path: "/p/a.ts", content: CON_CLAVES }), 1).flatMap(motor()) as Escribe[];
  assert.ok(salen.length > 50);
  // Cada estado intermedio, no sólo el final: de una clave a medias puede quedar el prefijo, nunca su cuerpo.
  for (const e of salen) for (const l of e.nuevo) assert.doesNotMatch(l, /abcdef|hunt|MIIE|sk-ant-a|ghp_a/);
  assert.equal(salen.at(-1)!.nuevo.at(-1), "fin");
  sinSecretos(salen);
  sinSecretos([mensaje("g1", "Edit", { file_path: "/p/a.ts", old_string: CON_CLAVES, new_string: CON_CLAVES })].flatMap(motor()));
  sinSecretos(renglonesDeSalida(CON_CLAVES));
  // Una clave privada cuyo BEGIN ya se fue de la cola.
  sinSecretos(colaDeTexto(["-----BEGIN RSA PRIVATE KEY-----", ...Array.from({ length: 80 }, () => "MIIEvQIBADANBgkqhkiG9w0BAQ")].join("\n")));
});

test("de un archivo de claves no sale contenido: sólo el nombre, venga primero o después", () => {
  for (const ruta of ["/p/.env", "/home/ana/.config/trama/claves.env", "C:\\Users\\ana\\.ssh\\config", "/p/x.secreto"]) {
    for (const entrada of [json({ file_path: ruta, content: "VALOR=zzz-privado" }), json({ content: "VALOR=zzz-privado", file_path: ruta })]) {
      const salen = flujo("t1", "Write", entrada, 2).flatMap(motor()) as Escribe[];
      assert.ok(!JSON.stringify(salen).includes("zzz"), ruta);
      assert.deepEqual([salen.at(-1)!.nuevo, salen.at(-1)!.entero], [[], true]);
      assert.ok(salen.at(-1)!.archivo);
    }
    assert.ok(!JSON.stringify([mensaje("g1", "Write", { file_path: ruta, content: "zzz" })].flatMap(motor())).includes("zzz"), ruta);
  }
});

test("un enlace a un archivo de claves tampoco muestra", { skip: process.platform === "win32" }, () => {
  const dir = carpetaTemporal("trabajando-");
  writeFileSync(path.join(dir, ".env"), "X=1");
  symlinkSync(path.join(dir, ".env"), path.join(dir, "inocente.txt"));
  assert.equal(rutaDeClaves(path.join(dir, "inocente.txt"), []), true);
  assert.equal(rutaDeClaves(path.join(dir, "otro.txt"), []), false);
});

test("la salida de un comando: los últimos 14 renglones, si falló, y nada si el comando lee claves", () => {
  const largo = Array.from({ length: 50 }, (_, i) => `\x1b[32mok\x1b[0m ${i}`).join("\r\n") + "\r\n\r\n";
  const linea = motor();
  linea(mensaje("c1", "Bash", { command: "npm test" }));
  const [s] = linea(resultado("c1", largo, true));
  assert.deepEqual(s, { tipo: "salida", id: "c1", lineas: Array.from({ length: RENGLONES_SALIDA }, (_, i) => `ok ${36 + i}`), error: true });
  assert.deepEqual(linea(resultado("c1", largo)), []);
  for (const command of ["cat .env", "grep X ~/.config/trama/claves.env | head", "cat<.env", "cat /home/ana/.ssh/id_rsa"]) {
    assert.ok(comandoDeClaves(command, []), command);
    linea(mensaje("c2", "Bash", { command }));
    assert.deepEqual(linea(resultado("c2", "DATABASE_URL=zzz")), [{ tipo: "salida", id: "c2", lineas: [], error: false }]);
  }
  assert.equal(comandoDeClaves("npm test -- --reporter=dot", []), false);
  // El resultado de una lectura no es la salida de un comando.
  linea(mensaje("r1", "Read", { file_path: "/p/a.ts" }));
  assert.deepEqual(linea(resultado("r1", "contenido")), []);
});

const BUSQUEDA = 'Web search results for query: "x"\n\nLinks: [{"title":"Uno \\"dos\\"","url":"https://www.ejemplo.org/a"},{"title":"Tres","url":"https://otro.dev/b"}]\n\nResumen largo.';

test("las páginas de una búsqueda viajan como salida", () => {
  assert.deepEqual(paginasDe(BUSQUEDA), ['Uno "dos"\tejemplo.org', "Tres\totro.dev"]);
});

test("chat privado: nada nuevo se guarda ni lo importa", () => {
  // El parser que usa `privado/` sigue sin sacar nada de los pedazos de una herramienta.
  assert.deepEqual(parsearLinea(pedazo(1, '{"content":"x"')), []);
  const raiz = carpetaTemporal("trabajando-privado-");
  const { id } = nuevoChat(raiz, "general");
  for (const e of [{ tipo: "escribe", id: "t", herramienta: "Write", archivo: "/boveda/a", viejo: [], nuevo: ["canario"], entero: true }, { tipo: "salida", id: "c", lineas: ["canario"], error: false }])
    anotar(raiz, id, { t: "ev", e: e as never, ts: 1 });
  assert.deepEqual(historial(raiz, id), []);
  assert.deepEqual(readdirSync(raiz, { recursive: true }).filter((f) => String(f).endsWith(".jsonl")), []);
});

// ---- La escena ----

const det = (id: string, nombre: string, entrada: Record<string, unknown>, mas: Partial<Herramienta> = {}): Herramienta => ({ id, nombre, entrada, resultado: { texto: "", error: false }, ...mas });
const hace = (nombre: string, detalle: string | null): HaceLider => ({ que: "herramienta", nombre, detalle });
const base: DatosTrabajando = { ahora: 10_000, desde: 1000, fin: null, hace: null, memoria: sinTrabajo, pasos: [], pedido: null, techo: { workers: [], cerrados: [] }, corridas: [] };
const escena = (x: Partial<DatosTrabajando>) => armarTrabajando({ ...base, ...x })!;
const memoria = (...e: EventoTrabajo[]): MemoriaTrabajo => e.reduce(aplicarTrabajo, sinTrabajo);
const escribe = (nuevo: string[], mas: Partial<Escribe> = {}): Escribe => ({ tipo: "escribe", id: "t1", herramienta: "Edit", archivo: "/p/src/a.ts", viejo: [], nuevo, entero: false, ...mas });

test("sin turno en marcha: termino sale sólo con terminoTodo y trabajo hecho; charla corta sin herramientas ni workers da null", () => {
  assert.equal(armarTrabajando({ ...base, desde: null }), null);
  // Sin herramientas ni workers (charla corta): no sale el panel de «Listo, ya está todo».
  assert.equal(armarTrabajando({ ...base, desde: null, fin: base.ahora - 1 }), null);
  // Con trabajo hecho en el turno (herramienta) y nada pendiente: sale «termino» y queda fijo (sin vencerse por tiempo).
  const paso = [det("p1", "Bash", { command: "npm test" })];
  const listo = escena({ desde: null, fin: base.ahora - 7_200_000, pasos: paso });
  assert.equal(listo.estado, "termino");
  assert.equal(listo.desde, base.ahora - 7_200_000);
  // Con cola, error o parado: no sale «termino».
  assert.equal(armarTrabajando({ ...base, desde: null, fin: base.ahora - 1, pasos: paso, cola: 1 }), null);
  assert.equal(armarTrabajando({ ...base, desde: null, fin: base.ahora - 1, pasos: paso, tuvoError: true }), null);
  assert.equal(armarTrabajando({ ...base, desde: null, fin: base.ahora - 1, pasos: paso, tuvoParado: true }), null);
});

test("contestó y sigue solo (workers, fondo o programado) → estado sigue; pregunta en texto → esperando sin duplicar tarjeta", () => {
  const fila = (n: string) => ({ id: n, numero: n, nombre: `parte ${n}`, estado: "corre" as const, motivo: null, sigue: null, desde: 1, tarea: null, conocido: true });
  const conWorkers = escena({ desde: null, fin: 9000, techo: { workers: [fila("1"), fila("2")], cerrados: [] } });
  assert.equal(conWorkers.estado, "sigue");
  assert.equal(conWorkers.pendientes, 2);
  assert.equal(conWorkers.que, "parte 1");

  const conFondo = escena({ desde: null, fin: 9000, fondo: [{ id: "b1", que: "Probar en celular", comando: "npm test", desde: 8000, salida: "/tmp/b1.output" }], sigueSolo: { que: "fondo" } });
  assert.equal(conFondo.estado, "sigue");
  assert.equal(conFondo.pendientes, 1, "no cuenta doble fondo y sigueSolo:fondo");
  assert.equal(conFondo.que, "Probar en celular");

  const conHora = escena({ desde: null, fin: 9000, sigueSolo: { que: "hora", cuando: 99_000 } });
  assert.equal(conHora.estado, "sigue");
  assert.equal(conHora.pendientes, 1);
  assert.equal(conHora.sigueCuando, 99_000);

  const pregunta = escena({ desde: null, fin: 9000, ultimoTexto: "Quedó hecho. ¿Publico los cambios ahora?", espera: { motivo: "pregunta", desde: 9000 } });
  assert.equal(pregunta.estado, "esperando");
  assert.deepEqual(pregunta.renglones, [{ k: "salida", texto: "¿Publico los cambios ahora?" }], "sólo la pregunta, sin lo de antes");
  const larga = escena({ desde: null, fin: 9000, ultimoTexto: `Quedó hecho. ¿Publico ${"esto y ".repeat(100)}lo otro?`, espera: { motivo: "pregunta", desde: 9000 } });
  assert.match(larga.renglones[0]!.texto, /^¿Publico esto y .*…$/, "larga, se corta al final");
  assert.equal(pregunta.opciones, undefined, "no inventa botones si no hay opciones reales");
  // Si ya hay tarjeta de pregunta a la vista, no se duplica.
  assert.equal(armarTrabajando({ ...base, desde: null, fin: 9000, ultimoTexto: "¿Publico?", conTarjetaPregunta: true }), null);
});

test("lista de tareas del turno (TodoWrite y TaskCreate/TaskUpdate): suma avance y alimenta los renglones hechos", () => {
  const pasosTodo = [
    det("t1", "TodoWrite", {
      todos: [
        { content: "Guardar el carrito", status: "completed" },
        { content: "Arreglar el botón de pagar", status: "completed" },
        { content: "Probar en el celular", status: "in_progress" },
      ],
    }),
  ];
  assert.deepEqual(tareasDelTurno(pasosTodo), { hechas: 2, total: 3, completadas: ["Guardar el carrito", "Arreglar el botón de pagar"] });
  const vivo = escena({ hace: hace("Bash", "npm test"), pasos: pasosTodo });
  assert.deepEqual(vivo.tareas, { hechas: 2, total: 3 });

  const pasosTask = [
    det("c1", "TaskCreate", { subject: "Subir cambios" }, { resultado: { texto: "Task #1 created", error: false } }),
    det("c2", "TaskCreate", { subject: "Correr pruebas" }, { resultado: { texto: "Task #2 created", error: false } }),
    det("u1", "TaskUpdate", { taskId: "1", status: "completed" }),
  ];
  assert.deepEqual(tareasDelTurno(pasosTask), { hechas: 1, total: 2, completadas: ["Subir cambios"] });
  // Sin lista de tareas no se inventa ningún número.
  assert.equal(tareasDelTurno([det("b1", "Bash", { command: "ls" })]), null);
  assert.equal(escena({ hace: hace("Bash", "ls") }).tareas, undefined);

  const fin = escena({ desde: null, fin: 9000, pasos: pasosTodo });
  assert.deepEqual(fin.hechos, ["Guardar el carrito", "Arreglar el botón de pagar"]);
});

test("ultimoTurnoDe saca las herramientas, el texto y la hora del último turno (para sobrevivir a reabrir el chat)", () => {
  const ms = [
    { i: 0, rol: "user" as const, texto: "viejo", herramientas: [], ts: "2026-12-28T01:00:00Z", modelo: null },
    { i: 1, rol: "assistant" as const, texto: "hecho viejo", herramientas: ["Bash"], det: [det("v1", "Bash", { command: "ls" })], ts: "2026-12-28T01:01:00Z", modelo: "m" },
    { i: 2, rol: "user" as const, texto: "nuevo", herramientas: [], ts: "2026-12-28T02:00:00Z", modelo: null },
    { i: 3, rol: "assistant" as const, texto: "Listo.", herramientas: ["Edit"], det: [det("n1", "Edit", { file_path: "/p/a.ts", old_string: "a", new_string: "b" })], ts: "2026-12-28T02:05:00Z", modelo: "m" },
  ];
  const u = ultimoTurnoDe(ms);
  assert.equal(u.pasos.length, 1);
  assert.equal(u.pasos[0]!.id, "n1");
  assert.equal(u.ultimoTexto, "Listo.");
  assert.equal(u.ultimoTs, Date.parse("2026-12-28T02:05:00Z"));
  assert.equal(u.huboRespuesta, true);
});

test("pensando muestra lo que piensa sólo si el chat lo muestra hoy; Read muestra sus renglones tapados", () => {
  const conPiensa = escena({ hace: { que: "pensando", nombre: null, detalle: null }, pensando: "Miro el archivo del carrito." });
  assert.deepEqual(conPiensa.renglones, [{ k: "salida", texto: "Miro el archivo del carrito." }]);
  const sinPiensa = escena({ hace: { que: "pensando", nombre: null, detalle: null }, pensando: null });
  assert.deepEqual(sinPiensa.renglones, []);
  const lee = escena({ hace: hace("Read", "/p/a.ts"), pasos: [det("r1", "Read", { file_path: "/p/a.ts" }, { resultado: { texto: "1\tconst x = 1\n2\tpassword = \"hunter2x\"", error: false } })] });
  assert.equal(lee.renglones.length, 2);
  sinSecretos(lee);
});

test("escribiendo: lo que sale, lo que entra y dónde va el logo", () => {
  const x = escena({ hace: hace("Edit", null), memoria: memoria(escribe(["uno", "DO"], { viejo: ["uno", "dos", "tres"] })) });
  assert.deepEqual([x.estado, x.que, x.clave, x.punta], ["escribiendo", "a.ts", "escribiendo:t1", 3]);
  assert.deepEqual(x.renglones, [{ k: "igual", texto: "uno" }, { k: "menos", texto: "dos" }, { k: "menos", texto: "tres" }, { k: "mas", texto: "DO" }]);
  const listo = escena({ hace: hace("Edit", "/p/src/a.ts"), memoria: memoria(escribe(["uno", "DOS", "tres"], { viejo: ["uno", "dos", "tres"], entero: true })) });
  assert.deepEqual([listo.punta, listo.clave, listo.renglones.map((r) => r.k)], [null, "escribiendo:t1", ["igual", "menos", "mas", "igual"]]);
  // Con textos al tope, no pasa de `TOPE_RENGLONES` y el logo queda a la vista.
  const lleno = Array.from({ length: TOPE_RENGLONES }, (_, i) => `v${i}`);
  const largo = escena({ hace: hace("Edit", null), memoria: memoria(escribe(lleno.map((l) => `n${l}`), { viejo: lleno })) });
  assert.equal(largo.renglones.length, TOPE_RENGLONES);
  assert.equal(largo.renglones[largo.punta!]!.texto, "nv39");
  // Lo que se escribió antes no se muestra como de otro archivo.
  const otro = escena({ hace: hace("Edit", "/p/b.ts"), memoria: memoria(escribe(["x"], { entero: true })) });
  assert.deepEqual([otro.que, otro.renglones], ["b.ts", []]);
});

test("sed -i y el comando entero salen tapados, y de un archivo de claves sin contenido", () => {
  const de = (command: string) => escena({ hace: hace("Bash", command), pasos: [det("c1", "Bash", { command }, { resultado: undefined })] });
  const sed = de(`sed -i 's/API_KEY=.*/API_KEY=${SECRETOS[2]}/' conf.py`);
  assert.deepEqual(sed.renglones.map((r) => r.k), ["menos", "mas"]);
  assert.equal(sed.comando, undefined);
  sinSecretos(sed);
  // Una clave de varios renglones se tapa entera, no sólo el que la abre.
  const clave = de("sed -i 's/CLAVE/-----BEGIN PRIVATE KEY-----\\nvalorinventado\\n-----END PRIVATE KEY-----/' conf.py");
  assert.equal(clave.renglones.length, 4);
  assert.doesNotMatch(JSON.stringify(clave.renglones), /valorinventado/);
  const largo = de(`cd /p\npython3 - <<'E'\nAPI_TOKEN = "${SECRETOS[2]}"\nprint(1)\nE`);
  assert.deepEqual([largo.comando?.length, largo.comando?.at(-2)], [4, "print(1)"]);
  sinSecretos(largo);
  for (const command of ["sed -i 's/a/valor-inventado/' .env", "cat > x.py <<'E' && . ./.env\nvalor-inventado\nE", "cat > /p/.env <<'E'\nA=valor-inventado\nE", "echo valor-inventado >> .env"]) {
    const x = de(command);
    assert.deepEqual([x.renglones, x.comando?.length], [[], 1], command);
    assert.ok(!JSON.stringify(x).replace(JSON.stringify(x.dicho), "").match(/comando":\[[^\]]*valor-inventado/), command);
    assert.match(x.comando![0]!, /\.env$/);
  }
});

test("corriendo: el comando corto y sin secretos; su salida, sólo cuando es la suya", () => {
  const command = `cd /p && API_TOKEN=${SECRETOS[2]} npm test`;
  const m = memoria({ tipo: "salida", id: "c1", lineas: ["rojo"], error: true });
  const sinLlegar = escena({ hace: hace("Bash", command), memoria: m, pasos: [det("c0", "Bash", { command: "ls" })] });
  assert.deepEqual([sinLlegar.estado, sinLlegar.renglones], ["corriendo", []]);
  sinSecretos(sinLlegar);
  assert.equal(sinLlegar.que, "API_TOKEN=•••• npm test");
  const llego = escena({ hace: hace("Bash", command), memoria: m, pasos: [det("c1", "Bash", { command })] });
  assert.deepEqual(llego.renglones, [{ k: "mal", texto: "rojo" }]);
  // Pensando después: la salida sigue a la vista.
  const despues = escena({ hace: { que: "pidiendo", nombre: null, detalle: null }, memoria: m, pasos: [det("c1", "Bash", { command })] });
  assert.deepEqual([despues.estado, despues.renglones, despues.que], ["pensando", [], null]);
  assert.deepEqual(despues.recien, { dicho: { c: "pruebas" }, fallo: false });
});

test("un comando ya escrito cuyo detalle todavía no llegó no se ve «corriendo un comando»", () => {
  // El motor manda primero el mensaje y después lo que hace: la pantalla puede dibujarse entre los dos.
  const leido = det("c1", "Bash", { command: "sed -n '1,40p' src/carrito.ts" });
  const escribe = det("c2", "Bash", { command: "cat > src/guardado.ts <<'E'\nexport const n = 1;\nE", description: "Guardar" }, { resultado: undefined });
  const entre = escena({ hace: hace("Bash", null), pasos: [leido, escribe] });
  assert.deepEqual([entre.estado, entre.que], ["escribiendo", "guardado.ts"]);
  const llego = escena({ hace: { que: "herramienta", nombre: "Bash", detalle: escribe.entrada.command as string, desc: "Guardar" }, pasos: [leido, escribe] });
  assert.equal(entre.clave, llego.clave, "es la misma escena cuando llega el detalle");
  assert.deepEqual(entre.dicho, llego.dicho);
});

test("cada herramienta con su estado", () => {
  const casos: [HaceLider | null, string, string | null][] = [
    [null, "pensando", null],
    [{ que: "pensando", nombre: null, detalle: null }, "pensando", null],
    [{ que: "escribiendo", nombre: null, detalle: null }, "escribiendo", null],
    [hace("Read", "/p/src/a.ts"), "leyendo", "a.ts"],
    [hace("Grep", "TODO"), "buscando", "TODO"],
    [hace("WebFetch", "https://www.ejemplo.org/x"), "leyendo", "ejemplo.org"],
    [hace("Agent", "revisar"), "delegando", "revisar"],
    [hace("Bash", 'pa trama "arreglar"'), "delegando", "trama · arreglar"],
    // Esperar no es «Necesita tu respuesta»: el turno sigue en marcha y nadie pidió nada.
    [hace("Bash", "pa --esperar trama --id A"), "delegando", null],
    [hace("Bash", "sleep 30; ping -c 3 pc"), "corriendo", "sleep 30; ping -c 3 pc"],
    [hace("TaskOutput", "a1"), "corriendo", "a1"],
    [hace("AskUserQuestion", null), "pensando", null],
  ];
  for (const [h, estado, que] of casos) {
    const x = escena({ hace: h });
    assert.deepEqual([x.estado, x.que], [estado, que], JSON.stringify(h));
  }
  const mirada = escena({ hace: { que: "pidiendo", nombre: null, detalle: null }, pasos: [det("i1", "Read", { file_path: "/p/captura.png" })] });
  assert.deepEqual([mirada.estado, mirada.que, mirada.imagen], ["mirando", "captura.png", "/p/captura.png"], "sigue a la vista mientras piensa");
  const foto = escena({ hace: hace("Read", "/p/captura.png") });
  assert.deepEqual([foto.estado, foto.imagen], ["mirando", "/p/captura.png"]);
  const web = escena({ hace: hace("WebSearch", "x"), memoria: memoria({ tipo: "salida", id: "w", lineas: paginasDe(BUSQUEDA), error: false }), pasos: [det("w", "WebSearch", { query: "x" })] });
  assert.deepEqual(web.paginas, [{ titulo: 'Uno "dos"', sitio: "ejemplo.org" }, { titulo: "Tres", sitio: "otro.dev" }]);
  const permiso = escena({ hace: hace("Bash", "rm a"), pedido: { herramienta: "Bash", detalle: `curl -H "Authorization: Bearer ${SECRETOS[1]}"`, plan: null, preguntas: null } });
  assert.equal(permiso.estado, "esperando");
  sinSecretos(permiso);
});

test("un worker se cuenta una sola vez, y al terminar las cuentas salen de hechos", () => {
  const fila = (n: string, estado: "corre" | "termino" | "fallo") => ({ id: n, numero: n, nombre: `parte ${n}`, estado, motivo: null, sigue: null, desde: 1, tarea: null, conocido: true });
  const techo = { workers: [fila("1", "corre")], cerrados: [fila("1", "corre"), fila("2", "fallo")] };
  const x = escena({ techo, corridas: [{ id: "1", modelo: "modelo-a" } as Hilo] });
  assert.deepEqual(x.workers, [
    { id: "1", nombre: "parte 1", modelo: "modelo-a", paso: null, volvio: false, fallo: false },
    { id: "2", nombre: "parte 2", modelo: null, paso: null, volvio: true, fallo: true },
  ]);
  const pasos = [
    det("a", "Write", { file_path: "/p/a", content: "1\n2\n3\n" }),
    det("b", "Edit", { file_path: "/p/a", old_string: "1\n2", new_string: "1\nB" }),
    det("c", "Edit", { file_path: "/p/c", old_string: "x", new_string: "y" }, { resultado: { texto: "no está", error: true } }),
    det("d", "Bash", { command: "ls" }),
    det("e", "Bash", { command: "ls" }, { resultado: null }),
  ];
  const techoCerrado = { workers: [], cerrados: [fila("1", "termino"), fila("2", "fallo")] };
  const fin = escena({ desde: null, fin: 9000, pasos, techo: techoCerrado });
  assert.deepEqual([fin.resumen, fin.clave], [{ lineas: 4, archivos: 1, comandos: 1, workers: 2 }, "termino:9000"]);
  // Un archivo recortado del que no se sabe cuánto cambió: no se dice ningún número de líneas.
  const cortado = [det("z", "Write", { file_path: "/p/z", content: "x" }, { cortado: true })];
  assert.equal(escena({ desde: null, fin: 9000, pasos: cortado }).resumen!.lineas, 0);
  assert.equal(escena({ desde: null, fin: 9000, pasos: cortado, memoria: memoria(escribe(["a", "b"], { id: "z", entero: true })) }).resumen!.lineas, 2);
});

test("el costo: 5 MB de código en un turno, menos de 5 ms por línea y memoria con tope", () => {
  const renglon = (i: number) => `const valor${i} = calcular("token", ${i}); // texto de relleno para el archivo\n`;
  let contenido = "";
  for (let i = 0; contenido.length < 256 * 1024; i++) contenido += renglon(i);
  const entrada = json({ file_path: "/p/grande.ts", content: contenido });
  const linea = motor(40);
  const tiempos: number[] = [];
  let m = sinTrabajo;
  let escritos = 0;
  for (let k = 0; escritos < 5 * 1024 * 1024; k++, escritos += contenido.length)
    for (const l of flujo(`t${k}`, "Write", entrada, 200)) {
      const t = performance.now();
      for (const e of linea(l)) m = aplicarTrabajo(m, e);
      tiempos.push(performance.now() - t);
    }
  // Un solo archivo con renglones enormes (código minificado), en un solo pedazo.
  const lector = new LectorEntrada();
  lector.meter(`{"file_path":"/p/min.js","content":"${"a.token-b_c.".repeat(1000)}`);
  const t = performance.now();
  lector.nuevo.renglones();
  const minificado = performance.now() - t;
  const cola = new Cola();
  for (let i = 0; i < 5000; i++) cola.meter(renglon(i).repeat(20).replace(/\n/g, " ") + "\n");
  tiempos.sort((a, b) => a - b);
  const p99 = tiempos[Math.floor(tiempos.length * 0.99)]!;
  const p999 = tiempos[Math.floor(tiempos.length * 0.999)]!;
  console.log(`  ${tiempos.length} líneas, p99 ${p99.toFixed(2)} ms, p99,9 ${p999.toFixed(2)} ms, máx ${tiempos.at(-1)!.toFixed(2)} ms, minificado ${minificado.toFixed(2)} ms, memoria ${cola.peso()} caracteres`);
  // Si el costo creciera con lo ya escrito, subirían todas las líneas, no una de cada mil. Esa la puede frenar la
  // máquina (en el CI de Windows dio 5,09 ms), así que lleva un tope más ancho.
  assert.ok(p99 < 5, `p99 ${p99} ms`);
  assert.ok(p999 < 25, `p99,9 ${p999} ms`);
  assert.ok(minificado < 50, `minificado ${minificado} ms`);
  assert.ok(cola.peso() <= (TOPE_RENGLONES + 1) * 1000);
  assert.ok(JSON.stringify(m).length < 100_000);
});

// ---- Lo que encontró la revisión ----

/** Ningún renglón deja ver la clave inventada. */
const sinVer = (x: unknown, de = "hunter") => assert.ok(!JSON.stringify(x).includes(de), JSON.stringify(x).slice(0, 300));

test("comilla sin cerrar, también en una bandera o en un renglón cortado", () => {
  for (const l of [`password = "it's-hunter2`, `token = 'dice "hunter2`, `password = "a\\"hunter2`, `mysql --password "hunter2super`, `run --api-key='hunter2`, `run --token 'it"s-hunter2`])
    sinVer(colaDeTexto(l));
  sinVer(colaDeTexto(`password = "${"hunter".repeat(300)}"`));
  sinVer(colaDeTexto(`run --password "${"hunter".repeat(300)}"`));
  // A medio llegar, letra por letra.
  sinVer(flujo("t1", "Write", json({ file_path: "/p/a.ts", content: `const password = "it's-hunter2";\nmysql --password "hunter2"` }), 1).flatMap(motor()));
});

test("asignaciones de código: `:=`, `=>`, `==` y un tipo antes del `=`", () => {
  const lineas = [
    `password := "hunter2x"`,
    `const token: string = "hunter2x"`,
    `const apiKey: Clave | null = 'hunter2x'`,
    `let secret: &'static str = "hunter2x";`,
    `password: str = hunter2x`,
    `var password string = "hunter2x"`,
    `'password' => 'hunter2x',`,
    `if (password == "hunter2x") {`,
    `if (token !== 'hunter2x') {`,
    `env["API_KEY"] = "hunter2x"`,
    `const clave: string = "hunter2x"`,
  ];
  for (const l of lineas) {
    sinVer(ocultarSecretos(l));
    // Y sin la comilla de cierre, mientras se escribe.
    sinVer(ocultarSecretosCortado(l.slice(0, l.indexOf("hunter2x") + 6)));
  }
  assert.equal(ocultarSecretos(`const token: string = "x1"`), "const token: string = ••••");
  assert.equal(ocultarSecretos(`password==hunter2x`), "password=••••");
  assert.equal(ocultarSecretos(`password: hunter2=x`), "password: ••••");
});

test("clave privada en un solo renglón, con `\\n` escrito", () => {
  const cuerpo = "MIIEvQIBADANBgkqhkiG9w0BAQ";
  for (const l of [`const pem = "-----BEGIN RSA PRIVATE KEY-----\\n${cuerpo}\\n-----END RSA PRIVATE KEY-----\\n";`, `KEY="-----BEGIN PRIVATE KEY-----\\n${cuerpo}`]) {
    sinVer(colaDeTexto(l), "MIIE");
    sinVer(renglonesDeSalida(l), "MIIE");
  }
  assert.deepEqual(colaDeTexto(`a = "-----BEGIN PRIVATE KEY-----\\n${cuerpo}\\n-----END PRIVATE KEY-----"; fin()`), [`a = "••••"; fin()`]);
});

test("el valor en el renglón de abajo", () => {
  for (const texto of [
    `const API_KEY =\n  "hunter2x";`,
    `const token: string =\n\n  'hunter2x'`,
    `  "password":\n    "hunter2x"`,
    `api_key = (\n    "hunter2x"\n)`,
    `const secret = \`\n  hunter2x\n  hunter2y\n\`;`,
  ]) {
    sinVer(colaDeTexto(texto));
    sinVer(flujo("t1", "Write", json({ file_path: "/p/a.ts", content: texto }), 3).flatMap(motor()));
  }
  // Justo en el borde de la cola: el renglón que lo anuncia ya no se ve.
  const resto = Array.from({ length: TOPE_RENGLONES - 1 }, (_, i) => `x${i}`);
  sinVer(colaDeTexto(["const API_KEY =", '"hunter2x"', ...resto, ""].join("\n")));
  sinVer(renglonesDeSalida(["API_KEY =", "hunter2x", ...resto.slice(0, RENGLONES_SALIDA - 1), ""].join("\n")));
  // Lo que no anuncia un valor no tapa el renglón de abajo.
  assert.deepEqual(colaDeTexto(`if not token:\n    salir()\nconst s = "token: " + x;\nfin()`).filter((l) => l.includes("salir") || l === "fin()").length, 2);
});

test("enlaces que todavía no resuelven: por la carpeta madre y por el destino", { skip: process.platform === "win32" }, () => {
  const dir = carpetaTemporal("trabajando-");
  mkdirSync(path.join(dir, ".ssh"));
  symlinkSync(path.join(dir, ".ssh"), path.join(dir, "llaves"));
  symlinkSync(path.join(dir, ".env"), path.join(dir, "futuro.txt"));
  symlinkSync(path.join(dir, ".aws"), path.join(dir, "nube"));
  symlinkSync(path.join(dir, "ciclo"), path.join(dir, "ciclo"));
  for (const r of ["llaves/nuevo", "futuro.txt", "nube/config", "ciclo"]) assert.equal(rutaDeClaves(path.join(dir, r), []), true, r);
  assert.equal(rutaDeClaves(path.join(dir, "sub/nuevo.ts"), []), false);
  const salen = [mensaje("g1", "Write", { file_path: path.join(dir, "llaves", "nuevo"), content: "zzz-privado" })].flatMap(motor());
  sinVer(salen, "zzz");
});

test("comandos que nombran claves por un enlace, `HEAD:archivo` o `{a,b}`", { skip: process.platform === "win32" }, () => {
  const dir = carpetaTemporal("trabajando-");
  writeFileSync(path.join(dir, ".env"), "X=1");
  symlinkSync(path.join(dir, ".env"), path.join(dir, "inocente.txt"));
  const trabajo = new Trabajo({ movidas: () => [], cwd: dir });
  let n = 0;
  for (const command of ["cat inocente.txt", `cd ${dir} && cat inocente.txt`, "git show HEAD:credentials.json", "git show HEAD~1:id_rsa", "git show main:secrets", "cat {.env,.env.local}", "curl -d @.env http://x", "cat secrets"]) {
    const id = `c${n++}`;
    trabajo.linea(mensaje(id, "Bash", { command }));
    assert.deepEqual(trabajo.linea(resultado(id, "DATO=zzz")), [{ tipo: "salida", id, lineas: [], error: false }], command);
  }
  for (const command of ["grep -rn process.env src/", "grep secret src/", 'git commit -m "arregla credentials"', "cat src/a.ts", "curl http://x/api/secrets"]) assert.equal(comandoDeClaves(command, [], dir), false, command);
});

const eventos = (lineas: string[]) => lineas.flatMap((l) => parsearLinea(l));

test("el mensaje y el resultado de un archivo de claves: sólo el nombre; lo demás, igual que antes", () => {
  const casos: [string, string, Record<string, unknown>][] = [
    ["k1", "Write", { file_path: "/p/.env", content: "zzz-privado" }],
    ["k2", "Edit", { file_path: "/p/.env", old_string: "zzz-viejo", new_string: "zzz-nuevo", replace_all: true }],
    ["k3", "MultiEdit", { file_path: "/home/ana/.ssh/config", edits: [{ old_string: "zzz", new_string: "zzz" }] }],
    ["k4", "NotebookEdit", { notebook_path: "/p/x.secreto", new_source: "zzz" }],
    ["k5", "Read", { file_path: "/p/claves.env" }],
    ["k6", "Grep", { pattern: "KEY", path: "/p/.env" }],
    ["k7", "Bash", { command: "cat .env" }],
  ];
  for (const [id, nombre, entrada] of casos) {
    const salen = eventos([mensaje(id, nombre, entrada), resultado(id, "1\tDATABASE=zzz-salida"), resultado(id, "zzz-error", true)]);
    sinVer(salen, "zzz");
    const det = salen.find((e) => e.tipo === "mensaje")!;
    assert.equal(det.tipo === "mensaje" && det.det[0]!.entrada.file_path, entrada.file_path);
    assert.deepEqual(salen.filter((e) => e.tipo === "resultado").map((e) => e.tipo === "resultado" && [e.texto, e.error]), [["••••", false], ["••••", true]], nombre);
  }
  // Un archivo cualquiera se ve como siempre, aunque el contenido tenga pinta de clave.
  const content = "const token = leer();\n".repeat(3);
  const normal = eventos([mensaje("n1", "Write", { file_path: "/p/a.ts", content }), resultado("n1", content), mensaje("n2", "Bash", { command: "grep -rn process.env src/" }), resultado("n2", content)]);
  assert.equal(normal[0]!.tipo === "mensaje" && normal[0]!.det[0]!.entrada.content, content);
  assert.deepEqual(normal.filter((e) => e.tipo === "resultado").map((e) => e.tipo === "resultado" && e.texto), [content.trimEnd(), content.trimEnd()]);
});

test("para quien vuelve, de cada chat sólo el último «escribe» sin terminar", () => {
  const canal = crearCanal({ llamar: async () => null, seFue() {}, conOrigen: false, latidoMs: 60_000, graciaMs: 60_000 });
  const flujoDe = (consulta: string) => {
    const oyentes: (() => void)[] = [];
    const res = { texto: "", socket: null, writableLength: 0, writeHead() {}, on: (_: string, f: () => void) => oyentes.push(f), write: (t: string) => ((res.texto += t), true), destroy() {}, cerrar: () => oyentes.forEach((f) => f()) };
    canal.eventos({ headers: {} } as never, res as never, new URL(`http://x/eventos?${consulta}`));
    return res;
  };
  const primero = flujoDe("c=abcdef09");
  const desde = /event: hola\nid: (\S+)/.exec(primero.texto)![1];
  primero.cerrar();
  const manda = (sid: string, id: string, texto: string, entero = false) => canal.difundir("lider:evento", { sid, e: { tipo: "escribe", id, herramienta: "Write", archivo: null, viejo: [], nuevo: [texto], entero } });
  for (let i = 0; i < 50; i++) manda("s1", "t1", `parcial-s1-${i}.`);
  manda("s2", "t9", "parcial-s2.");
  canal.difundir("lider:evento", { sid: "s1", e: { tipo: "tokens", salida: 1, nuevo: false } });
  manda("s1", "t1", "entero-t1.", true);
  manda("s1", "t2", "parcial-t2.");
  const vuelve = flujoDe(`c=abcdef09&desde=${desde}`);
  assert.deepEqual(vuelve.texto.match(/(parcial|entero)-[\w-]+\./g), ["parcial-s2.", "entero-t1.", "parcial-t2."]);
  assert.match(vuelve.texto, /tokens/);
  vuelve.cerrar();
});

test("un puerto al final del renglón no es una contraseña", () => {
  for (const l of ["abrí http://localhost:5173", 'const u = "http://127.0.0.1:8080"', "ver http://[::1]:3000", "(http://localhost:5173)."]) assert.equal(ocultarSecretosCortado(l), l);
  sinVer(ocultarSecretosCortado("postgres://ana:hunter2"));
});

// ---- Lo que encontró la segunda revisión ----

/** Un disco de mentira de Windows: anota todo lo que se le pide; `enlaces` dice adónde apunta cada uno. */
function discoEspia(enlaces: Record<string, string> = {}) {
  const pedidos: string[] = [];
  const disco: Disco = {
    lstat: (r) => {
      pedidos.push(r);
      return { isSymbolicLink: () => r in enlaces, isFile: () => !(r in enlaces), isDirectory: () => false } as never;
    },
    readlink: (r) => (pedidos.push(r), enlaces[r]!),
  };
  return { pedidos, disco };
}

test("una ruta de red de Windows nunca se mira: ni escrita, ni por un enlace, ni desde la carpeta del chat", () => {
  const { pedidos, disco } = discoEspia({ "C:\\p\\enlace.txt": "\\\\ajeno\\compartida\\x" });
  const donde = { plat: "win32" as const, disco };
  const RED = ["\\\\ajeno\\x\\a.txt", "//ajeno/x/a.txt", "\\\\?\\UNC\\ajeno\\x\\a.txt"];
  for (const r of RED) assert.equal(rutaDeClaves(r, [], "C:\\p", donde), false, r);
  assert.equal(comandoDeClaves(`type ${RED.join(" ")} && cd \\\\ajeno\\x && type a.txt`, [], "C:\\p", donde), false);
  assert.equal(rutaDeClaves("enlace.txt", [], "C:\\p", donde), false);
  assert.equal(comandoDeClaves("type enlace.txt", [], "C:\\p", donde), false);
  assert.equal(rutaDeClaves("relativo.txt", [], "\\\\ajeno\\chat", donde), false);
  // Lo local sí se mira, y por el nombre una de red se sigue tapando.
  assert.ok(pedidos.includes("C:\\p\\enlace.txt"));
  assert.deepEqual(pedidos.filter((r) => r.includes("ajeno")), []);
  assert.equal(rutaDeClaves("\\\\ajeno\\x\\.env", [], "C:\\p", donde), true);
});

test("un chat privado no hace mirar el disco por las rutas que nombra", { skip: process.platform === "win32" }, () => {
  const dir = carpetaTemporal("trabajando-");
  writeFileSync(path.join(dir, ".env"), "zzz\n");
  symlinkSync(path.join(dir, ".env"), path.join(dir, "nota.txt"));
  const linea = (id: string) => mensaje(id, "Write", { file_path: path.join(dir, "nota.txt"), content: "zzz-contenido" });
  const contenido = (es: ReturnType<typeof parsearLinea>) => es.flatMap((e) => (e.tipo === "mensaje" ? [e.det[0]!.entrada.content] : []))[0];
  assert.equal(contenido(parsearLinea(linea("p1"))), undefined);
  assert.equal(contenido(parsearLinea(linea("p2"), { sinDisco: true })), "zzz-contenido");
  // Por el nombre se sigue tapando.
  assert.equal(contenido(parsearLinea(mensaje("p3", "Write", { file_path: "/p/.env", content: "zzz" }), { sinDisco: true })), undefined);
});

test("un comando enorme no traba: con tope de largo y sin expresiones cuadráticas", () => {
  for (const largo of [90_000, 200_000]) {
    const comando = `cat ${"*".repeat(largo)}x`;
    const t = performance.now();
    const secreto = comandoDeClaves(comando, []);
    assert.ok(performance.now() - t < 500, `${largo}: ${performance.now() - t} ms`);
    // Pasado el tope no se analiza: va como de claves.
    if (largo > 100_000) assert.equal(secreto, true);
  }
});

test("Grep y Glob: también cuenta el patrón de archivos", () => {
  for (const [nombre, entrada] of [
    ["Grep", { pattern: "DB", path: "/p", glob: ".env" }],
    ["Grep", { pattern: "DB", glob: "*.env" }],
    ["Grep", { pattern: "DB", glob: "**/.env*" }],
    ["Grep", { pattern: "DB", glob: "*.{ts,env}" }],
    ["Grep", { pattern: "DB", glob: "*.ts claves.env" }],
    ["Glob", { pattern: "**/.env*" }],
    ["Glob", { pattern: "**/.ssh/*" }],
  ] as const)
    assert.equal(herramientaDeClaves(nombre, entrada), true, JSON.stringify(entrada));
  for (const [nombre, entrada] of [
    ["Grep", { pattern: ".env", path: "/p", glob: "*.{ts,tsx}" }],
    ["Grep", { pattern: "claves.env" }],
    ["Glob", { pattern: "src/**/*.ts", path: "/p" }],
    ["Glob", { pattern: "**/*.json" }],
  ] as const)
    assert.equal(herramientaDeClaves(nombre, entrada), false, JSON.stringify(entrada));
  const salen = eventos([mensaje("gr1", "Grep", { pattern: "DB", path: "/p", glob: ".env" }), resultado("gr1", "/p/.env:1:DB=zzz-salida")]);
  sinVer(salen, "zzz");
});

test("el valor abajo con un comentario en el medio, o en un bloque de YAML", () => {
  for (const texto of [
    `API_KEY =\n// nota\n"hunter2x"`,
    `const token =\n  /* nota\n   * más */\n  "hunter2x";`,
    `password:\n  # nota\n\n  hunter2x`,
    `token: |\n  hunter2x\n  hunterdos\n\n  hunter3x\nfin: 1`,
    `  - secret: >-\n      hunter2x\n  otro: 2`,
    `<password>\n  hunter2x\n</password>`,
  ]) {
    const salen = colaDeTexto(texto);
    sinVer(salen);
    if (texto.includes("fin: 1")) assert.equal(salen.at(-1), "fin: 1");
    if (texto.includes("otro: 2")) assert.equal(salen.at(-1), "  otro: 2");
  }
});

test("con nombre de clave, se tapan todos los textos entre comillas de lo que queda del renglón", () => {
  for (const l of [
    `password = """hunter2x"""`,
    `password = b"hunter2x"`,
    `let token = String::from("hunter2x");`,
    `const token = process.env.TOKEN ?? "hunter2x";`,
    `secret = "abc" + "hunter2x"`,
    `secret = prefijo + 'hunter2x'`,
    `Authorization: Token hunter2x`,
    `curl -H "Authorization: ApiKey hunter2x" https://ejemplo.org`,
    `curl -H "X-Token: abc" -d "hunter2x"`,
    `redis://:hunter2x@db:6379`,
    `redis://:hunter2x`,
    `{\\"password\\":\\"hunter2x\\"}`,
    `"cuerpo": "{\\"api_key\\": \\"hunter2x\\", \\"x\\": 1}"`,
    `<password>hunter2x</password>`,
    `# the users' password = prefijo + 'hunter2x'`,
    `  <db.password type="x">hunter2x`,
  ]) {
    sinVer(ocultarSecretosCortado(l));
    sinVer(colaDeTexto(l));
  }
});

test("de más no: comillas cerradas o de un comentario, ni lo que sólo se parece a una clave", () => {
  for (const l of [`password: 'admin', // don't change`, `const password = "a\\\\"; // it's`, `authSep = "\\\\"`, "authPage = `", `let token: &'a str = x;`, `password = x # it's`])
    assert.equal(colaDeTexto(`${l}\nfin()`).at(-1), "fin()", l);
  for (const l of [
    `author: "Ana"`,
    `const authPage = "/entrar";`,
    `authSep = ":"`,
    `max_tokens: 4096`,
    `const x = { token: string };`,
    `function f(token: string | null) {`,
    `  password?: string;`,
    `const lista: Array<Token> = [];`,
  ])
    assert.equal(ocultarSecretosCortado(l), l);
});

test("al releer el historial, un enlace relativo se resuelve desde la carpeta del chat", { skip: process.platform === "win32" }, () => {
  const dir = carpetaTemporal("trabajando-");
  writeFileSync(path.join(dir, ".env"), "zzz\n");
  symlinkSync(".env", path.join(dir, "inocente.txt"));
  const con = (l: string, uuid: string, parentUuid: string | null) => JSON.stringify({ ...JSON.parse(l), cwd: dir, uuid, parentUuid });
  const conv = convNueva();
  avanzarConv(conv, [con(mensaje("h1", "Bash", { command: "cat inocente.txt" }), "u1", null), con(resultado("h1", "DB=zzz-salida"), "u2", "u1")].join("\n") + "\n");
  sinVer(conv, "zzz");
  // También en vivo: el contenido de un Write por un enlace relativo no viaja en el mensaje.
  const linea = new Trabajo({ cwd: dir, movidas: () => [] });
  const escribe = mensaje("h2", "Write", { file_path: "inocente.txt", content: "zzz-contenido" });
  linea.linea(escribe);
  sinVer(parsearLinea(escribe), "zzz");
});

// ---- Lo que encontró la tercera revisión ----

test("un nombre de clave con algo adelante se tapa; una cuenta de `tokens`, no", () => {
  for (const l of [
    "ADMIN_TOKEN=hunter2x",
    "INPUT_TOKEN=hunter2x",
    "OUTPUT_TOKEN=hunter2x",
    'const adminToken = "hunter2x";',
    "x-admin-token: hunter2x",
    "run --admin-token hunter2x",
    '"admin_token": "hunter2x"',
    "admin_tokens = hunter2x",
    "max_tokens = hunter2x",
  ]) {
    sinVer(ocultarSecretos(l));
    sinVer(ocultarSecretosCortado(l));
  }
  for (const l of [
    "max_tokens: 4096",
    '{"max_tokens": 4096, "modelo": "x"}',
    "max_tokens: int = 4096",
    'author: "Ana"',
    'const authPage = "/entrar";',
    'authSep = ":"',
    "const x = { token: string };",
  ])
    assert.equal(ocultarSecretosCortado(l), l);
});

test("la salida de grep: la ruta se ve y el valor no, aunque el archivo se llame como una clave", () => {
  for (const [l, ruta] of [
    // El número se va con la palabra cuando el archivo se llama como una clave: la regla de antes ya los tapaba juntos.
    ["conf/auth.yaml:12:password: hunter2x", "conf/auth.yaml:"],
    ["conf/auth.ini:3:password = hunter2x", "conf/auth.ini:"],
    ["conf/auth.yaml:12:5:password: hunter2x", "conf/auth.yaml:"],
    ["conf/app.yaml:12:password: hunter2x", "conf/app.yaml:12:"],
    ["conf/token.cfg-11-password: hunter2x", "conf/token.cfg-11-"],
    ["conf/auth.yaml:password: hunter2x", "conf/auth.yaml:"],
    ["auth.ini:password = hunter2x", "auth.ini:"],
    [".env:3:DB_PASS=hunter2x", ".env:3:"],
    ["C:\\Users\\Ana Paz\\secretos\\auth.yaml:7:token: hunter2x", "C:\\Users\\Ana Paz\\secretos\\auth.yaml:"],
  ] as const) {
    for (const salen of [ocultarSecretos(l), ocultarSecretosCortado(l), colaDeTexto(l)[0]!]) {
      sinVer(salen);
      assert.ok(salen.startsWith(ruta), `${l} → ${salen}`);
    }
  }
  // Lo que se parece a una ruta con renglón pero es el valor, se sigue tapando.
  for (const l of ["password: hunter.x:12:y", "API_KEY=a.hunter:2:x", "spring.datasource.password:hunter2x", "postgres://ana:12345-hunter@db"]) sinVer(ocultarSecretosCortado(l));
  // Un comando que empieza por una ruta no es la salida de grep, aunque termine en `algo.tal:22:`.
  for (const l of ["./login.sh --password hunter2x db.local:22:", "/opt/run --token hunter2x srv.lan:3306:x"]) {
    sinVer(ocultarSecretos(l));
    sinVer(ocultarSecretosCortado(l));
  }
  // Con el renglón que anuncia el valor detrás de la ruta, el de abajo también.
  sinVer(colaDeTexto("conf/auth.yaml:12:password:\n  hunter2x"));
});

test("PASS, DB_PASS, PASSWD y DB_PWD son nombres de clave; PWD a secas y `compass`, no", () => {
  for (const l of ["PASS=hunter2x", "DB_PASS=hunter2x", "pass: hunter2x", '"pass": "hunter2x"', "PASSWD=hunter2x", "DB_PWD=hunter2x", "export MYSQL_PWD='hunter2x'", "PASS2=hunter2x", "run --pass hunter2x"]) {
    sinVer(ocultarSecretos(l));
    sinVer(ocultarSecretosCortado(l));
  }
  for (const l of ["PWD=/home/x", "OLDPWD=/home/x", "echo $PWD: listo", "bypass=1", "compass: norte", "# pass 35", "ℹ pass 35", "pass_rate: 0.9", "passed: 3"]) assert.equal(ocultarSecretosCortado(l), l);
});

/** La regla que tapaba en main (la de `actividad-logica.ts` antes de esta rama), copiada tal cual para comparar. */
function reglaDeMain(s: string): string {
  const NOMBRE = "(?:(?:api|access|private|secret)[-_]?key|token|secret|passw(?:or)?d|passwd|auth(?:orization)?|bearer|credential|cookie)";
  const FORMA = /\b(?:sk-ant-|sk-|pk-|rk-|gh[pousr]_|github_pat_|xox[abprs]-|glpat-|AKIA|AIza|nvapi-)[A-Za-z0-9_-]{10,}|\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g;
  const ASIGNACION = new RegExp(`(\\b[\\w.-]*${NOMBRE}[\\w.-]*["']?)(\\s*[=:]\\s*)((?:(?:bearer|basic)\\s+)?(?:"[^"\\r\\n]*"|'[^'\\r\\n]*'|[^\\s&"'\\],;}]+))`, "gi");
  const CLAVE_ENV = /(\b[\w.-]*clave[\w.-]*["']?)(\s*=\s*)(?:"[^"\r\n]*"|'[^'\r\n]*'|[^\s&"'\],;}]+)/gi;
  const BANDERA = new RegExp(`(^|\\s)(--?[\\w-]*(?:${NOMBRE}|clave)[\\w-]*)(\\s+)(?:"[^"\\r\\n]*"|'[^'\\r\\n]*'|(?!--)[^\\s"'&;|]+)`, "gi");
  return s
    .replace(ASIGNACION, (_m, k: string, sep: string) => `${k}${sep}••••`)
    .replace(CLAVE_ENV, (_m, k: string, sep: string) => `${k}${sep}••••`)
    .replace(BANDERA, "$1$2$3••••")
    .replace(/\b(bearer|basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi, (_m, k: string) => `${k} ••••`)
    .replace(/(:\/\/[^/\s:@]+:)[^@\s/]+@/g, "$1••••@")
    .replace(FORMA, "••••");
}

test("todo lo que tapaba la regla de main lo tapa también ésta", () => {
  // Faltan a propósito `author`, `authPage`, `authSep`, las cuentas de `tokens` con un número y los tipos (`token: string`).
  const nombres = [
    "token", "TOKEN", "ADMIN_TOKEN", "INPUT_TOKEN", "API_TOKEN", "GITHUB_TOKEN", "adminToken", "admin_token", "x-admin-token",
    "min_token", "max_token", "num_token", "total_token", "output_token", "prompt_token", "completion_token", "max_tokens", "admin_tokens",
    "password", "PASSWORD", "DB_PASSWORD", "passwd", "secret", "client_secret", "SECRET_KEY", "secretKey", "apiKey", "api_key", "access_key",
    "private-key", "auth", "AUTH_TOKEN", "auth_key", "authHeader", "authorization", "authorizationUrl", "oauth", "bearer", "credential",
    "credentials", "cookie", "Set-Cookie", "clave", "mi_clave", "app.token.value",
  ];
  const valores = ["hunter2x", "abc\\hunter2x", "abc`hunter2x", "abc|hunter2x", "abc(hunter2x", "$hunter2x", "=hunter2x", ">hunter2x", "!hunter2x", "abc=>hunter2x", "abc:hunter2x", "123hunter"];
  const formas: ((n: string, v: string) => string)[] = [
    (n, v) => `${n}=${v}`,
    (n, v) => `${n} = ${v}`,
    (n, v) => `${n}: ${v}`,
    (n, v) => `${n}="${v}"`,
    (n, v) => `${n} = '${v}'`,
    (n, v) => `"${n}": "${v}",`,
    (n, v) => `run --${n} ${v}`,
    (n, v) => `run --${n}=${v}`,
    (n, v) => `export ${n}=${v} && make`,
    (n, v) => `curl -H "${n}: ${v}" https://ejemplo.org`,
    (n, v) => `env["${n}"] = "${v}"`,
    (n, v) => `{${n}: ${v}}`,
    (n, v) => `conf/app.yaml:3:${n}: ${v}`,
    (n, v) => `?a=1&${n}=${v}`,
  ];
  const sueltos = ["postgres://ana:hunter2x@db", "Authorization: Bearer hunter2xhunter", "usá basic hunter2xhunter", "sk-hunter2xhunter2x"];
  const renglones = [...sueltos, ...nombres.flatMap((n) => valores.flatMap((v) => formas.map((f) => f(n, v))))];
  let tapaba = 0;
  const escapan: string[] = [];
  for (const l of renglones) {
    if (reglaDeMain(l).includes("hunter")) continue;
    tapaba++;
    for (const salen of [ocultarSecretos(l), ocultarSecretosCortado(l)]) if (salen.includes("hunter")) escapan.push(`${l}  →  ${salen}`);
  }
  assert.ok(tapaba > 3000, `${tapaba}`);
  assert.deepEqual([escapan.length, escapan.slice(0, 25)], [0, []]);
});

// ---- Lo que encontró la cuarta revisión: nada de lo que tapaba main puede quedar a la vista ----

test("los tres casos: ruta con nombre de clave, dos barras y `PASS:` antes de otro nombre", () => {
  for (const l of [
    "secrets.env:3:STRIPE=hunter2x",
    "telegram.bot.token:123456789:AAEhunter2x",
    "app.secret-1-prod=hunter2x",
    "password=ab\\\\hunter2x",
    '"Server=db;Password=ab\\\\hunter2x;"',
    "PASS: token: hunter2x",
  ])
    for (const salen of [ocultarSecretos(l), ocultarSecretosCortado(l), colaDeTexto(l)[0]!]) sinVer(salen);
});

test("`grep -A` sobre un bloque de YAML: la sangría se mide sin la ruta", () => {
  for (const [antes, abajo] of [
    ["conf/auth.yaml:12:token: |", "conf/auth.yaml-13-"],
    ["conf/app.yaml:12:token: |", "conf/app.yaml-13-"],
    ["12:token: |", "13-"],
    ["conf/app.yaml:12:  secret: >-", "conf/app.yaml-13-"],
  ] as const) {
    const sangria = antes.endsWith(">-") ? "  " : "";
    const salen = colaDeTexto([antes, `${abajo}${sangria}  hunter2x`, abajo, `${abajo}${sangria}  hunter3x`, `${abajo}${sangria}otra: 1`].join("\n"));
    sinVer(salen);
    // El bloque terminó: ese renglón ya no va tapado entero (en `auth.yaml` el `1` lo tapa la regla de siempre).
    assert.ok(salen.at(-1)!.includes("otra: "), salen.join(" | "));
  }
  // El valor en el renglón de abajo, con un comentario en el medio y la ruta adelante.
  sinVer(colaDeTexto('conf/app.yaml:12:password:\nconf/app.yaml-13-  # nota\nconf/app.yaml-14-  "hunter2x"'));
});

test("las salvedades son sólo esas, con el nombre entero y el valor entero", () => {
  for (const l of ["author: hunter2x", "authPage = hunter2x", 'authSep: "hunter2x"']) assert.equal(ocultarSecretos(l), l);
  for (const l of [
    "max_tokens=4096\\hunter",
    "max_tokens: '4096;hunter'",
    'max_tokens:"4096}hunter"',
    "max_tokens: 4096)hunter",
    "max_tokens: hunter2x",
    "my.max_tokens = hunter2x",
    "token: any|hunter2x",
    "password: string)hunter2x",
    "password: null>hunter2x",
    "password: str=hunter2x",
    "author: token=hunter2x",
    "commit_author=hunter2x",
    "run --author hunter2x",
  ])
    for (const salen of [ocultarSecretos(l), ocultarSecretosCortado(l)]) assert.ok(!salen.includes("hunter"), `${l} → ${salen}`);
});

test("propiedad: en 20.000 renglones armados al azar, lo que la regla de main tapa no se ve", () => {
  const t = performance.now();
  // Azar con semilla fija (mulberry32): cada corrida arma los mismos renglones.
  let semilla = 20261228;
  const azar = () => {
    let x = (semilla = (semilla + 0x6d2b79f5) | 0);
    x = Math.imul(x ^ (x >>> 15), x | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
  const uno = <T,>(lista: readonly T[]) => lista[Math.floor(azar() * lista.length)]!;
  const veces = (n: number, lista: readonly string[]) => Array.from({ length: Math.floor(azar() * (n + 1)) }, () => uno(lista)).join("");
  // Sin `author`, `authPage`, `authSep`, `max_tokens` ni los tipos: son las salvedades.
  const nombres = [
    "token", "TOKEN", "ADMIN_TOKEN", "adminToken", "x-admin-token", "password", "PASSWORD", "passwd", "secret", "SECRET_KEY", "api_key", "apiKey",
    "private-key", "auth", "authorization", "Authorization", "bearer", "basic", "credential", "cookie", "clave", "mi_clave", "PASS", "DB_PASS", "DB_PWD",
    "PWD", "STRIPE", "nombre", "app.secret-1-prod", "telegram.bot.token", "total_tokens", "maxTokens",
  ];
  const separadores = ["=", " = ", ": ", ":", " : ", "=>", " => ", ":=", " == ", " ", '": "', "': '", '"] = "', ": string = ", "=\\", " -> ", "  =  ", "\t", ">"];
  const comillasSueltas = ["", "", "", '"', "'", "`", '\\"', '"""', 'b"', 'f("'];
  const trozos = ["\\", "\\\\", "`", "$", "=", ">", "|", "(", ")", "{", "}", ",", ";", "&", ":", "123:", ".", "-", "_", "/", "@", "#", "[", "]", " ", "=>", "abc", '"', "'"];
  const rutas = ["", "", "", "conf/auth.yaml:12:", "conf/app.yaml:3:", "secrets.env:3:", "a/b.token-4-", "auth.ini:", "telegram.bot.token:", "C:\\x y\\secret.ini:7:", "12:", "./ver.sh --password x a.b:22:"];
  const prefijos = ["", "", "export ", "  ", "- ", "# ", "// ", "const ", 'curl -H "', "PASS: ", "token: ", "$ ", "> ", "--", "run --", '{"', 'env["', "postgres://ana:", "?a=1&"];
  const colas = ["", "", "", " x", ",", ";", '"', "'", " // c", "\\", "}", " && make", "@db", "`", ")"];
  const renglon = () => {
    const nombre = uno(nombres);
    const comilla = uno(comillasSueltas);
    const valor = `${veces(3, trozos)}hunter${veces(3, trozos)}zorro${veces(1, trozos)}`;
    const otro = azar() < 0.15 ? `${uno(nombres)}${uno(separadores)}` : "";
    return `${uno(rutas)}${uno(prefijos)}${nombre}${uno(separadores)}${otro}${comilla}${valor}${comilla.replace(/^[bf]\(?/, "")}${uno(colas)}`;
  };
  let tapados = 0;
  for (let i = 0; i < 20_000; i++) {
    const l = renglon();
    const deMain = reglaDeMain(l);
    // La copia que tiene el módulo es la misma regla.
    assert.equal(reglaDeAntes(l), deMain, JSON.stringify(l));
    for (const marca of ["hunter", "zorro"]) {
      if (deMain.includes(marca)) continue;
      tapados++;
      for (const ocultar of [ocultarSecretos, ocultarSecretosCortado]) {
        const salen = ocultar(l);
        if (salen.includes(marca)) assert.fail(`${ocultar.name}: ${JSON.stringify(l)}  main: ${JSON.stringify(deMain)}  ahora: ${JSON.stringify(salen)}`);
      }
    }
  }
  const ms = performance.now() - t;
  console.log(`  propiedad: ${tapados} valores que main tapaba, en ${ms.toFixed(0)} ms`);
  assert.ok(tapados > 4000, `${tapados}`);
  assert.ok(ms < 5000, `${ms} ms`);
});

test("los comandos de las capturas se dicen en palabras, en español y en inglés", async () => {
  const casos: [string, string, string][] = [
    ["cd ~/p && git grep -nE 'armarTrabajando|aplicarTrabajo' src | head -20", "Buscando «armarTrabajando|aplicarTrabajo» en el proyecto", "Searching for “armarTrabajando|aplicarTrabajo” in the project"],
    ["sed -n 190,215p src/hilo/dictado-chat.ts", "Leyendo dictado-chat.ts", "Reading dictado-chat.ts"],
    ["cd app && npm test 2>&1 | tail -20", "Corriendo las pruebas", "Running the tests"],
    ["git add a.ts && git commit -m 'x && y' && git push", "Subiendo los cambios", "Pushing the changes"],
    ["git -C /p status --short", "Mirando el estado del proyecto", "Checking the project status"],
    ["python3 - <<'EOF'\nimport os; os.system('git push')\nEOF", "Corriendo un script de Python", "Running a Python script"],
    ["for f in *; do algo-raro $f; done", "Corriendo un comando", "Running a command"],
  ];
  for (const [i, idioma] of (["es", "en"] as const).entries()) {
    cambiarIdioma(idioma);
    await esperarHasta(() => idiomaActual() === idioma);
    for (const c of casos) assert.equal(decir(dichoDeComando(c[0])), c[i + 1], c[0]);
  }
  cambiarIdioma("es");
});

test("la descripción va tapada como el comando, y un comando sin salida nunca queda sin frase", () => {
  const clave = "sk-ant-abcdefghijklmnop123456";
  const x = escena({ hace: { que: "herramienta", nombre: "Bash", detalle: "npm test", desc: `Probar con ${clave}` } });
  assert.ok(x.dicho && "d" in x.dicho && x.dicho.d.startsWith("Probar con") && !x.dicho.d.includes(clave), JSON.stringify(x.dicho));
  assert.ok(!JSON.stringify(dichoDeComando(`grep ${clave} a.txt`)).includes(clave));
  assert.deepEqual(escena({ hace: hace("Bash", null) }).dicho, { c: "comando" });
});

test("un ayudante que frenó por un dato llega marcado; uno que terminó, no", () => {
  const fila = (n: string, estado: "falta" | "termino") => ({ id: n, numero: n, nombre: `parte ${n}`, estado, motivo: null, sigue: null, desde: 1, tarea: null, conocido: true });
  const x = escena({ desde: null, fin: 9000, sigueSolo: { que: "hora", cuando: 99_000 }, techo: { workers: [], cerrados: [fila("1", "falta"), fila("2", "termino")] } });
  assert.deepEqual(x.workers.map((w) => [w.volvio, w.fallo, !!w.falta]), [[true, false, true], [true, false, false]]);
});

test("un ayudante que cerró a medias o siguió solo ya no cuenta como vivo ni queda sondeándose", () => {
  const fila = (n: string, estado: "medias" | "siguio") => ({ id: n, numero: n, nombre: `parte ${n}`, estado, motivo: null, sigue: null, desde: 1, tarea: null, conocido: true });
  const corridas = [
    { id: "1", resultado: "Quedó la mitad lista.", inicio: 1 } as Hilo,
    { id: "2", resultado: "Siguió en otra corrida.", inicio: 2 } as Hilo,
  ];
  const x = escena({ desde: null, fin: 9000, sigueSolo: { que: "hora", cuando: 99_000 }, techo: { workers: [], cerrados: [fila("1", "medias"), fila("2", "siguio")] }, corridas });
  assert.deepEqual(x.workers.map((w) => [w.volvio, w.fallo, w.trajo]), [
    [true, false, "Quedó la mitad lista"],
    [true, false, "Siguió en otra corrida"],
  ]);
});

/** Cada texto, entero y de a un carácter: sin ningún `hunter`, con los mismos renglones y con los de `seVen` tal cual. */
function listaTapada(texto: string, ...seVen: string[]) {
  const deAUno = new Cola();
  for (const c of texto) {
    deAUno.meter(c);
    sinVer(deAUno.renglones());
  }
  const salen = colaDeTexto(texto);
  sinVer(salen);
  assert.deepEqual(deAUno.renglones(), salen);
  assert.equal(salen.length, texto.split("\n").length, texto);
  for (const l of seVen) assert.equal(salen[texto.split("\n").indexOf(l)], l, texto);
}

test("una lista con nombre de clave se tapa entera, en JS y en Python", () => {
  listaTapada(`API_KEYS = [\n  "hunter1",\n  "hunter2",\n]\nfin()`, "]", "fin()");
  listaTapada(`const API_KEYS: string[] = [\n  "hunter1", // don't ]\n  'hunter2',\n];\nfin()`, "];", "fin()");
  listaTapada(`API_KEYS = (\n    "hunter1",\n    b'hunter2',\n)\nfin()`, ")", "fin()");
  listaTapada(`const tokens = new Set([\n  "hunter1",\n  "hunter2",\n]);\nfin()`, "]);", "fin()");
  listaTapada(`tokens := []string{\n\t"hunter1",\n\t"hunter2",\n}\nfin()`, "}", "fin()");
  // Las comillas y los corchetes de una expresión regular no cuentan; los comentarios tampoco.
  listaTapada(`const SECRETOS = [\n  /["'/]+\\]/g, // don't\n  [/[^\\s"]+@/, "hunter1"], /* it's ] */\n  // it's ]\n  "hunter2",\n];\nfin()`, "];", "fin()");
  listaTapada(`API_KEYS =\n[\n  "hunter1",\n  "hunter2",\n]\nfin()`, "]", "fin()");
});

test("una lista u objeto con nombre de clave se tapa entero en JSON y en YAML, con anidados y corchetes entre comillas", () => {
  listaTapada(`{\n  "tokens": [\n    "hunter1",\n    "hunter2"\n  ],\n  "ancho": 3\n}`, "  ],", `  "ancho": 3`, "}");
  listaTapada(`passwords: {\n  ana: hunter1,\n  beto: hunter2\n}\nancho: 3`, "}", "ancho: 3");
  listaTapada(`"tokens": [\n  { "a": ["hunter1", "]}"] },\n  "hun]ter", "hunter2\\"]",\n  [ "hunter3" ],\n  "hunter4"\n]\nfin: 1`, "]", "fin: 1");
  // Lo que sigue al cierre abre otra.
  listaTapada(`"tokens": [\n  "hunter1"\n], "passwords": [\n  "x1", "hunter2",\n  "hunter3"\n]\nfin: 1`, "fin: 1");
  // En un solo renglón, sin comillas.
  listaTapada(`passwords: [hunter1, hunter2, hunter3]\nfin: 1`, "fin: 1");
  // Un renglón más largo de lo que se guarda no pierde la cuenta.
  listaTapada(`"tokens": ["${"x".repeat(1500)}",\n  "hunter1"\n]\nfin: 1`, "fin: 1");
  assert.equal(colaDeTexto(`"tokens": ["${"x".repeat(1500)}"]\nuno\ndos`).at(-2), "uno");
});

test("una lista de YAML con nombre de clave se tapa mientras siga la sangría", () => {
  listaTapada("passwords:\n  - hunter1\n  - hunter2\n\n  - hunter3\nancho: 3", "ancho: 3");
  listaTapada("passwords:\n- hunter1\n- hunter2\nancho: 3", "ancho: 3");
  listaTapada("a:\n  - passwords: # nota\n      - hunter1\n      - hunter2\n    ancho: 3\n  - alto: 2", "    ancho: 3", "  - alto: 2");
  listaTapada(`passwords: &todos\n  - "hunter1"\n  - "hunter\n    hunter2"\n  - hunter3\nancho: 3`, "ancho: 3");
  listaTapada("passwords:\n  ana: hunter1\n  beto: hunter2\nancho: 3", "ancho: 3");
});

test("una lista de claves que empezó arriba de lo que se muestra, o en la salida de grep, también se tapa", () => {
  const muchos = Array.from({ length: 100 }, (_, i) => `  "hunter${i}",`).join("\n");
  sinVer(colaDeTexto(`API_KEYS = [\n${muchos}`));
  sinVer(renglonesDeSalida(`API_KEYS = [\n${muchos}`));
  const salen = colaDeTexto(`a.ts:3:const API_KEYS = [\na.ts-4-  "hunter1",\na.ts-5-  "hunter2",\nb.ts:9:  const ancho = 3;`);
  sinVer(salen);
  assert.equal(salen.at(-1), "b.ts:9:  const ancho = 3;");
});

test("el código común no se tapa de más por las listas de claves", () => {
  for (const texto of [
    `maxTokens: 4096,\nancho: 3`,
    `tokens = [1, 2, 3]\nancho = 3`,
    `const colores = [\n  "rojo",\n  "azul",\n];`,
    `const x = { token: true, ancho: 3 };\nconst y = {\n  token: false,\n  ancho: 3,\n};`,
    `function f({ token }: {\n  token: string;\n  ancho: number;\n}) {\n  return 1;\n}`,
    `usar(() => {\n  salir();\n}, [token]);\nfin();`,
  ])
    assert.deepEqual(colaDeTexto(texto), texto.split("\n"), texto);
  // El primer renglón queda como lo dejaba la regla de siempre; los de abajo no se tapan.
  for (const l of ["const tokens = lista.map((x) => x.id);", "const tokens = lista.map((x) => {", "tokens.forEach((t) => {", "const token = tokens[0];", "const getToken = (x) => {", "if (token === lista[0]) {"])
    assert.deepEqual(colaDeTexto(`${l}\n  const ancho = "3";\n});`).slice(1), [`  const ancho = "3";`, "});"], l);
  const abajo = ["  id: string;", "  ancho?: number;", "}", "const alto = 2;"];
  assert.deepEqual(colaDeTexto(["interface X {", "  tokens: {", ...abajo].join("\n")).slice(2), abajo);
  // `tokens.css`: cada valor como siempre, y nada más que eso.
  const css = [":root {", "  --ancho: 3px;", "  --token-fondo: #111;", "  --alto: calc(1px + 2px);", "}", ".token {", "  color: red;", "}"];
  assert.deepEqual(colaDeTexto(css.join("\n")), css.with(2, "  --token-fondo: ••••;"));
});

test("una lista de claves que nunca cierra tapa hasta un tope y no traba", async () => {
  const cola = new Cola(true);
  cola.meter(`API_KEYS = [\n${"  hunter,\n".repeat(LISTA_MAX)}uno\ndos\n`);
  const salen = cola.renglones();
  sinVer(salen);
  assert.deepEqual(salen.slice(-2), ["uno", "dos"]);
  // Lo que importa es que no crezca al cuadrado: con cuatro veces más texto, un recorrido lineal tarda ~4 veces y uno cuadrático ~16. Un tope en
  // milisegundos dependía de la máquina (145 acá, 588 en el Windows del CI).
  const llenar = (x: string, kb: number) => x.repeat(Math.ceil((kb * 1024) / x.length));
  const casos: Record<string, (kb: number) => string> = {
    renglones: (kb) => `API_KEYS = [\n${llenar('  "hunter",\n', kb)}`,
    "un renglón": (kb) => `API_KEYS = [${llenar('"hunter",', kb)}`,
    corchetes: (kb) => `API_KEYS = [\n${llenar("[{(", kb)}\n${llenar("]", kb)}`,
    "abre en cada renglón": (kb) => llenar("tokens: [\n", kb),
    "abre muchas veces por renglón": (kb) => llenar(`${"tokens: [a], ".repeat(70)}\n`, kb),
    "tipos sin fin": (kb) => llenar(`${"token: a|b ".repeat(80)}\n`, kb),
  };
  const medir = (texto: string) => {
    let mejor = Infinity;
    for (let i = 0; i < 3; i++) {
      const t = performance.now();
      colaDeTexto(texto);
      const cola = new Cola();
      cola.meter(texto);
      cola.renglones();
      mejor = Math.min(mejor, performance.now() - t);
    }
    return mejor;
  };
  for (const [nombre, armar] of Object.entries(casos)) {
    const chico = medir(armar(125));
    const grande = medir(armar(500));
    const dice = `${nombre}: ${chico.toFixed(0)} ms con 125 KB, ${grande.toFixed(0)} con 500`;
    console.log(`  ${dice}`);
    assert.ok(grande < chico * 8 + 50, dice);
  }
});

test("un nombre corto de Windows no se resuelve si un enlace del camino lleva a la red", () => {
  const { pedidos, disco } = discoEspia({ "C:\\p\\ENLACE~1": "\\\\ajeno\\compartida" });
  assert.equal(rutaDeClaves("C:\\p\\ENLACE~1\\a.txt", [], "C:\\p", { plat: "win32", disco }), true);
  assert.equal(rutaDeClaves("ENLACE~1\\a.txt", [], "C:\\p", { plat: "win32", disco }), true);
  assert.deepEqual([...new Set(pedidos)].filter((r) => r.includes("ajeno")), []);
  assert.ok(pedidos.includes("C:\\p\\ENLACE~1"));
});

test("una lista de números no saca a `tokens` de los nombres de clave para el resto del renglón", () => {
  listaTapada(`{"tokens": [3, 5], "valor": "hunter2"}\nfin()`, "fin()");
  sinVer(ocultarSecretos(`{"tokens": [3, 5], "valor": "hunter2"}`));
});

test("la salvedad de los números vale hasta 4 cifras", () => {
  for (const l of ["tokens = [482913, 771204]", "tokens: [482913, 771204]", "tokens = [\n  482913,\n  771204\n]", "tokens = [\n  12345\n]"]) {
    const salen = colaDeTexto(l).join("\n");
    assert.doesNotMatch(salen, /482913|771204|12345/, `${l} → ${salen}`);
  }
  assert.equal(ocultarSecretosCortado("tokens = [1, 4096]"), "tokens = [1, 4096]");
});

test("los números de una lista se ven sólo en `tokens` y con corchete", () => {
  for (const l of ["auth_token = (\n  4829\n)", "token = (\n  4829\n)", "token = [\n  4829\n]", "tokens = (\n  4829\n)", "auth_token = (\n  482913\n)"]) {
    const salen = colaDeTexto(l);
    assert.equal(salen[1], "••••", l);
  }
  assert.equal(colaDeTexto("tokens = [\n  4829\n]")[1], "  4829");
});

test("el corchete de un comentario pegado a un valor no cierra la lista", () => {
  for (const pegado of [`"hunter1",# vieja ]`, `"hunter1"# vieja ]`, `CLAVE# vieja ]`, `"hunter1",// vieja ]`])
    listaTapada(`API_KEYS = [\n  ${pegado}\n  "hunter2",\n]\nfin()`, "]", "fin()");
});

test("una dirección o una ruta sin comillas no se comen el corchete que cierra", () => {
  for (const l of ["cookies: [https://x.com]", "cookies: [/api]", "cookies: [/api, /v1, /otra]", "cookies: [/api/v1/x]", "cookies: [\n  https://x.com]", "cookies: [\n  /api]", "cookies:\n  [/api]"])
    assert.deepEqual(colaDeTexto(`${l}\nancho: 3\nalto: 2`).slice(-2), ["ancho: 3", "alto: 2"], l);
  assert.deepEqual(colaDeTexto(`cookies: [${"x".repeat(1500)}, /api]\nancho: 3`).at(-1), "ancho: 3");
});

test("cien mil espacios adentro de una lista no traban", () => {
  const espacios = " ".repeat(100_000);
  for (const l of [`tokens = [1${espacios}x`, `tokens: x = set${espacios}x [`]) {
    const t = performance.now();
    ocultarSecretos(l);
    const ms = performance.now() - t;
    console.log(`  100.000 espacios, ${l.slice(0, 12)}: ${ms.toFixed(0)} ms`);
    assert.ok(ms < 500, `${l.slice(0, 12)}: ${ms.toFixed(0)} ms`);
  }
});
