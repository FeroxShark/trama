import { test } from "node:test";
import assert from "node:assert/strict";
import { armarInforme, elegirLector, ESPERA_LECTOR_MS } from "../electron/debate-informe.ts";
import { INFORME_MAX, LECTOR_MAX, LECTORES_DEBATE, promptTurno, type ConsignaLector } from "../electron/debate-texto.ts";

const candidatos = [
  { modelo: "a", efforts: ["medium", "high"] },
  { modelo: "b", efforts: ["high", "medium"] },
  { modelo: "c", efforts: ["medium", "high"] },
];

test("elige el mayor cupo, deja el cupo desconocido al final y desempata por orden", () => {
  const elegir = (cupos: Record<string, number | null>) => elegirLector({
    candidatos, permitido: () => true, effortApagado: () => false, cupo: (m) => cupos[m],
  });
  assert.deepEqual(elegir({ a: 30, b: 60, c: 20 }), { modelo: "b", effort: "high" });
  assert.deepEqual(elegir({ a: null, b: 0, c: null }), { modelo: "b", effort: "high" });
  assert.deepEqual(elegir({ a: 30, b: 30, c: 30 }), { modelo: "a", effort: "medium" });
  assert.deepEqual(elegir({ a: null, b: null, c: null }), { modelo: "a", effort: "medium" });
});

test("salta modelos y esfuerzos apagados y devuelve null cuando no queda ninguno", () => {
  const elegir = (apagarTodo: boolean) => elegirLector({
    candidatos,
    permitido: (m) => m !== "a",
    effortApagado: (m, e) => apagarTodo || m === "b" || e === "medium",
    cupo: (m) => ({ a: 90, b: 60, c: 30 })[m] ?? null,
  });
  assert.deepEqual(elegir(false), { modelo: "c", effort: "high" });
  assert.equal(elegir(true), null);
});

const entrada = () => ({
  plan: "Cambiar el guardado",
  pedido: "Guardá una copia",
  cwd: "/proyecto",
  lectores: LECTORES_DEBATE,
  señal: new AbortController().signal,
});

test("los tres lectores arrancan en paralelo y una falla deja un informe con las otras dos lecturas", async () => {
  const pendientes = LECTORES_DEBATE.map(() => Promise.withResolvers<string>());
  const llamados: { consigna: ConsignaLector; prompt: string }[] = [];
  const resultado = armarInforme({ ...entrada(), correr: (x) => {
    llamados.push(x);
    return pendientes[LECTORES_DEBATE.indexOf(x.consigna)].promise;
  } });
  assert.deepEqual(llamados.map((l) => l.consigna), LECTORES_DEBATE);
  const titulos = ["Cómo funciona hoy", "Qué lo rodea", "Riesgos e historia"];
  for (const [i, { prompt }] of llamados.entries()) {
    assert.ok(prompt.includes(titulos[i]));
    assert.match(prompt, /archivo:línea/);
    assert.match(prompt, /No leas \.env\*/);
    assert.match(prompt, /Guardá una copia/);
    assert.match(prompt, /Cambiar el guardado/);
    assert.ok(prompt.includes(String(LECTOR_MAX)));
  }
  pendientes[2].resolve("- La versión 2 cambió el guardado (`CHANGELOG.md:10`).");
  pendientes[1].reject(new Error("lector caído"));
  pendientes[0].resolve("- `guardar` escribe una copia (`guardar.ts:42`).");
  assert.deepEqual(await resultado, {
    lectores: 2,
    texto: "### Cómo funciona hoy\n- `guardar` escribe una copia (`guardar.ts:42`).\n\n### Riesgos e historia\n- La versión 2 cambió el guardado (`CHANGELOG.md:10`).",
  });
});

test("si ningún lector trae texto, el informe es null", async () => {
  const informe = await armarInforme({ ...entrada(), correr: async ({ consigna }) => {
    if (consigna !== "historia") throw new Error("sin respuesta");
    return " \n\t ";
  } });
  assert.equal(informe, null);
});

test("a los cuatro minutos se aborta al lector colgado y se conserva lo que llegó", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const señales = new Map<ConsignaLector, AbortSignal>();
  const informe = armarInforme({ ...entrada(), correr: async ({ consigna, señal }) => {
    señales.set(consigna, señal);
    return consigna === "historia" ? new Promise<string>(() => {}) : "- Se guarda una copia (`guardar.ts:42`).";
  } });
  await new Promise((resolver) => setImmediate(resolver));
  t.mock.timers.tick(ESPERA_LECTOR_MS - 1);
  assert.equal(señales.get("historia")?.aborted, false);
  t.mock.timers.tick(1);
  assert.equal(señales.get("historia")?.aborted, true);
  assert.equal((await informe)?.lectores, 2);
});

test("el informe avisa el recorte y el bloque del prompt entero entra en 24 000 caracteres", async () => {
  const informe = await armarInforme({ ...entrada(), correr: async () => "a".repeat(LECTOR_MAX + 10) + "FUERA DEL TOPE" });
  assert.ok(informe);
  assert.equal(informe.lectores, 3);
  assert.ok(informe.texto.length <= INFORME_MAX);
  assert.match(informe.texto, /se recortó el informe/);
  assert.doesNotMatch(informe.texto, /FUERA DEL TOPE/);

  const prompt = promptTurno({ ...entrada(), dicho: [], informe: informe.texto, nombre: "A", otros: ["B"], ronda: 1, rondas: 1, puedePreguntar: true });
  const bloque = prompt.slice(prompt.indexOf("## Informe de contexto"), prompt.indexOf("\n\n## Cómo contestar"));
  assert.ok(bloque.length <= INFORME_MAX);
  assert.match(bloque, /lectores antes del debate/);
  assert.match(bloque, /\(se recortó el informe de contexto\)$/);
});

test("el informe enmascara secretos y datos personales antes de devolver el texto", async () => {
  const clave = "sk-" + "ficticioABC12345";
  const correo = "alguien@example.test";
  const informe = await armarInforme({ ...entrada(), lectores: ["actual"], correr: async () => `- Usaba ${clave} y ${correo} (guardar.ts:42).\n-----BEGIN PRIVATE KEY-----\ndato-sintetico\n-----END PRIVATE KEY-----` });
  assert.equal(informe?.texto, "### Cómo funciona hoy\n- Usaba •••• y [correo] (guardar.ts:42).\n[secreto omitido]");
});
