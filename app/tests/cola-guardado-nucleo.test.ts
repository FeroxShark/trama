// La cola con el disco fallando, por el camino real (nucleo.ts): la falla llega a cola.ts, no se borra ninguna imagen que el
// `cola.json` viejo nombre, queda en el registro y se reintenta.
import { after } from "node:test";
import { testPosix as test } from "./plataforma.ts";
import assert from "node:assert/strict";
import { appendFileSync, chmodSync, existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { esperarHasta } from "./esperar.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith(".") && spec.endsWith(".js") && ctx.parentURL?.includes("/electron/")) {
      const ts = path.join(path.dirname(fileURLToPath(ctx.parentURL)), spec.slice(0, -3) + ".ts");
      if (existsSync(ts)) return next(spec.slice(0, -3) + ".ts", ctx);
    }
    return next(spec, ctx);
  },
});

const raiz = path.join(import.meta.dirname, "..");
const tmp = carpetaTemporal("trama-cola-disco-");
const real = os.homedir();
process.env.PATH = (process.env.PATH ?? "").split(":").filter((d) => d && d !== real && !d.startsWith(`${real}/`)).join(":");
process.env.HOME = path.join(tmp, "casa");
mkdirSync(process.env.HOME);
for (const k of ["XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_CACHE_HOME", "XDG_STATE_HOME", "PA_WORKER", "PA_JEFE", "PA_JEFE_ID"]) delete process.env[k];
Object.assign(process.env, {
  HILOS_STATE: path.join(tmp, "estado"), HILOS_SESIONES: path.join(tmp, "sesiones"), CLAUDE_CONFIG_DIR: path.join(tmp, "claude"), PA_STATE: path.join(tmp, "pa"),
  HILOS_PA: path.join(raiz, "scripts", "pa-falso.sh"), HILOS_CLAUDE: path.join(raiz, "scripts", "claude-falso.mjs"), HILOS_HISTORIAL: "0", HILOS_CLAUDE_SETTINGS: path.join(tmp, "claude-settings.json"),
  TABLERO_DIR: path.join(tmp, "tablero-dir"), PROYECTOS_REGISTRY: path.join(tmp, "registry.json"),
  TRAMA_FALSO_MS: "1", TRAMA_FALSO_DICHO: path.join(tmp, "dicho.jsonl"),
});

const nucleo = await import("../electron/nucleo.ts");
const lider = await import("../electron/lider.ts");
nucleo.armarNucleo();
after(() => lider.cerrarTodos(true));

const pedir = (c: string, ...x: unknown[]) => nucleo.llamarRemoto(c, x, "prueba", "127.0.0.1", { local: true }) as Promise<any>;
const MODELO = { modelo: "claude-opus-5-5", effort: "high" };
const tope = { tope: 15_000 };
const estado = process.env.HILOS_STATE!;
const leer = (f: string) => (existsSync(path.join(estado, f)) ? readFileSync(path.join(estado, f), "utf8") : "");
const imagenes = () => (existsSync(path.join(estado, "cola-imagenes")) ? readdirSync(path.join(estado, "cola-imagenes")) : []);

test("cola.json no se puede escribir: la imagen queda, se anota y el reintento guarda", { timeout: 60_000, skip: process.getuid?.() === 0 }, async () => {
  const sid = await lider.nuevo({ ...MODELO, texto: "hola", carpeta: carpetaTemporal("p-", tmp) });
  await esperarHasta(() => lider.procDe(sid)?.ocupado === false, tope);
  await pedir("lider:colaRetener", { sid, si: true });
  await pedir("lider:encolar", { sid, texto: "con foto", imagenes: [{ tipo: "image/png", datos: "iVBORw0KGgo=" }], ...MODELO });
  await esperarHasta(() => leer("cola.json").includes("con foto") && imagenes().length === 1, tope);
  const viejo = leer("cola.json");
  const [{ id }] = JSON.parse(viejo).colas[sid];
  // El registro tiene que existir de antes: en la carpeta sin permiso no se podría crear.
  appendFileSync(path.join(estado, "trama.log"), "");
  // Sin permiso en la carpeta no se puede reemplazar el JSON; la de las imágenes sigue escribible.
  chmodSync(estado, 0o500);
  try {
    await pedir("lider:colaQuitar", { sid, id });
    await esperarHasta(() => /aviso.*cola.*(EACCES|EPERM)/.test(leer("trama.log")), tope);
    assert.equal(leer("cola.json"), viejo);
    assert.equal(imagenes().length, 1);
  } finally {
    chmodSync(estado, 0o700);
  }
  await esperarHasta(() => !leer("cola.json").includes("con foto") && imagenes().length === 0, tope);
});
