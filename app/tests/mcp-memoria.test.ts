// tests/mcp-memoria.test.ts: la herramienta `buscar_memoria` del MCP de Trama (electron/cli/mcp-trama.ts). Habla con el motor
// por `memoria:buscar` (el `motor` de mentira de estos tests); no toca la memoria real.
import assert from "node:assert/strict";
import { test } from "node:test";
import { atender, HERRAMIENTAS, TOPE_RESPUESTA } from "../electron/cli/mcp-trama.ts";

type J = Record<string, any>;

/** Un motor de mentira que anota los pedidos y contesta `respuesta` (o falla si `respuesta` es un Error). */
function motorDe(respuesta: unknown) {
  const pedidos: { canal: string; args: unknown[] }[] = [];
  const motor = async (canal: string, args: unknown[]) => {
    pedidos.push({ canal, args });
    if (respuesta instanceof Error) throw respuesta;
    return respuesta;
  };
  return { pedidos, d: { pa: async () => ({ rc: 0, out: "[]", err: "" }), motor } };
}

const llamar = (args: J, respuesta: unknown = { activa: true, modo: "hibrido", resultados: [], sin_respuesta: [] }) => {
  const { pedidos, d } = motorDe(respuesta);
  return { pedidos, res: atender({ id: 1, method: "tools/call", params: { name: "buscar_memoria", arguments: args } }, d, {}) as Promise<J> };
};

const acierto = (i: number, extra: J = {}) => ({
  fuente: "hilo",
  clave: `k${i}`,
  titulo: `nota ${i}`,
  ruta: `/tmp/nota-${i}.md`,
  linea_inicio: 1,
  linea_fin: 9,
  proyecto: "demo",
  fecha: 1_700_000_000_000,
  fragmento: "f".repeat(350),
  puntaje: 0.5,
  origen: "hibrido",
  ...extra,
});

test("tools/list: buscar_memoria con su esquema (consulta requerida) y buscar_hilos intacta", async () => {
  const lista = (await atender({ id: 1, method: "tools/list" }, { pa: async () => ({ rc: 0, out: "", err: "" }), motor: async () => null }, {})) as J;
  const nombres = lista.result.tools.map((t: J) => t.name);
  assert.ok(nombres.includes("buscar_memoria"), nombres.join(","));
  assert.ok(nombres.includes("buscar_hilos"));
  const h = HERRAMIENTAS.find((x) => x.name === "buscar_memoria") as J;
  assert.deepEqual(h.inputSchema.required, ["consulta"]);
  assert.deepEqual(Object.keys(h.inputSchema.properties).sort(), ["fuentes", "limite", "maquina", "consulta", "proyecto"].sort());
  assert.deepEqual(h.inputSchema.properties.fuentes.items.enum, ["hilo", "memoria", "tablero", "doc"]);
  assert.equal(h.inputSchema.properties.limite.maximum, 25);
  assert.equal(h.inputSchema.properties.limite.default, 8);
});

test("parámetros inválidos: error claro y nada llega al motor", async () => {
  const malos: [J, RegExp][] = [
    [{}, /falta la consulta/],
    [{ consulta: "   " }, /falta la consulta/],
    [{ consulta: "x", fuentes: ["hilo", "chat"] }, /fuentes inválidas: chat/],
    [{ consulta: "x", limite: 0 }, /limite inválido/],
    [{ consulta: "x", limite: 26 }, /limite inválido/],
    [{ consulta: "x", limite: "mucho" }, /limite inválido/],
    [{ consulta: "x", proyecto: "../etc" }, /proyecto inválido/],
    [{ consulta: "x", maquina: "a b/c" }, /maquina inválida/],
  ];
  for (const [args, re] of malos) {
    const { pedidos, res } = llamar(args);
    const r = (await res) as J;
    assert.equal(r.result.isError, true, JSON.stringify(args));
    assert.match(r.result.content[0].text, re);
    assert.equal(pedidos.length, 0, `no debe llegar al motor: ${JSON.stringify(args)}`);
  }
});

test("los filtros llegan al memoria:buscar del motor; limite por defecto 8", async () => {
  const { pedidos, res } = llamar({ consulta: "  menú del login ", fuentes: ["memoria", "doc"], proyecto: "demo", maquina: "pc", limite: 3 });
  await res;
  assert.equal(pedidos.length, 1);
  assert.equal(pedidos[0].canal, "memoria:buscar");
  assert.deepEqual(pedidos[0].args[0], { consulta: "menú del login", fuentes: ["memoria", "doc"], proyecto: "demo", maquina: "pc", limite: 3 });

  const sin = llamar({ consulta: "algo" });
  await sin.res;
  assert.deepEqual(sin.pedidos[0].args[0], { consulta: "algo", limite: 8 });
});

test("la respuesta se recorta a TOPE_RESPUESTA y dice cuántos quedaron afuera", async () => {
  // Rutas largas para que 25 filas pasen el tope (el fragmento ya se corta a 350).
  const muchos = Array.from({ length: 25 }, (_, i) => acierto(i, { ruta: `/tmp/${"r".repeat(200)}/nota-${i}.md` }));
  const { res } = llamar({ consulta: "x", limite: 25 }, { activa: true, modo: "hibrido", resultados: muchos, sin_respuesta: [] });
  const r = (await res) as J;
  const texto: string = r.result.content[0].text;
  assert.ok(texto.length <= TOPE_RESPUESTA, `pesa ${texto.length}`);
  assert.match(texto, /resultados más quedaron afuera/);
  assert.match(texto, /nota 0/, "quedan los primeros");
});

test("sin embebedor (modo palabras) y con máquinas caídas, el texto lo dice", async () => {
  const { res } = llamar(
    { consulta: "x" },
    { activa: true, modo: "palabras", resultados: [acierto(1, { maquina: "pc" })], sin_respuesta: ["laptop"] },
  );
  const texto = ((await res) as J).result.content[0].text as string;
  assert.match(texto, /sólo por palabras/);
  assert.match(texto, /No respondieron las máquinas: laptop/);
  assert.match(texto, /nota 1/);
});

test("con el motor cerrado devuelve un aviso legible, no una excepción", async () => {
  const { res } = llamar({ consulta: "x" }, new Error("Trama no está abierta (no hay un motor escuchando): el mensaje no salió"));
  const r = (await res) as J;
  assert.equal(r.error, undefined);
  assert.match(r.result.content[0].text, /no pude consultar la memoria: Trama no está abierta/);
});

test("memoria apagada: lo dice en una línea", async () => {
  const { res } = llamar({ consulta: "x" }, { activa: false, modo: "palabras", resultados: [], sin_respuesta: [] });
  const texto = ((await res) as J).result.content[0].text as string;
  assert.match(texto, /memoria buscable está apagada/);
});
