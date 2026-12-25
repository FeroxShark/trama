// Ajustes > Modelos desde el celular (tablero #2599): por la tailnet se cambian sólo el consejero y el contexto (`modelos:cambiar`), con
// campos y valores de una lista cerrada que revisa el motor, y sin pisar lo que se cambió en la PC mientras tanto. Siempre contra un
// `modelos.json` de prueba.
import { after, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import { registerHooks } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith(".") && spec.endsWith(".js") && ctx.parentURL?.includes("/electron/")) {
      const ts = path.join(path.dirname(fileURLToPath(ctx.parentURL)), spec.slice(0, -3) + ".ts");
      if (existsSync(ts)) return next(spec.slice(0, -3) + ".ts", ctx);
    }
    return next(spec, ctx);
  },
});

const tmp = mkdtempSync(path.join(os.tmpdir(), "modelos-celular-"));
const dir = mkdtempSync(path.join(tmp, "config-"));
const ruta = path.join(dir, "modelos.json");
process.env.HOME = path.join(tmp, "home");
process.env.HILOS_STATE = mkdtempSync(path.join(tmp, "estado-"));
process.env.HILOS_SESIONES = path.join(tmp, "sesiones");
process.env.CLAUDE_CONFIG_DIR = path.join(tmp, "claude");
process.env.PA_STATE = path.join(tmp, "pa");
process.env.HILOS_PA = path.join(import.meta.dirname, "..", "scripts", "pa-falso.sh");
process.env.HILOS_CLAUDE = path.join(import.meta.dirname, "..", "scripts", "claude-falso.mjs");
process.env.HILOS_HISTORIAL = "0";
process.env.TRAMA_MODELOS = ruta;
delete process.env.TRAMA_LOCAL;
after(() => rmSync(tmp, { recursive: true, force: true }));

const { cambiarModelos, guardarModelos, leerModelos } = await import("../electron/modelos-config.ts");
const { cambiosCelular, CAMPOS_CELULAR, TOPES_CELULAR } = await import("../electron/modelos-celular.ts");
const nucleo = await import("../electron/nucleo.ts");
const { crearRemoto } = await import("../electron/remoto.ts");
nucleo.armarNucleo();

const BASE = {
  version: 1,
  lider: { modelo: "claude-opus-5-5", effort: "high" },
  locales: [{ id: "ollama:x", nombre: "x", url: "http://127.0.0.1:11434", modelo: "x" }],
  excluir: ["fable"],
  advisor: { sonnet: "opus" },
  autocompact: { defecto: null, por_modelo: { opus: 350_000, "claude-opus-5-5": 420_000 } },
  orquestacion: { activo: true, raro: 1 },
  desconocido: { a: 1 },
};
const poner = (x: unknown) => writeFileSync(ruta, JSON.stringify(x, null, 2) + "\n");
const leer = () => JSON.parse(readFileSync(ruta, "utf8"));
beforeEach(() => poner(BASE));

/** El celular: el servidor de la tailnet, con el aparato ya identificado. */
const celular = (canal: string, ...args: unknown[]) => nucleo.llamarRemoto(canal, args, "cel", "100.64.0.9", { tailnet: true });
const cambio = (campo: string, antes: unknown, valor: unknown) => [{ campo, antes, valor }];

test("el celular cambia el consejero y el contexto; todo lo demás del archivo queda igual", async () => {
  const r = (await celular("modelos:cambiar", [
    { campo: "advisor", antes: { sonnet: "opus" }, valor: { sonnet: "fable", opus: "fable" } },
    { campo: "preset_contexto", antes: "equilibrado", valor: "manual" },
    { campo: "autocompact_lider", antes: null, valor: { defecto: null, por_modelo: { opus: 200_000, "claude-opus-5-5": 420_000 } } },
  ])) as { soloPc: boolean; config: { advisor: unknown } };
  assert.equal(r.soloPc, true);
  assert.deepEqual(r.config.advisor, { sonnet: "fable", opus: "fable" });
  assert.deepEqual(leer(), {
    ...BASE,
    advisor: { sonnet: "fable", opus: "fable" },
    autocompact_lider: { defecto: null, por_modelo: { opus: 200_000, "claude-opus-5-5": 420_000 } },
    orquestacion: { activo: true, raro: 1, preset_contexto: "manual" },
  });
  // Y vuelve atrás sin dejar restos.
  await celular("modelos:cambiar", [
    { campo: "preset_contexto", antes: "manual", valor: "equilibrado" },
    { campo: "autocompact_lider", antes: leer().autocompact_lider, valor: null },
    { campo: "advisor", antes: { opus: "fable", sonnet: "fable" }, valor: null },
  ]);
  const { advisor: _, ...sinAdvisor } = BASE;
  assert.deepEqual(leer(), sinAdvisor);
  assert.deepEqual(readdirSync(dir), ["modelos.json"], "sin temporales");
});

test("un valor que no está en la lista se rechaza y no escribe nada", async () => {
  const antes = readFileSync(ruta, "utf8");
  const hoy = BASE.autocompact;
  const con = (por: Record<string, unknown>, defecto: unknown = null) => ({ defecto, por_modelo: { ...hoy.por_modelo, ...por } });
  const malos: [string, unknown, unknown][] = [
    ["advisor", BASE.advisor, { opus: "sonnet" }],
    ["advisor", BASE.advisor, { sonnet: "--flag" }],
    ["advisor", BASE.advisor, "opus"],
    ["advisor_orquestador", null, { gemini: "opus" }],
    ["preset_contexto", "equilibrado", "enorme"],
    ["preset_contexto", "equilibrado", null],
    ["autocompact", hoy, con({ sonnet: 123_000 })],
    ["autocompact", hoy, con({ sonnet: "200000" })],
    ["autocompact", hoy, con({ "claude-sonnet-5-5": 200_000 })],
    ["autocompact", hoy, con({ "claude-opus-5-5": 200_000 })],
    ["autocompact", hoy, con({}, 200_000)],
    ["autocompact", hoy, { ...con({}), otro: 1 }],
    ["autocompact", hoy, { defecto: null, por_modelo: { opus: 200_000 } }],
    ["autocompact", hoy, null],
    ["autocompact_lider", null, con({ opus: 999 })],
  ];
  for (const [campo, a, v] of malos) await assert.rejects(celular("modelos:cambiar", cambio(campo, a, v)), /main\.modelosValorCelular/, `${campo} ${JSON.stringify(v)}`);
  // Uno malo entre buenos: no entra ninguno.
  await assert.rejects(celular("modelos:cambiar", [...cambio("advisor", BASE.advisor, { opus: "fable" }), ...cambio("preset_contexto", "equilibrado", "x")]), /main\.modelosValorCelular/);
  assert.equal(readFileSync(ruta, "utf8"), antes);
  // Los de la lista sí, y el que se escribió a mano en la PC (350 000) puede quedar como estaba.
  for (const n of [...TOPES_CELULAR, null]) {
    await celular("modelos:cambiar", cambio("autocompact", leer().autocompact, con({ haiku: n })));
    assert.deepEqual(leer().autocompact.por_modelo, { opus: 350_000, "claude-opus-5-5": 420_000, haiku: n });
  }
});

test("un campo cerrado se rechaza, también mezclado con uno abierto; guardar todo sigue siendo de la PC", async () => {
  const antes = readFileSync(ruta, "utf8");
  const ok = cambio("advisor", BASE.advisor, { opus: "fable" });
  for (const campo of ["lider", "workers", "locales", "excluir", "permitir_max", "claude", "nota_compactar", "orquestacion", "version", "__proto__", "constructor"])
    await assert.rejects(celular("modelos:cambiar", [...ok, ...cambio(campo, null, {})]), /main\.modelosSoloPc/, campo);
  for (const x of [null, {}, [], ["advisor"], [...ok, ...ok], [{ campo: "advisor", valor: null }], [{ ...ok[0], extra: 1 }]])
    await assert.rejects(celular("modelos:cambiar", x), /main\.modelosForma/, JSON.stringify(x));
  await assert.rejects(celular("modelos:guardar", BASE), /main\.modelosSoloPc/);
  await assert.rejects(celular("modelos:sondear", "http://127.0.0.1:1"), /main\.modelosSoloPc/);
  assert.equal(readFileSync(ruta, "utf8"), antes);
});

test("un aparato sin permiso no llega: 403 y el archivo no se toca; con permiso, el mismo pedido entra", async () => {
  let entra = false;
  const remoto = crearRemoto({
    dist: tmp,
    preload: path.join(tmp, "preload.cjs"),
    nombres: ["localhost"],
    propias: [],
    entra: async () => entra,
    llamar: (canal, args, cliente) => nucleo.llamarRemoto(canal, args, cliente, "100.64.0.9", { tailnet: true }),
    consulta: () => ({}),
    seFue: nucleo.soltarRemoto,
    changelog: "",
    latidoMs: 60_000,
  });
  const srv = await remoto.escuchar("127.0.0.1", 0);
  const port = (srv.address() as { port: number }).port;
  const pedir = () =>
    new Promise<number>((ok, mal) => {
      const headers = { host: `localhost:${port}`, origin: `http://localhost:${port}`, "content-type": "application/json", "x-trama-cliente": "abcdef0123456789" };
      const req = http.request({ host: "127.0.0.1", port, path: "/rpc", method: "POST", headers }, (res) => {
        res.resume();
        res.on("end", () => ok(res.statusCode ?? 0));
      });
      req.on("error", mal);
      req.end(JSON.stringify({ canal: "modelos:cambiar", args: [cambio("advisor", BASE.advisor, { opus: "fable" })] }));
    });
  try {
    assert.equal(await pedir(), 403);
    assert.deepEqual(leer(), BASE);
    entra = true;
    assert.equal(await pedir(), 200);
    assert.deepEqual(leer().advisor, { opus: "fable" });
  } finally {
    srv.closeAllConnections();
    srv.close();
  }
});

test("dos cambios a la vez: lo que cambió en la PC no se pisa", async () => {
  // El celular leyó; mientras tanto, en la PC se cambió otra cosa: entran las dos.
  const visto = (await celular("modelos:leer")) as { soloPc: boolean; config: Parameters<typeof guardarModelos>[0] & object };
  assert.equal(visto.soloPc, true);
  const pc = (await leerModelos(undefined, ruta)).config;
  await Promise.all([guardarModelos({ ...pc, excluir: ["haiku"] }, undefined, ruta), celular("modelos:cambiar", cambio("advisor", BASE.advisor, { opus: "fable" }))]);
  assert.deepEqual(leer().excluir, ["haiku"]);
  assert.deepEqual(leer().advisor, { opus: "fable" });
  // Cambió el mismo campo: se rechaza y queda lo de la PC, y nada del resto del pedido entra.
  await assert.rejects(
    celular("modelos:cambiar", [...cambio("preset_contexto", "equilibrado", "ahorro"), ...cambio("advisor", BASE.advisor, { haiku: "opus" })]),
    /main\.modelosCambioEnPc/,
  );
  assert.deepEqual(leer().advisor, { opus: "fable" });
  assert.equal(leer().orquestacion.preset_contexto, undefined);
  // En la PC se escribió un tope a mano que el celular no vio: el aviso es que cambió en la PC (recarga el panel), no que el valor está mal.
  const tope = leer().autocompact;
  const aMano = (await leerModelos(undefined, ruta)).config;
  await guardarModelos({ ...aMano, autocompact: { defecto: null, por_modelo: { ...tope.por_modelo, "claude-sonnet-5-5": 410_000 } } }, undefined, ruta);
  await assert.rejects(
    celular("modelos:cambiar", cambio("autocompact", tope, { ...tope, por_modelo: { ...tope.por_modelo, sonnet: 200_000 } })),
    /main\.modelosCambioEnPc/,
  );
  assert.equal(leer().autocompact.por_modelo["claude-sonnet-5-5"], 410_000);
  // Dos celulares sobre lo mismo: gana el primero y el segundo se entera.
  const r = await Promise.allSettled([
    celular("modelos:cambiar", cambio("advisor", { opus: "fable" }, { sonnet: "opus" })),
    celular("modelos:cambiar", cambio("advisor", { opus: "fable" }, { sonnet: "fable" })),
  ]);
  assert.deepEqual(r.map((x) => x.status), ["fulfilled", "rejected"]);
  assert.deepEqual(leer().advisor, { sonnet: "opus" });
  // Los dos pusieron lo mismo: no es un choque.
  await celular("modelos:cambiar", cambio("advisor", { opus: "fable" }, { sonnet: "opus" }));
});

test("sin archivo se crea sólo con lo cambiado; uno roto no se pisa", async () => {
  rmSync(ruta);
  await cambiarModelos(cambio("advisor", null, null), undefined, ruta);
  assert.equal(existsSync(ruta), false, "sin cambios no se crea");
  await celular("modelos:cambiar", cambio("advisor", null, { opus: "fable" }));
  assert.deepEqual(leer(), { version: 1, advisor: { opus: "fable" } });
  writeFileSync(ruta, "{roto");
  await assert.rejects(celular("modelos:cambiar", cambio("advisor", null, { opus: "fable" })), /main\.modelosRoto/);
  assert.equal(readFileSync(ruta, "utf8"), "{roto");
});

test("la ventana manda sólo los campos abiertos que cambiaron", async () => {
  const c = (await leerModelos(undefined, ruta)).config;
  assert.deepEqual(cambiosCelular(c, structuredClone(c)), []);
  const ahora = { ...structuredClone(c), excluir: [], advisor: { opus: "fable" as const }, orquestacion: { activo: false, preset_contexto: "ahorro" as const } };
  assert.deepEqual(cambiosCelular(c, ahora), [...cambio("advisor", { sonnet: "opus" }, { opus: "fable" }), ...cambio("preset_contexto", "equilibrado", "ahorro")]);
  assert.equal(CAMPOS_CELULAR.length, 7);
});

test("el ajuste de no entrenar se cambia desde el celular y queda en el archivo; sólo sí o no", async () => {
  await celular("modelos:cambiar", cambio("evitar_modelos_que_entrenan", null, true));
  assert.equal(leer().evitar_modelos_que_entrenan, true);
  await celular("modelos:cambiar", cambio("evitar_modelos_que_entrenan", true, false));
  assert.equal(leer().evitar_modelos_que_entrenan, false);
  assert.deepEqual(leer().excluir, BASE.excluir);
  await assert.rejects(celular("modelos:cambiar", cambio("evitar_modelos_que_entrenan", false, "true")));
  assert.equal(leer().evitar_modelos_que_entrenan, false);
});

/** La ventana de la PC: el mismo servidor, sin ser de la tailnet. */
const ventana = (canal: string, ...args: unknown[]) => nucleo.llamarRemoto(canal, args, "pc", "127.0.0.1", { tailnet: false });
type Vista = { config: Awaited<ReturnType<typeof leerModelos>>["config"] };

test("guardar en la PC con una pantalla vieja no pisa el consejero que se guardó desde el celular", async () => {
  const vieja = ((await ventana("modelos:leer")) as Vista).config;
  await celular("modelos:cambiar", cambio("advisor", BASE.advisor, { opus: "fable" }));
  await ventana("modelos:guardar", { ...vieja, excluir: ["haiku"] }, vieja);
  assert.deepEqual(leer().advisor, { opus: "fable" });
  assert.deepEqual(leer().excluir, ["haiku"]);
  assert.deepEqual(leer().desconocido, BASE.desconocido);
});

test("si el celular y la PC cambiaron lo mismo, el Guardar de la PC no escribe nada", async () => {
  const vieja = ((await ventana("modelos:leer")) as Vista).config;
  await celular("modelos:cambiar", cambio("advisor", BASE.advisor, { sonnet: "fable" }));
  const antes = readFileSync(ruta, "utf8");
  await assert.rejects(ventana("modelos:guardar", { ...vieja, excluir: ["haiku"], advisor: {} }, vieja), /main\.modelosCambioOtro/);
  assert.equal(readFileSync(ruta, "utf8"), antes);
});
