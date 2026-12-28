// La lista sin workers muertos sueltos: lo que no terminó se junta en un renglón, lo que pide una respuesta queda a la vista y lo plegado no
// cuenta. El caso del 27/12: corridas automáticas paradas, una en espera de cupo, una decisión y un fallo bajo un líder vivo. Datos inventados.
import { test } from "node:test";
import assert from "node:assert/strict";
import { pendientes, plegarTerminados, type Arbol, type Item, type Rama } from "../src/barra/arbol.ts";
import { aRiel, atencionCarpeta } from "../src/barra/riel-logica.ts";
import { workerVivo } from "../src/barra/activas.ts";
import { armarGrupos } from "../src/barra/grupos-logica.ts";
import { apartar, juntar } from "../src/barra/sin-terminar.ts";
import { resumenWorkers } from "../src/barra/lista-logica.ts";
import type { Estado, Hilo, Lider } from "../src/datos/contrato.ts";

const T0 = Math.floor(Date.now() / 1000);
const item = (id: string, estado: Estado, p: Partial<Hilo> = {}): Item => ({
  estado,
  h: { id, estado, proyecto: "atlas", inicio: T0 - 1000, duracion_s: 60, tarea: id, titulo: id, rama: null, commits: 0, jefe_id: null, origen: "jefe", en_cola: false, ...p } as unknown as Hilo,
});
const revision = (n: number, estado: Estado, p: Partial<Hilo> = {}) => item(`auditoria-${n}`, estado, { titulo: "Revisión de una rama sensible", leer: true, ...p });
const lider = { id: "L", proyecto: "atlas", actividad: T0, nombre: "chat", titulo: "", modelo: null, ocupado: false } as Lider;

const paradas = [
  revision(1, "murio", { murio_en: T0 - 100 }),
  revision(2, "murio", { murio_en: T0 - 90 }),
  revision(3, "murio", { murio_en: T0 - 80, frenado_en: T0 - 80 }),
  revision(4, "murio", { murio_en: T0 - 70 }),
  revision(5, "entregado", { fallo: true }),
  revision(6, "entregado", { fallo: true }),
  revision(7, "murio", { murio_en: T0 - 7200 }),
  revision(8, "murio", { murio_en: T0 - 60, frenado_en: T0 - 60 }),
];
const cupo = item("cupo", "trabajando", { en_cola: true, espera_cupo: T0 + 3600 });
const decision = item("decidir", "decision", { origen: "app" });
const suyo = item("suyo", "trabajando", { jefe_id: "L" });
const caidos = [item("roto-1", "murio", { jefe_id: "L", murio_en: T0 - 30 }), item("roto-2", "murio", { jefe_id: "L", murio_en: T0 - 40 })];

function caso() {
  const delLider: Rama = { clave: "lider:L", tipo: "lider", lider, vivas: [suyo, ...caidos], viejas: [] };
  const sueltas: Rama = { clave: "sinjefe:atlas", tipo: "sinjefe", lider: null, vivas: [...paradas.slice(0, 2), cupo, decision], viejas: paradas.slice(2) };
  const arbol: Arbol = { activas: [], carpetas: [{ proyecto: "atlas", ramas: [delLider, sueltas], espera: [], dormidos: [], cuenta: 0 }], cerrados: [], lideres: new Map(), aCargo: new Set(["L"]), decididas: new Map() };
  return apartar(aRiel(plegarTerminados(arbol)));
}
const ids = (l: readonly Item[] = []) => l.map((i) => i.h.id).sort();

test("las ocho paradas van a un solo renglón del proyecto; la decisión y la que espera cupo siguen a la vista", () => {
  const { arbol, porProyecto } = caso();
  assert.equal(porProyecto.size, 1);
  assert.deepEqual(ids(porProyecto.get("atlas")), ids(paradas));
  const sueltas = arbol.carpetas[0].ramas[1];
  assert.deepEqual(ids(sueltas.vivas), ["cupo", "decidir"]);
  assert.deepEqual(ids(sueltas.viejas), []);
});

test("lo que falló bajo un líder vivo es una sola línea suya, no una fila por worker", () => {
  const { arbol, porLider } = caso();
  assert.deepEqual(ids(porLider.get("L")), ["roto-1", "roto-2"]);
  assert.deepEqual(ids(arbol.carpetas[0].ramas[0].vivas), ["suyo"]);
  assert.deepEqual(ids(arbol.carpetas[0].ramas[0].fallidos), ["roto-1", "roto-2"]);
});

test("un fallo que ya se vio o se relanzó no vuelve a la línea del líder", () => {
  const r: Rama = { clave: "lider:L", tipo: "lider", lider, vivas: [], viejas: [caidos[0]] };
  const a: Arbol = { activas: [], carpetas: [{ proyecto: "atlas", ramas: [r], espera: [], dormidos: [], cuenta: 0 }], cerrados: [], lideres: new Map(), aCargo: new Set(), decididas: new Map() };
  assert.equal(apartar(a, new Set(["roto-1"])).porLider.size, 0);
});

test("los contadores y la marca del proyecto sólo cuentan lo que pide algo", () => {
  const { arbol } = caso();
  const p = pendientes(arbol);
  assert.deepEqual(p.fallos, []);
  assert.deepEqual(p.esperan.map((d) => d.id), ["decidir"]);
  assert.equal(atencionCarpeta(arbol.carpetas[0]), "decision");
});

test("las corridas con el mismo título se juntan; lo que pide una respuesta va suelto", () => {
  const otra = revision(9, "decision", { origen: "app" });
  const grupos = juntar([...paradas, otra], (it) => it);
  assert.deepEqual(grupos.map((g) => [g.titulo, g.de.length]), [["Revisión de una rama sensible", 8], ["Revisión de una rama sensible", 1]]);
});

test("un proyecto que sólo tiene cosas sin terminar igual aparece, para poder quitarlas", () => {
  const { demas } = armarGrupos({ calientes: [], sueltos: [], frias: [], proyectos: ["atlas"], noTerminados: () => 8 });
  assert.equal(demas[0]?.noTerminados, 8);
});

test("lo que espera cupo no cuenta como trabajando", () => {
  assert.equal(workerVivo({ estado: cupo.estado, en_cola: cupo.h.en_cola, espera_cupo: cupo.h.espera_cupo }), false);
});

test("frenó sin respuesta: vencida se pliega con las que no terminaron, dice por qué y no cuenta; antes, queda a la vista", () => {
  const vence = item("vencida", "falta-info", { origen: "app", falta_vencida: true });
  const suya = item("vencida-suya", "falta-info", { jefe_id: "L", falta_vencida: true });
  const espera = item("espera", "falta-info", { origen: "app" });
  const ramas: Rama[] = [
    { clave: "lider:L", tipo: "lider", lider, vivas: [suya], viejas: [] },
    { clave: "sinjefe:atlas", tipo: "sinjefe", lider: null, vivas: [vence, espera], viejas: [] },
  ];
  const r = apartar({ activas: [], carpetas: [{ proyecto: "atlas", ramas, espera: [], dormidos: [], cuenta: 0 }], cerrados: [], lideres: new Map(), aCargo: new Set(["L"]), decididas: new Map() });
  assert.deepEqual(r.porProyecto.get("atlas")?.map((i) => i.h.id), ["vencida"]);
  assert.deepEqual(r.porLider.get("L")?.map((i) => i.h.id), ["vencida-suya"]);
  assert.deepEqual(r.arbol.carpetas[0]!.ramas[1]!.vivas.map((i) => i.h.id), ["espera"]);
  assert.equal(resumenWorkers([vence, suya, espera], T0).esperan, 1);
  assert.equal(textoEstado(vence.h, vence.estado), "Frenó: nadie le contestó");
});
