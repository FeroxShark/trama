import assert from "node:assert/strict";
import { spawn, spawnSync, type ChildProcessWithoutNullStreams } from "node:child_process";
import { once } from "node:events";
import {
  accessSync,
  constants,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { basename, delimiter, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { relevoAdentro, relevoAfuera } from "../electron/privado/relevo.ts";
import { esperarHasta } from "./esperar.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

test("el relevo devuelve la respuesta HTTP y rechaza destinos fuera de loopback", async (t) => {
  const carpeta = carpetaTemporal("trama-rel-");
  const win = process.platform === "win32";
  const sock = win ? `\\\\.\\pipe\\${basename(carpeta)}` : join(carpeta, "relevo.sock");
  t.after(() => rmSync(carpeta, { recursive: true, force: true }));

  const http = createServer((_, res) => res.end("respuesta del servidor"));
  http.listen(0, "127.0.0.1");
  await once(http, "listening");
  t.after(() => { http.close(); http.closeAllConnections(); });
  const puertoHttp = (http.address() as AddressInfo).port;
  await assert.rejects(relevoAfuera(sock, "192.0.2.1", puertoHttp), /loopback/);

  const afuera = await relevoAfuera(sock, "localhost", puertoHttp);
  try {
    if (!win) assert.equal(statSync(sock).mode & 0o777, 0o600);
    // El sistema elige un puerto libre para evitar puertos fijos de otros workers.
    const reserva = createServer().listen(0, "127.0.0.1");
    await once(reserva, "listening");
    const puertoAdentro = (reserva.address() as AddressInfo).port;
    reserva.close();
    await once(reserva, "close");
    const adentro = await relevoAdentro(puertoAdentro, sock);
    try {
      const respuesta = await fetch(`http://127.0.0.1:${puertoAdentro}`, { signal: AbortSignal.timeout(5000) });
      assert.equal(await respuesta.text(), "respuesta del servidor");
    } finally {
      await adentro.cerrar();
    }
  } finally {
    await afuera.cerrar();
  }
});

function existeBinario(nombre: string): boolean {
  return (process.env.PATH ?? "").split(delimiter).some((dir) => {
    try {
      accessSync(join(dir, nombre), constants.X_OK);
      return true;
    } catch {
      return false;
    }
  });
}

function gocryptfsDe(cifrado: string): string[] {
  return readdirSync("/proc").filter((pid) => {
    if (!/^\d+$/.test(pid)) return false;
    try {
      if (readFileSync(`/proc/${pid}/comm`, "utf8").trim() !== "gocryptfs") return false;
      return readFileSync(`/proc/${pid}/cmdline`, "utf8").split("\0").includes(cifrado);
    } catch {
      // Puede haber terminado entre las lecturas.
      return false;
    }
  });
}

test("el guardián real monta la bóveda aislada, la cierra por stdin y rechaza una frase mala", async (t) => {
  if (process.platform !== "linux") return t.skip("requiere Linux");
  const faltan = ["unshare", "gocryptfs", "ip"].filter((binario) => !existeBinario(binario));
  if (faltan.length) return t.skip(`faltan binarios: ${faltan.join(", ")}`);
  const prueba = spawnSync("unshare", ["-Ur", "true"], { stdio: "ignore", windowsHide: true, timeout: 5000 });
  if (prueba.status !== 0) return t.skip("unshare -Ur true no está permitido");

  const carpeta = carpetaTemporal("trama-priv-");
  t.after(() => rmSync(carpeta, { recursive: true, force: true }));
  const cifrado = join(carpeta, "cifrado");
  const montaje = join(carpeta, "bóveda de prueba");
  const sock = join(carpeta, "relevo.sock");
  mkdirSync(cifrado);
  mkdirSync(montaje);
  const inicio = spawnSync("gocryptfs", ["-init", "-q", cifrado], {
    input: "frase de prueba\n",
    stdio: ["pipe", "ignore", "ignore"],
    windowsHide: true,
    timeout: 10_000,
  });
  assert.equal(inicio.status, 0, "gocryptfs pudo inicializar la bóveda");

  const guion = fileURLToPath(new URL("../electron/privado/guardian.ts", import.meta.url));

  async function conGuardian(
    frase: string,
    comprobar: (hijo: ChildProcessWithoutNullStreams, salida: () => string, fin: () => boolean) => Promise<void>,
  ) {
    const hijo = spawn("unshare", [
      "-Urmnp", "--fork", "--kill-child", "--mount-proc",
      process.execPath, guion, cifrado, montaje, sock, "8080",
    ], { stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
    let salida = "";
    let errores = "";
    let termino = false;
    hijo.stdout.setEncoding("utf8").on("data", (trozo: string) => { salida += trozo; });
    hijo.stderr.setEncoding("utf8").on("data", (trozo: string) => { errores += trozo; });
    hijo.stdin.on("error", () => {});
    const cierre = once(hijo, "close").then(() => { termino = true; });
    try {
      hijo.stdin.write(frase);
      hijo.stdin.write("\notra línea que debe descartarse\n");
      await comprobar(hijo, () => salida, () => termino);
      assert.equal(errores, "");
    } finally {
      hijo.stdin.end();
      if (!termino) hijo.kill("SIGKILL");
      await cierre;
    }
  }

  await conGuardian("frase de prueba", async (hijo, salida, fin) => {
    await esperarHasta(() => salida().includes("\n") || fin(), { tope: 12_000 });
    assert.equal(salida(), "LISTO\n");
    assert.deepEqual(readdirSync(montaje), []);

    const pid = readFileSync(`/proc/${hijo.pid}/task/${hijo.pid}/children`, "utf8").trim().split(/\s+/)[0];
    assert.match(pid, /^\d+$/);
    assert.equal(gocryptfsDe(cifrado).length, 1);
    const archivo = `/proc/${pid}/root${montaje}/prueba.txt`;
    writeFileSync(archivo, "contenido de la bóveda");
    assert.equal(readFileSync(archivo, "utf8"), "contenido de la bóveda");
    assert.deepEqual(readdirSync(montaje), []);

    hijo.stdin.end();
    await esperarHasta(fin);
    assert.equal(hijo.exitCode, 0);
    assert.equal(salida(), "LISTO\n");
    assert.equal(existsSync(`/proc/${pid}`), false);
    assert.deepEqual(gocryptfsDe(cifrado), []);
  });

  // Con la red aislada a medias (contesta otra cosa o se cae antes) no queda nada abierto.
  const falso = join(carpeta, "falso");
  mkdirSync(falso);
  const sockSinRed = join(carpeta, "sinred.sock");
  for (const cuerpo of ["echo otra cosa; exec sleep 30", "exit 0"]) {
    writeFileSync(join(falso, "unshare"), `#!/bin/sh\n${cuerpo}\n`, { mode: 0o755 });
    const hijo = spawn("/usr/bin/unshare", [
      "-Urmnp", "--fork", "--kill-child", "--mount-proc",
      process.execPath, guion, cifrado, montaje, sock, "8080", sockSinRed,
    ], { env: { ...process.env, PATH: `${falso}:${process.env.PATH}` }, stdio: ["pipe", "pipe", "ignore"], windowsHide: true });
    let salida = "";
    let termino = false;
    hijo.stdout!.setEncoding("utf8").on("data", (trozo: string) => { salida += trozo; });
    hijo.stdin!.on("error", () => {});
    const cierre = once(hijo, "close").then(() => { termino = true; });
    try {
      // La entrada queda abierta: cerrarla es la orden de salir.
      hijo.stdin!.write("frase de prueba\n");
      await esperarHasta(() => termino, { tope: 15_000 });
      assert.equal(salida, "ERROR red\n", cuerpo);
      assert.equal(hijo.exitCode, 1, cuerpo);
    } finally {
      if (!termino) hijo.kill("SIGKILL");
      await cierre;
    }
  }
  assert.deepEqual(gocryptfsDe(cifrado), []);

  await conGuardian("frase incorrecta", async (hijo, salida, fin) => {
    await esperarHasta(fin, { tope: 12_000 });
    assert.ok(hijo.exitCode !== null && hijo.exitCode !== 0);
    assert.equal(salida(), "ERROR frase\n");
  });
});
