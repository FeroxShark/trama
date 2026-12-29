// El bloque «Calientes» (src/barra/calientes-logica.ts): qué chats entran, en qué orden, que ninguno se repite en la lista de abajo y que
// los workers de cada isla son los de su líder. Datos inventados; sin reloj de verdad.
import { test } from "node:test";
import assert from "node:assert/strict";
import { calientesDe, estadoCaliente, entradasCalientes, proximoEnIrse, quedan, sinCalientes, sinSueltos, sueltosCalientes, workersRecorribles } from "../src/barra/calientes-logica.ts";
import { armarArbol, filasVisibles } from "../src/barra/arbol.ts";
import { aRiel, filtrarArbol } from "../src/barra/riel-logica.ts";
import { calorLider, proximoVencimiento } from "../src/barra/activas.ts";
import { fichasBandeja } from "../src/barra/bandeja-proyectos-logica.ts";
import { fichasRiel, filtrarResumen, proyectoAbierto } from "../src/barra/riel-lista-logica.ts";
import type { Hilo, Lider } from "../src/datos/contrato.ts";

const AHORA = 2_000_000_000;
const MIN = 60;

const L = (id: string, p: Partial<Lider> = {}): Lider => ({
  id,
  nombre: `chat-${id}`,
  proyecto: "atlas",
  titulo: "Opus 5.5",
  actividad: AHORA - 12 * MIN,
  creado: AHORA - 5 * 3600,
  cache_ttl_s: 3600,
  cache_vence: null,
  origen: "app",
  pid: 1,
  vivo: true,
  ocupado: false,
  modelo: "claude-opus-5-5",
  effort: null,
  ...p,
});

const W = (id: string, jefe: Lider, estado: Hilo["estado"], inicio = AHORA - MIN): Hilo => ({
  id,
  jefe: jefe.nombre,
  jefe_id: jefe.id,
  proyecto: jefe.proyecto,
  tarea: id,
  estado,
  inicio,
  modelo: "claude-opus-5-5",
  effort: "medium",
  origen: "jefe",
  sigue_de: null,
  en_cola: false,
  duracion_s: null,
  puesto: null,
  rama: null,
  commits: 0,
  decision: null,
  decision_nada: null,
  resultado: null,
  archivado: false,
  leer: false,
  cache_ttl_s: null,
  cache_vence: null,
  cache_frio: null,
  cache_modelo: null,
});

const arbolDe = (lideres: Lider[], hilos: Hilo[] = []) => aRiel(armarArbol(hilos, { lideres, ahora: AHORA }));
const ids = (a: ReturnType<typeof calientesDe>) => a.map((c) => c.lider.id);

test("entra quien espera, quien corre y quien tiene el caché tibio; el resto no", () => {
  const lideres = [
    L("espera", { espera: { motivo: "listo", desde: AHORA - 60 } }),
    L("corre", { ocupado: true }),
    L("tibia", { cache_vence: AHORA + 30 * MIN }),
    L("fria", { cache_vence: AHORA - 1 }),
    L("sinDato", { cache_vence: null }),
  ];
  const out = calientesDe(arbolDe(lideres).carpetas, AHORA);
  assert.deepEqual(new Set(ids(out)), new Set(["espera", "corre", "tibia"]));
  assert.deepEqual(Object.fromEntries(out.map((c) => [c.lider.id, c.estado])), { espera: "listo", corre: "corre", tibia: "tibia" });
});

test("los seis estados mezclados salen por urgencia; adentro de los tres primeros, el que está así hace más va primero", () => {
  const ms = (min: number) => (AHORA - min * MIN) * 1000;
  const lideres = [
    L("tibia", { cache_vence: AHORA + 12 * MIN }),
    L("fondo", { sigueSolo: { que: "fondo" }, espera: { motivo: "listo", desde: ms(90) } }),
    L("hora2", { sigueSolo: { que: "hora", cuando: ms(-300) } }),
    L("hora1", { sigueSolo: { que: "hora", cuando: ms(-20) } }),
    L("corre", { ocupado: true }),
    L("listo2", { espera: { motivo: "listo", desde: ms(2) } }),
    L("listo1", { espera: { motivo: "listo", desde: ms(50) } }),
    L("corto2", { espera: { motivo: "corto", desde: ms(3) } }),
    L("corto1", { espera: { motivo: "corto", desde: ms(40) }, sigueSolo: { que: "fondo" } }),
    L("pide2", { espera: { motivo: "pide", desde: ms(1) }, ocupado: true }),
    L("pide1", { espera: { motivo: "pregunta", desde: ms(8) } }),
    L("reciente", { modelo: "gemini-4-neon", actividad: AHORA - 4 * MIN }),
  ];
  const out = calientesDe(arbolDe(lideres).carpetas, AHORA);
  assert.deepEqual(ids(out), ["pide1", "pide2", "corto1", "corto2", "listo1", "listo2", "corre", "hora1", "hora2", "fondo", "tibia", "reciente"]);
  assert.deepEqual(out.map((c) => c.estado), ["espera", "espera", "corto", "corto", "listo", "listo", "corre", "sigue", "sigue", "sigue", "tibia", "reciente"]);
});

test("terminó con un worker en marcha no es «Terminó»: corre; una pregunta o un corte mandan igual", () => {
  const con = (motivo: NonNullable<Lider["espera"]>["motivo"], mas: Partial<Lider> = {}) => estadoCaliente(L("a", { espera: { motivo, desde: 1 }, ...mas }), 1, AHORA);
  assert.deepEqual([con("pide"), con("pregunta"), con("corto"), con("listo"), con("listo", { sigueSolo: { que: "fondo" } })], ["espera", "espera", "corto", "corre", "corre"]);
});

test("al abrir uno que terminó pasa a tibio; una pregunta vista y sin contestar lo sigue diciendo mientras esté caliente", () => {
  const tibia = { cache_vence: AHORA + 10 * MIN };
  assert.equal(estadoCaliente(L("a", { ...tibia, espera: { motivo: "listo", desde: 1 } }), 0, AHORA), "listo");
  assert.equal(estadoCaliente(L("a", tibia), 0, AHORA), "tibia");
  assert.equal(estadoCaliente(L("a", { ...tibia, pide: true }), 0, AHORA), "espera");
  assert.equal(estadoCaliente(L("a", { pide: true }), 0, AHORA), null, "fría, la avisa el encabezado de su proyecto");
  assert.equal(estadoCaliente(L("a", { pide: true, ocupado: true }), 0, AHORA), "corre", "la contestó escribiendo: ya responde");
});

test("orden: los que esperan, después los que corren, después los tibios con el que se enfría antes primero", () => {
  const lideres = [
    L("t2", { cache_vence: AHORA + 55 * MIN }),
    L("c1", { ocupado: true, actividad: AHORA - 5 * MIN }),
    L("t1", { cache_vence: AHORA + 12 * MIN }),
    L("e1", { espera: { motivo: "pide", desde: AHORA - 3 * MIN } }),
    L("e0", { espera: { motivo: "pregunta", desde: AHORA - 9 * MIN } }),
    L("c2", { ocupado: true, actividad: AHORA - MIN }),
  ];
  assert.deepEqual(ids(calientesDe(arbolDe(lideres).carpetas, AHORA)), ["e0", "e1", "c2", "c1", "t1", "t2"]);
});

test("empate: orden estable por id", () => {
  const lideres = [L("b", { cache_vence: AHORA + 5 * MIN }), L("a", { cache_vence: AHORA + 5 * MIN })];
  assert.deepEqual(ids(calientesDe(arbolDe(lideres).carpetas, AHORA)), ["a", "b"]);
});

test("estadoCaliente: lo que pide gana a corre y corre gana a tibia; sin proceso no espera", () => {
  const tibia = { cache_vence: AHORA + 10 * MIN };
  assert.equal(estadoCaliente(L("a", { ...tibia, espera: { motivo: "pregunta", desde: 1 } }), 2, AHORA), "espera");
  assert.equal(estadoCaliente(L("a", { ...tibia, espera: { motivo: "pide", desde: 1 }, ocupado: true }), 0, AHORA), "espera", "un permiso frena el turno por la mitad");
  assert.equal(estadoCaliente(L("a", { ...tibia, espera: { motivo: "pregunta", desde: 1 }, ocupado: true }), 0, AHORA), "corre");
  assert.equal(estadoCaliente(L("a", { ...tibia, subagentes: 1 }), 0, AHORA), "corre");
  assert.equal(estadoCaliente(L("a", tibia), 1, AHORA), "corre");
  assert.equal(estadoCaliente(L("a", tibia), 0, AHORA), "tibia");
  assert.equal(estadoCaliente(L("a", { ...tibia, caido: "cerro", vivo: false }), 0, AHORA), null);
  assert.equal(estadoCaliente(L("a", { ...tibia, caido: "murio", vivo: false, ocupado: true }), 0, AHORA), null);
});

test("sin vencimiento, las cuatro vistas cuentan la actividad de los últimos 60 minutos", () => {
  for (const modelo of ["gemini-4-neon-xhigh", "agy:gemini-3.5-pro", "codex:gpt-6.2-sol", "opencode:opencode/deepseek-v4.1-flash-free", "dsh:x", "ollama:local"]) {
    const l = L("x", { modelo, actividad: AHORA - 4 * MIN, cache_vence: null });
    const arbol = arbolDe([l]);
    const [ficha] = fichasRiel(arbol.carpetas, { resueltos: new Set(), integrar: new Set() });
    const vista = { manual: undefined, seleccion: null, buscando: false, filtroProy: null, ver: null };
    for (const minutos of [4, 59, 60, 61]) {
      const ahora = l.actividad + minutos * MIN;
      const reciente = minutos < 60;
      assert.equal(estadoCaliente(l, 0, ahora), reciente ? "reciente" : null, modelo);
      assert.equal(calorLider(l, 0, ahora), reciente ? 3 : null, modelo);
      assert.equal(proximoVencimiento([l], ahora), reciente ? l.actividad + 60 * MIN : null, modelo);
      assert.equal(fichasBandeja(arbol, { ahora })[0].estado, reciente ? "reciente" : "quieto", modelo);
      assert.equal(proyectoAbierto(ficha, arbol.carpetas[0], { ...vista, ahora }), reciente, modelo);
    }
    const caido = { ...l, caido: "cerro" as const };
    assert.equal(estadoCaliente(caido, 0, AHORA), null);
    assert.equal(proximoVencimiento([caido], AHORA), null);
    assert.equal(estadoCaliente({ ...l, ocupado: true }, 0, AHORA), "corre");
    assert.equal(estadoCaliente({ ...l, espera: { motivo: "listo", desde: 1 } }, 0, AHORA), "listo");
    assert.equal(estadoCaliente({ ...l, actividad: AHORA - 61 * MIN, cache_vence: AHORA + MIN }, 0, AHORA), null);
  }
});

test("recientes y tibios se mezclan por hora de salida y el reloj pasa al próximo vencimiento", () => {
  const lideres = [
    L("t2", { cache_vence: AHORA + 58 * MIN }),
    L("r", { modelo: "gemini-4-neon", actividad: AHORA - 4 * MIN }),
    L("t1", { cache_vence: AHORA + 12 * MIN }),
  ];
  const { carpetas } = arbolDe(lideres);
  assert.deepEqual(ids(calientesDe(carpetas, AHORA)), ["t1", "r", "t2"]);
  assert.equal(proximoVencimiento(lideres, AHORA), AHORA + 12 * MIN);
  assert.equal(proximoVencimiento(lideres, AHORA + 12 * MIN), AHORA + 56 * MIN);
  assert.deepEqual(ids(calientesDe(carpetas, AHORA + 56 * MIN)), ["t2"]);
});

test("un caché que vence justo ahora ya no es tibio", () => {
  assert.equal(estadoCaliente(L("a", { cache_vence: AHORA }), 0, AHORA), null);
});

test("sin chats calientes no hay nada: el bloque no se dibuja", () => {
  assert.deepEqual(calientesDe(arbolDe([]).carpetas, AHORA), []);
  assert.deepEqual(calientesDe(arbolDe([L("f", { cache_vence: AHORA - MIN })]).carpetas, AHORA), []);
});

test("cada isla trae los workers de su líder, y sólo de él", () => {
  const a = L("a", { cache_vence: AHORA + 20 * MIN });
  const b = L("b", { cache_vence: AHORA + 40 * MIN });
  const hilos = [W("a1", a, "trabajando", AHORA - 2 * MIN), W("a2", a, "trabajando"), W("a3", a, "listo", AHORA - 90 * MIN), W("b1", b, "trabajando")];
  const out = calientesDe(arbolDe([a, b], hilos).carpetas, AHORA);
  const de = (id: string) => out.find((c) => c.lider.id === id)!;
  // Con workers corriendo, el chat corre; el terminado hace rato queda plegado y no entra al bloque.
  assert.equal(de("a").estado, "corre");
  assert.deepEqual(de("a").workers.map(({ h }) => h.id).sort(), ["a1", "a2"]);
  assert.deepEqual(de("b").workers.map(({ h }) => h.id), ["b1"]);
});

test("el que terminó se ve cinco minutos y se va solo, aunque el más viejo de su tanda siga hace horas", () => {
  const a = L("a", { cache_vence: AHORA + 20 * MIN });
  const hecho = (id: string, hace: number) => ({ ...W(id, a, "listo", AHORA - 100 * MIN), duracion_s: 100 * MIN - hace });
  const hilos = [W("largo", a, "trabajando", AHORA - 140 * MIN), hecho("recien", 2 * MIN), hecho("viejo", 7 * MIN)];
  const { carpetas } = arbolDe([a], hilos);
  const ve = (ahora: number) => calientesDe(carpetas, ahora)[0]!.workers.map(({ h }) => h.id).sort();
  assert.deepEqual(ve(AHORA), ["largo", "recien"]);
  const seVa = proximoEnIrse(carpetas, AHORA)!;
  assert.equal(seVa, AHORA + 3 * MIN + 1);
  assert.deepEqual(ve(seVa), ["largo"]);
  assert.equal(proximoEnIrse(carpetas, seVa), null);
});

test("ningún chat se repite abajo: la lista no trae los que están en Calientes", () => {
  const a = L("a", { cache_vence: AHORA + 20 * MIN });
  const frio = L("frio");
  const espera = L("espera", { espera: { motivo: "listo", desde: AHORA - MIN }, proyecto: "cauce" });
  const hilos = [W("a1", a, "trabajando"), W("f1", frio, "listo", AHORA - 3 * 3600)];
  const arbol = arbolDe([a, frio, espera], hilos);
  const cal = calientesDe(arbol.carpetas, AHORA);
  assert.deepEqual(new Set(ids(cal)), new Set(["a", "espera"]));
  const abajo = sinCalientes(arbol, cal);
  const quedan = abajo.carpetas.flatMap((c) => [...c.ramas, ...c.espera, ...c.dormidos]).flatMap((r) => (r.lider ? [r.lider.id] : []));
  assert.deepEqual(quedan, ["frio"]);
  // Sus workers tampoco se repiten abajo (van dentro de la isla).
  assert.deepEqual(filasVisibles(abajo, () => true, false).map(({ h }) => h.id), ["f1"]);
  // El árbol de entrada no se toca.
  assert.equal(arbol.carpetas.flatMap((c) => c.ramas).some((r) => r.lider?.id === "a"), true);
  assert.equal(sinCalientes(arbol, []), arbol);
});

test("respeta el filtro de proyecto de la bandeja y los contadores de estado", () => {
  const a = L("a", { proyecto: "atlas", cache_vence: AHORA + 20 * MIN });
  const c = L("c", { proyecto: "cauce", cache_vence: AHORA + 30 * MIN });
  // Un worker viejo en cada uno fija su carpeta (un chat sin workers cae en la del home).
  const arbol = arbolDe([a, c], [W("a0", a, "listo", AHORA - 3 * 3600), W("c0", c, "listo", AHORA - 3 * 3600)]);
  assert.deepEqual(ids(calientesDe(filtrarArbol(arbol, "cauce").carpetas, AHORA)), ["c"]);
  assert.deepEqual(ids(calientesDe(filtrarArbol(arbol, null).carpetas, AHORA)).sort(), ["a", "c"]);
  // Filtrando por «te necesita» sólo quedan los que esperan.
  const e = L("e", { proyecto: "atlas", espera: { motivo: "pregunta", desde: AHORA - MIN } });
  const solo = filtrarResumen(arbolDe([a, e], [W("a0", a, "listo", AHORA - 3 * 3600)]), "necesita", { resueltos: new Set(), integrar: new Set() });
  assert.deepEqual(ids(calientesDe(solo.carpetas, AHORA)), ["e"]);
});

test("el teclado recorre los workers de las islas desplegadas, en el orden en que se ven", () => {
  const a = L("a", { actividad: AHORA - 5 * MIN, ocupado: true });
  const b = L("b", { actividad: AHORA - MIN, ocupado: true });
  const hilos = [W("a1", a, "trabajando"), W("b1", b, "trabajando"), W("b2", b, "trabajando", AHORA - 2 * MIN)];
  const cal = calientesDe(arbolDe([a, b], hilos).carpetas, AHORA);
  assert.deepEqual(ids(cal), ["b", "a"]);
  assert.deepEqual(workersRecorribles(cal, new Set()).map(({ h }) => h.id), ["b1", "b2", "a1"]);
  assert.deepEqual(workersRecorribles(cal, new Set(["b"])).map(({ h }) => h.id), ["a1"]);
});

// Un chat sin líder (lo lanzó el dueño a mano): `origen: "app"` y sin jefe.
const S = (id: string, estado: Hilo["estado"], proyecto = "atlas", inicio = AHORA - MIN): Hilo => ({ ...W(id, L("x"), estado, inicio), jefe: "", jefe_id: null, origen: "app", proyecto });

test("los chats sueltos suben a Calientes: los de «decidir» (el que espera hace más, primero) y después los que corren (el último en arrancar, primero)", () => {
  const hilos = [
    S("s2", "decision", "cauce", AHORA - 5 * MIN),
    S("s1", "decision", "atlas", AHORA - 20 * MIN),
    S("c1", "trabajando", "atlas", AHORA - 9 * MIN),
    S("c2", "trabajando", "cauce", AHORA - 2 * MIN),
    { ...S("cola", "trabajando"), en_cola: true },
    S("ok", "listo", "atlas", AHORA - 3 * 3600),
  ];
  const arbol = arbolDe([], hilos);
  const sueltos = sueltosCalientes(arbol.carpetas);
  assert.deepEqual(sueltos.map((x) => [x.item.h.id, x.proyecto, x.estado]), [["s1", "atlas", "espera"], ["s2", "cauce", "espera"], ["c2", "cauce", "corre"], ["c1", "atlas", "corre"]]);
  // Lo ya contestado o visto (`resueltos`) no cuenta, como en la píldora «Te necesita».
  assert.deepEqual(sueltosCalientes(arbol.carpetas, new Set(["s1"])).map((x) => x.item.h.id), ["s2", "c2", "c1"]);
  // Y no se repiten abajo: el que corre ya no está en «Anteriores»; el que espera turno y el terminado sí.
  const abajo = sinSueltos(arbol, sueltos);
  const quedan = filasVisibles(abajo, () => true, false).map(({ h }) => h.id);
  assert.deepEqual(quedan.sort(), ["cola", "ok"]);
  assert.equal(sinSueltos(arbol, []), arbol);
  // El teclado los recorre después de los workers de las islas.
  assert.deepEqual(workersRecorribles([], new Set(), sueltos).map(({ h }) => h.id), ["s1", "s2", "c2", "c1"]);
});

test("un worker que decide bajo un líder no es un chat suelto", () => {
  const a = L("a");
  const arbol = arbolDe([a], [W("a1", a, "decision")]);
  assert.deepEqual(sueltosCalientes(arbol.carpetas), []);
});

test("quedan: horas y minutos enteros", () => {
  assert.deepEqual(quedan(55 * MIN + 59), { h: 0, m: 55 });
  assert.deepEqual(quedan(65 * MIN), { h: 1, m: 5 });
  assert.deepEqual(quedan(30), { h: 0, m: 0 });
  assert.deepEqual(quedan(-5), { h: 0, m: 0 });
});

test("los workers sin líder van juntos después del último tibio, primero los que esperan", () => {
  const espera = L("e", { actividad: AHORA - 3 * MIN, pide: true, espera: { motivo: "pide", desde: (AHORA - 5 * MIN) * 1000 }, cache_vence: AHORA + 50 * MIN });
  const corre = L("r", { actividad: AHORA - 30, ocupado: true, cache_vence: AHORA + 40 * MIN });
  const tibio = L("t", { actividad: AHORA - 20 * MIN, cache_vence: AHORA + 20 * MIN });
  const tibio2 = L("u", { actividad: AHORA - 30 * MIN, cache_vence: AHORA + 5 * MIN });
  const hilos = [S("s1", "decision", "cauce", AHORA - 20 * MIN), S("s2", "trabajando", "atlas", AHORA - 2 * MIN)];
  const arbol = arbolDe([espera, corre, tibio, tibio2], hilos);
  const cal = calientesDe(arbol.carpetas, AHORA);
  const sueltos = sueltosCalientes(arbol.carpetas);
  const orden = entradasCalientes(cal, sueltos);
  assert.deepEqual(orden.map((e) => (e.tipo === "lider" ? e.c.lider.id : e.x.item.h.id)), ["e", "r", "u", "t", "s1", "s2"]);
});

test("el teclado recorre los workers en el orden en que se ve el bloque: los sueltos van después de los workers de cada líder", () => {
  const r = L("r", { actividad: AHORA - 30, ocupado: true });
  const hilos = [W("r1", r, "trabajando"), S("s1", "decision", "cauce", AHORA - 20 * MIN), S("s2", "trabajando", "atlas", AHORA - 2 * MIN)];
  const arbol = arbolDe([r], hilos);
  const cal = calientesDe(arbol.carpetas, AHORA);
  const sueltos = sueltosCalientes(arbol.carpetas);
  assert.deepEqual(workersRecorribles(cal, new Set(), sueltos).map(({ h }) => h.id), ["r1", "s1", "s2"]);
  // Plegados los workers del líder, sólo quedan los sueltos, igual en su orden.
  assert.deepEqual(workersRecorribles(cal, new Set(["r"]), sueltos).map(({ h }) => h.id), ["s1", "s2"]);
});

test("el worker remoto queda con su líder local y el de SSH sin jefe queda aparte, aunque compartan proyecto", () => {
  const lider = L("local");
  const remoto = { ...W("pc:w", lider, "trabajando"), maquina: "pc", jefe_maquina: "laptop" };
  const ssh = { ...W("ssh", lider, "trabajando"), jefe_id: "", jefe: "" };
  const arbol = arbolDe([lider], [ssh, remoto]);
  const cal = calientesDe(arbol.carpetas, AHORA);
  const sueltos = sueltosCalientes(arbol.carpetas);
  assert.deepEqual(cal.map(c => [c.lider.id, c.workers.map(it => it.h.id)]), [["local", ["pc:w"]]]);
  assert.deepEqual(sueltos.map(x => x.item.h.id), ["ssh"]);
  assert.deepEqual(workersRecorribles(cal, new Set(), sueltos).map(it => it.h.id), ["pc:w", "ssh"]);
  assert.deepEqual(filasVisibles(sinSueltos(sinCalientes(arbol, cal), sueltos), () => true, false), []);
});
