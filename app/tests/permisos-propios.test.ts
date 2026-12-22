// `~/.config/trama` y las sesiones guardadas, sólo legibles por su dueño (electron/cli/base/permisos.ts). Todo en una casa de prueba.
import assert from "node:assert/strict";
import { chmodSync, existsSync, linkSync, lstatSync, mkdirSync, mkdtempSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { agregarLinea, escribirAtomico, escribirAtomicoSync } from "../electron/cli/base/archivo.ts";
import { carpetasPropias, cerrarPermisos, cerrarRaices, esPropia, modosPara } from "../electron/cli/base/permisos.ts";
import { soloPosix } from "./plataforma.ts";

const modo = (f: string) => (statSync(f).mode & 0o777).toString(8);
function casaDePrueba(t: { after: (f: () => void) => void }) {
  const casa = mkdtempSync(path.join(tmpdir(), "trama-permisos-"));
  t.after(() => rmSync(casa, { recursive: true, force: true }));
  const d = { casa, config: path.join(casa, ".config", "trama"), hilos: path.join(casa, ".local", "state", "hilos"), pa: path.join(casa, ".local", "state", "pa") };
  const poner = (f: string, m: number) => {
    mkdirSync(path.dirname(f), { recursive: true });
    writeFileSync(f, "x");
    chmodSync(f, m);
    return f;
  };
  return { ...d, poner, env: { HOME: casa } };
}

test("lo viejo se corrige: 700 las carpetas, 600 los archivos, y no se toca nada de afuera", { skip: soloPosix("modos") }, async (t) => {
  const { casa, config, hilos, pa, poner, env } = casaDePrueba(t);
  const ajustes = poner(path.join(config, "modelos.json"), 0o644);
  const sesion = poner(path.join(hilos, "sesiones", "s1.md"), 0o664);
  const guion = poner(path.join(config, "locales", "arranca.sh"), 0o755);
  const corrida = poner(path.join(pa, "trama", "1.json"), 0o644);
  // Afuera, o de otro: un worktree con su ejecutable, un vecino, el destino de un enlace y un archivo con dos nombres.
  const ejecutable = poner(path.join(pa, "worktrees", "trama@1", "correr.sh"), 0o755);
  // Otro worktree de git suelto en el estado de `pa` (su `.git` es un archivo), y uno adentro de una carpeta propia.
  const sueltos = ["sudo-apagado", path.join("trama", "wt")].map((d) => {
    poner(path.join(pa, d, ".git"), 0o644);
    writeFileSync(path.join(pa, d, ".git"), "gitdir: /x/.git/worktrees/y\n");
    const f = poner(path.join(pa, d, "bin", "correr.sh"), 0o755);
    for (const c of [path.join(pa, d), path.dirname(f)]) chmodSync(c, 0o755);
    return f;
  });
  const vecino = poner(path.join(casa, ".config", "otra", "a"), 0o644);
  const dotfile = poner(path.join(casa, "dotfiles", "perfil.json"), 0o644);
  symlinkSync(dotfile, path.join(config, "perfil.json"));
  symlinkSync(path.dirname(vecino), path.join(config, "atajo"));
  linkSync(vecino, path.join(config, "mismo"));

  assert.ok((await cerrarPermisos(env)) >= 6);
  for (const f of [ajustes, sesion, corrida]) assert.equal(modo(f), "600", f);
  for (const d of [config, hilos, pa, path.join(hilos, "sesiones"), path.join(pa, "trama"), path.dirname(guion)]) assert.equal(modo(d), "700", d);
  assert.equal(modo(guion), "700", "sigue siendo ejecutable");
  assert.equal(modo(ejecutable), "755");
  for (const f of sueltos) for (const x of [f, path.dirname(f), path.dirname(path.dirname(f))]) assert.equal(modo(x), "755", x);
  for (const f of sueltos) assert.equal(modo(path.join(path.dirname(path.dirname(f)), ".git")), "644");
  assert.equal(modo(path.join(pa, "worktrees")), modo(path.join(casa, ".config")), "la carpeta de worktrees queda como estaba");
  for (const f of [vecino, dotfile]) assert.equal(modo(f), "644", f);
  assert.equal(await cerrarPermisos(env), 0, "la segunda vez no cambia nada");
});

test("lo nuevo nace cerrado, y reescribir uno viejo no lo vuelve a abrir", { skip: soloPosix("modos") }, async (t) => {
  const { casa, config, hilos, pa } = casaDePrueba(t);
  const antes = { HOME: process.env.HOME, XDG: process.env.XDG_CONFIG_HOME, HILOS: process.env.HILOS_STATE, PA: process.env.PA_STATE };
  process.env.HOME = casa;
  for (const k of ["XDG_CONFIG_HOME", "HILOS_STATE", "PA_STATE"]) delete process.env[k];
  t.after(() => {
    for (const [k, v] of [["HOME", antes.HOME], ["XDG_CONFIG_HOME", antes.XDG], ["HILOS_STATE", antes.HILOS], ["PA_STATE", antes.PA]] as const) v === undefined ? delete process.env[k] : (process.env[k] = v);
  });
  await escribirAtomico(path.join(config, "a.json"), "{}");
  escribirAtomicoSync(path.join(hilos, "sesiones", "b.json"), "{}");
  await agregarLinea(path.join(pa, "eventos.jsonl"), "{}");
  for (const f of [path.join(config, "a.json"), path.join(hilos, "sesiones", "b.json"), path.join(pa, "eventos.jsonl")]) assert.equal(modo(f), "600", f);
  for (const d of [config, path.join(hilos, "sesiones"), pa]) assert.equal(modo(d), "700", d);
  await escribirAtomico(path.join(config, "a.json"), "{}", { modo: 0o700 });
  assert.equal(modo(path.join(config, "a.json")), "700", "un modo pedido manda");
  // Un proyecto y un worktree siguen con la umask de siempre.
  const normal = 0o666 & ~process.umask();
  mkdirSync(path.join(pa, "sudo-apagado"));
  writeFileSync(path.join(pa, "sudo-apagado", ".git"), "gitdir: /x/.git/worktrees/y\n");
  for (const f of [path.join(casa, "proyecto", "a.md"), path.join(pa, "worktrees", "p@1", "a.md"), path.join(pa, "sudo-apagado", "docs", "a.md")]) {
    await escribirAtomico(f, "x");
    assert.equal(modo(f), normal.toString(8), f);
  }
});

test("una raíz que es un enlace no se sigue, y una que contiene la casa no cuenta", { skip: soloPosix("enlaces") }, async (t) => {
  const { casa, config, poner, env } = casaDePrueba(t);
  const real = poner(path.join(casa, "dotfiles", "trama", "modelos.json"), 0o644);
  chmodSync(path.dirname(real), 0o755);
  mkdirSync(path.dirname(config), { recursive: true });
  symlinkSync(path.dirname(real), config);
  await cerrarPermisos(env);
  assert.equal(modo(real), "644");
  assert.equal(modo(path.dirname(real)), "755");
  assert.ok(lstatSync(config).isSymbolicLink());
  for (const raro of [casa, path.dirname(casa), "/"]) assert.ok(!carpetasPropias({ ...env, PA_STATE: raro }).includes(raro), raro);
});

test("`pa` cierra las que hay y no crea las que faltan; en Windows no hace nada", { skip: soloPosix("modos") }, async (t) => {
  const { config, hilos, env } = casaDePrueba(t);
  mkdirSync(config, { recursive: true, mode: 0o755 });
  chmodSync(config, 0o755);
  cerrarRaices(env, "win32");
  assert.equal(await cerrarPermisos(env, "win32"), 0);
  assert.equal(modo(config), "755");
  assert.deepEqual(modosPara(path.join(config, "x"), "win32"), {});
  cerrarRaices(env);
  assert.equal(modo(config), "700");
  assert.equal(existsSync(hilos), false);
  cerrarRaices(env, undefined, true);
  assert.equal(modo(hilos), "700");
  assert.equal(esPropia(path.join(hilos, "x"), env), true);
});
