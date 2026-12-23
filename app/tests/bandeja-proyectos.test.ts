// La bandeja de proyectos (tablero #2988, encargo 6): estado en palabras, cuenta de chats y de los que esperan, orden e iniciales.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Carpeta, Item, Rama } from "../src/barra/arbol.ts";
import { destinoDeChat, fichaBajo, fichasBandeja, huecoEntre, inicialesBandeja, ordenAlSoltar, totalChats } from "../src/barra/bandeja-proyectos-logica.ts";
import type { Estado, Hilo, Lider } from "../src/datos/contrato.ts";

const AHORA = Math.floor(Date.now() / 1000);
let n = 0;
const hilo = (estado: Estado, p: Partial<Hilo> = {}): Hilo =>
  ({ id: `h${n++}`, proyecto: "atlas", tarea: "Tarea inventada", origen: "jefe", estado, en_cola: false, inicio: AHORA - 600, duracion_s: estado === "trabajando" ? null : 300, rama: null, commits: 0, decision: null, ...p }) as Hilo;
const item = (estado: Estado, p: Partial<Hilo> = {}): Item => ({ h: hilo(estado, p), estado });
const lider = (id: string, p: Partial<Lider> = {}): Lider => ({ id, titulo: `lider ${id}`, actividad: AHORA - 3600, ocupado: false, modelo: "claude-opus-5-5", ...p }) as Lider;
const rama = (l: Lider | null, vivas: Item[] = [], viejas: Item[] = []): Rama => ({ clave: l?.id ?? `s${n++}`, tipo: l ? "lider" : "sueltas", lider: l, vivas, viejas }) as Rama;
const carpeta = (proyecto: string, ramas: Rama[], p: Partial<Carpeta> = {}): Carpeta => ({ proyecto, ramas, espera: [], dormidos: [], cuenta: ramas.length, ...p }) as Carpeta;
const ESPERA = { tipo: "pide", desde: 1 } as unknown as Lider["espera"];
const ctx = { ahora: AHORA };
const de = (cs: Carpeta[], extras: string[] = [], activas: Rama[] = []) => fichasBandeja({ carpetas: cs, activas }, ctx, extras);

test("un líder que espera al dueño pone el proyecto en «necesita» y cuenta cuántos esperan", () => {
  const [f] = de([carpeta("atlas", [rama(lider("a", { espera: ESPERA })), rama(lider("b")), rama(lider("c", { espera: ESPERA }))])]);
  assert.equal(f.estado, "necesita");
  assert.equal(f.esperan, 2);
  assert.equal(f.chats, 3);
});

test("un worker que falló o pide decidir también espera al dueño", () => {
  const c = carpeta("atlas", [rama(lider("a"), [item("murio"), item("decision", { origen: "usuario" })])]);
  const [f] = de([c]);
  assert.equal(f.estado, "necesita");
  assert.equal(f.esperan, 2);
  assert.equal(f.chats, 1, "los workers de un líder no son chats aparte");
});

test("lo resuelto no cuenta; lo que corre es «corriendo»", () => {
  const fallo = item("murio");
  const c = carpeta("atlas", [rama(lider("a"), [fallo, item("trabajando")])]);
  const [f] = fichasBandeja({ carpetas: [c] }, { ...ctx, resueltos: new Set([fallo.h.id]) });
  assert.equal(f.esperan, 0);
  assert.equal(f.estado, "corriendo");
});

test("un líder respondiendo es «corriendo»; con el caché vivo y quieto es «tibio»; si no, «quieto»", () => {
  assert.equal(de([carpeta("a", [rama(lider("x", { ocupado: true }))])])[0].estado, "corriendo");
  assert.equal(de([carpeta("a", [rama(lider("x", { cache_vence: AHORA + 600 }))])])[0].estado, "tibio");
  assert.equal(de([carpeta("a", [rama(lider("x", { cache_vence: AHORA - 5 }))])])[0].estado, "quieto");
  assert.equal(de([carpeta("a", [rama(lider("x", { cache_vence: AHORA + 600, caido: true }))])])[0].estado, "quieto");
  assert.equal(de([carpeta("a", [rama(lider("x", { cache_vence: AHORA + 600, modelo: "codex:gpt-6.2-sol" }))])])[0].estado, "quieto", "fuera de Claude no hay vencimiento que afirmar");
});

test("los líderes calientes que la lista muestra en «Activas» cuentan en su proyecto", () => {
  const l = lider("hot", { ocupado: true, espera: ESPERA });
  const [f] = de([carpeta("atlas", [rama(lider("x"))], { calientes: [l] })], [], [rama(l)]);
  assert.equal(f.chats, 2);
});

test("sin líder, cada hilo suelto es un chat", () => {
  const [f] = de([carpeta("atlas", [rama(null, [item("listo")], [item("listo")])])]);
  assert.equal(f.chats, 2);
});

test("orden: esperan al dueño, corriendo, tibios y quietos; dentro de cada grupo, el más reciente primero", () => {
  const cs = [
    carpeta("quieto-viejo", [rama(lider("q1", { actividad: AHORA - 9000 }))]),
    carpeta("tibio", [rama(lider("t", { cache_vence: AHORA + 900 }))]),
    carpeta("corre-viejo", [rama(lider("c1", { ocupado: true, actividad: AHORA - 800 }))]),
    carpeta("espera", [rama(lider("e", { espera: ESPERA, actividad: AHORA - 5000 }))]),
    carpeta("corre-nuevo", [rama(lider("c2", { ocupado: true, actividad: AHORA - 10 }))]),
    carpeta("quieto-nuevo", [rama(lider("q2", { actividad: AHORA - 100 }))]),
    carpeta("espera-nuevo", [rama(lider("e2", { espera: ESPERA, actividad: AHORA - 20 }))]),
  ];
  assert.deepEqual(
    de(cs).map((f) => f.proyecto),
    ["espera-nuevo", "espera", "corre-nuevo", "corre-viejo", "tibio", "quieto-nuevo", "quieto-viejo"],
  );
});

test("los proyectos sin chats en la barra van al final como quietos, sin repetir", () => {
  const fs = de([carpeta("atlas", [rama(lider("a"))])], ["solo-terminal", "atlas"]);
  assert.deepEqual(fs.map((f) => f.proyecto), ["atlas", "solo-terminal"]);
  assert.equal(fs[1].estado, "quieto");
  assert.equal(fs[1].chats, 0);
});

test("«Todos» suma los chats de todos los proyectos", () => {
  const fs = de([carpeta("a", [rama(lider("x")), rama(lider("y"))]), carpeta("b", [rama(lider("z"))])]);
  assert.equal(totalChats(fs), 3);
});

test("iniciales: una letra; si choca con otra ficha sin logo, dos letras que las distinguen", () => {
  const fs = (xs: [string, boolean?][]) => xs.map(([proyecto, logo]) => ({ proyecto, nombre: proyecto, logo: !!logo }));
  assert.deepEqual(inicialesBandeja(fs([["trama"], ["diseno"]])), { trama: "T", diseno: "D" });
  assert.deepEqual(inicialesBandeja(fs([["shark"], ["sistema"], ["serie"]])), { shark: "Sh", sistema: "Si", serie: "Se" });
  const dos = inicialesBandeja(fs([["shark"], ["shell"]]));
  assert.notEqual(dos.shark, dos.shell);
  assert.equal(dos.shark[0], "S");
  assert.equal(dos.shell[0], "S");
});

test("iniciales: quien tiene logo no cuenta para el choque, y el resultado no depende del orden", () => {
  const a = inicialesBandeja([{ proyecto: "shark", nombre: "shark", logo: true }, { proyecto: "sistema", nombre: "sistema", logo: false }]);
  assert.deepEqual(a, { sistema: "S" });
  const x = { proyecto: "shark", nombre: "shark", logo: false };
  const y = { proyecto: "shell", nombre: "shell", logo: false };
  assert.deepEqual(inicialesBandeja([x, y]), inicialesBandeja([y, x]));
});

test("el componente: un alto de Tab, flechas, aria-pressed y animación sólo de opacity y transform", () => {
  const tsx = readFileSync(new URL("../src/barra/BandejaProyectos.tsx", import.meta.url), "utf8");
  const css = readFileSync(new URL("../src/barra/bandeja-proyectos.css", import.meta.url), "utf8");
  assert.match(tsx, /aria-pressed/);
  assert.match(tsx, /aria-label/);
  assert.match(tsx, /ArrowRight/);
  assert.match(tsx, /tabIndex=\{/);
  assert.match(css, /prefers-reduced-motion/);
  for (const [, prop] of css.matchAll(/transition:\s*([^;]+);/g)) assert.doesNotMatch(prop, /\b(width|height|top|left|margin|padding|all)\b/, `transición no permitida: ${prop}`);
});

test("el orden puesto a mano manda en la bandeja: lo listado primero y en su orden, el home primero, el resto como siempre", () => {
  const cs = [carpeta("atlas", [rama(lider("a"))]), carpeta("boreal", [rama(lider("b", { espera: ESPERA }))]), carpeta("cobre", [rama(lider("c"))]), carpeta("general", [rama(lider("g"))])];
  const sin = fichasBandeja({ carpetas: cs }, ctx).map((f) => f.proyecto);
  assert.equal(sin[0], "boreal", "sin orden a mano, lo que te necesita va primero");
  const con = fichasBandeja({ carpetas: cs }, ctx, [], ["cobre", "atlas"]).map((f) => f.proyecto);
  assert.deepEqual(con, ["general", "cobre", "atlas", "boreal"]);
  assert.deepEqual(fichasBandeja({ carpetas: cs }, ctx, [], []).map((f) => f.proyecto), sin, "una lista vacía deja el orden de siempre");
});

// Cuatro fichas de 36 px en una fila (x: 0-36, 44-80, 88-124, 132-168) y una quinta en la fila de abajo.
const caja = (i: number, fila = 0) => ({ left: i * 44, right: i * 44 + 36, top: fila * 44, bottom: fila * 44 + 36 });
const fila0 = [0, 1, 2, 3].map((i) => caja(i));

test("hueco: entre qué dos fichas cae el punto, también en la segunda fila y fuera de la bandeja", () => {
  assert.equal(huecoEntre(fila0, -10, 18), 0, "antes de la primera");
  assert.equal(huecoEntre(fila0, 40, 18), 1, "entre la primera y la segunda");
  assert.equal(huecoEntre(fila0, 100, 18), 2, "antes del centro de la tercera: cae delante de ella");
  assert.equal(huecoEntre(fila0, 110, 18), 3, "pasado su centro: cae detrás de ella");
  assert.equal(huecoEntre(fila0, 400, 18), 4, "después de la última");
  const dos = [...fila0, caja(0, 1)];
  assert.equal(huecoEntre(dos, 10, 60), 4, "la fila de abajo, antes de su ficha");
  assert.equal(huecoEntre(dos, 30, 60), 5, "la fila de abajo, después de su ficha");
  assert.equal(huecoEntre(dos, 100, 300), 5, "muy por debajo: la fila más cercana");
  assert.equal(huecoEntre([], 5, 5), 0);
});

test("soltar una ficha: al lado de qué proyecto y si antes; donde ya está, nada; el home no se mueve ni es vecino", () => {
  const ids = ["general", "a", "b", "c"];
  const fijos = new Set(["general"]);
  assert.deepEqual(ordenAlSoltar(ids, "c", 2, fijos), { junto: "b", antes: true }, "c entre a y b: antes de b");
  assert.deepEqual(ordenAlSoltar(ids, "a", 4, fijos), { junto: "c", antes: false }, "a al final: después de c");
  assert.deepEqual(ordenAlSoltar(ids, "c", 0, fijos), { junto: "a", antes: true }, "antes del home: antes de la primera que se mueve");
  assert.equal(ordenAlSoltar(ids, "b", 2, fijos), null, "justo antes de sí misma");
  assert.equal(ordenAlSoltar(ids, "b", 3, fijos), null, "justo después de sí misma");
  assert.equal(ordenAlSoltar(ids, "general", 3, fijos), null, "el home no se arrastra");
  assert.equal(ordenAlSoltar(["general", "a"], "a", 0, fijos), null, "con una sola que se mueve no hay a dónde");
});

test("soltar un chat: el proyecto de la ficha bajo el puntero; sobre el propio o afuera, nada", () => {
  const fichas = [
    { proyecto: "atlas", caja: caja(0) },
    { proyecto: "boreal", caja: caja(1) },
  ];
  assert.equal(fichaBajo(fichas, 60, 10), "boreal");
  assert.equal(fichaBajo(fichas, 40, 10), null, "entre dos fichas");
  assert.equal(fichaBajo(fichas, 10, 200), null, "afuera");
  assert.equal(destinoDeChat("boreal", "atlas"), "boreal");
  assert.equal(destinoDeChat("atlas", "atlas"), null, "su propio proyecto no hace nada");
  assert.equal(destinoDeChat(null, "atlas"), null);
});

test("la bandeja se arrastra con el mismo gesto que la lista y sin romper el clic ni el teclado", () => {
  const armer = readFileSync(new URL("../src/barra/arrastre-bandeja.ts", import.meta.url), "utf8");
  const tsx = readFileSync(new URL("../src/barra/BandejaProyectos.tsx", import.meta.url), "utf8");
  assert.match(armer, /pointerType === "touch"/, "con el dedo, arrastrar es scrollear");
  assert.match(armer, /UMBRAL/, "un clic sin mover sigue siendo un clic");
  assert.match(armer, /Escape/);
  assert.match(armer, /data-fijo/, "el home no se arrastra");
  assert.match(tsx, /data-ficha=/);
  assert.match(tsx, /bandejaProyectos\.moverA/, "el globo dice qué pasa al soltar, con palabras");
});

test("el monograma usa la tinta y el fondo del tema y en el celular la bandeja no se dibuja", () => {
  const css = readFileSync(new URL("../src/barra/bandeja-proyectos.css", import.meta.url), "utf8");
  const barra = readFileSync(new URL("../src/barra/Barra.tsx", import.meta.url), "utf8");
  const logo = css.match(/\.bp-logo\s*\{[^}]*\}/)?.[0] ?? "";
  assert.match(logo, /color:\s*var\(--texto-2\)/);
  assert.match(logo, /background:\s*var\(--control-relleno\)/);
  assert.doesNotMatch(css.match(/\.bandeja-proy\s*\{[^}]*\}/)?.[0] ?? "", /overflow-y|max-height/, "los proyectos se desplazan con los chats");
  assert.match(barra, /<div className="barra-cuerpo">\s*\{listaCelular\(\)\}\s*<\/div>/, "en el celular va la lista de ListaCelular.tsx, sin la bandeja: los proyectos se eligen en el «⋯»");
  assert.doesNotMatch(readFileSync(new URL("../src/barra/ListaCelular.tsx", import.meta.url), "utf8"), /BandejaProyectos/);
});
