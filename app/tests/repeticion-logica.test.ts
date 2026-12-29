import { test } from "node:test";
import assert from "node:assert/strict";
import type { Herramienta } from "../src/datos/contrato.ts";
import { antesYAhora, cuentasDePruebas, hayRepeticion, lineasCambiadas, MAX_MOMENTOS, momentosDe, duraciones, primeraOracion, TOTAL_MS, type Actividad, type Cierre } from "../src/hilo/repeticion-logica.ts";

let id = 0;
const paso = (nombre: string, entrada: Record<string, unknown>, texto = "ok", error = false, imagenes?: { tipo: string; datos: string }[]): Herramienta => ({
  nombre,
  entrada,
  id: `t${id++}`,
  resultado: { texto, error, ...(imagenes ? { imagenes } : {}) },
});
const leer = (ruta: string) => paso("Read", { file_path: ruta });
const cambiar = (ruta: string) => paso("Edit", { file_path: ruta, old_string: "a", new_string: "b" });
const correr = (command: string, salida = "ok", error = false) => paso("Bash", { command }, salida, error);
const foto = (ruta: string, datos: string) => paso("Read", { file_path: ruta }, "", false, [{ tipo: "image/png", datos }]);
const tipos = (p: Herramienta[]) => momentosDe(p).map((m) => m.tipo);

// Salidas reales de cada corredor.
const NODE = "✔ a (1.308524ms)\n✔ b (0.31702ms)\nℹ tests 2\nℹ suites 0\nℹ pass 2\nℹ fail 0\nℹ cancelled 0\nℹ skipped 0\nℹ todo 0\nℹ duration_ms 105.254643";
const TAP = "# tests 14\n# suites 0\n# pass 12\n# fail 1\n# cancelled 1\n# skipped 0\n# todo 0\n# duration_ms 80";
const VITEST = " ✓ src/a.test.ts (3 tests) 4ms\n\n Test Files  2 passed (2)\n      Tests  1 failed | 11 passed (12)\n   Start at  10:00:00\n   Duration  312ms";
const JEST = "Test Suites: 2 passed, 2 total\nTests:       1 skipped, 11 passed, 12 total\nSnapshots:   0 total\nTime:        1.2 s";
const PYTEST = "=================== 1 failed, 11 passed, 2 skipped in 0.52s ====================";
const PYTEST_Q = "............                                                             [100%]\n12 passed in 0.10s";
const UNITTEST = ".\n----------------------------------------------------------------------\nRan 1 test in 0.000s\n\nOK";
const UNITTEST_MAL = "----------------------------------------------------------------------\nRan 5 tests in 0.010s\n\nFAILED (failures=1, errors=1, skipped=1)";
const CARGO = "running 3 tests\ntest result: ok. 3 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.00s\n\n   Doc-tests x\n\nrunning 0 tests\n\ntest result: ok. 0 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.00s";

test("cuántas pasaron, de salidas reales", () => {
  assert.deepEqual(cuentasDePruebas(NODE, "node --test"), { pasaron: 2, fallaron: 0 });
  assert.deepEqual(cuentasDePruebas(TAP, "npm test"), { pasaron: 12, fallaron: 2 });
  assert.deepEqual(cuentasDePruebas(VITEST, "npx vitest run"), { pasaron: 11, fallaron: 1 });
  assert.deepEqual(cuentasDePruebas(JEST, "npx jest"), { pasaron: 11, fallaron: 0 });
  assert.deepEqual(cuentasDePruebas(PYTEST, "pytest"), { pasaron: 11, fallaron: 1 });
  assert.deepEqual(cuentasDePruebas(PYTEST_Q, "python3 -m pytest -q"), { pasaron: 12, fallaron: 0 });
  assert.deepEqual(cuentasDePruebas(UNITTEST, "python -m unittest"), { pasaron: 1, fallaron: 0 });
  assert.deepEqual(cuentasDePruebas(UNITTEST_MAL, "python -m unittest"), { pasaron: 2, fallaron: 2 });
  assert.deepEqual(cuentasDePruebas(CARGO, "cargo test"), { pasaron: 3, fallaron: 0 });
  assert.deepEqual(cuentasDePruebas("\u001b[2m      Tests \u001b[22m \u001b[32m4 passed\u001b[39m\u001b[90m (4)\u001b[39m", "npm test"), { pasaron: 4, fallaron: 0 });
});

test("sin el número escrito no hay número", () => {
  assert.equal(cuentasDePruebas("ok  \tejemplo/x\t0.004s", "go test ./..."), null);
  assert.equal(cuentasDePruebas("todo bien, 12 pruebas", "npm test"), null);
  // Recortada: cargo dijo otra parte más arriba (y lo último suele ser «0 passed» de la documentación).
  assert.equal(cuentasDePruebas(`…\n${CARGO}`, "cargo test"), null);
  assert.equal(cuentasDePruebas(`…\n${NODE}`, "npm test && npx vitest run"), null);
  // Recortada con un solo corredor: el resumen del final es el suyo.
  assert.deepEqual(cuentasDePruebas(`…\n${NODE}`, "cd app && npm test 2>&1 | tail -20"), { pasaron: 2, fallaron: 0 });
  assert.equal(cuentasDePruebas("test result: ok. 0 passed; 0 failed; 0 ignored;", "cargo test"), null);
});

test("un turno largo: leyó, cambió, probó y cómo quedó", () => {
  const p = [leer("/r/a.ts"), leer("/r/b.ts"), leer("/r/a.ts"), cambiar("/r/a.ts"), cambiar("/r/a.ts"), correr("npm test", NODE)];
  const m = momentosDe(p, { respuesta: "Listo. Quedó andando." });
  assert.deepEqual(m.map((x) => x.tipo), ["leyo", "cambio", "probo", "quedo"]);
  const [l, c, pr, q] = m as [Actividad, Actividad, Actividad, Cierre];
  assert.equal(l.n, 2);
  assert.deepEqual(l.cosas, [{ d: "a.ts" }, { d: "b.ts" }]);
  assert.equal(c.n, 1);
  assert.deepEqual(pr.cuentas, { pasaron: 2, fallaron: 0 });
  assert.equal(pr.fallo, false);
  assert.deepEqual({ ...q }, { tipo: "quedo", parado: false, texto: "Listo.", leidos: 2, cambiados: 1, pruebas: { cuentas: { pasaron: 2, fallaron: 0 }, fallo: false }, fallos: 0 });
});

test("no dice nada que no haya pasado", () => {
  const sinVolver = { nombre: "Edit", entrada: { file_path: "/r/x" }, id: "z" } as Herramienta;
  const rechazado = paso("Edit", { file_path: "/r/x" }, "The user doesn't want to proceed with this tool use. The tool use was rejected", true);
  const fallado = paso("Read", { file_path: "/r/no-existe" }, "File does not exist", true);
  const andamiaje = [paso("TodoWrite", { todos: [] }), paso("Skill", { skill: "x" }), correr("pa --esperar x")];
  assert.deepEqual(momentosDe([sinVolver, rechazado, fallado, ...andamiaje]), []);
  assert.equal(hayRepeticion([sinVolver, rechazado, fallado, ...andamiaje]), false);
  assert.deepEqual(momentosDe([]), []);
  // Una prueba lanzada al fondo es un comando: no se sabe cómo salió.
  assert.deepEqual(tipos([paso("Bash", { command: "npm test", run_in_background: true }, "Command running in background")]), ["corrio", "quedo"]);
  // El comando que falló corrió igual, y se dice que falló.
  const q = momentosDe([correr("make", "error", true)]).at(-1) as Cierre;
  assert.equal(q.fallos, 1);
  assert.equal(q.pruebas, null);
});

test("si la última prueba falló se dice; si falló antes y después salió, también", () => {
  const [mal] = momentosDe([correr("npm test", "boom", true)]) as [Actividad];
  assert.equal(mal.fallo, true);
  assert.equal(mal.cuentas, null);
  const m = momentosDe([correr("npm test", TAP, true), correr("npm test", NODE)]) as Actividad[];
  assert.equal(m[0]!.fallo, false);
  assert.equal(m[0]!.antesFallo, true);
  // Con un `| tail` el comando sale bien aunque las pruebas no: manda lo escrito.
  assert.equal((momentosDe([correr("npm test | tail -20", TAP)])[0] as Actividad).fallo, true);
});

test("a lo sumo ocho momentos, y todo junto dura menos de 12 segundos", () => {
  const largo: Herramienta[] = [];
  for (let i = 0; i < 40; i++)
    largo.push(leer(`/r/${i}.ts`), cambiar(`/r/${i}.ts`), correr("npm test", NODE), paso("Grep", { pattern: "x" }), paso("WebSearch", { query: "q" }), correr("ls"), paso("Agent", { description: "revisar" }), paso("mcp__x__y", {}), foto(`/r/${i}.png`, `d${i}`));
  largo.push(foto("/r/antes/p.png", "A"), foto("/r/ahora/p.png", "B"));
  const m = momentosDe(largo);
  assert.ok(m.length <= MAX_MOMENTOS, `${m.length}`);
  assert.deepEqual(m.slice(-2).map((x) => x.tipo), ["comparo", "quedo"]);
  assert.equal((m.find((x) => x.tipo === "cambio") as Actividad).n, 40);
  // Lo que no entra se cuenta como «pasos más», no se pierde.
  assert.deepEqual(m.map((x) => x.tipo), ["leyo", "cambio", "corrio", "delego", "probo", "otro", "comparo", "quedo"]);
  assert.equal((m.find((x) => x.tipo === "otro") as Actividad).n, 40 * 3 + 40 + 2);
  const ms = duraciones(m);
  assert.ok(ms.reduce((s, x) => s + x, 0) <= TOTAL_MS);
  assert.equal(ms.at(-1), 0);
  // El antes y ahora dura el doble: la cortina termina y queda tiempo de mirar.
  assert.ok(ms.at(-2)! >= 2400 && ms.at(-2) === 2 * ms[0]!, `${ms}`);
  assert.ok(TOTAL_MS < 12_000);
});

test("antes y ahora: sólo con dos miradas distintas a una imagen del mismo nombre", () => {
  assert.equal(antesYAhora([foto("/a/p.png", "A")]), null);
  assert.equal(antesYAhora([foto("/a/p.png", "A"), foto("/a/p.png", "A")]), null);
  assert.equal(antesYAhora([foto("/a/p.png", "A"), foto("/a/q.png", "B")]), null);
  assert.equal(antesYAhora([foto("/a/p.png", ""), foto("/a/p.png", "B")]), null);
  const par = antesYAhora([foto("/a/p.png", "A"), cambiar("/a/x.css"), foto("/b/P.png", "B")]);
  assert.deepEqual([par?.antes.datos, par?.ahora.datos], ["A", "B"]);
});

test("la primera oración de la respuesta, sin marcas", () => {
  assert.equal(primeraOracion("## Resumen:\n\n- **Listo** el `botón`. Falta probar."), "Listo el botón.");
  assert.equal(primeraOracion("![captura](/tmp/a.png)\n\nAsí quedó la portada."), "Así quedó la portada.");
  assert.equal(primeraOracion(""), "");
});

test("líneas puestas y sacadas: sólo si la edición llegó entera", () => {
  const editar = (entrada: Record<string, unknown>, nombre = "Edit") => lineasCambiadas(paso(nombre, { file_path: "/p/a.ts", ...entrada }));
  assert.deepEqual(editar({ old_string: "x\ny\nz", new_string: "x\ny2\ny3\nz" }), { mas: 2, menos: 1 });
  assert.deepEqual(editar({ edits: [{ old_string: "a", new_string: "b" }, { old_string: "", new_string: "c\nd" }] }, "MultiEdit"), { mas: 3, menos: 1 });
  assert.equal(editar({ content: "uno\ndos" }, "Write"), null, "escribir entero: no se sabe qué sacó");
  assert.equal(editar({ old_string: "a", new_string: "b", replace_all: true }), null);
  assert.equal(editar({ old_string: "a".repeat(2000), new_string: "b" }), null, "llegó recortada");
  assert.equal(lineasCambiadas({ ...cambiar("/p/a.ts"), cortado: true }), null);
});

test("un archivo por ficha; si de una edición no se sabe, ese archivo no lleva cifras", () => {
  const ms = momentosDe([cambiar("/p/a.ts"), cambiar("/p/a.ts"), cambiar("/p/b.ts"), paso("Write", { file_path: "/p/b.ts", content: "x" })]);
  assert.deepEqual((ms[0] as Actividad).fichas, [{ nombre: "a.ts", mas: 2, menos: 2 }, { nombre: "b.ts" }]);
  assert.equal((ms[0] as Actividad).n, 2);
});

test("lo mirado lleva su imagen, y «cómo quedó» sólo la que miró después del último cambio", () => {
  const antes = momentosDe([foto("/c/caja.png", "AAA"), cambiar("/p/a.ts")]);
  assert.deepEqual((antes[0] as Actividad).fichas, [{ nombre: "caja.png", imagen: { tipo: "image/png", datos: "AAA" } }]);
  assert.equal((antes.at(-1) as Cierre).imagen, undefined);
  const despues = momentosDe([cambiar("/p/a.ts"), foto("/c/caja.png", "BBB")]);
  assert.deepEqual((despues.at(-1) as Cierre).imagen, { nombre: "caja.png", imagen: { tipo: "image/png", datos: "BBB" } });
  assert.equal((momentosDe([foto("/c/caja.png", "AAA")]).at(-1) as Cierre).imagen, undefined, "sin cambios no hay cómo quedó");
  const pendiente = momentosDe([cambiar("/p/a.ts"), foto("/c/caja.png", "")]);
  assert.deepEqual((pendiente.at(-1) as Cierre).imagen, { nombre: "caja.png", ruta: "/c/caja.png" }, "sin datos, se lee del disco por su ruta");
});
