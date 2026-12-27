import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { Mensaje } from "../src/datos/contrato.ts";
import { empalma, memoriaDeChats, pesoDe, RECORDADOS, recortar } from "../src/hilo/chat-recordado.ts";

const pagina = (n: number, fotos = 0) => ({
  mensajes: Array.from({ length: n }, (_, i) => ({ i, rol: "user", texto: "x", ...(fotos ? { imagenes: [{ tipo: "image/png", datos: "a".repeat(fotos) }] } : {}) }) as unknown as Mensaje),
  desde: 0,
  total: n,
});

test("un chat largo se recuerda por el final, y lo de arriba se vuelve a pedir", () => {
  const p = recortar(pagina(RECORDADOS + 50));
  assert.equal(p.mensajes.length, RECORDADOS);
  assert.equal(p.desde, 50);
  assert.equal(p.mensajes[0]!.i, 50);
  const corto = pagina(3);
  assert.equal(recortar(corto), corto);
});

test("las fotos pesan: varios chats con fotos no llenan la memoria, y el último visto queda", () => {
  assert.equal(pesoDe(pagina(2)), 2);
  assert.ok(pesoDe(pagina(1, 1_000_000)) > 20);
  const m = memoriaDeChats<ReturnType<typeof pagina>>();
  const pesado = pagina(1, 50_000_000);
  m.poner("a", pesado);
  m.poner("b", pesado);
  assert.equal(m.ver("a"), undefined);
  assert.equal(m.ver("b"), pesado);
});

test("lo leído se suma a lo recordado sólo si no hay hueco ni el chat se acortó", () => {
  assert.equal(empalma({ total: 10 }, { desde: 5, total: 12 }), true);
  assert.equal(empalma({ total: 10 }, { desde: 11, total: 40 }), false);
  assert.equal(empalma({ total: 10 }, { desde: 0, total: 6 }), false);
  assert.equal(empalma(null, { desde: 0, total: 6 }), false);
});

test("el chat arranca con lo recordado y lo guarda al cambiar", () => {
  const lider = readFileSync(new URL("../src/hilo/Lider.tsx", import.meta.url), "utf8");
  assert.match(lider, /useState<Pagina \| null>\(\(\) => \(sid \? \(chats\.ver\(sid\) \?\? null\) : null\)\)/);
  assert.match(lider, /chats\.poner\(sid, recortar\(pag\)\)/);
});
