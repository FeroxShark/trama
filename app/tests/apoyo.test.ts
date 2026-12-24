// La lógica de las piezas de apoyo (src/ui/apoyo-logica.ts): demora, «calentado» y Esc del tooltip, dónde va la burbuja y el tono del anillo.
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { transformSync } from "esbuild";
import { teclaDeCapa, teclaEsc } from "../src/foco.ts";
import { controlTip, CORRE_PX, CRUCE_MS, DEMORA_MS, describir, ENFRIA_MS, hayTexto, LARGO_MS, QUEDA_MS, tonoAuto, toqueLargo, ubicar } from "../src/ui/apoyo-logica.ts";

/** Un tooltip que anota cada cambio como [abierto, instante]. */
function uno() {
  const cambios: [boolean, boolean][] = [];
  const c = controlTip((abierto, instante) => cambios.push([abierto, instante]));
  return { c, cambios };
}

describe("tooltip", () => {
  beforeEach(() => mock.timers.enable({ apis: ["setTimeout"] }));
  // El estado es de toda la app: entre pruebas se deja enfriar.
  afterEach(() => {
    mock.timers.tick(DEMORA_MS + ENFRIA_MS);
    mock.timers.reset();
  });

  it("con el mouse espera la demora; si se va antes, no sale", () => {
    const { c, cambios } = uno();
    c.entrar();
    mock.timers.tick(DEMORA_MS - 1);
    assert.deepEqual(cambios, []);
    mock.timers.tick(1);
    assert.deepEqual(cambios, [[true, false]]);
    c.soltar();

    mock.timers.tick(ENFRIA_MS);
    const otro = uno();
    otro.c.entrar();
    mock.timers.tick(DEMORA_MS - 1);
    otro.c.salir();
    mock.timers.tick(DEMORA_MS);
    assert.deepEqual(otro.cambios, []);
  });

  it("al foco sale sin demora", () => {
    const { c, cambios } = uno();
    c.abrirYa();
    assert.deepEqual(cambios, [[true, false]]);
    c.cerrarYa();
  });

  it("se queda abierto si el mouse cruza a la burbuja", () => {
    const { c, cambios } = uno();
    c.abrirYa();
    c.salir();
    mock.timers.tick(CRUCE_MS - 1);
    c.entrar();
    mock.timers.tick(DEMORA_MS);
    assert.deepEqual(cambios, [[true, false]]);
    c.salir();
    mock.timers.tick(CRUCE_MS);
    assert.deepEqual(cambios, [[true, false], [false, false]]);
  });

  it("con uno abierto o recién cerrado, el vecino sale al instante; después se enfría", () => {
    const a = uno();
    const b = uno();
    a.c.abrirYa();
    b.c.entrar();
    // El primero se cierra sin animación y el segundo aparece en el acto.
    assert.deepEqual(a.cambios.at(-1), [false, true]);
    assert.deepEqual(b.cambios, [[true, true]]);
    b.c.cerrarYa();
    mock.timers.tick(ENFRIA_MS - 1);
    a.c.entrar();
    assert.deepEqual(a.cambios.at(-1), [true, true]);
    a.c.cerrarYa();
    mock.timers.tick(ENFRIA_MS);
    b.c.entrar();
    assert.equal(b.cambios.length, 2, "frío: vuelve a esperar");
    mock.timers.tick(DEMORA_MS);
    assert.deepEqual(b.cambios.at(-1), [true, false]);
    b.c.cerrarYa();
  });

  it("Esc cierra y consume la tecla sólo si había burbuja; lo pendiente no sale", () => {
    const { c, cambios } = uno();
    assert.equal(c.escape(), false);
    c.entrar();
    assert.equal(c.escape(), false);
    mock.timers.tick(DEMORA_MS);
    assert.deepEqual(cambios, []);
    c.abrirYa();
    assert.equal(c.escape(), true);
    assert.deepEqual(cambios.at(-1), [false, false]);
    assert.equal(c.escape(), false);
  });

  it("adentro de un diálogo (`useFoco`), el primer Esc cierra sólo el tooltip y el segundo el diálogo", () => {
    const { c, cambios } = uno();
    let cerrado = 0;
    const esc = () => {
      const hecho: string[] = [];
      const e = { preventDefault: () => hecho.push("prevenido"), stopImmediatePropagation: () => hecho.push("frenado") } as unknown as KeyboardEvent;
      teclaEsc(e, { alCerrar: () => cerrado++ });
      return hecho;
    };
    c.abrirYa();
    assert.deepEqual(esc(), ["prevenido", "frenado"]);
    assert.deepEqual(cambios.at(-1), [false, false]);
    assert.equal(cerrado, 0);
    assert.deepEqual(esc(), ["prevenido", "frenado"]);
    assert.equal(cerrado, 1);
  });
});

describe("con el dedo", () => {
  beforeEach(() => mock.timers.enable({ apis: ["setTimeout"] }));
  afterEach(() => {
    mock.timers.tick(QUEDA_MS + ENFRIA_MS);
    mock.timers.reset();
  });
  function dedo() {
    let largos = 0;
    return { d: toqueLargo(() => largos++), largos: () => largos };
  }

  it("mantener apretado abre una vez y se traga el clic que sigue", () => {
    const { d, largos } = dedo();
    d.apretar(100, 100);
    mock.timers.tick(LARGO_MS - 1);
    assert.equal(largos(), 0);
    d.mover(100 + CORRE_PX, 100);
    mock.timers.tick(1);
    assert.equal(largos(), 1);
    assert.equal(d.soltar(), false);
    assert.equal(d.clic(), true);
    assert.equal(d.clic(), false, "uno solo");
  });

  it("un toque corto es un toque simple y su clic pasa", () => {
    const { d, largos } = dedo();
    d.apretar(0, 0);
    mock.timers.tick(100);
    assert.equal(d.soltar(), true);
    assert.equal(d.clic(), false);
    mock.timers.tick(LARGO_MS);
    assert.equal(largos(), 0);
  });

  it("el dedo que se corre o que se lleva el scroll no abre nada", () => {
    const { d, largos } = dedo();
    d.apretar(0, 0);
    d.mover(0, CORRE_PX + 1);
    mock.timers.tick(LARGO_MS);
    assert.equal(d.soltar(), false);
    d.apretar(0, 0);
    d.cancelar();
    mock.timers.tick(LARGO_MS);
    assert.equal(d.soltar(), false);
    assert.equal(largos(), 0);
  });

  it("sin clic del navegador, uno posterior (teclado) no se pierde", () => {
    const { d } = dedo();
    d.apretar(0, 0);
    mock.timers.tick(LARGO_MS);
    d.soltar();
    mock.timers.tick(1000);
    assert.equal(d.clic(), false);
  });

  it("el `contextmenu` del dedo se frena y abre sin esperar; el del mouse pasa", () => {
    const { d, largos } = dedo();
    assert.equal(d.menu(), false);
    d.apretar(0, 0);
    assert.equal(d.menu(), true);
    assert.equal(largos(), 1);
    mock.timers.tick(LARGO_MS);
    assert.equal(largos(), 1);
    d.soltar();
    mock.timers.tick(1000);
    assert.equal(d.menu(), false);
  });

  it("lo abierto con el dedo se va solo; tocar de nuevo vuelve a contar", () => {
    const { c, cambios } = uno();
    c.tocar();
    assert.equal(cambios.at(-1)?.[0], true);
    mock.timers.tick(QUEDA_MS - 1);
    c.tocar();
    mock.timers.tick(QUEDA_MS - 1);
    assert.equal(cambios.length, 1);
    mock.timers.tick(1);
    assert.deepEqual(cambios.at(-1), [false, false]);
  });
});

describe("dónde va la burbuja", () => {
  const vista = { ancho: 800, alto: 600 };
  const tam = { ancho: 200, alto: 40 };

  it("centrada arriba, y abajo si arriba no entra", () => {
    assert.deepEqual(ubicar({ left: 390, top: 300, bottom: 320, width: 20 }, tam, vista), { x: 300, y: 254, lado: "arriba", origen: 100 });
    assert.equal(ubicar({ left: 390, top: 10, bottom: 30, width: 20 }, tam, vista).lado, "abajo");
    assert.equal(ubicar({ left: 390, top: 570, bottom: 590, width: 20 }, tam, vista, "abajo").lado, "arriba");
  });

  it("pegada a un borde no se corta y crece desde el disparador", () => {
    const u = ubicar({ left: 776, top: 300, bottom: 320, width: 16 }, tam, vista);
    assert.equal(u.x, 592);
    assert.equal(u.origen, 192);
    assert.equal(ubicar({ left: 0, top: 300, bottom: 320, width: 16 }, tam, vista).x, 8);
  });
});

describe("lo que lee el lector de pantalla", () => {
  it("si la burbuja repite el `aria-label`, no se describe (se diría dos veces)", () => {
    for (const montada of [false, true]) assert.deepEqual(describir("Cerrar", { "aria-label": "Cerrar" }, "t1", montada), {});
  });

  it("sin montar, el texto va en `aria-description`; montada, apunta a la burbuja sin perder la del hijo", () => {
    assert.deepEqual(describir("3 commits", { "aria-label": "Rama" }, "t1", false), { "aria-description": "3 commits" });
    assert.deepEqual(describir({ no: "plano" }, {}, "t1", false), {});
    assert.deepEqual(describir("3 commits", { "aria-describedby": "a" }, "t1", true), { "aria-describedby": "a t1" });
  });
});

describe("el Tooltip en pantalla, antes de tocarlo", () => {
  it("no monta la burbuja ni apunta a un nodo que no está", async () => {
    Object.assign(globalThis, { location: { search: "", hash: "" } });
    registerHooks({
      resolve(spec, ctx, next) {
        if (spec.startsWith(".") && !path.extname(spec) && ctx.parentURL?.includes("src"))
          for (const fin of [".ts", ".tsx", "/index.ts"]) if (existsSync(new URL(spec + fin, ctx.parentURL))) return next(spec + fin, ctx);
        return next(spec, ctx);
      },
      load(url, ctx, next) {
        if (url.endsWith(".css")) return { format: "module", source: "export default {};", shortCircuit: true };
        if (!url.endsWith(".tsx")) return next(url, ctx);
        const { code } = transformSync(readFileSync(fileURLToPath(url), "utf8"), { loader: "tsx", format: "esm", jsx: "automatic", sourcefile: url });
        return { format: "module", source: code, shortCircuit: true };
      },
    });
    const { createElement } = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { Tooltip } = await import("../src/ui/apoyo.tsx");
    const html = (texto: string, etiqueta: string) => renderToStaticMarkup(createElement(Tooltip, { texto, children: createElement("button", { "aria-label": etiqueta }) }));
    assert.equal(html("Cerrar", "Cerrar"), '<button aria-label="Cerrar" data-con-tip=""></button>');
    assert.equal(html("Cierra el panel", "Cerrar"), '<button aria-label="Cerrar" aria-description="Cierra el panel" data-con-tip=""></button>');
  });
});

describe("tono automático del anillo", () => {
  it("los cortes de las barras de cupo: ámbar desde 80 % y coral al 100 %", () => {
    assert.equal(tonoAuto(null), "neutro");
    assert.equal(tonoAuto(0.79), "neutro");
    assert.equal(tonoAuto(0.8), "aviso");
    assert.equal(tonoAuto(1), "error");
  });
});

describe("hayTexto", () => {
  it("sin texto no hay burbuja; el 0 sí se dice", () => {
    for (const vacio of [null, undefined, false, ""]) assert.equal(hayTexto(vacio), false);
    for (const algo of ["x", 0]) assert.equal(hayTexto(algo), true);
  });
});

it("Esc y Tab: con la pregunta de salir encima, las capas de abajo no se quedan con la tecla", () => {
  let cerradas = 0;
  let paradas = 0;
  const e = { key: "Escape", target: {}, preventDefault() {}, stopImmediatePropagation: () => void paradas++ } as unknown as KeyboardEvent;
  const abajo = {} as HTMLElement;
  const salir = { contains: (x: unknown) => x === salir } as unknown as HTMLElement;
  const o = { alCerrar: () => void cerradas++ };
  teclaDeCapa(e, abajo, o, salir);
  teclaDeCapa({ ...e, key: "Tab" } as KeyboardEvent, abajo, o, salir);
  assert.deepEqual([cerradas, paradas], [0, 0]);
  teclaDeCapa(e, salir, o, salir);
  teclaDeCapa(e, abajo, o, null);
  assert.equal(cerradas, 2);
});
