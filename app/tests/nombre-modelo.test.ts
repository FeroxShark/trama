// El nombre que escribe un modelo (electron/nombre-modelo.ts): una vez por chat, con la heurística de respaldo si falla o no hay cupo.
import assert from "node:assert/strict";
import { rm, writeFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import { carpetaTemporal } from "../scripts/temporales.mjs";

registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith(".") && spec.endsWith(".js") && ctx.parentURL?.includes("/electron/")) {
      const ts = path.join(path.dirname(fileURLToPath(ctx.parentURL)), spec.slice(0, -3) + ".ts");
      if (existsSync(ts)) return next(spec.slice(0, -3) + ".ts", ctx);
    }
    return next(spec, ctx);
  },
});

const { entradaNombre, generadorDeNombres, limpiarNombre, pedirNombre } = await import("../electron/nombre-modelo.ts");
const { avanzarTema, TEMA0 } = await import("../electron/tema.ts");
const { almacenTitulos, FALLOS_MAX } = await import("../electron/titulo-estable.ts");

const PEDIDO = "che quiero que me arregles el micrófono cuando entro por Moonlight desde la tele";
const RESPALDO = "mic por Moonlight";
const escribir = (a: string, t: string) => writeFile(a, t);
const conCupo = { sinCupo: () => false, apagado: () => false };

async function carpeta<T>(f: (ruta: string) => Promise<T>) {
  const d = carpetaTemporal("nombre-modelo-");
  try {
    return await f(path.join(d, "titulos-fijos.json"));
  } finally {
    await rm(d, { recursive: true, force: true });
  }
}

const mostrar = (a: ReturnType<typeof almacenTitulos>, sid = "s1") => a.titulo(sid, { custom: null, primero: PEDIDO }, "", RESPALDO);

test("el modelo nombra el chat una sola vez; queda también tras reiniciar", () =>
  carpeta(async (ruta) => {
    const a = almacenTitulos(ruta, escribir);
    let llamadas = 0;
    const o = { ...conCupo, correr: async () => (llamadas++, "«micrófono en la tele».\n") };
    assert.equal(await mostrar(a), RESPALDO);
    await generadorDeNombres(a, o)("s1", [PEDIDO], null);
    assert.equal(await mostrar(a), "micrófono en la tele");
    await a.vaciar();
    const b = almacenTitulos(ruta, escribir);
    assert.equal(await mostrar(b), "micrófono en la tele");
    assert.equal(generadorDeNombres(b, o)("s1", [PEDIDO], null), null);
    assert.equal(llamadas, 1);
    await b.vaciar();
  }));

test("si el modelo falla queda la heurística, y deja de insistir", () =>
  carpeta(async (ruta) => {
    const a = almacenTitulos(ruta, escribir);
    let llamadas = 0;
    const correr = async () => {
      llamadas++;
      throw new Error("sin red");
    };
    await mostrar(a);
    for (let i = 0; i < FALLOS_MAX + 2; i++) await generadorDeNombres(a, { ...conCupo, correr })("s1", [PEDIDO], null);
    assert.equal(llamadas, FALLOS_MAX);
    assert.equal(await mostrar(a), RESPALDO);
    await a.vaciar();
  }));

test("sin cupo no se llama ni cuenta como intento", () =>
  carpeta(async (ruta) => {
    const a = almacenTitulos(ruta, escribir);
    await mostrar(a);
    assert.equal(generadorDeNombres(a, { ...conCupo, sinCupo: () => true, correr: async () => assert.fail("no se llama") })("s1", [PEDIDO], null), null);
    assert.equal(await mostrar(a), RESPALDO);
    assert.equal(a.quiereModelo("s1"), true);
    await a.vaciar();
  }));

test("lo puesto a mano no se le pide al modelo ni lo pisa; lo automático de antes sí se regenera", () =>
  carpeta(async (ruta) => {
    await writeFile(ruta, JSON.stringify({ version: 1, fijos: { mio: { titulo: "el del mic", fase: "manual", origen: "claude-code" }, viejo: { titulo: "sabes si hay", fase: "final" } } }));
    const a = almacenTitulos(ruta, escribir);
    await a.cargar();
    assert.equal(a.quiereModelo("mio"), false);
    await a.ponerModelo("mio", "otra cosa");
    assert.equal(a.visto("mio"), "el del mic");
    assert.equal(a.quiereModelo("viejo"), true);
    await generadorDeNombres(a, { ...conCupo, correr: async () => "voces para el doblaje" })("viejo", [PEDIDO], null);
    assert.equal(a.visto("viejo"), "voces para el doblaje");
    await a.vaciar();
  }));

test("un pedido vago espera al siguiente mensaje o a la respuesta; uno claro va solo y recortado", () => {
  assert.equal(entradaNombre(["hola"], null), null);
  assert.equal(entradaNombre(["https://github.com/a/b"], undefined), null);
  assert.equal(entradaNombre(["continue", "el panel de cupos muestra cualquier cosa"], "Miro el panel."), "Pedido: continue\nSiguiente mensaje: el panel de cupos muestra cualquier cosa\nRespuesta del asistente: Miro el panel.");
  assert.equal(entradaNombre([PEDIDO, "otra cosa"], "dale"), `Pedido: ${PEDIDO}`);
  assert.ok(entradaNombre([`${PEDIDO} `.repeat(60)], null)!.length <= 1500);
  assert.equal(entradaNombre(["# Traspaso: seguís una conversación que cortó el modelo anterior"], "ok"), null);
});

test("la primera respuesta del líder queda en el tema", () => {
  const linea = (type: string, content: unknown) => `${JSON.stringify({ type, message: { content } })}\n`;
  const t = avanzarTema(TEMA0, linea("user", "hola") + linea("assistant", [{ type: "thinking", thinking: "x" }]) + linea("assistant", [{ type: "text", text: "Hola, ¿qué hacemos?" }]) + linea("assistant", [{ type: "text", text: "Segunda" }]));
  assert.equal(t.respuesta, "Hola, ¿qué hacemos?");
});

test("lo que contesta el modelo se limpia; lo que no es un nombre se descarta", () => {
  assert.equal(limpiarNombre('"Panel de cupos."'), "Panel de cupos");
  assert.equal(limpiarNombre("rueda del mouse</br>"), "rueda del mouse");
  assert.equal(limpiarNombre("panel nuevo en Trama", ["trama"]), "panel nuevo");
  assert.equal(limpiarNombre("links Canto Estudio", ["canto estudio"]), "links Canto Estudio");
  for (const s of ["NADA", "", "Claro, acá va:\npanel de cupos", "no puedo saber de qué trata este chat todavía", "¿querés que lo haga?"]) assert.equal(limpiarNombre(s), null, s);
});

test("un nombre largo se pide una vez más corto; no queda una preposición colgando", async () => {
  const salidas = ["configurar el control remoto persistente en los dos equipos", "control remoto persistente"];
  assert.equal(await pedirNombre("Pedido: x", [], async () => salidas.shift()!), "control remoto persistente");
  assert.equal(limpiarNombre("límites de uso con"), "límites de uso");
});
