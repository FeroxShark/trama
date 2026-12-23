// La ventana al abrir un worker: lo recordado (acotado), que al cambiar rápido nunca se vea el de otro y que un error no borre.
import { test } from "node:test";
import assert from "node:assert/strict";
import { recientes, reusar } from "../src/datos/recientes.ts";
import { seguirVista, type FuentePasos } from "../src/datos/seguir-vista.ts";
import type { CambioPasos, VistaPasos } from "../src/datos/pasos.ts";

const paso = (n: number, v = 1) => ({ n, v, id: `p${n}`, tipo: "texto", detalle: { clase: "texto" } }) as unknown as VistaPasos["pasos"][number];
const vista = (id: string, pasos = [paso(1)], v = 1, gen = 0): VistaPasos => ({ id, hay: true, gen, v, omitidos: 0, encabezado: {} as VistaPasos["encabezado"], pasos });

test("recordados: acotados por cantidad y por peso; el último queda aunque pese de más", () => {
  const r = recientes<VistaPasos>(2, 5, (v) => v.pasos.length);
  r.poner("a", vista("a"));
  r.poner("b", vista("b"));
  r.poner("c", vista("c"));
  assert.equal(r.ver("a"), undefined);
  assert.ok(r.ver("b") && r.ver("c"));
  r.poner("g", vista("g", Array.from({ length: 9 }, (_, i) => paso(i))));
  assert.ok(r.ver("g") && !r.ver("b") && !r.ver("c"));
});

test("reusar: sin cambios, el mismo objeto; con cambios, los pasos que siguen igual son los de antes", () => {
  const a = vista("w", [paso(1), paso(2)]);
  assert.equal(reusar(a, vista("w", [paso(1), paso(2)])), a);
  const b = reusar(a, vista("w", [paso(1), paso(2, 2), paso(3, 2)], 2))!;
  assert.equal(b.pasos[0], a.pasos[0]);
  assert.notEqual(b.pasos[1], a.pasos[1]);
  assert.equal(b.pasos.length, 3);
  // Otro armado del motor (gen): todo lo nuevo.
  const c = vista("w", [paso(1), paso(2)], 1, 1);
  assert.equal(reusar(a, c), c);
});

/** Una fuente que contesta cuando la prueba quiere. */
function falsa() {
  const pendientes: { id: string; ok: (v: VistaPasos) => void; mal: (e: Error) => void }[] = [];
  const oyen = new Set<(c: CambioPasos) => void>();
  let soltados = 0;
  const fuente: FuentePasos = {
    pasosMirar: (id) => new Promise((ok, mal) => pendientes.push({ id, ok, mal })),
    pasosSoltar: () => void soltados++,
    alCambiarPasos: (fn) => (oyen.add(fn), () => void oyen.delete(fn)),
  };
  return { fuente, pendientes, oyen, soltados: () => soltados };
}
const turno = () => Promise.resolve().then(() => Promise.resolve());

test("cambiar rápido de worker: lo que llega tarde del anterior no se pinta", async () => {
  const f = falsa();
  const memoria = recientes<VistaPasos>(8, 100, (v) => v.pasos.length);
  const vistos: (string | null)[] = [];
  const baja = seguirVista("a", f.fuente, memoria, (v) => vistos.push(v?.id ?? null));
  baja();
  seguirVista("b", f.fuente, memoria, (v) => vistos.push(v?.id ?? null));
  f.pendientes[1]!.ok(vista("b"));
  f.pendientes[0]!.ok(vista("a"));
  await turno();
  assert.deepEqual(vistos, ["b"]);
  assert.equal(f.oyen.size, 1);
  assert.equal(f.soltados(), 1);
});

test("un error de lectura no borra lo que ya se ve; sin nada visto, se dice (null)", async () => {
  const f = falsa();
  const memoria = recientes<VistaPasos>(8, 100, (v) => v.pasos.length);
  const conocida = vista("a");
  memoria.poner("a", conocida);
  const vistos: (VistaPasos | null)[] = [];
  seguirVista("a", f.fuente, memoria, (v) => vistos.push(v));
  f.pendientes[0]!.mal(new Error("se cortó"));
  await turno();
  seguirVista("z", f.fuente, memoria, (v) => vistos.push(v));
  f.pendientes[1]!.mal(new Error("se cortó"));
  await turno();
  assert.deepEqual(vistos, [conocida, null]);
});
