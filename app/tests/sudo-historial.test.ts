// El historial de sudo (electron/sudo-historial.ts): qué se muestra de la auditoría, las contraseñas que fallaron y quién lo puede leer.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { appendFileSync, chmodSync, existsSync, mkdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { POSIX } from "./plataforma.ts";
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

const tmp = carpetaTemporal("trama-sudo-historial-");
after(() => rmSync(tmp, { recursive: true, force: true }));
const casa = path.join(tmp, "casa");
mkdirSync(casa, { recursive: true });
process.env.HOME = casa;
process.env.USERPROFILE = casa;
process.env.LOCALAPPDATA = path.join(casa, "AppData", "Local");
for (const k of ["XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_CACHE_HOME", "XDG_STATE_HOME"]) delete process.env[k];
process.env.HILOS_STATE = path.join(tmp, "estado");
process.env.HILOS_SESIONES = path.join(tmp, "sesiones");
process.env.CLAUDE_CONFIG_DIR = path.join(tmp, "claude");
process.env.PA_STATE = path.join(tmp, "pa");
process.env.HILOS_HISTORIAL = "0";
process.env.HILOS_PRUEBA = "1";

const { leerHistorialSudo, MAX_HISTORIAL, rutaAuditoria } = await import("../electron/sudo-historial.ts");
const { auditorEnDisco, crearSudoPedidos } = await import("../electron/sudo-pedidos.ts");
const nucleo = await import("../electron/nucleo.ts");
const { esperarHasta } = await import("./esperar.ts");
nucleo.armarNucleo();

const AHORA = 1_800_000_000_000;
const HORA = 3_600_000;
const linea = (x: Record<string, unknown>) => `${JSON.stringify({ id: "x", lider: "sid", maquina: "local", comandoPedido: "id", comandoFinal: "id", editado: false, estado: "ejecutado", codigo: 0, ts: AHORA, ...x })}\n`;

test("leerHistorialSudo: lo último primero, con tope; las fallidas de 24 h se cuentan todas y una línea rota no tira", () => {
  const ruta = path.join(tmp, "a.jsonl");
  assert.deepEqual(leerHistorialSudo(false, { ruta }), { encendido: false, registros: [], fallidas: 0 }, "sin archivo");
  writeFileSync(ruta, linea({ id: "vieja", estado: "clave_incorrecta", ts: AHORA - 25 * HORA }) + linea({ id: "mala", estado: "clave_incorrecta", ts: AHORA - 23 * HORA }) + "{rota\n" + linea({ id: "rara", estado: "otra-cosa" }));
  for (let i = 0; i < MAX_HISTORIAL + 5; i++) appendFileSync(ruta, linea({ id: `n${i}`, origen: { comprobado: true, nombre: "ana", proyecto: "atlas", secreto: "no-sale" }, clave: "no-sale" }));
  const h = leerHistorialSudo(true, { ruta, ahora: AHORA });
  assert.equal(h.registros.length, MAX_HISTORIAL);
  assert.equal(h.registros[0]!.id, `n${MAX_HISTORIAL + 4}`);
  assert.equal(h.fallidas, 1, "la de hace 23 h, aunque ya no entre en la lista");
  assert.doesNotMatch(JSON.stringify(h), /no-sale/, "sólo los campos que se muestran");
  assert.deepEqual(h.registros[0]!.origen, { comprobado: true, nombre: "ana", proyecto: "atlas" });
});

test("leerHistorialSudo: de un archivo enorme se lee sólo el final, sin la línea cortada", () => {
  const ruta = path.join(tmp, "grande.jsonl");
  const larga = linea({ comandoFinal: "x".repeat(3000) });
  writeFileSync(ruta, larga.repeat(400) + linea({ id: "ultima" }));
  const h = leerHistorialSudo(true, { ruta, ahora: AHORA });
  assert.equal(h.registros[0]!.id, "ultima");
  assert.equal(h.registros.length, MAX_HISTORIAL);
});

test("sudo:historial: lo que corrió, lo rechazado y la contraseña mala quedan a la vista de la ventana y del celular, y de nadie más", async (t) => {
  const s = crearSudoPedidos({
    ahora: () => Date.now(),
    guardia: () => null,
    archivos: async () => ({ archivos: [] }),
    trabar: async () => {}, comprobar: async (_m, clave) => (clave === "buena-XYZ" ? { ok: true } : { ok: false, motivo: "mal", quedan: 1, minutos: 15 }),
    correr: async () => ({ codigo: 0, salida: "ok", stderr: "" }),
    auditar: auditorEnDisco(),
    maquinas: { local: {} },
  });
  nucleo.ponerSudoPedidos(s, { plataforma: () => "linux" });
  t.after(() => nucleo.ponerSudoPedidos(null));
  const pedir = async (comando: string) => {
    const fin = nucleo.llamarLocal("sudo:pedir", [{ lider: "sid-1", comando, motivo: "m", maquina: "local" }], "mcp", "pa");
    await esperarHasta(() => s.pendientes().length === 1);
    return { id: s.pendientes()[0]!.id, fin };
  };
  const a = await pedir("systemctl restart caddy");
  await nucleo.llamarLocal("sudo:aprobar", [a.id, "systemctl restart caddy", "mala-XYZ"], "v", "ventana");
  await nucleo.llamarLocal("sudo:aprobar", [a.id, "systemctl reload caddy", "buena-XYZ"], "v", "ventana");
  await a.fin;
  const b = await pedir("cat /etc/shadow");
  await nucleo.llamarLocal("sudo:rechazar", [b.id], "v", "ventana");
  await b.fin;

  type H = ReturnType<typeof leerHistorialSudo>;
  const h = (await nucleo.llamarLocal("sudo:historial", [], "v", "ventana")) as H;
  assert.deepEqual(h.registros.map((r) => [r.estado, r.comando, r.editado]), [
    ["rechazado", "cat /etc/shadow", false],
    ["ejecutado", "systemctl reload caddy", true],
    ["clave_incorrecta", "systemctl restart caddy", false],
  ]);
  assert.equal(h.fallidas, 1);
  assert.equal(h.encendido, false, "leerlo no prende el panel");
  assert.doesNotMatch(JSON.stringify(h), /XYZ/);
  if (POSIX) assert.equal(statSync(rutaAuditoria()).mode & 0o777, 0o600, "lleva los comandos enteros: sólo para su dueño");

  assert.deepEqual(await nucleo.llamarRemoto("sudo:historial", [], "cel", "100.64.0.9", { tailnet: true }), h);
  await assert.rejects(nucleo.llamarLocal("sudo:historial", [], "mcp", "pa"), /sólo de la ventana/);
  await assert.rejects(nucleo.llamarRemoto("sudo:historial", [], "web", "127.0.0.1", { local: true }), /origen no autorizado/);
});

test("una auditoría que ya estaba, abierta a otros, queda 0600 al arrancar el núcleo y al anotar", { skip: !POSIX }, () => {
  const modo = () => statSync(rutaAuditoria()).mode & 0o777;
  writeFileSync(rutaAuditoria(), "", { flag: "a" });
  chmodSync(rutaAuditoria(), 0o644);
  nucleo.armarNucleo();
  assert.equal(modo(), 0o600);
  chmodSync(rutaAuditoria(), 0o644);
  auditorEnDisco()({ id: "x", lider: "", maquina: "local", comandoPedido: "id", comandoFinal: "id", editado: false, estado: "rechazado", codigo: null, ts: 1 });
  assert.equal(modo(), 0o600);
});

test("una contraseña mala al actualizar desde el celular también queda en el historial, sin la contraseña", async (t) => {
  nucleo.ponerClavePc({ impedimento: async () => null, comprobar: async () => ({ ok: false, motivo: "mal", quedan: 1, minutos: 15 }) });
  t.after(() => nucleo.ponerClavePc(null));
  const antes = leerHistorialSudo(false).fallidas;
  await nucleo.llamarRemoto("trama:actualizar", ["ahora", "mala-XYZ"], "cel", "100.64.0.9", { tailnet: true });
  const h = leerHistorialSudo(false);
  assert.equal(h.fallidas, antes + 1);
  assert.equal(h.registros[0]!.comando, "trama:actualizar");
  assert.doesNotMatch(JSON.stringify(h), /XYZ/);
});
