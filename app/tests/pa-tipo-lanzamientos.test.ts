// Todo lo que lanza `pa` desde Trama con una tarea que no dice de qué tipo es: ninguno puede salir con el error de uso de `exigirTipo` (código 2), porque
// del otro lado no hay una persona que repita la llamada. Los argumentos son los de verdad (los arma cada función) y pasan por el parseo de `pa`.
// El encargo de otra máquina se prueba en workers-remotos.test.ts y los intentos del modo Objetivo en cli-pa-objetivo.test.ts, donde está su motor falso.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { test } from "node:test";
import { atender } from "../electron/cli/mcp-trama.ts";
import { argsHijo } from "../electron/cli/pa/async.ts";
import { deducirTipo } from "../electron/cli/pa/tipo-tarea.ts";
import { tipoAlSalir } from "./tipo-al-salir.ts";

registerHooks({
  resolve: (spec, ctx, next) => (spec.startsWith(".") && spec.endsWith(".js") && ctx.parentURL?.includes("/electron/") ? next(`${spec.slice(0, -3)}.ts`, ctx) : next(spec, ctx)),
});
process.env.PROYECTOS_REGISTRY = path.join(import.meta.dirname, "no-hay-registry.json");
const { argvLanzarRama, argvRelanzar, argvSeguirCon, argvTareaMd } = await import("../electron/paneles.ts");
const { argvAuditar } = await import("../electron/orquestacion.ts");
const { construirArgsWorkerPa } = await import("../electron/orquestador.ts");

const ID = "20261003-100900-13131";
const VAGA = "lo de ayer";
const M = "claude-sonnet-5-5";

test("la tarea de estas pruebas de verdad no se deduce: a mano, `pa` corta con la lista", () => {
  assert.equal(deducirTipo(VAGA), null);
  const r = tipoAlSalir(["demo", VAGA]);
  assert.equal(r.rc, 2);
  assert.match(r.err, /^pa: no lancé nada: falta --tipo/);
});

test("lo que lanza la app: relanzar, seguir con otro modelo, ramas, instrucciones, auditar y el rebase de integrar solo", async () => {
  const rama = { id: ID, proyecto: "atlas", accion: "actualizar" as const, modelo: M, effort: "high", texto: VAGA };
  const casos: [string, string[], string][] = [
    ["relanzar", (await argvRelanzar({ id: ID, proyecto: "atlas", tarea: VAGA })).args, "codigo-acotado"],
    ["seguir con otro modelo", (await argvSeguirCon({ id: ID, proyecto: "atlas" }, M)).args, ""],
    ["actualizar una rama", await argvLanzarRama(rama), "mecanico"],
    ["actualizar con verificador", await argvLanzarRama({ ...rama, verificar: "npm test" }), "mecanico"],
    ["acortar instrucciones", await argvTareaMd("atlas", "acortar"), "codigo-acotado"],
    ["auditar", argvAuditar({ id: ID, proyecto: "atlas", modelo: M }, "atlas"), "lectura"],
    ["integrar solo (rebase)", ["atlas", "--actualizar", ID, "--async"], ""],
  ];
  for (const [que, args, tipo] of casos) {
    const r = tipoAlSalir(args);
    assert.deepEqual([r.rc, r.tipo], [0, tipo], `${que}: ${r.err}`);
  }
});

test("los workers del orquestador: con su tipo, deducido, de lectura o el de respaldo", () => {
  const con = (o: object) => tipoAlSalir(construirArgsWorkerPa({ proyecto: "atlas", tarea: VAGA, tipo: "", ...o }));
  assert.deepEqual([con({}).rc, con({}).tipo], [0, "codigo-acotado"]);
  assert.equal(con({ tipo: "debug" }).tipo, "debug");
  assert.equal(con({ leer: true }).tipo, "lectura");
  assert.equal(con({ tarea: "arreglá el bug del login" }).tipo, "debug");
});

test("lanzar_worker sin `tipo`: si no se deduce va con el de respaldo y lo dice; con `id` hereda el de la corrida", async () => {
  const llamadas: string[][] = [];
  const d = { pa: async (a: string[]) => (llamadas.push(a), { rc: 0, out: "ok", err: "" }), motor: async () => null };
  const lanzar = async (x: object) => {
    const r = (await atender({ id: 1, method: "tools/call", params: { name: "lanzar_worker", arguments: { proyecto: "atlas", tarea: VAGA, ...x } } }, d, {})) as any;
    return { texto: r.result.content[0].text as string, args: llamadas.at(-1)!, ...tipoAlSalir(llamadas.at(-1)!) };
  };
  const vaga = await lanzar({});
  assert.deepEqual([vaga.rc, vaga.tipo], [0, "codigo-acotado"]);
  assert.match(vaga.texto, /salió como codigo-acotado/);
  const deducida = await lanzar({ tarea: "arreglá el bug del login" });
  assert.deepEqual([deducida.args.includes("--tipo"), deducida.tipo, deducida.texto], [false, "debug", "ok"], "lo deduce y lo dice pa");
  assert.equal((await lanzar({ tipo: "final" })).tipo, "final");
  const sigue = await lanzar({ id: ID });
  assert.deepEqual([sigue.rc, sigue.args.includes("--tipo")], [0, false], "un tipo dado haría elegir modelo de nuevo");
});

test("adentro de pa: el hijo de --async, el que sigue otra corrida, --rubrica, --fase y --autocompact", () => {
  const hijo = argsHijo({ proyecto: "demo", modelo: M, tarea: VAGA });
  assert.equal(tipoAlSalir(hijo, { PA_ASYNC: "1" }).rc, 0);
  assert.equal(tipoAlSalir(argsHijo({ proyecto: "demo", modelo: M, tarea: VAGA, retomaDe: ID }), { PA_ASYNC: "1" }).rc, 0);
  assert.equal(tipoAlSalir(["demo", "--seguir", "--id", ID, VAGA]).rc, 0);
  assert.equal(tipoAlSalir(["demo", "--seguir-con", M, "--id", ID, VAGA]).rc, 0);
  const rubrica = tipoAlSalir(["demo", "--rubrica", "A=chico B=ejecutar C=completo D=bajo E=si", VAGA]);
  assert.deepEqual([rubrica.rc, rubrica.tipo], [0, "codigo-acotado"], rubrica.err);
  for (const extra of [["--fase", "F5"], ["--autocompact", "300000"]]) assert.equal(tipoAlSalir(["demo", ...extra, "arreglá el bug"]).tipo, "debug", extra[0]);
});

test("toda prueba que corre el `pa` de verdad arma su entorno con entorno-pa.ts: las PA_* de quien la corre no le cambian el resultado", () => {
  const corren = readdirSync(import.meta.dirname)
    .filter((f) => f.endsWith(".test.ts") && f !== path.basename(import.meta.filename))
    .map((f) => [f, readFileSync(path.join(import.meta.dirname, f), "utf8")] as const)
    .filter(([, t]) => /^[^'"`\n]*spawn(?:Sync)?\(path\.join\(MOTOR, "bin", "pa"\)/m.test(t));
  assert.ok(corren.length >= 8, `sólo ${corren.length}: ¿cambió la forma de lanzarlo?`);
  assert.deepEqual(corren.filter(([, t]) => !t.includes('from "./entorno-pa.ts"')).map(([f]) => f), []);
});
