// El chat de un líder (src/hilo/Lider.tsx): cada texto que el modelo escribe entre herramientas queda en la conversación, en orden y con su
// resumen plegado del turno al terminar. Con Claude razonando a la vista (`pensamiento`), `vivo.razona` prende
// `razon` en el turno y antes el turno caía en `Lineal`: sólo se veía el último texto. Los eventos entran como del main, por un
// `window.hilos` falso (como tests/vivo.test.ts), y se pintan con react-dom/server (como tests/turno-intermedios.test.ts).
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { transformSync } from "esbuild";
import type { EventoLider, Mensaje } from "../src/datos/contrato.ts";

registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith(".") && !path.extname(spec) && ctx.parentURL?.includes("/src/")) {
      const base = path.join(path.dirname(fileURLToPath(ctx.parentURL)), spec);
      for (const f of [base + ".ts", base + ".tsx", path.join(base, "index.ts")])
        if (existsSync(f)) return next(path.relative(path.dirname(fileURLToPath(ctx.parentURL)), f).replace(/\\/g, "/").replace(/^(?!\.)/, "./"), ctx);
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

let emitir: (x: { sid: string; e: EventoLider }) => void = () => {};
const sinSoltar = () => () => {};
Object.assign(globalThis, {
  window: globalThis,
  requestAnimationFrame: () => 1,
  matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  location: { search: "?fixtures=0", hash: "" },
  document: { documentElement: {}, addEventListener() {}, removeEventListener() {}, getElementsByClassName: () => [], hidden: false, visibilityState: "visible" },
  hilos: {
    hilos: { leer: async () => ({ n: 1, datos: { hilos: [] } }), guardados: async () => null, alCambiar: sinSoltar, alEvento: sinSoltar },
    preferencias: { leer: async () => ({}), cacheVencida: async () => {} },
    lider: { alEvento: (fn: typeof emitir) => ((emitir = fn), () => {}), pendientes: async () => [], revisores: async (ids: string[]) => ids, alCola: sinSoltar, colas: async () => [] },
  },
});
createRequire(import.meta.url)("react").useSyncExternalStore = (_s: unknown, leer: () => unknown) => leer();

const { renderToStaticMarkup } = await import("react-dom/server");
const { createElement: h } = await import("react");
const { cambiarIdioma } = await import("../src/i18n/index.ts");
const { confirmar, enCurso, enviado, mensajesVistos, suscribir } = await import("../src/hilo/vivo.ts");
const { conversacionDe } = await import("../electron/lider-arma.ts");
const { turnos } = await import("../src/hilo/turnos.ts");
const { Turno } = await import("../src/hilo/Turno.tsx");

const A = "Limpieza hecha: worktrees huérfanos borrados.";
const B = "Etapa 1: miro los tests. Escribo los briefs.";
const C = "Listo: los tres briefs quedaron en el tablero.";
const PAG = { mensajes: [{ i: 0, rol: "user", texto: "hola", herramientas: [], ts: null, modelo: null }, { i: 1, rol: "assistant", texto: "Hola.", herramientas: [], ts: null, modelo: "claude-opus-5-5" }] as Mensaje[], total: 2 };

let n = 0;
/** Un mensaje del modelo como llega por el canal del líder: el razonamiento primero (Claude con `thinking`), después el mensaje entero. */
function decir(sid: string, texto: string, herramientas: string[]) {
  emitir({ sid, e: { tipo: "pensamiento", texto: "Pienso qué sigue." } });
  emitir({ sid, e: { tipo: "mensaje", mid: `msg_${++n}`, texto, herramientas, modelo: "claude-opus-5-5" } });
}

/** El último turno pintado como lo pinta Lider.tsx: `razon` = el motor deja ver su razonamiento (`vivo.razona`). */
function pintar(ms: Mensaje[], enCursoAhora: boolean, razon: boolean) {
  const t = turnos(ms).filter((x) => x.tipo === "turno").at(-1);
  assert.ok(t?.tipo === "turno");
  return renderToStaticMarkup(h("div", null, h(Turno, { t, vivo: false, enCurso: enCursoAhora, razon })));
}

/** Los textos se leen en orden. El resumen sólo reemplaza al estado en vivo cuando termina el turno. */
function intercalados(html: string, conC: boolean, terminado = false) {
  const a = html.indexOf(A);
  const b = html.indexOf(B);
  assert.ok(a >= 0, "el primer texto sigue en el chat");
  assert.ok(b > a, "el segundo texto, después del primero");
  if (conC) assert.ok(html.indexOf(C) > b, "el texto final, al final");
  const resumen = "Corrió 3 comandos, leyó 2 archivos";
  if (terminado) {
    assert.equal((html.match(/data-linea-pasos=/g) ?? []).length, 1);
    assert.match(html, /aria-expanded="false"/);
    assert.ok(html.indexOf(resumen) > b && html.indexOf(resumen) < html.indexOf(C));
  } else {
    assert.doesNotMatch(html, /data-linea-pasos=|Corrió 3 comandos|Leyó 2 archivos/);
  }
  assert.doesNotMatch(html, /<ul/);
}

test("turno EN CURSO de un líder con razonamiento: los textos intermedios no desaparecen", () => {
  cambiarIdioma("es");
  const sid = "intermedios-vivo";
  suscribir(sid, () => {});
  enviado(sid, "limpiá y arrancá la etapa 1", PAG.total);
  emitir({ sid, e: { tipo: "estado", ocupado: true, vivo: true } });
  decir(sid, A, ["Bash: git worktree prune", "Bash: git branch -D vieja", "Bash: ls"]);
  decir(sid, B, ["Read: a.ts", "Read: b.ts"]);
  const e = enCurso(sid);
  assert.ok(e.razona, "llegó razonamiento: Lider.tsx pasa `razon`");
  intercalados(pintar(mensajesVistos(PAG, e), true, e.razona), false);
  // Llega el texto final, todavía en vivo (el `parcial`): los dos de antes siguen.
  emitir({ sid, e: { tipo: "parcial", texto: C } });
  intercalados(pintar(mensajesVistos(PAG, enCurso(sid)), true, true), true);
});

test("turno TERMINADO (cargado del transcript): los tres textos, en orden, y un solo resumen", () => {
  cambiarIdioma("es");
  const el = (i: number, texto: string, herramientas: string[]): Mensaje => ({ i, rol: "assistant", texto, herramientas, ts: new Date((100 + i) * 1000).toISOString(), modelo: "claude-opus-5-5", pensado: "Pienso qué sigue." });
  const ms: Mensaje[] = [
    ...PAG.mensajes,
    { i: 2, rol: "user", texto: "limpiá y arrancá la etapa 1", herramientas: [], ts: new Date(100_000).toISOString(), modelo: null },
    el(3, A, ["Bash: git worktree prune", "Bash: git branch -D vieja", "Bash: ls"]),
    el(4, B, ["Read: a.ts", "Read: b.ts"]),
    el(5, C, []),
  ];
  // Con razonamiento (Claude con `thinking`, Gemini) y sin él: igual.
  for (const razon of [true, false]) intercalados(pintar(ms, false, razon), true, true);
});

// #2490: un hook Stop deja en el transcript su propio renglón («Stop hook feedback») y el stream no lo trae. Si detrás salía algo de la cola,
// la vista cortaba el transcript contando sólo los mensajes del stream: quedaba uno corta por renglón y el mensaje final del turno no se veía
// en todo el turno siguiente.
const RESUMEN = "Resumen: el bug quedó arreglado y commiteado.";
const FINAL = "Verificado: el árbol está limpio.";
const OTRO = "ahora seguí con lo otro";
const linea = (tipo: "user" | "assistant", content: unknown, extra: object = {}) =>
  JSON.stringify({ type: tipo, timestamp: "2026-11-21T21:00:00.000Z", message: { role: tipo, content, ...(tipo === "assistant" ? { model: "claude-opus-5-5" } : {}) }, ...extra });
const dice = (texto: string) => linea("assistant", [{ type: "text", text: texto }]);
const comando = (id: string, command: string) => [
  linea("assistant", [{ type: "tool_use", id, name: "Bash", input: { command } }]),
  linea("user", [{ type: "tool_result", tool_use_id: id, content: "ok" }]),
];
const feedback = linea("user", "Stop hook feedback:\n[revisar]: falta verificar", { isMeta: true });
const conHook = [...comando("t1", "npm test"), dice(RESUMEN), feedback, ...comando("t2", "git status"), dice(FINAL)];

/** Un turno (con o sin hook Stop en el medio), algo de la cola que sale antes de releer el transcript, y esa lectura: lo que se ve. */
function turnoYCola(sid: string, hook: boolean, transcript: string[]) {
  const antes = [linea("user", "hola"), dice("Hola.")];
  suscribir(sid, () => {});
  enviado(sid, "arreglá el bug", antes.length);
  emitir({ sid, e: { tipo: "estado", ocupado: true, vivo: true } });
  decir(sid, "", ["Bash: npm test"]);
  if (hook) {
    decir(sid, RESUMEN, []);
    decir(sid, "", ["Bash: git status"]);
  }
  decir(sid, FINAL, []);
  emitir({ sid, e: { tipo: "fin", error: null, ttl: null } });
  enviado(sid, OTRO, antes.length);
  const r = conversacionDe(sid, null, [...antes, linea("user", "arreglá el bug"), ...transcript].join("\n"));
  const pag = { mensajes: r.mensajes as Mensaje[], total: r.total };
  confirmar(sid, pag.total, false, pag.mensajes);
  return { pag, vistos: mensajesVistos(pag, enCurso(sid)) };
}
const veces = (html: string, x: string) => html.split(x).length - 1;
const pintarTodo = (ms: Mensaje[]) =>
  renderToStaticMarkup(h("div", null, turnos(ms).map((x) => (x.tipo === "turno" ? h(Turno, { key: x.key, t: x, vivo: false, enCurso: false, razon: true }) : null))));

test("#2490: un hook Stop hizo seguir el turno y salió algo de la cola: el resumen y el mensaje final quedan como mensajes", () => {
  cambiarIdioma("es");
  const { vistos } = turnoYCola("hook-cola", true, conHook);
  const html = pintarTodo(vistos);
  assert.equal(veces(html, RESUMEN), 1, "el resumen de antes del hook");
  assert.equal(veces(html, FINAL), 1, "el mensaje final");
  assert.ok(html.indexOf(FINAL) > html.indexOf(RESUMEN));
  assert.equal(vistos.filter((m) => m.texto === OTRO).length, 1);
  assert.equal(enCurso("hook-cola").tanda.length, 1, "el turno que terminó se soltó");
});

test("#2490: el renglón del hook no tapa que al transcript todavía le falta el mensaje final", () => {
  cambiarIdioma("es");
  const html = pintarTodo(turnoYCola("hook-corto", true, conHook.slice(0, -1)).vistos);
  assert.equal(veces(html, RESUMEN), 1);
  assert.equal(veces(html, FINAL), 1);
});

test("#2490: con el pedido nuevo ya en el transcript, no se ve dos veces", () => {
  cambiarIdioma("es");
  const { vistos } = turnoYCola("hook-nuevo", true, [...conHook, linea("user", OTRO)]);
  assert.equal(vistos.filter((m) => m.texto === OTRO).length, 1);
  assert.equal(veces(pintarTodo(vistos), FINAL), 1);
});

test("sin hook, lo de la cola suelta el turno anterior como siempre", () => {
  cambiarIdioma("es");
  const { pag, vistos } = turnoYCola("sin-hook", false, [...comando("t1", "npm test"), dice(FINAL)]);
  assert.equal(enCurso("sin-hook").base, pag.total);
  assert.deepEqual(vistos.map((m) => m.texto), ["hola", "Hola.", "arreglá el bug", "", FINAL, OTRO]);
});
