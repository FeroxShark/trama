// `pa --rinde` y reparto no cuentan las corridas cuya ventana de retrabajo no venció, ni a favor ni en contra (ventana.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { prologo } from "../electron/cli/pa/entorno.ts";
import { cmdRinde } from "../electron/cli/pa/rinde.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const hace = (h: number) => new Date(Date.now() - h * 3600_000).toISOString();

test("rinde: con la ventana abierta no cuenta ni el retrabajo ni la revertida ni el --seguir de esa corrida", () => {
  const state = carpetaTemporal("pa-ventana-");
  const cab = "fecha\tid\tproyecto\tmodelo\teffort\tleer\tseguir\tis_error\ttipo\tintegrada\tretrabajo";
  const fila = (id: string, retrabajo: string, seguir = "0") => `${hace(1)}\t${id}\tdemo\tnuevo\thigh\t0\t${seguir}\tfalse\tfrontend\t1\t${retrabajo}`;
  const medicion = [cab, fila("abierta", "1"), fila("revertida", "1"), fila("seguida", "1", "1"), fila("vieja-mal", "1"), fila("vieja-bien", "0"), ""].join("\n");
  writeFileSync(path.join(state, "medicion.tsv"), medicion);
  mkdirSync(path.join(state, "demo"), { recursive: true });
  writeFileSync(path.join(state, "demo", "seguida.hilo"), "origen=abierta\n");
  const integrada = (h: number, id: string, accion = "integrada") => `${hace(h)}\t${id}\tdemo\tr\tmain\ta\tb\t1\tx\t${accion}`;
  writeFileSync(
    path.join(state, "integradas.tsv"),
    [integrada(2, "abierta"), integrada(2, "revertida"), integrada(1, "revertida", "revertida"), integrada(72, "vieja-mal"), integrada(72, "vieja-bien"), ""].join("\n"),
  );
  let out = "";
  const pa = prologo([], { HOME: state, PA_STATE: state, PATH: process.env.PATH ?? "" }, { out: (s) => (out += s), err: () => {} });
  assert.equal(cmdRinde(pa, ["--json"]), 0);
  const [celda] = (JSON.parse(out) as { celdas: { n: number; con_dato: number; ok: number }[] }).celdas;
  assert.deepEqual([celda!.n, celda!.con_dato, celda!.ok], [5, 2, 1]);
  assert.equal(readFileSync(path.join(state, "medicion.tsv"), "utf8"), medicion, "no reescribe nada");
});
