// Cuándo compacta de verdad un chat: la medición con un `claude` de mentira (electron/compacta-real.ts) y que la fila de Ajustes diga ese
// número y ningún otro (src/paneles/AjustesCompactaReal.tsx). El de mentira deja un margen de 41.000, que no es el de Claude Code: si algún día
// alguien escribe el margen a mano, esta prueba lo ve.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { transformSync } from "esbuild";
import { archivoCompacta, medirCompacta, pedidosCompacta, type Compacta, type DepsCompacta, type PedidoCompacta } from "../electron/compacta-real.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const raiz = carpetaTemporal("trama-compacta-");
after(() => rmSync(raiz, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));

const MARGEN = 41_000;
const FALSO = path.join(raiz, "claude-de-mentira.mjs");
writeFileSync(
  FALSO,
  `import { appendFileSync, readFileSync } from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline";
const argv = process.argv.slice(2);
appendFileSync(process.env.FALSO_LOG, JSON.stringify({ argv, claves: Object.keys(process.env) }) + "\\n");
if (argv.includes("--version")) { console.log((process.env.FALSO_VERSION ?? "9.9.9") + " (Claude Code)"); process.exit(0); }
if (process.env.FALSO_MODO === "mudo") process.exit(1);
const lee = (f) => { try { return JSON.parse(readFileSync(f, "utf8")); } catch { return {}; } };
const s = lee(path.join(process.env.CLAUDE_CONFIG_DIR, "settings.json"));
const g = lee(path.join(process.env.CLAUDE_CONFIG_DIR, ".claude.json"));
const env = { ...process.env, ...s.env };
const i = argv.indexOf("--autocompact");
const flag = i < 0 ? null : Number(argv[i + 1]);
const on = !env.DISABLE_COMPACT && !env.DISABLE_AUTO_COMPACT && (s.autoCompactEnabled ?? g.autoCompactEnabled) !== false;
const pisa = Number(env.CLAUDE_CODE_AUTO_COMPACT_WINDOW) || null;
const max = on ? Math.min(pisa ?? flag ?? s.autoCompactWindow ?? 1000000, Number(process.env.FALSO_VENTANA ?? 1000000)) : 1000000;
createInterface({ input: process.stdin }).on("line", (l) => {
  const p = JSON.parse(l);
  if (process.env.FALSO_MODO === "colgado") return;
  console.log(JSON.stringify({ type: "system", subtype: "otra-cosa" }));
  console.log(JSON.stringify({ type: "control_response", response: { subtype: "success", request_id: p.request_id, response: {
    maxTokens: max, rawMaxTokens: max, isAutoCompactEnabled: on, autocompactSource: on ? (pisa ? "env" : "settings") : "auto", ...(on ? { autoCompactThreshold: max - ${MARGEN} } : {}) } } }));
});
setInterval(() => {}, 1000);
`,
);

let n = 0;
type Opciones = { settings?: object; global?: object; env?: Record<string, string>; deps?: Partial<DepsCompacta> };
/** Una casa de prueba con su config de Claude; `corridas()`: cómo se lanzó el de mentira, sin contar los `--version`. */
function casa(o: Opciones = {}) {
  const home = path.join(raiz, `casa-${++n}`);
  const config = path.join(home, "claude");
  const log = path.join(home, "log");
  mkdirSync(config, { recursive: true });
  const escribir = (f: string, j: object) => writeFileSync(path.join(config, f), JSON.stringify(j));
  if (o.settings) escribir("settings.json", o.settings);
  if (o.global) escribir(".claude.json", o.global);
  const d: DepsCompacta = {
    estado: path.join(home, "estado"),
    home,
    env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, CLAUDE_CONFIG_DIR: config, FALSO_LOG: log, ...o.env },
    binario: FALSO,
    comando: (args) => ({ file: process.execPath, args: [FALSO, ...args], verbatim: false }),
    administrado: path.join(home, "no-hay.json"),
    ...o.deps,
  };
  const lineas = () => (existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").map((l) => JSON.parse(l) as { argv: string[]; claves: string[] }) : []);
  return { d, escribir, lineas, corridas: () => lineas().filter((x) => !x.argv.includes("--version")) };
}
const OPUS = "claude-opus-5-6";
const uno = async (d: DepsCompacta, tope: number | null = 380_000): Promise<Compacta> => (await medirCompacta([{ modelo: OPUS, tope }], d))[0]!;
const medida = (r: Compacta) => (assert.ok(r.ok, JSON.stringify(r)), r);

test("el número es el que dice Claude Code, con el entorno y los argumentos de un líder y sin claves de API", async () => {
  const c = casa({ env: { ANTHROPIC_API_KEY: "de-mentira", ANTHROPIC_BASE_URL: "http://x", PA_WORKER: "1", CLAUDE_CODE_CHILD_SESSION: "1" } });
  const r = medida(await uno(c.d));
  assert.deepEqual(r, { ok: true, version: "9.9.9", umbral: 380_000 - MARGEN, ventana: 380_000, causa: null });
  const [l] = c.corridas();
  assert.equal(l!.argv[l!.argv.indexOf("--autocompact") + 1], "380000");
  assert.equal(l!.argv[l!.argv.indexOf("--model") + 1], OPUS);
  for (const a of ["--no-session-persistence", "--strict-mcp-config"]) assert.ok(l!.argv.includes(a), a);
  assert.deepEqual(JSON.parse(l!.argv[l!.argv.indexOf("--settings") + 1]!), { disableAllHooks: true });
  for (const x of c.lineas()) assert.deepEqual(x.claves.filter((k) => /^ANTHROPIC_|^PA_|CHILD_SESSION/.test(k)), []);
});

test("nativo: no pasa el tope y el número sale igual de la medición", async () => {
  const c = casa({ settings: { autoCompactWindow: 300_000 } });
  const r = medida(await uno(c.d, null));
  assert.equal(r.umbral, 300_000 - MARGEN);
  assert.equal(r.causa, null);
  assert.ok(!c.corridas()[0]!.argv.includes("--autocompact"));
});

test("lo guardado: no lanza nada la segunda vez; otro tope, otra configuración, otra versión o un día después, sí", async () => {
  let ahora = 1_000_000;
  const c = casa({ deps: { ahora: () => ahora } });
  await Promise.all([uno(c.d), uno(c.d)]);
  assert.equal(c.lineas().length, 2, "un --version y una medición, aunque se pida dos veces a la vez");
  await uno(c.d);
  assert.equal(c.lineas().length, 2);
  await uno(c.d, 200_000);
  assert.equal(c.corridas().length, 2);
  c.escribir("settings.json", { env: { CLAUDE_CODE_AUTO_COMPACT_WINDOW: "250000" } });
  assert.equal(medida(await uno(c.d)).umbral, 250_000 - MARGEN);
  c.escribir("settings.json", { env: { CLAUDE_CODE_AUTO_COMPACT_WINDOW: "250000" }, theme: "dark" });
  await uno(c.d);
  assert.equal(c.corridas().length, 3, "un ajuste que no tiene que ver no obliga a medir");
  ahora += 25 * 3_600_000;
  await uno(c.d);
  assert.equal(c.corridas().length, 4);
  const otro = path.join(raiz, "claude-nuevo.mjs");
  writeFileSync(otro, "// otro binario");
  const r = medida(await uno({ ...c.d, binario: otro, env: { ...c.d.env, FALSO_VERSION: "10.0.0" } }));
  assert.equal(r.version, "10.0.0");
  assert.equal(c.corridas().length, 5);
});

test("un guardado roto se descarta y se mide", async () => {
  const c = casa();
  mkdirSync(c.d.estado, { recursive: true });
  writeFileSync(archivoCompacta(c.d.estado), '{"version":1,"claude":3,"medidas":{"9.9.9|claude-opus-5-6|380000|":{"ts":1,"huella":"x","r":{"ok":true,"umbral":"347000"}}}}');
  assert.equal(medida(await uno(c.d)).umbral, 380_000 - MARGEN);
});

test("pisado: dice qué manda y en qué archivo; PA_AUTOCOMPACT mide con su tope", async () => {
  const c = casa({ settings: { env: { CLAUDE_CODE_AUTO_COMPACT_WINDOW: "200000" } } });
  const r = medida(await uno(c.d));
  assert.equal(r.umbral, 200_000 - MARGEN);
  assert.deepEqual(r.causa, { que: "CLAUDE_CODE_AUTO_COMPACT_WINDOW", archivo: `~${path.sep}${path.join("claude", "settings.json")}` });
  const p = casa({ deps: { topeEnv: 500_000 } });
  const q = medida(await uno(p.d));
  assert.equal(q.umbral, 500_000 - MARGEN);
  assert.deepEqual(q.causa, { que: "PA_AUTOCOMPACT", archivo: null });
  const v = medida(await uno(casa({ env: { FALSO_VENTANA: "200000" } }).d));
  assert.deepEqual([v.umbral, v.ventana, v.causa], [200_000 - MARGEN, 200_000, { que: null, archivo: null }], "otro tamaño sin causa conocida: se dice, sin adivinar");
});

test("apagado: sin número, con lo que lo apaga y dónde", async () => {
  const S = `~${path.sep}${path.join("claude", "settings.json")}`;
  const casos: [Opciones, { que: string | null; archivo: string | null }][] = [
    [{ env: { DISABLE_AUTO_COMPACT: "1" } }, { que: "DISABLE_AUTO_COMPACT", archivo: null }],
    [{ settings: { env: { DISABLE_COMPACT: "1" } } }, { que: "DISABLE_COMPACT", archivo: S }],
    [{ settings: { autoCompactEnabled: false } }, { que: "autoCompactEnabled", archivo: S }],
    [{ global: { autoCompactEnabled: false } }, { que: "autoCompactEnabled", archivo: `~${path.sep}${path.join("claude", ".claude.json")}` }],
  ];
  const rs = await Promise.all(casos.map(([o]) => uno(casa(o).d)));
  rs.forEach((r, i) => assert.deepEqual([medida(r).umbral, medida(r).causa], [null, casos[i]![1]]));
});

test("sin Claude Code, colgado o sin respuesta: el motivo, ningún número y nada guardado como medido", async () => {
  const sin = casa({ deps: { comando: (args) => ({ file: path.join(raiz, "no-esta"), args, verbatim: false }) } });
  assert.deepEqual(await uno(sin.d), { ok: false, motivo: "sin-claude" });
  const mudo = casa({ env: { FALSO_MODO: "mudo" } });
  assert.deepEqual(await uno(mudo.d), { ok: false, motivo: "sin-respuesta" });
  // Con la versión ya guardada, el tope de tiempo corre sólo para la medición.
  const c = casa();
  await uno(c.d, 100_000);
  const colgado = { ...c.d, env: { ...c.d.env, FALSO_MODO: "colgado" }, topeMs: 300 };
  assert.deepEqual(await uno(colgado), { ok: false, motivo: "tiempo" });
  assert.equal(medida(await uno(c.d)).umbral, 380_000 - MARGEN, "un fallo no queda guardado: la próxima se mide");
});

test("pedidosCompacta: sólo modelos de Claude con un tope posible, y pocos", () => {
  assert.deepEqual(pedidosCompacta([{ modelo: OPUS, tope: null, otro: 1 }]), [{ modelo: OPUS, tope: null }]);
  for (const x of [null, {}, [{ modelo: "--raro", tope: null }], [{ modelo: "gemini-4-argon", tope: null }], [{ modelo: OPUS, tope: 5 }], [{ modelo: OPUS }], Array(9).fill({ modelo: OPUS, tope: null })])
    assert.throws(() => pedidosCompacta(x));
});

// --- Lo que se ve -------------------------------------------------------------------------------------------------------------------------

registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith(".") && !/\.\w+$/.test(spec) && ctx.parentURL?.startsWith("file:")) {
      const dir = path.dirname(fileURLToPath(ctx.parentURL));
      for (const f of [".ts", ".tsx", "/index.ts"]) if (existsSync(path.join(dir, spec + f))) return next(spec + f, ctx);
    }
    return next(spec, ctx);
  },
  load(url, ctx, next) {
    if (url.endsWith(".css")) return { format: "module", source: "export default {};", shortCircuit: true };
    if (!url.endsWith(".tsx")) return next(url, ctx);
    const { code } = transformSync(readFileSync(fileURLToPath(url), "utf8"), { loader: "tsx", format: "esm", jsx: "automatic", sourcefile: url });
    return { format: "module", source: code, shortCircuit: true };
  },
});
const nada = () => {};
Object.assign(globalThis, {
  window: globalThis,
  addEventListener: nada,
  removeEventListener: nada,
  matchMedia: () => ({ matches: false, addEventListener: nada, removeEventListener: nada }),
  location: { search: "", hash: "" },
  document: { documentElement: { addEventListener: nada, removeEventListener: nada }, addEventListener: nada, removeEventListener: nada, getElementsByClassName: () => [], hidden: false, visibilityState: "visible" },
});
createRequire(import.meta.url)("react").useSyncExternalStore = (_s: unknown, leer: () => unknown) => leer();
const { renderToStaticMarkup } = await import("react-dom/server");
const { createElement: h } = await import("react");
const { cambiarIdioma } = await import("../src/i18n/index.ts");
const { CompactaA, CompactaAvisos, CompactaResumen } = await import("../src/paneles/AjustesCompactaReal.tsx");
const { avisosDe, FAMILIAS_MEDIDAS, pedidosDe } = await import("../src/paneles/compacta-vista.ts");
const { borradorDe } = await import("../src/paneles/modelos-borrador.ts");
const { leerConfig } = await import("../electron/modelos-tipos.ts");

const texto = (x: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(x).replace(/<[^>]+>/g, " ").replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/\s+/g, " ").trim();
const borrador = (j: Record<string, unknown> = {}) => borradorDe({ version: 1, ruta: "/x", existe: true, error: null, efectivo: null, config: leerConfig(j) });
const modeloDe = (f: string) => ({ haiku: "claude-haiku-5-5", sonnet: "claude-sonnet-5-6", opus: OPUS })[f]!;

/** De punta a punta: los pedidos del borrador, medidos con el de mentira, como los ve cada fila. */
async function filas(d: DepsCompacta, b = borrador({ autocompact: { por_modelo: { haiku: 100_000, sonnet: 200_000, opus: 380_000 } } })) {
  const l = pedidosDe(b, modeloDe);
  const rs = await medirCompacta(l.map((x) => x.pedido) as PedidoCompacta[], d);
  return { b, rs, medidas: l.map((x, i) => ({ fam: x.fam, r: rs[i] })) };
}

test("la fila dice lo medido, en los dos idiomas, y ningún otro número", async () => {
  const { b, rs, medidas } = await filas(casa().d);
  for (const [lengua, frase, local] of [["es", "Compacta a los", "es-AR"], ["en", "Compacts at", "en-US"]] as const) {
    await cambiarIdioma(lengua);
    FAMILIAS_MEDIDAS.forEach((fam, i) => assert.equal(texto(h(CompactaA, { fam, medidas })), `${frase} ${medida(rs[i]!).umbral!.toLocaleString(local)}`));
  }
  await cambiarIdioma("es");
  assert.equal(texto(h(CompactaResumen, { b, medidas })), "Haiku 100 k Compacta a los 59.000 Sonnet 200 k Compacta a los 159.000 Opus 380 k Compacta a los 339.000");
  assert.equal(texto(h(CompactaAvisos, { medidas })), "");
  assert.equal(texto(h(CompactaA, { fam: "gemini", medidas })), "");
});

test("pisado y apagado: un solo aviso para todas las familias, con qué es y dónde se cambia", async () => {
  await cambiarIdioma("es");
  const pisado = await filas(casa({ settings: { env: { CLAUDE_CODE_AUTO_COMPACT_WINDOW: "200000" } } }).d);
  assert.equal(avisosDe(pisado.medidas).length, 1);
  assert.match(texto(h(CompactaAvisos, { medidas: pisado.medidas })), /^CLAUDE_CODE_AUTO_COMPACT_WINDOW manda sobre el tope que elegís acá\. Se cambia en ~.claude.settings\.json\.$/);
  assert.equal(texto(h(CompactaA, { fam: "opus", medidas: pisado.medidas })), "Compacta a los 159.000");
  const apagado = await filas(casa({ env: { DISABLE_AUTO_COMPACT: "1" } }).d);
  assert.equal(texto(h(CompactaA, { fam: "opus", medidas: apagado.medidas })), "No compacta sola");
  assert.match(texto(h(CompactaAvisos, { medidas: apagado.medidas })), /^DISABLE_AUTO_COMPACT apaga la compactación automática.*variable de entorno/);
});

test("sin medir: queda sólo el tope elegido; mientras mide, lo dice sin número", async () => {
  await cambiarIdioma("es");
  const { b, medidas } = await filas(casa({ env: { FALSO_MODO: "mudo" } }).d);
  assert.equal(texto(h(CompactaResumen, { b, medidas })), "Haiku 100 k Sonnet 200 k Opus 380 k");
  assert.equal(texto(h(CompactaAvisos, { medidas })), "");
  assert.equal(texto(h(CompactaA, { fam: "opus", medidas: [{ fam: "opus", r: undefined }] })), "Midiendo…");
});
