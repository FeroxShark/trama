// La marca para volver a la vista tras salir a propósito (electron/mostrar.ts).
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { anotarMostrar, cambioDeVersion, gastarMostrar, MOSTRAR_VALE_MS } from "../electron/mostrar.ts";

const tmp = mkdtempSync(path.join(tmpdir(), "trama-mostrar-"));
after(() => rmSync(tmp, { recursive: true, force: true }));
const marca = (n: string) => path.join(tmp, n, "mostrar");

test("a la vista vuelve a la vista, con su foco y la versión que se fue", () => {
  for (const foco of [true, false]) {
    const f = marca(`vista-${foco}`);
    anotarMostrar(f, { visible: true, foco, version: "0.4.1" });
    assert.deepEqual(gastarMostrar(f), { foco, version: "0.4.1" });
  }
});

test("escondida vuelve escondida: no deja marca", () => {
  const f = marca("escondida");
  anotarMostrar(f, { visible: false, foco: false, version: "0.4.1" });
  assert.equal(gastarMostrar(f), null);
});

test("vencida no abre nada, y se borra igual", () => {
  const f = marca("vencida");
  anotarMostrar(f, { visible: true, foco: true, version: "0.4.1" });
  assert.equal(gastarMostrar(f, Date.now() + MOSTRAR_VALE_MS + 1000), null);
  assert.equal(existsSync(f), false);
});

test("se gasta una sola vez", () => {
  const f = marca("una");
  anotarMostrar(f, { visible: true, foco: true, version: "0.4.1" });
  assert.ok(gastarMostrar(f));
  assert.equal(gastarMostrar(f), null);
});

test("rota: escondida, sin tirar error", () => {
  const f = marca("rota");
  anotarMostrar(f, { visible: true, foco: true, version: "0.4.1" });
  for (const basura of ["", "{[", "\0\0\0"]) {
    writeFileSync(f, basura);
    assert.equal(gastarMostrar(f), null);
  }
  // Ni una carpeta donde iba el archivo, ni un lugar donde no se puede escribir.
  assert.equal(gastarMostrar(tmp), null);
  writeFileSync(path.join(tmp, "archivo"), "x");
  anotarMostrar(path.join(tmp, "archivo", "mostrar"), { visible: true, foco: true, version: "1" });
});

test("la del lanzador (`echo foco`) sirve y no trae versión: sin aviso de actualizada", () => {
  const f = path.join(tmp, "lanzador");
  writeFileSync(f, "foco\n");
  const m = gastarMostrar(f);
  assert.deepEqual(m, { foco: true, version: null });
  assert.equal(cambioDeVersion(m, "0.4.2"), false);
});

test("sólo avisa si la versión cambió", () => {
  assert.equal(cambioDeVersion({ foco: true, version: "0.4.1" }, "0.4.2"), true);
  assert.equal(cambioDeVersion({ foco: true, version: "0.4.2" }, "0.4.2"), false);
  assert.equal(cambioDeVersion(null, "0.4.2"), false);
});
