// Un mensaje que salió de la cola como turno propio, y Trama se reinicia antes de que ese turno (largo) termine: el transcript lo tiene,
// aunque muy atrás. Por el camino real (nucleo.ts, contra el `claude` falso): no se vuelve a mandar.
import { after } from "node:test";
import { testPosix as test } from "./plataforma.ts";
import assert from "node:assert/strict";
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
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
const tmp = carpetaTemporal("trama-turno-largo-");
const real = os.homedir();
process.env.PATH = (process.env.PATH ?? "").split(":").filter((d) => d && d !== real && !d.startsWith(`${real}/`)).join(":");
process.env.HOME = path.join(tmp, "casa");
mkdirSync(process.env.HOME);
for (const k of ["XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_CACHE_HOME", "XDG_STATE_HOME", "PA_WORKER", "PA_JEFE", "PA_JEFE_ID"]) delete process.env[k];
Object.assign(process.env, {
  HILOS_STATE: path.join(tmp, "estado"), HILOS_SESIONES: path.join(tmp, "sesiones"), CLAUDE_CONFIG_DIR: path.join(tmp, "claude"), PA_STATE: path.join(tmp, "pa"),
  HILOS_PA: path.join(raiz, "scripts", "pa-falso.sh"), HILOS_CLAUDE: path.join(raiz, "scripts", "claude-falso.mjs"), HILOS_HISTORIAL: "0", HILOS_CLAUDE_SETTINGS: path.join(tmp, "claude-settings.json"),
  TABLERO_DIR: path.join(tmp, "tablero-dir"), PROYECTOS_REGISTRY: path.join(tmp, "registry.json"),
  TRAMA_FALSO_MS: "1", TRAMA_FALSO_DICHO: path.join(tmp, "dicho.jsonl"), TRAMA_FALSO_TRANSCRIPT: "1",
});

const nucleo = await import("../electron/nucleo.ts");
const lider = await import("../electron/lider.ts");
after(() => lider.cerrarTodos(true));

const pedir = (c: string, ...x: unknown[]) => nucleo.llamarRemoto(c, x, "prueba", "127.0.0.1", { local: true }) as Promise<any>;
const MODELO = { modelo: "claude-opus-5-5", effort: "high" };
const tope = { tope: 15_000 };
const estado = process.env.HILOS_STATE!;
const dichos = () => readFileSync(process.env.TRAMA_FALSO_DICHO!, "utf8").trim().split("\n").map((l) => JSON.parse(l).texto as string);
const veces = (texto: string) => dichos().join("\n").split(texto).length - 1;

/** El transcript del chat, para sumarle el turno largo. */
function transcript(sid: string): string {
  const base = path.join(process.env.CLAUDE_CONFIG_DIR!, "projects");
  for (const d of readdirSync(base)) if (existsSync(path.join(base, d, `${sid}.jsonl`))) return path.join(base, d, `${sid}.jsonl`);
  throw new Error("sin transcript");
}

test("turno de más de 60 mensajes cortado por un reinicio: el mensaje no sale dos veces", { timeout: 60_000 }, async () => {
  const sid = await lider.nuevo({ ...MODELO, texto: "hola", carpeta: carpetaTemporal("p-", tmp) });
  await esperarHasta(() => lider.procDe(sid)?.ocupado === false, tope);
  const antes = (await lider.conversacionLider({ sid, n: 1 })).total;

  const PEDIDO = "hacé el trabajo largo";
  const f = transcript(sid);
  let parentUuid = JSON.parse(readFileSync(f, "utf8").trim().split("\n").at(-1)!).uuid as string;
  const anotar = (uuid: string, type: "user" | "assistant", message: object) => {
    appendFileSync(f, JSON.stringify({ parentUuid, isSidechain: false, type, message, uuid, timestamp: new Date().toISOString(), sessionId: sid }) + "\n");
    parentUuid = uuid;
  };
  anotar("pedido", "user", { role: "user", content: PEDIDO });
  for (let k = 0; k < 80; k++) anotar(`paso-${k}`, "assistant", { id: `m-${k}`, role: "assistant", model: MODELO.modelo, content: [{ type: "text", text: `paso ${k}` }] });
  assert.ok((await lider.conversacionLider({ sid, n: 1 })).total - antes > 60, "el pedido quedó fuera de los últimos 60");

  // Lo que quedó en disco: salió como turno propio y el fin del turno nunca llegó.
  const x = { id: 1, texto: PEDIDO, ...MODELO };
  mkdirSync(estado, { recursive: true });
  writeFileSync(path.join(estado, "cola.json"), JSON.stringify({ version: 1, colas: {}, camino: { [sid]: [{ lote: [x], texto: PEDIDO, ...MODELO, enTurno: false, total: antes }] } }));
  nucleo.armarNucleo();

  // Lo que se manda después llega; para entonces, lo que la cola iba a repetir ya habría llegado.
  await esperarHasta(() => !readFileSync(path.join(estado, "cola.json"), "utf8").includes('"camino"'), tope);
  await esperarHasta(() => lider.procDe(sid)?.ocupado === false, tope);
  await pedir("lider:encolar", { sid, texto: "cierre", ...MODELO });
  await esperarHasta(() => veces("cierre") === 1, tope);
  assert.equal(veces(PEDIDO), 0);
});
