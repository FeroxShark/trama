// Artificial Analysis (electron/artificial-analysis.ts): leer las formas de respuesta que puede tener la API, 401 / 429 con Retry-After,
// la caché de 6 h con reloj inyectado, el servidor falso por HTTP de verdad (header x-api-key, segunda ruta si la primera da 404) y que la
// key no aparezca en ningún mensaje ni en la caché. Sin red real: la API no se puede alcanzar desde los tests.
import { test, after } from "node:test";
import { soloPosix } from "./plataforma.ts";
import assert from "node:assert/strict";
import http from "node:http";
import { readFileSync, rmSync, existsSync } from "node:fs";
import path from "node:path";
import { MAX_PAGINAS_AA, RUTA_AA, VERSION_CACHE_AA, VIGENCIA_AA_MS, bajarLista, estadoAA, leerCacheAA, modeloDe, parsearLista, refrescarAA, reintentarEn, rutaCacheAA, type EsperaAA, type FetchAA } from "../electron/artificial-analysis.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const tmp = carpetaTemporal("aa-");
after(() => rmSync(tmp, { recursive: true, force: true }));
let n = 0;
const ruta = () => path.join(tmp, `c${n++}`, "aa-modelos.json");
const KEY = "aa-super-secreta-123";

const M = (name: string, extra: object = {}) => ({ name, slug: name.toLowerCase().replace(/\W+/g, "-"), model_creator: { name: "Anthropic" }, artificial_analysis_intelligence_index: 60, artificial_analysis_coding_index: 55, artificial_analysis_agentic_index: 50, ...extra });
const resp = (status: number, body: unknown, headers: Record<string, string> = {}) => ({ status, headers: { get: (k: string) => headers[k.toLowerCase()] ?? null }, json: async () => { if (body === "ROTO") throw new Error("json roto"); return body; } });

test("parsearLista: data, arreglo suelto, models; índices sueltos o dentro de evaluations", () => {
  assert.equal(parsearLista({ status: 200, data: [M("A"), M("B")] }).length, 2);
  assert.equal(parsearLista([M("A")]).length, 1);
  assert.equal(parsearLista({ models: [M("A")] }).length, 1);
  const anidado = parsearLista({ data: [{ name: "Claude Opus 5.5", slug: "claude-opus-5-5", creator: "Anthropic", evaluations: { artificial_analysis_intelligence_index: "70.5", artificial_analysis_coding_index: 66, artificial_analysis_agentic_index: null } }] });
  assert.deepEqual(anidado[0], { name: "Claude Opus 5.5", slug: "claude-opus-5-5", creator: "Anthropic", intelligence: 70.5, coding: 66, agentic: null });
  assert.deepEqual(parsearLista({ nada: 1 }), []);
  assert.deepEqual(parsearLista(null), []);
  assert.deepEqual(parsearLista("hola"), []);
});

test("modeloDe: descarta lo que no tiene nombre ni ningún índice; creador como texto o como objeto", () => {
  assert.equal(modeloDe({ name: "X" }), null);
  assert.equal(modeloDe({ artificial_analysis_coding_index: 3 }), null);
  assert.equal(modeloDe(5), null);
  assert.equal(modeloDe({ slug: "x-y", coding_index: 40 })?.name, "x-y");
  assert.equal(modeloDe({ name: "X", model_creator: { slug: "openai" }, intelligence_index: 1 })?.creator, "openai");
  assert.equal(modeloDe({ name: "X", creator: "Z", intelligence_index: 1 })?.creator, "Z");
  assert.equal(modeloDe({ name: "X", intelligence_index: NaN }), null);
});

test("reintentarEn: segundos, fecha HTTP, basura y tope de un día", () => {
  assert.equal(reintentarEn("120", 0), 120);
  assert.equal(reintentarEn(new Date(90_000).toUTCString(), 0), 90);
  assert.equal(reintentarEn("9999999", 0), 86400);
  assert.equal(reintentarEn("mañana", 0), undefined);
  assert.equal(reintentarEn(null, 0), undefined);
});

test("bajarLista: 401 = key mala, 429 = límite con Retry-After, 404 = forma rara (sin ruta vieja), sin red, JSON roto", async () => {
  const por = (f: (u: string) => ReturnType<typeof resp> | Promise<ReturnType<typeof resp>>): FetchAA => async (u) => f(u);
  assert.deepEqual(await bajarLista(KEY, { fetch: por(() => resp(401, {})) }), { ok: false, tipo: "clave" });
  assert.deepEqual(await bajarLista(KEY, { fetch: por(() => resp(403, {})) }), { ok: false, tipo: "clave" });
  assert.deepEqual(await bajarLista(KEY, { fetch: por(() => resp(429, {}, { "retry-after": "3600" })), ahora: () => 0 }), { ok: false, tipo: "limite", reintentarS: 3600 });
  assert.deepEqual(await bajarLista(KEY, { fetch: por(() => resp(429, {})) }), { ok: false, tipo: "limite", reintentarS: undefined });
  assert.deepEqual(await bajarLista("", { fetch: por(() => resp(200, {})) }), { ok: false, tipo: "sin-clave" });
  const vistas: string[] = [];
  const r = await bajarLista(KEY, { fetch: por((u) => (vistas.push(u), resp(200, [M("A")]))) });
  assert.equal(r.ok, true);
  assert.deepEqual(vistas, [`https://artificialanalysis.ai${RUTA_AA}?page=1`]);
  // 200 sin modelos ni paginación: forma rara; 404 no prueba ruta vieja retirada (410)
  assert.deepEqual(await bajarLista(KEY, { fetch: por(() => resp(200, { data: [] })) }), { ok: false, tipo: "forma" });
  assert.deepEqual(await bajarLista(KEY, { fetch: por(() => resp(404, {})) }), { ok: false, tipo: "forma", detalle: "404" });
  assert.equal((await bajarLista(KEY, { fetch: por(() => resp(500, {})) })).ok, false);
  const sinRed = await bajarLista(KEY, { fetch: async () => { throw new Error(`ECONNRESET con ${KEY}`); } });
  assert.equal(sinRed.ok, false);
  assert.equal((sinRed as { tipo: string }).tipo, "red");
  assert.ok(!JSON.stringify(sinRed).includes(KEY), "la key no sale en el motivo");
  assert.equal((await bajarLista(KEY, { fetch: por(() => resp(200, "ROTO")) })).ok, false);
});

test("refrescarAA: baja y guarda; con la caché de menos de 6 h no llama; pasadas las 6 h, sí; forzar ignora la vigencia", async () => {
  const r = ruta();
  let llamadas = 0;
  let ahora = Date.parse("2026-10-25T08:00:00Z");
  const deps = { ruta: r, ahora: () => ahora, espera: { hasta: 0 } as EsperaAA, fetch: (async () => (llamadas++, resp(200, { data: [M("Claude Opus 5.5"), M("Claude Haiku 5.5", { artificial_analysis_coding_index: 40 })] }))) as FetchAA };
  const a = await refrescarAA(KEY, deps);
  assert.deepEqual([a.ok, llamadas], [true, 1]);
  const c = await leerCacheAA(r);
  assert.equal(c?.fetched, "2026-10-25T08:00:00.000Z");
  assert.equal(c?.modelos.length, 2);
  assert.ok(!readFileSync(r, "utf8").includes(KEY), "la caché no lleva la key");
  ahora += VIGENCIA_AA_MS - 1000;
  const b = await refrescarAA(KEY, deps);
  assert.deepEqual([b.ok && b.vigente, llamadas], [true, 1], "de hace menos de 6 h: no llama");
  ahora += 2000;
  const d = await refrescarAA(KEY, deps);
  assert.deepEqual([d.ok && d.vigente, llamadas], [false, 2], "pasadas 6 h: baja de nuevo");
  await refrescarAA(KEY, { ...deps, forzar: true });
  assert.equal(llamadas, 3, "forzar ignora la vigencia");
  assert.deepEqual(await refrescarAA(undefined, deps), { ok: false, tipo: "sin-clave" });
  assert.equal(llamadas, 3);
  assert.deepEqual(await estadoAA(true, r), { version: 1, hayClave: true, fecha: ahora, modelos: 2 });
});

test("un fallo no pisa la caché de antes; 429 espera lo que pide Retry-After y los demás diez minutos; forzar salta la espera", async () => {
  const r = ruta();
  let ahora = Date.parse("2026-10-25T08:00:00Z");
  let modo: "ok" | "429" | "401" | "red" = "ok";
  let llamadas = 0;
  const espera: EsperaAA = { hasta: 0 };
  const fetch: FetchAA = async () => {
    llamadas++;
    if (modo === "429") return resp(429, {}, { "retry-after": "7200" });
    if (modo === "401") return resp(401, {});
    if (modo === "red") throw new Error("sin red");
    return resp(200, [M("A")]);
  };
  const deps = { ruta: r, ahora: () => ahora, espera, fetch };
  await refrescarAA(KEY, deps);
  ahora += VIGENCIA_AA_MS + 1;
  modo = "429";
  assert.deepEqual(await refrescarAA(KEY, deps), { ok: false, tipo: "limite", reintentarS: 7200 });
  assert.equal((await leerCacheAA(r))?.modelos.length, 1, "la caché vieja sigue");
  const antes = llamadas;
  ahora += 3600_000;
  const esperando = await refrescarAA(KEY, deps);
  assert.deepEqual([esperando.ok, llamadas], [false, antes], "dentro del Retry-After no vuelve a llamar");
  assert.equal((esperando as { reintentarS: number }).reintentarS, 3600);
  ahora += 3600_000 + 1;
  modo = "ok";
  assert.equal((await refrescarAA(KEY, deps)).ok, true);
  assert.equal(espera.hasta, 0);
  ahora += VIGENCIA_AA_MS + 1;
  modo = "401";
  assert.deepEqual(await refrescarAA(KEY, deps), { ok: false, tipo: "clave" });
  const n401 = llamadas;
  await refrescarAA(KEY, deps);
  assert.equal(llamadas, n401, "tras un fallo espera diez minutos");
  ahora += 11 * 60_000;
  modo = "red";
  assert.equal((await refrescarAA(KEY, deps)).ok, false);
  modo = "ok";
  assert.equal((await refrescarAA(KEY, { ...deps, forzar: true })).ok, true, "el botón salta la espera");
});

test("servidor falso por HTTP: 5 páginas (los modelos de la foto, con índice, Helium y costo por tarea), 401 sin key, 429 con Retry-After", async () => {
  const foto = JSON.parse(readFileSync(path.join(import.meta.dirname, "..", "..", "motor", "datos", "aa-foto.json"), "utf8")) as {
    indice?: number;
    modelos: { name: string; slug: string; creator?: string; intelligence: number; cost?: number }[];
  };
  // La foto cambia con cada versión: la cuenta sale de ella.
  const total = foto.modelos.length;
  const porPagina = Math.ceil(total / 5);
  assert.ok(total >= 93, `la foto quedó corta: ${total}`);
  // Repartimos los modelos reales en 5 páginas con la forma exacta de `/api/v2/language/models/free` (más ítems sin índice y un repetido).
  const paginas = [0, 1, 2, 3, 4].map((p) => {
    const slice = foto.modelos.slice(p * porPagina, (p + 1) * porPagina).map((m) => ({
      name: m.name,
      slug: m.slug,
      model_creator: { name: m.creator ?? "x" },
      evaluations: { artificial_analysis_intelligence_index: m.intelligence, artificial_analysis_coding_index: null, artificial_analysis_agentic_index: null },
      ...(m.cost !== undefined ? { artificial_analysis_intelligence_index_cost: { total_cost: m.cost * 700, cost_per_task: { total_cost: m.cost } } } : {}),
    }));
    if (p === 1) slice.push({ ...slice[0]! }); // duplicado que se descarta
    slice.push({ name: `Sin indice ${p}`, slug: `sin-indice-${p}`, model_creator: { name: "x" }, evaluations: { artificial_analysis_intelligence_index: null as unknown as number, artificial_analysis_coding_index: null, artificial_analysis_agentic_index: null } });
    return { tier: "free", intelligence_index_version: foto.indice ?? 5.1, pagination: { page: p + 1, page_size: 200, total_pages: 5, has_more: p < 4 }, data: slice };
  });
  const pedidos: { url: string; key: string | undefined }[] = [];
  let modo: "ok" | "limite" | "fallo3" = "ok";
  const srv = http.createServer((req, res) => {
    pedidos.push({ url: req.url!, key: req.headers["x-api-key"] as string | undefined });
    if (req.headers["x-api-key"] !== KEY) return res.writeHead(401).end("{}");
    if (modo === "limite") return res.writeHead(429, { "Retry-After": "90" }).end("{}");
    const u = new URL(req.url!, "http://127.0.0.1");
    if (u.pathname !== RUTA_AA) return res.writeHead(404).end("{}");
    const p = Number(u.searchParams.get("page") || "1");
    if (modo === "fallo3" && p === 3) return res.writeHead(500).end("{}");
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(paginas[p - 1]));
  });
  await new Promise<void>((ok) => srv.listen(0, "127.0.0.1", ok));
  const baseUrl = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
  try {
    const r = ruta();
    const bien = await refrescarAA(KEY, { baseUrl, ruta: r, espera: { hasta: 0 } });
    assert.deepEqual(bien.ok && bien.modelos, total);
    assert.deepEqual(pedidos.map((p) => p.url), [1, 2, 3, 4, 5].map((n) => `${RUTA_AA}?page=${n}`));
    assert.ok(pedidos.every((p) => p.key === KEY));
    const c = await leerCacheAA(r);
    assert.equal(c?.version, VERSION_CACHE_AA);
    assert.equal(c?.indice, 5.1);
    assert.equal(c?.modelos.length, total);
    const porSlug = Object.fromEntries(c!.modelos.map((m) => [m.slug, m]));
    assert.deepEqual([porSlug["gemini-helium"]?.intelligence, porSlug["gemini-helium"]?.cost], [55, 3.8]);
    assert.deepEqual([porSlug["gemini-helium-high"]?.intelligence, porSlug["gemini-helium-high"]?.cost], [50, 2.28]);
    assert.deepEqual([porSlug["gemini-helium-medium"]?.intelligence, porSlug["gemini-helium-medium"]?.cost], [40, 0.91]);
    assert.deepEqual([porSlug["gemini-helium-low"]?.intelligence, porSlug["gemini-helium-low"]?.cost], [25, 0.21]);
    // Falla a mitad de página (página 3 devuelve 500): NO pisa la caché buena con una lista parcial.
    modo = "fallo3";
    const fallo = await refrescarAA(KEY, { baseUrl, ruta: r, forzar: true, espera: { hasta: 0 } });
    assert.equal(fallo.ok, false);
    assert.equal((await leerCacheAA(r))?.modelos.length, total, "la caché buena sigue entera tras fallar en página 3");
    assert.deepEqual(await refrescarAA("otra", { baseUrl, ruta: ruta(), forzar: true, espera: { hasta: 0 } }), { ok: false, tipo: "clave" });
    modo = "limite";
    assert.deepEqual(await refrescarAA(KEY, { baseUrl, ruta: ruta(), forzar: true, espera: { hasta: 0 } }), { ok: false, tipo: "limite", reintentarS: 90 });
  } finally {
    srv.close();
  }
});

test("paginación: tope de MAX_PAGINAS_AA y una caché versión 1 se refresca sola sin esperar 6 h", async () => {
  let nPag = 0;
  const infinita = await bajarLista(KEY, {
    fetch: async () => {
      nPag++;
      return resp(200, { pagination: { page: nPag, total_pages: 99, has_more: true }, data: [M(`M${nPag}`)] });
    },
  });
  assert.equal(infinita.ok, false);
  assert.equal(nPag, MAX_PAGINAS_AA);
  // Caché v1 fresca (< 6 h): se vuelve a bajar sola sin esperar.
  const r = ruta();
  const ahora = Date.parse("2026-12-18T12:00:00Z");
  const { mkdirSync, writeFileSync } = await import("node:fs");
  mkdirSync(path.dirname(r), { recursive: true });
  writeFileSync(r, JSON.stringify({ version: 1, fetched: new Date(ahora - 60_000).toISOString(), modelos: [M("Viejo")] }));
  let llamadas = 0;
  const res = await refrescarAA(KEY, {
    ruta: r,
    ahora: () => ahora,
    espera: { hasta: 0 },
    fetch: async () => (llamadas++, resp(200, { intelligence_index_version: 5.1, pagination: { page: 1, total_pages: 1, has_more: false }, data: [M("Nuevo1"), M("Nuevo2")] })),
  });
  assert.equal(llamadas, 1, "la caché v1 no cuenta como vigente aunque sea de hace 1 min");
  assert.deepEqual(res.ok && [res.vigente, res.modelos], [false, 2]);
  assert.equal((await leerCacheAA(r))?.version, VERSION_CACHE_AA);
});

test("rutaCacheAA: REPARTO_AA manda ('0' la apaga), si no el estado de reparto como el motor; sin archivo o roto no hay caché", { skip: soloPosix("compara rutas POSIX (/e/aa-modelos.json)") }, async () => {
  assert.equal(rutaCacheAA({ REPARTO_AA: "/x/y.json" }), "/x/y.json");
  assert.equal(rutaCacheAA({ REPARTO_AA: "0" }), null);
  assert.equal(rutaCacheAA({ REPARTO_STATE: "/e" }), "/e/aa-modelos.json");
  assert.equal(rutaCacheAA({ PA_STATE: "/p", HOME: "/h" }), "/p/reparto/aa-modelos.json");
  assert.equal(rutaCacheAA({ HOME: "/h" }), "/h/.local/state/pa/reparto/aa-modelos.json");
  assert.equal(await leerCacheAA(path.join(tmp, "no-existe.json")), null);
  assert.equal(await leerCacheAA(null), null);
  assert.deepEqual(await estadoAA(false, path.join(tmp, "no-existe.json")), { version: 1, hayClave: false, fecha: null, modelos: 0 });
  assert.equal(existsSync(path.join(tmp, "no-existe.json")), false);
});

test("modeloDe guarda costo, tokens y tiempo por tarea cuando AA los trae (sueltos o en objetos) y no inventa los que faltan", () => {
  const a = modeloDe({ name: "X (high)", slug: "x-high", coding_index: 40, agentic_index: 38, evaluations: { artificial_analysis_intelligence_index: 46.8 }, cost_per_task: 0.884, tokens_per_task: 120000, time_per_task: 95 })!;
  assert.deepEqual([a.intelligence, a.coding, a.agentic, a.cost, a.tokens, a.time], [46.8, 40, 38, 0.884, 120000, 95]);
  const b = modeloDe({ name: "Y", coding_index: 30, intelligence_index_cost: { total_cost: 12.5 }, intelligence_index_token_counts: { input_tokens: 100, output_tokens: 50 } })!;
  assert.deepEqual([b.cost, b.tokens, b.time], [12.5, 150, undefined]);
  const d = modeloDe({
    name: "Gemini Helium (High)",
    slug: "gemini-helium-high",
    model_creator: { name: "Google" },
    evaluations: { artificial_analysis_intelligence_index: 50, artificial_analysis_coding_index: null, artificial_analysis_agentic_index: null },
    artificial_analysis_intelligence_index_cost: { total_cost: 1699.11, cost_per_task: { total_cost: 2.28 } },
  })!;
  assert.deepEqual([d.intelligence, d.cost], [50, 2.28], "toma cost_per_task.total_cost, no el total de la corrida (1699.11)");
  const c = modeloDe({ name: "Z", coding_index: 30 })!;
  assert.equal("cost" in c || "tokens" in c || "time" in c, false);
});
