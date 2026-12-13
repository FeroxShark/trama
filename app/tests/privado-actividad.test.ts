import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { en } from "../src/i18n/en.ts";
import { es } from "../src/i18n/es.ts";
import {
  actividadDeChat, actividadGeneral, anotarActividad, CLAVE_ACTIVIDAD, chatsEnCurso, chatVisto, vaciarActividad,
} from "../src/privado/actividad.ts";
import type { PedidoPrivado } from "../src/privado/tipos.ts";

const pedido = { id: "p" } as PedidoPrivado;
const turno = (id: string, enCurso: boolean) => anotarActividad({ tipo: "turno", id, enCurso });

beforeEach(() => vaciarActividad());

test("trabajando, te espera y terminó, y se apaga al verlo", () => {
  turno("a", true);
  assert.equal(actividadGeneral(), "trabajando");
  assert.deepEqual(chatsEnCurso(), ["a"]);
  anotarActividad({ tipo: "pedido", id: "a", pedido });
  assert.equal(actividadGeneral(), "espera");
  anotarActividad({ tipo: "pedidoFuera", id: "a", pedido: "p" });
  assert.equal(actividadGeneral(), "trabajando");
  turno("a", false);
  assert.equal(actividadDeChat("a"), "termino");
  chatVisto("a");
  assert.equal(actividadGeneral(), null);
});

test("lo que te espera en otro chat gana sobre lo que trabaja", () => {
  turno("a", true);
  anotarActividad({ tipo: "consulta", id: "b", consulta: { id: "c", ts: 1, estado: "pendiente", modelo: null, paraQue: "", texto: "" } });
  assert.equal(actividadGeneral(), "espera");
  assert.equal(actividadGeneral("b"), "trabajando");
  anotarActividad({ tipo: "consulta", id: "b", consulta: { id: "c", ts: 1, estado: "enviando", modelo: null, paraQue: "", texto: "" } });
  assert.equal(actividadGeneral(), "trabajando");
});

test("bloquear corta lo que estaba en curso y conserva lo terminado sin ver", () => {
  turno("a", true);
  turno("a", false);
  turno("b", true);
  anotarActividad({ tipo: "pedido", id: "b", pedido });
  anotarActividad({ tipo: "bloqueada", motivo: "inactividad" });
  assert.equal(actividadDeChat("a"), "termino");
  assert.equal(actividadDeChat("b"), null);
});

test("un turno que no había arrancado no dice «terminó»", () => {
  turno("a", false);
  assert.equal(actividadGeneral(), null);
});

test("cada estado tiene palabra en los dos idiomas", () => {
  for (const clave of Object.values(CLAVE_ACTIVIDAD)) {
    assert.ok(es[clave], clave);
    assert.ok(en[clave], clave);
  }
});
