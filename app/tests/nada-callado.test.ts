// En el chat nada falla callado: editar un mensaje con la red cortada no pierde lo escrito, borrar uno de la cola avisa, una subida
// colgada no traba Enviar y el Enter que esperaba una foto no se pierde al cambiar de chat.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { beforeEach, test } from "node:test";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith(".") && !path.extname(spec) && ctx.parentURL?.includes("/src/")) {
      const base = path.join(path.dirname(fileURLToPath(ctx.parentURL)), spec);
      for (const f of [base + ".ts", base + ".tsx", path.join(base, "index.ts")])
        if (existsSync(f)) return next(path.relative(path.dirname(fileURLToPath(ctx.parentURL)), f).replace(/\\/g, "/").replace(/^(?!\.)/, "./"), ctx);
    }
    return next(spec, ctx);
  },
});

// El DOM mínimo que react-dom necesita para montar un componente que no dibuja nada.
const documento: Record<string, unknown> = { nodeType: 9, nodeName: "#document", addEventListener() {}, removeEventListener() {}, activeElement: null, defaultView: globalThis, documentElement: {} };
const contenedor = () => ({ nodeType: 1, nodeName: "DIV", tagName: "DIV", namespaceURI: "http://www.w3.org/1999/xhtml", ownerDocument: documento, addEventListener() {}, removeEventListener() {}, textContent: "" });
// El motor, visto desde la ventana: `colaQuitar` anda o se corta.
const motor = { cortado: false, quitados: [] as number[] };
const hilos = {
  lider: {
    colaQuitar: async (x: { id: number }) => {
      if (motor.cortado) throw new TypeError("Failed to fetch");
      motor.quitados.push(x.id);
    },
  },
};
Object.assign(globalThis, {
  window: globalThis, document: documento, HTMLIFrameElement: class {}, location: { search: "?fixtures=0", hash: "" }, hilos,
  addEventListener() {}, removeEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  requestAnimationFrame: () => 0, cancelAnimationFrame() {}, getSelection: () => null,
});

const { createRoot } = await import("react-dom/client");
const { flushSync } = await import("react-dom");
const { createElement: h } = await import("react");
const { leerBorrador, ponerBorrador, soltarBorrador } = await import("../src/hilo/borradores.ts");
const { leerAdjuntos, agregarAdjuntos, vaciarAdjuntos } = await import("../src/hilo/adjuntos.ts");
const { editarPedido } = await import("../src/hilo/edicion.ts");
const { useEsperaAdjunto } = await import("../src/hilo/espera-adjunto.ts");
const { colaDeSubidas, preparando } = await import("../src/hilo/adjuntar-logica.ts");
const { cliente } = await import("../electron/remoto-cliente.ts");

const asentar = async () => {
  for (let i = 0; i < 8; i++) await new Promise((ok) => setImmediate(ok));
};
const A = "lider:a";
const B = "lider:b";
beforeEach(() => {
  for (const k of [A, B]) {
    soltarBorrador(k);
    vaciarAdjuntos(k);
  }
  motor.cortado = false;
  motor.quitados = [];
});

// --- Editar un mensaje ya mandado ----------------------------------------------------------------------------------------------

const foto = { tipo: "image/jpeg", datos: "AAAA" };
const plano = { nombre: "plano.pdf", ruta: "/tmp/plano.pdf" };
const sinId = (clave: string) => leerAdjuntos(clave).map(({ id: _, ...a }) => a);

function editar(falla: string | null) {
  const pedidos: string[] = [];
  editarPedido({ punto: { previo: "u1", antes: 2 } }, "texto nuevo", [{ ...foto, id: 1 }, { ...plano, id: 2 }], {
    clave: A,
    linea: (r) => `Adjunto: ${r}`,
    rebobinar: (_u, _n, t, _i, alFallar) => {
      pedidos.push(t);
      if (falla) alFallar?.(falla);
    },
  });
  return pedidos;
}

test("editar con la red cortada: el texto nuevo y sus adjuntos quedan en la caja, sin pisar lo que había", () => {
  ponerBorrador(A, { texto: "a medio escribir" });
  editar("sin red");
  assert.equal(leerBorrador(A).texto, "a medio escribir\n\ntexto nuevo");
  assert.equal(leerBorrador(A).error, "sin red");
  assert.deepEqual(sinId(A), [foto, plano]);
});

test("editar con la red andando: sale como siempre y la caja no cambia", () => {
  ponerBorrador(A, { texto: "a medio escribir" });
  assert.deepEqual(editar(null), ["texto nuevo\n\nAdjunto: /tmp/plano.pdf"]);
  assert.equal(leerBorrador(A).texto, "a medio escribir");
  assert.deepEqual(sinId(A), []);
});

// --- Borrar de la cola ---------------------------------------------------------------------------------------------------------

test("borrar un mensaje de la cola con la red cortada rechaza (la bandeja lo dice); con red, lo borra", async () => {
  const { fuente } = await import("../src/datos/fuente.ts");
  motor.cortado = true;
  await assert.rejects(async () => fuente.liderColaQuitar("a", 7), /Failed to fetch/);
  motor.cortado = false;
  await fuente.liderColaQuitar("a", 7);
  assert.deepEqual(motor.quitados, [7]);
});

// --- Una subida colgada --------------------------------------------------------------------------------------------------------

test("sacar la subida colgada la da por terminada: lo otro entra a la caja y Enviar se destraba", async () => {
  const cola = colaDeSubidas({ crear: () => "blob:x", soltar() {} });
  const entregados: string[] = [];
  const hecho = cola.subir(A, [new File(["a"], "anda.txt"), new File(["b"], "colgada.txt")], {
    preparar: (f) => (f.name === "anda.txt" ? Promise.resolve(f.name) : new Promise<string>(() => {})),
    entregar: (l) => void entregados.push(...l),
    explicar: () => ({ motivo: "x", reintentable: true }),
  });
  await asentar();
  assert.equal(preparando(cola.leer(A)), true);
  cola.quitar(A, cola.leer(A)[1].id);
  await asentar();
  assert.deepEqual(entregados, ["anda.txt"]);
  assert.equal(preparando(cola.leer(A)), false);
  await hecho;
});

/** El puente del celular con un `XMLHttpRequest` y un `fetch` de mentira, y el reloj a mano. */
function puente() {
  let ahora = 0;
  const relojes = new Map<number, { cuando: number; f: () => void }>();
  let n = 0;
  const pasar = async (ms: number) => {
    const hasta = ahora + ms;
    for (;;) {
      const prox = [...relojes].filter(([, r]) => r.cuando <= hasta).sort((a, b) => a[1].cuando - b[1].cuando)[0];
      if (!prox) break;
      relojes.delete(prox[0]);
      ahora = prox[1].cuando;
      prox[1].f();
    }
    ahora = hasta;
    await asentar();
  };
  const xhrs: Falso[] = [];
  class Falso {
    status = 0;
    responseText = "";
    upload: { onprogress?: () => void; onload?: () => void } = {};
    onprogress?: () => void;
    onload?: () => void;
    onerror?: () => void;
    onabort?: () => void;
    cortado = false;
    open() {}
    setRequestHeader() {}
    send() {
      xhrs.push(this);
    }
    abort() {
      this.cortado = true;
      this.onabort?.();
    }
    contestar(valor: unknown) {
      this.status = 200;
      this.responseText = JSON.stringify({ ok: true, valor });
      this.onload?.();
    }
  }
  const g: Record<string, unknown> = {
    history: { replaceState() {} },
    location: { pathname: "/", reload() {} },
    crypto: { getRandomValues: (u: Uint8Array) => u.fill(7), randomUUID: () => "" },
    document: { addEventListener() {}, visibilityState: "visible" },
    setTimeout: (f: () => void, ms: number) => (relojes.set(++n, { cuando: ahora + ms, f }), n),
    clearTimeout: (id: number) => void relojes.delete(id),
    btoa,
    XMLHttpRequest: Falso,
    fetch: () => new Promise(() => {}),
    EventSource: class {
      addEventListener() {}
      close() {}
    },
    Uint8Array,
    ArrayBuffer,
    preload: (require: (m: string) => { contextBridge: { exposeInMainWorld(k: string, v: unknown): void }; ipcRenderer: { invoke: unknown } }) => {
      const e = require("electron");
      e.contextBridge.exposeInMainWorld("hilos", { invoke: e.ipcRenderer.invoke });
    },
  };
  vm.runInNewContext(`(${cliente})({ query: "", changelog: "", latido: 1e9 }, preload)`, g);
  const invoke = (g.hilos as { invoke(c: string, ...a: unknown[]): Promise<unknown> }).invoke;
  const subir = () => {
    const estado = { valor: undefined as unknown, error: "" };
    invoke("lider:archivo", { nombre: "a.pdf", datos: new Uint8Array(3) }).then(
      (v) => (estado.valor = v),
      (e) => (estado.error = String((e as Error).message)),
    );
    return estado;
  };
  return { subir, pasar, xhrs };
}

test("celular: una subida que deja de avanzar se corta sola", async () => {
  const p = puente();
  const e = p.subir();
  await asentar();
  await p.pasar(10 * 60_000);
  assert.equal(e.error, "subida-sin-avance");
  assert.equal(p.xhrs[0].cortado, true);
});

test("celular: una subida lenta que avanza sigue, aunque tarde media hora", async () => {
  const p = puente();
  const e = p.subir();
  await asentar();
  for (let i = 0; i < 60; i++) {
    await p.pasar(30_000);
    p.xhrs[0].upload.onprogress?.();
  }
  p.xhrs[0].upload.onload?.();
  await p.pasar(60_000); // la PC todavía la está guardando
  p.xhrs[0].contestar("/tmp/a.pdf");
  await asentar();
  assert.equal(e.error, "");
  assert.equal(e.valor, "/tmp/a.pdf");
});

// --- Enter con una foto preparándose, y cambiar de chat ------------------------------------------------------------------------

/** La parte del chat que espera: se monta por chat (`key`), como `ChatLider`. */
function chat(clave: string) {
  const root = createRoot(contenedor() as never);
  const salio: string[] = [];
  let preparandoFoto = true;
  let esperar: (q: { caja: string; fallas: number }) => void = () => {};
  function Chat() {
    const [, poner] = useEsperaAdjunto(clave, leerBorrador(clave).texto, preparandoFoto, { fallas: () => ({ n: 0, motivo: "" }), fallo: () => {}, salir: (q) => void salio.push(q.caja), aviso: () => "no salió" });
    esperar = poner;
    return null;
  }
  const dibujar = () => flushSync(() => root.render(h(Chat)));
  dibujar();
  return {
    salio,
    async enter() {
      flushSync(() => esperar({ caja: leerBorrador(clave).texto, fallas: 0 }));
      await asentar();
    },
    async termino() {
      preparandoFoto = false;
      dibujar();
      await asentar();
    },
    async irse() {
      flushSync(() => root.unmount());
      await asentar();
    },
  };
}

test("cambiar de chat mientras se prepara: el mensaje vuelve a la caja de su chat, con aviso, y el otro ni se entera", async () => {
  ponerBorrador(A, { texto: "mirá" });
  const a = chat(A);
  await a.enter();
  await a.irse();
  const b = chat(B);
  await a.termino().catch(() => {});
  agregarAdjuntos(A, [foto]);
  await asentar();
  assert.deepEqual(a.salio, []);
  assert.deepEqual(b.salio, []);
  assert.equal(leerBorrador(A).texto, "mirá");
  assert.equal(leerBorrador(A).error, "no salió");
  assert.equal(leerBorrador(B).texto, "");
  assert.equal(leerBorrador(B).error, null);
  await b.irse();
});

test("sin cambiar de chat sale una vez, sin aviso; y después irse no avisa nada", async () => {
  ponerBorrador(A, { texto: "mirá" });
  const a = chat(A);
  await a.enter();
  await a.termino();
  await a.irse();
  assert.deepEqual(a.salio, ["mirá"]);
  assert.equal(leerBorrador(A).error, null);
});
