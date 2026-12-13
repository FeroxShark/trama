import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { UNIT_QWEN4, UNIT_QWEN4_SC } from "../electron/cli/pa/otros-motores.ts";
import { puedePrecargar, unitsDeLista, anotaPrompts, CTX_QWEN4_DEFECTO, ctxDeEntornoUnit, depsModeloDeVerdad, ErrorModelo, infoModeloPrivado, limiteVolcado, lineaDeUnit, modeloPrivado, opcionesModeloPrivado, pararModeloPrivado, pidsQueEscuchan, puertoLoopback, QWEN4_SC, qwen4Disponible, type DepsModelo } from "../electron/privado-modelo.ts";

const qwen4 = { url: "http://127.0.0.1:9090", modelo: "qwen4" };
const qwen4Sc = { url: "http://127.0.0.1:9090", modelo: QWEN4_SC };

/** Los archivos, la carga y las consultas se reemplazan; `usados` anota las llamadas al servidor. */
function dobles(opciones: {
  declarados?: string[];
  faltantes?: string[];
  qwen?: typeof qwen4;
  qwenSc?: typeof qwen4;
  url?: string;
  cargar?: () => Promise<void>;
  estado?: number | null;
  ctx?: number;
  ctxUnit?: (unit: string) => Promise<number | null>;
  esperar?: (ms: number) => Promise<void>;
  niveles?: string[] | null;
  sinVolcado?: boolean;
} = {}) {
  const usados: string[] = [];
  const d: DepsModelo = {
    declarados: () => (opciones.declarados ?? ["local-a", "local-b"]).map((id) => ({
      id, nombre: id, archivos: [`modelos/${id}.gguf`, `modelos/${id}-mtp.gguf`],
    })),
    existe: (ruta) => !opciones.faltantes?.includes(ruta),
    qwen4: () => opciones.qwen ?? null,
    qwen4SinCensura: () => opciones.qwenSc ?? null,
    async asegurar(id) {
      usados.push(`asegurar:${id}`);
      await opciones.cargar?.();
      return { url: opciones.url ?? "http://127.0.0.1:8080", ctx: 8192, ...(opciones.niveles ? { niveles: opciones.niveles } : {}) };
    },
    async levantarQwen4(local, unit) {
      usados.push(unit && unit !== UNIT_QWEN4 ? `levantar:${local.modelo}:${unit}` : `levantar:${local.modelo}`);
      await opciones.cargar?.();
    },
    async sondear(url) {
      usados.push(`sondear:${url}`);
      return opciones.estado === undefined ? 404 : opciones.estado;
    },
    async leerCtx(url) {
      usados.push(`leerCtx:${url}`);
      return opciones.ctx ?? null;
    },
    ...(opciones.ctxUnit ? { ctxUnit: opciones.ctxUnit } : {}),
    esperar: opciones.esperar ?? (async () => {}),
    ...(opciones.niveles !== undefined
      ? {
          async leerNiveles(url: string) {
            usados.push(`leerNiveles:${url}`);
            return opciones.niveles ?? null;
          },
        }
      : {}),
    async sinVolcado(puerto) {
      usados.push(`sinVolcado:${puerto}`);
      return opciones.sinVolcado ?? true;
    },
  };
  return { d, usados };
}

test("sin locales declarados, o con uno que no está declarado, no hay modelo y no se carga nada", async () => {
  const sinNada = dobles({ declarados: [] });
  await assert.rejects(modeloPrivado(null, sinNada.d), { codigo: "modelo" });
  assert.deepEqual(sinNada.usados, []);
  const otro = dobles();
  await assert.rejects(modeloPrivado("no-declarado", otro.d), { codigo: "modelo" });
  assert.deepEqual(otro.usados, []);
});

test("sin elección usa el primer local con todos sus archivos; la elección explícita no depende de los archivos", async () => {
  const primero = dobles({ faltantes: ["modelos/local-a-mtp.gguf"], qwen: qwen4 });
  assert.deepEqual(await modeloPrivado(null, primero.d), {
    url: "http://127.0.0.1:8080", ctx: 8192, modelo: "local-b", effort: "medium",
  });
  assert.deepEqual(primero.usados, ["asegurar:local-b", "sondear:http://127.0.0.1:8080/slots", "sinVolcado:8080"]);
  const elegido = dobles({ faltantes: ["modelos/local-a-mtp.gguf"], qwen: qwen4 });
  assert.equal((await modeloPrivado("local-a", elegido.d)).modelo, "local-a");
  assert.deepEqual(elegido.usados, ["asegurar:local-a", "sondear:http://127.0.0.1:8080/slots", "sinVolcado:8080"]);
});

test("Qwen 4 se puede elegir y también sirve de respaldo cuando faltan los archivos de todos los locales", async () => {
  const casos = [
    { local: "ollama:qwen4", faltantes: [] },
    { local: null, faltantes: ["modelos/local-a.gguf", "modelos/local-b.gguf"] },
  ];
  for (const { local, faltantes } of casos) {
    const { d, usados } = dobles({ faltantes, qwen: qwen4, estado: 501, ctx: 131072 });
    assert.deepEqual(await modeloPrivado(local, d), { ...qwen4, ctx: 131072, effort: "medium" });
    assert.deepEqual(usados, ["levantar:qwen4", `sondear:${qwen4.url}/slots`, `leerCtx:${qwen4.url}/props`, "sinVolcado:9090"]);
  }
});

test("sin Qwen 4 declarado ni archivos disponibles, o con una elección desconocida, falla con modelo", async () => {
  const sinArchivos = dobles({ faltantes: ["modelos/local-a.gguf", "modelos/local-b.gguf"] });
  await assert.rejects(modeloPrivado(null, sinArchivos.d), { codigo: "modelo", message: "modelo" });
  await assert.rejects(modeloPrivado("ollama:qwen4", sinArchivos.d), { codigo: "modelo", message: "modelo" });
  assert.deepEqual(sinArchivos.usados, []);
  const conQwen = dobles({ qwen: qwen4 });
  await assert.rejects(modeloPrivado("ollama:otro", conQwen.d), { codigo: "modelo", message: "modelo" });
  assert.deepEqual(conQwen.usados, []);
});

test("Qwen 4 rechaza slots abierto antes de consultar el contexto y rechaza una URL ajena sin arrancar", async () => {
  const slots = dobles({ qwen: qwen4, estado: 200 });
  await assert.rejects(modeloPrivado("ollama:qwen4", slots.d), { codigo: "slots", message: "slots" });
  assert.deepEqual(slots.usados, ["levantar:qwen4", `sondear:${qwen4.url}/slots`]);
  const remoto = dobles({ qwen: { ...qwen4, url: "http://192.0.2.1:9090" } });
  await assert.rejects(modeloPrivado("ollama:qwen4", remoto.d), { codigo: "modelo", message: "modelo" });
  assert.deepEqual(remoto.usados, []);
});

test("Qwen 4 usa 131072 (nunca 32768) sin contexto publicado y esconde el motivo de un arranque fallido", async () => {
  assert.equal((await modeloPrivado("ollama:qwen4", dobles({ qwen: qwen4 }).d)).ctx, CTX_QWEN4_DEFECTO);
  const { d, usados } = dobles({ qwen: qwen4, cargar: async () => { throw new Error("detalle interno"); } });
  await assert.rejects(modeloPrivado("ollama:qwen4", d), { codigo: "modelo", message: "modelo" });
  assert.deepEqual(usados, ["levantar:qwen4"]);
});

test("la sonda de contexto de Qwen 4 sólo toma default_generation_settings.n_ctx", async (t) => {
  const url = `${qwen4.url}/props`;
  const d = depsModeloDeVerdad();
  let cuerpo = Response.json({ n_ctx: 2048, default_generation_settings: { n_ctx: 131072 } });
  t.mock.method(globalThis, "fetch", async (destino: string) => {
    assert.equal(destino, url);
    return cuerpo;
  });
  assert.equal(await d.leerCtx(url), 131072);
  for (const respuesta of [
    Response.json({ n_ctx: 2048 }),
    Response.json({ default_generation_settings: { n_ctx: "131072" } }),
    Response.json({ default_generation_settings: { n_ctx: 0 } }),
    new Response("{"),
    Response.json({ default_generation_settings: { n_ctx: 131072 } }, { status: 503 }),
  ]) {
    cuerpo = respuesta;
    assert.equal(await d.leerCtx(url), null);
  }
});

test("una declaración válida de Qwen 4 tiene prioridad sobre la detección de la unit", (t) => {
  const home = mkdtempSync(join(tmpdir(), "trama-privado-modelo-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const ruta = join(home, "modelos.json");
  const d = depsModeloDeVerdad({ TRAMA_MODELOS: ruta }, home);
  d.declarados = () => [{ id: "llama", nombre: "Llama", archivos: ["modelos/llama.gguf"] }];
  const otro = { id: "ollama:otro", modelo: "otro", url: qwen4.url };
  const sinDeclarar = d.qwen4();
  for (const dato of [{ ...qwen4, modelo: "otro" }, { ...qwen4, url: "https://127.0.0.1:9090" }]) {
    writeFileSync(ruta, JSON.stringify({ version: 1, locales: [otro, { id: "ollama:qwen4", ...dato }] }));
    assert.deepEqual(d.qwen4(), sinDeclarar);
  }
  writeFileSync(ruta, JSON.stringify({ version: 1, locales: [otro, { id: "ollama:qwen4", ...qwen4 }] }));
  assert.equal(d.qwen4()?.url, qwen4.url);
  assert.deepEqual(opcionesModeloPrivado(d), [{ id: "llama", nombre: "Llama" }, { id: "ollama:qwen4", nombre: "Qwen 4" }]);
});

test("sólo Linux detecta Qwen 4 por la unit y usa una URL de loopback", () => {
  const linux = { declarado: null, hayUnit: true, plat: "linux" } as const;
  assert.deepEqual(qwen4Disponible({ ...linux, declarado: qwen4, urlEntorno: "http://localhost:9091" }), qwen4);
  assert.deepEqual(qwen4Disponible(linux), { url: "http://127.0.0.1:8080", modelo: "qwen4" });
  assert.deepEqual(qwen4Disponible({ ...linux, urlEntorno: "http://192.0.2.1:9090" }), qwen4Disponible(linux));
  assert.deepEqual(qwen4Disponible({ ...linux, urlEntorno: qwen4.url }), qwen4);
  assert.equal(qwen4Disponible({ ...linux, hayUnit: false }), null);
  for (const plat of ["win32", "darwin"] as const) {
    assert.equal(qwen4Disponible({ ...linux, plat }), null);
    assert.deepEqual(qwen4Disponible({ ...linux, plat, declarado: qwen4 }), qwen4);
  }
});

test("Privado ofrece y usa Qwen 4 con la unit instalada y modelos.json sin locales", { skip: process.platform !== "linux" }, async (t) => {
  const home = mkdtempSync(join(tmpdir(), "trama-privado-unit-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const ruta = join(home, "modelos.json");
  writeFileSync(ruta, JSON.stringify({ version: 1, locales: [] }));
  const xdg = join(home, "config");
  const env = { TRAMA_MODELOS: ruta, HILOS_LLAMA_URL: qwen4.url, PATH: home };
  for (const [base, config] of [[xdg, xdg], [join(home, ".config"), undefined], [join(home, ".local", "share"), undefined]] as const) {
    const carpeta = join(base, "systemd", "user");
    mkdirSync(carpeta, { recursive: true });
    const unit = join(carpeta, UNIT_QWEN4);
    writeFileSync(unit, "");
    const d = depsModeloDeVerdad({ ...env, XDG_CONFIG_HOME: config }, home);
    assert.deepEqual(d.qwen4(), qwen4);
    assert.deepEqual(opcionesModeloPrivado(d), [{ id: "ollama:qwen4", nombre: "Qwen 4" }]);
    if (base !== xdg) rmSync(unit);
  }
  const respuestas = [
    ["/v1/models", () => Response.json({ data: [{ id: qwen4.modelo }] })],
    ["/slots", () => new Response(null, { status: 501 })],
    ["/props", () => Response.json({ default_generation_settings: { n_ctx: 131072 } })],
  ] as const;
  const pedidos: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string) => {
    pedidos.push(url);
    const hacer = respuestas.find(([ruta]) => url === `${qwen4.url}${ruta}`)?.[1];
    return hacer ? hacer() : new Response(null, { status: 404 });
  });
  // Nunca `ss` ni `prlimit` de verdad en una prueba.
  const deVerdad = { ...depsModeloDeVerdad({ ...env, XDG_CONFIG_HOME: xdg }, home), sinVolcado: async () => true, anota: async () => false };
  assert.deepEqual(await modeloPrivado(null, deVerdad), {
    ...qwen4, ctx: 131072, effort: "medium",
  });
  assert.deepEqual(pedidos, ["/v1/models", "/slots", "/props", "/props"].map((ruta) => `${qwen4.url}${ruta}`));
});

test("si /slots contesta 200 (expone los prompts) el error es slots", async () => {
  await assert.rejects(modeloPrivado(null, dobles({ estado: 200 }).d), { codigo: "slots" });
});

test("/slots con otro código o sin respuesta no frena el modelo", async () => {
  for (const estado of [404, 401, 500, 503, null]) {
    const r = await modeloPrivado(null, dobles({ estado }).d);
    assert.equal(r.modelo, "local-a", String(estado));
  }
});

test("si la carga falla el error es modelo, sin el texto del fallo", async () => {
  await assert.rejects(modeloPrivado(null, dobles({ cargar: async () => { throw new Error("detalle interno"); } }).d), { codigo: "modelo" });
});

test("una url que no es http://127.0.0.1:<puerto> ni http://localhost:<puerto> es modelo, y no se sondea", async () => {
  for (const url of [
    "http://10.0.0.5:8080", "https://127.0.0.1:8080", "http://127.0.0.1", "http://127.0.0.1:8080/v1",
    "http://usuario@127.0.0.1:8080", "http://example.com:8080", "no es una url",
  ]) {
    const { d, usados } = dobles({ url });
    await assert.rejects(modeloPrivado(null, d), { codigo: "modelo" }, url);
    assert.deepEqual(usados, ["asegurar:local-a"], url);
  }
});

test("puertoLoopback: sólo el loopback con puerto", () => {
  assert.equal(puertoLoopback("http://127.0.0.1:8080"), 8080);
  assert.equal(puertoLoopback("http://localhost:9000/"), 9000);
  assert.equal(puertoLoopback("http://127.0.0.1:65536"), null);
  assert.equal(puertoLoopback("http://127.0.0.1:0"), null);
  assert.equal(puertoLoopback("http://0.0.0.0:8080"), null);
});

test("la sonda pide /slots con tope, mira sólo el código y no lee el cuerpo", async (t) => {
  let leido = 0;
  const pedidos: { url: string; signal?: AbortSignal }[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, opciones: { signal?: AbortSignal }) => {
    pedidos.push({ url, signal: opciones.signal });
    // Sin highWaterMark no se lee nada hasta que alguien pida datos: `pull` cuenta cada lectura del cuerpo.
    return new Response(new ReadableStream({ pull() { leido++; } }, { highWaterMark: 0 }), { status: 200 });
  });
  assert.equal(await depsModeloDeVerdad().sondear("http://127.0.0.1:8080/slots"), 200);
  assert.equal(leido, 0);
  assert.ok(pedidos[0]!.signal instanceof AbortSignal);
  assert.equal(pedidos[0]!.url, "http://127.0.0.1:8080/slots");
});

test("la sonda con error de red devuelve null (sigue, no tira)", async (t) => {
  t.mock.method(globalThis, "fetch", async () => { throw new TypeError("red caída"); });
  assert.equal(await depsModeloDeVerdad().sondear("http://127.0.0.1:8080/slots"), null);
});

test("pidsQueEscuchan saca los pid de la salida de ss, sin repetidos", () => {
  const linea = 'LISTEN 0      512        127.0.0.1:8080      0.0.0.0:*    users:(("llama-server",pid=4321,fd=7))\n';
  assert.deepEqual(pidsQueEscuchan(linea), [4321]);
  assert.deepEqual(pidsQueEscuchan(`${linea}${linea.replace("fd=7))", 'fd=7),("otro",pid=55,fd=3))')}`), [4321, 55]);
  assert.deepEqual(pidsQueEscuchan(""), []);
});

test("limiteVolcado lee el límite blando de /proc/<pid>/limits", () => {
  const limits = (blando: string) => [
    "Limit                     Soft Limit           Hard Limit           Units",
    "Max stack size            8388608              unlimited            bytes",
    `Max core file size        ${blando.padEnd(21)}unlimited            bytes`,
  ].join("\n");
  assert.equal(limiteVolcado(limits("unlimited")), Infinity);
  assert.equal(limiteVolcado(limits("1")), 1);
  assert.equal(limiteVolcado(limits("0")), 0);
  assert.equal(limiteVolcado("Max stack size            8388608              unlimited            bytes\n"), null);
});

test("un servidor que puede volcar memoria es volcado, en los dos caminos", async () => {
  for (const local of [null, "ollama:qwen4"]) {
    const { d } = dobles({ qwen: qwen4, sinVolcado: false });
    await assert.rejects(modeloPrivado(local, d), { codigo: "volcado", message: "volcado" });
  }
});

test("con /slots abierto ni se toca el límite de volcado", async () => {
  const { d, usados } = dobles({ estado: 200, sinVolcado: false });
  await assert.rejects(modeloPrivado(null, d), { codigo: "slots" });
  assert.ok(!usados.some((u) => u.startsWith("sinVolcado")));
});

test("modeloPrivado conserva los códigos de ErrorModelo al levantar Qwen 4", async () => {
  for (const codigo of ["gpu-ocupada", "arranque", "espera"] as const) {
    const { d } = dobles({ qwen: qwen4, cargar: async () => { throw new ErrorModelo(codigo); } });
    await assert.rejects(modeloPrivado("ollama:qwen4", d), { codigo, message: codigo });
  }
});

test("Privado arranca Qwen 4 con Moonlight conectado si no hay un juego en curso", { skip: process.platform !== "linux" }, async (t) => {
  for (const caso of ["casa", "viaje"] as const) {
    await t.test(caso, async (sub) => {
      const home = mkdtempSync(join(tmpdir(), `trama-privado-moonlight-${caso}-`));
      sub.after(() => rmSync(home, { recursive: true, force: true }));
      const ruta = join(home, "modelos.json");
      writeFileSync(ruta, JSON.stringify({ version: 1, locales: [{ id: "ollama:qwen4", ...qwen4 }] }));
      const marca = join(home, "arrancado");
      writeFileSync(join(home, "systemctl"), '#!/bin/sh\ncase "$2" in\n  is-active) exit 3 ;;\n  start) printf "%s" "$3" > "$MARCA" ;;\nesac\n', { mode: 0o700 });
      const estado = caso === "casa"
        ? { modos: [{ id: "rendimiento", gaming: { activo: false } }, { id: "viaje", activo: false }] }
        : { modos: [{ id: "rendimiento", gaming: { activo: false } }, { id: "viaje", detalle: "Moonlight conectado" }] };
      const dirModo = join(home, "modos");
      mkdirSync(dirModo);
      writeFileSync(join(dirModo, "modo"), `#!/bin/sh\nprintf '%s' '${JSON.stringify(estado)}'\n`, { mode: 0o700 });
      writeFileSync(join(dirModo, "viaje"), '#!/bin/sh\n[ "$1" = cliente ]\n', { mode: 0o700 });
      symlinkSync(join(dirModo, "modo"), join(home, "modo"));
      sub.mock.method(globalThis, "fetch", async (url: string) => {
        if (url === `${qwen4.url}/v1/models`) {
          try {
            readFileSync(marca);
            return Response.json({ data: [{ id: qwen4.modelo }] });
          } catch {
            return new Response(null, { status: 503 });
          }
        }
        if (url === `${qwen4.url}/slots`) return new Response(null, { status: 501 });
        if (url === `${qwen4.url}/props`) return Response.json({ default_generation_settings: { n_ctx: 131072 } });
        return new Response(null, { status: 404 });
      });
      const env = { TRAMA_MODELOS: ruta, PATH: home, MARCA: marca };
      const d = { ...depsModeloDeVerdad(env, home), declarados: () => [], sinVolcado: async () => true, anota: async () => false };
      assert.deepEqual(await modeloPrivado(null, d), { ...qwen4, ctx: 131072, effort: "medium" });
      assert.equal(readFileSync(marca, "utf8"), UNIT_QWEN4);
    });
  }
});

test("Privado informa gpu-ocupada con juego, arranque si falla la unit y espera si no queda lista", { skip: process.platform !== "linux" }, async (t) => {
  await t.test("juego en curso -> gpu-ocupada", async (sub) => {
    const home = mkdtempSync(join(tmpdir(), "trama-privado-juego-"));
    sub.after(() => rmSync(home, { recursive: true, force: true }));
    const ruta = join(home, "modelos.json");
    writeFileSync(ruta, JSON.stringify({ version: 1, locales: [{ id: "ollama:qwen4", ...qwen4 }] }));
    const marca = join(home, "arrancado");
    writeFileSync(join(home, "systemctl"), '#!/bin/sh\ncase "$2" in\n  is-active) exit 3 ;;\n  start) printf "%s" "$3" > "$MARCA" ;;\nesac\n', { mode: 0o700 });
    const estado = { modos: [{ id: "rendimiento", gaming: { activo: true } }, { id: "viaje", detalle: "Moonlight conectado" }] };
    writeFileSync(join(home, "modo"), `#!/bin/sh\nprintf '%s' '${JSON.stringify(estado)}'\n`, { mode: 0o700 });
    sub.mock.method(globalThis, "fetch", async () => new Response(null, { status: 503 }));
    const d = { ...depsModeloDeVerdad({ TRAMA_MODELOS: ruta, PATH: home, MARCA: marca }, home), declarados: () => [], sinVolcado: async () => true, anota: async () => false };
    await assert.rejects(modeloPrivado(null, d), { codigo: "gpu-ocupada", message: "gpu-ocupada" });
    assert.throws(() => readFileSync(marca), { code: "ENOENT" });
  });

  await t.test("falla systemctl start -> arranque", async (sub) => {
    const home = mkdtempSync(join(tmpdir(), "trama-privado-arranque-"));
    sub.after(() => rmSync(home, { recursive: true, force: true }));
    const ruta = join(home, "modelos.json");
    writeFileSync(ruta, JSON.stringify({ version: 1, locales: [{ id: "ollama:qwen4", ...qwen4 }] }));
    writeFileSync(join(home, "systemctl"), '#!/bin/sh\ncase "$2" in\n  is-active) exit 3 ;;\n  start) exit 1 ;;\nesac\n', { mode: 0o700 });
    writeFileSync(join(home, "modo"), '#!/bin/sh\nprintf \'{"modos":[{"id":"rendimiento","gaming":{"activo":false}}]}\'\n', { mode: 0o700 });
    sub.mock.method(globalThis, "fetch", async () => new Response(null, { status: 503 }));
    const d = { ...depsModeloDeVerdad({ TRAMA_MODELOS: ruta, PATH: home }, home), declarados: () => [], sinVolcado: async () => true, anota: async () => false };
    await assert.rejects(modeloPrivado(null, d), { codigo: "arranque", message: "arranque" });
  });

  await t.test("tiempo agotado esperando a llama-server -> espera", async (sub) => {
    sub.mock.timers.enable({ apis: ["Date", "setTimeout"] });
    const home = mkdtempSync(join(tmpdir(), "trama-privado-espera-"));
    sub.after(() => rmSync(home, { recursive: true, force: true }));
    const ruta = join(home, "modelos.json");
    writeFileSync(ruta, JSON.stringify({ version: 1, locales: [{ id: "ollama:qwen4", ...qwen4 }] }));
    writeFileSync(join(home, "systemctl"), '#!/bin/sh\n[ "$2" = is-active ] || exit 1\nprintf "activating\\n"\n', { mode: 0o700 });
    let sondas = 0;
    sub.mock.method(globalThis, "fetch", async () => {
      sondas++;
      if (sondas === 2) setImmediate(() => sub.mock.timers.tick(300_000));
      return new Response(null, { status: 503 });
    });
    const d = { ...depsModeloDeVerdad({ TRAMA_MODELOS: ruta, PATH: home }, home), declarados: () => [], sinVolcado: async () => true, anota: async () => false };
    await assert.rejects(modeloPrivado(null, d), { codigo: "espera", message: "espera" });
  });
});

test("la información del modelo dice el estado sin cargar nada ni pedir /slots", async () => {
  const casos = [
    { salud: null, estado: "apagado" },
    { salud: 503, estado: "cargando" },
    { salud: 200, estado: "listo" },
  ] as const;
  for (const { salud, estado } of casos) {
    const { d, usados } = dobles({ estado: salud, ctx: 16384 });
    const info = await infoModeloPrivado("local-b", d, { usados: 120 });
    assert.equal(info.estado, estado);
    assert.equal(info.elegido, "local-b");
    assert.equal(info.usados, 120);
    assert.equal(info.ctx, estado === "listo" ? 16384 : null);
    assert.deepEqual(info.opciones.map((o) => o.id), ["local-a", "local-b"]);
    assert.ok(!usados.some((u) => /asegurar|levantar|slots/.test(u)), usados.join());
  }
});

test("si el servidor sirve otro modelo, el elegido figura apagado; la carga y el fallo mandan", async () => {
  const otro = dobles({ estado: 200, ctx: 16384 });
  otro.d.leerModelos = async () => ["local-a"];
  assert.equal((await infoModeloPrivado("local-b", otro.d)).estado, "apagado");
  assert.equal((await infoModeloPrivado("local-a", otro.d)).estado, "listo");
  assert.equal((await infoModeloPrivado("local-a", otro.d, { error: true })).estado, "error");
  assert.equal((await infoModeloPrivado("local-a", otro.d, { cargando: true })).estado, "cargando");
  assert.equal((await infoModeloPrivado("no-declarado", otro.d)).estado, "error");
});

test("Qwen 4 sin censura va primero en las opciones y gana sin elección frente a declarados y Qwen 4", async () => {
  const { d, usados } = dobles({ qwen: qwen4, qwenSc: qwen4Sc, estado: 501, ctx: 131072 });
  assert.deepEqual(opcionesModeloPrivado(d), [
    { id: QWEN4_SC, nombre: "Qwen 4 sin censura" },
    { id: "local-a", nombre: "local-a" },
    { id: "local-b", nombre: "local-b" },
    { id: "ollama:qwen4", nombre: "Qwen 4" },
  ]);
  assert.deepEqual(await modeloPrivado(null, d), { ...qwen4Sc, ctx: 131072, effort: "medium" });
  assert.deepEqual(usados, [
    `levantar:${QWEN4_SC}:${UNIT_QWEN4_SC}`,
    `sondear:${qwen4Sc.url}/slots`,
    `leerCtx:${qwen4Sc.url}/props`,
    "sinVolcado:9090",
  ]);
  // Sin la unit instalada, elegirlo explícitamente falla con modelo.
  const sinSc = dobles({ qwen: qwen4 });
  await assert.rejects(modeloPrivado(QWEN4_SC, sinSc.d), { codigo: "modelo" });
});

test("Privado detecta la unit de Qwen 4 sin censura y la arranca por defecto", { skip: process.platform !== "linux" }, async (t) => {
  const home = mkdtempSync(join(tmpdir(), "trama-privado-unit-sc-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const ruta = join(home, "modelos.json");
  writeFileSync(ruta, JSON.stringify({ version: 1, locales: [{ id: "ollama:qwen4", ...qwen4 }] }));
  const xdg = join(home, "config");
  const carpeta = join(xdg, "systemd", "user");
  mkdirSync(carpeta, { recursive: true });
  writeFileSync(join(carpeta, UNIT_QWEN4_SC), "");
  const marca = join(home, "arrancado");
  writeFileSync(join(home, "systemctl"), '#!/bin/sh\ncase "$2" in\n  is-active) exit 3 ;;\n  start) printf "%s" "$3" > "$MARCA" ;;\nesac\n', { mode: 0o700 });
  writeFileSync(join(home, "modo"), '#!/bin/sh\nprintf \'{"modos":[{"id":"rendimiento","gaming":{"activo":false}}]}\'\n', { mode: 0o700 });
  let arrancado = "";
  t.mock.method(globalThis, "fetch", async (url: string) => {
    if (url === `${qwen4.url}/v1/models`) {
      try {
        arrancado = readFileSync(marca, "utf8");
      } catch {
        arrancado = "";
      }
      if (arrancado === UNIT_QWEN4_SC) return Response.json({ data: [{ id: "qwen4", aliases: ["qwen4", QWEN4_SC] }] });
      if (arrancado === UNIT_QWEN4) return Response.json({ data: [{ id: "qwen4", aliases: ["qwen4"] }] });
      return new Response(null, { status: 503 });
    }
    if (url === `${qwen4.url}/slots`) return new Response(null, { status: 501 });
    if (url === `${qwen4.url}/props`) return Response.json({ default_generation_settings: { n_ctx: 131072 } });
    return new Response(null, { status: 404 });
  });
  const env = { TRAMA_MODELOS: ruta, HILOS_LLAMA_URL: qwen4.url, XDG_CONFIG_HOME: xdg, PATH: home, MARCA: marca };
  const d = { ...depsModeloDeVerdad(env, home), declarados: () => [], sinVolcado: async () => true, anota: async () => false };
  assert.deepEqual(opcionesModeloPrivado(d), [
    { id: QWEN4_SC, nombre: "Qwen 4 sin censura" },
    { id: "ollama:qwen4", nombre: "Qwen 4" },
  ]);
  assert.deepEqual(await modeloPrivado(null, d), { ...qwen4Sc, ctx: 131072, effort: "medium" });
  assert.equal(readFileSync(marca, "utf8"), UNIT_QWEN4_SC);
  // Con el sin censura corriendo, elegir «Qwen 4» normal no lo acepta y arranca la unit normal.
  assert.deepEqual(await modeloPrivado("ollama:qwen4", d), { ...qwen4, ctx: 131072, effort: "medium" });
  assert.equal(readFileSync(marca, "utf8"), UNIT_QWEN4);
});

test("leerModelos incluye aliases y Qwen 4 normal no acepta un servidor con qwen4-sincensura", async (t) => {
  const url = `${qwen4.url}/v1/models`;
  t.mock.method(globalThis, "fetch", async (destino: string) => {
    assert.equal(destino, url);
    return Response.json({ data: [{ id: "qwen4", aliases: ["qwen4", QWEN4_SC] }] });
  });
  const real = depsModeloDeVerdad();
  assert.deepEqual(await real.leerModelos!(url), ["qwen4", QWEN4_SC]);

  const { d } = dobles({ qwen: qwen4, qwenSc: qwen4Sc, estado: 200, ctx: 131072 });
  d.leerModelos = async () => ["qwen4", QWEN4_SC];
  const sc = await infoModeloPrivado(null, d);
  assert.equal(sc.elegido, QWEN4_SC);
  assert.equal(sc.nombre, "Qwen 4 sin censura");
  assert.equal(sc.estado, "listo");
  const normal = await infoModeloPrivado("ollama:qwen4", d);
  assert.equal(normal.elegido, "ollama:qwen4");
  assert.equal(normal.estado, "apagado");

  d.leerModelos = async () => ["qwen4"];
  assert.equal((await infoModeloPrivado("ollama:qwen4", d)).estado, "listo");
  assert.equal((await infoModeloPrivado(QWEN4_SC, d)).estado, "apagado");
});

test("leerNiveles lee chat_template_caps.reasoning_effort_levels de /props", async (t) => {
  const url = `${qwen4.url}/props`;
  const d = depsModeloDeVerdad();
  let cuerpo = Response.json({ chat_template_caps: { reasoning_effort_levels: ["low", "high", "xhigh"] } });
  t.mock.method(globalThis, "fetch", async (destino: string) => {
    assert.equal(destino, url);
    return cuerpo;
  });
  assert.deepEqual(await d.leerNiveles!(url), ["low", "high", "xhigh"]);
  for (const respuesta of [
    Response.json({}),
    Response.json({ chat_template_caps: {} }),
    Response.json({ chat_template_caps: { reasoning_effort_levels: [] } }),
    Response.json({ chat_template_caps: { reasoning_effort_levels: "high" } }),
    new Response("{"),
    Response.json({ chat_template_caps: { reasoning_effort_levels: ["low"] } }, { status: 503 }),
  ]) {
    cuerpo = respuesta;
    assert.equal(await d.leerNiveles!(url), null);
  }
});

test("modeloPrivado propaga niveles en sus dos ramas y no pide /props si /slots contesta 200", async () => {
  const niveles = ["low", "high", "xhigh"];
  const q = dobles({ qwen: qwen4, estado: 501, ctx: 131072, niveles });
  assert.deepEqual(await modeloPrivado("ollama:qwen4", q.d), { ...qwen4, ctx: 131072, effort: "medium", niveles });
  assert.deepEqual(q.usados, [
    "levantar:qwen4",
    `sondear:${qwen4.url}/slots`,
    `leerCtx:${qwen4.url}/props`,
    `leerNiveles:${qwen4.url}/props`,
    "sinVolcado:9090",
  ]);
  const l = dobles({ niveles });
  assert.deepEqual(await modeloPrivado("local-a", l.d), {
    url: "http://127.0.0.1:8080", ctx: 8192, modelo: "local-a", effort: "medium", niveles,
  });
  const slots = dobles({ qwen: qwen4, estado: 200, niveles });
  await assert.rejects(modeloPrivado("ollama:qwen4", slots.d), { codigo: "slots" });
  assert.deepEqual(slots.usados, ["levantar:qwen4", `sondear:${qwen4.url}/slots`]);
});

test("ctxDeEntornoUnit saca LLAMA_CTX de la salida de systemctl show", () => {
  assert.equal(ctxDeEntornoUnit("Environment=LLAMA_CTX=131072\n"), 131072);
  assert.equal(ctxDeEntornoUnit('Environment=FOO=1 "LLAMA_CTX=65536" BAR=2\n'), 65536);
  assert.equal(ctxDeEntornoUnit("Environment=FOO=1 LLAMA_CTX=262144 BAR=2\n"), 262144);
  assert.equal(ctxDeEntornoUnit("Environment=OTRO_LLAMA_CTX=999\n"), null);
  assert.equal(ctxDeEntornoUnit("Environment=LLAMA_CTX=0\n"), null);
  assert.equal(ctxDeEntornoUnit("Environment=LLAMA_CTX=abc\n"), null);
  assert.equal(ctxDeEntornoUnit("Environment=\n"), null);
});

test("modeloPrivado reintenta /props tras 503 hasta obtener 131072 y no cae en 32768", async (t) => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"] });
  let intentos = 0;
  const { d } = dobles({ qwen: qwen4, qwenSc: qwen4Sc, estado: 501 });
  delete d.esperar;
  d.leerCtx = async () => {
    intentos++;
    if (intentos < 3) {
      setImmediate(() => t.mock.timers.tick(1000));
      return null;
    }
    return 131072;
  };
  const r = await modeloPrivado(QWEN4_SC, d);
  assert.equal(r.ctx, 131072);
  assert.equal(intentos, 3);
});

test("si /props queda caído, modeloPrivado cae al LLAMA_CTX de la unit o a 131072 (nunca 32768)", async (t) => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"] });
  const unitsPedidas: string[] = [];
  let intentos = 0;
  const { d } = dobles({
    qwen: qwen4,
    qwenSc: qwen4Sc,
    estado: 501,
    ctxUnit: async (unit) => {
      unitsPedidas.push(unit);
      return unit === UNIT_QWEN4_SC ? 98304 : null;
    },
  });
  delete d.esperar;
  d.leerCtx = async () => {
    intentos++;
    if (intentos === 1) setImmediate(() => t.mock.timers.tick(60_000));
    return null;
  };
  assert.equal((await modeloPrivado(QWEN4_SC, d)).ctx, 98304);
  assert.deepEqual(unitsPedidas, [UNIT_QWEN4_SC]);

  intentos = 0;
  assert.equal((await modeloPrivado("ollama:qwen4", d)).ctx, 131072);
  assert.deepEqual(unitsPedidas, [UNIT_QWEN4_SC, UNIT_QWEN4]);
});

test("infoModeloPrivado mientras carga Qwen 4 muestra el contexto de la unit o 131072, nunca 32768", async () => {
  const { d } = dobles({
    qwen: qwen4,
    qwenSc: qwen4Sc,
    estado: 503,
    ctxUnit: async (unit) => (unit === UNIT_QWEN4_SC ? 131072 : 65536),
  });
  const cargandoSc = await infoModeloPrivado(QWEN4_SC, d);
  assert.equal(cargandoSc.estado, "cargando");
  assert.equal(cargandoSc.ctx, 131072);

  const cargandoNormal = await infoModeloPrivado("ollama:qwen4", d, { cargando: true });
  assert.equal(cargandoNormal.estado, "cargando");
  assert.equal(cargandoNormal.ctx, 65536);

  const sinUnit = dobles({ qwen: qwen4, estado: 503 });
  assert.equal((await infoModeloPrivado("ollama:qwen4", sinUnit.d)).ctx, 131072);
});

test("depsModeloDeVerdad lee LLAMA_CTX de la unit una sola vez y cae a 131072 si falla", { skip: process.platform !== "linux" }, async (t) => {
  const home = mkdtempSync(join(tmpdir(), "trama-privado-ctx-unit-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const llamadas = join(home, "llamadas");
  writeFileSync(
    join(home, "systemctl"),
    '#!/bin/sh\nprintf "%s\\n" "$*" >> "$LLAMADAS"\nif [ "$2" = show ] && [ "$5" = "qwen-llama-server-qwen4-sincensura.service" ]; then\n  printf "Environment=FOO=1 LLAMA_CTX=131072\\n"\n  exit 0\nfi\nexit 1\n',
    { mode: 0o700 },
  );
  const d = depsModeloDeVerdad({ PATH: home, LLAMADAS: llamadas }, home);
  assert.equal(await d.ctxUnit!(UNIT_QWEN4_SC), 131072);
  assert.equal(await d.ctxUnit!(UNIT_QWEN4_SC), 131072);
  assert.equal(await d.ctxUnit!(UNIT_QWEN4), null);
  assert.equal(await d.ctxUnit!(UNIT_QWEN4), null);
  const lineas = readFileSync(llamadas, "utf8").trim().split("\n");
  assert.equal(lineas.length, 2);
});

test("una opción que guarda los prompts en disco o en el journal frena el modelo", async () => {
  const base = ["llama-server", "-m", "modelo.gguf", "--port", "8080", "-ctk", "q8_0"];
  for (const extra of [
    ["--slot-save-path", "/x"], ["--slot-save-path=/x"], ["--verbose"], ["-v"], ["--log-file", "/x"], ["--log-verbose"],
    ["--log-prompts"], ["--log-prompts-dir", "/x"], ["--verbose-prompt"], ["-lv", "4"], ["--verbosity=5"], ["--log-verbosity"],
  ]) assert.equal(anotaPrompts([...base, ...extra]), true, extra.join(" "));
  for (const extra of [[], ["-lv", "1"], ["--log-verbosity=3"], ["--log-disable"], ["--log-timestamps"]]) {
    assert.equal(anotaPrompts([...base, ...extra]), false, extra.join(" "));
  }
  for (const v of ["LLAMA_ARG_SLOT_SAVE_PATH=/x", "LLAMA_ARG_LOG_FILE=/x", "LLAMA_LOG_FILE=/x", "LLAMA_ARG_LOG_VERBOSITY=4", "LLAMA_LOG_VERBOSITY=10"]) {
    assert.equal(anotaPrompts(base, [v]), true, v);
  }
  assert.equal(anotaPrompts(base, ["LLAMA_ARG_LOG_VERBOSITY=1", "LLAMA_ARG_ENDPOINT_SLOTS=0", "LLAMA_ARG_LOG_FILE="]), false);
  const { d } = dobles({});
  await assert.rejects(modeloPrivado(null, { ...d, anota: async () => true }), { codigo: "slots" });
});

test("de la unit salen el argv del ExecStart y sus variables", () => {
  const salida = "Environment=LLAMA_CTX=131072 \"LLAMA_ARG_LOG_VERBOSITY=1\"\n"
    + "ExecStart={ path=/opt/llama-server ; argv[]=/opt/llama-server -m m.gguf --log-file /tmp/x ; ignore_errors=no ; start_time=[n/a] }\n";
  const { argv, entorno } = lineaDeUnit(salida);
  assert.deepEqual(argv, ["/opt/llama-server", "-m", "m.gguf", "--log-file", "/tmp/x"]);
  assert.deepEqual(entorno, ["LLAMA_CTX=131072", "LLAMA_ARG_LOG_VERBOSITY=1"]);
});

test("la precarga no arranca una unit que bajaría otro Qwen activo", async () => {
  const sc = "qwen-llama-server-qwen4-sincensura.service";
  const otra = "qwen-llama-server-qwen38.service";
  const deps = (activas: () => Promise<string[]>) => ({
    declarados: () => [], existe: () => false, qwen4: () => null,
    qwen4SinCensura: () => ({ id: "qwen4-sc", nombre: "Qwen", url: "http://127.0.0.1:8080", modelo: "qwen4-sc" }),
    unitsQwen: activas,
  }) as unknown as Parameters<typeof puedePrecargar>[1];
  assert.equal(await puedePrecargar(null, deps(async () => [])), true);
  assert.equal(await puedePrecargar(null, deps(async () => [sc])), true);
  assert.equal(await puedePrecargar(null, deps(async () => [otra])), false);
  assert.equal(await puedePrecargar(null, deps(async () => [sc, otra])), false);
  assert.equal(await puedePrecargar(null, deps(async () => { throw new Error("sin systemd"); })), false);
  assert.deepEqual(unitsDeLista(`  ${otra} loaded active running Qwen\n\n`), [otra]);
});

test("pararModeloPrivado sólo para si sigue activa y manda los errores al log sin tirar", async () => {
  const paradas: string[] = [];
  const errores: unknown[] = [];
  await pararModeloPrivado(UNIT_QWEN4_SC, {
    unitActiva: async () => false,
    pararUnit: async (u) => { paradas.push(u); },
  }, (e) => errores.push(e));
  assert.deepEqual(paradas, []);
  assert.deepEqual(errores, []);

  await pararModeloPrivado(UNIT_QWEN4_SC, {
    unitActiva: async () => true,
    pararUnit: async (u) => { paradas.push(u); },
  }, (e) => errores.push(e));
  assert.deepEqual(paradas, [UNIT_QWEN4_SC]);
  assert.deepEqual(errores, []);

  await pararModeloPrivado(UNIT_QWEN4_SC, {
    unitActiva: async () => true,
    pararUnit: async () => { throw new Error("fallo stop"); },
  }, (e) => errores.push(e));
  assert.equal(errores.length, 1);
  assert.match(String(errores[0]), /fallo stop/);
});

test("modeloPrivado avisa alArrancar en locales declarados sólo si su unit estaba inactiva", async () => {
  for (const yaActiva of [false, true]) {
    const arrancadas: string[] = [];
    const { d } = dobles();
    d.declarados = () => [{ id: "local-a", nombre: "local-a", archivos: ["modelos/local-a.gguf"], unit: "llama-local-a.service" }];
    d.unitActiva = async () => yaActiva;
    await modeloPrivado("local-a", d, { alArrancar: (u) => arrancadas.push(u) });
    assert.deepEqual(arrancadas, yaActiva ? [] : ["llama-local-a.service"]);
  }
});

test("con systemctl falso: avisa si la arrancó Privado y la para al salir; si ya estaba activa o falla stop no rompe", { skip: process.platform !== "linux" }, async (t) => {
  const home = mkdtempSync(join(tmpdir(), "trama-privado-parar-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const ruta = join(home, "modelos.json");
  writeFileSync(ruta, JSON.stringify({ version: 1, locales: [] }));
  const xdg = join(home, "config");
  mkdirSync(join(xdg, "systemd", "user"), { recursive: true });
  writeFileSync(join(xdg, "systemd", "user", UNIT_QWEN4_SC), "");
  const estadoArchivo = join(home, "estado");
  const llamadas = join(home, "llamadas");
  const fallarStop = join(home, "fallar-stop");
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
    '    if [ -f "$FALLAR_STOP" ]; then printf "permiso denegado\\n" >&2; exit 1; fi',
    '    printf "inactive\\n" > "$ESTADO"',
    '    exit 0',
    '    ;;',
    'esac',
  ].join("\n") + "\n", { mode: 0o700 });

  t.mock.method(globalThis, "fetch", async (url: string) => {
    const activo = (() => { try { return readFileSync(estadoArchivo, "utf8").trim() === "active"; } catch { return false; } })();
    if (url === `${qwen4.url}/v1/models`) {
      return activo ? Response.json({ data: [{ id: "qwen4", aliases: ["qwen4", QWEN4_SC] }] }) : new Response(null, { status: 503 });
    }
    if (url === `${qwen4.url}/slots`) return new Response(null, { status: 501 });
    if (url === `${qwen4.url}/props`) return Response.json({ default_generation_settings: { n_ctx: 131072 } });
    return new Response(null, { status: 404 });
  });

  const env = {
    TRAMA_MODELOS: ruta, HILOS_LLAMA_URL: qwen4.url, XDG_CONFIG_HOME: xdg, PATH: home,
    ESTADO: estadoArchivo, LLAMADAS: llamadas, FALLAR_STOP: fallarStop,
  };
  const d = { ...depsModeloDeVerdad(env, home), declarados: () => [], sinVolcado: async () => true, anota: async () => false };

  // 1) Inactiva -> Privado la arranca, avisa alArrancar y pararModeloPrivado corre stop.
  writeFileSync(estadoArchivo, "inactive");
  const arrancadas: string[] = [];
  await modeloPrivado(null, d, { alArrancar: (u) => arrancadas.push(u) });
  assert.deepEqual(arrancadas, [UNIT_QWEN4_SC]);
  const errores: unknown[] = [];
  await pararModeloPrivado(UNIT_QWEN4_SC, d, (e) => errores.push(e));
  assert.deepEqual(errores, []);
  assert.equal(readFileSync(estadoArchivo, "utf8").trim(), "inactive");
  assert.ok(readFileSync(llamadas, "utf8").includes(`--user stop ${UNIT_QWEN4_SC}`));

  // 2) Ya inactiva -> pararModeloPrivado no vuelve a llamar a stop.
  writeFileSync(llamadas, "");
  await pararModeloPrivado(UNIT_QWEN4_SC, d, (e) => errores.push(e));
  assert.doesNotMatch(readFileSync(llamadas, "utf8"), /\bstop\b/);

  // 3) Ya activa (o activating) al abrir -> no se llama a start ni a alArrancar.
  writeFileSync(estadoArchivo, "active");
  writeFileSync(llamadas, "");
  arrancadas.length = 0;
  await modeloPrivado(null, d, { alArrancar: (u) => arrancadas.push(u) });
  assert.deepEqual(arrancadas, []);
  assert.equal(readFileSync(llamadas, "utf8"), "");

  // 4) Si estaba activating, tampoco arranca ni se apropia; pero pararModeloPrivado sí para una unit activating.
  writeFileSync(estadoArchivo, "activating");
  writeFileSync(llamadas, "");
  await pararModeloPrivado(UNIT_QWEN4_SC, d, (e) => errores.push(e));
  assert.match(readFileSync(llamadas, "utf8"), new RegExp(`--user stop ${UNIT_QWEN4_SC}`));

  // 5) Si falla stop, pasa al log (alError) sin rechazar.
  writeFileSync(estadoArchivo, "active");
  writeFileSync(fallarStop, "1");
  await pararModeloPrivado(UNIT_QWEN4_SC, d, (e) => errores.push(e));
  assert.equal(errores.length, 1);
  assert.match(String(errores[0]), /permiso denegado/);
});
