// La estructura de Ajustes (src/paneles/ajustes-nav.ts): el índice de lo que se busca, el buscador, la categoría que se recuerda
// y las marcas de "falta algo". Puro: sin React ni puente. Que cada fila del índice exista en los dos diccionarios es lo que
// evita un buscador que muestra una clave pelada.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

registerHooks({
  resolve(spec, ctx, next) {
    // src/ importa sin extensión: el test lo lleva al .ts.
    if (spec.startsWith(".") && !path.extname(spec) && ctx.parentURL?.startsWith("file:")) {
      const ts = path.join(path.dirname(fileURLToPath(ctx.parentURL)), spec + ".ts");
      if (existsSync(ts)) return next(pathToFileURL(ts).href, ctx);
    }
    return next(spec, ctx);
  },
});

const nav = await import("../src/paneles/ajustes-nav.ts");
const { cambiarIdioma, t } = await import("../src/i18n/index.ts");
const en = (await import("../src/i18n/en.ts")).en as Record<string, string>;
const { es } = (await import("../src/i18n/es.ts")) as { es: Record<string, string> };
const { CATS, GRUPOS, ITEMS, buscar, normalizar, categoria, detalleDeAjustes, volverACategorias, irA, efectiva, marcar, marcasDe, varsDe, declarar, presentesDe, deVariante, inicial, reiniciar, suscribir, pendienteDeMostrar } = nav;

beforeEach(() => {
  reiniciar();
  cambiarIdioma("es");
});

const tr = (k: string) => t(k as never);
const nombreCat = (c: string) => tr(`aj.cat.${c}`);

test("cada fila del índice y cada categoría tienen texto en inglés y en español", () => {
  const claves = [...ITEMS.flatMap((i) => [i.nombre, i.que].filter(Boolean) as string[]), ...CATS.flatMap((c) => [`aj.cat.${c}`, `aj.cat.${c}Que`])];
  for (const k of claves) {
    assert.ok(k in en, `en: falta ${k}`);
    assert.ok(k in es, `es: falta ${k}`);
  }
  assert.equal(new Set(ITEMS.map((i) => i.nombre)).size, ITEMS.length, "una fila repetida en el índice");
  for (const c of CATS) assert.ok(ITEMS.some((i) => i.cat === c) || c === "cuentas", `la categoría ${c} no tiene nada que buscar`);
});

test("la barra agrupa las 13 categorías bajo tres títulos, cada una en un solo grupo, y los títulos existen en los dos idiomas", () => {
  const todas = GRUPOS.flatMap((g: { cats: string[] }) => g.cats);
  assert.equal(GRUPOS.length, 3);
  assert.deepEqual([...todas].sort(), [...CATS].sort(), "cada categoría va en un grupo y sólo en uno");
  for (const g of GRUPOS as { titulo: string }[]) {
    assert.ok(g.titulo in en && g.titulo in es, `falta el título ${g.titulo}`);
  }
  assert.deepEqual((GRUPOS as { titulo: string }[]).map((g) => en[g.titulo]), ["Models & quotas", "Connections", "Trama"]);
});

test("cada fila del índice está dibujada con su data-opc (el salto la encuentra)", () => {
  const fuente = ["../barra/TarjetaPlanDia.tsx", "Ajustes.tsx", "AjustesApariencia.tsx", "AjustesLimpieza.tsx", "AjustesModelos.tsx", "AjustesAyudantes.tsx", "AjustesWorkers.tsx", "AjustesEditar.tsx", "AjustesCuentas.tsx", "AjustesCarcasa.tsx", "AjustesNovedades.tsx", "AjustesTrama.tsx", "AjustesCupos.tsx", "AjustesCreditos.tsx", "AjustesCierre.tsx", "AjustesSinContestar.tsx", "AjustesCompactar.tsx", "AjustesDsh.tsx", "AjustesOpencode.tsx", "AjustesNvidia.tsx", "AjustesConectores.tsx", "AjustesGuia.tsx", "AjustesProyectos.tsx", "AjustesVolver.tsx", "AjustesSudo.tsx", "AjustesMemoriaBuscable.tsx", "AjustesPrivado.tsx", "AjustesConsultas.tsx", "orq/EquipoDibujo.tsx", "orq/HojaModelo.tsx", "orq/ReglasLider.tsx"]
    .map((f) => readFileSync(path.join(import.meta.dirname, "..", "src", "paneles", f), "utf8"))
    .join("\n");
  // Los tipos de worker se dibujan con la clave armada (`mdl.t.${tipo}`); el resto, con su clave literal.
  for (const i of ITEMS.filter((x) => !x.nombre.startsWith("mdl.t.") && !x.nombre.startsWith("guia."))) assert.ok(fuente.includes(`"${i.nombre}"`), `ninguna fila usa ${i.nombre}`);
  // Los temas de la Guía se dibujan con la clave armada (`guia.${id}`): cada id de TEMAS tiene su fila en el índice.
  const guia = readFileSync(path.join(import.meta.dirname, "..", "src", "paneles", "AjustesGuia.tsx"), "utf8");
  for (const i of ITEMS.filter((x) => x.nombre.startsWith("guia."))) assert.ok(guia.includes(`id: "${i.nombre.slice(5)}"`), `la Guía no dibuja ${i.nombre}`);
});

test("normalizar saca tildes y mayúsculas", () => {
  assert.equal(normalizar("Sesión Ñandú"), "sesion nandu");
});

test("buscar por título, descripción y sinónimo, con o sin tildes y en cualquier orden de palabras", () => {
  const f = (q: string) => buscar(q, tr, nombreCat).map((r) => r.item.nombre);
  assert.ok(f("idioma").includes("ajustes.idioma"));
  assert.ok(f("language").includes("ajustes.idioma"), "sinónimo en inglés");
  assert.ok(f("telefono puerto").includes("ajustes.celPuerto"), "dos palabras, sin tilde");
  assert.ok(f("ollama").includes("ajustes.mdlLocales"));
  assert.ok(f("salud").includes("salud.titulo"), "el bloque Salud de Actualizaciones");
  assert.ok(f("health").includes("salud.titulo"), "sinónimo en inglés");
  assert.ok(f("compactacion").includes("ajustes.compactar"));
  assert.ok(f("acento").includes("ajustes.acento"));
  assert.ok(f("personalizado").includes("ajustes.temaMio"));
  assert.ok(f("internet").includes("aj.privado.internet"));
  assert.deepEqual(f("zzzxqy"), []);
  assert.deepEqual(f("   "), []);
});

test("la sección «Memoria buscable» se encuentra buscando memoria o buscar, y también por lo que tiene adentro", () => {
  const f = (q: string) => buscar(q, tr, nombreCat).map((r) => r.item.nombre);
  for (const q of ["memoria", "memory", "buscar", "search", "reindexar", "embeddings", "carpetas extra"]) assert.ok(f(q).includes("memoria.ajustes.activar"), `no aparece con «${q}»`);
  cambiarIdioma("en");
  for (const q of ["memory", "search"]) assert.ok(f(q).includes("memoria.ajustes.activar"), `no aparece con «${q}» en inglés`);
});

test("buscar pone primero lo que tiene la palabra en el título y respeta el tope", () => {
  const r = buscar("modelo", tr, nombreCat, () => true, 3);
  assert.ok(r.length <= 3);
  const todos = buscar("a", tr, nombreCat, () => true, 100);
  assert.ok(todos.length > 8);
  assert.equal(buscar("a", tr, nombreCat).length, 8);
});

test("buscar no ofrece lo de una categoría que no existe en esta máquina", () => {
  const sinCuentas = (c: string) => c !== "cuentas";
  assert.ok(buscar("claude", tr, nombreCat).some((r) => r.item.cat === "cuentas"));
  assert.ok(!buscar("claude", tr, nombreCat, sinCuentas as never).some((r) => r.item.cat === "cuentas"));
});

test("sin elegir, no hay categoría; irA la fija, la pide mostrar y avisa una vez", () => {
  assert.equal(categoria(), null);
  let avisos = 0;
  const baja = suscribir(() => avisos++);
  irA("cupos", "cu.topes");
  assert.equal(categoria(), "cupos");
  assert.equal(pendienteDeMostrar()?.opc, "cu.topes");
  assert.ok(avisos >= 1);
  baja();
});

test("irA con foco (el «Poner clave» de NVIDIA NIM) lleva a la fila de la clave en OpenCode y pide el cursor en su campo", () => {
  irA("opencode", "ajustes.nimClave", true);
  assert.equal(categoria(), "opencode");
  assert.deepEqual({ opc: pendienteDeMostrar()?.opc, foco: pendienteDeMostrar()?.foco }, { opc: "ajustes.nimClave", foco: true });
  irA("opencode", "ajustes.nimClave");
  assert.equal(pendienteDeMostrar()?.foco, undefined);
  assert.ok(ITEMS.some((i) => i.cat === "opencode" && i.nombre === "ajustes.nimClave"));
});

test("efectiva: la recordada si existe en esta máquina; si no, la primera que haya", () => {
  irA("cuentas");
  assert.equal(
    efectiva((c) => c !== "cuentas"),
    "modelos",
  );
  assert.equal(
    efectiva(() => true),
    "cuentas",
  );
  reiniciar();
  assert.equal(
    efectiva((c) => c === "general"),
    "general",
  );
});

test("inicial sólo vale si todavía no se eligió ninguna", () => {
  inicial("locales");
  assert.equal(categoria(), "locales");
  inicial("general");
  assert.equal(categoria(), "locales");
});

test("en el celular la categoría recordada no abre el detalle hasta elegirla", () => {
  inicial("modelos");
  assert.equal(detalleDeAjustes(), null);
  irA("modelos", "ajustes.mdlLider");
  assert.equal(detalleDeAjustes(), "modelos");
  volverACategorias();
  assert.equal(detalleDeAjustes(), null);
  assert.equal(categoria(), "modelos");
  assert.equal(pendienteDeMostrar(), null);
  irA("modelos");
  assert.equal(detalleDeAjustes(), "modelos");
});

test("un salto nuevo deja de resaltar la fila de la categoría anterior", () => {
  irA("modelos", "ajustes.mdlLider");
  irA("general");
  assert.equal(detalleDeAjustes(), "general");
  assert.equal(pendienteDeMostrar(), null);
});

test("las marcas se anotan, se limpian y no avisan si no cambian", () => {
  let avisos = 0;
  suscribir(() => avisos++);
  marcar("cuentas", "aj.marca.sinConectar", { quien: "Gemini" });
  assert.equal(marcasDe().cuentas, "aj.marca.sinConectar");
  assert.deepEqual(varsDe("cuentas"), { quien: "Gemini" });
  const n = avisos;
  marcar("cuentas", "aj.marca.sinConectar", { quien: "Gemini" });
  assert.equal(avisos, n);
  marcar("cuentas", null);
  assert.equal(marcasDe().cuentas, null);
  assert.equal(t("aj.marca.sinConectar", { quien: "Gemini" }), "Gemini sin conectar");
});

test("declarar anota qué categorías existen", () => {
  assert.equal(presentesDe().celular, undefined);
  declarar("celular", true);
  assert.equal(presentesDe().celular, true);
  declarar("celular", false);
  assert.equal(presentesDe().celular, false);
});

test("cada variante de captura de Ajustes cae en la categoría de lo que muestra", () => {
  assert.equal(deVariante("cuentas-una"), "cuentas");
  assert.equal(deVariante("carcasa-restos"), "actualizaciones");
  assert.equal(deVariante("mdl-agregar"), "locales");
  assert.equal(deVariante("mdl-tope"), "cupos");
  assert.equal(deVariante("nim"), "opencode");
  assert.equal(deVariante("cupos-nim"), "cupos");
  assert.equal(deVariante("celular"), "celular");
  assert.equal(deVariante("mdl-lider"), "modelos");
  assert.equal(deVariante("fuente"), "apariencia");
  assert.equal(deVariante("privado"), "privado");
  assert.equal(deVariante(undefined), null);
});
