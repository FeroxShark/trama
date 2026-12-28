// La lista del riel (tablero #2964): el modo que se recuerda, el estado en palabras de cada proyecto, el resumen con su filtro y las columnas de uso.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Arbol, Carpeta, Item, Rama } from "../src/barra/arbol.ts";
import { ariaProyecto, modoVisto, CLAVE_MODO, columnasUso, contarResumen, estaDesplegada, fichasRiel, filtrarResumen, grupoDe, guardarModo, leerAperturas, leerModo, paraIntegrar, peorUso, usoPorMotor, verDe, muestraSinLider, proyectoAbierto } from "../src/barra/riel-lista-logica.ts";
import { abiertoEnOtra, limitesRiel, type LimiteRiel } from "../src/barra/cupos-riel-logica.ts";
import type { FilaSusc } from "../src/datos/cuentas.ts";
import type { Estado, Hilo, Lider } from "../src/datos/contrato.ts";

const AHORA = Math.floor(Date.now() / 1000);
let n = 0;
const hilo = (estado: Estado, p: Partial<Hilo> = {}): Hilo =>
  ({ id: `h${n++}`, proyecto: "atlas", tarea: "Tarea inventada", origen: "jefe", estado, en_cola: false, inicio: AHORA - 600, duracion_s: estado === "trabajando" ? null : 300, rama: null, commits: 0, decision: null, ...p }) as Hilo;
const item = (estado: Estado, p: Partial<Hilo> = {}): Item => ({ h: hilo(estado, p), estado });
const lider = (id: string, p: Partial<Lider> = {}): Lider => ({ id, titulo: `lider ${id}`, actividad: AHORA - 60, ocupado: false, ...p }) as Lider;
const rama = (l: Lider | null, vivas: Item[] = [], viejas: Item[] = []): Rama => ({ clave: l?.id ?? "s", tipo: l ? "lider" : "sueltas", lider: l, vivas, viejas }) as Rama;
const carpeta = (proyecto: string, ramas: Rama[]): Carpeta => ({ proyecto, ramas, espera: [], dormidos: [], cuenta: ramas.length }) as Carpeta;
const arbol = (carpetas: Carpeta[]): Arbol => ({ activas: [], carpetas, cerrados: [], lideres: new Map(), aCargo: new Set() }) as unknown as Arbol;

const memoria = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
};

test("el modo del riel se recuerda; sin dato, raro o sin poder leer, ancho", () => {
  const c = memoria();
  assert.equal(leerModo(c), "ancho");
  guardarModo("angosto", c);
  assert.equal(c.getItem(CLAVE_MODO), "angosto");
  assert.equal(leerModo(c), "angosto");
  guardarModo("ancho", c);
  assert.equal(leerModo(c), "ancho");
  c.setItem(CLAVE_MODO, "cualquiera");
  assert.equal(leerModo(c), "ancho");
  const rota = { getItem: () => { throw new Error("no"); }, setItem: () => { throw new Error("no"); } };
  assert.equal(leerModo(rota), "ancho");
  assert.doesNotThrow(() => guardarModo("angosto", rota));
  assert.equal(leerModo(null), "ancho");
});

test("para integrar: una vez por rama, sólo lo terminado con commits y sin cerrar ni seguir trabajando", () => {
  const listo = item("listo", { rama: "pa/a", commits: 2 });
  const viejaDeLaRama = item("listo", { rama: "pa/b", commits: 1, inicio: AHORA - 9000 });
  const ultimaDeLaRama = item("entregado", { rama: "pa/b", commits: 3, inicio: AHORA - 100 });
  const integrada = item("integrado", { rama: "pa/c", commits: 1 });
  const deLaIntegrada = item("listo", { rama: "pa/c", commits: 1 });
  const corriendo = item("trabajando", { rama: "pa/d", commits: 1 });
  const antesDeLaQueCorre = item("listo", { rama: "pa/d", commits: 1, inicio: AHORA - 9000 });
  const sinCommits = item("listo", { rama: "pa/e", commits: 0 });
  const fallo = item("entregado", { rama: "pa/f", commits: 1, fallo: true });
  const c = [carpeta("atlas", [rama(lider("l"), [corriendo], [listo, viejaDeLaRama, ultimaDeLaRama, integrada, deLaIntegrada, antesDeLaQueCorre, sinCommits, fallo])])];
  assert.deepEqual([...paraIntegrar(c)].sort(), [listo.h.id, ultimaDeLaRama.h.id].sort());
  assert.deepEqual([...paraIntegrar(c, [item("integrado", { rama: "pa/a", commits: 2 })])], [ultimaDeLaRama.h.id], "lo integrado vive en Cerrados y también cuenta");
});

const escena = () => {
  const fallo = item("murio", { proyecto: "canto", titulo: "Deploy" });
  const decide = item("decision", { proyecto: "shell", origen: "usuario", decision: "¿Escondo la tira?\nMás detalle" });
  const corre = item("trabajando", { proyecto: "servicios", titulo: "Vigía", inicio: AHORA - 3540 });
  const integra = item("listo", { proyecto: "servicios", rama: "pa/x", commits: 1 });
  const carpetas = [
    carpeta("servicios", [rama(lider("s", { ocupado: true }), [corre], [integra])]),
    carpeta("shell", [rama(null, [decide])]),
    carpeta("canto", [rama(lider("c"), [fallo])]),
    carpeta("quieto", [rama(lider("q", { actividad: AHORA - 90000 }))]),
    carpeta("pregunta", [rama(lider("p", { espera: { motivo: "pregunta", desde: 1 } }))]),
  ];
  return { carpetas, fallo, decide, corre, integra };
};

test("cada proyecto dice su estado: falló antes que pide, pide antes que corre, y lo demás quieto", () => {
  const { carpetas, integra } = escena();
  const fichas = fichasRiel(carpetas, { integrar: paraIntegrar(carpetas) }, { extras: ["sólo-claude"] });
  const de = (p: string) => fichas.find((f) => f.proyecto === p)!;
  assert.deepEqual(fichas.map((f) => [f.proyecto, f.estado]), [["servicios", "corre"], ["shell", "pide"], ["canto", "fallo"], ["quieto", "quieto"], ["pregunta", "pide"], ["sólo-claude", "quieto"]]);
  assert.equal(de("servicios").corriendo, 2, "el líder respondiendo y el worker");
  assert.equal(de("servicios").detalle, "", "con dos corriendo manda la cuenta");
  assert.equal(de("servicios").desde, AHORA - 3540);
  assert.equal(de("servicios").cumple.integrar, true);
  assert.equal(integra.h.proyecto, "servicios");
  assert.equal(de("shell").detalle, "¿Escondo la tira?");
  assert.equal(de("canto").detalle, "Deploy");
  assert.equal(de("pregunta").detalle, "lider p");
  assert.equal(de("quieto").desde, AHORA - 90000);
  assert.deepEqual(["fallo", "pide", "corre", "quieto"].map((e) => grupoDe(e as "fallo")), ["necesita", "necesita", "corriendo", "quieto"]);
});

test("«Te necesita» cuenta lo que pregunta y lo que se cortó; un chat que terminó o que sigue solo no suma", () => {
  const con = (id: string, p: Partial<Lider>) => carpeta(id, [rama(lider(id, p))]);
  const carpetas = [
    con("pide", { espera: { motivo: "pide", desde: 1 }, ocupado: true }),
    con("pregunta", { espera: { motivo: "pregunta", desde: 1 } }),
    con("vista", { pide: true }),
    con("corto", { espera: { motivo: "corto", desde: 1 } }),
    con("listo", { espera: { motivo: "listo", desde: 1 } }),
    con("sigue", { espera: { motivo: "listo", desde: 1 }, sigueSolo: { que: "fondo" } }),
    con("retomo", { espera: { motivo: "corto", desde: 1 }, ocupado: true }),
  ];
  const ctx = { integrar: new Set<string>() };
  assert.equal(contarResumen(carpetas, ctx).necesita, 4);
  assert.deepEqual(filtrarResumen(arbol(carpetas), "necesita", ctx).carpetas.map((c) => c.proyecto), ["pide", "pregunta", "vista", "corto"]);
  assert.deepEqual(fichasRiel(carpetas, ctx).filter((f) => f.estado === "pide").map((f) => f.proyecto), ["pide", "pregunta", "vista", "corto"], "el globito «?» de cada proyecto");
});

test("buscando se apagan los proyectos sin resultados", () => {
  const { carpetas } = escena();
  const fichas = fichasRiel(carpetas, { integrar: new Set() }, { conResultados: new Set(["canto"]) });
  assert.deepEqual(fichas.filter((f) => !f.apagado).map((f) => f.proyecto), ["canto"]);
});

test("el resumen cuenta hilos y cada uno filtra la lista por lo suyo", () => {
  const { carpetas, fallo, decide, corre, integra } = escena();
  const ctx = { integrar: paraIntegrar(carpetas) };
  assert.deepEqual(contarResumen(carpetas, ctx), { necesita: 3, corriendo: 2, integrar: 1 });
  const a = arbol(carpetas);
  const ids = (x: Arbol) => x.carpetas.flatMap((c) => c.ramas.flatMap((r) => [...r.vivas, ...r.viejas].map((i) => i.h.id)));
  const proys = (x: Arbol) => x.carpetas.map((c) => c.proyecto);
  assert.equal(filtrarResumen(a, null, ctx), a);
  const necesita = filtrarResumen(a, "necesita", ctx);
  assert.deepEqual(proys(necesita), ["shell", "canto", "pregunta"]);
  assert.deepEqual(ids(necesita), [decide.h.id, fallo.h.id]);
  const corriendo = filtrarResumen(a, "corriendo", ctx);
  assert.deepEqual(proys(corriendo), ["servicios"]);
  assert.deepEqual(ids(corriendo), [corre.h.id]);
  const integrar = filtrarResumen(a, "integrar", ctx);
  assert.deepEqual(proys(integrar), ["servicios"]);
  assert.deepEqual(ids(integrar), [integra.h.id], "lo terminado sube a la vista");
  assert.equal(integrar.carpetas[0].ramas[0].viejas.length, 0);
});

test("lo ya resuelto no cuenta como que te necesita", () => {
  const { carpetas, fallo } = escena();
  assert.equal(contarResumen(carpetas, { integrar: new Set(), resueltos: new Set([fallo.h.id]) }).necesita, 2);
});

const limite = (clave: string, proveedor: string, quien: string, pct: number | null, semanal: boolean, hasta = AHORA + 3600): LimiteRiel =>
  ({ clave, proveedor, quien, nombre: `${quien} · ${semanal ? "Semana" : "5 horas"}`, ventana: semanal ? "sem" : "5 h", v: { pct, hasta }, semanal, ts: AHORA });
const fila = (id: string, proveedor: string, corto: string): FilaSusc => ({ s: { id, nombre: corto }, nombre: corto, corto, proveedor, primera: true, cuenta: false }) as FilaSusc;

test("el uso: datos para siete renglones con 5 h y semana, incluida la cuenta de Claude en contexto", () => {
  const ls = [
    limite("claude:claude:5h", "claude", "Claude", 45, false),
    limite("claude:claude:7d", "claude", "Claude", 96, true),
    limite("claude:trabajo:5h", "claude", "Trabajo", 5, false),
    limite("claude:trabajo:7d", "claude", "Trabajo", 6, true),
    limite("claude:modelo:Fable", "claude", "Fable", 60, true),
    limite("google:gemini:5h", "google", "Gemini", 12, false),
    limite("google:gemini:7d", "google", "Gemini", 31, true),
    limite("google:argon:5h", "google", "Argon", null, false),
    limite("chatgpt::5h", "chatgpt", "Codex", 0, false),
    limite("chatgpt::7d", "chatgpt", "Codex", 18, true),
    limite("opencode::7d", "opencode", "OpenCode", 100, true),
  ];
  const filas = [fila("google", "google", "Google"), fila("chatgpt", "chatgpt", "ChatGPT"), fila("local", "ollama", "Local")];
  const cols = columnasUso(ls, filas, null, AHORA);
  assert.deepEqual(cols.map((c) => [c.nombre, c.h5?.pct ?? null, c.sem?.pct ?? null, c.sinTope]), [
    ["Claude", 45, 96, false],
    ["Fable", null, 60, false],
    ["Gemini", 12, 31, false],
    ["Argon", null, null, false],
    ["Codex", 0, 18, false],
    ["OpenCode", null, 100, false],
    ["Local", null, null, true],
  ]);
  assert.equal(columnasUso(ls, filas, "trabajo", AHORA)[0].sem?.pct, 6);
  assert.equal(cols[0].sem?.nivel, "ambar");
  assert.equal(cols[3].h5?.pct, null);
  assert.equal(cols[3].sem, null);
  assert.equal(cols[5].sem?.nivel, "rojo");
  assert.equal(peorUso(cols)?.pct, 100);
  assert.equal(peorUso([]), null);
  // Angosto: un renglón por motor (los grupos de un mismo motor se juntan) con el número de su columna principal, la que nombra el logo.
  const motores = usoPorMotor(cols);
  assert.equal(new Set(motores.map((m) => m.proveedor)).size, motores.length);
  assert.equal(motores.flatMap((m) => m.columnas).length, cols.length);
  for (const m of motores) assert.equal(m.peor, peorUso([cols.find((c) => c.proveedor === m.proveedor)!]));
  assert.deepEqual(usoPorMotor([]), []);
});

test("el número de abajo es el de Gemini en el detalle, no el de «Claude y GPT por Google» que comparte su logo", () => {
  const grupo = (id: string, sem: number | null) => ({ id, nombre: id, ventanas: [{ id: "5h", pct: 0, vuelve: null }, { id: "7d", pct: sem, vuelve: AHORA + 86400 }] });
  const google = (gemini: number | null, otros: number) =>
    ({ s: { id: "google", nombre: "Google AI Pro", proveedor: "google", ts: AHORA, grupos: [grupo("gemini", gemini), grupo("claude-gpt", otros)] }, nombre: "Google AI Pro", corto: "Google", proveedor: "google", primera: true, cuenta: true }) as unknown as FilaSusc;
  const motor = (f: FilaSusc) => usoPorMotor(columnasUso(limitesRiel(null, [], [f]), [f], null, AHORA))[0];
  const m = motor(google(95, 100));
  assert.equal(m.peor?.pct, 95);
  assert.equal(m.peor?.nivel, "ambar");
  assert.equal(m.columnas.length, 2);
  assert.equal(motor(google(100, 20)).peor?.nivel, "rojo");
});

test("uso con marca 429 (Codex): las ventanas medidas se muestran en su columna y el 100 va en la que se llenó", () => {
  const vuelve5h = AHORA + 7200;
  const vuelve7d = AHORA + 5 * 86400;
  const susc = (ventanas: { id: string; pct: number | null; vuelve: number | null; deshabilitada?: boolean }[], agotado: number): FilaSusc =>
    ({ s: { id: "chatgpt", nombre: "ChatGPT", proveedor: "chatgpt", ts: AHORA, ventanas, agotado }, nombre: "ChatGPT", corto: "ChatGPT", proveedor: "chatgpt", primera: true, cuenta: true }) as FilaSusc;

  // Caso exacto: Codex 5 h al 100 % y semana al 16 %, con `agotado` igual a la vuelta de las 5 h.
  const codex = susc([{ id: "5h", pct: 100, vuelve: vuelve5h }, { id: "7d", pct: 16, vuelve: vuelve7d }], vuelve5h);
  const [col] = columnasUso(limitesRiel(null, [], [codex]), [codex], null, AHORA);
  assert.equal(col.h5?.pct, 100);
  assert.equal(col.h5?.nivel, "rojo");
  assert.equal(col.h5?.hasta, vuelve5h);
  assert.equal(col.sem?.pct, 16);
  assert.equal(col.sem?.nivel, "ok");
  assert.equal(col.sem?.hasta, vuelve7d);

  // Ninguna llegó al 100 todavía, pero `agotado` coincide con la vuelta de las 5 h (exacta o redondeada al minuto).
  for (const ag of [vuelve5h, vuelve5h - 30]) {
    const parcial = susc([{ id: "5h", pct: 92, vuelve: vuelve5h }, { id: "7d", pct: 16, vuelve: vuelve7d }], ag);
    const [c] = columnasUso(limitesRiel(null, [], [parcial]), [parcial], null, AHORA);
    assert.equal(c.h5?.pct, 100);
    assert.equal(c.h5?.nivel, "rojo");
    assert.equal(c.h5?.hasta, ag);
    assert.equal(c.sem?.pct, 16);
  }

  // Ventana llena sin `vuelve` propio: conserva la hora de vuelta de `agotado`.
  const sinHora = susc([{ id: "5h", pct: 100, vuelve: null }, { id: "7d", pct: 16, vuelve: vuelve7d }], vuelve5h);
  const [cHora] = columnasUso(limitesRiel(null, [], [sinHora]), [sinHora], null, AHORA);
  assert.equal(cHora.h5?.pct, 100);
  assert.equal(cHora.h5?.hasta, vuelve5h);
  assert.equal(cHora.sem?.pct, 16);

  // Semana llena: 5 h conserva su porcentaje real y el 100 queda en la semana.
  const semanaLlena = susc([{ id: "5h", pct: 24, vuelve: vuelve5h }, { id: "7d", pct: 100, vuelve: vuelve7d }], vuelve7d);
  const [cSem] = columnasUso(limitesRiel(null, [], [semanaLlena]), [semanaLlena], null, AHORA);
  assert.equal(cSem.h5?.pct, 24);
  assert.equal(cSem.sem?.pct, 100);
  assert.equal(cSem.sem?.nivel, "rojo");

  // Sin ninguna medición: la marca sigue ocupando la semana como antes.
  const sinMedir = susc([], AHORA + 600);
  const [cVacia] = columnasUso(limitesRiel(null, [], [sinMedir]), [sinMedir], null, AHORA);
  assert.equal(cVacia.h5, null);
  assert.equal(cVacia.sem?.pct, 100);
  assert.equal(cVacia.sem?.nivel, "rojo");
  assert.equal(cVacia.sem?.hasta, AHORA + 600);

  // `columnasUso` directo si le llega `:marca` junto a ventanas medidas: tampoco tapa la otra columna.
  const [cDirecta] = columnasUso(
    [
      limite("chatgpt::5h", "chatgpt", "Codex", 92, false, vuelve5h),
      limite("chatgpt::7d", "chatgpt", "Codex", 16, true, vuelve7d),
      limite("chatgpt::marca", "chatgpt", "Codex", 100, false, vuelve5h),
    ],
    [codex],
    null,
    AHORA,
  );
  assert.equal(cDirecta.h5?.pct, 100);
  assert.equal(cDirecta.h5?.nivel, "rojo");
  assert.equal(cDirecta.sem?.pct, 16);
});

test("el filtro del resumen en 0 deja de valer (la barra lo suelta)", () => {
  const cuentas = { necesita: 1, corriendo: 0, integrar: 0 };
  assert.equal(verDe("necesita", cuentas), "necesita");
  assert.equal(verDe("corriendo", cuentas), null);
  assert.equal(verDe(null, cuentas), null);
  const barra = readFileSync(new URL("../src/barra/Barra.tsx", import.meta.url), "utf8");
  assert.match(barra, /if \(filtroVer && !verVigente\) setFiltroVer\(null\)/);
});

test("filtrando por el resumen se abren las carpetas plegadas y lo quieto, no los demás pliegues", () => {
  const base = { buscando: false, filtrando: false, filtroProy: null, colapsados: new Set(["atlas"]), pliegues: new Set<string>() };
  assert.equal(estaDesplegada("atlas", base), false);
  assert.equal(estaDesplegada("espera:atlas", base), false);
  const filtrando = { ...base, filtrando: true };
  assert.equal(estaDesplegada("atlas", filtrando), true);
  assert.equal(estaDesplegada("espera:atlas", filtrando), true);
  assert.equal(estaDesplegada("dormidos:atlas", filtrando), true);
  assert.equal(estaDesplegada("archivados:atlas", filtrando), false);
});

test("un fallo que la lista ya escondió sigue en la cuenta y en la ficha de su proyecto", () => {
  const c = [carpeta("atlas", [rama(lider("l"), [], [item("murio")])])];
  const ctx = { resueltos: new Set<string>(), integrar: new Set<string>() };
  assert.equal(contarResumen(c, ctx).necesita, 1);
  assert.equal(fichasRiel(c, ctx)[0].estado, "fallo");
  // Las dos salen del mismo contexto: la barra no le pasa a las fichas lo vencido como resuelto.
  const barra = readFileSync(new URL("../src/barra/Barra.tsx", import.meta.url), "utf8");
  assert.match(barra, /fichasRiel\(arbolSinBuscar\.carpetas, ctxResumen,/);
});

test("el lector de pantalla oye cuántos corren con 2 o más, y si no de qué se trata", () => {
  assert.equal(ariaProyecto("atlas: hay algo corriendo", { estado: "corre", corriendo: 3, detalle: "" }, "3 corriendo"), "atlas: hay algo corriendo: 3 corriendo");
  assert.equal(ariaProyecto("atlas: algo falló", { estado: "fallo", corriendo: 0, detalle: "migrar" }, "Falló · migrar"), "atlas: algo falló: migrar");
  assert.equal(ariaProyecto("atlas: quieto", { estado: "quieto", corriendo: 0, detalle: "" }, ""), "atlas: quieto");
});

test("con algo de otra máquina abierto, los cupos se rotulan como los de ésta", () => {
  assert.equal(abiertoEnOtra("pc", "laptop"), true);
  assert.equal(abiertoEnOtra(undefined, "laptop"), false);
  assert.equal(abiertoEnOtra("laptop", "laptop"), false);
});

test("con la columna de chats cerrada, tocar un proyecto o un resumen la abre", () => {
  const barra = readFileSync(new URL("../src/barra/Barra.tsx", import.meta.url), "utf8");
  assert.match(barra, /if \(v !== "necesita"\) abrirChats\(\);/);
  assert.match(barra, /alFiltrar=\{\(p\) => \{\s*abrirChats\(\);/);
});

test("sin lugar para el riel ancho y la lista, el riel se ve angosto solo; agrandado a mano, ancho; con lugar, lo guardado", () => {
  assert.equal(modoVisto("ancho", { angosto: false, justo: true, agrandado: false }), "angosto");
  assert.equal(modoVisto("angosto", { angosto: false, justo: true, agrandado: true }), "ancho");
  assert.equal(modoVisto("ancho", { angosto: false, justo: false, agrandado: false }), "ancho");
  assert.equal(modoVisto("ancho", { angosto: true, justo: false, agrandado: true }), "angosto");
});

const SIN_NADA = { manual: undefined, seleccion: null, buscando: false, filtroProy: null, ver: null, ahora: AHORA };
/** ¿Abre la carpeta? Su ficha se arma como la arma la barra. */
const abre = (c: Carpeta, v: Partial<Parameters<typeof proyectoAbierto>[2]> = {}, f: Parameters<typeof fichasRiel>[2] = {}, integrar = new Set<string>()) =>
  proyectoAbierto(fichasRiel([c], { integrar }, f)[0], c, { ...SIN_NADA, ...v });
const calmo = () => carpeta("atlas", [rama(lider("q", { actividad: AHORA - 90000 }), [], [item("listo")])]);

test("lista única: un proyecto quieto va plegado, también uno sólo de Claude Code", () => {
  assert.equal(abre(calmo()), false);
  const [solo] = fichasRiel([], { integrar: new Set() }, { extras: ["sólo-claude"] });
  assert.equal(proyectoAbierto(solo, undefined, SIN_NADA), false);
});

test("lista única: sin búsqueda ni filtro manda la elección manual", () => {
  assert.equal(abre(calmo(), { manual: true }), true);
  assert.equal(abre(calmo(), { manual: false, seleccion: "q" }), false);
});

test("lista única: buscando se abre sólo lo que coincide, aunque haya elección manual o filtro", () => {
  assert.equal(abre(calmo(), { buscando: true, manual: false }, { conResultados: new Set(["atlas"]) }), true);
  const corre = carpeta("atlas", [rama(null, [item("trabajando")])]);
  assert.equal(abre(corre, { buscando: true, manual: true, filtroProy: "atlas", ver: "corriendo" }, { conResultados: new Set() }), false);
});

test("lista única: «Te necesita» sin filtro respeta el plegado manual", () => {
  const pide = carpeta("atlas", [rama(null, [item("decision")])]);
  assert.equal(abre(pide, { manual: false }), false);
});

test("lista única: la lista vieja de plegados vuelve a automático", () => {
  const manual = leerAperturas('["atlas", "otro"]');
  const falla = carpeta("atlas", [rama(null, [item("murio")])]);
  assert.equal(manual.size, 0);
  assert.equal(abre(falla, { manual: manual.get("atlas") }), true);
  assert.deepEqual([...leerAperturas('{"atlas":false,"otro":true}')], [["atlas", false], ["otro", true]]);
});

test("lista única: se abre el que tiene el chat seleccionado (líder o worker, también en espera o dormido)", () => {
  const c = calmo();
  assert.equal(abre(c, { seleccion: "q" }), true);
  assert.equal(abre(c, { seleccion: c.ramas[0].viejas[0].h.id }), true);
  assert.equal(abre({ ...c, ramas: [], espera: c.ramas }, { seleccion: "q" }), true);
  assert.equal(abre({ ...c, ramas: [], dormidos: c.ramas }, { seleccion: "q" }), true);
  assert.equal(abre(c, { seleccion: "otro" }), false);
});

test("lista única: se abre con algo que te necesita o algo corriendo", () => {
  assert.equal(abre(carpeta("atlas", [rama(null, [item("decision")])])), true);
  assert.equal(abre(carpeta("atlas", [rama(null, [item("murio")])])), true);
  assert.equal(abre(carpeta("atlas", [rama(lider("p", { espera: { motivo: "pregunta", desde: 1 } }))])), true);
  assert.equal(abre(carpeta("atlas", [rama(null, [item("trabajando")])])), true);
  assert.equal(abre(carpeta("atlas", [rama(lider("s", { ocupado: true }))])), true);
});

test("lista única: un líder tibio o reciente abre su proyecto", () => {
  const con = (p: Partial<Lider>) => carpeta("atlas", [rama(lider("l", p))]);
  assert.equal(abre(con({ cache_vence: AHORA + 60 })), true);
  assert.equal(abre({ ...con({}), ramas: [], espera: con({ cache_vence: AHORA + 60 }).ramas }), true);
  assert.equal(abre(con({ cache_vence: AHORA })), false);
  assert.equal(abre(con({ cache_vence: null })), false);
  assert.equal(abre(con({ cache_vence: null, modelo: "codex:x" })), true);
  assert.equal(abre(con({ cache_vence: AHORA + 60, modelo: "codex:x", actividad: AHORA - 3600 })), false);
});

test("lista única: se abre el proyecto filtrado y el que cumple el resumen aunque estén plegados a mano", () => {
  assert.equal(abre(calmo(), { filtroProy: "atlas", manual: false }), true);
  assert.equal(abre(calmo(), { filtroProy: "otro" }), false);
  const integra = item("listo", { rama: "pa/x", commits: 1 });
  const c = carpeta("atlas", [rama(null, [integra])]);
  assert.equal(abre(c, { ver: "integrar", manual: false }, {}, new Set([integra.h.id])), true);
  assert.equal(abre(c, { ver: "integrar", manual: false }), false);
  assert.equal(abre(c, {}, {}, new Set([integra.h.id])), false);
});

const sinJefe = (vivas: Item[], viejas: Item[] = []): Carpeta => carpeta("atlas", [{ ...rama(null, vivas, viejas), tipo: "sinjefe" }]);

test("«sin líder»: con filas a la vista de lo lanzado sin líder", () => {
  assert.equal(muestraSinLider(sinJefe([item("trabajando")]), { abierto: true, conTerminados: false }), true);
  assert.equal(muestraSinLider(sinJefe([], [item("listo")]), { abierto: true, conTerminados: true }), true);
});

test("«sin líder»: nunca en un proyecto sin filas a la vista", () => {
  const abierto = { abierto: true, conTerminados: false };
  assert.equal(muestraSinLider(sinJefe([]), abierto), false);
  assert.equal(muestraSinLider(sinJefe([], [item("listo")]), abierto), false);
  assert.equal(muestraSinLider(sinJefe([item("trabajando")]), { ...abierto, abierto: false }), false);
  assert.equal(muestraSinLider(carpeta("atlas", [rama(null, [item("trabajando")])]), abierto), false);
  assert.equal(muestraSinLider(undefined, abierto), false);
});
