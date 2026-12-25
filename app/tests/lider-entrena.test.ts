// «No usar modelos que entrenan» en los chats: con el ajuste prendido no sale ningún mensaje a un modelo que entrena (chat nuevo, chat ya
// abierto, a mitad de un turno). Big Pickle se sirve acá con scripts/openai-falso.mjs, que pisa al proveedor `opencode`; la red de afuera va
// a un proxy muerto. Sin `opencode` se saltea lo que necesita un proceso vivo. HOME, XDG y HILOS_STATE en un tmp.
import { after } from "node:test";
import { testPosix as test } from "./plataforma.ts";
import assert from "node:assert/strict";
import { existsSync, rmSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { arrancarFalso, entornoTmp, hasta } from "./dsh-ayuda.ts";
import { OPENCODE, SIN_OPENCODE, entornoOpencodeTmp } from "./opencode-ayuda.ts";

registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith(".") && spec.endsWith(".js") && ctx.parentURL?.includes("/electron/")) {
      const ts = path.join(path.dirname(fileURLToPath(ctx.parentURL)), spec.slice(0, -3) + ".ts");
      if (existsSync(ts)) return next(spec.slice(0, -3) + ".ts", ctx);
    }
    return next(spec, ctx);
  },
});

const MALO = "opencode:opencode/big-pickle";
const { tmp, home } = entornoTmp("lider-entrena");
const falso = await arrancarFalso(tmp, { OPENAI_FALSO_MS_LENTO: "1000" });
const entorno = entornoOpencodeTmp(home, falso.baseURL);
const conf = JSON.parse(entorno.OPENCODE_CONFIG_CONTENT!);
conf.provider = { opencode: { ...conf.provider.falso, models: { "big-pickle": { name: "Big Pickle", tool_call: true } } } };
Object.assign(process.env, entorno, { OPENCODE_CONFIG_CONTENT: JSON.stringify(conf), HTTPS_PROXY: "http://127.0.0.1:9", https_proxy: "http://127.0.0.1:9" });
if (OPENCODE) process.env.HILOS_OPENCODE = OPENCODE;
process.env.HILOS_STATE = path.join(tmp, "estado");
process.env.REPARTO_STATE = path.join(tmp, "reparto");
process.env.HILOS_SESIONES = path.join(tmp, "sesiones");
process.env.CLAUDE_CONFIG_DIR = path.join(tmp, "claude");
process.env.TRAMA_MODELOS = path.join(tmp, "modelos.json");
process.env.TRAMA_CLAVES = path.join(tmp, "config", "claves.env");
const ajuste = (prendido: boolean) => writeFileSync(process.env.TRAMA_MODELOS!, JSON.stringify({ version: 1, evitar_modelos_que_entrenan: prendido }));

const lider = await import("../electron/lider.ts");
const eventos: { sid: string; e: any }[] = [];
lider.alEvento((sid, e) => eventos.push({ sid, e }));
after(async () => {
  falso.cerrar();
  await lider.cerrarTodos(true);
  rmSync(tmp, { recursive: true, force: true });
});
const fines = (sid: string) => eventos.filter((x) => x.sid === sid && x.e.tipo === "fin").length;
const NO = /main\.opencodeEntrena/;

test("chat nuevo con el ajuste prendido: no se crea ni sale nada", async () => {
  ajuste(true);
  const antes = falso.pedidos().length;
  await assert.rejects(lider.nuevo({ modelo: MALO, effort: "high", texto: "hola" }), NO);
  assert.equal(falso.pedidos().length, antes);
});

test("chat ya abierto: al prender el ajuste el mensaje siguiente no sale, ni con otro modelo escrito a mano", { skip: SIN_OPENCODE, timeout: 150_000 }, async () => {
  ajuste(false);
  const sid = await lider.nuevo({ modelo: MALO, effort: "high", texto: "hola" });
  await hasta(() => fines(sid) === 1, 120_000, "el turno no terminó");
  const antes = falso.pedidos().length;
  assert.ok(antes > 0, "el Big Pickle de la prueba es el falso");
  ajuste(true);
  await assert.rejects(lider.mandar({ sid, texto: "segundo", modelo: MALO, effort: "high" }), NO);
  assert.equal(falso.pedidos().length, antes);
});

test("a mitad de un turno: el mensaje metido no sale y el cambio en vivo a un modelo que entrena no se hace", { skip: SIN_OPENCODE, timeout: 150_000 }, async () => {
  ajuste(false);
  const sid = await lider.nuevo({ modelo: MALO, effort: "high", texto: "DESPACIO" });
  await hasta(() => falso.pedidos().some((p) => JSON.stringify(p.body.messages).includes("DESPACIO")), 120_000, "el turno no arrancó");
  ajuste(true);
  await assert.rejects(lider.mandarDirecto({ sid, texto: "METIDO", modelo: MALO, effort: "high" }), NO);
  await assert.rejects(lider.mandarDirecto({ sid, texto: "METIDO", modelo: "claude-sonnet-5-5", effort: "high" }), NO);
  await hasta(() => fines(sid) === 1, 120_000, "el turno no terminó");
  assert.ok(!falso.pedidos().some((p) => JSON.stringify(p.body.messages).includes("METIDO")));
});
