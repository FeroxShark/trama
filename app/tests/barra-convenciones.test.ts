// Las señales de la barra que no se pueden volver a perder (src/barra/CONVENCIONES.md): el rayito con su tiempo en un hilo caliente, las
// coronas del líder, el ✓ de un líder sólo con «Terminó» y el punto que late en lo que corre. Se prueban sobre el render de las filas, con datos inventados.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import path from "node:path";
import { mock, test } from "node:test";
import { fileURLToPath } from "node:url";
import { transformSync } from "esbuild";
import type { Rama } from "../src/barra/arbol.ts";
import type { Resumen } from "../src/barra/riel-lista-logica.ts";
import type { Estado, Hilo, Lider } from "../src/datos/contrato.ts";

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
    if (/\.(png|svg|jpg|webp|woff2?)$/.test(url)) return { format: "module", source: "export default '';", shortCircuit: true };
    if (!url.endsWith(".tsx")) return next(url, ctx);
    const { code } = transformSync(readFileSync(fileURLToPath(url), "utf8"), { loader: "tsx", format: "esm", jsx: "automatic", sourcefile: url });
    return { format: "module", source: code, shortCircuit: true };
  },
});

const noop = () => {};
Object.assign(globalThis, {
  window: globalThis,
  addEventListener: noop,
  removeEventListener: noop,
  matchMedia: () => ({ matches: false, addEventListener: noop, removeEventListener: noop }),
  location: { search: "", hash: "" },
  document: {
    documentElement: { addEventListener: noop, removeEventListener: noop, style: { setProperty: noop, removeProperty: noop }, setAttribute: noop, removeAttribute: noop },
    addEventListener: noop,
    removeEventListener: noop,
    getElementsByClassName: () => [],
    hidden: false,
    visibilityState: "visible",
  },
});
createRequire(import.meta.url)("react").useSyncExternalStore = (_suscribir: unknown, leer: () => unknown) => leer();

const { renderToStaticMarkup } = await import("react-dom/server");
const { createElement: h } = await import("react");
const { cambiarIdioma } = await import("../src/i18n/index.ts");
const { es } = await import("../src/i18n/es.ts");
const { en } = await import("../src/i18n/en.ts");
const { Fila, FilaLider, PliegueTerminados } = await import("../src/barra/Fila.tsx");
const { pintorSigue } = await import("../src/barra/Espera.tsx");
const { Carpeta, accionesFiltro, cabecerasDeLista, despliegueDeLista } = await import("../src/barra/Barra.tsx");
const { filasVisibles } = await import("../src/barra/arbol.ts");
const { fichasRiel, leerAperturas } = await import("../src/barra/riel-lista-logica.ts");
const { pintorCache, pintorDura, pintorEdad, pintorHace } = await import("../src/tiempo.ts");
cambiarIdioma("es");

// El reloj, quieto al mediodía: pasada la medianoche, lo que empezó hace 4 minutos es de «ayer» y el tooltip lo dice.
mock.timers.enable({ apis: ["Date"], now: new Date(2026, 9, 14, 12).getTime() });
const AHORA = Math.floor(Date.now() / 1000);
const CALIENTE = { cache_ttl_s: 3600, cache_vence: AHORA + 21 * 60 + 10 };

const lider = (extra: Partial<Lider> = {}): Lider => ({
  id: "s-inventado",
  nombre: "lider-inventado",
  proyecto: "atlas",
  titulo: "Opus 5.5",
  actividad: AHORA - 300,
  creado: AHORA - 3600,
  cache_ttl_s: null,
  cache_vence: null,
  origen: "terminal",
  pid: 4242,
  vivo: true,
  ocupado: false,
  modelo: "claude-opus-5-5",
  effort: "high",
  ...extra,
});

const hilo = (estado: Estado, extra: Partial<Hilo> = {}): Hilo => ({
  id: "20261003-100000-10000",
  tarea: "Tarea inventada",
  proyecto: "atlas",
  estado,
  modelo: "claude-opus-5-5",
  effort: "medium",
  origen: "jefe",
  jefe: null,
  jefe_id: null,
  sigue_de: null,
  en_cola: false,
  inicio: AHORA - 600,
  duracion_s: estado === "trabajando" ? null : 300,
  puesto: "1",
  rama: null,
  commits: 0,
  decision: null,
  decision_nada: null,
  resultado: null,
  archivado: false,
  leer: false,
  cache_ttl_s: null,
  cache_vence: null,
  cache_frio: null,
  cache_modelo: null,
  ...extra,
});

const pintaLider = (l: Lider, vivos = 0, atencion: "fallo" | "decision" | null = null) =>
  renderToStaticMarkup(h(FilaLider, { l, activa: false, settle: null, atencion, vivos, alAbrir: noop, alCerrar: noop, alSettle: noop }));
const pintaFila = (x: Hilo, resto: Partial<Parameters<typeof Fila>[0]> = {}) =>
  renderToStaticMarkup(h(Fila, { h: x, estado: x.estado, cursor: false, activa: false, nuevo: false, error: null, settle: null, alAbrir: noop, alCerrar: noop, quieta: true, ...resto }));

const leer = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");

/** Las marcas de una palomita en el HTML: el glifo, su trazo y el carácter. */
const conPalomita = (html: string) => /data-g="termino"|M5 12\.5l4\.5 4\.5L19 7\.5|✓|lucide-check/.test(html);

test("el rayito: un líder caliente lleva su tiempo a la vista, también sin el mouse encima", () => {
  const html = pintaLider(lider(CALIENTE));
  assert.match(html, /class="cache"/, "la fila no pinta el reloj del caché");
  assert.equal(pintorCache("t", CALIENTE.cache_vence, 3600, false)(AHORA).texto, "21m");
  // El rayo es el ::before de .cache, y nada lo esconde en la lista.
  const base = leer("../src/index.css");
  assert.match(base, /\.cache::before \{[^}]*mask: url\("data:image\/svg/);
  const riel = leer("../src/barra/riel-estilos.css");
  const regla = riel.match(/\n\.lista \.fila \.cache \{[^}]*\}/)?.[0] ?? "";
  assert.ok(regla, "falta la regla del caché en la lista");
  assert.doesNotMatch(regla, /display: none/);
  assert.doesNotMatch(riel, /\.lista \.lw:hover \.fila \.cache/, "el caché no puede ser sólo del hover");
});

test("el rayito: vencido dice Uncached y apaga, sin rayo; sin caché (otro motor) no hay nada", () => {
  const frio = pintorCache("f", AHORA - 60, 3600, false)(AHORA);
  assert.equal(frio.texto, "Uncached");
  assert.equal(frio.attrs?.["data-frio"], "");
  assert.doesNotMatch(pintaLider(lider({ cache_vence: null })), /class="cache"/);
  assert.doesNotMatch(pintaLider(lider({ ...CALIENTE, modelo: "opencode:opencode/deepseek-v4.1-flash-free" })), /class="cache"/);
  assert.doesNotMatch(pintaLider(lider({ ...CALIENTE, modelo: "dsh:deepseek/deepseek-v4-flash" })), /class="cache"/);
});

test("el rayito en Codex y Gemini: señal informativa sin vencimiento inventado y sin marcar frío por reloj", () => {
  const codex = pintaLider(lider({ modelo: "codex:gpt-6.2-sol", cache_vence: null, cache_ttl_s: null }));
  assert.match(codex, /class="cache" data-codex=""[^>]*data-tip="Caché de ChatGPT: sin vencimiento informado/);
  assert.match(codex, /class="cache" data-codex=""[^>]*aria-label="Caché de ChatGPT: sin vencimiento informado/);
  assert.match(codex, /class="cache" data-codex=""[^>]*>\?<\/span>/);
  assert.doesNotMatch(codex, /data-frio/, "nunca marca frío por reloj");
  assert.doesNotMatch(pintaLider(lider({ modelo: "codex:gpt-6.2-sol", actividad: 0 })), /class="cache"/);
  assert.doesNotMatch(pintaLider(lider({ modelo: "codex:gpt-6.2-sol", caido: "cerro", vivo: false })), /class="cache"/);
  assert.doesNotMatch(pintaLider(lider({ modelo: "codex:gpt-6.2-sol", subagentes: 1 })), /class="cache"/);
  assert.equal(es["cache.codexTip"].length > 0 && en["cache.codexTip"].length > 0, true);

  for (const modeloGemini of ["gemini-4-argon", "gemini-3.8-flash", "agy:claude-opus-5-5"]) {
    const gem = pintaLider(lider({ modelo: modeloGemini, cache_vence: null, cache_ttl_s: null }));
    assert.match(gem, /class="cache" data-gemini=""[^>]*data-tip="Caché de Gemini: implícita de Google/, modeloGemini);
    assert.match(gem, /class="cache" data-gemini=""[^>]*aria-label="Caché de Gemini: implícita de Google/, modeloGemini);
    assert.match(gem, /class="cache" data-gemini=""[^>]*>\?<\/span>/, modeloGemini);
    assert.doesNotMatch(gem, /data-frio/, modeloGemini);
    assert.doesNotMatch(pintaLider(lider({ modelo: modeloGemini, actividad: 0 })), /class="cache"/, modeloGemini);
    assert.doesNotMatch(pintaLider(lider({ modelo: modeloGemini, caido: "cerro", vivo: false })), /class="cache"/, modeloGemini);
    assert.doesNotMatch(pintaLider(lider({ modelo: modeloGemini, subagentes: 1 })), /class="cache"/, modeloGemini);
  }
  assert.equal(es["cache.geminiTip"].length > 0 && en["cache.geminiTip"].length > 0, true);
});

test("la marca única del modelo (logo, nombre, dial y esfuerzo) va en cada worker y en el líder, sin caja ni figuras de color", () => {
  const w = pintaFila(hilo("trabajando", { modelo: "claude-sonnet-5-5", effort: "high" }));
  assert.match(w, /data-chip-mod[^>]*><span class="marca-modelo" data-tam="compacto"[^>]*role="img" aria-label="Sonnet 5\.5, esfuerzo high" data-tip="Sonnet 5\.5, esfuerzo high"/);
  assert.match(w, /<span class="mm-nombre" aria-hidden="true">Sonnet 5\.5<\/span>.*<span class="mm-palabra" aria-hidden="true">high<\/span>/);
  assert.match(w, /class="mm-aguja"[^>]*style="rotate:0deg"/, "high deja la aguja del dial en el medio");
  assert.match(pintaFila(hilo("listo")), /data-chip-mod/);
  assert.match(pintaLider(lider()), /aria-label="Opus 5\.5, esfuerzo high"/);
  assert.doesNotMatch(pintaLider(lider({ modelo: null })), /data-chip-mod/);
  assert.doesNotMatch(pintaLider(lider({ caido: "murio" })), /data-chip-mod/, "un líder sin proceso ya dice Murió");
  // Sin esfuerzo conocido, la marca va sin barritas ni palabra; sin fabricante conocido, con el ícono genérico.
  const sin = pintaFila(hilo("listo", { modelo: "claude-opus-5-5", effort: "-" }));
  assert.doesNotMatch(sin, /mm-barras|mm-palabra/);
  assert.match(pintaFila(hilo("listo", { modelo: "ollama:qwen3-30b", effort: "off" })), /data-fab="generico"[^>]*>.*<svg/);
  assert.match(pintaFila(hilo("listo", { modelo: "gemini-3.8-flash-high" })), /data-fab="google"/, "Gemini lleva su estrella");
  assert.doesNotMatch(w, /class="mf"|data-familia/, "ya no hay figuras de color por familia");
  // La palabra del esfuerzo pasa al tooltip (y al aria-label) con el CSS cuando no entra: no se saca del render.
  const riel = leer("../src/barra/riel-estilos.css");
  assert.match(riel, /\.lista \.fila \.chip-mod \{[^}]*flex:\s*none/, "la marca no cede");
  assert.match(leer("../src/ui/marca-modelo-estilos.css"), /@container \(max-width: 340px\) \{\s*\.acople-panel-cuerpo \.lista \.marca-modelo\[data-tam="compacto"\] \.mm-palabra \{\s*display: none/);
  assert.match(leer("../src/barra/CONVENCIONES.md"), /Marca única del modelo/);
});

test("lo que corre dice «corre 4 m» y desde cuándo en el tooltip; Uncached pasa al tooltip y a la vista queda un anillo", () => {
  const corre = pintaFila(hilo("trabajando", { inicio: AHORA - 240 }));
  assert.match(corre, /class="cuando" data-tip="Empezó \d/);
  assert.equal(pintorDura(AHORA - 240, () => "corre ")(AHORA).texto, "corre 4 m");
  assert.doesNotMatch(pintaFila(hilo("listo")), /Empezó/);
  const frio = pintorCache("f2", AHORA - 60, 3600, false)(AHORA);
  assert.match(String(frio.attrs?.["data-tip"]), /próximo mensaje.*más cupo/);
  const riel = leer("../src/barra/riel-estilos.css");
  assert.match(riel, /\.lista \.fila \.cache\[data-frio\] \{\s*font-size: 0;/, "la palabra no se ve (queda para el lector de pantalla)");
});

test("sin cajas (#2988): modelo y rayito sin fondo, cabecera de proyecto sin tinte y filas frías apagadas", () => {
  const riel = leer("../src/barra/riel-estilos.css");
  const chip = riel.match(/\n\.lista \.fila \.chip-mod \{[^}]*\}/)?.[0] ?? "";
  assert.ok(chip);
  assert.doesNotMatch(chip, /background|padding|border-radius/);
  assert.match(riel, /\n\.lista \.fila \.cache \{[^}]*padding: 0;\s*background: none;/);
  assert.doesNotMatch(riel, /--proy-fondo/);
  assert.match(riel, /\.barra-col \.proy\[data-viendo\] > \.proy-cab \.proy-nom \{\s*font-weight: 700;/, "la que se mira se marca con peso, no sólo color");
  assert.match(riel, /\.w\[data-apagada\] > \.fila\.wbtn[^{]*:is\(\.chip-mod, \.cuando\) \{\s*color: var\(--txt-4\)/, "fría: la marca en gris");
  assert.match(riel, /\.lider:is\(\[data-caido\], \[data-calmo\]:has\(\.cache\[data-frio\]\)\)/);
  assert.match(leer("../src/barra/CONVENCIONES.md"), /Fila fría/);
});

test("las coronas: cada estado del líder la lleva, con el suyo", () => {
  const casos: [string, string][] = [
    [pintaLider(lider()), "quieto"],
    [pintaLider(lider({ ocupado: true })), "responde"],
    [pintaLider(lider(), 2), "dirige"],
    [pintaLider(lider({ caido: "murio", vivo: false })), "murio"],
    [pintaLider(lider({ caido: "cerro", vivo: false })), "cerrado"],
  ];
  for (const [html, estado] of casos) {
    assert.match(html, new RegExp(`class="corona" data-estado="${estado}"`), estado);
    assert.match(html, /lucide-crown/, estado);
  }
  assert.match(pintaLider(lider({ ocupado: true })), /class="fulgor"/);
  assert.match(pintaLider(lider({ caido: "murio", vivo: false })), />Murió</);
  assert.match(pintaLider(lider({ caido: "cerro", vivo: false })), />Cerrado</);
});

test("el líder quieto dice por qué, con ícono y palabra: sólo lo que necesita una respuesta va en ámbar", () => {
  const casos = [
    [{ espera: { motivo: "pide", desde: 1 } }, "decision", "hand", "Necesita tu respuesta"],
    [{ espera: { motivo: "pregunta", desde: 1 } }, "decision", "hand", "Necesita tu respuesta"],
    [{ espera: { motivo: "corto", desde: 1 } }, "fallo", "circle-alert", "Se cortó"],
    [{ espera: { motivo: "listo", desde: 1 } }, null, "check", "Terminó"],
    [{ sigueSolo: { que: "fondo" } }, null, "clock", null],
  ] as const;
  for (const [p, at, icono, palabra] of casos) {
    const html = pintaLider(lider({ ...CALIENTE, ...p }), 0, at);
    assert.match(html, /lucide-crown/, "la corona se queda: sigue siendo un líder");
    assert.equal(/class="corona"[^>]*data-at="decision"/.test(html), at === "decision", icono);
    assert.match(html, new RegExp(`lucide-${icono}\\b`), icono);
    // La palabra del que sigue solo la escribe el reloj, con la hora: se prueba abajo.
    if (palabra) assert.match(html, new RegExp(palabra));
    else assert.match(html, /class="pal" data-estado="sigue"/);
    assert.match(html, /class="cache"/, "le queda caché: es cuando más importa");
  }
  assert.doesNotMatch(pintaLider(lider({ espera: { motivo: "listo", desde: 1 } }), 2), /Terminó/, "con workers en marcha todavía no terminó");
});

test("el que sigue solo dice a qué hora, con el día si es otro; sin hora o ya pasada, sólo que sigue", () => {
  const a = new Date(2026, 11, 27, 22, 0).getTime();
  const dice = (cuando?: number) => pintorSigue(cuando)(a / 1000);
  assert.deepEqual(dice(new Date(2026, 11, 27, 23, 52).getTime()), { texto: "Sigue 23:52", en: 112 * 60 });
  assert.deepEqual(dice(new Date(2026, 11, 28, 9, 0).getTime()), { texto: "Sigue lun 09:00", en: 120 * 60 }, "a medianoche pierde el día");
  assert.deepEqual([dice(), dice(a - 1000)].map((p) => [p.texto, p.en]), [["Sigue solo", Infinity], ["Sigue solo", Infinity]]);
  cambiarIdioma("en");
  try {
    assert.deepEqual([dice().texto, dice(new Date(2026, 11, 27, 23, 52).getTime()).texto], ["Will continue", "Resumes 23:52"]);
  } finally {
    cambiarIdioma("es");
  }
});

test("el ✓ de un líder sólo sale con «Terminó»: ni quieto, ni corriendo, ni cerrado, ni en su pliegue de terminados", () => {
  const estados = [
    pintaLider(lider()),
    pintaLider(lider(CALIENTE)),
    pintaLider(lider({ ocupado: true })),
    pintaLider(lider(), 3),
    pintaLider(lider({ caido: "murio", vivo: false })),
    pintaLider(lider({ caido: "cerro", vivo: false })),
    pintaLider(lider({ espera: { motivo: "pregunta", desde: AHORA - 60 } }), 0, "decision"),
    pintaLider(lider({ espera: { motivo: "listo", desde: AHORA - 60 } }), 2),
    pintaLider(lider({ subagentes: 2 })),
  ];
  for (const html of estados) assert.ok(!conPalomita(html), html);
  const pliegue = renderToStaticMarkup(h(PliegueTerminados, { n: 10, lider: true, plegada: true, alPlegar: noop }));
  assert.ok(!conPalomita(pliegue), pliegue);
  assert.doesNotMatch(pliegue, /class="g"/, "el pliegue no lleva glifo: dice su palabra");
  assert.match(pliegue, /10 terminados/);
  assert.match(renderToStaticMarkup(h(PliegueTerminados, { n: 37, lider: false, plegada: true, alPlegar: noop })), /37 terminadas/);
});

test("la palomita dice terminó: sólo en el worker que terminó, y con la palabra en su tooltip", () => {
  const html = pintaFila(hilo("listo", { commits: 2 }));
  assert.ok(conPalomita(html));
  assert.match(html, /Terminó · 2 commits/);
  for (const e of ["trabajando", "murio", "colgado", "integrado"] as const) assert.ok(!conPalomita(pintaFila(hilo(e))), e);
});

test("le falta info: chip con ícono y palabra (es y en), en ámbar de aviso, sin palomita y sin el coral del fallo", () => {
  const html = pintaFila(hilo("falta-info", { commits: 1 }));
  assert.match(html, /class="chip-at"[^>]*data-at="falta"/);
  assert.match(html, /lucide-info/, "el chip lleva su ícono");
  assert.match(html, />le falta info</, "y su palabra: nunca sólo el color");
  assert.ok(!conPalomita(html), "no terminó: no lleva palomita");
  assert.doesNotMatch(html, /data-atencion=/, "no es un fallo ni una decisión: no tiñe la fila");
  assert.match(html, /data-g="falta"/);
  const atencion = leer("../src/barra-atencion.css");
  const regla = atencion.match(/\.chip-at\[data-at="falta"\] \{[^}]*\}/)?.[0] ?? "";
  assert.match(regla, /var\(--decision-/, "color de aviso (ámbar)");
  assert.doesNotMatch(regla, /fallo/, "nunca el coral del fallo");
  assert.match(leer("../src/barra/CONVENCIONES.md"), /`le falta info`/, "la convención del chip está escrita");
  assert.equal(es["fila.chipFalta"], "le falta info");
  assert.equal(en["fila.chipFalta"], "needs info");
});

test("lo que corre late (el punto, no un triángulo que se confunde con una flecha); lo trabado gira y lo dice", () => {
  const corre = pintaFila(hilo("trabajando"));
  assert.match(corre, /pt-trab/);
  assert.match(corre, /class="onda"/);
  assert.match(corre, /hilo-vivo/);
  assert.doesNotMatch(corre, /M8 5\.5v13/);
  const trabado = pintaFila(hilo("colgado"));
  assert.match(trabado, /pt-trabado/);
  assert.match(trabado, />Trabado</);
  assert.match(pintaFila(hilo("trabajando", { en_cola: true })), />En cola</);
  assert.match(pintaFila(hilo("murio", { frenado_en: AHORA - 60 })), />Frenado</);
});

test("lo que pide atención va con ícono y palabra; lo que decide no dice tiempo", () => {
  const falla = pintaFila(hilo("murio"));
  assert.match(falla, /data-g="falla"/);
  assert.match(falla, />falló</);
  assert.match(falla, /class="cuando"/);
  const decide = pintaFila(hilo("decision", { decision: "¿Cuál?" }));
  assert.match(decide, /data-g="pide"/);
  assert.match(decide, />decidir</);
  assert.doesNotMatch(decide, /class="cuando"/);
  // Ya resuelto (relanzado, visto): se calma.
  assert.doesNotMatch(pintaFila(hilo("murio"), { resuelto: true }), /data-atencion/);
});

test("el tiempo: lo que corre dice cuánto lleva; lo demás, hace cuánto, y desde la semana la fecha", () => {
  assert.equal(pintorDura(AHORA - 38)(AHORA).texto, "38 s");
  assert.equal(pintorDura(AHORA - 3900)(AHORA).texto, "1 h 05 m");
  assert.equal(pintorDura(AHORA - 26 * 3600)(AHORA).texto, "26 h 00 m", "una corrida larga no dice 'ayer'");
  assert.equal(pintorHace(AHORA - 25 * 60)(AHORA).texto, "hace 25 m");
  assert.equal(pintorHace(AHORA - 30 * 3600)(AHORA).texto, "ayer");
  assert.equal(pintorHace(AHORA - 3 * 86400)(AHORA).texto, "hace 3 d");
  assert.doesNotMatch(pintorHace(AHORA - 9 * 86400)(AHORA).texto, /hace/);
  // La columna de la barra va sin el «hace».
  assert.deepEqual([10, 25 * 60, 3 * 3600, 30 * 3600, 3 * 86400].map((d) => pintorEdad(AHORA - d)(AHORA).texto), ["<1 m", "25 m", "3 h", "ayer", "3 d"]);
});

test("subagentes en la fila del líder: dice qué son, no un número suelto", () => {
  assert.match(pintaLider(lider({ subagentes: 2 })), /2 sub\./);
});

test("la regla está escrita: hay que leer las convenciones antes de rediseñar la barra", () => {
  // La regla vive en docs/reglas/barra.md (la movió el recorte de AGENTS.md) y AGENTS.md manda a leerla.
  assert.match(leer("../../docs/reglas/barra.md"), /Antes de rediseñar la barra, leer app\/src\/barra\/CONVENCIONES\.md/);
  assert.match(leer("../../AGENTS.md"), /docs\/reglas\/barra\.md/);
  assert.ok(existsSync(fileURLToPath(new URL("../src/barra/CONVENCIONES.md", import.meta.url))));
});

test("el detalle de cupos (#1924): anillos con tooltip, ámbar a los 80, rojo sólo sin cupo, una fila por suscripción y el enlace a Plan y cupos", () => {
  const riel = leer("../src/barra/CuposRiel.tsx");
  assert.match(riel, /pintorColumnaTip/, "cada columna dice sus ventanas, el % usado y cuándo vuelven");
  assert.match(riel, /bloquesMotores/, "agrupado por suscripción");
  assert.match(riel, /abrirAjustes\("cupos"\)/, "el pie lleva a Plan y cupos");
  assert.match(leer("../src/barra/PanelSuscripciones.tsx"), /f\.otras\.length \? \([\s\S]*riel\.noCambia/, "«no cambia de cuenta sola» sólo con varias cuentas");
  assert.match(leer("../src/barra/cupos-riel-logica.ts"), /AMBAR_DESDE = 80/);
  const es = leer("../src/i18n/es.ts");
  for (const clave of ["riel.actualizado", "riel.noActualizo", "riel.sinLimiteConocido", "riel.verPlan", "cu.gp.claude-gpt"]) assert.match(es, new RegExp(`"${clave}"`));
  const conv = leer("../src/barra/CONVENCIONES.md");
  for (const frase of ["5 horas: 5 % usado", "Gratis · sin límite conocido", "Actualizado hace 2 m", "Ver Plan y cupos"]) assert.ok(conv.includes(frase), frase);
});

test("el encabezado de cada carpeta tiene el + de chat nuevo, con su nombre accesible y su foco, y está escrito en las convenciones", () => {
  const barra = leer("../src/barra/Barra.tsx");
  const boton = barra.match(/<button[^>]*className="proy-nueva"[\s\S]*?<\/button>/)?.[0] ?? "";
  assert.ok(boton, "el botón .proy-nueva está en el encabezado de Carpeta");
  assert.match(boton, /aria-label=\{tr\("barra\.nuevaEn", \{ p: nombre \}\)\}/, "aria-label con barra.nuevaEn");
  assert.match(boton, /onClick=\{\(\) => alNueva\(g\.proyecto\)\}/, "abre el chat nuevo de ese proyecto");
  assert.match(barra, /alNueva && !otras/, "no sale en «Otras carpetas»");
  assert.match(leer("../src/i18n/es.ts"), /"barra\.nuevaEn": "Chat nuevo en \{p\}"/);
  assert.match(leer("../src/i18n/en.ts"), /"barra\.nuevaEn": "New chat in \{p\}"/);
  assert.match(leer("../src/barra/riel-estilos.css"), /\.proy-nueva:focus-visible \{[^}]*outline:/, "foco visible con teclado");
  assert.ok(leer("../src/barra/CONVENCIONES.md").includes("Chat nuevo en <proyecto>"), "documentado en CONVENCIONES.md");
});


const sinJefe = (h: Hilo, terminado = false): Rama => {
  const items = [{ h, estado: h.estado }];
  return { tipo: "sinjefe", clave: "sinjefe:atlas", lider: null, vivas: terminado ? [] : items, viejas: terminado ? items : [] };
};
const quieto: Rama = { tipo: "lider", clave: "lider:s-inventado", lider: lider(), vivas: [], viejas: [] };
const pintaCarpeta = (ramas: Rama[], { guardado = "{}", buscando = false, ver = null, seleccion = null, solo = false, apagado = false, plegadoEnFiltro = false }: {
  guardado?: string; buscando?: boolean; ver?: Resumen | null; seleccion?: string | null; solo?: boolean; apagado?: boolean; plegadoEnFiltro?: boolean;
} = {}) => {
  const g = { proyecto: "atlas", ramas, espera: [], dormidos: [], cuenta: ramas.length };
  const [ficha] = fichasRiel([g], { integrar: new Set() }, { conResultados: apagado ? new Set() : null });
  const desplegada = despliegueDeLista([g], new Map([[g.proyecto, ficha]]), leerAperturas(guardado), new Set(), {
    buscando, ver, seleccion, filtroProy: solo ? "atlas" : null, plegadoEnFiltro, ahora: AHORA,
  });
  return renderToStaticMarkup(h(Carpeta, {
    g, ficha, desplegada, viendo: false, liderActivo: null, virtual: false, conTerminados: buscando, buscando, filtrando: !!ver,
    alAbrirLider: noop, alCerrarLider: noop, alSettleLider: noop, alAlternar: noop, alPlegar: noop, alNueva: noop,
    fila: (it) => h("li", null, it.h.tarea), workersPlegados: () => false, resueltos: new Set(), mueve: true,
    claude: [], archivados: [], alAbrirClaude: async () => null, alDesarchivar: async () => null,
  }));
};

test("el filtro abre sólo su proyecto y se puede plegar sin cambiar lo guardado", () => {
  const grupos = ["atlas", "eco", "brote"].map((proyecto) => ({
    proyecto, ramas: [sinJefe(hilo("trabajando", { id: proyecto, proyecto }))], espera: [], dormidos: [], cuenta: 1,
  }));
  const fichas = fichasRiel(grupos, { integrar: new Set() }, { extras: ["archivo"] });
  const guardado = leerAperturas('{"atlas":false,"eco":true,"brote":false,"archivo":true}');
  const vista = { seleccion: null, buscando: false, filtroProy: null, ver: null, ahora: AHORA };
  const todas = () => despliegueDeLista(grupos, cabecerasDeLista(fichas, grupos, ["archivo"]), guardado, new Set(), vista);
  const abiertos = (ver: (p: string) => boolean) => fichas.map((f) => f.proyecto).filter(ver);
  assert.deepEqual(abiertos(todas()), ["eco", "archivo"]);
  const cabeceras = cabecerasDeLista(fichas, [grupos[0]], []);
  assert.deepEqual([...cabeceras.values()].map((f) => f.apagado), [false, true, true, true]);
  const filtrar = (plegadoEnFiltro: boolean) => despliegueDeLista([grupos[0]], cabeceras, guardado, new Set(), {
    ...vista, filtroProy: "atlas", plegadoEnFiltro,
  });
  assert.deepEqual(abiertos(filtrar(false)), ["atlas"]);
  assert.deepEqual(abiertos(filtrar(true)), []);
  assert.deepEqual(abiertos(todas()), ["eco", "archivo"]);
  const arbol = { carpetas: grupos, activas: [], cerrados: [], aCargo: new Set<string>(), lideres: new Map(), decididas: new Map() };
  for (const filtro of [{ buscando: true }, { ver: "corriendo" as const }]) {
    const ver = despliegueDeLista(grupos, cabeceras, guardado, new Set(), { ...vista, ...filtro });
    assert.deepEqual(filasVisibles(arbol, ver, false).map((f) => f.h.id), ["atlas"]);
  }
});

test("la cabecera ya no lleva embudo: elegir el proyecto se hace en la bandeja, y plegado en el filtro se conserva el nombre accesible", () => {
  const normal = pintaCarpeta([quieto]);
  assert.doesNotMatch(normal, /proy-filtro|lucide-funnel/);
  const activa = pintaCarpeta([quieto], { solo: true, plegadoEnFiltro: true });
  assert.match(activa, /aria-expanded="false"/);
  assert.doesNotMatch(activa, /proy-filtro|lucide-funnel/);
  const sinResultados = pintaCarpeta([], { buscando: true, apagado: true, guardado: '{"atlas":true}' });
  assert.match(sinResultados, /data-apagado="".*aria-expanded="false" aria-disabled="true"/);
  assert.doesNotMatch(sinResultados, /proy-cuerpo/);
});

test("«Todos» de la bandeja quita el proyecto y el resumen, también cuando se combinaron desde el riel", () => {
  let proyecto: { proyecto: string; plegado: boolean } | null = null;
  let ver: Resumen | null = "corriendo";
  const acciones = accionesFiltro(null, (p) => { proyecto = p; }, (v) => { ver = v; });
  acciones.filtrarProyecto("atlas");
  assert.deepEqual(proyecto, { proyecto: "atlas", plegado: false });
  acciones.verTodos();
  assert.equal(proyecto, null);
  assert.equal(ver, null);
  acciones.alternarProyecto("eco");
  assert.deepEqual(proyecto, { proyecto: "eco", plegado: false });
  // El menú de la carpeta conserva «Ver sólo este proyecto»; el embudo y «Ver todos» de la lista ya no existen.
  assert.ok(es["riel.verSolo"] && en["riel.verSolo"]);
  assert.equal("riel.soloProyecto" in es, false);
  assert.equal("riel.verTodos" in es, false);
});

test("cabecera: el monograma, el estado con su ícono, el detalle, el contador y el reloj de la ficha", () => {
  const html = pintaCarpeta([sinJefe(hilo("trabajando"))]);
  const cab = html.split('class="proy-cuerpo')[0];
  assert.match(cab, /class="proy-logo"[^>]*>at</);
  assert.match(cab, /data-estado="corre".*lucide-loader-circle.*>1 corriendo</);
  assert.match(cab, /class="proy-detalle">Tarea inventada</);
  assert.match(cab, /class="proy-tiempo"/);
  assert.match(html, /class="sin-lider">sin líder</);
});

test("cabecera: un proyecto quieto nace plegado y anuncia cuántos hilos esconde", () => {
  const html = pintaCarpeta([quieto]);
  assert.match(html, /aria-expanded="false" aria-label="atlas · Quieto · 1 hilo"/);
  assert.match(html, /lucide-moon.*>Quieto<.*class="proy-tiempo"/);
  assert.doesNotMatch(html, /proy-cuerpo/);
  assert.match(pintaCarpeta([quieto], { seleccion: quieto.lider!.id }), /proy-cuerpo/);
});

test("cabecera: buscar y filtrar abren lo que estaba plegado a mano", () => {
  const guardado = '{"atlas":true,"eco":false}';
  assert.equal(leerAperturas(guardado).get("eco"), false);
  assert.match(pintaCarpeta([quieto], { guardado }), /aria-expanded="true"/);
  const ramas = [sinJefe(hilo("decision", { decision: "¿Cuál?" }))];
  const plegado = '{"atlas":false}';
  for (const filtro of [{ buscando: true }, { ver: "necesita" as const }]) {
    const abierta = pintaCarpeta(ramas, { ...filtro, guardado: plegado });
    assert.match(abierta, /aria-expanded="true"/);
    assert.doesNotMatch(abierta, /aria-disabled/);
    assert.match(abierta, /proy-cuerpo/);
  }
  const cerrada = pintaCarpeta(ramas, { guardado: plegado, seleccion: ramas[0].vivas[0].h.id });
  assert.match(cerrada, /aria-expanded="false" aria-label="atlas · Te necesita: ¿Cuál\? · 1 hilo"/);
  assert.match(cerrada, /data-g="pide".*>Te necesita</);
  assert.doesNotMatch(cerrada, /proy-cuerpo|proy-tiempo/);
});

test("cabecera: un plegado de la lista vieja vuelve a automático y muestra la falla", () => {
  const guardado = '["atlas"]';
  const html = pintaCarpeta([{ ...quieto, lider: lider({ ocupado: true }) }, sinJefe(hilo("murio"))], { guardado });
  assert.match(html, /aria-expanded="true" aria-label="atlas · Falló: Tarea inventada · 1 en marcha"/);
  assert.match(html, /data-g="falla".*>Falló<.*class="en-marcha".*class="proy-tiempo"/);
  assert.match(html, /proy-cuerpo/);
});

test("cabecera: no queda «sin líder» sin filas ni un cuerpo en blanco", () => {
  const terminada = sinJefe(hilo("listo"), true);
  const html = pintaCarpeta([terminada], { guardado: '{"atlas":true}' });
  assert.doesNotMatch(html, /sin-lider|class="arbol"/);
  assert.match(html, /No hay hilos activos/);
  assert.match(pintaCarpeta([terminada], { buscando: true }), /class="sin-lider">sin líder<.*Tarea inventada/);
  assert.equal(pintaCarpeta([]), "");
});

test("uso del riel: una columna por suscripción con su barrita, ámbar y rojo por tokens y el ícono del aviso (triángulo o círculo tachado)", () => {
  const css = leer("../src/barra/riel-lista.css");
  assert.match(css, /\.med-linea\[data-nivel="ambar"\] > i \{\s*background: var\(--aviso\)/);
  assert.match(css, /\.med-linea\[data-nivel="rojo"\] > i \{\s*background: var\(--critico\)/);
  assert.match(css, /prefers-reduced-motion/);
  const comp = leer("../src/barra/CuposRiel.tsx");
  assert.match(comp, /<IcAtencion className="uso-alerta"/, "nunca sólo color: forma en el medidor que llegó al aviso");
  assert.match(css, /\.uso-alerta\[data-nivel="rojo"\] \{\s*color: var\(--fallo-texto\)/);
});
test("AvisoVuelta, AvisoSetup y Reporte: el aviso de rollback persiste al desmontar la barra y los rechazos IPC no traban la UI", async () => {
  const { descartarAvisoVuelta, leerAvisoVuelta } = await import("../src/barra/AvisoVuelta.tsx");
  let llamadas = 0;
  const pedirUnaVez = async () => (++llamadas === 1 ? { de: "0.2.26", a: "0.2.25", motivo: "lento" as const } : null);
  assert.deepEqual(await leerAvisoVuelta(pedirUnaVez), { de: "0.2.26", a: "0.2.25", motivo: "lento" });
  // Si Acople desmonta y remonta AvisoVuelta antes de tocar Entendido, sigue devolviendo el aviso sin volver a gastar el IPC.
  assert.deepEqual(await leerAvisoVuelta(pedirUnaVez), { de: "0.2.26", a: "0.2.25", motivo: "lento" });
  assert.equal(llamadas, 1);
  descartarAvisoVuelta();
  assert.equal(await leerAvisoVuelta(pedirUnaVez), null);

  const setup = leer("../src/barra/AvisoSetup.tsx");
  assert.match(setup, /\.finally\(\(\) => setRevisando\(false\)\)/, "AvisoSetup libera revisando aunque rechace el IPC");
  const rep = leer("../src/barra/Reporte.tsx");
  assert.equal((rep.match(/catch \(e\)/g) ?? []).length, 2, "Reporte captura rechazos en enviar y enviarAnonimo");
});
