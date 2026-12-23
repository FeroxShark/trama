// Una respuesta final muy larga se recorta en un final de párrafo (src/hilo/respuesta-larga.ts) y nunca esconde lo que le habla a la persona.
// Que no salte la lectura y que la búsqueda la abra lo prueba, en la app, scripts/prueba-respuesta-larga.mjs.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import path from "node:path";
import { test } from "node:test";
import { transformSync } from "esbuild";
import { fileURLToPath } from "node:url";

registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith(".") && !path.extname(spec) && ctx.parentURL?.includes("/src/")) {
      const dir = path.dirname(fileURLToPath(ctx.parentURL));
      const base = path.join(dir, spec);
      for (const f of [base + ".ts", base + ".tsx", path.join(base, "index.ts")])
        if (existsSync(f)) return next(path.relative(dir, f).replace(/\\/g, "/").replace(/^(?!\.)/, "./"), ctx);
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
const disco = new Map<string, string>();
Object.assign(globalThis, { window: globalThis, matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }), location: { search: "", hash: "" }, document: { documentElement: {}, addEventListener() {}, removeEventListener() {}, getElementsByClassName: () => [], hidden: false, visibilityState: "visible" } });
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => disco.get(k) ?? null, setItem: (k: string, v: string) => void disco.set(k, v) } });
createRequire(import.meta.url)("react").useSyncExternalStore = (_s: unknown, leer: () => unknown) => leer();

const { renderToStaticMarkup } = await import("react-dom/server");
const { createElement: h } = await import("react");
const { cambiarIdioma } = await import("../src/i18n/index.ts");
const { bloques } = await import("../src/hilo/markdown.ts");
const { acabaDeLlegar, anotarLlegada, olvidarLlegada, corteDeTexto, partir, esDeAviso, huella, recordarAbierta, respuestaAbierta, cambiarRecortar } = await import("../src/hilo/respuesta-larga.ts");
const { RESPUESTA_LARGA } = await import("../src/datos/fixtures.ts");
const { Turno } = await import("../src/hilo/Turno.tsx");
const { turnos } = await import("../src/hilo/turnos.ts");
type Mensaje = import("../src/datos/contrato.ts").Mensaje;
cambiarIdioma("es");

const parrafo = (n: number, base = "La marea sube despacio y el puerto la mide cada hora. ") => base.repeat(Math.ceil(n / base.length)).slice(0, n - 1).trimEnd() + ".";
const partes = (texto: string) => partir(bloques(texto), corteDeTexto(texto)!);

test("una respuesta de 3000 letras se corta en un final de párrafo y no pierde nada", () => {
  assert.ok(RESPUESTA_LARGA.length > 2700 && RESPUESTA_LARGA.length < 3300, String(RESPUESTA_LARGA.length));
  const { visibles, resto } = partes(RESPUESTA_LARGA);
  assert.deepEqual([...visibles, ...resto], bloques(RESPUESTA_LARGA));
  assert.equal(visibles.at(-1)!.tipo, "p");
  assert.ok(resto.length > 3);
  assert.equal(corteDeTexto([parrafo(700), parrafo(500)].join("\n\n")), null, "una corta queda entera");
});

test("no se corta detrás de un título ni de un «:», y una lista larga se corta entre dos ítems sin perder la cuenta", () => {
  const presenta = [parrafo(500), "## Lo que sigue", parrafo(900), parrafo(900)].join("\n\n");
  assert.equal(partes(presenta).visibles.at(-1)!.tipo, "p");
  const dosPuntos = [parrafo(480), "Quedó así:", parrafo(1200), parrafo(900)].join("\n\n");
  assert.notEqual((partes(dosPuntos).visibles.at(-1) as { texto: string }).texto, "Quedó así:");
  const lista = Array.from({ length: 30 }, (_, i) => `${i + 1}. Puerto número ${i + 1} con su curva.`).join("\n");
  const { visibles, resto } = partes(lista);
  const [a, b] = [visibles[0], resto[0]] as { tipo: string; desde?: number; items: unknown[] }[];
  assert.equal(a.items.length + b.items.length, 30);
  assert.equal(b.desde, a.items.length + 1);
});

test("nunca esconde una pregunta, un pedido, un comando, una advertencia ni un error", () => {
  const colas = {
    pregunta: "¿Lo integro?",
    "pregunta en inglés": "Should I merge it?",
    pedido: "Decime cuál de las dos preferís.",
    comando: "```bash\nnpm test\n```",
    "comando sin lenguaje": "```\nnpm test\n```",
    "comando en línea": "Para verlo corré `npm run atlas` en la carpeta.",
    "comando solo": "`npm run atlas -- --costa norte`",
    advertencia: "Ojo: la migración borra el índice viejo.",
    "advertencia en inglés": "Warning: this cannot be undone.",
    ícono: "⚠️ La copia quedó vieja.",
    error: "La costa sur no se pudo leer.",
    "error en inglés": "The south coast build failed.",
    "en una lista": "- La norte está.\n- La sur: ¿la saco?",
    "en una cita": "> Cuidado con la copia.",
    "en una celda": "| Costa | Estado |\n|---|---|\n| sur | no se pudo leer |",
  };
  for (const [que, cola] of Object.entries(colas)) {
    assert.equal(corteDeTexto(`${RESPUESTA_LARGA}\n\n${cola}`), null, `${que}, al final`);
    assert.equal(corteDeTexto(`${RESPUESTA_LARGA}\n\n${cola}\n\n${parrafo(300)}`), null, `${que}, en el medio`);
  }
  // Adelante, a la vista, no molesta; y contar que algo salió bien o un código que no es para correr tampoco.
  assert.ok(corteDeTexto(`¿Qué cambió? Esto.\n\n${RESPUESTA_LARGA}`));
  for (const cola of ["Los tests pasan, sin errores y con 0 fallos.", "```ts\nconst a = b?.c;\n```", "La dirección es https://ejemplo.com/a?b=1 y la función `leer(a?)`."]) assert.ok(corteDeTexto(`${RESPUESTA_LARGA}\n\n${cola}`), cola);
  assert.equal(esDeAviso("Corrí los tests y dieron verde."), false);
});

test("una tabla que cae en el tope no se parte: la respuesta se ve entera", () => {
  const filas = Array.from({ length: 12 }, (_, i) => `| puerto ${i} | ${i} m |`).join("\n");
  assert.equal(corteDeTexto([parrafo(600), `| Puerto | Altura |\n|---|---|\n${filas}`, parrafo(900), parrafo(600)].join("\n\n")), null);
});

const ts = (s: number) => new Date(s * 1000).toISOString();
const pintar = (texto: string, enCurso: boolean) => {
  const ms: Mensaje[] = [
    { i: 0, rol: "user", texto: "contame", herramientas: [], ts: ts(100), modelo: null },
    { i: 1, rol: "assistant", texto, herramientas: [], ts: ts(110), modelo: "claude-opus-5-5" },
  ];
  const x = turnos(ms).find((y) => y.tipo === "turno")!;
  return renderToStaticMarkup(h(Turno, { t: x as never, vivo: false, enCurso }));
};

test("en el chat: recortada y con el botón que dice si está abierta; la que está llegando y la de Ajustes apagado (como viene de fábrica), enteras", () => {
  assert.doesNotMatch(pintar(RESPUESTA_LARGA, false), /vt-b/, "de fábrica, entera");
  cambiarRecortar(true);
  const cerrada = pintar(RESPUESTA_LARGA, false);
  assert.match(cerrada, /<div id="([^"]+)" class="vt-resto" hidden="">.*mareógrafo.*<\/div><button[^>]*aria-expanded="false" aria-controls="\1"[^>]*>.*Ver todo<\/button>/s);
  assert.doesNotMatch(pintar(RESPUESTA_LARGA, true), /vt-b/);
  assert.doesNotMatch(pintar(`${RESPUESTA_LARGA}\n\n¿Sigo?`, false), /vt-b/);
  cambiarRecortar(false);
  assert.equal(disco.get("trama:recortar-respuestas"), "0");
  assert.doesNotMatch(pintar(RESPUESTA_LARGA, false), /vt-b/);
  cambiarRecortar(true);
});

test("lo que se abrió queda abierto y guardado; cerrarlo lo olvida", () => {
  const k = huella(RESPUESTA_LARGA);
  assert.notEqual(k, huella(RESPUESTA_LARGA + "."));
  recordarAbierta(k, true);
  assert.deepEqual(JSON.parse(disco.get("trama:respuestas-abiertas")!), [k]);
  const abierta = pintar(RESPUESTA_LARGA, false);
  assert.match(abierta, /aria-expanded="true".*Ver menos/s);
  assert.doesNotMatch(abierta, /hidden=""/);
  recordarAbierta(k, false);
  assert.equal(respuestaAbierta(k), false);
});

test("la que acaba de llegar se reconoce por el texto aunque el chat la arme de nuevo, y se olvida al cerrar el chat", () => {
  anotarLlegada(RESPUESTA_LARGA.slice(0, 2900));
  assert.equal(acabaDeLlegar(RESPUESTA_LARGA), true);
  assert.match(pintar(RESPUESTA_LARGA, false), /^<div class="el" data-larga="[^"]+">(?!.*vt-b)/s);
  assert.equal(acabaDeLlegar(`Otra. ${RESPUESTA_LARGA}`), false);
  anotarLlegada("El mapa");
  assert.equal(acabaDeLlegar(RESPUESTA_LARGA), false, "un comienzo igual no alcanza");
  anotarLlegada(RESPUESTA_LARGA);
  olvidarLlegada();
  assert.equal(acabaDeLlegar(RESPUESTA_LARGA), false);
});
