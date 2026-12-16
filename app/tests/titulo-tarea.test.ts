import assert from "node:assert/strict";
import test from "node:test";
import { tituloTarea } from "../electron/titulo-tarea.ts";

test("tituloTarea: toma la línea «Objetivo:» del brief, sin el rótulo", () => {
  const brief = "Contexto: usuario Ana (Windows), PC accesible por `ssh ana@pc`, nada de esto es el título\nObjetivo: arreglar el popover de workers\nArchivos: app/src/barra/\nListo cuando: pasan los tests";
  assert.equal(tituloTarea(brief), "Arreglar el popover de workers");
  // Un objetivo que sigue en las líneas de abajo hasta el próximo rótulo.
  assert.equal(tituloTarea("Objetivo: arreglar el popover\nque se corta\nArchivos: x"), "Arreglar el popover");
});

test("tituloTarea: la primera letra va en mayúscula y el resto queda como lo escribieron", () => {
  assert.equal(tituloTarea("objetivo: migrar el parser de fechas a Temporal"), "Migrar parser de fechas");
  assert.equal(tituloTarea("Objetivo: arreglar el popover de ANA"), "Arreglar el popover de ANA");
  assert.equal(tituloTarea("Objetivo: Ya en mayúscula"), "Ya en mayúscula");
  assert.equal(tituloTarea("ñandú sin objetivo"), "Ñandú sin objetivo");
});

test("tituloTarea: con el brief aplastado en una línea (sin saltos), corta en el próximo rótulo", () => {
  assert.equal(tituloTarea("Contexto: algo largo Objetivo: sacar el título del brief Archivos: a.ts Listo cuando: ok"), "Sacar el título del brief");
});

test("tituloTarea: sin «Objetivo:», la primera línea que no sea «Contexto:»", () => {
  assert.equal(tituloTarea("Contexto: mucho texto\n\nRevisar el instalador de Windows\notra línea"), "Revisar el instalador de Windows");
  assert.equal(tituloTarea("hacé esto"), "Hacé esto");
  // Sólo «Contexto:»: mejor ese texto que nada.
  assert.equal(tituloTarea("Contexto: sólo esto"), "Sólo esto");
  assert.equal(tituloTarea(""), "");
  assert.equal(tituloTarea(null), "");
});

test("tituloTarea: manda la línea de título aun después del pedido de silencio y en la cola sin saltos", () => {
  const brief = "IMPORTANTE: trabajá en silencio. No anuncies planes.\nTítulo: Interfaz Islas: adelanto\nObjetivo: dejar la interfaz de Trama lo más linda posible.";
  assert.equal(tituloTarea(brief), "Interfaz Islas: adelanto");
  assert.equal(tituloTarea(brief.replaceAll("\n", " ")), "Interfaz Islas: adelanto");
  assert.equal(tituloTarea("Title: Keep my title\nGoal: fix the list"), "Keep my title");
  assert.equal(tituloTarea("Título: mejorar la lista de chats y los logos\nArchivos: app"), "mejorar la lista de chats y los logos");
});

test("tituloTarea: sin título, omite el pedido de silencio y toma entre dos y cinco palabras del objetivo", () => {
  const objetivo = "Objetivo: que el cupo de Codex en Trama coincida con lo que muestra la herramienta al consultar el saldo.";
  const reglas = "IMPORTANTE: trabajá en silencio. No anuncies qué vas a usar ni mandes planes.";
  assert.equal(tituloTarea(objetivo), "Cupo de Codex");
  assert.equal(tituloTarea(reglas + " " + objetivo), "Cupo de Codex");
  assert.equal(tituloTarea(reglas + "\n\nRevisar el instalador"), "Revisar el instalador");
});

test("tituloTarea: si hace falta un tope adicional, recorta en una palabra entera", () => {
  const t = tituloTarea("Objetivo: " + "palabra ".repeat(20));
  assert.equal(t, "Palabra palabra palabra palabra");
  assert.equal(tituloTarea("Título: arreglar los avisos del chat", 15), "arreglar los…");
  assert.equal(tituloTarea("[x] Objetivo: " + "a".repeat(100)).length, 60);
});

test("tituloTarea: salta el encabezado de reglas («Seguí AGENTS.md…») y toma la primera línea con la tarea", () => {
  const brief = "Seguí AGENTS.md (Linux y Windows juntos, tokens.css, i18n es+en). Usá ui-ux-pro-max y taste-skill. Respetá app/src/barra/CONVENCIONES.md.\nHacé DOS cosas aprobadas por el dueño.\nPasos: primero una.";
  assert.equal(tituloTarea(brief), "DOS cosas aprobadas");
  assert.equal(tituloTarea("Reglas: lo de siempre\nArreglar el instalador"), "Arreglar el instalador");
  // Sólo reglas: mejor eso que nada.
  assert.equal(tituloTarea("Seguí AGENTS.md."), "Seguí AGENTS.md.");
});
