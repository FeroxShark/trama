// Un mensaje mandado dos veces con la misma clave (el celular reintenta tras un corte) entra una sola vez al líder:
// los canales de nucleo.ts contra el `claude` falso, que anota todo lo que le llega.
import { after } from "node:test";
import { testPosix as test } from "./plataforma.ts";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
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
const tmp = carpetaTemporal("trama-envio-");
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

const { porClaveDeLider, TOPE_ENVIOS, VIGENCIA_LLAMADA_MS } = await import("../electron/cli/llamada-unica.ts");
const nucleo = await import("../electron/nucleo.ts");
const lider = await import("../electron/lider.ts");
nucleo.armarNucleo();
const eventos: { sid: string; tipo: string; ocupado?: boolean }[] = [];
nucleo.escuchar((canal, dato) => {
  if (canal !== "lider:evento") return;
  const { sid, e } = dato as { sid: string; e: { tipo: string; ocupado?: boolean } };
  eventos.push({ sid, ...e });
});
after(() => lider.cerrarTodos(true));

const pedir = (c: string, ...x: unknown[]) => nucleo.llamarRemoto(c, x, "prueba", "127.0.0.1", { local: true }) as Promise<any>;
const MODELO = { modelo: "claude-opus-5-5", effort: "high" };
const tope = { tope: 15_000 };
const dichos = (sid: string) => readFileSync(process.env.TRAMA_FALSO_DICHO!, "utf8").trim().split("\n").map((l) => JSON.parse(l)).filter((x) => x.sid === sid).map((x) => x.texto as string);
const veces = (sid: string, texto: string) => dichos(sid).join("\n").split(texto).length - 1;
const libre = (sid: string) => esperarHasta(() => lider.procDe(sid)?.ocupado === false, tope);
const nuevo = async () => {
  const sid = await lider.nuevo({ ...MODELO, texto: "hola", carpeta: carpetaTemporal("p-", tmp) });
  await libre(sid);
  return sid;
};
/** Manda un cierre para saber que todo lo anterior ya llegó al `claude` falso. */
const cierre = async (sid: string, n: number) => {
  await libre(sid);
  await pedir("lider:mandar", { sid, texto: `cierre ${n}`, ...MODELO });
  await esperarHasta(() => veces(sid, `cierre ${n}`) === 1, tope);
  await libre(sid);
};

for (const canal of ["lider:mandar", "lider:mandarYa", "lider:encolar"]) {
  test(`${canal}: repetido con la misma clave entra una vez, también con el primero en curso`, { timeout: 60_000 }, async () => {
    const sid = await nuevo();
    const x = { sid, texto: "una sola vez", clave: `k-${canal}`, ...MODELO };
    const [a, b] = await Promise.all([pedir(canal, x), pedir(canal, x)]);
    assert.deepEqual(b, a);
    await esperarHasta(() => veces(sid, "una sola vez") >= 1, tope);
    await libre(sid);
    assert.deepEqual(await pedir(canal, x), a, "después de terminado contesta lo mismo");
    await cierre(sid, 1);
    assert.equal(veces(sid, "una sola vez"), 1);
  });
}

test("el reintento por otro canal (quedó ocupado y ahora va a la cola) tampoco repite", { timeout: 60_000 }, async () => {
  const sid = await nuevo();
  const x = { sid, texto: "por dos caminos", clave: "k-cruzada", ...MODELO };
  await pedir("lider:mandar", x);
  await pedir("lider:encolar", x);
  await pedir("lider:mandarYa", x);
  await cierre(sid, 2);
  assert.equal(veces(sid, "por dos caminos"), 1);
});

test("dos iguales a propósito (claves distintas) y un cliente viejo sin clave: entran todos", { timeout: 60_000 }, async () => {
  const sid = await nuevo();
  await pedir("lider:mandar", { sid, texto: "dale", clave: "k-1", ...MODELO });
  await libre(sid);
  await pedir("lider:mandar", { sid, texto: "dale", clave: "k-2", ...MODELO });
  await libre(sid);
  assert.equal(veces(sid, "dale"), 2);
  await pedir("lider:mandar", { sid, texto: "vieja escuela", ...MODELO });
  await libre(sid);
  await pedir("lider:mandar", { sid, texto: "vieja escuela", ...MODELO });
  await cierre(sid, 3);
  assert.equal(veces(sid, "vieja escuela"), 2);
});

test("la clave es por líder, y un envío rechazado no queda recordado", { timeout: 60_000 }, async () => {
  const [a, b] = [await nuevo(), await nuevo()];
  await assert.rejects(pedir("lider:encolar", { sid: a, texto: "", clave: "k-l", ...MODELO }));
  await pedir("lider:mandar", { sid: a, texto: "para cada uno", clave: "k-l", ...MODELO });
  await pedir("lider:mandar", { sid: b, texto: "para cada uno", clave: "k-l", ...MODELO });
  await cierre(a, 4);
  await cierre(b, 4);
  assert.deepEqual([veces(a, "para cada uno"), veces(b, "para cada uno")], [1, 1]);
});

test("repetido con el líder quieto: avisa que no hay turno, así la ventana no queda «trabajando» con el mensaje dos veces", { timeout: 60_000 }, async () => {
  const sid = await nuevo();
  const x = { sid, texto: "ya contestado", clave: "k-eco", ...MODELO };
  await pedir("lider:mandar", x);
  await esperarHasta(() => veces(sid, "ya contestado") === 1, tope);
  await libre(sid);
  eventos.length = 0;
  await pedir("lider:mandar", x);
  await esperarHasta(() => eventos.some((e) => e.sid === sid && e.tipo === "fin"), tope);
  assert.ok(eventos.some((e) => e.sid === sid && e.tipo === "estado" && e.ocupado === false));
  await cierre(sid, 5);
  assert.equal(veces(sid, "ya contestado"), 1);
});

test("lider:nuevo: el reintento con la misma clave no abre otro chat; sin clave o con otra, sí", { timeout: 60_000 }, async () => {
  const x = { ...MODELO, texto: "abrime uno", carpeta: carpetaTemporal("p-", tmp), clave: "k-nuevo" };
  const [a, b] = await Promise.all([pedir("lider:nuevo", x), pedir("lider:nuevo", x)]);
  assert.equal(b, a, "con el primero en curso");
  await libre(a);
  assert.equal(await pedir("lider:nuevo", x), a, "después de abierto");
  await cierre(a, 6);
  assert.equal(veces(a, "abrime uno"), 1);
  const otro = await pedir("lider:nuevo", { ...x, clave: "k-nuevo-2" });
  const { clave: _, ...sin } = x;
  const viejo = await pedir("lider:nuevo", sin);
  const viejo2 = await pedir("lider:nuevo", sin);
  assert.equal(new Set([a, otro, viejo, viejo2]).size, 4);
});

test("las claves recordadas tienen tope por líder y vencimiento", async () => {
  let ahora = 0;
  const envios = porClaveDeLider(() => ahora);
  const mandar = (sid: string, clave: string) => envios(sid, clave, async () => null).repetida;
  assert.equal(mandar("a", "vieja"), false);
  assert.equal(mandar("a", "vieja"), true);
  ahora = VIGENCIA_LLAMADA_MS + 1;
  assert.equal(mandar("a", "vieja"), false, "vencida");
  for (let i = 0; i < TOPE_ENVIOS; i++) mandar("a", `n${i}`);
  assert.equal(mandar("a", "vieja"), false, "pasado el tope se olvida la más vieja");
  assert.equal(mandar("a", `n${TOPE_ENVIOS - 1}`), true);
});
