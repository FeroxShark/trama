import assert from "node:assert/strict";
import { test } from "node:test";
import { puentePrivadoDeCaptura } from "../src/privado/captura-privado.ts";
import { reconstruir } from "../src/privado/hilo.ts";
import type { PuentePrivado } from "../src/privado/tipos.ts";

test("la captura abierta muestra dos chats y un historial de muestra", async () => {
  const puente: PuentePrivado = puentePrivadoDeCaptura();
  const estado = await puente.estado();
  assert.equal(estado.disponible, true);
  assert.equal(estado.existe, true);
  assert.equal(estado.abierta, true);

  const registro = await puente.listar();
  assert.ok(registro.ok);
  assert.deepEqual(registro.proyectos, ["general"]);
  assert.deepEqual(registro.chats.map((chat) => chat.proyecto), ["general", "general"]);
  const [primero, segundo] = registro.chats;
  assert.ok(primero.tocado > segundo.tocado);
  assert.equal(primero.arnes, "claude");
  assert.equal(segundo.arnes, "dsh");

  const historial = await puente.historial(primero.id);
  assert.ok(historial.ok);
  const { lineas } = reconstruir(historial.items, []);
  assert.deepEqual(lineas.map((l) => l.t), ["yo", "herramienta", "asistente", "yo", "asistente"]);
  assert.ok(lineas[1].t === "herramienta" && lineas[1].resultado?.error === false);
  assert.ok(lineas[2].t === "asistente");
  assert.match(lineas[2].texto, /^- /m);
  assert.match(lineas[2].texto, /^```csv$/m);
  assert.deepEqual(await puente.historial(segundo.id), { ok: true, items: [] });
  assert.deepEqual(await puente.historial("desconocido"), { ok: false, error: "falta" });
});

for (const variante of ["bloqueado", "crear"] as const) {
  test(`la captura «${variante}» no muestra el contenido de la bóveda`, async () => {
    const puente = puentePrivadoDeCaptura(variante);
    const estado = await puente.estado();
    assert.equal(estado.disponible, true);
    assert.equal(estado.existe, variante === "bloqueado");
    assert.equal(estado.abierta, false);
    assert.deepEqual(await puente.listar(), { ok: false, error: "cerrada" });
    assert.deepEqual(await puente.historial("inventario"), { ok: false, error: "cerrada" });
  });
}
