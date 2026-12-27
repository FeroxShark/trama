// El estilo de la ventana (`vidrio`, `ventana`, `islas`): lo que entra (preferencias.json, la query, el espejo en localStorage y
// el script de index.html, que pinta antes que nada) se lleva a un valor válido, y el atributo `data-estilo` siempre queda puesto.
// El aspecto de cada estilo es de src/estilos-ventana.css; acá sólo se mira la elección.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { queda } from "./disco-falla.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const raiz = path.join(import.meta.dirname, "..");

// Un DOM mínimo: lo que tocan tipografia.ts y el script de index.html (raíz con estilo, atributos y localStorage).
function dom(search: string, espejo: string | null) {
  const atributos = new Map<string, string>();
  const propiedades = new Map<string, string>();
  const guardado = new Map<string, string>();
  if (espejo !== null) guardado.set("trama.estilo", espejo);
  const raizHtml = {
    style: {
      setProperty: (k: string, v: string) => void propiedades.set(k, v),
      removeProperty: (k: string) => void propiedades.delete(k),
    },
    dataset: {} as Record<string, string>,
    setAttribute: (k: string, v: string) => void atributos.set(k, v),
    getAttribute: (k: string) => atributos.get(k) ?? null,
    removeAttribute: (k: string) => void atributos.delete(k),
  };
  const storage = {
    getItem: (k: string) => guardado.get(k) ?? null,
    setItem: (k: string, v: string) => void guardado.set(k, v),
    removeItem: (k: string) => void guardado.delete(k),
  };
  return { raizHtml, atributos, guardado, storage, location: { search } };
}

/** Carga tipografia.ts limpia con un `location` y un DOM de prueba (el módulo lee la query al cargarse). */
async function cargarTipografia(search: string, espejo: string | null, { conDocumento = true } = {}) {
  const d = dom(search, espejo);
  const globales = globalThis as Record<string, unknown>;
  globales.location = d.location;
  globales.localStorage = d.storage;
  globales.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
  if (conDocumento) globales.document = { documentElement: d.raizHtml };
  else delete globales.document;
  const m = await import(`../src/tipografia.ts?estilo=${Math.random()}`);
  return { m, d };
}

after(() => {
  for (const k of ["location", "localStorage", "matchMedia", "document"]) delete (globalThis as Record<string, unknown>)[k];
});

test("normalizar: lo que no es vidrio, ventana o islas (ni nada) va a vidrio", async () => {
  const { m } = await cargarTipografia("", null, { conDocumento: false });
  assert.deepEqual(m.ESTILOS_VENTANA, ["vidrio", "ventana", "islas"]);
  assert.equal(m.ESTILO_DEF, "vidrio");
  assert.equal(m.normalizar({ estilo: "ventana" }).estilo, "ventana");
  assert.equal(m.normalizar({ estilo: "islas" }).estilo, "islas");
  assert.equal(m.normalizar(null).estilo, "vidrio");
  for (const malo of ["azul", "VENTANA", "", " islas", 1, null, undefined, ["islas"]]) {
    assert.equal(m.normalizar({ estilo: malo as never }).estilo, "vidrio", `valor ${JSON.stringify(malo)}`);
  }
  assert.equal(m.APARIENCIA_DEF.estilo, "vidrio");
});

test("la query gana; si no es válida, el espejo de localStorage; si tampoco, vidrio", async () => {
  const a = await cargarTipografia("?estilo=islas", "ventana");
  assert.equal(a.m.apariencia().estilo, "islas");
  const b = await cargarTipografia("?estilo=mal", "ventana");
  assert.equal(b.m.apariencia().estilo, "ventana");
  const c = await cargarTipografia("?estilo=mal", "basura");
  assert.equal(c.m.apariencia().estilo, "vidrio");
  const d = await cargarTipografia("", null);
  assert.equal(d.m.apariencia().estilo, "vidrio");
  // Al cargar, el atributo queda puesto aunque no haya nada elegido.
  assert.equal(d.d.raizHtml.dataset.estilo, "vidrio");
});

test("cambiarApariencia: cambia al toque, pone <html data-estilo> y espeja en localStorage", async () => {
  const { m, d } = await cargarTipografia("", null);
  let avisos = 0;
  const soltar = m.alCambiarApariencia(() => avisos++);
  try {
    assert.deepEqual(m.cambiarApariencia({ estilo: "ventana" }), { estilo: "ventana" });
    assert.equal(d.raizHtml.dataset.estilo, "ventana");
    assert.equal(d.guardado.get("trama.estilo"), "ventana");
    assert.equal(m.cambiarApariencia({ estilo: "ventana" }), null);
    assert.deepEqual(m.cambiarApariencia({ estilo: "islas" }), { estilo: "islas" });
    assert.equal(d.raizHtml.dataset.estilo, "islas");
    assert.equal(d.guardado.get("trama.estilo"), "islas");
    // Un valor que no se entiende llega como vidrio, y así queda también en el espejo.
    assert.deepEqual(m.cambiarApariencia({ estilo: "raro" as never }), { estilo: "vidrio" });
    assert.equal(d.raizHtml.dataset.estilo, "vidrio");
    assert.equal(d.guardado.get("trama.estilo"), "vidrio");
    assert.equal(avisos, 3);
  } finally {
    soltar();
    m.cambiarApariencia(m.APARIENCIA_DEF);
  }
});

test("el espejo sólo se escribe si se pide (la vista previa no lo deja)", async () => {
  const { m, d } = await cargarTipografia("", null);
  d.guardado.delete("trama.estilo"); // lo que dejó la carga inicial
  m.aplicarEstilo("islas", false);
  assert.equal(d.raizHtml.dataset.estilo, "islas");
  assert.equal(d.guardado.has("trama.estilo"), false);
  m.aplicarEstilo("nada" as never);
  assert.equal(d.raizHtml.dataset.estilo, "vidrio");
});

test("index.html: el primer pintado pone data-estilo con la misma regla (query, espejo, default)", () => {
  const html = readFileSync(path.join(raiz, "index.html"), "utf8");
  // El primer <script> en línea es el de antes del primer pintado (tema, acento, vidrio y estilo).
  const cuerpo = html.match(/<script>\n([\s\S]*?)\n\s*<\/script>/)?.[1];
  assert.ok(cuerpo, "no encuentro el script de antes del primer pintado");
  const primerPintado = (search: string, espejo: string | null) => {
    const d = dom(search, espejo);
    const documento = { documentElement: d.raizHtml };
    const ventana = { carcasa: undefined };
    new Function("location", "document", "localStorage", "matchMedia", "window", cuerpo)(
      d.location,
      documento,
      d.storage,
      () => ({ matches: false }),
      ventana,
    );
    return d.atributos.get("data-estilo");
  };
  assert.equal(primerPintado("?estilo=ventana", null), "ventana");
  assert.equal(primerPintado("?estilo=islas", "ventana"), "islas");
  assert.equal(primerPintado("", "islas"), "islas");
  assert.equal(primerPintado("?estilo=mal", "islas"), "islas");
  assert.equal(primerPintado("?estilo=mal", "mal"), "vidrio");
  assert.equal(primerPintado("", null), "vidrio");
});

// ---- preferencias.json (electron/preferencias.ts): lo que se lee y lo que se guarda ----

const tmp = carpetaTemporal("trama-estilo-");
const estado = path.join(tmp, "estado");
mkdirSync(estado, { recursive: true });
process.env.HILOS_STATE = estado;
process.env.PA_STATE = path.join(tmp, "pa");
after(() => rmSync(tmp, { recursive: true, force: true }));
const prefs = path.join(estado, "preferencias.json");

registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith(".") && spec.endsWith(".js") && ctx.parentURL?.includes("/electron/")) {
      const ts = path.join(path.dirname(fileURLToPath(ctx.parentURL)), spec.slice(0, -3) + ".ts");
      try {
        readFileSync(ts);
        return next(spec.slice(0, -3) + ".ts", ctx);
      } catch {}
    }
    return next(spec, ctx);
  },
});

let n = 0;
async function prefsCon(json: Record<string, unknown>) {
  writeFileSync(prefs, JSON.stringify({ version: 1, effort: {}, ...json }));
  return (await import(`../electron/preferencias.ts?n=${++n}`)) as typeof import("../electron/preferencias.ts");
}

test("preferencias.json: el estilo válido se lee; lo que no se entiende queda en vidrio", async () => {
  assert.equal((await prefsCon({ estilo: "islas" })).aparienciaGuardada().estilo, "islas");
  assert.equal((await prefsCon({ estilo: "ventana" })).aparienciaGuardada().estilo, "ventana");
  assert.equal((await prefsCon({ estilo: "azul" })).aparienciaGuardada().estilo, "vidrio");
  assert.equal((await prefsCon({ estilo: 2 })).aparienciaGuardada().estilo, "vidrio");
  assert.equal((await prefsCon({})).aparienciaGuardada().estilo, "vidrio");
  assert.equal((await prefsCon({ estilo: "islas" })).esEstiloVentana("islas"), true);
  assert.equal((await prefsCon({})).esEstiloVentana("Islas"), false);
});

test("guardarApariencia: escribe un estilo válido y no pisa con uno que no se entiende", async () => {
  const p = await prefsCon({ estilo: "vidrio" });
  await p.guardarApariencia({ estilo: "islas" });
  await queda(prefs, (j) => j.estilo === "islas");
  await p.guardarApariencia({ estilo: "raro" });
  await p.guardarApariencia({ estilo: 7 });
  assert.equal(JSON.parse(readFileSync(prefs, "utf8")).estilo, "islas");
  await p.guardarApariencia({ estilo: "vidrio" });
  await queda(prefs, (j) => j.estilo === "vidrio");
});
