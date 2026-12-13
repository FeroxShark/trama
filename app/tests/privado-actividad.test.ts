import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { en } from "../src/i18n/en.ts";
import { es } from "../src/i18n/es.ts";
import {
  actividadDeChat, actividadGeneral, anotarActividad, anotarEsperan, CLAVE_ACTIVIDAD, chatsEnCurso, chatVisto, vaciarActividad,
} from "../src/privado/actividad.ts";

const turno = (id: string, enCurso: boolean) => anotarActividad({ tipo: "turno", id, enCurso });
const espera = (id: string, v: boolean) => anotarActividad({ tipo: "te-espera", id, espera: v });

beforeEach(() => vaciarActividad());

test("trabajando, te espera y terminó, y se apaga al verlo", () => {
  turno("a", true);
  assert.equal(actividadGeneral(), "trabajando");
  assert.deepEqual(chatsEnCurso(), ["a"]);
  espera("a", true);
  assert.equal(actividadGeneral(), "espera");
  espera("a", false);
  assert.equal(actividadGeneral(), "trabajando");
  turno("a", false);
  assert.equal(actividadDeChat("a"), "termino");
  chatVisto("a");
  assert.equal(actividadGeneral(), null);
});

test("lo que te espera en otro chat gana sobre lo que trabaja", () => {
  turno("a", true);
  espera("b", true);
  assert.equal(actividadGeneral(), "espera");
  assert.equal(actividadGeneral("b"), "trabajando");
});

test("la lista dice cuáles esperan, y ningún otro", () => {
  espera("a", true);
  anotarEsperan(["b"]);
  assert.equal(actividadDeChat("a"), null);
  assert.equal(actividadDeChat("b"), "espera");
  anotarEsperan([]);
  assert.equal(actividadGeneral(), null);
});

test("bloquear corta lo que estaba en curso y conserva lo terminado sin ver", () => {
  turno("a", true);
  turno("a", false);
  turno("b", true);
  espera("b", true);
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
