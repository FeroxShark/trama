// El socket local del motor (electron/motor.ts): `$XDG_RUNTIME_DIR/trama/motor.sock`, en una carpeta
// 0700 de este usuario. Los mismos pedidos y eventos que trama por red (`crearCanal`, remoto.ts), sin
// los chequeos de Host, Origin ni Tailscale: llegar al socket ya dice que es esta máquina y este usuario. Quién de este usuario (la
// ventana, o `pa` con su MCP) lo dice la llave (llave.ts): sin una buena, 401 en todo.
// Nunca TCP (ni loopback): cualquier proceso de la máquina podría conectarse.
// El socket es también el candado: si conectar anda, ya hay un motor y el nuevo no arranca.
// Sin `electron`: lo prueba tests/local.test.ts.
import { chmodSync, lstatSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { crearCanal, guardarConexiones, negar, type OpcionesCanal } from "./remoto.js";
import { errorT } from "./errores.ts";
import { CABECERA_LLAVE, crearLlaves, SIN_LLAVE, VENTANA_VIEJA, type RolLocal } from "./llave.ts";
import { hayMotor } from "./motor-socket.ts";
import { carpetaMotor, esPipe, esWindows, socketMotor } from "./rutas.ts";

/**
 * La carpeta del socket: la de `XDG_RUNTIME_DIR` (de este usuario, se borra al apagar); sin ella, una en el tmp.
 * `HILOS_LOCAL` la cambia (las pruebas: el motor y la ventana de prueba no ven al motor del usuario).
 * En Windows el "socket" es una named pipe (`socketDe`), y esta carpeta sólo da el nombre.
 */
export const carpetaLocal = (env: NodeJS.ProcessEnv = process.env): string => carpetaMotor(env);
/** Dónde escucha el motor: `<carpeta>/motor.sock`, o en Windows `\\.\pipe\trama-motor-<usuario>` (rutas.ts). */
export const socketDe = (carpeta: string, env: NodeJS.ProcessEnv = process.env) => socketMotor(carpeta, env);

/**
 * Sin `XDG_RUNTIME_DIR` la carpeta cuelga de `/tmp/trama-<uid>`, y /tmp es de todos: si esa carpeta intermedia la creó otro
 * usuario (o es un enlace), podría cambiarnos la de abajo por otra. Se crea 0700 si falta; si existe tiene que ser una
 * carpeta de verdad (no un enlace), nuestra y sin permisos para otros: si no, se rechaza.
 */
function prepararPadreTmp(carpeta: string) {
  const padre = path.dirname(carpeta);
  if (path.dirname(padre) !== os.tmpdir() || !/^trama-\d+$/.test(path.basename(padre))) return;
  try {
    mkdirSync(padre, { mode: 0o700 });
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
  }
  const st = lstatSync(padre);
  if (!st.isDirectory() || st.isSymbolicLink()) throw errorT("main.localNoCarpeta", { v: padre });
  if (typeof process.getuid === "function" && st.uid !== process.getuid()) throw errorT("main.localOtroUsuario", { v: padre });
  if ((st.mode & 0o077) !== 0) chmodSync(padre, 0o700);
}

/** La carpeta, 0700 y de este usuario; si es de otro o es un enlace, no se usa. */
export function prepararCarpeta(carpeta: string) {
  if (!esWindows()) prepararPadreTmp(carpeta);
  mkdirSync(carpeta, { recursive: true, mode: 0o700 });
  if (esWindows()) return; // sin uid ni modos: la carpeta es del perfil del usuario y la pipe se nombra, no se archiva
  const st = lstatSync(carpeta);
  if (!st.isDirectory() || st.isSymbolicLink()) throw errorT("main.localNoCarpeta", { v: carpeta });
  if (typeof process.getuid === "function" && st.uid !== process.getuid()) throw errorT("main.localOtroUsuario", { v: carpeta });
  if ((st.mode & 0o777) !== 0o700) chmodSync(carpeta, 0o700);
}

export { hayMotor };

/** El arranque de un proceso (`/proc/<pid>/stat`, campo 22): con el pid, dice que es éste y no otro que reusó el número. */
export function arranqueDe(pid: number): string | null {
  if (esWindows()) {
    // Sin /proc: no se lee la hora de arranque. El pid vivo es lo que hay (`kill 0` = OpenProcess).
    try {
      process.kill(pid, 0);
      return "win";
    } catch (e) {
      return (e as NodeJS.ErrnoException).code === "EPERM" ? "win" : null;
    }
  }
  try {
    const t = readFileSync(`/proc/${pid}/stat`, "utf8");
    return t.slice(t.lastIndexOf(")") + 2).split(" ")[19] ?? null;
  } catch {
    return null;
  }
}

/**
 * ¿Hay un motor de verdad? `dueno` (`$HILOS_STATE/dueno`, lo escribe motor.ts) nombra un proceso vivo (el
 * mismo pid y el mismo arranque) y el socket contesta. Sin las dos cosas, la ventana corre todo en uno:
 * un socket de otro `HILOS_STATE` (la trama del usuario, vista desde una prueba) no cuenta.
 */
export async function motorVivo(dueno: string, sock: string): Promise<boolean> {
  let j: { version?: unknown; pid?: unknown; procStart?: unknown };
  try {
    j = JSON.parse(readFileSync(dueno, "utf8"));
  } catch {
    return false;
  }
  if (j?.version !== 1 || typeof j.pid !== "number" || !Number.isInteger(j.pid) || j.pid <= 0) return false;
  const arranque = arranqueDe(j.pid);
  if (arranque === null || (j.procStart !== null && j.procStart !== arranque)) return false;
  return hayMotor(sock);
}

export type Local = {
  ruta: string;
  difundir(canal: string, dato: unknown): void;
  /** Cuántas ventanas cliente tienen el flujo de eventos abierto. */
  conectados(): number;
  cerrar(): Promise<void>;
};

/** Un rechazo con el motivo en el mismo JSON que un `/rpc`: el cliente de antes lo muestra tal cual en vez de quedar mudo. */
function rechazar(req: http.IncomingMessage, res: http.ServerResponse, codigo: number, error: string) {
  req.resume();
  res.writeHead(codigo, { "content-type": "application/json", "cache-control": "no-store" });
  res.end(JSON.stringify({ ok: false, error }));
}

/** Cuándo se le repite el aviso a una ventana vieja, después del primero: recién recargada, la página todavía no escucha. Después, cada `REPETIR_MS`. */
const REPETIR_PRONTO_MS = [1000, 3000, 8000];
const REPETIR_MS = 20_000;

/**
 * La ventana de antes de las llaves que no se pudo relanzar sola (una AppImage: el build que ve en su disco es el suyo) vuelve sin
 * `desde`. Con un 401 decía «Reconectando» para siempre. Se le contesta un flujo que sólo trae este aviso, nada del núcleo:
 * `trama:actualizacion` es lo que su página ya sabe mostrar («Trama X instalada. Reiniciá la ventana», con su botón, en su idioma), y
 * `remoto:conexion` en `VENTANA_VIEJA` lo entiende la página nueva cargada en un proceso viejo (src/Conexion.tsx).
 */
function avisarVieja(res: http.ServerResponse, version: string | null) {
  const aviso = [{ c: "remoto:conexion", d: VENTANA_VIEJA }, ...(version ? [{ c: "trama:actualizacion", d: { fase: "hecho", version } }] : [])].map((e) => `data: ${JSON.stringify(e)}\n\n`).join("");
  res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store" });
  // Sin `id`: si se corta, vuelve otra vez sin `desde` y cae acá.
  res.write(`event: hola\ndata: 1\n\n${aviso}`);
  const relojes = [...REPETIR_PRONTO_MS.map((ms) => setTimeout(() => res.write(aviso), ms)), setInterval(() => res.write(aviso), REPETIR_MS)];
  for (const r of relojes) r.unref();
  res.on("close", () => relojes.forEach((r) => clearTimeout(r)));
}

/** Lo que atiende el socket: `llamar` recibe además el rol que dice la llave (nunca llega un pedido sin una). */
export type OpcionesLocal = Omit<OpcionesCanal, "conOrigen" | "llamar"> & {
  llamar(canal: string, args: unknown[], cliente: string, rol: RolLocal): Promise<unknown>;
  carpeta?: string;
  /** La versión de este motor, para decírsela a una ventana vieja. */
  version?: string | null;
};

/**
 * Abre el socket. `null`: ya hay un motor escuchando (quien llama sale con 3). Si quedó el archivo de
 * uno que murió (SIGKILL no lo borra), se lo quita y se escucha.
 */
export async function abrirLocal(o: OpcionesLocal): Promise<Local | null> {
  const carpeta = o.carpeta ?? carpetaLocal();
  prepararCarpeta(carpeta);
  const ruta = socketDe(carpeta);
  const llaves = crearLlaves(carpeta);
  const canal = crearCanal({ ...o, conOrigen: false, llamar: (c, args, cliente, _ip, rol) => o.llamar(c, args, cliente, rol === "ventana" ? "ventana" : "pa") });
  const servidor = http.createServer((req, res) => {
    let url: URL;
    try {
      url = new URL(req.url ?? "/", "http://motor");
    } catch {
      return negar(res, 400);
    }
    const llave = req.headers[CABECERA_LLAVE];
    const rol = llaves.rolDe(llave);
    if (!rol) {
      // La ventana de antes de las llaves, que seguía abierta cuando el motor se actualizó: con el 401 diría "Reconectando" para
      // siempre. `resinc` (y nada más: ni un evento, ni queda anotada) hace que mire el build nuevo y se relance sola.
      if (llave === undefined && req.method === "GET" && url.pathname === "/eventos" && url.searchParams.get("c")) {
        if (!url.searchParams.get("desde")) return avisarVieja(res, o.version ?? null);
        res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store" });
        return void res.end("event: resinc\ndata: 1\n\n");
      }
      return rechazar(req, res, 401, llave ? SIN_LLAVE.otra : SIN_LLAVE.falta);
    }
    if (url.pathname === "/rpc") return void canal.rpc(req, res, undefined, undefined, rol).catch(() => negar(res, 500));
    if (url.pathname === "/eventos" && req.method === "GET") return rol === "ventana" ? canal.eventos(req, res, url) : rechazar(req, res, 403, "los eventos son sólo de la ventana de Trama");
    negar(res, 404);
  });
  guardarConexiones(servidor);
  const escuchar = () =>
    new Promise<void>((ok, mal) => {
      servidor.once("error", mal);
      servidor.listen(ruta, () => {
        servidor.off("error", mal);
        // Acá y no después: el socket ya es nuestro y todavía no se atendió a nadie.
        try {
          llaves.guardar();
          ok();
        } catch (e) {
          mal(e);
        }
      });
    });
  try {
    await escuchar();
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "EADDRINUSE") throw e;
    if (await hayMotor(ruta)) return null;
    if (!esPipe(ruta)) rmSync(ruta, { force: true });
    await escuchar();
  }
  // La carpeta ya es 0700; el socket, por las dudas, también sólo del dueño. (Una pipe de Windows no tiene modo.)
  if (!esPipe(ruta)) chmodSync(ruta, 0o600);
  return {
    ruta,
    difundir: canal.difundir,
    conectados: canal.conectados,
    // Los `write` de http quedan "corked" hasta el próximo tick: sin esta pausa, lo último que se difundió (el "saliendo"
    // del cartel del build nuevo) se perdía al cerrar las conexiones, y la ventana no se enteraba de que el motor se iba.
    cerrar: async () => {
      await new Promise((ok) => setTimeout(ok, 50));
      // Antes de soltar el socket: el motor que sigue escribe las suyas apenas lo toma.
      llaves.borrar();
      await new Promise<void>((ok) => {
        servidor.close(() => ok());
        servidor.closeAllConnections();
        if (!esPipe(ruta)) rmSync(ruta, { force: true });
      });
    },
  };
}
