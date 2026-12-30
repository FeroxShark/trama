// Contestar desde el panel «Tablero» (también adentro de Misión, en el celular): las fotos se ven y no contestan, se puede escribir otra
// cosa, y lo último que se contestó se deshace. Dibuja `PanelTablero` de verdad con hooks de mentira (sin DOM): cada `dibujar()` es un render.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import path from "node:path";
import { beforeEach, mock, test } from "node:test";
import { fileURLToPath } from "node:url";
import { transformSync } from "esbuild";

registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith(".") && !path.extname(spec) && ctx.parentURL?.includes("/src/")) {
      const base = path.join(path.dirname(fileURLToPath(ctx.parentURL)), spec);
      for (const f of [base + ".ts", base + ".tsx", path.join(base, "index.ts")])
        if (existsSync(f)) return next(path.relative(path.dirname(fileURLToPath(ctx.parentURL)), f).replace(/\\/g, "/").replace(/^(?!\.)/, "./"), ctx);
    }
    return next(spec, ctx);
  },
  load(url, ctx, next) {
    if (url.endsWith(".css")) return { format: "module", source: "export default {};", shortCircuit: true };
    if (!url.endsWith(".tsx")) return next(url, ctx);
    const { code } = transformSync(readFileSync(fileURLToPath(url), "utf8"), { loader: "tsx", format: "esm", jsx: "automatic", sourcefile: url });
    return { format: "module", source: code, shortCircuit: true };
  },
});

Object.assign(globalThis, { window: globalThis, matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }), location: { search: "", hash: "" }, document: { documentElement: {}, addEventListener() {}, removeEventListener() {}, getElementsByClassName: () => [], hidden: false, visibilityState: "visible" } });

// Los hooks del panel, por orden de llamada: alcanza porque sólo se llama a `PanelTablero` (lo de adentro que se recorre no usa hooks).
let celdas: any[] = [];
let k = 0;
const celda = (crear: () => unknown) => {
  const n = k++;
  if (!(n in celdas)) celdas[n] = crear();
  return n;
};
const react = createRequire(import.meta.url)("react");
react.useSyncExternalStore = (_s: unknown, leer: () => unknown) => leer();
react.useEffect = () => {};
react.useMemo = (fn: () => unknown) => fn();
react.useCallback = (fn: unknown) => fn;
react.useContext = (c: { _currentValue: unknown }) => c._currentValue;
react.useRef = (x: unknown) => celdas[celda(() => ({ current: x }))];
react.useState = (x: unknown) => {
  const n = celda(() => (typeof x === "function" ? (x as () => unknown)() : x));
  return [celdas[n], (v: unknown) => (celdas[n] = typeof v === "function" ? (v as (a: unknown) => unknown)(celdas[n]) : v)];
};

const { validar } = await import("../src/datos/tablero.ts");
const { fuenteTablero } = await import("../src/datos/fuenteTablero.ts");
const { FotoDePregunta, OpcionConFoto } = await import("../src/hilo/FotosPregunta.tsx");
const { PanelTablero, DESHACER_MS } = await import("../src/paneles/PanelTablero.tsx");
const { TODOS } = await import("../src/paneles/panel-tablero-logica.ts");

type Nodo = { type: any; props: Record<string, any> };
const foto = (n: string) => ({ ruta: `/tmp/fotos/${n}.png`, ancho: 412, alto: 915 });
const leido = (respondida = false) => {
  const base = { columna: "espera-dueno", proyecto: "demo", detalle: "", prueba: "", origen: "jefe", clave: "", creado: "2026-12-24T10:00:00Z", tocado: "2026-12-24T10:00:00Z", tipo: "pregunta", contexto: "" };
  const respuesta = respondida ? { texto: "", opcion: "a", opcion_texto: "La azul", fecha: "2026-12-24T11:00:00Z" } : null;
  const con = { ...base, id: 41, titulo: "¿Qué portada va?", imagen: foto("todas"), opciones: [{ id: "a", texto: "La azul", imagen: foto("azul") }, { id: "b", texto: "La verde" }], por_defecto: "a", respuesta };
  const sin = { ...base, creado: "2026-12-23T10:00:00Z", id: 42, titulo: "¿Cómo se llama?", opciones: [] };
  return validar({ version: 1, vista: { columnas: { "espera-dueno": [con, sin] }, contadores: {} }, hecho: [], proyectos: [], pospuestosLista: [], aviso: null });
};

let datos = leido();
let guardadas: unknown[] = [];
let releidas = 0;
let falla = false;
fuenteTablero.responder = (id, r) => {
  if (falla) return Promise.reject(new Error("HTTP 502"));
  guardadas.push([id, r]);
  return Promise.resolve();
};

/** Todos los nodos del dibujo, en orden; las piezas del panel se abren y las fotos quedan como nodo (con lo que envuelven). */
function dibujar(): Nodo[] {
  k = 0;
  const sale: Nodo[] = [];
  const ir = (x: any): void => {
    if (Array.isArray(x)) return x.forEach(ir);
    if (!x || typeof x !== "object") return;
    sale.push(x);
    if (typeof x.type === "function" && ["Grupo", "Pregunta", "Cabeza", "BotonCerrar", "Espera"].includes(x.type.name)) return ir(x.type(x.props));
    if (typeof x.props?.children !== "function") ir(x.props?.children);
  };
  ir((PanelTablero as any)({ carpeta: TODOS, slugs: {}, datos, error: null, alCambiar: () => releidas++ }));
  return sale;
}
const clase = (c: string) => dibujar().filter((n) => n.props.className === c);
const quieto = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};
const textoDe = (x: any): string => (Array.isArray(x) ? x.map(textoDe).join("") : typeof x === "string" ? x : (x?.props ? textoDe(x.props.children) : ""));
/** Con fotos, contestar son dos toques: marcar la opción y «Enviar». */
const marcarYMandar = () => {
  if (!clase("ptab-op")[0]!.props["aria-pressed"]) clase("ptab-op")[0]!.props.onClick();
  clase("ptab-enviar")[0]!.props.onClick();
};
const mandar = (n: number) => clase("ptab-otra")[n]!.props.onSubmit({ preventDefault() {} });
const campo = (n: number) => dibujar().filter((x) => x.type === "textarea")[n]!;

beforeEach(() => {
  celdas = [];
  datos = leido();
  guardadas = [];
  releidas = 0;
  falla = false;
});

test("la foto de la pregunta y la de cada opción se dibujan, y contesta sólo el botón de la opción", async () => {
  const nodos = dibujar();
  assert.equal(nodos.find((n) => n.type === FotoDePregunta)?.props.foto.ruta, "/tmp/fotos/todas.png");
  const ops = nodos.filter((n) => n.type === OpcionConFoto);
  assert.deepEqual(ops.map((o) => [o.props.grupo.hay, o.props.foto?.ruta, o.props.nombre]), [[true, "/tmp/fotos/azul.png", "La azul"], [true, undefined, "La verde"]]);
  // Tocar la foto nunca elige (la agranda, FotosPregunta.tsx); con fotos, el botón de la opción sólo la marca.
  const armada = OpcionConFoto(ops[0]!.props as never) as unknown as Nodo;
  const marco = armada.props.children;
  const boton = marco.props.children;
  assert.equal(marco.props.foto.ruta, "/tmp/fotos/azul.png");
  assert.equal(boton.type, "button");
  assert.equal(armada.props.onClick, undefined);
  const enviar = () => clase("ptab-enviar")[0]!;
  assert.equal(enviar().props.disabled, true, "sin nada marcado no hay qué enviar");
  boton.props.onClick();
  await quieto();
  assert.deepEqual(guardadas, [], "marcar no manda");
  assert.equal(enviar().props.disabled, false);
  assert.match(textoDe(enviar()), /Send: A, La azul/);
  enviar().props.onClick();
  await quieto();
  assert.deepEqual(guardadas, [[41, { tipo: "pregunta", opcion: "a" }]]);
});

test("se escribe otra cosa y se manda por el mismo canal, con opciones o sin ellas; vacío no manda nada", async () => {
  assert.equal(dibujar().filter((n) => n.type === "textarea").length, 2);
  assert.equal(clase("ptab-mandar")[0]!.props.disabled, true);
  mandar(0);
  campo(0).props.onChange({ target: { value: "   " } });
  mandar(0);
  await quieto();
  assert.deepEqual(guardadas, []);
  campo(0).props.onChange({ target: { value: " Una roja " } });
  assert.equal(clase("ptab-mandar")[0]!.props.disabled, false);
  mandar(0);
  await quieto();
  assert.deepEqual(guardadas, [[41, { tipo: "pregunta", texto: "Una roja" }]]);
  assert.equal(releidas, 1);
  assert.match(textoDe(clase("ptab-hecha")[0]), /Una roja/);
});

test("lo contestado se deshace: borra la respuesta, la pregunta vuelve y lo escrito sigue ahí", async () => {
  campo(0).props.onChange({ target: { value: "Una roja" } });
  mandar(0);
  await quieto();
  assert.equal(clase("ptab-otra").length, 1, "la contestada no se ofrece de nuevo aunque el tablero no se haya refrescado");
  clase("ptab-deshacer")[0]!.props.onClick();
  await quieto();
  assert.deepEqual(guardadas[1], [41, null]);
  assert.equal(clase("ptab-deshacer").length, 0);
  assert.equal(clase("ptab-otra").length, 2);
  assert.equal(campo(0).props.value, "Una roja");
});

test("«Deshacer» sigue con el tablero ya refrescado y se va solo a los segundos", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    marcarYMandar();
    await quieto();
    datos = leido(true);
    assert.equal(clase("ptab-deshacer").length, 1);
    mock.timers.tick(DESHACER_MS - 1);
    assert.equal(clase("ptab-deshacer").length, 1);
    mock.timers.tick(1);
    assert.equal(clase("ptab-deshacer").length, 0);
  } finally {
    mock.timers.reset();
  }
});

test("si no se pudo contestar o deshacer, se dice y no se pierde nada", async () => {
  falla = true;
  marcarYMandar();
  await quieto();
  assert.equal(clase("ptab-deshacer").length, 0);
  assert.equal(clase("ptab-otra").length, 2);
  assert.match(textoDe(clase("ptab-aviso")[0]), /HTTP 502/);
  falla = false;
  marcarYMandar();
  await quieto();
  falla = true;
  clase("ptab-deshacer")[0]!.props.onClick();
  await quieto();
  assert.equal(clase("ptab-deshacer").length, 1, "se puede volver a intentar");
  assert.match(textoDe(clase("ptab-aviso")[0]), /HTTP 502/);
});

test("«sugerida» se lee en todos los temas, también con el botón apretado (4,5:1 o más)", () => {
  const css = (f: string) => readFileSync(new URL(`../src/${f}`, import.meta.url), "utf8");
  const regla = /\n\.ptab-sug \{([^}]*)\}/.exec(css("paneles/panel-tablero.css"))![1]!;
  const letra = /\n\s*color: var\((--[\w-]+)\)/.exec(regla)![1]!;
  const luz = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
  };
  const temas = [...css("temas-colores.css").matchAll(/\[data-tema="(\w+)"\] \{([^}]*)\}/g)];
  assert.ok(temas.length >= 10);
  for (const [, tema, cuerpo] of temas) {
    const de = (v: string) => new RegExp(`\\s${v}: (#[0-9a-f]{6});`).exec(cuerpo!)?.[1] ?? assert.fail(`${tema}: sin ${v}`);
    for (const fondo of ["--capa-tile", "--capa-hover"]) {
      const [a, b] = [luz(de(letra)), luz(de(fondo))];
      const r = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      assert.ok(r >= 4.5, `${tema}: ${letra} sobre ${fondo} da ${r.toFixed(2)}`);
    }
  }
});
