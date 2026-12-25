// «Tus suscripciones» (src/barra/panel-suscripciones.ts) y la lista de proveedores (src/datos/proveedores.ts).
import assert from "node:assert/strict";
import test from "node:test";
import { bloquesMotores, cuentasClaude, limitesRiel, lineasCuentas, lineasModelos } from "../src/barra/cupos-riel-logica.ts";
import { diaDicho, filasPanel } from "../src/barra/panel-suscripciones.ts";
import { columnasUso } from "../src/barra/riel-lista-logica.ts";
import { cifraTira, suscripcionesTira } from "../src/barra/suscripciones-tira.ts";
import { filasDeCupos, type ListaCuentas } from "../src/datos/cuentas.ts";
import { PROVEEDORES_USO } from "../src/datos/proveedores.ts";
import { t } from "../src/i18n/index.ts";
import type { SuscripcionCupo, Uso, VentanaCupo } from "../src/datos/contrato.ts";

const H = 3600;
const D = 24 * H;
/** Un miércoles al mediodía, en la hora de la máquina. */
const AHORA = new Date(2026, 11, 23, 12).getTime() / 1000;
const w = (id: string, pct: number | null, vuelve: number | null = AHORA + 3 * D): VentanaCupo => ({ id, pct, vuelve });
const susc = (id: string, ventanas: VentanaCupo[], mas: Partial<SuscripcionCupo> = {}): SuscripcionCupo => ({ id, nombre: id, proveedor: id, ts: AHORA, ventanas, ...mas });

function panel(suscripciones: SuscripcionCupo[], claude: { h5?: number; sem?: number; fable?: number } = {}, cuentas: ListaCuentas | null = null) {
  const uso = {
    version: 1 as const,
    ts: AHORA,
    five_hour: { pct: claude.h5 ?? 27, resets_at: AHORA + H },
    seven_day: { pct: claude.sem ?? 40, resets_at: AHORA + 3 * D },
    por_modelo: [{ modelo: "Fable", pct: claude.fable ?? 7, resets_at: AHORA + 3 * D }],
    suscripciones,
  } satisfies Uso;
  const filas = filasDeCupos(suscripciones, undefined, "principal").filas;
  const todas = cuentasClaude(uso, filas, "Claude", cuentas);
  const tira = suscripcionesTira(columnasUso(limitesRiel(uso, todas, filas), filas, null, AHORA), filas);
  const de = filasPanel(tira, bloquesMotores(filas, AHORA), { cuenta: todas[0]!.id, modelos: lineasModelos({ por_modelo: todas[0]!.porModelo }), otras: lineasCuentas(todas) }, AHORA);
  return { tira, de, fila: (p: string) => de.find((f) => f.proveedor === p)! };
}

const GOOGLE = susc("google", [], {
  nombre: "Google AI Pro",
  ventanas: undefined,
  grupos: [
    { id: "gemini", nombre: "Gemini", ventanas: [w("5h", 0, null), w("7d", 0)] },
    { id: "claude-gpt", nombre: "Claude y GPT", ventanas: [w("7d", 100, AHORA + D)] },
    { id: "gemini-4-argon", nombre: "Argon", ventanas: [w("7d", null, null)] },
  ],
});

test("Claude: las dos ventanas, si alcanza a este ritmo y Fable como límite de adentro", () => {
  const c = panel([]).fila("claude");
  assert.deepEqual(c.medidores.map((v) => [v.clave, v.pct]), [["5h", 27], ["7d", 40]]);
  // 40 % con 4 de 7 días pasados: a este ritmo llega con 30 % sin usar.
  assert.equal(c.corto.texto, t("susc.alcanza", { dia: diaDicho(AHORA + 3 * D, AHORA) }));
  assert.equal(c.largo?.texto, t("susc.sobra", { dia: diaDicho(AHORA + 3 * D, AHORA), pct: 30 }));
  assert.deepEqual(c.adentro.map((x) => x.nombre), ["Fable"]);
  assert.equal(c.principal, null);
});

test("Google: Claude y GPT sin cupo se dice en su renglón y en el de la fila, y la suscripción sigue; Argon sin lectura no es 0 %", () => {
  const g = panel([GOOGLE]).fila("google");
  assert.deepEqual([g.nombre, g.cifra, g.principal], ["Google AI Pro", "0 %", "Gemini"]);
  assert.deepEqual([g.corto.tono, g.largo?.tono], ["agotada", "bien"]);
  assert.ok(g.corto.texto.includes(t("cu.gp.claude-gpt")));
  assert.deepEqual(g.adentro.map((x) => x.tono), ["agotada", "sin"]);
  assert.ok(!/\d/.test(g.adentro[1]!.texto));
});

test("un grupo nuevo de Google que nadie anotó aparece como límite de adentro: no se pierde", () => {
  const g = panel([{ ...GOOGLE, grupos: [GOOGLE.grupos![0]!, { id: "gemini-nuevo", nombre: "Gemini Nuevo", ventanas: [w("5h", 100)] }] }]);
  assert.deepEqual(g.fila("google").adentro.map((x) => [x.nombre, x.tono]), [["Gemini Nuevo", "agotada"]]);
  assert.equal(g.tira[1]!.marca, "rojo");
});

test("no llega, sin cupo, queda poco y sin usar: cada uno con su palabra y su tono", () => {
  const p = panel([susc("chatgpt", [w("7d", 90)])]).fila("chatgpt");
  assert.deepEqual([p.corto.tono, p.medidores[0]!.nivel], ["justa", "ambar"]);
  assert.match(p.corto.texto, new RegExp(`^${t("susc.noLlega", { dia: "" }).trim()}`));
  const lleno = panel([], { h5: 100 }).fila("claude");
  assert.equal(lleno.corto.tono, "agotada");
  assert.equal(lleno.largo?.texto, t("susc.quedaSemana", { pct: 60 }));
  assert.equal(panel([], { h5: 85 }).fila("claude").corto.tono, "justa");
  assert.equal(panel([susc("chatgpt", [w("7d", 0)])]).fila("chatgpt").corto.texto, t("susc.sinUsarSemana"));
});

test("sin lectura, sin tope y el que no informa se dicen distinto, y ninguno muestra un número", () => {
  const p = panel([susc("chatgpt", [w("7d", null)]), susc("opencode", [{ id: "5h", pct: null, vuelve: null, pedidos: 3 }]), susc("grok", [w("7d", null)])]);
  assert.deepEqual(["chatgpt", "opencode", "grok"].map((x) => p.fila(x).corto.texto), [t("susc.sinLectura"), t("susc.gratis"), t("susc.noInforma")]);
  for (const x of ["chatgpt", "opencode", "grok"]) assert.deepEqual([p.fila(x).cifra, p.fila(x).medidores.length], [null, 0]);
});

test("con varias cuentas, las otras van aparte y cada una se puede elegir", () => {
  const p = panel([susc("trabajo", [w("5h", 12), w("7d", 27)], { proveedor: "claude", cuenta: "trabajo", nombre: "Trabajo" }), susc("opencode", [w("5h", 24)]), susc("casa", [w("5h", 9)], { proveedor: "opencode", cuenta: "casa", nombre: "Casa" })]);
  assert.deepEqual(p.fila("claude").otras.map((x) => [x.nombre, x.cuenta?.id]), [["Trabajo", "trabajo"]]);
  assert.deepEqual(p.fila("opencode").otras.map((x) => x.cuenta?.id), ["casa"]);
  assert.equal(p.fila("opencode").cuenta.id, "opencode");
});

test("sumar un proveedor es agregar una entrada en PROVEEDORES_USO: nombre, límite de adentro y «no informa» salen de ahí", () => {
  const nuevo = [susc("nuevo", [], { ventanas: undefined, grupos: [{ id: "chico", nombre: "Chico", ventanas: [w("7d", 100)] }, { id: "todo", nombre: "Todo", ventanas: [w("7d", 14)] }] })];
  PROVEEDORES_USO.nuevo = { marca: "Nuevo", adentro: ["chico"], noInforma: true };
  try {
    const p = panel(nuevo);
    assert.deepEqual([p.tira[1]!.nombre, cifraTira(p.tira[1]!)], ["Nuevo", "14 %"]);
    assert.deepEqual(p.fila("nuevo").adentro.map((x) => x.nombre), ["Chico"]);
    assert.equal(panel([susc("nuevo", [])]).fila("nuevo").corto.texto, t("susc.noInforma"));
  } finally {
    delete PROVEEDORES_USO.nuevo;
  }
});
