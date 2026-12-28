// De qué dato a qué reacción del logo que trabaja (src/hilo/reacciones-logica.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { anotarPaso, escalaVoz, esPrueba, ESPERA_MS, golpeDe, golpeDeAhora, medirRitmo, reaccion, resultadoConfiable, SIN_GOLPES, type PasoHecho, type Senales } from "../src/hilo/reacciones-logica.ts";
import { SIN_NOVEDADES_MS } from "../src/hilo/actividad-logica.ts";
import { armarTrabajando, sinTrabajo } from "../src/hilo/trabajando.ts";

let n = 0;
const bash = (command: string, error = false, mas: Record<string, unknown> = {}, texto = ""): PasoHecho => ({ id: `p${++n}`, nombre: "Bash", entrada: { command, ...mas }, resultado: { texto, error } });
const leer = (file_path: string, error = false): PasoHecho => ({ id: `p${++n}`, nombre: "Read", entrada: { file_path }, resultado: { texto: "", error } });

test("una prueba es un comando cuyo resultado es el de las pruebas", () => {
  for (const c of ["npm test", "npm run test:paridad", "pnpm test", "npx vitest run", "pytest -v tests", "python3 -m pytest", "cargo test --workspace", "node --test tests/a.test.ts", "node scripts/test.mjs tests/x.test.ts", "cd app && npx tsc -p tsconfig.json --noEmit", "timeout 600 npm test 2>&1", "CI=1 npm test && npx tsc --noEmit", "set -o pipefail; npm test 2>&1 | tail -20", "python3 motor/scripts/guardia_pruebas.py -- node --test a.ts", "cd app; npm test"]) assert.equal(esPrueba(c), true, c);
  for (const c of ["ls", "echo 'npm test'", "grep -r pytest .", "npm run build", "npm run build && npm test", "npm test 2>&1 | tail -20", "npm test || true", "npm test; ls", "npm test &", "tsc --version", "pytest --collect-only", "git commit -m 'npm test'", "cat <<EOF\nnpm test\nEOF", "npm install"]) assert.equal(esPrueba(c), false, c);
  assert.equal(resultadoConfiable("npm run build && npm test"), true);
  assert.equal(resultadoConfiable("npm test | tail -5"), false);
});

test("un paso con error: falló un paso; si era una prueba, falló una prueba", () => {
  const g = golpeDe([bash("npm run build", true, { description: "Compilar" })]);
  assert.deepEqual(g && { tipo: g.tipo, prueba: g.prueba, que: g.que }, { tipo: "fallo", prueba: false, que: { d: "Compilar" } });
  assert.equal(golpeDe([bash("npm test", true)])?.prueba, true);
  assert.equal(golpeDe([leer("/x/a.ts", true)])?.prueba, false);
  assert.equal(golpeDe([bash("npm test")]), null);
});

test("lo mismo sale después: «Ahora sí», hasta el paso siguiente", () => {
  const falla = bash("cd app && npm test", true);
  const pasa = bash("npm test");
  assert.equal(golpeDe([falla, leer("a"), pasa])?.tipo, "pasa");
  assert.equal(golpeDe([falla, pasa, leer("a")]), null);
  // Otra cosa que sale bien no arregla la que falló.
  assert.equal(golpeDe([falla, bash("ls")])?.tipo, "fallo");
  // Con la salida recortada o al fondo no se sabe cómo salió: no se dice que pasó.
  assert.equal(golpeDe([falla, bash("npm test 2>&1 | tail -5")])?.tipo, "fallo");
  assert.equal(golpeDe([falla, bash("npm test", false, { run_in_background: true })])?.tipo, "fallo");
});

test("que no lo dejen correr o lo cancelen no es una falla, y el mismo paso no cuenta dos veces", () => {
  assert.equal(golpeDe([bash("npm test", true, {}, "The user doesn't want to proceed with this tool use.")]), null);
  assert.equal(golpeDe([bash("npm test", true, {}, "<tool_use_error>Sibling tool call errored</tool_use_error>")]), null);
  assert.equal(golpeDe([{ id: "s", nombre: "Bash", entrada: { command: "npm test" } }]), null);
  const p = bash("npm test", true);
  const m = anotarPaso(SIN_GOLPES, p);
  assert.equal(anotarPaso(m, p), m);
  assert.equal(golpeDeAhora(m)?.id, p.id);
});

test("el turno en marcha lleva el golpe de sus pasos; sin turno, no", () => {
  const det = [{ id: "a", nombre: "Bash", entrada: { command: "npm test" }, resultado: { texto: "1 fail", error: true } }];
  const base = { ahora: 10, desde: 1, fin: null, hace: null, memoria: sinTrabajo, pasos: det, pedido: null, techo: { workers: [], cerrados: [] }, corridas: [] };
  assert.equal(armarTrabajando(base)?.golpe?.tipo, "fallo");
  assert.equal(armarTrabajando({ ...base, desde: null, fin: 5 })?.golpe, undefined);
});

test("ritmo: sólo de un mensaje largo y medido de punta a punta", () => {
  assert.equal(medirRitmo(1000, 400, 5000), 100);
  assert.equal(medirRitmo(1000, 100, 5000), null);
  assert.equal(medirRitmo(1000, 400, 1200), null);
  assert.equal(medirRitmo(0, 400, 5000), null);
});

const s = (mas: Partial<Senales> = {}): Senales => ({ novedad: 1_000_000, ritmo: null, escucha: null, ...mas });
const t0 = 1_000_000;

test("sin novedades: a los 30 s «Esperando», a los 2 min «Trabado»; esperando workers nunca está trabado", () => {
  assert.equal(reaccion("corriendo", null, s(), t0 + ESPERA_MS - 1).titulo, null);
  assert.equal(reaccion("corriendo", null, s(), t0 + ESPERA_MS).titulo, "esperando");
  assert.equal(reaccion("corriendo", null, s(), t0 + SIN_NOVEDADES_MS).titulo, "trabado");
  assert.equal(reaccion("delegando", null, s(), t0 + SIN_NOVEDADES_MS * 5).titulo, "esperando");
  assert.equal(reaccion("corriendo", null, s({ novedad: 0 }), t0 + SIN_NOVEDADES_MS).titulo, null);
  assert.equal(reaccion("esperando", null, s(), t0 + SIN_NOVEDADES_MS).titulo, null);
});

test("va rápido: sólo con un ritmo medido y alto", () => {
  assert.equal(reaccion("escribiendo", null, s({ ritmo: 120 }), t0).rapido, true);
  assert.equal(reaccion("escribiendo", null, s({ ritmo: 50 }), t0).rapido, false);
  assert.equal(reaccion("escribiendo", null, s(), t0).rapido, false);
});

test("escribir o hablar: dice por dónde entra según la cola, y tapa a lo demás", () => {
  const g = golpeDe([bash("npm test", true)]);
  const habla = { como: "habla", canal: "turno", trabada: false } as const;
  assert.deepEqual(reaccion("corriendo", g, s({ escucha: habla }), t0).nota, { tipo: "escucha", ...habla });
  assert.equal(reaccion("corriendo", g, s(), t0).nota, g);
  // Sin turno el mensaje sale ya: no hay nada que avisar.
  assert.equal(reaccion("corriendo", null, s({ escucha: { ...habla, canal: "ahora" } }), t0).nota, null);
  assert.equal(reaccion("esperando", g, s({ escucha: habla }), t0).nota, null);
  assert.equal(reaccion("corriendo", g, null, t0).nota, null);
});

test("el logo se abre con la voz, con tope", () => {
  assert.equal(escalaVoz(0), 1);
  assert.equal(escalaVoz(0.06), 1.18);
  assert.equal(escalaVoz(1), 1.35);
});
