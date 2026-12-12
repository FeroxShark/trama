// El aviso de Codex CLI sale del registro de npm y de `codex --version`.
// `codex update` usaría el prefijo global por defecto de npm, que puede ser de root.
// Se actualiza con el prefijo de la instalación encontrada, sin abrir una terminal.
import { accessSync, constants, existsSync, mkdtempSync, readFileSync, realpathSync, rmdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { crearActualizador, entorno } from "./actualizador.js";
import { destinoShimNpm, resolverCodex, resolverNpm } from "./binario.ts";
import { textoT } from "./errores.js";
import { ESTADO } from "./pa.js";
import { esWindows } from "./rutas.ts";
import { normal } from "./version.js";

const PAQUETE = "@openai/codex@latest";
const REGISTRO = "https://registry.npmjs.org/@openai/codex/latest";
const binario = () => resolverCodex(process.env, os.homedir());

async function ultimaCodex(): Promise<string | null> {
  const r = await fetch(process.env.HILOS_CODEX_REGISTRO ?? REGISTRO, { signal: AbortSignal.timeout(15_000) });
  if (!r.ok) return null;
  const dato = (await r.json()) as { version?: unknown } | null;
  return normal(dato?.version);
}

/** En Unix el enlace apunta al JS de npm. En Windows, `codex.cmd` apunta al JS desde el prefijo. */
function instalacionNpm(bin: string): { prefijo: string; ambito: string } | null {
  const win = esWindows();
  try {
    let destino = bin;
    if (win) {
      if (!/\.cmd$/i.test(bin)) return null;
      const shim = destinoShimNpm(bin, (f) => readFileSync(f, "utf8"));
      if (!shim?.conNode) return null;
      destino = path.resolve(path.dirname(bin), shim.destino);
    }
    destino = realpathSync(destino);
    const ambito = path.resolve(destino, "../../..");
    const modulos = path.dirname(ambito);
    const prefijo = path.resolve(modulos, win ? ".." : "../..");
    const esperado = path.join(prefijo, ...(win ? [] : ["lib"]), "node_modules", "@openai", "codex", "bin", "codex.js");
    if (path.relative(esperado, destino)) return null;
    if (win && path.relative(prefijo, realpathSync(path.dirname(bin)))) return null;
    return { prefijo, ambito };
  } catch {
    return null;
  }
}

function escribible(dir: string): boolean {
  try {
    // En Windows accessSync no comprueba la ACL: se prueba con una carpeta vacía y se la borra.
    if (esWindows()) rmdirSync(mkdtempSync(path.join(dir, ".trama-")));
    else accessSync(dir, constants.W_OK | constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function planDe(bin: string): { bin: string; args: string[] } | { comando: string } {
  const win = esWindows();
  const instalacion = instalacionNpm(bin);
  const args = ["install", "-g"];
  if (instalacion) {
    const { prefijo, ambito } = instalacion;
    const binarios = path.join(prefijo, "bin");
    args.push("--prefix", prefijo, PAQUETE);
    if (escribible(prefijo) && escribible(ambito) && (win || !existsSync(binarios) || escribible(binarios))) {
      const npm = process.env.HILOS_NPM ?? resolverNpm("npm", entorno(), os.homedir(), []);
      if (npm !== "npm") return { bin: npm, args };
    }
  }
  // El comando manual se pega en PowerShell o en la terminal de Unix.
  const citar = (s: string) => win ? `'${s.replaceAll("'", "''")}'` : `'${s.replaceAll("'", "'\\''")}'`;
  const prefijo = instalacion ? ` --prefix ${citar(instalacion.prefijo)}` : "";
  return { comando: `${win ? "npm.cmd" : "npm"} install -g${prefijo} ${win ? citar(PAQUETE) : PAQUETE}` };
}

const codex = crearActualizador({
  archivo: path.join(ESTADO, "codex-version.json"),
  bin: binario,
  nombre: "actualizacion-codex",
  ultima: ultimaCodex,
  actualizar: (bin) => {
    const plan = planDe(bin);
    return "comando" in plan ? { error: textoT("main.codexActualizacionManual") } : plan;
  },
  comandoManual: (bin) => {
    const plan = planDe(bin);
    return "comando" in plan ? plan.comando : undefined;
  },
  entornoActualizar: entorno,
  olvidarSiFalta: true,
});

export const { leerAviso: leerAvisoCodex, alCambiarAviso: alCambiarAvisoCodex, descartar: descartarCodex, actualizar: actualizarCodex } = codex;
