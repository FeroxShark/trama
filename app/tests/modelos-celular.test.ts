// Ajustes > Modelos desde el celular (tablero #2599): por la tailnet se cambia el dibujo del equipo, los modelos permitidos, el
// consejero, el contexto (`modelos:cambiar`) y las reglas de los líderes (`orquestacion:reglas`), con campos y valores de una lista
// cerrada que revisa el motor, y sin pisar lo que se cambió en la PC mientras tanto. Siempre contra un `modelos.json` de prueba.
import { after, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import { registerHooks } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { carpetaTemporal } from "../scripts/temporales.mjs";

registerHooks({
  resolve(spec, ctx, next) {
    // En src/ los imports no llevan extensión (los resuelve Vite): acá se los lleva al .ts.
    if (spec.startsWith(".") && !path.extname(spec) && ctx.parentURL?.startsWith("file:")) {
      const ts = path.resolve(path.dirname(fileURLToPath(ctx.parentURL)), spec + ".ts");
      if (existsSync(ts)) return next(spec + ".ts", ctx);
    }
    if (spec.startsWith(".") && spec.endsWith(".js") && ctx.parentURL?.includes("/electron/")) {
      const ts = path.join(path.dirname(fileURLToPath(ctx.parentURL)), spec.slice(0, -3) + ".ts");
      if (existsSync(ts)) return next(spec.slice(0, -3) + ".ts", ctx);
    }
    return next(spec, ctx);
  },
});

const tmp = carpetaTemporal("modelos-celular-");
const dir = carpetaTemporal("config-", tmp);
const ruta = path.join(dir, "modelos.json");
process.env.HOME = path.join(tmp, "home");
process.env.HILOS_STATE = carpetaTemporal("estado-", tmp);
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
const { cambiosCelular, CAMPOS_CELULAR, motivoVedadoCelular, TOPES_CELULAR, vedadoNuevo } = await import("../electron/modelos-celular.ts");
const { TIPOS } = await import("../electron/modelos-tipos.ts");
const { borradorDe, configDe } = await import("../src/paneles/modelos-borrador.ts");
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

test("un pedido mal armado se rechaza entero; guardar todo sigue siendo de la PC", async () => {
  const antes = readFileSync(ruta, "utf8");
  const ok = cambio("advisor", BASE.advisor, { opus: "fable" });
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
  const ahora = { ...structuredClone(c), excluir: [], permitir_max: true, advisor: { opus: "fable" as const }, orquestacion: { activo: false, preset_contexto: "ahorro" as const } };
  assert.deepEqual(cambiosCelular(c, ahora), [
    ...cambio("excluir", ["fable"], []),
    ...cambio("advisor", { sonnet: "opus" }, { opus: "fable" }),
    ...cambio("preset_contexto", "equilibrado", "ahorro"),
  ]);
});

test("abrir la pantalla y no tocar nada no manda cambios, con de todo en el archivo", async () => {
  poner({
    ...BASE,
    reparto: "auto",
    workers: { debug: { modelo: "claude-opus-5-5", effort: "high", fijo: true }, lectura: { modelo: "ollama:x" } },
    efforts_permitidos: { opus: ["low", "high"] },
    advisor_orquestador: { sonnet: "opus" },
    autocompact_lider: { defecto: null, por_modelo: {} },
    avances_vivo: false,
    orquestacion: { activo: true, modo: "trama", estilo: "equipo", cuando: "texto", cuando_texto: "Si tarda", ayudantes: 3, preset_contexto: "ahorro" },
    evitar_modelos_que_entrenan: false,
  });
  const c = (await leerModelos(undefined, ruta)).config;
  assert.deepEqual(cambiosCelular(c, configDe(borradorDe({ version: 1, ruta, existe: true, config: c, efectivo: null }))!), []);
});

test("«No entrenar»: desde el celular sólo se prende; se apaga desde la computadora", async () => {
  await celular("modelos:cambiar", cambio("evitar_modelos_que_entrenan", null, true));
  assert.equal(leer().evitar_modelos_que_entrenan, true);
  const antes = readFileSync(ruta, "utf8");
  await assert.rejects(celular("modelos:cambiar", cambio("evitar_modelos_que_entrenan", true, false)), /main\.modelosNoEntrenarSoloPc/);
  await assert.rejects(celular("modelos:cambiar", cambio("evitar_modelos_que_entrenan", true, null)), /main\.modelos(ValorCelular|NoEntrenarSoloPc)/);
  assert.equal(readFileSync(ruta, "utf8"), antes);
  // En la PC (mismo canal) se apaga, y desde el celular se vuelve a prender.
  await ventana("modelos:cambiar", cambio("evitar_modelos_que_entrenan", true, false));
  assert.equal(leer().evitar_modelos_que_entrenan, false);
  await celular("modelos:cambiar", cambio("evitar_modelos_que_entrenan", false, true));
  assert.equal(leer().evitar_modelos_que_entrenan, true);
});

const VEDADOS: [string, "entrena" | "api"][] = [
  ["opencode:opencode/big-pickle", "entrena"],
  ["dsh:opencode/big-pickle", "entrena"],
  ["opencode:opencode-go/beam-contributor", "entrena"],
  ["dsh:deepseek/deepseek-v4-flash", "api"],
  ["opencode:opencode/claude-opus-5-5", "api"],
  ["opencode:openrouter/algo/modelo", "api"],
];

test("desde el celular no se elige un modelo que entrena ni uno que se paga por uso", async () => {
  for (const m of ["claude-opus-5-5", "gemini-3.5-pro", "codex:gpt-6-high", "opencode:opencode/deepseek-v4.1-flash-free", "opencode:opencode-go/glm-5.3", "opencode:nvidia/deepseek-ai/x", "dsh:ollama/llama3"])
    assert.equal(motivoVedadoCelular(m), null, m);
  const antes = readFileSync(ruta, "utf8");
  for (const [modelo, motivo] of VEDADOS) {
    assert.equal(motivoVedadoCelular(modelo), motivo, modelo);
    const error = motivo === "entrena" ? /main\.modelosCelularEntrena/ : /main\.modelosCelularApi/;
    await assert.rejects(celular("modelos:cambiar", cambio("lider", BASE.lider, { modelo })), error, modelo);
    await assert.rejects(celular("modelos:cambiar", cambio("worker:debug", null, { modelo })), error, modelo);
    // Junto con algo que vale: no entra nada.
    await assert.rejects(celular("modelos:cambiar", [...cambio("advisor", BASE.advisor, { opus: "fable" }), ...cambio("worker:lectura", null, { modelo })]), error, modelo);
  }
  assert.equal(readFileSync(ruta, "utf8"), antes);
  // La PC sí.
  await ventana("modelos:cambiar", cambio("worker:debug", null, { modelo: "dsh:deepseek/deepseek-v4-flash" }));
  assert.equal(leer().workers.debug.modelo, "dsh:deepseek/deepseek-v4-flash");
});

test("lo que se eligió en la PC no se pisa ni traba otros cambios; ponerlo fijo es elegirlo", async () => {
  const pago = { modelo: "dsh:deepseek/deepseek-v4-flash" };
  poner({ ...BASE, lider: { modelo: "opencode:opencode/big-pickle" }, workers: { debug: pago } });
  await celular("modelos:cambiar", cambio("advisor", BASE.advisor, { opus: "fable" }));
  await celular("modelos:cambiar", cambio("worker:lectura", null, { modelo: "claude-haiku-5-5" }));
  assert.deepEqual(leer().workers.debug, pago);
  assert.equal(leer().lider.modelo, "opencode:opencode/big-pickle");
  await assert.rejects(celular("modelos:cambiar", cambio("worker:debug", pago, { ...pago, fijo: true })), /main\.modelosCelularApi/);
  await celular("modelos:cambiar", cambio("worker:debug", pago, { modelo: "claude-sonnet-5-5" }));
  assert.equal(leer().workers.debug.modelo, "claude-sonnet-5-5");
});

test("con varios modelos por tarea (`opciones`) se mira cada uno, y los que ya estaban pueden seguir", () => {
  const bueno = { modelo: "claude-sonnet-5-5" };
  const malo = "dsh:deepseek/deepseek-v4-flash";
  for (const opciones of [[malo], [{ modelo: malo }]]) assert.deepEqual(vedadoNuevo("worker:debug", bueno, { ...bueno, opciones }), { modelo: malo, motivo: "api" });
  assert.equal(vedadoNuevo("worker:debug", { ...bueno, opciones: [malo] }, { modelo: "claude-haiku-5-5", opciones: [malo] }), null);
  assert.equal(vedadoNuevo("excluir", [], [malo]), null);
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

// --- Un test por campo permitido y por campo prohibido ---------------------------------------------------------------

type Caso = { antes: unknown; valor: unknown; malos: unknown[]; queda: (j: any) => unknown };
const eleccion = { modelo: "claude-haiku-5-5", effort: "low", fijo: true };
const eleccionesMalas = [{ modelo: "nada" }, { modelo: "--flag" }, { modelo: "claude-opus-5-5", effort: "enorme" }, { modelo: "ollama:no-esta" }, { modelo: "claude-opus-5-5", comando: "x" }, "claude-opus-5-5"];
const CASOS: Record<string, Caso> = {
  lider: { antes: BASE.lider, valor: { modelo: "claude-sonnet-5-5", effort: "low" }, malos: [...eleccionesMalas, { modelo: "claude-opus-5-5", fijo: true }], queda: (j) => j.lider },
  ...Object.fromEntries(TIPOS.map((t): [string, Caso] => [`worker:${t}`, { antes: null, valor: eleccion, malos: [...eleccionesMalas, { ...eleccion, fijo: "si" }], queda: (j) => j.workers?.[t] }])),
  orq_modo: { antes: null, valor: "propia", malos: ["otra", 1], queda: (j) => j.orquestacion.modo },
  orq_estilo: { antes: null, valor: "equipo", malos: ["enorme", true], queda: (j) => j.orquestacion.estilo },
  orq_cuando: { antes: null, valor: "siempre", malos: ["nunca", {}], queda: (j) => j.orquestacion.cuando },
  orq_cuando_texto: { antes: null, valor: "Si tarda mucho", malos: [5, "a".repeat(5000)], queda: (j) => j.orquestacion.cuando_texto },
  orq_ayudantes: { antes: null, valor: 3, malos: [0, 99, 2.5, "3"], queda: (j) => j.orquestacion.ayudantes },
  perfil: { antes: "equilibrado", valor: "ahorro", malos: ["enorme", null, 1], queda: (j) => j.perfil },
  avances_vivo: { antes: true, valor: false, malos: ["no", null], queda: (j) => j.avances_vivo },
  seguir_solo: { antes: true, valor: false, malos: ["no", null], queda: (j) => j.seguir_solo },
  avisar_repetidos: { antes: true, valor: false, malos: ["no", 0], queda: (j) => j.avisar_repetidos },
  revisar_entre_si: { antes: true, valor: false, malos: ["false", null], queda: (j) => j.revisar_entre_si },
  excluir: { antes: ["fable"], valor: ["fable", "haiku"], malos: [["con espacio"], "fable", [1], null], queda: (j) => j.excluir },
  efforts_permitidos: { antes: null, valor: { opus: ["low", "high"] }, malos: [{ opus: ["enorme"] }, { "con espacio": [] }, { opus: "low" }, []], queda: (j) => j.efforts_permitidos },
  advisor: { antes: BASE.advisor, valor: { opus: "fable" }, malos: [{ opus: "sonnet" }, "opus"], queda: (j) => j.advisor },
  advisor_orquestador: { antes: null, valor: { sonnet: "opus" }, malos: [{ gemini: "opus" }], queda: (j) => j.advisor_orquestador },
  autocompact: { antes: BASE.autocompact, valor: { defecto: null, por_modelo: { ...BASE.autocompact.por_modelo, haiku: 200_000 } }, malos: [null, { defecto: 200_000, por_modelo: {} }], queda: (j) => j.autocompact },
  autocompact_lider: { antes: null, valor: { defecto: null, por_modelo: { ...BASE.autocompact.por_modelo, opus: 200_000 } }, malos: [{ defecto: null, por_modelo: { opus: 999 } }], queda: (j) => j.autocompact_lider },
  autocompact_orquestador: { antes: null, valor: { defecto: null, por_modelo: { ...BASE.autocompact.por_modelo, sonnet: 500_000 } }, malos: [{ defecto: null, por_modelo: { opus: "200000" } }], queda: (j) => j.autocompact_orquestador },
  preset_contexto: { antes: "equilibrado", valor: "ahorro", malos: ["enorme", null], queda: (j) => j.orquestacion.preset_contexto },
  evitar_modelos_que_entrenan: { antes: null, valor: true, malos: ["true", 1], queda: (j) => j.evitar_modelos_que_entrenan },
};

test("cada campo permitido tiene su caso", () => assert.deepEqual(Object.keys(CASOS).sort(), [...CAMPOS_CELULAR].sort()));

for (const [campo, c] of Object.entries(CASOS)) {
  test(`permitido «${campo}»: el celular lo cambia sin tocar lo demás, y un valor malo no escribe nada`, async () => {
    const antes = readFileSync(ruta, "utf8");
    for (const malo of c.malos) await assert.rejects(celular("modelos:cambiar", cambio(campo, c.antes, malo)), /main\.modelosValorCelular/, JSON.stringify(malo));
    assert.equal(readFileSync(ruta, "utf8"), antes);
    const avisos: string[] = [];
    const soltar = nucleo.escuchar((canal) => void avisos.push(canal));
    await celular("modelos:cambiar", cambio(campo, c.antes, c.valor));
    soltar();
    assert.deepEqual(c.queda(leer()), c.valor);
    assert.ok(avisos.includes("modelos:cambio"), "la PC abierta se entera sin recargar");
    assert.deepEqual(leer().desconocido, BASE.desconocido);
    assert.equal(leer().orquestacion.raro, 1);
  });
}

const PROHIBIDOS = [
  "reparto", "workers", "locales", "calidad", "nota_compactar", "compactar_quieto", "chat_limpio", "nota_compactar_pct", "nota_compactar_tarea_pct", "tope_vivos",
  "orquestacion", "cierre", "memoria_compartida", "permitir_max", "gemini", "claude", "sin_cupo", "destrabar", "topes_uso", "google_codigo_5h", "planes",
  "worker:otro", "claves", "version", "__proto__", "constructor",
];
for (const campo of PROHIBIDOS) {
  test(`prohibido «${campo}»: se rechaza el pedido entero, sin guardar la parte permitida`, async () => {
    const antes = readFileSync(ruta, "utf8");
    await assert.rejects(celular("modelos:cambiar", [...cambio("advisor", BASE.advisor, { opus: "fable" }), ...cambio(campo, null, {})]), /main\.modelosSoloPc/);
    assert.equal(readFileSync(ruta, "utf8"), antes);
  });
}

// --- Las reglas que sigue el modelo --------------------------------------------------------------------------------

const { rutaReglas } = await import("../electron/reglas-lider.ts");
type Regla = { id: string; titulo?: string; texto: string; activa: boolean; mia: boolean };
const reglas = async () => ((await celular("orquestacion:estado")) as { reglas: Regla[] }).reglas;
const guardadoReglas = () => JSON.parse(readFileSync(rutaReglas(), "utf8"));
const sinReglas = () => rmSync(rutaReglas(), { force: true });
const MIA = { id: "mia-a", titulo: "Verso", texto: "Hablá en verso", activa: true };

const REGLAS_SI: [string, object, () => unknown, unknown, boolean?][] = [
  ["apagar la de caché", { fabrica: { cache: { activa: false } } }, () => guardadoReglas().fabrica.cache.activa, false],
  ["editar la de caché", { fabrica: { cache: { texto: "Cuidá el caché" } } }, () => guardadoReglas().fabrica.cache.texto, "Cuidá el caché"],
  ["apagar la de avances", { fabrica: { avances: { activa: false } } }, () => leer().avances_vivo, false],
  ["editar la de avances", { fabrica: { avances: { texto: "Contá cada paso" } } }, () => guardadoReglas().fabrica.avances.texto, "Contá cada paso"],
  ["sumar una propia", { mias: [MIA] }, () => guardadoReglas().mias, [MIA]],
  ["editar una propia", { mias: [{ ...MIA, texto: "Hablá en prosa" }] }, () => guardadoReglas().mias[0].texto, "Hablá en prosa", true],
  ["apagar una propia", { mias: [{ ...MIA, activa: false }] }, () => guardadoReglas().mias[0].activa, false, true],
  ["borrar una propia", { mias: [] }, () => guardadoReglas().mias, [], true],
];
for (const [nombre, pedido, queda, espera, conUna] of REGLAS_SI) {
  test(`reglas, permitido: ${nombre} desde el celular`, async () => {
    sinReglas();
    if (conUna) await celular("orquestacion:reglas", { mias: [MIA] }, await reglas());
    const avisos: string[] = [];
    const soltar = nucleo.escuchar((canal) => void avisos.push(canal));
    await celular("orquestacion:reglas", pedido, await reglas());
    soltar();
    assert.deepEqual(queda(), espera);
    assert.ok(avisos.includes("orquestacion:cambio"), "la PC abierta se entera sin recargar");
  });
}

// Cada uno viaja junto con algo que sí vale: no tiene que entrar ni eso.
const VALE = { cache: { activa: false }, avances: { activa: false } };
const REGLAS_NO: [string, object][] = [
  ["un campo de más", { fabrica: VALE, comando: "x" }],
  ["la ruta del archivo", { fabrica: VALE, ruta: "/tmp/x" }],
  ["la versión", { fabrica: VALE, version: 2 }],
  ["una regla de fábrica que no existe", { fabrica: { ...VALE, otra: { activa: false } } }],
  ["un campo de más en una de fábrica", { fabrica: { ...VALE, avances: { comando: "x" } } }],
  ["un prendido que no es sí o no", { fabrica: { ...VALE, avances: { activa: "si" } } }],
  ["un campo de más en una propia", { fabrica: VALE, mias: [{ ...MIA, comando: "x" }] }],
  ["una propia que se hace pasar por una de fábrica", { fabrica: VALE, mias: [{ ...MIA, id: "cache" }] }],
  ["dos propias con el mismo id", { fabrica: VALE, mias: [MIA, MIA] }],
];
for (const [nombre, pedido] of REGLAS_NO) {
  test(`reglas, prohibido: ${nombre} rechaza el pedido entero`, async () => {
    sinReglas();
    const antes = readFileSync(ruta, "utf8");
    await assert.rejects(celular("orquestacion:reglas", pedido, await reglas()), /main\.modelosForma/);
    assert.equal(existsSync(rutaReglas()), false);
    assert.equal(readFileSync(ruta, "utf8"), antes);
  });
}

test("reglas: la PC y el celular a la vez no se pisan; sobre la misma, el segundo se entera y no escribe nada", async () => {
  sinReglas();
  const vista = await reglas();
  // La PC suma una mientras el celular tiene la pantalla abierta.
  await ventana("orquestacion:reglas", { mias: [MIA] }, vista);
  const otra = { id: "mia-b", titulo: "Corto", texto: "Respondé corto", activa: true };
  await celular("orquestacion:reglas", { mias: [otra] }, vista);
  assert.deepEqual(guardadoReglas().mias.map((m: { id: string }) => m.id).sort(), ["mia-a", "mia-b"]);
  // Las dos editan la misma: gana la primera.
  const misma = await reglas();
  await ventana("orquestacion:reglas", { mias: [{ ...MIA, texto: "de la PC" }, otra] }, misma);
  await assert.rejects(celular("orquestacion:reglas", { fabrica: { cache: { activa: false } }, mias: [{ ...MIA, texto: "del celular" }, otra] }, misma), /main\.modelosCambioEnPc/);
  assert.equal(guardadoReglas().mias.find((m: { id: string }) => m.id === "mia-a").texto, "de la PC");
  assert.equal(guardadoReglas().fabrica.cache.activa, undefined);
  // Sin lo que se veía no se sabe qué se tocó.
  await assert.rejects(celular("orquestacion:reglas", { mias: [] }), /main\.modelosForma/);
});

test("reglas: lo que cambia el celular queda con su fecha, y un cambio posterior en la PC se la saca", async () => {
  sinReglas();
  type Marcada = Regla & { celular?: string };
  const marcadas = async () => Object.fromEntries(((await reglas()) as Marcada[]).filter((r) => r.celular).map((r) => [r.id, r.celular!]));
  await ventana("orquestacion:reglas", { mias: [MIA] }, await reglas());
  assert.deepEqual(await marcadas(), {});
  assert.equal(guardadoReglas().celular, undefined);
  const antes = Date.now();
  await celular("orquestacion:reglas", { fabrica: { cache: { texto: "Cuidá el caché" } } }, await reglas());
  await celular("orquestacion:reglas", { mias: [{ ...MIA, texto: "Hablá en prosa" }] }, await reglas());
  await celular("orquestacion:reglas", { fabrica: { avances: { activa: false } } }, await reglas());
  const m = await marcadas();
  assert.deepEqual(Object.keys(m).sort(), ["avances", "cache", "mia-a"]);
  for (const cuando of Object.values(m)) assert.ok(Date.parse(cuando) >= antes, cuando);
  // La regla propia se guarda sin claves nuevas: una versión vieja de Trama no la pierde.
  assert.deepEqual(Object.keys(guardadoReglas().mias[0]).sort(), ["activa", "id", "texto", "titulo"]);
  // Guardar en la PC sólo saca la marca de lo que cambia.
  await ventana("orquestacion:reglas", { mias: [{ ...MIA, texto: "de la PC" }] }, await reglas());
  await ventana("orquestacion:reglas", { fabrica: { avances: { activa: true } } }, await reglas());
  assert.deepEqual(Object.keys(await marcadas()), ["cache"]);
});

test("reglas: prender o apagar los avances desde Modelos también deja (y saca) la marca", async () => {
  sinReglas();
  const marca = async () => ((await reglas()) as (Regla & { celular?: string })[]).find((r) => r.id === "avances")!.celular;
  const avisos: string[] = [];
  const soltar = nucleo.escuchar((canal) => void avisos.push(canal));
  await celular("modelos:cambiar", cambio("avances_vivo", true, false));
  soltar();
  assert.ok(await marca());
  assert.ok(avisos.includes("orquestacion:cambio"));
  await ventana("modelos:cambiar", cambio("avances_vivo", false, true));
  assert.equal(await marca(), undefined);
  // Y con el Guardar entero de la PC (`modelos:guardar`).
  await celular("modelos:cambiar", cambio("avances_vivo", true, false));
  await celular("modelos:cambiar", cambio("avances_vivo", false, true));
  assert.ok(await marca());
  const visto = (await ventana("modelos:leer")) as { config: Record<string, unknown> };
  await ventana("modelos:guardar", { ...visto.config, avances_vivo: false }, visto.config);
  assert.equal(await marca(), undefined);
});
