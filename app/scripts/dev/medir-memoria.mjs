#!/usr/bin/env node
// Cuánta memoria usa el motor: levanta uno AISLADO (HOME, HILOS_STATE y PA_STATE en un tmp, datos inventados) con unos 90 chats,
// transcripts de decenas de MB, cientos de corridas y la memoria buscable prendida (embebedor de mentira), y mide en tres momentos:
// al arrancar, con todo cargado y después de simular uso. También el pico de `pa --hilos --json`, que el motor corre seguido.
//   npx tsc -p tsconfig.electron.json && node scripts/dev/medir-memoria.mjs [--dist <otro dist-electron>] [--vueltas N] [--foto] [--dejar]
// `--foto` deja un .heapsnapshot en cada momento (queda en el tmp, que entonces no se borra). Sólo Linux.
import { spawn, spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { randomBytes, randomUUID } from "node:crypto";
import http from "node:http";
import path from "node:path";
import { ELECTRON, lanzarElectron } from "../electron-aislado.mjs";

const APP = path.resolve(import.meta.dirname, "..", "..");
const arg = (n, d) => (process.argv.includes(n) ? process.argv[process.argv.indexOf(n) + 1] : d);
const DIST = path.resolve(arg("--dist", path.join(APP, "dist-electron")));
const VUELTAS = Number(arg("--vueltas", 30));
const FOTO = process.argv.includes("--foto");
const DEJAR = FOTO || process.argv.includes("--dejar");

const tmp = mkdtempSync("/tmp/mm-");
const home = path.join(tmp, "home");
const estado = path.join(tmp, "estado");
const paState = path.join(tmp, "pa");
const run = path.join(tmp, "run");
const claude = path.join(home, ".claude");
const proyectos = path.join(claude, "projects", home.replace(/[^A-Za-z0-9]/g, "-"));
for (const d of [proyectos, estado, paState, path.join(home, ".config", "trama"), path.join(tmp, "build")]) mkdirSync(d, { recursive: true });
mkdirSync(run, { mode: 0o700 });

// ------------------------------------------------------------------------------------------------ datos inventados
const palabras = "el motor lee el transcript por partes y guarda sólo lo que hace falta para mostrar la conversación de cada chat abierto".split(" ");
let semilla = 7;
const azar = (n) => (semilla = (semilla * 48271) % 2147483647) % n;
const texto = (bytes) => {
  let s = "";
  while (s.length < bytes) s += palabras[azar(palabras.length)] + (azar(12) ? " " : ".\n");
  return s;
};
const imagen = () => randomBytes(150_000).toString("base64");

/** Una vuelta de conversación: pedido, herramienta, su resultado y la respuesta. `padre` encadena los uuid. */
function vuelta(sid, padre, ts, conImagen) {
  const u = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
  const tu = `toolu_${randomUUID().replaceAll("-", "")}`;
  const base = { sessionId: sid, cwd: home, version: "2.0.0", isSidechain: false, userType: "external" };
  const usage = { input_tokens: 4, cache_creation_input_tokens: 900, cache_read_input_tokens: 80_000, output_tokens: 700, cache_creation: { ephemeral_1h_input_tokens: 900 } };
  const contenido = conImagen ? [{ type: "image", source: { type: "base64", media_type: "image/png", data: imagen() } }, { type: "text", text: texto(200) }] : texto(300);
  const lineas = [
    { ...base, type: "user", uuid: u[0], parentUuid: padre, timestamp: ts, message: { role: "user", content: contenido } },
    { ...base, type: "assistant", uuid: u[1], parentUuid: u[0], timestamp: ts, message: { id: `msg_${u[1]}`, model: "claude-opus-5-6", role: "assistant", content: [{ type: "tool_use", id: tu, name: "Bash", input: { command: texto(300) } }], usage } },
    { ...base, type: "user", uuid: u[2], parentUuid: u[1], timestamp: ts, message: { role: "user", content: [{ type: "tool_result", tool_use_id: tu, content: texto(6000 + azar(14_000)) }] }, toolUseResult: { stdout: texto(4000) } },
    { ...base, type: "assistant", uuid: u[3], parentUuid: u[2], timestamp: ts, message: { id: `msg_${u[3]}`, model: "claude-opus-5-6", role: "assistant", content: [{ type: "text", text: texto(1500) }], usage } },
  ];
  return { texto: lineas.map((l) => JSON.stringify(l) + "\n").join(""), cola: u[3] };
}

const colas = new Map();
function escribirTranscript(sid, mb, dir = proyectos) {
  const f = path.join(dir, `${sid}.jsonl`);
  let padre = null;
  let total = 0;
  let i = 0;
  let trozo = "";
  while (total < mb * 1e6) {
    const v = vuelta(sid, padre, new Date(Date.now() - 3600_000).toISOString(), i++ % 12 === 0);
    padre = v.cola;
    trozo += v.texto;
    total += v.texto.length;
    if (trozo.length > 4e6) (appendFileSync(f, trozo), (trozo = ""));
  }
  appendFileSync(f, trozo);
  colas.set(sid, padre);
  return f;
}

const ahora = Math.floor(Date.now() / 1000);
// 90 chats: el peso real está en pocos.
const tamanos = [90, 70, ...Array(8).fill(25), ...Array(20).fill(6), ...Array(60).fill(0.6)];
const chats = tamanos.map((mb, i) => ({ sid: randomUUID(), mb, i }));
for (const c of chats) escribirTranscript(c.sid, c.mb);
writeFileSync(
  path.join(estado, "lideres.json"),
  JSON.stringify({ version: 1, lideres: chats.map((c) => ({ sid: c.sid, nombre: `chat ${c.i}`, modelo: "claude-opus-5-6", effort: "high", creado: ahora - 86400, ultimo: ahora - c.i * 60, cache_ttl_s: 3600, cwd: home })) }),
);

// 400 corridas de `pa` de los últimos días, cada una con su transcript.
const workers = path.join(claude, "projects", "-tmp-trabajo");
mkdirSync(workers, { recursive: true });
const dos = (n) => String(n).padStart(2, "0");
const sello = (d) => `${d.getFullYear()}${dos(d.getMonth() + 1)}${dos(d.getDate())}-${dos(d.getHours())}${dos(d.getMinutes())}${dos(d.getSeconds())}`;
const corridas = [];
for (let i = 0; i < 400; i++) {
  const slug = `proy${i % 8}`;
  const d = path.join(paState, slug);
  mkdirSync(d, { recursive: true });
  const id = `${sello(new Date((ahora - 300 - i * 900) * 1000))}-${1000 + i}`;
  const sid = randomUUID();
  escribirTranscript(sid, i < 40 ? 3 : 0.4, workers);
  writeFileSync(path.join(d, `${id}.hilo`), `tarea=${texto(200).replaceAll("\n", " ")}\nmodelo=claude-sonnet-5-6\njefe_id=${chats[i % 90].sid}\n`);
  writeFileSync(path.join(d, `${id}.sid`), `${sid}\n`);
  writeFileSync(path.join(d, `${id}.json`), JSON.stringify({ type: "result", session_id: sid, duration_ms: 60_000, result: `RESULTADO: ${texto(1500)}\nDECISION: nada\nSIGUE: nada` }));
  writeFileSync(path.join(d, `${id}.listo`), "rc=0\n");
  corridas.push({ id, slug });
}

// Memoria buscable: documentos que el indexador va a leer, con un embebedor de mentira.
for (let i = 0; i < 600; i++) {
  const d = path.join(home, "Proyectos", `proy${i % 8}`, "docs");
  mkdirSync(d, { recursive: true });
  writeFileSync(path.join(d, `nota-${i}.md`), Array.from({ length: 30 }, (_, j) => `## Parte ${j}\n\n${texto(1200)}\n`).join("\n"));
}
const embebedor = http.createServer((q, r) => {
  let t = "";
  q.on("data", (d) => (t += d));
  q.on("end", () => {
    if (q.url === "/health") return r.end("{}");
    const n = [JSON.parse(t || "{}").input ?? ""].flat().length;
    r.end(JSON.stringify({ data: Array.from({ length: n }, (_, index) => ({ index, embedding: Array.from({ length: 512 }, () => Math.random() - 0.5) })) }));
  });
});
await new Promise((ok) => embebedor.listen(0, "127.0.0.1", ok));
writeFileSync(path.join(home, ".config", "trama", "memoria.json"), JSON.stringify({ activada: true, url: `http://127.0.0.1:${embebedor.address().port}` }));

// ------------------------------------------------------------------------------------------------ el motor
const gancho = path.join(tmp, "gancho.mjs");
writeFileSync(
  gancho,
  `import { writeFileSync, existsSync, renameSync } from "node:fs";
import v8 from "node:v8";
const dir = ${JSON.stringify(tmp)};
process.on("SIGUSR2", () => {
  globalThis.gc?.(); globalThis.gc?.();
  const m = process.memoryUsage();
  if (existsSync(dir + "/foto")) v8.writeHeapSnapshot(dir + "/" + Date.now() + ".heapsnapshot");
  writeFileSync(dir + "/uso.tmp", JSON.stringify(m));
  renameSync(dir + "/uso.tmp", dir + "/uso.json");
});
process.on("exit", () => { if (process.argv.includes("--hilos")) writeFileSync(dir + "/pa-pico", String(process.resourceUsage().maxRSS)); });
`,
);
if (FOTO) writeFileSync(path.join(tmp, "foto"), "");
writeFileSync(path.join(tmp, "sin-juego"), `#!/bin/sh\necho '{"estado":"no"}'\n`, { mode: 0o755 });
const env = {
  PATH: process.env.PATH,
  HOME: home,
  XDG_RUNTIME_DIR: run,
  HILOS_STATE: estado,
  HILOS_SESIONES: path.join(tmp, "sesiones"),
  CLAUDE_CONFIG_DIR: claude,
  PA_STATE: paState,
  PA_PROJ: path.join(claude, "projects"),
  PROYECTOS_REGISTRY: path.join(tmp, "registry.json"),
  HILOS_CLAUDE: path.join(APP, "scripts", "claude-falso.mjs"),
  HILOS_TABLERO: "/bin/false",
  HILOS_TAILSCALE: "/bin/false",
  // Sin juego abierto y sin GPU: si no, la memoria buscable queda en pausa y no se indexa.
  TRAMA_TOPE_JUEGO: path.join(tmp, "sin-juego"),
  HILOS_VRAM: "/bin/false",
  HILOS_BUILD: path.join(tmp, "build"),
  TABLERO_DIR: path.join(tmp, "tablero"),
  ELECTRON_RUN_AS_NODE: "1",
};
const motor = lanzarElectron(["--expose-gc", "--import", gancho, path.join(DIST, "motor.js")], { env, stdio: ["ignore", "ignore", "pipe"] });
let errores = "";
motor.stderr.on("data", (d) => (errores = (errores + d).slice(-4000)));
const sock = path.join(run, "trama", "motor.sock");
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
async function hasta(cond, ms = 60_000) {
  const fin = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > fin || motor.exitCode !== null) throw new Error(`el motor no llegó: ${errores}`);
    await dormir(100);
  }
}

let fallos = 0;
let tiempos = {};
/** Cuánto tardó cada canal: la mediana y el total. */
const resumenTiempos = () =>
  Object.fromEntries(Object.entries(tiempos).map(([c, l]) => [c, { veces: l.length, "mediana ms": Math.round([...l].sort((a, b) => a - b)[l.length >> 1]), "total s": +(l.reduce((a, b) => a + b, 0) / 1000).toFixed(1) }]));
const llamar = (canal, ...args) =>
  new Promise((ok, mal) => {
    const desde = performance.now();
    const llave = readFileSync(path.join(path.dirname(sock), "ventana.llave"), "utf8").trim();
    const r = http.request({ socketPath: sock, path: "/rpc", method: "POST", headers: { "content-type": "application/json", "x-trama-cliente": "c0ffee01", "x-trama-llave": llave } }, (res) => {
      let t = "";
      res.setEncoding("utf8");
      res.on("data", (d) => (t += d));
      res.on("end", () => {
        const j = JSON.parse(t);
        (tiempos[canal] ??= []).push(performance.now() - desde);
        if (!j.ok && fallos++ < 5) console.error(`[${canal}] ${j.error}`);
        ok(j.valor);
      });
    });
    r.on("error", mal);
    r.end(JSON.stringify({ canal, args }));
  });

const kb = (pid, campo) => Number(new RegExp(`${campo}:\\s+(\\d+)`).exec(readFileSync(`/proc/${pid}/status`, "utf8"))?.[1] ?? 0);
const MB = (n) => Math.round(n / 1048576);
const filas = [];
async function medir(momento) {
  await dormir(2000);
  rmSync(path.join(tmp, "uso.json"), { force: true });
  motor.kill("SIGUSR2");
  await hasta(() => existsSync(path.join(tmp, "uso.json")), 300_000);
  const m = JSON.parse(readFileSync(path.join(tmp, "uso.json"), "utf8"));
  filas.push({ momento, "RSS MB": Math.round(kb(motor.pid, "VmRSS") / 1024), "pico MB": Math.round(kb(motor.pid, "VmHWM") / 1024), "heap MB": MB(m.heapUsed), "total del heap MB": MB(m.heapTotal), "externa MB": MB(m.external) });
  console.log(filas.at(-1));
}

/** Un paso de la carga, con su pico propio (`clear_refs` 5 reinicia VmHWM) y lo que queda después. */
const picos = [];
async function paso(nombre, fn) {
  writeFileSync(`/proc/${motor.pid}/clear_refs`, "5");
  const t = Date.now();
  await fn();
  picos.push({ paso: nombre, "pico MB": Math.round(kb(motor.pid, "VmHWM") / 1024), "queda MB": Math.round(kb(motor.pid, "VmRSS") / 1024), s: (Date.now() - t) / 1000 });
  console.log(JSON.stringify(picos.at(-1)));
}

const indexado = async () => {
  for (let i = 0; i < 600; i++) {
    const e = await llamar("memoria:estado");
    if (e?.ultima_barrida && (e.indice?.documentos?.doc ?? 0) >= 600 && !e.servicio?.procesando) return e;
    await dormir(500);
  }
  return await llamar("memoria:estado");
};

try {
  await hasta(() => existsSync(sock) && existsSync(path.join(estado, "dueno")));
  await dormir(8000);
  await medir("arranque");

  await paso("lista de hilos", async () => {
    await llamar("hilos:leer");
    await llamar("hilos:completa");
  });
  await paso("indexar la memoria", async () => console.log("memoria buscable:", JSON.stringify(await indexado())));
  await paso("abrir los 90 chats", async () => {
    for (const c of chats) await llamar("lider:conversacion", { sid: c.sid });
  });
  await paso("consumo de hoy", () => llamar("consumo:mirar", { lideres: chats.slice(0, 12).map((c) => c.sid), workers: corridas.slice(0, 20).map((c) => c.id) }));
  await paso("historial de consumo", () => llamar("historial:consultar", 30));
  await paso("panel de contexto", async () => {
    for (const c of chats.slice(0, 8)) await llamar("contexto:desglose", { lider: c.sid });
  });
  await paso("buscar en la memoria", async () => {
    for (let i = 0; i < 5; i++) await llamar("memoria:buscar", { consulta: "motor transcript memoria" });
  });
  await medir("todo cargado");

  tiempos = {};
  const tVueltas = Date.now();
  for (let v = 0; v < VUELTAS; v++) {
    // Un rato de uso: crecen unos transcripts, se abren y cierran chats, pa avisa y el líder busca en la memoria.
    for (const c of [chats[v % 90], chats[v % 10]]) {
      const x = vuelta(c.sid, colas.get(c.sid), new Date().toISOString(), v % 5 === 0);
      colas.set(c.sid, x.cola);
      appendFileSync(path.join(proyectos, `${c.sid}.jsonl`), x.texto);
    }
    appendFileSync(path.join(paState, "eventos.jsonl"), JSON.stringify({ ts: ahora + v, evento: "fin", id: corridas[v % 400].id, proyecto: corridas[v % 400].slug }) + "\n");
    for (const c of [chats[v % 10], chats[(v * 7) % 90], chats[v % 90]]) {
      await llamar("lider:mirar", c.sid);
      await llamar("lider:conversacion", { sid: c.sid });
    }
    await llamar("lider:mirar", null);
    await llamar("contexto:desglose", { lider: chats[v % 10].sid });
    await llamar("memoria:buscar", { consulta: "conversación abierta del chat" });
    await llamar("hilos:completa");
    await dormir(300);
  }
  console.log(`las ${VUELTAS} vueltas: ${((Date.now() - tVueltas) / 1000).toFixed(1)} s`);
  console.table(resumenTiempos());
  await medir(`tras ${VUELTAS} vueltas de uso`);
  await dormir(Number(arg("--reposo", 30)) * 1000);
  await medir("en reposo después");

  // El `pa --hilos` que el motor corre: su pico aparte.
  const pa = spawnSync(ELECTRON, ["--expose-gc", "--import", gancho, path.join(DIST, "cli", "pa.js"), "--hilos", "--json"], { env: { ...env, XDG_RUNTIME_DIR: run }, encoding: "utf8", maxBuffer: 1 << 28, windowsHide: true });
  console.log(`pa --hilos --json: pico ${Math.round(Number(readFileSync(path.join(tmp, "pa-pico"), "utf8")) / 1024)} MB, ${JSON.parse(pa.stdout).hilos.length} hilos`);
  console.table(filas);
  if (fallos) console.log(`${fallos} pedidos con error`);
} finally {
  motor.kill("SIGTERM");
  await new Promise((ok) => (motor.exitCode !== null ? ok() : motor.once("exit", ok)));
  embebedor.close();
  if (DEJAR) console.log(`datos y fotos en ${tmp}`);
  else rmSync(tmp, { recursive: true, force: true });
}
