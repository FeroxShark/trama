// El tope por carga de `pa` (`cli/pa/carga.ts`): con la PC ahogada el worker hace cola, con histéresis, y sin ninguno corriendo entra siempre.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { cmdEstado } from "../electron/cli/pa/async.ts";
import { cargaAlcanza, medirCarga } from "../electron/cli/pa/carga.ts";
import { prologo, Salida, type Env } from "../electron/cli/pa/entorno.ts";
import { Admision } from "../electron/cli/pa/puestos.ts";
import { esperarHasta } from "./esperar.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const raices: string[] = [];
after(() => raices.forEach((r) => rmSync(r, { recursive: true, force: true })));
const NUCLEOS = os.availableParallelism();

function armar(extra: Env = {}) {
  const raiz = realpathSync(carpetaTemporal("pa-carga-"));
  raices.push(raiz);
  const proc = path.join(raiz, "proc");
  mkdirSync(path.join(proc, "pressure"), { recursive: true });
  const ruta = path.join(raiz, "demo");
  mkdirSync(ruta);
  const s = { out: "", err: "" };
  const env: Env = { HOME: raiz, USERPROFILE: raiz, PA_STATE: path.join(raiz, "estado"), PA_JEFE: "", PA_JEFE_ID: "", PA_MEMINFO: path.join(proc, "meminfo"), PATH: process.env.PATH, ...extra };
  const pa = prologo([], env, { out: (t) => (s.out += t), err: (t) => (s.err += t) });
  const proy = (slug: string, ts: string) => ({ pa, proyecto: slug, ruta, slug, dir: path.join(pa.state, slug), ts });
  const poner = (porNucleo: number, presion: number) => {
    writeFileSync(path.join(proc, "loadavg"), `${(porNucleo * NUCLEOS).toFixed(2)} 1.00 1.00 3/900 1234\n`);
    writeFileSync(path.join(proc, "pressure", "cpu"), `some avg10=1.00 avg60=${presion.toFixed(2)} avg300=2.00 total=1\nfull avg10=0.00 avg60=99.00 avg300=0.00 total=0\n`);
  };
  return { pa, proc, proy, poner, s };
}

test("mide la carga por núcleo y la presión; sin los archivos, o fuera de Linux, no hay dato y no frena", () => {
  const a = armar();
  assert.deepEqual(medirCarga(a.pa), { porNucleo: null, presion: null });
  assert.equal(cargaAlcanza(a.pa, 5).motivo, "");
  a.poner(3, 10);
  assert.deepEqual(medirCarga(a.pa), { porNucleo: 3, presion: 10 });
  for (const plat of ["win32", "darwin"] as const) assert.deepEqual(medirCarga({ env: {}, plat }), { porNucleo: null, presion: null });
});

test("frena por carga o por presión, y con ninguno corriendo entra siempre", () => {
  const a = armar();
  a.poner(2.5, 0);
  assert.match(cargaAlcanza(a.pa, 1).motivo, /^carga: la PC está muy ocupada \(carga 2,5 por núcleo, entra con 1,5 o menos\)/);
  assert.equal(cargaAlcanza(a.pa, 0).motivo, "");
  a.poner(0.5, 80);
  assert.match(cargaAlcanza(a.pa, 1).motivo, /programas esperando CPU el 80 % del último minuto, entra con 45 % o menos/);
  const b = armar({ PA_CARGA_MAX: "0", PA_PRESION_MAX: "0" });
  b.poner(9, 99);
  assert.equal(cargaAlcanza(b.pa, 3).motivo, "", "0 apaga el tope");
});

test("histéresis: entra con 1,8 si no estaba frenado; frenado, recién con 1,5 o menos; mirar no cambia nada", () => {
  const a = armar();
  a.poner(1.8, 0);
  assert.equal(cargaAlcanza(a.pa, 1).motivo, "");
  a.poner(2.1, 0);
  assert.notEqual(cargaAlcanza(a.pa, 1, { mirar: true }).motivo, "");
  assert.equal(existsSync(path.join(a.pa.lockdir, "@carga")), false);
  assert.notEqual(cargaAlcanza(a.pa, 1).motivo, "");
  a.poner(1.8, 0);
  assert.notEqual(cargaAlcanza(a.pa, 1).motivo, "", "sigue frenado en el borde");
  a.poner(1.4, 0);
  assert.equal(cargaAlcanza(a.pa, 1).motivo, "");
  a.poner(1.8, 0);
  assert.equal(cargaAlcanza(a.pa, 1).motivo, "", "la marca se fue");
});

test("admisión: con uno corriendo y la PC ahogada sale 75 en primer plano; con --async espera, --estado dice por qué, y entra al aflojar", async () => {
  const a = armar();
  a.poner(3, 70);
  const uno = new Admision(a.proy("uno", "20261221-100000-1"));
  await uno.tomarPuesto();
  assert.equal(uno.puesto, "1", "el primero entra igual");
  await assert.rejects(() => new Admision(a.proy("dos", "20261221-100000-2")).tomarPuesto(), (e: unknown) => e instanceof Salida && e.codigo === 75);
  assert.match(a.s.err, /pa: la PC está muy ocupada .*1 vivos/);

  const id = "20261221-100000-3";
  const x = a.proy("dos", id);
  const tres = new Admision(x, { async: true });
  const cola = path.join(x.dir, `${id}.cola`);
  mkdirSync(x.dir, { recursive: true });
  const espera = tres.tomarPuesto();
  await esperarHasta(() => existsSync(cola));
  writeFileSync(path.join(x.dir, `${id}.pid`), String(process.pid));
  assert.match(readFileSync(cola, "utf8"), /^carga: la PC está muy ocupada/);
  await cmdEstado(a.pa);
  assert.match(a.s.out, new RegExp(`EN COLA +dos +\\(id: ${id}, carga: la PC está muy ocupada \\(carga 3 por núcleo`));
  assert.match(a.s.out, /un worker nuevo haría cola: la PC está muy ocupada/);
  a.poner(1, 10);
  await espera;
  assert.equal(tres.puesto, "1");
  await tres.soltarTodo();
  await uno.soltarTodo();
});
