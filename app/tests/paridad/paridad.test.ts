// Paridad: cada caso de casos.ts corre con el original en bash o python (A) y con su versión TS (B); deben dar lo mismo (salida
// normalizada, código, argv de claude, archivos de estado). B se cambia con TRAMA_*_B. Ningún caso se compara contra sí mismo.
// TRAMA_PARIDAD_SOLO=<texto> filtra por nombre; TRAMA_PARIDAD_HERRAMIENTA=<h1,h2> filtra por herramienta (lo usa `npm run check:changed`).
// TRAMA_PARIDAD_PARTE=<i>/<n> corre sólo la parte i (de 0 a n-1) de los casos que quedan (una parte que no existe es un error): check:changed reparte la paridad en
// varios procesos a la vez para entrar en el tiempo del tool de un worker.
import assert from "node:assert/strict";
import { testPosix as test } from "../plataforma.ts";
import { casos } from "./casos.ts";
import { casosDeLaParte } from "./parte.ts";
import type { Herramienta } from "./arnes.ts";
import { comandoB, comandoOriginal, correrAsync, diferencias, tsDe } from "./arnes.ts";

const filtro = process.env.TRAMA_PARIDAD_SOLO;
const herramientas = process.env.TRAMA_PARIDAD_HERRAMIENTA?.split(",").map((h) => h.trim()).filter(Boolean);

const pedidos = casos.filter((c) => (!filtro || c.nombre.includes(filtro)) && (!herramientas || herramientas.includes(c.herramienta!)));
for (const caso of casosDeLaParte(pedidos, process.env.TRAMA_PARIDAD_PARTE)) {
  test(`paridad: ${caso.nombre}`, { timeout: 300_000 }, async () => {
    const h = caso.herramienta;
    assert.ok(h && h !== "pa", "un caso de paridad lleva `herramienta`: el `pa` entero no tiene segunda implementación acá");
    const [comandoA, comandoBDe] = [comandoOriginal(h), comandoB(process.env, h) ?? tsDe(h)];
    assert.notDeepEqual(comandoBDe, comandoA, "se estaría comparando el original contra sí mismo");
    // A y B corren en sandboxes separados: lanzarlos a la vez corta a la mitad las esperas de cada caso (p. ej. 30 s + 30 s).
    const [a, b] = await Promise.all([correrAsync(caso, comandoA), correrAsync(caso, comandoBDe)]);
    const esperado = caso.pasos ? caso.pasos.map((p) => p.rc) : [caso.rc];
    esperado.forEach((rc, i) => {
      if (rc !== undefined) assert.equal(a.pasos[i]?.rc, rc, `el original dio otro código en el paso ${i + 1}: ${a.pasos[i]?.stderr}`);
    });
    // el caso puede divergir a propósito del original (el bash está congelado): entonces no se compara el argv de claude.
    const dif = diferencias(a, b, { herramienta: h, json: !!caso.salidaJson, ignorar: [...(caso.divergencia ? ["argv" as const] : []), ...(caso.divergenciaSalida ? ["salida" as const] : []), ...(caso.divergenciaEstado ? ["estado" as const] : []), ...(caso.divergenciaPasos ? ["pasos" as const] : [])] });
    assert.equal(dif, "", `A (original) y B difieren:\n${dif}`);
  });
}
