#!/usr/bin/env node
// Lo que se SIENTE al usar Trama, del gesto a la pantalla, con un solo comando y una tabla en JSON para comparar antes y después.
// Levanta un motor de verdad (dist-electron/motor.js) y la ventana de verdad (offscreen, cliente de ese motor), los dos aislados: HOME, estado,
// socket y perfil en un tmp, con datos inventados del tamaño real (579 corridas de `pa`, 3 vivas, 91 chats, uno de 150 mensajes de la persona
// con muchas herramientas y ~40 MB de transcript). El `claude` es el falso. Los gestos van por CDP y el reloj es el de la página: desde el
// `timeStamp` del evento hasta que el cuadro que muestra el resultado ya se pintó.
//   npm run build && node scripts/medir-sensacion.mjs [--salida <tabla.json>] [--perfil <carpeta>] [--solo a,b] [--dejar]
//   --perfil   además deja un .cpuprofile de la página y otro del motor por acción (con eso los tiempos salen inflados: no comparar con una corrida normal)
//   --chats    cuántos chats hay en la lista (91)
//   --solo     sólo esas partes: scroll, lista (abrir y cerrar una carpeta), workers (abrir el chat de un worker), chats, teclas, mandar, rueda, paneles, buscar, contexto, cpu (abrir va siempre: es quien levanta la ventana)
//   --encima   ms con el puntero sobre la fila del worker antes del clic (60: casi un toque)
//   --captura  png de la ventana con un worker grande abierto
//   --carga    n procesos que giran en vacío mientras se mide (la PC cargada)
//   --dejar    deja todo corriendo y dice los puertos, para mirar a mano (Ctrl+C lo baja)
// Tiempos en ms, `mediana` y `peor` de REP repeticiones. Los cuadros de la rueda y el dibujo offscreen salen por CPU, igual que la app instalada (sin GPU).
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { appendFileSync, chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { crc32, deflateSync } from "node:zlib";
import { ELECTRON, lanzarElectron } from "./electron-aislado.mjs";
import { abrirDemas } from "./desplegar-carpetas.mjs";

const APP = path.resolve(import.meta.dirname, "..");
const arg = (n, d) => (process.argv.includes(n) ? process.argv[process.argv.indexOf(n) + 1] : d);
const SALIDA = arg("--salida", "");
const PERFIL = arg("--perfil", "");
const DEJAR = process.argv.includes("--dejar");
const SOLO = arg("--solo", "").split(",").filter(Boolean);
const va = (parte) => !SOLO.length || SOLO.includes(parte);
// `--solo scroll`: la rueda en el chat corto, el largo (con imágenes, tablas y código), la barra y el Tablero, quietos y con mensajes entrando.
const REP = 5;
const REP_SCROLL = Number(arg("--rep", "3")) || 3;
const CARGA = Number(arg("--carga", "0")) || 0;
const CARGA_ANTES = os.loadavg()[0];
const ENCIMA = Number(arg("--encima", "60"));
const CAPTURA = arg("--captura", "");
// Sólo los workers: una sola ventana, para que la corrida dure alrededor de un minuto.
const APERTURAS = va("chats") || va("paneles") ? REP : 1;
const N_HILOS = 579;
// `--chats 400`: la lista con cientos de chats.
const N_CHATS = Number(arg("--chats", "91"));
const SEG_CPU = 8;
if (!existsSync(path.join(APP, "dist", "index.html")) || !existsSync(path.join(APP, "dist-electron", "motor.js"))) {
  console.error("falta el build (npm run build)");
  process.exit(2);
}
if (PERFIL) mkdirSync(PERFIL, { recursive: true });

const tmp = mkdtempSync(path.join(os.tmpdir(), "sens-"));
const home = path.join(tmp, "home");
const estado = path.join(tmp, "estado");
const paState = path.join(tmp, "pa");
const run = path.join(tmp, "run");
const claude = path.join(home, ".claude");
const tableroDir = path.join(tmp, "tablero");
for (const d of [estado, paState, run, tableroDir, path.join(home, ".config", "trama"), path.join(tmp, "build")]) mkdirSync(d, { recursive: true });
chmodSync(run, 0o700);
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

// ------------------------------------------------------------------------------------------------ datos inventados
const palabras = "el motor lee el transcript por partes y guarda sólo lo que hace falta para mostrar la conversación de cada chat abierto sin volver a leer".split(" ");
let semilla = 7;
const azar = (n) => (semilla = (semilla * 48271) % 2147483647) % n;
const texto = (bytes) => {
  let s = "";
  while (s.length < bytes) s += palabras[azar(palabras.length)] + (azar(12) ? " " : ".\n");
  return s;
};
const ahora = Math.floor(Date.now() / 1000);
const PROYS = Array.from({ length: 12 }, (_, i) => ({ name: `proy${i}`, path: path.join(home, "Proyectos", `proy${i}`), desc: `Proyecto ${i}` }));
for (const p of PROYS) {
  mkdirSync(p.path, { recursive: true });
  const g = (...a) => spawnSync("git", ["-c", "user.name=x", "-c", "user.email=x@x", ...a], { cwd: p.path, env: { PATH: process.env.PATH, HOME: home }, windowsHide: true });
  g("init", "-q", "-b", "main");
  g("commit", "-q", "--allow-empty", "-m", "base");
}
writeFileSync(path.join(tmp, "registry.json"), JSON.stringify({ projects: PROYS }));

const carpetaDe = (cwd) => path.join(claude, "projects", cwd.replace(/[^A-Za-z0-9]/g, "-"));
/** Un transcript como los de Claude Code: por vuelta un pedido, `herr` herramientas con su resultado y una respuesta. Lo último es `fin`. */
/** Un PNG de verdad (ruido por bandas, para que decodificarlo cueste) para los mensajes con imagen. */
function png(ancho, alto) {
  const crudo = Buffer.alloc((ancho * 3 + 1) * alto);
  for (let y = 0; y < alto; y++) for (let x = 0; x < ancho; x++) crudo.set([(x ^ y) & 255, (x * 3) & 255, (y * 5) & 255], y * (ancho * 3 + 1) + 1 + x * 3);
  const trozo = (tipo, datos) => {
    const cuerpo = Buffer.concat([Buffer.from(tipo), datos]);
    const b = Buffer.alloc(cuerpo.length + 8);
    b.writeUInt32BE(datos.length, 0);
    cuerpo.copy(b, 4);
    b.writeUInt32BE(crc32(cuerpo), cuerpo.length + 4);
    return b;
  };
  const cab = Buffer.alloc(13);
  cab.writeUInt32BE(ancho, 0);
  cab.writeUInt32BE(alto, 4);
  cab.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), trozo("IHDR", cab), trozo("IDAT", deflateSync(crudo)), trozo("IEND", Buffer.alloc(0))]).toString("base64");
}
const IMAGEN = png(1200, 800);
const TABLA = "| archivo | antes | después |\n|---|---|---|\n" + Array.from({ length: 12 }, (_, i) => `| src/archivo-${i}.ts | ${i * 17} ms | ${i * 3} ms |`).join("\n");
function transcript(sid, cwd, { vueltas, herr, bytesHerr, fin, pesado }) {
  mkdirSync(carpetaDe(cwd), { recursive: true });
  const f = path.join(carpetaDe(cwd), `${sid}.jsonl`);
  const base = { sessionId: sid, cwd, version: "2.0.0", isSidechain: false, userType: "external" };
  let padre = null;
  let t = Date.now() - 3600_000 - vueltas * 60_000;
  let trozo = "";
  const linea = (o) => {
    const uuid = randomUUID();
    trozo += JSON.stringify({ ...base, ...o, uuid, parentUuid: padre, timestamp: new Date((t += 900)).toISOString() }) + "\n";
    padre = uuid;
    if (trozo.length > 4e6) (appendFileSync(f, trozo), (trozo = ""));
  };
  const usage = { input_tokens: 4, cache_creation_input_tokens: 900, cache_read_input_tokens: 80_000, output_tokens: 700, cache_creation: { ephemeral_1h_input_tokens: 900 } };
  const asistente = (content) => linea({ type: "assistant", message: { id: `msg_${randomUUID()}`, model: "claude-opus-5-6", role: "assistant", content: [content], usage } });
  for (let v = 0; v < vueltas; v++) {
    const pedido = `pedido ${v + 1}: ${texto(220)}`;
    linea({ type: "user", message: { role: "user", content: pesado && v % 5 === 4 ? [{ type: "image", source: { type: "base64", media_type: "image/png", data: IMAGEN } }, { type: "text", text: pedido }] : pedido } });
    for (let h = 0; h < herr; h++) {
      const id = `toolu_${randomUUID().replaceAll("-", "")}`;
      const cual = h % 3;
      asistente(cual === 0 ? { type: "tool_use", id, name: "Bash", input: { command: `grep -n algo src/archivo-${h}.ts`, description: texto(50) } } : cual === 1 ? { type: "tool_use", id, name: "Read", input: { file_path: `${cwd}/src/archivo-${h}.ts` } } : { type: "tool_use", id, name: "Edit", input: { file_path: `${cwd}/src/archivo-${h}.ts`, old_string: texto(300), new_string: texto(400) } });
      const salida = texto(bytesHerr / 2 + azar(bytesHerr));
      linea({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content: salida }] }, toolUseResult: { stdout: salida } });
      if (h % 4 === 3) asistente({ type: "text", text: texto(180) });
    }
    if (pesado && v < vueltas - 1 && v % 3 === 2) asistente({ type: "text", text: `${TABLA}\n\n\`\`\`ts\n${Array.from({ length: 25 }, (_, i) => `export const n${i} = (x: number): string => \`\${x + ${i}}\`; // ${texto(30).replaceAll("\n", " ")}`).join("\n")}\n\`\`\`` });
    asistente({ type: "text", text: v === vueltas - 1 ? `${texto(300)}\n\n${fin}` : `## Parte ${v + 1}\n\n${texto(500)}\n\n- **uno**: ${texto(60)}\n- dos: \`src/archivo.ts\`\n\n\`\`\`ts\nexport const parte${v} = (x: number) => x + ${v};\n\`\`\`\n\n${texto(300)}` });
  }
  appendFileSync(f, trozo);
}
/** Los que se abren: por cada repetición, un corto y un largo nunca vistos. El resto hace bulto. */
const chats = Array.from({ length: N_CHATS }, (_, i) => {
  const tipo = i < REP ? "corto" : i < REP * 2 ? "largo" : "bulto";
  const sid = randomUUID();
  return { sid, tipo, i, fin: `FIN-${tipo}-${i}`, cwd: PROYS[i % PROYS.length].path };
});
for (const c of chats) transcript(c.sid, c.cwd, { fin: c.fin, ...{ corto: { vueltas: 8, herr: 3, bytesHerr: 3000 }, largo: { vueltas: 150, herr: 12, bytesHerr: 9000, pesado: true }, bulto: { vueltas: 10 + azar(20), herr: 4, bytesHerr: 6000 } }[c.tipo] });
writeFileSync(
  path.join(estado, "lideres.json"),
  JSON.stringify({ version: 1, lideres: chats.map((c) => ({ sid: c.sid, nombre: `chat-${c.tipo}-${c.i}`, modelo: "claude-opus-5-6", effort: "high", creado: ahora - 86400 * 2, ultimo: ahora - 60 - c.i * 60, cache_ttl_s: 3600, modo: "bypassPermissions", cwd: c.cwd })) }),
);

const dos = (n) => String(n).padStart(2, "0");
const sello = (d) => `${d.getFullYear()}${dos(d.getMonth() + 1)}${dos(d.getDate())}-${dos(d.getHours())}${dos(d.getMinutes())}${dos(d.getSeconds())}`;
/** Los workers que se abren: vivos, bajo el primer chat, con un pedido y muchas herramientas (como los de verdad: mediana ~1,5 MB, el 90 % hasta ~12 MB). Uno nunca visto por repetición. */
const workers = [];
if (va("workers"))
  for (let i = 0; i < REP * 2; i++) {
    const tam = i % 2 ? "grande" : "chico";
    const p = PROYS[i % PROYS.length];
    const inicio = ahora - 200 + i;
    const id = `${sello(new Date(inicio * 1000))}-${90000 + i}`;
    const sid = randomUUID();
    const marca = `FIN-wk-${tam}-${i}`;
    const arbol = path.join(tmp, "arboles", `m${i}`);
    transcript(sid, arbol, { vueltas: 1, ...(tam === "chico" ? { herr: 220, bytesHerr: 2500 } : { herr: 1200, bytesHerr: 4500 }), fin: "sigo" });
    const f = path.join(carpetaDe(arbol), `${sid}.jsonl`);
    appendFileSync(f, JSON.stringify({ sessionId: sid, isSidechain: false, type: "assistant", uuid: randomUUID(), timestamp: new Date().toISOString(), message: { id: `msg_${marca}`, model: "claude-sonnet-5-6", role: "assistant", content: [{ type: "tool_use", id: `toolu_${marca}`, name: "Bash", input: { command: `echo ${marca}`, description: marca } }] } }) + "\n");
    const d = path.join(paState, p.name);
    mkdirSync(d, { recursive: true });
    const deQuien = `jefe=chat-corto-0\njefe_id=${chats[0].sid}\n`;
    const tarea = `Medir ${tam} ${i}`;
    writeFileSync(path.join(d, `${id}.hilo`), `tarea=${tarea}\ntitulo=${tarea}\nmodelo=claude-sonnet-5-6\neffort=high\ninicio=${inicio}\n${deQuien}`);
    writeFileSync(path.join(d, `${id}.sid`), `${sid}\n`);
    workers.push({ d, id, p, sid, tarea, inicio, deQuien, i, tam, marca, transcript: f, bytes: statSync(f).size });
  }
const integradas = ["fecha\tid\tc\tc\tc\tc\tc\tc\tc\taccion"];
const vivos = [];
for (let i = 0; i < N_HILOS; i++) {
  const p = PROYS[i % PROYS.length];
  const d = path.join(paState, p.name);
  mkdirSync(d, { recursive: true });
  const inicio = ahora - 300 - i * 950;
  const id = `${sello(new Date(inicio * 1000))}-${10000 + i}`;
  const sid = randomUUID();
  transcript(sid, path.join(tmp, "arboles", `a${i % 6}`), { vueltas: 2, herr: 6, bytesHerr: i < 40 ? 20_000 : 3000, fin: "listo" });
  const vivo = i < 3;
  const tarea = `Objetivo: ${texto(1200).replaceAll("\n", " ")}`;
  const deQuien = i % 4 === 3 ? "" : `jefe=chat-${i % N_CHATS}\njefe_id=${chats[i % N_CHATS].sid}\n`;
  writeFileSync(path.join(d, `${id}.hilo`), `tarea=${tarea}\ntitulo=Tarea ${i} ${texto(24).replaceAll("\n", " ")}\nmodelo=claude-sonnet-5-6\neffort=high\ninicio=${inicio}\n${deQuien}`);
  writeFileSync(path.join(d, `${id}.sid`), `${sid}\n`);
  if (vivo) {
    // Un proceso de verdad que dura lo que la medición: `pa` mira que el pid exista.
    vivos.push({ d, id, p, sid, tarea, inicio, deQuien, i });
    continue;
  }
  if (i % 15 !== 14) writeFileSync(path.join(d, `${id}.json`), JSON.stringify({ type: "result", session_id: sid, duration_ms: 60_000, result: `RESULTADO: ${texto(1500)}\nDECISION: nada\nSIGUE: nada` }));
  writeFileSync(path.join(d, `${id}.listo`), "rc=0\n");
  if (i > 60 && i % 2) integradas.push(`x\t${id}\t\t\t\t\t\t\t\tintegrada`);
}
writeFileSync(path.join(paState, "integradas.tsv"), integradas.join("\n") + "\n");
const items = Array.from({ length: 1200 }, (_, i) => {
  const col = i < 850 ? "hecho" : ["ideas", "ideas", "bandeja", "sigue", "en-curso", "espera-dueno", "espera-externo"][i % 7];
  const cuando = new Date(Date.now() - ((i * 37) % 30) * 86400_000).toISOString().replace(/\.\d+Z/, "-03:00");
  return JSON.stringify({ id: i + 1, columna: col, proyecto: `proy${i % 12}`, titulo: `Pendiente ${i + 1} ${texto(40).replaceAll("\n", " ")}`, detalle: texto(400), prueba: "", origen: "jefe", clave: "", head: null, creado: cuando, tocado: cuando, cerrado: col === "hecho" ? cuando : null, hasta: null });
});
writeFileSync(path.join(tableroDir, "items.jsonl"), items.join("\n") + "\n");
const tableroCmd = path.join(tmp, "tablero.sh");
writeFileSync(tableroCmd, `#!/bin/sh\nELECTRON_RUN_AS_NODE=1 exec "${ELECTRON}" "${path.join(APP, "dist-electron", "cli", "tablero.js")}" "$@"\n`, { mode: 0o755 });
writeFileSync(path.join(estado, "preferencias.json"), JSON.stringify({ version: 1, effort: {}, idioma: "es", letra: 14, fuente: "geist", bienvenida: true, novedades: JSON.parse(readFileSync(path.join(APP, "package.json"), "utf8")).version, consumo: true, autoIntegrar: false, limpieza: { auto: false } }));
writeFileSync(path.join(tmp, "sin-juego"), `#!/bin/sh\necho '{"estado":"no"}'\n`, { mode: 0o755 });

const env = {
  PATH: (process.env.PATH ?? "").split(":").filter((d) => !d.startsWith(os.homedir())).join(":"),
  LANG: process.env.LANG ?? "C.UTF-8",
  HOME: home,
  XDG_RUNTIME_DIR: run,
  HILOS_STATE: estado,
  HILOS_LOCAL: path.join(run, "trama"),
  HILOS_FIXTURES: "0",
  HILOS_SESIONES: path.join(tmp, "sesiones"),
  CLAUDE_CONFIG_DIR: claude,
  PA_STATE: paState,
  PA_PROJ: path.join(claude, "projects"),
  PROYECTOS_REGISTRY: path.join(tmp, "registry.json"),
  TABLERO_DIR: tableroDir,
  TABLERO_VISTA: path.join(tableroDir, "vista.json"),
  HILOS_TABLERO: tableroCmd,
  HILOS_CLAUDE: path.join(APP, "scripts", "claude-falso.mjs"),
  HILOS_NPM: path.join(APP, "scripts", "npm-falso.sh"),
  HILOS_AGY: "/nonexistent/agy",
  HILOS_TAILSCALE: "/bin/false",
  HILOS_VRAM: "/bin/false",
  TRAMA_TOPE_JUEGO: path.join(tmp, "sin-juego"),
  TRAMA_FALSO_TOKEN_MS: "25",
  HILOS_BUILD: path.join(tmp, "build"),
};
const paCmd = path.join(tmp, "pa.sh");
writeFileSync(paCmd, `#!/bin/sh\nELECTRON_RUN_AS_NODE=1 exec "${ELECTRON}" "${path.join(APP, "dist-electron", "cli", "pa.js")}" "$@"\n`, { mode: 0o755 });
// Donde lo busca la app instalada y no en `HILOS_PA`: con esa variable el motor le pregunta a ese `pa` en vez de leer él.
mkdirSync(path.join(home, ".local", "bin"), { recursive: true });
writeFileSync(path.join(home, ".local", "bin", "pa"), readFileSync(paCmd), { mode: 0o755 });
// Primero en el PATH: quien mide puede traer otro `pa` en el suyo.
env.PATH = `${path.join(home, ".local", "bin")}:${env.PATH}`;
spawnSync(tableroCmd, ["archivar"], { env, windowsHide: true });
// El tablero escribe `vista.json` recién al cambiar algo: sin esto la ventana dice que no hay tablero.
{ const r = spawnSync(tableroCmd, ["agregar", "--columna", "ideas", "--proyecto", "proy1", "Revisar la vista del tablero de prueba"], { env, windowsHide: true, encoding: "utf8" }); if (r.status || !existsSync(env.TABLERO_VISTA)) console.error("tablero:", r.status, r.stderr, r.stdout); }

// ------------------------------------------------------------------------------------------------ procesos
const bajar = [];
process.on("exit", () => {
  for (const p of bajar) try { p.kill("SIGKILL"); } catch {}
  if (!DEJAR) rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});
for (const s of ["SIGINT", "SIGTERM"]) process.on(s, () => process.exit(1));

const { spawn } = await import("node:child_process");
for (const w of workers) {
  const p = spawn(process.execPath, ["-e", "setInterval(()=>{},1e6)"], { stdio: "ignore", windowsHide: true, env: { PATH: env.PATH, HOME: home } });
  bajar.push(p);
  writeFileSync(path.join(paState, `${w.p.name}-${100 + w.i}.running`), `pid=${p.pid}\npa_pid=${p.pid}\ninicio=${w.inicio}\nproyecto=${w.p.name}\nid=${w.id}\nruta=${w.p.path}\nruta_trabajo=${w.p.path}\nmodelo=claude-sonnet-5-6\nleer=0\n${w.deQuien}sid=${w.sid}\ntranscript=${w.transcript}\ntarea=${w.tarea}\n`);
}
for (const v of vivos) {
  // Como un worker vivo: el proceso existe y su transcript crece cada tanto.
  const f = path.join(carpetaDe(path.join(tmp, "arboles", `a${v.i % 6}`)), `${v.sid}.jsonl`);
  const cod = `const fs=require("fs");let n=0;setInterval(()=>{const id="toolu_v"+${v.i}+"_"+n++;const t=new Date().toISOString();const b={sessionId:"${v.sid}",isSidechain:false,timestamp:t};fs.appendFileSync(${JSON.stringify(f)},JSON.stringify({...b,type:"assistant",uuid:id+"a",message:{id,model:"claude-sonnet-5-6",role:"assistant",content:[{type:"tool_use",id,name:"Bash",input:{command:"npm test"}}],usage:{input_tokens:3,output_tokens:90,cache_read_input_tokens:50000}}})+"\\n"+JSON.stringify({...b,type:"user",uuid:id+"r",message:{role:"user",content:[{type:"tool_result",tool_use_id:id,content:"ok ".repeat(800)}]}})+"\\n")},1500)`;
  const p = spawn(process.execPath, ["-e", cod], { stdio: "ignore", windowsHide: true, env: { PATH: env.PATH, HOME: home } });
  bajar.push(p);
  writeFileSync(path.join(paState, `${v.p.name}-${v.i}.running`), `pid=${p.pid}\npa_pid=${p.pid}\ninicio=${v.inicio}\nproyecto=${v.p.name}\nid=${v.id}\nruta=${v.p.path}\nruta_trabajo=${v.p.path}\nmodelo=claude-sonnet-5-6\nleer=0\n${v.deQuien}sid=${v.sid}\ntranscript=${f}\ntarea=${v.tarea}\n`);
}

const PUERTO_MOTOR = 9900 + Math.floor(Math.random() * 90);
const motor = lanzarElectron([...(PERFIL || DEJAR ? [`--inspect=127.0.0.1:${PUERTO_MOTOR}`] : []), path.join(APP, "dist-electron", "motor.js")], { env: { ...env, ELECTRON_RUN_AS_NODE: "1" }, stdio: ["ignore", "ignore", "pipe"] });
bajar.push(motor);
let errMotor = "";
motor.stderr.on("data", (d) => (errMotor = (errMotor + d).slice(-3000)));
const sock = path.join(run, "trama", "motor.sock");
for (let i = 0; !existsSync(sock) || !existsSync(path.join(estado, "dueno")); i++) {
  if (i > 300 || motor.exitCode !== null) throw new Error(`el motor no arrancó: ${errMotor}`);
  await dormir(50);
}

/** Una conexión de DevTools (la página, el proceso principal de la ventana, o el motor con --perfil). */
async function devtools(url) {
  const ws = new WebSocket(url);
  await new Promise((ok, mal) => (ws.addEventListener("open", ok, { once: true }), ws.addEventListener("error", mal, { once: true })));
  let n = 0;
  const pend = new Map();
  const oyentes = new Map();
  ws.addEventListener("message", (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pend.has(m.id)) (pend.get(m.id)(m), pend.delete(m.id));
    else if (m.method && oyentes.has(m.method)) for (const fn of oyentes.get(m.method)) fn(m.params);
  });
  const cdp = (method, params = {}) => new Promise((r) => (pend.set(++n, r), ws.send(JSON.stringify({ id: n, method, params }))));
  const oir = (method, fn) => {
    let s = oyentes.get(method);
    if (!s) oyentes.set(method, (s = new Set()));
    s.add(fn);
    return () => s.delete(fn);
  };
  return { cdp, oir, cerrar: () => ws.close() };
}

/** Lo que vive en la página: la hora del último gesto y «avisame cuando esto se ve». */
const EN_PAGINA = `(() => {
  window.__gesto = 0;
  for (const t of ["pointerdown", "keydown"]) window.addEventListener(t, (e) => (window.__gesto = e.timeStamp), true);
  const pintado = () => new Promise((r) => { const c = new MessageChannel(); c.port1.onmessage = () => r(performance.now()); c.port2.postMessage(0); });
  setInterval(() => [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Desactivar guías")?.click(), 200);
  setInterval(() => document.querySelector(".qc-probar")?.parentElement && [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Salir")?.click(), 200);
  window.__visible = (s) => [...document.querySelectorAll(s)].find((x) => x.offsetWidth > 0 && x.offsetHeight > 0 && x.checkVisibility({ visibilityProperty: true })) ?? null;
  window.__hasta = (cond, tope = 15000) => new Promise((ok, mal) => {
    const desde = performance.now();
    const paso = () => {
      let si = false;
      try { si = cond(); } catch {}
      if (si) return void pintado().then(ok);
      if (performance.now() - desde > tope) return mal(new Error("no llegó: " + cond));
      requestAnimationFrame(paso);
    };
    requestAnimationFrame(paso);
  });
  // Un panel está terminado cuando pasó medio segundo sin que cambie nada adentro: la hora es la del último cuadro que lo cambió.
  window.__quieto = (sel, tope = 6000) => new Promise((ok, mal) => {
    const desde = performance.now();
    let ultimo = 0;
    const toca = () => requestAnimationFrame(() => void pintado().then((t) => (ultimo = t)));
    const mo = new MutationObserver((ms) => {
      const p = window.__gesto ? window.__visible(sel) : null;
      if (p && ms.some((m) => p.contains(m.target) || [...m.addedNodes].some((n) => n.contains(p)))) toca();
    });
    mo.observe(document.body, { childList: true, subtree: true });
    const id = setInterval(() => {
      const p = window.__gesto ? window.__visible(sel) : null;
      if (p && !ultimo) toca();
      const listo = p && p.textContent.length > 20 && ultimo && performance.now() - ultimo > 500;
      if (!listo && performance.now() - desde < tope) return;
      clearInterval(id);
      mo.disconnect();
      listo ? ok(ultimo) : mal(new Error("no llegó: " + sel));
    }, 25);
  });
  window.__chat = (fin) => { const z = [...document.querySelectorAll(".conv-zona")].find((x) => x.offsetWidth > 0); return !!z && z.textContent.includes(fin) && z.scrollHeight - z.scrollTop - z.clientHeight < 6; };
})()`;

let ventana = null;
let pagina = null;
let ventanaMain = null;
async function en(fn, ...args) {
  const r = await pagina.cdp("Runtime.evaluate", { expression: `(${fn})(...${JSON.stringify(args)})`, awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? "error en la página");
  return r.result?.result?.value;
}
const LISTA_LISTA = `() => !!document.querySelector("[data-lider]") && !!window.__visible("[data-lider]")`;
const CAJA_LISTA = `() => { const t = window.__visible("textarea"); return !!t && !t.disabled; }`;
/** Abre la ventana y dice cuánto tardó, desde que se lanza el proceso, en verse la lista y en poder escribir. */
async function abrirVentana() {
  const puerto = 9300 + Math.floor(Math.random() * 500);
  const puertoMain = 10100 + Math.floor(Math.random() * 500);
  const t0 = Date.now();
  ventana = lanzarElectron([`--inspect=127.0.0.1:${puertoMain}`, APP, `--remote-debugging-port=${puerto}`], { env: { ...env, HILOS_PRUEBA: "1200", HILOS_PRUEBA_PERFIL: path.join(tmp, "perfil"), HILOS_TAM: "1600 1000" }, stdio: "ignore" });
  bajar.push(ventana);
  let url = null;
  for (let i = 0; i < 1500 && !url; i++) {
    try {
      url = (await (await fetch(`http://127.0.0.1:${puerto}/json/list`)).json()).find((t) => t.type === "page" && t.url.startsWith("file:"))?.webSocketDebuggerUrl ?? null;
    } catch {}
    if (!url) await dormir(10);
  }
  if (!url) throw new Error("la ventana no abrió el puerto de DevTools");
  pagina = await devtools(url);
  pagina.puerto = puerto;
  let urlMain = null;
  for (let i = 0; i < 200 && !urlMain; i++) {
    try {
      urlMain = (await (await fetch(`http://127.0.0.1:${puertoMain}/json/list`)).json())[0]?.webSocketDebuggerUrl ?? null;
    } catch {}
    if (!urlMain) await dormir(10);
  }
  if (!urlMain) throw new Error("la ventana no abrió el inspector del proceso principal");
  ventanaMain = await devtools(urlMain);
  // La rueda real entra por `webContents.sendInputEvent` (mismo camino que el mouse del sistema): `Input.dispatchMouseEvent`
  // de CDP frena siempre en el hilo principal aunque no haya oyentes no pasivos, y tapa la diferencia entre pasivo y no pasivo.
  const hook = await ventanaMain.cdp("Runtime.evaluate", {
    expression: `(async () => {
      const { BrowserWindow } = process.mainModule ? process.mainModule.require("electron") : await import("electron");
      const w = BrowserWindow.getAllWindows()[0];
      if (!w) throw new Error("sin ventana en el proceso principal");
      globalThis.__rueda = (x, y, dy) => w.webContents.sendInputEvent({ type: "mouseWheel", x: Math.round(x), y: Math.round(y), deltaX: 0, deltaY: dy, wheelTicksX: 0, wheelTicksY: dy / 120, canScroll: true });
      globalThis.__mover = (x, y) => w.webContents.sendInputEvent({ type: "mouseMove", x: Math.round(x), y: Math.round(y) });
      return true;
    })()`,
    awaitPromise: true,
    returnByValue: true,
  });
  if (hook.result?.exceptionDetails) throw new Error(hook.result.exceptionDetails.exception?.description ?? "no se pudo enganchar sendInputEvent");
  await pagina.cdp("Emulation.setFocusEmulationEnabled", { enabled: true });
  await en(`() => { if (!window.__hasta) ${EN_PAGINA}; }`);
  // El reloj de la página, en la hora del sistema.
  const lista = await en(`async () => performance.timeOrigin + (await window.__hasta(${LISTA_LISTA}, 12000))`);
  const origen = await en(`() => performance.timeOrigin`);
  // Sin un chat que restaurar no hay caja: se abre uno, como haría la persona.
  let caja = await en(`async () => performance.timeOrigin + (await window.__hasta(${CAJA_LISTA}, 1500))`).catch(() => null);
  const directo = caja !== null;
  if (!directo) {
    const antes = Date.now();
    await clic(`[data-lider="${chats[REP * 2].sid}"]`);
    caja = lista + (await en(`async () => performance.timeOrigin + (await window.__hasta(${CAJA_LISTA}, 12000))`).catch(async (e) => { writeFileSync("/tmp/sens-falla.png", Buffer.from((await pagina.cdp("Page.captureScreenshot", { format: "png" })).result.data, "base64")); throw e; })) - antes;
  }
  return { proceso: origen - t0, lista: lista - t0, caja: caja - t0 };
}
async function cerrarVentana() {
  ventanaMain?.cerrar();
  ventanaMain = null;
  pagina?.cerrar();
  const p = ventana;
  await new Promise((r) => (p.exitCode !== null || p.signalCode ? r() : (p.once("exit", r), p.kill("SIGTERM"), setTimeout(() => p.kill("SIGKILL"), 3000).unref())));
}

const mover = (x, y) => pagina.cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
async function clic(sel, encima = 60) {
  const p = await en((s) => {
    const e = window.__visible(s);
    if (!e) return null;
    e.scrollIntoView({ block: "nearest" });
    const r = e.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }, sel);
  if (!p) throw new Error(`no está ${sel}`);
  await mover(p.x, p.y);
  await dormir(encima);
  await pagina.cdp("Input.dispatchMouseEvent", { type: "mousePressed", ...p, button: "left", clickCount: 1 });
  await pagina.cdp("Input.dispatchMouseEvent", { type: "mouseReleased", ...p, button: "left", clickCount: 1 });
}
const VK = { Enter: 13, Escape: 27, Backspace: 8, f: 70 };
async function tecla(key, { text, modifiers = 0 } = {}) {
  const k = { key, modifiers, windowsVirtualKeyCode: VK[key] ?? key.toUpperCase().charCodeAt(0), ...(text ? { text } : {}) };
  await pagina.cdp("Input.dispatchKeyEvent", { type: text ? "keyDown" : "rawKeyDown", ...k });
  await pagina.cdp("Input.dispatchKeyEvent", { type: "keyUp", key, modifiers });
}

// ------------------------------------------------------------------------------------------------ medir
const muestras = {};
const anotar = (accion, ms) => (muestras[accion] ??= []).push(ms);
let motorDev = null;
if (PERFIL) {
  const lista = await (await fetch(`http://127.0.0.1:${PUERTO_MOTOR}/json/list`)).json();
  motorDev = await devtools(lista[0].webSocketDebuggerUrl);
  await motorDev.cdp("Profiler.enable");
  await motorDev.cdp("Profiler.setSamplingInterval", { interval: 500 });
}
const perfiles = new Set();
/** Con --perfil, los perfiles de la página y del motor de la primera vez que se hace `accion`. */
async function conPerfil(accion, fn) {
  if (!PERFIL || perfiles.has(accion)) return fn();
  perfiles.add(accion);
  await pagina.cdp("Profiler.enable");
  await pagina.cdp("Profiler.setSamplingInterval", { interval: 200 });
  await Promise.all([pagina.cdp("Profiler.start"), motorDev.cdp("Profiler.start")]);
  try {
    return await fn();
  } finally {
    const [a, b] = await Promise.all([pagina.cdp("Profiler.stop"), motorDev.cdp("Profiler.stop")]);
    const n = accion.replace(/[^a-z0-9]+/gi, "-");
    writeFileSync(path.join(PERFIL, `${n}.pagina.cpuprofile`), JSON.stringify(a.result.profile));
    writeFileSync(path.join(PERFIL, `${n}.motor.cpuprofile`), JSON.stringify(b.result.profile));
  }
}
/** Hace `gesto` y anota los ms desde que la página lo recibió hasta que `cond` (texto de una función) se ve. */
async function medir(accion, cond, gesto) {
  return conPerfil(accion, async () => {
    await en(`() => { window.__gesto = 0; window.__fin = window.__hasta(() => window.__gesto > 0 && (${cond})()); window.__fin.catch(() => {}); }`);
    await gesto();
    const ms = await en(`async () => (await window.__fin) - window.__gesto`);
    anotar(accion, ms);
    return ms;
  });
}
const abrirChat = (accion, c) => medir(accion, `() => window.__chat(${JSON.stringify(c.fin)})`, () => clic(`[data-lider="${c.sid}"]`));
const cortos = chats.filter((c) => c.tipo === "corto");
const largos = chats.filter((c) => c.tipo === "largo");

/** CPU en ms (usuario + sistema) del árbol de procesos de `pid`. */
function cpuDe(pid) {
  const st = new Map();
  for (const d of readdirSync("/proc")) {
    if (!/^\d+$/.test(d)) continue;
    try {
      const s = readFileSync(`/proc/${d}/stat`, "utf8");
      st.set(Number(d), s.slice(s.lastIndexOf(")") + 2).split(" "));
    } catch {}
  }
  let ms = 0;
  // Con lo de los hijos ya terminados (campos 15 y 16): el motor corre `git` y otros comandos cortos.
  for (const [p, c] of st) for (let q = p, k = 0; q > 1 && k < 12; q = Number(st.get(q)?.[1] ?? 0), k++) if (q === pid) { ms += (Number(c[11]) + Number(c[12]) + Number(c[13]) + Number(c[14])) * 10; break; }
  return ms;
}

/** `n` teclas seguidas en lo que tenga el foco, cada una hasta el cuadro que la muestra. */
async function teclear(accion, sel, letras) {
  await clic(sel);
  await conPerfil(accion, async () => {
    await en(() => {
      window.__lat = [];
      window.__oye ??= (window.addEventListener("input", (e) => { const t = Math.min(window.__gesto || e.timeStamp, e.timeStamp); requestAnimationFrame(() => { const c = new MessageChannel(); c.port1.onmessage = () => window.__lat.push(performance.now() - t); c.port2.postMessage(0); }); }, true), true);
    });
    for (const l of letras) {
      await tecla(l, { text: l });
      await dormir(70);
    }
    await dormir(250);
    for (const x of await en(() => window.__lat)) anotar(accion, x);
  });
  await en(() => void document.execCommand("selectAll"));
  await tecla("Backspace");
  await dormir(150);
}
const mandar = async (texto) => {
  await clic(".caja textarea, .hilo textarea");
  await pagina.cdp("Input.insertText", { text: texto });
  await dormir(150);
};
const VISTO = (t) => `() => { const z = window.__visible(".conv-zona"); return !!z && z.textContent.includes(${JSON.stringify(t)}); }`;
async function rueda(accion) {
  const p = await en(() => { const r = window.__visible(".conv-zona").getBoundingClientRect(); return { x: r.left + r.width / 3, y: r.top + r.height / 2 }; });
  await mover(p.x, p.y);
  await conPerfil(accion, async () => {
    await en(() => {
      window.__c = [];
      window.__mide = true;
      let ant = performance.now();
      requestAnimationFrame(function paso() { const t = performance.now(); window.__c.push(t - ant); ant = t; if (window.__mide) requestAnimationFrame(paso); });
    });
    for (const dy of [-700, 700]) for (let k = 0; k < 30; k++) (await pagina.cdp("Input.dispatchMouseEvent", { type: "mouseWheel", ...p, deltaX: 0, deltaY: dy }), await dormir(16));
    await dormir(200);
    const c = (await en(() => ((window.__mide = false), window.__c))).slice(2);
    // Un cuadro de 60 Hz que no llegó: lo que cada hueco pasa de 16,7 ms, en cuadros.
    anotar(`${accion}: cuadros perdidos cada 100`, (100 * c.reduce((n, x) => n + Math.max(0, Math.round(x / 16.7) - 1), 0)) / c.reduce((n, x) => n + Math.max(1, Math.round(x / 16.7)), 0));
    anotar(`${accion}: peor cuadro (ms)`, Math.max(...c));
  });
}
async function cpu(accion) {
  await conPerfil(accion, async () => {
    for (let k = 0; k < 4; k++) {
      const [v, m, t] = [cpuDe(ventana.pid), cpuDe(motor.pid), performance.now()];
      await dormir((SEG_CPU * 1000) / 4);
      const seg = (performance.now() - t) / 10;
      anotar(`${accion}: ventana (% de un núcleo)`, (cpuDe(ventana.pid) - v) / seg);
      anotar(`${accion}: motor (% de un núcleo)`, (cpuDe(motor.pid) - m) / seg);
    }
  });
}
const PANELES = [
  ["Ajustes", `button[data-panel="ajustes"]`, ".pn-ajustes"],
  ["Tablero", `button[data-panel="tablero"]`, ".pn-tablero"],
  ["menú de modelos", `.pbtn[aria-label^="Modelo"]`, ".menu"],
];
/** Como `medir`, para lo que se llena de a poco: hasta que `sel` se ve y deja de cambiar. */
const medirPanel = (accion, sel, gesto) =>
  conPerfil(accion, async () => {
    await en((s) => { window.__gesto = 0; window.__fin = window.__quieto(s); window.__fin.catch(() => {}); }, sel);
    await gesto();
    anotar(accion, await en(`async () => (await window.__fin) - window.__gesto`));
  });
async function abrirPaneles(vez) {
  for (const [n, boton, sel] of PANELES)
    await parte("paneles", async () => {
      await medirPanel(`abrir ${n}, ${vez}`, sel, () => clic(boton));
      await tecla("Escape");
      await dormir(300);
    });
  await parte("paneles", async () => {
    await clic(`section[data-panel="mision"] .acople-panel-plegar`);
    await dormir(400);
    await medirPanel(`abrir panel derecho, ${vez}`, `section[data-panel="mision"]`, () => clic(`[aria-label="Desplegar Misión"]`));
  });
}
/** Un pedido al motor por su socket, como otra ventana. */
const rpc = (canal, args) =>
  new Promise((ok, mal) => {
    const q = http.request({ socketPath: sock, path: "/rpc", method: "POST", headers: { "content-type": "application/json", "x-trama-cliente": "c0ffee01", "x-trama-llave": readFileSync(path.join(run, "trama", "ventana.llave"), "utf8").trim() } }, (res) => {
      let t = "";
      res.setEncoding("utf8");
      res.on("data", (d) => (t += d));
      res.on("end", () => { const j = JSON.parse(t); j.ok ? ok(j.valor) : mal(new Error(j.error)); });
    });
    q.on("error", mal);
    q.end(JSON.stringify({ canal, args }));
  });

const fallas = [];
async function parte(nombre, fn) {
  if (!va(nombre)) return;
  try {
    await fn();
  } catch (e) {
    fallas.push(`${nombre}: ${String(e.message).split("\n")[0].slice(0, 300)}`);
    writeFileSync(path.join(os.tmpdir(), `medir-sensacion-${nombre}.png`), Buffer.from((await pagina.cdp("Page.captureScreenshot", { format: "png" })).result.data, "base64"));
    await tecla("Escape");
  }
}

// Que el motor termine lo del arranque: la ventana real se abre con el motor ya andando.
await dormir(4000);
for (let k = 0; k < APERTURAS; k++) {
  const r = await abrirVentana();
  anotar("abrir Trama: hasta que carga la página", r.proceso);
  anotar("abrir Trama: hasta ver la lista", r.lista);
  anotar("abrir Trama: hasta poder escribir", r.caja);
  if (PERFIL && !k) {
    await conPerfil("abrir Trama (recarga de la página)", async () => (await pagina.cdp("Page.reload"), await dormir(2000)));
    await en(`() => { if (!window.__hasta) ${EN_PAGINA}; }`);
  }
  await dormir(1000);
  await parte("chats", async () => {
    await abrirChat("chat corto, primera vez", cortos[k]);
    await dormir(500);
    await abrirChat("chat largo, primera vez", largos[k]);
    await dormir(500);
  });
  if (va("paneles")) await abrirPaneles("primera vez");
  if (k < APERTURAS - 1) await cerrarVentana();
}
if (DEJAR) {
  console.log(`ventana: http://127.0.0.1:${pagina.puerto}  motor: ${PUERTO_MOTOR}  datos: ${tmp}`);
  await new Promise(() => {});
}
const [corto, largo] = [cortos[REP - 1], largos[REP - 1]];
// Primero los workers: con la ventana recién abierta y antes de que los demás gestos cambien qué se ve en la lista.
// Con `nice`, para no dejar sin máquina a lo demás que corre.
if (CARGA) for (let i = 0; i < CARGA; i++) { const g = spawn(process.execPath, ["-e", "for(;;);"], { stdio: "ignore", windowsHide: true, env: { PATH: env.PATH, HOME: home } }); os.setPriority(g.pid, 5); bajar.push(g); }
const abrirWorker = (accion, w) =>
  medir(accion, `() => { const z = window.__visible(".wk, .conv-zona"); return !!z && z.textContent.includes(${JSON.stringify(w.marca)}); }`, () => clic(`[data-fila="${w.id}"] .wbtn`, ENCIMA));
await parte("workers", async () => {
  await en(`() => window.__hasta(() => !!window.__visible('[data-fila="${workers[0].id}"] .wbtn'), 20000)`);
  for (const w of workers) {
    await abrirWorker(`worker ${w.tam}, primera vez`, w);
    await dormir(400);
  }
  const dosDe = workers.slice(-2);
  for (let k = 0; k < REP; k++)
    for (const w of dosDe) {
      await abrirWorker(`worker ${w.tam}, ya visto`, w);
      await dormir(350);
    }
  // Lo que pone el motor en cada gesto (el resto, hasta la pantalla, es dibujo): los pasos de la vista de worker y la conversación de `pa`.
  for (const [canal, args] of [["pasos:mirar", (w) => [w.id]], ["pa:hilo", (w) => [{ id: w.id, n: 50, antes: null }]]])
    for (const w of workers) {
      const t = performance.now();
      await rpc(canal, args(w));
      anotar(`worker ${w.tam}: el motor contesta ${canal}`, performance.now() - t);
    }
  await rpc("pasos:soltar", []);
  if (CAPTURA) {
    await dormir(1500);
    writeFileSync(CAPTURA, Buffer.from((await pagina.cdp("Page.captureScreenshot", { format: "png" })).result.data, "base64"));
  }
});
if (!va("chats")) await clic(`[data-lider="${largo.sid}"]`), await dormir(1500);
await parte("chats", async () => {
  for (let k = 0; k < REP; k++) {
    await abrirChat("chat corto, ya visitado", corto);
    await dormir(350);
    await abrirChat("chat largo, ya visitado", largo);
    await dormir(350);
  }
});
for (let k = 0; va("paneles") && k < REP; k++) await abrirPaneles("otra vez");
await parte("contexto", async () => {
  for (const c of largos) {
    const t = performance.now();
    await conPerfil("contexto de un chat largo: pedido al motor", () => rpc("contexto:desglose", [{ lider: c.sid }]));
    anotar("contexto de un chat largo: pedido al motor", performance.now() - t);
  }
});
await parte("lista", async () => {
  const filas = () => en(`() => document.querySelectorAll(".lista [data-lider]").length`);
  await abrirDemas((f) => en(String(f)));
  const cual = await en(`() => [...document.querySelectorAll('.lista .gl-quietos .gl-cab[aria-haspopup="menu"][aria-expanded="false"]')].at(0)?.closest(".gl-proy")?.querySelector(".gl-nom")?.textContent ?? null`);
  if (!cual) return;
  await en((n) => { [...document.querySelectorAll(".lista .gl-proy")].find((g) => g.querySelector(".gl-nom")?.textContent === n).querySelector(".gl-cab").dataset.medida = ""; }, cual);
  for (let k = 0; k < REP * 2; k++) {
    const antes = await filas();
    const abre = k % 2 === 0;
    // Plegado, el encabezado abre su menú al costado, y «Ver todos los chats» lo despliega en la lista.
    if (abre) {
      await medir("lista: abrir el menú de un proyecto", `() => !!document.querySelector(".mp-menu[data-lado]")`, () => clic(".lista .gl-cab[data-medida]"));
      await dormir(300);
    }
    await medir(abre ? "lista: abrir una carpeta" : "lista: cerrar una carpeta", `() => document.querySelectorAll(".lista [data-lider]").length !== ${antes}`, () => clic(abre ? ".mp-todos" : ".lista .gl-cab[data-medida]"));
    await dormir(500);
  }
});
await parte("buscar", async () => {
  for (const p of ["chat", "larg", "tarea", "bult"]) await teclear("buscar en la lista: tecla", ".buscar input", p);
  await tecla("Escape");
});
await parte("rueda", async () => {
  for (let k = 0; k < REP; k++) await rueda("rueda en el chat largo");
});
await parte("cpu", async () => {
  await dormir(1000);
  await cpu("CPU en reposo");
});
const CAJA = ".caja textarea, .hilo textarea";
await parte("teclas", () => teclear("tecla en la caja, sin turno", CAJA, "abcdefghijklmnopqrstuvwxyz"));
await parte("mandar", async () => {
  for (let k = 0; k < REP + 1; k++) {
    await mandar(`envio-${k}`);
    // El primero despierta al proceso del líder: va aparte.
    await medir(k ? "mandar un mensaje" : "mandar un mensaje, líder dormido", VISTO(`envio-${k}`), () => tecla("Enter", { text: "\r" }));
    await en(`() => window.__hasta(${VISTO(`eco: envio-${k}`)}, 12000)`);
    await dormir(500);
  }
});
const novela = async () => (await mandar("novela"), await tecla("Enter", { text: "\r" }), await dormir(1500));
await parte("teclas", async () => {
  await novela();
  await teclear("tecla en la caja, con un turno corriendo", CAJA, "abcdefghijklmnopqrstuvwxyz");
  await dormir(9000);
});
await parte("cpu", async () => {
  await novela();
  await cpu("CPU con un chat activo");
});

/** Demoras reales de scroll (en ms) desde la generación del evento de rueda hasta el cuadro presentado, sacadas de `EventLatency` del trazado de Chromium. */
function latenciasScroll(trozos) {
  const pilas = new Map();
  const arboles = [];
  for (const ev of trozos) {
    if (ev.ph !== "b" && ev.ph !== "e") continue;
    const clave = `${ev.pid}:${ev.id ?? ev.id2?.local ?? ev.id2?.global}`;
    let pila = pilas.get(clave);
    if (!pila) pilas.set(clave, (pila = []));
    if (ev.ph === "b") pila.push({ name: ev.name, ts: ev.ts, args: ev.args, hijos: [] });
    else if (ev.ph === "e" && pila.length) {
      const tope = pila.pop();
      const nodo = { name: tope.name, ms: (ev.ts - tope.ts) / 1000, args: tope.args, hijos: tope.hijos };
      if (pila.length) pila[pila.length - 1].hijos.push(nodo);
      else arboles.push(nodo);
    }
  }
  const presentados = [];
  const todos = [];
  const recorrer = (n) => {
    if (n.name === "EventLatency") {
      const tipo = n.args?.event_latency?.event_type;
      if (tipo === "FIRST_GESTURE_SCROLL_UPDATE" || tipo === "GESTURE_SCROLL_UPDATE") {
        todos.push(n.ms);
        if (n.hijos.some((h) => h.name === "SubmitCompositorFrameToPresentationCompositorFrame")) presentados.push(n.ms);
      }
    }
    for (const h of n.hijos) recorrer(h);
  };
  for (const a of arboles) recorrer(a);
  return presentados.length ? presentados : todos;
}

/** Ruedita como la de un mouse (una muesca cada 33 ms por `webContents.sendInputEvent`, sin pasar por el bloqueo de CDP) sobre `sel`:
 * mide con `EventLatency` cuánto espera cada muesca hasta el cuadro presentado en pantalla, los cuadros (rAF y compositor) y las trabas. */
async function ruedita(accion, sel, { bloqueos = null } = {}) {
  const p = await en((s) => {
    const z = [...document.querySelectorAll(s)].filter((e) => { const r = e.getBoundingClientRect(); return e.offsetWidth > 0 && e.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); }).sort((a, b) => b.scrollHeight - b.clientHeight - (a.scrollHeight - a.clientHeight))[0];
    if (!z) return null;
    window.__z = z;
    const r = z.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, sobra: z.scrollHeight - z.clientHeight, top: z.scrollTop };
  }, sel);
  if (!p) throw new Error(`no está ${sel}`);
  await ventanaMain.cdp("Runtime.evaluate", { expression: `globalThis.__mover(${p.x}, ${p.y})` });
  await mover(p.x, p.y);
  await dormir(300);
  await conPerfil(accion, async () => {
    const trozos = [];
    const sacarDatos = pagina.oir("Tracing.dataCollected", (d) => trozos.push(...(d.value ?? [])));
    await pagina.cdp("Tracing.start", { categories: "benchmark,latencyInfo,input,cc", transferMode: "ReportEvents" });
    await en((blqs) => {
      window.__c = [];
      window.__largas = 0;
      window.__movido = 0;
      window.__mide = true;
      window.__obs = new PerformanceObserver((l) => l.getEntries().forEach((e) => (window.__largas += e.duration)));
      window.__obs.observe({ type: "longtask" });
      let ant = performance.now();
      let y = window.__z.scrollTop;
      window.__t0 = ant;
      requestAnimationFrame(function paso() { const t = performance.now(); window.__c.push(t - ant); ant = t; window.__movido += Math.abs(window.__z.scrollTop - y); y = window.__z.scrollTop; if (window.__mide) requestAnimationFrame(paso); });
      window.__bloqueo = 0;
      if (blqs?.length) {
        let i = 0;
        window.__bloqueo = setInterval(() => {
          const fin = performance.now() + blqs[i++ % blqs.length];
          while (performance.now() < fin) {}
        }, 145);
      }
    }, bloqueos);
    const { x, y } = p;
    // En `webContents.sendInputEvent` positivo sube y negativo baja (al revés que CDP): se empieza hacia donde hay lugar.
    const pasos = p.top < p.sobra / 2 ? [-120, 120] : [120, -120];
    const [cpu0, desde] = [cpuDe(ventana.pid), performance.now()];
    for (const dy of pasos) for (let k = 0; k < 45; k++) (await ventanaMain.cdp("Runtime.evaluate", { expression: `globalThis.__rueda(${x}, ${y}, ${dy})` }), await dormir(33));
    await dormir(300);
    const msTotales = performance.now() - desde;
    anotar(`${accion} · procesador de la ventana (% de un núcleo)`, (cpuDe(ventana.pid) - cpu0) / (msTotales / 100));
    const r = await en(() => {
      clearInterval(window.__bloqueo);
      window.__mide = false;
      window.__obs.disconnect();
      return { c: window.__c.slice(1), largas: window.__largas, s: performance.now() - window.__t0, movido: window.__movido };
    });
    const finTrazo = new Promise((ok) => { const off = pagina.oir("Tracing.tracingComplete", () => (off(), ok())); });
    await pagina.cdp("Tracing.end");
    await finTrazo;
    sacarDatos();
    const l = latenciasScroll(trozos);
    const q = (xs, f) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(xs.length * f))] ?? 0;
    anotar(`${accion} · espera p50 (ms)`, q(l, 0.5));
    anotar(`${accion} · espera p95 (ms)`, q(l, 0.95));
    anotar(`${accion} · cuadros por segundo`, (r.c.length * 1000) / r.s);
    anotar(`${accion} · peor cuadro (ms)`, Math.max(...r.c));
    anotar(`${accion} · trabada (ms por segundo)`, (r.largas * 1000) / r.s);
    anotar(`${accion} · se movió (px)`, r.movido);
    // También el tapado por un panel: lo cargado de más pesa al volver y en cada mensaje que entra.
    anotar(`${accion} · elementos de chat cargados`, await en(`() => [...document.querySelectorAll(".conv")].reduce((n, x) => n + x.children.length, 0)`));
  });
}
const CHARLA = ".conv-zona";
const tableroTodo = () => en(`async () => { await window.__hasta(() => !!window.__visible(".pn-tablero button"), 15000); [...document.querySelectorAll(".pn-tablero button")].find((b) => b.textContent.trim() === "Todo")?.click(); await window.__hasta(() => !!window.__visible(".pn-tablero .tb-lista"), 15000); }`);
await parte("scroll", async () => {
  const chat = async (c) => {
    await clic(`[data-lider="${c.sid}"]`);
    await en((f) => window.__hasta(() => { const z = [...document.querySelectorAll(".conv-zona")].find((x) => x.offsetWidth > 0); return !!z && z.textContent.includes(f); }, 15000), c.fin);
    // La vuelta anterior puede dejar la conversación un poco más arriba del fondo (y Trama recuerda ese lugar): se vuelve al fondo para empezar igual.
    await en(() => { const z = [...document.querySelectorAll(".conv-zona")].find((x) => x.offsetWidth > 0); if (z) z.scrollTop = z.scrollHeight; });
    await dormir(1200);
  };
  const entrando = async () => (await mandar("novela"), await tecla("Enter", { text: "\r" }), await dormir(700));
  const callar = () => dormir(8000);
  for (let k = 0; k < REP_SCROLL; k++) {
    await chat(cortos[0]);
    await ruedita("chat corto, quieto", CHARLA);
    await chat(largos[0]);
    await ruedita("chat largo, quieto", CHARLA);
    await ruedita("barra, quieta", ".lista");
    await clic(`button[data-panel="tablero"]`);
    await tableroTodo();
    await dormir(1000);
    await ruedita("tablero, quieto", ".pn-tablero .tb-lista");
    await tecla("Escape");
    await dormir(500);
    for (const [nombre, c] of [["chat corto", cortos[1]], ["chat largo", largos[0]]]) {
      await chat(c);
      await entrando();
      await ruedita(`${nombre}, entrando`, CHARLA);
      await callar();
    }
    await chat(largos[0]);
    await entrando();
    await ruedita("chat largo, ocupado", CHARLA, { bloqueos: [60, 80, 95] });
    await callar();
    await chat(largos[0]);
    await entrando();
    await ruedita("barra, entrando", ".lista");
    await callar();
    await entrando();
    await clic(`button[data-panel="tablero"]`);
    await tableroTodo();
    await dormir(800);
    await ruedita("tablero, entrando", ".pn-tablero .tb-lista");
    await tecla("Escape");
    await callar();
  }
});

const orden = (xs) => [...xs].sort((a, b) => a - b);
const red = (x) => Math.round(x * 10) / 10;
const tabla = Object.fromEntries(Object.entries(muestras).map(([k, xs]) => [k, { mediana: red(orden(xs)[Math.floor(xs.length / 2)]), peor: red(Math.max(...xs)), n: xs.length }]));
const json = JSON.stringify({ fecha: new Date().toISOString(), carga: CARGA, carga_maquina: { antes: CARGA_ANTES, despues: os.loadavg()[0] }, ...(workers.length ? { workers_mb: { chico: red(workers[0].bytes / 1e6), grande: red(workers[1].bytes / 1e6) } } : {}), segundos: Math.round(performance.now() / 1000), acciones: tabla, fallas }, null, 1).replace(/\{\s+"mediana": ([\d.]+),\s+"peor": ([\d.]+),\s+"n": (\d+)\s+\}/g, '{ "mediana": $1, "peor": $2, "n": $3 }');
if (SALIDA) writeFileSync(SALIDA, json + "\n");
console.log(json);
process.exit(fallas.length ? 1 : 0);
