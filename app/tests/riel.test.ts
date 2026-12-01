// La barra con riel (rediseño 0.4, dirección B): marcas del riel, filtros, "Ver N más", resaltado, tiempos y cupos. Datos inventados.
import { test } from "node:test";
import assert from "node:assert/strict";
import { armarArbol, type Arbol, type Carpeta, type Item, type Rama } from "../src/barra/arbol.ts";
import { aRiel, actualizarOrdenProyectos, atencionCarpeta, carpetaViva, enMarcha, filtrarArbol, hilosArbol, hilosCarpeta, itemsRiel, ordenAtencion, partirResalte, QUIETOS_VISTA, quietosDe, filasCarpeta, segunLista } from "../src/barra/riel-logica.ts";
import { ORDEN0, reordenar } from "../src/barra/orden.ts";
import { arosEnContexto, arosVisibles, bloquesMotores, cuentasClaude, elegirContextoCupo, estadoAnillo, limitesRiel, lineasCuentas, lineasModelos, marcaAnillo, masApretados, nivelCupo, proveedorDeModelo, vueltaDe } from "../src/barra/cupos-riel-logica.ts";
import { normalizarAros } from "../src/barra/cupos-aros.ts";
import { PALETA_RIEL, tonoRiel } from "../src/barra/logo-logica.ts";
import { pintorHace } from "../src/tiempo.ts";
import { cambiarIdioma } from "../src/i18n/index.ts";
import type { Estado, Hilo, Lider } from "../src/datos/contrato.ts";
import type { FilaSusc } from "../src/datos/cuentas.ts";

const AHORA = 2_000_000_000;
let n = 0;

const hilo = (p: Partial<Hilo> & { proyecto: string; estado: Estado }): Hilo => ({
  id: `20261003-100000-${10000 + n++}`,
  tarea: "Tarea inventada",
  modelo: "claude-opus-5-5",
  effort: "medium",
  origen: "jefe",
  jefe: null,
  jefe_id: null,
  sigue_de: null,
  en_cola: false,
  inicio: AHORA - 600,
  duracion_s: p.estado === "trabajando" ? null : 300,
  puesto: "1",
  rama: null,
  commits: 0,
  decision: null,
  decision_nada: null,
  resultado: null,
  archivado: null,
  leer: false,
  cache_ttl_s: null,
  cache_vence: null,
  cache_frio: null,
  cache_modelo: null,
  ...p,
});

const lider = (id: string, proyecto: string, extra: Partial<Lider> = {}): Lider => ({
  id,
  nombre: `lider-${id}`,
  proyecto,
  titulo: "",
  actividad: AHORA - 60,
  creado: AHORA - 3600,
  cache_ttl_s: 3600,
  cache_vence: AHORA + 1800,
  origen: "app",
  pid: 4242,
  vivo: true,
  ocupado: false,
  modelo: "claude-opus-5-5",
  effort: "high",
  ...extra,
});

const item = (h: Hilo): Item => ({ h, estado: h.estado }) as Item;
const rama = (clave: string, l: Lider | null, vivas: Item[] = [], viejas: Item[] = []): Rama => ({ clave, tipo: l ? "lider" : "sueltas", lider: l, vivas, viejas }) as Rama;
const carpeta = (proyecto: string, ramas: Rama[], espera: Rama[] = [], dormidos: Rama[] = []): Carpeta => ({ proyecto, ramas, espera, dormidos, cuenta: ramas.length }) as Carpeta;
const arbol = (carpetas: Carpeta[], cerrados: Item[] = []): Arbol => ({ activas: [], carpetas, cerrados, lideres: new Map(), aCargo: new Set() }) as unknown as Arbol;

test("aRiel: lo que falló o pide algo no se pliega bajo su líder; lo terminado sigue plegado", () => {
  const fallo = item(hilo({ proyecto: "atlas", estado: "murio" }));
  const listo = item(hilo({ proyecto: "atlas", estado: "listo" }));
  const a = aRiel(arbol([carpeta("atlas", [rama("l", lider("l", "atlas"), [], [fallo, listo])])]));
  const r = a.carpetas[0].ramas[0];
  assert.deepEqual(r.vivas.map((x) => x.h.id), [fallo.h.id]);
  assert.deepEqual(r.viejas.map((x) => x.h.id), [listo.h.id]);
});

test("aRiel: lo ya resuelto se queda plegado", () => {
  const fallo = item(hilo({ proyecto: "atlas", estado: "murio" }));
  const a = aRiel(arbol([carpeta("atlas", [rama("l", lider("l", "atlas"), [], [fallo])])]), new Set([fallo.h.id]));
  assert.equal(a.carpetas[0].ramas[0].vivas.length, 0);
});

test("atencionCarpeta: falló gana a pide; un líder que espera pide; nada, null", () => {
  const fallo = item(hilo({ proyecto: "p", estado: "murio" }));
  const pide = item(hilo({ proyecto: "p", estado: "decision" }));
  assert.equal(atencionCarpeta(carpeta("p", [rama("a", null, [pide, fallo])])), "fallo");
  assert.equal(atencionCarpeta(carpeta("p", [rama("a", null, [pide])])), "decision");
  assert.equal(atencionCarpeta(carpeta("p", [rama("a", lider("a", "p", { espera: { motivo: "listo", desde: AHORA } } as Partial<Lider>))])), "decision");
  assert.equal(atencionCarpeta(carpeta("p", [rama("a", lider("a", "p"))])), null);
});

test("carpetaViva: un líder respondiendo o un worker en marcha", () => {
  assert.equal(carpetaViva(carpeta("p", [rama("a", lider("a", "p", { ocupado: true }))])), true);
  assert.equal(carpetaViva(carpeta("p", [rama("a", null, [item(hilo({ proyecto: "p", estado: "trabajando" }))])])), true);
  assert.equal(carpetaViva(carpeta("p", [rama("a", lider("a", "p"))])), false);
});

test("itemsRiel: buscando se apagan los que no traen resultados, no se van", () => {
  const base = [carpeta("atlas", []), carpeta("cauce", [])];
  assert.deepEqual(itemsRiel(base, null).map((x) => x.apagado), [false, false]);
  const r = itemsRiel(base, new Set(["cauce"]), undefined, ["faro"]);
  assert.deepEqual(r.map((x) => [x.proyecto, x.apagado]), [["atlas", true], ["cauce", false], ["faro", true]]);
});

test("filtrarArbol: por proyecto deja el suyo y sus cerrados", () => {
  const cerrado = item(hilo({ proyecto: "cauce", estado: "archivado" }));
  const otro = item(hilo({ proyecto: "atlas", estado: "archivado" }));
  const a = arbol([carpeta("atlas", []), carpeta("cauce", [])], [cerrado, otro]);
  const f = filtrarArbol(a, { proyecto: "cauce", ver: null });
  assert.deepEqual(f.carpetas.map((c) => c.proyecto), ["cauce"]);
  assert.deepEqual(f.cerrados.map((x) => x.h.id), [cerrado.h.id]);
  assert.equal(filtrarArbol(a, { proyecto: null, ver: null }), a);
});

test("filtrarArbol: por atención deja sólo lo que la pide, y su líder", () => {
  const fallo = item(hilo({ proyecto: "p", estado: "murio" }));
  const corre = item(hilo({ proyecto: "p", estado: "trabajando" }));
  const a = arbol([carpeta("p", [rama("a", lider("a", "p"), [corre, fallo])]), carpeta("q", [rama("b", lider("b", "q"), [corre])])]);
  const f = filtrarArbol(a, { proyecto: null, ver: "fallo" });
  assert.deepEqual(f.carpetas.map((c) => c.proyecto), ["p"]);
  assert.deepEqual(f.carpetas[0].ramas[0].vivas.map((x) => x.h.id), [fallo.h.id]);
  assert.equal(f.cerrados.length, 0);
  // Un líder que espera vale por "decision" aunque no traiga workers que la pidan.
  const b = arbol([carpeta("p", [rama("a", lider("a", "p", { espera: { motivo: "listo", desde: AHORA } } as Partial<Lider>))])]);
  assert.equal(filtrarArbol(b, { proyecto: null, ver: "decision" }).carpetas.length, 1);
  assert.equal(filtrarArbol(b, { proyecto: null, ver: "fallo" }).carpetas.length, 0);
});

test("hilos: cuenta líderes y workers, plegados o no", () => {
  const c = carpeta("p", [rama("a", lider("a", "p"), [item(hilo({ proyecto: "p", estado: "trabajando" }))], [item(hilo({ proyecto: "p", estado: "listo" }))])], [rama("b", lider("b", "p"))]);
  assert.equal(hilosCarpeta(c), 4);
  assert.equal(hilosArbol(arbol([c, carpeta("q", [])])), 4);
});

test("quietosDe: de a dos y el resto detrás de Ver N más", () => {
  const quietos = ["a", "b", "c", "d"].map((k) => rama(k, lider(k, "p")));
  const c = carpeta("p", [], quietos.slice(0, 3), quietos.slice(3));
  const plegado = quietosDe(c, false);
  assert.equal(plegado.ver.length, QUIETOS_VISTA);
  assert.equal(plegado.resto, 2);
  assert.deepEqual(plegado.ver.map((x) => x.tipo), ["espera", "espera"]);
  const abierto = quietosDe(c, true);
  assert.equal(abierto.resto, 0);
  assert.deepEqual(abierto.ver.map((x) => x.tipo), ["espera", "espera", "espera", "dormidos"]);
});

test("filasCarpeta: en Recientes, lo visible de un proyecto va por fecha aunque esté quieto; a mano o A-Z, como antes", () => {
  const activa = rama("a", lider("a", "p", { nombre: "Zeta" }));
  const suelta = rama("s", null);
  const quietos = ["q1", "q2", "q3"].map((k) => rama(k, lider(k, "p", { nombre: k })));
  const c = carpeta("p", [activa, suelta], quietos);
  const recientes = { lideres: new Map([["a", 10], ["q1", 30], ["q2", 20], ["q3", 40]]), carpetas: new Map() };
  const ids = (r: ReturnType<typeof filasCarpeta>) => r.filas.map((f) => f.r.lider?.id ?? f.r.clave);
  const reciente = filasCarpeta(c, false, { carpetas: [], lideres: {} }, recientes);
  assert.deepEqual(ids(reciente), ["q1", "q2", "a", "s"]);
  assert.equal(reciente.resto, 1);
  assert.equal(reciente.filas.find((f) => f.r.lider?.id === "q1")?.tipo, "espera");
  const comoAntes = ["a", "s", "q1", "q2"];
  assert.deepEqual(ids(filasCarpeta(c, false, { carpetas: [], lideres: {}, modo: "az" }, recientes)), comoAntes);
  assert.deepEqual(ids(filasCarpeta(c, false, { carpetas: [], lideres: { p: ["q2", "a"] } }, recientes)), comoAntes);
  assert.deepEqual(ids(filasCarpeta(c, false)), comoAntes);
});

test("ordenAtencion, actualizarOrdenProyectos y segunLista: lo que pide atención primero; congelada preserva salvo si el usuario reordenó", () => {
  const nada = carpeta("nada", []);
  const otra = carpeta("otra", []);
  const pide = carpeta("pide", [rama("a", null, [item(hilo({ proyecto: "pide", estado: "decision" }))])]);
  const lista = ordenAtencion([nada, pide]);
  assert.deepEqual(lista, ["pide", "nada"]);
  const nueva = carpeta("nueva", []);
  assert.deepEqual(segunLista([nueva, nada, pide], lista).map((c) => c.proyecto), ["pide", "nada", "nueva"]);

  // Congelada sin cambio de orden manual: conserva la foto anterior aunque llegue atención nueva en segundo plano.
  const inicial = actualizarOrdenProyectos([], [nada, otra], false, ORDEN0, ORDEN0);
  assert.deepEqual(inicial, ["nada", "otra"]);
  const congelado = actualizarOrdenProyectos(inicial, [nada, pide, otra], true, ORDEN0, ORDEN0);
  assert.deepEqual(congelado, ["nada", "otra"]);

  // Congelada pero con cambio de orden del usuario (arrastrar o Subir/Bajar dentro de .lista): actualiza la foto de inmediato.
  const orden = reordenar(ORDEN0, null, inicial, "otra", "nada", true)!;
  const reordenado = actualizarOrdenProyectos(inicial, [otra, nada], true, ORDEN0, orden);
  assert.deepEqual(reordenado, ["otra", "nada"]);
  assert.deepEqual(segunLista([otra, nada], reordenado).map((c) => c.proyecto), ["otra", "nada"]);
});

test("reordenar líderes no adelanta un proyecto que falló con la lista congelada", () => {
  const atlas = carpeta("atlas", [rama("a1", lider("a1", "atlas")), rama("a2", lider("a2", "atlas"))]);
  const brote = carpeta("brote", [rama("s", null, [item(hilo({ proyecto: "brote", estado: "murio" }))])]);
  const inicial = ["atlas", "brote"];
  const nuevo = reordenar(ORDEN0, "atlas", ["a1", "a2"], "a2", "a1", true)!;
  const desdeDisco = { ...nuevo, carpetas: [...nuevo.carpetas], modo: "recientes" as const, prioridad: true };

  assert.deepEqual(actualizarOrdenProyectos(inicial, [atlas, brote], true, ORDEN0, nuevo), inicial);
  assert.deepEqual(actualizarOrdenProyectos(inicial, [atlas, brote], true, nuevo, desdeDisco), inicial);
  assert.deepEqual(actualizarOrdenProyectos(inicial, [atlas, brote], false, nuevo, nuevo), ["brote", "atlas"]);
  assert.deepEqual(actualizarOrdenProyectos(inicial, [atlas, brote], true, nuevo, { ...nuevo, modo: "az" }), ["brote", "atlas"]);
  assert.deepEqual(actualizarOrdenProyectos(inicial, [atlas, brote], true, { ...nuevo, prioridad: false }, nuevo), ["brote", "atlas"]);
});

test("partirResalte: sin mayúsculas ni tildes, y varias veces", () => {
  assert.deepEqual(partirResalte("Sin nada", ""), [{ t: "Sin nada", m: false }]);
  assert.deepEqual(partirResalte("Medios de PÁGO", "pago"), [
    { t: "Medios de ", m: false },
    { t: "PÁGO", m: true },
  ]);
  assert.deepEqual(partirResalte("pago, repago", "pago").filter((x) => x.m).map((x) => x.t), ["pago", "pago"]);
  assert.deepEqual(partirResalte("Nada de eso", "pago"), [{ t: "Nada de eso", m: false }]);
});

test("armarArbol sinActivas: los líderes calientes se quedan en su carpeta, sin grupo aparte", () => {
  const l = lider("l", "atlas", { ocupado: true });
  const a = armarArbol([], { lideres: [l], prioridad: { lideres: new Map([["l", 0]]), carpetas: new Set(["atlas"]) }, sinActivas: true, ahora: AHORA } as unknown as Parameters<typeof armarArbol>[1]);
  assert.equal(a.activas.length, 0);
  assert.ok(a.carpetas.some((c) => c.ramas.some((r) => r.lider?.id === "l")));
});

test("pintorHace: la columna del tiempo dice hace cuánto, y desde la semana la fecha", () => {
  cambiarIdioma("es");
  const t = (d: number) => pintorHace(AHORA - d)(AHORA).texto;
  assert.equal(t(10), "hace <1 m");
  assert.equal(t(4 * 60), "hace 4 m");
  assert.equal(t(3 * 3600), "hace 3 h");
  assert.equal(t(30 * 3600), "ayer");
  assert.equal(t(4 * 86400), "hace 4 d");
  assert.doesNotMatch(t(9 * 86400), /hace/);
  cambiarIdioma("en");
  assert.equal(t(30 * 3600), "yesterday");
  cambiarIdioma("es");
});

test("tonoRiel: siempre el mismo tono para un nombre, de la paleta", () => {
  assert.equal(tonoRiel("Atlas"), tonoRiel("atlas"));
  assert.ok((PALETA_RIEL as readonly string[]).includes(tonoRiel("cauce")));
});

const fila = (id: string, proveedor: string, extra: Partial<FilaSusc["s"]> = {}, corto = id): FilaSusc => ({ s: { id, nombre: id, proveedor, cuenta: id, ts: AHORA, ...extra }, nombre: id, corto, proveedor, primera: true, cuenta: true });

test("cuentasClaude: la que está en uso primero; sin preferida, la de siempre", () => {
  const uso = { ts: AHORA, five_hour: { pct: 42, resets_at: AHORA + 60 }, seven_day: { pct: 81, resets_at: AHORA + 600 } };
  const otra = fila("trabajo", "claude", { ventanas: [{ id: "5h", etiqueta: "5 h", pct: 5, vuelve: AHORA + 100 }, { id: "7d", etiqueta: "semana", pct: 40, vuelve: AHORA + 900 }] } as unknown as Partial<FilaSusc["s"]>, "Trabajo");
  const sin = cuentasClaude(uso, [otra], "Personal", null);
  assert.deepEqual(sin.map((c) => [c.nombre, c.enUso]), [["Personal", true], ["Trabajo", false]]);
  assert.equal(sin[0].h5.pct, 42);
  const lista = { version: 1, cuentas: [{ id: "trabajo", proveedor: "claude", preferida: true }] } as unknown as Parameters<typeof cuentasClaude>[3];
  assert.equal(cuentasClaude(uso, [otra], "Personal", lista)[0].nombre, "Trabajo");
});

test("lineasCuentas: las otras, con lo más lleno; lo agotado dice cuándo vuelve (y si empatan en 100%, el reinicio más lejano)", () => {
  const base = { ts: AHORA, id: "x" };
  const ls = lineasCuentas([
    { ...base, id: "a", nombre: "Personal", enUso: true, h5: { pct: 1, hasta: 0 }, sem: { pct: 1, hasta: 0 } },
    { ...base, id: "b", nombre: "Trabajo", enUso: false, h5: { pct: 5, hasta: 0 }, sem: { pct: 40, hasta: 0 } },
    { ...base, id: "c", nombre: "Estudio", enUso: false, h5: { pct: 100, hasta: AHORA + 60 }, sem: { pct: 58, hasta: 0 } },
    { ...base, id: "d", nombre: "Nueva", enUso: false, h5: { pct: null, hasta: 0 }, sem: { pct: null, hasta: 0 } },
    { ...base, id: "e", nombre: "Ambas", enUso: false, h5: { pct: 100, hasta: AHORA + 7200 }, sem: { pct: 100, hasta: AHORA + 4 * 86400 } },
  ]);
  assert.deepEqual(ls.map((l) => [l.nombre, l.pct, l.estado]), [["Trabajo", 40, "ok"], ["Estudio", 100, "lleno"], ["Nueva", null, "sin"], ["Ambas", 100, "lleno"]]);
  assert.equal(ls[1].vuelve, AHORA + 60);
  assert.equal(ls[3].vuelve, AHORA + 4 * 86400);
  assert.deepEqual(ls[0].cuenta, { proveedor: "claude", id: "b" });
});

test("bloquesMotores: sin Claude, un bloque por suscripción y una línea por cuenta sin grupos", () => {
  const bs = bloquesMotores([fila("trabajo", "claude"), fila("sub-x", "chatgpt", { ventanas: [] }, "ChatGPT")], AHORA);
  assert.deepEqual(bs.map((b) => [b.proveedor, b.titulo, b.lineas.map((l) => l.nombre)]), [["chatgpt", "sub-x", ["ChatGPT"]]]);
  assert.deepEqual(bs[0].lineas[0].cuenta, { proveedor: "chatgpt", id: "sub-x" });
});

test("bloquesMotores: Google agrupa sus modelos; «Claude y GPT por Google» agotado vuelve y los demás dicen cuándo vuelven", () => {
  cambiarIdioma("es");
  const google = fila("google", "google", {
    grupos: [
      { id: "gemini", nombre: "Gemini", ventanas: [{ id: "5h", pct: 6, vuelve: AHORA + 600 }, { id: "7d", pct: 5, vuelve: AHORA + 9000 }] },
      { id: "claude-gpt", nombre: "x", ventanas: [{ id: "5h", pct: 0, vuelve: null, deshabilitada: true }, { id: "7d", pct: 100, vuelve: AHORA + 7200 }] },
      { id: "gemini-4-argon", nombre: "x", ventanas: [{ id: "7d", pct: 0, vuelve: AHORA + 9000 }] },
    ],
  });
  const [b] = bloquesMotores([{ ...google, nombre: "Google AI Pro" }], AHORA);
  assert.equal(b.titulo, "Google AI Pro");
  assert.deepEqual(b.lineas.map((l) => l.nombre), ["Gemini", "Claude y GPT por Google", "Argon"]);
  assert.deepEqual(b.lineas.map((l) => l.estado), ["ok", "lleno", "ok"]);
  assert.equal(b.lineas[1].vuelve, AHORA + 7200);
  // Cuándo vuelve: lo de la ventana más usada; con 0 % usado no se dice nada.
  assert.equal(b.lineas[0].cuando, AHORA + 600);
  assert.equal(b.lineas[2].cuando, null);
});

test("bloquesMotores: los gratis de OpenCode (pedidos sin tope) son «gratis, sin límite conocido»; con tope, un porcentaje", () => {
  const libre = fila("casa", "opencode", { ventanas: [{ id: "5h", pct: null, vuelve: null, pedidos: 37 }] }, "Casa");
  const go = fila("go", "opencode", { ventanas: [{ id: "5h", pct: 24, vuelve: AHORA + 600, pedidos: 290, tope: 1200 }] }, "Go");
  const [b] = bloquesMotores([libre, go], AHORA);
  assert.equal(b.titulo, "OpenCode");
  assert.equal(b.lineas[0].gratis, true);
  assert.equal(b.lineas[0].pedidos, 37);
  assert.equal(b.lineas[1].gratis, undefined);
  assert.equal(b.lineas[1].pct, 24);
});

test("nivelCupo: ámbar desde 80 %, rojo sólo sin cupo", () => {
  assert.deepEqual([null, 0, 79, 80, 99, 100].map(nivelCupo), [undefined, undefined, undefined, "ambar", "ambar", "rojo"]);
});

test("vueltaDe: la ventana más usada; sin uso o sin hora, nada", () => {
  assert.equal(vueltaDe([{ id: "5h", pct: 10, vuelve: 100 }, { id: "7d", pct: 40, vuelve: 900 }]), 900);
  assert.equal(vueltaDe([{ id: "5h", pct: 0, vuelve: 100 }]), null);
  assert.equal(vueltaDe([{ id: "5h", pct: 30, vuelve: null }]), null);
  assert.equal(vueltaDe([{ id: "5h", pct: 90, vuelve: 100, deshabilitada: true }, { id: "7d", pct: 5, vuelve: 700 }]), 700);
});

test("enMarcha: cuenta líderes que responden y workers corriendo; lo que está en cola, trabado o terminado, no", () => {
  const trab = item(hilo({ proyecto: "atlas", estado: "trabajando" }));
  const cola = item(hilo({ proyecto: "atlas", estado: "trabajando", en_cola: true }));
  const trabado = item(hilo({ proyecto: "atlas", estado: "colgado" }));
  const listo = item(hilo({ proyecto: "atlas", estado: "listo" }));
  const responde = { ...lider("l", "atlas"), ocupado: true };
  assert.equal(enMarcha(carpeta("atlas", [rama("l", responde, [trab, cola, trabado], [listo])])), 2);
  assert.equal(enMarcha(carpeta("atlas", [rama("l", lider("l", "atlas"), [cola], [listo])])), 0);
  assert.equal(enMarcha(carpeta("atlas", [rama("l", { ...responde, caido: "murio" }, [])])), 0);
});

test("retirados: el riel no tiene entrada del retirado con reemplazo, y filtrar por el reemplazo trae también sus cerrados", () => {
  const reemplazos = new Map([["hilos", "trama"]]);
  const viejo = hilo({ proyecto: "hilos", estado: "trabajando", origen: "app" });
  const cerrado = hilo({ proyecto: "hilos", estado: "integrado", origen: "app" });
  const a = armarArbol([viejo, cerrado], { lideres: [], reemplazos, ahora: AHORA });
  assert.deepEqual(itemsRiel(a.carpetas, null).map((x) => x.proyecto), ["trama"]);
  assert.equal(filtrarArbol(a, { proyecto: "trama", ver: null }).cerrados.length, a.cerrados.length);
  assert.equal(filtrarArbol(a, { proyecto: "trama", ver: null }).cerrados.length, 1);
});


test("estadoAnillo: ok, ámbar desde 80 o ritmo adelantado en sem, rojo en 100 y marquita esperada en sem", () => {
  const ahoraS = Math.floor(AHORA / 1000);
  const semanaS = 7 * 24 * 3600;
  assert.deepEqual(estadoAnillo({ pct: null, hasta: 0 }, ahoraS, false), { nivel: "ok", esperado: null, seAcabaEn: null });
  assert.deepEqual(estadoAnillo({ pct: 34, hasta: ahoraS + 7200 }, ahoraS, false), { nivel: "ok", esperado: null, seAcabaEn: null });
  assert.deepEqual(estadoAnillo({ pct: 80, hasta: ahoraS + 7200 }, ahoraS, false), { nivel: "ambar", esperado: null, seAcabaEn: null });
  assert.deepEqual(estadoAnillo({ pct: 100, hasta: ahoraS + 7200 }, ahoraS, false), { nivel: "rojo", esperado: null, seAcabaEn: null });

  const vuelveEncima = ahoraS + (3 * 24 + 5) * 3600;
  const estEncima = estadoAnillo({ pct: 61, hasta: vuelveEncima }, ahoraS, true);
  assert.equal(estEncima.nivel, "ambar");
  assert.ok(estEncima.esperado !== null && Math.abs(estEncima.esperado - 91 / 168) < 1e-6);
  assert.ok(estEncima.seAcabaEn !== null && estEncima.seAcabaEn < vuelveEncima - ahoraS);

  const vuelveBien = ahoraS + Math.round(0.25 * semanaS);
  const estBien = estadoAnillo({ pct: 70, hasta: vuelveBien }, ahoraS, true);
  assert.equal(estBien.nivel, "ok");
  assert.equal(estBien.seAcabaEn, null);
  assert.ok(estBien.esperado !== null && Math.abs(estBien.esperado - 0.75) < 1e-6);

  const vuelveSobrado = ahoraS + 10 * 3600;
  const estBajo = estadoAnillo({ pct: 85, hasta: vuelveSobrado }, ahoraS, true);
  assert.equal(estBajo.nivel, "ambar");
  assert.equal(estBajo.seAcabaEn, null);

  assert.equal(estadoAnillo({ pct: 100, hasta: vuelveSobrado }, ahoraS, true).nivel, "rojo");

  assert.deepEqual(marcaAnillo(0.5, 19.5), { x1: 24, y1: 40, x2: 24, y2: 47 });
  assert.deepEqual(marcaAnillo(0.25, 19.5), { x1: 40, y1: 24, x2: 47, y2: 24 });
});

// --- Los aros del costado: los dos límites más apretados de todas las suscripciones ---

const usoClaude = (extra: Record<string, unknown> = {}) => ({ ts: AHORA, five_hour: { pct: 10, resets_at: AHORA + 3600 }, seven_day: { pct: 20, resets_at: AHORA + 5 * 86400 }, ...extra }) as Parameters<typeof limitesRiel>[0] & Parameters<typeof cuentasClaude>[0];
const limitesDe = (uso: ReturnType<typeof usoClaude>, filas: FilaSusc[] = []) => limitesRiel(uso, cuentasClaude(uso, filas, "Claude", null), filas);
const claves = (ls: { clave: string }[]) => ls.map((l) => l.clave);

test("aros: sólo Claude conectado son sus dos ventanas, 5 h y semana, como siempre", () => {
  cambiarIdioma("es");
  const ls = limitesDe(usoClaude());
  assert.deepEqual(claves(arosVisibles(ls, "auto")), ["claude:claude:7d", "claude:claude:5h"]);
  assert.deepEqual(arosVisibles(ls, "auto").map((l) => [l.quien, l.ventana]), [["Claude", "sem"], ["Claude", "5 h"]]);
});

test("aros: con Claude, Codex y Google salen los dos más usados de todos, no siempre los de Claude", () => {
  cambiarIdioma("es");
  const codex = { ...fila("chatgpt", "chatgpt", { ventanas: [{ id: "5h", pct: 70, vuelve: AHORA + 600 }, { id: "7d", pct: 35, vuelve: AHORA + 86400 }] }, "ChatGPT"), nombre: "ChatGPT" };
  const google = fila("google", "google", { grupos: [{ id: "gemini", nombre: "Gemini", ventanas: [{ id: "5h", pct: 6, vuelve: AHORA + 600 }, { id: "7d", pct: 88, vuelve: AHORA + 86400 }] }] }, "Google AI Pro");
  const ls = limitesDe(usoClaude(), [codex, google]);
  const aros = arosVisibles(ls, "auto");
  assert.deepEqual(aros.map((l) => [l.quien, l.ventana, l.v.pct]), [["Gemini", "sem", 88], ["Codex", "5 h", 70]]);
  assert.equal(aros[1].nombre, "ChatGPT · Codex · 5 horas");
  assert.equal(aros[0].semanal, true);
});

test("aros: Fable agotado va primero aunque otra ventana tenga el mismo porcentaje; empate, el que vuelve más tarde", () => {
  cambiarIdioma("es");
  const uso = usoClaude({ por_modelo: [{ modelo: "Fable", pct: 100, resets_at: AHORA + 2 * 86400 }], seven_day: { pct: 100, resets_at: AHORA + 4 * 86400 } });
  const aros = arosVisibles(limitesDe(uso), "auto");
  assert.deepEqual(aros.map((l) => [l.quien, l.ventana]), [["Claude", "sem"], ["Fable", "sem"]]);
  assert.equal(aros[1].nombre, "Claude Fable · Semana");
  // Con 90 % en dos ventanas, gana la que vuelve más tarde.
  const empate = masApretados([
    { clave: "a", proveedor: "x", nombre: "a", quien: "a", ventana: "5 h", v: { pct: 90, hasta: AHORA + 100 }, semanal: false, ts: 0 },
    { clave: "b", proveedor: "x", nombre: "b", quien: "b", ventana: "sem", v: { pct: 90, hasta: AHORA + 900 }, semanal: true, ts: 0 },
  ]);
  assert.deepEqual(claves(empate), ["b", "a"]);
});

test("aros: sin dato no entra, lo que no rige no es un límite, y un grupo marcado cuenta como agotado", () => {
  cambiarIdioma("es");
  const google = fila("google", "google", {
    grupos: [
      { id: "claude-gpt", nombre: "x", ventanas: [{ id: "5h", pct: 0, vuelve: null, deshabilitada: true }, { id: "7d", pct: null, vuelve: null }] },
      { id: "gemini", nombre: "Gemini", ventanas: [], agotado: AHORA + 600 },
    ],
  }, "Google AI Pro");
  const ls = limitesDe(usoClaude({ five_hour: null }), [google]);
  assert.ok(!ls.some((l) => l.clave.includes("claude-gpt:5h")), "la ventana que no rige no es un límite");
  const aros = arosVisibles(ls, "auto");
  assert.equal(aros[0].quien, "Gemini");
  assert.equal(aros[0].v.pct, 100);
  assert.ok(aros.every((l) => l.v.pct !== null));
});

test("aros: nada conectado deja los dos de Claude con «—» (el riel no cambia de forma)", () => {
  const ls = limitesDe(usoClaude({ five_hour: null, seven_day: null }));
  assert.deepEqual(claves(arosVisibles(ls, "auto")), ["claude:claude:5h", "claude:claude:7d"]);
  assert.ok(arosVisibles(ls, "auto").every((l) => l.v.pct === null));
});

test("aros fijados: salen en el orden fijado, uno sin dato se ve igual, y si ya no existen ninguno vuelve el automático", () => {
  const uso = usoClaude({ seven_day: null, por_modelo: [{ modelo: "Fable", pct: 40, resets_at: AHORA + 86400 }] });
  const ls = limitesDe(uso);
  assert.deepEqual(claves(arosVisibles(ls, ["claude:modelo:Fable", "claude:claude:7d", "claude:claude:5h", "otro"])), ["claude:modelo:Fable", "claude:claude:7d", "claude:claude:5h"]);
  assert.deepEqual(claves(arosVisibles(ls, ["ya-no-existe"])), claves(arosVisibles(ls, "auto")));
});

test("normalizarAros: lo raro es automático; sin repetidos y a lo sumo tres", () => {
  assert.equal(normalizarAros(null), "auto");
  assert.equal(normalizarAros("x"), "auto");
  assert.equal(normalizarAros([]), "auto");
  assert.equal(normalizarAros([1, "", {}]), "auto");
  assert.deepEqual(normalizarAros(["a", "a", "b", "c", "d"]), ["a", "b", "c"]);
});

test("bloquesMotores: una fila por ventana (5 h y semana de Codex) con cuándo vuelve; lo que no rige dice que no aplica", () => {
  cambiarIdioma("es");
  const codex = fila("chatgpt", "chatgpt", { ventanas: [{ id: "5h", pct: 42, vuelve: AHORA + 600 }, { id: "7d", pct: 18, vuelve: AHORA + 86400 }] }, "ChatGPT");
  const google = fila("google", "google", { grupos: [{ id: "claude-gpt", nombre: "x", ventanas: [{ id: "5h", pct: 0, vuelve: null, deshabilitada: true }, { id: "7d", pct: 100, vuelve: AHORA + 7200 }] }] });
  const bs = bloquesMotores([codex, google], AHORA);
  assert.deepEqual(bs[0].lineas[0].ventanas?.map((v) => [v.nombre, v.pct, v.hasta]), [["5 horas", 42, AHORA + 600], ["Semana", 18, AHORA + 86400]]);
  assert.deepEqual(bs[1].lineas[0].ventanas?.map((v) => [v.nombre, v.pct, v.noAplica]), [["5 horas", null, true], ["Semana", 100, undefined]]);
  // Los gratis sin tope no tienen ventanas que dibujar: siguen diciendo su palabra.
  const libre = fila("casa", "opencode", { ventanas: [{ id: "5h", pct: null, vuelve: null, pedidos: 37 }] }, "Casa");
  assert.equal(bloquesMotores([libre], AHORA)[0].lineas[0].ventanas, undefined);
});

test("lineasModelos: cada modelo de Claude con su ventana semanal; agotado dice cuándo vuelve", () => {
  cambiarIdioma("es");
  const ls = lineasModelos({ por_modelo: [{ modelo: "Fable", pct: 100, resets_at: AHORA + 3600 }, { modelo: "Claude Opus", pct: 12, resets_at: null }] });
  assert.deepEqual(ls.map((l) => [l.nombre, l.pct, l.estado, l.vuelve]), [["Fable", 100, "lleno", AHORA + 3600], ["Opus", 12, "ok", null]]);
  assert.deepEqual(ls[0].ventanas, [{ clave: "7d", nombre: "Semana", pct: 100, hasta: AHORA + 3600 }]);
  assert.deepEqual(lineasModelos(null), []);
});

// --- Cupo en contexto en el riel ---

test("proveedorDeModelo: mapea Claude, Google (incluidos · por Google), ChatGPT/Codex y OpenCode", () => {
  assert.equal(proveedorDeModelo("claude-sonnet-5-5"), "claude");
  assert.equal(proveedorDeModelo("Sonnet 5.5"), "claude");
  assert.equal(proveedorDeModelo("claude-fable-5-1"), "claude");
  assert.equal(proveedorDeModelo("gemini-4-hydrogen-high"), "google");
  assert.equal(proveedorDeModelo("Gemini Hydrogen"), "google");
  assert.equal(proveedorDeModelo("agy:claude-opus-5-5"), "google");
  assert.equal(proveedorDeModelo("Claude Opus 5.5 · por Google"), "google");
  assert.equal(proveedorDeModelo("GPT-OSS 120B · por Google"), "google");
  assert.equal(proveedorDeModelo("codex:gpt-6.1-sol"), "chatgpt");
  assert.equal(proveedorDeModelo("GPT-6.1 Sol · OpenAI"), "chatgpt");
  assert.equal(proveedorDeModelo("opencode:opencode/big-pickle"), "opencode");
  assert.equal(proveedorDeModelo("opencode:opencode/deepseek-v4.1-flash-free"), "opencode");
  assert.equal(proveedorDeModelo("ollama:qwen3"), null);
  assert.equal(proveedorDeModelo("dsh:deepseek/deepseek-v4-flash"), null);
});

test("elegirContextoCupo: líder seleccionado, worker seleccionado y último uso sin selección", () => {
  const lSonnet = lider("l1", "atlas", { modelo: "claude-sonnet-5-5", actividad: AHORA - 100 });
  const lCodex = lider("l2", "atlas", { modelo: "codex:gpt-6.1-sol", actividad: AHORA - 20 });
  const wGemini = hilo({ proyecto: "atlas", estado: "trabajando", modelo: "gemini-4-hydrogen-high", inicio: AHORA - 50 });
  const wCodex = hilo({ proyecto: "atlas", estado: "trabajando", modelo: "codex:gpt-6-sol-high", inicio: AHORA - 5 });

  // 1. Líder seleccionado gana sobre último worker más reciente.
  assert.equal(elegirContextoCupo({ liderActivo: lSonnet, lideres: [lSonnet, lCodex], workers: [wCodex] }).proveedor, "claude");
  // 2. Worker seleccionado gana sobre último turno.
  assert.equal(elegirContextoCupo({ workerActivo: wGemini, lideres: [lCodex], workers: [wGemini, wCodex] }).proveedor, "google");
  // 3. Sin selección: el último turno o worker que arrancó.
  assert.equal(elegirContextoCupo({ lideres: [lSonnet], workers: [wCodex] }).proveedor, "chatgpt");
  assert.equal(elegirContextoCupo({ lideres: [lCodex], workers: [wGemini] }).proveedor, "chatgpt");
  // Sin datos: respaldo Claude.
  assert.equal(elegirContextoCupo({}).proveedor, "claude");
});

test("arosEnContexto: cada proveedor muestra sus ventanas reales (hasta AROS_MAX) y OpenCode gratis queda sin anillos", () => {
  cambiarIdioma("es");
  const uso = usoClaude({
    five_hour: { pct: 15, resets_at: AHORA + 3600 },
    seven_day: { pct: 40, resets_at: AHORA + 5 * 86400 },
    por_modelo: [
      { modelo: "Fable", pct: 91, resets_at: AHORA + 2 * 86400 },
      { modelo: "Opus", pct: 24, resets_at: AHORA + 2 * 86400 },
    ],
  });
  const google = fila("google", "google", {
    grupos: [
      { id: "gemini", nombre: "Gemini", ventanas: [{ id: "5h", pct: 6, vuelve: AHORA + 600 }, { id: "7d", pct: 5, vuelve: AHORA + 86400 }] },
      { id: "gemini-4-hydrogen", nombre: "Gemini Hydrogen", ventanas: [{ id: "5h", pct: 88, vuelve: AHORA + 1800 }] },
      { id: "claude-gpt", nombre: "Claude y GPT por Google", ventanas: [{ id: "7d", pct: 100, vuelve: AHORA + 86400 }] },
    ],
  }, "Google AI Pro");
  const codex = { ...fila("chatgpt", "chatgpt", { ventanas: [{ id: "5h", pct: 42, vuelve: AHORA + 600 }, { id: "7d", pct: 18, vuelve: AHORA + 86400 }] }, "ChatGPT"), nombre: "ChatGPT" };
  const ocLibre = fila("opencode", "opencode", { ventanas: [{ id: "5h", pct: null, vuelve: null, pedidos: 12 }] }, "OpenCode");
  const filas = [google, codex, ocLibre];
  const cuentas = cuentasClaude(uso, filas, "Claude", null);

  // Líder Sonnet → Claude (5 h, semana, y por_modelo respetando AROS_MAX = 3).
  const resClaude = arosEnContexto(uso, cuentas, filas, { liderActivo: lider("l1", "atlas", { modelo: "claude-sonnet-5-5" }) });
  assert.equal(resClaude.proveedor, "claude");
  assert.equal(resClaude.sinLimites, false);
  assert.deepEqual(claves(resClaude.aros), ["claude:claude:5h", "claude:claude:7d", "claude:modelo:Fable"]);

  // Worker Gemini Hydrogen → Google (5 h y semana de Gemini + Hydrogen 5 h, tope 3).
  const resGoogle = arosEnContexto(uso, cuentas, filas, { workerActivo: hilo({ proyecto: "atlas", estado: "trabajando", modelo: "gemini-4-hydrogen-high" }) });
  assert.equal(resGoogle.proveedor, "google");
  assert.equal(resGoogle.sinLimites, false);
  assert.deepEqual(claves(resGoogle.aros), ["google:gemini:5h", "google:gemini:7d", "google:gemini-4-hydrogen:5h"]);

  // Sin selección con último uso Codex → ChatGPT (5 h y semana).
  const resCodex = arosEnContexto(uso, cuentas, filas, {
    lideres: [lider("l1", "atlas", { modelo: "claude-sonnet-5-5", actividad: AHORA - 100 })],
    workers: [hilo({ proyecto: "atlas", estado: "trabajando", modelo: "codex:gpt-6.1-sol", inicio: AHORA - 10 })],
  });
  assert.equal(resCodex.proveedor, "chatgpt");
  assert.equal(resCodex.sinLimites, false);
  assert.deepEqual(claves(resCodex.aros), ["chatgpt::5h", "chatgpt::7d"]);

  // OpenCode gratis → sin anillos (sinLimites: true).
  const resOc = arosEnContexto(uso, cuentas, filas, { liderActivo: lider("l3", "atlas", { modelo: "opencode:opencode/big-pickle" }) });
  assert.equal(resOc.proveedor, "opencode");
  assert.equal(resOc.sinLimites, true);
  assert.deepEqual(resOc.aros, []);

  // Preferencia manual fijada en Ajustes sigue respetándose.
  const resFijo = arosEnContexto(uso, cuentas, filas, { workerActivo: hilo({ proyecto: "atlas", estado: "trabajando", modelo: "gemini-4-hydrogen-high" }) }, ["chatgpt::7d"]);
  assert.equal(resFijo.proveedor, "chatgpt");
  assert.deepEqual(claves(resFijo.aros), ["chatgpt::7d"]);
});
