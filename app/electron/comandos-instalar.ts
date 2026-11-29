// Los comandos de Trama (`pa`, `tablero`, `trama-estado`…) en una instalación por AppImage, sin pasos a mano. La AppImage trae en
// `resources/comandos/` la app compilada, el motor y un node propio (electron-builder.yml, scripts/node-linux.mjs); el primer arranque
// (ventana o motor), y cada cambio de versión, los copia a `~/.local/share/trama/comandos/<versión>/` (el AppImage se monta en una
// carpeta que desaparece: no se puede enlazar adentro) y deja en `~/.local/bin` un lanzador por comando. Un `pa` o `tablero` que no
// escribió esto (incluido el enlace de `instalar-producto.sh`) no se toca. En Windows lo hace la carcasa (windows/src/pasos-nativo.js,
// paso «sistema»); en un checkout o con `instalar-producto.sh` no hay `app.asar` y esto no hace nada.
// Sin Electron: tests/comandos-instalar.test.ts.
import { chmodSync, copyFileSync, cpSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { registroProyectos } from "./rutas.ts";

type Env = Record<string, string | undefined>;

/** Lo que distingue a un lanzador nuestro: sólo esos se reescriben. */
export const MARCA_COMANDO = "# trama-comando-appimage";
export const COMANDOS = ["pa", "tablero", "trama-estado", "reparto", "cuentas", "workers", "proyecto-ruta"];

export type AvisoPath = { linea: string; archivo: string | null };
export type Instalacion = {
  version: string;
  /** Lanzadores escritos en esta corrida. */
  escritos: string[];
  /** Comandos que ya había y no son de este instalador: quedan como estaban. */
  ajenos: string[];
  /** Si `~/.local/bin` no está en el PATH: qué agregar y dónde. */
  faltaPath: AvisoPath | null;
};

export type Opciones = {
  /** `resources/comandos` de la AppImage. */
  recursos: string;
  home: string;
  env: Env;
};

const comillas = (s: string) => `'${s.replaceAll("'", `'\\''`)}'`;

const baseDe = (home: string) => path.join(home, ".local", "share", "trama", "comandos");
const binDe = (home: string) => path.join(home, ".local", "bin");

/** `resources/comandos`, si `desde` (la carpeta del módulo) está dentro de un `app.asar` que lo trae; `null` en un checkout. */
export function recursosDe(desde: string): string | null {
  const i = desde.indexOf(`${path.sep}app.asar${path.sep}`);
  if (i < 0) return null;
  const r = path.join(desde.slice(0, i), "comandos");
  return existsSync(r) ? r : null;
}

export function faltaEnPath(home: string, env: Env): AvisoPath | null {
  const bin = binDe(home);
  if ((env.PATH ?? "").split(":").some((d) => d && path.resolve(d) === bin)) return null;
  const shell = path.basename(env.SHELL ?? "");
  if (shell === "fish") return { linea: "fish_add_path ~/.local/bin", archivo: null };
  return { linea: 'export PATH="$HOME/.local/bin:$PATH"', archivo: shell === "zsh" ? "~/.zshrc" : "~/.bashrc" };
}

/** Arma `destino` al costado y lo renombra de una: la ventana y el motor pueden instalar a la vez. */
function publicar(destino: string, llenar: (tmp: string) => void): void {
  const marca = path.join(destino, ".listo");
  if (existsSync(marca)) return;
  const tmp = `${destino}.tmp-${process.pid}`;
  rmSync(tmp, { recursive: true, force: true });
  mkdirSync(tmp, { recursive: true });
  try {
    llenar(tmp);
    writeFileSync(path.join(tmp, ".listo"), "");
    if (!existsSync(marca)) {
      rmSync(destino, { recursive: true, force: true });
      renameSync(tmp, destino);
    }
  } catch (e) {
    if (!existsSync(marca)) throw e;
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

/** Deja la carpeta en uso y la anterior más nueva (puede haber workers corriendo desde ella); el resto se borra. */
function podar(base: string, actual: string, prefijo: RegExp): void {
  const otras = readdirSync(base)
    .filter((n) => prefijo.test(n) && n !== actual && !n.includes(".tmp-"))
    .map((n) => ({ n, t: statSync(path.join(base, n)).mtimeMs }))
    .sort((a, b) => b.t - a.t);
  for (const { n } of otras.slice(1)) rmSync(path.join(base, n), { recursive: true, force: true });
}

/** ¿Se puede escribir el lanzador en `ruta`? Sólo si no hay nada, es nuestro, o es un enlace roto a un motor que ya no está. */
function sePuede(ruta: string, nombre: string): boolean {
  let s;
  try {
    s = lstatSync(ruta);
  } catch {
    return true;
  }
  if (s.isSymbolicLink()) return !existsSync(ruta) && readlinkSync(ruta).endsWith(`/motor/bin/${nombre}`);
  return s.isFile() && readFileSync(ruta, "utf8").includes(MARCA_COMANDO);
}

export function instalarComandos(o: Opciones): Instalacion {
  const version = String(JSON.parse(readFileSync(path.join(o.recursos, "app", "package.json"), "utf8")).version);
  const versionNode = readFileSync(path.join(o.recursos, "node", "VERSION"), "utf8").trim();
  if (!/^[\w.+-]+$/.test(version) || !/^[\w.+-]+$/.test(versionNode)) throw new Error(`versión rara en ${o.recursos}`);
  const base = baseDe(o.home);
  mkdirSync(base, { recursive: true });

  const dirNode = path.join(base, `node-${versionNode}`);
  publicar(dirNode, (tmp) => {
    copyFileSync(path.join(o.recursos, "node", "node"), path.join(tmp, "node"));
    chmodSync(path.join(tmp, "node"), 0o755);
  });
  const destino = path.join(base, version);
  publicar(destino, (tmp) => {
    for (const c of ["app", "motor"]) cpSync(path.join(o.recursos, c), path.join(tmp, c), { recursive: true });
  });

  const bin = binDe(o.home);
  mkdirSync(bin, { recursive: true });
  const escritos: string[] = [];
  const ajenos: string[] = [];
  for (const nombre of COMANDOS) {
    const js = path.join(destino, "app", "dist-electron", "cli", `${nombre}.js`);
    if (!existsSync(js)) continue;
    const ruta = path.join(bin, nombre);
    if (!sePuede(ruta, nombre)) {
      ajenos.push(ruta);
      continue;
    }
    // El node propio va AL FINAL del PATH (los hooks y los guiones del motor llaman a `node`): si hay uno del sistema, gana.
    const texto = [
      "#!/bin/sh",
      `${MARCA_COMANDO}: lo escribe Trama al arrancar y lo reescribe con cada versión.`,
      `PATH="\${PATH:+$PATH:}"${comillas(dirNode)}; export PATH`,
      `exec ${comillas(path.join(dirNode, "node"))} ${comillas(js)} "$@"`,
      "",
    ].join("\n");
    try {
      if (!lstatSync(ruta).isSymbolicLink() && readFileSync(ruta, "utf8") === texto) continue;
    } catch {}
    const tmp = `${ruta}.tmp-${process.pid}`;
    writeFileSync(tmp, texto);
    chmodSync(tmp, 0o755);
    renameSync(tmp, ruta);
    escritos.push(ruta);
  }

  // Sin registry, `pa` no arranca: vacío si falta, como instalar-producto.sh.
  const registro = registroProyectos(o.env, o.home, "linux");
  if (!existsSync(registro)) {
    mkdirSync(path.dirname(registro), { recursive: true });
    writeFileSync(registro, '{"projects":[]}\n');
  }

  podar(base, version, /^\d/);
  podar(base, `node-${versionNode}`, /^node-/);
  return { version, escritos, ajenos, faltaPath: faltaEnPath(o.home, o.env) };
}

let pendiente: AvisoPath | null = null;
let marcaAviso = "";

/**
 * Lo que corren la ventana y el motor al arrancar: instala (sólo en una AppImage de Linux), suma `~/.local/bin` al PATH de este
 * proceso (así Trama y sus líderes encuentran `pa` aunque la sesión no lo tenga) y deja anotado el aviso del PATH. Nunca tira.
 */
export function prepararComandos(desde: string, anotar: (m: string) => void, o: { env?: Env; home?: string; plat?: NodeJS.Platform } = {}): Instalacion | null {
  const env = o.env ?? process.env;
  const recursos = recursosDe(desde);
  if ((o.plat ?? process.platform) !== "linux" || !recursos) return null;
  const home = o.home ?? env.HOME ?? os.homedir();
  try {
    const r = instalarComandos({ recursos, home, env });
    for (const a of r.ajenos) anotar(`no toco ${a}: no lo puso Trama al arrancar`);
    if (r.faltaPath) {
      anotar(`${binDe(home)} no está en el PATH: agregá ${r.faltaPath.linea}`);
      pendiente = r.faltaPath;
      marcaAviso = path.join(baseDe(home), "aviso-path-visto");
      env.PATH = [env.PATH, binDe(home)].filter(Boolean).join(":");
    }
    return r;
  } catch (e) {
    anotar(`no pude instalar los comandos: ${(e as Error).message}`);
    return null;
  }
}

/** El aviso del PATH, una sola vez en la vida de la instalación: al leerlo queda anotado como visto. */
export function leerAvisoPath(): AvisoPath | null {
  const a = pendiente;
  if (!a || existsSync(marcaAviso)) return null;
  try {
    writeFileSync(marcaAviso, "");
  } catch {}
  return a;
}
