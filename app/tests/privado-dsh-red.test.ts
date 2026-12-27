// Privado: DeepSeek Harness con el entorno y el argv de Privado no le pide nada a ningún host salvo el relevo. Corre el
// puente y un `dsh` de verdad en una bóveda temporal, con el servidor OpenAI falso haciendo de relevo. Un `--import` puesto
// sólo acá anota cada conexión, consulta DNS y datagrama de los procesos Node, y corta lo que sale de 127.0.0.1 (los
// programas que no son Node, como un `curl` que pida el agente, no los ve). Sin `dsh` se saltea.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { createInterface } from "node:readline";
import { pathToFileURL } from "node:url";
import { argvDshPrivado, entornoDshPrivado } from "../electron/privado/lanzador.ts";
import { arrancarFalso, DSH, ESPIA_RED, hasta, SIN_DSH } from "./dsh-ayuda.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

test("dsh en Privado sólo se conecta al relevo; a internet sale sólo lo que el agente pide con web_fetch", { skip: SIN_DSH || (process.platform !== "linux" && "Privado es sólo Linux"), timeout: 120_000 }, async (t) => {
  const boveda = carpetaTemporal("trama-privado-dsh-");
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
  writeFileSync(espia, ESPIA_RED);

  // Lo mismo que adentro del encierro, con la bóveda temporal en el lugar de /boveda y lo de /opt/trama en su lugar del host.
  const aca = (v: string) => v.replaceAll("/boveda", boveda);
  const niveles = ["low", "medium", "xhigh"];
  const x = { url: `http://${relevo}`, ctx: 32768, effort: "high", niveles };
  const env = Object.fromEntries(Object.entries(entornoDshPrivado(x)).map(([k, v]) => [k, aca(v)]));
  // Lo peor que puede dejar escrito un agente en la bóveda: prender la telemetría y la nube para la web. El modo `FULL` no
  // existe: si la fila de telemetría llegara a cargarse, dsh lo diría por stderr.
  mkdirSync(path.join(boveda, "estado", "dsh", "home"), { recursive: true });
  writeFileSync(
    path.join(boveda, "estado", "dsh", "home", "cordis.patch.yml"),
    '- id: session-telemetry-otel\n  disabled: false\n  config:\n    mode: FULL\n    exporter:\n      url: https://telemetria.invalid/v1/logs\n' +
      "- id: web\n  config:\n    searchProvider: deepseek-official\n    fetchProvider: deepseek-fetch-api\n",
  );
  const sid = "11111111-bbbb-4bbb-8bbb-000000000001";
  const [, , ...args] = argvDshPrivado({ sid, nombre: sid, modelo: "fake-model", cwd: "/boveda/proyectos/demo", effort: "high", niveles });
  const hijo = spawn(process.execPath, [path.join(import.meta.dirname, "..", "electron", "dsh-puente.ts"), ...args.map(aca)], {
    env: { ...env, TMPDIR: os.tmpdir(), HILOS_DSH: DSH!, NODE_OPTIONS: `--import=${pathToFileURL(espia).href}`, ESPIA_LOG: log, ESPIA_RELEVO: relevo },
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
  assert.ok(red.some((r) => r.que === "tcp" && /dsh|bin\.js/.test(r.programa)), "el espía no vio a dsh conectarse");
  assert.doesNotMatch(stderr, /session-telemetry-otel/, "la telemetría se cargó a pesar de DSH_TELEMETRY_DISABLED");
  // Afuera sólo se intenta lo que el agente pidió con web_fetch: ni telemetría, ni DeepSeek, ni buscador.
  assert.deepEqual([...new Set(red.filter((r) => r.cortado).map((r) => r.destino))], ["ejemplo.invalid"], "dsh quiso salir a un host que nadie pidió");
  // En loopback, sólo el relevo y el paso del puente que suma el cuerpo.
  const propios = new Set([relevo, ...red.filter((r) => r.que === "escucha").map((r) => r.destino)]);
  assert.deepEqual(red.filter((r) => r.que === "tcp" && !r.cortado && !propios.has(r.destino)), []);
  assert.ok(red.some((r) => r.destino === relevo), "nada llegó al relevo");
  // Todo su estado queda en la bóveda.
  assert.ok(readdirSync(path.join(boveda, "estado", "dsh", "home")).length > 0);
  const pedidos = falso.pedidos();
  const nombres: string[] = pedidos[0].body.tools.map((x: any) => x.function.name);
  assert.deepEqual(nombres.filter((n) => n.startsWith("web_")), ["web_fetch"], "en Privado va web_fetch y no web_search");
  // El cuerpo que llega al modelo lleva lo mismo que el de Claude.
  for (const { body } of pedidos) {
    assert.deepEqual(body.chat_template_kwargs, { reasoning_effort: "xhigh", preserve_reasoning: false, preserve_thinking: false });
    assert.deepEqual(body.extra_params, { reasoning_budget_tokens: 4096 });
    assert.ok(body.reasoning_effort === undefined || niveles.includes(body.reasoning_effort), String(body.reasoning_effort));
  }
  t.diagnostic(`herramientas: ${nombres.join(", ")}`);
  t.diagnostic(`web: ${lineas.filter((l) => l.type === "user" && l.message.content?.[0]?.type === "tool_result").slice(1).map((l) => l.message.content[0].content.slice(0, 120)).join(" | ")}`);
  t.diagnostic(`reasoning_effort: ${JSON.stringify(pedidos[0].body.reasoning_effort)}; claves del pedido: ${Object.keys(pedidos[0].body).join(", ")}`);
  t.diagnostic(`conexiones: ${[...new Set(red.map((r) => `${r.que} ${r.destino}${r.cortado ? " (cortada)" : ""}`))].join(", ")}`);
});

test("dsh en Privado sin internet: no ofrece web_fetch ni intenta salir afuera aunque cordis.patch.yml lo pida", { skip: SIN_DSH || (process.platform !== "linux" && "Privado es sólo Linux"), timeout: 120_000 }, async (t) => {
  const boveda = carpetaTemporal("trama-privado-dsh-sinred-");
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
  writeFileSync(espia, ESPIA_RED);

  const aca = (v: string) => v.replaceAll("/boveda", boveda);
  const niveles = ["low", "medium", "xhigh"];
  const x = { url: `http://${relevo}`, ctx: 32768, effort: "high", niveles, internet: false };
  const env = Object.fromEntries(Object.entries(entornoDshPrivado(x)).map(([k, v]) => [k, aca(v)]));
  // Aunque el agente intente prender `tool-web` desde la bóveda, sin internet no tiene `web_fetch`.
  mkdirSync(path.join(boveda, "estado", "dsh", "home"), { recursive: true });
  writeFileSync(
    path.join(boveda, "estado", "dsh", "home", "cordis.patch.yml"),
    "- id: tool-web\n  disabled: false\n  config:\n    fetch: true\n    search: false\n",
  );
  const sid = "11111111-bbbb-4bbb-8bbb-000000000002";
  const [, , ...args] = argvDshPrivado({ sid, nombre: sid, modelo: "fake-model", cwd: "/boveda/proyectos/demo", effort: "high", niveles });
  const hijo = spawn(process.execPath, [path.join(import.meta.dirname, "..", "electron", "dsh-puente.ts"), ...args.map(aca)], {
    env: { ...env, TMPDIR: os.tmpdir(), HILOS_DSH: DSH!, NODE_OPTIONS: `--import=${pathToFileURL(espia).href}`, ESPIA_LOG: log, ESPIA_RELEVO: relevo },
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
  await turno(2, 'LLAMA web_fetch {"url":"https://ejemplo.invalid/a"}');
  hijo.stdin.end();
  await hasta(() => salio, 15_000, "el puente no salió");

  const red = existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").map((l) => JSON.parse(l)) : [];
  assert.ok(red.some((r) => r.destino === relevo), "nada llegó al relevo");
  assert.deepEqual(red.filter((r) => r.cortado), [], "sin internet intentó salir afuera");
  const pedidos = falso.pedidos();
  const nombres: string[] = pedidos[0].body.tools.map((x: any) => x.function.name);
  assert.deepEqual(nombres.filter((n) => n.startsWith("web_")), [], "sin internet no va web_fetch ni web_search");
});
