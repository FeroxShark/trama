// electron/maquinas-escribir.ts: escribir `maquinas.json` desde Ajustes y el primer arranque. Lo que se escribe tiene que leerse de
// vuelta igual con el parser (maquinas-config.ts), lo que no valida no toca el archivo, y un archivo roto se guarda como copia.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { leerMaquinas } from "../electron/maquinas-config.ts";
import { escribirMaquinas, validarMaquinas, vistaMaquinas } from "../electron/maquinas-escribir.ts";

const tmp = mkdtempSync(path.join(os.tmpdir(), "hilos-maquinas-escribir-"));
after(() => rmSync(tmp, { recursive: true, force: true }));

const dirDe = (nombre: string) => path.join(tmp, nombre);

test("ida y vuelta: lo escrito se lee igual con el parser", () => {
  const f = path.join(dirDe("ida"), "maquinas.json");
  const escrito = escribirMaquinas(f, {
    esta: "laptop",
    nombre: "Laptop",
    color: "#D9A441",
    maquinas: [
      { id: "pc", nombre: "PC", url: "http://100.64.0.10:8791/algo" },
      { id: "servidor", nombre: "Servidor", url: "http://100.64.0.11:8791", prender: true },
    ],
  });
  const leido = leerMaquinas(f);
  assert.deepEqual(leido, { ...escrito, malas: [] });
  assert.equal(escrito.color, "#d9a441");
  assert.deepEqual(escrito.maquinas[0], { id: "pc", nombre: "PC", url: "http://100.64.0.10:8791" });
  assert.equal(escrito.maquinas[1].prender, "~/.local/bin/prender-pc");
  const texto = JSON.parse(readFileSync(f, "utf8"));
  assert.equal(texto.version, 1);
  assert.equal(texto.esta, "laptop");
});

test("sin máquinas otras ni color: sólo esta, y el archivo queda con version 1", () => {
  const f = path.join(dirDe("sola"), "maquinas.json");
  escribirMaquinas(f, { esta: "pc", maquinas: [] });
  assert.deepEqual(leerMaquinas(f), { esta: "pc", maquinas: [], malas: [] });
  assert.deepEqual(JSON.parse(readFileSync(f, "utf8")), { version: 1, esta: "pc", maquinas: [] });
});

test("escritura atómica: no queda ningún temporal al lado", () => {
  const d = dirDe("atomico");
  escribirMaquinas(path.join(d, "maquinas.json"), { esta: "pc", maquinas: [{ id: "dell", url: "http://192.0.2.2:8791" }] });
  escribirMaquinas(path.join(d, "maquinas.json"), { esta: "pc", maquinas: [] });
  assert.deepEqual(readdirSync(d), ["maquinas.json"]);
});

test("lo que no valida no toca el archivo que había", () => {
  const f = path.join(dirDe("no-toca"), "maquinas.json");
  escribirMaquinas(f, { esta: "pc", maquinas: [{ id: "dell", url: "http://192.0.2.2:8791" }] });
  const antes = readFileSync(f, "utf8");
  const malos: unknown[] = [
    null,
    [],
    {},
    { esta: "Mi PC", maquinas: [] },
    { esta: "pc", maquinas: [{ id: "dell", url: "http://192.0.2.2:8791" }, { id: "dell", url: "http://192.0.2.3:8791" }] },
    { esta: "pc", maquinas: [{ id: "pc", url: "http://192.0.2.2:8791" }] },
    { esta: "pc", maquinas: [{ id: "otra", url: "ftp://192.0.2.2" }] },
    { esta: "pc", maquinas: [{ id: "otra", url: "http://user:clave@192.0.2.2:8791" }] },
    { esta: "pc", maquinas: [{ id: "otra", url: "http://192.0.2.2:8791", prender: "rm -rf /" }] },
    { esta: "pc", color: "rojo", maquinas: [] },
    { esta: "pc", maquinas: [{ id: "Otra", url: "http://192.0.2.2:8791" }] },
  ];
  for (const m of malos) {
    assert.ok("error" in validarMaquinas(m), JSON.stringify(m));
    assert.throws(() => escribirMaquinas(f, m), /maquinas\.json/, JSON.stringify(m));
  }
  assert.equal(readFileSync(f, "utf8"), antes);
});

test("falta `esta`: no se adivina un id", () => {
  assert.ok("error" in validarMaquinas({ maquinas: [] }));
});

test("archivo que no se entiende: se guarda una copia como .roto antes de reemplazarlo", () => {
  const d = dirDe("roto");
  mkdirSync(d, { recursive: true });
  const f = path.join(d, "maquinas.json");
  writeFileSync(f, "{");
  escribirMaquinas(f, { esta: "laptop", maquinas: [] });
  assert.equal(readFileSync(`${f}.roto`, "utf8"), "{");
  assert.deepEqual(leerMaquinas(f), { esta: "laptop", maquinas: [], malas: [] });
});

test("lo que muestra la pantalla: sin archivo sugiere el equipo; con archivo roto lo dice; con uno bueno lo trae", () => {
  const d = dirDe("vista");
  mkdirSync(d, { recursive: true });
  const f = path.join(d, "maquinas.json");
  assert.deepEqual(vistaMaquinas(f, "Laptop de Ferox"), { esta: "laptop-de-ferox", nombre: "Laptop de Ferox", maquinas: [], nueva: true });
  writeFileSync(f, "{");
  assert.equal(vistaMaquinas(f, "Laptop").roto, "maquinas.json: JSON roto");
  escribirMaquinas(f, { esta: "laptop", nombre: "Laptop", color: "#d9a441", maquinas: [{ id: "pc", nombre: "PC", url: "http://100.64.0.10:8791", prender: true }] });
  assert.deepEqual(vistaMaquinas(f, "Laptop"), {
    esta: "laptop",
    nombre: "Laptop",
    color: "#d9a441",
    maquinas: [{ id: "pc", nombre: "PC", url: "http://100.64.0.10:8791", prender: "~/.local/bin/prender-pc" }],
    nueva: false,
  });
});
