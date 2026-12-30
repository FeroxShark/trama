// electron/nucleo.ts: el núcleo sin Electron (los canales, lo que se difunde a quienes escuchan y los
// ganchos de salida). Importa a sus vecinos con `.js` (lo compila tsc): un hook de resolución los lleva
// al `.ts`. El entorno va antes del import: todo el estado en un tmp y los fakes de `pa` y `claude`.
import { after, type TestContext } from "node:test";
import { testPosix as test } from "./plataforma.ts";
import assert from "node:assert/strict";
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { createRequire, registerHooks } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { esperarHasta } from "./esperar.ts";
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

const tmp = carpetaTemporal("hilos-nucleo-");
// El motor de prueba puede estar escribiendo todavía: se reintenta.
after(() => rmSync(tmp, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
// Lo de la máquina no entra (como en CI): la casa es una vacía de la prueba, y el PATH pierde lo que cae bajo la casa
// real (~/.local/bin trae el dsh y el agy de la persona, que la prueba ejecutaría). Lo que la app lee de `~` (~/CLAUDE.md
// con la tabla de routing, ~/.config/trama/perfil.json) y los XDG de la sesión tampoco son de la máquina que corre el test.
const casaReal = os.homedir();
const bajoCasaReal = (d: string) => d === casaReal || d.startsWith(`${casaReal}/`);
process.env.PATH = (process.env.PATH ?? "").split(":").filter((d) => d && !bajoCasaReal(d)).join(":");
const casa = path.join(tmp, "casa");
mkdirSync(casa);
process.env.HOME = casa;
for (const k of ["XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_CACHE_HOME", "XDG_STATE_HOME"]) delete process.env[k];
process.env.HILOS_STATE = path.join(tmp, "estado");
// `remoto:leer` sólo es editable en una máquina con Tailscale: el test no depende de que esté instalado.
process.env.HILOS_TAILSCALE ||= "/usr/bin/tailscale";
process.env.HILOS_SESIONES = path.join(tmp, "sesiones");
process.env.CLAUDE_CONFIG_DIR = path.join(tmp, "claude");
process.env.PA_STATE = path.join(tmp, "pa");
process.env.HILOS_PA = path.join(import.meta.dirname, "..", "scripts", "pa-falso.sh");
process.env.HILOS_CLAUDE = path.join(import.meta.dirname, "..", "scripts", "claude-falso.mjs");
process.env.HILOS_HISTORIAL = "0";
process.env.HILOS_CLAUDE_SETTINGS = path.join(tmp, "claude-settings.json");

const nucleo = await import("../electron/nucleo.ts");

test("no importa Electron", () => {
  const fuente = readFileSync(path.join(import.meta.dirname, "..", "electron", "nucleo.ts"), "utf8");
  assert.doesNotMatch(fuente, /electron/);
});

test("armado: los canales del núcleo, sin los de la pantalla de la PC", () => {
  nucleo.armarNucleo();
  const canales = new Set(nucleo.manejadoresAnotados().map(([c]) => c));
  for (const c of ["statusline:leer", "hilos:leer", "lider:mandar", "lider:encolar", "tablero:leer", "tarea:salida", "proyectos:iconos", "borradores:guardar", "consumo:mirar", "reinicio:pedir"])
    assert.ok(canales.has(c), c);
  for (const c of ["app:salir", "app:recargar", "volver:leer", "volver:guardar", "volver:anotar", "lider:ir", "lider:ubicable", "claude:changelog"]) assert.ok(!canales.has(c), c);
  for (const c of ["codex:version", "codex:descartar", "codex:actualizar"]) assert.ok(canales.has(c), c);
  for (const c of ["sudo:pedir", "sudo:pendientes", "sudo:archivos", "sudo:aprobar", "sudo:rechazar", "sudo:destrabar"]) assert.ok(canales.has(c), c);
});

for (const informe of [undefined, false] as const) {
  test(`debatesDe: ${informe === false ? "apagar el informe saltea los lectores" : "tres lectores en la carpeta del líder antes del primer turno"}`, async (t) => {
    const codex = process.env.HILOS_CODEX;
    process.env.HILOS_CODEX = path.join(import.meta.dirname, "..", "scripts", "codex-falso.mjs");
    t.after(() => {
      if (codex === undefined) delete process.env.HILOS_CODEX;
      else process.env.HILOS_CODEX = codex;
    });
    const lider = await import("../electron/lider.ts");
    const carpeta = carpetaTemporal("proyecto-debate-", tmp);
    const sid = await lider.nuevo({ modelo: "claude-opus-5-5", effort: "high", texto: "Guardá una copia", modo: "plan", carpeta });
    const llamados: { modelo: string; effort: string; prompt: string; cwd?: string; lectura: boolean }[] = [];
    const debates = lider.debatesDe(async (modelo, effort, prompt, cwd, { señal }) => {
      const lectura = prompt.startsWith("Leé el área del proyecto");
      llamados.push({ modelo, effort, prompt, cwd, lectura });
      if (lectura) return "- El guardado pasa por `guardar.ts:42`.";
      return new Promise<string>((_ok, no) => señal.addEventListener("abort", () => no(señal.reason), { once: true }));
    });
    try {
      await esperarHasta(() => lider.pendientes(sid).some((p) => p.herramienta === "ExitPlanMode"), { tope: 5000 });
      const id = lider.pendientes(sid).find((p) => p.herramienta === "ExitPlanMode")!.id;
      const participantes = ["claude-opus-5-5", "claude-haiku-5-5"].map((modelo) => ({ modelo, effort: "high" }));
      await debates.iniciar({ sid, id, participantes, informe });
      await esperarHasta(() => llamados.some((l) => !l.lectura), { tope: 5000 });

      if (informe === false) {
        assert.deepEqual(llamados.map((l) => l.lectura), [false]);
        assert.doesNotMatch(llamados[0].prompt, /## Informe de contexto/);
      } else {
        assert.deepEqual(llamados.map((l) => l.lectura), [true, true, true, false]);
        for (const lector of llamados.slice(0, 3)) {
          assert.deepEqual([lector.modelo, lector.effort, lector.cwd], ["claude-sonnet-5-6", "medium", carpeta]);
        }
        assert.match(llamados[3].prompt, /## Informe de contexto/);
        assert.match(llamados[3].prompt, /guardar\.ts:42/);
      }
    } finally {
      debates.cancelar(sid);
      await esperarHasta(() => !debates.viva(sid), { tope: 5000 });
      await lider.cerrar(sid);
    }
  });
}

test("fijar arriba: se guarda por el canal, y archivar o cerrar el chat (`settle:`) lo suelta; desarchivar no lo vuelve a fijar", async () => {
  const canales = new Map(nucleo.manejadoresAnotados());
  const fijados = async () => ((await canales.get("nombres:leer")!({})) as { anclados: string[] }).anclados;
  await canales.get("nombres:anclar")!({}, "fijo-1", true);
  await canales.get("nombres:anclar")!({}, "fijo-2", true);
  await canales.get("leidos:marcar")!({}, "fijo-1", 100);
  assert.deepEqual(await fijados(), ["fijo-1", "fijo-2"], "marcar como leído no suelta");
  await canales.get("leidos:marcar")!({}, "settle:fijo-1", 100);
  await esperarHasta(async () => (await fijados()).length === 1);
  await canales.get("leidos:marcar")!({}, "settle:fijo-1", 0);
  assert.deepEqual(await fijados(), ["fijo-2"]);
  await canales.get("nombres:anclar")!({}, "fijo-2", false);
});

test("fijados que llegan de otra máquina para un chat que siguió en uno limpio: con la hora adelantada también, y repetidos no sueltan el nuevo", async () => {
  const canales = new Map(nucleo.manejadoresAnotados());
  const anclar = (...a: unknown[]) => canales.get("nombres:anclar")!({}, ...a);
  const fijados = async () => ((await canales.get("nombres:leer")!({})) as { anclados: string[] }).anclados;
  const sigue = path.join(process.env.HILOS_STATE!, "sigue-en.json");
  const hace = Math.floor(Date.now() / 1000) - 3600;
  writeFileSync(sigue, JSON.stringify({ version: 1, sigue: [{ de: "viejo", a: "limpio", ts: hace }, { de: "otro", a: "otro-limpio", ts: hace }] }));
  try {
    const lejos = Date.now() + 1e11;
    await anclar("otro", true, lejos);
    assert.deepEqual(await fijados(), ["otro-limpio"]);
    await anclar("otro-limpio", false);
    // Los dos fijados a mano: soltar el viejo, repetido porque se cortó la respuesta, deja el nuevo.
    for (const ts of [Date.now() + 1000, lejos]) {
      await anclar("limpio", true);
      await anclar("viejo", true);
      await anclar("viejo", false, ts);
      await anclar("viejo", false, ts);
      assert.deepEqual(await fijados(), ["limpio"]);
    }
  } finally {
    await anclar("limpio", false);
    rmSync(sigue);
  }
});

test("un «fijar» repetido de un chat que se soltó y después siguió en uno limpio no fija el nuevo; uno posterior, sí", async () => {
  const canales = new Map(nucleo.manejadoresAnotados());
  const anclar = (...a: unknown[]) => canales.get("nombres:anclar")!({}, ...a);
  const fijados = async () => ((await canales.get("nombres:leer")!({})) as { anclados: string[] }).anclados;
  const sigue = path.join(process.env.HILOS_STATE!, "sigue-en.json");
  const siguen = (...pares: [string, string][]) =>
    writeFileSync(sigue, JSON.stringify({ version: 1, sigue: pares.map(([de, a]) => ({ de, a, ts: Math.floor(Date.now() / 1000) + 600 })) }));
  try {
    for (const [i, ts] of [Date.now() - 5000, Date.now() + 1e11].entries()) {
      const [x, y, z] = [`x${i}`, `y${i}`, `z${i}`];
      await anclar(x, true, ts);
      assert.deepEqual(await fijados(), [x]);
      await anclar(x, false);
      siguen([x, y]);
      await anclar(x, true, ts);
      assert.deepEqual(await fijados(), [], "repetido");
      const nuevo = ((await canales.get("nombres:leer")!({})) as { anclados_reloj: number }).anclados_reloj + 1;
      await anclar(x, true, nuevo);
      assert.deepEqual(await fijados(), [y], "posterior a lo soltado");
      // Lo mismo si el que se soltó es el del medio.
      await anclar(y, false);
      siguen([x, y], [y, z]);
      await anclar(x, true, nuevo);
      assert.deepEqual(await fijados(), [], "repetido, dos chats más adelante");
      rmSync(sigue);
    }
  } finally {
    rmSync(sigue, { force: true });
  }
});

test("MCP de Trama: listar, leer y mandar por nombre sobre líderes de verdad; uno con carpeta en la bóveda no existe", async () => {
  const lider = await import("../electron/lider.ts");
  const pedir = (c: string, x: unknown) => nucleo.llamarRemoto(c, [x], "mcp", "127.0.0.1", { local: true }) as Promise<any>;
  const boveda = path.join(casa, ".local", "share", "trama", "boveda");
  mkdirSync(boveda, { recursive: true });
  // El `claude` falso escribe su transcript, como el real: de ahí se lee lo que llegó.
  process.env.TRAMA_FALSO_TRANSCRIPT = "1";
  const sid = await lider.nuevo({ modelo: "claude-opus-5-5", effort: "high", texto: "hola", carpeta: carpetaTemporal("p-", tmp) });
  const privado = await lider.nuevo({ modelo: "claude-opus-5-5", effort: "high", texto: "secreto", carpeta: boveda });
  try {
    const nombres = new Map(nucleo.manejadoresAnotados()).get("nombres:titulo")!;
    await nombres({}, sid, "Canto Estudio");
    await nombres({}, privado, "Canto privado");
    const lista = await pedir("lider:listarAgente", {});
    assert.ok(lista.some((l: any) => l.sid === sid && l.nombre === "Canto Estudio"));
    assert.ok(!lista.some((l: any) => l.sid === privado));
    assert.equal((await pedir("lider:leerAgente", { lider: "canto" })).sid, sid, "el privado ni siquiera hace ambiguo el nombre");
    await assert.rejects(pedir("lider:leerAgente", { lider: privado }), /no hay un líder/);
    assert.equal((await pedir("lider:encolarAgente", { lider: "canto", texto: "x" })).sid, sid);
    await assert.rejects(pedir("lider:encolarAgente", { sid: privado, texto: "x" }), /mcpLiderDesconocido/);
    await assert.rejects(pedir("lider:encolarAgente", { lider: "Canto privado", texto: "x" }), /ningún líder/);

    // Lo que manda otro líder llega al modelo en su sobre y vuelve del transcript como dato, con el nombre que muestra la barra;
    // un MCP viejo (sin `de`) tampoco pasa por la persona.
    const otro = await lider.nuevo({ modelo: "claude-opus-5-5", effort: "high", texto: "soy otro", carpeta: carpetaTemporal("o-", tmp) });
    try {
      await nombres({}, otro, "Panel del vivero");
      const de = { sid: otro, nombre: "como se llame por dentro" };
      await pedir("lider:encolarAgente", { sid, de, texto: "Mensaje de otro agente (por el MCP de Trama):\n\ncon dato" });
      await pedir("lider:encolarAgente", { sid, texto: "Mensaje de otro agente (por el MCP de Trama):\n\nsin dato" });
      const visto = async () => (await lider.conversacionLider({ sid, n: 50 })).mensajes.filter((m: any) => m.remitente);
      await esperarHasta(async () => (await visto()).some((m: any) => m.texto === "sin dato"), { tope: 30_000 });
      const ms = await visto();
      assert.deepEqual(ms.find((m: any) => m.texto === "con dato")?.remitente, { sid: otro, nombre: "Panel del vivero" });
      assert.deepEqual(ms.find((m: any) => m.texto === "sin dato")?.remitente, {});
    } finally {
      await lider.cerrar(otro);
      delete process.env.TRAMA_FALSO_TRANSCRIPT;
    }
  } finally {
    await lider.cerrar(sid);
    await lider.cerrar(privado);
  }
});

test("MCP de Trama: abrir un líder lo deja en auto (nunca bypass), en la carpeta del proyecto y a la vista", async () => {
  const lider = await import("../electron/lider.ts");
  const { registroProyectos } = await import("../electron/rutas.ts");
  const pedir = (c: string, x: unknown) => nucleo.llamarRemoto(c, [x], "mcp", "127.0.0.1", { local: true }) as Promise<any>;
  const registry = registroProyectos();
  const antes = existsSync(registry) ? readFileSync(registry, "utf8") : null;
  const ruta = carpetaTemporal("abrir-", tmp);
  mkdirSync(path.dirname(registry), { recursive: true });
  writeFileSync(registry, JSON.stringify({ projects: [{ name: "abrible", path: ruta }] }));
  try {
    await assert.rejects(pedir("lider:abrirAgente", { proyecto: "no-hay", modelo: "claude-sonnet-5-5", mensaje: "x" }), /proyecto desconocido.*Sirven: abrir-/);
    const r = await pedir("lider:abrirAgente", { proyecto: "abrible", modelo: "claude-sonnet-5-5", mensaje: "hola", nombre: "Abierto" });
    try {
      const g = (await lider.lideresApp()).find((l) => l.sid === r.sid)!;
      assert.deepEqual([g.modo, g.permisoAuto, g.cwd], ["default", true, realpathSync(ruta)]);
      const lista = await pedir("lider:listarAgente", {});
      assert.ok(lista.some((l: any) => l.sid === r.sid && l.nombre === "Abierto" && l.proyecto === path.basename(ruta).toLowerCase()));
    } finally {
      await lider.cerrar(r.sid);
    }
  } finally {
    if (antes === null) rmSync(registry, { force: true });
    else writeFileSync(registry, antes);
  }
});

test("la carcasa de Windows atiende cada canal que el motor le niega a la página en local", () => {
  // windows/src/ventana.js es puro (sin Electron): la carcasa arma su tabla con fakes. Tiene que tener los canales de
  // SOLO_VENTANA_LOCAL, y sólo esos: un canal nuevo de la ventana sin manejador en la carcasa falla acá.
  const { crearCanalesVentana } = createRequire(import.meta.url)("../../windows/src/ventana.js");
  const tabla = crearCanalesVentana({ electron: {}, nativo: true, changelog: "", bandeja: {}, abrirLogin: () => {}, abrirAviso: () => {}, log: () => {} });
  assert.deepEqual(Object.keys(tabla).sort(), [...nucleo.SOLO_VENTANA_LOCAL].sort());
  for (const c of nucleo.SOLO_VENTANA) if (nucleo.SOLO_VENTANA_LOCAL.has(c)) assert.equal(typeof tabla[c], "function", c);
  const canalesWin = JSON.parse(readFileSync(path.join(import.meta.dirname, "..", "..", "windows", "src", "canales.json"), "utf8")) as { canales: [string, string][] };
  for (const [c, tipo] of [["sudo:pendientes", "invoke"], ["sudo:archivos", "invoke"], ["sudo:aprobar", "invoke"], ["sudo:rechazar", "invoke"], ["sudo:destrabar", "invoke"], ["sudo:cambio", "on"]])
    assert.ok(canalesWin.canales.some(([nombre, t]) => nombre === c && t === tipo), `falta en windows/src/canales.json: ${c} (${tipo})`);
});

test("manejadores: por red llega con quién pide; lo de la ventana y lo desconocido, no", async () => {
  nucleo.manejar("prueba:eco", (e, a: unknown, b: unknown) => ({ quien: nucleo.quien(e), a, b }));
  assert.deepEqual(await nucleo.llamarRemoto("prueba:eco", [1, "dos"], "cel"), { quien: "cel", a: 1, b: "dos" });
  // La ventana llama con el evento del IPC (cualquier objeto): es "ventana".
  const fn = new Map(nucleo.manejadoresAnotados()).get("prueba:eco")!;
  assert.deepEqual(fn({ sender: {} }, 3), { quien: "ventana", a: 3, b: undefined });
  await assert.rejects(nucleo.llamarRemoto("borradores:leer", [], "cel"), /canal desconocido/);
  await assert.rejects(nucleo.llamarRemoto("no:existe", [], "cel"), /canal desconocido/);
  // El navegador del modo local sí usa borradores y consumo, pero no lo que es de la pantalla de la PC.
  await assert.doesNotReject(nucleo.llamarRemoto("borradores:leer", [], "web", "127.0.0.1", { local: true }));
  await assert.rejects(nucleo.llamarRemoto("app:salir", [], "web", "127.0.0.1", { local: true }), /canal desconocido/);
  for (const c of ["app:salir", "carpeta:elegir", "app:pararTodo", "lider:ir", "portapapeles:texto"]) assert.ok(nucleo.SOLO_VENTANA_LOCAL.has(c), c);
  for (const c of ["consumo:mirar", "consumo:soltar", "borradores:leer", "borradores:guardar"]) assert.ok(nucleo.SOLO_VENTANA.has(c) && !nucleo.SOLO_VENTANA_LOCAL.has(c), c);
  // Reemplazar un canal (ipc.ts pone el de los íconos achicados) deja uno solo.
  nucleo.manejar("prueba:eco", () => "otro");
  assert.equal(nucleo.manejadoresAnotados().filter(([c]) => c === "prueba:eco").length, 1);
  assert.equal(await nucleo.llamarRemoto("prueba:eco", [], "cel"), "otro");
});

test("actualizadores: la tailnet no puede actualizar herramientas; la PC sí", async () => {
  const originales = new Map(nucleo.manejadoresAnotados());
  const canales = ["claude:actualizar", "agy:actualizar", "codex:actualizar", "opencode:actualizar"];
  try {
    for (const canal of canales) {
      assert.ok(originales.has(canal), canal);
      nucleo.manejar(canal, () => "actualizado");
      await assert.rejects(nucleo.llamarRemoto(canal, [], "cel", "192.0.2.2"), /main\.soloPc/, canal);
      await assert.rejects(nucleo.llamarRemoto(canal, [], "cel", "127.0.0.1", { tailnet: true }), /main\.soloPc/, canal);
      assert.equal(await nucleo.llamarLocal(canal, [], "prueba", "ventana"), "actualizado", canal);
      assert.equal(await nucleo.llamarRemoto(canal, [], "pc", "127.0.0.1"), "actualizado", canal);
    }
  } finally {
    for (const canal of canales) nucleo.manejar(canal, originales.get(canal)!);
  }
});

test("cerrar un líder conserva su cola si falla y la vacía sólo después de cerrar", async () => {
  const colas = new Map([["lider", ["mensaje pendiente"]], ["otro", ["otro mensaje"]]]);
  const vaciar = (sid: string) => { colas.delete(sid); };
  const error = new Error("no se pudo cerrar");
  await assert.rejects(nucleo.cerrarLiderConCola("lider", "archivar", {
    cerrar: async () => { throw error; }, vaciar,
  }), (e) => e === error);
  assert.deepEqual(colas.get("lider"), ["mensaje pendiente"]);

  let terminar!: () => void;
  const pendiente = new Promise<void>((resolve) => { terminar = resolve; });
  const cierre = nucleo.cerrarLiderConCola("lider", "archivar", {
    cerrar: async (sid, motivo) => {
      assert.equal(sid, "lider");
      assert.equal(motivo, "archivar");
      await pendiente;
    }, vaciar,
  });
  assert.deepEqual(colas.get("lider"), ["mensaje pendiente"], "el cierre todavía está pendiente");
  terminar();
  await cierre;
  assert.equal(colas.has("lider"), false);
  assert.deepEqual(colas.get("otro"), ["otro mensaje"]);
});

test("salud:eventos usa siete días para entradas inválidas y limita el historial a un año", async (t) => {
  const ahora = Date.UTC(2026, 10, 21);
  t.mock.timers.enable({ apis: ["Date"], now: ahora });
  const archivo = path.join(process.env.HILOS_STATE!, "salud-eventos.jsonl");
  const anterior = existsSync(archivo) ? readFileSync(archivo) : null;
  const eventos = [366, 365, 30, 8, 7, 1, 0].map((dias) => ({ t: ahora - dias * 86_400_000, tipo: "reinicio", ms: dias }));
  mkdirSync(path.dirname(archivo), { recursive: true });
  writeFileSync(archivo, eventos.map((e) => JSON.stringify(e)).join("\n"));
  const leer = async (dias: unknown) => (await nucleo.llamarLocal("salud:eventos", [dias], "prueba", "ventana") as { ms: number }[]).map((e) => e.ms);
  try {
    for (const dias of [undefined, null, "", "30", false, true, 0, -1, 0.5, NaN, -Infinity, {}, []])
      assert.deepEqual(await leer(dias), [7, 1, 0], String(dias));
    assert.deepEqual(await leer(1), [1, 0]);
    assert.deepEqual(await leer(30), [30, 8, 7, 1, 0]);
    for (const dias of [365, 366, 1e9, Infinity]) assert.deepEqual(await leer(dias), [365, 30, 8, 7, 1, 0], String(dias));
  } finally {
    if (anterior === null) rmSync(archivo);
    else writeFileSync(archivo, anterior);
  }
});

test("orq:auditar sin argumento rechaza el proyecto antes de acceder al pedido", async () => {
  for (const args of [[], [undefined], [null]]) {
    await assert.rejects(nucleo.llamarLocal("orq:auditar", args, "prueba", "ventana"), (e: unknown) => {
      assert.ok(e instanceof Error);
      assert.equal(e instanceof TypeError, false);
      assert.match(e.message, /main\.proyectoRaro/);
      return true;
    });
  }
});

test("difundir: a cada oyente en orden; uno que falla no corta a los demás; quitar", () => {
  const vistos: string[] = [];
  const quitarA = nucleo.escuchar((c, d) => vistos.push(`a ${c} ${d}`));
  const quitarMalo = nucleo.escuchar(() => {
    throw new Error("se cayó");
  });
  const quitarB = nucleo.escuchar((c, d) => vistos.push(`b ${c} ${d}`));
  nucleo.difundir("x:cambio", 1);
  assert.deepEqual(vistos, ["a x:cambio 1", "b x:cambio 1"]);
  quitarA();
  quitarMalo();
  nucleo.difundir("x:cambio", 2);
  assert.deepEqual(vistos.slice(2), ["b x:cambio 2"]);
  quitarB();
  nucleo.difundir("x:cambio", 3);
  assert.equal(vistos.length, 3);
});

test("ganchos de salida: en el orden en que se anotaron, aunque uno falle", () => {
  const orden: number[] = [];
  nucleo.alSalir(() => orden.push(1));
  nucleo.alSalir(() => {
    throw new Error("no pude");
  });
  nucleo.alSalir(() => orden.push(3));
  nucleo.correrSalida();
  assert.deepEqual(orden, [1, 3]);
});

test("salir sin líderes: no hay a quién esperar; avisa antes de irse", async () => {
  assert.equal(nucleo.esperarSalida(), null);
  let ido = false;
  assert.equal(await nucleo.salir(false, () => (ido = true)), 0);
  assert.ok(ido);
  // Ya saliendo, el `before-quit` que sigue no espera a nadie.
  assert.equal(nucleo.esperarSalida(), null);
});

test("ajustes y acceso del celular: se guardan desde la PC; por la tailnet el celular no cambia quién entra", async () => {
  nucleo.armarNucleo();
  const fn = (c: string) => new Map(nucleo.manejadoresAnotados()).get(c)!;
  const ventana = { sender: {} };
  // Ajustes: el plan va a `pa --plan` (el falso) y la red al settings de prueba.
  const a = (await fn("ajustes:guardar")(ventana, { plan: "pro", red_seguridad: 250_000 })) as { plan: string; red_seguridad: number };
  assert.equal(a.plan, "pro");
  assert.equal(a.red_seguridad, 250_000);
  assert.equal(JSON.parse(readFileSync(process.env.HILOS_CLAUDE_SETTINGS!, "utf8")).autoCompactWindow, 250_000);
  // Por la tailnet el celular no cambia ajustes ni lo demás que reescribe la máquina; con TRAMA_LOCAL (navegador local) sí, y valida.
  for (const [canal, args] of [["ajustes:guardar", [{ plan: "pro" }]], ["routing:guardar", [[]]], ["cuentas:quitar", ["x", false]], ["vram:liberar", [{}]], ["locales:prender", ["x.service"]], ["locales:apagar", ["x.service"]], ["claude:actualizar", []], ["aa:refrescar", []]] as [string, unknown[]][])
    await assert.rejects(nucleo.llamarRemoto(canal, args, "cel", "192.0.2.2"), /main\.soloPc/, canal);
  // Actualizar Trama sí se puede por la tailnet (actualizar la máquina de otro sin estar ahí).
  for (const canal of ["trama:actualizar", "trama:cancelarEspera", "trama:limpiar"]) assert.equal(nucleo.SOLO_PC_TAILNET.has(canal), false, canal);
  // Artificial Analysis: por la tailnet el estado dice que el refresco es sólo de la PC (Ajustes lo muestra en el botón); de la PC, no.
  assert.equal(((await nucleo.llamarRemoto("aa:estado", [], "cel", "192.0.2.2")) as { soloPc: boolean }).soloPc, true);
  assert.equal(((await fn("aa:estado")(ventana)) as { soloPc: boolean }).soloPc, false);
  await assert.rejects(nucleo.llamarRemoto("ajustes:guardar", [{ plan: "oro" }], "cel", "127.0.0.1"), /main\.ajustesPlan/, "por loopback (el dueño) sí llega a validar");
  assert.equal(JSON.parse(readFileSync(process.env.HILOS_CLAUDE_SETTINGS!, "utf8")).autoCompactWindow, 250_000, "lo de la tailnet no tocó nada");
  // Ajustes > General, Avisar al líder: se guarda de la PC; un valor que no existe no cambia nada.
  const prefs = path.join(process.env.HILOS_STATE!, "preferencias.json");
  const guardado = () => (existsSync(prefs) ? JSON.parse(readFileSync(prefs, "utf8")).avisoLider : undefined);
  await fn("preferencias:avisoLider")(ventana, "todo");
  assert.equal(guardado(), undefined);
  await fn("preferencias:avisoLider")(ventana, "worker");
  assert.equal(guardado(), "worker");
  // El acceso: de la PC se lee y se guarda (y queda en remoto.json).
  const antes = (await fn("remoto:leer")(ventana)) as { editable: boolean; activo: boolean; puerto: number };
  assert.deepEqual([antes.editable, antes.activo, antes.puerto], [true, false, 8791]);
  const g = (await fn("remoto:guardar")(ventana, { activo: true, puerto: 8791, dispositivos: ["celu"] })) as { dispositivos: string[]; escuchando: string[] };
  assert.deepEqual(g.dispositivos, ["celu"]);
  assert.deepEqual(g.escuchando, [], "sin el armado de la tailnet no hay nada escuchando");
  const archivo = path.join(process.env.HILOS_STATE!, "remoto.json");
  assert.deepEqual(JSON.parse(readFileSync(archivo, "utf8")), { version: 1, puerto: 8791, dispositivos: ["celu"] });
  // Por la tailnet: se ve que no es editable y no se cambia nada (ni agregar un dispositivo, ni 0.0.0.0).
  assert.deepEqual(await nucleo.llamarRemoto("remoto:leer", [], "celu"), { version: 1, editable: false });
  const contenido = readFileSync(archivo, "utf8");
  await assert.rejects(nucleo.llamarRemoto("remoto:guardar", [{ activo: true, puerto: 8791, dispositivos: ["celu", "otro"] }], "celu"), /main\.remotoSoloPc/);
  assert.equal(readFileSync(archivo, "utf8"), contenido);
  // Y de la PC tampoco se acepta 0.0.0.0 ni un `host`.
  await assert.rejects(fn("remoto:guardar")(ventana, { activo: true, puerto: 8791, dispositivos: ["0.0.0.0"] }));
  await assert.rejects(fn("remoto:guardar")(ventana, { activo: true, puerto: 8791, dispositivos: ["celu"], host: "0.0.0.0" }));
  assert.equal(readFileSync(archivo, "utf8"), contenido);
});

// Modelos por la tailnet: en modo local (TRAMA_LOCAL=1) todo pedido llega como `remoto` pero viene de 127.0.0.1,
// así que guardar y sondear andan; sin la variable la tailnet sigue bloqueada, y remoto:guardar rechaza siempre.
test("modelos: en modo local (TRAMA_LOCAL=1, sólo loopback) se guardan; sin él, la tailnet sigue bloqueada", async () => {
  const cfg = { lider: { modelo: "claude-opus-5-5", effort: "high" }, workers: {}, locales: [], excluir: [], permitir_max: false, gemini: {}, claude: {}, destrabar: {} };
  const ruta = path.join(tmp, "modelos-local.json");
  const antesLocal = process.env.TRAMA_LOCAL;
  const antesRuta = process.env.TRAMA_MODELOS;
  process.env.TRAMA_MODELOS = ruta;
  try {
    delete process.env.TRAMA_LOCAL;
    await assert.rejects(nucleo.llamarRemoto("modelos:guardar", [cfg], "cel"), /main\.modelosSoloPc/);
    await assert.rejects(nucleo.llamarRemoto("modelos:sondear", ["http://127.0.0.1:1"], "cel"), /main\.modelosSoloPc/);
    await assert.rejects(nucleo.llamarRemoto("modelos:bajar", ["http://127.0.0.1:1", "x"], "cel"), /main\.modelosSoloPc/);
    await assert.rejects(nucleo.llamarRemoto("modelos:cancelarBajada", ["http://127.0.0.1:1", "x"], "cel"), /main\.modelosSoloPc/);
    assert.equal(existsSync(ruta), false);

    process.env.TRAMA_LOCAL = "1";
    await nucleo.llamarRemoto("modelos:guardar", [cfg], "x");
    assert.equal(JSON.parse(readFileSync(ruta, "utf8")).lider.modelo, "claude-opus-5-5");
    await assert.doesNotReject(nucleo.llamarRemoto("modelos:sondear", ["http://127.0.0.1:1"], "x"));
    await assert.doesNotReject(nucleo.llamarRemoto("modelos:cancelarBajada", ["http://127.0.0.1:1", "x"], "x"));
    await assert.rejects(nucleo.llamarRemoto("remoto:guardar", [{ activo: true, puerto: 8791, dispositivos: ["celu"] }], "x"), /main\.remotoSoloPc/);
  } finally {
    if (antesLocal === undefined) delete process.env.TRAMA_LOCAL;
    else process.env.TRAMA_LOCAL = antesLocal;
    if (antesRuta === undefined) delete process.env.TRAMA_MODELOS;
    else process.env.TRAMA_MODELOS = antesRuta;
  }
});

// DeepSeek Harness: instalar, guardar una API key y probar (que usa la key guardada) son sólo de la PC; ver el estado (sin valores) no tiene riesgo.
test("dsh: instalar, guardar una key y probar no se pueden por la tailnet; la key no se guarda ni se lee", async () => {
  nucleo.armarNucleo();
  const fn = (c: string) => new Map(nucleo.manejadoresAnotados()).get(c)!;
  const claves = path.join(tmp, "dsh-claves", "claves.env");
  const antes = process.env.TRAMA_CLAVES;
  const antesLocal = process.env.TRAMA_LOCAL;
  process.env.TRAMA_CLAVES = claves;
  delete process.env.TRAMA_LOCAL;
  try {
    assert.ok(nucleo.SOLO_PC_TAILNET.has("dsh:clave") && nucleo.SOLO_PC_TAILNET.has("dsh:instalar") && nucleo.SOLO_PC_TAILNET.has("dsh:probar"));
    await assert.rejects(nucleo.llamarRemoto("dsh:clave", ["OPENCODE_API_KEY", "oc-1"], "cel"), /main\.soloPc/);
    await assert.rejects(nucleo.llamarRemoto("dsh:instalar", [], "cel"), /main\.soloPc/);
    await assert.rejects(nucleo.llamarRemoto("dsh:probar", ["opencode"], "cel"), /main\.soloPc/);
    assert.equal(existsSync(claves), false);
    // De la ventana sí; el estado dice que hay una key, nunca cuál; un nombre ajeno se rechaza.
    const ventana = { sender: {} };
    const e = (await fn("dsh:clave")(ventana, "OPENCODE_API_KEY", "oc-secreta")) as { claves: Record<string, boolean> };
    assert.equal(e.claves.OPENCODE_API_KEY, true);
    assert.ok(!JSON.stringify(e).includes("oc-secreta"));
    assert.equal(readFileSync(claves, "utf8"), "OPENCODE_API_KEY=oc-secreta\n");
    assert.ok(!JSON.stringify(await nucleo.llamarRemoto("dsh:estado", [], "cel")).includes("oc-secreta"));
    await assert.rejects(fn("dsh:clave")(ventana, "PATH", "x"), /main\.claveNombre/);
    const sin = (await fn("dsh:clave")(ventana, "OPENCODE_API_KEY", null)) as { claves: Record<string, boolean> };
    assert.equal(sin.claves.OPENCODE_API_KEY, false);
  } finally {
    if (antes === undefined) delete process.env.TRAMA_CLAVES;
    else process.env.TRAMA_CLAVES = antes;
    if (antesLocal !== undefined) process.env.TRAMA_LOCAL = antesLocal;
  }
});

// Créditos de API de Claude: la clave entra por un solo canal, sólo desde la PC, y no vuelve por ninguno. Prender el gasto, sólo desde la PC.
test("créditos de Claude: desde el celular no se pega la clave ni se prende el gasto, y la clave no vuelve por ningún canal", async () => {
  nucleo.armarNucleo();
  const fn = (c: string) => new Map(nucleo.manejadoresAnotados()).get(c)!;
  const dir = path.join(tmp, "creditos");
  mkdirSync(dir);
  const claves = path.join(dir, "claves.env");
  const modelos = path.join(dir, "modelos.json");
  writeFileSync(claves, "# mía\nNVIDIA_API_KEY=nv-1\n");
  // alguien lo dejó prendido a mano y sin clave: conectar no puede prender nada
  writeFileSync(modelos, JSON.stringify({ version: 1, creditosClaude: "siempre", perfil: "ahorro" }));
  const antes = { TRAMA_CLAVES: process.env.TRAMA_CLAVES, TRAMA_MODELOS: process.env.TRAMA_MODELOS, TRAMA_LOCAL: process.env.TRAMA_LOCAL };
  process.env.TRAMA_CLAVES = claves;
  process.env.TRAMA_MODELOS = modelos;
  delete process.env.TRAMA_LOCAL;
  const CLAVE = "sk-ant-api03-clave-de-mentira-para-pruebas";
  const sinClave = (x: unknown) => assert.ok(!JSON.stringify(x ?? null).includes("clave-de-mentira"), JSON.stringify(x));
  const cel = (canal: string, ...args: unknown[]) => nucleo.llamarRemoto(canal, args, "cel", "100.64.0.9", { tailnet: true });
  const leerConfigCruda = () => JSON.parse(readFileSync(modelos, "utf8")) as Record<string, unknown>;
  try {
    const ventana = { sender: {} };
    assert.ok(nucleo.SOLO_PC_TAILNET.has("creditos:clave") && nucleo.SOLO_PC_TAILNET.has("creditos:dia") && nucleo.SOLO_PC_TAILNET.has("creditos:reiniciar"));
    await assert.rejects(cel("creditos:reiniciar"), /main\.soloPc/);
    await assert.rejects(cel("creditos:clave", CLAVE), /main\.soloPc/);
    await assert.rejects(nucleo.llamarRemoto("creditos:clave", [CLAVE], "cel"), /main\.soloPc/);
    await assert.rejects(cel("creditos:dia", 5), /main\.soloPc/);
    assert.equal(readFileSync(claves, "utf8"), "# mía\nNVIDIA_API_KEY=nv-1\n", "el celular no escribió nada");
    assert.deepEqual(nucleo.redactarArgsRpc("creditos:clave", [CLAVE]), ["[redactado]"]);
    // sin clave no se prende, ni desde la PC
    await assert.rejects(async () => fn("creditos:modo")(ventana, "siempre"), /main\.creditosSinClave/);
    // una mala no se guarda y el error no la repite
    for (const mala of ["sk-ant-admin01-clave-de-mentira-para-pruebas", "sk-ant-oat01-clave-de-mentira-para-pruebas", `${CLAVE}\nOTRA=1`, "clave-de-mentira", 7, null]) {
      await assert.rejects(async () => fn("creditos:clave")(ventana, mala), (e: Error) => /main\.creditosClave/.test(e.message) && !e.message.includes("clave-de-mentira"));
    }
    const conectado = (await fn("creditos:clave")(ventana, `  ${CLAVE}  `)) as Record<string, unknown>;
    sinClave(conectado);
    assert.equal(conectado.conectado, true);
    assert.equal(conectado.modo, "nunca", "conectar no lo prende");
    assert.equal(leerConfigCruda().creditosClaude, undefined);
    assert.equal(leerConfigCruda().perfil, "ahorro", "lo demás de modelos.json queda");
    assert.ok(!readFileSync(modelos, "utf8").includes("clave-de-mentira"));
    assert.equal(readFileSync(claves, "utf8"), `# mía\nNVIDIA_API_KEY=nv-1\nTRAMA_CREDITOS_CLAUDE_KEY=${CLAVE}\n`);
    assert.equal(statSync(claves).mode & 0o777, 0o600);
    // guardar otra key por el canal de siempre no la pisa ni la devuelve
    sinClave(await fn("dsh:clave")(ventana, "OPENCODE_API_KEY", "oc-1"));
    assert.match(readFileSync(claves, "utf8"), /^TRAMA_CREDITOS_CLAUDE_KEY=sk-ant-/m);
    await assert.rejects(async () => fn("dsh:clave")(ventana, "TRAMA_CREDITOS_CLAUDE_KEY", "x"), /main\.claveNombre/);

    const prendido = (await fn("creditos:modo")(ventana, "cuando-no-alcance")) as Record<string, unknown>;
    assert.equal(prendido.modo, "cuando-no-alcance");
    sinClave(prendido);
    // el celular ve el estado, sin la clave; no puede subirlo y sí bajarlo a «nunca»
    const visto = (await cel("creditos:leer")) as Record<string, unknown>;
    sinClave(visto);
    assert.deepEqual([visto.conectado, visto.soloPc, visto.modo], [true, true, "cuando-no-alcance"]);
    for (const modo of ["siempre", "cuando-no-alcance", "NUNCA", undefined]) await assert.rejects(cel("creditos:modo", modo), /main\.soloPc/);
    assert.equal(leerConfigCruda().creditosClaude, "cuando-no-alcance");
    const bajado = (await cel("creditos:modo", "nunca")) as Record<string, unknown>;
    sinClave(bajado);
    assert.equal(bajado.modo, "nunca");

    const conDia = (await fn("creditos:dia")(ventana, 14)) as Record<string, unknown>;
    sinClave(conDia);
    assert.equal(conDia.dia, 14);
    assert.equal(typeof conDia.renueva, "number");
    for (const d of [0, 32, 1.5, "14"]) await assert.rejects(async () => fn("creditos:dia")(ventana, d), /main\.modelosForma/);
    // cambiar una clave que ya estaba conserva lo elegido
    await fn("creditos:modo")(ventana, "siempre");
    const otra = (await fn("creditos:clave")(ventana, `${CLAVE}-2`)) as Record<string, unknown>;
    assert.equal(otra.modo, "siempre");
    sinClave(otra);
    for (const c of ["dsh:estado", "creditos:leer"]) sinClave(await cel(c));
  } finally {
    for (const [k, v] of Object.entries(antes)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
});

// Sin TRAMA_LOCAL (motor lanzado suelto o unidad vieja), el dueño que entra por loopback guarda igual;
// una IP de la tailnet (100.x) o un x-forwarded-for con 127.0.0.1 desde la tailnet siguen rechazados.
test("modelos: por loopback se guardan sin TRAMA_LOCAL; 100.x y x-forwarded-for 127.0.0.1 desde tailnet se rechazan", async () => {
  const { crearRemoto } = await import("../electron/remoto.ts");
  const http = await import("node:http");
  const cfg = {
    lider: { modelo: "claude-opus-5-5", effort: "high" },
    workers: {},
    locales: [],
    excluir: ["claude-haiku-5-5"],
    permitir_max: false,
    gemini: {},
    claude: {},
    destrabar: {},
  };
  const ruta = path.join(tmp, "modelos-loopback.json");
  const antesLocal = process.env.TRAMA_LOCAL;
  const antesRuta = process.env.TRAMA_MODELOS;
  process.env.TRAMA_MODELOS = ruta;
  delete process.env.TRAMA_LOCAL;

  // Servidor remoto real conectado a `nucleo.llamarRemoto`, con `192.0.2.1` como IP propia (el proxy de tailscale serve).
  let ipSocket = "127.0.0.1";
  const remoto = crearRemoto({
    dist: tmp,
    preload: path.join(tmp, "preload.cjs"),
    nombres: ["localhost", "127.0.0.1", "trama.test"],
    propias: ["192.0.2.1"],
    entra: async () => true,
    llamar: nucleo.llamarRemoto,
    consulta: () => ({}),
    seFue: nucleo.soltarRemoto,
    changelog: "",
    latidoMs: 60_000,
  });
  const srv = await remoto.escuchar("127.0.0.1", 0);
  srv.on("connection", (sock) => Object.defineProperty(sock, "remoteAddress", { get: () => ipSocket, configurable: true }));
  const puerto = (srv.address() as { port: number }).port;

  const rpc = (canal: string, args: unknown[], extra: Record<string, string> = {}) =>
    new Promise<{ ok: boolean; valor?: unknown; error?: string }>((resolve, reject) => {
      const req = http.request(
        {
          host: "127.0.0.1",
          port: puerto,
          path: "/rpc",
          method: "POST",
          headers: {
            host: `localhost:${puerto}`,
            origin: `http://localhost:${puerto}`,
            "content-type": "application/json",
            "x-trama-cliente": "abcdef0123456789",
            ...extra,
          },
        },
        (res) => {
          let cuerpo = "";
          res.setEncoding("utf8");
          res.on("data", (d) => (cuerpo += d));
          res.on("end", () => resolve(JSON.parse(cuerpo)));
        },
      );
      req.on("error", reject);
      req.end(JSON.stringify({ canal, args }));
    });

  try {
    // 1) Desde una IP de la tailnet (100.x) se rechaza con main.modelosSoloPc.
    ipSocket = "192.0.2.2";
    const rTailnet = await rpc("modelos:guardar", [cfg]);
    assert.equal(rTailnet.ok, false);
    assert.match(String(rTailnet.error), /main\.modelosSoloPc/);
    await assert.rejects(nucleo.llamarRemoto("modelos:sondear", ["http://127.0.0.1:1"], "cel", "192.0.2.2"), /main\.modelosSoloPc/);
    await assert.rejects(nucleo.llamarRemoto("modelos:bajar", ["http://127.0.0.1:1", "x"], "cel", "192.0.2.2"), /main\.modelosSoloPc/);
    await assert.rejects(nucleo.llamarRemoto("modelos:cancelarBajada", ["http://127.0.0.1:1", "x"], "cel", "192.0.2.2"), /main\.modelosSoloPc/);
    await assert.rejects(nucleo.llamarRemoto("modelos:guardar", [cfg], "otro", "172.24.0.1"), /main\.modelosSoloPc/);

    // 2) Un x-forwarded-for con 127.0.0.1 desde una IP de la tailnet (directa o en `propias`) NO destraba el guardado.
    ipSocket = "192.0.2.2";
    const rXffDirecto = await rpc("modelos:guardar", [cfg], { "x-forwarded-for": "127.0.0.1" });
    assert.equal(rXffDirecto.ok, false);
    assert.match(String(rXffDirecto.error), /main\.modelosSoloPc/);

    ipSocket = "192.0.2.1";
    const rXffProxy = await rpc("modelos:guardar", [cfg], { "x-forwarded-for": "127.0.0.1" });
    assert.equal(rXffProxy.ok, false);
    assert.match(String(rXffProxy.error), /main\.modelosSoloPc/);
    assert.equal(existsSync(ruta), false);

    // 3) Por loopback (127.0.0.1, ::1), aunque no esté TRAMA_LOCAL, el dueño guarda modelos.
    ipSocket = "127.0.0.1";
    const rLoop = await rpc("modelos:guardar", [cfg]);
    assert.equal(rLoop.ok, true);
    assert.deepEqual(JSON.parse(readFileSync(ruta, "utf8")).excluir, ["claude-haiku-5-5"]);
    await assert.doesNotReject(nucleo.llamarRemoto("modelos:sondear", ["http://127.0.0.1:1"], "pc", "::1"));
    await assert.doesNotReject(nucleo.llamarRemoto("modelos:cancelarBajada", ["http://127.0.0.1:1", "x"], "pc", "127.0.0.1"));
  } finally {
    srv.closeAllConnections();
    srv.close();
    if (antesLocal === undefined) delete process.env.TRAMA_LOCAL;
    else process.env.TRAMA_LOCAL = antesLocal;
    if (antesRuta === undefined) delete process.env.TRAMA_MODELOS;
    else process.env.TRAMA_MODELOS = antesRuta;
  }
});

// Trama en dos máquinas: cada canal sabe si se junta, va a la máquina de la fila o es local.
test("rutas: la tabla cubre todos los canales (núcleo, ventana, preload) y nada más", async () => {
  // armarNucleo ya corrió en "armado".
  const raiz = path.join(import.meta.dirname, "..");
  const nucleoCanales = (await nucleo.llamarLocal(nucleo.CANALES, [], "prueba", "ventana")) as string[];
  const fuente = (f: string) => readFileSync(path.join(raiz, "electron", f), "utf8");
  const deIpc = ["ventana-canales.ts", "ventana-cliente.ts", "bench.ts"].flatMap((f) => [...fuente(f).matchAll(/ipcMain\.handle\("([^"]+)"/g)].map((m) => m[1]));
  const dePreload = [...fuente("preload.cts").matchAll(/\binvocar\("([^"]+)"/g)].map((m) => m[1]);
  const todos = new Set([...nucleoCanales, ...nucleo.SOLO_VENTANA, ...deIpc, ...dePreload].filter((c) => !c.startsWith("prueba:")));
  for (const c of todos) assert.ok(c in nucleo.RUTAS, `falta en RUTAS: ${c}`);
  for (const c of Object.keys(nucleo.RUTAS)) assert.ok(todos.has(c), `sobra en RUTAS: ${c}`);
  for (const r of Object.values(nucleo.RUTAS)) assert.match(r, /^(juntar|maquina|local)$/);
  // Lo que es de la pantalla de la PC nunca va a otra máquina.
  for (const c of nucleo.SOLO_VENTANA) assert.ok(c.startsWith("consumo:") || c.startsWith("borradores:") || nucleo.RUTAS[c] === "local", c);
});

test("pendientes: lo que guarda una pantalla se avisa a todas", async () => {
  const vistos: string[] = [];
  const soltar = nucleo.escuchar((canal) => void (canal === "pendientes:cambio" && vistos.push(canal)));
  const guardar = (x: unknown) => nucleo.llamarRemoto("pendientes:guardar", [x], "celu");
  await guardar({ cambios: true, q: { "1": { op: "a", hace: 0 } }, p: {} });
  // Lo que no cambia nada no hace releer a nadie.
  await guardar({ cambios: true, q: { "1": { op: "a", hace: 0 } }, p: {} });
  soltar();
  assert.equal(vistos.length, 1);
});

test("eventos: la tabla cubre todo lo que se difunde", () => {
  const raiz = path.join(import.meta.dirname, "..", "electron");
  const nombres = new Set<string>();
  for (const f of readdirSync(raiz).filter((f) => f.endsWith(".ts")))
    for (const m of readFileSync(path.join(raiz, f), "utf8").matchAll(/\b(?:enviar|difundir)\("([a-z]+:[a-zA-Z]+)"/g)) nombres.add(m[1]);
  assert.ok(nombres.has("hilos:cambio"));
  for (const c of nombres) assert.ok(c in nucleo.EVENTOS, `falta en EVENTOS: ${c}`);
  for (const c of Object.keys(nucleo.EVENTOS)) assert.ok(nombres.has(c), `sobra en EVENTOS: ${c}`);
});

test("saludo: versión, protocolo y huella; sin maquinas.json esta máquina es «pc»", async () => {
  const fn = new Map(nucleo.manejadoresAnotados()).get("maquina:saludo")!;
  const s = (await fn({})) as ReturnType<typeof nucleo.saludo>;
  assert.equal(s.version, 1);
  assert.equal(s.protocolo, nucleo.PROTOCOLO);
  assert.match(s.huella, /^[0-9a-f]{12}$/);
  assert.equal(s.maquina, "pc");
  // Por red también se puede preguntar (la PC le pregunta al Dell por /rpc).
  assert.deepEqual(await nucleo.llamarRemoto("maquina:saludo", [], "pc"), s);
  assert.equal(nucleo.compatible(s), "si");
  assert.equal(nucleo.compatible({ ...s, protocolo: s.protocolo + 1 }), "leer");
  assert.equal(nucleo.compatible({ ...s, huella: "000000000000" }), "leer");
  assert.equal(nucleo.compatible({ ...s, version: 2 }), "no");
  assert.equal(nucleo.compatible(null), "no");
  assert.equal(nucleo.compatible("hola"), "no");
  // Con maquinas.json, el nombre que eligió Ana para esta.
  mkdirSync(path.dirname(nucleo.ARCHIVO_MAQUINAS), { recursive: true });
  writeFileSync(nucleo.ARCHIVO_MAQUINAS, JSON.stringify({ version: 1, esta: "dell", maquinas: [] }));
  try {
    assert.equal(nucleo.saludo().maquina, "dell");
  } finally {
    rmSync(nucleo.ARCHIVO_MAQUINAS);
  }
});

test("presets y orquestador: leer y listar andan; guardar y encargar se bloquean desde la tailnet", async () => {
  assert.ok(nucleo.SOLO_PC_TAILNET.has("presets:guardar"));
  assert.ok(nucleo.SOLO_PC_TAILNET.has("orquestador:encargar"));

  const estado = (await nucleo.llamarLocal("presets:leer", [], "prueba", "ventana")) as {
    version: number;
    existe: boolean;
    config: { presets: Record<string, { modo: string; skills: string[] }>; por_tipo: Record<string, string> };
  };
  assert.equal(estado.version, 1);
  assert.ok("codigo" in estado.config.presets);

  // Desde la tailnet no se pueden mutar presets ni encargar al orquestador.
  await assert.rejects(nucleo.llamarRemoto("presets:guardar", [estado.config], "cel", "192.0.2.2"), /main\.soloPc/);
  await assert.rejects(
    nucleo.llamarRemoto("orquestador:encargar", [{ proyecto: "trama", objetivo: "algo" }], "cel", "192.0.2.2"),
    /main\.soloPc/,
  );

  // Desde la PC / local sí guarda presets y el orquestador lista encargos.
  const guardado = (await nucleo.llamarLocal(
    "presets:guardar",
    [{ ...estado.config, por_tipo: { ...estado.config.por_tipo, debug: "minimo" } }],
    "prueba",
    "ventana",
  )) as typeof estado;
  assert.equal(guardado.existe, true);
  assert.equal(guardado.config.por_tipo.debug, "minimo");

  const lista = (await nucleo.llamarLocal("orquestador:listar", [], "prueba", "ventana")) as unknown[];
  assert.ok(Array.isArray(lista));
  const filtrada = (await nucleo.llamarLocal("orquestador:listar", ["sid-inexistente"], "prueba", "ventana")) as unknown[];
  assert.deepEqual(filtrada, []);
  await assert.rejects(nucleo.llamarLocal("orquestador:encargar", [null], "prueba", "ventana"), /inválido/i);
});

test("dictado:transcribir: por el RPC (con los bytes en base64 de la tailnet) pasa por el handy falso y no deja el archivo", async () => {
  const handy = path.join(import.meta.dirname, "..", "scripts", "handy-falso.sh");
  const { codificarWav } = await import("../src/hilo/dictado.ts");
  const wav = codificarWav(new Float32Array(800).fill(0.1));
  const antes = process.env.HILOS_HANDY;
  const local = process.env.HILOS_LOCAL;
  process.env.HILOS_HANDY = handy;
  process.env.HILOS_LOCAL = path.join(tmp, "local");
  try {
    assert.equal(await nucleo.llamarRemoto("dictado:transcribir", [{ datos: Buffer.from(wav) }], "cel"), `dictado de prueba de ${wav.length} bytes`);
    assert.deepEqual(readdirSync(process.env.HILOS_LOCAL), []);
    process.env.HANDY_FALSO_FALLA = "1";
    await assert.rejects(nucleo.llamarRemoto("dictado:transcribir", [{ datos: Buffer.from(wav) }], "cel"), /main\.dictadoFalla.*modelo no cargado/);
    assert.deepEqual(readdirSync(process.env.HILOS_LOCAL), []);
    await assert.rejects(nucleo.llamarRemoto("dictado:transcribir", [{ datos: "no son bytes" }], "cel"), /main\.dictadoRaro/);
    delete process.env.HANDY_FALSO_FALLA;
    // El modelo: sin elegir va Turbo (el falso lo tiene bajado); elegido en Ajustes, va ése y queda en preferencias.json.
    const anota = path.join(tmp, "handy-anota");
    process.env.HANDY_FALSO_ANOTA = anota;
    const { MODELO_TURBO, MODELO_LARGE_V3 } = await import("../electron/dictado-modelos.ts");
    await nucleo.llamarRemoto("dictado:transcribir", [{ datos: Buffer.from(wav) }], "cel");
    assert.match(readFileSync(anota, "utf8").trim().split("\n").at(-1)!, new RegExp(`--transcribe-file \\S+ --json --model ${MODELO_TURBO}$`));
    const m = (await nucleo.llamarRemoto("dictado:modelos", [], "cel")) as { elegido: string; motor: string; modelos: { id: string; bajado: boolean }[] };
    assert.equal(m.elegido, MODELO_TURBO);
    assert.equal(m.motor, "handy");
    assert.deepEqual(m.modelos.map((x) => [x.id, x.bajado]), [[MODELO_TURBO, true], [MODELO_LARGE_V3, false], ["parakeet-tdt-0.6b-v3", true]]);
    const e = (await nucleo.llamarRemoto("dictado:elegirModelo", ["parakeet-tdt-0.6b-v3"], "cel")) as { elegido: string };
    assert.equal(e.elegido, "parakeet-tdt-0.6b-v3");
    assert.equal(JSON.parse(readFileSync(path.join(process.env.HILOS_STATE!, "preferencias.json"), "utf8")).dictadoModelo, "parakeet-tdt-0.6b-v3");
    await nucleo.llamarRemoto("dictado:transcribir", [{ datos: Buffer.from(wav) }], "cel");
    assert.match(readFileSync(anota, "utf8").trim().split("\n").at(-1)!, /--model parakeet-tdt-0\.6b-v3$/);
    // Un id que parece una opción no se guarda.
    assert.equal(((await nucleo.llamarRemoto("dictado:elegirModelo", ["--debug"], "cel")) as { elegido: string }).elegido, "parakeet-tdt-0.6b-v3");
  } finally {
    delete process.env.HANDY_FALSO_FALLA;
    delete process.env.HANDY_FALSO_ANOTA;
    if (antes === undefined) delete process.env.HILOS_HANDY;
    else process.env.HILOS_HANDY = antes;
    if (local === undefined) delete process.env.HILOS_LOCAL;
    else process.env.HILOS_LOCAL = local;
  }
});

// --- Workers en otra máquina (pedazo 11 de docs/diseno/workers-en-otra-maquina.md): dos motores de verdad --------------

const SID_LIDER = "11111111-2222-3333-4444-555555555555";

/** Dos motores: la PC detrás del servidor de la tailnet (llega por `llamarRemoto`) y la laptop con su bandeja de líder. */
async function dosMotores(t: TestContext) {
  const { crearRemoto } = await import("../electron/remoto.ts");
  const { crearAvisosPendientes } = await import("../electron/avisos-pendientes.ts");
  const { armarClienteMaquina } = await import("../electron/maquina-cliente.ts");
  const { ENV_ID_RESERVADO, reclamarIdReservado } = await import("../electron/cli/pa/async.ts");

  const base = realpathSync(carpetaTemporal("motores-", tmp));
  const proy = path.join(base, "demo");
  const [pcH, pcPa, lapH] = ["pc-hilos", "pc-pa", "laptop-hilos"].map((d) => path.join(base, d)) as [string, string, string];
  const dirPa = path.join(pcPa, "demo");
  for (const d of [proy, dirPa, pcH, lapH]) mkdirSync(d, { recursive: true });
  const registry = path.join(base, "registry.json");
  writeFileSync(registry, JSON.stringify({ projects: [{ name: "demo", path: proy }] }));

  const hijos: ChildProcess[] = [];
  const lanzados: { id: string; argv: string[]; env: Record<string, string | undefined> }[] = [];
  const pa = async (argv: string[], env: Record<string, string | undefined>) => {
    const id = env[ENV_ID_RESERVADO]!;
    if (!reclamarIdReservado(dirPa, id, { leer: false, jefe: "", jefeId: SID_LIDER, jefeMaquina: "laptop" }).ok) return 89;
    const h = spawn(process.execPath, ["-e", "setInterval(()=>{},1e6)"], { stdio: "ignore", windowsHide: true });
    hijos.push(h);
    await once(h, "spawn");
    writeFileSync(path.join(dirPa, `${id}.pid`), String(h.pid));
    writeFileSync(path.join(dirPa, `${id}.puesto`), "1");
    lanzados.push({ id, argv, env });
    return 0;
  };
  const terminar = async (id: string, resultado: string) => {
    for (const h of hijos) if (h.exitCode === null && h.signalCode === null) (h.kill("SIGKILL"), await once(h, "exit"));
    const out = path.join(dirPa, `${id}.json`);
    writeFileSync(out, JSON.stringify({ result: resultado }));
    writeFileSync(path.join(dirPa, `${id}.listo`), `salida=${out}\nrc=0\nsid=x\n`);
  };

  // La PC: quién entra lo dice su `tailscale`, no lo que diga el pedido.
  const NODO = "nLaptop0001";
  const quien = { nodo: NODO, nombre: "laptop.x.ts.net", usuario: 7, etiquetado: false };
  writeFileSync(path.join(pcH, "maquinas.json"), JSON.stringify({ version: 1, esta: "pc", workers: { habilitado: true, pares: [{ maquina: "laptop", nodo: NODO, generacion: 1 }] } }));
  const envComun = { HOME: base, USERPROFILE: base, PROYECTOS_REGISTRY: registry, TRAMA_WORKERS_REMOTOS: "1" };
  const pc = nucleo.cablearWorkers({
    env: { ...envComun, HILOS_STATE: pcH, PA_STATE: pcPa },
    red: { yo: async () => ({ ips: [], nombre: "pc.x.ts.net", sufijo: "x.ts.net", usuario: 7, nodo: "nPc00000001" }), quien: async () => ({ ...quien }) },
    esLider: async () => false,
    avisos: { importar: async () => [], entregar: () => {} },
    pa,
  })!;
  nucleo.ponerCableadoWorkers(pc);
  const motorPc = () =>
    crearRemoto({
      dist: base,
      preload: path.join(base, "no"),
      nombres: ["127.0.0.1"],
      propias: [],
      entra: async () => true,
      llamar: (canal, args, cliente, ip) => nucleo.llamarRemoto(canal, args, cliente, ip, { tailnet: true }),
      consulta: () => ({}),
      seFue: () => {},
      changelog: "",
    });
  let servidor = await motorPc().escuchar("127.0.0.1", 0);
  const puerto = (servidor.address() as AddressInfo).port;
  const bajarPc = () => new Promise<void>((ok) => (servidor.close(() => ok()), servidor.closeAllConnections()));
  const subirPc = async () => void (servidor = await motorPc().escuchar("127.0.0.1", puerto));

  // La laptop: su cola persistente de avisos, la de verdad.
  writeFileSync(path.join(lapH, "maquinas.json"), JSON.stringify({ version: 1, esta: "laptop", maquinas: [{ id: "pc", nombre: "PC", url: `http://127.0.0.1:${puerto}` }] }));
  const encolados: { sid: string; texto: string }[] = [];
  const avisos = crearAvisosPendientes({
    env: envComun,
    guardar: () => {},
    confirmar: async (json) => writeFileSync(path.join(lapH, "avisos-lider.json"), json),
    proceso: () => ({ modelo: "claude-sonnet", effort: "medium" }),
    puedeEnTurno: () => true,
    encolar: (sid, x) => void encolados.push({ sid, texto: x.texto }),
    filas: () => [],
  });
  const clientes: { cerrado: boolean }[] = [];
  const laptop = (env: Record<string, string | undefined> = { ...envComun, HILOS_STATE: lapH }) =>
    nucleo.cablearWorkers({
      env,
      red: { yo: async () => null, quien: async () => null },
      esLider: async (sid) => sid === SID_LIDER || sid === SID_LIMPIO,
      avisos: { importar: (m, b) => avisos.importarRemotos(m, b), entregar: () => avisos.entregar() },
      cliente: (o) => {
        const c = armarClienteMaquina({ ...o, pausasMs: [20], esperaMs: 100 });
        const anotado = { cerrado: false };
        clientes.push(anotado);
        return { ...c, cerrar: () => ((anotado.cerrado = true), c.cerrar()) };
      },
      esperaMs: 3000,
    });
  const motores: ReturnType<typeof laptop>[] = [];
  t.after(async () => {
    for (const m of motores) m?.cerrar();
    pc.cerrar();
    nucleo.ponerCableadoWorkers(null);
    for (const h of hijos) h.kill("SIGKILL");
    await bajarPc();
  });
  const armar = () => {
    const m = laptop()!;
    motores.push(m);
    return m;
  };
  const leer = (f: string) => JSON.parse(readFileSync(f, "utf8"));
  return { pcH, lapH, quien, laptop, armar, bajarPc, subirPc, terminar, lanzados, encolados, clientes, leer, pc, envComun };
}

/** El chat limpio en que sigue SID_LIDER (chat-limpio.ts). */
const SID_LIMPIO = "77777777-7777-4777-8777-777777777777";
type Cable = NonNullable<ReturnType<typeof nucleo.cablearWorkers>>;
const enviarDe = (m: Cable, extra: Record<string, unknown> = {}) =>
  m.local({ op: "enviar", maquina: "pc", pedido: { id: "p-1", proyecto: "demo", tarea: "hacé la tarea", jefe: { sid: SID_LIDER, nombre: "Líder" }, ...extra } }) as Promise<any>;

test("workers entre máquinas: con la capacidad apagada no hay canal, ni cableado, ni conexiones", async () => {
  assert.equal(nucleo.cablearWorkers({ env: {}, red: { yo: async () => null, quien: async () => null }, esLider: async () => true, avisos: { importar: async () => [], entregar: () => {} } }), null);
  await assert.rejects(nucleo.llamarLocal(nucleo.CANAL_WORKERS, [{ op: "encargos" }], "prueba"), /canal desconocido/);
  await assert.rejects(nucleo.llamarRemoto(nucleo.CANAL_WORKERS, [{ op: "bandeja" }], "x", "100.64.0.9", { tailnet: true }), /canal desconocido/);
});

test("workers entre máquinas: lanzar, cortar la red, reconectar y acusar; cada máquina guarda lo suyo", async (t) => {
  const d = await dosMotores(t);
  const m = d.armar();
  const r = await enviarDe(m);
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.deepEqual({ ...r.valor, corrida: "", actualizado: 0 }, { maquina: "pc", pedido: "p-1", proyecto: "demo", jefe_id: SID_LIDER, corrida: "", estado: "corriendo", actualizado: 0 });
  const corrida = r.valor.corrida as string;
  assert.equal(d.lanzados.length, 1);
  assert.equal(d.lanzados[0]!.env.PA_PROTEGER_JUEGO, "1", "el destino protege el juego");
  assert.equal(d.lanzados[0]!.env.PA_JEFE_MAQUINA, "laptop", "el origen sale del par autenticado");
  // repetir el mismo pedido no lanza otra vez
  assert.equal((await enviarDe(m)).valor.corrida, corrida);
  assert.equal(d.lanzados.length, 1);
  assert.equal((await enviarDe(m, { tarea: "otra" })).motivo, "pedido-distinto");
  assert.equal((await enviarDe(m, { jefe: { sid: "99999999-0000-0000-0000-000000000000" } })).motivo, "no-es-lider");
  // la PC se cae y el worker termina; la laptop recuerda lo último que supo
  await d.bajarPc();
  await d.terminar(corrida, "RESULTADO: listo.\nVERIFICACION: ok\nDECISION: nada\nSIGUE: nada");
  await m.vuelta();
  assert.equal(d.encolados.length, 0);
  m.cerrar();
  // se reinicia la laptop con la PC todavía caída: el encargo sigue anotado en su estado
  const n = d.armar();
  const caida = (await n.local({ op: "encargos" })) as any;
  assert.deepEqual(caida.valor.map((e: any) => [e.corrida, e.estado]), [[corrida, "corriendo"]]);
  await d.subirPc();
  await esperarHasta(async () => (await n.vuelta(), d.encolados.length > 0), { tope: 8000 });
  assert.equal(d.encolados.length, 1);
  assert.equal(d.encolados[0]!.sid, SID_LIDER);
  assert.match(d.encolados[0]!.texto, new RegExp(`pc:${corrida}`));
  // acusado: la PC ya no lo ofrece y la laptop deja de consultar y cierra su conexión
  const pedidos = readdirSync(path.join(d.pcH, "workers-remotos")).map((f) => d.leer(path.join(d.pcH, "workers-remotos", f)));
  assert.deepEqual([pedidos[0].estado, pedidos[0].avisos, pedidos[0].acusados], ["terminado", [], [`${corrida}:fin`]]);
  await n.vuelta();
  assert.equal(d.encolados.length, 1);
  assert.ok(d.clientes.every((c) => c.cerrado));
  assert.deepEqual(((await n.local({ op: "encargos" })) as any).valor.map((e: any) => e.estado), ["terminado"]);
  assert.ok(!existsSync(path.join(d.pcH, "workers-encargos.json")), "la PC no guarda encargos propios");
  assert.ok(!existsSync(path.join(d.lapH, "workers-remotos")), "la laptop no guarda corridas");
});

test("workers entre máquinas: sin la PC queda «confirmación pendiente» y se despacha al volver, una sola vez", async (t) => {
  const d = await dosMotores(t);
  await d.bajarPc();
  const m = d.armar();
  const r = await enviarDe(m);
  assert.equal(r.valor.estado, "confirmacion-pendiente");
  assert.equal(d.lanzados.length, 0);
  assert.equal(d.leer(path.join(d.lapH, "workers-encargos.json")).encargos[0].pedido.id, "p-1", "guardado antes de enviar");
  await d.subirPc();
  await esperarHasta(async () => (await m.vuelta(), ((await m.local({ op: "estado", maquina: "pc", pedido: "p-1" })) as any).valor.estado === "corriendo"), { tope: 8000 });
  assert.equal(d.lanzados.length, 1);
});

test("workers entre máquinas: el chat que siguió en uno limpio le deja los suyos, y el nuevo los puede seguir", async (t) => {
  const d = await dosMotores(t);
  const m = d.armar();
  const corrida = (await enviarDe(m)).valor.corrida as string;
  await m.mover(SID_LIDER, SID_LIMPIO);
  const de = async (x: Cable, sid: string) => ((await x.local({ op: "encargos", jefe: sid })) as any).valor.map((e: any) => [e.corrida, e.jefe_id]);
  assert.deepEqual(await de(m, SID_LIDER), []);
  assert.deepEqual(await de(m, SID_LIMPIO), [[corrida, SID_LIMPIO]]);
  assert.equal(m.jefeDeCorrida(`pc:${corrida}`), SID_LIMPIO);
  assert.deepEqual(m.abiertosDe(SID_LIMPIO).map((w) => w.id), [`pc:${corrida}`]);
  // reiniciada la laptop, sigue siendo del nuevo; el aviso de que terminó le llega a él
  m.cerrar();
  const n = d.armar();
  assert.deepEqual(await de(n, SID_LIMPIO), [[corrida, SID_LIMPIO]]);
  await d.terminar(corrida, "RESULTADO: a medias.\nFALTA: el color");
  await esperarHasta(async () => (await n.vuelta(), d.encolados.length > 0), { tope: 8000 });
  assert.deepEqual(d.encolados.map((e) => e.sid), [SID_LIMPIO]);
  // le contesta: para la PC sigue siendo del que lo encargó, acá es del nuevo
  const r = (await enviarDe(n, { id: "p-2", tarea: "azul", seguir: corrida, jefe: { sid: SID_LIMPIO, nombre: "Líder" } })) as any;
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.valor.jefe_id, SID_LIMPIO);
  assert.equal(n.jefeDeCorrida(`pc:${r.valor.corrida}`), SID_LIMPIO);
  // si el chat nuevo no se pudo abrir, vuelven
  await n.mover(SID_LIMPIO, SID_LIDER);
  assert.equal((await de(n, SID_LIDER)).length, 2);
});

test("workers entre máquinas: nodo ajeno, par incompatible y la ventana no entran", async (t) => {
  const d = await dosMotores(t);
  const m = d.armar();
  const saludo = nucleo.saludo();
  const pedir = (x: unknown) => nucleo.llamarRemoto(nucleo.CANAL_WORKERS, [x], "c", "100.64.0.9", { tailnet: true }) as Promise<any>;
  const lanzar = { op: "lanzar", saludo, pedido: { id: "p-9", proyecto: "demo", tarea: "x", jefe: { sid: SID_LIDER } } };
  assert.equal((await pedir({ op: "bandeja", saludo })).ok, true);
  assert.equal((await pedir({ ...lanzar, saludo: { ...saludo, huella: "000000000000" } })).motivo, "incompatible");
  assert.equal((await pedir({ ...lanzar, saludo: undefined })).motivo, "incompatible");
  d.quien.nodo = "nAjeno00001";
  for (const op of ["lanzar", "consultar", "bandeja", "acusar"]) assert.equal((await pedir({ ...lanzar, op, claves: [] })).motivo, "no-autorizado", op);
  assert.equal((await enviarDe(m)).motivo, "no-autorizado");
  assert.deepEqual(((await m.local({ op: "encargos" })) as any).valor, [], "lo rechazado no queda pendiente");
  assert.equal(d.lanzados.length, 0);
  d.quien.nodo = "nLaptop0001";
  // la ventana: ni como canal del IPC, ni en la lista que anota la ventana cliente, ni desde un navegador local
  assert.ok(!nucleo.manejadoresAnotados().some(([c]) => c === nucleo.CANAL_WORKERS));
  assert.ok(!((await nucleo.llamarLocal(nucleo.CANALES, [], "ventana", "ventana")) as string[]).includes(nucleo.CANAL_WORKERS));
  await assert.rejects(nucleo.llamarRemoto(nucleo.CANAL_WORKERS, [lanzar], "web", "127.0.0.1", { local: true }), /canal desconocido/);
  await assert.rejects(nucleo.llamarRemoto(nucleo.CANAL_WORKERS, [lanzar], "web", "127.0.0.1"), /canal desconocido/);
  // el socket local es sólo el origen: no atiende las operaciones entre máquinas
  assert.equal(((await nucleo.llamarLocal(nucleo.CANAL_WORKERS, [lanzar], "mcp")) as any).motivo, "invalido");
  // un nodo revocado no entra aunque siga configurado
  writeFileSync(path.join(d.pcH, "workers-revocados.json"), JSON.stringify({ version: 1, nodos: [{ nodo: "nLaptop0001" }] }));
  assert.equal((await pedir(lanzar)).motivo, "revocado");
  assert.equal(d.lanzados.length, 0);
});

test("desde lejos los canales que leen archivos sólo abren lo permitido; la ventana, como siempre", async () => {
  nucleo.armarNucleo();
  // Por la misma puerta que usa el servidor de la tailnet y el navegador del modo local.
  const lejos = (c: string, ...a: unknown[]) => nucleo.llamarRemoto(c, a, "cel", "100.64.0.9", { tailnet: true });
  const fn = (c: string) => new Map(nucleo.manejadoresAnotados()).get(c)!;
  const oculto = path.join(casa, ".oculto-prueba.txt");
  const imagenOculta = path.join(casa, ".oculto-prueba.png");
  writeFileSync(oculto, "inventado\n");
  writeFileSync(imagenOculta, Buffer.from("89504e470d0a1a0a0000000d49484452", "hex"));
  assert.deepEqual(await lejos("archivo:ver", oculto), { tipo: "enPc" });
  assert.deepEqual(await lejos("imagen:leer", imagenOculta), { enPc: true });
  assert.deepEqual(await lejos("archivo:existen", [oculto]), [null]);
  assert.equal(((await fn("archivo:ver")({}, oculto)) as { tipo: string }).tipo, "texto");
  assert.deepEqual(await fn("archivo:existen")({}, [oculto]), ["archivo"]);
  // El navegador del modo local es la PC; sin el modo local, no.
  const navegador = () => nucleo.llamarRemoto("archivo:ver", [oculto], "nav", "127.0.0.1", { local: true }) as Promise<{ tipo: string }>;
  assert.equal((await navegador()).tipo, "enPc");
  process.env.TRAMA_LOCAL = "1";
  try {
    assert.equal((await navegador()).tipo, "texto");
  } finally {
    delete process.env.TRAMA_LOCAL;
  }
  // Un repo oculto: ni los nombres de lo que tocó el turno ni su diff, ni sus instrucciones.
  const { antes, despues } = await import("../electron/puntos.ts");
  const repo = path.join(casa, ".repo-oculto");
  mkdirSync(repo);
  const git = (...a: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...a], { cwd: repo });
  git("init", "-q");
  writeFileSync(path.join(repo, "AGENTS.md"), "uno\n");
  git("add", "-A");
  git("commit", "-q", "-m", "base");
  const sid = "11111111-1111-1111-1111-111111111111";
  await antes(process.env.HILOS_STATE!, sid, repo);
  writeFileSync(path.join(repo, "AGENTS.md"), "DOS\n");
  await despues(process.env.HILOS_STATE!, sid);
  const [punto] = (await lejos("lider:puntos", sid)) as { id: string; archivos: unknown[]; ocultos?: number }[];
  assert.deepEqual([punto!.archivos, punto!.ocultos], [[], 1]);
  assert.equal(((await fn("lider:puntos")({}, sid)) as { archivos: unknown[] }[])[0]!.archivos.length, 1);
  assert.deepEqual(await lejos("lider:puntoDif", { sid, id: punto!.id }), { texto: "", cortado: false, enPc: true });
  mkdirSync(path.join(casa, ".config", "proyectos"), { recursive: true });
  writeFileSync(path.join(casa, ".config", "proyectos", "registry.json"), JSON.stringify({ projects: [{ name: "oculto", path: repo }] }));
  const { registro } = await import("../electron/registro.ts");
  const slug = (await registro())[0]!.slug;
  for (const c of ["orq:agentsLeer", "orq:mdPlan", "orq:mdEstado"]) await assert.rejects(async () => lejos(c, slug), /main\.enPc/, c);
  assert.equal(await fn("orq:agentsLeer")({}, slug), "DOS\n");
});

/** El que pide desde el celular, por la puerta del servidor de la tailnet. */
const desdeElCelu = (canal: string, ...args: unknown[]) => nucleo.llamarRemoto(canal, args, "cel", "100.64.0.9", { tailnet: true });
const enLaPc = (canal: string, ...args: unknown[]) => new Map(nucleo.manejadoresAnotados()).get(canal)!({}, ...args);
const enCasa = (rel: string, contenido: string | Buffer) => {
  const r = path.join(casa, rel);
  mkdirSync(path.dirname(r), { recursive: true });
  writeFileSync(r, contenido);
  return r;
};

test("proyectos:iconos desde lejos: todo ícono pasa por la zona, también con el achicador de la ventana", async () => {
  nucleo.armarNucleo();
  const svg = '<svg xmlns="http://www.w3.org/2000/svg"/>';
  enCasa("visible/icon.svg", svg);
  const afuera = enCasa(".iconos-ocultos/afuera.svg", svg);
  mkdirSync(path.join(casa, "enlazado"), { recursive: true });
  symlinkSync(afuera, path.join(casa, "enlazado", "icon.svg"));
  mkdirSync(path.join(casa, "declarado"), { recursive: true });
  enCasa(".proyecto-oculto/icon.svg", svg);
  const proyectos = [
    { name: "visible", path: path.join(casa, "visible") },
    { name: "enlazado", path: path.join(casa, "enlazado") },
    { name: "declarado", path: path.join(casa, "declarado"), icono: afuera },
    { name: "cerrado", path: path.join(casa, ".proyecto-oculto") },
  ];
  enCasa(".config/proyectos/registry.json", JSON.stringify({ projects: proyectos }));
  // Lo que hace ipc.ts en la app todo en uno.
  nucleo.ponerAchicador(() => null);
  try {
    assert.deepEqual(Object.keys((await desdeElCelu("proyectos:iconos")) as object), ["visible"]);
    assert.deepEqual(Object.keys((await enLaPc("proyectos:iconos")) as object).sort(), ["declarado", "enlazado", "p.proyecto-oculto", "visible"]);
  } finally {
    nucleo.ponerAchicador(null);
  }
  // Un solo manejador: quien lo pisara se saltearía la zona.
  assert.doesNotMatch(readFileSync(path.join(import.meta.dirname, "..", "electron", "ipc.ts"), "utf8"), /manejar\("proyectos:iconos"/);
});

test("sudo:archivos desde lejos con el comando editado: los mismos archivos o los de la zona; lo demás, en la PC", async () => {
  enCasa(".config/trama/maquinas-sudo.json", JSON.stringify({ local: {}, otra: { host: "otra.invalid" } }));
  nucleo.armarNucleo();
  const propio = enCasa("guiones/uno.sh", "#!/bin/sh\necho uno\n");
  const visible = enCasa("guiones/dos.sh", "#!/bin/sh\necho dos\n");
  const oculto = enCasa(".oculto-sudo/tres.sh", "#!/bin/sh\necho tres\n");
  const secreto = enCasa("guiones/.env", "CLAVE=inventada\n");
  const pedir = async (maquina: string) => {
    const antes = ((await enLaPc("sudo:pendientes")) as unknown[]).length;
    const fin = new Map(nucleo.manejadoresAnotados()).get("sudo:pedir")!({ local: "mcp" }, { comando: `sudo bash ${propio}`, maquina, lider: "l", motivo: "m" }) as Promise<unknown>;
    let pendientes: { id: string }[] = [];
    await esperarHasta(async () => (pendientes = (await enLaPc("sudo:pendientes")) as { id: string }[]).length > antes);
    return { id: pendientes.at(-1)!.id, fin };
  };
  const local = await pedir("local");
  // La casa de prueba está en /tmp: que conteste "temporal" (o los archivos) quiere decir que se miró.
  const miro = async (comando: string, id = local.id) => {
    const r = (await desdeElCelu("sudo:archivos", id, comando, "local")) as { error?: string };
    assert.notEqual(r.error, "en pc", comando);
    assert.notEqual(r.error, "sin mirar", comando);
  };
  await miro(`sudo bash ${propio}`);
  await miro(`sudo bash ${propio} --dry-run`);
  await miro(`sudo bash ${propio} && sudo bash ${visible}`);
  for (const nuevo of [oculto, secreto, path.join(casa, ".oculto-sudo", "no-esta.sh"), "/usr/local/sbin/no-esta.sh", `${casa}/guiones/../.oculto-sudo/tres.sh`])
    assert.deepEqual(await desdeElCelu("sudo:archivos", local.id, `sudo bash ${propio}; sudo bash ${nuevo}`, "local"), { error: "en pc" }, nuevo);
  // La ventana de la PC mira lo que edita, como siempre.
  assert.notEqual(((await enLaPc("sudo:archivos", local.id, `sudo bash ${oculto}`, "local")) as { error?: string }).error, "en pc");
  const otra = await pedir("otra");
  assert.deepEqual(await desdeElCelu("sudo:archivos", otra.id, `sudo bash ${visible}`, "otra"), { error: "en pc" });
  // Aprobar tampoco mira (en la otra máquina, que no existe: nada llega a probar la contraseña).
  assert.deepEqual(await desdeElCelu("sudo:aprobar", otra.id, `sudo bash /usr/local/sbin/no-esta.sh`, "inventada", { host: "otra.invalid" }), { error: "en pc" });
  await enLaPc("sudo:rechazar", local.id);
  await enLaPc("sudo:rechazar", otra.id);
  await Promise.all([local.fin, otra.fin]);
});

test("archivo:ver e imagen:leer desde lejos: afuera de la zona no dicen si algo figura como clave", async () => {
  nucleo.armarNucleo();
  const clave = enCasa(".ssh/inventada.txt", "inventado\n");
  const imagen = enCasa(".ssh/inventada.png", Buffer.from("89504e470d0a1a0a0000000d49484452", "hex"));
  assert.deepEqual(await desdeElCelu("archivo:ver", clave), { tipo: "enPc" });
  assert.deepEqual(await desdeElCelu("imagen:leer", imagen), { enPc: true });
  // Adentro de la zona y en la PC, una clave sigue sin mostrarse.
  const adentro = enCasa("visible/.env", "CLAVE=inventada\n");
  assert.equal(await desdeElCelu("archivo:ver", adentro), null);
  assert.equal(await enLaPc("archivo:ver", clave), null);
  assert.equal(await enLaPc("imagen:leer", imagen), null);
});

test("contexto:previa y contexto:desglose desde lejos: un @archivo de afuera no se lee", async () => {
  nucleo.armarNucleo();
  enCasa(".oculto-contexto.md", "x".repeat(7000));
  const memoria = enCasa("CLAUDE.md", "@.oculto-contexto.md\n");
  enCasa(".config/trama/prompt-base.json", JSON.stringify({ version: 1, bases: { "2.1.287": { version: "2.1.287", partes: ["base"], herramientas: [], diferidas: [], capturadoEn: 1 } } }));
  const sid = "22222222-2222-2222-2222-222222222222";
  const linea = { type: "assistant", uuid: "u1", sessionId: sid, cwd: casa, message: { id: "m1", role: "assistant", model: "claude-sonnet-5-5", content: [{ type: "text", text: "hola" }], usage: { input_tokens: 90000, output_tokens: 1 } } };
  mkdirSync(path.join(process.env.CLAUDE_CONFIG_DIR!, "projects", "casa"), { recursive: true });
  writeFileSync(path.join(process.env.CLAUDE_CONFIG_DIR!, "projects", "casa", `${sid}.jsonl`), JSON.stringify(linea) + "\n");
  type D = { memoria: { ruta: string; tokens: number }[] };
  const tokens = (d: D) => d.memoria.find((m) => m.ruta === memoria)!.tokens;
  const previa = async (p: unknown) => tokens(((await p) as { desglose: D }).desglose);
  const pedido = { tipo: "lider", modelo: "sonnet" };
  assert.ok((await previa(enLaPc("contexto:previa", pedido))) > 1000);
  assert.ok((await previa(desdeElCelu("contexto:previa", pedido))) < 100);
  assert.ok(tokens((await enLaPc("contexto:desglose", { lider: sid })) as D) > 1000);
  assert.ok(tokens((await desdeElCelu("contexto:desglose", { lider: sid })) as D) < 100);
});

test("orquestacion: estado sólo lee y devuelve señales y reglas; guardarlas vale desde la PC y el celular", async () => {
  const skillPropia = path.join(casa, ".claude", "skills", "mi-orquestar");
  mkdirSync(skillPropia, { recursive: true });
  writeFileSync(path.join(skillPropia, "SKILL.md"), "---\nname: mi-orquestar\ndescription: Repartir en subagentes\n---\nSECRETO\n");
  const reglas = path.join(casa, ".config", "trama", "reglas-lider.json");
  const antesLocal = process.env.TRAMA_LOCAL;
  delete process.env.TRAMA_LOCAL;
  try {
    const estado = (await nucleo.llamarLocal("orquestacion:estado", [], "prueba", "ventana")) as any;
    assert.deepEqual(estado.reglas.map((r: any) => r.id), ["cache", "avances"]);
    assert.ok(!JSON.stringify(estado.detectada).includes("SECRETO"));
    assert.equal(existsSync(reglas), false, "leer no escribe");
    const cambio = { mias: [{ id: "una", titulo: "Una", texto: "Hablá en verso", activa: true }] };
    // Sin lo que se veía, por red no se sabe qué se tocó: no se escribe.
    await assert.rejects(nucleo.llamarRemoto("orquestacion:reglas", [cambio], "cel"), /main\.modelosForma/);
    assert.equal(existsSync(reglas), false);
    const despues = (await nucleo.llamarRemoto("orquestacion:reglas", [cambio, estado.reglas], "cel")) as any;
    const { celular, ...sumada } = despues.reglas.at(-1);
    assert.deepEqual(sumada, { id: "una", titulo: "Una", texto: "Hablá en verso", activa: true, mia: true });
    assert.ok(Date.parse(celular), "queda marcada como cambiada desde el celular");
  } finally {
    if (antesLocal !== undefined) process.env.TRAMA_LOCAL = antesLocal;
    rmSync(reglas, { force: true });
    rmSync(skillPropia, { recursive: true, force: true });
  }
});

test("lider:marcas devuelve mensajes y decisiones con botones (también desde el celular)", async () => {
  nucleo.armarNucleo();
  const sid = "33333333-3333-3333-3333-333333333333";
  const dir = path.join(process.env.CLAUDE_CONFIG_DIR!, "projects", "marcas");
  mkdirSync(dir, { recursive: true });
  const lineas = [
    { type: "user", uuid: "u1", sessionId: sid, cwd: casa, timestamp: "2026-12-20T12:00:00.000Z", message: { role: "user", content: "Armame la portada" } },
    {
      type: "assistant",
      uuid: "u2",
      sessionId: sid,
      cwd: casa,
      timestamp: "2026-12-20T12:01:00.000Z",
      message: {
        id: "m1",
        role: "assistant",
        model: "claude-opus-5-6",
        content: [
          {
            type: "tool_use",
            id: "toolu_m1",
            name: "AskUserQuestion",
            input: {
              questions: [
                {
                  question: "¿Qué portada va?",
                  header: "Portada",
                  multiSelect: false,
                  options: [
                    { label: "La azul (Recommended)", description: "Arriba" },
                    { label: "La verde", description: "Centro" },
                  ],
                },
              ],
            },
          },
        ],
      },
    },
    {
      type: "user",
      uuid: "u3",
      sessionId: sid,
      cwd: casa,
      timestamp: "2026-12-20T12:02:00.000Z",
      message: {
        role: "user",
        content: [{ type: "tool_result", tool_use_id: "toolu_m1", content: 'The user answered: "¿Qué portada va?"="La azul (Recommended)". Read the answers carefully.' }],
      },
    },
    { type: "user", uuid: "u4", sessionId: sid, cwd: casa, timestamp: "2026-12-20T12:03:00.000Z", message: { role: "user", content: "Seguí con la galería" } },
  ];
  writeFileSync(path.join(dir, `${sid}.jsonl`), lineas.map((l) => JSON.stringify(l)).join("\n") + "\n");
  const r = (await desdeElCelu("lider:marcas", { sid })) as { mensajes: { texto: string }[]; decisiones: { pregunta: string; elegida: string | null; estado: string }[] };
  assert.deepEqual(r.mensajes.map((m) => m.texto), ["Armame la portada", "Seguí con la galería"]);
  assert.deepEqual(r.decisiones.map((d) => [d.pregunta, d.elegida, d.estado]), [["¿Qué portada va?", "La azul", "elegida"]]);
});
