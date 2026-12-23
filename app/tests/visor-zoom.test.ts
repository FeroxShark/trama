// El visor de imágenes (src/hilo/visor-zoom.ts): abre entera (las muy largas, al ancho), los topes ceden como goma y el arrastre no deja huecos.
import { test } from "node:test";
import assert from "node:assert/strict";
import { banda, encuadre, escalaAjuste, escalaConGoma, escalaGrande, girar, limitarPan, medidaGirada, porcentajeZoom, vecino, zoomHaciaPunto, type Giro } from "../src/hilo/visor-zoom.ts";

const CELULAR = { ancho: 412, alto: 780 };
const COMPU = { ancho: 1872, alto: 948 };

test("cómo abre: una foto y una captura de celular entera, ajustadas", () => {
  for (const [ancho, alto] of [[4000, 3000], [1080, 2400], [1440, 3200], [1080, 2520]] as const)
    for (const area of [CELULAR, COMPU]) assert.equal(encuadre({ ancho, alto }, area).modo, "entera", `${ancho}×${alto}`);
});

test("cómo abre: una captura de página, al ancho y desde arriba", () => {
  const c = encuadre({ ancho: 1080, alto: 9000 }, CELULAR);
  assert.equal(c.modo, "alta");
  assert.equal(c.escala, 412 / 1080);
  assert.equal(c.pan.y, (9000 * c.escala - 780) / 2);
  // En la computadora no se agranda más que su tamaño real.
  assert.equal(encuadre({ ancho: 1080, alto: 9000 }, COMPU).escala, 1);
  assert.equal(encuadre({ ancho: 1080, alto: 3000 }, CELULAR).modo, "alta");
});

test("cómo abre: una panorámica, al alto y desde la izquierda; una chica, entera", () => {
  const c = encuadre({ ancho: 6000, alto: 1200 }, CELULAR);
  assert.equal(c.modo, "ancha");
  assert.equal(c.escala, 780 / 1200);
  assert.equal(c.pan.x, (6000 * c.escala - 412) / 2);
  assert.equal(encuadre({ ancho: 300, alto: 1000 }, COMPU).modo, "entera");
  assert.equal(encuadre({ ancho: 0, alto: 0 }, COMPU).modo, "entera");
});

test("los topes ceden como goma y el doble toque agranda bastante", () => {
  assert.equal(escalaConGoma(1, 0.5, 8), 1);
  assert.ok(escalaConGoma(0.25, 0.5, 8) > 0.25 && escalaConGoma(0.25, 0.5, 8) < 0.5);
  assert.ok(escalaConGoma(16, 0.5, 8) > 8 && escalaConGoma(16, 0.5, 8) < 16);
  assert.ok(banda(100, 50) > 0 && banda(100, 50) < 50);
  assert.equal(banda(-100, 50), -banda(100, 50));
  assert.ok(escalaGrande({ ancho: 4000, alto: 3000 }, CELULAR, 0.103, true) >= 0.103 * 2.5);
  assert.equal(escalaGrande({ ancho: 4000, alto: 3000 }, COMPU, 0.316, false), 1);
});

test("Ajustar: una imagen muy alta entra entera; una chica no se agranda", () => {
  assert.equal(escalaAjuste(800, 3000, 1600, 900), 0.3);
  assert.equal(escalaAjuste(200, 100, 1600, 900), 1);
});

test("el arrastre se limita a los bordes de la imagen", () => {
  assert.deepEqual(limitarPan({ x: 500, y: -5000 }, 800, 3000, 1, 1600, 900), { x: 0, y: -1050 });
});

test("zoom hacia un punto: el punto bajo el puntero queda quieto", () => {
  const r = zoomHaciaPunto({ escala: 0.3, pan: { x: 0, y: 0 } }, 1, { ancho: 800, alto: 3000 }, { ancho: 1600, alto: 900 }, 0.3, { x: 0, y: -300 });
  assert.equal(r.escala, 1);
  assert.equal(r.pan.y, 700);
});

test("girar: un cuarto de vuelta a cada lado, y cuatro vuelven al origen", () => {
  assert.equal(girar(0, 1), 90);
  assert.equal(girar(0, -1), 270);
  assert.equal(girar(270, 1), 0);
  assert.equal(girar(90, -1), 0);
  assert.equal([1, 2, 3, 4].reduce<Giro>((g) => girar(g, 1), 0), 0);
});

test("girada de lado, la imagen intercambia ancho y alto y Ajustar la achica para que entre", () => {
  assert.deepEqual(medidaGirada({ ancho: 1200, alto: 800 }, 0), { ancho: 1200, alto: 800 });
  assert.deepEqual(medidaGirada({ ancho: 1200, alto: 800 }, 90), { ancho: 800, alto: 1200 });
  assert.deepEqual(medidaGirada({ ancho: 1200, alto: 800 }, 180), { ancho: 1200, alto: 800 });
  const g = medidaGirada({ ancho: 1200, alto: 800 }, 270);
  assert.equal(escalaAjuste(g.ancho, g.alto, 1600, 900), 0.75);
});

test("anterior y siguiente: no dan la vuelta en los extremos", () => {
  assert.equal(vecino(1, 5, 1), 2);
  assert.equal(vecino(1, 5, -1), 0);
  assert.equal(vecino(0, 5, -1), null);
  assert.equal(vecino(4, 5, 1), null);
  assert.equal(vecino(0, 1, 1), null);
});

test("el porcentaje de la barra es la escala entera: Ajustar 71 %, 100 %, 800 %", () => {
  assert.equal(porcentajeZoom(escalaAjuste(1200, 800, 1275, 850)), 100);
  assert.equal(porcentajeZoom(0.7104), 71);
  assert.equal(porcentajeZoom(8), 800);
});
