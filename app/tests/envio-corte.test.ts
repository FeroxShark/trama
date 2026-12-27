// Un corte de red (o un reinicio de la aplicación de la PC) antes de la respuesta no duplica: programar un mensaje, «Volver acá» y un
// chat nuevo. El segundo pedido lleva la misma clave que el primero.
import { after } from "node:test";
import { testPosix as test } from "./plataforma.ts";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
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
const tmp = carpetaTemporal("trama-corte-");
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
nucleo.armarNucleo();
after(() => lider.cerrarTodos(true));

const pedir = (c: string, ...x: unknown[]) => nucleo.llamarRemoto(c, x, "prueba", "127.0.0.1", { local: true }) as Promise<any>;
const MODELO = { modelo: "claude-opus-5-5", effort: "high" };
const tope = { tope: 15_000 };
const libre = (sid: string) => esperarHasta(() => lider.procDe(sid)?.ocupado === false, tope);
const carpeta = () => carpetaTemporal("p-", tmp);
const nuevo = async (texto = "hola") => {
  const sid = await lider.nuevo({ ...MODELO, texto, carpeta: carpeta() });
  await libre(sid);
  return sid;
};
const transcriptDe = (sid: string) => {
  const proyectos = path.join(tmp, "claude", "projects");
  return readdirSync(proyectos).map((d) => path.join(proyectos, d, `${sid}.jsonl`)).find(existsSync)!;
};
const lineas = (sid: string) => readFileSync(transcriptDe(sid), "utf8").trim().split("\n").map((l) => JSON.parse(l));

test("programar: repetido con la misma clave queda un solo mensaje; con otra clave, o sin clave, se suman", { timeout: 60_000 }, async () => {
  const sid = await nuevo();
  const x = { sid, texto: "más tarde", cuando: Date.now() + 3_600_000, ...MODELO, clave: "k-prog" };
  await Promise.all([pedir("programados:programar", x), pedir("programados:programar", x)]);
  // «en 1 h» otra vez cae unos segundos después: es el mismo pedido.
  await pedir("programados:programar", { ...x, cuando: x.cuando + 5_000 });
  const mios = async () => (await pedir("programados:leer")).mensajes.filter((m: { sid: string }) => m.sid === sid).length;
  assert.equal(await mios(), 1);
  await pedir("programados:programar", { ...x, clave: "k-prog-2" });
  const { clave: _, ...sin } = x;
  await pedir("programados:programar", sin);
  assert.equal(await mios(), 3);
});

test("Volver acá antes de una compactación: repetido con la misma clave sigue en un solo chat nuevo", { timeout: 60_000 }, async () => {
  const sid = await nuevo("primer pedido");
  const uuid = lineas(sid).findLast((l) => l.type === "assistant").uuid as string;
  appendFileSync(transcriptDe(sid), `${JSON.stringify({ type: "system", subtype: "compact_boundary", uuid: "11111111-1111-4111-8111-111111111111", parentUuid: null, sessionId: sid })}\n`);
  const x = { sid, uuid, texto: "desde acá", previa: true, ...MODELO, clave: "k-volver" };
  const [a, b] = await Promise.all([pedir("lider:rebobinar", x), pedir("lider:rebobinar", x).catch((e) => e)]);
  assert.match(a, /^[0-9a-f-]{36}$/);
  assert.equal(b, a, "con el primero en curso");
  await libre(a);
  assert.equal(await pedir("lider:rebobinar", x), a, "después de terminado");
});

// La aplicación de la PC en otro proceso: cada llamada a `enOtroProceso` arranca de cero, sin nada en memoria.
const enOtroProceso = async (x: object, estado: string) => {
  const { stdout, stderr } = await new Promise<{ stdout: string; stderr: string }>((bien) => {
    execFile(process.execPath, [path.join(import.meta.dirname, "envio-corte-proceso.ts"), JSON.stringify(x)], {
      env: { ...process.env, HILOS_STATE: estado, NODE_TEST_CONTEXT: undefined },
      timeout: 45_000,
      windowsHide: true,
    }, (_e, stdout, stderr) => bien({ stdout: String(stdout), stderr: String(stderr) }));
  });
  const sid = /\nSID (\S+)\n/.exec(stdout)?.[1];
  assert.ok(sid, `el proceso no contestó: ${stdout}\n${stderr}`);
  return sid;
};
const chats = (texto: string) =>
  readFileSync(process.env.TRAMA_FALSO_DICHO!, "utf8").trim().split("\n").map((l) => JSON.parse(l)).filter((l) => String(l.texto).includes(texto)).length;

test("chat nuevo: si la aplicación se reinicia antes de contestar, la misma clave devuelve el mismo chat", { timeout: 120_000 }, async () => {
  const estado = path.join(tmp, "estado-reinicio");
  const x = { ...MODELO, texto: "abrime uno solo", carpeta: carpeta(), clave: "k-reinicio" };
  const a = await enOtroProceso(x, estado);
  assert.equal(await enOtroProceso(x, estado), a);
  assert.equal(chats("abrime uno solo"), 1);
  assert.notEqual(await enOtroProceso({ ...x, clave: "k-reinicio-2" }, estado), a, "otra clave es otro chat");
});

for (const [caso, contenido] of [["roto", "{roto"], ["vacío", ""], ["de otra forma", '{"version":1,"envios":"no"}']]) {
  test(`chat nuevo: con el archivo de claves ${caso} se manda igual, y queda sano`, { timeout: 120_000 }, async () => {
    const estado = carpetaTemporal("estado-", tmp);
    writeFileSync(path.join(estado, "envios-nuevos.json"), contenido);
    const x = { ...MODELO, texto: `con el archivo ${caso}`, carpeta: carpeta(), clave: "k-roto" };
    const a = await enOtroProceso(x, estado);
    assert.match(a, /^[0-9a-f-]{36}$/);
    assert.equal(await enOtroProceso(x, estado), a);
  });
}
