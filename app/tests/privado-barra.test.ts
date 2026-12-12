// La entrada «Privado» de la barra: la marca de la bóveda (src/privado/marca.ts), la lógica del botón del pie y de
// «Volver como estaba» y «Reportar un bug» (src/barra/privado-pie.ts), y las claves de i18n que usan. Sin navegador.
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, test } from "node:test";
import { en } from "../src/i18n/en.ts";
import { es } from "../src/i18n/es.ts";
import { claveBotonPrivado, mostrarBotonPrivado, panelParaVolver, puedeReportar } from "../src/barra/privado-pie.ts";
import { marcarAbierto, privadoAbierto, suscribirAbierto, usePrivadoAbierto } from "../src/privado/marca.ts";

beforeEach(() => marcarAbierto(false));

describe("marca de la bóveda", () => {
  test("arranca bloqueada y marcar fija el valor", () => {
    assert.equal(privadoAbierto(), false);
    marcarAbierto(true);
    assert.equal(privadoAbierto(), true);
    marcarAbierto(false);
    assert.equal(privadoAbierto(), false);
  });

  test("avisa sólo cuando cambia, y al darse de baja deja de avisar", () => {
    let avisos = 0;
    const salir = suscribirAbierto(() => avisos++);
    marcarAbierto(false);
    assert.equal(avisos, 0);
    marcarAbierto(true);
    assert.equal(avisos, 1);
    marcarAbierto(true);
    assert.equal(avisos, 1);
    salir();
    marcarAbierto(false);
    assert.equal(avisos, 1);
  });

  test("el hook lee la marca al dibujar", () => {
    const mira = () => createElement("span", null, usePrivadoAbierto() ? "abierta" : "bloqueada");
    assert.match(renderToStaticMarkup(createElement(mira)), />bloqueada</);
    marcarAbierto(true);
    assert.match(renderToStaticMarkup(createElement(mira)), />abierta</);
  });
});

describe("botón Privado del pie", () => {
  test("sólo aparece con la bóveda disponible en la ventana", () => {
    assert.equal(mostrarBotonPrivado({ disponible: true }), true);
    assert.equal(mostrarBotonPrivado({ disponible: false }), false);
    assert.equal(mostrarBotonPrivado(null), false);
    assert.equal(mostrarBotonPrivado(undefined), false);
  });

  test("dice Bloqueado o Abierto con palabra, no sólo con el ícono", () => {
    assert.equal(claveBotonPrivado(false), "privado.pie.bloqueado");
    assert.equal(claveBotonPrivado(true), "privado.pie.abierto");
    assert.equal(es["privado.pie.bloqueado"], "Privado · Bloqueado");
    assert.equal(es["privado.pie.abierto"], "Privado · Abierto");
  });
});

describe("«Volver como estaba» y «Reportar un bug» con Privado", () => {
  test("Privado abierto se anota como si no hubiera panel", () => {
    assert.equal(panelParaVolver("privado"), null);
    assert.equal(panelParaVolver("ajustes"), "ajustes");
    assert.equal(panelParaVolver("tablero"), "tablero");
    assert.equal(panelParaVolver(null), null);
  });

  test("con la bóveda abierta no se puede reportar", () => {
    assert.equal(puedeReportar(false), true);
    assert.equal(puedeReportar(true), false);
  });
});

describe("claves de Privado en la barra", () => {
  const claves = ["panel.privado", "privado.pie.bloqueado", "privado.pie.abierto", "reporte.noPrivado"] as const;
  test("existen en español y en inglés, con texto", () => {
    for (const k of claves) {
      assert.ok(typeof es[k] === "string" && es[k].length > 0, `es: ${k}`);
      assert.ok(typeof en[k] === "string" && en[k].length > 0, `en: ${k}`);
    }
  });
});
