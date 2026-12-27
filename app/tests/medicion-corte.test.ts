// La columna `corte` de medicion.tsv (2026-12-17): una corrida que terminó por un límite de uso no es dato del modelo (ni en `pa --rinde` ni en
// reparto) y se cuenta aparte; si la retomó otro, el corte es del que se cortó y el dato del que terminó. Sin la columna, todo sigue igual.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { after, test } from "node:test";
import { datoDeFila, leerCorte, textoCorte } from "../electron/cli/pa/dato-medicion.ts";
import type { Pa } from "../electron/cli/pa/entorno.ts";
import { MEDICION_HEADER, medir } from "../electron/cli/pa/ganchos.ts";
import type { Lanzamiento } from "../electron/cli/pa/lanzar.ts";
import { celdasPor, cmdRinde, cortesPor } from "../electron/cli/pa/rinde.ts";
import { leerMedicion, muestra } from "../electron/cli/reparto-costo.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const raiz = carpetaTemporal("medicion-corte-");
after(() => rmSync(raiz, { recursive: true, force: true }));
const HOY = new Date().toISOString();
const fila = (o: Record<string, string>, header = MEDICION_HEADER) => header.split("\t").map((k) => ({ fecha: HOY, proyecto: "demo", effort: "high", leer: "0", tipo: "debug", ...o })[k] ?? "").join("\t");
const CODEX = "codex:gpt-6.2-sol-high";
const TSV = [
  MEDICION_HEADER,
  fila({ id: "1", modelo: "claude-sonnet-5-5", is_error: "true", corte: "cupo" }),
  fila({ id: "2", modelo: "claude-sonnet-5-5", integrada: "1", retrabajo: "0", corte: CODEX }),
  fila({ id: "3", modelo: "claude-sonnet-5-5", integrada: "0" }),
].join("\n") + "\n";

test("textoCorte y leerCorte van y vuelven", () => {
  for (const [final, antes] of [[true, []], [false, [CODEX]], [true, [CODEX, "claude-sonnet-5-5"]], [false, []]] as [boolean, string[]][])
    assert.deepEqual(leerCorte(textoCorte(final, antes)), { final, antes });
  assert.deepEqual(leerCorte(undefined), { final: false, antes: [] });
});

test("datoDeFila descarta la que terminó cortada y conserva la que otro retomó", () => {
  assert.deepEqual(datoDeFila({ leer: false, integrada: "", retrabajo: "", is_error: "true", corte: "cupo" }), { dato: false, ok: false });
  assert.deepEqual(datoDeFila({ leer: true, integrada: "", retrabajo: "", is_error: "true", corte: `cupo ${CODEX}` }), { dato: false, ok: false });
  assert.deepEqual(datoDeFila({ leer: false, integrada: "1", retrabajo: "0", corte: CODEX }), { dato: true, ok: true });
});

test("rinde y la muestra de costo no cuentan el corte; los cortes salen aparte, por modelo", () => {
  const [c] = celdasPor(TSV, "2000", "tipo");
  assert.deepEqual([c!.n, c!.dato, c!.ok], [2, 2, 1]);
  const m = muestra(leerMedicion(TSV), { tipo: "debug", modelo: "claude-sonnet-5-5", effort: "high" }, "2000-01-01");
  assert.deepEqual([m.dato, m.ok], [2, 1]);
  const cortes = cortesPor(TSV, "2000");
  assert.deepEqual(cortes.map((x) => [x.n, x.siguio]), [[1, 0], [1, 1]]);
  assert.match(cortes[1]!.modelo, /^codex:/);
});

test("pa --rinde muestra los cortes en texto y JSON, y sin cortes no agrega nada", () => {
  const correr = (tsv: string, ...a: string[]) => {
    writeFileSync(path.join(raiz, "medicion.tsv"), tsv);
    let o = "";
    cmdRinde({ env: {}, state: raiz, io: { out: (t: string) => void (o += t), err: () => {} } } as unknown as Pa, a);
    return o;
  };
  assert.match(correr(TSV), /cortes por cupo.*\nmodelo +n +siguió\nclaude-sonnet-5-5 +1 +0\ncodex:\S+ +1 +1\n/);
  assert.equal((JSON.parse(correr(TSV, "--json")) as { cortes: unknown[] }).cortes.length, 2);
  // un archivo de antes, sin la columna: se lee igual
  const viejo = MEDICION_HEADER.split("\t").slice(0, -1).join("\t");
  const tsvViejo = [viejo, fila({ id: "1", modelo: "claude-sonnet-5-5", integrada: "1", retrabajo: "0" }, viejo), fila({ id: "2", modelo: "claude-sonnet-5-5", is_error: "true" }, viejo)].join("\n") + "\n";
  assert.doesNotMatch(correr(tsvViejo), /cortes/);
  const [c] = celdasPor(tsvViejo, "2000", "tipo");
  assert.deepEqual([c!.n, c!.dato, c!.ok], [2, 2, 1]);
});

test("medir anota el corte y pone al día el header de un archivo viejo sin perder sus filas", async () => {
  const state = path.join(raiz, "medir");
  mkdirSync(state);
  const f = path.join(state, "medicion.tsv");
  const viejo = MEDICION_HEADER.split("\t").slice(0, -1).join("\t");
  writeFileSync(f, `${viejo}\n${fila({ id: "vieja", modelo: "m" }, viejo)}\n`);
  const out = path.join(state, "x.json");
  writeFileSync(out, JSON.stringify({ is_error: true, result: "usage limit" }));
  const pa = { env: {}, plat: process.platform, home: state, state, plan: "pro" } as unknown as Pa;
  const l = (o: object) => ({ out, jsonPrevio: "", c: { ts: "nueva", slug: "demo", modelo: "m", esfuerzo: "high" }, ...o }) as unknown as Lanzamiento;
  await medir(pa, l({ cupoCorte: true, cortes: [CODEX] }));
  await medir(pa, l({ finPorCupo: true }));
  await medir(pa, l({}));
  const ls = readFileSync(f, "utf8").replace(/\n$/, "").split("\n");
  assert.equal(ls[0], MEDICION_HEADER);
  assert.match(ls[1]!, /\tvieja\t/);
  assert.deepEqual(ls.slice(2).map((x) => x.split("\t")[MEDICION_HEADER.split("\t").length - 1]), [`cupo ${CODEX}`, "cupo", ""]);
});
