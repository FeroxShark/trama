// Privado en la ventana de Linux: registra en ipcMain los canales `privado:*` (la lista está en canales/contrato.ts)
// contra el manejador de electron/privado/manejadores.ts y le da sus dependencias de verdad: la bóveda, el relevo, el
// guardián, el modelo local, la pantalla (Hyprland) y el aviso a la ventana. Acá sí se importa `electron`; lo puro va
// exportado y lo prueba tests/privado-canales.test.ts con Electron reemplazado. En otra plataforma no hay Privado:
// la página recibe «no disponible».
import { app, BrowserWindow, clipboard, ipcMain, type IpcMainInvokeEvent, type WebContents } from "electron";
import { execFile } from "node:child_process";
import { accessSync, constants, existsSync, lstatSync, readFileSync, readlinkSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, posix } from "node:path";
import { CANALES } from "./canales/contrato.ts";
import { resolverClaude } from "./binario.ts";
import { resolverDsh } from "./dsh.ts";
import { recursosDe } from "./comandos-instalar.ts";
import { depsModeloDeVerdad, elegirModeloPrivado, ErrorModelo, infoModeloPrivado, modeloPrivado, opcionesModeloPrivado, pararModeloPrivado, puedePrecargar, puertoLoopback, saludModelo, type DepsModelo, type DepsSeleccion } from "./privado-modelo.ts";
import { log } from "./log.ts";
import { configTrama } from "./rutas.ts";
import { MODELO_TURBO } from "./dictado-modelos.ts";
import { idiomaGuardado, leerPreferencias } from "./preferencias.ts";
import { limpiarDictados, transcribirPrivado } from "./privado-dictado.ts";
import { moonlightConectado } from "./cli/pa/otros-motores.ts";
import { secretoEn } from "./cli/pa/motores/privacidad.ts";
import * as boveda from "./privado/boveda.ts";
import type { Sitio } from "./privado/boveda.ts";
import { crearBloqueo } from "./privado/bloqueo.ts";
import { crearManejadores, type Deps } from "./privado/manejadores.ts";
import { entraAlEncierro, type CarpetasDsh, type FaltaDsh, type McpConsulta, type RutaSistema } from "./privado/lanzador.ts";
import { crearPrivado } from "./privado/sesion.ts";
import { mostrar as mostrarPantalla, ocultar as ocultarPantalla, type Deps as DepsPantalla } from "./privado/pantalla.ts";

const DEFECTOS = { bloqueoMin: 15, pantallaNegra: true, local: null };

function falta() {
  return { ok: false, error: "falta" } as const;
}

/** Lo que contesta fuera de Linux: el estado (no disponible) y los ajustes por defecto; el resto, `falta`. */
export function respuestaSinLinux(canal: string): unknown {
  if (canal === "privado:estado") {
    return { disponible: false, falta: ["linux"], existe: false, abierta: false, pantalla: null, bloqueoMin: 15 };
  }
  if (canal === "privado:ajustes") return { ...DEFECTOS };
  if (canal === "privado:modelo-info") return { opciones: [], elegido: null, nombre: null, estado: "apagado", ctx: null, usados: null };
  return falta();
}

/** El pedido sale del marco principal de una de las ventanas de Trama, no de un iframe ni de otra página. */
export function esPedidoDeVentana(
  e: { sender: { mainFrame?: unknown }; senderFrame?: unknown },
  ventanas: readonly unknown[],
): boolean {
  const marco = e.senderFrame;
  return marco !== undefined && marco !== null && marco === e.sender.mainFrame && ventanas.includes(e.sender);
}

/**
 * La bóveda: `base` = `<XDG_DATA_HOME o ~/.local/share>/trama/boveda`; `runtime` = `XDG_RUNTIME_DIR` tal cual (la bóveda
 * y la pantalla le agregan `trama`). Usa `posix`: Privado es sólo Linux y los tests corren también en Windows.
 */
export function sitioDe(env: NodeJS.ProcessEnv, home: string, x: { puerto: number; guion: string; nodo: string }): Sitio {
  return {
    base: posix.join(env.XDG_DATA_HOME || posix.join(home, ".local", "share"), "trama", "boveda"),
    runtime: env.XDG_RUNTIME_DIR ?? "",
    nodo: x.nodo,
    guion: x.guion,
    entornoNodo: { ELECTRON_RUN_AS_NODE: "1" },
    host: "127.0.0.1",
    puerto: x.puerto,
  };
}

/** El puerto del modelo que usaría Privado. Si falta la URL, rige `HILOS_LLAMA_URL` o 127.0.0.1:8080. */
export function puertoDe(env: NodeJS.ProcessEnv, local: string | null, deps: DepsSeleccion): number {
  const url = elegirModeloPrivado(local, deps)?.local.url || env.HILOS_LLAMA_URL || "http://127.0.0.1:8080";
  return puertoLoopback(url) ?? 8080;
}

/** El `local` de `privado.json`, igual que lo lee el manejador: un texto sin blancos, o `null` (ausente, roto o vacío). */
export function localDeAjustes(texto: string | null): string | null {
  try {
    const j = JSON.parse(texto ?? "") as unknown;
    const local = j && typeof j === "object" && "local" in j ? j.local : null;
    return typeof local === "string" && local.trim() ? local : null;
  } catch {
    return null;
  }
}

/** Las rutas del sistema que el encierro ve: un enlace (con su destino) o una carpeta; las que faltan se omiten. */
export function sistemaDe(
  lstat: (ruta: string) => { isSymbolicLink(): boolean; isDirectory(): boolean },
  leerEnlace: (ruta: string) => string,
): RutaSistema[] {
  const salida: RutaSistema[] = [];
  for (const ruta of ["/lib", "/lib64", "/bin", "/sbin"] as const) {
    try {
      const st = lstat(ruta);
      if (st.isSymbolicLink()) salida.push({ ruta, enlace: leerEnlace(ruta) });
      else if (st.isDirectory()) salida.push({ ruta, enlace: null });
    } catch {
      // No existe o no se puede mirar: esa ruta no entra en el encierro.
    }
  }
  return salida;
}

/** Quien llama a un `privado:*` tiene que ser una de las ventanas vivas (ni un iframe ni otra página). */
function ventanasVivas(): WebContents[] {
  return BrowserWindow.getAllWindows().filter((v) => !v.isDestroyed()).map((v) => v.webContents);
}

type Atender = (...args: unknown[]) => unknown;

/** Anota un canal: si quien llama no es una ventana de Trama, o el manejador tira, la respuesta es `falta`. */
function registrar(canal: string, fn: Atender, alLlegar?: (e: IpcMainInvokeEvent) => void): void {
  ipcMain.handle(canal, async (e: IpcMainInvokeEvent, ...args: unknown[]) => {
    if (!esPedidoDeVentana(e, ventanasVivas())) return falta();
    alLlegar?.(e);
    try {
      return await fn(...args);
    } catch {
      return falta();
    }
  });
}

function leerTexto(ruta: string): string | null {
  try {
    return readFileSync(ruta, "utf8");
  } catch {
    return null;
  }
}

/** Ruta absoluta y real del `claude` que se usa (o `null`): un nombre suelto no cuenta. */
function claudeReal(): string | null {
  try {
    const hallado = resolverClaude(process.env, homedir());
    return isAbsolute(hallado) ? realpathSync(hallado) : null;
  } catch {
    return null;
  }
}

/**
 * La `dist-electron` que puede leer el `node` del encierro. Corriendo desde un `app.asar` es la copia de la app que queda
 * afuera: la que dejó comandos-instalar.ts en `~/.local/share/trama/comandos/<versión>/` o, si no está, la de
 * `resources/comandos/app` (en la AppImage esta última está montada en /tmp y no entra al encierro). `null` si no hay.
 */
function distParaDsh(dist: string, home: string): string | null {
  const sirve = (d: string) => existsSync(join(d, "dsh-puente.js")) && existsSync(join(d, "..", "package.json")) && entraAlEncierro(realpathSync(d));
  if (!/\.asar(\/|$)/.test(dist)) return existsSync(join(dist, "dsh-puente.js")) ? realpathSync(dist) : null;
  const recursos = recursosDe(dist);
  if (!recursos) return null;
  const app = join(recursos, "app");
  const version = String(JSON.parse(readFileSync(join(app, "package.json"), "utf8")).version);
  const instalada = join(home, ".local", "share", "trama", "comandos", version);
  const candidatas = [
    // `.listo`: la copia terminó (comandos-instalar.ts la publica entera).
    ...(/^[\w.+-]+$/.test(version) && existsSync(join(instalada, ".listo")) ? [join(instalada, "app", "dist-electron")] : []),
    join(app, "dist-electron"),
  ];
  const hallada = candidatas.find(sirve);
  return hallada ? realpathSync(hallada) : null;
}

/** Ruta real del primer `node` del PATH que puede entrar al encierro, o `null`. */
function nodoDelPath(env: NodeJS.ProcessEnv): string | null {
  for (const d of (env.PATH ?? "").split(":")) {
    if (!isAbsolute(d)) continue;
    try {
      const real = realpathSync(join(d, "node"));
      accessSync(real, constants.X_OK);
      // Un nombre que no es `node` es un intermediario (volta y compañía): adentro no anda.
      if (/\/node$/.test(real) && entraAlEncierro(real)) return real;
    } catch {
      // No está en esta carpeta.
    }
  }
  return null;
}

/**
 * Lo que un chat de dsh necesita del host: la carpeta real del paquete `@deepseek-ai/dsh` (con sus dependencias adentro,
 * como la deja `npm i -g`), la `dist-electron` de la app y, si no está en `/usr/bin/node`, el `node` del PATH. Si algo no
 * está, dice cuál (`dsh`, `node` o `app`) para que la ventana lo pueda contar.
 */
export function carpetasDsh(env: NodeJS.ProcessEnv, home: string, dist: string = import.meta.dirname, nodoSistema = "/usr/bin/node"): CarpetasDsh | FaltaDsh {
  let paquete: string;
  try {
    const bin = resolverDsh(env, home);
    if (!isAbsolute(bin)) return { falta: "dsh" };
    paquete = dirname(dirname(realpathSync(bin)));
    if (JSON.parse(readFileSync(join(paquete, "package.json"), "utf8")).name !== "@deepseek-ai/dsh") return { falta: "dsh" };
  } catch {
    return { falta: "dsh" };
  }
  const nodo = existsSync(nodoSistema) ? undefined : nodoDelPath(env);
  if (nodo === null) return { falta: "node" };
  try {
    const app = distParaDsh(dist, home);
    return app ? { paquete, dist: app, ...(nodo ? { nodo } : {}) } : { falta: "app" };
  } catch {
    return { falta: "app" };
  }
}

/**
 * El MCP de «Consultar a Claude» que puede entrar al encierro: el de la misma `dist-electron` que usa dsh y, si no está en
 * `/usr/bin/node`, el `node` del PATH. `null` si falta alguno: la función no se ofrece.
 */
export function mcpDeConsulta(env: NodeJS.ProcessEnv, home: string, dist: string = import.meta.dirname, nodoSistema = "/usr/bin/node"): McpConsulta | null {
  try {
    const app = distParaDsh(dist, home);
    const guion = app && join(app, "privado", "delegar-mcp.js");
    if (!guion || !existsSync(guion)) return null;
    const nodo = existsSync(nodoSistema) ? undefined : nodoDelPath(env);
    return nodo === null ? null : { guion, ...(nodo ? { nodo } : {}) };
  } catch {
    return null;
  }
}

/** La nota del chat cuando el bloqueo corta un turno al llegar al tope (va en el hilo, no sale de la bóveda). */
export function textoCorte(esperaba: boolean, idioma = idiomaGuardado()): string {
  if (idioma === "en") {
    return esperaba
      ? "Private locked and this turn was stopped: it was waiting for your answer and reached the 30-minute limit. Send a message to continue."
      : "Private locked and this turn was stopped: it kept running for 30 minutes without you using the window. Send a message to continue.";
  }
  return esperaba
    ? "Privado se bloqueó y este turno se cortó: estuvo esperando tu respuesta y se cumplió el tope de 30 minutos. Mandá un mensaje para seguir."
    : "Privado se bloqueó y este turno se cortó: siguió 30 minutos sin que usaras la ventana. Mandá un mensaje para seguir.";
}

/** Al salir de Trama (`before-quit`): bloquea la bóveda y espera brevemente sólo si queda un `systemctl --user stop` en vuelo. */
export function alSalirConParadas(
  bloquear: () => unknown,
  paradasEnCurso: ReadonlySet<Promise<void>>,
  salir: () => void,
  topeMs = 5000,
): (e?: { preventDefault?: () => void }) => void {
  let tope: NodeJS.Timeout | undefined;
  let vencio = false;
  return (e) => {
    void bloquear();
    if (vencio || !paradasEnCurso.size) return;
    e?.preventDefault?.();
    if (tope) return;
    tope = setTimeout(() => {
      vencio = true;
      salir();
    }, topeMs);
    tope.unref();
    void Promise.allSettled([...paradasEnCurso]).finally(() => {
      clearTimeout(tope);
      tope = undefined;
      if (!vencio) salir();
    });
  };
}

/** Arma los canales `privado:*` en ipcMain. Llamarlo una vez (ventana-canales.ts). */
export function armarCanalesPrivado(modelos?: DepsModelo): void {
  const canales = CANALES.filter(([canal, tipo]) => tipo === "invoke" && canal.startsWith("privado:")).map(([canal]) => canal);
  if (process.platform !== "linux") {
    for (const canal of canales) registrar(canal, () => respuestaSinLinux(canal));
    return;
  }

  const env = process.env;
  const home = homedir();
  const modelosPrivado = modelos ?? depsModeloDeVerdad(env, home);
  const guion = join(import.meta.dirname, "privado", "guardian.js");
  const claude = claudeReal();
  const runtime = env.XDG_RUNTIME_DIR ?? "";
  const rutaAjustes = join(configTrama(env, home), "privado.json");
  // Lo que no cambia con la sesión: si falta, Privado no abre (se dice en `privado:estado`).
  const faltaFija = [
    ...(existsSync(guion) ? [] : ["guardian"]),
    ...(claude ? [] : ["claude"]),
    ...(isAbsolute(runtime) ? [] : ["runtime"]),
  ];
  const soporte = () => {
    const b = boveda.disponible();
    const todas = [...faltaFija, ...(b.ok ? [] : b.falta)];
    return todas.length ? { ok: false as const, falta: todas } : { ok: true as const };
  };
  // Sin soporte, crear, abrir y cambiar la frase no tocan nada: tiran `falta`.
  const conSoporte = <A extends unknown[], R>(hacer: (...a: A) => Promise<R>) => async (...a: A): Promise<R> => {
    if (!soporte().ok) throw { codigo: "falta" };
    return hacer(...a);
  };

  // El puerto se lee de nuevo en cada uso: un cambio del modelo local en Ajustes rige sin reiniciar.
  const sitio = (): Sitio => sitioDe(env, home, {
    puerto: puertoDe(env, localDeAjustes(leerTexto(rutaAjustes)), modelosPrivado),
    guion,
    nodo: process.execPath,
  });

  const pantalla: DepsPantalla = {
    ejecutar: (cmd, args) => new Promise((ok, mal) => {
      execFile(cmd, args, { windowsHide: true, timeout: 5000, maxBuffer: 1024 * 1024 }, (error, salida) => (error ? mal(error) : ok(String(salida))));
    }),
    runtime,
    pid: process.pid,
    hyprland: !!env.HYPRLAND_INSTANCE_SIGNATURE,
    moonlight: async () => (await moonlightConectado({ env, home, plat: "linux" })) === true,
  };

  // La ventana que hizo el último `privado:abrir`: sólo a ella van los eventos de la bóveda.
  let emisor: WebContents | null = null;

  // El relevo de la bóveda queda atado al puerto con que se abrió: un modelo que sirve en otro puerto no le llega.
  let puertoAbierto = 0;
  const abrir: typeof boveda.abrir = async (s, frase) => {
    const sesion = await boveda.abrir(s, frase);
    puertoAbierto = s.puerto;
    return sesion;
  };

  // Paradas de modelo en vuelo: al cerrar Trama se les da un margen corto para que `systemctl --user stop` salga.
  const paradasEnCurso = new Set<Promise<void>>();
  const pararModelo = (unit: string) => {
    const p = pararModeloPrivado(unit, modelosPrivado, (error) => {
      log.escribir("aviso", "privado", `no se pudo parar ${unit}: ${error instanceof Error ? error.message : String(error)}`);
    }).finally(() => {
      paradasEnCurso.delete(p);
    });
    paradasEnCurso.add(p);
    return p;
  };

  const deps: Deps = {
    get sitio() {
      return sitio();
    },
    rutaAjustes,
    uid: process.getuid?.() ?? 0,
    gid: process.getgid?.() ?? 0,
    claude: claude ?? "",
    sistema: sistemaDe(lstatSync, readlinkSync),
    dsh: () => carpetasDsh(env, home),
    consulta: { runtime, env, detector: secretoEn, mcp: () => mcpDeConsulta(env, home) },
    modelo: async (local, alArrancar) => {
      const m = await modeloPrivado(local, modelosPrivado, { alArrancar });
      // El encierro sólo llega al relevo del puerto del sitio: otro puerto no sirve.
      if (puertoLoopback(m.url) !== puertoAbierto) throw new ErrorModelo("modelo");
      return m;
    },
    pararModelo,
    precargar: (local) => puedePrecargar(local, modelosPrivado),
    salud: (url) => saludModelo(url, modelosPrivado),
    modeloInfo: (consulta) => infoModeloPrivado(consulta.local, modelosPrivado, consulta),
    pantalla: {
      // Sin negro, la persona lo eligió: se marca la bandera y la vista avisa que no se oscureció.
      mostrar: (negra) => mostrarPantalla(pantalla, negra),
      ocultar: () => ocultarPantalla(pantalla),
    },
    // En Electron 44 la selección PRIMARY vive en `clipboard.selection`.
    limpiarSeleccion: () => clipboard.selection?.clear(),
    emitir: (e) => {
      if (emisor && !emisor.isDestroyed()) emisor.send("privado:evento", e);
    },
    // El modelo es el de Ajustes del dictado normal (preferencias.json); sin elegir, Turbo si Handy lo tiene bajado.
    transcribir: async (wav) => transcribirPrivado(wav, { runtime, modelo: (await leerPreferencias()).dictadoModelo, porDefecto: MODELO_TURBO }),
    limpiarDictado: () => limpiarDictados(runtime),
    textoCorte: (esperaba) => textoCorte(esperaba),
    partes: {
      disponible: soporte,
      existe: boveda.existe,
      crear: conSoporte(boveda.crear),
      abrir: conSoporte(abrir),
      cambiarFrase: conSoporte(boveda.cambiarFrase),
      crearPrivado,
      crearBloqueo,
    },
  };

  const manejadores = crearManejadores(deps);
  for (const canal of Object.keys(manejadores) as (keyof typeof manejadores & string)[]) {
    if (!canal.startsWith("privado:")) continue;
    const fn: Atender = canal === "privado:ajustes"
      ? () => ({ ...manejadores[canal](), locales: opcionesModeloPrivado(modelosPrivado) })
      : manejadores[canal] as unknown as Atender;
    registrar(canal, fn, canal === "privado:abrir" ? (e) => { emisor = e.sender; } : undefined);
  }

  // Volver a la ventana (por ejemplo, desde Moonlight) mira de nuevo sin esperar al reloj.
  app.on("browser-window-focus", () => {
    void manejadores.revisarPantalla();
  });

  // Salir de Trama con la bóveda abierta la cierra ya (el guardián muere con su stdin y el montaje es del namespace)
  // y espera brevemente a que `systemctl --user stop` pare el modelo si lo arrancó Privado.
  app.on("before-quit", alSalirConParadas(() => manejadores["privado:bloquear"](), paradasEnCurso, () => app.quit()));
}
