// Instalar al integrar (electron/cli/pa/instalar.ts): con instalación declarada `--integrar` la corre desde el tree principal, dice
// qué copió y qué reiniciar (reinicia sólo lo declarado seguro); sin declaración avisa de las copias distintas del repo.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { prologo, type Env } from "../electron/cli/pa/entorno.ts";
import { cmdInstalado, leerReceta, leerToml } from "../electron/cli/pa/instalar.ts";
import { cmdIntegrar } from "../electron/cli/pa/ramas.ts";
import { fijarProyecto } from "../electron/cli/pa/ramas-base.ts";
import { test } from "node:test";
import { testPosix } from "./plataforma.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const ID = "20261209-100000-1";

function armar() {
  const raiz = carpetaTemporal("pa-instalar-");
  const home = path.join(raiz, "home");
  const ruta = path.join(raiz, "demo");
  const bin = path.join(home, ".local", "bin");
  const units = path.join(home, ".config", "systemd", "user");
  const overlay = path.join(home, ".config", "quickshell", "demo");
  const falsos = path.join(raiz, "falsos");
  for (const d of [path.join(ruta, "overlay"), bin, units, overlay, falsos]) mkdirSync(d, { recursive: true });
  const escribir = (rel: string, t: string, base = ruta) => writeFileSync(path.join(base, rel), t);
  const git = (...a: string[]) => spawnSync("git", ["-C", ruta, "-c", "user.email=a@b", "-c", "user.name=x", ...a], { encoding: "utf8" });
  const marcaSystemctl = path.join(raiz, "systemctl.log");
  escribir("systemctl", `#!/bin/sh\necho "$@" >> "${marcaSystemctl}"\n`, falsos);
  chmodSync(path.join(falsos, "systemctl"), 0o755);
  git("init", "-q", "-b", "main");
  const env: Env = {
    HOME: home,
    PA_STATE: path.join(raiz, "estado"),
    PROYECTOS_REGISTRY: path.join(raiz, "registry.json"),
    PATH: `${falsos}${path.delimiter}${process.env.PATH ?? ""}`,
    TRAMA_EMPUJE: path.join(raiz, "no-hay-empuje.json"),
    PA_HOST: "aca",
  };
  let out = "";
  const pa = prologo([], env, { out: (s) => (out += s), err: (s) => (out += s) });
  const x = fijarProyecto(pa, "demo", ruta);
  const base = () => {
    git("add", "-A");
    git("commit", "-q", "-m", "base");
  };
  /** Una rama con los cambios y su `.corrida`. */
  const rama = (cambios: Record<string, string>) => {
    const b = git("rev-parse", "HEAD").stdout.trim();
    git("checkout", "-q", "-b", `pa/demo/${ID}`);
    for (const [f, t] of Object.entries(cambios)) escribir(f, t);
    git("add", "-A");
    git("commit", "-q", "-m", "trabajo");
    git("checkout", "-q", "main");
    mkdirSync(x.dir, { recursive: true });
    writeFileSync(path.join(x.dir, `${ID}.corrida`), `ruta_trabajo=${ruta}\nrama=pa/demo/${ID}\nbase=${b}\nproyecto=demo\norigen=\nleer=0\npuesto=1\n`);
  };
  return { raiz, home, ruta, bin, units, overlay, env, pa, x, escribir, git, base, rama, marcaSystemctl, out: () => out };
}

const RECETA = (extra = "") => `# receta
[instalar]
host = ["aca"]
instalar = "instalar.sh"   # relativo al repo
units = [
  {nombre = "demo.service", ambito = "usuario", habilitada = true},
  {nombre = "otra.service", ambito = "usuario", habilitada = true},
]
archivos = ["~/.local/bin/demo.py", "~/.config/quickshell/demo/shell.qml"]
${extra}`;

const INSTALADOR = `#!/bin/sh
SRC="$(dirname "$0")"
QS="$HOME/.config/quickshell/demo"
install -m 755 "$SRC/demo.py" "$HOME/.local/bin/demo.py"
install -m 755 "$SRC/otro.py" "$HOME/.local/bin/otro.py"
install -m 644 "$SRC/demo.service" "$HOME/.config/systemd/user/demo.service"
install -m 644 "$SRC/otra.service" "$HOME/.config/systemd/user/otra.service"
install -m 644 "$SRC/overlay/shell.qml" "$QS/shell.qml"
`;

function proyecto(extra = "") {
  const s = armar();
  s.escribir("proyecto.toml", RECETA(extra));
  s.escribir("instalar.sh", INSTALADOR);
  chmodSync(path.join(s.ruta, "instalar.sh"), 0o755);
  s.escribir("demo.py", "v1\n");
  s.escribir("otro.py", "v1\n");
  s.escribir("demo.service", "ExecStart=%h/.local/bin/demo.py\n");
  s.escribir("otra.service", "ExecStart=%h/.local/bin/otro.py\n");
  s.escribir("overlay/shell.qml", "v1\n");
  s.base();
  assert.equal(spawnSync("sh", [path.join(s.ruta, "instalar.sh")], { env: s.env as NodeJS.ProcessEnv }).status, 0);
  return s;
}

test("leerToml: la forma de las recetas (comentarios, listas en varias líneas, tablas en línea)", () => {
  const t = leerToml('[instalar]\nhost = ["*"] # x\nunits = [\n # c\n {nombre = "a.service", habilitada = true},\n]\n[integrar]\nreiniciar = [\'a.service\']\n');
  assert.deepEqual(t.instalar, { host: ["*"], units: [{ nombre: "a.service", habilitada: true }] });
  assert.deepEqual(t.integrar, { reiniciar: ["a.service"] });
  assert.deepEqual(leerReceta(path.join(os.tmpdir(), "no-existe-nada")).error, "");
});

testPosix("integrar: corre la instalación declarada, dice qué cambió y qué reiniciar, y reinicia sólo lo declarado seguro", async () => {
  const s = proyecto('[integrar]\nreiniciar = ["demo.service"]\n');
  s.rama({ "demo.py": "v2\n", "otro.py": "v2\n", "overlay/shell.qml": "v2\n", "overlay/Nuevo.qml": "n\n" });
  assert.equal(await cmdIntegrar(s.x, ID), 0, s.out());
  assert.equal(readFileSync(path.join(s.bin, "demo.py"), "utf8"), "v2\n");
  assert.equal(readFileSync(path.join(s.overlay, "shell.qml"), "utf8"), "v2\n");
  assert.match(s.out(), /pa: instalado:\n(.*\n)*? +~\/\.local\/bin\/demo\.py {2}\(cambió\)/);
  assert.match(s.out(), /no quedó instalado .*overlay\/Nuevo\.qml/);
  assert.match(s.out(), /reiniciada demo\.service/);
  assert.match(s.out(), /FALTA REINICIAR \(no lo hago solo\): systemctl --user restart otra\.service/);
  assert.equal(readFileSync(s.marcaSystemctl, "utf8"), "--user daemon-reload\n--user try-restart demo.service\n");
});

testPosix("integrar: si sólo cambia documentación no instala; en otra máquina avisa y no corre", async () => {
  const s = proyecto();
  s.rama({ "NOTAS.md": "x\n" });
  assert.equal(await cmdIntegrar(s.x, ID), 0, s.out());
  assert.doesNotMatch(s.out(), /instalando/);

  const o = proyecto();
  o.pa.env.PA_HOST = "otra";
  o.rama({ "demo.py": "v2\n" });
  assert.equal(await cmdIntegrar(o.x, ID), 0, o.out());
  assert.equal(readFileSync(path.join(o.bin, "demo.py"), "utf8"), "v1\n");
  assert.match(o.out(), /no corro la instalación: la receta no es para esta máquina/);
  assert.match(o.out(), /instalado distinto del repo:\n +~\/\.local\/bin\/demo\.py/);
});

testPosix("sin instalación declarada: integrar avisa de las copias distintas y --instalado sale 1", async () => {
  const s = armar();
  s.escribir("install.sh", 'cp demo.py "$HOME/.local/bin/demo.py"\n');
  s.escribir("demo.py", "v1\n");
  s.base();
  s.escribir("demo.py", "v1\n", s.bin);
  assert.equal(cmdInstalado(s.pa, "demo", s.ruta), 0, s.out());
  s.rama({ "demo.py": "v2\n" });
  assert.equal(await cmdIntegrar(s.x, ID), 0, s.out());
  assert.match(s.out(), /instalado distinto del repo \(el proyecto no declara cómo instalarse\):\n +~\/\.local\/bin\/demo\.py/);
  assert.equal(cmdInstalado(s.pa, "demo", s.ruta), 1);
  assert.equal(existsSync(s.marcaSystemctl), false);
});

testPosix("integrar: avisa «instalado distinto del repo» sólo de las copias que toca la rama", async () => {
  const s = armar();
  s.escribir("install.sh", 'cp demo.py otro.py "$HOME/.local/bin/"\n');
  for (const f of ["demo.py", "otro.py"]) {
    s.escribir(f, "v1\n");
    s.escribir(f, "vieja\n", s.bin); // las dos copias ya estaban distintas
  }
  s.base();
  s.rama({ "a.txt": "x\n" });
  assert.equal(await cmdIntegrar(s.x, ID), 0, s.out());
  assert.doesNotMatch(s.out(), /instalado distinto/, "la rama no toca ninguna copia");

  s.rama({ "demo.py": "v2\n" });
  assert.equal(await cmdIntegrar(s.x, ID), 0, s.out());
  assert.match(s.out(), /instalado distinto del repo .*:\n +~\/\.local\/bin\/demo\.py/);
  assert.doesNotMatch(s.out(), /otro\.py/, "otro.py ya estaba distinta por otra cosa");
  assert.equal(cmdInstalado(s.pa, "demo", s.ruta), 1);
  assert.match(s.out(), /otro\.py/, "--instalado las sigue diciendo todas");
});

testPosix("--instalado: saltea lo que el manifest de los dotfiles instala desde otro repo", () => {
  const s = armar();
  s.escribir("install.sh", 'cp demo.py otro.py "$HOME/.local/bin/"\n');
  for (const f of ["demo.py", "otro.py"]) {
    s.escribir(f, "v1\n");
    s.escribir(f, "de otro\n", s.bin);
  }
  s.base();
  const dichas = () => {
    const desde = s.out().length;
    const rc = cmdInstalado(s.pa, "demo", s.ruta);
    return { rc, archivos: [...s.out().slice(desde).matchAll(/^ +~\/\.local\/bin\/(\S+)/gm)].map((m) => m[1]) };
  };
  const manifest = (dir: string, ...filas: string[][]) => {
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, "manifest.tsv"), ["# tipo\ttag\torigen\tdestino\tporque", ...filas.map((f) => f.join("\t"))].join("\n") + "\n");
    return path.join(dir, "manifest.tsv");
  };
  const otro = ["archivo", "desktop", "desktop/demo/demo.py", "~/.local/bin/demo.py", "ahora vive acá"];
  const deEste = ["archivo", "desktop", path.join(s.ruta, "otro.py"), "~/.local/bin/otro.py", "sale de este repo"];

  assert.deepEqual(dichas(), { rc: 1, archivos: ["demo.py", "otro.py"] }, "sin manifest, todo sigue como antes");
  // el de siempre, ~/dotfiles/manifest.tsv: el origen relativo es de ese repo; el que apunta a éste se sigue mirando
  manifest(path.join(s.home, "dotfiles"), otro, deEste);
  assert.deepEqual(dichas(), { rc: 1, archivos: ["otro.py"] });
  // otra ruta, por PA_MANIFEST
  s.pa.env.PA_MANIFEST = manifest(path.join(s.raiz, "otros"), otro, ["archivo", "desktop", "otro.py", "~/.local/bin/otro.py", ""]);
  assert.deepEqual(dichas(), { rc: 0, archivos: [] });
  // el repo del propio manifest sigue viendo lo suyo
  s.pa.env.PA_MANIFEST = manifest(s.ruta, ["archivo", "desktop", "demo.py", "~/.local/bin/demo.py", ""]);
  assert.deepEqual(dichas(), { rc: 1, archivos: ["demo.py", "otro.py"] });
  s.pa.env.PA_MANIFEST = path.join(s.raiz, "no-existe.tsv");
  assert.deepEqual(dichas(), { rc: 1, archivos: ["demo.py", "otro.py"] });
});
