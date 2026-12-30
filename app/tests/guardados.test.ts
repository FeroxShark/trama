// Lo que la persona escribió o eligió no se pierde porque el disco falle una vez: cada guardado se reintenta solo (reintento.ts).
// Los que arma nucleo.ts y lider.ts se prueban por el camino real en guardados-nucleo.test.ts.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { esperarHasta } from "./esperar.ts";
import { fallaUnaVez, queda } from "./disco-falla.ts";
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

const tmp = carpetaTemporal("trama-guardados-");
const estado = path.join(tmp, "estado");
process.env.HILOS_STATE = estado;
process.env.PA_STATE = path.join(tmp, "pa");
after(() => rmSync(tmp, { recursive: true, force: true }));
const en = (f: string) => path.join(estado, f);

test("preferencias: lo elegido en Ajustes queda", async () => {
  const p = await import("../electron/preferencias.ts");
  await p.leerPreferencias();
  await fallaUnaVez(en("preferencias.json"), () => p.guardarIdioma("en"));
  await queda(en("preferencias.json"), (j) => j.idioma === "en");
});

test("leídos: lo que la persona leyó no vuelve a aparecer sin leer", async () => {
  const l = await import("../electron/leidos.ts");
  const ts = Math.floor(Date.now() / 1000);
  await fallaUnaVez(en("leidos.json"), () => l.marcarLeido("chat-1", ts));
  await queda(en("leidos.json"), (j) => j.leidos["chat-1"] === ts);
});

test("setup: lo descartado no vuelve, ni antes ni después de poder escribirlo", async () => {
  const s = await import("../electron/setup.ts");
  const f = en("setup.json");
  await fallaUnaVez(f, async () => {
    await s.descartarSetup("handy", f);
    assert.deepEqual(await s.leerDescartados(f), ["handy"]);
  });
  await queda(f, (j) => j.descartados.includes("handy"));
});

test("nombres: un chat renombrado a mano queda", async () => {
  const { almacenNombres } = await import("../electron/nombres.ts");
  const { escribirAtomico } = await import("../electron/pa.ts");
  const f = en("nombres.json");
  const n = almacenNombres(f, escribirAtomico, 5);
  await n.leer();
  await fallaUnaVez(f, () => n.titulo("chat-1", "Mi nombre"));
  await queda(f, (j) => j.titulos["chat-1"] === "Mi nombre");
});

test("actualizador: el «Dismiss» de una versión queda", async () => {
  const { crearActualizador } = await import("../electron/actualizador.ts");
  const f = en("actualizador.json");
  const a = crearActualizador({ archivo: f, bin: process.execPath, nombre: "prueba", ultima: async () => "999.0.0", actualizar: { args: [] }, entornoActualizar: () => process.env });
  assert.ok(await a.leerAviso());
  await fallaUnaVez(f, () => a.descartar());
  await queda(f, (j) => j.descartada === "999.0.0");
});

test("actualizar Trama: el «Dismiss» y el estado de la instalación quedan", async () => {
  const m = await import("../electron/actualizacion-trama.ts");
  const archivo = en("trama-version.json");
  const act = m.crearActualizacionTrama({
    archivo,
    checkout: () => tmp,
    instalada: () => "0.2.0",
    repo: () => "dueno/proyecto",
    cada: () => {},
    despues: () => {},
    traer: async () => ({ ok: true, json: async () => ({ tag_name: "v0.3.0" }) }),
    correr: async () => ({ code: 0, salida: "" }),
  });
  assert.ok(await act.leerAviso());
  await fallaUnaVez(archivo, () => act.descartar());
  await queda(archivo, (j) => j.descartada === "0.3.0");
});

test("actualizar Trama: cerrar el aviso de «instalada» queda", async () => {
  const m = await import("../electron/actualizacion-trama.ts");
  const archivo = path.join(estado, "otra", "trama-version.json");
  const f = path.join(estado, "otra", "trama-actualizacion.json");
  mkdirSync(path.dirname(f), { recursive: true });
  writeFileSync(f, JSON.stringify({ version: "0.1.0", fase: "hecho" }));
  const act = m.crearActualizacionTrama({ archivo, checkout: () => tmp, instalada: () => "0.1.0", cada: () => {}, despues: () => {} });
  assert.equal((await act.estadoActual()).fase, "hecho");
  await fallaUnaVez(f, () => act.limpiar());
  await queda(f, (j) => j.fase === "nada");
});

test("workers frenados: lo que se paró sigue como frenado y no como muerto", async () => {
  const { anotarFrenados } = await import("../electron/pa.ts");
  const f = en("frenados.json");
  await fallaUnaVez(f, () => anotarFrenados([{ tipo: "parar", id: "w-1", proyecto: "p", ts: 7 }]));
  await queda(f, (j) => j.frenados["w-1"] === 7);
});

test("accesos del celular: un dispositivo quitado no vuelve", async () => {
  const { crearAccesos } = await import("../electron/celular-accesos.ts");
  const f = en("accesos.json");
  const a = crearAccesos(f);
  await a.anotar("viejo", null, null);
  await a.anotar("mio", null, null);
  const antes = readFileSync(f, "utf8");
  await fallaUnaVez(f, () => a.olvidar(["mio"]));
  if (!existsSync(f)) writeFileSync(f, antes);
  await queda(f, (j) => j.dispositivos.length === 1 && j.dispositivos[0].nombre === "mio");
});

test("acceso remoto: la ruta HTTPS que creó Trama queda anotada, para poder retirarla", async () => {
  const { remotoHttps } = await import("../electron/remoto-https.ts");
  const nombre = "pc.ejemplo.ts.net";
  let config: object | null = null;
  const pedidos: string[][] = [];
  const correr = async (args: string[]) => {
    pedidos.push(args);
    if (args[0] === "--bg") config = { TCP: { 8443: { HTTPS: true } }, Web: { [`${nombre}:8443`]: { Handlers: { "/": { Proxy: args[2] } } } } };
    return { ok: true, salida: args[0] === "status" ? JSON.stringify(config) : "", error: "" };
  };
  const f = en("remoto-https.json");
  const r = remotoHttps(f, "linux", correr);
  await fallaUnaVez(f, () => r.preparar(nombre, ["100.64.1.8"], 8791));
  await queda(f, (j) => j.puerto === 8443);
});

test("mensajes programados: el que no se pudo guardar al vencer no queda trabado: se guarda y sale", async () => {
  const { crearProgramados } = await import("../electron/programados.ts");
  let t = Date.now();
  let fallas = 0;
  let json: string | null = null;
  let timer: (() => void) | null = null;
  const enviados: string[] = [];
  const p = crearProgramados({
    leer: async () => json,
    escribir: async (j) => {
      if (fallas > 0) {
        fallas--;
        throw new Error("ENOSPC");
      }
      json = j;
    },
    reintento: 5,
    ahora: () => t,
    poner: (_ms, fn) => (timer = fn),
    cancelar: () => (timer = null),
    encolar: async (m) => void enviados.push(m.texto),
    avisar: () => {},
  });
  await p.programar({ sid: "s1", texto: "acordate", cuando: t + 60_000, modelo: "claude-opus-5-5", effort: "high" });
  t += 61_000;
  fallas = 1;
  const vencer = timer as unknown as () => void;
  timer = null;
  vencer();
  // El timer lo vuelve a armar el reintento, recién con el disco andando.
  await esperarHasta(() => timer !== null, { tope: 15_000 });
  assert.ok(json!.includes("acordate"));
  (timer as unknown as () => void)();
  await esperarHasta(() => enviados.includes("acordate") && !json!.includes("acordate"), { tope: 15_000 });
});

test("mensajes programados: el que no se pudo programar por el disco queda guardado", async () => {
  const { crearProgramados } = await import("../electron/programados.ts");
  let fallas = 1;
  let json: string | null = null;
  const p = crearProgramados({
    leer: async () => json,
    escribir: async (j) => {
      if (fallas > 0) {
        fallas--;
        throw new Error("ENOSPC");
      }
      json = j;
    },
    reintento: 5,
    ahora: Date.now,
    poner: () => 0,
    cancelar: () => {},
    encolar: async () => {},
    avisar: () => {},
  });
  await assert.rejects(p.programar({ sid: "s1", texto: "mañana", cuando: Date.now() + 3_600_000, modelo: "claude-opus-5-5", effort: "high" }), /ENOSPC/);
  await esperarHasta(() => !!json?.includes("mañana"), { tope: 15_000 });
});

// La prueba de la prueba: así falló una vez en el CI, 15 s esperando un temporal que no iba a llegar.
test("la falla inventada no cuenta los temporales de antes", { timeout: 10_000 }, async () => {
  const { escribirAtomico } = await import("../electron/pa.ts");
  const f = path.join(tmp, "otra", "lideres.json"); // de los que miran antes: con el archivo ilegible no intentan escribir
  mkdirSync(path.dirname(f), { recursive: true });
  // Uno que ya estaba y se va mientras se pide guardar.
  const viejo = `${f}.1.1.tmp`;
  writeFileSync(viejo, "{}");
  await fallaUnaVez(f, () => rmSync(viejo));
  assert.equal(existsSync(f), false, "deja el lugar libre");
  // Una escritura de antes, en vuelo: termina bien y no se toma por la que falla.
  let anterior = "en vuelo";
  void escribirAtomico(f, "{}").then(() => (anterior = "bien"), () => (anterior = "falló"));
  await fallaUnaVez(f, () => assert.equal(anterior, "bien"));
});
