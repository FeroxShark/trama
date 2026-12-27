// Almacén del examen de obediencia (docs/diseno/examen-obediencia.md, pedazo 2): `<estado>/reparto/obediencia.json` (o REPARTO_OBEDIENCIA),
// lectura tolerante (ausente, roto, versión rara), guardado atómico, fusión incremental por caso y la fórmula de puntaje acotada a ±5.
// Sin ejecutores de modelos: sólo datos y disco temporal propio.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import {
  claveObediencia,
  fusionarObediencia,
  guardarObediencia,
  leerObediencia,
  PESO_OBEDIENCIA,
  puntosObediencia,
  rutaObediencia,
  vacioObediencia,
} from "../electron/cli/obediencia-estado.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const tmp = carpetaTemporal("obediencia-estado-");
after(() => rmSync(tmp, { recursive: true, force: true }));
let n = 0;
const carpeta = () => {
  const d = path.join(tmp, `c${n++}`);
  mkdirSync(d, { recursive: true });
  return d;
};

test("ruta: Linux bajo <PA_STATE o ~/.local/state/pa>/reparto, Windows bajo %LOCALAPPDATA%, REPARTO_OBEDIENCIA manda", () => {
  assert.equal(rutaObediencia({}, "/home/ana", "linux"), "/home/ana/.local/state/pa/reparto/obediencia.json");
  assert.equal(rutaObediencia({ PA_STATE: "/x/pa" }, "/home/ana", "linux"), "/x/pa/reparto/obediencia.json");
  assert.equal(
    rutaObediencia({ LOCALAPPDATA: "C:\\Users\\Ana\\AppData\\Local" }, "C:\\Users\\Ana", "win32"),
    "C:\\Users\\Ana\\AppData\\Local\\trama\\estado\\pa\\reparto\\obediencia.json",
  );
  assert.equal(rutaObediencia({ REPARTO_OBEDIENCIA: "/tmp/o.json", PA_STATE: "/x" }, "/home/ana", "linux"), "/tmp/o.json");
});

test("clave: canonico une alias y effort pegado al nombre (agy), y el effort sin anotar es vacío", () => {
  assert.equal(claveObediencia("sonnet", "high"), "claude-sonnet-5-6\thigh");
  assert.equal(claveObediencia("claude-sonnet-5-6", "high"), "claude-sonnet-5-6\thigh");
  assert.equal(claveObediencia("agy:claude-sonnet-5-5-high", ""), "agy:claude-sonnet-5-5\thigh");
  assert.equal(claveObediencia("haiku", "settings"), "claude-haiku-5-5\t");
});

test("ausente, roto o de otra versión: vacío, sin tirar", () => {
  const d = carpeta();
  assert.deepEqual(leerObediencia(path.join(d, "no-existe.json")), vacioObediencia());

  const roto = path.join(d, "roto.json");
  writeFileSync(roto, "{ esto no es json");
  assert.deepEqual(leerObediencia(roto), vacioObediencia());

  const otra = path.join(d, "v9.json");
  writeFileSync(otra, JSON.stringify({ version: 9, modelos: { x: { por_caso: { "ob-01": true } } } }));
  assert.deepEqual(leerObediencia(otra), vacioObediencia());
});

test("entradas malas se descartan y la nota se recalcula desde por_caso", () => {
  const d = carpeta();
  const f = path.join(d, "o.json");
  writeFileSync(
    f,
    JSON.stringify({
      version: 1,
      suite_hash: "abc",
      modelos: {
        "claude-sonnet-5-6\thigh": { modelo: "claude-sonnet-5-6", effort: "high", ok: 99, total: 99, nota: 100, por_caso: { "ob-01": true, "ob-02": false } },
        "mala\t": { modelo: "mala", effort: "", por_caso: "no es objeto" },
        "otra\t": { modelo: "otra", effort: "", por_caso: { "ob-01": "si" } },
      },
    }),
  );
  const o = leerObediencia(f);
  assert.equal(o.suite_hash, "abc");
  assert.deepEqual(Object.keys(o.modelos), ["claude-sonnet-5-6\thigh"]);
  const e = o.modelos["claude-sonnet-5-6\thigh"]!;
  assert.equal(e.ok, 1);
  assert.equal(e.total, 2);
  assert.equal(e.nota, 50);
});

test("guardar y leer de nuevo: ida y vuelta, sin .tmp sueltos", () => {
  const d = carpeta();
  const f = path.join(d, "sub", "obediencia.json");
  const o = fusionarObediencia(vacioObediencia(), {
    modelo: "sonnet",
    effort: "high",
    porCaso: { "ob-01": true, "ob-02": true, "ob-03": false, "ob-04": true },
    fecha: "2026-12-11T06:00:00Z",
    suite_hash: "a1b2c3d4e5f6",
  });
  guardarObediencia(o, f);
  assert.deepEqual(leerObediencia(f), o);
  assert.equal(JSON.parse(readFileSync(f, "utf8")).modelos["claude-sonnet-5-6\thigh"].nota, 75);
  assert.deepEqual(
    readFileSync(f, "utf8").endsWith("\n"),
    true,
  );
});

test("los casos sin dato no bajan la nota y hace falta un 80 % de cobertura para publicarla", () => {
  const f = path.join(carpeta(), "o.json");
  const datos = { modelo: "haiku", effort: "xhigh", fecha: "", porCaso: { a: true, b: false, c: true, d: true, e: null } };
  const primero = fusionarObediencia(vacioObediencia(), datos);
  guardarObediencia(primero, f);
  const clave = "claude-haiku-5-5\txhigh";
  assert.equal(leerObediencia(f).modelos[clave]!.nota, 75);
  const segundo = fusionarObediencia(primero, { ...datos, porCaso: { d: null } });
  guardarObediencia(segundo, f);
  const entrada = leerObediencia(f).modelos[clave]!;
  assert.equal(entrada.total, 3);
  assert.equal(entrada.nota, null);
  assert.equal(entrada.por_caso.d, null);
});

test("fusión incremental: agrega casos nuevos sin perder los previos y pisa un caso re-corrido", () => {
  const primero = fusionarObediencia(vacioObediencia(), {
    modelo: "claude-haiku-5-5",
    effort: "",
    porCaso: { "ob-01": true, "ob-02": false },
    fecha: "2026-12-11T06:00:00Z",
    suite_hash: "h1",
    tokens: { entrada: 10, cache: 0, salida: 5 },
    duracion_s: 40,
  });
  const segundo = fusionarObediencia(primero, {
    modelo: "claude-haiku-5-5",
    effort: "",
    porCaso: { "ob-03": true, "ob-02": true },
    fecha: "2026-12-12T06:00:00Z",
    suite_hash: "h2",
  });
  const e = segundo.modelos["claude-haiku-5-5\t"]!;
  assert.deepEqual(e.por_caso, { "ob-01": true, "ob-02": true, "ob-03": true });
  assert.equal(e.ok, 3);
  assert.equal(e.total, 3);
  assert.equal(e.nota, 100);
  assert.equal(e.fecha, "2026-12-12T06:00:00Z");
  assert.equal(segundo.suite_hash, "h2");
  // sin datos nuevos de tokens, se conservan los del último examen que los trajo
  assert.deepEqual(e.tokens, { entrada: 10, cache: 0, salida: 5 });
  assert.equal(e.duracion_s, 40);
  // la fusión no toca el original
  assert.deepEqual(primero.modelos["claude-haiku-5-5\t"]!.por_caso, { "ob-01": true, "ob-02": false });
});

test("puntaje: 100 % = +5, 75 % = 0, ≤50 % = -5 (tope), sin dato = 0, peso 0 lo apaga", () => {
  assert.equal(PESO_OBEDIENCIA, 5);
  assert.equal(puntosObediencia(100), 5);
  assert.equal(puntosObediencia(75), 0);
  assert.equal(puntosObediencia(50), -5);
  assert.equal(puntosObediencia(0), -5);
  assert.equal(puntosObediencia(87.5), 2.5);
  assert.equal(puntosObediencia(null), 0);
  assert.equal(puntosObediencia(undefined), 0);
  assert.equal(puntosObediencia(100, 0), 0);
  assert.equal(puntosObediencia(100, 2), 2);
});
