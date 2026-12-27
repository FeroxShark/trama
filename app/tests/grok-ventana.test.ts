// Grok en la ventana: los estados de la fila (electron/cuentas.ts), el login con código (electron/grok-login.ts) contra scripts/grok-falso.mjs, y lo que
// se ofrece para los workers. Nunca corre el `grok` de verdad ni lee una sesión.
import { after } from "node:test";
import nodeTest from "node:test";
import { testPosix as test } from "./plataforma.ts";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { correrReal, deAUno, estadoCuentas, sondearGrok, type Deps, type Salida } from "../electron/cuentas.ts";
import { grokListo, grokSinLanzar } from "../electron/grok.ts";
import { enlaceOficialGrok } from "../electron/grok-enlace.ts";
import { crearLoginGrok, leerLoginGrok, type DepsLoginGrok, type FaseGrok } from "../electron/grok-login.ts";
import { textoT } from "../electron/errores.ts";
import { SOLO_VENTANA, SOLO_VENTANA_LOCAL } from "../electron/canales/contrato.ts";
import { esGrok, validarConfig, leerConfig } from "../electron/modelos-tipos.ts";
import { loginGrokValido } from "../src/datos/grok.ts";
import { esperarHasta as esperar } from "./esperar.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

// En src/ los imports no llevan extensión (los resuelve Vite): acá se los lleva al .ts.
registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith(".") && !/\.\w+$/.test(spec) && ctx.parentURL?.startsWith("file:")) {
      const ts = path.resolve(path.dirname(fileURLToPath(ctx.parentURL)), spec + ".ts");
      if (existsSync(ts)) return next(spec + ".ts", ctx);
    }
    return next(spec, ctx);
  },
});
const { modelosPara, nombreDe } = await import("../src/paneles/modelos-borrador.ts");
const { grupoDe, reglaQueExcluye } = await import("../src/paneles/modelos-workers.ts");
/** Arrancar un programa con la máquina cargada puede tardar: el tope es holgado, se sigue apenas se cumple. */
const esperarHasta = (f: () => boolean) => esperar(f, { tope: 20_000 });

const FALSO = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "scripts", "grok-falso.mjs");
const tmp = carpetaTemporal("hilos-grok-");
after(() => rmSync(tmp, { recursive: true, force: true }));

let n = 0;
function caso(modo: string) {
  const home = path.join(tmp, `c${++n}`);
  const grokHome = path.join(home, ".grok");
  mkdirSync(grokHome, { recursive: true });
  const env: Record<string, string | undefined> = { HOME: home, GROK_HOME: grokHome, REPARTO_STATE: path.join(home, "reparto"), HILOS_GROK: FALSO, GROK_FALSO: modo, GROK_FALSO_LOG: path.join(home, "log"), XAI_API_KEY: "no-va", DISPLAY: ":9", PATH: [path.dirname(process.execPath), "/usr/bin", "/bin"].join(":") };
  const log = () => (existsSync(env.GROK_FALSO_LOG!) ? readFileSync(env.GROK_FALSO_LOG!, "utf8").trim().split("\n").map((l) => JSON.parse(l) as { pid: number; args: string[]; clave: string | null; display: string | null }) : []);
  return { home, env, auth: path.join(grokHome, "auth.json"), log };
}
const vive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
function login(c: ReturnType<typeof caso>, mas: Partial<DepsLoginGrok> = {}) {
  const fases: FaseGrok[] = [];
  const l = crearLoginGrok({ env: c.env, home: c.home, verificar: async () => existsSync(c.auth), avisar: (f) => fases.push(f), graciaMs: 100, ...mas });
  return { l, fases };
}
const deps = (c: ReturnType<typeof caso>, correr: Deps["correr"] = correrReal): Deps => ({ env: c.env, home: c.home, correr });

test("la fila de Grok: sin instalar, sin sesión, conectado, roto y sin contestar", async () => {
  const falta = caso("bien");
  assert.deepEqual(await sondearGrok({ ...deps(falta), env: { ...falta.env, HILOS_GROK: undefined, PATH: "/nada" }, esEjecutable: () => false }), { instalado: false, logueado: false, cuenta: null, error: null });
  assert.deepEqual(await sondearGrok(deps(caso("sin-sesion"))), { instalado: true, logueado: false, cuenta: null, error: null });
  const conArchivo = (modo: string) => {
    const c = caso(modo);
    writeFileSync(c.auth, "falsa");
    return c;
  };
  assert.deepEqual(await sondearGrok(deps(conArchivo("sin-sesion"))), { instalado: true, logueado: false, cuenta: null, error: null }, "hay archivo pero la sesión ya no vale");
  const roto = await sondearGrok(deps(conArchivo("roto")));
  assert.equal(roto.instalado, true);
  assert.equal(roto.logueado, false);
  assert.match(roto.error ?? "", /symbol lookup/);
  const colgado = conArchivo("colgado");
  const tarde: Deps["correr"] = (b, a, e) => correrReal(b, a, e, 200) as Promise<Salida>;
  assert.equal((await sondearGrok(deps(colgado, tarde))).error, textoT("main.grokTiempo"));
});

test("sin archivo de sesión no se lanza `grok`, y uno colgado no demora a los otros", async () => {
  const c = caso("colgado");
  assert.deepEqual(await sondearGrok(deps(c)), { instalado: true, logueado: false, cuenta: null, error: null });
  assert.equal(c.log().length, 0);
  const otros: Deps["correr"] = async () => ({ code: 0, stdout: "", stderr: "", tiempo: false, noExiste: true });
  const agy = async () => ({ instalado: false, logueado: false, cuenta: null, error: null });
  let veces = 0;
  let soltar = () => {};
  const lento = deAUno(() => (veces++, new Promise<Awaited<ReturnType<typeof sondearGrok>>>((ok) => (soltar = () => ok({ instalado: true, logueado: true, cuenta: null, error: null })))));
  // Ese sondeo no termina nunca: si se lo esperara, esto quedaría colgado.
  assert.equal((await estadoCuentas(deps(c, otros), agy, lento)).grok?.error, textoT("main.grokTiempo"));
  await estadoCuentas(deps(c, otros), agy, lento);
  assert.equal(veces, 1, "la segunda consulta espera al mismo");
  soltar();
});

test("lo que imprime el login: el enlace de dispositivo primero, y un código sin guion si el enlace lo trae", () => {
  assert.deepEqual(leerLoginGrok("Help: https://docs.x.ai/build\nOpen https://accounts.x.ai/oauth2/device\nand enter code: ABCD-1234\n"), { url: "https://accounts.x.ai/oauth2/device", codigo: "ABCD-1234", venceMs: null });
  const r = leerLoginGrok("Open https://accounts.x.ai/oauth2/device?user_code=WXYZ9876\nYour code WXYZ9876\n");
  assert.deepEqual(r, { url: "https://accounts.x.ai/oauth2/device?user_code=WXYZ9876", codigo: "WXYZ9876", venceMs: null });
});

test("un enlace ajeno antes del oficial: no corta ni se muestra", async () => {
  const { l } = login(caso("aviso-antes"));
  l.conectar();
  await esperarHasta(() => l.leer().fase !== "pidiendo");
  assert.equal(l.leer().fase, "codigo");
  assert.equal(l.leer().url, "https://accounts.x.ai/oauth2/device");
  l.cancelar();
});

test("conectado: queda anotado para reparto y la segunda vez no se vuelve a correr", async () => {
  const c = caso("bien");
  writeFileSync(c.auth, "falsa");
  const si = { instalado: true, logueado: true, cuenta: null, error: null };
  assert.deepEqual(await sondearGrok(deps(c)), si);
  assert.deepEqual(await sondearGrok(deps(c)), si);
  assert.equal(c.log().length, 1);
  assert.equal(c.log()[0]!.clave, null, "sin clave de API");
});

test("login que termina bien: da el código y al final queda listo", async () => {
  const c = caso("bien");
  const { l, fases } = login(c);
  assert.equal(l.conectar().fase, "pidiendo");
  await esperarHasta(() => l.leer().fase === "listo");
  // El código llega una línea después del enlace: si vienen en dos pedazos, `codigo` se avisa de nuevo para que la ventana lo vuelva a pedir.
  assert.deepEqual(fases.filter((f, i) => f !== fases[i - 1]), ["pidiendo", "codigo", "comprobando", "listo"]);
  assert.deepEqual(l.leer(), { fase: "listo" }, "el código no queda en memoria");
  const [uno] = c.log();
  assert.deepEqual(uno!.args, ["login", "--device-code"]);
  assert.equal(uno!.clave, null);
  assert.equal(uno!.display, null, "no abre el navegador de la PC");
  await l.salir();
  assert.equal(existsSync(c.auth), false);
});

test("login en curso: el código a la vista, uno solo a la vez, y cancelar mata el programa aunque no haga caso", async () => {
  const c = caso("terco");
  const { l, fases } = login(c);
  l.conectar();
  await esperarHasta(() => l.leer().codigo === "ABCD-1234");
  const e = l.leer();
  assert.equal(e.url, "https://accounts.x.ai/oauth2/device");
  assert.equal(e.codigo, "ABCD-1234");
  assert.ok(e.vence! > Date.now());
  assert.equal(l.conectar(), e, "pedirlo de nuevo devuelve el mismo");
  assert.equal(c.log().length, 1);
  const { pid } = c.log()[0]!;
  assert.deepEqual(l.cancelar(), { fase: "cancelado" });
  await esperarHasta(() => !vive(pid));
  assert.equal(fases.at(-1), "cancelado");
});

test("login que vence: por reloj o porque lo dice el programa, y no queda nada corriendo", async () => {
  const c = caso("espera");
  const { l } = login(c, { topeMs: 200 });
  l.conectar();
  await esperarHasta(() => l.leer().fase === "vencido");
  await esperarHasta(() => !vive(c.log()[0]!.pid));
  const d = login(caso("vence-solo"));
  d.l.conectar();
  await esperarHasta(() => d.l.leer().fase === "vencido");
});

test("login que falla: sale mal, no da el enlace, da uno ajeno, o termina sin sesión", async () => {
  const falla = login(caso("falla"));
  falla.l.conectar();
  await esperarHasta(() => falla.l.leer().fase === "fallo");
  assert.equal(falla.l.leer().error, "network unreachable");
  for (const [modo, clave] of [["mudo", "main.grokSinEnlace"], ["ajeno", "main.grokEnlaceAjeno"]] as const) {
    const c = caso(modo);
    const { l } = login(c, { topeEnlaceMs: 1500 });
    l.conectar();
    await esperarHasta(() => l.leer().fase === "fallo");
    assert.deepEqual(l.leer(), { fase: "fallo", error: textoT(clave) });
    await esperarHasta(() => c.log().every((x) => !vive(x.pid)));
  }
  const sin = login(caso("bien"), { verificar: async () => false });
  sin.l.conectar();
  await esperarHasta(() => sin.l.leer().fase === "fallo");
  assert.equal(sin.l.leer().error, textoT("main.grokLoginSinSesion"));
});

test("al salir de Trama no queda el login corriendo", async () => {
  const c = caso("terco");
  const { l } = login(c, { graciaMs: 60_000 });
  l.conectar();
  await esperarHasta(() => l.leer().fase === "codigo");
  l.cancelar();
  l.cerrar();
  await esperarHasta(() => !vive(c.log()[0]!.pid));
});

nodeTest("sin el programa no se lanza nada", () => {
  const l = crearLoginGrok({ env: {}, home: tmp, buscar: () => null, verificar: async () => true, avisar: () => {} });
  assert.deepEqual(l.conectar(), { fase: "fallo", error: textoT("main.grokFalta") });
});

nodeTest("sólo enlaces https de xAI, en el main y en la ventana", () => {
  for (const u of ["https://x.ai/device", "https://accounts.x.ai/oauth2/device?user_code=AB-12", "https://grok.com/link"]) assert.ok(enlaceOficialGrok(u), u);
  for (const u of ["http://x.ai/", "https://x.ai.malo.org/", "https://notx.ai/", "https://x.ai@malo.org/", "https://x.ai:8443/", "javascript:alert(1)", "", null]) assert.equal(enlaceOficialGrok(u), null, String(u));
  assert.equal(loginGrokValido({ fase: "codigo", url: "https://malo.org/", codigo: "ABCD-1234" }), null);
  assert.equal(loginGrokValido({ fase: "codigo", url: "https://x.ai/d", codigo: "<b>" })?.codigo, null);
  assert.equal(loginGrokValido(null), null);
});

nodeTest("lee el código de la salida o del enlace, y cuándo vence", () => {
  assert.equal(leerLoginGrok("Starting…"), null);
  assert.deepEqual(leerLoginGrok("Open https://accounts.x.ai/device?user_code=WXYZ-9876.\nExpires in 10 minutes\n"), { url: "https://accounts.x.ai/device?user_code=WXYZ-9876", codigo: "WXYZ-9876", venceMs: 600_000 });
  assert.deepEqual(leerLoginGrok("Go to https://x.ai/device\nCode: 7KQ2PL\n"), { url: "https://x.ai/device", codigo: "7KQ2PL", venceMs: null });
});

nodeTest("por la tailnet (el celular) no se conecta ni se ve el código; el navegador de la misma PC sí", () => {
  for (const c of ["grok:estado", "grok:conectar", "grok:cancelar", "grok:salir"]) {
    assert.ok(SOLO_VENTANA.includes(c), c);
    assert.ok(!SOLO_VENTANA_LOCAL.includes(c), c);
  }
});

test("Ajustes > Modelos sabe de Grok sin lanzar el programa", async () => {
  const c = caso("bien");
  const d = { env: c.env, home: c.home };
  assert.equal(grokSinLanzar({ ...d, buscar: () => null }), null, "sin instalar");
  assert.deepEqual(grokSinLanzar(d), { listo: false, modelos: [] }, "sin sesión");
  writeFileSync(c.auth, "falsa");
  const g = grokSinLanzar(d)!;
  assert.equal(g.listo, true);
  assert.ok(g.modelos.length > 0 && g.modelos.every((m) => m.slug.startsWith("grok-")));
  assert.equal(c.log().length, 0, "no se corrió nada");
  // Hay archivo, pero la última respuesta fue que la sesión no sirve: no se ofrece.
  await grokListo({ ...d, correrModelos: async () => ({ codigo: 1, salida: "You are not authenticated." }) });
  assert.deepEqual(grokSinLanzar(d), { listo: false, modelos: [] });
});

nodeTest("Grok para los tipos de tarea: con sesión, sólo los suyos y uno por esfuerzo; en el líder por defecto sí, orquestando no", () => {
  const modelos = [{ slug: "grok-4.6", nombre: "Grok 4.6", efforts: ["low", "high"] }];
  const ids = (g?: { listo: boolean; modelos: typeof modelos }) => modelosPara([], [], true, g).filter((m) => m.proveedor === "grok").map((m) => m.id);
  assert.deepEqual(ids({ listo: true, modelos }), ["grok:grok-4.6-low", "grok:grok-4.6-high"]);
  assert.deepEqual(ids({ listo: false, modelos }), []);
  assert.deepEqual(ids(), []);
  assert.equal(nombreDe("grok:grok-4.6-high", []), "Grok 4.6 · high");
  assert.equal(esGrok("grok:claude-opus-5-5-high"), false);
  const base = leerConfig({});
  assert.equal(validarConfig({ ...base, workers: { lectura: { modelo: "grok:grok-4.6-high" } } }).workers.lectura?.modelo, "grok:grok-4.6-high");
  assert.equal(validarConfig({ ...base, lider: { modelo: "grok:grok-4.6-high" } }).lider?.modelo, "grok:grok-4.6-high");
  assert.throws(() => validarConfig({ ...base, lider: { modelo: "grok:claude-opus-5-5-high" } }));
  assert.throws(() => validarConfig({ ...base, orquestacion: { ...base.orquestacion, modelo: { modelo: "grok:grok-4.6-high" } } }));
});

nodeTest("en «Modelos para workers» Grok tiene su grupo y su interruptor apaga el modelo entero", () => {
  const fila = { id: "grok:grok-4.6", proveedor: "grok", familia: "grok", familiaExcluir: "grok" } as Parameters<typeof grupoDe>[0];
  assert.equal(grupoDe(fila), "grok");
  assert.equal(reglaQueExcluye(fila, ["grok:grok-4.6-high"]), "grok:grok-4.6-high");
  assert.equal(reglaQueExcluye(fila, ["grok:grok-4.5"]), null);
});
