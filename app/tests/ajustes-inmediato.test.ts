// Ajustes se dibuja enseguida: con lo último que contestó el motor (`src/datos/sabido.ts`) y sin esperar a ningún proceso. Acá el dibujo es
// el primero (sin efectos): todavía no se pidió nada, que es lo que ve quien abre Ajustes con el motor ocupado.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { transformSync } from "esbuild";

registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith(".") && !path.extname(spec) && ctx.parentURL?.includes("src")) {
      const base = path.join(path.dirname(fileURLToPath(ctx.parentURL)), spec);
      for (const f of [base + ".ts", base + ".tsx", path.join(base, "index.ts")])
        if (existsSync(f)) return next(path.relative(path.dirname(fileURLToPath(ctx.parentURL)), f).replace(new RegExp("\\\\", "g"), "/").replace(new RegExp("^(?!\\.)"), "./"), ctx);
    }
    return next(spec, ctx);
  },
  load(url, ctx, next) {
    if (url.endsWith(".css")) return { format: "module", source: "export default {};", shortCircuit: true };
    if (url.endsWith("package.json")) return { format: "module", source: `export const version = ${JSON.stringify(JSON.parse(readFileSync(fileURLToPath(url), "utf8")).version)};`, shortCircuit: true };
    if (!url.endsWith(".tsx")) return next(url, ctx);
    const { code } = transformSync(readFileSync(fileURLToPath(url), "utf8"), { loader: "tsx", format: "esm", jsx: "automatic", sourcefile: url });
    return { format: "module", source: code, shortCircuit: true };
  },
});

const noop = () => {};
const nodo = { addEventListener: noop, removeEventListener: noop, style: { setProperty: noop, removeProperty: noop }, dataset: {}, setAttribute: noop, removeAttribute: noop };
Object.assign(globalThis, {
  window: globalThis,
  addEventListener: noop,
  removeEventListener: noop,
  getComputedStyle: () => ({ getPropertyValue: () => "" }),
  matchMedia: () => ({ matches: false, addEventListener: noop, removeEventListener: noop }),
  location: { search: "", hash: "" },
  document: { ...nodo, documentElement: nodo, body: nodo, getElementsByClassName: () => [], querySelector: () => null, querySelectorAll: () => [], hidden: false, visibilityState: "visible" },
});
createRequire(import.meta.url)("react").useSyncExternalStore = (_suscribir: unknown, leer: () => unknown) => leer();

const { renderToStaticMarkup } = await import("react-dom/server");
const { createElement: h } = await import("react");
const { cambiarIdioma, t } = await import("../src/i18n/index.ts");
const { anotarSabido, crearSabido } = await import("../src/datos/sabido.ts");
const { fuentePaneles } = await import("../src/datos/paneles.ts");
const { fuente } = await import("../src/datos/fuente.ts");
const { Panel, precargarAjustes } = await import("../src/paneles/Panel.tsx");
const { Ajustes } = await import("../src/paneles/Ajustes.tsx");
cambiarIdioma("es");

const dibujo = () => renderToStaticMarkup(h(Ajustes));
const filas = (m: string) => [...m.matchAll(/data-opc="([^"]+)"/g)].map((x) => x[1]);

test("sin nada sabido Ajustes se dibuja igual y dice que está mirando", () => {
  const m = dibujo();
  assert.ok(m.includes("aj-raiz") && m.includes("ajustes.idioma"), "el marco y lo que no depende del motor");
  assert.ok(m.includes(t("ajustes.leyendo")));
  assert.ok(m.includes(t("ajustes.cargando")), "los modelos, con su esqueleto");
  assert.ok(m.includes(t("ajustes.locMirando")), "novedades, salud y dictado");
  assert.ok(filas(m).includes("ajustes.sinContestarMin"), "las filas que van a estar ya ocupan su lugar");
});

test("con lo de la vez anterior, el primer dibujo ya trae los datos: no espera a ningún proceso", async () => {
  const pedidos: string[] = [];
  const [ajustes, modelos, opencode, dsh, nim, tabla, locales] = await Promise.all([
    fuentePaneles.ajustes(), fuentePaneles.modelos(), fuentePaneles.estadoOpencode(), fuentePaneles.estadoDsh(), fuentePaneles.estadoNvidia(), fuentePaneles.repartoTabla(), fuente.detectarLocales(),
  ]);
  for (const [k, v] of Object.entries({ ajustes, modelos, opencode, dsh, nim, "reparto-tabla": tabla, locales })) anotarSabido(k, v);
  // De acá en más el motor no contesta nunca.
  for (const f of [fuentePaneles, fuente] as unknown as Record<string, unknown>[])
    for (const k of Object.keys(f)) if (typeof f[k] === "function" && !k.startsWith("al")) f[k] = () => (pedidos.push(k), new Promise(noop));
  const m = dibujo();
  assert.ok(!m.includes(t("ajustes.leyendo")));
  for (const opc of ["ajustes.compactar", "ajustes.mdlLider", "ajustes.mdlWk", "ajustes.ocPrograma", "ajustes.mdlLocales"]) assert.ok(filas(m).includes(opc), opc);
  assert.ok(m.includes("wk-grupo"), "la tabla de workers");
  assert.ok(m.includes("lc-sv"), "los servidores locales");
  assert.deepEqual(pedidos, [], "dibujar no le pide nada al motor: se refresca después");
});

test("con el módulo ya bajado, el panel lo dibuja en el mismo cuadro", async () => {
  const props = { cual: "ajustes", puentePrivado: undefined, barraAbierta: true, alAlternarBarra: noop, alVolver: noop, ramas: {}, tablero: {} } as unknown as Parameters<typeof Panel>[0];
  precargarAjustes();
  await import("../src/paneles/Ajustes.tsx");
  await Promise.resolve();
  assert.ok(renderToStaticMarkup(h(Panel, props)).includes("aj-raiz"));
});

test("lo sabido: el mismo objeto si no cambió, atado a la versión, y lo delicado nunca va a disco", () => {
  const disco = new Map<string, string>();
  const caja = { getItem: (k: string) => disco.get(k) ?? null, setItem: (k: string, v: string) => void disco.set(k, v), removeItem: (k: string) => void disco.delete(k) };
  const s = crearSabido("1.0.0", caja);
  const uno = s.anotar("modelos", { a: 1 });
  assert.equal(s.anotar("modelos", { a: 1 }), uno, "lo mismo no redibuja");
  assert.notEqual(s.anotar("modelos", { a: 2 }), uno);
  s.anotar("modelos", null);
  assert.deepEqual(s.leer("modelos"), { a: 2 }, "no poder leer no borra lo último bueno");
  assert.deepEqual(crearSabido("1.0.0", caja).leer("modelos"), { a: 2 }, "sobrevive a cerrar la ventana");
  assert.equal(crearSabido("1.0.1", caja).leer("modelos"), undefined, "de otra versión no se usa");
  for (const k of ["sudo", "remoto", "mcp"]) s.anotar(k, { x: "secreto" });
  assert.ok(![...disco.values()].some((v) => v.includes("secreto")));
  assert.deepEqual(s.leer("sudo"), { x: "secreto" });
});
