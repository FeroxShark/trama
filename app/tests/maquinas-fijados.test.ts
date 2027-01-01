// Un chat fijado arriba en un aparato se ve fijado en todos: el fijado vive en la máquina dueña del chat (nombres.ts, maquinas.ts).
// Este proceso es la laptop y otro proceso es la PC (tests/fixtures/motor-otra.ts), dos núcleos de verdad que se apuntan.
// Lo que depende del momento exacto (motor viejo, algo que cambia mientras viaja) va con el almacén de verdad y un cliente falso.
import { after, test } from "node:test";
import { testPosix } from "./plataforma.ts";
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import http from "node:http";
import { registerHooks } from "node:module";
import { createServer, type AddressInfo } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { carpetaTemporal } from "../scripts/temporales.mjs";
import { esperarHasta } from "./esperar.ts";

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
const tmp = carpetaTemporal("hilos-fijados-");
after(() => rmSync(tmp, { recursive: true, force: true }));
const entorno = (quien: string) => ({
  HOME: path.join(tmp, quien, "casa"),
  HILOS_STATE: path.join(tmp, quien, "estado"),
  HILOS_SESIONES: path.join(tmp, quien, "sesiones"),
  CLAUDE_CONFIG_DIR: path.join(tmp, quien, "claude"),
  PA_STATE: path.join(tmp, quien, "pa"),
  PA_FALSO_LOG: path.join(tmp, quien, "pa.log"),
  HILOS_PA: path.join(raiz, "scripts", "pa-falso.sh"),
  HILOS_CLAUDE: path.join(raiz, "scripts", "claude-falso.mjs"),
  HILOS_HISTORIAL: "0",
  HILOS_CLAUDE_SETTINGS: path.join(tmp, quien, "claude-settings.json"),
});
const LAPTOP = entorno("laptop");
const PC = entorno("pc");
for (const k of ["XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_CACHE_HOME", "XDG_STATE_HOME"]) delete process.env[k];
Object.assign(process.env, LAPTOP);
for (const e of [LAPTOP, PC]) for (const d of [e.HOME, e.HILOS_STATE, e.PA_STATE]) mkdirSync(d, { recursive: true });
for (const e of [LAPTOP, PC]) writeFileSync(path.join(e.HILOS_STATE, "preload.cjs"), "");

const LAPTOP_IP = `127.78.${(process.pid >> 8) & 255}.${(process.pid & 255) || 1}`;
const PC_IP = "127.0.0.2";
const puertoLibre = (ip: string) =>
  new Promise<number>((ok) => {
    const s = createServer().listen(0, ip, () => {
      const p = (s.address() as AddressInfo).port;
      s.close(() => ok(p));
    });
  });

let pc: ChildProcess;
after(() => void pc?.kill("SIGKILL"));
function arrancarPc(puerto: number) {
  pc = spawn(process.execPath, [path.join(raiz, "tests", "fixtures", "motor-otra.ts")], { env: { ...process.env, ...PC, PUERTO: String(puerto) }, stdio: ["ignore", "pipe", "inherit"] });
  return new Promise<void>((ok, mal) => {
    pc.stdout!.on("data", () => ok());
    pc.on("exit", (c) => mal(new Error(`la PC salió con ${c}`)));
  });
}
const matarPc = () => new Promise<void>((ok) => (pc.once("exit", () => ok()), pc.kill("SIGKILL")));

/** Un pedido al motor de la PC, como el celular. */
const enPc = (puerto: number, canal: string, ...args: unknown[]) =>
  new Promise<unknown>((ok, mal) => {
    const cuerpo = JSON.stringify({ canal, args });
    const req = http.request(
      { host: PC_IP, port: puerto, path: "/rpc", method: "POST", agent: false, headers: { origin: `http://${PC_IP}:${puerto}`, "x-trama-cliente": "cccccccccccccccccccccccc", "content-type": "application/json", "content-length": Buffer.byteLength(cuerpo) } },
      (res) => {
        let t = "";
        res.on("data", (b) => (t += b));
        res.on("end", () => {
          const j = JSON.parse(t) as { ok: boolean; valor?: unknown; error?: string };
          if (j.ok) ok(j.valor);
          else mal(new Error(j.error ?? `HTTP ${res.statusCode} ${t}`));
        });
      },
    );
    req.on("error", mal);
    req.end(cuerpo);
  });

const ancladosDe = async (p: Promise<unknown>) => ((await p) as { anclados: string[] }).anclados;
const guardados = (e: typeof PC) => (JSON.parse(readFileSync(path.join(e.HILOS_STATE, "nombres.json"), "utf8")) as { anclados: string[] }).anclados;
const TOPE = { tope: 20_000, cada: 25 };
/** El motor avisa antes de terminar de escribir: el archivo puede no existir todavía (o estar a medio cambiar). */
const quedaGuardado = async (e: typeof PC, ids: string[]) => {
  const leer = () => {
    try {
      return guardados(e);
    } catch {
      return null;
    }
  };
  await esperarHasta(() => String(leer()) === String(ids), TOPE).catch(() => assert.deepEqual(leer(), ids));
};

testPosix("dos motores: fijar y soltar desde cualquiera se ve en los dos, también con uno caído en el medio", async () => {
  const [puertoLaptop, puertoPc] = [await puertoLibre(LAPTOP_IP), await puertoLibre(PC_IP)];
  const maquinas = (e: typeof PC, esta: string, id: string, url: string) =>
    writeFileSync(path.join(e.HILOS_STATE, "maquinas.json"), JSON.stringify({ version: 1, esta, maquinas: [{ id, nombre: id, url }] }));
  maquinas(PC, "pc", "laptop", `http://${LAPTOP_IP}:${puertoLaptop}`);
  maquinas(LAPTOP, "laptop", "pc", `http://${PC_IP}:${puertoPc}`);
  // Uno de la PC que la laptop ya tenía fijado de antes: guardado acá, con su prefijo.
  writeFileSync(path.join(LAPTOP.HILOS_STATE, "nombres.json"), JSON.stringify({ version: 1, anclados: ["pc:de-antes"] }));
  await arrancarPc(puertoPc);

  const nucleo = await import("../electron/nucleo.ts");
  const { crearRemoto } = await import("../electron/remoto.ts");
  nucleo.armarNucleo();
  after(() => nucleo.correrSalida());
  const r = crearRemoto({
    dist: LAPTOP.HILOS_STATE,
    preload: path.join(LAPTOP.HILOS_STATE, "preload.cjs"),
    nombres: [LAPTOP_IP],
    propias: [],
    entra: async (ip) => ip.startsWith("127."),
    llamar: nucleo.llamarRemoto,
    consulta: () => ({}),
    seFue: nucleo.soltarRemoto,
    changelog: "",
  });
  // Lo que ve la ventana de la laptop sin volver a pedirlo.
  let ventana: string[] = [];
  const historia: string[][] = [];
  nucleo.escuchar((c, d) => {
    if (c === "nombres:cambio") historia.push((ventana = (d as { anclados: string[] }).anclados));
  });
  nucleo.escuchar(r.difundir);
  await r.escuchar(LAPTOP_IP, puertoLaptop);

  const enLaptop = (canal: string, ...args: unknown[]) => nucleo.llamarLocal(canal, args, "prueba", "ventana");
  const veLaptop = () => ancladosDe(enLaptop("nombres:leer"));
  const vePc = () => ancladosDe(enPc(puertoPc, "nombres:leer"));
  /** Las dos ven esto, en este orden (con los ids como los nombra la PC). */
  const ambas = async (ids: string[], que: string) => {
    const otra = ids.map((id) => (id.startsWith("laptop:") ? id.slice(7) : `pc:${id}`));
    await esperarHasta(async () => String(await vePc()) === String(ids) && String(await veLaptop()) === String(otra), TOPE).catch(async () => assert.deepEqual({ pc: await vePc(), laptop: await veLaptop() }, { pc: ids, laptop: otra }, que));
  };

  await ambas(["de-antes"], "lo fijado de antes pasa a su dueña");
  await quedaGuardado(PC, ["de-antes"]);

  await enPc(puertoPc, "nombres:anclar", "a1", true);
  await esperarHasta(() => ventana.includes("pc:a1"), TOPE);
  await enLaptop("nombres:anclar", "l1", true);
  await enLaptop("nombres:anclar", "pc:a2", true);
  await ambas(["de-antes", "a1", "laptop:l1", "a2"], "fijar desde cualquiera, en el orden en que se fijó");
  await quedaGuardado(PC, ["de-antes", "a1", "a2"]);
  await quedaGuardado(LAPTOP, ["l1"]);

  await enLaptop("nombres:anclar", "pc:a1", false);
  await ambas(["de-antes", "laptop:l1", "a2"], "soltar desde la laptop uno de la PC");
  await enPc(puertoPc, "nombres:anclar", "laptop:l1", false);
  await ambas(["de-antes", "a2"], "soltar desde la PC uno de la laptop");
  // Archivar desde la laptop un chat de la PC también lo suelta.
  await enLaptop("leidos:marcar", "settle:pc:de-antes", 100);
  await ambas(["a2"], "archivar suelta");
  await enPc(puertoPc, "nombres:anclar", "a3", true);
  await ambas(["a2", "a3"], "queda todo al día antes del corte");

  // La PC se cae: lo que se conocía sigue, y lo que se hace mientras tanto se ve acá y espera.
  historia.length = 0;
  await matarPc();
  await esperarHasta(() => nucleo.estadoMaquinas().otras[0]!.fase === "caida", TOPE);
  assert.deepEqual(await veLaptop(), ["pc:a2", "pc:a3"]);
  await enLaptop("nombres:anclar", "pc:a2", false);
  await enLaptop("nombres:anclar", "pc:a4", true);
  assert.deepEqual(await veLaptop(), ["pc:a3", "pc:a4"]);
  // a4 siguió en un chat limpio allá sin que la laptop se entere: fijar el de antes fija el que sigue.
  writeFileSync(path.join(PC.HILOS_STATE, "sigue-en.json"), JSON.stringify({ version: 1, sigue: [{ de: "a4", a: "a5", ts: Math.ceil(Date.now() / 1000) + 60 }] }));
  await arrancarPc(puertoPc);
  await ambas(["a3", "a5"], "al volver, se manda lo que esperaba");
  assert.ok(historia.every((v) => v.includes("pc:a3")), "lo que no se tocó no parpadeó");
  assert.ok(historia.every((v) => !v.includes("pc:a2")), "lo soltado con la PC caída no volvió");
});

/** El almacén de la laptop con una PC de mentira, que contesta con otro almacén (`alla`). */
async function armar(o: { acceso?: "si" | "leer"; viejo?: "sin-hora" | "sin-canal"; antes?: string[] } = {}) {
  const { crearMaquinas } = await import("../electron/maquinas.ts");
  const { almacenNombres } = await import("../electron/nombres.ts");
  const { HUELLA, PROTOCOLO } = await import("../electron/maquinas-contrato.ts");
  const dir = carpetaTemporal("hilos-fijados-u-");
  const archivo = path.join(dir, "laptop.json");
  if (o.antes) writeFileSync(archivo, JSON.stringify({ version: 1, anclados: o.antes }));
  const aca = almacenNombres(archivo, writeFile);
  const alla = almacenNombres(path.join(dir, "pc.json"), writeFile);
  const saludo = { version: 1, protocolo: PROTOCOLO, huella: HUELLA, maquina: "pc" };
  const pedidos: unknown[][] = [];
  const vistas: string[][] = [];
  aca.alCambiar((c) => vistas.push(c.anclados));
  let avisar!: (e: unknown) => void;
  let evento!: (canal: string, d: unknown) => void;
  let antesDeContestar: (() => unknown) | null = null;
  /** Una versión anterior: no dice la hora, y no la mira. */
  const como = (c: object) => (o.viejo === "sin-hora" ? { ...c, anclados_ts: undefined } : c);
  alla.alCambiar((c) => o.viejo !== "sin-canal" && evento("nombres:cambio", como(c)));
  const m = crearMaquinas({
    config: { version: 1, esta: "laptop", nombre: "Laptop", color: null, maquinas: [{ id: "pc", nombre: "PC", url: "http://127.0.0.2:1" }], malas: [] } as never,
    alEvento: () => {},
    alCambio: () => {},
    fijados: aca,
    cliente: (op) => {
      avisar = op.alCambiar as never;
      evento = op.alEvento as never;
      return {
        estado: () => ({ fase: "conectada", saludo, acceso: "si" }) as never,
        async pedir(canal, a = []) {
          if (!canal.startsWith("nombres:")) return undefined;
          if (o.viejo === "sin-canal") throw new Error(`canal desconocido: ${canal}`);
          if (canal === "nombres:leer") return como(await alla.leer());
          pedidos.push(a);
          await alla.anclar(a[0], a[1], o.viejo ? undefined : a[2]);
          const f = antesDeContestar;
          antesDeContestar = null;
          await f?.();
        },
        cerrar() {},
      };
    },
  })!;
  aca.conMaquinas({ esta: "laptop", ids: ["pc"], mandar: (x) => m.mandarFijados(x) });
  const ve = async () => (await aca.leer()).anclados;
  return {
    aca, alla, pedidos, vistas, ve,
    conectar: () => avisar({ fase: "conectada", saludo, acceso: o.acceso ?? "si" }),
    caer: () => avisar({ fase: "caida", saludo: null, acceso: "no" }),
    mientrasViaja: (f: () => unknown) => (antesDeContestar = f),
    /** Lo que tiene guardado la laptop de chats de la PC sin mandar. */
    falta: () => aca.pendientes("pc"),
    listo: (ids: string[]) => esperarHasta(async () => String(await ve()) === String(ids) && !(await aca.pendientes("pc")).length),
  };
}

test("motor viejo que no dice la hora: se ve lo suyo y se le fija y suelta igual", async () => {
  const t = await armar({ viejo: "sin-hora", antes: ["l1", "pc:x"] });
  await t.alla.anclar("a1", true);
  t.conectar();
  await t.listo(["l1", "pc:a1", "pc:x"]);
  await t.aca.anclar("pc:a1", false);
  await t.listo(["l1", "pc:x"]);
  assert.deepEqual((await t.alla.leer()).anclados, ["x"]);
});

test("motor viejo que no conoce los fijados, o sólo lectura: queda guardado acá, como siempre", async () => {
  for (const o of [{ viejo: "sin-canal" }, { acceso: "leer" }] as const) {
    const t = await armar({ ...o, antes: ["pc:x"] });
    t.conectar();
    await t.aca.anclar("pc:y", true);
    await t.aca.anclar("pc:x", false);
    await t.aca.anclar("l1", true);
    assert.deepEqual(await t.ve(), ["pc:y", "l1"]);
    assert.deepEqual((await t.alla.leer()).anclados, []);
    assert.equal((await t.falta()).length, 2);
  }
});

test("soltar uno mientras el fijarlo está viajando no lo deja fijado", async () => {
  const t = await armar();
  t.conectar();
  t.mientrasViaja(() => t.aca.anclar("pc:a", false));
  await t.aca.anclar("pc:a", true);
  await t.listo([]);
  assert.deepEqual((await t.alla.leer()).anclados, []);
  // Un solo prendido: ya soltado, no volvió a aparecer.
  assert.deepEqual(t.vistas.map(String), ["pc:a", ""]);
});

test("soltado acá con la otra caída, pero allá lo volvieron a fijar después: queda fijado", async () => {
  const t = await armar();
  await t.alla.anclar("a", true);
  t.conectar();
  await t.listo(["pc:a"]);
  t.caer();
  await t.aca.anclar("pc:a", false);
  assert.deepEqual(await t.ve(), []);
  await t.alla.anclar("a", false);
  await t.alla.anclar("a", true, Date.now() + 5000);
  t.conectar();
  await t.listo(["pc:a"]);
});

test("un pendiente cuyo chat sigue en otro se manda con el nuevo; reiniciar con la otra caída no pierde nada", async () => {
  const t = await armar();
  await t.alla.anclar("a", true);
  t.conectar();
  await t.listo(["pc:a"]);
  t.caer();
  await t.aca.anclar("pc:b", true);
  await t.aca.relevarAnclado("pc:b", "pc:c");
  assert.deepEqual(await t.ve(), ["pc:a", "pc:c"]);
  t.conectar();
  await t.listo(["pc:a", "pc:c"]);
  assert.deepEqual(t.pedidos.map((p) => p[0]), ["c"]);
});

/** Se cae la conexión después de que la PC hizo lo pedido y antes de que conteste. */
const cortar = (t: Awaited<ReturnType<typeof armar>>) => () => {
  t.caer();
  throw new Error("ECONNRESET");
};

test("un «fijar» que se repite tras un corte no revive lo que allá ya se soltó; fijarlo de nuevo a mano, sí", async () => {
  const t = await armar();
  t.conectar();
  t.mientrasViaja(cortar(t));
  await t.aca.anclar("pc:a", true);
  await esperarHasta(async () => (await t.alla.leer()).anclados.length === 1);
  await t.alla.anclar("a", false);
  t.conectar();
  await t.listo([]);
  assert.equal(t.pedidos.length, 2, "el pendiente se mandó otra vez");
  assert.deepEqual((await t.alla.leer()).anclados, []);
  await t.aca.anclar("pc:a", true);
  await t.listo(["pc:a"]);
  await t.alla.anclar("a", false);
  await t.listo([]);
  await t.alla.anclar("a", true);
  await t.listo(["pc:a"]);
});

test("lo mismo con el reloj de la laptop un día adelantado", async (c) => {
  const t = await armar();
  const real = Date.now;
  // El almacén de la laptop pone la hora al fijar; el de la PC, al recibirlo y al soltarlo.
  c.mock.method(Date, "now", () => real() + 86_400_000);
  await t.aca.anclar("pc:a", true);
  c.mock.restoreAll();
  t.mientrasViaja(cortar(t));
  t.conectar();
  await esperarHasta(async () => (await t.alla.leer()).anclados.length === 1);
  await t.alla.anclar("a", false);
  t.conectar();
  await t.listo([]);
  assert.deepEqual((await t.alla.leer()).anclados, []);
  await t.aca.anclar("pc:a", true);
  await t.listo(["pc:a"]);
});

test("un corte a mitad de una tanda no manda de nuevo lo que ya contestó", async () => {
  const t = await armar();
  await t.aca.anclar("pc:a", true);
  await t.aca.anclar("pc:b", true);
  t.mientrasViaja(() => t.caer());
  t.conectar();
  await esperarHasta(async () => (await t.falta()).length === 1);
  assert.deepEqual(await t.ve(), ["pc:a", "pc:b"], "sin parpadear");
  await t.alla.anclar("a", false);
  t.conectar();
  await t.listo(["pc:b"]);
  assert.deepEqual(t.pedidos.map((p) => p[0]), ["a", "b"]);
});

test("soltar siempre suelta: fijado en los dos lados sin conexión, y con un soltado viejo pendiente", async () => {
  const t = await armar();
  await t.aca.anclar("pc:a", true);
  await t.alla.anclar("a", true);
  await t.aca.anclar("pc:a", false);
  t.conectar();
  await t.listo([]);
  assert.deepEqual((await t.alla.leer()).anclados, []);

  // Soltado sin conexión; allá lo volvieron a fijar después, y llega la noticia antes de poder mandar nada.
  const u = await armar({ acceso: "leer" });
  await u.alla.anclar("b", true);
  u.conectar();
  await esperarHasta(async () => String(await u.ve()) === "pc:b");
  await u.aca.anclar("pc:b", false);
  await u.alla.anclar("b", false);
  await u.alla.anclar("b", true, Date.now() + 5000);
  await esperarHasta(async () => String(await u.ve()) === "pc:b");
  await u.aca.anclar("pc:b", false);
  assert.deepEqual(await u.ve(), []);
});

test("si la otra máquina no pudo leer lo suyo, queda lo que se conocía", async () => {
  const { almacenNombres, fijadosDe } = await import("../electron/nombres.ts");
  const dir = carpetaTemporal("hilos-fijados-r-");
  // Bloqueado (acá, una carpeta en su lugar) y roto sin respaldo; uno que no existe sí es «no hay».
  mkdirSync(path.join(dir, "bloqueado.json"));
  writeFileSync(path.join(dir, "roto.json"), "{roto");
  const dice = async (f: string) => fijadosDe(await almacenNombres(path.join(dir, f), writeFile).leer());
  assert.equal(await dice("bloqueado.json"), null);
  assert.equal(await dice("roto.json"), null);
  assert.deepEqual(await dice("no-existe.json"), { lista: [], reloj: 0 });
});
