// Cliente de embeddings (electron/memoria-embed.ts) y guardia GPU (electron/memoria-gpu.ts) con HTTP, comandos y temporizador
// FALSOS: nunca se lanza llama-server, ollama ni `vram`/`trama-tope-juego` de verdad, y nada espera por reloj.
import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import { carpetaTemporal } from "../scripts/temporales.mjs";

// Los imports `.js` de electron/ se llevan al `.ts`.
registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith(".") && spec.endsWith(".js") && ctx.parentURL?.includes("/electron/")) {
      const ts = path.join(path.dirname(fileURLToPath(ctx.parentURL)), spec.slice(0, -3) + ".ts");
      if (existsSync(ts)) return next(spec.slice(0, -3) + ".ts", ctx);
    }
    return next(spec, ctx);
  },
});

const { comandosGpu, decidirGpu, evaluarGuardiaGpu, LOTE_MASIVO, VRAM_MIN_MIB } = await import("../electron/memoria-gpu.ts");
const { crearClienteEmbed, normalizar, MAX_CARACTERES, CONTEXTO_TOKENS } = await import("../electron/memoria-embed.ts");

// ---------- guardia GPU ----------

const VRAM = (libre: number) => JSON.stringify({ gpu: { total_mib: 24576, usado_mib: 24576 - libre, libre_mib: libre }, consumidores: [] });
const TOPE = (estado: string) => JSON.stringify({ estado, motivo: "", slice: "trama-workers.slice", cuota_pct: null, pct: 25, nucleos: 4, aplicado: true, cambio: false });
const COMANDOS = { tope: "trama-tope-juego", vram: "vram" };

test("Linux: el detector de juego se encuentra en el motor aunque no esté en el PATH", { skip: process.platform !== "linux" }, (t) => {
  const home = carpetaTemporal("memoria-tope-");
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const motor = path.join(home, "fuente", "motor");
  const bin = path.join(motor, "bin");
  mkdirSync(bin, { recursive: true });
  const detector = path.join(bin, COMANDOS.tope);
  writeFileSync(detector, "", { mode: 0o755 });
  const env = { PATH: "", TRAMA_MOTOR_DIR: motor };

  assert.equal(comandosGpu(env, home).tope, detector);
  assert.equal(comandosGpu({ ...env, PATH: bin, TRAMA_MOTOR_DIR: path.join(home, "otro") }, home).tope, detector);
  assert.equal(comandosGpu({ ...env, TRAMA_TOPE_JUEGO: "detector-propio" }, home).tope, "detector-propio");
});

function depsGpu(o: { tope?: string; vram?: string; fallaTope?: boolean; fallaVram?: boolean }) {
  const llamados: string[] = [];
  return {
    llamados,
    deps: {
      ejecutar: async (bin: string) => {
        llamados.push(bin);
        if (bin === COMANDOS.tope) {
          if (o.fallaTope) throw new Error("no está");
          return o.tope ?? TOPE("no");
        }
        if (o.fallaVram) throw new Error("no está");
        return o.vram ?? VRAM(4000);
      },
    },
  };
}

test("constantes de la guardia: lote masivo desde 50 fragmentos y 2 048 MiB libres", () => {
  assert.equal(LOTE_MASIVO, 50);
  assert.equal(VRAM_MIN_MIB, 2048);
});

test("GPU sólo si hay lote masivo, sin juego, con VRAM libre y en Linux", async () => {
  const { deps, llamados } = depsGpu({});
  const r = await evaluarGuardiaGpu({ ...deps, plataforma: "linux", lote: 200, comandos: COMANDOS });
  assert.equal(r.gpu, true);
  assert.equal(llamados.length, 2);
});

test("lote chico: CPU sin consultar nada", async () => {
  const { deps, llamados } = depsGpu({});
  const r = await evaluarGuardiaGpu({ ...deps, plataforma: "linux", lote: 49, comandos: COMANDOS });
  assert.equal(r.gpu, false);
  assert.match(r.motivo, /lote/);
  assert.equal(llamados.length, 0);
});

test("juego activo o estado desconocido: falla cerrado a CPU", async () => {
  for (const tope of [TOPE("si"), TOPE("desconocido")]) {
    const { deps } = depsGpu({ tope });
    const r = await evaluarGuardiaGpu({ ...deps, plataforma: "linux", lote: 500, comandos: COMANDOS });
    assert.equal(r.gpu, false);
    assert.match(r.motivo, /juego/);
  }
});

test("salida de trama-tope-juego ilegible o falla: CPU", async () => {
  const basura = await evaluarGuardiaGpu({ ...depsGpu({ tope: "no es json" }).deps, plataforma: "linux", lote: 500, comandos: COMANDOS });
  const falla = await evaluarGuardiaGpu({ ...depsGpu({ fallaTope: true }).deps, plataforma: "linux", lote: 500, comandos: COMANDOS });
  assert.equal(basura.gpu, false);
  assert.equal(falla.gpu, false);
});

test("VRAM libre por debajo de 2 048 MiB, o `vram` que falla: CPU", async () => {
  const poca = await evaluarGuardiaGpu({ ...depsGpu({ vram: VRAM(2047) }).deps, plataforma: "linux", lote: 500, comandos: COMANDOS });
  const falla = await evaluarGuardiaGpu({ ...depsGpu({ fallaVram: true }).deps, plataforma: "linux", lote: 500, comandos: COMANDOS });
  assert.equal(poca.gpu, false);
  assert.equal(falla.gpu, false);
});

test("Windows: nunca GPU y ni siquiera consulta los comandos", async () => {
  const { deps, llamados } = depsGpu({});
  const r = await evaluarGuardiaGpu({ ...deps, plataforma: "win32", lote: 5000, comandos: COMANDOS });
  assert.equal(r.gpu, false);
  assert.equal(llamados.length, 0);
});

test("decidirGpu es puro: con datos explícitos decide igual", () => {
  const ok = decidirGpu({ plataforma: "linux", lote: 100, juego: "no", vram: { libreMiB: 5000 } });
  assert.equal(ok.gpu, true);
  const sinDato = decidirGpu({ plataforma: "linux", lote: 100, juego: null, vram: null });
  assert.equal(sinDato.gpu, false);
});

// ---------- normalización ----------

test("normalizar recorta a las dimensiones pedidas y deja norma 1", () => {
  const v = normalizar([3, 4, 99], 2);
  assert.equal(v.length, 2);
  assert.ok(Math.abs(v[0]! - 0.6) < 1e-9);
  assert.ok(Math.abs(v[1]! - 0.8) < 1e-9);
  const largo = normalizar(Array.from({ length: 768 }, (_, i) => i + 1), 512);
  assert.equal(largo.length, 512);
  assert.ok(Math.abs(largo.reduce((s, x) => s + x * x, 0) - 1) < 1e-9);
});

// ---------- cliente de embeddings (HTTP y procesos falsos) ----------

type Pedido = { url: string; cuerpo: unknown | null };

function fakeEmbed(opts: {
  plataforma?: string;
  existe?: boolean;
  ruta?: (url: string, cuerpo: unknown | null, lanzados: number) => unknown | null;
}) {
  const pedidos: Pedido[] = [];
  const lanzados: { cmd: string; args: string[]; matados: number; alSalir?: () => void }[] = [];
  let disparar: (() => void) | null = null;
  let cancelado = false;
  const deps = {
    plataforma: opts.plataforma ?? "linux",
    existe: async () => opts.existe ?? true,
    http: async (url: string, cuerpo: unknown | null) => {
      pedidos.push({ url, cuerpo });
      return opts.ruta ? opts.ruta(url, cuerpo, lanzados.length) : null;
    },
    lanzar: (cmd: string, args: string[], alSalir: () => void) => {
      const p = { cmd, args, matados: 0, alSalir };
      lanzados.push(p);
      return { matar: () => void p.matados++ };
    },
    dormir: async () => {},
    temporizador: {
      poner: (_ms: number, fn: () => void) => {
        cancelado = false;
        disparar = () => {
          if (!cancelado) fn();
        };
        return () => {
          cancelado = true;
        };
      },
    },
  };
  return {
    deps,
    pedidos,
    lanzados,
    apagarPorInactividad: () => disparar?.(),
  };
}

const OPC = { url: "http://127.0.0.1:9999", modelo: "embeddinggemma", dims: 512, binario: "llama-server", archivoModelo: "/tmp/m.gguf", hilos: 2 };
const VECTOR = (n: number) => Array.from({ length: n }, (_, i) => i + 1);

test("servidor OpenAI externo (/health): embeber usa /v1/embeddings y no lanza nada", async () => {
  const f = fakeEmbed({
    ruta: (url, cuerpo) => {
      if (url.endsWith("/health")) return { status: "ok" };
      if (url.endsWith("/v1/embeddings")) return { data: (cuerpo as { input: string[] }).input.map((_, i) => ({ index: i, embedding: VECTOR(600) })) };
      return null;
    },
  });
  const c = crearClienteEmbed(OPC, f.deps);
  const r = await c.embeber(["uno", "dos"]);
  assert.equal(r.ok, true);
  if (r.ok) {
    assert.equal(r.vectores.length, 2);
    assert.equal(r.vectores[0]!.length, 512);
  }
  assert.equal(f.lanzados.length, 0);
});

test("ollama externo (/api/tags con el modelo): usa /api/embed con num_gpu 0 y keep_alive 2m", async () => {
  const f = fakeEmbed({
    ruta: (url, cuerpo) => {
      if (url === "http://127.0.0.1:9999/api/tags") return { models: [{ name: "embeddinggemma:latest" }] };
      if (url.endsWith("/api/embed")) return { embeddings: [VECTOR(8)] };
      return null;
    },
  });
  const c = crearClienteEmbed(OPC, f.deps);
  const r = await c.embeber(["hola"]);
  assert.equal(r.ok, true);
  const pedido = f.pedidos.find((p) => p.url.endsWith("/api/embed"));
  assert.ok(pedido);
  const cuerpo = pedido!.cuerpo as { options: { num_gpu: number }; keep_alive: string };
  assert.equal(cuerpo.options.num_gpu, 0);
  assert.equal(cuerpo.keep_alive, "2m");
  assert.equal(f.lanzados.length, 0);
});

test("Windows sin servidor: no lanza nada ni sondea 11434; queda sin-servidor", async () => {
  const f = fakeEmbed({ plataforma: "win32", existe: false, ruta: () => null });
  const c = crearClienteEmbed({ ...OPC, url: "", binario: "C:\\llama\\llama-server.exe" }, f.deps);
  const r = await c.embeber(["x"]);
  assert.deepEqual(r, { ok: false, motivo: "sin-servidor" });
  assert.equal(f.lanzados.length, 0);
  assert.equal(f.pedidos.some((p) => p.url.includes("11434")), false);
  assert.equal(f.pedidos.some((p) => p.url.toLowerCase().includes("ollama")), false);
});

test("Linux sin servidor: lanza llama-server en CPU dentro de trama-workers.slice y lo apaga por inactividad", async () => {
  let sano = false;
  const f = fakeEmbed({
    ruta: (url, cuerpo) => {
      if (url.endsWith("/health")) return sano ? { status: "ok" } : null;
      if (url.endsWith("/v1/embeddings")) return { data: [{ index: 0, embedding: VECTOR(16) }] };
      return null;
    },
  });
  // Cuando se lanza, el health empieza a contestar.
  const lanzarOrig = f.deps.lanzar;
  f.deps.lanzar = (cmd, args, alSalir) => {
    sano = true;
    return lanzarOrig(cmd, args, alSalir);
  };
  const c = crearClienteEmbed({ ...OPC, url: "" }, f.deps);
  const r = await c.embeber(["texto"]);
  assert.equal(r.ok, true);
  assert.equal(f.lanzados.length, 1);
  const { cmd, args } = f.lanzados[0]!;
  assert.equal(cmd, "systemd-run");
  assert.ok(args.includes("--slice=trama-workers.slice"));
  assert.ok(args.includes("llama-server"));
  assert.ok(args.includes("--embedding"));
  assert.equal(args[args.indexOf("-ngl") + 1], "0");
  // -ngl 0 igual reserva ~320 MiB de VRAM en builds con CUDA; -dev none deja la GPU sin tocar.
  assert.equal(args[args.indexOf("-dev") + 1], "none");
  assert.equal(args[args.indexOf("--threads") + 1], "2");
  assert.equal(args.some((a) => a.includes("ollama")), false);

  f.apagarPorInactividad();
  assert.equal(f.lanzados[0]!.matados, 1);
  // Tras apagarse, el siguiente pedido vuelve a lanzarlo.
  await c.embeber(["otra vez"]);
  assert.equal(f.lanzados.length, 2);
  await c.cerrar();
  assert.equal(f.lanzados[1]!.matados, 1);
});

test("sin binario ni modelo en Linux no se lanza: sin-servidor, no falla", async () => {
  const f = fakeEmbed({ existe: false, ruta: () => null });
  const c = crearClienteEmbed({ ...OPC, url: "", archivoModelo: "/no/existe.gguf" }, f.deps);
  const r = await c.embeber(["x"]);
  assert.deepEqual(r, { ok: false, motivo: "sin-servidor" });
  assert.equal(f.lanzados.length, 0);
});

test("respuesta que no cuadra con los textos: respuesta-rara; error de HTTP: fallo", async () => {
  const f = fakeEmbed({
    ruta: (url) => {
      if (url.endsWith("/health")) return { status: "ok" };
      return { data: [] };
    },
  });
  const c = crearClienteEmbed(OPC, f.deps);
  assert.deepEqual(await c.embeber(["a", "b"]), { ok: false, motivo: "respuesta-rara" });

  const g = fakeEmbed({ ruta: (url) => (url.endsWith("/health") ? { status: "ok" } : null) });
  const d = crearClienteEmbed(OPC, g.deps);
  assert.deepEqual(await d.embeber(["a"]), { ok: false, motivo: "fallo" });
});

test("lista vacía no toca ningún servidor", async () => {
  const f = fakeEmbed({ ruta: () => null });
  const c = crearClienteEmbed(OPC, f.deps);
  assert.deepEqual(await c.embeber([]), { ok: true, vectores: [], origen: "vacio" });
  assert.equal(f.pedidos.length, 0);
});

test("llama-server se lanza con lote físico igual al contexto (-b y -ub) para que un fragmento largo no sea rechazado", async () => {
  let sano = false;
  const f = fakeEmbed({ ruta: (url) => (url.endsWith("/health") ? (sano ? { status: "ok" } : null) : null) });
  const lanzarOrig = f.deps.lanzar;
  f.deps.lanzar = (cmd, args, alSalir) => {
    sano = true;
    return lanzarOrig(cmd, args, alSalir);
  };
  const c = crearClienteEmbed({ ...OPC, url: "", hilos: 4 }, f.deps);
  await c.embeber(["texto"]);
  const args = f.lanzados[0]!.args;
  assert.equal(args[args.indexOf("-c") + 1], String(CONTEXTO_TOKENS));
  assert.equal(args[args.indexOf("-b") + 1], String(CONTEXTO_TOKENS));
  assert.equal(args[args.indexOf("-ub") + 1], String(CONTEXTO_TOKENS));
  await c.cerrar();
});

test("entrada más larga que el contexto: se recorta, se cuenta y el resto del lote llega entero", async () => {
  const largo = "x".repeat(MAX_CARACTERES + 500);
  const corto = "fragmento normal";
  const f = fakeEmbed({
    ruta: (url, cuerpo) => {
      if (url.endsWith("/health")) return { status: "ok" };
      if (url.endsWith("/v1/embeddings")) {
        const input = (cuerpo as { input: string[] }).input;
        return { data: input.map((_, i) => ({ index: i, embedding: VECTOR(16) })) };
      }
      return null;
    },
  });
  const c = crearClienteEmbed(OPC, f.deps);
  const r = await c.embeber([largo, corto]);
  assert.equal(r.ok, true);
  if (!r.ok) return;
  assert.equal(r.vectores.length, 2, "los dos vectores vuelven");
  assert.equal(r.recortados, 1, "se anota que uno se recortó");
  const pedido = f.pedidos.find((p) => p.cuerpo !== null)!;
  const enviado = (pedido.cuerpo as { input: string[] }).input;
  assert.equal(enviado[0]!.length, MAX_CARACTERES);
  assert.equal(enviado[1], corto, "el corto va intacto");
});

test("sin recorte no aparece el contador", async () => {
  const f = fakeEmbed({
    ruta: (url) => (url.endsWith("/health") ? { status: "ok" } : url.endsWith("/v1/embeddings") ? { data: [{ index: 0, embedding: VECTOR(16) }] } : null),
  });
  const c = crearClienteEmbed(OPC, f.deps);
  const r = await c.embeber(["hola"]);
  assert.equal(r.ok && "recortados" in r, false);
});

// ---------- apagado por inactividad (2 min por defecto, configurable en memoria.json) ----------

const { leerConfigMemoria } = await import("../electron/memoria-config.ts");

/** Fake de temporizador que guarda los ms pedidos y deja disparar el último. */
function fakeReloj(f: ReturnType<typeof fakeEmbed>) {
  const puestos: number[] = [];
  const base = f.deps.temporizador.poner;
  f.deps.temporizador.poner = (ms, fn) => {
    puestos.push(ms);
    return base(ms, fn);
  };
  return puestos;
}

test("al crear el cliente no se lanza llama-server: sólo con el primer pedido", async () => {
  let sano = false;
  const f = fakeEmbed({ ruta: (url) => (url.endsWith("/health") ? (sano ? { status: "ok" } : null) : null) });
  const lanzarOrig = f.deps.lanzar;
  f.deps.lanzar = (cmd, args, alSalir) => {
    sano = true;
    return lanzarOrig(cmd, args, alSalir);
  };
  crearClienteEmbed({ ...OPC, url: "" }, f.deps);
  assert.equal(f.lanzados.length, 0, "arrancar el servicio no lanza nada");
  assert.equal(f.pedidos.length, 0, "ni siquiera sondea");
  await crearClienteEmbed({ ...OPC, url: "" }, f.deps).cerrar();
});

test("apagado por defecto a 2 min sin pedidos; un pedido nuevo vuelve a lanzar", async () => {
  let sano = false;
  const f = fakeEmbed({
    ruta: (url) => {
      if (url.endsWith("/health")) return sano ? { status: "ok" } : null;
      if (url.endsWith("/v1/embeddings")) return { data: [{ index: 0, embedding: VECTOR(16) }] };
      return null;
    },
  });
  const lanzarOrig = f.deps.lanzar;
  f.deps.lanzar = (cmd, args, alSalir) => {
    sano = true;
    return lanzarOrig(cmd, args, alSalir);
  };
  const puestos = fakeReloj(f);
  const c = crearClienteEmbed({ ...OPC, url: "" }, f.deps);
  await c.embeber(["uno"]);
  assert.equal(f.lanzados.length, 1, "el primer pedido lanza");
  assert.equal(puestos.at(-1), 2 * 60_000, "el temporizador es de 2 min");
  f.apagarPorInactividad();
  assert.equal(f.lanzados[0]!.matados, 1, "tras 2 min sin pedidos se apaga");
  await c.embeber(["dos"]);
  assert.equal(f.lanzados.length, 2, "un pedido nuevo lo vuelve a lanzar");
  await c.cerrar();
});

test("cada pedido reinicia el plazo de apagado", async () => {
  let sano = false;
  const f = fakeEmbed({
    ruta: (url) => {
      if (url.endsWith("/health")) return sano ? { status: "ok" } : null;
      if (url.endsWith("/v1/embeddings")) return { data: [{ index: 0, embedding: VECTOR(16) }] };
      return null;
    },
  });
  const lanzarOrig = f.deps.lanzar;
  f.deps.lanzar = (cmd, args, alSalir) => {
    sano = true;
    return lanzarOrig(cmd, args, alSalir);
  };
  const c = crearClienteEmbed({ ...OPC, url: "" }, f.deps);
  await c.embeber(["a"]);
  await c.embeber(["b"]);
  // El plazo anterior quedó cancelado: sólo el último dispara.
  f.apagarPorInactividad();
  assert.equal(f.lanzados[0]!.matados, 1);
  await c.cerrar();
});

test("apagarTrasMin de memoria.json cambia el plazo; fuera de rango o inválido vuelve a 2", () => {
  const cfg = (json: string) => leerConfigMemoria({ env: {}, home: "/home/ana", plat: "linux", leer: () => json });
  assert.equal(cfg('{"activada": true}').apagarTrasMin, 2, "sin la clave: 2");
  assert.equal(cfg('{"apagarTrasMin": 5}').apagarTrasMin, 5);
  assert.equal(cfg('{"apagarTrasMin": 1}').apagarTrasMin, 1, "mínimo 1");
  assert.equal(cfg('{"apagarTrasMin": 30}').apagarTrasMin, 30, "máximo 30");
  for (const malo of ['"5"', "0", "31", "-3", "2.5", "null", "true"]) {
    assert.equal(cfg(`{"apagarTrasMin": ${malo}}`).apagarTrasMin, 2, `inválido ${malo}: 2`);
  }
});

test("el plazo configurado llega al temporizador en ms", async () => {
  let sano = false;
  const f = fakeEmbed({
    ruta: (url) => {
      if (url.endsWith("/health")) return sano ? { status: "ok" } : null;
      if (url.endsWith("/v1/embeddings")) return { data: [{ index: 0, embedding: VECTOR(16) }] };
      return null;
    },
  });
  const lanzarOrig = f.deps.lanzar;
  f.deps.lanzar = (cmd, args, alSalir) => {
    sano = true;
    return lanzarOrig(cmd, args, alSalir);
  };
  const puestos = fakeReloj(f);
  const c = crearClienteEmbed({ ...OPC, url: "", inactividadMs: 7 * 60_000 }, f.deps);
  await c.embeber(["x"]);
  assert.equal(puestos.at(-1), 7 * 60_000);
  await c.cerrar();
});
