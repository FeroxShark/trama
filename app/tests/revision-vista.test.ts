// «Revisar con otro modelo» en la ventana: el reloj de la revisión, los pasos y el selector de revisor con modelos sin sesión
// (sólo en «Todos», no elegibles), con el mismo estado de cuentas que Ajustes > Cuentas.
import { test } from "node:test";
import assert from "node:assert/strict";
import { clavePaso, duracionRevision, revisionViva, tiempoCorrido } from "../src/hilo/revision-logica.ts";
import { listaSeguir, noElegible, sinSesionDe, type OpcionSeguir } from "../src/hilo/seguir-con.ts";

test("tiempoCorrido: segundos, y minutos con segundos de dos cifras", () => {
  assert.equal(tiempoCorrido(45_000), "45 s");
  assert.equal(tiempoCorrido(80_000), "1 m 20 s");
  assert.equal(tiempoCorrido(725_000), "12 m 05 s");
  assert.equal(tiempoCorrido(-5), "0 s");
  assert.equal(duracionRevision({ inicio: 1000, fin: null }, 81_000), 80_000);
  assert.equal(duracionRevision({ inicio: 1000, fin: 5000 }, 81_000), 4000);
});

test("pasos y fases: cada paso con su texto; sólo corriendo o entregando cuenta como viva", () => {
  assert.equal(clavePaso({ k: "leer", v: "a" }), "revision.pasoLeer");
  assert.equal(clavePaso({ k: "buscar", v: "a" }), "revision.pasoBuscar");
  assert.equal(clavePaso({ k: "otro", v: "a" }), "revision.pasoOtro");
  assert.deepEqual(["corriendo", "entregando", "hecha", "fallo", "cancelada"].map((fase) => revisionViva({ fase } as never)), [true, true, false, false, false]);
  assert.equal(revisionViva(null), false);
});

const ok = { logueado: true, error: null };
const sin = { logueado: false, error: null };
const OPC: OpcionSeguir[] = [
  { id: "gemini-4-argon", nombre: "Gemini 4 Argon", col: "google", colNombre: "Google" },
  { id: "claude-opus-5-5", nombre: "Opus 5.5", col: "anthropic", colNombre: "Anthropic" },
];

test("sinSesionDe: Google sin sesión se marca; sin dato o con error de red, no", () => {
  assert.equal(sinSesionDe("gemini-4-argon", { claude: ok, agy: sin }), true);
  assert.equal(sinSesionDe("gemini-4-argon", { claude: ok, agy: ok }), false);
  assert.equal(sinSesionDe("gemini-4-argon", { claude: ok, agy: { logueado: false, error: "sin red" } }), false);
  assert.equal(sinSesionDe("gemini-4-argon", null), false);
  assert.equal(sinSesionDe("claude-opus-5-5", { claude: sin, agy: ok }), true);
  assert.equal(sinSesionDe("ollama:qwen", { claude: sin, agy: sin }), false);
});

test("el selector: el modelo sin sesión queda en Todos, detrás de lo disponible, y no se elige", () => {
  const medido = { sin: false, vuelve: null, poco: false, libre: 60 };
  const l = listaSeguir(OPC, { cupos: new Map(OPC.map((o) => [o.id, medido])), actual: null, sinSesion: new Set(["gemini-4-argon"]) }, "todos");
  assert.deepEqual(l.filas.map((f) => [f.opcion.id, f.motivo]), [["claude-opus-5-5", null], ["gemini-4-argon", "sinSesion"]]);
  assert.deepEqual(l.filas.map(noElegible), [false, true]);
});
