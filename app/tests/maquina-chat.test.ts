// Dónde corre cada chat (src/maquinas-puras.ts y src/barra/Maquina.tsx): qué ícono y qué nombre lleva, desde cualquiera de las dos
// máquinas, sin conexión, con ids que no se conocen, y que con una sola configurada no se dice nada.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import path from "node:path";
import { test } from "node:test";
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
Object.assign(globalThis, { window: globalThis, addEventListener() {}, removeEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }), location: { search: "", hash: "" }, document: { documentElement: {}, addEventListener() {}, removeEventListener() {}, getElementsByClassName: () => [], hidden: false, visibilityState: "visible" } });
let suscribir1 = false;
createRequire(import.meta.url)("react").useSyncExternalStore = (suscribir: (f: () => void) => () => void, leer: () => unknown) => {
  if (suscribir1) suscribir(() => {})();
  return leer();
};

const { renderToStaticMarkup } = await import("react-dom/server");
const { createElement: h } = await import("react");
const { cambiarIdioma } = await import("../src/i18n/index.ts");
const { fuente } = await import("../src/datos/fuente.ts");
const { maquinaDe, maquinasGuardadas, nombreMaquina, otraMaquina, tipoMaquina } = await import("../src/maquinas-puras.ts");
type Maquinas = import("../src/datos/fuente.ts").Maquinas;

let emitir: (m: Maquinas) => void = () => {};
fuente.alCambiarMaquinas = (fn) => ((emitir = fn), () => {});
fuente.maquinas = () => new Promise<Maquinas>(() => {});
const { useMaquinas } = await import("../src/maquinas.ts");
suscribir1 = true;
renderToStaticMarkup(h(() => (useMaquinas(), null)));
suscribir1 = false;
cambiarIdioma("es");
const { EtiquetaMaquina, IconoMaquina, MaquinaMigas } = await import("../src/barra/Maquina.tsx");
const { avisoDeEspera, cuerpoEspera, textoBandeja } = await import("../src/barra/useEspera.ts");

const PC = { id: "pc", nombre: "PC" };
const LAPTOP = { id: "laptop", nombre: "Laptop" };
const SOLA: Maquinas = { esta: PC, otras: [] };
/** Entrando por la PC y entrando por la laptop. */
const enPc: Maquinas = { esta: PC, otras: [{ ...LAPTOP, estado: "conectada" }] };
const enLaptop: Maquinas = { esta: LAPTOP, otras: [{ ...PC, estado: "conectada" }] };

test("el ícono sale del nombre y, si no dice nada, del id; sin pistas, el genérico", () => {
  const casos: [string, string, string][] = [
    ["pc", "PC", "pc"], ["laptop", "Laptop", "laptop"], ["x", "Notebook de casa", "laptop"], ["x", "MacBook Air", "laptop"], ["x", "PC portátil", "laptop"],
    ["x", "LAPTOP-7F3K", "laptop"], ["x", "DESKTOP-7F3K", "pc"], ["x", "MiPC", "pc"], ["x", "Escritorio", "pc"], ["servidor", "Casa", "servidor"], ["x", "home-server", "servidor"],
    ["x", "nas2", "servidor"], ["pc", "Notebook", "laptop"], ["laptop", "Azul", "laptop"], ["dell", "Dell", "otra"], ["x", "Observer", "otra"], ["x", "upcoming", "otra"], ["x", "Nasa", "otra"], ["x", "", "otra"],
  ];
  for (const [id, nombre, tipo] of casos) assert.equal(tipoMaquina(id, nombre), tipo, `${id} «${nombre}»`);
});

test("el mismo chat dice la misma máquina entrando por cualquiera de las dos", () => {
  // Un chat de la PC: sin `maquina` para la PC, con ella para la laptop. Y al revés.
  assert.deepEqual([maquinaDe(enPc, undefined)?.nombre, maquinaDe(enLaptop, "pc")?.nombre], ["PC", "PC"]);
  assert.deepEqual([maquinaDe(enPc, "laptop")?.nombre, maquinaDe(enLaptop, undefined)?.nombre], ["Laptop", "Laptop"]);
  assert.deepEqual([maquinaDe(enPc, undefined)?.tipo, maquinaDe(enLaptop, undefined)?.tipo], ["pc", "laptop"]);
  assert.deepEqual([otraMaquina(enPc, "laptop")?.id, otraMaquina(enPc, undefined), otraMaquina(enLaptop, "pc")?.id, otraMaquina(enLaptop, undefined)], ["laptop", null, "pc", null]);
});

test("con una sola máquina no se dice nada, aunque una fila traiga otra", () => {
  assert.equal(maquinaDe(SOLA, undefined), null);
  assert.equal(maquinaDe(SOLA, "laptop"), null);
  emitir(SOLA);
  for (const C of [EtiquetaMaquina, IconoMaquina, MaquinaMigas]) for (const maquina of [undefined, "laptop"]) assert.equal(renderToStaticMarkup(h(C, { maquina })), "");
});

test("sin conexión se nota con otro ícono y con palabras; conectando u otra versión, no", () => {
  const con = (estado: Maquinas["otras"][number]["estado"]): Maquinas => ({ esta: PC, otras: [{ ...LAPTOP, estado }] });
  assert.deepEqual((["sinConexion", "conectando", "soloLectura", "conectada"] as const).map((e) => maquinaDe(con(e), "laptop")?.sinConexion), [true, false, false, false]);
  assert.equal(maquinaDe(con("sinConexion"), undefined)?.sinConexion, false);
  emitir(con("sinConexion"));
  const v = renderToStaticMarkup(h(EtiquetaMaquina, { maquina: "laptop" }));
  assert.match(v, /aria-label="Corre en Laptop\. Sin conexión"/);
  assert.match(v, /data-caida=""/);
  assert.match(v, /lucide-unplug/);
  assert.match(v, />Laptop<\/span><span class="maq-c">sin conexión</);
  emitir(enPc);
  const bien = renderToStaticMarkup(h(EtiquetaMaquina, { maquina: "laptop" }));
  assert.match(bien, /aria-label="Corre en Laptop"/);
  assert.match(bien, /lucide-laptop/);
  assert.doesNotMatch(bien, /data-caida|sin conexión/);
  assert.equal(renderToStaticMarkup(h(EtiquetaMaquina, { maquina: undefined, soloOtra: true })), "");
});

test("un id que no está en la configuración se ve con su id, genérico y sin conexión", () => {
  assert.deepEqual(maquinaDe(enPc, "vieja"), { id: "vieja", nombre: "Vieja", tipo: "otra", esta: false, sinConexion: true });
  // Sin nombre puesto, el nombre es el id: se ve como lo muestra la propia máquina.
  assert.equal(nombreMaquina({ esta: { id: "laptop", nombre: "Laptop" }, otras: [{ id: "pc", nombre: "pc", estado: "conectada" }] }, "pc"), "PC");
});

test("el color elegido tiñe el ícono y nunca va sin el nombre", () => {
  emitir({ esta: PC, otras: [{ ...LAPTOP, color: "#d9a441", estado: "conectada" }] });
  const v = renderToStaticMarkup(h(EtiquetaMaquina, { maquina: "laptop" }));
  assert.match(v, /--maq:#d9a441/);
  assert.match(v, />Laptop</);
  assert.doesNotMatch(renderToStaticMarkup(h(EtiquetaMaquina, { maquina: undefined })), /--maq/);
});

test("el aviso de un chat que espera nombra la máquina sólo si es otra, y con terminoTodo dice Listo, ya está todo", () => {
  assert.equal(cuerpoEspera("pide", "Laptop"), "Laptop: Pide un permiso o una respuesta");
  assert.equal(cuerpoEspera("pide", undefined), "Pide un permiso o una respuesta");
  const listo = { id: "s1", nombre: "carrito nuevo", vivo: true, ocupado: false, espera: { motivo: "listo" as const, desde: 10 } } as never;
  assert.deepEqual(avisoDeEspera(listo, undefined), { titulo: "Listo, ya está todo", cuerpo: "carrito nuevo" });
  assert.deepEqual(avisoDeEspera(listo, "Laptop"), { titulo: "Listo, ya está todo", cuerpo: "Laptop: carrito nuevo" });
});

test("la bandeja separa los chats que te necesitan de los que terminaron, y el aviso dice cuál de las dos cosas es", () => {
  assert.equal(textoBandeja(2, 1, 0), "2 chats te necesitan · 1 chat terminó");
  assert.equal(textoBandeja(0, 3, 0), "3 chats terminaron");
  assert.equal(textoBandeja(0, 0, 0), "");
  assert.equal(new Set((["pide", "pregunta", "corto", "listo"] as const).map((m) => cuerpoEspera(m, undefined))).size, 4);
});

test("lo guardado sirve para el primer dibujo: los nombres están y las otras, conectando; lo roto se descarta", () => {
  assert.deepEqual(maquinasGuardadas(JSON.stringify(enPc)), { esta: PC, otras: [{ ...LAPTOP, estado: "conectando" }] });
  for (const x of [null, "", "{", "null", JSON.stringify(SOLA), '{"esta":{"id":1},"otras":[{}]}']) assert.equal(maquinasGuardadas(x), null);
});
