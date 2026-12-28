#!/usr/bin/env node
// Mide por tramos cuánto tarda cargar imágenes de un chat de otra máquina (motor PC + proxy TCP de 20 ms RTT
// + motor laptop + ventana Electron cliente, todo aislado con datos propios). Sirve para comparar antes y después.
//   cd app && npm run build && node scripts/medir-imagenes-remotas.mjs [--rtt 20] [--json <ruta>]
// `--subida <Mbit/s>`: tope a lo que manda el host (la subida de la PC; sin él, libre). `--host-app <carpeta app>`: el
// motor del host sale de otro build (p. ej. uno viejo). `--capturas <carpeta>`: foto del primer chat cargando y cargado
// (la foto perturba los tiempos de ese caso).
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { appendFileSync, chmodSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { crc32, deflateSync } from "node:zlib";
import { cerrarElectron, lanzarElectron } from "./electron-aislado.mjs";
import { carpetaTemporal } from "./temporales.mjs";

const APP = path.resolve(import.meta.dirname, "..");
const arg = (n, d) => (process.argv.includes(n) ? process.argv[process.argv.indexOf(n) + 1] : d);
const RTT_MS = Number(arg("--rtt", "20"));
const JSON_OUT = arg("--json", "");
const SUBIDA_MBIT = Number(arg("--subida", "0"));
const HOST_APP = path.resolve(arg("--host-app", APP));
const CAPTURAS = arg("--capturas", "");
const VERBOSO = process.argv.includes("--verboso");

if (!existsSync(path.join(APP, "dist", "index.html")) || !existsSync(path.join(APP, "dist-electron", "motor.js"))) {
  console.error("falta el build (cd app && npm run build)");
  process.exit(2);
}

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

/** Arma un PNG real de `ancho × alto` cuyo peso en disco queda cerca de `objetivoBytes` (con bandas de ruido incompresible). */
function pngDeTamano(ancho, alto, semillaInicial, objetivoBytes) {
  let s = semillaInicial >>> 0;
  const rnd = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) >>> 24);
  const crudo = Buffer.alloc((ancho * 3 + 1) * alto);
  const filasRuido = Math.min(alto, Math.max(1, Math.ceil((objetivoBytes * 1.02) / (ancho * 3))));
  for (let y = 0; y < alto; y++) {
    const base = y * (ancho * 3 + 1);
    crudo[base] = 0;
    if (y < filasRuido) {
      for (let x = 0; x < ancho * 3; x++) crudo[base + 1 + x] = rnd();
    } else {
      const r = (semillaInicial * 37 + y) & 255;
      const g = (semillaInicial * 73 + (y >> 1)) & 255;
      const b = (semillaInicial * 113) & 255;
      for (let x = 0; x < ancho; x++) {
        crudo[base + 1 + x * 3] = r;
        crudo[base + 1 + x * 3 + 1] = g;
        crudo[base + 1 + x * 3 + 2] = b;
      }
    }
  }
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
  return Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), trozo("IHDR", cab), trozo("IDAT", deflateSync(crudo, { level: 6 })), trozo("IEND", Buffer.alloc(0))]);
}

/** Proxy TCP en 127.0.0.1 que agrega `idaMs` en cada dirección (2 * idaMs = RTT), preservando orden y demorando el handshake. */
function iniciarProxy(destinoPuerto, rttMs, subidaMbit = 0) {
  const idaMs = Math.max(0, rttMs / 2);
  let bytesIda = 0;
  let bytesVuelta = 0;
  let conexiones = 0;
  const sockets = new Set();

  // La subida es un solo caño para todas las conexiones: cada tramo sale cuando terminó de salir el anterior.
  let libreEn = 0;
  const salida = (bytes) => (libreEn = Math.max(Date.now(), libreEn) + (bytes * 8) / (subidaMbit * 1000));

  const encauzar = (origen, destino, contar, conTope = false) => {
    let cola = Promise.resolve();
    origen.on("data", (chunk) => {
      contar(chunk.length);
      const listo = (conTope && subidaMbit > 0 ? salida(chunk.length) : Date.now()) + idaMs;
      cola = cola.then(async () => {
        const falta = listo - Date.now();
        if (falta > 0) await dormir(falta);
        if (!destino.destroyed) destino.write(chunk);
      });
    });
    origen.on("end", () => {
      const listo = Date.now() + idaMs;
      cola = cola.then(async () => {
        const falta = listo - Date.now();
        if (falta > 0) await dormir(falta);
        if (!destino.destroyed) destino.end();
      });
    });
  };

  return new Promise((ok, mal) => {
    const server = net.createServer((cli) => {
      conexiones++;
      sockets.add(cli);
      cli.pause();
      let abierto = false;
      const timer = setTimeout(() => {
        if (cli.destroyed) return;
        const srv = net.connect({ host: "127.0.0.1", port: destinoPuerto });
        sockets.add(srv);
        srv.on("connect", () => {
          abierto = true;
          setTimeout(() => {
            if (cli.destroyed || srv.destroyed) return;
            encauzar(cli, srv, (n) => (bytesIda += n));
            encauzar(srv, cli, (n) => (bytesVuelta += n), true);
            cli.resume();
          }, idaMs);
        });
        srv.on("error", () => cli.destroy());
        cli.on("error", () => srv.destroy());
        srv.on("close", () => sockets.delete(srv));
      }, idaMs);
      cli.on("close", () => {
        clearTimeout(timer);
        if (!abierto) sockets.delete(cli);
        sockets.delete(cli);
      });
    });
    server.once("error", mal);
    server.listen(0, "127.0.0.1", () => {
      const puerto = server.address().port;
      ok({
        puerto,
        stats: () => ({ conexiones, bytesIda, bytesVuelta }),
        reset: () => {
          conexiones = 0;
          bytesIda = 0;
          bytesVuelta = 0;
        },
        cerrar: () =>
          new Promise((fin) => {
            for (const s of sockets) s.destroy();
            server.close(() => fin());
          }),
      });
    });
  });
}

// ------------------------------------------------------------------------------------------------ fixtures de PC (host) y Laptop (cliente)
const tmp = carpetaTemporal("trama-medir-img-");
const bajar = [];
const cerradores = [];
async function limpiar() {
  for (const p of bajar) {
    try {
      p.kill("SIGKILL");
    } catch {}
  }
  for (const f of cerradores) {
    try {
      await f();
    } catch {}
  }
  try {
    rmSync(tmp, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
  } catch {}
}
process.on("SIGINT", () => void limpiar().finally(() => process.exit(1)));
process.on("SIGTERM", () => void limpiar().finally(() => process.exit(1)));

// --- Entorno PC (host) ---
const pcBase = path.join(tmp, "pc");
const pcHome = path.join(pcBase, "home");
const pcEstado = path.join(pcBase, "estado");
const pcPa = path.join(pcBase, "pa");
const pcClaude = path.join(pcHome, ".claude");
const pcSesiones = path.join(pcBase, "sesiones");
const pcTablero = path.join(pcBase, "tablero");
const pcOculto = path.join(pcHome, ".oculto");
const pcSkillsSrc = path.join(pcBase, "skills-src");
for (const d of [pcEstado, pcPa, pcClaude, path.join(pcClaude, "skills"), pcSesiones, pcTablero, pcOculto, pcSkillsSrc, path.join(pcHome, ".config", "trama")]) {
  mkdirSync(d, { recursive: true });
}

// 60 proyectos y 14 skills enlazadas (como una PC real).
const pcProyectos = Array.from({ length: 60 }, (_, i) => {
  const dir = path.join(pcHome, "Proyectos", `proy-${i}`);
  mkdirSync(path.join(dir, ".claude", "skills"), { recursive: true });
  return { name: `proy-${i}`, path: dir, desc: `Proyecto ${i}` };
});
writeFileSync(path.join(pcBase, "registry.json"), JSON.stringify({ projects: pcProyectos }));

for (let i = 0; i < 14; i++) {
  const dst = path.join(pcSkillsSrc, `skill-${i}`);
  mkdirSync(dst, { recursive: true });
  writeFileSync(path.join(dst, "SKILL.md"), `# Skill ${i}\n`);
  symlinkSync(dst, path.join(pcClaude, "skills", `skill-${i}`));
}
for (let i = 0; i < 20; i++) {
  writeFileSync(
    path.join(pcSesiones, `990${i}.json`),
    JSON.stringify({ sessionId: randomUUID(), pid: process.pid, cwd: pcProyectos[i % pcProyectos.length].path, kind: "interactive", entrypoint: "cli" }),
  );
}

// Imágenes de prueba: 3×300 KB en zona, 3×300 KB fuera de zona, 3×3 MB en zona, y 14 extras (para desbordar LEIDAS_MAX=12).
const imgDirZona = path.join(pcProyectos[0].path, "capturas");
mkdirSync(imgDirZona, { recursive: true });
const imgs300Zona = [1, 2, 3].map((k) => {
  const f = path.join(imgDirZona, `cap-300k-${k}.png`);
  writeFileSync(f, pngDeTamano(1280, 720, 100 + k, 300 * 1024));
  return f;
});
const imgs300Fuera = [1, 2, 3].map((k) => {
  const f = path.join(pcOculto, `oculto-300k-${k}.png`);
  writeFileSync(f, pngDeTamano(1280, 720, 200 + k, 300 * 1024));
  return f;
});
const imgs3mZona = [1, 2, 3].map((k) => {
  const f = path.join(imgDirZona, `cap-3m-${k}.png`);
  writeFileSync(f, pngDeTamano(2560, 1440, 300 + k, 3 * 1024 * 1024));
  return f;
});
const imgsDesborde = Array.from({ length: 14 }, (_, k) => {
  const f = path.join(imgDirZona, `extra-${k + 1}.png`);
  writeFileSync(f, pngDeTamano(640, 360, 400 + k, 30 * 1024));
  return f;
});

if (VERBOSO) {
  console.log(
    "tamaños reales:",
    imgs300Zona.map((f) => `${Math.round(statSync(f).size / 1024)}KB`),
    imgs300Fuera.map((f) => `${Math.round(statSync(f).size / 1024)}KB`),
    imgs3mZona.map((f) => `${(statSync(f).size / (1024 * 1024)).toFixed(2)}MB`),
  );
}

const carpetaTranscript = (cwd) => path.join(pcClaude, "projects", cwd.replace(/[^A-Za-z0-9]/g, "-"));
function escribirChat(sid, cwd, { textoFinal, vueltas = 3, rellenoBytes = 0 }) {
  mkdirSync(carpetaTranscript(cwd), { recursive: true });
  const f = path.join(carpetaTranscript(cwd), `${sid}.jsonl`);
  const base = { sessionId: sid, cwd, version: "2.0.0", isSidechain: false, userType: "external" };
  let padre = null;
  let ts = Date.now() - 3600_000;
  const linea = (o) => {
    const uuid = randomUUID();
    const txt = JSON.stringify({ ...base, ...o, uuid, parentUuid: padre, timestamp: new Date((ts += 1000)).toISOString() }) + "\n";
    padre = uuid;
    return txt;
  };
  let buf = "";
  const uso = { input_tokens: 10, cache_read_input_tokens: 40_000, output_tokens: 300 };
  const bloqueRelleno = rellenoBytes > 0 ? "x".repeat(Math.min(40_000, rellenoBytes)) : "";
  for (let v = 0; v < vueltas; v++) {
    buf += linea({ type: "user", message: { role: "user", content: `vuelta ${v + 1}` } });
    if (bloqueRelleno) {
      const id = `toolu_${randomUUID().replaceAll("-", "")}`;
      buf += linea({ type: "assistant", message: { id: `m_${randomUUID()}`, model: "claude-opus-5-6", role: "assistant", content: [{ type: "tool_use", id, name: "Bash", input: { command: "cat log" } }], usage: uso } });
      buf += linea({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content: bloqueRelleno }] } });
    }
    const texto = v === vueltas - 1 ? textoFinal : `Respuesta intermedia ${v + 1}.`;
    buf += linea({ type: "assistant", message: { id: `m_${randomUUID()}`, model: "claude-opus-5-6", role: "assistant", content: [{ type: "text", text: texto }], usage: uso } });
    if (buf.length > 2_000_000) {
      appendFileSync(f, buf);
      buf = "";
    }
  }
  if (buf) appendFileSync(f, buf);
}

const msgImagenes = (rutas, marca) =>
  `Acá van las capturas (${marca}):\n\n` +
  rutas.map((r, i) => `![captura ${i + 1}](${r})`).join("\n\n") +
  `\n\nPIE-${marca}: este párrafo de abajo no debería saltar al cargar.`;

const CHATS = {
  zona300: { sid: randomUUID(), nombre: "img-300k-zona", cwd: pcProyectos[0].path, marca: "ZONA300" },
  fuera300: { sid: randomUUID(), nombre: "img-300k-fuera", cwd: pcProyectos[1].path, marca: "FUERA300" },
  zona3m: { sid: randomUUID(), nombre: "img-3m-zona", cwd: pcProyectos[2].path, marca: "ZONA3M" },
  desborde: { sid: randomUUID(), nombre: "img-desborde", cwd: pcProyectos[3].path, marca: "DESBORDE" },
  otro: { sid: randomUUID(), nombre: "img-otro", cwd: pcProyectos[4].path, marca: "OTRO" },
};

escribirChat(CHATS.zona300.sid, CHATS.zona300.cwd, { textoFinal: msgImagenes(imgs300Zona, CHATS.zona300.marca), vueltas: 4 });
escribirChat(CHATS.fuera300.sid, CHATS.fuera300.cwd, { textoFinal: msgImagenes(imgs300Fuera, CHATS.fuera300.marca), vueltas: 300, rellenoBytes: 38_000 });
escribirChat(CHATS.zona3m.sid, CHATS.zona3m.cwd, { textoFinal: msgImagenes(imgs3mZona, CHATS.zona3m.marca), vueltas: 4 });
escribirChat(CHATS.desborde.sid, CHATS.desborde.cwd, { textoFinal: msgImagenes(imgsDesborde, CHATS.desborde.marca), vueltas: 2 });
escribirChat(CHATS.otro.sid, CHATS.otro.cwd, { textoFinal: "Chat de descanso sin imágenes.\n\nPIE-OTRO", vueltas: 2 });

const ahora = Math.floor(Date.now() / 1000);
const lideresPc = [
  ...Object.values(CHATS).map((c, i) => ({ sid: c.sid, nombre: c.nombre, modelo: "claude-opus-5-6", effort: "high", creado: ahora - 3600, ultimo: ahora - 10 - i, cache_ttl_s: 3600, modo: "default", cwd: c.cwd })),
  ...Array.from({ length: 40 }, (_, i) => ({ sid: randomUUID(), nombre: `bulto-${i}`, modelo: "claude-sonnet-5-6", effort: "medium", creado: ahora - 7200, ultimo: ahora - 1000 - i * 10, cache_ttl_s: 3600, modo: "default", cwd: pcProyectos[(i + 5) % pcProyectos.length].path })),
];
writeFileSync(path.join(pcEstado, "lideres.json"), JSON.stringify({ version: 1, lideres: lideresPc }));

// Script del servidor host (núcleo real + remoto.ts real).
const hostScript = path.join(tmp, "host-server.mjs");
writeFileSync(
  hostScript,
  `
import { performance } from "node:perf_hooks";
import http from "node:http";
import path from "node:path";
import * as nucleo from ${JSON.stringify(path.join(HOST_APP, "dist-electron", "nucleo.js"))};
import { crearRemoto } from ${JSON.stringify(path.join(HOST_APP, "dist-electron", "remoto.js"))};
import { zonaRemota } from ${JSON.stringify(path.join(HOST_APP, "dist-electron", "zona-remota.js"))};
import * as lider from ${JSON.stringify(path.join(HOST_APP, "dist-electron", "lider.js"))};
import { leerImagenConMtime } from ${JSON.stringify(path.join(HOST_APP, "dist-electron", "imagen-local.js"))};

nucleo.armarNucleo();
const traza = [];
const remoto = crearRemoto({
  dist: ${JSON.stringify(path.join(APP, "dist"))},
  preload: ${JSON.stringify(path.join(APP, "dist-electron", "preload.cjs"))},
  nombres: ["127.0.0.1", "localhost"],
  propias: [],
  entra: async (ip) => ip.startsWith("127."),
  llamar: async (canal, args, cliente, ip) => {
    const t0 = performance.now();
    try {
      const r = await nucleo.llamarRemoto(canal, args, cliente, ip, { tailnet: true });
      const t1 = performance.now();
      let bytes = 0;
      if (canal === "imagen:leer") {
        try { bytes = JSON.stringify(r).length; } catch {}
      }
      traza.push({ canal, t0, t1, ms: +(t1 - t0).toFixed(2), bytes, ok: true, arg0: typeof args[0] === "string" ? path.basename(args[0]) : "" });
      return r;
    } catch (e) {
      const t1 = performance.now();
      traza.push({ canal, t0, t1, ms: +(t1 - t0).toFixed(2), bytes: 0, ok: false, err: String(e) });
      throw e;
    }
  },
  consulta: () => ({}),
  seFue: nucleo.soltarRemoto,
  changelog: "",
  latidoMs: 20_000,
});
nucleo.escuchar(remoto.difundir);
const server = await remoto.escuchar("127.0.0.1", 0);
const puerto = server.address().port;

const diag = http.createServer(async (req, res) => {
  const u = new URL(req.url, "http://127.0.0.1");
  if (u.pathname === "/traza") {
    const out = traza.slice();
    if (u.searchParams.get("reset") === "1") traza.length = 0;
    res.writeHead(200, { "content-type": "application/json" });
    return void res.end(JSON.stringify(out));
  }
  if (u.pathname === "/tramos") {
    const ruta = u.searchParams.get("ruta") || "";
    const sid = u.searchParams.get("sid") || "";
    const siMtime = u.searchParams.get("siMtime") ? Number(u.searchParams.get("siMtime")) : undefined;
    const ancho = u.searchParams.get("ancho") ? Number(u.searchParams.get("ancho")) : undefined;
    const t0 = performance.now();
    const chats = await lider.carpetasDeChats().catch(() => []);
    const t1 = performance.now();
    const zona = await zonaRemota({ chats });
    const t2 = performance.now();
    const puesta = sid ? () => lider.imagenDelLider(sid, ruta, async () => false).catch(() => false) : undefined;
    const t3 = performance.now();
    const r = await leerImagenConMtime(ruta, { siMtime, ancho, zona, puesta });
    const t4 = performance.now();
    const json = JSON.stringify({ ok: true, valor: r });
    const t5 = performance.now();
    res.writeHead(200, { "content-type": "application/json" });
    return void res.end(JSON.stringify({
      carpetasChatsMs: +(t1 - t0).toFixed(2),
      zonaRemotaMs: +(t2 - t1).toFixed(2),
      leerYBase64Ms: +(t4 - t3).toFixed(2),
      stringifyMs: +(t5 - t4).toFixed(2),
      totalHostMs: +(t5 - t0).toFixed(2),
      jsonBytes: json.length,
      tipo: r && typeof r === "object" ? ("sinCambio" in r ? "sinCambio" : "enPc" in r ? "enPc" : r.tipo) : String(r),
      mtime: r && typeof r === "object" && "mtime" in r ? r.mtime : null,
      miniatura: !!(r && typeof r === "object" && r.miniatura),
    }));
  }
  res.writeHead(404);
  res.end();
});
await new Promise((ok) => diag.listen(0, "127.0.0.1", ok));
process.stdout.write(JSON.stringify({ puerto, diagPuerto: diag.address().port }) + "\\n");
`,
);

const paFalso = path.join(APP, "scripts", "pa-falso.sh");
const baseEnv = {
  PATH: (process.env.PATH ?? "").split(":").filter((d) => !d.startsWith(os.homedir())).join(":"),
  LANG: process.env.LANG ?? "C.UTF-8",
  HILOS_FIXTURES: "0",
  HILOS_PA: paFalso,
  HILOS_CLAUDE: path.join(APP, "scripts", "claude-falso.mjs"),
  HILOS_NPM: path.join(APP, "scripts", "npm-falso.sh"),
  HILOS_AGY: "/nonexistent/agy",
  HILOS_TAILSCALE: "/bin/false",
  HILOS_VRAM: "/bin/false",
  HILOS_TABLERO: "/bin/false",
  HILOS_HISTORIAL: "0",
};

const pcEnv = {
  ...baseEnv,
  HOME: pcHome,
  HILOS_STATE: pcEstado,
  PA_STATE: pcPa,
  CLAUDE_CONFIG_DIR: pcClaude,
  HILOS_SESIONES: pcSesiones,
  PROYECTOS_REGISTRY: path.join(pcBase, "registry.json"),
  TABLERO_DIR: pcTablero,
  HILOS_CLAUDE_SETTINGS: path.join(pcBase, "settings.json"),
};

const hostProc = spawn(process.execPath, [hostScript], { env: pcEnv, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
bajar.push(hostProc);
let errHost = "";
hostProc.stderr.on("data", (d) => (errHost = (errHost + d).slice(-3000)));
const hostInfo = await new Promise((ok, mal) => {
  let out = "";
  hostProc.stdout.on("data", (d) => {
    out += d;
    const i = out.indexOf("\n");
    if (i >= 0) ok(JSON.parse(out.slice(0, i)));
  });
  hostProc.once("exit", (c) => mal(new Error(`host salió ${c}: ${errHost}`)));
});

const proxy = await iniciarProxy(hostInfo.puerto, RTT_MS, SUBIDA_MBIT);
cerradores.push(proxy.cerrar);

// --- Entorno Laptop (cliente: motor real + ventana Electron real) ---
const lapBase = path.join(tmp, "laptop");
const lapHome = path.join(lapBase, "home");
const lapEstado = path.join(lapBase, "estado");
const lapPa = path.join(lapBase, "pa");
const lapRun = path.join(lapBase, "run");
const lapClaude = path.join(lapHome, ".claude");
const lapBuild = path.join(lapBase, "build");
for (const d of [lapEstado, lapPa, lapRun, path.join(lapRun, "trama"), lapClaude, lapBuild, path.join(lapHome, ".config", "trama")]) {
  mkdirSync(d, { recursive: true });
}
chmodSync(lapRun, 0o700);
writeFileSync(path.join(lapBase, "registry.json"), JSON.stringify({ projects: [] }));
writeFileSync(
  path.join(lapEstado, "preferencias.json"),
  JSON.stringify({ version: 1, effort: {}, idioma: "es", letra: 14, fuente: "geist", bienvenida: true, novedades: JSON.parse(readFileSync(path.join(APP, "package.json"), "utf8")).version, consumo: false, autoIntegrar: false, limpieza: { auto: false } }),
);
writeFileSync(
  path.join(lapEstado, "maquinas.json"),
  JSON.stringify({ version: 1, esta: "laptop", nombre: "Laptop", maquinas: [{ id: "pc", nombre: "PC", url: `http://127.0.0.1:${proxy.puerto}` }] }),
);

const lapEnv = {
  ...baseEnv,
  HOME: lapHome,
  XDG_RUNTIME_DIR: lapRun,
  HILOS_STATE: lapEstado,
  HILOS_LOCAL: path.join(lapRun, "trama"),
  PA_STATE: lapPa,
  CLAUDE_CONFIG_DIR: lapClaude,
  HILOS_SESIONES: path.join(lapBase, "sesiones"),
  PROYECTOS_REGISTRY: path.join(lapBase, "registry.json"),
  TABLERO_DIR: path.join(lapBase, "tablero"),
  HILOS_CLAUDE_SETTINGS: path.join(lapBase, "settings.json"),
  HILOS_BUILD: lapBuild,
};

async function lanzarMotorLap() {
  const m = lanzarElectron([path.join(APP, "dist-electron", "motor.js")], {
    env: { ...lapEnv, ELECTRON_RUN_AS_NODE: "1" },
    stdio: ["ignore", "ignore", "pipe"],
  });
  bajar.push(m);
  let err = "";
  m.stderr.on("data", (d) => (err = (err + d).slice(-3000)));
  const sockLap = path.join(lapRun, "trama", "motor.sock");
  for (let i = 0; !existsSync(sockLap) || !existsSync(path.join(lapEstado, "dueno")); i++) {
    if (i > 300 || m.exitCode !== null) throw new Error(`motor laptop no arrancó: ${err}`);
    await dormir(50);
  }
  return m;
}

let motorLap = await lanzarMotorLap();

// --- Medición 1: tramos puros en el host ---
const diagJson = async (p) => (await fetch(`http://127.0.0.1:${hostInfo.diagPuerto}${p}`)).json();
const tramosHost = {
  zona300_primera: await diagJson(`/tramos?ruta=${encodeURIComponent(imgs300Zona[0])}&sid=${CHATS.zona300.sid}&ancho=768`),
  fuera300_primera: await diagJson(`/tramos?ruta=${encodeURIComponent(imgs300Fuera[0])}&sid=${CHATS.fuera300.sid}&ancho=768`),
  zona3m_primera: await diagJson(`/tramos?ruta=${encodeURIComponent(imgs3mZona[0])}&sid=${CHATS.zona3m.sid}&ancho=768`),
};
tramosHost.zona300_revalidar = await diagJson(`/tramos?ruta=${encodeURIComponent(imgs300Zona[0])}&sid=${CHATS.zona300.sid}&ancho=768&siMtime=${tramosHost.zona300_primera.mtime}`);

// --- Medición 2: ventana Electron cliente de verdad (por CDP) ---
async function abrirVentana() {
  const cdpPuerto = 19200 + Math.floor(Math.random() * 600);
  const perfil = path.join(lapBase, `perfil-${cdpPuerto}`);
  const app = lanzarElectron([APP, `--remote-debugging-port=${cdpPuerto}`], {
    env: { ...lapEnv, HILOS_PRUEBA: "120", HILOS_PRUEBA_PERFIL: perfil },
    stdio: ["ignore", "ignore", "pipe"],
  });
  bajar.push(app);
  let wsUrl = null;
  for (let i = 0; i < 200 && !wsUrl; i++) {
    try {
      const ts = await (await fetch(`http://127.0.0.1:${cdpPuerto}/json/list`)).json();
      wsUrl = ts.find((t) => t.type === "page")?.webSocketDebuggerUrl ?? null;
    } catch {}
    if (!wsUrl) await dormir(50);
  }
  if (!wsUrl) throw new Error("la ventana Electron no abrió CDP");
  const ws = new WebSocket(wsUrl);
  await new Promise((ok, mal) => (ws.addEventListener("open", ok, { once: true }), ws.addEventListener("error", mal, { once: true })));
  let nid = 0;
  const pend = new Map();
  ws.addEventListener("message", (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pend.has(m.id)) {
      pend.get(m.id)(m);
      pend.delete(m.id);
    }
  });
  const cdp = (method, params = {}) => new Promise((ok) => (pend.set(++nid, ok), ws.send(JSON.stringify({ id: nid, method, params }))));
  const en = async (fn, ...args) => {
    const r = await cdp("Runtime.evaluate", { expression: `(${fn})(...${JSON.stringify(args)})`, awaitPromise: true, returnByValue: true });
    if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? "error en página");
    return r.result?.result?.value;
  };
  await cdp("Runtime.enable");
  await en(
    () =>
      new Promise((ok, mal) => {
        const desde = performance.now();
        const ver = () => {
          if (window.hilos?.imagen?.leer && document.body) return ok(true);
          if (performance.now() - desde > 15_000) return mal(new Error("no cargó window.hilos"));
          setTimeout(ver, 30);
        };
        ver();
      }),
  );
  return { app, cdp, en, cerrar: async () => (ws.close(), await cerrarElectron(app)) };
}

async function esperarChats(w) {
  await w.en(
    (nombres) =>
      new Promise((ok, mal) => {
        const desde = performance.now();
        const ver = () => {
          const txt = document.body?.innerText || "";
          if (nombres.every((n) => txt.includes(n))) return ok(true);
          if (performance.now() - desde > 15_000) return mal(new Error("no aparecieron los chats remotos: " + txt.slice(0, 300)));
          setTimeout(ver, 50);
        };
        ver();
      }),
    Object.values(CHATS).map((c) => c.nombre),
  );
}

let win = await abrirVentana();
cerradores.push(() => win.cerrar());
await esperarChats(win);

async function medirChat(w, chat, esperadoImgs = 3) {
  // Dejar que terminen pedidos residuales del chat anterior para no mezclar trazas.
  await dormir(80);
  await diagJson("/traza?reset=1");
  proxy.reset();
  const r = await w.en(
    async (nombre, marca, esperadas) => {
      const pintado = () => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(() => ok(performance.now()))));
      const btn = [...document.querySelectorAll("[data-lider]")].find((e) => e.textContent?.includes(nombre));
      if (!btn) throw new Error("no encontré chat " + nombre);
      const tClick = performance.now();
      let tTexto = 0;
      let tCargando = 0;
      let tLista = 0;
      let pieAntes = null;
      let estadoInicial = [];

      const posPie = () => {
        const z = [...document.querySelectorAll(".conv-zona")].find((x) => x.offsetWidth > 0);
        if (!z) return null;
        // La distancia entre el renglón de arriba de las imágenes y el de abajo: lo que se mueve el texto por ellas, sin
        // contar lo que el chat agregue más arriba ni su propio desplazamiento.
        const ps = [...z.querySelectorAll("p")];
        const p = ps.find((x) => x.textContent?.includes(`PIE-${marca}`));
        const cabeza = ps.find((x) => x.textContent?.includes(`(${marca})`) && x !== p);
        return p && cabeza ? p.getBoundingClientRect().top - cabeza.getBoundingClientRect().top : null;
      };

      const obs = new MutationObserver(() => {
        const ahora = performance.now();
        if (!tTexto) {
          const z = [...document.querySelectorAll(".conv-zona")].find((x) => x.offsetWidth > 0);
          if (z && z.textContent?.includes(`PIE-${marca}`)) {
            tTexto = ahora;
            pieAntes = posPie();
            estadoInicial = [...z.querySelectorAll(".img-local")].map((x) => x.getAttribute("data-estado"));
            if (estadoInicial.includes("cargando") || estadoInicial.includes("hueco")) tCargando = ahora;
            if (esperadas > 0 && [...z.querySelectorAll('.img-local[data-estado="lista"] img')].length >= esperadas) tLista = ahora;
          }
        }
        if (tTexto && esperadas > 0) {
          const z = [...document.querySelectorAll(".conv-zona")].find((x) => x.offsetWidth > 0);
          if (z) {
            if (!tCargando && z.querySelector('.img-local:is([data-estado="cargando"], [data-estado="hueco"])')) tCargando = ahora;
            if (!tLista && z.querySelectorAll('.img-local[data-estado="lista"] img').length >= esperadas) tLista = ahora;
          }
        }
      });
      obs.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-estado", "src"] });
      btn.click();

      try {
        await new Promise((ok, mal) => {
          const paso = () => {
            if (!tTexto) {
              const z = [...document.querySelectorAll(".conv-zona")].find((x) => x.offsetWidth > 0);
              if (z && z.textContent?.includes(`PIE-${marca}`)) {
                tTexto = performance.now();
                pieAntes = posPie();
                estadoInicial = [...z.querySelectorAll(".img-local")].map((x) => x.getAttribute("data-estado"));
              }
            }
            if (tTexto) {
              if (esperadas === 0) return ok();
              const z = [...document.querySelectorAll(".conv-zona")].find((x) => x.offsetWidth > 0);
              const imgs = z ? [...z.querySelectorAll('.img-local[data-estado="lista"] img')] : [];
              if (imgs.length >= esperadas) {
                if (!tLista) tLista = performance.now();
                // Con el hueco reservado, las que quedan muy arriba de la vista no se decodifican hasta acercarse (`loading="lazy"`).
                if (imgs.every((im) => im.getBoundingClientRect().bottom < -1000 || (im.complete && im.naturalWidth > 0))) return ok();
              }
            }
            if (performance.now() - tClick > 20_000) {
              const est = [...document.querySelectorAll(".img-local")].map((x) => x.getAttribute("data-estado") + ":" + x.textContent?.slice(0, 30));
              return mal(new Error(`no cargaron ${esperadas} imágenes de ${nombre}: ${JSON.stringify(est)}`));
            }
            requestAnimationFrame(paso);
          };
          requestAnimationFrame(paso);
        });
      } finally {
        obs.disconnect();
      }
      const tPintado = esperadas > 0 ? await pintado() : tTexto;
      const pieDespues = posPie();
      const imgs = [...document.querySelectorAll('.img-local[data-estado="lista"] img')];
      return {
        clickATextoMs: +(tTexto - tClick).toFixed(1),
        textoAImgsMs: +(tPintado - tTexto).toFixed(1),
        clickAImgsMs: +(tPintado - tClick).toFixed(1),
        esperaPedirMs: tCargando ? +(tCargando - tTexto).toFixed(1) : 0,
        ipcRedHostMs: tCargando && tLista ? +(tLista - tCargando).toFixed(1) : 0,
        pintadoMs: tLista ? +(tPintado - tLista).toFixed(1) : 0,
        saltoPiePx: pieAntes !== null && pieDespues !== null ? +Math.abs(pieDespues - pieAntes).toFixed(1) : null,
        estadoInicial,
        dims: imgs.slice(0, 3).map((im) => ({ w: im.naturalWidth, h: im.naturalHeight, srcKB: Math.round((im.getAttribute("src")?.length ?? 0) / 1024) })),
      };
    },
    chat.nombre,
    chat.marca,
    esperadoImgs,
  );
  // Dar un respiro breve para que se registre cualquier revalidación en segundo plano.
  await dormir(60);
  const trazaHost = await diagJson("/traza?reset=1");
  const imgHost = trazaHost.filter((x) => x.canal === "imagen:leer");
  return {
    ...r,
    red: proxy.stats(),
    hostImgs: imgHost.length,
    hostMaxMs: imgHost.length ? +Math.max(...imgHost.map((x) => x.ms)).toFixed(1) : 0,
    hostBytes: imgHost.reduce((a, b) => a + b.bytes, 0),
    hostCanales: trazaHost.map((x) => `${x.canal}(${x.ms}ms)`),
  };
}

await medirChat(win, CHATS.otro, 0);

const resultados = {};
// 1. 3×300KB en zona — 1ra vez
async function conFotos(tarea) {
  if (!CAPTURAS) return tarea();
  mkdirSync(CAPTURAS, { recursive: true });
  const foto = async (nombre) => {
    const r = await win.cdp("Page.captureScreenshot", { format: "png" });
    writeFileSync(path.join(CAPTURAS, `${nombre}.png`), Buffer.from(r.result.data, "base64"));
  };
  let termino = false;
  const p = tarea().finally(() => (termino = true));
  while (!termino) {
    const esperando = await win.en(() => [...document.querySelectorAll('.img-local:is([data-estado="cargando"], [data-estado="hueco"])')].some((x) => x.offsetWidth > 0));
    if (esperando) {
      await foto("cargando");
      break;
    }
    await dormir(10);
  }
  const r = await p;
  // El recorrido de novedades aparece solo en una casa nueva y taparía la foto.
  await dormir(600);
  await win.en(() => [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Salir")?.click());
  await dormir(600);
  await foto("cargado");
  return r;
}
resultados["3x300KB_zona_1ra"] = await conFotos(() => medirChat(win, CHATS.zona300, 3));
// Volver enseguida
await medirChat(win, CHATS.otro, 0);
resultados["3x300KB_zona_volver"] = await medirChat(win, CHATS.zona300, 3);

// 2. Desbordar LEIDAS_MAX=12 (abrir chat con 14 imágenes) y volver a zona300
await medirChat(win, CHATS.desborde, 14);
resultados["3x300KB_zona_volver_tras_14"] = await medirChat(win, CHATS.zona300, 3);

// 3. 3×300KB fuera de zona (chat grande ~12 MB) — 1ra vez y volver
resultados["3x300KB_fuera_1ra"] = await medirChat(win, CHATS.fuera300, 3);
await medirChat(win, CHATS.otro, 0);
resultados["3x300KB_fuera_volver"] = await medirChat(win, CHATS.fuera300, 3);

// 4. 3×3MB en zona — 1ra vez y volver
resultados["3x3MB_zona_1ra"] = await medirChat(win, CHATS.zona3m, 3);
await medirChat(win, CHATS.otro, 0);
resultados["3x3MB_zona_volver"] = await medirChat(win, CHATS.zona3m, 3);

// 5. Recargar ventana (limpia RAM del renderer; motor cliente sigue vivo) y abrir 3×300KB en zona
await win.cdp("Page.reload");
await esperarChats(win);
await medirChat(win, CHATS.otro, 0);
resultados["3x300KB_zona_recarga"] = await medirChat(win, CHATS.zona300, 3);

// 6. Reiniciar motor cliente + ventana (simula reabrir Trama: prueba caché en disco en la máquina que mira)
await win.cerrar();
await cerrarElectron(motorLap);
motorLap = await lanzarMotorLap();
win = await abrirVentana();
await esperarChats(win);
await medirChat(win, CHATS.otro, 0);
resultados["3x300KB_zona_reinicio"] = await medirChat(win, CHATS.zona300, 3);

// --- Salida ---
console.log(`\n=== Tramos puros en el host (RTT proxy = ${RTT_MS} ms) ===`);
console.table(tramosHost);

console.log(`\n=== Medición de punta a punta en ventana remota (RTT = ${RTT_MS} ms, subida ${SUBIDA_MBIT ? `${SUBIDA_MBIT} Mbit/s` : "libre"}) ===`);
const tabla = Object.entries(resultados).map(([caso, r]) => ({
  caso,
  "texto→imgs (ms)": r.textoAImgsMs,
  "clic→imgs (ms)": r.clickAImgsMs,
  "espera (ms)": r.esperaPedirMs,
  "IPC+red+host (ms)": r.ipcRedHostMs,
  "host max (ms)": r.hostMaxMs,
  "pintado (ms)": r.pintadoMs,
  "red KB": Math.round(r.red.bytesVuelta / 1024),
  "TCP": r.red.conexiones,
  "salto (px)": r.saltoPiePx,
}));
console.table(tabla);
if (VERBOSO) console.log(JSON.stringify({ tramosHost, resultados }, null, 2));
if (JSON_OUT) writeFileSync(JSON_OUT, JSON.stringify({ rttMs: RTT_MS, tramosHost, resultados }, null, 2));

await limpiar();
