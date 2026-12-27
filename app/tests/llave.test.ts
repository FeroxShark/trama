// La llave del socket local (electron/llave.ts): sin una buena, ningún canal contesta (ni los eventos); la de `pa` llega sólo a lo que
// usan sus herramientas y nunca pasa por ventana; un motor nuevo trae otras, y un cliente de antes recibe un motivo que se entiende.
import { after, test } from "node:test";
import { esperarHasta } from "./esperar.ts";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import http from "node:http";
import { registerHooks } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { CABECERA_LLAVE, CANALES_PA, crearLlaves, leerLlave, rutaLlave, SIN_LLAVE, VENTANA_VIEJA } from "../electron/llave.ts";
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

const tmp = carpetaTemporal("trama-llave-");
after(() => rmSync(tmp, { recursive: true, force: true }));
const casa = path.join(tmp, "casa");
mkdirSync(casa, { recursive: true });
Object.assign(process.env, {
  HOME: casa, USERPROFILE: casa, LOCALAPPDATA: path.join(casa, "AppData", "Local"), HILOS_STATE: path.join(tmp, "estado"), HILOS_SESIONES: path.join(tmp, "sesiones"),
  CLAUDE_CONFIG_DIR: path.join(tmp, "claude"), PA_STATE: path.join(tmp, "pa"), HILOS_HISTORIAL: "0", HILOS_PRUEBA: "1",
});
for (const k of ["XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_CACHE_HOME", "XDG_STATE_HOME"]) delete process.env[k];

const nucleo = await import("../electron/nucleo.ts");
const { abrirLocal } = await import("../electron/local.ts");
const { motorReal } = await import("../electron/cli/mcp-trama.ts");
nucleo.armarNucleo();

type R = { codigo: number; cuerpo: string };
function pedir(sock: string, ruta: string, llave: string | undefined, cuerpo?: unknown): Promise<R> {
  return new Promise((ok, mal) => {
    const headers: Record<string, string> = { "content-type": "application/json", "x-trama-cliente": "abcdef0123456789", ...(llave === undefined ? {} : { [CABECERA_LLAVE]: llave }) };
    const r = http.request({ socketPath: sock, path: ruta, method: cuerpo === undefined ? "GET" : "POST", headers }, (res) => {
      let t = "";
      res.setEncoding("utf8");
      res.on("data", (d) => (t += d));
      res.on("end", () => ok({ codigo: res.statusCode ?? 0, cuerpo: t }));
    });
    r.on("error", mal);
    r.end(cuerpo === undefined ? undefined : JSON.stringify(cuerpo));
  });
}
const rpc = async (sock: string, llave: string | undefined, canal: string, args: unknown[] = []) => {
  const r = await pedir(sock, "/rpc", llave, { canal, args });
  return { codigo: r.codigo, ...(JSON.parse(r.cuerpo) as { ok: boolean; valor?: unknown; error?: string }) };
};

test("sin llave, o con una mala, ningún canal del núcleo contesta ni llega al manejador", async () => {
  const carpeta = path.join(tmp, "todos", "trama");
  const llegaron: string[] = [];
  const l = await abrirLocal({ carpeta, llamar: async (c) => void llegaron.push(c), seFue() {} });
  assert.ok(l);
  try {
    const canales = [nucleo.CANALES, nucleo.CANAL_WORKERS, ...nucleo.manejadoresAnotados().map(([c]) => c)];
    assert.ok(canales.length > 200, `son todos los del núcleo (${canales.length})`);
    for (const canal of canales) {
      const sin = await rpc(l.ruta, undefined, canal);
      assert.deepEqual([sin.codigo, sin.ok, sin.error], [401, false, SIN_LLAVE.falta], canal);
      const mala = await rpc(l.ruta, "0".repeat(64), canal);
      assert.deepEqual([mala.codigo, mala.ok, mala.error], [401, false, SIN_LLAVE.otra], canal);
    }
    assert.deepEqual(llegaron, [], "el núcleo no se enteró de ninguno");
    for (const ruta of ["/eventos", "/", "/otra"]) assert.equal((await pedir(l.ruta, ruta, undefined)).codigo, 401, ruta);
    assert.equal(l.conectados(), 0);
  } finally {
    await l.cerrar();
  }
});

test("la llave de pa: sólo CANALES_PA; no lista canales, no es ventana y no oye eventos", async () => {
  const carpeta = path.join(tmp, "pa-rol", "trama");
  const l = await abrirLocal({ carpeta, llamar: nucleo.llamarLocal, seFue: nucleo.soltarLocal });
  assert.ok(l);
  try {
    const pa = leerLlave("pa", carpeta);
    const ventana = leerLlave("ventana", carpeta);
    assert.notEqual(pa, ventana);
    // Pedir `local:canales` (así se pasaba por ventana) no sirve, y después de pedirlo tampoco se ven ni se rechazan pedidos de sudo.
    for (const [canal, args] of [[nucleo.CANALES, []], ["sudo:pendientes", []], ["sudo:rechazar", ["x"]], ["sudo:aprobar", ["x", "id", "c"]], ["ajustes:guardar", [{}]], ["cuentas:quitar", ["x"]], ["plugins:instalar", ["x"]], ["trama:actualizar", ["ya"]]] as [string, unknown[]][]) {
      const r = await rpc(l.ruta, pa, canal, args);
      assert.equal(r.ok, false, canal);
      assert.match(String(r.error), /sólo de la ventana de Trama/, canal);
    }
    assert.equal((await pedir(l.ruta, "/eventos?c=abcdef0123456789", pa)).codigo, 403);
    assert.ok(((await rpc(l.ruta, ventana, nucleo.CANALES)).valor as string[]).includes("hilos:leer"));
    assert.deepEqual((await rpc(l.ruta, ventana, "sudo:pendientes")).valor, []);
    // Y lo suyo anda: llega al manejador (que lo rechaza por el pedido, no por la llave).
    assert.match(String((await rpc(l.ruta, pa, "orquestador:encargar", [null])).error), /inválido/i);
  } finally {
    await l.cerrar();
  }
});

test("CANALES_PA cubre todo lo que cli/ le pide al motor, y nada más", () => {
  const raiz = path.join(import.meta.dirname, "..", "electron", "cli");
  const usados = new Set<string>();
  for (const f of readdirSync(raiz, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".ts")))
    for (const m of readFileSync(path.join(raiz, f), "utf8").matchAll(/(?:\bmotor|\bcrearEnMotor)\([^"\n]*"([a-z]+:[a-zA-Z]+)"/g)) usados.add(m[1]);
  assert.ok(usados.has("sudo:pedir") && usados.has("lider:encolarAgente"));
  // `workers:entreMaquinas` viaja con otra forma en algunos lugares: alcanza con que esté.
  assert.deepEqual([...usados].filter((c) => !CANALES_PA.has(c)), [], "falta en CANALES_PA (electron/llave.ts)");
  assert.deepEqual([...CANALES_PA].filter((c) => !usados.has(c)), [], "sobra en CANALES_PA");
});

test("cada motor escribe otras llaves (0600), un segundo motor no pisa las del que anda, y al salir se van", async () => {
  const carpeta = path.join(tmp, "nueva", "trama");
  const abrir = () => abrirLocal({ carpeta, llamar: async () => "hola", seFue() {} });
  const a = await abrir();
  assert.ok(a);
  const primera = leerLlave("ventana", carpeta);
  assert.match(primera, /^[0-9a-f]{64}$/);
  if (process.platform !== "win32") for (const rol of ["ventana", "pa"] as const) assert.equal(statSync(rutaLlave(rol, carpeta)).mode & 0o777, 0o600);
  assert.equal(await abrir(), null, "ya hay uno");
  assert.equal(leerLlave("ventana", carpeta), primera);
  assert.equal((await rpc(a.ruta, primera, "x:y")).valor, "hola");
  await a.cerrar();
  assert.equal(leerLlave("ventana", carpeta), "");
  assert.equal(leerLlave("pa", carpeta), "");
  const b = await abrir();
  assert.ok(b);
  try {
    assert.notEqual(leerLlave("ventana", carpeta), primera);
    assert.equal((await rpc(b.ruta, primera, "x:y")).codigo, 401, "la del motor anterior no sirve");
  } finally {
    await b.cerrar();
  }
  // Al cerrar sólo se borran las propias.
  const mias = crearLlaves(carpeta);
  const otras = crearLlaves(carpeta);
  otras.guardar();
  mias.borrar();
  assert.equal(otras.rolDe(leerLlave("pa", carpeta)), "pa");
});

test("el cliente de pa (motorReal) manda su llave, relee la de un motor nuevo y, si no la aceptan, dice por qué", async () => {
  const carpeta = path.join(tmp, "cliente", "trama");
  const vistos: unknown[] = [];
  const abrir = () => abrirLocal({ carpeta, llamar: async (c, args, _cl, rol) => (vistos.push([c, args, rol]), "bien"), seFue() {} });
  const motor = motorReal({ ...process.env, HILOS_LOCAL: carpeta });
  const a = await abrir();
  assert.ok(a);
  assert.equal(await motor("memoria:buscar", [{ q: 1 }]), "bien");
  await a.cerrar();
  const b = await abrir();
  assert.ok(b);
  try {
    assert.equal(await motor("memoria:buscar", [{ q: 2 }]), "bien", "el proceso sigue y el motor es otro");
    assert.deepEqual(vistos, [["memoria:buscar", [{ q: 1 }], "pa"], ["memoria:buscar", [{ q: 2 }], "pa"]]);
    rmSync(rutaLlave("pa", carpeta));
    await assert.rejects(motor("memoria:buscar", [{}]), new RegExp(SIN_LLAVE.falta.slice(0, 40)));
  } finally {
    await b.cerrar();
  }
});

test("una ventana de antes de las llaves: con `desde` recibe `resinc` (se relanza sola); si vuelve sin él, el aviso de cerrar y abrir, y nada del núcleo", async () => {
  const carpeta = path.join(tmp, "vieja", "trama");
  const l = await abrirLocal({ carpeta, llamar: async () => null, seFue() {}, version: "9.9.9" });
  assert.ok(l);
  try {
    const vieja = await pedir(l.ruta, "/eventos?c=abcdef0123456789&desde=otra-7", undefined);
    assert.deepEqual([vieja.codigo, vieja.cuerpo], [200, "event: resinc\ndata: 1\n\n"]);
    assert.equal((await pedir(l.ruta, "/eventos?c=abcdef0123456789&desde=otra-7", "mala")).codigo, 401, "la ventana nueva siempre manda la cabecera");
    assert.equal((await pedir(l.ruta, "/eventos?c=abcdef0123456789", "mala")).codigo, 401);

    // Recargó y vuelve sin `desde`: con el 401 decía «Reconectando» para siempre.
    const res = await new Promise<http.IncomingMessage>((ok, mal) => http.get({ socketPath: l.ruta, path: "/eventos?c=abcdef0123456789" }, ok).on("error", mal));
    assert.equal(res.statusCode, 200);
    let texto = "";
    res.setEncoding("utf8").on("data", (d) => (texto += d));
    const avisos = () => [...texto.matchAll(/^data: (\{.*\})$/gm)].map((m) => JSON.parse(m[1]) as { c: string; d: unknown });
    await esperarHasta(() => avisos().length >= 4); // se repite: recién recargada, la página todavía no escuchaba
    l.difundir("hilos:cambio", { secreto: 1 });
    assert.match(texto, /^event: hola\ndata: 1\n\n/, "sin `id`: si se corta, vuelve a caer acá");
    assert.deepEqual(avisos().slice(0, 2), [{ c: "remoto:conexion", d: VENTANA_VIEJA }, { c: "trama:actualizacion", d: { fase: "hecho", version: "9.9.9" } }]);
    assert.deepEqual([...new Set(avisos().map((a) => a.c))], ["remoto:conexion", "trama:actualizacion"]);
    assert.equal(l.conectados(), 0, "no cuenta como una ventana");
    res.destroy();
  } finally {
    await l.cerrar();
  }
});
