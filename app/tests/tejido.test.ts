// Actualizar en la computadora: cada paso de verdad teje un hilo del logo, la cabecera de la barra dice qué pasa en cada estado, la espera
// ofrece «Reiniciar igual» desde el principio y el instalador que reinicia el motor sin avisar igual dispara el corte.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { transformSync } from "esbuild";
import { isValidElement, type ReactElement, type ReactNode } from "react";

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
    if (url.endsWith(".css")) return { format: "module", source: "", shortCircuit: true };
    if (!url.endsWith(".tsx")) return next(url, ctx);
    const { code } = transformSync(readFileSync(fileURLToPath(url), "utf8"), { loader: "tsx", format: "esm", jsx: "automatic", sourcefile: url });
    return { format: "module", source: code, shortCircuit: true };
  },
});
Object.assign(globalThis, { location: { search: "?idioma=es" }, window: {} });

const { hilosDe, hilosWindows, motivoError, tramosDe, textoFalta, palabraWindows, anotarWindows, arrancoWindows } = await import("../src/barra/tejido.ts");
const { Actualizando, Esperando, Fallo, Instalada } = await import("../src/barra/CabeceraAct.tsx");
const { faltaMs } = await import("../src/ui/avance-logica.ts");
const { EsperaTrama } = await import("../src/barra/EsperaTrama.tsx");
const { crearSecuencia } = await import("../src/actualizando.ts");

const v = "0.3.92";

test("cada paso terminado teje un hilo y el que corre late", () => {
  const paso = (p: "bajando" | "compilando" | "motor" | "ventana") => hilosDe({ fase: "instalando", version: v, paso: p });
  assert.deepEqual(paso("bajando"), ["corre", "falta", "falta", "falta"]);
  assert.deepEqual(paso("compilando"), ["hecho", "corre", "falta", "falta"]);
  assert.deepEqual(paso("motor"), ["hecho", "hecho", "corre", "falta"]);
  assert.deepEqual(paso("ventana"), ["hecho", "hecho", "hecho", "corre"]);
});

test("sin nada pedido el logo queda como siempre; preparada y esperando, dos hilos; el error rompe el del paso que andaba", () => {
  assert.equal(hilosDe({ fase: "nada", preparacion: "preparando", version: v }), null);
  assert.equal(hilosDe({ fase: "hecho", version: v }), null);
  assert.deepEqual(hilosDe({ fase: "esperando", version: v, preparacion: "lista", espera: ["a"] }), ["hecho", "hecho", "falta", "falta"]);
  assert.deepEqual(hilosDe({ fase: "esperando", version: v, preparacion: "preparando" }), ["corre", "falta", "falta", "falta"]);
  assert.deepEqual(hilosDe({ fase: "error", error: "x" }, "compilando"), ["hecho", "roto", "falta", "falta"]);
});

test("en Windows los hilos siguen el porcentaje de la bajada", () => {
  assert.deepEqual(hilosWindows({ fase: "descargando", progreso: 10 }), ["corre", "falta", "falta", "falta"]);
  assert.deepEqual(hilosWindows({ fase: "descargando", progreso: 60 }), ["hecho", "hecho", "corre", "falta"]);
  assert.equal(hilosWindows({ fase: "al-dia" }), null);
});

test("el logo tejido y el del corte son los mismos cuatro hilos", () => {
  const hilos = /export const HILOS = (\[.*\]);/.exec(readFileSync(new URL("../src/barra/MarcaTejida.tsx", import.meta.url), "utf8"))![1];
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  for (const d of JSON.parse(hilos) as string[]) assert.ok(html.includes(`d="${d}"`), d);
});

type Props = { children?: ReactNode; onClick?: () => void };
const botones = (n: ReactNode, out: ReactElement<Props>[] = []): ReactElement<Props>[] => {
  if (Array.isArray(n)) n.forEach((x) => botones(x, out));
  else if (isValidElement<Props>(n)) {
    if (n.type === "button") out.push(n);
    botones(n.props.children, out);
  }
  return out;
};

test("«Reiniciar igual» está desde el principio de la espera, con el aviso de lo que corta", () => {
  const toques: string[] = [];
  const arbol = EsperaTrama({ espera: ["Copias"], que: "1 líder trabajando", preparando: false, alCancelar: () => toques.push("cancelar"), alIgual: () => toques.push("ya") });
  const [cancelar, igual] = botones(arbol);
  assert.match(String(igual.props.children), /Reiniciar igual|Restart anyway/);
  assert.match(JSON.stringify(arbol), /(corta las respuestas|cuts off the replies)[^"]*1 líder trabajando/);
  igual.props.onClick!();
  cancelar.props.onClick!();
  assert.deepEqual(toques, ["ya", "cancelar"]);
});

test("instalando, la caída del motor muestra el corte aunque el motor no haya avisado", () => {
  const vistos: string[] = [];
  let rendirse = () => {};
  const s = crearSecuencia({ pantalla: { paso: (n, velo) => vistos.push(`${n}${velo ? "v" : ""}`), fin: () => vistos.push("fin") }, llega: false, seRinde: (fn) => (rendirse = fn) });
  s.instalando(true);
  s.motorCaido();
  assert.deepEqual(vistos, ["1v", "2v"]);
  rendirse();
  assert.deepEqual(vistos, ["1v", "2v", "fin"], "si el motor no vuelve, el cartel se destapa");
});

test("el motivo del error se dice en llano; lo que no se reconoce, sin adivinar", () => {
  const casos: [string, string][] = [
    ["fatal: unable to access 'https://github.com/x/y.git/': Could not resolve host: github.com", "tj.motivoRed"],
    ["npm error code ENOSPC", "tj.motivoDisco"],
    ["fatal: write error: No space left on device", "tj.motivoDisco"],
    ["app: no toqué nada, sigue andando la instalación desde /x (proceso 9, desde las 10:00); probá de nuevo cuando termine", "tj.motivoOtro"],
    ["app: la compilación falló (ver /tmp/build.log)", "tj.motivoCompilar"],
    ["\u0001i18n:main.tramaInterrumpida\u0001\u0001", "tj.motivoCortada"],
    ["fatal: unable to access '/home/x/.gitconfig': Permission denied", "tj.motivoOtraCosa"],
    ["bash motor/scripts/instalar-producto.sh", "tj.motivoOtraCosa"],
  ];
  for (const [crudo, clave] of casos) assert.equal(motivoError(crudo), clave, crudo);
  for (const idioma of ["es", "en"]) {
    const dicc = readFileSync(new URL(`../src/i18n/${idioma}.ts`, import.meta.url), "utf8");
    for (const [, clave] of casos) assert.ok(dicc.includes(`"${clave}":`), `${idioma} ${clave}`);
  }
});

/** Todo lo que se ve de un bloque de la cabecera: sus textos y sus botones, abriendo los componentes sin estado. */
function ver(n: ReactNode, out: { textos: string[]; botones: Record<string, () => void> } = { textos: [], botones: {} }, enBoton = false): typeof out {
  if (Array.isArray(n)) n.forEach((x) => ver(x, out, enBoton));
  else if (typeof n === "string" || typeof n === "number") out.textos.push(String(n));
  else if (isValidElement<Props>(n)) {
    if (typeof n.type === "function") ver((n.type as (p: unknown) => ReactNode)(n.props), out, enBoton);
    else {
      if (n.type === "button") out.botones[ver(n.props.children).textos.join("")] = n.props.onClick!;
      ver(n.props.children, out, enBoton);
    }
  }
  return out;
}
const dice = (n: ReactNode) => ver(n).textos.join(" | ");
const nada = () => {};

test("actualizando: el paso, lo que falta sólo si hay con qué, y «Ver las notas»", () => {
  const hilos = hilosDe({ fase: "instalando", version: v, paso: "compilando" })!;
  const con = Actualizando({ paso: "compilando", hilos, falta: 108_000, alNotas: nada });
  assert.match(dice(con), /Actualizando Trama/);
  assert.match(dice(con), /Compilando, paso 2 de 4/);
  assert.match(dice(con), /Falta cerca de 2 min/);
  assert.deepEqual(Object.keys(ver(con).botones), ["Ver las notas"]);
  assert.doesNotMatch(dice(Actualizando({ paso: "compilando", hilos, falta: null, alNotas: nada })), /Falta/);
  assert.match(dice(Actualizando({ hilos, falta: null })), /Preparando/);
  assert.deepEqual(Object.keys(ver(Actualizando({ hilos, falta: null })).botones), [], "sin notas no hay botón que no haga nada");
});

test("un paso que se calló ofrece el registro en vez de estimar", () => {
  const n = Actualizando({ paso: "compilando", hilos: ["hecho", "corre", "falta", "falta"], falta: null, lento: true, alNotas: nada, alRegistro: nada });
  assert.match(dice(n), /Tarda más de lo normal/);
  assert.deepEqual(Object.keys(ver(n).botones), ["Ver registro"]);
});

test("esperando: a quién, lo que corta «Reiniciar igual» y cancelar", () => {
  const toques: string[] = [];
  const n = Esperando({ hilos: ["hecho", "hecho", "falta", "falta"], espera: ["Copias"], que: "1 líder trabajando", preparando: false, alCancelar: () => toques.push("c"), alIgual: () => toques.push("ya") });
  assert.match(dice(n), /Esperando para actualizar/);
  assert.match(dice(n), /Copias/);
  assert.match(dice(n), /1 líder trabajando/);
  const b = ver(n).botones;
  b["Reiniciar igual"]();
  b["Cancelar espera"]();
  assert.deepEqual(toques, ["ya", "c"]);
});

test("error: el motivo en llano, en qué versión seguís, reintentar, registro y descartar", () => {
  const n = Fallo({ hilos: ["roto", "falta", "falta", "falta"], texto: "Could not resolve host", instalada: "0.3.91", alReintentar: nada, alRegistro: nada, alDescartar: nada });
  assert.match(dice(n), /No se pudo actualizar/);
  assert.match(dice(n), /No hay conexión a internet\./);
  assert.match(dice(n), /Seguís en la 0\.3\.91\./);
  assert.deepEqual(Object.keys(ver(n).botones), ["Reintentar", "Ver registro", "Descartar"]);
  assert.deepEqual(Object.keys(ver(Fallo({ hilos: null, texto: "x", instalada: "", alReintentar: nada, alDescartar: nada })).botones), ["Reintentar", "Descartar"]);
});

test("recién instalada: reiniciar la ventana y las notas", () => {
  const n = Instalada({ version: v, alReiniciar: nada, alNotas: nada });
  assert.match(dice(n), /Trama 0\.3\.92 instalada/);
  assert.deepEqual(Object.keys(ver(n).botones), ["Reiniciar la ventana", "Ver las notas"]);
});

test("los tramos: llenos los hechos; el que corre, según lo medido o latiendo, nunca lleno antes de tiempo", () => {
  const h = ["hecho", "corre", "falta", "falta"] as const;
  assert.deepEqual(tramosDe(h).map((x) => x.lleno), [1, null, 0, 0]);
  assert.equal(tramosDe(h, 0.5)[1].lleno, 0.5);
  assert.equal(tramosDe(h, 3)[1].lleno, 0.92);
});

test("la estimación: suma lo que queda; sin medidas o pasado de lo estimado, nada", () => {
  const previsto = { bajando: 20_000, compilando: 150_000, motor: 20_000, ventana: 10_000 };
  assert.equal(faltaMs({ paso: "compilando", desde: 0, ahora: 72_000, previsto }), 108_000);
  assert.equal(faltaMs({ paso: "motor", desde: 0, ahora: 5_000, previsto: { motor: 20_000, ventana: 10_000 } }), 25_000, "con la versión preparada no hace falta medir lo de antes");
  assert.equal(faltaMs({ paso: "compilando", desde: 0, ahora: 72_000 }), null, "la primera vez");
  assert.equal(faltaMs({ paso: "compilando", desde: 0, ahora: 72_000, previsto: { compilando: 150_000 } }), null, "falta medir un paso que viene");
  assert.equal(faltaMs({ paso: "compilando", desde: 0, ahora: 150_000, previsto }), null, "se pasó");
  assert.deepEqual(textoFalta(30_000), { clave: "tj.faltaPoco" });
  assert.deepEqual(textoFalta(108_000), { clave: "tj.falta", vars: { n: 2 } });
});

test("Windows: la cabecera dice el porcentaje y mide la bajada y la instalación", () => {
  assert.deepEqual(palabraWindows({ fase: "descargando", progreso: 41.6 }), { clave: "tj.bajandoPct", vars: { p: 42 } });
  assert.equal(palabraWindows({ fase: "lista" }), null);
  let m = anotarWindows({ historia: [] }, { fase: "descargando", version: v }, 1_000);
  m = anotarWindows(m, { fase: "descargando", version: v, progreso: 50 }, 5_000);
  m = anotarWindows(m, { fase: "lista", version: v }, 31_000);
  m = anotarWindows(m, { fase: "instalando", version: v }, 40_000);
  assert.deepEqual(m.historia, [{ bajando: 30_000 }]);
  assert.deepEqual(arrancoWindows(m, v, 100_000), { historia: [{ bajando: 30_000 }, { ventana: 60_000 }] });
  assert.deepEqual(arrancoWindows(m, "0.3.91", 100_000).historia, [{ bajando: 30_000 }], "si no quedó, no se anota");
});
