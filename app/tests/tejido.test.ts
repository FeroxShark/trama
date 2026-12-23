// Actualizar en la computadora: cada paso de verdad teje un hilo del logo, la palabra debajo del nombre dice qué pasa, la espera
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

const { hilosDe, hilosWindows, motivoError, palabraDe } = await import("../src/barra/tejido.ts");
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

test("la palabra debajo del nombre, con ícono cuando espera o falla", () => {
  assert.deepEqual(palabraDe("actualizando", { fase: "instalando", version: v, paso: "compilando" }, v), { clave: "tj.compilando" });
  assert.equal(palabraDe("esperando", { fase: "esperando", version: v, espera: ["a"] }, v).clave, "tj.espera1");
  assert.equal(palabraDe("esperando", { fase: "esperando", version: v, espera: ["a"] }, v).icono, "espera");
  assert.deepEqual(palabraDe("error", { fase: "error", error: "x" }, v, "bajando"), { clave: "tj.errorBajar", icono: "error" });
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
