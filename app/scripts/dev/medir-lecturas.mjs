#!/usr/bin/env node
// Cuánto disco (y caché) lee cada lector de transcripts y de `memoria.sqlite` del motor mientras los transcripts crecen un renglón
// por segundo. Todo aislado: HOME, PA_STATE, HILOS_STATE y CLAUDE_CONFIG_DIR en un tmp, con datos inventados. Cada lector corre en
// su propio proceso y cuenta lo suyo con /proc/self/io (rchar) y `process.cpuUsage`. Sólo Linux.
//   node scripts/dev/medir-lecturas.mjs [--segundos 60] [--grande 300] [--db 200] [--solo panel,memoria] [--dejar]
import { fork } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const APP = path.resolve(import.meta.dirname, "..", "..");
const arg = (n, d) => (process.argv.includes(n) ? process.argv[process.argv.indexOf(n) + 1] : d);
const SEG = Number(arg("--segundos", 60));
const GRANDE = Number(arg("--grande", 300));
const DB = Number(arg("--db", 200));

const SIDS = ["0000000a-0000-4000-8000-000000000001", "0000000b-0000-4000-8000-000000000002", "0000000c-0000-4000-8000-000000000003"];
const WORKERS = ["20261223-100000-1001", "20261223-100000-1002"];

// Los módulos del motor se importan como .ts; en su código los imports dicen .js (como en dist-electron).
registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith(".") && spec.endsWith(".js") && ctx.parentURL?.includes("/electron/")) {
      const ts = path.join(path.dirname(fileURLToPath(ctx.parentURL)), spec.slice(0, -3) + ".ts");
      if (existsSync(ts)) return next(spec.slice(0, -3) + ".ts", ctx);
    }
    return next(spec, ctx);
  },
});

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
const rutas = (tmp) => {
  const home = path.join(tmp, "home");
  const claude = path.join(home, ".claude");
  const proyectos = path.join(claude, "projects", "proyecto-inventado");
  const pa = path.join(tmp, "pa");
  const t = (sid) => path.join(proyectos, `${sid}.jsonl`);
  return { home, claude, projects: path.join(claude, "projects"), proyectos, pa, estado: path.join(tmp, "estado"), db: path.join(tmp, "estado", "memoria.sqlite"), t };
};

// ------------------------------------------------------------------------------------------------ datos inventados
const texto = (bytes) => "el motor lee el transcript por partes y guarda lo que hace falta ".repeat(Math.ceil(bytes / 64)).slice(0, bytes);
let n = 0;
function vuelta(sid) {
  const id = `m${++n}`;
  const base = { sessionId: sid, cwd: "/tmp/inventado", isSidechain: false, timestamp: new Date().toISOString() };
  const usage = { input_tokens: 4, cache_creation_input_tokens: 900, cache_read_input_tokens: 80_000, output_tokens: 700 };
  return [
    { ...base, type: "assistant", uuid: `${id}-a`, message: { id, model: "claude-sonnet-5-6", role: "assistant", content: [{ type: "tool_use", id: `toolu_${id}`, name: "Bash", input: { command: texto(300) } }], usage } },
    { ...base, type: "user", uuid: `${id}-r`, message: { role: "user", content: [{ type: "tool_result", tool_use_id: `toolu_${id}`, content: texto(6000) }] } },
  ];
}
function escribir(archivo, sid, mb) {
  let trozo = "";
  let total = 0;
  while (total < mb * 1e6) {
    const v = vuelta(sid).map((l) => JSON.stringify(l) + "\n").join("");
    trozo += v;
    total += v.length;
    if (trozo.length > 4e6) (appendFileSync(archivo, trozo), (trozo = ""));
  }
  appendFileSync(archivo, trozo);
}

async function preparar(tmp) {
  const r = rutas(tmp);
  for (const d of [r.proyectos, r.pa, r.estado, path.join(r.home, ".config"), path.join(r.pa, "hilos"), path.join(r.pa, "proyecto"), path.join(r.home, "tablero", "hecho"), path.join(r.claude, "projects", "-nada", "memory")]) mkdirSync(d, { recursive: true });
  const tam = [GRANDE, 50, 5];
  SIDS.forEach((sid, i) => escribir(r.t(sid), sid, tam[i]));
  WORKERS.forEach((id, i) => writeFileSync(path.join(r.pa, "proyecto", `${id}.sid`), SIDS[i + 1]));
  // La memoria buscable: `DB` MB de documentos ya indexados, repartidos en las cuatro fuentes.
  const { AlmacenMemoria } = await import(path.join(APP, "electron", "memoria-almacen.ts"));
  const a = AlmacenMemoria.abrir(r.db, { modeloId: "inventado", dims: 512 });
  const vector = Float32Array.from({ length: 512 }, (_, i) => Math.sin(i + 1));
  const docs = Math.round((DB * 1e6) / (20 * 3200));
  for (let d = 0; d < docs; d++) {
    const fuente = d % 40 === 0 ? "hilo" : d % 40 === 1 ? "tablero" : "doc";
    const ruta = fuente === "hilo" ? path.join(r.pa, "hilos", `h${d}.hilo`) : path.join(r.home, "Proyectos", "p", `n${d}.md`);
    // Los `.hilo` y el tablero existen en el disco; los `.md` indexados también (vacíos de cambios: mismo tamaño y fecha).
    mkdirSync(path.dirname(ruta), { recursive: true });
    const cuerpo = `## nota ${d}\n${texto(200)}`;
    if (fuente !== "tablero") writeFileSync(ruta, cuerpo);
    const s = fuente === "tablero" ? { mtimeMs: 0, size: 0 } : statSync(ruta);
    a.guardarDocumento({
      clave: fuente === "tablero" ? `tablero:${d}` : `${fuente}:${ruta}`, fuente, ruta, proyecto: "p", titulo: `nota ${d}`, mtime_ms: Math.floor(s.mtimeMs), tamano: s.size, sha256: "x",
      fragmentos: Array.from({ length: 20 }, (_, i) => ({ encabezado: `parte ${i}`, linea_inicio: i, linea_fin: i + 1, texto: texto(1600), frag_sha256: `${d}-${i}`, vector })),
    });
  }
  a.cerrar();
}

// ------------------------------------------------------------------------------------------------ los lectores
/** Cada lector: `armar(r)` devuelve `{ cada (ms), tic, cerrar? }`. El primer `tic` (la carga inicial) no se cuenta. */
const LECTORES = {
  // El panel de contexto a la vista: el líder grande y dos workers, cada 3 s (useDesgloses).
  async panel(r) {
    const { desgloseContexto } = await import(path.join(APP, "electron", "contexto-panel.ts"));
    const pedir = () => Promise.all([{ lider: SIDS[0] }, ...WORKERS.map((worker) => ({ worker }))].map((q) => desgloseContexto(q)));
    return { cada: 3000, tic: pedir };
  },
  // El panel mirando sólo al líder grande.
  async "panel-solo"(r) {
    const { desgloseContexto } = await import(path.join(APP, "electron", "contexto-panel.ts"));
    return { cada: 3000, tic: () => desgloseContexto({ lider: SIDS[0] }) };
  },
  // La memoria buscable: un aviso de cambio en los `.hilo` cada 10 s (una pasada de esa fuente por aviso).
  async memoria(r) {
    const { crearServicioMemoria } = await import(path.join(APP, "electron", "memoria-servicio.ts"));
    const { leerConfigMemoria } = await import(path.join(APP, "electron", "memoria-config.ts"));
    const cfg = { ...leerConfigMemoria({ env: {}, home: r.home, leer: () => null }), activada: true, hilosDir: path.join(r.pa, "hilos") };
    const s = crearServicioMemoria({
      cfg, rutaDb: r.db, modeloId: "inventado", dims: 512,
      deps: {
        embeber: async (t) => ({ ok: false, motivo: "sin-servidor" }),
        juego: async () => "no",
        gpu: async () => ({ ok: true }),
        vigilar: () => null,
        reloj: { poner: (ms, fn) => { const t = setTimeout(fn, ms); t.unref(); return () => clearTimeout(t); }, ahora: () => Date.now() },
      },
    });
    return { cada: 10_000, tic: async () => { s.encolar("hilo"); await s.reposo(); }, cerrar: () => s.detener() };
  },
  // El panel de consumo a la vista: un repaso por cada lista de hilos (una por segundo).
  async consumo(r) {
    const { crearConsumo } = await import(path.join(APP, "electron", "consumo.ts"));
    const c = crearConsumo({ proyectos: r.projects, paState: r.pa, alCambiar: () => {} });
    const pedido = { lideres: [SIDS[0]], workers: WORKERS };
    return { cada: 1000, tic: () => c.mirar(pedido), cerrar: () => c.soltar() };
  },
  // La vista de un worker (sus pasos): se entera por inotify.
  async pasos(r) {
    const { crearPasos } = await import(path.join(APP, "electron", "pasos-worker.ts"));
    const p = crearPasos({ proyectos: r.projects, paState: r.pa, alCambiar: () => {} });
    return { cada: 60_000, tic: () => p.mirar("v", WORKERS[0]), cerrar: () => p.soltar("v") };
  },
  // El título del líder (tema.ts), pedido con cada lista.
  async tema(r) {
    const { temaDe } = await import(path.join(APP, "electron", "tema.ts"));
    return { cada: 1000, tic: () => temaDe(SIDS[0], r.t(SIDS[0])) };
  },
  // La conversación abierta (conv-cache.ts): el líder grande, releído con cada aviso de su transcript.
  async conversacion(r) {
    const { convDe } = await import(path.join(APP, "electron", "conv-cache.ts"));
    return { cada: 1000, tic: () => convDe(SIDS[0], r.t(SIDS[0])) };
  },
  // El historial de gasto (historial.ts): en la app, una pasada por hora; acá, una cada 30 s.
  async historial(r) {
    const { crearHistorial } = await import(path.join(APP, "electron", "historial.ts"));
    const h = crearHistorial({ proyectos: r.projects, paState: r.pa, carpeta: path.join(r.estado, "historial"), claude: r.claude });
    return { cada: 30_000, tic: () => h.alDia() };
  },
};

const rchar = () => Number(/rchar: (\d+)/.exec(readFileSync("/proc/self/io", "utf8"))[1]);

async function hijo(nombre, tmp) {
  const l = await LECTORES[nombre](rutas(tmp));
  await l.tic();
  process.send("listo");
  await new Promise((ok) => process.once("message", ok));
  const [antes, cpu, t0] = [rchar(), process.cpuUsage(), Date.now()];
  let tics = 0;
  while (Date.now() - t0 < SEG * 1000) {
    const inicio = Date.now();
    await dormir(Math.min(l.cada, t0 + SEG * 1000 - inicio));
    if (Date.now() - t0 >= SEG * 1000) break;
    await l.tic();
    tics++;
  }
  const s = (Date.now() - t0) / 1000;
  const c = process.cpuUsage(cpu);
  const bytes = rchar() - antes;
  await l.cerrar?.();
  process.send({ lector: nombre, tics, "MB/min": +((bytes / 1e6) * (60 / s)).toFixed(1), "núcleo %": +(((c.user + c.system) / 1e4) / s).toFixed(1) });
  process.exit(0);
}

async function principal() {
  const tmp = mkdtempSync("/tmp/ml-");
  const r = rutas(tmp);
  const env = { PATH: process.env.PATH, HOME: r.home, XDG_CONFIG_HOME: path.join(r.home, ".config"), XDG_RUNTIME_DIR: path.join(tmp, "run"), CLAUDE_CONFIG_DIR: r.claude, PA_STATE: r.pa, HILOS_STATE: r.estado, TABLERO_DIR: path.join(r.home, "tablero") };
  mkdirSync(env.XDG_RUNTIME_DIR, { mode: 0o700 });
  try {
    console.log("armando datos inventados…");
    await preparar(tmp);
    console.log(`transcripts: ${GRANDE}, 50 y 5 MB; memoria.sqlite: ${Math.round(statSync(r.db).size / 1e6)} MB; ${SEG} s por lector`);
    const filas = [];
    const solo = arg("--solo", Object.keys(LECTORES).join(",")).split(",");
    // De a uno: así el núcleo de cada uno no compite con los demás.
    for (const nombre of solo) {
      const h = fork(import.meta.filename, ["--hijo", nombre, tmp, "--segundos", String(SEG)], { env, stdio: ["ignore", "inherit", "inherit", "ipc"] });
      const mensaje = () => new Promise((ok, mal) => { h.once("message", ok); h.once("exit", (c) => mal(new Error(`${nombre} salió con ${c}`))); });
      try {
        await mensaje();
        // Recién ahora crecen los transcripts: un renglón por segundo cada uno.
        const escritor = setInterval(() => SIDS.forEach((sid) => appendFileSync(r.t(sid), JSON.stringify(vuelta(sid)[0]) + "\n")), 1000);
        h.send("ya");
        filas.push(await mensaje());
        clearInterval(escritor);
        console.log(JSON.stringify(filas.at(-1)));
      } catch (e) {
        console.error(e.message);
      }
    }
    console.table(filas);
  } finally {
    if (process.argv.includes("--dejar")) console.log(`datos en ${tmp}`);
    else rmSync(tmp, { recursive: true, force: true });
  }
}

if (process.argv[2] === "--hijo") await hijo(process.argv[3], process.argv[4]);
else await principal();
