// Un mensaje que no salió vuelve a la caja sin pisar lo que se escribió después, y mientras viaja queda guardado
// (src/hilo/envios-borrador.ts, que usa Lider.tsx al mandar y volver.ts al guardar).
import { strict as assert } from "node:assert";
import { registerHooks } from "node:module";
import { readFileSync } from "node:fs";
import { beforeEach, test } from "node:test";

registerHooks({
  resolve(spec, contexto, seguir) {
    try {
      return seguir(spec, contexto);
    } catch (e) {
      if (!spec.startsWith(".")) throw e;
      return seguir(`${spec}.ts`, contexto);
    }
  },
});
const { leerBorrador, ponerBorrador, soltarBorrador } = await import("../src/hilo/borradores.ts");
const { conciliar, fotoGuardable, llego, partio, restaurarCaja, volvio } = await import("../src/hilo/envios-borrador.ts");

const K = "lider:a";
const texto = () => leerBorrador(K).texto;
const mandar = (crudo: string, desde: number | null = 100) => {
  ponerBorrador(K, { texto: crudo });
  return partio(K, { crudo, t: crudo, desde, archivos: [] });
};
beforeEach(() => soltarBorrador(K));

test("dos envíos que fallan, en cualquier orden, dejan los dos textos y lo escrito después, en orden", () => {
  for (const orden of [[0, 1], [1, 0]]) {
    soltarBorrador(K);
    const e = [mandar("uno"), mandar("dos")];
    ponerBorrador(K, { texto: "y sigo" });
    for (const i of orden) volvio(K, e[i], "sin red");
    assert.equal(texto(), "uno\n\ndos\n\ny sigo", `orden ${orden}`);
    assert.equal(leerBorrador(K).error, "sin red");
  }
});

test("si lo que falló ya está en la caja no se repite", () => {
  const e = mandar("uno");
  ponerBorrador(K, { texto: "uno" });
  volvio(K, e, "sin red");
  assert.equal(texto(), "uno");
  const f = mandar("sí");
  ponerBorrador(K, { texto: "así sigo" });
  volvio(K, f, "sin red");
  assert.equal(texto(), "sí\n\nasí sigo", "un pedazo de otra palabra no cuenta");
});

test("en viaje queda guardado; confirmado, no vuelve", () => {
  const e = mandar("uno");
  assert.equal(texto(), "");
  assert.equal(fotoGuardable()[K]?.texto, "uno");
  ponerBorrador(K, { texto: "dos" });
  const foto = structuredClone(fotoGuardable()[K]);
  assert.equal(foto.texto, "uno\n\ndos");
  llego(K, e);
  assert.equal(fotoGuardable()[K]?.texto, "dos");
  // La app se cerró antes de la respuesta: al abrir está en la caja…
  soltarBorrador(K);
  restaurarCaja(K, foto.texto, foto.extra);
  assert.equal(texto(), "uno\n\ndos");
  // …y si en el chat se ve que había llegado, sale de la caja y queda lo otro.
  assert.equal(conciliar(K, [{ texto: "uno", ts: 101 }]).length, 1);
  assert.equal(texto(), "dos");
  assert.equal(fotoGuardable()[K]?.extra, undefined);
});

test("uno igual pero de antes no lo da por llegado, y sin saber desde cuándo tampoco", () => {
  volvio(K, mandar("dale"), "sin red");
  assert.equal(conciliar(K, [{ texto: "dale", ts: 100 }]).length, 0);
  assert.equal(conciliar(K, [{ texto: "dale que va", ts: 200 }]).length, 0);
  assert.equal(texto(), "dale");
  assert.equal(conciliar(K, [{ texto: "Mensaje 1 de 2:\ndale\n\n---\n\nMensaje 2 de 2:\notro", ts: 200 }]).length, 1);
  assert.equal(texto(), "");
  volvio(K, mandar("dale", null), "sin red");
  assert.equal(conciliar(K, [{ texto: "dale", ts: 999 }]).length, 0);
});

test("Lider.tsx no vuelve a poner el texto por su cuenta cuando un envío falla", () => {
  const l = readFileSync(new URL("../src/hilo/Lider.tsx", import.meta.url), "utf8");
  const enviar = l.slice(l.indexOf("const enviar = ("), l.indexOf("/** Archivos pegados, soltados"));
  assert.doesNotMatch(enviar, /setTexto\(crudo\)|texto: crudo, error: msg/);
});
