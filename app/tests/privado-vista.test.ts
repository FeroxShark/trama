import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { en } from "../src/i18n/en.ts";
import { es } from "../src/i18n/es.ts";
import { cambiarIdioma, idioma, t } from "../src/i18n/index.ts";
import { ARNESES, ARNES_DEFECTO, arnesDe, codigoErrorEnvio, etiquetaArnes, metaChat } from "../src/privado/arnes.ts";
import { aplicar, reconstruir, vaciar } from "../src/privado/hilo.ts";
import { controlarVista, haySeleccion, type DocVista, type EstadoVista } from "../src/privado/vista.ts";
import type { ItemPrivado, Pantalla, Res } from "../src/privado/tipos.ts";

type Evento = Extract<ItemPrivado, { t: "ev" }>["e"];
const parcial = (texto: string): Evento => ({ tipo: "parcial", texto });
const mensaje = (texto: string, det: Extract<Evento, { tipo: "mensaje" }>["det"] = []): Evento => ({
  tipo: "mensaje", mid: null, texto, herramientas: det.map((d) => d.nombre), modelo: null, det,
});
const fin = (error: string | null): Evento => ({ tipo: "fin", error, ttl: null });
const yo: ItemPrivado = { t: "yo", texto: "Revisá el índice", ts: 1 };
const durante = ({ e, ts }: { e: Evento; ts: number }): ItemPrivado => ({ t: "ev", e, ts });

test("acumula el parcial y lo reemplaza con el mensaje entero", () => {
  const inicial = aplicar(vaciar(), yo);
  const aMedias = [parcial("El ín"), parcial("dice")].reduce(aplicar, inicial);
  assert.equal(aMedias.parcial, "El índice");
  assert.deepEqual(aMedias.lineas, [yo]);
  assert.deepEqual(aplicar(aMedias, mensaje("El índice está listo.")), {
    ...vaciar(),
    lineas: [yo, { t: "asistente", texto: "El índice está listo." }],
  });
});

test("asocia el resultado con su herramienta por id", () => {
  const llamadas = mensaje("", [
    { id: "primera", nombre: "Leer", entrada: {} },
    { id: "segunda", nombre: "Leer", entrada: {} },
  ]);
  const antes = aplicar(vaciar(), llamadas);
  const conResultado = aplicar(antes, { tipo: "resultado", id: "primera", texto: "Índice", error: false });
  assert.deepEqual(conResultado.lineas, [
    { t: "herramienta", id: "primera", nombre: "Leer", resultado: { texto: "Índice", error: false } },
    { t: "herramienta", id: "segunda", nombre: "Leer", resultado: null },
  ]);
  assert.equal(aplicar(antes, { tipo: "resultado", id: "otra", texto: "Otro", error: true }), antes);
  assert.deepEqual(antes.lineas[0], { t: "herramienta", id: "primera", nombre: "Leer", resultado: null });
});

test("el fin con error conserva lo escrito y cierra el parcial", () => {
  const estado = [parcial("Alcancé a leer"), fin("Se cortó")].reduce(aplicar, vaciar());
  assert.deepEqual(estado, {
    ...vaciar(),
    lineas: [{ t: "asistente", texto: "Alcancé a leer" }, { t: "error", texto: "Se cortó" }],
  });
  assert.deepEqual(aplicar(vaciar(), fin(null)), vaciar());
});

test("un aviso de nota aparece en el hilo privado", () => {
  const texto = "mcp.json tiene un error (JSON inválido): este turno va sin MCP";
  const estado = aplicar(vaciar(), { tipo: "aviso", aviso: { clase: "nota", texto, grave: false } });
  assert.deepEqual(estado, { ...vaciar(), lineas: [{ t: "aviso", texto }] });
});

test("el historial reconstruye lo que se vio en vivo y no duplica eventos que se cruzaron con su lectura", () => {
  const eventos = [parcial("Datos"), mensaje("Datos listos"), fin(null)];
  const vivo = eventos.reduce(aplicar, aplicar(vaciar(), yo));
  const items = [yo, ...eventos.map((e, i) => durante({ e, ts: i + 2 }))];
  assert.deepEqual(reconstruir(items, []), vivo);
  assert.deepEqual(reconstruir(items.slice(0, 3), eventos.slice(1)), vivo);
  assert.deepEqual(reconstruir(items.slice(0, 2), eventos), vivo);
});

test("vaciar descarta las líneas y el texto en curso", () => {
  const limpio = vaciar();
  const lleno = aplicar(aplicar(limpio, yo), parcial("Algo más"));
  assert.notDeepEqual(lleno, limpio);
  assert.deepEqual(vaciar(), { lineas: [], parcial: "", pensando: "", hace: null, comandos: [] });
  assert.notEqual(vaciar().lineas, lleno.lineas);
});

test("Privado tiene las mismas claves y variables en los dos idiomas", () => {
  const claves = (diccionario: object) => Object.keys(diccionario).filter((k) => k.startsWith("privado.")).sort();
  const ingles = claves(en) as (keyof typeof en)[];
  assert.ok(ingles.length > 0);
  assert.deepEqual(claves(es), ingles);
  const variables = (texto: string) => Array.from(texto.matchAll(/\{(\w+)\}/g), (m) => m[1]).sort();
  for (const clave of ingles) {
    assert.ok(en[clave] && es[clave], clave);
    assert.deepEqual(variables(es[clave]), variables(en[clave]), clave);
  }
  for (const codigo of ["frase", "montaje", "red", "gocryptfs", "tiempo", "existe", "abierta", "ocupado",
    "cerrada", "nombre", "modelo", "gpu-ocupada", "arranque", "espera", "slots", "volcado", "lanzar", "falta", "falta-dsh", "modelo-caido", "generico"]) {
    assert.ok(ingles.some((k) => k === `privado.error.${codigo}`), codigo);
  }
  // Cada texto de error tiene que estar en la lista de la vista; si no, sale «Algo salió mal».
  const fuente = readFileSync(new URL("../src/privado/ChatPrivado.tsx", import.meta.url), "utf8");
  const lista = /const ERRORES = \[([^\]]*)\]/.exec(fuente)?.[1] ?? "";
  for (const clave of ingles.filter((k) => k.startsWith("privado.error.") && k !== "privado.error.generico")) {
    assert.ok(lista.includes(`"${clave.slice("privado.error.".length)}"`), `${clave} falta en ERRORES`);
  }
});

test("los archivos de la vista quedan aislados de los almacenes y canales de chat", () => {
  const dir = new URL("../src/privado/", import.meta.url);
  const prohibido = /localStorage|sessionStorage|indexedDB|volver|fuente|window\.hilos|console\.|document\.title|\bNotification\b/;
  // latido.ts entra porque sólo mueve nodos por clase (los spinners): no lee ni guarda datos.
  // ui/apoyo.tsx (el Tooltip) entra porque sólo dibuja: recibe el texto por props y no lee ni guarda datos.
  const importPermitido = /^(?:react|lucide-react|\.\.\/i18n\/[^/]+|\.\.\/hilo\/(?:markdown|dictado)\.ts|\.\.\/barra\/latido\.ts|\.\.\/ui\/apoyo\.tsx|\.\/[^/]+)$/;
  const archivos = readdirSync(dir);
  assert.ok(archivos.includes("Privado.tsx"));
  for (const nombre of archivos) {
    const texto = readFileSync(new URL(nombre, dir), "utf8");
    assert.doesNotMatch(texto, prohibido, nombre);
    for (const [, ruta] of texto.matchAll(/^import (?!type )[^'"]*["']([^'"]+)["']/gm)) {
      assert.match(ruta, importPermitido, nombre);
    }
  }
});

function docFalso() {
  const oyentes = { visibilitychange: new Set<() => void>(), selectionchange: new Set<() => void>() };
  let hidden = false;
  let texto = "";
  let campo: { selectionStart: number; selectionEnd: number } | null = null;
  const doc: DocVista = {
    get hidden() { return hidden; },
    get activeElement() { return campo; },
    getSelection: () => ({ isCollapsed: texto.length === 0, toString: () => texto }),
    addEventListener(tipo, fn) { oyentes[tipo].add(fn); },
    removeEventListener(tipo, fn) { oyentes[tipo].delete(fn); },
  };
  return {
    doc,
    oyentes,
    ocultar(v: boolean) {
      hidden = v;
      for (const fn of [...oyentes.visibilitychange]) fn();
    },
    seleccionar(s: string) {
      texto = s;
      for (const fn of [...oyentes.selectionchange]) fn();
    },
    campo(inicio: number, fin: number) {
      campo = { selectionStart: inicio, selectionEnd: fin };
      for (const fn of [...oyentes.selectionchange]) fn();
    },
  };
}

test("controlarVista: pide vista(true) al montar y retiene la vista hasta la respuesta", async () => {
  const { doc } = docFalso();
  const pedidos: [boolean, boolean | undefined][] = [];
  const estados: EstadoVista[] = [];
  const { promise, resolve } = Promise.withResolvers<Res<{ pantalla: Pantalla | null }>>();
  const ctrl = controlarVista({
    doc,
    vista(visible, seleccion) {
      pedidos.push([visible, seleccion]);
      return visible ? promise : Promise.resolve({ ok: true, pantalla: null });
    },
    alCambiar(e) { estados.push(e); },
  });
  assert.deepEqual(pedidos, [[true, undefined]]);
  assert.deepEqual(estados, [{ lista: false, pantalla: null, error: null }]);

  resolve({ ok: true, pantalla: "negro" });
  await promise;
  await Promise.resolve();
  assert.deepEqual(estados.at(-1), { lista: true, pantalla: "negro", error: null });

  ctrl.cerrar();
  assert.deepEqual(pedidos, [[true, undefined], [false, false]]);
});

test("controlarVista: lleva selectionchange en memoria y limpia al desmontar o al ocultarse el documento", async () => {
  const falso = docFalso();
  const pedidos: [boolean, boolean | undefined][] = [];
  const estados: EstadoVista[] = [];
  const ctrl = controlarVista({
    doc: falso.doc,
    vista: async (visible, seleccion) => {
      pedidos.push([visible, seleccion]);
      return { ok: true, pantalla: visible ? "negro" : null };
    },
    alCambiar(e) { estados.push(e); },
  });
  await Promise.resolve();
  assert.equal(estados.at(-1)?.lista, true);

  // Seleccionar y luego soltar deja marcada la selección en memoria (PRIMARY ya la guardó).
  falso.seleccionar("secreto");
  assert.equal(haySeleccion(falso.doc), true);
  falso.seleccionar("");
  assert.equal(haySeleccion(falso.doc), false);

  // Ocultar el documento avisa vista(false, true), retira la vista y resetea el indicador.
  falso.ocultar(true);
  assert.deepEqual(pedidos.at(-1), [false, true]);
  assert.equal(estados.at(-1)?.lista, false);

  // Al volver a mostrarse el documento pide vista(true) otra vez.
  falso.ocultar(false);
  assert.deepEqual(pedidos.at(-1), [true, undefined]);
  assert.equal(estados.at(-1)?.lista, false);
  await Promise.resolve();
  assert.equal(estados.at(-1)?.lista, true);

  // Al desmontar sin nueva selección pasa false; una selección en campo de texto sí cuenta.
  falso.campo(2, 5);
  assert.equal(haySeleccion(falso.doc), true);
  ctrl.cerrar();
  assert.deepEqual(pedidos.at(-1), [false, true]);
  assert.equal(falso.oyentes.selectionchange.size, 0);
  assert.equal(falso.oyentes.visibilitychange.size, 0);
});

test("controlarVista: con documento oculto al montar no pide vista(true), e ignora respuestas viejas", async () => {
  const falso = docFalso();
  falso.ocultar(true);
  const pedidos: [boolean, boolean | undefined][] = [];
  const estados: EstadoVista[] = [];
  const pendiente = Promise.withResolvers<Res<{ pantalla: Pantalla | null }>>();
  const ctrl = controlarVista({
    doc: falso.doc,
    vista(visible, seleccion) {
      pedidos.push([visible, seleccion]);
      return visible ? pendiente.promise : Promise.resolve({ ok: true, pantalla: null });
    },
    alCambiar(e) { estados.push(e); },
  });
  assert.deepEqual(pedidos, []);
  assert.deepEqual(estados, [{ lista: false, pantalla: null, error: null }]);

  // Al hacerse visible pide vista(true), pero desmontar antes de la respuesta la descarta y avisa false.
  falso.ocultar(false);
  assert.deepEqual(pedidos, [[true, undefined]]);
  ctrl.cerrar();
  assert.deepEqual(pedidos, [[true, undefined], [false, false]]);
  pendiente.resolve({ ok: true, pantalla: "negro" });
  await pendiente.promise;
  await Promise.resolve();
  assert.equal(estados.at(-1)?.lista, false);
});

test("Privado.tsx no pinta Abierto mientras vista.lista sea false", () => {
  const fuente = readFileSync(new URL("../src/privado/Privado.tsx", import.meta.url), "utf8");
  assert.match(fuente, /controlarVista\(/);
  assert.match(fuente, /estado\.abierta\s*&&\s*!vista\.lista/);
});

test("arnés de Privado: dos opciones locales con Claude Code por defecto y texto discreto", (tTest) => {
  const previo = idioma();
  tTest.after(() => cambiarIdioma(previo));
  assert.deepEqual(ARNESES, ["claude", "dsh"]);
  assert.equal(ARNES_DEFECTO, "claude");
  assert.equal(arnesDe(undefined), "claude");
  assert.equal(arnesDe({}), "claude");
  assert.equal(arnesDe({ arnes: "claude" }), "claude");
  assert.equal(arnesDe({ arnes: "dsh" }), "dsh");

  cambiarIdioma("es");
  assert.equal(etiquetaArnes("claude"), "Claude Code");
  assert.equal(etiquetaArnes("dsh"), "DeepSeek Harness");
  assert.equal(metaChat("claude", "Qwen 3.8 sin censura"), "Claude Code · Qwen 3.8 sin censura");
  assert.equal(metaChat("dsh", "Qwen 3.8 sin censura"), "DeepSeek Harness · Qwen 3.8 sin censura");
  assert.equal(metaChat("dsh", null), "DeepSeek Harness");

  const fuente = readFileSync(new URL("../src/privado/Privado.tsx", import.meta.url), "utf8");
  assert.match(fuente, /puente\.nuevo\(proyecto,\s*\{\s*arnes\s*\}\)/);
  assert.match(fuente, /ARNES_DEFECTO/);
});

test("si enviar en un chat de dsh devuelve falta, avisa que falta DeepSeek Harness o node", (tTest) => {
  const previo = idioma();
  tTest.after(() => cambiarIdioma(previo));
  assert.equal(codigoErrorEnvio("falta", "dsh"), "falta-dsh");
  assert.equal(codigoErrorEnvio("falta", "claude"), "falta");
  assert.equal(codigoErrorEnvio("modelo", "dsh"), "modelo");
  assert.equal(codigoErrorEnvio("sin-dsh", "dsh"), "falta-dsh");

  cambiarIdioma("es");
  assert.equal(t(`privado.error.${codigoErrorEnvio("falta", "dsh")}` as "privado.error.falta-dsh"), "Falta DeepSeek Harness o node en esta máquina.");
  assert.equal(t(`privado.error.${codigoErrorEnvio("falta", "claude")}` as "privado.error.falta"), "Falta un requisito para usar Privado.");

  cambiarIdioma("en");
  assert.equal(t(`privado.error.${codigoErrorEnvio("falta", "dsh")}` as "privado.error.falta-dsh"), "DeepSeek Harness or node is missing on this machine.");
});

test("ChatPrivado muestra cabecera con título, arnés y modelo, y usa codigoErrorEnvio al mandar", () => {
  const fuente = readFileSync(new URL("../src/privado/ChatPrivado.tsx", import.meta.url), "utf8");
  assert.match(fuente, /pv-chat-cabecera/);
  assert.match(fuente, /metaChat\(arnes,\s*modelo\)/);
  assert.match(fuente, /setError\(codigoErrorEnvio\(r\.error,\s*arnes\)\)/);
});
