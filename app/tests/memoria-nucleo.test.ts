// Memoria buscable, pedazo 6: el cableado. Este proceso es la PC (el núcleo de verdad con un `maquinas.json`) y otro es el
// Dell (tests/fixtures/motor-otra.ts, en 127.0.0.2). El embebedor es un HTTP falso de acá y el estado del juego, un script:
// no se lanza ningún modelo ni se toca la GPU.
import { after } from "node:test";
import { testPosix as test } from "./plataforma.ts";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { registerHooks } from "node:module";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { borrarSinSeguir } from "../electron/cli/base/enlaces.ts";
import { esperarHasta } from "./esperar.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith(".") && spec.endsWith(".js") && ctx.parentURL?.includes("/electron/")) {
      const ts = path.join(path.dirname(fileURLToPath(ctx.parentURL)), spec.slice(0, -3) + ".ts");
      if (existsSync(ts)) return next(spec.slice(0, -3) + ".ts", ctx);
    }
    return next(spec, ctx);
  },
});

const raiz = path.join(import.meta.dirname, "..");
const tmp = carpetaTemporal("hilos-memoria-");
// Con reintentos: un programa que lanzó el Dell (agy) puede seguir escribiendo en su casa un momento después de que el Dell murió.
after(() => borrarSinSeguir(tmp, { maxMs: 15_000 }));

const tope = path.join(tmp, "tope-juego");
writeFileSync(tope, '#!/bin/sh\necho \'{"estado":"no"}\'\n');
chmodSync(tope, 0o755);

const entorno = (quien: string) => ({
  HOME: path.join(tmp, quien, "casa"),
  XDG_CONFIG_HOME: path.join(tmp, quien, "config"),
  TABLERO_DIR: path.join(tmp, quien, "tablero"),
  HILOS_STATE: path.join(tmp, quien, "estado"),
  HILOS_SESIONES: path.join(tmp, quien, "sesiones"),
  CLAUDE_CONFIG_DIR: path.join(tmp, quien, "claude"),
  PA_STATE: path.join(tmp, quien, "pa"),
  PA_FALSO_LOG: path.join(tmp, quien, "pa.log"),
  PA_FALSO_AHORA: "1790000000",
  HILOS_PA: path.join(raiz, "scripts", "pa-falso.sh"),
  HILOS_CLAUDE: path.join(raiz, "scripts", "claude-falso.mjs"),
  HILOS_HISTORIAL: "0",
  HILOS_CLAUDE_SETTINGS: path.join(tmp, quien, "claude-settings.json"),
  TRAMA_TOPE_JUEGO: tope,
});
const DELL = entorno("dell");
const PC = entorno("pc");
// Antes de cualquier import de electron/: las rutas del estado se fijan al importar.
Object.assign(process.env, PC);
for (const e of [DELL, PC]) for (const d of [e.HOME, e.HILOS_STATE, e.PA_STATE, e.TABLERO_DIR, path.join(e.XDG_CONFIG_HOME, "trama")]) mkdirSync(d, { recursive: true });
writeFileSync(path.join(DELL.HILOS_STATE, "preload.cjs"), "");

const escribir = (ruta: string, texto: string) => {
  mkdirSync(path.dirname(ruta), { recursive: true });
  writeFileSync(ruta, texto);
};
const configDe = (e: typeof PC) => path.join(e.XDG_CONFIG_HOME, "trama", "memoria.json");

/** El embebedor falso: todo texto da el mismo vector. */
let pedidosEmbed = 0;
const embebedor = createServer((req, res) => {
  pedidosEmbed++;
  let cuerpo = "";
  req.on("data", (b) => (cuerpo += b));
  req.on("end", () => {
    const json = (x: unknown) => res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(x));
    if (req.url === "/health") return json({ status: "ok" });
    if (req.url !== "/v1/embeddings") return res.writeHead(404).end();
    const { input } = JSON.parse(cuerpo) as { input: string[] };
    json({ data: input.map((_, index) => ({ index, embedding: Array.from({ length: 512 }, () => 1) })) });
  });
});
after(() => {
  embebedor.closeAllConnections();
  embebedor.close();
});

const NOTA = "# Compartida\n\nEl torniquete quedó en la repisa del taller.\n";
const SECRETO = "abcdefghijklmnop1234567890";

test("el motor: apagado no hace nada; prendido indexa, busca, federa y se las arregla con la otra máquina caída", async () => {
  await new Promise<void>((ok) => embebedor.listen(0, "127.0.0.1", ok));
  const url = `http://127.0.0.1:${(embebedor.address() as AddressInfo).port}`;

  // El Dell: memoria prendida, con un índice ya armado (una nota propia y la compartida).
  writeFileSync(configDe(DELL), JSON.stringify({ activada: true, url }));
  const { AlmacenMemoria } = await import("../electron/memoria-almacen.ts");
  const almacen = AlmacenMemoria.abrir(path.join(DELL.HILOS_STATE, "memoria.sqlite"), { modeloId: "embeddinggemma-300m" });
  const doc = (clave: string, titulo: string, texto: string) =>
    almacen.guardarDocumento({ clave, fuente: "memoria", ruta: `/dell/${clave}.md`, proyecto: "", titulo, mtime_ms: 1, tamano: texto.length, sha256: clave, fragmentos: [{ encabezado: "", linea_inicio: 1, linea_fin: 3, texto }] });
  doc("compartida", "Compartida", NOTA);
  doc("delldell", "Del Dell", "El torniquete de repuesto está en el Dell.");
  almacen.cerrar();

  const dell = spawn(process.execPath, [path.join(raiz, "tests", "fixtures", "motor-otra.ts")], { env: { ...process.env, ...DELL, PUERTO: "0" }, stdio: ["ignore", "pipe", "inherit"] });
  after(async () => {
    if (dell.exitCode !== null || dell.signalCode !== null) return;
    dell.kill("SIGKILL");
    await once(dell, "exit");
  });
  const puerto = await new Promise<number>((ok, mal) => {
    dell.stdout.once("data", (b) => ok(Number(String(b).trim())));
    dell.on("exit", (c) => mal(new Error(`el Dell salió con ${c}`)));
  });
  writeFileSync(path.join(PC.HILOS_STATE, "maquinas.json"), JSON.stringify({ version: 1, esta: "pc", maquinas: [{ id: "dell", nombre: "Dell", url: `http://127.0.0.2:${puerto}` }] }));

  // La PC arranca sin `activada`: ni base, ni pedidos al embebedor, ni consulta a la otra.
  writeFileSync(configDe(PC), JSON.stringify({ url }));
  const nucleo = await import("../electron/nucleo.ts");
  nucleo.armarNucleo();
  after(() => nucleo.correrSalida());
  const pedir = <T = any>(canal: string, ...args: unknown[]) => nucleo.llamarLocal(canal, args, "prueba", "ventana") as Promise<T>;
  const base = path.join(PC.HILOS_STATE, "memoria.sqlite");
  assert.deepEqual(await pedir("memoria:buscar", { consulta: "torniquete" }), { activa: false, modo: "palabras", resultados: [], sin_respuesta: [] });
  assert.deepEqual(await pedir("memoria:reindexar"), { ok: false, activa: false });
  assert.equal((await pedir("memoria:estado")).activa, false);
  assert.equal(existsSync(base), false);
  assert.equal(pedidosEmbed, 0);

  // Prenderla desde el canal conserva lo que la config ya tenía.
  const memoriaDir = path.join(PC.CLAUDE_CONFIG_DIR, "projects", PC.HOME.replace(/[^a-zA-Z0-9]/g, "-"), "memory");
  escribir(path.join(memoriaDir, "compartida.md"), NOTA);
  escribir(path.join(memoriaDir, "clave.md"), `# Acceso\n\ntoken: ${SECRETO}\nEl torniquete no tiene clave.\n`);
  escribir(path.join(PC.TABLERO_DIR, "items.jsonl"), `${JSON.stringify({ id: 7, titulo: "Engrasar", detalle: `Visto en ${"0a1b2c3d".repeat(5)}\nEl cabrestante cruje.` })}\n`);
  assert.equal((await pedir("memoria:configGuardar", { activada: true })).activada, true);
  assert.equal(JSON.parse(readFileSync(configDe(PC), "utf8")).url, url);

  const quieto = async () => {
    let e: any;
    await esperarHasta(async () => {
      e = await pedir("memoria:estado");
      return !!e.servicio && !e.servicio.enCurso && !e.servicio.pendientes.length && e.ultima_barrida > 0;
    }, { tope: 15_000 });
    return e;
  };
  await pedir("memoria:reindexar");
  const estado = await quieto();
  assert.equal(estado.indice.sinVector, 0);
  const textos = () => {
    const db = new DatabaseSync(base, { readOnly: true });
    try {
      return (db.prepare("SELECT texto FROM fragmentos").all() as { texto: string }[]).map((f) => f.texto).join("\n");
    } finally {
      db.close();
    }
  };
  assert.doesNotMatch(textos(), new RegExp(`${SECRETO}|0a1b2c3d`), "los secretos no entran al índice");
  assert.match(textos(), /cabrestante/, "un hash en el detalle no se lleva el item entero");

  // Al cerrar un worker se pasan los .md de su proyecto, y sólo los suyos.
  escribir(path.join(PC.HOME, "Proyectos", "alfa", "notas.md"), "# Alfa\n\nzanahoria\n");
  escribir(path.join(PC.HOME, "Proyectos", "beta", "notas.md"), "# Beta\n\nremolacha\n");
  nucleo.memoriaAlCerrar([{ id: "w1", estado: "trabajando", proyecto: "alfa" }]);
  nucleo.memoriaAlCerrar([{ id: "w1", estado: "entregado", proyecto: "alfa" }]);
  await esperarHasta(() => textos().includes("zanahoria"), { tope: 15_000 });
  await quieto();
  assert.doesNotMatch(textos(), /remolacha/);
  assert.match(textos(), /cabrestante/, "la pasada de un proyecto no borra lo demás");

  type R = { modo: string; resultados: { maquina: string; titulo: string }[]; sin_respuesta: string[] };
  const buscar = (maquina?: string) => pedir<R>("memoria:buscar", { consulta: "torniquete", limite: 25, ...(maquina ? { maquina } : {}) });
  const local = await buscar("local");
  assert.equal(local.modo, "hibrido");
  assert.ok(local.resultados.length > 0 && local.resultados.every((h) => h.maquina === "pc"));

  let todas!: R;
  await esperarHasta(async () => (todas = await buscar()).resultados.some((h) => h.maquina === "dell"), { tope: 15_000 });
  assert.deepEqual(todas.sin_respuesta, []);
  assert.ok(todas.resultados.some((h) => h.titulo === "Del Dell" && h.maquina === "dell"));
  assert.equal(todas.resultados.filter((h) => h.titulo === "Compartida").length, 1, "el mismo contenido sale una vez");
  assert.ok((await buscar("dell")).resultados.every((h) => h.maquina === "dell"));
  await assert.rejects(buscar("fantasma"), /maquinaDesconocida/);

  // La otra se cae: contesta lo de acá y dice quién faltó.
  dell.kill("SIGKILL");
  const sola = await buscar();
  assert.deepEqual(sola.sin_respuesta, ["Dell"]);
  assert.ok(sola.resultados.length > 0 && sola.resultados.every((h) => h.maquina === "pc"));
});
