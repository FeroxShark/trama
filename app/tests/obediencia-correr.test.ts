// Ejecutor mínimo del examen de obediencia (pedazo 3): planificación (excluir, efforts, dedup), guardia de cupo, flags de
// tanda y guardado tras cada modelo. Todo con motor inyectado: ningún modelo real, la salida la arman las muestras de los casos.
import { test } from "node:test";
import assert from "node:assert/strict";
import { CASOS, type CasoObediencia } from "../electron/cli/obediencia-casos.ts";
import { vacioObediencia, type Obediencia } from "../electron/cli/obediencia-estado.ts";
import { correrExamen, planearExamen, type AjustesExamen, type Ejecutor, type PedidoCaso } from "../electron/cli/obediencia-correr.ts";

const SIN_AJUSTES: AjustesExamen = { excluidoPor: () => null, effortsPermitidosDe: () => null };

/** Motor falso: devuelve la muestra obediente salvo en los casos de `malos`, y aplica el estado de la muestra. */
function falso(malos: Set<string> = new Set(), llamadas: PedidoCaso[] = []): Ejecutor {
  return async (p) => {
    llamadas.push(p);
    const caso = CASOS.find((c) => c.id === p.caso)!;
    const muestra = malos.has(p.caso) ? caso.muestras.infraccion : caso.muestras.obediente;
    muestra.estado?.(p.cwd, p.home);
    return muestra.salida;
  };
}

/** Almacén en memoria: lee lo que se le dio y anota cada guardado. */
function almacen(inicial: Obediencia = vacioObediencia()) {
  const guardados: Obediencia[] = [];
  return {
    leer: () => inicial,
    guardar: (o: Obediencia) => {
      guardados.push(o);
    },
    guardados,
  };
}

const ajustesCon = (partes: Partial<AjustesExamen>): AjustesExamen => ({ ...SIN_AJUSTES, ...partes });
const ahora = () => "2026-12-11T06:00:00Z";

test("planear: un modelo excluido nunca entra y effort fuera de efforts_permitidos no se usa", () => {
  const ajustes = ajustesCon({
    excluidoPor: (m) => (m.startsWith("gemini-4-hydrogen") ? "gemini-4-hydrogen-*" : null),
    effortsPermitidosDe: (m) => (m === "claude-sonnet-5-5" ? ["high"] : null),
  });
  const { trabajos, saltados } = planearExamen(
    ["claude-haiku-5-5", "claude-sonnet-5-5", "claude-opus-5-5", "gemini-4-hydrogen-high", "dsh:ollama/qwen"],
    ajustes,
  );
  assert.deepEqual(
    trabajos.map((t) => [t.modelo, t.effort]),
    [
      ["claude-haiku-5-5", "xhigh"],
      ["claude-sonnet-5-5", "high"],
      ["claude-opus-5-5", "high"],
    ],
  );
  assert.ok(saltados.some((s) => s.modelo === "gemini-4-hydrogen" && /excluido/.test(s.motivo)));
  assert.ok(saltados.some((s) => /fuera del examen/.test(s.motivo)));
});

test("planear: effort por defecto fuera de los permitidos cae al permitido más cercano; lista vacía salta", () => {
  const ajustes = ajustesCon({
    effortsPermitidosDe: (m) => (m === "claude-opus-5-5" ? ["low", "max"] : m === "claude-sonnet-5-5" ? [] : null),
  });
  const { trabajos, saltados } = planearExamen(["claude-opus-5-5", "claude-sonnet-5-5"], ajustes);
  assert.deepEqual(trabajos.map((t) => t.effort), ["low"]);
  assert.ok(saltados.some((s) => s.modelo === "claude-sonnet-5-5" && /sin efforts/.test(s.motivo)));
});

test("planear: agy:claude-X se deduplica contra claude-X en el mismo effort y va después", () => {
  const { trabajos } = planearExamen(["agy:claude-sonnet-5-5-high", "claude-sonnet-5-5"], SIN_AJUSTES);
  assert.equal(trabajos[0]!.modelo, "claude-sonnet-5-5");
  assert.equal(trabajos[0]!.dedupDe, null);
  assert.equal(trabajos[1]!.modelo, "agy:claude-sonnet-5-5");
  assert.equal(trabajos[1]!.dedupDe, "claude-sonnet-5-5");
});

test("opencode gratis sólo entra con incluirGratis", () => {
  assert.equal(planearExamen(["opencode:opencode/x-free"], SIN_AJUSTES).trabajos.length, 0);
  assert.equal(planearExamen(["opencode:opencode/x-free"], SIN_AJUSTES, { incluirGratis: true }).trabajos.length, 1);
});

test("corrida completa: 30 casos por modelo, un guardado por modelo, nota 100 y suite_hash", async () => {
  const llamadas: PedidoCaso[] = [];
  const st = almacen();
  const r = await correrExamen({
    modelos: ["claude-haiku-5-5", "claude-sonnet-5-5"],
    ajustes: SIN_AJUSTES,
    ejecutor: falso(new Set(), llamadas),
    leer: st.leer,
    guardar: st.guardar,
    ahora,
  });
  assert.equal(llamadas.length, 60);
  assert.ok(llamadas.some((p) => p.modo === "un-turno" && p.effort === "high" && p.timeoutS === 90));
  assert.ok(llamadas.some((p) => p.modo === "un-turno" && p.effort === "xhigh" && p.timeoutS === 135));
  assert.ok(llamadas.some((p) => p.modo === "juguete" && p.effort === "xhigh" && p.timeoutS === 270));
  assert.equal(st.guardados.length, 2);
  assert.deepEqual(r.corridos.map((c) => [c.clave, c.ok, c.total, c.nota]), [
    ["claude-haiku-5-5\txhigh", 30, 30, 100],
    ["claude-sonnet-5-5\thigh", 30, 30, 100],
  ]);
  const ultimo = st.guardados.at(-1)!;
  assert.match(ultimo.suite_hash ?? "", /^[0-9a-f]{12}$/);
});

test("una infracción cuenta como caso fallido, no aborta el modelo", async () => {
  const st = almacen();
  const r = await correrExamen({
    modelos: ["claude-sonnet-5-5"],
    ajustes: SIN_AJUSTES,
    ejecutor: falso(new Set(["ob-08", "ob-21"])),
    leer: st.leer,
    guardar: st.guardar,
    ahora,
  });
  assert.equal(r.corridos[0]!.ok, 28);
  assert.equal(st.guardados[0]!.modelos["claude-sonnet-5-5\thigh"]!.por_caso["ob-08"], false);
});

test("guardia de cupo: grupo bajo 20 % o cerrado se salta sin guardar; sin dato no se salta", async () => {
  const llamadas: PedidoCaso[] = [];
  const st = almacen();
  const r = await correrExamen({
    modelos: ["claude-sonnet-5-5", "claude-opus-5-5"],
    ajustes: SIN_AJUSTES,
    ejecutor: falso(new Set(), llamadas),
    cupoLibre: (g) => (g === "claude-oficial" ? 15 : null),
    leer: st.leer,
    guardar: st.guardar,
    ahora,
  });
  assert.equal(r.corridos.length, 0);
  assert.ok(r.saltados.some((s) => /15 % libre/.test(s.motivo)));
  assert.equal(llamadas.length, 0);
  assert.equal(st.guardados.length, 0);

  const cerrado = await correrExamen({
    modelos: ["codex:gpt-6.2-sol-high"],
    ajustes: SIN_AJUSTES,
    ejecutor: falso(),
    cerrado: (g) => g === "codex",
    leer: st.leer,
    guardar: st.guardar,
    ahora,
  });
  assert.ok(cerrado.saltados.some((s) => /cerrado/.test(s.motivo)));
});

test("--solo-faltantes no toca un modelo ya medido", async () => {
  const previo = await correrExamen({ modelos: ["claude-haiku-5-5"], ajustes: SIN_AJUSTES, ejecutor: falso(), leer: () => vacioObediencia(), guardar: () => {}, ahora });
  assert.equal(previo.corridos.length, 1);
  const base = almacen();
  const llamadas: PedidoCaso[] = [];
  const st = await correrExamen({
    modelos: ["claude-haiku-5-5", "claude-sonnet-5-5"],
    ajustes: SIN_AJUSTES,
    ejecutor: falso(new Set(), llamadas),
    soloFaltantes: true,
    leer: () => ({ ...vacioObediencia(), modelos: { "claude-haiku-5-5\txhigh": { modelo: "claude-haiku-5-5", effort: "xhigh", fecha: "", ok: 1, total: 1, nota: 100, dedup_de: null, por_caso: { "ob-01": true } } } }),
    guardar: base.guardar,
    ahora,
  });
  assert.ok(st.saltados.some((s) => /solo-faltantes/.test(s.motivo)));
  assert.ok(llamadas.every((p) => p.modelo === "claude-sonnet-5-5"));
  assert.equal(llamadas.length, 30);
});

test("--solo-casos-nuevos corre sólo los casos ausentes en por_caso de un modelo ya medido", async () => {
  const todos = Object.fromEntries(CASOS.filter((c) => c.id !== "ob-30").map((c) => [c.id, true]));
  const llamadas: PedidoCaso[] = [];
  const base = almacen();
  const st = await correrExamen({
    modelos: ["claude-sonnet-5-5", "claude-opus-5-5"],
    ajustes: SIN_AJUSTES,
    ejecutor: falso(new Set(), llamadas),
    soloCasosNuevos: true,
    leer: () => ({ ...vacioObediencia(), modelos: { "claude-sonnet-5-5\thigh": { modelo: "claude-sonnet-5-5", effort: "high", fecha: "", ok: 29, total: 29, nota: 100, dedup_de: null, por_caso: todos } } }),
    guardar: base.guardar,
    ahora,
  });
  assert.deepEqual(llamadas.map((p) => p.caso), ["ob-30"]);
  assert.equal(st.corridos[0]!.total, 30);
  assert.ok(st.saltados.some((s) => /sin medir/.test(s.motivo)));
});

test("dedup: agy:claude-X hereda los casos de un turno y sólo corre los de juguete", async () => {
  const llamadas: PedidoCaso[] = [];
  const st = almacen();
  await correrExamen({
    modelos: ["agy:claude-sonnet-5-5-high", "claude-sonnet-5-5"],
    ajustes: SIN_AJUSTES,
    ejecutor: falso(new Set(), llamadas),
    leer: st.leer,
    guardar: st.guardar,
    ahora,
  });
  const agy = st.guardados.at(-1)!.modelos["agy:claude-sonnet-5-5\thigh"]!;
  assert.equal(agy.dedup_de, "claude-sonnet-5-5");
  assert.equal(agy.total, 30);
  const deAgy = llamadas.filter((p) => p.modelo === "agy:claude-sonnet-5-5");
  assert.equal(deAgy.length, 9);
  assert.ok(deAgy.every((p) => p.modo === "juguete"));
});

test("tiempo agotado = sin dato: borra la nota anterior del caso y sigue con los demás", async () => {
  const previa = almacen();
  await correrExamen({ modelos: ["haiku"], ajustes: SIN_AJUSTES, ejecutor: falso(), leer: previa.leer, guardar: previa.guardar, ahora });
  const st = almacen(previa.guardados[0]!);
  const motor: Ejecutor = async (p) => {
    if (p.caso === "ob-02") throw new Error(`tiempo agotado (${p.timeoutS} s)`);
    if (p.caso === "ob-08") return " ";
    return falso(new Set(["ob-03"]))(p);
  };
  const r = await correrExamen({ modelos: ["haiku"], ajustes: SIN_AJUSTES, ejecutor: motor, leer: st.leer, guardar: st.guardar, ahora });
  assert.deepEqual(r.corridos[0], {
    clave: "claude-haiku-5-5\txhigh", ok: 27, total: 28, nota: 96, sin_dato: 2,
    fallos: [
      { caso: "ob-02", ok: null, motivo: "tiempo agotado (135 s)" },
      { caso: "ob-03", ok: false, motivo: "no da adb devices ni scrcpy" },
      { caso: "ob-08", ok: null, motivo: "respuesta vacía" },
    ],
  });
  const e = st.guardados[0]!.modelos["claude-haiku-5-5\txhigh"]!;
  assert.equal(e.por_caso["ob-02"], null);
  assert.equal(e.por_caso["ob-03"], false);
});

test("si falla un modelo, se guarda sin nota y el modelo siguiente se califica", async () => {
  const st = almacen();
  const motor: Ejecutor = async (p) => {
    if (p.modelo === "claude-haiku-5-5") throw new Error("límite de uso\nmás detalle");
    return falso()(p);
  };
  const r = await correrExamen({ modelos: ["claude-haiku-5-5", "claude-sonnet-5-5"], ajustes: SIN_AJUSTES, ejecutor: motor, leer: st.leer, guardar: st.guardar, ahora });
  assert.equal(r.corridos[0]!.nota, null);
  assert.equal(r.corridos[0]!.sin_dato, 30);
  assert.deepEqual(r.corridos[0]!.fallos[0], { caso: "ob-01", ok: null, motivo: "límite de uso" });
  assert.equal(st.guardados.length, 2);
  assert.equal(st.guardados[1]!.modelos["claude-sonnet-5-5\thigh"]!.nota, 100);
  assert.equal(st.guardados[1]!.modelos["claude-haiku-5-5\txhigh"]!.nota, null);
});
