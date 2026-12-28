// El Recorrido (src/recorrido/pasos.ts) y la elección de destino (src/recorrido/destino.ts): lógica pura, sin interfaz.
// Lo corre `node scripts/test.mjs tests/recorrido.test.ts`. Ningún test espera por el reloj: `ahora` y `vistoHasta` van fijos.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Lider } from "../src/datos/contrato.ts";
import type { Foto } from "../src/datos/tablero.ts";
import type { Tarjeta } from "../src/hilo/preguntas-logica.ts";
import { armarPasos, respuestaPropia, rotulosDe, type EntradaPasos } from "../src/recorrido/pasos.ts";
import { estadoRecorrido, marcarVisto } from "../src/recorrido/control.ts";
import { pasosNuevos } from "../src/recorrido/nuevos.ts";
import { elegirDestino, type Destino, type ProyectoDestino } from "../src/recorrido/destino.ts";

const lider = (o: Partial<Lider> & { id: string }): Lider =>
  ({
    nombre: "",
    proyecto: "general",
    titulo: "Opus 5.5",
    actividad: 1,
    creado: 1,
    cache_ttl_s: null,
    cache_vence: null,
    origen: "app",
    pid: null,
    vivo: true,
    ocupado: false,
    modelo: null,
    effort: null,
    ...o,
  }) as Lider;

const VISTO = 10_000;
const AHORA = 20_000;
const LISTO = (id: string, desde: number, o: Partial<Lider> = {}) => lider({ id, espera: { motivo: "listo", desde }, ...o });
const PIDE = (id: string, desde: number, o: Partial<Lider> = {}) => lider({ id, espera: { motivo: "pide", desde }, ...o });
const foto = (ruta: string): Foto => ({ ruta, ancho: 320, alto: 200 });
const tarjeta = (pregunta: string, opciones: Tarjeta["opciones"]): Tarjeta => ({ clave: "p#0", origen: "modelo", pregunta, contexto: "", opciones, varias: false });
const entrada = (o: Partial<EntradaPasos>): EntradaPasos => ({ lideres: [], preguntas: {}, vistoHasta: VISTO, ahora: AHORA, ...o });

test("orden: primero lo que espera respuesta, después los fallos, después los que terminaron; lo más nuevo primero", () => {
  const r = armarPasos(
    entrada({
      lideres: [
        LISTO("a", 11_000),
        PIDE("b", 12_000),
        lider({ id: "c", caido: "murio", actividad: 15 }),
        LISTO("d", 18_000),
        PIDE("e", 13_000),
      ],
    }),
  );
  assert.deepEqual(
    r.pasos.map((p) => `${p.tipo}:${p.id}`),
    ["pregunta:e", "pregunta:b", "fallo:c", "termino:d", "termino:a"],
  );
});

test("visto: lo que pasó hasta vistoHasta no entra; lo que pasó después, sí", () => {
  const r = armarPasos(
    entrada({
      lideres: [LISTO("viejo", VISTO), LISTO("nuevo", VISTO + 1), lider({ id: "caido-visto", caido: "murio", actividad: 10 })],
    }),
  );
  assert.deepEqual(
    r.pasos.map((p) => p.id),
    ["nuevo"],
  );
});

test("sigue trabajando: no es un paso, va a siguen", () => {
  const r = armarPasos(entrada({ lideres: [lider({ id: "s", nombre: "Caja nueva", proyecto: "trama", ocupado: true, espera: { motivo: "listo", desde: 15_000 } })] }));
  assert.deepEqual(r.pasos, []);
  assert.deepEqual(r.siguen, [{ id: "s", titulo: "Caja nueva", proyecto: "trama", maquina: null }]);
});

test("privado: un chat de Privado nunca entra, ni en los pasos ni en siguen", () => {
  const r = armarPasos(
    entrada({
      lideres: [LISTO("p", 15_000), lider({ id: "q", ocupado: true })],
      privados: new Set(["p", "q"]),
    }),
  );
  assert.deepEqual(r, { pasos: [], siguen: [] });
});

test("sin novedades: nada que mostrar da listas vacías", () => {
  assert.deepEqual(armarPasos(entrada({ lideres: [LISTO("a", VISTO)] })), { pasos: [], siguen: [] });
  assert.deepEqual(armarPasos(entrada({})), { pasos: [], siguen: [] });
});

test("no entra lo que se cerró sin fallar ni lo que no espera nada", () => {
  const r = armarPasos(entrada({ lideres: [lider({ id: "cerrado", caido: "cerro", actividad: 15 }), lider({ id: "ocioso", actividad: 15 })] }));
  assert.deepEqual(r.pasos, []);
});

test("frase de resultado y hace, según ahora", () => {
  const r = armarPasos(entrada({ lideres: [LISTO("a", 15_000)], ultimos: { a: { frase: "  Terminó el informe.  " } } }));
  assert.equal(r.pasos[0].frase, "Terminó el informe.");
  assert.equal(r.pasos[0].hace, AHORA - 15_000);
  assert.equal(r.pasos[0].maquina, null);
});

test("opciones con su foto llegan al paso de la pregunta", () => {
  const r = armarPasos(
    entrada({
      lideres: [PIDE("z", 15_000, { nombre: "Carrito", proyecto: "demo-tienda" })],
      preguntas: {
        z: [
          tarjeta("¿De qué color va el botón de pagar?", [
            { id: "Azul", etiqueta: "Azul", detalle: "", sugerida: true, foto: foto("/img/azul.png") },
            { id: "Negro", etiqueta: "Negro", detalle: "", sugerida: false },
          ]),
        ],
      },
    }),
  );
  const p = r.pasos[0];
  assert.equal(p.tipo, "pregunta");
  assert.equal(p.titulo, "Carrito");
  assert.equal(p.pregunta, "¿De qué color va el botón de pagar?");
  assert.equal(p.opciones[0].foto?.ruta, "/img/azul.png");
  assert.equal(p.opciones[1].foto, undefined);
});

test("antes y ahora: sólo con el texto que lo dice, y en el orden de las fotos", () => {
  const f = [foto("/img/1.png"), foto("/img/2.png")];
  const etiquetas = (xs: { rotulo: string | null }[]) => xs.map((x) => x.rotulo);
  assert.deepEqual(etiquetas(rotulosDe("Antes: la caja sin total. Ahora: con el total.", f)), ["antes", "ahora"]);
  assert.deepEqual(etiquetas(rotulosDe("Quedó lista la caja nueva.", f)), [null, null]);
  assert.deepEqual(etiquetas(rotulosDe("Ahora con el total, antes sin él.", f)), [null, null]);
  assert.deepEqual(etiquetas(rotulosDe("Antes y ahora.", [...f, foto("/img/3.png")])), [null, null, null]);
  assert.deepEqual(etiquetas(rotulosDe("Antes.", [f[0]])), [null]);
});

test("antes y ahora llegan al paso desde su frase", () => {
  const r = armarPasos(
    entrada({
      lideres: [LISTO("a", 15_000)],
      ultimos: { a: { frase: "Antes sin total, ahora con total.", fotos: [foto("/img/1.png"), foto("/img/2.png")] } },
    }),
  );
  assert.deepEqual(
    r.pasos[0].imagenes.map((i) => [i.foto.ruta, i.rotulo]),
    [
      ["/img/1.png", "antes"],
      ["/img/2.png", "ahora"],
    ],
  );
});

test("respuesta propia: el texto sin espacios de más; vacía no se manda", () => {
  assert.equal(respuestaPropia("  rojo  "), "rojo");
  assert.equal(respuestaPropia("   "), null);
  assert.equal(respuestaPropia(""), null);
});

test("el módulo es puro: sin React, sin Node, sin imports de valor", () => {
  const src = readFileSync(new URL("../src/recorrido/pasos.ts", import.meta.url), "utf8");
  assert.doesNotMatch(src, /^import (?!type )/m);
  assert.doesNotMatch(src, /from "(react|node:[^"]+)"/);
});

// --- Destino de un pedido nuevo -----------------------------------------------------------------------------------------------

const PROYECTOS: ProyectoDestino[] = [
  { slug: "trama", ruta: "/proyectos/trama", nombre: "trama" },
  { slug: "panel-casa", ruta: "/proyectos/panel-casa", nombre: "panel-casa", titulo: "Panel de casa", alias: ["casa"] },
];
const CHATS = [
  lider({ id: "sid-caja", nombre: "Caja nueva de la lista", proyecto: "trama", origen: "app" }),
  lider({ id: "sid-luces", nombre: "Luces del living", proyecto: "panel-casa", origen: "app" }),
];
const dest = (texto: string, o: { lideres?: Lider[]; elegidoAMano?: Destino | null } = {}) =>
  elegirDestino({ texto, lideres: o.lideres ?? CHATS, proyectos: PROYECTOS, elegidoAMano: o.elegidoAMano ?? null });

test("destino: nombra un chat abierto (por su nombre entero o dos palabras de su título)", () => {
  assert.deepEqual(dest("seguí con las luces del living, que pruebe otra vez"), { tipo: "chat", sid: "sid-luces" });
  assert.deepEqual(dest("Caja nueva de la lista: sumale el total"), { tipo: "chat", sid: "sid-caja" });
  assert.deepEqual(dest("en la lista falta la caja"), { tipo: "chat", sid: "sid-caja" });
});

test("destino: una sola palabra común del título no alcanza para mandar a un chat abierto", () => {
  assert.deepEqual(dest("sumale el total a la lista"), { tipo: "nuevo", proyecto: null });
  assert.deepEqual(dest("prendé las luces"), { tipo: "nuevo", proyecto: null });
});

test("destino: nombra un proyecto y no un chat, va a un chat nuevo en ese proyecto", () => {
  assert.deepEqual(dest("revisá el registro de trama"), { tipo: "nuevo", proyecto: "/proyectos/trama" });
  assert.deepEqual(dest("mirá el panel de casa"), { tipo: "nuevo", proyecto: "/proyectos/panel-casa" });
});

test("destino: ambiguo entre dos chats no va a ninguno: chat nuevo", () => {
  const dos = [lider({ id: "a", nombre: "Barra de chat izquierda", origen: "app" }), lider({ id: "b", nombre: "Barra de chat derecha", origen: "app" })];
  assert.deepEqual(dest("ajustá la barra", { lideres: dos }), { tipo: "nuevo", proyecto: null });
});

test("destino: nada que nombre -> chat nuevo, sin proyecto (carpeta personal)", () => {
  assert.deepEqual(dest("hacé algo nuevo, que quede lindo"), { tipo: "nuevo", proyecto: null });
  assert.deepEqual(dest(""), { tipo: "nuevo", proyecto: null });
});

test("destino: un chat que se cayó o que se lee nomás en una terminal no es destino", () => {
  const cayo = [lider({ id: "c", nombre: "Luces del living", caido: "cerro", origen: "app" }), lider({ id: "t", nombre: "Shark terminal", origen: "terminal" })];
  assert.deepEqual(dest("luces del living", { lideres: cayo }), { tipo: "nuevo", proyecto: null });
  assert.deepEqual(dest("shark terminal", { lideres: cayo }), { tipo: "nuevo", proyecto: null });
});

test("destino: lo elegido a mano gana siempre, aunque el texto nombre otro", () => {
  const elegido: Destino = { tipo: "nuevo", proyecto: "/x/otro" };
  assert.deepEqual(dest("luces del living", { elegidoAMano: elegido }), elegido);
  assert.deepEqual(dest("", { elegidoAMano: { tipo: "chat", sid: "sid-caja" } }), { tipo: "chat", sid: "sid-caja" });
});

test("pasos: un chat que pide algo con botones entra aunque su turno siga abierto", () => {
  const r = armarPasos({ lideres: [lider({ id: "p", ocupado: true, pide: true, espera: { motivo: "pide", desde: 1000 } })], preguntas: {}, vistoHasta: 0, ahora: 2000 });
  assert.deepEqual(r.pasos.map((x) => [x.id, x.tipo]), [["p", "pregunta"]]);
  assert.deepEqual(r.siguen, []);
});

test("nuevos: la primera vez no inunda; entra lo que espera respuesta y lo que pasa después", () => {
  const viejos = Array.from({ length: 30 }, (_, i) => lider({ id: `v${i}`, espera: { motivo: "listo", desde: 1000 + i } }));
  assert.deepEqual(pasosNuevos(viejos, {}).nuevos, []);
  const pregunta = lider({ id: "q", espera: { motivo: "pregunta", desde: 500 } });
  const despues = lider({ id: "d", espera: { motivo: "listo", desde: Date.now() + 60_000 } });
  assert.deepEqual(pasosNuevos([...viejos, pregunta, despues], {}).nuevos.map((p) => p.id), ["q", "d"]);
  assert.deepEqual(pasosNuevos([pregunta, despues], { q: 500, d: despues.espera!.desde }).nuevos, []);
});

test("nuevos: lo que el tope de vistos olvida no vuelve", () => {
  const base = estadoRecorrido().desde;
  for (let i = 1; i <= 301; i++) marcarVisto(`t${i}`, base + i);
  assert.equal(Object.keys(estadoRecorrido().vistos).length, 300);
  const olvidado = lider({ id: "t1", espera: { motivo: "listo", desde: base + 1 } });
  assert.deepEqual(pasosNuevos([olvidado], estadoRecorrido().vistos).nuevos, []);
});
