import { spawn, spawnSync, type ChildProcessByStdio } from "node:child_process";
import { accessSync, closeSync, constants, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import type { Readable, Writable } from "node:stream";
import { argvGuardian } from "./lanzador.ts";
import { argvPasta, RESOLV_ENCIERRO } from "./red.ts";
import { relevoAfuera, relevoSinRedAfuera } from "./relevo.ts";
import { abrirArchivoSinEnlaces, borrarSinEnlaces, enCarpetaSinEnlaces } from "./sin-enlaces.ts";

export type Sitio = {
  base: string;
  runtime: string;
  nodo: string;
  guion: string;
  entornoNodo?: Record<string, string>;
  host: string;
  puerto: number;
};

type MotivoCierre = "pedido" | "murio";
type Codigo = "frase" | "montaje" | "red" | "gocryptfs" | "tiempo" | "existe" | "abierta";
type Hijo = ChildProcessByStdio<Writable, Readable, null>;

export type Sesion = {
  pidGuardian: number;
  /** El proceso que sostiene el namespace de red sin internet (guardian.ts): un chat sin internet entra a ése. */
  pidSinRed: number;
  /** `false` si ese pid ya no está en el namespace de red que tenía al abrir (terminó, o el kernel lo reusó). */
  sinRedSigue(): boolean;
  raiz: string;
  montaje: string;
  /** El `resolv.conf` del encierro, fuera de la bóveda. */
  resolv: string;
  cerrar(): Promise<void>;
  alCerrar(fn: (motivo: MotivoCierre) => void): void;
};

export class ErrorBoveda extends Error {
  readonly codigo: Codigo;

  constructor(codigo: Codigo) {
    super(codigo);
    this.name = "ErrorBoveda";
    this.codigo = codigo;
  }
}

const BINARIOS = ["unshare", "nsenter", "prlimit", "bwrap", "gocryptfs", "ip", "pasta"];
const ENTORNO = { PATH: "/usr/bin" };
const basesAbiertas = new Set<string>();
const socketsEnUso = new Set<string>();

export function disponible(): { ok: true } | { ok: false; falta: string[] } {
  if (process.platform !== "linux") return { ok: false, falta: ["linux"] };
  const falta = BINARIOS.filter((binario) => {
    try {
      accessSync(join("/usr/bin", binario), constants.X_OK);
      return false;
    } catch {
      return true;
    }
  });
  if (!falta.includes("unshare")) {
    const prueba = spawnSync("/usr/bin/unshare", ["-Ur", "true"], {
      env: ENTORNO, stdio: "ignore", windowsHide: true, timeout: 5000,
    });
    if (prueba.status !== 0) falta.push("unshare -Ur true");
  }
  return falta.length ? { ok: false, falta } : { ok: true };
}

export function existe({ base }: Sitio): boolean {
  return existsSync(join(base, "cifrado", "gocryptfs.conf"));
}

function validarFrase(frase: string): void {
  if (!frase || /[\r\n]/.test(frase)) throw new ErrorBoveda("frase");
}

function carpeta(ruta: string): void {
  try {
    mkdirSync(ruta, { mode: 0o700 });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST" || !lstatSync(ruta).isDirectory()) throw error;
  }
}

/** Las carpetas de la bóveda que el encierro espera: chats, adjuntos y la config de los dos arneses (claude y dsh). */
export const CARPETAS_BOVEDA = [
  "proyectos", "estado", "estado/hilos", "estado/adjuntos",
  "estado/claude", "estado/claude/skills", "estado/claude/plugins",
  "estado/dsh", "estado/dsh/home", "estado/dsh/puente", "estado/dsh/sesiones", "estado/dsh/xdg",
] as const;

/** Archivos que se crean si faltan (nunca se pisan): los MCP de cada arnés, que el agente edita adentro. */
export const ARCHIVOS_INICIALES: readonly { ruta: string; texto: string }[] = [
  { ruta: "estado/claude/mcp.json", texto: '{ "mcpServers": {} }\n' },
  { ruta: "estado/dsh/mcp.json", texto: "[]\n" },
];

/** Escribe sin seguir un enlace en la última componente: un enlace no puede llevar la escritura afuera. */
function escribirSinEnlace(ruta: string, texto: string, pisar: boolean): void {
  let fd: number;
  try {
    fd = abrirArchivoSinEnlaces(ruta, constants.O_WRONLY | constants.O_CREAT | (pisar ? constants.O_TRUNC : constants.O_EXCL));
  } catch (error) {
    if (!pisar && (error as NodeJS.ErrnoException).code === "EEXIST") return;
    throw error;
  }
  try {
    writeFileSync(fd, texto);
  } finally {
    closeSync(fd);
  }
}

/** Deja en la bóveda montada en `raiz` lo que el encierro espera, sin seguir enlaces del agente. */
export function prepararBoveda(raiz: string): void {
  for (const nombre of CARPETAS_BOVEDA) enCarpetaSinEnlaces(raiz, nombre.split("/"), true, () => {});
  for (const { ruta, texto } of ARCHIVOS_INICIALES) {
    const partes = ruta.split("/");
    const archivo = partes.pop()!;
    enCarpetaSinEnlaces(raiz, partes, false, (carpeta) => escribirSinEnlace(join(carpeta, archivo), texto, false));
  }
  // Hasta 0.3.56 el dictado trabajaba en `estado/dictado`: un corte a mitad pudo dejar ahí el registro de Handy, con texto.
  try {
    enCarpetaSinEnlaces(raiz, ["estado"], false, (estado) => borrarSinEnlaces(join(estado, "dictado")));
  } catch {
    // No poder limpiarlo no deja la bóveda sin abrir.
  }
}

/** Le da internet al namespace del guardián (red.ts). Vuelve cuando pasta terminó de armar la red. */
function darRed(pidGuardian: number): Promise<void> {
  return new Promise((resolver, rechazar) => {
    const hijo = spawn("/usr/bin/pasta", argvPasta(pidGuardian), {
      env: ENTORNO, stdio: "ignore", windowsHide: true, timeout: 15_000, killSignal: "SIGKILL",
    });
    hijo.once("error", () => rechazar(new ErrorBoveda("red")));
    hijo.once("close", (codigo) => codigo === 0 ? resolver() : rechazar(new ErrorBoveda("red")));
  });
}

function correrConFrase(binario: string, args: string[], frases: string[], codigoFrase?: number): Promise<string> {
  return new Promise((resolver, rechazar) => {
    const hijo = spawn("/usr/bin/prlimit", ["--core=1:1", binario, ...args], {
      env: ENTORNO, stdio: ["pipe", "pipe", "ignore"], windowsHide: true,
      timeout: 15_000, killSignal: "SIGKILL",
    });
    let salida = "";
    hijo.stdout.setEncoding("utf8").on("data", (trozo: string) => { salida += trozo; });
    hijo.stdin.on("error", () => {});
    hijo.on("error", () => rechazar(new ErrorBoveda("gocryptfs")));
    hijo.once("close", (codigo) => {
      if (codigo === 0) resolver(salida);
      else rechazar(new ErrorBoveda(codigo === codigoFrase ? "frase" : "gocryptfs"));
    });
    hijo.stdin.end(frases.join("\n") + "\n");
  });
}

function claveEn(salida: string): string | undefined {
  return salida.match(/\b(?:[a-f0-9]{64}|(?:[a-f0-9]{8}-){7}[a-f0-9]{8})\b/i)?.[0].replaceAll("-", "");
}

export async function crear(sitio: Sitio, frase: string): Promise<{ claveRescate: string }> {
  if (process.platform !== "linux") throw new ErrorBoveda("gocryptfs");
  if (existe(sitio)) throw new ErrorBoveda("existe");
  validarFrase(frase);
  let temporal: string | undefined;
  try {
    mkdirSync(sitio.base, { recursive: true, mode: 0o700 });
    carpeta(join(sitio.base, "claro"));
    // Publicar el cifrado recién cuando también se pudo obtener su clave de rescate.
    temporal = mkdtempSync(join(sitio.base, ".cifrado-"));
    const salida = await correrConFrase("/usr/bin/gocryptfs", ["-init", temporal], [frase]);
    const claveRescate = claveEn(salida) ?? claveEn(await correrConFrase(
      "/usr/bin/gocryptfs-xray", ["-dumpmasterkey", join(temporal, "gocryptfs.conf")], [frase],
    ));
    if (!claveRescate) throw new ErrorBoveda("gocryptfs");
    renameSync(temporal, join(sitio.base, "cifrado"));
    temporal = undefined;
    return { claveRescate };
  } catch {
    throw new ErrorBoveda(existe(sitio) ? "existe" : "gocryptfs");
  } finally {
    if (temporal) {
      try {
        rmSync(temporal, { recursive: true, force: true });
      } catch {
        throw new ErrorBoveda("gocryptfs");
      }
    }
  }
}

export async function cambiarFrase(sitio: Sitio, vieja: string, nueva: string): Promise<void> {
  validarFrase(vieja);
  validarFrase(nueva);
  if (process.platform !== "linux" || !existe(sitio)) throw new ErrorBoveda("montaje");
  let base: string;
  try {
    base = realpathSync(sitio.base);
  } catch {
    throw new ErrorBoveda("montaje");
  }
  if (basesAbiertas.has(base)) throw new ErrorBoveda("abierta");
  // Reservar la base para que nadie la abra ni cambie la frase durante la operación.
  basesAbiertas.add(base);
  try {
    await correrConFrase("/usr/bin/gocryptfs", ["-passwd", join(base, "cifrado")], [vieja, nueva], 12);
  } finally {
    basesAbiertas.delete(base);
  }
}

function esperarListo(hijo: Hijo): Promise<void> {
  return new Promise((resolver, rechazar) => {
    const lineas = createInterface({ input: hijo.stdout, terminal: false });
    const reloj = setTimeout(() => terminar("tiempo"), 15_000);

    const sinAviso = () => terminar("montaje");
    function terminar(codigo?: Codigo): void {
      clearTimeout(reloj);
      lineas.off("close", sinAviso);
      lineas.close();
      hijo.stdout.resume();
      if (codigo) rechazar(new ErrorBoveda(codigo));
      else resolver();
    }

    lineas.once("close", sinAviso);
    lineas.on("line", (linea) => {
      if (linea === "LISTO") terminar();
      else {
        const codigo = /^ERROR (frase|montaje|red|gocryptfs)$/.exec(linea)?.[1] as Codigo | undefined;
        if (codigo) terminar(codigo);
      }
    });
  });
}

/** El hijo del guardián que está en otro namespace de red (el de sin internet), o `0`. */
function hijoEnOtraRed(pidGuardian: number): number {
  const deRed = (pid: number) => readlinkSync(`/proc/${pid}/ns/net`);
  const propia = deRed(pidGuardian);
  for (const pid of readFileSync(`/proc/${pidGuardian}/task/${pidGuardian}/children`, "utf8").trim().split(/\s+/).map(Number)) {
    try {
      if (pid > 0 && deRed(pid) !== propia) return pid;
    } catch {
      // Ya terminó.
    }
  }
  return 0;
}

export async function abrir(sitio: Sitio, frase: string): Promise<Sesion> {
  if (process.platform !== "linux") throw new ErrorBoveda("montaje");
  let base: string;
  try {
    base = realpathSync(sitio.base);
  } catch {
    throw new ErrorBoveda("montaje");
  }
  if (basesAbiertas.has(base)) throw new ErrorBoveda("abierta");
  validarFrase(frase);
  basesAbiertas.add(base);

  const cifrado = join(base, "cifrado");
  const montaje = join(base, "claro");
  let sock: string | undefined;
  let relevo: Awaited<ReturnType<typeof relevoAfuera>> | undefined;
  let relevoSinRed: Awaited<ReturnType<typeof relevoSinRedAfuera>> | undefined;

  async function limpiar(): Promise<void> {
    try {
      // Al cerrar el servidor Unix, Node también elimina el archivo del socket.
      await relevo?.cerrar();
      await relevoSinRed?.cerrar();
    } catch {
      throw new ErrorBoveda("red");
    } finally {
      if (sock) socketsEnUso.delete(sock);
      basesAbiertas.delete(base);
    }
  }

  let cerrarGuardian: (() => Promise<void>) | undefined;
  let etapa: Codigo = "red";
  try {
    const runtimeTrama = join(sitio.runtime, "trama");
    mkdirSync(runtimeTrama, { recursive: true, mode: 0o700 });
    const runtimeReal = realpathSync(runtimeTrama);
    const rutaSock = join(runtimeReal, "privado-relevo.sock");
    if (socketsEnUso.has(rutaSock)) throw new ErrorBoveda("abierta");
    sock = rutaSock;
    socketsEnUso.add(sock);
    relevo = await relevoAfuera(sock, sitio.host, sitio.puerto);
    const sockSinRed = join(runtimeReal, "privado-relevo-sinred.sock");
    relevoSinRed = await relevoSinRedAfuera(sockSinRed, sitio.host, sitio.puerto);
    // Fuera de la bóveda: adentro el agente lo podría cambiar por un enlace y bwrap le montaría un archivo del host.
    const resolv = join(runtimeReal, "privado-resolv.conf");
    escribirSinEnlace(resolv, RESOLV_ENCIERRO, true);

    etapa = "montaje";
    if (!lstatSync(montaje).isDirectory()) throw new ErrorBoveda("montaje");
    const g = argvGuardian({ nodo: sitio.nodo, guion: sitio.guion, args: [cifrado, montaje, sock, String(sitio.puerto), sockSinRed] });
    const hijo = spawn("/usr/bin/prlimit", ["--core=1:1", g.cmd, ...g.args], {
      stdio: ["pipe", "pipe", "ignore"], env: { ...ENTORNO, ...sitio.entornoNodo }, windowsHide: true,
    });
    hijo.on("error", () => {});
    hijo.stdin.on("error", () => {});
    let termino = false;
    const fin = new Promise<void>((resolver) => {
      hijo.once("close", () => {
        termino = true;
        resolver();
      });
    });
    let detencion: Promise<void> | undefined;
    function detener(): Promise<void> {
      return detencion ??= (async () => {
        if (termino) return;
        hijo.stdin.end();
        const reloj = setTimeout(() => hijo.kill("SIGKILL"), 3000);
        try {
          await fin;
        } finally {
          clearTimeout(reloj);
        }
      })();
    }
    cerrarGuardian = detener;

    const listo = esperarListo(hijo);
    hijo.stdin.write(frase + "\n");
    await listo;
    const pid = hijo.pid;
    const pidGuardian = Number(readFileSync(`/proc/${pid}/task/${pid}/children`, "utf8").trim().split(/\s+/)[0]);
    if (!Number.isSafeInteger(pidGuardian) || pidGuardian <= 0 || termino) throw new ErrorBoveda("montaje");
    const raiz = `/proc/${pidGuardian}/root${montaje}`;
    prepararBoveda(raiz);

    etapa = "red";
    const pidSinRed = hijoEnOtraRed(pidGuardian);
    if (!pidSinRed) throw new ErrorBoveda("red");
    // `net:[<inodo>]`: identifica al namespace, no al pid.
    const redSinRed = readlinkSync(`/proc/${pidSinRed}/ns/net`);
    await darRed(pidGuardian);

    let motivo: MotivoCierre = "murio";
    const cierre = fin.then(async () => {
      // El aviso de cierre llega aunque falle cerrar el relevo: el guardián ya no está y lo demás ya se limpió.
      await limpiar().catch(() => {});
      return motivo;
    });
    return {
      pidGuardian, pidSinRed, raiz, montaje, resolv,
      sinRedSigue() {
        try {
          return readlinkSync(`/proc/${pidSinRed}/ns/net`) === redSinRed;
        } catch {
          return false;
        }
      },
      async cerrar() {
        if (!termino) motivo = "pedido";
        await detener();
        await cierre;
      },
      alCerrar(fn) {
        void cierre.then(fn).catch(() => {});
      },
    };
  } catch (error) {
    try {
      await cerrarGuardian?.();
    } finally {
      await limpiar();
    }
    throw error instanceof ErrorBoveda ? error : new ErrorBoveda(etapa);
  }
}
