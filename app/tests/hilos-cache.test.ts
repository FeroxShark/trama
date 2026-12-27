// La caché de `pa --hilos` (cli/pa/hilos-cache.ts): con 1200 corridas terminadas la segunda lista no relee transcripts, un archivo que
// cambia rehace sólo su corrida, una caché rota no cambia la salida y lo vivo no sale nunca de la caché. Mide aperturas y bytes, no segundos.
import assert from "node:assert/strict";
import fs, { mkdirSync, readFileSync, realpathSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import path from "node:path";
import { after, mock, test } from "node:test";
import { prologo, type Env } from "../electron/cli/pa/entorno.ts";
import { cmdHilos } from "../electron/cli/pa/hilos.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const raiz = realpathSync(carpetaTemporal("pa-hilos-cache-"));
const state = path.join(raiz, "estado");
const proyectos = path.join(raiz, "claude", "projects");
const archivoCache = path.join(state, "hilos-cache.json");
const env: Env = { HOME: path.join(raiz, "home"), USERPROFILE: path.join(raiz, "home"), PA_STATE: state, PA_PROJ: proyectos, PROYECTOS_REGISTRY: path.join(raiz, "no-hay.json") };

// ---------------------------------------------------------------- contador de lecturas de transcripts

const abiertos = new Map<number, string>();
let lecturas = { bytes: 0, archivos: new Set<string>() };
const esTranscript = (f: unknown): f is string => typeof f === "string" && f.startsWith(proyectos + path.sep);
const anotar = (f: string, n: number) => {
  lecturas.archivos.add(f);
  lecturas.bytes += n;
};
const { openSync, readSync, readFileSync: leerEntero } = fs;
fs.openSync = ((f: fs.PathLike, ...r: unknown[]) => {
  const fd = (openSync as (...a: unknown[]) => number)(f, ...r);
  if (esTranscript(f)) abiertos.set(fd, f);
  else abiertos.delete(fd);
  return fd;
}) as typeof fs.openSync;
fs.readSync = ((fd: number, ...r: unknown[]) => {
  const n = (readSync as (...a: unknown[]) => number)(fd, ...r);
  const f = abiertos.get(fd);
  if (f) anotar(f, n);
  return n;
}) as typeof fs.readSync;
fs.readFileSync = ((f: unknown, ...r: unknown[]) => {
  const x = (leerEntero as (...a: unknown[]) => string | Buffer)(f, ...r);
  if (esTranscript(f)) anotar(f, x.length);
  return x;
}) as typeof fs.readFileSync;
syncBuiltinESMExports();

// El reloj quieto: `duracion_s` de una viva y `cache_frio` dependen de la hora, y las listas se comparan byte a byte.
mock.timers.enable({ apis: ["Date"], now: Date.now() });

after(() => {
  Object.assign(fs, { openSync, readSync, readFileSync: leerEntero });
  syncBuiltinESMExports();
  rmSync(raiz, { recursive: true, force: true });
});

// ---------------------------------------------------------------- el estado de mentira

const TOTAL = 1200;
const GRANDES = [2, 3, 4, 5, 6, 8];
const PROYECTOS = ["alfa", "beta", "gamma"];
const dos = (n: number) => String(n).padStart(2, "0");
const hace = new Date(Date.now() - 3_600_000);
const SELLO = `${hace.getFullYear()}${dos(hace.getMonth() + 1)}${dos(hace.getDate())}-${dos(hace.getHours())}${dos(hace.getMinutes())}${dos(hace.getSeconds())}`;

const idDe = (i: number) => `${SELLO}-${1000 + i}`;
const sidDe = (i: number) => `sesion-${i}`;
const slugDe = (i: number) => PROYECTOS[i % PROYECTOS.length]!;
const transcriptDe = (i: number) => path.join(proyectos, `-wt-${i % 40}`, `${sidDe(i)}.jsonl`);
const enEstado = (i: number, ext: string) => path.join(state, slugDe(i), `${idDe(i)}${ext}`);

const usuario = (i: number) => JSON.stringify({ type: "user", cwd: "/wt", message: { content: `Tarea de la corrida ${i}: ñandú «comillas»` } });
const asistente = (modelo: string, k: number) =>
  JSON.stringify({
    type: "assistant",
    timestamp: `2026-01-02T03:04:${dos(k % 60)}Z`,
    cwd: "/otro",
    message: { model: modelo, usage: { input_tokens: 1, cache_creation_input_tokens: 5, cache_read_input_tokens: 7, cache_creation: { ephemeral_1h_input_tokens: 5 } }, content: [{ type: "text", text: "x".repeat(900) }] },
  });

function escribirTranscript(i: number, mb: number, modelo = "claude-x"): void {
  const lineas = [usuario(i)];
  if (!mb) lineas.push(asistente(modelo, 1), asistente(modelo, 2));
  else {
    const una = asistente(modelo, 3);
    for (let n = Math.ceil((mb * 1024 * 1024) / (una.length + 1)); n > 0; n--) lineas.push(una);
  }
  mkdirSync(path.dirname(transcriptDe(i)), { recursive: true });
  writeFileSync(transcriptDe(i), lineas.join("\n") + "\n");
}

for (const p of PROYECTOS) mkdirSync(path.join(state, p), { recursive: true });
for (let i = 0; i < TOTAL; i++) {
  writeFileSync(enEstado(i, ".hilo"), `inicio=${Math.floor(hace.getTime() / 1000)}\ntitulo=Corrida ${i}\n`);
  writeFileSync(enEstado(i, ".sid"), sidDe(i) + "\n");
  writeFileSync(enEstado(i, ".json"), JSON.stringify({ session_id: sidDe(i), result: `RESULTADO: hecho ${i}.\nDECISION: nada`, duration_ms: 1000 + i, modelUsage: { "claude-x": { outputTokens: 10 } } }) + "\n");
  escribirTranscript(i, GRANDES[i] ?? 0);
}
const PESO = Array.from({ length: TOTAL }, (_, i) => statSync(transcriptDe(i)).size).reduce((a, b) => a + b, 0);

// ---------------------------------------------------------------- las listas

async function listaCruda(): Promise<string> {
  let out = "";
  let err = "";
  const rc = await cmdHilos(prologo([], env, { out: (s) => (out += s), err: (s) => (err += s) }), ["--json"]);
  assert.equal(rc, 0, err);
  return out;
}
async function lista(): Promise<{ out: string; bytes: number; archivos: string[] }> {
  lecturas = { bytes: 0, archivos: new Set() };
  const out = await listaCruda();
  return { out, bytes: lecturas.bytes, archivos: [...lecturas.archivos].sort() };
}
/** La lista armada de cero: sin caché. No deja rastro en los contadores de la que sigue. */
async function sinCache(): Promise<string> {
  rmSync(archivoCache, { force: true });
  return (await lista()).out;
}
type Fila = Record<string, unknown>;
const filas = (out: string) => new Map((JSON.parse(out) as { hilos: Fila[] }).hilos.map((h) => [h.id as string, h]));
const guardadas = () => Object.keys((JSON.parse(readFileSync(archivoCache, "utf8")) as { corridas: object }).corridas).sort();

let base = "";

test("la primera lista lee la cola de cada transcript y la segunda ninguno", async () => {
  const a = await lista();
  base = a.out;
  assert.equal(filas(base).size, TOTAL);
  assert.equal(a.archivos.length, TOTAL);
  assert.ok(a.bytes < PESO / 3, `leyó ${a.bytes} de ${PESO} bytes`);
  const h = filas(base).get(idDe(0))!;
  assert.equal(h.tarea, "Tarea de la corrida 0: ñandú «comillas»");
  assert.equal(h.cache_modelo, "claude-x");
  assert.equal(h.cache_ttl_s, 3600);

  const b = await lista();
  assert.equal(b.out, base, "con caché sale igual byte a byte");
  assert.deepEqual(b.archivos, []);
  assert.equal(b.bytes, 0);
  assert.equal(guardadas().length, TOTAL);
  assert.ok(statSync(archivoCache).size < 1024 * 1024, `la caché pesa ${statSync(archivoCache).size}`);
});

test("sin cambios no se reescribe la caché", async () => {
  const antes = statSync(archivoCache);
  await lista();
  const despues = statSync(archivoCache);
  assert.deepEqual([despues.ino, despues.mtimeMs], [antes.ino, antes.mtimeMs]);
});

test("al cambiar un transcript se rehace sólo esa corrida", async () => {
  escribirTranscript(7, 0, "claude-nuevo");
  const a = await lista();
  assert.deepEqual(a.archivos, [transcriptDe(7)]);
  assert.equal(filas(a.out).get(idDe(7))!.cache_modelo, "claude-nuevo");
  assert.equal(await sinCache(), a.out);

  // mismo tamaño y otra fecha
  utimesSync(transcriptDe(8), new Date(1_700_000_000_000), new Date(1_700_000_000_000));
  assert.deepEqual((await lista()).archivos, [transcriptDe(8)]);
  base = a.out;
});

test("el resultado sale del .json de ahora, no de la caché", async () => {
  const antes = readFileSync(enEstado(9, ".json"));
  writeFileSync(enEstado(9, ".json"), JSON.stringify({ result: "RESULTADO: otra cosa.", is_error: true }));
  const a = await lista();
  assert.equal(filas(a.out).get(idDe(9))!.resultado, "otra cosa.");
  assert.equal(filas(a.out).get(idDe(9))!.fallo, true);
  assert.deepEqual(a.archivos, []);
  writeFileSync(enEstado(9, ".json"), antes);
});

test("una caché rota, vieja o con otra forma no cambia la salida", async () => {
  const buena = await sinCache();
  const entera = readFileSync(archivoCache, "utf8");
  const rotas = [
    "",
    "no es json",
    entera.slice(0, entera.length / 2),
    "null",
    "[]",
    JSON.stringify({ version: 999, corridas: JSON.parse(entera).corridas }),
    JSON.stringify({ version: 1, corridas: null }),
    JSON.stringify({ version: 1, corridas: { [`alfa/${idDe(0)}`]: null } }),
    entera.replace(/"d":\{[^{}]*(\{[^{}]*\})?[^{}]*\}/g, '"d":7'),
  ];
  for (const r of rotas) {
    writeFileSync(archivoCache, r);
    assert.equal((await lista()).out, buena, r.slice(0, 80));
    assert.equal(guardadas().length, TOTAL, "se rehace");
  }
  // una caché que no se puede escribir (hay una carpeta en su lugar) tampoco
  rmSync(archivoCache);
  mkdirSync(archivoCache);
  assert.equal((await lista()).out, buena);
  rmSync(archivoCache, { recursive: true });
  assert.deepEqual(fs.readdirSync(state).filter((n) => n.startsWith("hilos-cache")), [], "no deja temporales");
});

test("viva, en cola, esperando cupo o recién integrada: nunca de la caché", async () => {
  await lista();
  // viva: su `.running` con un pid de verdad (el de esta prueba)
  writeFileSync(path.join(state, `${slugDe(10)}.running`), `id=${idDe(10)}\npid=${process.pid}\n`);
  // en cola: sin `.json`, con su `.pid`
  rmSync(enEstado(11, ".json"));
  writeFileSync(enEstado(11, ".pid"), `${process.pid}\n`);
  writeFileSync(enEstado(12, ".cupo"), JSON.stringify({ version: 1, esperando: true, vuelve: Math.floor(Date.now() / 1000) + 3600, retomas: 1, modelo: "m", effort: "low" }));
  const fila = (i: number, hace_s: number) => [new Date(Date.now() - hace_s * 1000).toISOString(), idDe(i), slugDe(i), "r", "main", "a", "b", "1", "0", "integrada"].join("\t");
  writeFileSync(path.join(state, "integradas.tsv"), ["fecha\tid", fila(13, 5), fila(14, 86_400)].join("\n") + "\n");

  const esperadas = [10, 11, 12, 13].map(transcriptDe).sort();
  // la 14 (integrada hace un día) sigue saliendo de la caché
  assert.deepEqual((await lista()).archivos, esperadas, "lo guardado de antes no se usa");
  const b = await lista();
  assert.deepEqual(b.archivos, esperadas, "las cuatro se releen en cada lista y ninguna más");
  assert.equal(filas(b.out).get(idDe(10))!.estado, "trabajando");
  assert.equal(filas(b.out).get(idDe(11))!.en_cola, true);
  assert.equal(filas(b.out).get(idDe(13))!.estado, "integrado");
  const fuera = [10, 11, 12, 13].map((i) => `${slugDe(i)}/${idDe(i)}`);
  assert.deepEqual(guardadas().filter((k) => fuera.includes(k)), []);
  assert.equal(await sinCache(), b.out);
});

test("se poda sola: guarda lo que la lista muestra", async () => {
  await lista();
  const antes = guardadas().length;
  for (const ext of [".hilo", ".sid", ".json"]) rmSync(enEstado(20, ext), { force: true });
  await lista();
  assert.equal(guardadas().length, antes - 1);
  assert.ok(!guardadas().includes(`${slugDe(20)}/${idDe(20)}`));
});

test("dos listas a la vez no rompen la caché", async () => {
  const bien = await sinCache();
  rmSync(archivoCache);
  const [a, b] = await Promise.all([listaCruda(), listaCruda()]);
  assert.equal(a, bien);
  assert.equal(b, bien);
  assert.ok(guardadas().length > TOTAL - 10);
  assert.equal((await lista()).out, bien);
});
