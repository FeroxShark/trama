import assert from "node:assert/strict";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { crearBloqueo } from "../electron/privado/bloqueo.ts";
import { ErrorBoveda, type Sesion } from "../electron/privado/boveda.ts";
import { alPedirBloqueo, pedirBloqueo, privadoAbierta } from "../electron/privado/estado.ts";
import { crearManejadores, type Deps } from "../electron/privado/manejadores.ts";
import { mostrar as mostrarReal, ocultar as ocultarReal } from "../electron/privado/pantalla.ts";
import type { Deps as DepsSesion } from "../electron/privado/sesion.ts";
import { UNIT_QWEN4_SC } from "../electron/cli/pa/otros-motores.ts";
import { depsModeloDeVerdad, modeloPrivado, pararModeloPrivado, QWEN4_SC } from "../electron/privado-modelo.ts";
import { esperarHasta } from "./esperar.ts";

const frase = "frase de ejemplo";
const id = "01234567-89ab-4def-8123-456789abcdef";
const ok = { ok: true };
const falta = { ok: false, error: "falta" };
const cerrada = { ok: false, error: "cerrada" };
const porDefecto = { bloqueoMin: 15, pantallaNegra: true, local: null };

function preparar(t: TestContext, personalizar?: (deps: Deps & { partes: NonNullable<Deps["partes"]> }) => void) {
  const raiz = mkdtempSync(join(tmpdir(), "privado-manejadores-"));
  const adjuntos = join(raiz, "estado", "adjuntos");
  mkdirSync(adjuntos, { recursive: true });
  const llamadas: unknown[] = [];
  const alCerrar: Parameters<Sesion["alCerrar"]>[0][] = [];
  let creada = false;
  let lider!: DepsSesion;
  const chat = { id, titulo: "", proyecto: "general", creado: 1, tocado: 1, turnos: 0 };
  const items = [{ t: "yo" as const, texto: "mensaje", ts: 1 }];
  const sesion: Sesion = {
    raiz, montaje: raiz, pidGuardian: 123, resolv: "/run/prueba/resolv.conf",
    async cerrar() { llamadas.push(["bóveda", privadoAbierta()]); },
    alCerrar(fn) { alCerrar.push(fn); },
  };
  const deps: Deps & { partes: NonNullable<Deps["partes"]> } = {
    sitio: { base: raiz, runtime: raiz, nodo: "nodo", guion: "guion", host: "127.0.0.1", puerto: 1234 },
    rutaAjustes: join(raiz, "ajustes.json"), uid: 1000, gid: 1000, claude: "binario", sistema: [],
    async modelo(local) {
      llamadas.push(["modelo", local]);
      return { url: "http://127.0.0.1:1234", ctx: 1, modelo: "local", effort: "bajo" };
    },
    pantalla: {
      async mostrar(negra) {
        llamadas.push(["mostrar", negra, privadoAbierta()]);
        return negra ? "negro" : "sin-soporte";
      },
      async ocultar() { llamadas.push(["ocultar", privadoAbierta()]); },
    },
    emitir(e) { llamadas.push([e, privadoAbierta()]); },
    partes: {
      disponible: () => ({ ok: true }), existe: () => creada,
      async crear() { creada = true; return { claveRescate: "rescate de prueba" }; },
      async abrir() { return sesion; },
      async cambiarFrase(_sitio, vieja, nueva) { llamadas.push(["cambiar", vieja, nueva]); },
      crearPrivado(d) {
        lider = d;
        return {
          listar: () => ({ v: 1, proyectos: ["general"], chats: [chat] }),
          crearProyecto(nombre) { llamadas.push(["proyecto", nombre]); },
          nuevo(proyecto, arnes) { llamadas.push(arnes ? ["nuevo", proyecto, arnes] : ["nuevo", proyecto]); return { id }; },
          historial: () => items,
          pedidos: () => [],
          consultas: () => [],
          cambiarModo(id, modo) { llamadas.push(["modo", id, modo]); },
          cambiarEffort(id, effort) { llamadas.push(["effort", id, effort]); },
          responder(id, pedido, r) { llamadas.push(["permiso", id, pedido, r]); },
          async enviar(id, texto) { llamadas.push(["enviar", id, texto]); d.alTurno(true); },
          parar(id) { llamadas.push(["parar", id]); },
          async borrar(id) { llamadas.push(["borrar", id]); },
          ocupado: () => false,
          async cerrar() { llamadas.push(["líder", privadoAbierta()]); },
        };
      },
      crearBloqueo: (cfg) => ({ ...crearBloqueo(cfg), tocar() { llamadas.push("tocar"); } }),
    },
  };
  personalizar?.(deps);
  const m = crearManejadores(deps);
  t.after(async () => {
    await m["privado:bloquear"]();
    alPedirBloqueo(null);
    rmSync(raiz, { recursive: true, force: true });
  });
  return { m, deps, raiz, adjuntos, llamadas, alCerrar, chat, items, lider: () => lider };
}

test("estado, creación y apertura con los ajustes guardados", async (t) => {
  const { m, llamadas, lider } = preparar(t);
  assert.deepEqual(m["privado:estado"](), {
    disponible: true, falta: [], existe: false, abierta: false, pantalla: null, bloqueoMin: 15,
  });
  assert.deepEqual(await m["privado:crear"]("corta"), { ok: false, error: "frase" });
  assert.deepEqual(await m["privado:crear"](frase + "\n"), { ok: false, error: "frase" });
  assert.deepEqual(await m["privado:crear"](frase), { ok: true, claveRescate: "rescate de prueba" });
  assert.deepEqual(await m["privado:ajustar"]({ bloqueoMin: 9, pantallaNegra: false, local: "equipo" }), ok);
  assert.deepEqual(await m["privado:abrir"](frase), { ok: true, pantalla: "sin-soporte" });
  assert.deepEqual(m["privado:estado"](), {
    disponible: true, falta: [], existe: true, abierta: true, pantalla: "sin-soporte", bloqueoMin: 9,
  });
  // Al abrir ya se precarga el modelo elegido, y la vista se entera al empezar y al terminar la carga.
  const carga = (estado: string, i: number) => [{ tipo: "modelo", estado, desde: (llamadas[i] as [{ desde: number }])[0].desde }, true];
  await esperarHasta(() => llamadas.length === 4);
  assert.deepEqual(llamadas, [["mostrar", false, true], carga("cargando", 1), ["modelo", "equipo"], carga("listo", 3)]);
  llamadas.length = 0;
  await lider().modelo();
  assert.deepEqual(llamadas, [carga("cargando", 0), ["modelo", "equipo"], carga("listo", 2)]);
  assert.deepEqual(await m["privado:cambiarFrase"](frase, "otra frase válida"), { ok: false, error: "abierta" });
  await m["privado:bloquear"]();
  assert.deepEqual(await m["privado:cambiarFrase"](frase, "otra frase válida"), ok);
});

test("modelo-info lleva a la consulta la carga, el fallo, el contexto y lo usado del chat", async (t) => {
  const consultas: unknown[] = [];
  let soltar!: () => void;
  let fallar = false;
  const { m, lider } = preparar(t, (deps) => {
    deps.modelo = async () => {
      await new Promise<void>((resolver) => { soltar = resolver; });
      if (fallar) throw new Error();
      return { url: "http://127.0.0.1:1234", ctx: 4096, modelo: "local", effort: "bajo" };
    };
    deps.modeloInfo = async (c) => {
      consultas.push(c);
      return { opciones: [], elegido: c.local, nombre: null, estado: "apagado", ctx: c.ctxConocido, usados: c.usados };
    };
  });
  const base = { local: null, cargando: false, error: false, ctxConocido: null, usados: null };
  await m["privado:modelo-info"](id);
  assert.deepEqual(consultas.at(-1), base);
  await m["privado:abrir"](frase);
  const carga = lider().modelo();
  await m["privado:modelo-info"]("no es un chat");
  assert.deepEqual(consultas.at(-1), { ...base, cargando: true });
  soltar();
  await carga;
  await m["privado:modelo-info"](id);
  assert.deepEqual(consultas.at(-1), { ...base, ctxConocido: 4096 });
  fallar = true;
  const otra = lider().modelo();
  soltar();
  await assert.rejects(otra);
  await m["privado:modelo-info"]();
  assert.deepEqual(consultas.at(-1), { ...base, ctxConocido: 4096, error: true });
  // Cambiar de modelo olvida el fallo y el contexto del anterior.
  await m["privado:ajustar"]({ local: "otro" });
  await m["privado:modelo-info"]();
  assert.deepEqual(consultas.at(-1), { ...base, local: "otro" });
});

test("un error de frase no deja recursos abiertos", async (t) => {
  const { m, llamadas } = preparar(t, ({ partes }) => {
    partes.abrir = async () => { throw new ErrorBoveda("frase"); };
  });
  assert.deepEqual(await m["privado:abrir"](frase), { ok: false, error: "frase" });
  assert.equal(privadoAbierta(), false);
  assert.deepEqual(llamadas, []);
});

test("si la protección falla se deshace la apertura y se puede volver a abrir", async (t) => {
  let primerIntento = true;
  const { m, llamadas } = preparar(t, ({ pantalla }) => {
    pantalla.mostrar = async () => {
      if (primerIntento) {
        primerIntento = false;
        throw new Error("detalle interno");
      }
      return "negro";
    };
  });
  assert.deepEqual(await m["privado:abrir"](frase), falta);
  assert.deepEqual(llamadas, [["bóveda", true], ["ocultar", true]]);
  assert.equal(privadoAbierta(), false);
  assert.deepEqual(await m["privado:abrir"](frase), { ok: true, pantalla: "negro" });
});

test("dos pedidos comparten el cierre y un fallo no corta los pasos siguientes", async (t) => {
  const { m, llamadas } = preparar(t, (deps) => {
    const emitir = deps.emitir;
    deps.emitir = (e) => {
      emitir(e);
      throw new Error("detalle interno");
    };
  });
  await m["privado:abrir"](frase);
  await esperarHasta(() => llamadas.some((l) => (l as [{ estado?: string }])[0]?.estado === "listo"));
  llamadas.length = 0;
  assert.deepEqual(await Promise.all([m["privado:bloquear"](), m["privado:bloquear"]()]), [falta, falta]);
  assert.deepEqual(llamadas, [
    [{ tipo: "bloqueada", motivo: "pedido" }, true], ["líder", true], ["bóveda", true], ["ocultar", true],
  ]);
  assert.equal(privadoAbierta(), false);
  assert.deepEqual(await m["privado:enviar"](id, "hola"), cerrada);
  assert.deepEqual(await m["privado:bloquear"](), ok);
});

test("si muere la bóveda se avisa el motivo y se completa el cierre", async (t) => {
  const { m, llamadas, alCerrar } = preparar(t);
  await m["privado:abrir"](frase);
  llamadas.length = 0;
  alCerrar.push(() => { llamadas.push("aviso al líder"); });
  for (const avisar of alCerrar) avisar("murio");
  await m["privado:bloquear"]();
  assert.deepEqual(llamadas, [
    [{ tipo: "bloqueada", motivo: "murio" }, true], "aviso al líder", ["líder", true], ["bóveda", true], ["ocultar", true],
  ]);
  assert.equal(privadoAbierta(), false);
});

test("un pedido durante la apertura impide que quede una sesión abierta", async (t) => {
  const { promise, resolve } = Promise.withResolvers<"negro">();
  const { promise: mostrando, resolve: avisarPantalla } = Promise.withResolvers<void>();
  const { m, llamadas } = preparar(t, ({ pantalla }) => {
    pantalla.mostrar = () => {
      avisarPantalla();
      return promise;
    };
  });
  const apertura = m["privado:abrir"](frase);
  await mostrando;
  const cierre = m["privado:bloquear"]();
  resolve("negro");
  assert.deepEqual(await apertura, cerrada);
  assert.deepEqual(await cierre, ok);
  assert.deepEqual(llamadas, [[{ tipo: "bloqueada", motivo: "pedido" }, true], ["bóveda", true], ["ocultar", true]]);
  assert.equal(privadoAbierta(), false);
});

test("cada canal de chat toca el reloj y conserva los datos y códigos permitidos", async (t) => {
  const { m, llamadas, chat, items } = preparar(t, ({ partes }) => {
    const crear = partes.crearPrivado;
    partes.crearPrivado = (d) => {
      const privado = crear(d);
      privado.borrar = async () => { throw { codigo: "ocupado" }; };
      privado.parar = () => { throw { codigo: "/ruta/interna" }; };
      return privado;
    };
  });
  await m["privado:abrir"](frase);
  llamadas.length = 0;
  assert.deepEqual(m["privado:listar"](), { ok: true, proyectos: ["general"], chats: [chat] });
  assert.deepEqual(m["privado:crearProyecto"]("otro"), ok);
  assert.deepEqual(m["privado:nuevo"]("general"), { ok: true, id });
  assert.deepEqual(m["privado:historial"](id), { ok: true, items, pedidos: [], consultas: [] });
  assert.deepEqual(m["privado:modo"](id, "plan"), ok);
  assert.deepEqual(m["privado:effort"](id, "high"), ok);
  assert.deepEqual(m["privado:permiso"](id, "p1", { ok: true, respuestas: { a: "b" }, otra: 1 }), ok);
  assert.deepEqual(llamadas.filter((x) => Array.isArray(x) && x[0] === "permiso"), [["permiso", id, "p1", { ok: true, mensaje: undefined, respuestas: { a: "b" } }]]);
  assert.deepEqual(await m["privado:enviar"](id, "hola"), ok);
  assert.deepEqual(m["privado:parar"](id), falta);
  assert.deepEqual(await m["privado:borrar"](id), { ok: false, error: "ocupado" });
  assert.deepEqual(m["privado:tocar"](), ok);
  assert.equal(llamadas.filter((llamada) => llamada === "tocar").length, 11);
});

test("privado:nuevo sólo acepta elegir el arnés, y el lanzamiento recibe lo de dsh", async (t) => {
  const dsh = () => ({ paquete: "/x/node_modules/@deepseek-ai/dsh", dist: "/x/dist-electron" });
  const { m, llamadas, lider } = preparar(t, (deps) => { deps.dsh = dsh; });
  await m["privado:abrir"](frase);
  assert.equal(lider().dsh, dsh);
  llamadas.length = 0;
  assert.deepEqual(m["privado:nuevo"]("general", { arnes: "dsh" }), { ok: true, id });
  for (const opciones of [null, "dsh", [], { arnes: "dsh", nube: true }, { modelo: "x" }])
    assert.deepEqual(m["privado:nuevo"]("general", opciones), falta, JSON.stringify(opciones));
  assert.deepEqual(llamadas.filter((x) => Array.isArray(x) && x[0] === "nuevo"), [["nuevo", "general", "dsh"]]);
});

test("sin dsh o sin node, el envío responde sin-dsh con el motivo", async (t) => {
  let motivo: unknown = "node";
  const { m } = preparar(t, (deps) => {
    const crear = deps.partes!.crearPrivado;
    deps.partes!.crearPrivado = (d) => ({
      ...crear(d),
      async enviar() { throw Object.assign(new Error("sin-dsh"), { codigo: "sin-dsh", motivo }); },
    });
  });
  await m["privado:abrir"](frase);
  assert.deepEqual(await m["privado:enviar"](id, "hola"), { ok: false, error: "sin-dsh", motivo: "node" });
  motivo = "/ruta/del/host";
  assert.deepEqual(await m["privado:enviar"](id, "hola"), { ok: false, error: "sin-dsh" });
});

test("adjuntos bajo la raíz, nombres acotados y colisiones sin pisar archivos", async (t) => {
  const { m, adjuntos } = preparar(t);
  await m["privado:abrir"](frase);
  const guardar = (nombre: string, datos = Uint8Array.of(1, 2)) => m["privado:adjuntar"](id, nombre, datos);
  for (const [entrada, salida] of [
    ["../../x", "x"], ["/etc/passwd", "passwd"], [".oculto", "_oculto"],
    ["a".repeat(300), "a".repeat(100)], ["x", "x-2"], ["a".repeat(300), "a".repeat(98) + "-2"],
    ["C:\\origen\\fóto@.png", "fóto_.png"],
  ]) {
    assert.deepEqual(await guardar(entrada), { ok: true, ruta: `/boveda/estado/adjuntos/${id}/${salida}` });
    const archivo = join(adjuntos, id, salida);
    assert.deepEqual([...readFileSync(archivo)], [1, 2]);
    if (process.platform !== "win32") assert.equal(lstatSync(archivo).mode & 0o777, 0o600);
  }
  if (process.platform !== "win32") assert.equal(lstatSync(join(adjuntos, id)).mode & 0o777, 0o700);
  assert.deepEqual(await guardar("grande", new Uint8Array(50 * 1024 * 1024 + 1)), falta);
  assert.deepEqual(
    await Promise.all([guardar("simultáneo"), guardar("simultáneo")]).then((rs) => rs.map((r) => r.ok && r.ruta).sort()),
    [`/boveda/estado/adjuntos/${id}/simultáneo`, `/boveda/estado/adjuntos/${id}/simultáneo-2`],
  );
});

test("adjuntar no sigue enlaces en el directorio ni en el archivo", { skip: process.platform === "win32" }, async (t) => {
  const { m, raiz, adjuntos } = preparar(t);
  await m["privado:abrir"](frase);
  const afuera = join(raiz, "afuera");
  mkdirSync(afuera);
  const trampa = join(adjuntos, id);
  symlinkSync(afuera, trampa);
  assert.deepEqual(await m["privado:adjuntar"](id, "x", Uint8Array.of(1)), { ok: true, ruta: `/boveda/estado/adjuntos/${id}/x` });
  assert.deepEqual(readdirSync(afuera), []);
  assert.equal(lstatSync(trampa).isDirectory(), true);
  rmSync(join(trampa, "x"));
  const destino = join(afuera, "destino");
  symlinkSync(destino, join(trampa, "x"));
  assert.deepEqual(await m["privado:adjuntar"](id, "x", Uint8Array.of(2)), {
    ok: true, ruta: `/boveda/estado/adjuntos/${id}/x-2`,
  });
  assert.deepEqual(readdirSync(afuera), []);
});

test("los argumentos inválidos devuelven falta", async (t) => {
  const { m } = preparar(t);
  await m["privado:abrir"](frase);
  const errores = await Promise.all([
    m["privado:crear"](null), m["privado:abrir"](123), m["privado:crearProyecto"]({}),
    m["privado:nuevo"]([]), m["privado:historial"](false), m["privado:enviar"](id, {}),
    m["privado:enviar"](17, "hola"), m["privado:enviar"](id, ""), m["privado:enviar"](id, "x".repeat(400_001)),
    m["privado:parar"]("no-es-uuid"), m["privado:borrar"](null),
    m["privado:adjuntar"](id, 12, Uint8Array.of(1)), m["privado:adjuntar"](false, "x", Uint8Array.of(1)),
    m["privado:adjuntar"](id, "x", [1]), m["privado:ajustar"]([]), m["privado:ajustar"]({ bloqueoMin: "5" }),
    m["privado:vista"]("si"), m["privado:vista"](false, "si"),
    m["privado:cambiarFrase"]({}, frase), m["privado:cambiarFrase"](frase, null),
    m["privado:modo"](id, 1), m["privado:modo"]("x", "plan"), m["privado:effort"](id, null),
    m["privado:permiso"](id, 1, { ok: true }), m["privado:permiso"](id, "p", null), m["privado:permiso"](id, "p", { ok: "si" }),
    m["privado:permiso"](id, "p", { ok: false, mensaje: 2 }),
    m["privado:consulta-responder"](id, 1, { ok: false }), m["privado:consulta-responder"](id, "c", { ok: true }),
    m["privado:consulta-responder"](id, "c", { ok: true, texto: 2, modelo: "sonnet" }), m["privado:consulta-responder"](id, "c", null),
    m["privado:consultas-ajustar"]({ activa: "si" }), m["privado:consultas-ajustar"]({ prohibidas: "x" }), m["privado:consultas-ajustar"](null),
  ]);
  for (const error of errores) assert.deepEqual(error, falta);
});

test("ajustes usan defectos y recortan los minutos al guardar sólo las claves conocidas", async (t) => {
  const { m, deps } = preparar(t);
  assert.deepEqual(m["privado:ajustes"](), porDefecto);
  assert.deepEqual(await m["privado:ajustar"]({ bloqueoMin: 999, pantallaNegra: false, local: "local", otra: 1 }), ok);
  assert.deepEqual(JSON.parse(readFileSync(deps.rutaAjustes, "utf8")), { bloqueoMin: 120, pantallaNegra: false, local: "local" });
  assert.deepEqual(await m["privado:ajustar"]({ bloqueoMin: -1 }), ok);
  // Un parcial deja lo guardado en las claves que no vinieron: el minuto recorta, lo demás sigue como estaba.
  assert.deepEqual(m["privado:ajustes"](), { bloqueoMin: 1, pantallaNegra: false, local: "local" });
  writeFileSync(deps.rutaAjustes, '{"bloqueoMin":0,"pantallaNegra":"no","local":[]}');
  assert.deepEqual(m["privado:ajustes"](), porDefecto);
  writeFileSync(deps.rutaAjustes, "{");
  assert.deepEqual(m["privado:ajustes"](), porDefecto);
});

test("ajustar con un parcial cambia sólo esa clave y conserva lo guardado", async (t) => {
  const { m, deps } = preparar(t);
  assert.deepEqual(await m["privado:ajustar"]({ pantallaNegra: false, local: "equipo" }), ok);
  assert.deepEqual(await m["privado:ajustar"]({ bloqueoMin: 30 }), ok);
  const esperado = { bloqueoMin: 30, pantallaNegra: false, local: "equipo" };
  assert.deepEqual(m["privado:ajustes"](), esperado);
  assert.deepEqual(JSON.parse(readFileSync(deps.rutaAjustes, "utf8")), esperado);
});

test("pedir bloqueo sin turno, al terminarlo o al alcanzar el tope", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  for (const caso of ["libre", "terminado", "tope"]) {
    await t.test(caso, async (sub) => {
      const cortes: string[] = [];
      const { m, llamadas, lider } = preparar(sub, ({ partes }) => {
        partes.crearBloqueo = crearBloqueo;
        const crear = partes.crearPrivado;
        partes.crearPrivado = (d) => ({ ...crear(d), cortarPorTope(texto) { cortes.push(texto(true), texto(false)); } });
      });
      await m["privado:abrir"](frase);
      if (caso !== "libre") await m["privado:enviar"](id, "hola");
      llamadas.length = 0;
      if (caso === "libre") assert.deepEqual(m.pedirBloqueo("ventana"), ok);
      else pedirBloqueo("ventana");
      if (caso !== "libre") {
        t.mock.timers.tick(30 * 60_000 - 1);
        assert.equal(privadoAbierta(), true);
        assert.deepEqual(llamadas, []);
        if (caso === "terminado") lider().alTurno(false);
        else t.mock.timers.tick(1);
      }
      await m["privado:bloquear"]();
      assert.deepEqual(llamadas[0], [{ tipo: "bloqueada", motivo: caso === "tope" ? "tope" : "ventana" }, true]);
      // Sólo el corte por tope deja en el chat por qué se cortó.
      assert.equal(cortes.length, caso === "tope" ? 2 : 0);
      if (caso === "tope") assert.match(cortes[0]!, /esperando tu respuesta/);
      assert.equal(privadoAbierta(), false);
    });
  }
});

test("privado:enviar propaga los códigos de error del modelo (gpu-ocupada, arranque, espera)", async (t) => {
  for (const codigo of ["gpu-ocupada", "arranque", "espera"] as const) {
    await t.test(codigo, async (sub) => {
      const { m } = preparar(sub, ({ partes }) => {
        const crear = partes.crearPrivado;
        partes.crearPrivado = (d) => ({
          ...crear(d),
          async enviar() { throw Object.assign(new Error(codigo), { codigo }); },
        });
      });
      await m["privado:abrir"](frase);
      assert.deepEqual(await m["privado:enviar"](id, "hola"), { ok: false, error: codigo });
      await m["privado:bloquear"]();
    });
  }
});

test("abierta, revisa la pantalla con el reloj y al pedirlo, avisa sólo los cambios y para al bloquear", async (t) => {
  let ahora: "negro" | "moonlight" = "moonlight";
  let reloj: (() => void) | undefined;
  let periodo = 0;
  const { m, llamadas } = preparar(t, (deps) => {
    deps.pantalla.mostrar = async (negra) => {
      llamadas.push(["mostrar", negra]);
      return ahora;
    };
    deps.cada = (fn, ms) => {
      reloj = fn;
      periodo = ms;
      return () => { llamadas.push("reloj parado"); };
    };
  });
  await m.revisarPantalla();
  assert.deepEqual(llamadas, []);
  assert.deepEqual(await m["privado:abrir"](frase), { ok: true, pantalla: "moonlight" });
  assert.equal(periodo, 15_000);
  llamadas.length = 0;
  reloj!();
  await m.revisarPantalla();
  assert.deepEqual(llamadas, [["mostrar", true]]);
  ahora = "negro";
  llamadas.length = 0;
  await m.revisarPantalla();
  assert.deepEqual(llamadas, [["mostrar", true], [{ tipo: "pantalla", pantalla: "negro" }, true]]);
  assert.equal((m["privado:estado"]() as { pantalla: string }).pantalla, "negro");
  llamadas.length = 0;
  await m["privado:bloquear"]();
  assert.ok(llamadas.includes("reloj parado"));
  llamadas.length = 0;
  reloj!();
  await m.revisarPantalla();
  assert.deepEqual(llamadas, []);
});

test("bloquear con una revisión a medias espera a que termine antes de ocultar y no avisa", async (t) => {
  const { promise, resolve } = Promise.withResolvers<"moonlight">();
  const { promise: revisando, resolve: avisar } = Promise.withResolvers<void>();
  let abierta = false;
  const { m, llamadas } = preparar(t, ({ pantalla }) => {
    pantalla.mostrar = async () => {
      if (!abierta) return "negro";
      avisar();
      const r = await promise;
      llamadas.push("revisada");
      return r;
    };
  });
  await m["privado:abrir"](frase);
  abierta = true;
  llamadas.length = 0;
  const revision = m.revisarPantalla();
  await revisando;
  const cierre = m["privado:bloquear"]();
  // El cierre avanza todo lo que puede con la revisión todavía colgada.
  await new Promise(setImmediate);
  assert.ok(!llamadas.some((x) => Array.isArray(x) && x[0] === "ocultar"));
  resolve("moonlight");
  await Promise.all([revision, cierre]);
  assert.deepEqual(llamadas, [
    [{ tipo: "bloqueada", motivo: "pedido" }, true], ["líder", true], ["bóveda", true], "revisada", ["ocultar", true],
  ]);
});

test("privado:vista oculta, limpia selección según pedido, frena revisiones y vuelve a mostrar", async (t) => {
  let reloj: (() => void) | undefined;
  let limpiezas = 0;
  const { m, llamadas } = preparar(t, (deps) => {
    deps.limpiarSeleccion = () => {
      limpiezas++;
      llamadas.push("limpiarSeleccion");
    };
    deps.cada = (fn) => {
      reloj = fn;
      return () => {};
    };
  });
  // Con la bóveda cerrada, vista(true) no toca pantalla y vista(false, true) igual limpia PRIMARY.
  assert.deepEqual(await m["privado:vista"](true), { ok: true, pantalla: null });
  assert.deepEqual(llamadas, []);
  assert.deepEqual(await m["privado:vista"](false, true), { ok: true, pantalla: null });
  assert.equal(limpiezas, 1);

  assert.deepEqual(await m["privado:abrir"](frase), { ok: true, pantalla: "negro" });
  llamadas.length = 0;
  limpiezas = 0;

  // Al salir sin selección: oculta pantalla y no limpia PRIMARY; la bóveda sigue abierta.
  assert.deepEqual(await m["privado:vista"](false, false), { ok: true, pantalla: null });
  assert.deepEqual(llamadas, [["ocultar", true]]);
  assert.equal(limpiezas, 0);
  assert.equal(privadoAbierta(), true);
  assert.equal((m["privado:estado"]() as { abierta: boolean; pantalla: string | null }).abierta, true);
  assert.equal((m["privado:estado"]() as { abierta: boolean; pantalla: string | null }).pantalla, null);

  // Con la vista oculta, ni el reloj de 15 s ni el foco reponen la bandera.
  llamadas.length = 0;
  reloj!();
  await m.revisarPantalla();
  assert.deepEqual(llamadas, []);

  // Al volver a la vista: espera pantalla.mostrar y devuelve la pantalla.
  assert.deepEqual(await m["privado:vista"](true), { ok: true, pantalla: "negro" });
  assert.deepEqual(llamadas, [["mostrar", true, true]]);
  assert.equal((m["privado:estado"]() as { pantalla: string | null }).pantalla, "negro");

  // Al salir con selección: oculta y limpia PRIMARY.
  llamadas.length = 0;
  assert.deepEqual(await m["privado:vista"](false, true), { ok: true, pantalla: null });
  assert.deepEqual(llamadas, [["ocultar", true], "limpiarSeleccion"]);

  // Cerrar la bóveda también limpia PRIMARY (y no vuelve a ocultar si ya estaba oculta).
  llamadas.length = 0;
  await m["privado:bloquear"]();
  assert.ok(!llamadas.some((x) => Array.isArray(x) && x[0] === "ocultar"));
  assert.ok(llamadas.includes("limpiarSeleccion"));
});

test("privado:vista(false) espera una revisión en curso antes de ocultar y no emite pantalla nueva", async (t) => {
  const { promise, resolve } = Promise.withResolvers<"moonlight">();
  const { promise: revisando, resolve: avisar } = Promise.withResolvers<void>();
  let abierta = false;
  const { m, llamadas } = preparar(t, (deps) => {
    deps.limpiarSeleccion = () => { llamadas.push("limpiarSeleccion"); };
    deps.pantalla.mostrar = async () => {
      if (!abierta) return "negro";
      avisar();
      const r = await promise;
      llamadas.push("revisada");
      return r;
    };
  });
  await m["privado:abrir"](frase);
  abierta = true;
  llamadas.length = 0;
  const rev = m.revisarPantalla();
  await revisando;
  const ocultar = m["privado:vista"](false, true);
  await new Promise(setImmediate);
  assert.ok(!llamadas.some((x) => Array.isArray(x) && x[0] === "ocultar"));
  resolve("moonlight");
  assert.deepEqual(await ocultar, { ok: true, pantalla: null });
  await rev;
  assert.deepEqual(llamadas, ["revisada", ["ocultar", true], "limpiarSeleccion"]);
});

test("con la bóveda abierta y otra vista en pantalla no existe la bandera privado-visible", async (t) => {
  let reloj: (() => void) | undefined;
  let limpiezas = 0;
  const { m, raiz } = preparar(t, (deps) => {
    const dp = { ejecutar: async () => "[]", runtime: deps.sitio.runtime, pid: process.pid, hyprland: false };
    deps.pantalla = {
      mostrar: (negra) => mostrarReal(dp, negra),
      ocultar: () => ocultarReal(dp),
    };
    deps.limpiarSeleccion = () => { limpiezas++; };
    deps.cada = (fn) => { reloj = fn; return () => {}; };
  });
  const bandera = join(raiz, "trama", "privado-visible");
  assert.equal(existsSync(bandera), false);
  await m["privado:abrir"](frase);
  assert.equal(existsSync(bandera), true);

  // Otro chat en pantalla con la bóveda todavía abierta: desaparece la bandera.
  await m["privado:vista"](false, false);
  assert.equal(privadoAbierta(), true);
  assert.equal(existsSync(bandera), false);

  // Ni el reloj de 15 s ni el foco la vuelven a crear.
  reloj!();
  await m.revisarPantalla();
  assert.equal(existsSync(bandera), false);

  // Al volver a Privado reaparece; al bloquear desaparece y limpia selección.
  assert.deepEqual(await m["privado:vista"](true), { ok: true, pantalla: "sin-soporte" });
  assert.equal(existsSync(bandera), true);
  await m["privado:bloquear"]();
  assert.equal(existsSync(bandera), false);
  assert.equal(limpiezas, 1);
});

test("privado:renombrar pasa el título a la sesión, devuelve el que quedó y rechaza argumentos inválidos", async (t) => {
  const pedidos: unknown[][] = [];
  const { m } = preparar(t, ({ partes }) => {
    const crear = partes.crearPrivado;
    partes.crearPrivado = (d) => {
      const privado = crear(d);
      privado.renombrar = (chat: string, titulo: string) => {
        pedidos.push([chat, titulo]);
        return titulo.trim();
      };
      return privado;
    };
  });
  await m["privado:abrir"](frase);
  assert.deepEqual(m["privado:renombrar"](id, " Facturas "), { ok: true, titulo: "Facturas" });
  assert.deepEqual(m["privado:renombrar"]("no-es-uuid", "x"), falta);
  assert.deepEqual(m["privado:renombrar"](id, 7), falta);
  assert.deepEqual(pedidos, [[id, " Facturas "]]);
});

test("la precarga y el primer mensaje esperan la misma carga, con desde cuándo", async (t) => {
  let pedidos = 0;
  const cargas: ((error?: Error) => void)[] = [];
  const eventos: { estado?: string; desde?: number }[] = [];
  const { m, lider } = preparar(t, (deps) => {
    deps.emitir = (e) => { if (e.tipo === "modelo") eventos.push(e); };
    deps.modelo = () => new Promise((ok, mal) => {
      pedidos++;
      cargas.push((error) => error ? mal(error) : ok({ url: "http://127.0.0.1:1234", ctx: 4096, modelo: "local", effort: "bajo" }));
    });
    deps.modeloInfo = async (c) => ({ opciones: [], elegido: null, nombre: null, estado: c.cargando ? "cargando" : c.error ? "error" : "listo", ctx: c.ctxConocido, usados: null });
  });
  t.after(() => m["privado:bloquear"]());
  assert.deepEqual(await m["privado:abrir"](frase), { ok: true, pantalla: "negro" });
  assert.equal(pedidos, 1);
  const { desde } = eventos[0]!;
  assert.equal(typeof desde, "number");
  const info = await m["privado:modelo-info"]() as { estado: string; desde?: number };
  assert.deepEqual([info.estado, info.desde], ["cargando", desde]);
  const delMensaje = lider().modelo();
  assert.equal(pedidos, 1);
  cargas[0]!();
  assert.equal((await delMensaje).ctx, 4096);
  assert.deepEqual(eventos.map((e) => e.estado), ["cargando", "listo"]);
  // Una precarga que falla queda como error y el mensaje siguiente vuelve a intentar.
  await m["privado:bloquear"]();
  eventos.length = 0;
  await m["privado:abrir"](frase);
  cargas[1]!(new Error("no arrancó"));
  await esperarHasta(() => eventos.length === 2);
  assert.deepEqual(eventos.map((e) => e.estado), ["cargando", "error"]);
  assert.equal((await m["privado:modelo-info"]() as { estado: string }).estado, "error");
  const otra = lider().modelo();
  assert.equal(pedidos, 3);
  cargas[2]!();
  await otra;
});

test("si precargar bajaría otro modelo, se carga recién con el primer mensaje", async (t) => {
  let cargas = 0;
  const preguntas: (string | null)[] = [];
  const { m, lider } = preparar(t, (deps) => {
    deps.precargar = async (local) => { preguntas.push(local); return false; };
    deps.modelo = async () => { cargas++; return { url: "http://127.0.0.1:1234", ctx: 4096, modelo: "local", effort: "bajo" }; };
  });
  t.after(() => m["privado:bloquear"]());
  await m["privado:abrir"](frase);
  await esperarHasta(() => preguntas.length === 1);
  await new Promise((ok) => setImmediate(ok));
  assert.equal(cargas, 0);
  await lider().modelo();
  assert.equal(cargas, 1);
});

test("al bloquear por cualquier motivo para la unit sólo si la arrancó Privado, sin esperar ni fallar", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  for (const caso of ["pedido", "inactividad", "tope", "oculta"] as const) {
    await t.test(caso, async (sub) => {
      const paradas: string[] = [];
      let soltarParada!: () => void;
      const cargado = Promise.withResolvers<void>();
      const { m, lider } = preparar(sub, (deps) => {
        deps.partes.crearBloqueo = crearBloqueo;
        deps.precargar = async () => caso === "pedido";
        deps.modelo = async (_local, alArrancar) => {
          alArrancar?.(UNIT_QWEN4_SC);
          cargado.resolve();
          return { url: "http://127.0.0.1:1234", ctx: 4096, modelo: "local", effort: "bajo" };
        };
        deps.pararModelo = (unit) => {
          paradas.push(unit);
          return new Promise<void>((_ok, mal) => {
            soltarParada = () => mal(new Error("fallo systemctl"));
          });
        };
      });
      await m["privado:abrir"](frase);
      if (caso === "pedido") {
        await cargado.promise;
        // Bloquear cierra sin esperar a que termine pararModelo, y un rechazo posterior no rompe nada.
        assert.deepEqual(await m["privado:bloquear"](), ok);
      } else {
        await lider().modelo();
        if (caso === "inactividad") {
          t.mock.timers.tick(15 * 60_000);
        } else if (caso === "tope") {
          await m["privado:enviar"](id, "hola");
          pedirBloqueo("oculta");
          t.mock.timers.tick(30 * 60_000);
        } else {
          pedirBloqueo("oculta");
        }
        await m["privado:bloquear"]();
      }
      assert.deepEqual(paradas, [UNIT_QWEN4_SC]);
      assert.equal(privadoAbierta(), false);
      soltarParada();
      await new Promise((ok) => setImmediate(ok));
    });
  }
});

test("si el modelo ya estaba activo (no avisó alArrancar), bloquear no llama a pararModelo", async (t) => {
  const paradas: string[] = [];
  const { m } = preparar(t, (deps) => {
    deps.pararModelo = (u) => { paradas.push(u); };
  });
  await m["privado:abrir"](frase);
  await new Promise((ok) => setImmediate(ok));
  assert.deepEqual(await m["privado:bloquear"](), ok);
  assert.deepEqual(paradas, []);
});

test("si se bloquea mientras la unit está arrancando, se para en cuanto termina de arrancar", async (t) => {
  const paradas: string[] = [];
  let avisarArranque!: (u: string) => void;
  let resolverModelo!: () => void;
  const { m } = preparar(t, (deps) => {
    deps.modelo = (_local, alArrancar) => new Promise((ok) => {
      avisarArranque = alArrancar!;
      resolverModelo = () => ok({ url: "http://127.0.0.1:1234", ctx: 4096, modelo: "local", effort: "bajo" });
    });
    deps.pararModelo = (u) => { paradas.push(u); };
  });
  await m["privado:abrir"](frase);
  assert.deepEqual(await m["privado:bloquear"](), ok);
  assert.deepEqual(paradas, []);
  avisarArranque(UNIT_QWEN4_SC);
  resolverModelo();
  await new Promise((ok) => setImmediate(ok));
  assert.deepEqual(paradas, [UNIT_QWEN4_SC]);
});

test("ciclo completo con systemctl falso: arrancada por Privado -> stop al bloquear; ya activa -> no stop", { skip: process.platform !== "linux" }, async (t) => {
  const qwenUrl = "http://127.0.0.1:1234";
  for (const yaActiva of [false, true]) {
    await t.test(yaActiva ? "ya activa" : "arrancada por Privado", async (sub) => {
      const home = mkdtempSync(join(tmpdir(), `privado-ciclo-unit-${yaActiva ? "activa" : "inactiva"}-`));
      sub.after(() => rmSync(home, { recursive: true, force: true }));
      const ruta = join(home, "modelos.json");
      writeFileSync(ruta, JSON.stringify({ version: 1, locales: [] }));
      const xdg = join(home, "config");
      mkdirSync(join(xdg, "systemd", "user"), { recursive: true });
      writeFileSync(join(xdg, "systemd", "user", UNIT_QWEN4_SC), "");
      const estadoArchivo = join(home, "estado");
      const llamadas = join(home, "llamadas");
      writeFileSync(estadoArchivo, yaActiva ? "active\n" : "inactive\n");
      writeFileSync(llamadas, "");
      writeFileSync(join(home, "modo"), '#!/bin/sh\nprintf \'{"modos":[{"id":"rendimiento","gaming":{"activo":false}}]}\'\n', { mode: 0o700 });
      writeFileSync(join(home, "systemctl"), [
        "#!/bin/sh",
        'printf "%s\\n" "$*" >> "$LLAMADAS"',
        'case "$2" in',
        '  is-active)',
        '    st=inactive',
        '    [ -f "$ESTADO" ] && read -r st < "$ESTADO"',
        '    printf "%s\\n" "$st"',
        '    [ "$st" = active ] && exit 0 || exit 3',
        '    ;;',
        '  start)',
        '    printf "active\\n" > "$ESTADO"',
        '    exit 0',
        '    ;;',
        '  stop)',
        '    printf "inactive\\n" > "$ESTADO"',
        '    exit 0',
        '    ;;',
        'esac',
      ].join("\n") + "\n", { mode: 0o700 });

      sub.mock.method(globalThis, "fetch", async (url: string) => {
        const activo = readFileSync(estadoArchivo, "utf8").trim() === "active";
        if (url === `${qwenUrl}/v1/models`) {
          return activo ? Response.json({ data: [{ id: "qwen4", aliases: ["qwen4", QWEN4_SC] }] }) : new Response(null, { status: 503 });
        }
        if (url === `${qwenUrl}/slots`) return new Response(null, { status: 501 });
        if (url === `${qwenUrl}/props`) return Response.json({ default_generation_settings: { n_ctx: 131072 } });
        return new Response(null, { status: 404 });
      });

      const env = { TRAMA_MODELOS: ruta, HILOS_LLAMA_URL: qwenUrl, XDG_CONFIG_HOME: xdg, PATH: home, ESTADO: estadoArchivo, LLAMADAS: llamadas };
      const dm = { ...depsModeloDeVerdad(env, home), declarados: () => [], sinVolcado: async () => true, anota: async () => false };
      let cargaLista = false;
      let paradaPromesa: Promise<void> | undefined;
      const { m } = preparar(sub, (deps) => {
        deps.modelo = async (local, alArrancar) => {
          const r = await modeloPrivado(local, dm, { alArrancar });
          cargaLista = true;
          return r;
        };
        deps.pararModelo = (unit) => (paradaPromesa = pararModeloPrivado(unit, dm));
      });
      await m["privado:abrir"](frase);
      await esperarHasta(() => cargaLista);
      assert.deepEqual(await m["privado:bloquear"](), ok);
      if (paradaPromesa) await paradaPromesa;
      const registro = readFileSync(llamadas, "utf8");
      if (yaActiva) {
        assert.doesNotMatch(registro, /\bstart\b/);
        assert.doesNotMatch(registro, /\bstop\b/);
        assert.equal(readFileSync(estadoArchivo, "utf8").trim(), "active");
      } else {
        assert.match(registro, new RegExp(`--user start ${UNIT_QWEN4_SC}`));
        assert.match(registro, new RegExp(`--user stop ${UNIT_QWEN4_SC}`));
        assert.equal(readFileSync(estadoArchivo, "utf8").trim(), "inactive");
      }
    });
  }
});
