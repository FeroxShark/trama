import { test } from "node:test";
import assert from "node:assert/strict";
import { correrConsulta } from "../electron/opencode.ts";
import { olvidarConsultas, recordar } from "../electron/opencode-consulta.ts";

test("las consultas de opencode van con --standalone, de a una y sin repetir la de login", async () => {
  olvidarConsultas();
  const vistos: string[] = [];
  let vivos = 0;
  let maximo = 0;
  const correr = async (_b: string, a: string[]) => {
    vistos.push(a.join(" "));
    maximo = Math.max(maximo, ++vivos);
    await new Promise((r) => setImmediate(r));
    vivos--;
    return "ok";
  };
  await Promise.all([
    correrConsulta("oc", ["auth", "list"], 1, correr),
    correrConsulta("oc", ["auth", "list"], 1, correr),
    correrConsulta("oc", ["models"], 1, correr),
    correrConsulta("oc", ["providers", "list"], 1, correr),
  ]);
  assert.deepEqual(vistos, ["auth list --standalone", "models --standalone", "providers list --standalone"]);
  assert.equal(maximo, 1);
});

test("un opencode 1.x, que no conoce --standalone, se consulta sin él; una falla no se recuerda", async () => {
  olvidarConsultas();
  const vistos: string[] = [];
  const viejo = async (_b: string, a: string[]) => {
    vistos.push(a.join(" "));
    if (a.includes("--standalone")) throw Object.assign(new Error("x"), { stderr: "Unrecognized flag: --standalone" });
    return "1.x";
  };
  assert.equal(await correrConsulta("oc1", ["auth", "list"], 1, viejo), "1.x");
  assert.deepEqual(vistos, ["auth list --standalone", "auth list"]);
  await assert.rejects(recordar("k", 1000, async () => Promise.reject(new Error("caído"))));
  assert.equal(await recordar("k", 1000, async () => 2), 2);
  assert.equal(await recordar("k", 1000, async () => 3), 2);
  assert.equal(await recordar("k", 1000, async () => 4, () => Date.now() + 5000), 4);
});
