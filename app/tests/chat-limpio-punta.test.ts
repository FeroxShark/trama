// «Seguir en un chat limpio» de punta a punta: los canales de nucleo.ts con el `claude` y el `pa` falsos. Un chat largo se ofrece, se acepta, y el nuevo
// recibe los workers, la cola, lo programado, las preguntas y el borrador; el viejo queda entero.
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
    if (spec.startsWith(".") && ctx.parentURL && /\/(?:electron|src)\//.test(ctx.parentURL)) {
      const ts = path.join(path.dirname(fileURLToPath(ctx.parentURL)), spec.replace(/\.js$/, "") + ".ts");
      if (existsSync(ts)) return next(spec.replace(/\.js$/, "") + ".ts", ctx);
    }
    return next(spec, ctx);
  },
});

const raiz = path.join(import.meta.dirname, "..");
const tmp = carpetaTemporal("trama-limpio-");
const real = os.homedir();
process.env.PATH = (process.env.PATH ?? "").split(":").filter((d) => d && d !== real && !d.startsWith(`${real}/`)).join(":");
process.env.HOME = path.join(tmp, "casa");
mkdirSync(process.env.HOME);
for (const k of ["XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_CACHE_HOME", "XDG_STATE_HOME", "PA_WORKER", "PA_JEFE", "PA_JEFE_ID"]) delete process.env[k];
const ESTADO = path.join(tmp, "estado");
const PA = path.join(tmp, "pa");
const MODELOS = path.join(tmp, "modelos.json");
mkdirSync(PA);
// El líder de los workers del `pa` falso se sabe recién cuando abrió: va en un archivo (`pa.ts` toma su entorno al importarse).
const PA_SH = path.join(tmp, "pa-de-la-prueba");
writeFileSync(PA_SH, `#!/bin/sh\nPA_FALSO_LIDER="$(cat "${tmp}/lider" 2>/dev/null)" exec "${path.join(raiz, "scripts", "pa-falso.sh")}" "$@"\n`, { mode: 0o755 });
Object.assign(process.env, {
  HILOS_STATE: ESTADO, HILOS_SESIONES: path.join(tmp, "sesiones"), CLAUDE_CONFIG_DIR: path.join(tmp, "claude"), PA_STATE: PA, TRAMA_MODELOS: MODELOS,
  HILOS_PA: PA_SH, PA_FALSO_LOG: path.join(tmp, "pa.log"), HILOS_CLAUDE: path.join(raiz, "scripts", "claude-falso.mjs"),
  HILOS_HISTORIAL: "0", HILOS_CLAUDE_SETTINGS: path.join(tmp, "claude-settings.json"), PROYECTOS_REGISTRY: path.join(tmp, "registry.json"), TABLERO_DIR: path.join(tmp, "tablero-dir"),
  TRAMA_FALSO_MS: "1", TRAMA_FALSO_TRANSCRIPT: "1", TRAMA_FALSO_COMPACTA_MS: "1", TRAMA_FALSO_DICHO: path.join(tmp, "dicho.jsonl"),
});

const nucleo = await import("../electron/nucleo.ts");
const lider = await import("../electron/lider.ts");
const { ofrecerLimpio, leerLimpio } = await import("../electron/chat-limpio.ts");
const { leerBorrador, ponerBorrador } = await import("../src/hilo/borradores.ts");
const { agregarAdjuntos, leerAdjuntos } = await import("../src/hilo/adjuntos.ts");
const { pasarBorrador } = await import("../src/hilo/pasar-borrador.ts");
nucleo.armarNucleo();
after(() => lider.cerrarTodos(true));

const pedir = (c: string, ...x: unknown[]) => nucleo.llamarRemoto(c, x, "prueba", "127.0.0.1", { local: true }) as Promise<any>;
const MODELO = { modelo: "claude-opus-5-5", effort: "high" };
const tope = { tope: 15_000 };
const dichos = (sid: string) => readFileSync(process.env.TRAMA_FALSO_DICHO!, "utf8").trim().split("\n").map((l) => JSON.parse(l)).filter((x) => x.sid === sid).map((x) => x.texto as string);
const libre = (sid: string) => esperarHasta(() => lider.procDe(sid)?.ocupado === false, tope);
const oferta = async (sid: string) => ofrecerLimpio(await pedir("lider:conversacion", { sid }));
const transcript = (sid: string) => {
  const p = path.join(tmp, "claude", "projects");
  return readdirSync(p).map((d) => path.join(p, d, `${sid}.jsonl`)).find((f) => existsSync(f))!;
};
const TRABAJANDO = "20261003-100300-44444";
const LISTO = "20261003-100200-33333";

/** Un chat que ya compactó nueve veces. */
async function chatLargo(): Promise<string> {
  const sid = await lider.nuevo({ ...MODELO, texto: "armá el catálogo de la tienda", carpeta: carpetaTemporal("p-", tmp) });
  await libre(sid);
  for (let i = 0; i < 9; i++) {
    assert.equal(await oferta(sid), false, `con ${i} todavía no`);
    await lider.mandar({ sid, texto: `compactá y seguí con el filtro ${i}`, ...MODELO });
    await libre(sid);
  }
  return sid;
}

test("chat largo: se ofrece, se acepta, y el nuevo recibe todo sin que el viejo pierda nada", { timeout: 90_000 }, async () => {
  const viejo = await chatLargo();
  assert.equal(await oferta(viejo), true);
  await pedir("nombres:titulo", viejo, "Catálogo");

  // Lo que está esperando a este chat: workers, una pregunta sin contestar, un mensaje en la cola y uno programado.
  writeFileSync(path.join(tmp, "lider"), viejo);
  await pedir("hilos:leer");
  await lider.mandar({ sid: viejo, texto: "tres preguntas", ...MODELO });
  await esperarHasta(() => lider.pendientes(viejo).length === 1, tope);
  await pedir("lider:encolar", { sid: viejo, texto: "después te digo", ...MODELO });
  await libre(viejo);
  const pregunta = lider.pendientes(viejo)[0]!;
  await pedir("lider:colaRetener", { sid: viejo, si: true });
  await pedir("lider:encolar", { sid: viejo, texto: "probá el pago con tarjeta", ...MODELO });
  await pedir("programados:programar", { sid: viejo, texto: "publicá la tienda", cuando: Date.now() + 3_600_000, ...MODELO });
  mkdirSync(path.join(ESTADO, "sesiones"), { recursive: true });
  writeFileSync(path.join(ESTADO, "sesiones", `${viejo}.md`), `# Sesión de tienda · ${viejo}\n## Pendiente (1 abiertos)\n- [ ] p1 · 12-22 10:00 · Revisar los envíos (#1)\n`);
  ponerBorrador(`lider:${viejo}`, { texto: "y otra cosa ñ" });
  agregarAdjuntos(`lider:${viejo}`, [{ nombre: "precios.csv", ruta: "/tmp/precios.csv" }]);

  const antes = { transcript: readFileSync(transcript(viejo), "utf8"), dichos: dichos(viejo).length, pid: lider.procDe(viejo)?.pid };
  const nuevo = (await pedir("lider:limpio", viejo)) as string;
  pasarBorrador(`lider:${viejo}`, `lider:${nuevo}`);
  assert.notEqual(nuevo, viejo);

  // El primer mensaje: qué retoma.
  await esperarHasta(() => dichos(nuevo).length > 0, tope);
  const v = leerLimpio(dichos(nuevo)[0]!)!;
  assert.equal(v.de, viejo);
  for (const x of [TRABAJANDO, LISTO, "Revisar los envíos", "¿Qué base usamos?"]) assert.ok(v.cuerpo.includes(x), x);
  assert.ok(readFileSync(path.join(ESTADO, "sesiones", `${nuevo}.md`), "utf8").includes("Revisar los envíos"));
  // La cola sale en el nuevo; lo programado y la pregunta son suyos.
  await pedir("lider:colaRetener", { sid: nuevo, si: false });
  await esperarHasta(() => dichos(nuevo).some((t) => t.includes("probá el pago con tarjeta")), tope);
  assert.deepEqual((await pedir("programados:leer")).mensajes.map((m: any) => [m.sid, m.texto]), [[nuevo, "publicá la tienda"]]);
  // La misma de antes, no otra igual: lo que el primer mensaje cita no es un pedido nuevo.
  assert.deepEqual(lider.pendientes(nuevo).map((p) => [p.id, p.tool_use_id]), [[pregunta.id, pregunta.tool_use_id]]);
  assert.equal(lider.pendientes(viejo).length, 0);
  // El borrador, con su adjunto.
  assert.equal(leerBorrador(`lider:${nuevo}`).texto, "y otra cosa ñ");
  assert.deepEqual(leerAdjuntos(`lider:${nuevo}`).map((a) => "ruta" in a && a.ruta), ["/tmp/precios.csv"]);
  assert.deepEqual([leerBorrador(`lider:${viejo}`).texto, leerAdjuntos(`lider:${viejo}`).length], ["", 0]);

  // Un worker que termina después (para `pa` sigue siendo del viejo) le avisa al nuevo.
  writeFileSync(path.join(PA, "muertos"), "");
  appendFileSync(path.join(PA, "eventos.jsonl"), JSON.stringify({ ts: Math.floor(Date.now() / 1000), tipo: "murio", id: TRABAJANDO, proyecto: "brote" }) + "\n");
  await esperarHasta(() => dichos(nuevo).slice(1).some((t) => t.includes(TRABAJANDO)), { tope: 30_000 });

  // El viejo: la conversación igual, el proceso vivo, nada nuevo dicho; enlazado, con otro nombre, y ya no se ofrece ni se puede perder.
  assert.ok(readFileSync(transcript(viejo), "utf8").startsWith(antes.transcript));
  assert.equal(dichos(viejo).length, antes.dichos);
  assert.equal(lider.procDe(viejo)?.pid, antes.pid);
  const g = (await lider.lideresApp()).find((l) => l.sid === viejo)!;
  assert.equal(g.sigueEn?.sid, nuevo);
  const { titulos } = JSON.parse(readFileSync(path.join(ESTADO, "nombres.json"), "utf8"));
  assert.deepEqual([titulos[nuevo], titulos[viejo]], ["Catálogo", "Catálogo (anterior)"]);
  // Se le puede seguir hablando.
  await lider.mandar({ sid: viejo, texto: "¿seguís ahí?", ...MODELO });
  await esperarHasta(() => dichos(viejo).at(-1)!.includes("¿seguís ahí?"), tope);
  await libre(viejo);
});

test("«Ahora no» queda guardado y el chat limpio se ofrece sólo si se prende", { timeout: 60_000 }, async () => {
  const sid = await chatLargo();
  assert.equal(await pedir("lider:limpio", sid, 9), undefined);
  assert.equal((await lider.lideresApp()).find((l) => l.sid === sid)!.limpioNo, 9);
  assert.equal((await lider.lideresApp()).find((l) => l.sid === sid)!.sigueEn, undefined);
  assert.equal((await pedir("contexto:umbral")).limpio, false, "de fábrica no se ofrece");
  writeFileSync(MODELOS, JSON.stringify({ version: 1, chat_limpio: true, compactar_quieto: false }));
  assert.equal((await pedir("contexto:umbral")).limpio, true);
  const { compactarQuietoGuardado } = await import("../electron/modelos-config.ts");
  assert.equal(compactarQuietoGuardado(), false);
});
