import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const GUION = fileURLToPath(new URL("../scripts/privado-fugas.mjs", import.meta.url));
const CANARIO = "canario-de-prueba-ñ-4837";
const DESDE = "2026-01-01T00:00:00Z";
const NUEVO = new Date("2026-01-02T00:00:00Z");
const SOLO_LINUX = { skip: process.platform !== "linux" };

function entorno(t: TestContext) {
  const casa = carpetaTemporal("trama-privado-fugas-");
  t.after(() => rmSync(casa, { recursive: true, force: true }));
  const raiz = path.join(casa, "raiz");
  const bin = path.join(casa, "bin");
  mkdirSync(raiz);
  mkdirSync(bin);

  function escribir(ruta: string, datos: string | Buffer = CANARIO, modificado = NUEVO) {
    mkdirSync(path.dirname(ruta), { recursive: true });
    writeFileSync(ruta, datos);
    utimesSync(ruta, modificado, modificado);
    return ruta;
  }

  function correr({ raices = [raiz], desde = DESDE, conCanario = true } = {}) {
    const env = { HOME: casa, PATH: bin, ...(conCanario ? { PRIVADO_CANARIO: CANARIO } : {}) };
    const args = ["--desde", desde, ...raices.flatMap((ruta) => ["--raiz", ruta]), "--sin-journal"];
    const r = spawnSync(process.execPath, [GUION, ...args], { env, encoding: "utf8", windowsHide: true });
    assert.ifError(r.error);
    assert.doesNotMatch(r.stdout + r.stderr, new RegExp(CANARIO));
    return r;
  }

  return { casa, raiz, bin, escribir, correr };
}

test("detecta el canario y muestra sólo la ubicación, con el canario del nombre oculto", SOLO_LINUX, (t) => {
  const { raiz, escribir, correr } = entorno(t);
  const ruta = escribir(path.join(raiz, "nuevo.txt"), `contenido privado: ${CANARIO}`);
  escribir(path.join(raiz, CANARIO + ".txt"));
  const r = correr();
  assert.equal(r.status, 1, r.stderr);
  assert.ok(r.stdout.includes(ruta));
  assert.ok(r.stdout.includes(path.join(raiz, "[oculto].txt")));
  assert.match(r.stdout, /FUGA 2/);
  assert.doesNotMatch(r.stdout, /contenido privado/);
});

test("detecta UTF-16LE y base64, también en las bases SQLite", SOLO_LINUX, (t) => {
  const { casa, raiz, escribir, correr } = entorno(t);
  const memoria = escribir(path.join(casa, ".local/state/hilos/memoria.sqlite"), Buffer.from(CANARIO, "utf16le"));
  const otra = escribir(path.join(raiz, "otra.sqlite"), Buffer.from(CANARIO).toString("base64"));
  const r = correr({ raices: [raiz, path.join(casa, ".local/state")] });
  assert.equal(r.status, 1, r.stderr);
  assert.ok(r.stdout.includes(`${memoria}: FUGA 1`));
  assert.ok(r.stdout.includes(`otras bases .sqlite: FUGA 1 — ${otra}`));
});

test("omite carpetas y archivos protegidos, incluso si se pide una raíz adentro", SOLO_LINUX, (t) => {
  const { casa, raiz, escribir, correr } = entorno(t);
  const config = path.join(casa, ".config/trama");
  const trama = path.join(casa, ".local/share/trama");
  const senuelos = path.join(raiz, "senuelos");
  const archivos = [
    path.join(senuelos, "sub/x"), path.join(raiz, ".secretos/y"),
    path.join(raiz, "a.secreto"), path.join(raiz, "claves.env"),
    path.join(config, "sub", "otras.env"), path.join(trama, "boveda/x"),
  ];
  for (const archivo of archivos) escribir(archivo);
  const r = correr({ raices: [raiz, config, trama, path.join(senuelos, "sub")] });
  assert.equal(r.status, 0, r.stderr);
  assert.doesNotMatch(r.stdout, /FUGA/);
});

test("omite archivos anteriores al corte y enlaces, incluso en la ruta inicial", SOLO_LINUX, (t) => {
  const { casa, raiz, escribir, correr } = entorno(t);
  escribir(path.join(raiz, "viejo.txt"), CANARIO, new Date("2025-12-31T00:00:00Z"));
  const destino = escribir(path.join(casa, "afuera/sub/nuevo.txt"));
  symlinkSync(destino, path.join(raiz, "enlace-archivo"));
  const enlace = path.join(raiz, "enlace-carpeta");
  symlinkSync(path.join(casa, "afuera"), enlace);
  const r = correr({ raices: [raiz, path.join(enlace, "sub")] });
  assert.equal(r.status, 0, r.stderr);
  assert.doesNotMatch(r.stdout, /FUGA/);
  assert.match(r.stdout, /no revisado: cliphist list/);
  assert.match(r.stdout, /no revisado: .*memoria\.sqlite/);
});

test("cuenta las líneas del portapapeles sin imprimirlas", SOLO_LINUX, (t) => {
  const { bin, escribir, correr } = entorno(t);
  const comando = escribir(path.join(bin, "cliphist"), `#!${process.execPath}
if (process.argv[2] !== "list" || process.env.PRIVADO_CANARIO) process.exit(1);
console.log(${JSON.stringify(`1\tprefijo privado ${CANARIO}\n2\t${CANARIO} ${CANARIO}\n3\totro`)});
`);
  // Un comando de prueba aislado por PATH evita consultar el portapapeles real.
  chmodSync(comando, 0o700);
  const r = correr({ desde: "-10min" });
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stdout, /cliphist list: FUGA 2/);
  assert.doesNotMatch(r.stdout, /prefijo privado/);
});

test("sin la variable del canario sale con error de uso", SOLO_LINUX, (t) => {
  const r = entorno(t).correr({ conCanario: false });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /Uso:/);
});

test("en Windows informa que no está disponible", { skip: process.platform !== "win32" }, () => {
  const r = spawnSync(process.execPath, [GUION], { encoding: "utf8", windowsHide: true });
  assert.ifError(r.error);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^no disponible\r?\n$/);
});
