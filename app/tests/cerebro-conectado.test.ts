// Conexión del cerebro y la consola en el chat, los ayudantes y la lista (LogoTrabaja.tsx, LogoChat.tsx, Dibujito.tsx,
// Actividad.tsx y ActividadPrivada.tsx): transiciones puras, resolución de empresa y ausencia de Brain/Play para pensar o correr.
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
    body: { classList: { contains: () => false } },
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
const { avanzarComando, empresaDe, finFormaLogo, formaInicialLogo, inicioComando, pasoFormaLogo } = await import("../src/hilo/LogoTrabaja.tsx");
const { finFormaChat, formaInicialChat, LogoChat, pasoFormaChat } = await import("../src/barra/LogoChat.tsx");
const { Dibujito } = await import("../src/barra/Dibujito.tsx");
const { escenaDeWorker } = await import("../src/hilo/trabajando.ts");

const leer = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");

test("no queda ningún Brain ni Play de lucide para pensar o correr en los archivos conectados", () => {
  for (const rel of [
    "../src/hilo/LogoTrabaja.tsx",
    "../src/barra/LogoChat.tsx",
    "../src/barra/Dibujito.tsx",
    "../src/hilo/Actividad.tsx",
    "../src/privado/ActividadPrivada.tsx",
  ]) {
    const src = leer(rel);
    assert.doesNotMatch(src, /\bBrain\b/, `${rel} todavía nombra Brain`);
    assert.doesNotMatch(src, /\bPlay\b/, `${rel} todavía nombra Play`);
  }
});

test("empresaDe elige el logo de cada modelo (Claude, Gemini, Antigravity, Codex, Grok, OpenCode, Ollama, DSH, local)", () => {
  assert.equal(empresaDe("claude-opus-5-5"), "anthropic");
  assert.equal(empresaDe("claude-fable-5-2"), "anthropic");
  assert.equal(empresaDe("gemini-4-argon"), "google");
  assert.equal(empresaDe("agy:claude-opus-5-5"), "agy");
  assert.equal(empresaDe("agy:gpt-oss-120b"), "agy");
  assert.equal(empresaDe("codex:gpt-6.2-sol"), "openai");
  assert.equal(empresaDe("grok:grok-4"), "grok");
  assert.equal(empresaDe("opencode:opencode/big-pickle"), "opencode");
  assert.equal(empresaDe("ollama:qwen3-30b"), "ollama");
  assert.equal(empresaDe("dsh:deepseek/v4"), "dsh");
  assert.equal(empresaDe(null), "local");
});

test("transiciones en el chat: pensar→leer sale antes del gesto, pensar→correr va desde cerebro, dos seguidos no repiten entrada", () => {
  // Volver a un chat que ya pensaba o corría lo muestra así, sin entrada.
  assert.deepEqual(formaInicialLogo("piensa", true), { tipo: "cerebro", estado: "piensa" });
  assert.deepEqual(formaInicialLogo("corre", true), { tipo: "consola", estado: "corre", desde: "logo" });
  assert.deepEqual(formaInicialLogo("piensa", false), { tipo: "logo" });

  // Entrada normal y dos pensamientos seguidos: no repite entrada.
  let f = pasoFormaLogo({ tipo: "logo" }, "piensa", null);
  assert.deepEqual(f, { tipo: "cerebro", estado: "entra" });
  assert.equal(pasoFormaLogo(f, "piensa", null), f);
  f = finFormaLogo(f, "piensa", null);
  assert.deepEqual(f, { tipo: "cerebro", estado: "piensa" });
  assert.equal(pasoFormaLogo(f, "piensa", null), f);

  // Pensar → leer: `sale` y recién al terminar vuelve a ser logo (para que aparezca el ojo).
  const saliendo = pasoFormaLogo(f, "otro", null);
  assert.deepEqual(saliendo, { tipo: "cerebro", estado: "sale" });
  assert.equal(pasoFormaLogo(saliendo, "otro", null), saliendo);
  assert.deepEqual(finFormaLogo(saliendo, "otro", null), { tipo: "logo" });

  // Pensar → correr: consola con `desde="cerebro"`, sin pasar por el logo.
  let c = pasoFormaLogo(f, "corre", null);
  assert.deepEqual(c, { tipo: "consola", estado: "entra", desde: "cerebro" });
  c = finFormaLogo(c, "corre", null);
  assert.deepEqual(c, { tipo: "consola", estado: "corre", desde: "cerebro" });
  // Dos comandos seguidos: no repite entrada.
  assert.equal(pasoFormaLogo(c, "corre", null), c);
});

test("transiciones de la consola al terminar: bien muestra tilde, falla muestra cruz, desconocido vuelve sin marca", () => {
  const corriendo = { tipo: "consola" as const, estado: "corre" as const, desde: "cerebro" as const };

  // Terminó bien y pasa a leer: muestra `bien`, después `vuelve`, después logo (para el gesto siguiente).
  let f = pasoFormaLogo(corriendo, "otro", "bien");
  assert.deepEqual(f, { tipo: "consola", estado: "bien", desde: "cerebro" });
  f = finFormaLogo(f, "otro", null);
  assert.deepEqual(f, { tipo: "consola", estado: "vuelve", desde: "cerebro" });
  f = finFormaLogo(f, "otro", null);
  assert.deepEqual(f, { tipo: "logo" });

  // Falló mientras sigue en la escena del comando: muestra `falla`, se queda quieta al terminar y vuelve al cambiar de escena.
  let mal = pasoFormaLogo(corriendo, "corre", "falla");
  assert.deepEqual(mal, { tipo: "consola", estado: "falla", desde: "cerebro" });
  mal = finFormaLogo(mal, "corre", "falla");
  assert.deepEqual(mal, { tipo: "consola", estado: "falla", desde: "cerebro", listo: true });
  mal = pasoFormaLogo(mal, "piensa", null);
  assert.deepEqual(mal, { tipo: "consola", estado: "vuelve", desde: "cerebro" });
  mal = finFormaLogo(mal, "piensa", null);
  assert.deepEqual(mal, { tipo: "cerebro", estado: "entra" });

  // Sin dato de cómo terminó: vuelve sin tilde ni cruz.
  const sinDato = pasoFormaLogo(corriendo, "otro", null);
  assert.deepEqual(sinDato, { tipo: "consola", estado: "vuelve", desde: "cerebro" });
  assert.deepEqual(finFormaLogo(sinDato, "otro", null), { tipo: "logo" });
});

test("lista de chats: mini cerebro y mini consola sin dibujito en la esquina, y transiciones sin repetir entrada", () => {
  assert.deepEqual(formaInicialChat("piensa"), { tipo: "cerebro", estado: "piensa" });
  assert.deepEqual(formaInicialChat("corre"), { tipo: "consola", estado: "corre", desde: "logo" });
  assert.deepEqual(pasoFormaChat({ tipo: "cerebro", estado: "piensa" }, "corre"), { tipo: "consola", estado: "entra", desde: "cerebro" });
  const sale = pasoFormaChat({ tipo: "cerebro", estado: "piensa" }, "otro");
  assert.deepEqual(sale, { tipo: "cerebro", estado: "sale" });
  assert.deepEqual(finFormaChat(sale, "otro"), { tipo: "logo" });

  // Dibujito devuelve null en piensa y corre; LogoChat no dibuja `.lch-marca` vacía.
  assert.equal(renderToStaticMarkup(h(Dibujito, { g: { gesto: "piensa", frase: null } })), "");
  assert.equal(renderToStaticMarkup(h(Dibujito, { g: { gesto: "corre", frase: null } })), "");
  assert.match(renderToStaticMarkup(h(Dibujito, { g: { gesto: "lee", frase: null } })), /lucide-eye/);

  const htmlPiensa = renderToStaticMarkup(
    h(LogoChat, { sid: "s1", modelo: "agy:claude-opus-5-5", estado: "corre", gesto: "piensa", marca: h(Dibujito, { g: { gesto: "piensa", frase: null } }) }),
  );
  assert.match(htmlPiensa, /class="cb" data-marca="agy" data-e="piensa"/);
  assert.doesNotMatch(htmlPiensa, /lch-marca|gm-piensa/);

  const htmlCorre = renderToStaticMarkup(
    h(LogoChat, { sid: "s2", modelo: "gemini-4-argon", estado: "corre", gesto: "corre", marca: h(Dibujito, { g: { gesto: "corre", frase: null } }) }),
  );
  assert.match(htmlCorre, /class="co" data-marca="gemini" data-e="corre" data-tam="mini"/);
  assert.doesNotMatch(htmlCorre, /lch-marca|gm-corre/);
});

test("cómo terminó el comando: tilde y cruz sólo con el dato real de la herramienta", () => {
  const cierre = (command: string, resultado: { texto: string; error?: boolean } | null, mas: Record<string, unknown> = {}, id = "t1") =>
    escenaDeWorker({ id, nombre: "Bash", detalle: command, entrada: { command, ...mas }, resultado, evento: null }).cierre?.como;
  assert.equal(cierre("npm test", { texto: "ok" }), "bien");
  assert.equal(cierre("cd app && npm test", { texto: "ok" }), "bien");
  assert.equal(cierre("npm test", { texto: "Exit code 1", error: true }), "falla");
  // Sin saber cómo terminó, sin marca: por una tubería, al fondo, rechazado o cortado.
  assert.equal(cierre("npm test | tail -5", { texto: "" }), null);
  assert.equal(cierre("npm test", { texto: "Command running in background" }, { run_in_background: true }), null);
  assert.equal(cierre("npm test", { texto: "The user doesn't want to proceed with this tool use.", error: true }), null);
  // Todavía corriendo, o la salida que va largando una tarea de fondo: no hay cierre.
  assert.equal(cierre("npm test", null), undefined);
  assert.equal(cierre("npm test", { texto: "", error: false }, {}, "fondo"), undefined);
});

test("la consola marca el cierre del comando que muestra, nunca uno de antes", () => {
  const escena = (estado: string, mas: Record<string, unknown> = {}) =>
    ({ clave: "a", estado, que: null, desde: 0, renglones: [], punta: null, paginas: [], imagen: null, workers: [], resumen: null, ...mas }) as unknown as Parameters<typeof inicioComando>[0];
  // El que ya estaba al entrar al chat no se marca.
  const viejo = { id: "v", como: "bien" as const };
  let s = inicioComando(escena("corriendo", { cierre: viejo }), "c1");
  assert.equal(avanzarComando(s, escena("corriendo", { cierre: viejo }), "c1").resultado, null);
  // Al pasar a pensar llega cómo terminó.
  s = avanzarComando(s, escena("pensando", { cierre: { id: "n", como: "falla" } }), "p");
  assert.equal(s.resultado, "falla");
  // El siguiente arranca sin marca, y si no se sabe cómo salió se va sin ella.
  s = avanzarComando(s, escena("corriendo", { cierre: { id: "n", como: "falla" } }), "c2");
  assert.equal(s.resultado, null);
  s = avanzarComando(s, escena("leyendo", { cierre: { id: "m", como: null } }), "l");
  assert.equal(s.resultado, null);
});
