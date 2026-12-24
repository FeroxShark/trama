// El aviso de "hay una versión nueva" de un CLI (Claude Code, Antigravity, Codex): la instalada sale de
// `<bin> --version` y la última de lo que diga `cfg.ultima` (npm, el actualizador de agy…); el
// binario por execFile (sin shell) con timeout corto. Se chequea cuando el frontend lo pide por
// primera vez (al abrir) y después cada 6 h; a la fuente de la última no se le vuelve a preguntar
// si contestó hace menos de 6 h (el archivo `cfg.archivo` en el estado de la app). Si algo falla
// (sin red), silencio: queda lo último que se supo. Actualizar es un botón: `<bin> <args>` (execFile, sin
// shell) o una terminal (`enTerminal`, kitty) que se espera hasta que el comando termina, para lo que pide contraseña
// (paru). Los usos: electron/actualizacion.ts (claude) y electron/actualizacion-agy.ts (agy, en terminal).
//   HILOS_TERMINAL  la terminal de Actualizar en terminal (en la prueba, un falso). Si no, $TERMINAL o la primera que haya.
import { execFile, spawn, type ExecFileException, type ExecFileOptions } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { escribirAtomico } from "./pa.js";
import { textoT } from "./errores.js";
import { avisoDe, CADA_MS, comparar, desdeArchivo, hayQueConsultar, normal, type Aviso, type Chequeo } from "./version.js";
import { log, silencio } from "./log.js";
import { esWindows, delimitadorDe, plataformaActual } from "./rutas.ts";
import { clavePath, paraLanzar } from "./binario.ts";
import { envoltorioWindows, resolverTerminal } from "./terminal-lanzar.js";
import { textoConReintento } from "./reintento.ts";

/** Abierta desde el menú de apps la sesión gráfica puede no traer estas carpetas en el PATH (ver binario.ts). En Windows el PATH va con `;` y la clave es `Path`. */
export function entorno(): NodeJS.ProcessEnv {
  const home = os.homedir();
  const plat = plataformaActual();
  const sep = delimitadorDe(plat);
  const clave = clavePath(process.env, plat);
  const extra = [path.join(home, ".local", "bin"), path.join(home, ".npm-global", "bin")];
  const resto = (process.env[clave] ?? "").split(sep).filter((d) => d && !extra.includes(d));
  return { ...process.env, [clave]: [...extra, ...resto].join(sep) };
}

/** `execFile` con `paraLanzar`: un `.cmd` de npm en Windows va por `cmd.exe /d /s /c` (Node no lo lanza directo). */
const execLanzable = (bin: string, args: string[], op: ExecFileOptions, fin: (err: ExecFileException | null, stdout: string | Buffer, stderr: string | Buffer) => void) => {
  const l = paraLanzar(bin, args);
  return execFile(l.file, l.args, { ...op, windowsHide: true, ...(l.verbatim ? { windowsVerbatimArguments: true } : {}) }, fin);
};

/** Lo que imprime el comando, normalizado a "x.y.z"; null si falló o no se entiende. */
export const versionDe = (bin: string, args: string[], timeout: number) =>
  new Promise<string | null>((listo) => {
    execLanzable(bin, args, { timeout, env: entorno(), maxBuffer: 64 * 1024, windowsHide: true }, (err, stdout) => listo(err ? null : normal(String(stdout))));
  }).catch(() => null);

/** Lo que pasó al apretar Actualizar: la versión que quedó, o el error (corto y entero). */
export type Actualizado = { ok: true; version: string } | { ok: false; error: string };

/** Lo que dio la corrida: `err` si no corrió (no hay terminal), `dijo` lo que contó (o null). */
type Corrida = { err: string | null; dijo: string | null };

/**
 * Abre `<terminal> sh -c <envoltorio> sh <marca> <argv>` y espera a que el comando termine (marca con su rc): con
 * rc distinto de 0 la ventana queda esperando Enter, así se ve el error. Sin terminal (ENOENT) no corre nada y lo dice. `cwd`: dónde corre (en
 * Windows no: ahí corre junto al envoltorio). Texto como clave de `main.*` (electron/errores.ts).
 */
export function enTerminal(argv: string[], env: NodeJS.ProcessEnv, cwd?: string): Promise<Corrida> {
  // HILOS_TERMINAL, $TERMINAL o la primera que haya (terminal-lanzar.ts), cada una con su forma de recibir la orden.
  const elegida = resolverTerminal(process.env);
  if (!elegida) return Promise.resolve({ err: textoT("main.terminalNo", { t: "HILOS_TERMINAL" }), dijo: null });
  const [term, ...bandera] = elegida;
  // Se espera el FIN DEL COMANDO, no el de la ventana: el envoltorio anota su rc en una marca. Con rc 0 la
  // ventana se cierra sola; con rc distinto de 0 espera Enter (y igual se resuelve ya). Sin marca al salir: la cerraron a mano.
  const dir = mkdtempSync(path.join(os.tmpdir(), "trama-act-"));
  const marca = path.join(dir, "rc");
  const envoltorio = 'm=$1; shift; "$@"; rc=$?; echo $rc > "$m.tmp" && mv "$m.tmp" "$m"; [ $rc -eq 0 ] || { printf "\\n[rc=%s] Enter para cerrar " $rc; read _; }';
  return new Promise((listo) => {
    let fin = false;
    let reloj: NodeJS.Timeout | undefined;
    const rcDe = (): number | null => {
      try {
        const n = parseInt(readFileSync(marca, "utf8"), 10);
        return Number.isNaN(n) ? null : n;
      } catch {
        return null;
      }
    };
    const cerrar = (r: Corrida) => {
      if (fin) return;
      fin = true;
      clearInterval(reloj);
      rmSync(dir, { recursive: true, force: true });
      listo(r);
    };
    const mirar = (): boolean => {
      const rc = rcDe();
      if (rc === null) return false;
      const falla = rc === 0 ? null : textoT("main.terminalFallo", { rc: String(rc) });
      cerrar({ err: falla, dijo: falla });
      return true;
    };
    // Windows: el envoltorio es un .cmd (junto a la marca) y se lo nombra relativo con `cwd: dir`/`wt -d` (la ruta del tmp puede llevar espacios).
    // `wt.exe` entrega la orden a la ventana de Windows Terminal y sale al instante: ahí la marca es lo único que avisa, con un tope.
    const win = esWindows();
    const enWt = win && /(^|[\\/])wt(\.exe)?$/i.test(term);
    if (win) writeFileSync(path.join(dir, "ejecutar.cmd"), envoltorioWindows());
    const orden = win ? [...(enWt ? ["-d", dir] : []), "cmd.exe", "/d", "/c", "ejecutar.cmd", ...argv] : ["sh", "-c", envoltorio, "sh", marca, ...argv];
    const p = spawn(term, [...bandera, ...orden], { env, stdio: "ignore", ...(win ? { cwd: dir } : cwd ? { cwd } : {}) });
    p.on("error", () => cerrar({ err: textoT("main.terminalNo", { t: term }), dijo: null }));
    p.on("exit", () => {
      if (mirar()) return;
      if (!enWt) return cerrar({ err: null, dijo: textoT("main.terminalCerro") });
      setTimeout(() => cerrar({ err: null, dijo: textoT("main.terminalCerro") }), 30 * 60 * 1000).unref();
    });
    reloj = setInterval(mirar, 250);
  });
}

type Orden = { args: string[]; bin?: string } | { terminal: string[] };
type AvisoActualizacion = Aviso & { comando?: string };

export type Config = {
  /** Dónde se guarda lo último que se supo. */
  archivo: string;
  /** El binario (`claude`, `agy`). */
  bin: string | (() => string);
  /** Cómo se llama el módulo en el log. */
  nombre: string;
  /** La última versión (x.y.z) o null si no se pudo saber. Sólo se llama si toca (cada 6 h). */
  ultima: () => Promise<string | null>;
  /**
   * Cómo se actualiza: `{ args, bin? }` corre el CLI u otro binario (hasta 5 min); `{ terminal }` abre una terminal
   * y la espera. Si depende de la instalación, se arma al apretar el botón y puede devolver un error.
   */
  actualizar: Orden | ((bin: string) => Orden | { error: string });
  /** El entorno de Actualizar. */
  entornoActualizar: () => NodeJS.ProcessEnv;
  /** Si Actualizar no se puede hacer en esta máquina, el texto que se le muestra a la persona (y no se lanza nada); `null`: se puede. */
  noSePuedeActualizar?: () => string | null;
  /** Si hay que actualizar a mano, la orden que se muestra junto a las versiones. */
  comandoManual?: (bin: string) => string | undefined;
  /** Sin binario no hay aviso (ni se consulta la última): lo que se supo de antes se olvida. */
  olvidarSiFalta?: boolean;
};

export const VERSION_ARCHIVO = 1;

export function crearActualizador(cfg: Config) {
  let estado: Chequeo | null = null;
  let enCurso: Promise<AvisoActualizacion | null> | null = null;
  let armado = false;
  let actualizando: Promise<Actualizado> | null = null;
  let publicado: AvisoActualizacion | null | undefined;
  const oyentes = new Set<(a: AvisoActualizacion | null) => void>();
  const binario = () => typeof cfg.bin === "string" ? cfg.bin : cfg.bin();

  async function cargar(): Promise<Chequeo> {
    if (estado) return estado;
    try {
      estado = desdeArchivo(JSON.parse(await readFile(cfg.archivo, "utf8")), VERSION_ARCHIVO);
    } catch {
      estado = desdeArchivo(null, VERSION_ARCHIVO);
    }
    return estado;
  }

  // Lleva el «Dismiss» de la persona: si no se puede escribir, se reintenta.
  const escribirChequeo = textoConReintento((json) => escribirAtomico(cfg.archivo, json), { fallo: silencio(cfg.nombre) });
  const guardar = (c: Chequeo) => escribirChequeo(JSON.stringify({ version: VERSION_ARCHIVO, ...c })).catch(() => {});
  function armarAviso(c: Chequeo, bin: string): AvisoActualizacion | null {
    const aviso = avisoDe(c);
    if (!aviso) return null;
    const comando = cfg.comandoManual?.(bin);
    return comando ? { ...aviso, comando } : aviso;
  }

  function publicar(aviso: AvisoActualizacion | null, previo?: AvisoActualizacion | null): void {
    const antes = publicado === undefined ? previo : publicado;
    publicado = aviso;
    if (antes?.instalada === aviso?.instalada && antes?.ultima === aviso?.ultima && antes?.comando === aviso?.comando) return;
    for (const f of oyentes) f(aviso);
  }

  /** Un chequeo: la instalada siempre (es local y barata), la última sólo si toca. Nunca rechaza. */
  function chequear(): Promise<AvisoActualizacion | null> {
    enCurso ??= (async () => {
      const c = await cargar();
      const antes = avisoDe(c);
      const sigue: Chequeo = { ...c };
      const bin = binario();
      const leida = await versionDe(bin, ["--version"], 5_000);
      sigue.instalada = leida ?? (cfg.olvidarSiFalta ? null : c.instalada);
      const ahora = Date.now();
      if ((leida || !cfg.olvidarSiFalta) && hayQueConsultar(c.chequeado, ahora)) {
        const ultima = await cfg.ultima().catch(() => null);
        if (ultima) {
          sigue.ultima = ultima;
          sigue.chequeado = ahora;
        }
      }
      // Un Dismiss mientras se esperaba a la fuente no se pisa.
      sigue.descartada = estado?.descartada ?? sigue.descartada;
      if (JSON.stringify(sigue) !== JSON.stringify(estado)) {
        estado = sigue;
        await guardar(sigue);
      }
      const aviso = armarAviso(sigue, bin);
      publicar(aviso, antes);
      return aviso;
    })().finally(() => (enCurso = null));
    return enCurso;
  }

  /** El aviso de ahora (o null). La primera vez arma el chequeo cada 6 h (la app residente). */
  function leerAviso(): Promise<AvisoActualizacion | null> {
    if (!armado) {
      armado = true;
      // Un minuto de más: que a las 6 h el último chequeo ya haya vencido.
      setInterval(() => void chequear(), CADA_MS + 60_000).unref();
    }
    return chequear();
  }

  /** Dismiss: no avisar de esta versión (sí de la próxima). */
  async function descartar(): Promise<void> {
    const c = await cargar();
    if (!c.ultima || c.descartada === c.ultima) return;
    estado = { ...c, descartada: c.ultima };
    await guardar(estado);
    publicar(null, avisoDe(c));
  }

  const alCambiarAviso = (f: (a: AvisoActualizacion | null) => void) => void oyentes.add(f);

  /** Las últimas líneas con algo de lo que dijo el comando (o `null`). */
  const ultimas = (s: string) => s.trim().split("\n").map((l) => l.trim()).filter(Boolean).slice(-6).join("\n") || null;

  /** El motivo en una sola línea: la última que dijo el comando. */
  const ultimaLinea = (s: string | null) => s?.split("\n").at(-1) ?? null;

  /** Corre Actualizar: `{ args }` (execFile) o `{ terminal }` (una ventana que se espera). */
  function correr(a: Orden, bin: string): Promise<Corrida> {
    if ("terminal" in a) return enTerminal(a.terminal, cfg.entornoActualizar());
    return new Promise((listo) =>
      execLanzable(a.bin ?? bin, a.args, { timeout: 5 * 60_000, env: cfg.entornoActualizar(), maxBuffer: 1024 * 1024, windowsHide: true }, (err, stdout, stderr) =>
        listo({
          err: err ? (err.killed ? textoT("main.actTardo") : err.message) : null,
          // Lo de error va último: la línea que se muestra es la última.
          dijo: err?.killed ? null : ultimas(`${String(stdout ?? "")}\n${String(stderr ?? "")}`),
        }),
      ),
    );
  }

  /**
   * Corre Actualizar y espera. Después relee `--version`: si no subió a la última conocida, es un error (con lo que
   * dijo el updater, o la terminal). Si subió, el aviso se va.
   */
  function actualizar(): Promise<Actualizado> {
    const no = cfg.noSePuedeActualizar?.();
    if (no) return Promise.resolve({ ok: false, error: no });
    actualizando ??= (async (): Promise<Actualizado> => {
      const bin = binario();
      const orden = typeof cfg.actualizar === "function" ? cfg.actualizar(bin) : cfg.actualizar;
      if ("error" in orden) return { ok: false, error: orden.error };
      log.escribir("info", cfg.nombre, `actualizar: ${bin}`);
      const { err, dijo } = await correr(orden, bin);
      // Si un chequeo leyó la versión antes de la instalación, se guarda primero.
      await enCurso;
      const version = await versionDe(bin, ["--version"], 5_000);
      const c = await cargar();
      if (version) {
        estado = { ...c, instalada: version };
        await guardar(estado);
        publicar(armarAviso(estado, bin), avisoDe(c));
      }
      // Lo de una terminal ya viene como texto propio; lo de un comando se resume en su última línea.
      const motivo = "terminal" in orden ? dijo : ultimaLinea(dijo);
      const fallo = (error: string): Actualizado => {
        log.escribir("aviso", cfg.nombre, `actualizar falló (${c.instalada} → ${version ?? "?"}): ${dijo ?? err ?? ""}`);
        return { ok: false, error };
      };
      if (!version) return fallo(motivo ?? err ?? `${path.basename(bin)} --version`);
      // Lo que cuenta es lo que quedó: si ya está la última (aunque la terminal o el comando digan otra cosa, o se haya
      // instalado por otro camino), no hubo falla.
      const quedoLaUltima = !!c.ultima && comparar(version, c.ultima) >= 0;
      if (err && !quedoLaUltima) return fallo(motivo ?? err);
      if (c.ultima && comparar(version, c.ultima) < 0) return fallo("terminal" in orden ? (motivo ?? version) : textoT("main.actSinSubir", { v: version, dijo: motivo ?? "-" }));
      log.escribir("info", cfg.nombre, `actualizado a ${version}`);
      return { ok: true, version };
    })().finally(() => (actualizando = null));
    return actualizando;
  }

  return { leerAviso, descartar, alCambiarAviso, actualizar };
}
