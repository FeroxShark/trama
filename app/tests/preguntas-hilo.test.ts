// AskUserQuestion contestada o descartada en la conversación de un líder:
//  - queda siempre a la vista como conversación (pregunta + opciones en chico a la izquierda, respuesta propia con hora a la derecha),
//    fuera del plegado «Corrió N comandos»;
//  - vale mientras el turno sigue, al terminar, al recargar y en un chat viejo leído del transcript;
//  - un turno que sólo corrió herramientas y preguntó nunca deja el chat en blanco;
//  - «Elegiste: …» / «You chose: …» suelto al pie ya no aparece.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { transformSync } from "esbuild";
import type { EventoLider, Mensaje } from "../src/datos/contrato.ts";
import { conversacionDe } from "../electron/lider-arma.ts";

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
const { contestarPregunta, enCurso, enviado, mensajesVistos, suscribir } = await import("../src/hilo/vivo.ts");
const { turnos } = await import("../src/hilo/turnos.ts");
const { partesDeTurno, Turno } = await import("../src/hilo/Turno.tsx");
const { PreguntasDelChat, TarjetaPregunta } = await import("../src/hilo/Preguntas.tsx");
const { resultadoRespuestas, tarjetaDePregunta } = await import("../src/hilo/preguntas-logica.ts");

const QS = [
  {
    question: "¿Cómo exponemos Immich?",
    header: "Acceso",
    multiSelect: false,
    options: [
      { label: "Sólo Tailscale (Recommended)", description: "Privado" },
      { label: "Proxy público", description: "Directo" },
    ],
  },
  {
    question: "¿Qué revisamos además?",
    header: "Extra",
    multiSelect: true,
    options: [
      { label: "Split DNS", description: "" },
      { label: "Logs del router", description: "" },
      { label: "AdGuard", description: "" },
    ],
  },
];

test("la tarjeta muestra cada explicación en su propio botón y se puede plegar sin descartar la selección", () => {
  cambiarIdioma("es");
  const t = tarjetaDePregunta("p", QS[0], 0);
  const props = { t, n: 1, total: 1, elegidas: ["Proxy público"], ocupada: false, alElegir: () => {}, alPlegar: () => {} };
  const abierta = renderToStaticMarkup(h(TarjetaPregunta, { ...props, plegada: false }));
  assert.match(abierta, /aria-label="Achicar"[^>]+aria-expanded="true"/);
  const [sugerida, elegida] = abierta.match(/<button[^>]+class="capsula tp-op"[^>]*>.*?<\/button>/g) ?? [];
  assert.match(sugerida, /Sólo Tailscale.*sugerida.*<span class="tp-op-detalle">Privado<\/span>/);
  assert.match(elegida, /aria-pressed="true".*Proxy público.*<span class="tp-op-detalle">Directo<\/span>/);
  assert.doesNotMatch(abierta, /title="(?:Privado|Directo)"|class="tp-det"/);
  const plegada = renderToStaticMarkup(h(TarjetaPregunta, { ...props, plegada: true }));
  assert.match(plegada, /aria-label="Ver la pregunta"[^>]+aria-expanded="false"/);
  assert.match(plegada, /class="tp-cuerpo"[^>]* hidden=""/);
  assert.match(plegada, /aria-pressed="true"/);

  const sinDetalle = renderToStaticMarkup(h(TarjetaPregunta, { ...props, t: tarjetaDePregunta("p", QS[1], 1), plegada: false }));
  assert.doesNotMatch(sinDetalle, /data-detalladas|tp-op-detalle/);
});

const pintarTurno = (ms: Mensaje[], enCursoAhora: boolean) => {
  const t = turnos(ms).filter((x) => x.tipo === "turno").at(-1);
  assert.ok(t?.tipo === "turno");
  return renderToStaticMarkup(h("div", { className: "conv" }, h(Turno, { t, vivo: false, enCurso: enCursoAhora })));
};

test("turno que sólo corre herramientas y pregunta: durante el turno y al recargar se ven el trabajo previo, cada pregunta y la respuesta con hora", () => {
  cambiarIdioma("en");
  const sid = "solo-herramientas";
  suscribir(sid, () => {});
  const pag = { mensajes: [] as Mensaje[], total: 0 };
  enviado(sid, "Tengo un problema con Tailscale en el celular", 0);
  emitir({ sid, e: { tipo: "estado", ocupado: true, vivo: true } });

  // 9 comandos sin texto intermedio: todavía sin preguntar, el chat ya muestra el hilo, con los últimos 4 y «5 steps earlier» (nunca queda vacío).
  const cmds = Array.from({ length: 9 }, (_, k) => ({ nombre: "Bash", entrada: { command: `cmd-${k}` }, id: `b${k}` }));
  emitir({ sid, e: { tipo: "mensaje", mid: "m1", texto: "", herramientas: cmds.map((c) => `Bash: ${c.entrada.command}`), modelo: "claude-opus-5-5", det: cmds } });
  for (const c of cmds) emitir({ sid, e: { tipo: "resultado", id: c.id, texto: "ok", error: false } });
  const antesDePreguntar = pintarTurno(mensajesVistos(pag, enCurso(sid)), true);
  assert.match(antesDePreguntar, /5 steps earlier/);
  assert.equal((antesDePreguntar.match(/class="hp-paso"/g) ?? []).length, 4);

  // Llama a AskUserQuestion (abierta): no suma a «Ran 9 commands» ni aparece todavía duplicada en el hilo.
  emitir({ sid, e: { tipo: "mensaje", mid: "m2", texto: "", herramientas: ["AskUserQuestion"], modelo: "claude-opus-5-5", det: [{ nombre: "AskUserQuestion", entrada: { questions: QS }, id: "tq1" }] } });
  emitir({ sid, e: { tipo: "permiso", id: "p1", herramienta: "AskUserQuestion", detalle: null, plan: null, preguntas: QS, tool_use_id: "tq1" } });
  const abierta = pintarTurno(mensajesVistos(pag, enCurso(sid)), true);
  assert.match(abierta, /5 steps earlier/);
  assert.doesNotMatch(abierta, /used 1 more tool|data-pregunta-hilo/);

  // El dueño contesta la 1ª con texto libre y la 2ª eligiendo dos opciones: queda en el hilo AL INSTANTE, durante el turno.
  const answers = {
    [QS[0].question]: "Como tenemos mi-casa.example podríamos hacer una pública pero segura",
    [QS[1].question]: "Split DNS, AdGuard",
  };
  contestarPregunta(sid, "p1", "tq1", { texto: resultadoRespuestas(answers), error: false });
  const durante = pintarTurno(mensajesVistos(pag, enCurso(sid)), true);
  const idxRan = durante.indexOf("Ran 9 commands");
  const idxQ1 = durante.indexOf("¿Cómo exponemos Immich?");
  const idxA1 = durante.indexOf("Como tenemos mi-casa.example podríamos hacer una pública pero segura");
  const idxQ2 = durante.indexOf("¿Qué revisamos además?");
  const idxA2 = durante.indexOf("Split DNS, AdGuard");
  assert.ok(idxRan >= 0 && idxQ1 > idxRan && idxA1 > idxQ1 && idxQ2 > idxA1 && idxA2 > idxQ2, "orden cronológico: trabajo previo → P1 → R1 → P2 → R2");
  assert.equal((durante.match(/data-pregunta-hilo=""/g) ?? []).length, 2, "un bloque por pregunta");
  assert.equal((durante.match(/data-pregunta-resp=""/g) ?? []).length, 2, "una burbuja propia por respuesta");
  assert.equal((durante.match(/class="hora" data-der=""/g) ?? []).length, 2, "cada respuesta lleva su hora a la derecha");
  // En P1 (texto libre) ninguna opción está elegida; en P2 (multiSelect) Split DNS y AdGuard llevan marca y palabra («chosen»).
  assert.equal((durante.match(/data-elegida=""/g) ?? []).length, 2);
  assert.equal((durante.match(/pq-hilo-marca">chosen</g) ?? []).length, 2);
  assert.doesNotMatch(durante, /You chose|used 1 more tool/);

  // PreguntasDelChat ya no pinta ningún «You chose: …» suelto al pie.
  const pie = renderToStaticMarkup(h(PreguntasDelChat, { sid, tandas: [], abiertas: [], plegadas: new Set(), alPlegar: () => {}, alMandar: () => {}, children: (p: unknown) => p }));
  assert.equal(pie, "");
});

test("al recargar (o en un chat viejo del transcript): conserva pregunta, opciones elegidas, descartada, hora y trabajo previo/posterior", () => {
  cambiarIdioma("es");
  const l = (o: unknown) => JSON.stringify(o);
  const q2 = { question: "¿Reinicio el router ahora?", header: "Router", multiSelect: false, options: [{ label: "Sí" }, { label: "Después" }] };
  const transcript = [
    l({ type: "user", timestamp: "2026-12-16T13:32:00.000Z", message: { role: "user", content: "revisá el dns" } }),
    l({ type: "assistant", timestamp: "2026-12-16T13:33:00.000Z", message: { id: "m1", model: "claude-opus-5-5", content: [{ type: "tool_use", id: "b1", name: "Bash", input: { command: "tailscale status" } }] } }),
    l({ type: "user", timestamp: "2026-12-16T13:33:05.000Z", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "b1", content: "ok" }] } }),
    l({ type: "assistant", timestamp: "2026-12-16T13:34:00.000Z", message: { id: "m2", model: "claude-opus-5-5", content: [{ type: "tool_use", id: "q1", name: "AskUserQuestion", input: { questions: [QS[0]] } }] } }),
    l({
      type: "user",
      timestamp: "2026-12-16T13:36:00.000Z",
      message: {
        role: "user",
        content: [{ type: "tool_result", tool_use_id: "q1", content: 'The user answered: "¿Cómo exponemos Immich?"="Sólo Tailscale (Recommended)". Read the answers carefully.' }],
      },
    }),
    l({ type: "assistant", timestamp: "2026-12-16T13:37:00.000Z", message: { id: "m3", model: "claude-opus-5-5", content: [{ type: "tool_use", id: "q2", name: "AskUserQuestion", input: { questions: [q2] } }] } }),
    l({
      type: "user",
      timestamp: "2026-12-16T13:38:00.000Z",
      message: {
        role: "user",
        content: [{ type: "tool_result", tool_use_id: "q2", is_error: true, content: "The user declined to answer the questions." }],
      },
    }),
    l({ type: "assistant", timestamp: "2026-12-16T13:39:00.000Z", message: { id: "m4", model: "claude-opus-5-5", content: [{ type: "tool_use", id: "r1", name: "Read", input: { file_path: "/etc/resolv.conf" } }] } }),
    l({ type: "user", timestamp: "2026-12-16T13:39:02.000Z", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "r1", content: "nameserver 100.100.100.100" }] } }),
    l({ type: "assistant", timestamp: "2026-12-16T13:40:00.000Z", message: { id: "m5", model: "claude-opus-5-5", content: [{ type: "text", text: "Listo, queda sólo por Tailscale." }] } }),
  ].join("\n");

  const pag = conversacionDe("00000000-0000-4000-8000-000000000001", "/t.jsonl", transcript);
  // Sólo AskUserQuestion guarda la hora de su tool_result (Bash/Read no).
  assert.equal(pag.mensajes[1].det?.[0].resultado?.ts, undefined);
  assert.equal(pag.mensajes[2].det?.[0].resultado?.ts, "2026-12-16T13:36:00.000Z");
  assert.equal(pag.mensajes[3].det?.[0].resultado?.ts, "2026-12-16T13:38:00.000Z");

  const turno = turnos(pag.mensajes as Mensaje[]).find((x) => x.tipo === "turno")!;
  assert.equal(turno.tipo, "turno");
  const partes = partesDeTurno(turno);
  assert.deepEqual(
    partes.map((p) => p.tipo),
    ["tramo", "pregunta", "pregunta", "tramo"],
  );

  const html = pintarTurno(pag.mensajes as Mensaje[], false);
  const iCmd = html.indexOf("Corrió un comando");
  const iQ1 = html.indexOf("¿Cómo exponemos Immich?");
  const iElegida = html.indexOf('pq-hilo-marca">elegida<');
  const iQ2 = html.indexOf("¿Reinicio el router ahora?");
  const iDesc = html.indexOf("No se contestó");
  const iRead = html.indexOf("Leyó un archivo");
  const iFin = html.indexOf("Listo, queda sólo por Tailscale.");
  assert.ok(iCmd >= 0 && iQ1 > iCmd && iElegida > iQ1 && iQ2 > iElegida && iDesc > iQ2 && iRead > iDesc && iFin > iRead);
  assert.doesNotMatch(html, /\(Recommended\)|Elegiste:|usó 1 herramienta más/);
  assert.equal((html.match(/class="hora" data-der=""/g) ?? []).length, 2, "las dos tandas traen su hora");
});

test("tarjeta con navegación: flechas ‹ › alrededor de «n de total», deshabilitadas en los extremos y respuesta libre conservada", () => {
  cambiarIdioma("es");
  const t = tarjetaDePregunta("p", QS[0], 0);
  const base = { t, plegada: false, compacta: true, elegidas: [], ocupada: false, alElegir: () => {}, alPlegar: () => {}, campo: { escribir: () => {} } };

  const primera = renderToStaticMarkup(h(TarjetaPregunta, {
    ...base,
    n: 1,
    total: 3,
    navegacion: { puedeAnterior: false, puedeSiguiente: true, anterior: () => {}, siguiente: () => {} },
  }));
  assert.match(primera, /class="tp-nav"/);
  assert.match(primera, /aria-label="Pregunta anterior"[^>]+disabled=""/);
  assert.match(primera, /1 de 3/);
  assert.doesNotMatch(primera, /aria-label="Pregunta siguiente"[^>]+disabled=""/);

  const segunda = renderToStaticMarkup(h(TarjetaPregunta, {
    ...base,
    n: 2,
    total: 3,
    otro: "Con WireGuard",
    animar: true,
    navegacion: { puedeAnterior: true, puedeSiguiente: true, anterior: () => {}, siguiente: () => {} },
  }));
  assert.doesNotMatch(segunda, /aria-label="Pregunta anterior"[^>]+disabled=""/);
  assert.doesNotMatch(segunda, /aria-label="Pregunta siguiente"[^>]+disabled=""/);
  assert.match(segunda, /2 de 3/);
  assert.match(segunda, />Con WireGuard<\/textarea>/);
  assert.match(segunda, /data-guardada="true"/);
  assert.match(segunda, /data-cambio="true"/);

  const ultima = renderToStaticMarkup(h(TarjetaPregunta, {
    ...base,
    n: 3,
    total: 3,
    navegacion: { puedeAnterior: true, puedeSiguiente: false, anterior: () => {}, siguiente: () => {} },
  }));
  assert.doesNotMatch(ultima, /aria-label="Pregunta anterior"[^>]+disabled=""/);
  assert.match(ultima, /aria-label="Pregunta siguiente"[^>]+disabled=""/);
  assert.match(ultima, /3 de 3/);

  // Con 2 preguntas en PreguntasDelChat, muestra una por vez con sus flechas y «1 de 2».
  const dos = QS.map((q, i) => tarjetaDePregunta("p2", q, i));
  let lugares: Map<string, unknown[]> | null = null;
  const Raiz = () => {
    const el = (PreguntasDelChat as any)({
      sid: "s-dos",
      tandas: [{ id: "p2", herramienta: "AskUserQuestion", detalle: null, plan: null, preguntas: QS, tool_use_id: "t2" }],
      abiertas: dos,
      posiciones: new Map(),
      alMandar: () => {},
      children: (p: unknown) => p,
    });
    lugares = el.props.value;
    return el.props.children;
  };
  const pieDos = renderToStaticMarkup(h(Raiz));
  assert.match(pieDos, /2 preguntas/);
  const visibles = [...lugares!.values()].flat();
  assert.equal(visibles.length, 1, "con 2 preguntas se dibuja una sola por vez");
  const cardHtml = renderToStaticMarkup(visibles[0] as any);
  assert.match(cardHtml, /1 de 2/);
  assert.match(cardHtml, /aria-label="Pregunta anterior"[^>]+disabled=""/);
  assert.match(cardHtml, /aria-label="Pregunta siguiente"/);
});
