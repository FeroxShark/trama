// «Repasar» del Tablero (src/datos/tablero-repaso.ts): qué ideas entran, cuáles se juntan, y contestar y deshacer contra el CLI de este
// árbol y un tablero TEMPORAL: nada se borra y ninguna idea se pierde.
import assert from "node:assert/strict";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { main } from "../electron/cli/tablero.ts";
import { validar, type Item, type ItemId } from "../src/datos/tablero.ts";
import { agruparIdeas, antiguedad, ayudaDe, crearRepaso, ideasTiradas, leerVueltas, paraRepasar, tocaAvisar, type Escribir } from "../src/datos/tablero-repaso.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const DIA = 86_400_000;
const AHORA = Date.parse("2026-12-22T12:00:00-03:00");
const hace = (dias: number, desde = AHORA) => new Date(desde - dias * DIA).toISOString();

let sig = 0;
const crudo = (x: Record<string, unknown>) => ({ id: ++sig, columna: "ideas", proyecto: "casa", titulo: `Idea número ${sig}`, creado: hace(60), tocado: hace(60), cerrado: null, hasta: null, ...x });
const leido = (ideas: unknown[], tirado: unknown[] = []) => validar({ version: 1, vista: { columnas: { ideas }, contadores: {} }, hecho: [], tirado, proyectos: [], pospuestosLista: [], aviso: null });
const ids = (l: readonly Item[]) => l.map((i) => i.id);

test("entran las ideas con más de 30 días sin tocar, no pospuestas, la más vieja primero", () => {
  const t = leido([
    crudo({ id: 1, tocado: hace(31), creado: hace(40) }),
    crudo({ id: 2, tocado: hace(29), creado: hace(300) }),
    crudo({ id: 3, tocado: hace(90), creado: hace(90) }),
    crudo({ id: 4, tocado: hace(90), hasta: "2027-01-05" }),
    crudo({ id: 5, tocado: hace(35), creado: hace(35), hasta: "2026-12-22" }),
    crudo({ id: 6, tocado: "", creado: "" }),
    crudo({ id: "servidor:3", tocado: hace(50), creado: hace(50) }),
  ]);
  assert.deepEqual(ids(paraRepasar(t, AHORA)), [3, "servidor:3", 1, 5]);
});

test("se juntan las parecidas del mismo proyecto; por separado si la persona lo pide, y nunca en cadena", () => {
  const l = paraRepasar(
    leido([
      crudo({ id: 1, creado: hace(90), titulo: "Dar acceso familiar a Immich" }),
      crudo({ id: 2, creado: hace(80), titulo: "Armar acceso familiar a Immich con Tailscale" }),
      crudo({ id: 3, creado: hace(70), titulo: "Dar acceso familiar a Immich", proyecto: "otra" }),
      crudo({ id: 4, creado: hace(65), titulo: "Pintar la reja del patio" }),
      // Se parece a la 2, no a la 1 que encabeza el grupo.
      crudo({ id: 5, creado: hace(61), titulo: "Armar Tailscale con Immich para fotos" }),
    ]),
    AHORA,
  );
  assert.deepEqual(agruparIdeas(l).map((g) => ids(g.items)), [[1, 2], [3], [4], [5]]);
  assert.deepEqual(agruparIdeas(l, new Set<ItemId>([1, 2])).map((g) => ids(g.items)), [[1], [2], [3], [4], [5]]);
  // Contestar no cambia de quién es la clave de los que quedan.
  assert.deepEqual(agruparIdeas(l).map((g) => g.clave), ["1", "3", "4", "5"]);
});

test("hace cuánto está, y el detalle que no repite el título", () => {
  assert.deepEqual([31, 59, 61, 200, 364, 800].map((d) => antiguedad(hace(d), AHORA)), [
    { unidad: "dias", n: 31 },
    { unidad: "dias", n: 59 },
    { unidad: "meses", n: 2 },
    { unidad: "meses", n: 6 },
    { unidad: "meses", n: 11 },
    { unidad: "anios", n: 2 },
  ]);
  const [a, b] = leido([crudo({ titulo: "Medir el arranque", detalle: "medir el ARRANQUE." }), crudo({ detalle: "técnico", contexto: "simple" })]).columnas.ideas;
  assert.equal(ayudaDe(a), "");
  assert.equal(ayudaDe(b), "simple");
});

test("de lo tirado se ofrecen las ideas, no las pruebas ni las decisiones de una corrida", () => {
  const t = leido([], [crudo({ id: 1, columna: "tirado" }), crudo({ id: 2, columna: "tirado", prueba: "npm test" }), crudo({ id: 3, columna: "tirado", clave: "pa:20261001-101010-1" }), crudo({ id: 4, columna: "tirado", opciones: [{ id: "a", texto: "Sí" }] })]);
  assert.deepEqual(ids(ideasTiradas(t)), [1]);
  assert.deepEqual(ids(ideasTiradas(t, new Map([[1, t.tirado[0]]]))), []);
});

test("el aviso: prendido, más de 10 y como mucho uno por semana", () => {
  const x = { prendido: true, n: 11, ultimo: null, ahora: AHORA };
  assert.equal(tocaAvisar(x), true);
  assert.equal(tocaAvisar({ ...x, n: 10 }), false);
  assert.equal(tocaAvisar({ ...x, prendido: false }), false);
  assert.equal(tocaAvisar({ ...x, ultimo: AHORA - 7 * DIA + 1 }), false);
  assert.equal(tocaAvisar({ ...x, ultimo: AHORA - 7 * DIA }), true);
  // Un reloj que estuvo adelantado no lo calla para siempre.
  assert.equal(tocaAvisar({ ...x, ultimo: AHORA + DIA }), true);
});

test("lo que recuerda desde cuándo estaban quietas aguanta basura y caduca", () => {
  assert.equal(leerVueltas("{roto", AHORA).size, 0);
  assert.equal(leerVueltas("{}", AHORA).size, 0);
  const m = leerVueltas(JSON.stringify([[1, AHORA - 90 * DIA, AHORA - DIA], ["dell:2", 5, AHORA - 61 * DIA], [null, 1, 2], 7]), AHORA);
  assert.deepEqual([...m.keys()], [1]);
});

test("lo que el CLI no pudo escribir vuelve a la lista con el motivo, y no queda para deshacer", async () => {
  const t = leido([crudo({ id: 1 }), crudo({ id: 2 }), crudo({ id: 3 })]);
  const llamadas: string[] = [];
  const e: Escribir = {
    mover: async (id, c) => void llamadas.push(`mover ${id} ${c}`),
    tirar: async (id) => {
      if (id === 2) throw new Error("disco lleno");
      llamadas.push(`tirar ${id}`);
    },
    posponer: async (id, h) => void llamadas.push(`posponer ${id} ${h}`),
  };
  const r = crearRepaso(e, { ahora: () => AHORA });
  const [a, b, c] = t.columnas.ideas;
  void r.responder([a, b], "no");
  assert.deepEqual(ids(paraRepasar(t, AHORA, r.estado())), [3]);
  await r.listo();
  assert.deepEqual(ids(paraRepasar(t, AHORA, r.estado())), [2, 3]);
  assert.equal(r.estado().falla, "disco lleno");
  await r.responder([b], "no");
  assert.equal(r.estado().ultima?.n, 1);
  // Deshacer antes de que el CLI termine espera su turno, y sólo mueve lo que se había escrito.
  void r.responder([c], "despues");
  r.deshacer();
  r.deshacer();
  await r.listo();
  assert.deepEqual(llamadas, ["tirar 1", "posponer 3 +30d", "posponer 3 ya", "mover 1 ideas"]);
  assert.equal(r.estado().ultima, null);
  assert.equal(r.deshacer(), null);
  assert.deepEqual(ids(paraRepasar(t, AHORA, r.estado())), [1, 2, 3]);
});

type Fila = Record<string, unknown> & { id: number; columna: string; titulo: string; tocado: string; creado: string; hasta: string | null };

test("contra el CLI: se repasan 20 seguidas, se deshace la última, se recupera una tirada y no se pierde ninguna", async () => {
  const dir = carpetaTemporal("trama-repaso-");
  const env = { ...process.env, HOME: dir, USERPROFILE: dir, TABLERO_DIR: path.join(dir, "tablero"), TABLERO_VISTA: path.join(dir, "vista.json"), PA_STATE: path.join(dir, "pa"), PROYECTOS_REGISTRY: path.join(dir, "registry.json"), TABLERO_PANEL: "0" };
  const archivo = path.join(dir, "tablero", "items.jsonl");
  const enDisco = () => readFileSync(archivo, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as Fila);
  const correr = async (...argv: string[]) => {
    let out = "";
    let err = "";
    const rc = await main(argv, env, { out: (s) => void (out += s), err: (s) => void (err += s) }, () => "");
    if (rc) throw new Error(err);
    return out;
  };
  const leer = async () => {
    const cerrados = JSON.parse(await correr("listar", "--columna", "hecho,tirado", "--json")) as Fila[];
    return validar({ version: 1, vista: JSON.parse(readFileSync(path.join(dir, "vista.json"), "utf8")), hecho: cerrados.filter((x) => x.columna === "hecho"), tirado: cerrados.filter((x) => x.columna === "tirado"), proyectos: [], pospuestosLista: [], aviso: null });
  };
  try {
    const cosas = ["perro", "gato", "loro", "pez", "mate", "termo", "silla", "mesa", "lámpara", "cuadro", "puerta", "ventana", "techo", "patio", "jardín", "auto", "moto", "bici", "tren", "barco", "avión", "globo"];
    for (const c of cosas) await correr("agregar", "--columna", "ideas", "--proyecto", "casa", "--", `Comprar repuesto ${c}`);
    await correr("agregar", "--columna", "ideas", "--proyecto", "casa", "--", "Una idea de hoy mismo");
    writeFileSync(archivo, enDisco().map((x) => JSON.stringify(x.titulo.startsWith("Comprar") ? { ...x, creado: hace(90, Date.now()), tocado: hace(50, Date.now()) } : x) + "\n").join(""));
    await correr("init");

    let guardado: string | null = null;
    const nuevo = () =>
      crearRepaso(
        { mover: async (id, c) => void (await correr("mover", String(id), `--columna=${c}`)), tirar: async (id) => void (await correr("tirar", String(id))), posponer: async (id, h) => void (await correr("mover", String(id), `--hasta=${h}`)) },
        { leer: () => guardado, guardar: (s) => void (guardado = s) },
      );
    let r = nuevo();
    let t = await leer();
    const antes = enDisco();
    assert.equal(agruparIdeas(paraRepasar(t, Date.now(), r.estado())).length, 22);

    // 20 toques sin esperar al CLI, siempre sobre la primera que se ve.
    const RESP = ["si", "no", "despues"] as const;
    for (let n = 0; n < 20; n++) void r.responder(agruparIdeas(paraRepasar(t, Date.now(), r.estado()))[0].items, RESP[n % 3]);
    assert.equal(paraRepasar(t, Date.now(), r.estado()).length, 2);
    await r.listo();
    const cuenta = (c: string) => enDisco().filter((x) => x.columna === c).length;
    assert.equal(enDisco().length, antes.length);
    assert.deepEqual([cuenta("sigue"), cuenta("tirado"), enDisco().filter((x) => x.hasta).length, cuenta("ideas")], [7, 7, 6, 9]);

    // Deshacer la última: se ve al toque, y sigue entrando aunque el CLI la haya marcado como recién tocada y la app se reinicie.
    const ultima = r.estado().ultima!.items[0].id;
    r.deshacer();
    assert.ok(ids(paraRepasar(t, Date.now(), r.estado())).includes(ultima));
    await r.listo();
    t = await leer();
    r.asentar(t);
    assert.equal(r.estado().devueltas.size, 0);
    assert.equal(enDisco().find((x) => x.id === ultima)!.columna, "ideas");
    r = nuevo();
    assert.equal(paraRepasar(t, Date.now(), r.estado()).length, 3);
    assert.ok(ids(paraRepasar(t, Date.now(), r.estado())).includes(ultima));

    // Desde lo tirado, ya sin el historial de la sesión.
    const tirada = ideasTiradas(t)[0];
    await r.recuperar(tirada);
    t = await leer();
    assert.ok(ids(paraRepasar(t, Date.now(), r.estado())).includes(tirada.id));
    assert.ok(!ids(t.tirado).includes(tirada.id));
    assert.deepEqual(enDisco().map((x) => x.id).sort((a, b) => a - b), antes.map((x) => x.id).sort((a, b) => a - b));
    assert.deepEqual(enDisco().map((x) => x.titulo), antes.map((x) => x.titulo));

    // «Después» no vuelve a salir hasta dentro de 30 días.
    const [d] = paraRepasar(t, Date.now(), r.estado());
    await r.responder([d], "despues");
    t = await leer();
    assert.ok(!ids(paraRepasar(t, Date.now())).includes(d.id));
    const h = enDisco().find((x) => x.id === d.id)!.hasta!;
    assert.equal(Math.round((Date.parse(`${h}T12:00`) - Date.now()) / DIA) >= 29, true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
