// El resumen de "seguir con otro modelo" (electron/resumen-traspaso.ts): sale del transcript con objetivo, archivos, decisiones, estado y
// qué sigue; ignora subagentes y ruido del sistema; respeta el tope y se puede leer de un archivo.
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { extraerDatos, extraerDatosDeMensajes, resumenDeMensajes, resumenDeTranscript, resumenTraspaso, TOPE_RESUMEN } from "../electron/resumen-traspaso.ts";
import { aplicarCortes, unirConvs } from "../electron/relevo-motor.ts";
import { convNueva } from "../electron/lider-arma.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const usuario = (content: unknown, extra: object = {}) => JSON.stringify({ type: "user", message: { role: "user", content }, ...extra });
const asistente = (content: unknown[], extra: object = {}) => JSON.stringify({ type: "assistant", message: { role: "assistant", content }, ...extra });
const texto = (text: string) => ({ type: "text", text });
const uso = (name: string, input: object) => ({ type: "tool_use", id: "t1", name, input });

const TRANSCRIPT = [
  usuario("<system-reminder>reglas del proyecto</system-reminder>\nArreglá el login del proyecto demo: el botón no responde."),
  asistente([texto("Voy a mirar el componente."), uso("Read", { file_path: "/repo/src/login.tsx" })]),
  usuario([{ type: "tool_result", tool_use_id: "t1", content: "código" }]),
  asistente([texto("Decisión: uso un estado local en vez de un contexto.\nSupuesto: el backend ya valida."), uso("Edit", { file_path: "/repo/src/login.tsx" })]),
  asistente([uso("Edit", { file_path: "/repo/src/login.tsx" }), uso("Write", { file_path: "/repo/src/login.test.tsx" })]),
  asistente([uso("Bash", { command: "npx tsc --noEmit" }), uso("Bash", { command: "git commit -m 'fix: login'" })]),
  usuario("Y agregale un test del caso vacío."),
  asistente([uso("TodoWrite", { todos: [{ content: "Test del caso vacío", status: "pending" }, { content: "Arreglar el botón", status: "completed" }] })]),
  asistente([texto("Listo el botón.\nFalta: el test del caso vacío.\nPendiente: revisar el estilo.")]),
  // un subagente no cuenta
  asistente([uso("Edit", { file_path: "/repo/otro/secreto.ts" })], { isSidechain: true }),
  "esto no es json",
];

test("extraerDatos: objetivo sin el ruido del sistema, archivos únicos y verificaciones", () => {
  const d = extraerDatos(TRANSCRIPT);
  assert.equal(d.objetivo, "Arreglá el login del proyecto demo: el botón no responde.");
  assert.deepEqual(d.pedidos, ["Y agregale un test del caso vacío."]);
  assert.deepEqual(d.archivos, ["/repo/src/login.tsx", "/repo/src/login.test.tsx"]);
  assert.deepEqual(d.verificaciones, ["npx tsc --noEmit"]);
  assert.equal(d.commits, 1);
  assert.equal(d.decisiones.length, 2);
  assert.deepEqual(d.pendientes, ["Test del caso vacío"]);
  assert.deepEqual(d.hechos, ["Arreglar el botón"]);
});

test("resumenTraspaso: trae todas las secciones y el pedido extra", () => {
  const t = resumenTraspaso(TRANSCRIPT, { modeloAnterior: "claude-sonnet-5-5", motivo: "sin cupo", pedido: "Terminá sólo el test." });
  for (const s of ["# Traspaso", "claude-sonnet-5-5", "sin cupo", "## Objetivo", "## Qué sigue", "## Estado", "## Decisiones", "## Archivos que tocó", "## Verificaciones", "## Pedido para vos"])
    assert.ok(t.includes(s), `falta «${s}»`);
  assert.ok(t.includes("- Test del caso vacío"), "qué sigue sale de la lista de pasos pendientes");
  assert.ok(t.includes("/repo/src/login.test.tsx"));
  assert.ok(t.includes("Terminá sólo el test."));
  assert.ok(!t.includes("secreto.ts"), "lo de un subagente no entra");
  assert.ok(!t.includes("reglas del proyecto"), "el system-reminder no entra");
});

test("resumenTraspaso: sin lista de pasos, qué sigue sale de las líneas «Falta/Pendiente» del último mensaje", () => {
  const t = resumenTraspaso(TRANSCRIPT.filter((l) => !l.includes("TodoWrite")));
  assert.ok(t.includes("- Falta: el test del caso vacío."));
  assert.ok(t.includes("- Pendiente: revisar el estilo."));
});

test("resumenTraspaso: un transcript vacío igual da un texto usable", () => {
  const t = resumenTraspaso([]);
  assert.ok(t.includes("el transcript no trae el pedido original"));
  assert.ok(t.includes("no quedó anotado"));
});

test("resumenTraspaso: respeta el tope aunque haya cientos de archivos y mensajes enormes", () => {
  const muchos = [
    usuario("x".repeat(20_000)),
    ...Array.from({ length: 300 }, (_, i) => asistente([uso("Edit", { file_path: `/repo/src/${"d".repeat(80)}/archivo-${i}.ts` })])),
    asistente([texto(`${"y".repeat(10_000)}\nFalta: ${"z".repeat(5_000)}`)]),
  ];
  for (const tope of [TOPE_RESUMEN, 2500, 100]) {
    const t = resumenTraspaso(muchos, { tope });
    assert.ok([...t].length <= Math.max(800, tope), `tope ${tope}: salió de ${[...t].length}`);
    assert.ok(t.includes("## Objetivo"));
  }
  assert.ok(resumenTraspaso(muchos).includes("más"), "los archivos de más se resumen en una línea");
});

test("resumenDeTranscript: lee el archivo con el lector incremental; sin archivo o vacío da null", async () => {
  const d = carpetaTemporal("trama-traspaso-");
  const f = path.join(d, "s.jsonl");
  writeFileSync(f, `${TRANSCRIPT.join("\n")}\n`);
  const t = await resumenDeTranscript(f, { tope: 3000 });
  assert.ok(t?.includes("## Objetivo"));
  assert.equal(await resumenDeTranscript(path.join(d, "no-existe.jsonl")), null);
  writeFileSync(path.join(d, "vacio.jsonl"), "");
  assert.equal(await resumenDeTranscript(path.join(d, "vacio.jsonl")), null);
});

test("PUENTES-14: una rama descartada al rebobinar y el error sintético de la API no entran en el resumen", () => {
  const r = (o: object) => JSON.stringify(o);
  const lineas = [
    r({ type: "user", uuid: "u1", message: { role: "user", content: "Arreglá login" } }),
    r({ type: "assistant", uuid: "a1", parentUuid: "u1", message: { role: "assistant", content: [uso("Edit", { file_path: "rama-borrada.ts" }), texto("Decisión: usar foo.ts")] } }),
    r({ type: "user", uuid: "u2", parentUuid: "u1", message: { role: "user", content: "En realidad arreglá logout" } }),
    r({ type: "assistant", uuid: "a2", parentUuid: "u2", message: { role: "assistant", content: [uso("Edit", { file_path: "logout.ts" }), texto("Listo logout.")] } }),
    r({ type: "assistant", uuid: "a3", parentUuid: "a2", isApiErrorMessage: true, message: { role: "assistant", model: "<synthetic>", content: [texto("API Error: 529 Overloaded")] } }),
  ];
  const d = extraerDatos(lineas);
  assert.deepEqual(d.archivos, ["logout.ts"]);
  assert.deepEqual(d.decisiones, []);
  assert.equal(d.estado, "Listo logout.");
  assert.doesNotMatch(resumenTraspaso(lineas), /API Error|rama-borrada/);
  // Sin ramas se lee todo, aunque tengan uuid.
  const lineal = [
    r({ type: "user", uuid: "u1", message: { role: "user", content: "Hacé X" } }),
    r({ type: "assistant", uuid: "a1", parentUuid: "u1", message: { role: "assistant", content: [uso("Edit", { file_path: "x.ts" })] } }),
  ];
  assert.deepEqual(extraerDatos(lineal).archivos, ["x.ts"]);
});

test("extraerDatos: el resumen de compactar no cuenta como pedido, salvo que sea lo primero que quedó", () => {
  const usuario = (content: string, extra: object = {}) => JSON.stringify({ type: "user", message: { role: "user", content }, ...extra });
  const resumen = usuario("Esta sesión sigue de otra.\nCómo verificar: npm run otro", { isCompactSummary: true });
  const entero = extraerDatos([usuario("Hacé X"), usuario("Y ahora Y"), resumen, usuario("Y ahora Z")]);
  assert.equal(entero.objetivo, "Hacé X");
  assert.deepEqual(entero.pedidos, ["Y ahora Y", "Y ahora Z"]);
  // Sin el encargo, el resumen ocupa su lugar: si se salteara, «Y ahora Z» pasaría a ser el objetivo y se perdería como pedido.
  const cortado = extraerDatos([resumen, usuario("Y ahora Z")]);
  assert.match(cortado.objetivo, /^Esta sesión sigue de otra/);
  assert.deepEqual(cortado.pedidos, ["Y ahora Z"]);
});

test("extraerDatos y resumenTraspaso: soporta queued_command, limpia [trama]/ruido de puentes e incluye ExitPlanMode y AskUserQuestion", () => {
  const r = (o: object) => JSON.stringify(o);
  const lineas = [
    r({
      type: "user",
      uuid: "u1",
      message: { role: "user", content: "[trama] Te trajeron de una terminal a Trama y se cortaron tus esperas.\n\nArmá el módulo de pagos." },
    }),
    r({ type: "user", uuid: "u2", parentUuid: "u1", message: { role: "user", content: "/compact" } }),
    r({
      type: "user",
      uuid: "u3",
      parentUuid: "u2",
      message: { role: "user", content: "[Trama · contexto] Te queda poco espacio antes de compactar." },
    }),
    r({
      type: "assistant",
      uuid: "a1",
      parentUuid: "u3",
      message: {
        role: "assistant",
        content: [
          { type: "tool_use", id: "tq", name: "AskUserQuestion", input: { questions: [{ question: "¿Moneda por defecto?" }] } },
        ],
      },
    }),
    r({
      type: "user",
      uuid: "u4",
      parentUuid: "a1",
      message: { role: "user", content: [{ type: "tool_result", tool_use_id: "tq", content: 'User has answered: "¿Moneda por defecto?"="ARS"' }] },
    }),
    r({
      type: "assistant",
      uuid: "a2",
      parentUuid: "u4",
      message: {
        role: "assistant",
        content: [{ type: "tool_use", id: "tp", name: "ExitPlanMode", input: { plan: "1. Crear servicio\n2. Agregar tests" } }],
      },
    }),
    r({
      type: "user",
      uuid: "u5",
      parentUuid: "a2",
      message: { role: "user", content: [{ type: "tool_result", tool_use_id: "tp", content: "Plan aprobado" }] },
    }),
    r({
      type: "attachment",
      uuid: "q1",
      parentUuid: "u5",
      attachment: { type: "queued_command", commandMode: "prompt", prompt: "Sumá validación de CUIT." },
    }),
    r({
      type: "attachment",
      uuid: "q2",
      parentUuid: "q1",
      attachment: { type: "queued_command", commandMode: "task-notification", prompt: "<task-id>bg-1</task-id>" },
    }),
    r({
      type: "user",
      uuid: "u6",
      parentUuid: "q1",
      message: {
        role: "user",
        content:
          "[Mensaje de Ana a mitad del turno, mientras trabajabas: tenelo en cuenta.]\nRevisá [Ana adjuntó una imagen: /tmp/gemini/s/img-1.png — abrila con view_file]",
      },
    }),
  ];
  const d = extraerDatos(lineas);
  assert.equal(d.objetivo, "Armá el módulo de pagos.");
  assert.deepEqual(d.pedidos, ["Sumá validación de CUIT.", "Revisá [imagen]"]);
  assert.equal(d.planes.length, 1);
  assert.match(d.planes[0]!, /1\. Crear servicio 2\. Agregar tests — respuesta: Plan aprobado/);
  assert.equal(d.preguntas.length, 1);
  assert.match(d.preguntas[0]!, /¿Moneda por defecto\? — respuesta: User has answered/);
  const txt = resumenTraspaso(lineas);
  assert.ok(txt.includes("## Plan propuesto") && txt.includes("1. Crear servicio"));
  assert.ok(txt.includes("## Preguntas y respuestas") && txt.includes("¿Moneda por defecto?"));
  assert.ok(!txt.includes("[trama]") && !txt.includes("view_file") && !txt.includes("Te queda poco espacio") && !txt.includes("bg-1"));
});

test("resumenDeMensajes: unifica varios motores con cortes aplicados, limpia ruido y respeta enGit: false", () => {
  const msg = (rol: "user" | "assistant", texto: string, ts: string, extra: object = {}) =>
    ({ rol, texto, herramientas: [], det: [], ts, modelo: rol === "assistant" ? "claude-opus-5-5" : null, mid: null, usage: null, uuid: "u-" + texto.slice(0, 6), marcas: {}, ...extra }) as any;
  const est = (todos: any[]) => ({ ...convNueva(), todos });

  const claude = est([
    msg("user", "Ordená las notas del proyecto", "2026-01-01T10:00:00Z"),
    msg("assistant", "Decisión: separar por fecha.", "2026-01-01T10:01:00Z", {
      det: [{ nombre: "Edit", entrada: { file_path: "/home/ana/notas/a.md" }, id: "e1" }],
    }),
    msg("assistant", "Texto que luego se descarta por corte", "2026-01-01T10:02:00Z", {
      uuid: "u-descartado",
      det: [{ nombre: "Edit", entrada: { file_path: "/home/ana/notas/descartado.md" }, id: "e2" }],
    }),
  ]);
  const gemini = est([
    msg("user", "/compact", "2026-01-01T10:05:00Z"),
    msg(
      "user",
      "[Mensaje de Ana a mitad del turno, mientras trabajabas: tenelo en cuenta.]\nAgregá el índice",
      "2026-01-01T10:06:00Z",
    ),
    msg("assistant", "Listo el índice en Gemini.", "2026-01-01T10:07:00Z", {
      modelo: "gemini-4-argon",
      det: [
        { nombre: "Write", entrada: { file_path: "/home/ana/notas/indice.md" }, id: "w1" },
        { nombre: "ExitPlanMode", entrada: { plan: "Publicar resumen semanal" }, id: "p1" },
      ],
    }),
    msg("assistant", "API Error: 529", "2026-01-01T10:08:00Z", { modelo: "<synthetic>", marcas: { error: "529" } }),
  ]);

  const unido = unirConvs(new Map([["claude" as const, claude], ["gemini" as const, gemini]]), "claude", [
    { cambio: { ts: Date.parse("2026-01-01T10:04:00Z"), de: "claude-opus-5-5", a: "gemini-4-argon" }, a: "gemini" },
  ]);
  // Corte sobre el primer asistente de Claude a las 10:03: descarta `u-descartado` (10:02) y conserva lo de Gemini (10:05+).
  const cortados = aplicarCortes(unido.todos, [{ ts: Date.parse("2026-01-01T10:03:00Z"), uuid: "u-Decisi" }]);

  const d = extraerDatosDeMensajes(cortados);
  assert.equal(d.objetivo, "Ordená las notas del proyecto");
  assert.deepEqual(d.pedidos, ["Agregá el índice"]);
  assert.deepEqual(d.archivos, ["/home/ana/notas/a.md", "/home/ana/notas/indice.md"]);
  assert.equal(d.estado, "Listo el índice en Gemini.");
  assert.deepEqual(d.planes, ["Publicar resumen semanal"]);

  const sinGit = resumenDeMensajes(cortados, { modeloAnterior: "gemini-4-argon", motivo: "cambio de motor", enGit: false });
  assert.ok(sinGit.includes("## Objetivo") && sinGit.includes("Ordená las notas del proyecto"));
  assert.ok(sinGit.includes("/home/ana/notas/indice.md"));
  assert.ok(sinGit.includes("## Plan propuesto") && sinGit.includes("Publicar resumen semanal"));
  assert.ok(!sinGit.includes("descartado.md") && !sinGit.includes("API Error") && !sinGit.includes("/compact"));
  assert.ok(!sinGit.includes("git status") && !sinGit.includes("git log") && !sinGit.includes("repositorio"), "con enGit: false no menciona git");
  assert.ok(sinGit.includes("la carpeta de trabajo está como la dejó"));

  // Con enGit por defecto (true) mantiene la indicación de git.
  const conGit = resumenDeMensajes(cortados);
  assert.ok(conGit.includes("git status") && conGit.includes("git log"));
});
