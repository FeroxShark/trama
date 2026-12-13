import { spawn } from "node:child_process";
import { readFileSync, realpathSync, writeSync } from "node:fs";
import { resolve } from "node:path";
import { setTimeout as esperar } from "node:timers/promises";
import type { Writable } from "node:stream";
import { comandosRedAdentro } from "./red.ts";
import { relevoAdentro } from "./relevo.ts";

type ErrorGuardian = "frase" | "montaje" | "red" | "gocryptfs";

function terminar(error?: ErrorGuardian, aviso?: "CERRADA"): never {
  try {
    if (error) writeSync(1, `ERROR ${error}\n`);
    if (aviso) writeSync(1, `${aviso}\n`);
  } catch {
    // La ventana ya cerró el pipe de salida.
  }
  // Al salir el PID 1, el kernel termina los demás procesos del namespace.
  process.exit(error ? 1 : 0);
}

function pasarPrimeraLinea() {
  const pendientes: Buffer[] = [];
  let destino: Writable | undefined;
  let lineaCompleta = false;

  function enviar(fragmento: Buffer, a: Writable) {
    a.write(fragmento, () => fragmento.fill(0));
  }

  process.stdin.once("end", () => terminar());
  process.stdin.once("error", () => terminar());
  process.stdin.on("data", (trozo: Buffer) => {
    if (lineaCompleta) {
      trozo.fill(0);
      return;
    }
    const salto = trozo.indexOf(10);
    lineaCompleta = salto !== -1;
    const fragmento = lineaCompleta ? trozo.subarray(0, salto + 1) : trozo;
    if (lineaCompleta) trozo.fill(0, salto + 1);
    if (destino) {
      enviar(fragmento, destino);
      if (lineaCompleta) destino.end();
    } else {
      pendientes.push(fragmento);
    }
  });

  return (entrada: Writable) => {
    destino = entrada;
    // Si gocryptfs cerró su entrada, el código de salida indica el motivo.
    entrada.on("error", () => {});
    for (const fragmento of pendientes.splice(0)) enviar(fragmento, entrada);
    if (lineaCompleta) entrada.end();
  };
}

function montado(ruta: string): boolean {
  return readFileSync("/proc/self/mountinfo", "utf8").split("\n").some((linea) =>
    linea.split(" ")[4]?.replace(/\\([0-7]{3})/g, (_, octal: string) =>
      String.fromCharCode(Number.parseInt(octal, 8))) === ruta);
}

const AL_LADO = "--sin-red";

async function ip(args: string[]): Promise<void> {
  const hijo = spawn("ip", args, { stdio: "ignore", windowsHide: true });
  await new Promise<void>((resolver, rechazar) => {
    hijo.once("error", rechazar);
    hijo.once("exit", (codigo) => codigo === 0 ? resolver() : rechazar());
  });
}

/**
 * El segundo namespace de red, para los chats sin internet: sólo loopback, sin rutas ni `pasta`, con su relevo al modelo.
 * Es el propio guardián lanzado con `unshare -n`, y vive mientras viva él.
 */
async function sinRed(sock: string, puerto: number) {
  process.stdin.once("end", () => process.exit(0)).resume();
  await ip(["link", "set", "lo", "up"]);
  await relevoAdentro(puerto, sock);
  writeSync(1, "LISTO\n");
}

function abrirSinRed(sock: string, puerto: number): Promise<void> {
  const hijo = spawn("unshare", ["-n", process.execPath, process.argv[1]!, AL_LADO, sock, String(puerto)], {
    stdio: ["pipe", "pipe", "ignore"], windowsHide: true,
  });
  return new Promise((resolver, rechazar) => {
    hijo.once("error", rechazar);
    let salida = "";
    let listo = false;
    // Sin él no se puede seguir: su pid queda anotado en el host y el kernel podría dárselo a un proceso con internet.
    hijo.once("exit", () => listo ? terminar(undefined, "CERRADA") : terminar("red"));
    // Sólo `LISTO` vale: cualquier otra cosa es que la red aislada no quedó armada.
    hijo.stdout.on("data", (trozo: Buffer) => {
      if (listo) return;
      salida += trozo;
      if (salida.startsWith("LISTO\n")) {
        listo = true;
        resolver();
      } else if (!"LISTO\n".startsWith(salida)) terminar("red");
    });
  });
}

async function principal() {
  if (process.argv[2] === AL_LADO) return sinRed(process.argv[3]!, Number(process.argv[4]));
  const [, , cifrado, destino, sock, puertoTexto, sockSinRed] = process.argv;
  if (!cifrado || !destino) terminar("montaje");
  const puerto = Number(puertoTexto);
  if (!sock || !Number.isInteger(puerto) || puerto < 1 || puerto > 65535) terminar("red");

  let montaje: string;
  try {
    montaje = realpathSync(destino);
  } catch {
    terminar("montaje");
  }

  const pasarFrase = pasarPrimeraLinea();
  // El loopback arriba y la LAN cortada antes de que pasta (desde afuera) le dé internet al namespace (red.ts).
  try {
    for (const args of comandosRedAdentro()) await ip(args);
  } catch {
    terminar("red");
  }

  const boveda = spawn("gocryptfs", ["-q", "-fg", resolve(cifrado), montaje], {
    stdio: ["pipe", "ignore", "ignore"],
    windowsHide: true,
  });
  let monto = false;
  boveda.once("error", () => terminar("gocryptfs"));
  boveda.once("exit", (codigo) => {
    if (monto) terminar(undefined, "CERRADA");
    terminar(codigo === 12 ? "frase" : codigo === 10 ? "montaje" : "gocryptfs");
  });
  pasarFrase(boveda.stdin);

  const limite = performance.now() + 10_000;
  try {
    while (!(monto = montado(montaje))) {
      const restante = limite - performance.now();
      if (restante <= 0) terminar("montaje");
      await esperar(Math.min(50, restante));
    }
  } catch {
    terminar("montaje");
  }

  try {
    await relevoAdentro(puerto, sock);
    if (sockSinRed) await abrirSinRed(sockSinRed, puerto);
    writeSync(1, "LISTO\n");
  } catch {
    terminar("red");
  }
}

void principal().catch(() => terminar("gocryptfs"));
