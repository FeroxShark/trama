// src/hilo/vivo.ts: el texto que va llegando de un líder (`parcial`) y el mensaje entero que lo
// cierra son UN solo mensaje en la vista, en el mismo lugar, y al final queda igual que si los
// parciales no hubieran llegado nunca. Los eventos entran por un `window.hilos` falso, como del
// main. Los imports de src/ van sin extensión: un hook les busca el `.ts`; `window`, `location`
// y `requestAnimationFrame` van antes del import.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { setImmediate } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import type { EventoLider, Mensaje } from "../src/datos/contrato.ts";
import { conversacionDe, parsearLinea } from "../electron/lider-arma.ts";

registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith(".") && ctx.parentURL) {
      const dir = path.dirname(fileURLToPath(ctx.parentURL));
      if (!path.extname(spec) && ctx.parentURL.includes("/src/")) {
        const base = path.join(dir, spec);
        for (const f of [base + ".ts", base + ".tsx", path.join(base, "index.ts")])
          if (existsSync(f)) return next(path.relative(dir, f).replace(/\\/g, "/").replace(/^(?!\.)/, "./"), ctx);
      }
      if (spec.endsWith(".js") && ctx.parentURL.includes("/electron/") && existsSync(path.join(dir, spec.slice(0, -3) + ".ts")))
        return next(spec.slice(0, -3) + ".ts", ctx);
    }
    return next(spec, ctx);
  },
});

let emitir: (x: { sid: string; e: EventoLider }) => void = () => {};
type Permiso = Extract<EventoLider, { tipo: "permiso" }>;
let pendientes: (sid: string) => Promise<Permiso[]> = async () => [];
let leerPreferencias: () => Promise<{ cacheVencida?: "seguir" | "resumen" }> = async () => ({});
let revisores: (ids: string[]) => Promise<string[]> = async (ids) => ids;
const sinSoltar = () => () => {};
Object.assign(globalThis, {
  location: { search: "?fixtures=0" },
  requestAnimationFrame: () => 1,
  window: {
    hilos: {
      hilos: { leer: async () => ({ n: 1, datos: { hilos: [] } }), guardados: async () => null, alCambiar: sinSoltar, alEvento: sinSoltar },
      preferencias: { leer: () => leerPreferencias(), cacheVencida: async () => {} },
      lider: {
        alEvento: (fn: typeof emitir) => ((emitir = fn), () => {}),
        pendientes: (sid: string) => pendientes(sid),
        revisores: (ids: string[]) => revisores(ids),
        // La cola vive en el main (electron/cola.ts): vivo.ts la escucha y la pide al suscribirse.
        alCola: sinSoltar,
        colas: async () => [],
      },
    },
  },
});

const { comandoCrudo, confirmar, contestado, contestarPregunta, correrBase, enCurso, enviado, enviadoDirecto, falloDirecto, lineasDelTurno, mensajesVistos, parando, pensandoAhora, quietoDesde, suscribir } = await import("../src/hilo/vivo.ts");
const { turnos } = await import("../src/hilo/turnos.ts");
const { vivoDeMision } = await import("../src/paneles/mision-vivo.ts");
const { tandasPendientes } = await import("../src/hilo/preguntas-logica.ts");
const { fuente } = await import("../src/datos/fuente.ts");
const { alCambiarCacheEleccion, cacheEleccion, cambiarCacheEleccion } = await import("../src/hilo/cache-eleccion.ts");

test("un fallo al leer el plan pendiente permite rehidratarlo al volver al hilo", async (t) => {
  const sid = "plan-rehidratado";
  let lecturas = 0;
  pendientes = async () => {
    if (++lecturas === 1) throw new Error("Se cortó el puente");
    return [{ tipo: "permiso", id: "plan", herramienta: "ExitPlanMode", detalle: null, plan: "Plan pendiente", preguntas: null, tool_use_id: null }];
  };
  t.after(() => { pendientes = async () => []; });

  suscribir(sid, () => {})();
  suscribir(sid, () => {})();
  await setImmediate();
  assert.equal(lecturas, 1, "comparte una lectura en curso");
  assert.equal(enCurso(sid).pide.length, 0);

  suscribir(sid, () => {})();
  await setImmediate();
  assert.equal(lecturas, 2);
  assert.equal(enCurso(sid).pide[0]?.id, "plan");
  suscribir(sid, () => {})();
  assert.equal(lecturas, 2, "una lectura exitosa se hace una sola vez");
});

test("la preferencia guardada vuelve a leerse tras un fallo del puente", async (t) => {
  let lecturas = 0;
  let terminar!: (r: { cacheVencida: "resumen" }) => void;
  leerPreferencias = async () => {
    if (++lecturas === 1) throw new Error("Se cortó el puente");
    return new Promise((resolver) => { terminar = resolver; });
  };
  t.after(() => { leerPreferencias = async () => ({}); });
  const cambios: string[] = [];
  t.after(alCambiarCacheEleccion(() => cambios.push(cacheEleccion())));

  assert.equal(cacheEleccion(), "preguntar");
  assert.equal(cacheEleccion(), "preguntar");
  assert.equal(lecturas, 1);
  await setImmediate();
  assert.equal(cacheEleccion(), "preguntar");
  assert.equal(lecturas, 2);
  terminar({ cacheVencida: "resumen" });
  await setImmediate();
  assert.equal(cacheEleccion(), "resumen");
  assert.deepEqual(cambios, ["resumen"]);

  cambiarCacheEleccion("seguir");
  assert.equal(cacheEleccion(), "seguir");
  assert.equal(lecturas, 2);
});

test("un fallo del puente de revisores no habilita modelos y la tarjeta avisa en palabras", async (t) => {
  const ids = ["claude-opus-5-5", "gemini-4-argon"];
  revisores = async () => { throw new Error("Se cortó el puente"); };
  t.after(() => { revisores = async (ids) => ids; });
  await assert.rejects(fuente.liderRevisores(ids), /Se cortó el puente/);
  revisores = async () => [ids[0]];
  assert.deepEqual(await fuente.liderRevisores(ids), [ids[0]]);

  const lider = readFileSync(path.join(import.meta.dirname, "..", "src", "hilo", "Lider.tsx"), "utf8");
  assert.match(lider, /setRevisores\("fallo"\);\s*setRevisando\(false\)/);
  assert.match(lider, /revisores === "fallo".*role="alert".*tr\("plan\.revisoresFallo"\)/);
  assert.match(lider, /revisando && Array\.isArray\(revisores\)/);
});

const viejo = (i: number, rol: Mensaje["rol"], texto: string): Mensaje => ({ i, rol, texto, herramientas: [], ts: null, modelo: rol === "assistant" ? "claude-opus-5-5" : null });
/** Lo que ya estaba en el transcript antes del turno. */
const PAG = { mensajes: [viejo(0, "user", "hola"), viejo(1, "assistant", "Hola.")], total: 2 };
const TEXTO = "Va una lista:\n\n- uno\n- **dos**\n\n```js\nconst x = 1;\n```\n\nListo.";
const entero = (mid: string, texto: string, herramientas: string[] = []): EventoLider => ({ tipo: "mensaje", mid, texto, herramientas, modelo: "claude-opus-5-5" });

/** Lo que ve la vista, sin las horas (son las del momento en que llegó cada cosa). */
const visto = (sid: string, pag = PAG) => mensajesVistos(pag, enCurso(sid)).map((m) => ({ ...m, ts: null }));
const items = (sid: string, pag = PAG) => turnos(visto(sid, pag), null);
/** Los mensajes del asistente de este turno (lo que vino después de lo que mandó Ana). */
const delTurno = (sid: string) => visto(sid).filter((m) => m.i > 2);

function empezar(sid: string) {
  suscribir(sid, () => {});
  enviado(sid, "contame", PAG.total);
  emitir({ sid, e: { tipo: "estado", ocupado: true, vivo: true } });
}
function terminar(sid: string) {
  emitir({ sid, e: { tipo: "fin", error: null, ttl: 3600 } });
  emitir({ sid, e: { tipo: "estado", ocupado: false, vivo: true } });
}

test("Mandar ya: queda en el chat al instante, cuenta como esperando hasta su eco y no toca el turno", () => {
  empezar("directo");
  emitir({ sid: "directo", e: entero("msg_a", "Voy a mirar.", ["Bash: sleep 20"]) });
  const antes = enCurso("directo");
  enviadoDirecto("directo", "cambiá de idea");
  const e = enCurso("directo");
  assert.equal(e.directos, 1);
  assert.equal(e.ocupado, true);
  assert.equal(e.turno, antes.turno, "el turno en curso sigue siendo el mismo");
  assert.deepEqual(visto("directo").filter((m) => m.rol === "user").map((m) => m.texto), ["hola", "contame", "cambiá de idea"]);
  // El eco (entregado) baja la cuenta, y nunca por debajo de 0.
  emitir({ sid: "directo", e: { tipo: "entregado", texto: "cambiá de idea" } });
  assert.equal(enCurso("directo").directos, 0);
  emitir({ sid: "directo", e: { tipo: "entregado", texto: "otro" } });
  assert.equal(enCurso("directo").directos, 0);
  terminar("directo");
});

test("Mandar ya que falla: el mensaje sale del chat y el turno sigue; un fin deja la cuenta en 0", () => {
  empezar("directo2");
  enviadoDirecto("directo2", "no sale");
  assert.equal(enCurso("directo2").directos, 1);
  falloDirecto("directo2");
  assert.equal(enCurso("directo2").directos, 0);
  assert.deepEqual(visto("directo2").filter((m) => m.rol === "user").map((m) => m.texto), ["hola", "contame"]);
  assert.equal(enCurso("directo2").ocupado, true);
  enviadoDirecto("directo2", "sin eco");
  terminar("directo2");
  assert.equal(enCurso("directo2").directos, 0, "terminado el turno no queda esperando nada");
});

test("Mandar ya: la burbuja dice en cola hasta su eco (el más viejo con ese texto); el fin del turno no la quita", () => {
  empezar("encola");
  emitir({ sid: "encola", e: entero("msg_b", "Voy a mirar.", ["Bash: sleep 20"]) });
  enviadoDirecto("encola", "primero");
  enviadoDirecto("encola", "segundo");
  const encolados = () => enCurso("encola").tanda.filter((m) => m.enCola).map((m) => m.texto);
  assert.deepEqual(encolados(), ["primero", "segundo"]);
  emitir({ sid: "encola", e: { tipo: "entregado", texto: "otro" } });
  assert.deepEqual(encolados(), ["primero", "segundo"], "un eco de otro texto no toca ninguna");
  emitir({ sid: "encola", e: { tipo: "entregado", texto: "segundo" } });
  assert.deepEqual(encolados(), ["primero"]);
  terminar("encola");
  assert.deepEqual(encolados(), ["primero"], "sin eco todavía sigue en cola aunque el turno haya terminado");
  emitir({ sid: "encola", e: { tipo: "entregado", texto: " primero " } });
  assert.deepEqual(encolados(), []);
  assert.equal(enCurso("encola").directos, 0);
});

test("parciales + definitivo = un solo mensaje, igual al de hoy", () => {
  // Con el texto llegando de a pedazos.
  empezar("con");
  let dicho = "";
  let key: string | null = null;
  for (let k = 0; k < TEXTO.length; k += 7) {
    const pedazo = TEXTO.slice(k, k + 7);
    dicho += pedazo;
    emitir({ sid: "con", e: { tipo: "parcial", texto: pedazo } });
    const ms = delTurno("con");
    assert.equal(ms.length, 1, "mientras llega, un solo mensaje del asistente");
    assert.deepEqual(ms[0], { i: 3, rol: "assistant", texto: dicho, herramientas: [], ts: null, modelo: null });
    const its = items("con");
    const ultimo = its.at(-1)!;
    assert.equal(its.length, 4);
    assert.equal(ultimo.tipo, "turno");
    if (ultimo.tipo !== "turno") return;
    assert.equal(ultimo.texto, dicho);
    // El mismo turno de punta a punta: React no lo desmonta, sólo le cambia el texto.
    key ??= ultimo.key;
    assert.equal(ultimo.key, key);
  }
  assert.equal(dicho, TEXTO);
  emitir({ sid: "con", e: entero("msg_1", TEXTO) });
  assert.equal(enCurso("con").parcial, "");
  assert.equal(delTurno("con").length, 1, "el entero reemplaza al parcial: no hay dos");
  assert.equal(delTurno("con")[0].i, 3);
  const itsCon = items("con");
  assert.equal(itsCon.at(-1)!.key, key);

  // Sin parciales (como llegaba antes): el mensaje entero y nada más.
  empezar("sin");
  emitir({ sid: "sin", e: entero("msg_1", TEXTO) });
  assert.deepEqual(visto("con"), visto("sin"));
  assert.deepEqual(itsCon, items("sin"));

  // Al terminar el turno siguen iguales.
  terminar("con");
  terminar("sin");
  assert.deepEqual(visto("con"), visto("sin"));
  assert.deepEqual(items("con"), items("sin"));
  assert.equal(visto("con").filter((m) => m.texto === TEXTO).length, 1);

  // Y cuando el transcript ya lo trae, queda el transcript solo.
  const pag = { mensajes: [...PAG.mensajes, viejo(2, "user", "contame"), viejo(3, "assistant", TEXTO)], total: 4 };
  confirmar("con", pag.total);
  assert.equal(mensajesVistos(pag, enCurso("con")), pag.mensajes);
});

test("texto, herramienta y más texto: cada parcial es del mensaje que sigue, nunca uno de más", () => {
  empezar("pasos");
  const pasos: [EventoLider, number][] = [
    [{ tipo: "parcial", texto: "Voy a " }, 1],
    [{ tipo: "parcial", texto: "mirar." }, 1],
    [entero("msg_a", "Voy a mirar."), 1],
    // Otro bloque del mismo mensaje: se junta con el anterior.
    [entero("msg_a", "", ["Bash: ls"]), 1],
    [{ tipo: "parcial", texto: "Lis" }, 2],
    [{ tipo: "parcial", texto: "to." }, 2],
    [entero("msg_b", "Listo."), 2],
  ];
  for (const [e, cuantos] of pasos) {
    emitir({ sid: "pasos", e });
    assert.equal(delTurno("pasos").length, cuantos);
    // Siempre un solo turno, detrás de lo que mandó Ana.
    assert.deepEqual(items("pasos").map((x) => x.tipo), ["yo", "turno", "yo", "turno"]);
  }
  assert.deepEqual(delTurno("pasos").map((m) => [m.texto, m.herramientas]), [["Voy a mirar.", ["Bash: ls"]], ["Listo.", []]]);
  const t = items("pasos").at(-1)!;
  assert.equal(t.tipo === "turno" && t.texto, "Listo.");
});

test("cortado a mitad (Parar, o el proceso murió): el texto a medias no queda colgado", () => {
  empezar("corte");
  emitir({ sid: "corte", e: { tipo: "parcial", texto: "Empiezo a " } });
  assert.equal(delTurno("corte").length, 1);
  terminar("corte");
  assert.equal(enCurso("corte").parcial, "");
  assert.equal(delTurno("corte").length, 0);

  empezar("muerto");
  emitir({ sid: "muerto", e: { tipo: "parcial", texto: "Empiezo a " } });
  emitir({ sid: "muerto", e: { tipo: "salio", codigo: 1, error: "socket hang up" } });
  assert.equal(enCurso("muerto").parcial, "");
});

test("dos tandas de preguntas a la vez: de a una, la más vieja primero; contestar la primera deja la segunda", () => {
  const sid = "dos-tandas";
  suscribir(sid, () => {});
  const qs = (n: string) => [{ question: `¿${n}?`, header: n, multiSelect: false, options: [{ label: "Sí", description: "" }] }];
  const pide = (id: string, preguntas: ReturnType<typeof qs> | null): EventoLider => ({ tipo: "permiso", id, herramienta: preguntas ? "AskUserQuestion" : "Bash", detalle: null, plan: null, preguntas, tool_use_id: `t-${id}` });
  emitir({ sid, e: pide("a", qs("A")) });
  emitir({ sid, e: pide("bash", null) });
  emitir({ sid, e: pide("b", qs("B")) });
  assert.deepEqual(tandasPendientes(enCurso(sid).pide).map((p) => p.id), ["a", "b"]);
  // Contestar la primera: queda la segunda, ahora sola.
  contestado(sid, "a");
  assert.deepEqual(tandasPendientes(enCurso(sid).pide).map((p) => p.id), ["b"]);
  // Un pedido repetido (el main lo reenvía) no duplica la tanda.
  emitir({ sid, e: pide("b", qs("B")) });
  assert.deepEqual(tandasPendientes(enCurso(sid).pide).map((p) => p.id), ["b"]);
  contestado(sid, "b");
  assert.deepEqual(tandasPendientes(enCurso(sid).pide), []);
  assert.deepEqual(enCurso(sid).pide.map((p) => p.id), ["bash"]);
});

test("una tanda reenviada (vista recargada, el main la repite) conserva su lugar: la primera sigue arriba", () => {
  const sid = "tanda-repetida";
  suscribir(sid, () => {});
  const qs = (n: string) => [{ question: `¿${n}?`, header: n, multiSelect: false, options: [{ label: "Sí", description: "" }] }];
  const pide = (id: string, n: string): EventoLider => ({ tipo: "permiso", id, herramienta: "AskUserQuestion", detalle: null, plan: null, preguntas: qs(n), tool_use_id: `t-${id}` });
  emitir({ sid, e: pide("a", "A") });
  emitir({ sid, e: pide("b", "B") });
  emitir({ sid, e: pide("a", "A") });
  assert.deepEqual(tandasPendientes(enCurso(sid).pide).map((p) => p.id), ["a", "b"]);
  // Contestada una que ya no está (el eco llega tarde): no toca la otra.
  contestado(sid, "zzz");
  assert.deepEqual(tandasPendientes(enCurso(sid).pide).map((p) => p.id), ["a", "b"]);
});

// El razonamiento (`thinking`): llega por deltas, se acumula en vivo y al terminar queda en el turno (plegado en la vista).
const STREAM_PENSANDO = readFileSync(path.join(import.meta.dirname, "fixtures", "stream-pensando.jsonl"), "utf8").split("\n").filter(Boolean);
const RAZON = "Ana quiere saber qué falló en el índice. Primero miro el log, después decido.";

test("razonamiento: se acumula en vivo, el entero lo reemplaza en su lugar y queda en el turno", () => {
  empezar("razona");
  const sid = "razona";
  const ultimo = () => {
    const t = items(sid).at(-1)!;
    assert.equal(t.tipo, "turno");
    return t as Extract<ReturnType<typeof items>[number], { tipo: "turno" }>;
  };
  let key: string | null = null;
  let hubo = 0;
  let pensado = "";
  for (const linea of STREAM_PENSANDO) {
    for (const ev of parsearLinea(linea)) {
      // El main solo manda lo que le importa a la vista: el resto de los eventos no cambia este turno.
      if (ev.tipo !== "pensamiento" && ev.tipo !== "parcial" && ev.tipo !== "mensaje" && ev.tipo !== "fin") continue;
      const e = ev as EventoLider;
      emitir({ sid, e });
      if (ev.tipo === "pensamiento") {
        hubo++;
        pensado += ev.texto;
        // En vivo: lo que llegó hasta ahora, en el turno, todavía sin texto.
        assert.equal(enCurso(sid).pensando, pensado);
        assert.equal(ultimo().pensado, pensado);
        assert.equal(ultimo().texto, null);
        key ??= ultimo().key;
        assert.equal(ultimo().key, key, "el mismo turno de punta a punta");
      }
    }
  }
  assert.equal(hubo, 4, "los cuatro deltas del fixture");
  assert.equal(pensado, RAZON);
  // El mensaje entero del razonamiento ya lo reemplazó: nada vivo, y un solo mensaje del asistente con las dos cosas.
  assert.equal(enCurso(sid).pensando, "");
  const ms = delTurno(sid);
  assert.equal(ms.length, 1, "los bloques del mismo mensaje van juntos");
  assert.equal(ms[0].pensado, RAZON);
  assert.equal(ms[0].texto, "Falló el orden de las claves.");
  assert.equal(ultimo().key, key);
  assert.equal(ultimo().pensado, RAZON);
  assert.equal(ultimo().texto, "Falló el orden de las claves.");
  // Al terminar el turno queda igual.
  terminar(sid);
  assert.equal(ultimo().pensado, RAZON);
  assert.equal(enCurso(sid).pensando, "");
});

test("razonamiento: sin mensaje entero (cortado) se queda lo que llegó; si el entero no lo trae, no se pierde", () => {
  empezar("corta");
  emitir({ sid: "corta", e: { tipo: "pensamiento", texto: "voy a mirar " } });
  emitir({ sid: "corta", e: { tipo: "pensamiento", texto: "el log" } });
  // El mensaje llega sin `pensado` (un claude que no lo repite): lo que llegó por deltas pasa al mensaje.
  emitir({ sid: "corta", e: entero("msg_c", "Listo.") });
  assert.equal(delTurno("corta")[0].pensado, "voy a mirar el log");
  assert.equal(enCurso("corta").pensando, "");

  // Parar a mitad: el fin lo suelta, no queda colgado como mensaje vivo.
  empezar("para");
  emitir({ sid: "para", e: { tipo: "pensamiento", texto: "pienso…" } });
  assert.equal(delTurno("para").length, 1);
  emitir({ sid: "para", e: { tipo: "fin", error: null, ttl: null } });
  assert.equal(enCurso("para").pensando, "");
});

test("razonamiento: el transcript lo trae y los bloques del mismo mensaje se juntan", () => {
  const sid = "0e0e0e0e-1111-4222-8333-444444444444";
  const bloques = STREAM_PENSANDO.map((l) => JSON.parse(l)).filter((o) => o.type === "assistant");
  const lineas = [
    JSON.stringify({ type: "user", message: { role: "user", content: "¿qué falló?" }, timestamp: "2026-10-14T12:00:00Z" }),
    ...bloques.map((o) => JSON.stringify({ ...o, timestamp: "2026-10-14T12:00:05Z" })),
  ].join("\n");
  const pag = conversacionDe(sid, null, lineas);
  assert.equal(pag.mensajes.length, 2);
  assert.equal(pag.mensajes[1].texto, "Falló el orden de las claves.");
  assert.equal((pag.mensajes[1] as Mensaje).pensado, RAZON);
  assert.equal((pag.mensajes[0] as Mensaje).pensado, undefined);
  // Y en la vista, el turno lo trae plegado con el mismo texto.
  const t = turnos(pag.mensajes as Mensaje[], null).at(-1)!;
  assert.equal(t.tipo === "turno" && t.pensado, RAZON);
});

test("razonamiento: un bloque vacío o redactado no dice nada", () => {
  const o = { type: "assistant", message: { id: "m1", model: "claude-opus-5-5", role: "assistant", content: [{ type: "thinking", thinking: "", signature: "x" }, { type: "redacted_thinking", data: "x" }, { type: "text", text: "Hola." }] }, parent_tool_use_id: null };
  const ev = parsearLinea(JSON.stringify(o));
  assert.equal(ev.length, 1);
  assert.equal("pensado" in ev[0], false);
  const solo = { ...o, message: { ...o.message, content: [o.message.content[0]] } };
  assert.deepEqual(parsearLinea(JSON.stringify(solo)), []);
});

// El progreso del turno (tarjeta de actividad): cada pensamiento terminado queda como su propia línea, en orden, con las herramientas
// entre medio; el siguiente no borra al anterior y el que todavía llega se ve aparte.
test("progreso: tres pensamientos quedan en orden, sin que uno reemplace al otro, con sus herramientas", () => {
  empezar("prog");
  const sid = "prog";
  const paso = (mid: string, pensado: string, herramientas: string[] = []): EventoLider => ({ ...entero(mid, "", herramientas), pensado });
  emitir({ sid, e: { tipo: "pensamiento", texto: "Primero miro " } });
  emitir({ sid, e: { tipo: "pensamiento", texto: "el log." } });
  assert.deepEqual(lineasDelTurno(sid), [], "mientras llega no es una línea terminada");
  assert.equal(pensandoAhora(sid), "Primero miro el log.");
  emitir({ sid, e: paso("m1", "Primero miro el log.", ["Bash"]) });
  assert.equal(pensandoAhora(sid), "");
  emitir({ sid, e: { tipo: "pensamiento", texto: "Ahora el índice" } });
  assert.equal(pensandoAhora(sid), "Ahora el índice", "el segundo llega vivo");
  assert.equal(lineasDelTurno(sid).filter((l) => l.tipo === "pensamiento").length, 1, "y el primero sigue ahí");
  emitir({ sid, e: paso("m2", "Ahora el índice", ["Read"]) });
  emitir({ sid, e: paso("m3", "Por último, concluyo.") });
  const ls = lineasDelTurno(sid);
  assert.deepEqual(
    ls.map((l) => (l.tipo === "pensamiento" ? `p:${l.texto}` : `h:${l.nombre}`)),
    ["p:Primero miro el log.", "h:Bash", "p:Ahora el índice", "h:Read", "p:Por último, concluyo."],
  );
  // Sin cambios, el mismo arreglo (useSyncExternalStore no se repinta de más).
  assert.equal(lineasDelTurno(sid), ls);
  // Un delta nuevo no recalcula las líneas: sólo cambia lo que llega.
  emitir({ sid, e: { tipo: "pensamiento", texto: "cuarto" } });
  assert.equal(lineasDelTurno(sid), ls);
  assert.equal(pensandoAhora(sid), "cuarto");
  // Y la vista del turno trae los tres como pensamientos aparte, en orden.
  const t = items(sid).at(-1)!;
  assert.equal(t.tipo, "turno");
  if (t.tipo === "turno") assert.deepEqual(t.pensamientos?.slice(0, 3), ["Primero miro el log.", "Ahora el índice", "Por último, concluyo."]);
});

const comando = (id: string, command: string, description?: string): EventoLider[] => [
  { tipo: "mensaje", mid: `m-${id}`, texto: "", herramientas: [`Bash: ${command}`], modelo: "claude-opus-5-5", det: [{ nombre: "Bash", entrada: { command, ...(description ? { description } : {}) }, id }] },
  { tipo: "hace", hace: { que: "herramienta", nombre: "Bash", detalle: command, ...(description ? { desc: description } : {}) } },
];
const mandar = (sid: string, ...ev: EventoLider[]) => ev.forEach((e) => emitir({ sid, e }));

test("tarjeta: lo último que devolvió el comando queda en `salida`; otra herramienta lo limpia", () => {
  const sid = "tar-salida";
  empezar(sid);
  mandar(sid, ...comando("t1", "npm test\n  --reporter dot", "Probando"));
  assert.equal(enCurso(sid).salida, null);
  assert.equal(comandoCrudo(sid), "npm test\n  --reporter dot");
  mandar(sid, { tipo: "resultado", id: "t1", texto: "ok\n12 passing\n", error: false });
  assert.deepEqual(enCurso(sid).salida, { linea: "12 passing", error: false });
  mandar(sid, { tipo: "hace", hace: { que: "herramienta", nombre: "Read", detalle: "src/a.ts" } });
  assert.equal(enCurso(sid).salida, null);
});

test("tarjeta: el silencio se mide desde lo último que llegó, y no cuenta con un permiso abierto", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1_000_000 });
  const sid = "tar-quieto";
  empezar(sid);
  mandar(sid, ...comando("q1", "sleep 900"));
  assert.equal(quietoDesde(sid), null);
  t.mock.timers.tick(119_000);
  assert.equal(quietoDesde(sid), null);
  mandar(sid, { tipo: "tokens", salida: 40, nuevo: true });
  t.mock.timers.tick(119_000);
  assert.equal(quietoDesde(sid), null, "los tokens son novedad");
  t.mock.timers.tick(2_000);
  assert.equal(quietoDesde(sid), 1_119_000);
  mandar(sid, { tipo: "resultado", id: "q1", texto: "hecho", error: false });
  assert.equal(quietoDesde(sid), null, "la salida también");
});

test("tarjeta: el turno cierra listo, con lo que duró y sus pasos; el próximo lo deja atrás", () => {
  const sid = "tar-listo";
  empezar(sid);
  mandar(sid, { tipo: "hace", hace: { que: "herramienta", nombre: "Read", detalle: "a.ts" } }, ...comando("l1", "npm test", "Probando"));
  terminar(sid);
  const f = enCurso(sid).fin;
  assert.equal(f?.estado, "listo");
  assert.equal(f?.hace?.nombre, "Bash");
  assert.equal(f?.pasosN, 1);
  assert.equal(enCurso(sid).salida, null);
  assert.equal(enCurso(sid).ind.hace, null);
  empezar(sid);
  assert.equal(enCurso(sid).fin, null);
});

test("tarjeta: si falla queda el error y lo último que hacía; se limpia al mandar otro mensaje", () => {
  const sid = "tar-fallo";
  empezar(sid);
  mandar(sid, ...comando("f1", "tablero lista", "Revisando el tablero"), { tipo: "resultado", id: "f1", texto: "database is locked", error: true });
  mandar(sid, { tipo: "fin", error: "database is locked", ttl: null }, { tipo: "estado", ocupado: false, vivo: true });
  const e = enCurso(sid);
  assert.equal(e.fin?.estado, "error");
  assert.equal(e.fin?.hace?.que === "herramienta" ? e.fin.hace.desc : null, "Revisando el tablero");
  assert.deepEqual(e.fin?.salida, { linea: "database is locked", error: true });
  assert.ok(e.avisos.some((a) => a.clase === "error" && a.texto === "database is locked"));
  enviado(sid, "otra vez", PAG.total);
  assert.equal(enCurso(sid).fin, null);
});

test("tarjeta: Parar no es una falla", () => {
  const sid = "tar-parado";
  empezar(sid);
  mandar(sid, ...comando("p1", "sleep 900"));
  parando(sid);
  mandar(sid, { tipo: "fin", error: "interrumpido", ttl: null }, { tipo: "estado", ocupado: false, vivo: true });
  assert.equal(enCurso(sid).fin?.estado, "parado");
  assert.equal(enCurso(sid).avisos.length, 0);
});

test("tarjeta: el proceso que muere a mitad de turno es una falla", () => {
  const sid = "tar-salio";
  empezar(sid);
  mandar(sid, ...comando("s1", "sleep 900"));
  mandar(sid, { tipo: "salio", codigo: 1, error: "se cortó" });
  assert.equal(enCurso(sid).fin?.estado, "error");
  assert.equal(enCurso(sid).fin?.hace?.nombre, "Bash");
});

test("tarjeta: que el proceso cierre después de un turno bueno no le cambia el cierre", () => {
  const sid = "tar-salio-bien";
  empezar(sid);
  mandar(sid, ...comando("b1", "ls"));
  terminar(sid);
  const f = enCurso(sid).fin;
  mandar(sid, { tipo: "salio", codigo: 0, error: null });
  assert.equal(enCurso(sid).fin, f);
});

test("un turno que ya corría al abrir la ventana no esconde la conversación: va todo el transcript y la tanda detrás", () => {
  // La ventana se recargó (o el mensaje lo mandó otra máquina): no hubo `enviado` acá, `base` no se sabe.
  suscribir("retomado", () => {});
  emitir({ sid: "retomado", e: { tipo: "estado", ocupado: true, vivo: true } });
  emitir({ sid: "retomado", e: entero("msg_r", "Sigo con lo que estaba.") });
  const pag = { mensajes: [viejo(40, "user", "lo de antes"), viejo(41, "assistant", "Hecho.")], total: 42 };
  const v = mensajesVistos(pag, enCurso("retomado"));
  assert.deepEqual(
    v.map((m) => m.texto),
    ["lo de antes", "Hecho.", "Sigo con lo que estaba."],
  );
  assert.equal(v.at(-1)!.i, 42, "lo del stream va después de lo leído");
  // Mandado desde esta vista, `base` sí se sabe y corta como siempre.
  empezar("sabida");
  assert.ok(enCurso("sabida").baseSabida);
});

test("estado ocupado sin `hace` previo muestra «pidiendo» enseguida (tras reemplazo de proceso o al abrir turno sin stream todavía)", () => {
  const sid = "ocupado-sin-hace";
  suscribir(sid, () => {});
  enviado(sid, "seguí con otro modelo", PAG.total);
  assert.deepEqual(enCurso(sid).ind.hace, { que: "pidiendo", nombre: null, detalle: null });
  // Si otro proceso viejo cerrara con `salio` y luego llegara `estado: ocupado`, igual conserva o repone `pidiendo`.
  emitir({ sid, e: { tipo: "salio", codigo: 0, error: null } });
  assert.equal(enCurso(sid).ind.hace, null);
  emitir({ sid, e: { tipo: "estado", ocupado: true, vivo: true } });
  assert.equal(enCurso(sid).ocupado, true);
  assert.deepEqual(enCurso(sid).ind.hace, { que: "pidiendo", nombre: null, detalle: null });
});

test("contestarPregunta y resultado tras recarga a mitad de turno: la respuesta se pega al instante a la llamada del transcript", () => {
  const sid = "recarga-pregunta";
  suscribir(sid, () => {});
  const qs = [{ question: "¿Puerto?", header: "Puerto", multiSelect: false, options: [{ label: "8080", description: "" }] }];
  const pag = {
    mensajes: [
      viejo(0, "user", "arreglá el servidor"),
      { i: 1, rol: "assistant" as const, texto: "", herramientas: ["AskUserQuestion"], det: [{ nombre: "AskUserQuestion", entrada: { questions: qs }, id: "tu-q" }], ts: "2026-12-16T13:35:00.000Z", modelo: "claude-opus-5-5" },
    ],
    total: 2,
  };
  emitir({ sid, e: { tipo: "estado", ocupado: true, vivo: true } });
  emitir({ sid, e: { tipo: "permiso", id: "p-q", herramienta: "AskUserQuestion", detalle: null, plan: null, preguntas: qs, tool_use_id: "tu-q" } });
  contestarPregunta(sid, "p-q", "tu-q", { texto: 'The user answered: "¿Puerto?"="8080".', error: false });
  assert.equal(enCurso(sid).pide.length, 0);
  const v1 = mensajesVistos(pag, enCurso(sid));
  assert.equal(v1[1].det?.[0].resultado?.texto, 'The user answered: "¿Puerto?"="8080".');
  assert.ok(v1[1].det?.[0].resultado?.ts, "anota la hora al contestar");
  // Cuando llega el tool_result real con su timestamp del CLI, reemplaza al optimista.
  emitir({ sid, e: { tipo: "resultado", id: "tu-q", texto: 'The user answered: "¿Puerto?"="8080". Read the answers.', error: false, ts: "2026-12-16T13:36:00.000Z" } });
  const v2 = mensajesVistos(pag, enCurso(sid));
  assert.equal(v2[1].det?.[0].resultado?.ts, "2026-12-16T13:36:00.000Z");
  terminar(sid);
  confirmar(sid, 2);
  assert.deepEqual(enCurso(sid).resultados, {});
});

test("un transcript sin nada no borra el turno que se vio terminar, aunque se fuerce", () => {
  const sid = "sin-transcript";
  enviado(sid, "compactá y contestá", 0);
  emitir({ sid, e: { tipo: "mensaje", id: "m1", texto: "listo", herramientas: [], modelo: null } as never });
  terminar(sid);
  const antes = enCurso(sid).tanda.length;
  assert.ok(antes > 0);
  confirmar(sid, 0, true, []);
  assert.equal(enCurso(sid).tanda.length, antes);
  confirmar(sid, antes, true, []);
  assert.equal(enCurso(sid).tanda.length, 0);
});

test("Misión no se entera del texto que llega: la misma foto con 100 pedazos, una nueva con lo que muestra (#2440)", () => {
  const sid = "mision-vivo";
  const soltar = suscribir(sid, () => {});
  const ev = (e: EventoLider) => emitir({ sid, e });
  enviado(sid, "hola", 0);
  ev({ tipo: "estado", ocupado: true } as EventoLider);
  const foto = vivoDeMision(sid);
  const entero = enCurso(sid);
  for (let k = 0; k < 100; k++) {
    ev({ tipo: "parcial", texto: `pedazo ${k} ` });
    ev({ tipo: "pensamiento", texto: "mm " } as EventoLider);
    if (k % 20 === 0) ev({ tipo: "tokens", salida: k, nuevo: false });
    assert.equal(vivoDeMision(sid), foto, "la misma foto: React no vuelve a dibujar el panel");
  }
  assert.notEqual(enCurso(sid), entero, "el estado entero sí cambió");
  // Lo que el panel muestra sí llega: un permiso, un mensaje (sus imágenes) y el final del turno.
  ev({ tipo: "permiso", id: "p1", herramienta: "Bash", entrada: {} } as unknown as EventoLider);
  assert.equal(vivoDeMision(sid).pide.length, 1);
  ev({ tipo: "mensaje", mid: "m1", texto: "listo", herramientas: [], modelo: null } as unknown as EventoLider);
  assert.equal(vivoDeMision(sid).tanda, enCurso(sid).tanda);
  ev({ tipo: "fin", error: "se cayó" } as unknown as EventoLider);
  const f = vivoDeMision(sid);
  assert.deepEqual([f.fines, f.fin?.estado, f.avisos.length], [1, "error", 1]);
  soltar();
  // El panel no vuelve a suscribirse al estado entero.
  assert.doesNotMatch(readFileSync(path.join(import.meta.dirname, "../src/paneles/PanelMision.tsx"), "utf8"), /\benCurso\(/);
});

test("al pasar de la cola del transcript a los índices reales, la base del turno se corre; la que ya era real, no", () => {
  enviado("base-cola", "hola", 60);
  correrBase("base-cola", 940, 60);
  assert.equal(enCurso("base-cola").base, 1000);
  // La que mandó la cola del main ya cuenta el archivo entero.
  enviado("base-real", "hola", 1000);
  correrBase("base-real", 940, 60);
  assert.equal(enCurso("base-real").base, 1000);
});

test("traído de la terminal con el chat subido a leer, el turno no esconde la conversación", async () => {
  const { combinarPagina } = await import("../src/hilo/paginas-lider.ts");
  const tramo = (a: number, b: number, d = 0) => Array.from({ length: b - a }, (_, k) => ({ i: a + k - d, rol: "user" as const, texto: `m${a + k}`, herramientas: [], ts: null, modelo: null, uuid: `u-${a + k}` }));
  const base = { version: 1, id: "t", proyecto: "", transcript: "/t.jsonl", usage: null, modelo: null };
  const vista = combinarPagina(null, { ...base, total: 1000, desde: 900, hasta: 1000, mensajes: tramo(900, 1000) }).pagina;
  const cola = { ...base, total: 61, desde: 11, hasta: 61, mensajes: tramo(951, 1001, 940), parcial: true, colaInicio: 4096 };
  const { pagina } = combinarPagina(vista, cola);
  enviado("traido", "hola", pagina.total);
  const vistos = mensajesVistos(pagina, enCurso("traido"));
  assert.equal(vistos.length, 102);
  assert.equal(vistos.at(-1)!.texto, "hola");
  // Con el total de la cola, como antes, no quedaba nada de lo leído.
  assert.equal(mensajesVistos(vista, { ...enCurso("traido"), base: cola.total }).length, 1);
});

test("memoria de trabajo (escribe/salida): se guarda por chat, anota finMs y vuelve a sinTrabajo en cada turno nuevo", () => {
  const a = "trab-a";
  const b = "trab-b";
  empezar(a);
  emitir({ sid: a, e: { tipo: "escribe", id: "e1", herramienta: "Write", archivo: "/p/a.ts", viejo: [], nuevo: ["const x = 1;"], entero: true } });
  emitir({ sid: a, e: { tipo: "salida", id: "c1", lineas: ["8 passed"], error: false } });
  assert.equal(enCurso(a).trabajo.escribe?.archivo, "/p/a.ts");
  assert.equal(enCurso(a).trabajo.salidas.length, 1);
  // Otro chat no comparte la memoria de trabajo.
  assert.equal(enCurso(b).trabajo.escribe, null);
  assert.equal(enCurso(b).trabajo.salidas.length, 0);
  // Al terminar queda finMs; al empezar un turno nuevo vuelve a sinTrabajo.
  terminar(a);
  assert.equal(typeof enCurso(a).finMs, "number");
  empezar(a);
  assert.equal(enCurso(a).trabajo.escribe, null);
  assert.equal(enCurso(a).trabajo.salidas.length, 0);
  assert.equal(enCurso(a).finMs, null);
});

test("compactar: falla sólo si el turno termina con error sin la marca de compactado; bien, con lo que dijo el motor", () => {
  const compactando = (sid: string) => {
    empezar(sid);
    emitir({ sid, e: { tipo: "hace", hace: { que: "compactando", nombre: null, detalle: null } } });
  };
  compactando("comp-mal");
  emitir({ sid: "comp-mal", e: { tipo: "fin", error: "boom", ttl: 3600 } });
  assert.deepEqual(enCurso("comp-mal").compactado, { n: 1, ok: false, antes: null, despues: null });
  compactando("comp-bien");
  emitir({ sid: "comp-bien", e: { tipo: "aviso", aviso: { clase: "compacto", auto: true, antes: 820_000, despues: 40_000 } } });
  emitir({ sid: "comp-bien", e: { tipo: "fin", error: "se cortó después", ttl: 3600 } });
  assert.deepEqual(enCurso("comp-bien").compactado, { n: 1, ok: true, antes: 820_000, despues: 40_000 });
  assert.notEqual(enCurso("comp-bien").ind.hace?.que, "compactando");
});
