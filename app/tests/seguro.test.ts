// "Integrar solo lo seguro" (B22): el predicado de electron/seguro.ts.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  esSeguro, estadoLider, idLanzado, lideresPorRama, motivoAlTerminar, motivoNoReintentar, motivoNoSeguro, ramasEnRojo, seguras, ultimasPorRama,
  type Contexto, type EstadoLider, type HiloSeguro,
} from "../electron/seguro.ts";

/** El `jefe_id` de estas filas es directamente el estado de su líder; "muerto" es uno sin actividad hace días. */
const ctx: Contexto = {
  tests: (p) => p === "atlas",
  lider: (sid) => (sid === "muerto" ? "inactivo" : (sid as EstadoLider)),
  freno: (x) => (x.rama === "r/frenada" ? "la auditoría la rechazó" : null),
};

const h = (x: Partial<HiloSeguro> = {}): HiloSeguro => ({
  id: "20261003-100000-1",
  proyecto: "atlas",
  estado: "listo",
  inicio: 100,
  rama: "pa/atlas/20261003-100000-1",
  commits: 2,
  decision_nada: true,
  en_cola: false,
  jefe_id: null,
  ...x,
});

test("listo o decision con DECISION: nada, commits, sin worker vivo y con tests: seguro", () => {
  assert.equal(esSeguro(h(), undefined, ctx), true);
  assert.equal(esSeguro(h({ estado: "decision" }), undefined, ctx), true);
  assert.equal(esSeguro(h({ rc: 0 }), undefined, ctx), true);
});

test("lo que pide algo, falló, no tiene commits o sigue vivo no es seguro", () => {
  for (const x of [
    { decision_nada: false },
    { decision_nada: null },
    { estado: "murio" },
    { estado: "entregado" },
    { estado: "trabajando" },
    { estado: "colgado" },
    { en_cola: true },
    { commits: 0 },
    { commits: null },
    { rama: null },
    { rc: 1 },
  ] satisfies Partial<HiloSeguro>[])
    assert.equal(esSeguro(h(x), undefined, ctx), false, JSON.stringify(x));
});

test("una corrida cobrada (entregado) con rc 0 sigue siendo evaluable; con rc≠0 o sin rc no, y el motivo no afirma un fallo que no se sabe (B081, B085)", () => {
  assert.equal(esSeguro(h({ estado: "entregado", rc: 0 }), undefined, ctx), true);
  assert.equal(esSeguro(h({ estado: "entregado", rc: 1 }), undefined, ctx), false);
  assert.equal(esSeguro(h({ estado: "decision", rc: 1 }), undefined, ctx), false, "un rc≠0 gana aunque lo demás sea favorable");
  assert.equal(motivoNoSeguro(h({ estado: "entregado" }), undefined, ctx), "ya se entregó y no se sabe si terminó bien");
  assert.equal(motivoNoSeguro(h({ estado: "entregado", rc: 2 }), undefined, ctx), "salió con código 2");
});

test("sin tests en el registry o con su líder vivo, no", () => {
  assert.equal(esSeguro(h({ proyecto: "cauce" }), undefined, ctx), false);
  assert.equal(esSeguro(h({ jefe_id: "vivo" }), undefined, ctx), false);
  assert.equal(esSeguro(h({ jefe_id: "muerto" }), undefined, ctx), true);
});

test("si otra corrida más nueva trabaja sobre la misma rama (un --seguir), la vieja no es segura", () => {
  const vieja = h();
  const nueva = h({ id: "20261003-110000-2", estado: "trabajando", inicio: 200 });
  const u = ultimasPorRama([vieja, nueva]);
  assert.equal(u.get(vieja.rama!)!.id, nueva.id);
  assert.equal(esSeguro(vieja, u.get(vieja.rama!), ctx), false);
  assert.deepEqual(seguras([vieja, nueva], ctx), []);
});

test("seguras: una por rama, lo más viejo primero, sin lo ya resuelto", () => {
  const a = h({ id: "20261003-100000-1", rama: "r/a", inicio: 300 });
  const b = h({ id: "20261003-100000-2", rama: "r/b", inicio: 100 });
  const c = h({ id: "20261003-100000-3", rama: "r/c", estado: "integrado" });
  assert.deepEqual(
    seguras([a, b, c], ctx).map((x) => x.id),
    [b.id, a.id],
  );
});

test("idLanzado lee el id de lo que imprime `pa … --async`", () => {
  assert.equal(idLanzado("pa: 'Atlas Web' lanzado en background en el puesto 1 (id: 20261003-230401-2389243, log: /tmp/x.log)."), "20261003-230401-2389243");
  assert.equal(idLanzado("pa: 'x' lanzado en background, EN COLA: 2 (id: 20261003-230401-9, log: /tmp/y)."), "20261003-230401-9");
  assert.equal(idLanzado("nada"), null);
});

test("motivoNoSeguro: dice en pocas palabras por qué una rama no se integra sola (null si es segura)", () => {
  assert.equal(motivoNoSeguro(h(), undefined, ctx), null);
  assert.equal(motivoNoSeguro(h({ decision_nada: false }), undefined, ctx), "pide una decisión");
  assert.equal(motivoNoSeguro(h({ commits: 0 }), undefined, ctx), "no tiene commits");
  assert.equal(motivoNoSeguro(h({ proyecto: "otro" }), undefined, ctx), "el proyecto no tiene tests registrados");
  assert.equal(motivoNoSeguro(h({ jefe_id: "vivo" }), undefined, ctx), "la integra el líder que la lanzó");
  assert.equal(motivoNoSeguro(h({ rc: 3 }), undefined, ctx), "salió con código 3");
  assert.equal(motivoNoSeguro(h({ estado: "murio" }), undefined, ctx), "no terminó bien");
  assert.equal(motivoNoSeguro(h(), h({ id: "otra" }), ctx), "su rama tiene una corrida más nueva");
});

test("motivoAlTerminar: con la fila de una barrida en la que el worker seguía, no dice «no terminó bien»", () => {
  // El aviso de fin llega porque terminó: la fila vieja («trabajando») no sirve para juzgarlo.
  assert.equal(motivoAlTerminar(h({ estado: "trabajando", jefe_id: "vivo" }), undefined, ctx), "la integra el líder que la lanzó");
  assert.equal(motivoAlTerminar(h({ estado: "trabajando" }), undefined, ctx), "la barrida todavía no la tomó");
  assert.equal(motivoAlTerminar(h({ estado: "colgado", jefe_id: "muerto" }), undefined, ctx), "la barrida todavía no la tomó");
  // Con la fila ya terminada manda la regla de siempre.
  assert.equal(motivoAlTerminar(h({ decision_nada: false }), undefined, ctx), "pide una decisión");
  assert.equal(motivoAlTerminar(h(), undefined, ctx), null);
});

test("estadoLider: sin proceso, activo hace menos de 48 h sigue teniendo la rama; sin saber cuándo, tampoco se da por ido", () => {
  const ahora = 1_000_000;
  const e = (actividad: number | null, x = {}) => estadoLider({ vivo: false, archivado: false, actividad, ...x }, ahora);
  assert.equal(e(ahora - 60), "reciente");
  assert.equal(e(ahora - 48 * 3600), "reciente");
  assert.equal(e(ahora - 48 * 3600 - 1), "inactivo");
  assert.equal(e(ahora + 60), "reciente", "un reloj corrido no lo da por inactivo");
  for (const nada of [null, 0, NaN]) assert.equal(e(nada), "desconocido");
  assert.equal(e(ahora - 60, { archivado: true }), "archivado");
  assert.equal(e(null, { vivo: true, archivado: true }), "vivo");
});

test("la rama de un líder reciente o desconocido no es segura; la de uno archivado o inactivo sí", () => {
  assert.equal(motivoNoSeguro(h({ jefe_id: "reciente" }), undefined, ctx), "la integra el líder que la lanzó (estuvo activo hace menos de 48 horas)");
  assert.equal(motivoNoSeguro(h({ jefe_id: "desconocido" }), undefined, ctx), "no se sabe si el líder que la lanzó todavía la tiene entre manos");
  assert.equal(motivoNoSeguro(h({ jefe_id: "archivado" }), undefined, ctx), null);
  assert.equal(motivoNoSeguro(h({ jefe_id: "inactivo" }), undefined, ctx), null);
});

test("una rama frenada a mano nunca es segura, y el motivo gana aunque el worker siga o haya fallado", () => {
  const motivo = "está frenada a mano: la auditoría la rechazó";
  for (const x of [{}, { jefe_id: "archivado" }, { estado: "murio" }, { decision_nada: false }]) assert.equal(motivoNoSeguro(h({ rama: "r/frenada", ...x }), undefined, ctx), motivo);
  assert.equal(motivoAlTerminar(h({ rama: "r/frenada", estado: "trabajando" }), undefined, ctx), motivo);
  assert.deepEqual(seguras([h({ rama: "r/frenada" }), h({ id: "20261003-110000-2", rama: "r/frenada", inicio: 200 })], ctx), []);
});

test("el líder de la rama es el de cualquiera de sus corridas: un --actualizar sin líder no la suelta", () => {
  const vieja = h({ jefe_id: "reciente" });
  const nueva = h({ id: "20261003-110000-2", inicio: 200, sigue_de: vieja.id });
  assert.deepEqual(seguras([vieja, nueva], ctx), []);
  assert.deepEqual(lideresPorRama([vieja, nueva]).get(vieja.rama!), ["reciente"]);
  // la corrida que continúa ya no está en la lista: no se sabe de quién era
  assert.deepEqual(seguras([nueva], ctx), []);
});

const ROJO = "la prueba que pedía el encargo sigue fallando";

test("verificacion: en rojo la rama no entra y dice por qué; en verde, ausente o «no se pudo comprobar» entra como siempre", () => {
  assert.equal(motivoNoSeguro(h({ verificacion: "rojo" }), undefined, ctx), ROJO);
  assert.equal(motivoAlTerminar(h({ verificacion: "rojo" }), undefined, ctx), ROJO);
  assert.deepEqual(seguras([h({ verificacion: "rojo" })], ctx), []);
  for (const v of ["ok", "no-repetida", null, undefined]) {
    const x = h({ verificacion: v });
    assert.equal(motivoNoSeguro(x, undefined, ctx), null, String(v));
    assert.deepEqual(seguras([x], ctx), [x], String(v));
  }
});

test("ramasEnRojo: manda el último veredicto de la rama; una corrida sin veredicto no tapa el rojo", () => {
  const rama = "r/x";
  const de = (...vs: (string | undefined)[]) => vs.map((verificacion, i) => h({ id: `20261003-10000${i}-1`, rama, inicio: 100 + i, verificacion }));
  const enRojo = (...vs: (string | undefined)[]) => ramasEnRojo(de(...vs).reverse()).has(rama);
  assert.equal(enRojo("rojo"), true);
  assert.equal(enRojo("ok", "rojo"), true);
  assert.equal(enRojo("rojo", "ok"), false);
  assert.equal(enRojo("rojo", undefined), true, "un --actualizar no trae prueba que repetir");
  assert.equal(enRojo("rojo", "no-repetida"), true);
  assert.equal(enRojo("rojo", "ok", "no-repetida"), false);
  assert.equal(enRojo("no-repetida"), false);
  const [rojo, verde] = de("rojo", "ok");
  assert.deepEqual(seguras([rojo!, verde!], ctx), [verde]);
  const [r2, sin] = de("rojo", undefined);
  assert.deepEqual(seguras([r2!, sin!], ctx), []);
  assert.equal(ramasEnRojo([{ ...r2!, estado: "integrado" }, sin!]).size, 0, "si alguien la integró igual, ese rojo ya se resolvió");
});

test("turno ocupado: la rama no entra sola hasta que otra corrida la deje en verde", () => {
  const OCUPADO = "no se pudo comprobar: el turno de pruebas estaba ocupado";
  const x = h({ verificacion: "ocupado" });
  assert.equal(motivoNoSeguro(x, undefined, ctx), OCUPADO);
  assert.equal(motivoAlTerminar(x, undefined, ctx), OCUPADO);
  assert.equal(motivoNoReintentar(x), OCUPADO);
  assert.deepEqual(seguras([x], ctx), []);
  const de = (...vs: (string | undefined)[]) => vs.map((verificacion, i) => h({ id: `20261003-10000${i}-1`, rama: "r/x", inicio: 100 + i, verificacion }));
  assert.deepEqual(seguras(de("ocupado", undefined), ctx), [], "un --actualizar no comprueba nada");
  assert.deepEqual(seguras(de("ocupado", "no-repetida"), ctx), []);
  assert.equal(seguras(de("ocupado", "ok"), ctx).length, 1);
  assert.equal(motivoNoSeguro(de("rojo", "ocupado")[1]!, undefined, ctx), OCUPADO);
  assert.deepEqual(seguras(de("rojo", "ocupado"), ctx), []);
});

test("motivoNoReintentar: la misma regla de la primera vez para el rojo y la DECISION del --actualizar", () => {
  assert.equal(motivoNoReintentar(h()), null);
  assert.equal(motivoNoReintentar(h({ verificacion: "no-repetida" })), null);
  assert.equal(motivoNoReintentar(h({ verificacion: "rojo" })), ROJO);
  assert.equal(motivoNoReintentar(h({ estado: "decision", decision_nada: false, decision: "Decidir si se borra la tabla vieja." })), "pide una decisión");
  assert.equal(motivoNoReintentar(h({ rc: 1, decision_nada: false, decision: "Decidir si se publica." })), "pide una decisión");
  assert.equal(motivoNoReintentar(h({ rc: 1, decision_nada: false, decision: null })), null, "salió mal sin pedir nada: se reintenta como siempre");
});
