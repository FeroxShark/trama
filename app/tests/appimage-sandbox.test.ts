// Detección de sandbox en Linux para la AppImage (scripts/envolver-appimage-linux.mjs):
// pasa --no-sandbox sólo cuando los namespaces de usuario están restringidos (Ubuntu 24.04 AppArmor, etc.)
// y chrome-sandbox no es setuid de root (como pasa siempre en una AppImage). Donde el sandbox anda, no toca argv.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import envolverAppImage, { envolverBinario, necesitaSinSandbox } from "../scripts/envolver-appimage-linux.mjs";
import { soloPosix } from "./plataforma.ts";

const aqui = path.dirname(path.dirname(import.meta.filename));
const repo = path.dirname(aqui);

function armarProc(raiz: string, valores: Record<string, string>) {
  const proc = path.join(raiz, "proc-sys");
  mkdirSync(path.join(proc, "kernel"), { recursive: true });
  mkdirSync(path.join(proc, "user"), { recursive: true });
  for (const [rel, contenido] of Object.entries(valores)) {
    writeFileSync(path.join(proc, ...rel.split("/")), contenido, "utf8");
  }
  return proc;
}

test("necesitaSinSandbox: detecta restricciones con archivos falsos en tmp y respeta SUID / sin restricción", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "trama-sb-"));
  try {
    const sb = path.join(dir, "chrome-sandbox");
    writeFileSync(sb, "binario falso");

    // Ubuntu 24.04 (AppArmor restringe userns) + chrome-sandbox sin setuid (AppImage).
    const ubuntu24 = armarProc(path.join(dir, "u24"), { "kernel/apparmor_restrict_unprivileged_userns": "1\n" });
    assert.equal(necesitaSinSandbox({ procSys: ubuntu24, chromeSandbox: sb }), true);
    // Sin chrome-sandbox tampoco hay SUID sandbox.
    assert.equal(necesitaSinSandbox({ procSys: ubuntu24, chromeSandbox: path.join(dir, "no-existe") }), true);

    // Sin salto de línea final.
    const sinNl = armarProc(path.join(dir, "sinnl"), { "kernel/apparmor_restrict_unprivileged_userns": "1" });
    assert.equal(necesitaSinSandbox({ procSys: sinNl, chromeSandbox: sb }), true);

    // Kernel endurecido (Debian/Arch): unprivileged_userns_clone=0 o max_user_namespaces=0.
    const clone0 = armarProc(path.join(dir, "clone0"), { "kernel/unprivileged_userns_clone": "0\n" });
    assert.equal(necesitaSinSandbox({ procSys: clone0, chromeSandbox: sb }), true);

    const max0 = armarProc(path.join(dir, "max0"), { "user/max_user_namespaces": "0\n" });
    assert.equal(necesitaSinSandbox({ procSys: max0, chromeSandbox: sb }), true);

    // Sin restricción (Arch/Fedora/Ubuntu 22.04): se deja el sandbox aunque chrome-sandbox no sea setuid.
    const libre = armarProc(path.join(dir, "libre"), {
      "kernel/apparmor_restrict_unprivileged_userns": "0\n",
      "kernel/unprivileged_userns_clone": "1\n",
      "user/max_user_namespaces": "65536\n",
    });
    assert.equal(necesitaSinSandbox({ procSys: libre, chromeSandbox: sb }), false);

    // Sin esos archivos en /proc/sys: tampoco se desactiva.
    const vacio = armarProc(path.join(dir, "vacio"), {});
    assert.equal(necesitaSinSandbox({ procSys: vacio, chromeSandbox: sb }), false);

    // Con restricción de userns, pero chrome-sandbox setuid root 4755 (instalación de sistema): anda el SUID sandbox.
    assert.equal(
      necesitaSinSandbox({ procSys: ubuntu24, chromeSandbox: sb, stat: () => ({ esArchivo: true, uid: 0, modo: 0o104755 }) }),
      false,
    );
    // Setuid de usuario no root o root sin setuid: NO alcanza para Chromium.
    assert.equal(
      necesitaSinSandbox({ procSys: ubuntu24, chromeSandbox: sb, stat: () => ({ esArchivo: true, uid: 1000, modo: 0o104755 }) }),
      true,
    );
    assert.equal(
      necesitaSinSandbox({ procSys: ubuntu24, chromeSandbox: sb, stat: () => ({ esArchivo: true, uid: 0, modo: 0o100755 }) }),
      true,
    );

    // ELECTRON_RUN_AS_NODE y --no-sandbox ya presente: nunca agregar --no-sandbox.
    assert.equal(necesitaSinSandbox({ procSys: ubuntu24, chromeSandbox: sb, env: { ELECTRON_RUN_AS_NODE: "1" } }), false);
    assert.equal(necesitaSinSandbox({ procSys: ubuntu24, chromeSandbox: sb, argv: ["--no-sandbox", "--version"] }), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("afterPack (envolverAppImage): sólo toca Linux y es idempotente", async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "trama-pack-"));
  try {
    const winDir = path.join(dir, "win");
    mkdirSync(winDir);
    writeFileSync(path.join(winDir, "Trama.exe"), "PE-falso");
    await envolverAppImage({ electronPlatformName: "win32", appOutDir: winDir, packager: { executableName: "Trama.exe" } });
    assert.equal(readFileSync(path.join(winDir, "Trama.exe"), "utf8"), "PE-falso");

    const linDir = path.join(dir, "linux");
    mkdirSync(linDir);
    writeFileSync(path.join(linDir, "trama"), "ELF-falso");
    await envolverAppImage({ electronPlatformName: "linux", appOutDir: linDir, packager: { executableName: "trama" } });
    assert.equal(readFileSync(path.join(linDir, "trama.bin"), "utf8"), "ELF-falso");
    assert.match(readFileSync(path.join(linDir, "trama"), "utf8"), /^#!\/bin\/sh\n/);

    // Segunda corrida no pisa trama.bin con el lanzador.
    await envolverAppImage({ electronPlatformName: "linux", appOutDir: linDir, packager: { executableName: "trama" } });
    assert.equal(readFileSync(path.join(linDir, "trama.bin"), "utf8"), "ELF-falso");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("probar-appimage-limpia.sh corre versión y ventana por AppRun, sin pasar --no-sandbox", () => {
  const guion = readFileSync(path.join(repo, "motor", "scripts", "probar-appimage-limpia.sh"), "utf8");
  assert.match(guion, /"\$APPDIR\/AppRun" --version/);
  assert.match(guion, /xvfb-run -a "\$APPDIR\/AppRun"\s*>/);
  // Ninguna línea ejecutable (no comentario) le pasa --no-sandbox a la app.
  const lineasEjecutables = guion
    .split("\n")
    .filter((l) => !/^\s*#/.test(l))
    .join("\n");
  assert.doesNotMatch(lineasEjecutables, /--no-sandbox/);
});

test("lanzador POSIX /bin/sh generado por afterPack: coincide con necesitaSinSandbox en cada caso", { skip: soloPosix("el lanzador de AppImage corre en Linux con /bin/sh") }, () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "trama-sh-"));
  try {
    const appDir = path.join(dir, "app");
    mkdirSync(appDir);
    // Falso binario Electron que imprime cada argumento en una línea.
    const binOrig = path.join(appDir, "trama");
    writeFileSync(binOrig, '#!/bin/sh\nfor a in "$@"; do printf \'%s\\n\' "$a"; done\n');
    chmodSync(binOrig, 0o755);
    const sb = path.join(appDir, "chrome-sandbox");
    writeFileSync(sb, "sandbox falso");
    chmodSync(sb, 0o755);

    envolverBinario(appDir, "trama");
    const lanzador = path.join(appDir, "trama");

    const correr = (ruta: string, args: string[], procSys: string, extraEnv: Record<string, string> = {}) => {
      const r = spawnSync(ruta, args, {
        env: { PATH: "/usr/bin:/bin", TRAMA_SANDBOX_PROC: procSys, ...extraEnv },
        encoding: "utf8",
      });
      assert.equal(r.status, 0, `stderr=${r.stderr}`);
      return r.stdout ? r.stdout.replace(/\n$/, "").split("\n") : [];
    };

    const u24 = armarProc(path.join(dir, "u24"), { "kernel/apparmor_restrict_unprivileged_userns": "1\n" });
    const sinNl = armarProc(path.join(dir, "sinnl"), { "kernel/apparmor_restrict_unprivileged_userns": "1" });
    const clone0 = armarProc(path.join(dir, "clone0"), { "kernel/unprivileged_userns_clone": "0\n" });
    const max0 = armarProc(path.join(dir, "max0"), { "user/max_user_namespaces": "0\n" });
    const libre = armarProc(path.join(dir, "libre"), {
      "kernel/apparmor_restrict_unprivileged_userns": "0\n",
      "kernel/unprivileged_userns_clone": "1\n",
      "user/max_user_namespaces": "65536\n",
    });

    // Ubuntu 24.04 y variantes restringidas: antepone --no-sandbox y conserva espacios / 0 args.
    assert.deepEqual(correr(lanzador, ["--version"], u24), ["--no-sandbox", "--version"]);
    assert.deepEqual(correr(lanzador, [], u24), ["--no-sandbox"]);
    assert.deepEqual(correr(lanzador, ["--abrir", "con espacios"], sinNl), ["--no-sandbox", "--abrir", "con espacios"]);
    assert.deepEqual(correr(lanzador, ["--version"], clone0), ["--no-sandbox", "--version"]);
    assert.deepEqual(correr(lanzador, ["--version"], max0), ["--no-sandbox", "--version"]);

    // Invocado por symlink: encuentra igual trama.bin y chrome-sandbox.
    const enlace = path.join(dir, "trama-link");
    symlinkSync(lanzador, enlace);
    assert.deepEqual(correr(enlace, ["--version"], u24), ["--no-sandbox", "--version"]);

    // Sistema sin restricción: deja el sandbox prendido (no agrega --no-sandbox).
    assert.deepEqual(correr(lanzador, ["--version"], libre), ["--version"]);
    assert.deepEqual(correr(lanzador, [], libre), []);

    // ELECTRON_RUN_AS_NODE=1: nunca agrega --no-sandbox (rompería Node).
    assert.deepEqual(correr(lanzador, ["motor.js"], u24, { ELECTRON_RUN_AS_NODE: "1" }), ["motor.js"]);

    // Si ya viene --no-sandbox (AppRun o el usuario), no lo duplica.
    assert.deepEqual(correr(lanzador, ["--no-sandbox", "--version"], u24), ["--no-sandbox", "--version"]);

    // chrome-sandbox con setuid pero dueño NO root: sigue agregando --no-sandbox.
    chmodSync(sb, 0o4755);
    assert.deepEqual(correr(lanzador, ["--version"], u24), ["--no-sandbox", "--version"]);

    // chrome-sandbox con setuid Y dueño root (stat falso en PATH): no agrega --no-sandbox.
    const fakeBin = path.join(dir, "fake-bin");
    mkdirSync(fakeBin);
    const fakeStat = path.join(fakeBin, "stat");
    writeFileSync(fakeStat, "#!/bin/sh\necho '0 4755'\n");
    chmodSync(fakeStat, 0o755);
    assert.deepEqual(correr(lanzador, ["--version"], u24, { PATH: `${fakeBin}:/usr/bin:/bin` }), ["--version"]);

    // Coincidencia entre el lanzador sh y necesitaSinSandbox (restaurando modo normal del sandbox).
    chmodSync(sb, 0o755);
    for (const p of [u24, sinNl, clone0, max0, libre]) {
      const shAgrego = correr(lanzador, ["--version"], p).includes("--no-sandbox");
      assert.equal(shAgrego, necesitaSinSandbox({ procSys: p, chromeSandbox: sb }));
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
