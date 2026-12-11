// El enganche de la memoria buscable en la barra (src/barra/memoria-enganche.tsx): Ctrl+K y la lupa abren el modal, Esc lo cierra, y el
// acierto elegido abre el hilo, el ítem del tablero o el archivo según su fuente. Sin DOM: la lógica, el render y que la barra los use.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import path from "node:path";
import { beforeEach, test } from "node:test";
import { fileURLToPath } from "node:url";
import { transformSync } from "esbuild";
import type { AciertoMemoria } from "../src/puente.ts";
import type { Acciones } from "../src/barra/memoria-enganche.tsx";

registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith(".") && !path.extname(spec) && ctx.parentURL?.includes("src")) {
      const base = path.join(path.dirname(fileURLToPath(ctx.parentURL)), spec);
      for (const f of [base + ".ts", base + ".tsx", path.join(base, "index.ts")])
        if (existsSync(f)) return next(path.relative(path.dirname(fileURLToPath(ctx.parentURL)), f).replace(new RegExp("\\\\", "g"), "/").replace(new RegExp("^(?!\\.)"), "./"), ctx);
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

const noop = () => {};
Object.assign(globalThis, {
  window: globalThis,
  addEventListener: noop,
  removeEventListener: noop,
  matchMedia: () => ({ matches: false, addEventListener: noop, removeEventListener: noop }),
  location: { search: "", hash: "" },
  document: {
    documentElement: { addEventListener: noop, removeEventListener: noop, dataset: {}, setAttribute: noop, removeAttribute: noop, style: { setProperty: noop, removeProperty: noop } },
    addEventListener: noop,
    removeEventListener: noop,
    getElementsByClassName: () => [],
    hidden: false,
    visibilityState: "visible",
  },
});
createRequire(import.meta.url)("react").useSyncExternalStore = (_suscribir: unknown, leer: () => unknown) => leer();

const { renderToStaticMarkup } = await import("react-dom/server");
const { createElement: h } = await import("react");
const { cambiarIdioma } = await import("../src/i18n/index.ts");
const { ATAJOS, es } = await import("../src/atajos.ts");
const { teclaDe } = await import("../src/barra/BuscarMemoria.tsx");
const { abreMemoria, destinoDe, abrirAcierto, BotonMemoria, AvisoApagada } = await import("../src/barra/memoria-enganche.tsx");

beforeEach(() => cambiarIdioma("es"));

const tecla = (key: string, mas = {}) => ({ key, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, defaultPrevented: false, ...mas });

test("Ctrl+K (o ⌘K) abre la memoria y Esc la cierra", () => {
  assert.ok(abreMemoria(tecla("k", { ctrlKey: true }), false));
  assert.ok(abreMemoria(tecla("k", { metaKey: true }), false));
  assert.ok(!abreMemoria(tecla("k"), false));
  assert.deepEqual(teclaDe("Escape", 0, 0), { que: "cerrar" });
});

test("Ctrl+K no se dispara si el campo donde se escribe ya lo usó, componiendo, ni con otro diálogo abierto", () => {
  assert.ok(!abreMemoria(tecla("k", { ctrlKey: true, defaultPrevented: true }), false));
  assert.ok(!abreMemoria(tecla("k", { ctrlKey: true, isComposing: true }), false));
  assert.ok(!abreMemoria(tecla("k", { ctrlKey: true }), true));
});

test("el buscador de hilos pasa a Ctrl+F y la lista de atajos documenta los dos", () => {
  assert.equal(ATAJOS.buscar.desc, "memoria.atajo");
  assert.deepEqual(ATAJOS.buscar.teclas, [["Ctrl", "K"]]);
  assert.deepEqual(ATAJOS.filtrar.teclas, [["Ctrl", "F"]]);
  assert.ok(es("filtrar", tecla("f", { ctrlKey: true })) && !es("filtrar", tecla("k", { ctrlKey: true })));
});

test("la lupa tiene nombre accesible y avisa que abre un diálogo", () => {
  const html = renderToStaticMarkup(h(BotonMemoria, { abierto: false, alClic: noop }));
  assert.match(html, /aria-label="Buscar en la memoria"/);
  assert.match(html, /aria-haspopup="dialog"/);
  assert.match(html, /data-tip="Buscar en la memoria · Ctrl\+K"/);
});

test("con la memoria apagada se dice cómo activarla en Ajustes", () => {
  const html = renderToStaticMarkup(h(AvisoApagada, { alAjustes: noop }));
  assert.match(html, /Ajustes → Activar la memoria buscable/);
  assert.match(html, /<button/);
});

const acierto = (mas: Partial<AciertoMemoria>): AciertoMemoria => ({
  fuente: "doc",
  clave: "k",
  titulo: "Inventado",
  ruta: "/tmp/inventado/guia.md",
  linea_inicio: 3,
  linea_fin: 9,
  proyecto: "",
  fecha: 0,
  fragmento: "x",
  puntaje: 1,
  origen: "palabras",
  maquina: "",
  ...mas,
});

const registro = (hay: string[] = [], abre = true) => {
  const hechos: string[] = [];
  const acciones: Acciones = {
    hayHilo: (id) => hay.includes(id),
    abrirHilo: (id) => void hechos.push(`hilo ${id}`),
    abrirItem: (id) => void hechos.push(`item ${typeof id} ${id}`),
    abrirArchivo: async (ruta) => (hechos.push(`archivo ${ruta}`), abre),
    ver: (ruta, linea) => void hechos.push(`ver ${ruta}:${linea}`),
    sinAcceso: (ruta, maquina) => void hechos.push(`sin acceso ${maquina} ${ruta}`),
  };
  return { hechos, acciones };
};

const hilo = (mas: Partial<AciertoMemoria> = {}) => acierto({ fuente: "hilo", ruta: "/tmp/inventado/hilos/20260101-000000-1.hilo", ...mas });

test("elegir un hilo lo abre; si ya no está en la barra, se ve su archivo", async () => {
  const con = registro(["20260101-000000-1"]);
  await abrirAcierto(hilo(), con.acciones);
  assert.deepEqual(con.hechos, ["hilo 20260101-000000-1"]);
  const sin = registro();
  await abrirAcierto(hilo(), sin.acciones);
  assert.deepEqual(sin.hechos, ["ver /tmp/inventado/hilos/20260101-000000-1.hilo:3"]);
});

test("elegir un ítem del tablero pide ese ítem, con su id numérico (y el prefijo si es de otra máquina)", async () => {
  const r = registro();
  await abrirAcierto(acierto({ fuente: "tablero", clave: "tablero:2527" }), r.acciones);
  await abrirAcierto(acierto({ fuente: "tablero", clave: "tablero:7", maquina: "portatil" }), r.acciones);
  assert.deepEqual(r.hechos, ["item number 2527", "item string portatil:7"]);
});

test("elegir un documento o una nota abre el archivo; si la app del sistema no puede, el visor", async () => {
  const bien = registro();
  await abrirAcierto(acierto({}), bien.acciones);
  await abrirAcierto(acierto({ fuente: "memoria" }), bien.acciones);
  assert.deepEqual(bien.hechos, ["archivo /tmp/inventado/guia.md", "archivo /tmp/inventado/guia.md"]);
  const mal = registro([], false);
  await abrirAcierto(acierto({}), mal.acciones);
  assert.deepEqual(mal.hechos, ["archivo /tmp/inventado/guia.md", "ver /tmp/inventado/guia.md:3"]);
});

test("lo de otra máquina nunca abre un archivo de ésta: hilo conocido sí, el resto avisa", async () => {
  assert.deepEqual(destinoDe(hilo({ maquina: "portatil" })), { que: "hilo", id: "portatil:20260101-000000-1" });
  const r = registro();
  await abrirAcierto(hilo({ maquina: "portatil" }), r.acciones);
  await abrirAcierto(acierto({ maquina: "portatil" }), r.acciones);
  assert.deepEqual(r.hechos, ["sin acceso portatil /tmp/inventado/hilos/20260101-000000-1.hilo", "sin acceso portatil /tmp/inventado/guia.md"]);
});

test("la barra usa el enganche: atajo, lupa y modal", () => {
  const barra = readFileSync(new URL("../src/barra/Barra.tsx", import.meta.url), "utf8");
  for (const uso of ['es("filtrar"', "abreMemoria(", "<BotonMemoria", "<MemoriaDeLaBarra"]) assert.ok(barra.includes(uso), uso);
});
