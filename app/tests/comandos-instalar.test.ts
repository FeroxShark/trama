// La instalación de `pa`/`tablero`/`trama-estado` al primer arranque de la AppImage (electron/comandos-instalar.ts), con un HOME y
// unos recursos de mentira en tmp.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { faltaEnPath, instalarComandos, leerAvisoPath, prepararComandos, recursosDe } from "../electron/comandos-instalar.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const soloLinux = { skip: process.platform === "win32" };
const raiz = () => carpetaTemporal("trama-comandos-");

/** Unos `resources/comandos` de juguete; el «node» es un sh que imprime qué le pidieron. */
function recursos(dir: string, version: string) {
  const r = path.join(dir, `res-${version}`, "comandos");
  const escribir = (f: string, t: string) => {
    mkdirSync(path.dirname(path.join(r, f)), { recursive: true });
    writeFileSync(path.join(r, f), t, { mode: 0o755 });
  };
  escribir("app/package.json", JSON.stringify({ version, type: "module" }));
  for (const c of ["pa", "tablero", "trama-estado"]) escribir(`app/dist-electron/cli/${c}.js`, "");
  escribir("motor/bin/reparto", "");
  escribir("node/VERSION", "v1.0.0\n");
  escribir("node/node", '#!/bin/sh\necho "$@"\n');
  return r;
}

test("instala, el lanzador anda, es idempotente y se actualiza con la versión", soloLinux, () => {
  const d = raiz();
  const home = path.join(d, "ho me's");
  const env = { PATH: "/usr/bin:/bin" };
  const uno = instalarComandos({ recursos: recursos(d, "1.0.0"), home, env });
  assert.deepEqual(uno.escritos.map((f) => path.basename(f)).sort(), ["pa", "tablero", "trama-estado"]);
  assert.deepEqual(uno.ajenos, []);
  assert.equal(readFileSync(path.join(home, ".config", "proyectos", "registry.json"), "utf8"), '{"projects":[]}\n');
  const pa = path.join(home, ".local", "bin", "pa");
  const js = path.join(home, ".local", "share", "trama", "comandos", "1.0.0", "app", "dist-electron", "cli", "pa.js");
  assert.equal(execFileSync(pa, ["a b"], { env, encoding: "utf8" }), `${js} a b\n`);

  assert.deepEqual(instalarComandos({ recursos: recursos(d, "1.0.0"), home, env }).escritos, []);

  const dos = instalarComandos({ recursos: recursos(d, "1.1.0"), home, env });
  assert.equal(dos.escritos.length, 3);
  assert.match(readFileSync(pa, "utf8"), /comandos\/1\.1\.0\/app/);
  instalarComandos({ recursos: recursos(d, "1.2.0"), home, env });
  const quedan = readdirSync(path.join(home, ".local", "share", "trama", "comandos")).sort();
  assert.deepEqual(quedan, ["1.1.0", "1.2.0", "node-v1.0.0"]);
});

test("no pisa un comando ajeno ni el enlace de instalar-producto.sh; repara el enlace roto", soloLinux, () => {
  const d = raiz();
  const home = path.join(d, "home");
  const bin = path.join(home, ".local", "bin");
  const motor = path.join(d, "checkout", "motor", "bin");
  mkdirSync(bin, { recursive: true });
  mkdirSync(motor, { recursive: true });
  writeFileSync(path.join(bin, "pa"), "#!/bin/sh\necho el mío\n", { mode: 0o755 });
  writeFileSync(path.join(motor, "tablero"), "x");
  symlinkSync(path.join(motor, "tablero"), path.join(bin, "tablero"));
  symlinkSync(path.join(d, "borrado", "motor", "bin", "trama-estado"), path.join(bin, "trama-estado"));

  const r = instalarComandos({ recursos: recursos(d, "1.0.0"), home, env: {} });
  assert.deepEqual(r.ajenos.map((f) => path.basename(f)).sort(), ["pa", "tablero"]);
  assert.equal(readFileSync(path.join(bin, "pa"), "utf8"), "#!/bin/sh\necho el mío\n");
  assert.ok(lstatSync(path.join(bin, "tablero")).isSymbolicLink());
  assert.equal(readFileSync(path.join(motor, "tablero"), "utf8"), "x");
  assert.ok(!lstatSync(path.join(bin, "trama-estado")).isSymbolicLink());
});

test("PATH: avisa qué agregar según el shell, una sola vez, y lo suma a este proceso", soloLinux, () => {
  const d = raiz();
  const home = path.join(d, "home");
  const bin = path.join(home, ".local", "bin");
  assert.equal(faltaEnPath(home, { PATH: `/usr/bin:${bin}/` }), null);
  assert.deepEqual(faltaEnPath(home, { SHELL: "/usr/bin/zsh" }), { linea: 'export PATH="$HOME/.local/bin:$PATH"', archivo: "~/.zshrc" });
  assert.deepEqual(faltaEnPath(home, { SHELL: "/usr/bin/fish" }), { linea: "fish_add_path ~/.local/bin", archivo: null });

  const res = recursos(d, "1.0.0");
  const desde = path.join(path.dirname(res), "app.asar", "dist-electron");
  assert.equal(recursosDe(desde), res);
  const env: Record<string, string> = { PATH: "/usr/bin", SHELL: "/bin/bash" };
  const avisos: string[] = [];
  assert.ok(prepararComandos(desde, (m) => avisos.push(m), { env, home }));
  assert.equal(env.PATH, `/usr/bin:${bin}`);
  assert.equal(avisos.length, 1);
  assert.equal(leerAvisoPath()?.archivo, "~/.bashrc");
  assert.equal(leerAvisoPath(), null);
});

test("fuera de una AppImage (checkout) o en Windows no hace nada", () => {
  const d = raiz();
  assert.equal(recursosDe(path.join(d, "app", "dist-electron")), null);
  assert.equal(prepararComandos(path.join(d, "app", "dist-electron"), () => {}, { home: d, env: {} }), null);
  const res = recursos(d, "1.0.0");
  assert.equal(prepararComandos(path.join(path.dirname(res), "app.asar", "x"), () => {}, { home: d, env: {}, plat: "win32" }), null);
  assert.ok(!existsSync(path.join(d, ".local")));
});
