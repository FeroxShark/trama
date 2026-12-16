// La actividad de un líder con datos inventados: la línea plegada, sus detalles y el error a la vista.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { transformSync } from "esbuild";
import type { HaceLider } from "../src/datos/contrato.ts";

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
  requestAnimationFrame: () => 1,
  document: {
    documentElement: { addEventListener: noop, removeEventListener: noop },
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
const { cambiarIdioma, t } = await import("../src/i18n/index.ts");
const { pintorDura } = await import("../src/tiempo.ts");
const { Actividad } = await import("../src/hilo/Actividad.tsx");
const { Turno } = await import("../src/hilo/Turno.tsx");
const { turnos } = await import("../src/hilo/turnos.ts");
const { clasificar, clasificarPedido } = await import("../src/hilo/actividad-logica.ts");

const AHORA = Math.floor(Date.now() / 1000);
const bash = (detalle: string, desc?: string): HaceLider => ({ que: "herramienta", nombre: "Bash", detalle, ...(desc ? { desc } : {}) });
const leyo = (f: string, seg: number) => ({ hace: { que: "herramienta" as const, nombre: "Read", detalle: f }, seg });

type Props = Parameters<typeof Actividad>[0];
function tarjeta(extra: Partial<Props> & { hace: HaceLider | null }) {
  const props: Props = {
    act: extra.hace ? clasificar(extra.hace) : clasificar({ que: "pidiendo", nombre: null, detalle: null }),
    pasos: [],
    pasosN: 0,
    desde: AHORA - 6,
    tokens: "1.280 tokens",
    modelo: "Opus 5.5",
    effort: "high",
    salida: null,
    crudo: null,
    abierto: false,
    alAbrir: noop,
    ...extra,
  };
  return renderToStaticMarkup(h(Actividad, props));
}
/** El texto de la primera clase pedida, sin marcas. */
const de = (html: string, clase: string) => {
  const m = new RegExp(`class="${clase}"[^>]*>(.*?)</span>`).exec(html);
  return m ? m[1].replace(/<[^>]+>/g, "") : null;
};
const sinMarcas = (html: string) => html.replace(/<[^>]+>/g, " ");

test("corriendo: estado, reloj y último paso en un solo botón, plegado por defecto", () => {
  cambiarIdioma("es");
  const html = tarjeta({ hace: bash("tablero lista --abiertas", "Revisando workers y tablero") });
  const fila = /<button[^>]*data-linea-pasos[^>]*aria-expanded="false"[^>]*>(.*?)<\/button>/.exec(html)?.[1] ?? "";
  assert.match(fila, /Corriendo un comando.*aria-live="off".*en Bash · tablero lista --abiertas/);
  assert.match(html, /data-estado="corre"/);
  assert.match(fila, /tv-senal gira-arco/);
  assert.doesNotMatch(html, /tv-tar|tv-cuerpo|tv-chips|Revisando workers y tablero|Opus 5\.5/);
});

test("la barra fija muestra la espera de una tarea y el estado de escritura", () => {
  cambiarIdioma("es");
  for (const hace of [bash("pa --esperar 123"), { que: "herramienta" as const, nombre: "TaskOutput", detalle: "123" }]) {
    assert.match(tarjeta({ hace }), /Esperando una tarea/);
  }
  assert.match(tarjeta({ hace: { que: "escribiendo", nombre: null, detalle: null } }), /tv-accion.*Escribiendo/);
});

test("el verbo no se repite y no queda un «Ran» suelto mientras sigue corriendo", () => {
  for (const idioma of ["es", "en"] as const) {
    cambiarIdioma(idioma);
    const texto = sinMarcas(tarjeta({ hace: bash("grep -rn x src/", "Buscando"), pasos: [leyo("a.ts", 3)], pasosN: 1 }));
    assert.doesNotMatch(texto, /\bRan\b|Corrió/);
    assert.doesNotMatch(texto, /Running Bash|Corriendo Bash/);
  }
  cambiarIdioma("es");
});

test("pensando: un verbo y lo que piensa; nunca la salida cruda de un comando", () => {
  cambiarIdioma("es");
  const pensando = { que: "pensando" as const, nombre: null, detalle: null };
  const html = tarjeta({ hace: pensando, salida: { linea: "cauce-f2  corriendo  4 m", error: false }, razon: { lineas: [], pensando: "Miro el parser. Lo leo al cerrar el turno." } });
  assert.match(sinMarcas(html), /Pensando/);
  assert.ok(html.includes("Lo leo al cerrar el turno."));
  assert.ok(!html.includes("cauce-f2"));
  const mudo = tarjeta({ hace: pensando, salida: { linea: "cauce-f2  corriendo  4 m", error: false } });
  assert.ok(!mudo.includes("cauce-f2"));
  assert.doesNotMatch(mudo, /cauce-f2/);
});

test("varias herramientas a la vez: una línea de resumen y las fichas con palabra al abrir", () => {
  cambiarIdioma("es");
  const paralelas = [
    { nombre: "Task", icono: "delegar" as const, estado: "espera" as const, detalle: "explorar" },
    { nombre: "Bash", icono: "correr" as const, estado: "corriendo" as const, detalle: "npm test" },
    { nombre: "Grep", icono: "buscar" as const, estado: "listo" as const, detalle: "«x»" },
  ];
  const html = tarjeta({ hace: bash("npm test"), paralelas });
  assert.match(sinMarcas(html), /Esperando 3 cosas en paralelo.*1 lista · 1 corriendo · 1 en espera/);
  assert.doesNotMatch(html, /tv-chips|Subagente · en espera|explorar/);
  const abierta = sinMarcas(tarjeta({ hace: bash("npm test"), paralelas, abierto: true }));
  assert.match(abierta, /Subagente · en espera.*Bash · corriendo.*Grep · listo/);
});

test("un solo estado: sin «En curso» ni «Trabajando» escritos, y sin Parar en la tarjeta", () => {
  for (const idioma of ["es", "en"] as const) {
    cambiarIdioma(idioma);
    const texto = sinMarcas(tarjeta({ hace: bash("npm test", "Probando") }));
    assert.doesNotMatch(texto, /En curso|Trabajando|In progress|Working|Parar|Stop\b/);
  }
  cambiarIdioma("es");
});

test("sin descripción: el mismo verbo, y la descripción va en «Ver todo»", () => {
  cambiarIdioma("es");
  const html = tarjeta({ hace: bash("npm test") });
  assert.match(sinMarcas(html), /Corriendo un comando/);
  const con = tarjeta({ hace: bash("npm test", "Probando la barra"), abierto: true });
  assert.ok(con.includes("Probando la barra"));
});

test("el resultado, el comando completo y el modelo con su cuenta quedan disponibles al abrir", () => {
  cambiarIdioma("es");
  const hace = bash("npm test --reporter dot", "Probando la barra");
  const datos = { hace, crudo: "npm test\n  --reporter dot", salida: { linea: "12 passing", error: false }, pasos: [leyo("a.ts", 3)], pasosN: 4 };
  const plegada = tarjeta(datos);
  assert.match(sinMarcas(plegada), /Corrió un comando/);
  assert.doesNotMatch(plegada, /tv-cuerpo|12 passing|Probando la barra|a\.ts|Opus 5\.5/);
  const abierta = tarjeta({ ...datos, abierto: true });
  assert.match(abierta, /aria-expanded="true"/);
  assert.match(abierta, /class="tv-cuerpo">/);
  assert.match(abierta, /npm test\n  --reporter dot/);
  assert.match(abierta, /a\.ts/);
  assert.match(abierta, /Salida: 12 passing/);
  assert.match(abierta, /tv-modelo"[^>]*data-tip="1\.280 tokens · 4 pasos"/);
});

test("varias herramientas: «+N pasos» cuando los de atrás no entran", () => {
  cambiarIdioma("es");
  const pasos = ["f.ts", "e.ts", "d.ts", "c.ts", "b.ts", "a.ts"].map((f, i) => leyo(f, i));
  const html = tarjeta({ hace: bash("npm test", "Probando"), pasos, pasosN: 6, abierto: true });
  assert.match(html, /class="tv-mas"/);
});

test("sin novedades: el estado mantiene el reloj y la leyenda", () => {
  cambiarIdioma("es");
  const html = tarjeta({ hace: bash("sleep 900", "Esperando"), quieto: Date.now() - 125_000 });
  assert.match(html, /data-estado="quieto"/);
  assert.doesNotMatch(html, /gira-arco/);
  // El texto lo pinta el reloj (el render estático no lo trae): lo mismo que le pasa la tarjeta.
  const texto = () => pintorDura(AHORA - 125, () => `${t("hz.quieto")} `)(AHORA).texto;
  assert.equal(texto(), "Sin novedades hace 2 m");
  cambiarIdioma("en");
  assert.equal(texto(), "No updates for 2 m");
  cambiarIdioma("es");
});

test("un comando largo y callado conserva el estado y el tiempo sin salida en el detalle", () => {
  cambiarIdioma("es");
  const html = tarjeta({ hace: bash("make build", "Compilando"), callado: Date.now() - 360_000, abierto: true });
  assert.match(html, /data-estado="corre"/);
  assert.match(sinMarcas(html), /Corriendo un comando/);
  assert.doesNotMatch(html, /data-estado="quieto"/);
  assert.equal(pintorDura(AHORA - 360, () => `${t("hz.callado")} `)(AHORA).texto, "sin salida hace 6 m");
  cambiarIdioma("en");
  assert.equal(pintorDura(AHORA - 360, () => `${t("hz.callado")} `)(AHORA).texto, "no output for 6 m");
  cambiarIdioma("es");
});

test("un permiso: Te necesita, con qué", () => {
  cambiarIdioma("es");
  const pide = { herramienta: "Bash", detalle: "git push origin main", plan: null, preguntas: null };
  const html = tarjeta({ act: clasificarPedido(pide), hace: bash("git push origin main") });
  assert.match(sinMarcas(html), /Te necesita.*git push origin main/);
  assert.match(html, /data-t="permiso"/);
  assert.doesNotMatch(html, /gira-arco/);
});

test("falló: queda abierta con el error en palabras y su ícono, sin arco que gire", () => {
  cambiarIdioma("es");
  const hace = bash("tablero lista", "Revisando el tablero");
  const error = h("div", { className: "avisos" }, "database is locked");
  const html = tarjeta({ hace, desde: null, salida: { linea: "salió con código 1", error: true }, fallo: { dura: 95, error } });
  assert.equal(de(html, "tv-v"), "No pudo terminar: corriendo un comando");
  assert.match(html, /data-error=""/);
  assert.match(html, /data-estado="fallo"/);
  assert.match(sinMarcas(html), /Falló\s*· 2 m/);
  assert.ok(html.includes("database is locked"));
  assert.ok(html.includes("salió con código 1"));
  assert.doesNotMatch(html, /gira-arco/);
});

test("al cerrar el turno, la línea viva cede el lugar al resumen", () => {
  assert.equal(tarjeta({ hace: bash("npm test", "Probando"), saliendo: true }), "");
});

test("dos turnos del líder: un resumen por turno, con duración y conversación a la vista", () => {
  cambiarIdioma("es");
  const ms = turnos([
    { rol: "user", texto: "Primer pedido", herramientas: [] },
    { rol: "assistant", texto: "Primero reviso", herramientas: ["Read: a.ts"] },
    { rol: "assistant", texto: "Ahora pruebo", herramientas: ["Bash: npm test"] },
    { rol: "assistant", texto: "Primera respuesta", herramientas: [] },
    { rol: "user", texto: "Segundo pedido", herramientas: [] },
    { rol: "assistant", texto: "", herramientas: ["Grep: ejemplo"] },
    { rol: "assistant", texto: "Segunda respuesta", herramientas: [] },
  ].map((m, i) => ({ ...m, rol: m.rol as "user" | "assistant", i, ts: new Date(i * 10000).toISOString(), modelo: null })));
  const html = renderToStaticMarkup(ms.map((m) => m.tipo === "turno" ? h(Turno, { key: m.key, t: m, vivo: false, enCurso: false }) : m.tipo === "yo" ? m.texto : null));
  assert.equal((html.match(/data-linea-pasos=""[^>]*aria-expanded="false"/g) ?? []).length, 2);
  assert.match(sinMarcas(html), /Primer pedido.*Primero reviso.*Ahora pruebo.*Corrió un comando, leyó un archivo.*30 s.*Primera respuesta/);
  assert.match(sinMarcas(html), /Segundo pedido.*Buscó una vez.*20 s.*Segunda respuesta/);
  assert.doesNotMatch(html, /<ul|npm test|a\.ts/);
});
