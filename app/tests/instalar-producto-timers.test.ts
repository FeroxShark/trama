// instalar-producto.sh deja activos los timers de usuario (trama-tope-juego, trama-motores-sesion) también en la
// actualización. Se prueba con `--solo-timers` (el mismo paso que corre la instalación completa) y un `systemctl`
// falso en el PATH: nunca toca el systemd de la sesión, y HOME/XDG_CONFIG_HOME van a una carpeta temporal.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test, type TestContext } from "node:test";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const raizRepo = path.resolve(import.meta.dirname, "..", "..");
const INSTALADOR = path.join(raizRepo, "motor", "scripts", "instalar-producto.sh");
const UNIDADES = ["trama-tope-juego.service", "trama-tope-juego.timer", "trama-motores-sesion.service", "trama-motores-sesion.timer"];
const linux = { skip: process.platform !== "linux" ? "solo Linux (usa bash y systemd)" : false };

/** Un checkout falso (motor/bin/pa + app/systemd con las units reales), un HOME temporal y un PATH con systemctl falso. */
function entorno(t: TestContext, opciones: { sinSystemd?: boolean; uname?: string } = {}) {
  const dir = carpetaTemporal("instalar-timers-");
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const fuente = path.join(dir, "fuente");
  mkdirSync(path.join(fuente, "motor", "bin"), { recursive: true });
  writeFileSync(path.join(fuente, "motor", "bin", "pa"), "#!/bin/sh\n");
  chmodSync(path.join(fuente, "motor", "bin", "pa"), 0o755);
  cpSync(path.join(raizRepo, "app", "systemd"), path.join(fuente, "app", "systemd"), { recursive: true });
  const home = path.join(dir, "home");
  mkdirSync(home);
  const bin = path.join(dir, "bin");
  mkdirSync(bin);
  const llamadas = path.join(dir, "llamadas");
  writeFileSync(llamadas, "");
  writeFileSync(path.join(bin, "systemctl"), `#!/usr/bin/env bash
echo "$*" >>"${llamadas}"
${opciones.sinSystemd ? `[ "$*" = "--user show-environment" ] && exit 1` : ""}
exit 0
`);
  chmodSync(path.join(bin, "systemctl"), 0o755);
  if (opciones.uname) {
    writeFileSync(path.join(bin, "uname"), `#!/bin/sh\necho ${opciones.uname}\n`);
    chmodSync(path.join(bin, "uname"), 0o755);
  }
  const env = { ...process.env, HOME: home, XDG_CONFIG_HOME: path.join(home, ".config"), PATH: `${bin}:${process.env.PATH}` };
  const unidades = path.join(home, ".config", "systemd", "user");
  const correr = () => spawnSync("bash", [INSTALADOR, "--solo-timers", "--fuente", fuente], { env, encoding: "utf8" });
  return { fuente, unidades, correr, llamadas: () => readFileSync(llamadas, "utf8").split("\n").filter(Boolean) };
}

test("la actualización copia las 4 units y hace enable --now de los dos timers", linux, (t) => {
  const e = entorno(t);
  const r = e.correr();
  assert.equal(r.status, 0, r.stderr);
  for (const u of UNIDADES) {
    assert.equal(readFileSync(path.join(e.unidades, u), "utf8"), readFileSync(path.join(e.fuente, "app", "systemd", u), "utf8"), u);
  }
  assert.ok(e.llamadas().includes("--user daemon-reload"), e.llamadas().join("\n"));
  assert.ok(e.llamadas().includes("--user enable --now trama-tope-juego.timer trama-motores-sesion.timer"), e.llamadas().join("\n"));
  assert.match(r.stdout, /ok +timers: trama-tope-juego/);
});

test("correrlo dos veces es idempotente: mismas units y los timers otra vez sin error", linux, (t) => {
  const e = entorno(t);
  assert.equal(e.correr().status, 0);
  const r = e.correr();
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(readdirSync(e.unidades).sort(), [...UNIDADES].sort());
  assert.equal(e.llamadas().filter((l) => l.includes("enable --now")).length, 2);
});

test("una copia vieja que es symlink al checkout se reemplaza y el archivo de origen no se toca", linux, (t) => {
  const e = entorno(t);
  mkdirSync(e.unidades, { recursive: true });
  const viejo = path.join(e.fuente, "viejo.service");
  writeFileSync(viejo, "original\n");
  symlinkSync(viejo, path.join(e.unidades, "trama-tope-juego.service"));
  const r = e.correr();
  assert.equal(r.status, 0, r.stderr);
  assert.equal(lstatSync(path.join(e.unidades, "trama-tope-juego.service")).isSymbolicLink(), false);
  assert.equal(readFileSync(viejo, "utf8"), "original\n");
});

test("sin systemd de usuario avisa por stderr, sigue y sale 0", linux, (t) => {
  const e = entorno(t, { sinSystemd: true });
  const r = e.correr();
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /AVISO {2}timers: sin systemd de usuario/);
  assert.equal(e.llamadas().some((l) => l.includes("enable")), false);
  assert.equal(existsSync(path.join(e.unidades, "trama-tope-juego.timer")), false);
});

test("en una plataforma que no es Linux no hace nada", linux, (t) => {
  const e = entorno(t, { uname: "Darwin" });
  const r = e.correr();
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(e.llamadas(), []);
  assert.deepEqual(readdirSync(e.unidades), []);
});
