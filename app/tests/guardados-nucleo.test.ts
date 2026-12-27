// El disco falla una vez en cada guardado que arman nucleo.ts y lider.ts, por los canales de verdad: el dato queda igual.
import { after } from "node:test";
import { testPosix as test } from "./plataforma.ts";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { esperarHasta } from "./esperar.ts";
import { fallaUnaVez, queda } from "./disco-falla.ts";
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
const tmp = carpetaTemporal("trama-guardados-nucleo-");
const real = os.homedir();
process.env.PATH = (process.env.PATH ?? "").split(":").filter((d) => d && d !== real && !d.startsWith(`${real}/`)).join(":");
process.env.HOME = path.join(tmp, "casa");
mkdirSync(process.env.HOME);
for (const k of ["XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_CACHE_HOME", "XDG_STATE_HOME", "PA_WORKER", "PA_JEFE", "PA_JEFE_ID"]) delete process.env[k];
Object.assign(process.env, {
  HILOS_STATE: path.join(tmp, "estado"), HILOS_SESIONES: path.join(tmp, "sesiones"), CLAUDE_CONFIG_DIR: path.join(tmp, "claude"), PA_STATE: path.join(tmp, "pa"),
  HILOS_PA: path.join(raiz, "scripts", "pa-falso.sh"), PA_FALSO_LOG: path.join(tmp, "pa-falso.log"), HILOS_CLAUDE: path.join(raiz, "scripts", "claude-falso.mjs"), HILOS_HISTORIAL: "0", HILOS_CLAUDE_SETTINGS: path.join(tmp, "claude-settings.json"),
  TABLERO_DIR: path.join(tmp, "tablero-dir"), PROYECTOS_REGISTRY: path.join(tmp, "registry.json"),
  TRAMA_FALSO_MS: "1", TRAMA_FALSO_DICHO: path.join(tmp, "dicho.jsonl"),
});

const estado = process.env.HILOS_STATE!;
mkdirSync(estado, { recursive: true });
const en = (f: string) => path.join(estado, f);
const ahora = Math.floor(Date.now() / 1000);
// Lo que se lee al importar: un chat cortado por cupo y un aviso de worker que todavía no se soltó.
writeFileSync(en("cierre-chats.json"), JSON.stringify({ version: 1, chats: [{ sid: "cortado", proveedor: "claude", cuenta: "principal", ventana: "5h", restante: 0, vuelve: null, desde: ahora, estado: "cerrado", retomar: true, relevo: "", duenoEscribio: false, retomado: false }] }));
const aviso = (w: string, estado: string) => ({ clave: `${w}:fin`, jefe_id: "s1", worker: w, ts: Date.now(), estado, aviso: { clave: `${w}:fin`, id: w, tipo: "fin", jefe_id: "s1", ts: Date.now() } });
writeFileSync(en("avisos-lider.json"), JSON.stringify({ version: 1, ultimaVez: ahora, entradas: [aviso("w0", "encolado"), aviso("w1", "retenido")] }));

const nucleo = await import("../electron/nucleo.ts");
const lider = await import("../electron/lider.ts");
nucleo.armarNucleo();
after(() => lider.cerrarTodos(true));

const pedir = (c: string, ...x: unknown[]) => nucleo.llamarRemoto(c, x, "prueba", "127.0.0.1", { local: true }) as Promise<any>;
const MODELO = { modelo: "claude-opus-5-5", effort: "high" };
const tope = { timeout: 60_000 };

// Va primero: la primera lista de `pa` que llegue suelta el aviso.
test("avisos de workers: el que se soltó queda anotado", tope, async () => {
  // Primero que se lea lo guardado (lo encolado que no está en la cola deja de estarlo); después, una lista de `pa` suelta el otro.
  const salioDe = (w: string, antes: string) => (j: any) => j.entradas.some((e: { clave: string; estado: string }) => e.clave === `${w}:fin` && e.estado !== antes);
  await pedir("lider:cerrar", "nadie").catch(() => {});
  await queda(en("avisos-lider.json"), salioDe("w0", "encolado"));
  await fallaUnaVez(en("avisos-lider.json"), () => pedir("hilos:completa"));
  await queda(en("avisos-lider.json"), salioDe("w1", "retenido"));
});

test("la lista de líderes: lo elegido en un chat queda", tope, async () => {
  const sid = await lider.nuevo({ ...MODELO, texto: "hola", carpeta: carpetaTemporal("p-", tmp) });
  await esperarHasta(() => lider.procDe(sid)?.ocupado === false, { tope: 15_000 });
  await queda(en("lideres.json"), (j) => JSON.stringify(j).includes(sid));
  // Con el chat quieto, sólo el reintento puede volver a escribir la lista.
  await fallaUnaVez(en("lideres.json"), () => pedir("lider:modo", { sid, modo: "plan" }));
  await queda(en("lideres.json"), (j) => JSON.stringify(j).includes('"plan"'));
});

test("preguntas abiertas del chat: quedan", tope, async () => {
  const pregunta = { question: "¿Seguimos?", header: "h", multiSelect: false, options: [{ label: "sí" }, { label: "no" }] };
  await fallaUnaVez(en("preguntas-chat.json"), () => lider.preguntasChat.pregunto("s-preg", { tipo: "permiso", id: "p1", herramienta: "AskUserQuestion", detalle: null, plan: null, preguntas: [pregunta], tool_use_id: "t1" } as never));
  await queda(en("preguntas-chat.json"), (j) => !!j.chats["s-preg"]);
});

test("borradores: lo escrito sin mandar queda", tope, async () => {
  await pedir("borradores:leer"); // la ventana lee antes de guardar: sin haber podido leer no se escribe
  await fallaUnaVez(en("borradores.json"), () => pedir("borradores:guardar", { chat: { texto: "a medio escribir" } }));
  await queda(en("borradores.json"), (j) => j.borradores.chat?.texto === "a medio escribir");
});

test("pendientes del tablero: lo tocado y sin mandar queda", tope, async () => {
  await fallaUnaVez(en("pendientes.json"), () => pedir("pendientes:guardar", { q: {}, p: { "7": { res: "anda", nota: "" } } }));
  await queda(en("pendientes.json"), (j) => j.p["7"]?.res === "anda");
});

test("historial: cómo salió de la barra un chat cerrado queda", tope, async () => {
  const sid = "11111111-2222-3333-4444-555555555555";
  await fallaUnaVez(en("historial-chats.json"), () => pedir("lider:cerrar", sid, "archivar"));
  await queda(en("historial-chats.json"), (j) => j.chats[sid]?.como === "archivado");
});

test("cupo: el interruptor «Retomar solo» que tocó la persona queda", tope, async () => {
  await fallaUnaVez(en("cierre-chats.json"), () => pedir("lider:cierreRetomar", { sid: "cortado", on: false }));
  await queda(en("cierre-chats.json"), (j) => j.chats.find((c: { sid: string }) => c.sid === "cortado")?.retomar === false);
});
