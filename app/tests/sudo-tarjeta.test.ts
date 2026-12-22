// Pruebas de la lógica y resguardos de la tarjeta de pedido de sudo (src/hilo/sudo-logica.ts y TarjetaSudo.tsx).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  errorDeRespuestaSudo,
  esCodigoClaveIncorrecta,
  esComandoEditado,
  fixtureSudo,
  normalizarOrigen,
  normalizarPedidosSudo,
  pedidosDeLider,
  restanteSudo,
  venceEnMs,
} from "../src/hilo/sudo-logica.ts";

const raiz = path.resolve(import.meta.dirname, "..");

test("normalizarPedidosSudo acepta listas y descarta entradas rotas", () => {
  const crudo = [
    { id: "p1", lider: "sid-a", maquina: "pc", comando: "sudo id", motivo: "Probar", creado: 1000, vence: 2000 },
    { id: "p2", lider: "sid-b", maquina: "srv", comando: "sudo df -h", motivo: "", creado: 1000, vence: 2000, error: "clave_incorrecta" },
    null,
    { id: "", lider: "sid-a", maquina: "pc", comando: "sudo id", creado: 1, vence: 2 },
    { id: "p3", lider: "sid-a", maquina: "pc", comando: "sudo ls", creado: Number.NaN, vence: 2 },
  ];
  const lista = normalizarPedidosSudo(crudo);
  assert.equal(lista.length, 2);
  assert.equal(lista[0].id, "p1");
  assert.equal(lista[1].error, "clave_incorrecta");
  assert.deepEqual(lista[0].origen, { comprobado: false, nombre: "", proyecto: "" }, "sin el dato no está comprobado");
  assert.equal(normalizarOrigen({ comprobado: "sí", nombre: "x" }).comprobado, false);
  assert.deepEqual(normalizarPedidosSudo({ pedidos: crudo }).map((x) => x.id), ["p1", "p2"]);
  assert.deepEqual(normalizarPedidosSudo(null), []);
});

test("pedidosDeLider muestra los del líder abierto y, en cualquier chat, los de origen desconocido", () => {
  const origen = { comprobado: true, nombre: "ana", proyecto: "atlas" };
  const lista = normalizarPedidosSudo([
    { id: "p1", lider: "sid-1", maquina: "pc", comando: "sudo a", motivo: "A", creado: 1, vence: 2, origen },
    { id: "p2", lider: "sid-2", maquina: "pc", comando: "sudo b", motivo: "B", creado: 1, vence: 2, origen },
    { id: "p3", lider: "sid-1", maquina: "srv", comando: "sudo c", motivo: "C", creado: 1, vence: 2, origen },
  ]);
  assert.deepEqual(pedidosDeLider(lista, "sid-1").map((x) => x.id), ["p1", "p3"]);
  assert.deepEqual(pedidosDeLider(lista, "sid-3"), []);
  assert.deepEqual(pedidosDeLider(lista, ""), []);
  const raro = normalizarPedidosSudo([{ id: "p4", lider: "no-existe", maquina: "pc", comando: "sudo d", motivo: "", creado: 1, vence: 2, origen: { comprobado: false, nombre: "ana", proyecto: "" } }]);
  assert.deepEqual(pedidosDeLider([...lista, ...raro], "sid-3").map((x) => x.id), ["p4"], "antes no se veía en ningún lado");
});

test("esComandoEditado detecta cualquier cambio respecto al comando original", () => {
  assert.equal(esComandoEditado("sudo systemctl restart caddy", "sudo systemctl restart caddy"), false);
  assert.equal(esComandoEditado("sudo systemctl restart caddy", "sudo systemctl reload caddy"), true);
  assert.equal(esComandoEditado("sudo id", "sudo id "), true);
});

test("venceEnMs y restanteSudo manejan segundos y milisegundos y vencimiento", () => {
  const ahoraMs = 1_760_000_000_000;
  assert.equal(venceEnMs(1_760_000_045), 1_760_000_045_000);
  assert.equal(venceEnMs(1_760_000_045_000), 1_760_000_045_000);

  const segs = restanteSudo(ahoraMs + 42_000, ahoraMs);
  assert.deepEqual(segs, { vencido: false, texto: "42 s", en: 1 });

  const mins = restanteSudo((ahoraMs + 272_000) / 1000, ahoraMs);
  assert.deepEqual(mins, { vencido: false, texto: "4 min 32 s", en: 1 });

  const venc = restanteSudo(ahoraMs - 1000, ahoraMs);
  assert.equal(venc.vencido, true);
  assert.equal(venc.en, Infinity);
});

test("errorDeRespuestaSudo reconoce clave_incorrecta en resultado, error lanzado o código envuelto", () => {
  assert.equal(esCodigoClaveIncorrecta("clave_incorrecta"), true);
  assert.equal(esCodigoClaveIncorrecta("Error: clave_incorrecta"), true);
  assert.equal(esCodigoClaveIncorrecta("otro_error"), false);

  assert.deepEqual(errorDeRespuestaSudo({ ok: false, error: "clave_incorrecta" }), {
    claveIncorrecta: true,
    detalle: null,
  });
  assert.deepEqual(errorDeRespuestaSudo(undefined, "clave_incorrecta"), {
    claveIncorrecta: true,
    detalle: null,
  });
  assert.deepEqual(errorDeRespuestaSudo({ ok: false, error: "timeout" }), {
    claveIncorrecta: false,
    detalle: "timeout",
  });
  assert.equal(errorDeRespuestaSudo({ ok: true }), null);
  assert.equal(errorDeRespuestaSudo(undefined), null);
});

test("fixtureSudo genera el pedido de captura y su variante de error", () => {
  const normal = fixtureSudo("sid-demo", null, 1_760_000_000_000);
  assert.equal(normal.length, 1);
  assert.equal(normal[0].lider, "sid-demo");
  assert.equal(normal[0].error, undefined);

  const err = fixtureSudo("sid-demo", "error", 1_760_000_000_000);
  assert.equal(err[0].error, "clave_incorrecta");
  assert.equal(normal[0].origen.comprobado, true);
  assert.equal(fixtureSudo("sid-demo", "desconocido", 1)[0].origen.comprobado, false);
});

test("TarjetaSudo nunca guarda ni loguea la contraseña", () => {
  const src = readFileSync(path.join(raiz, "src", "hilo", "TarjetaSudo.tsx"), "utf8");
  const sinComentarios = src.replace(/\/\*[\s\S]*?\*\/|(?<!:)\/\/.*$/gm, "");
  assert.doesNotMatch(sinComentarios, /\blocalStorage\b|\bsessionStorage\b|\bconsole\./);
  assert.match(sinComentarios, /type="password"/);
  assert.match(sinComentarios, /autoComplete="off"/);
  assert.match(sinComentarios, /autoCorrect="off"/);
  assert.match(sinComentarios, /autoCapitalize="off"/);
  assert.match(sinComentarios, /spellCheck=\{false\}/);
});

test("«Esperan sudo» tampoco: la contraseña vive sólo en el campo, sin pasar por un estado", () => {
  for (const f of ["ColaSudo.tsx", "sudo-tanda.ts", "sudo-espera-vivo.ts"]) {
    const src = readFileSync(path.join(raiz, "src", "hilo", f), "utf8").replace(/\/\*[\s\S]*?\*\/|(?<!:)\/\/.*$/gm, "");
    assert.doesNotMatch(src, /\blocalStorage\b|\bsessionStorage\b|\bconsole\./, f);
    assert.doesNotMatch(src, /set[A-Z]\w*\([^)]*(campo\.current|currentTarget|clave\b)/, `${f}: la contraseña no va a un estado`);
  }
  const cola = readFileSync(path.join(raiz, "src", "hilo", "ColaSudo.tsx"), "utf8");
  assert.match(cola, /ref=\{ponerCampo\}[\s\S]{0,200}type=\{verClave \? "text" : "password"\}/);
});
