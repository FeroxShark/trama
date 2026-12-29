// La cuenta de Claude elegida como principal (`cuentas preferir`) la siguen los chats nuevos, los que ya existen y los workers; el chat al
// que se le eligió una a mano queda con la suya. Reporte: con dos cuentas, cambiar la principal no llegaba a los chats que ya existían.
// Las decisiones se prueban simulando Windows y Linux; lider.ts entero, con el claude falso y todo dentro de una carpeta temporal.
import { after, test } from "node:test";
import { testPosix } from "./plataforma.ts";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { carpetaTemporal } from "../scripts/temporales.mjs";
import { main as cuentas } from "../electron/cli/cuentas.ts";
import { heredaCuentaClaude, type Pa } from "../electron/cli/pa/entorno.ts";
import { parsearCuentas } from "../electron/cuentas-varias.ts";
import { estadoCuenta } from "../src/paneles/cupos-tejido.ts";
import { cuentaQueToca, entornoCuenta } from "../electron/uso-cuentas.ts";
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

for (const [plat, home, c] of [["win32", "C:\\Users\\Ana", path.win32], ["linux", "/home/ana", path.posix]] as const) {
  const siempre = c.join(home, ".claude");
  const b = c.join(home, ".config", "trama", "cuentas", "b");
  const archivo = (preferida?: string) => () => JSON.stringify({ cuentas: [{ id: "b", proveedor: "claude" }], ...(preferida ? { preferidas: { claude: preferida } } : {}) });
  const toca = (cuenta: string | undefined, preferida: string | undefined, o: { aMano?: boolean; sinSesion?: boolean; vencida?: string; ven?: string[] } = {}) =>
    cuentaQueToca({ cuenta, aMano: o.aMano ?? false, sids: ["s1"] }, {}, home, plat, {
      leer: archivo(preferida),
      existe: (f) => !o.sinSesion && f === c.join(b, ".credentials.json"),
      vencida: (dir) => dir === o.vencida,
      ve: (dir) => (o.ven ?? [siempre, b]).includes(dir),
    });

  test(`${plat}: un chat que ya existe pasa a la principal, para los dos lados; el elegido a mano no`, () => {
    assert.deepEqual(toca(undefined, "b"), { cuenta: "b" });
    assert.deepEqual(toca("b", undefined), { cuenta: undefined });
    assert.deepEqual(toca(undefined, "b", { aMano: true }), { cuenta: undefined });
    assert.deepEqual(toca("b", undefined, { aMano: true }), { cuenta: "b" });
  });

  test(`${plat}: si la principal no puede seguir la conversación, queda la que tenía y dice por qué`, () => {
    assert.deepEqual(toca(undefined, "b", { sinSesion: true }), { cuenta: undefined, trabada: "sinSesion" });
    assert.deepEqual(toca(undefined, "b", { vencida: b }), { cuenta: undefined, trabada: "sinSesion" });
    assert.deepEqual(toca("b", undefined, { vencida: siempre }), { cuenta: "b", trabada: "sinSesion" });
    assert.deepEqual(toca(undefined, "b", { ven: [siempre] }), { cuenta: undefined, trabada: "sinConversacion" });
    // Sin nada hablado no hay qué perder.
    assert.deepEqual(toca(undefined, "b", { ven: [] }), { cuenta: "b" });
  });

  test(`${plat}: un worker de la cuenta de siempre no hereda la carpeta de la agregada del líder`, () => {
    const tmp = carpetaTemporal("hilos-cta-pa-");
    const f = path.join(tmp, "cuentas.json");
    writeFileSync(f, JSON.stringify({ cuentas: [{ id: "b", proveedor: "claude", dir: b }] }));
    const pa = (dir?: string) => ({ env: { TRAMA_CUENTAS: f, ...(dir ? { CLAUDE_CONFIG_DIR: dir } : {}) }, home, plat }) as unknown as Pa;
    assert.equal(heredaCuentaClaude(pa(plat === "win32" ? b.toUpperCase() : b)), true);
    assert.equal(heredaCuentaClaude(pa(c.join(home, "otra-mia"))), false, "una carpeta propia de la persona se respeta");
    assert.equal(heredaCuentaClaude(pa()), false);
  });
}

test("win32: la cuenta manda aunque el entorno traiga las variables escritas con otras mayúsculas", () => {
  const env = entornoCuenta({ Claude_Config_Dir: "C:\\otra", Anthropic_Api_Key: "x", Path: "p" }, "C:\\b", "win32");
  assert.deepEqual(env, { Path: "p", CLAUDE_CONFIG_DIR: "C:\\b" });
});

test("una cuenta con la sesión vencida no figura como «con sesión»: `cuentas` lo dice y la app lo recibe", async () => {
  const home = carpetaTemporal("hilos-cta-vencida-");
  const archivo = path.join(home, "cuentas.json");
  const dir = path.join(home, "cuentas", "vieja");
  mkdirSync(dir, { recursive: true });
  writeFileSync(archivo, JSON.stringify({ cuentas: [{ id: "vieja", proveedor: "claude", nombre: "Vieja" }] }));
  writeFileSync(path.join(dir, ".credentials.json"), JSON.stringify({ claudeAiOauth: { refreshTokenExpiresAt: 1000 } }));
  const env = { HOME: home, USERPROFILE: home, TRAMA_CUENTAS: archivo, PATH: "" };
  const listar = async (args: string[]) => {
    let salida = "";
    await cuentas(args, env, { out: (s) => void (salida += s), err: () => {} });
    return salida;
  };
  const lista = parsearCuentas(await listar(["--json"]))!;
  const vieja = lista.cuentas.find((c) => c.id === "vieja")!;
  assert.deepEqual([vieja.logueado, vieja.vencida], [true, true]);
  assert.equal(estadoCuenta([], undefined, vieja.logueado, 0, vieja.vencida).nivel, "vencida");
  assert.match(await listar([]), /vieja .*sesión vencida/);
});

// ------------------------------------------------------------------ lider.ts con el claude falso

const tmp = realpathSync(carpetaTemporal("hilos-cta-principal-"));
const siempre = path.join(tmp, ".claude");
const b = path.join(tmp, "config", "cuentas", "b");
const cuentasJson = path.join(tmp, "config", "cuentas.json");
const log = path.join(tmp, "claude.log");
mkdirSync(path.join(siempre, "projects"), { recursive: true });
mkdirSync(b, { recursive: true });
const preferir = (id: string | null) =>
  writeFileSync(cuentasJson, JSON.stringify({ cuentas: [{ id: "b", proveedor: "claude", nombre: "B" }, { id: "c", proveedor: "claude", nombre: "C" }, { id: "d", proveedor: "claude", nombre: "D" }], preferidas: id ? { claude: id } : {} }));
preferir(null);
writeFileSync(path.join(b, ".credentials.json"), "{}");
process.env.HOME = tmp;
process.env.HILOS_STATE = path.join(tmp, "estado");
process.env.HILOS_SESIONES = path.join(tmp, "sesiones");
process.env.CLAUDE_CONFIG_DIR = siempre;
process.env.TRAMA_CUENTAS = cuentasJson;
process.env.TRAMA_CUENTAS_HOME = tmp;
process.env.HILOS_CLAUDE = path.join(import.meta.dirname, "..", "scripts", "claude-falso.mjs");
process.env.TRAMA_FALSO_LOG = log;
process.env.TRAMA_FALSO_TRANSCRIPT = "1";
process.env.TRAMA_FALSO_MS = "5";

const lider = await import("../electron/lider.ts");
type Ev = { sid: string; e: { tipo: string; aviso?: { clase: string; motivo?: string } } };
const eventos: Ev[] = [];
lider.alEvento((sid, e) => eventos.push({ sid, e: e as Ev["e"] }));
after(() => lider.cerrarTodos(true));

const M = { modelo: "claude-opus-5-5", effort: "high" };
const fines = (sid: string) => eventos.filter((x) => x.sid === sid && x.e.tipo === "fin").length;
const avisos = (sid: string) => eventos.filter((x) => x.sid === sid && x.e.aviso?.clase === "cuentaSigue").map((x) => x.e.aviso!.motivo);
const arranques = (sid: string) =>
  readFileSync(log, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as { args?: string[]; configDir: string | null }).filter((x) => x.args?.includes(sid));
const carpeta = (sid: string) => arranques(sid).at(-1)!.configDir;
const guardado = async (sid: string) => (await lider.lideresApp()).find((l) => l.sid === sid)!;
async function turno(sid: string, antes: number) {
  await esperarHasta(() => fines(sid) > antes);
}
async function abrir(extra: { cuenta?: string } = {}) {
  const sid = await lider.nuevo({ ...M, texto: "hola", ...extra });
  await turno(sid, 0);
  return sid;
}
async function decir(sid: string) {
  const antes = fines(sid);
  await lider.mandar({ sid, texto: "sigo", ...M });
  await turno(sid, antes);
}

testPosix("un chat abierto pasa a la principal en su próximo mensaje, con la misma conversación, y vuelve", async () => {
  preferir(null);
  const sid = await abrir();
  assert.equal(carpeta(sid), siempre);
  preferir("b");
  await decir(sid);
  assert.equal(carpeta(sid), b);
  assert.ok(arranques(sid).at(-1)!.args!.includes("--resume"));
  assert.equal((await guardado(sid)).cuenta, "b");
  preferir(null);
  await decir(sid);
  assert.equal(carpeta(sid), siempre);
  assert.equal(arranques(sid).length, 3, "un arranque por cambio de cuenta");
  await decir(sid);
  assert.equal(arranques(sid).length, 3, "sin cambios no se relanza");
});

testPosix("al cambiar la principal, un chat sin proceso lo muestra ya y sale con ella; el nuevo también", async () => {
  preferir(null);
  const sid = await abrir();
  // Como al salir Trama: queda dormido, sin proceso.
  await lider.cerrarTodos(true);
  preferir("b");
  await lider.seguirCuentaPrincipal();
  assert.equal((await guardado(sid)).cuenta, "b");
  await decir(sid);
  assert.equal(carpeta(sid), b);
  assert.equal(carpeta(await abrir()), b);
});

testPosix("el chat al que se le eligió la cuenta a mano queda con la suya; elegir la principal es volver a seguirla", async () => {
  preferir(null);
  const enLaCaja = await abrir({ cuenta: "b" });
  const desdeElChat = await abrir();
  await lider.cambiarCuenta(desdeElChat, "b");
  for (const sid of [enLaCaja, desdeElChat]) {
    await decir(sid);
    assert.equal(carpeta(sid), b);
  }
  preferir("b");
  await lider.cambiarCuenta(enLaCaja, "claude");
  await lider.seguirCuentaPrincipal();
  await decir(enLaCaja);
  assert.equal(carpeta(enLaCaja), siempre);
  await lider.cambiarCuenta(enLaCaja, "b");
  preferir(null);
  await decir(enLaCaja);
  assert.equal(carpeta(enLaCaja), siempre);
});

testPosix("un chat guardado por una versión de antes: a mano sólo si se le había cambiado la cuenta", async () => {
  preferir(null);
  const nacido = await abrir();
  const cambiado = await abrir();
  delete (await guardado(nacido)).cuentaFija;
  const c = await guardado(cambiado);
  delete c.cuentaFija;
  c.cuentaAnterior = "b";
  preferir("b");
  await decir(nacido);
  await decir(cambiado);
  assert.equal(carpeta(nacido), b);
  assert.equal(carpeta(cambiado), siempre);
});

testPosix("si la principal no tiene sesión, el chat sigue con la que tenía y lo dice una vez", async () => {
  preferir(null);
  const sid = await abrir();
  preferir("c");
  await decir(sid);
  await decir(sid);
  assert.equal(carpeta(sid), siempre);
  assert.equal(arranques(sid).length, 1);
  assert.deepEqual(avisos(sid), ["sinSesion"]);
});

testPosix("si la principal no ve la conversación, el chat sigue con la que tenía y lo dice", async () => {
  preferir(null);
  const sid = await abrir();
  // La carpeta de la otra cuenta quedó con un `projects` propio: en ella hay algo que no se puede pasar al compartido, así que no se enlaza.
  const c = path.join(tmp, "config", "cuentas", "d");
  mkdirSync(path.join(c, "projects"), { recursive: true });
  writeFileSync(path.join(c, ".credentials.json"), "{}");
  for (const n of readdirSync(path.join(siempre, "projects"))) writeFileSync(path.join(c, "projects", n), "no es una carpeta");
  preferir("d");
  await decir(sid);
  assert.equal(carpeta(sid), siempre);
  assert.equal((await guardado(sid)).cuenta, undefined);
  assert.deepEqual(avisos(sid), ["sinConversacion"]);
});
