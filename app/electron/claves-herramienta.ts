// ¿Una ruta, un comando o una llamada a una herramienta tocan un archivo de claves? Entonces de su contenido no sale nada a la
// ventana: sólo el nombre. La lista de qué es de claves es la de archivos-secretos.ts; acá se resuelven los enlaces y se parte el comando.
import { existsSync, lstatSync, readlinkSync, realpathSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { clavesMovidas, enLugarSecreto, esSecreto } from "./archivos-secretos.ts";

/** Enlaces y carpetas que se siguen antes de darlo por dudoso. */
const HONDO = 40;
/** Palabras distintas de un comando que se miran; con más, va como de claves. */
const PALABRAS_MAX = 2000;

/** Las claves movidas, releídas de tanto en tanto: esto corre por cada herramienta de un historial. */
let movidasVistas: { a: number; lista: string[] } | null = null;
function movidasDeAhora(): readonly string[] {
  if (!movidasVistas || Date.now() - movidasVistas.a > 5000) movidasVistas = { a: Date.now(), lista: clavesMovidas() };
  return movidasVistas.lista;
}

/** La ruta real, también de lo que todavía no existe: por su carpeta madre y por adónde apunta el enlace. Lanza si no se puede saber. */
function destino(ruta: string, hondo = 0): string {
  if (hondo > HONDO) throw new Error("enlaces");
  try {
    return realpathSync(ruta);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
  }
  let enlace: string | null = null;
  try {
    if (lstatSync(ruta).isSymbolicLink()) enlace = readlinkSync(ruta);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
  }
  const madre = path.dirname(ruta);
  if (enlace !== null) return destino(path.resolve(madre, enlace), hondo + 1);
  return madre === ruta ? ruta : path.join(destino(madre, hondo + 1), path.basename(ruta));
}

const conCasa = (r: string) => r.replace(/^(?:~|\$HOME|\$\{HOME\})(?=[\\/]|$)/, () => os.homedir());

/** ¿De esa ruta no se muestra el contenido? Codex junta varias con coma. Con la duda, no. */
export function rutaDeClaves(ruta: string, movidas: readonly string[] = movidasDeAhora(), cwd: string = os.homedir()): boolean {
  return ruta.split(", ").some((r) => {
    if (esSecreto(r, movidas)) return true;
    try {
      return esSecreto(destino(path.resolve(cwd, conCasa(r))), movidas);
    } catch {
      return true;
    }
  });
}

/** Variables de un programa que se llaman como un archivo. */
const NO_SON_ARCHIVOS = /(?:^|\.)(?:process|import\.meta|Deno|Bun)\.env$/;
/** Palabras sueltas que casi siempre son lo que se busca o se cuenta: cuentan si las lee un programa o si el archivo está. */
const AMBIGUA = /^(?:secret|credential)s?$/i;
const LEEN = /^(?:cat|head|tail|less|more|bat|nl|tac|base64|xxd|od|strings|source|type|gc|Get-Content)$/i;

/** `commit:secrets`: un archivo en un commit, aunque acá no esté. */
const EN_UN_COMMIT = /(?:^|\s)[\w./~^@{}-]+:(?:secret|credential)s?(?=$|[\s"'])/i;

const es = (r: string, que: "isFile" | "isDirectory") => {
  try {
    return statSync(r)[que]();
  } catch {
    return false;
  }
};

/**
 * ¿El comando nombra un archivo de claves (a secas, por un enlace, `HEAD:archivo`, `{a,b}`)? Entonces su salida no se manda. De más
 * antes que de menos, salvo las palabras sueltas que no nombran un archivo.
 */
export function comandoDeClaves(comando: string, movidas: readonly string[] = movidasDeAhora(), cwd: string = os.homedir()): boolean {
  const palabras = comando.split(/[\s;&|<>()=`"':,{}@]+/).filter(Boolean);
  // También desde las carpetas a las que el comando se muda.
  const carpetas = [cwd, ...palabras.flatMap((p, i) => (palabras[i - 1] === "cd" ? [path.resolve(cwd, conCasa(p))] : [])).slice(0, 4)];
  if (EN_UN_COMMIT.test(comando)) return true;
  const vistas = new Set<string>();
  let programa = "";
  for (const cruda of palabras) {
    const p = cruda.replace(/[*?]+$/, "");
    // Una bandera, o el resto de una URL (`http://…` queda partido en `//…`).
    if (!p || p.startsWith("-") || p.startsWith("//") || NO_SON_ARCHIVOS.test(p)) continue;
    const lee = LEEN.test(programa);
    programa = cruda;
    if (AMBIGUA.test(p)) {
      if (lee || carpetas.some((c) => es(path.resolve(c, p), "isFile"))) return true;
      continue;
    }
    if (vistas.has(p)) continue;
    vistas.add(p);
    if (vistas.size > PALABRAS_MAX) return true;
    const esta = carpetas.map((c) => path.resolve(c, conCasa(p))).find((r) => existsSync(r));
    // Una carpeta cuenta por dónde está, no por cómo se llama: `src/secrets/` es código.
    if (esta && es(esta, "isDirectory")) {
      if (enLugarSecreto(esta, movidas)) return true;
    } else if (esSecreto(p, movidas) || (esta && rutaDeClaves(esta, movidas))) return true;
  }
  return false;
}

/** ¿Esa llamada escribe o lee un archivo de claves? */
export function herramientaDeClaves(nombre: string, entrada: Record<string, unknown>): boolean {
  if (nombre === "Bash" || nombre === "PowerShell") return typeof entrada.command === "string" && comandoDeClaves(entrada.command);
  if (nombre === "Glob" || nombre === "LS") return false;
  const ruta = entrada.file_path ?? entrada.notebook_path ?? (nombre === "Grep" ? entrada.path : undefined);
  return typeof ruta === "string" && rutaDeClaves(ruta);
}
