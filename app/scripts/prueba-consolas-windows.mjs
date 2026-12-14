#!/usr/bin/env node
// Ventanas de consola en Windows de verdad (la corre el job `windows` de .github/workflows/ci.yml, tras `tsc -p tsconfig.electron.json`).
// En cualquier otro sistema sale 0 sin hacer nada.
//   refresco   el refresco de cupo del hook de arranque (motor/hooks/resumen-modelos.mjs) sigue vivo 3 s después de que sale el hook,
//              y no abre ninguna ventana de consola visible.
//   lanzador   un worker lanzado por lanzarFueraDelJob (el lanzador de WMI) que lanza `cmd /c ver` sin windowsHide (como un claude que
//              corre git) no deja ninguna ventana de consola visible nueva.
// Las ventanas se miran con user32 desde PowerShell: cuentan las de clase ConsoleWindowClass que están visibles. Se compara contra lo
// que había antes de lanzar, así una consola de otra cosa en el runner no molesta.
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";

if (process.platform !== "win32") {
  console.log("prueba-consolas-windows: no es Windows, no hay nada que probar");
  process.exit(0);
}

const APP = path.resolve(import.meta.dirname, "..");
const HOOK = path.resolve(APP, "..", "motor", "hooks", "resumen-modelos.mjs");
const { lanzarFueraDelJob, vivo } = await import(new URL("../dist-electron/cli/base/proc.js", import.meta.url).href);

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

async function esperarA(cond, tope) {
  for (let t = 0; t < tope; t += 250) {
    if (cond()) return true;
    await dormir(250);
  }
  return cond();
}

// Con user32: las ventanas de consola visibles, por pid del dueño. Add-Type compila el C# en cada llamada (un par de segundos).
const PS_VENTANAS = `
Add-Type -TypeDefinition @"
using System;
using System.Text;
using System.Runtime.InteropServices;
using System.Collections.Generic;
public static class VentanasConsola {
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc f, IntPtr l);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  public static string Visibles() {
    var r = new List<string>();
    EnumWindows((h, l) => {
      var c = new StringBuilder(256);
      GetClassName(h, c, 256);
      if (c.ToString() == "ConsoleWindowClass" && IsWindowVisible(h)) { uint pid; GetWindowThreadProcessId(h, out pid); r.Add(pid.ToString()); }
      return true;
    }, IntPtr.Zero);
    return string.Join(",", r);
  }
}
"@
[VentanasConsola]::Visibles()
`;

function ventanasVisibles() {
  const enc = Buffer.from(PS_VENTANAS, "utf16le").toString("base64");
  const r = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-EncodedCommand", enc], {
    encoding: "utf8",
    windowsHide: true,
    timeout: 60_000,
    stdio: ["ignore", "pipe", "pipe"],
  });
  assert.equal(r.status, 0, `PowerShell falló: ${r.stderr}`);
  return new Set(r.stdout.trim().split(",").filter(Boolean));
}

const nuevasDesde = (antes) => [...ventanasVisibles()].filter((p) => !antes.has(p));

// (refresco) instalación falsa con el shim de Trama: reparto.cmd -> node\node.exe + app\dist-electron\cli\reparto.js.
async function probarRefresco(tmp) {
  const inst = path.join(tmp, "inst");
  const home = path.join(tmp, "home");
  const marca = path.join(tmp, "refresco-vivo.txt");
  for (const d of ["bin", "node", "app/scripts", "app/dist-electron/cli"]) mkdirSync(path.join(inst, d), { recursive: true });
  mkdirSync(home, { recursive: true });
  copyFileSync(process.execPath, path.join(inst, "node", "node.exe"));
  writeFileSync(path.join(inst, "app", "scripts", "asegurar-cli.mjs"), "process.exit(0);\n");
  writeFileSync(
    path.join(inst, "app", "dist-electron", "cli", "reparto.js"),
    [
      'const fs = require("fs");',
      'const args = process.argv.slice(2);',
      'if (args.includes("--corto")) { console.log("Modelos de prueba\\n(cupo de hace 30 min)"); process.exit(0); }',
      `if (args.includes("--resumen")) setTimeout(() => fs.writeFileSync(${JSON.stringify(marca)}, "vivo"), 3000);`,
      "",
    ].join("\n"),
  );
  writeFileSync(
    path.join(inst, "bin", "reparto.cmd"),
    [
      "@echo off",
      '"%~dp0..\\node\\node.exe" "%~dp0..\\app\\scripts\\asegurar-cli.mjs" "%~dp0..\\app\\dist-electron\\cli\\reparto.js"',
      '"%~dp0..\\node\\node.exe" "%~dp0..\\app\\dist-electron\\cli\\reparto.js" %*',
      "",
    ].join("\r\n"),
  );
  const env = { ...process.env, HOME: home, USERPROFILE: home };
  delete env.PA_WORKER;
  const kPath = Object.keys(env).find((k) => k.toUpperCase() === "PATH") ?? "PATH";
  env[kPath] = `${path.join(inst, "bin")};${process.env[kPath] ?? ""}`;

  const antes = ventanasVisibles();
  const r = spawnSync(process.execPath, [HOOK], {
    input: JSON.stringify({ cwd: home, source: "startup" }),
    encoding: "utf8",
    timeout: 30_000,
    windowsHide: true,
    stdio: ["pipe", "pipe", "pipe"],
    env,
  });
  assert.equal(r.status, 0, `el hook salió con ${r.status}: ${r.stderr}`);
  assert.match(r.stdout, /Modelos de prueba/, "el hook no imprimió el resumen");
  // el hook ya salió: el refresco tiene que seguir y escribir la marca 3 s después de arrancar
  assert.ok(await esperarA(() => existsSync(marca), 20_000), "el refresco murió al salir el hook (no escribió la marca)");
  assert.deepEqual(nuevasDesde(antes), [], "el refresco abrió una ventana de consola visible");
  console.log("ok refresco: sigue vivo tras salir el hook y no abre ventanas");
}

// (lanzador) worker falso: lanza `cmd /c ver` (con ping para que la ventana dure) sin windowsHide, como un claude que corre git.
async function probarLanzador(tmp) {
  const worker = path.join(tmp, "worker.cjs");
  const log = path.join(tmp, "worker.log");
  writeFileSync(
    worker,
    [
      'const { spawn } = require("child_process");',
      'const h = spawn("cmd.exe", ["/d", "/s", "/c", "ver & ping -n 6 127.0.0.1 >nul"], { windowsVerbatimArguments: true, stdio: ["ignore", "inherit", "inherit"] });',
      'h.on("exit", (c) => process.exit(c ?? 0));',
      "",
    ].join("\n"),
  );
  const antes = ventanasVisibles();
  const pid = lanzarFueraDelJob(process.execPath, [worker], { log, cwd: tmp });
  assert.ok(pid > 0, "el lanzador no devolvió pid");
  await dormir(2500); // el cmd del worker vive unos 5 s: se mira en medio
  assert.deepEqual(nuevasDesde(antes), [], "el worker lanzado por el lanzador abrió una ventana de consola visible");
  assert.ok(await esperarA(() => !vivo(pid), 60_000), "el worker no terminó");
  assert.match(readFileSync(log, "utf8"), /Windows/, "el worker no corrió cmd /c ver (la salida no llegó al log)");
  console.log("ok lanzador: el worker corre cmd /c ver y no abre ventanas visibles");
}

const tmp = mkdtempSync(path.join(os.tmpdir(), "prueba-consolas-"));
try {
  await probarRefresco(tmp);
  await probarLanzador(tmp);
} finally {
  // En Windows el worker o el hook pueden tener la carpeta abierta unos instantes después de salir (EBUSY): reintentar,
  // y si igual queda, sólo avisar. Las dos pruebas ya dijeron ok; el borrado no cambia el resultado.
  try { rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); }
  catch (e) { console.error(`aviso: no se pudo borrar ${tmp}: ${e.code ?? e}`); }
}
