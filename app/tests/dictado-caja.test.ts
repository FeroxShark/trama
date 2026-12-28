// Lógica del dictado adentro de la caja (src/hilo/dictado-caja-logica.ts): volumen real de voz, trazos suaves según
// lo hablado, ubicación sin pisar el modelo ni cambiar el alto, reloj desde los 4 s y separación de palabras llegadas.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  escalaLogoVoz,
  estadoRayoVoz,
  etiquetaEspera,
  fasesTrazo,
  nivelNormalizado,
  pasoPalabraDictado,
  planearTrazos,
  puedeMostrarLlegada,
  separarLlegada,
  ubicacionEnCaja,
  UMBRAL_RELOJ_S,
} from "../src/hilo/dictado-caja-logica.ts";

test("volumen de voz: normaliza RMS, devuelve null sin dato y deja quieto en silencio", () => {
  assert.equal(nivelNormalizado(null), null);
  assert.equal(nivelNormalizado(Number.NaN), null);
  assert.equal(nivelNormalizado(0), 0);
  assert.equal(nivelNormalizado(-0.5), 0);
  assert.equal(nivelNormalizado(0.06), 0.5);
  assert.equal(nivelNormalizado(0.4), 1);

  assert.equal(escalaLogoVoz(0), 1);
  assert.ok(escalaLogoVoz(0.06) > 1.1 && escalaLogoVoz(0.06) < 1.25);
  assert.equal(escalaLogoVoz(0.2), 1.34);

  assert.deepEqual(estadoRayoVoz(0, 3, 2), { escala: 1, opacidad: 1 });
  const vivo = estadoRayoVoz(0.1, 3, 2);
  assert.ok(vivo.escala > 0.7 && vivo.escala < 1.5);
  assert.ok(vivo.opacidad > 0.5 && vivo.opacidad <= 1);
});

test("trazos suaves: salen del largo hablado real y nunca inventan si no hay duración", () => {
  assert.deepEqual(planearTrazos(0, 200), []);
  assert.deepEqual(planearTrazos(-1, 200), []);
  assert.deepEqual(planearTrazos(3, 10), []);

  const corto = planearTrazos(1, 300);
  const largo = planearTrazos(6, 300);
  assert.ok(corto.length >= 2);
  assert.ok(largo.length > corto.length);

  // Con presupuesto apretado, respeta el tope exacto sin desbordar.
  const apretado = planearTrazos(6, 65);
  const suma = apretado.reduce((a, b) => a + b, 0) + Math.max(0, apretado.length - 1) * 5;
  assert.ok(apretado.length >= 1 && suma <= 65);
});

test("fases de cada trazo: cuatro valores estáticos sin animation-delay distinto", () => {
  const f0 = fasesTrazo(0, 4);
  const f1 = fasesTrazo(1, 4);
  assert.deepEqual(Object.keys(f0).sort(), ["--p0", "--p1", "--p2", "--p3", "--x0", "--x1", "--x2", "--x3"]);
  assert.notEqual(f0["--p0"], f1["--p0"]);
  for (let k = 0; k < 4; k++) {
    const p = Number(f0[`--p${k}`]);
    const x = Number(f0[`--x${k}`]);
    assert.ok(p >= 0.35 && p <= 0.95);
    assert.ok(x >= 0.94 && x <= 1.01);
  }
});

test("ubicación adentro de la caja: sigue en línea, baja si entra sin crecer y nunca desborda", () => {
  // Con lugar de sobra después del borrador: logo + trazos + etiqueta en el mismo renglón.
  const enLinea = ubicacionEnCaja({
    x: 60, y: 48, lh: 24, taAncho: 360, taAlto: 84, padIzq: 8, padDer: 8, padAbajo: 8,
    logoPx: 18, anchoEtiqueta: 92, segundos: 3.5, escalaRem: 1,
  });
  assert.equal(enLinea.modo, "linea");
  assert.equal(enLinea.x, 60);
  assert.equal(enLinea.mostrarEtiqueta, true);
  assert.ok(enLinea.trazos.length >= 2);

  // Renglón casi lleno pero hay lugar abajo dentro de la misma altura: baja al siguiente.
  const baja = ubicacionEnCaja({
    x: 320, y: 8, lh: 24, taAncho: 360, taAlto: 80, padIzq: 8, padDer: 8, padAbajo: 8,
    logoPx: 18, anchoEtiqueta: 92, segundos: 3.5, escalaRem: 1,
  });
  assert.equal(baja.modo, "siguiente");
  assert.equal(baja.x, 8);
  assert.equal(baja.y, 32);
  assert.equal(baja.mostrarEtiqueta, true);

  // Último renglón lleno y sin renglón extra abajo: se apoya al borde derecho del renglón sin crecer ni cortar la etiqueta.
  const borde = ubicacionEnCaja({
    x: 330, y: 32, lh: 24, taAncho: 360, taAlto: 64, padIzq: 8, padDer: 8, padAbajo: 8,
    logoPx: 18, anchoEtiqueta: 92, segundos: 3.5, escalaRem: 1,
  });
  assert.equal(borde.modo, "borde");
  assert.equal(borde.mostrarEtiqueta, true);
  assert.ok(borde.x >= 8 && borde.x + 18 + 6 + 92 <= 360 - 8);

  // Caja vacía muy angosta donde la palabra sola no entra: deja el logo y los trazos sin cortar texto fijo.
  const angosta = ubicacionEnCaja({
    x: 4, y: 4, lh: 24, taAncho: 90, taAlto: 44, padIzq: 4, padDer: 4, padAbajo: 4,
    logoPx: 18, anchoEtiqueta: 95, segundos: 3, escalaRem: 1,
  });
  assert.equal(angosta.mostrarEtiqueta, false);
  assert.ok(angosta.trazos.length >= 1);
});

test("reloj de espera: muestra los segundos recién pasados 4 s", () => {
  assert.equal(UMBRAL_RELOJ_S, 4);
  assert.deepEqual(etiquetaEspera(0), { tipo: "simple" });
  assert.deepEqual(etiquetaEspera(3.9), { tipo: "simple" });
  assert.deepEqual(etiquetaEspera(4), { tipo: "conSegundos", s: 4 });
  assert.deepEqual(etiquetaEspera(5.7), { tipo: "conSegundos", s: 5 });
});

test("llegada de palabras: separa prefijo y palabras exactas y no repite lo ya visto", () => {
  const s = separarLlegada("Otra cosa:", "Otra cosa: cuando transcribe se ve bien", "cuando transcribe se ve bien");
  assert.equal(s.prefijo, "Otra cosa: ");
  assert.deepEqual(
    s.piezas.filter((p) => p.esPalabra).map((p) => p.texto),
    ["cuando", "transcribe", "se", "ve", "bien"],
  );
  assert.equal(s.prefijo + s.piezas.map((p) => p.texto).join(""), "Otra cosa: cuando transcribe se ve bien");

  // Caja vacía: prefijo vacío.
  const vacia = separarLlegada("", "Hola mundo", "Hola mundo");
  assert.equal(vacia.prefijo, "");
  assert.equal(vacia.piezas.filter((p) => p.esPalabra).length, 2);

  // Si el borrador cambió a mano y no coincide, no anima sobre texto ajeno.
  const distinto = separarLlegada("Otro", "Borrado", "hola");
  assert.deepEqual(distinto.piezas, []);

  // Tope total acotado aunque lleguen muchas palabras.
  assert.ok(pasoPalabraDictado(5) <= 48);
  assert.ok(pasoPalabraDictado(40) * 40 <= 520);

  // Volver a un chat no repite, ni con movimiento reducido ni sin foco.
  const vistas = new Set<number>([1]);
  assert.equal(puedeMostrarLlegada(vistas, 1, false, true), false);
  assert.equal(puedeMostrarLlegada(vistas, 2, true, true), false);
  assert.equal(puedeMostrarLlegada(vistas, 2, false, false), false);
  assert.equal(puedeMostrarLlegada(vistas, 2, false, true), true);
});
