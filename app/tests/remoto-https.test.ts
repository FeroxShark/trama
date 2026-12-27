import assert from "node:assert/strict";
import { existsSync, rmSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { test, type TestContext } from "node:test";
import { carpetaTemporal } from "../scripts/temporales.mjs";

registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith(".") && spec.endsWith(".js") && ctx.parentURL?.includes("/electron/")) {
      const ts = spec.slice(0, -3) + ".ts";
      if (existsSync(new URL(ts, ctx.parentURL))) return next(ts, ctx);
    }
    return next(spec, ctx);
  },
});

const { cliServe, remotoHttps } = await import("../electron/remoto-https.ts");
const nombre = "pc.ejemplo.ts.net";
const ips = ["100.64.1.8", "fd7a:115c:a1e0::8"];
const puerto = 8791;
const destino = `http://${ips[0]}:${puerto}`;
const http = { url: `http://${nombre}:${puerto}/` };
const https = { url: `https://${nombre}:8443/` };
const proxy = (p: number, d = destino) => ({
  TCP: { [p]: { HTTPS: true } },
  Web: { [`${nombre}:${p}`]: { Handlers: { "/": { Proxy: d } } } },
});
const ok = (salida = "") => ({ ok: true, salida, error: "" });

function temporal(t: TestContext) {
  const dir = carpetaTemporal("trama-https-");
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return path.join(dir, "serve.json");
}

function falso(archivo: string, config: object | null = null, crear?: ReturnType<typeof ok>) {
  const pedidos: string[][] = [];
  const correr = async (args: string[]) => {
    pedidos.push(args);
    if (args[0] === "status") return ok(JSON.stringify(config));
    if (args[1] === "off") {
      config = null;
      return ok();
    }
    assert.equal(args[0], "--bg");
    if (crear) return crear;
    config = proxy(Number(args[1].split("=")[1]), args[2]);
    return ok();
  };
  return { remoto: remotoHttps(archivo, "linux", correr), pedidos, correr };
}

test("Serve se crea una vez y se retira al apagar, incluso después de reiniciar Trama", async (t) => {
  const archivo = temporal(t);
  const ts = falso(archivo);
  assert.deepEqual(await ts.remoto.preparar(nombre, ips, puerto), https);
  assert.deepEqual(await ts.remoto.preparar(nombre, ips, puerto), https);
  assert.deepEqual(ts.pedidos.filter((a) => a[0] !== "status"), [["--bg", "--https=8443", destino]]);
  const reinicio = remotoHttps(archivo, "linux", ts.correr);
  await reinicio.apagar(async () => nombre);
  assert.deepEqual(ts.pedidos.at(-1), ["--https=8443", "off"]);
});

test("Serve manual existente en otro puerto se reutiliza y se conserva al apagar", async (t) => {
  const ts = falso(temporal(t), proxy(443, `http://[${ips[1]}]:${puerto}/`));
  assert.deepEqual(await ts.remoto.preparar(nombre, ips, puerto), { url: `https://${nombre}/` });
  await ts.remoto.apagar(async () => nombre);
  assert.deepEqual(ts.pedidos, [["status", "--json"]]);
});

test("al cambiar el puerto HTTP se reemplaza la ruta que creó Trama", async (t) => {
  const ts = falso(temporal(t));
  assert.deepEqual(await ts.remoto.preparar(nombre, ips, puerto), https);
  assert.deepEqual(await ts.remoto.preparar(nombre, ips, puerto + 1), https);
  assert.deepEqual(ts.pedidos.filter((a) => a[0] !== "status"), [
    ["--bg", "--https=8443", destino],
    ["--https=8443", "off"],
    ["--bg", "--https=8443", `http://${ips[0]}:${puerto + 1}`],
  ]);
});

test("un puerto público o con otro Serve configurado queda intacto", async (t) => {
  const ts = falso(temporal(t), {
    ...proxy(443, "http://localhost:8000"),
    AllowFunnel: { [`${nombre}:8443`]: true },
  });
  assert.deepEqual(await ts.remoto.preparar(nombre, ips, puerto), { url: `https://${nombre}:8444/` });
  assert.deepEqual(ts.pedidos.filter((a) => a[0] !== "status"), [["--bg", "--https=8444", destino]]);
});

test("Linux sin operador conserva HTTP y devuelve el aviso para Ajustes", async (t) => {
  const ts = falso(temporal(t), null, {
    ok: false, salida: "", error: "Access denied. To not require root, use 'sudo tailscale set --operator=$USER' once.",
  });
  assert.deepEqual(await ts.remoto.preparar(nombre, ips, puerto), { ...http, aviso: { tipo: "operador" } });
  assert.deepEqual(ts.pedidos.filter((a) => a[0] !== "status"), [["--bg", "--https=8443", destino]]);
});

test("HTTPS deshabilitado conserva HTTP y el enlace de Tailscale, aun con código 0", async (t) => {
  const enlace = "https://login.tailscale.com/f/serve?node=nodo&next=serve";
  for (const respuesta of [{ ...ok(), ok: false }, ok()]) {
    const ts = falso(temporal(t), null, { ...respuesta, salida: `Serve is not enabled on your tailnet.\n\n  ${enlace}\n` });
    assert.deepEqual(await ts.remoto.preparar(nombre, ips, puerto), { ...http, aviso: { tipo: "activar", enlace } });
  }
});

test("Windows encuentra tailscale.exe y lo ejecuta sin consola ni intérprete", async (t) => {
  const exe = "C:\\Program Files\\Tailscale\\tailscale.exe";
  const ts = falso(temporal(t));
  const pedidos: string[][] = [];
  const correr = cliServe("win32", (file, args, opciones, fin) => {
    assert.equal(file, exe);
    assert.equal(opciones.windowsHide, true);
    assert.equal(opciones.windowsVerbatimArguments, false);
    pedidos.push(args);
    void ts.correr(args.slice(1)).then((r) => fin(null, r.salida, r.error));
  }, (f) => f === exe);
  const r = remotoHttps(temporal(t), "win32", correr);
  assert.deepEqual(await r.preparar(nombre, ips, puerto), https);
  assert.deepEqual(pedidos, [
    ["serve", "status", "--json"],
    ["serve", "--bg", "--https=8443", destino],
    ["serve", "status", "--json"],
  ]);
});
