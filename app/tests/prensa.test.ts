// La prensa que compacta: cuándo empieza, cómo termina y que sus tiras se dibujan para las siete marcas.
import assert from "node:assert/strict";
import { test } from "node:test";
import { CUADROS, dibujarPrensa, type Tira } from "../src/hilo/cerebro/prensa-figura.ts";
import { antesYDespues, finPrensa, pasoPrensa, prensaInicial, type Compactado, type Prensa } from "../src/hilo/cerebro/prensa-logica.ts";
import { escenaDeCompactar } from "../src/hilo/trabajando.ts";

const res = (n: number, ok = true, antes: number | null = null, despues: number | null = null): Compactado => ({ n, ok, antes, despues });
/** De `logo` hasta el ciclo. */
const compactando = (base: Compactado | null = res(0)): Prensa => finPrensa(pasoPrensa(prensaInicial(false, base), true, base, "cerebro"), "entra");

test("empieza desde la forma que tenía el logo y pasa al ciclo", () => {
  const entra = pasoPrensa(prensaInicial(false, res(0)), true, res(0), "cerebro");
  assert.deepEqual([entra.fase, entra.desde], ["entra", "cerebro"]);
  assert.equal(finPrensa(entra, "entra").fase, "compacta");
});

test("con antes y después: cierra el ciclo, tilde, tarjeta y vuelve al logo", () => {
  const listo = res(1, true, 820_400, 40_100);
  let p = pasoPrensa(compactando(), true, listo);
  assert.equal(p.fase, "compacta", "sigue en el ciclo hasta que cierra");
  p = finPrensa(p, "compacta");
  assert.equal(p.fase, "ok");
  assert.deepEqual(antesYDespues(p.cierre), { antes: 820, despues: 40 });
  p = finPrensa(p, "ok");
  assert.equal(p.fase, "vuelve");
  assert.equal(finPrensa(p, "vuelve").fase, "logo");
});

test("sin el después: sólo el tilde", () => {
  const p = finPrensa(pasoPrensa(compactando(), false, res(1, true, 820_000)), "compacta");
  assert.equal(p.fase, "ok");
  assert.equal(antesYDespues(p.cierre), null);
  assert.equal(escenaDeCompactar(p, 0).dicho && "c" in escenaDeCompactar(p, 0).dicho! ? (escenaDeCompactar(p, 0).dicho as { c: string }).c : "", "compactado");
});

test("falla sólo si se sabe que falló", () => {
  let p = finPrensa(pasoPrensa(compactando(), true, res(1, false)), "compacta");
  assert.equal(p.fase, "mal");
  p = finPrensa(p, "mal");
  assert.equal(p.fase, "vmal");
  assert.equal(finPrensa(p, "vmal").fase, "logo");
});

test("la marca se va sola: vuelve al logo sin decir nada; si el resultado llega antes de cerrar el ciclo, se muestra", () => {
  const sola = pasoPrensa(compactando(), false, res(0));
  assert.equal(sola.cierre, "suelta");
  assert.equal(finPrensa(sola, "compacta").fase, "suelta");
  assert.equal(finPrensa(finPrensa(sola, "compacta"), "suelta").fase, "logo");
  assert.equal(finPrensa(pasoPrensa(sola, false, res(1)), "compacta").fase, "ok");
});

test("volver a entrar al chat no repite el final ya visto", () => {
  const p = prensaInicial(false, res(3, false));
  assert.equal(p.fase, "logo");
  assert.equal(pasoPrensa(p, false, res(3, false)), p);
  assert.equal(prensaInicial(true, res(3)).fase, "compacta", "si todavía compacta, aparece en el ciclo");
});

test("sin saber cuántas llevaba, un conteo que aparece tarde no cuenta como final", () => {
  const p = pasoPrensa(compactando(null), false, res(2));
  assert.equal(p.cierre, "suelta");
});

test("una marca que quedó puesta después del final no vuelve a empezar", () => {
  let p = finPrensa(pasoPrensa(compactando(), true, res(1, false)), "compacta");
  p = finPrensa(finPrensa(p, "mal"), "vmal");
  p = pasoPrensa(p, true, res(1, false));
  assert.equal(p.fase, "logo");
  p = pasoPrensa(p, false, res(1, false));
  assert.equal(pasoPrensa(p, true, res(1, false)).fase, "entra", "la siguiente sí");
});

test("las tiras de las siete marcas salen enteras, en los tres tamaños", () => {
  const datos = { claude: "M0 0h24v24H0z", gemini: "M0 0h24v24H0z", gpt: "M0 0h9z", google: [["#111111", "M0 0z"], ["#222222", "M0 0z"], ["#333333", "M0 0z"], ["#444444", "M0 0z"]] as [string, string][], naranja: "#d97757", degrade: [["0", "#000000"], ["1", "#ffffff"]] as [string, string][] };
  const p = { texto: "#f6f7fa", fondo: "#08080a", usuario: "#73737d", ok: "#55d0c8", mal: "#f07a7a" };
  for (const marca of ["claude", "gemini", "agy", "gpt", "grok", "opencode", "local"] as const)
    for (const tam of ["grande", "chico", "mini"] as const)
      for (const tira of Object.keys(CUADROS) as Tira[]) {
        const svg = dibujarPrensa(marca, tam, datos, p, tira);
        assert.ok(svg.includes(`viewBox="0 0 ${CUADROS[tira] * 100} 100"`), `${marca} ${tam} ${tira}`);
        assert.doesNotMatch(svg, /NaN|undefined|Infinity/, `${marca} ${tam} ${tira}`);
        const ids = [...svg.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);
        assert.equal(new Set(ids).size, ids.length, `${marca} ${tam} ${tira}: ids repetidos`);
      }
});
