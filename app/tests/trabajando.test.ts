// El chat mientras el modelo trabaja: lo que el motor saca del stream a medio llegar (electron/trabajo-stream.ts) y la escena que arma
// la ventana con eso (src/hilo/trabajando.ts). Los flujos son inventados, con la forma del stream-json de Claude Code.
import assert from "node:assert/strict";
import { readdirSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { test } from "node:test";
import type { Hilo, HaceLider, Herramienta } from "../src/datos/contrato.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";
import { colaDeTexto, comandoDeClaves, Cola, CADA_MS, LectorEntrada, paginasDe, renglonesDeSalida, RENGLONES_SALIDA, rutaDeClaves, Trabajo } from "../electron/trabajo-stream.ts";
import { TOPE_LARGO as LARGO_MOTOR, TOPE_RENGLONES as RENGLONES_MOTOR, type EventoTrabajo } from "../electron/trabajo-tipos.ts";
import { anotar, historial, nuevoChat } from "../electron/privado/registro.ts";
import { parsearLinea } from "../electron/lider-arma.ts";
import { TOPE_LARGO, TOPE_RENGLONES } from "../src/hilo/trabajando-tipos.ts";
import { aplicarTrabajo, armarTrabajando, RECIEN_MS, sinTrabajo, type DatosTrabajando, type MemoriaTrabajo } from "../src/hilo/trabajando.ts";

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

test("sin turno en marcha ni recién terminado, null", () => {
  assert.equal(armarTrabajando({ ...base, desde: null }), null);
  assert.equal(armarTrabajando({ ...base, desde: null, fin: base.ahora - RECIEN_MS }), null);
  assert.equal(escena({ desde: null, fin: base.ahora - 1 }).estado, "termino");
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
  assert.deepEqual([despues.estado, despues.renglones], ["pensando", llego.renglones]);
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
    [hace("Bash", "pa --esperar trama --id A"), "esperando", null],
  ];
  for (const [h, estado, que] of casos) {
    const x = escena({ hace: h });
    assert.deepEqual([x.estado, x.que], [estado, que], JSON.stringify(h));
  }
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
  const fin = escena({ desde: null, fin: 9000, pasos, techo });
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
  const p999 = tiempos[Math.floor(tiempos.length * 0.999)]!;
  console.log(`  ${tiempos.length} líneas, p99,9 ${p999.toFixed(2)} ms, máx ${tiempos.at(-1)!.toFixed(2)} ms, minificado ${minificado.toFixed(2)} ms, memoria ${cola.peso()} caracteres`);
  assert.ok(p999 < 5, `p99,9 ${p999} ms`);
  assert.ok(minificado < 50, `minificado ${minificado} ms`);
  assert.ok(cola.peso() <= (TOPE_RENGLONES + 1) * 1000);
  assert.ok(JSON.stringify(m).length < 100_000);
});
