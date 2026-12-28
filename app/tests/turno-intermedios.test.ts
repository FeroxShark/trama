// Un turno del líder conserva los textos intermedios en orden y pliega las herramientas en una sola línea.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import path from "node:path";
import { test } from "node:test";
import { transformSync } from "esbuild";
import { fileURLToPath } from "node:url";

registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith(".") && !path.extname(spec) && ctx.parentURL?.includes("/src/")) {
      const base = path.join(path.dirname(fileURLToPath(ctx.parentURL)), spec);
      for (const f of [base + ".ts", base + ".tsx", path.join(base, "index.ts")])
        if (existsSync(f)) return next(path.relative(path.dirname(fileURLToPath(ctx.parentURL)), f).replace(/\\/g, "/").replace(/^(?!\.)/, "./"), ctx);
    }
    return next(spec, ctx);
  },
  // Node no lee .tsx: se lo pasa por esbuild (viene con vite), con el JSX automático de React.
  load(url, ctx, next) {
    if (url.endsWith(".css")) return { format: "module", source: "export default {};", shortCircuit: true };
    if (!url.endsWith(".tsx")) return next(url, ctx);
    const { code } = transformSync(readFileSync(fileURLToPath(url), "utf8"), { loader: "tsx", format: "esm", jsx: "automatic", sourcefile: url });
    return { format: "module", source: code, shortCircuit: true };
  },
});

// Lo mínimo de navegador que tocan los módulos al cargarse (el reloj escucha la visibilidad de la pestaña).
Object.assign(globalThis, { window: globalThis, matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }), location: { search: "", hash: "" }, document: { documentElement: {}, addEventListener() {}, removeEventListener() {}, getElementsByClassName: () => [], hidden: false, visibilityState: "visible" } });

// El render a texto no trae `getServerSnapshot` (los hooks de idioma y de frases tiernas no lo pasan): se lee el valor de ahora.
createRequire(import.meta.url)("react").useSyncExternalStore = (_suscribir: unknown, leer: () => unknown) => leer();

const { renderToStaticMarkup } = await import("react-dom/server");
const { createElement: h } = await import("react");
const { cambiarIdioma } = await import("../src/i18n/index.ts");
const { turnos } = await import("../src/hilo/turnos.ts");
const { pintorAviso, trabajoEntreSkills, Turno } = await import("../src/hilo/Turno.tsx");
type Mensaje = import("../src/datos/contrato.ts").Mensaje;
type FinVisto = import("../src/hilo/Turno.tsx").FinVisto;

test("al vencer la caché, el reloj vacía el texto y el estilo oculta también las acciones", () => {
  const pintar = pintorAviso(200, "claude-opus-5-5", 50_000);
  assert.ok(pintar(199).texto);
  assert.deepEqual(pintar(200), { texto: "", en: Infinity });
  const css = readFileSync(path.join(import.meta.dirname, "..", "src", "index.css"), "utf8");
  assert.match(css, /\.caja-aviso:has\(> \.caja-aviso-t:empty\)\s*\{\s*display: none;/);
});

const ts = (s: number) => new Date(s * 1000).toISOString();
const el = (i: number, texto: string, herramientas: string[], s: number): Mensaje => ({ i, rol: "assistant", texto, herramientas, ts: ts(s), modelo: "claude-opus-5-5" });
const yo = (i: number, texto: string, s: number): Mensaje => ({ i, rol: "user", texto, herramientas: [], ts: ts(s), modelo: null });
const conSkill = [
  yo(0, "mirá el índice", 100),
  el(1, "Primero leo el log.", ["Read: log", "Skill: revisar"], 105),
  yo(2, "Base directory for this skill: /ejemplo/revisar\nInstrucciones", 110),
];

/** Los tramos y avisos en el mismo orden que en el chat del líder. */
function pintarChat(ms: Mensaje[], { ocupado = false, fin }: { ocupado?: boolean; fin?: FinVisto } = {}) {
  const items = turnos(ms);
  const ultimoTurno = items.findLastIndex((x) => x.tipo === "turno");
  const previos = trabajoEntreSkills(items);
  return renderToStaticMarkup(h("div", null, items.map((x, i) => {
    if (x.tipo === "yo") return null;
    if (x.tipo === "sistema") return h("aside", { key: x.key }, x.s.clase === "skill" ? x.s.dato : x.s.clase);
    return h(Turno, { key: x.key, t: x, vivo: false, enCurso: ocupado && i === ultimoTurno, trabajoPrevio: previos.get(x.key), fin: i === ultimoTurno ? fin : undefined });
  })));
}

/** El primer turno de la charla, pintado como lo pinta la vista (`enCurso`: el modelo todavía responde). */
function pintar(ms: Mensaje[], enCurso = false) {
  const t = turnos(ms).find((x) => x.tipo === "turno");
  assert.ok(t && t.tipo === "turno");
  return renderToStaticMarkup(h("div", null, h(Turno, { t, vivo: false, enCurso })));
}

const dos = [
  yo(0, "mirá el índice", 100),
  el(1, "Primero miro el log.", ["Bash: tail log"], 110),
  el(2, "Se cae el test de migración, ahora miro la migración.", ["Read: migracion.sql", "Grep: version"], 120),
  el(3, "Listo: el test esperaba la versión 7.", [], 130),
];

test("dos textos intermedios con herramientas en medio: los dos se ven, en orden", () => {
  cambiarIdioma("es");
  for (const html of [pintar(dos), pintar(dos.slice(0, 3), true)]) {
    const a = html.indexOf("Primero miro el log.");
    const b = html.indexOf("Se cae el test de migración, ahora miro la migración.");
    assert.ok(a >= 0 && b > a, "los dos textos intermedios están y en orden");
  }
  const fin = pintar(dos);
  const resumen = fin.indexOf("Corrió un comando, leyó un archivo, buscó una vez");
  assert.ok(resumen > fin.indexOf("Se cae el test de migración"));
  assert.ok(fin.indexOf("Listo: el test esperaba la versión 7.") > resumen);
});

test("el trabajo se pliega en un botón por turno y se muestra al terminar", () => {
  const html = pintar(dos);
  assert.equal((html.match(/data-linea-pasos=/g) ?? []).length, 1);
  assert.match(html, /<button[^>]*data-linea-pasos=""[^>]*aria-expanded="false"/);
  assert.doesNotMatch(html, /<ul/);
  assert.doesNotMatch(pintar(dos.slice(0, 3), true), /data-linea-pasos=|<ul/);
});

test("un solo texto (la respuesta): una línea de resumen seguida de la respuesta", () => {
  const html = pintar([yo(0, "x", 1), el(1, "", ["Read: a"], 2), el(2, "Listo.", [], 3)]);
  assert.equal((html.match(/data-linea-pasos=/g) ?? []).length, 1);
  assert.match(html, /1 paso en 2 s.*Leyó un archivo.*Listo\./);
});

test("la tarjeta de skill conserva su lugar y el resumen junta ambos tramos del turno", () => {
  cambiarIdioma("es");
  const html = pintarChat([
    ...conSkill,
    el(3, "Listo.", ["Read: indice"], 120),
    yo(4, "otro pedido", 130),
    el(5, "Corregido.", ["Edit: indice"], 140),
  ]);
  assert.equal((html.match(/data-linea-pasos=/g) ?? []).length, 2);
  assert.match(html, /Primero leo el log\..*<aside>revisar<\/aside>.*3 pasos en 20 s.*Leyó 2 archivos, cargó una skill.*Listo\./);
  assert.match(html, /1 paso en 10 s.*Editó un archivo.*Corregido\./);
});

test("un turno en curso partido por una skill conserva los textos sin adelantar el resumen", () => {
  cambiarIdioma("es");
  const html = pintarChat([...conSkill, el(3, "Ahora miro el índice.", ["Read: indice"], 120)], { ocupado: true });
  assert.match(html, /Primero leo el log\..*<aside>revisar<\/aside>.*Ahora miro el índice\./);
  assert.doesNotMatch(html, /data-linea-pasos=|<ul|cargó una skill/);
});

test("un turno parado pliega los pasos con el estado y la duración del cierre", () => {
  cambiarIdioma("es");
  const html = pintarChat(dos.slice(0, 3), { fin: { estado: "parado", dura: 23 } });
  assert.equal((html.match(/data-linea-pasos=/g) ?? []).length, 1);
  assert.match(html, /aria-expanded="false"[^>]*>.*Parado · 3 pasos en 23 s.*Corrió un comando, leyó un archivo, buscó una vez/);
  assert.doesNotMatch(html, /<ul/);
});

test("otro aviso de sistema corta la unión por skill y cada tramo conserva su resumen", () => {
  cambiarIdioma("es");
  const aviso = { ...yo(3, "", 115), compacto: { auto: false, antes: null } };
  const html = pintarChat([...conSkill, aviso, el(4, "Ahora miro el índice.", ["Edit: indice"], 120)]);
  assert.equal((html.match(/data-linea-pasos=/g) ?? []).length, 2);
  assert.match(html, /Leyó un archivo, cargó una skill.*<aside>revisar<\/aside><aside>compacto<\/aside>.*Editó un archivo.*Ahora miro el índice\./);
  assert.doesNotMatch(html, /<ul/);
});

test("turnos(): `orden` lleva cada texto con las herramientas que usó después, el que contesta incluido", () => {
  const t = turnos(dos).find((x) => x.tipo === "turno");
  assert.ok(t?.tipo === "turno");
  assert.deepEqual(
    t.orden?.map((p) => ({ texto: p.texto, usos: p.usos.length })),
    [
      { texto: "Primero miro el log.", usos: 1 },
      { texto: "Se cae el test de migración, ahora miro la migración.", usos: 2 },
      { texto: "Listo: el test esperaba la versión 7.", usos: 0 },
    ],
  );
});

// B145: el modelo cierra con un resumen, un hook de fin de turno lo hace seguir y el turno termina con otro texto. Con el trabajo plegado
// (`razon`: un líder que muestra su razonamiento) el resumen era sólo el primer renglón de la lista cerrada: desaparecía del chat.
const conHook = [
  yo(0, "arreglá el bug", 100),
  el(1, "", ["Bash: npm test"], 110),
  el(2, "Listo: el bug quedó arreglado y commiteado.\n\nTocó dos archivos.", [], 120),
  el(3, "", ["Bash: git status"], 130),
  el(4, "Verificado: el árbol está limpio.", [], 140),
];

test("B145: el texto de antes de la continuación por un hook queda como mensaje propio con el trabajo plegado", () => {
  cambiarIdioma("es");
  const t = turnos(conHook).find((x) => x.tipo === "turno");
  assert.ok(t?.tipo === "turno");
  assert.deepEqual(t.cerrados, ["Listo: el bug quedó arreglado y commiteado.\n\nTocó dos archivos."]);
  const html = renderToStaticMarkup(h("div", null, h(Turno, { t, vivo: false, enCurso: false, razon: true })));
  const a = html.indexOf("Listo: el bug quedó arreglado y commiteado.");
  assert.ok(a >= 0, "el resumen está en el chat");
  assert.ok(html.indexOf("Tocó dos archivos.") > a, "con su texto entero, no un renglón");
  assert.ok(html.indexOf("Verificado: el árbol está limpio.") > a, "y antes de la respuesta final");
});
