import assert from "node:assert/strict";
import { test } from "node:test";
import { sumarCuerpo, urlConCuerpo } from "../electron/dsh-cuerpo.ts";

const extra = { chat_template_kwargs: { reasoning_effort: "xhigh" }, thinking_budget_tokens: 100 };
const sumar = (cuerpo: unknown, x: Record<string, unknown> = extra) => JSON.parse(sumarCuerpo(Buffer.from(JSON.stringify(cuerpo)), x).toString("utf8"));

test("sumarCuerpo: un JSON inválido o cortado a mitad pasa tal cual", () => {
  const entero = JSON.stringify({ messages: [{ role: "user", content: "canción" }] });
  for (const texto of ["", "{roto", entero.slice(0, entero.length / 2)]) {
    const cuerpo = Buffer.from(texto);
    assert.equal(sumarCuerpo(cuerpo, extra), cuerpo, texto);
  }
  // Cortado en el medio de una letra de dos bytes: los bytes no se reescriben.
  const bytes = Buffer.from(entero);
  const corte = bytes.subarray(0, bytes.indexOf(0xc3) + 1);
  assert.equal(sumarCuerpo(corte, extra), corte);
});

test("sumarCuerpo: lo que no es un pedido al modelo queda igual", () => {
  for (const x of [null, [], "texto", {}, { messages: "no" }]) {
    const cuerpo = Buffer.from(JSON.stringify(x));
    assert.equal(sumarCuerpo(cuerpo, extra), cuerpo);
  }
});

test("sumarCuerpo: mezcla chat_template_kwargs y lo de extra manda", () => {
  const pedido = { model: "m", messages: [], thinking_budget_tokens: 1, chat_template_kwargs: { enable_thinking: true, reasoning_effort: "low" } };
  assert.deepEqual(sumar(pedido), { model: "m", messages: [], thinking_budget_tokens: 100, chat_template_kwargs: { enable_thinking: true, reasoning_effort: "xhigh" } });
  assert.deepEqual(sumar({ messages: [] }).chat_template_kwargs, extra.chat_template_kwargs);
  assert.deepEqual(sumar({ messages: [], chat_template_kwargs: "raro" }).chat_template_kwargs, extra.chat_template_kwargs);
  assert.deepEqual(sumar({ messages: [], chat_template_kwargs: { a: 1 } }, { temperature: 0 }), { messages: [], temperature: 0, chat_template_kwargs: { a: 1 } });
});

test("urlConCuerpo: arma el paso una sola vez y no guarda un rechazo", async () => {
  let intentos = 0;
  const conCuerpo = urlConCuerpo(async () => {
    if (++intentos === 1) throw new Error("sin puerto");
    return { url: `http://127.0.0.1:${intentos}`, cerrar() {} };
  });
  await assert.rejects(conCuerpo("http://127.0.0.1:1", "{}"), /sin puerto/);
  assert.equal(await conCuerpo("http://127.0.0.1:1", "{}"), "http://127.0.0.1:2");
  assert.equal(await conCuerpo("http://127.0.0.1:1", "{}"), "http://127.0.0.1:2");
  assert.equal(intentos, 2);
});
