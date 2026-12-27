import assert from "node:assert/strict";
import { readFile, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { aclarar, direcciones, mostrar, ocultar, oscurecer, ponerBandera, sacarBandera, type Deps } from "../electron/privado/pantalla.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const pid = 12345;
const dosVentanas = [{ pid, address: "0x1A" }, { pid, address: "0x2b" }];

async function entorno(t: TestContext, ejecutar: Deps["ejecutar"] = async () => {
  assert.fail("no se esperaba ejecutar comandos");
}) {
  const runtime = carpetaTemporal("trama-pantalla-");
  t.after(() => rm(runtime, { recursive: true, force: true }));
  const d: Deps = { runtime, pid, hyprland: true, ejecutar };
  return { d, bandera: join(runtime, "trama", "privado-visible") };
}

test("la bandera guarda el pid con permisos privados y se puede sacar dos veces", async (t) => {
  const { d, bandera } = await entorno(t);
  await ponerBandera(d);
  assert.equal(await readFile(bandera, "utf8"), "12345\n");
  if (process.platform !== "win32") {
    assert.equal((await stat(bandera)).mode & 0o777, 0o600);
    assert.equal((await stat(join(d.runtime, "trama"))).mode & 0o777, 0o700);
  }
  await sacarBandera(d);
  await sacarBandera(d);
  await assert.rejects(stat(bandera), { code: "ENOENT" });
});

test("direcciones prefiere el pid, usa la clase como respaldo y descarta direcciones inválidas", async (t) => {
  const llamadas: string[][] = [];
  const { d } = await entorno(t, async (cmd, args) => {
    llamadas.push([cmd, ...args]);
    return JSON.stringify([
      ...dosVentanas,
      { pid, address: "0x3'abc" },
      { pid, address: "0x4 abc" },
      { pid: 999, class: "TrAmA", address: "0x5" },
      { pid: 999, class: "trama", address: "0x6 abc" },
      { pid: 999, class: "trama-otra", address: "0x7" },
    ]);
  });
  assert.deepEqual(await direcciones(d), ["0x1A", "0x2b"]);
  assert.deepEqual(await direcciones({ ...d, pid: 1 }), ["0x5"]);
  assert.deepEqual(await direcciones({ ...d, hyprland: false }), []);
  assert.deepEqual(llamadas, [["hyprctl", "clients", "-j"], ["hyprctl", "clients", "-j"]]);
  assert.deepEqual(await direcciones({ ...d, ejecutar: async () => "json inválido" }), []);
});

test("oscurecer exige que se confirmen las dos ventanas", async (t) => {
  const llamadas: string[][] = [];
  let segunda = " 1\n";
  const { d } = await entorno(t, async (cmd, args) => {
    llamadas.push([cmd, ...args]);
    if (args[0] === "clients") return JSON.stringify(dosVentanas);
    if (args[0] === "getprop") return args[1] === "address:0x1A" ? " true\n" : segunda;
    return "ok\n";
  });
  assert.equal(await oscurecer(d), "negro");
  assert.deepEqual(llamadas, [
    ["hyprctl", "clients", "-j"],
    ["hyprctl", "dispatch", "hl.dsp.window.set_prop({ window = 'address:0x1A', prop = 'no_screen_share', value = 'on' })"],
    ["hyprctl", "getprop", "address:0x1A", "no_screen_share"],
    ["hyprctl", "dispatch", "hl.dsp.window.set_prop({ window = 'address:0x2b', prop = 'no_screen_share', value = 'on' })"],
    ["hyprctl", "getprop", "address:0x2b", "no_screen_share"],
  ]);
  segunda = "false\n";
  assert.equal(await oscurecer(d), "sin-soporte");
});

test("usa el dispatcher anterior si Lua falla o responde sin ok", async (t) => {
  const llamadas: string[][] = [];
  let rechazarLua = true;
  const { d } = await entorno(t, async (cmd, args) => {
    llamadas.push([cmd, ...args]);
    if (args[0] === "clients") return JSON.stringify(dosVentanas.slice(0, 1));
    if (args[0] === "getprop") return "true";
    if (args[1] === "setprop") return "ok";
    if (rechazarLua) throw new Error("Lua no disponible");
    return "dispatcher desconocido";
  });
  assert.equal(await oscurecer(d), "negro");
  rechazarLua = false;
  await aclarar(d);
  assert.deepEqual(llamadas, [
    ["hyprctl", "clients", "-j"],
    ["hyprctl", "dispatch", "hl.dsp.window.set_prop({ window = 'address:0x1A', prop = 'no_screen_share', value = 'on' })"],
    ["hyprctl", "dispatch", "setprop", "address:0x1A", "no_screen_share", "1"],
    ["hyprctl", "getprop", "address:0x1A", "no_screen_share"],
    ["hyprctl", "clients", "-j"],
    ["hyprctl", "dispatch", "hl.dsp.window.set_prop({ window = 'address:0x1A', prop = 'no_screen_share', value = 'off' })"],
    ["hyprctl", "dispatch", "setprop", "address:0x1A", "no_screen_share", "0"],
  ]);
});

test("oscurecer devuelve sin soporte si no hay ventanas", async (t) => {
  const { d } = await entorno(t, async () => "[]");
  assert.equal(await oscurecer(d), "sin-soporte");
});

test("mostrar pone la bandera antes de consultar Hyprland y ocultar la borra aunque falle", async (t) => {
  const leidas: string[] = [];
  const { d, bandera } = await entorno(t, async () => {
    leidas.push(await readFile(bandera, "utf8"));
    throw new Error("Hyprland no disponible");
  });
  assert.equal(await mostrar(d), "sin-soporte");
  assert.deepEqual(leidas, ["12345\n"]);
  await ocultar(d);
  assert.deepEqual(leidas, ["12345\n", "12345\n"]);
  await assert.rejects(stat(bandera), { code: "ENOENT" });
});

test("con Moonlight conectado no oscurece, quita no_screen_share y pone igual la bandera; al desconectarse oscurece", async (t) => {
  const valores: string[] = [];
  let conectado = true;
  const { d, bandera } = await entorno(t, async (_cmd, args) => {
    if (args[0] === "clients") return JSON.stringify(dosVentanas.slice(0, 1));
    if (args[0] === "getprop") return "true";
    valores.push(/value = '(on|off)'/.exec(args[1]!)![1]!);
    return "ok";
  });
  d.moonlight = async () => conectado;
  assert.equal(await mostrar(d), "moonlight");
  assert.equal(await mostrar(d, false), "moonlight");
  assert.deepEqual(valores, ["off", "off"]);
  assert.equal(await readFile(bandera, "utf8"), "12345\n");
  conectado = false;
  assert.equal(await mostrar(d), "negro");
  assert.deepEqual(valores, ["off", "off", "on"]);
});

test("si el detector de Moonlight falla se oscurece igual, y sin negro no se oscurece", async (t) => {
  const { d } = await entorno(t, async (_cmd, args) =>
    args[0] === "clients" ? JSON.stringify(dosVentanas.slice(0, 1)) : args[0] === "getprop" ? "true" : "ok");
  d.moonlight = async () => { throw new Error("sin viaje"); };
  assert.equal(await mostrar(d), "negro");
  assert.equal(await mostrar(d, false), "sin-soporte");
});
