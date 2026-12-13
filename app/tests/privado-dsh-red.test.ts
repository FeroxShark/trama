// Privado: DeepSeek Harness con el entorno y el argv de Privado no le pide nada a ningún host salvo el relevo. Corre el
// puente y un `dsh` de verdad en una bóveda temporal, con el servidor OpenAI falso haciendo de relevo. Un `--import` puesto
// sólo acá anota cada conexión, consulta DNS y datagrama de los procesos Node, y corta los que no van al relevo (los
// programas que no son Node, como un `curl` que pida el agente, no los ve). Sin `dsh` se saltea.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { createInterface } from "node:readline";
import { pathToFileURL } from "node:url";
import { argvDshPrivado, entornoDshPrivado } from "../electron/privado/lanzador.ts";
import { arrancarFalso, DSH, hasta, SIN_DSH } from "./dsh-ayuda.ts";

const ESPIA = `
import dgram from "node:dgram";
import dns from "node:dns";
import { appendFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import net from "node:net";

const anotar = (que, destino, cortado) => appendFileSync(process.env.ESPIA_LOG, JSON.stringify({ que, destino, cortado, programa: process.argv[1] ?? "" }) + "\\n");
const conectar = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...a) {
  const o = Array.isArray(a[0]) ? a[0][0] : a[0];
  // Un socket unix no sale de la máquina (y el encierro no ve los del host).
  if (typeof o === "string" || o?.path) return conectar.apply(this, a);
  const destino = typeof o === "object" ? (o.host ?? "localhost") + ":" + o.port : (typeof a[1] === "string" ? a[1] : "localhost") + ":" + o;
  const cortado = destino !== process.env.ESPIA_RELEVO;
  anotar("tcp", destino, cortado);
  if (!cortado) return conectar.apply(this, a);
  process.nextTick(() => this.destroy(new Error("sin red: " + destino)));
  return this;
};
const sinNombre = (nombre) => Object.assign(new Error("sin DNS: " + nombre), { code: "ENOTFOUND" });
for (const [modulo, promesa] of [[dns, false], [dns.promises, true]])
  for (const clave of Object.keys(modulo).filter((k) => k === "lookup" || k.startsWith("resolve"))) {
    const original = modulo[clave];
    modulo[clave] = function (nombre, ...resto) {
      if (net.isIP(nombre) || nombre === "localhost") return original.call(this, nombre, ...resto);
      anotar("dns", nombre, true);
      if (promesa) return Promise.reject(sinNombre(nombre));
      process.nextTick(resto.at(-1), sinNombre(nombre));
    };
  }
for (const clave of ["send", "connect"])
  dgram.Socket.prototype[clave] = function () {
    anotar("udp", clave, true);
    throw new Error("sin red (udp)");
  };
syncBuiltinESMExports();
`;

test("dsh en Privado sólo se conecta al relevo, aunque el modelo pida usar la web", { skip: SIN_DSH || (process.platform !== "linux" && "Privado es sólo Linux"), timeout: 120_000 }, async (t) => {
  const boveda = mkdtempSync(path.join(os.tmpdir(), "trama-privado-dsh-"));
  const cwd = path.join(boveda, "proyectos", "demo");
  mkdirSync(cwd, { recursive: true });
  const falso = await arrancarFalso(boveda);
  t.after(() => {
    falso.cerrar();
    rmSync(boveda, { recursive: true, force: true });
  });
  const relevo = new URL(falso.baseURL).host;
  const espia = path.join(boveda, "espia.mjs");
  const log = path.join(boveda, "red.jsonl");
  writeFileSync(espia, ESPIA);

  // Lo mismo que adentro del encierro, con la bóveda temporal en el lugar de /boveda y lo de /opt/trama en su lugar del host.
  const aca = (v: string) => v.replaceAll("/boveda", boveda);
  const env = Object.fromEntries(Object.entries(entornoDshPrivado({ url: `http://${relevo}`, ctx: 32768 })).map(([k, v]) => [k, aca(v)]));
  const sid = "11111111-bbbb-4bbb-8bbb-000000000001";
  const [, , ...args] = argvDshPrivado({ sid, nombre: sid, modelo: "fake-model", cwd: "/boveda/proyectos/demo", effort: "high" });
  const hijo = spawn(process.execPath, [path.join(import.meta.dirname, "..", "electron", "dsh-puente.ts"), ...args.map(aca)], {
    env: { ...env, HILOS_DSH: DSH!, NODE_OPTIONS: `--import=${pathToFileURL(espia).href}`, ESPIA_LOG: log, ESPIA_RELEVO: relevo },
    stdio: ["pipe", "pipe", "pipe"],
  });
  t.after(() => hijo.kill("SIGKILL"));
  const lineas: any[] = [];
  let stderr = "";
  let salio = false;
  createInterface({ input: hijo.stdout }).on("line", (l) => lineas.push(JSON.parse(l)));
  hijo.stderr.on("data", (d) => (stderr += d));
  hijo.on("exit", () => (salio = true));
  const turno = async (n: number, texto: string) => {
    hijo.stdin.write(JSON.stringify({ type: "user", message: { role: "user", content: texto } }) + "\n");
    await hasta(() => lineas.filter((l) => l.type === "result").length >= n, 60_000, `el turno ${n} no terminó; stderr: ${stderr.slice(-800)}`);
    assert.equal(lineas.filter((l) => l.type === "result")[n - 1].is_error, false, stderr.slice(-800));
  };
  await turno(1, "hola");
  await turno(2, "HERRAMIENTA hacelo");
  await turno(3, 'LLAMA web_fetch {"url":"https://ejemplo.invalid/a"}');
  await turno(4, 'LLAMA web_search {"queries":["algo"]}');
  hijo.stdin.end();
  await hasta(() => salio, 15_000, "el puente no salió");

  const red = existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").map((l) => JSON.parse(l)) : [];
  assert.ok(red.some((r) => r.destino === relevo && /dsh|bin\.js/.test(r.programa)), "el espía no vio a dsh hablar con el relevo");
  assert.deepEqual(red.filter((r) => r.cortado), [], "dsh quiso salir a un host que no es el relevo");
  // Todo su estado queda en la bóveda.
  assert.ok(readdirSync(path.join(boveda, "estado", "dsh", "home")).length > 0);
  const pedidos = falso.pedidos();
  const nombres: string[] = pedidos[0].body.tools.map((x: any) => x.function.name);
  assert.deepEqual(nombres.filter((n) => n.startsWith("web_")), [], "las herramientas web de dsh van apagadas en Privado");
  t.diagnostic(`herramientas: ${nombres.join(", ")}`);
  t.diagnostic(`web: ${lineas.filter((l) => l.type === "user" && l.message.content?.[0]?.type === "tool_result").slice(1).map((l) => l.message.content[0].content.slice(0, 120)).join(" | ")}`);
  t.diagnostic(`reasoning_effort: ${JSON.stringify(pedidos[0].body.reasoning_effort)}; claves del pedido: ${Object.keys(pedidos[0].body).join(", ")}`);
  t.diagnostic(`conexiones: ${red.length}, todas a ${[...new Set(red.map((r) => r.destino))].join(", ")}`);
});
