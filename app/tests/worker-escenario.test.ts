import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { cambiarIdioma } from "../src/i18n/index.ts";
import type { Detalle, Paso, TipoPaso } from "../src/datos/pasos.ts";
import { enMano, escenaDe, guardados, imagenesDe, mensajeDeCommit, momentos, pasoDe, pedidoDe, rotulo, soloCambios, ultimoDicho, vaBien } from "../src/hilo/worker-escenario/escenario-logica.ts";

cambiarIdioma("es");

let n = 0;
const corto = (t: string) => ({ t, total: t.length, recortado: false });
const paso = (tipo: TipoPaso, detalle: Detalle, mas: Partial<Paso> = {}): Paso => ({ n: n++, v: 1, id: `p${n}`, tipo, titulo: "", t: n * 1000, dur: 1000, estado: "ok", error: null, detalle, ...mas });
const leer = (ruta: string, imagen = false) => paso("leer", { clase: "leer", ruta, desde: 1, lineas: 1, total: 1, imagen, texto: null });
const editar = (ruta: string) => paso("editar", { clase: "editar", ruta, cambios: [], masCambios: 0, mas: 2, menos: 1 });
const correr = (cmd: string, codigo = 0, mas: Partial<Paso> = {}) => paso("correr", { clase: "correr", comando: corto(cmd), descripcion: null, salida: corto("[rama a41f9c2] x"), codigo, interrumpido: false, fondo: false }, { estado: codigo ? "fallo" : "ok", ...mas });
const pensar = (mas: Partial<Paso> = {}) => paso("pensar", { clase: "pensar" }, mas);
const texto = (t: string) => paso("texto", { clase: "texto", texto: corto(t), final: false });

describe("momentos de la línea de tiempo", () => {
  it("junta lo seguido y deja cada cambio guardado solo, sin perder ningún paso", () => {
    const ps = [leer("/p/a"), leer("/p/b"), pensar(), leer("/p/c"), leer("/p/x.png", true), texto("va"), editar("/p/a"), editar("/p/a"), correr('git commit -m "uno"'), correr('git commit -m "dos"'), correr("ls"), correr("pwd")];
    const ms = momentos(ps);
    assert.deepEqual(ms.map((m) => rotulo(m)), ["Leyó 3 archivos", "Miró una imagen", "Editó a", "Guardó un cambio", "Guardó un cambio", "Corrió 2 comandos"]);
    assert.equal(ms.flatMap((m) => m.ps).length, ps.length);
  });
  it("lo de ahora se dice en presente, también si sólo está pensando", () => {
    const ms = momentos([editar("/p/a"), pensar({ estado: "corriendo" })]);
    assert.deepEqual(ms.map((m, i) => rotulo(m, i === ms.length - 1)), ["Editó a", "Pensando"]);
  });
  it("con 300 pasos no crece de más y el número de cada momento no cambia al sumar", () => {
    const ps = Array.from({ length: 300 }, () => correr("ls"));
    assert.equal(momentos(ps).length, 1);
    assert.equal(momentos(ps)[0].n, momentos(ps.slice(0, 2))[0].n);
  });
  it("«Sólo cambios» deja lo que cambió o salió mal, y al abrir se ve lo que falló", () => {
    const mal = correr("make", 2);
    const ms = momentos([leer("/p/a"), editar("/p/a"), mal, correr("ls")]);
    assert.deepEqual(soloCambios(ms).map((m) => m.clase), ["cambiar", "correr"]);
    assert.equal(pasoDe(ms[2]), mal);
  });
});

describe("lo que tiene entre manos y lo que dejó", () => {
  it("pensar y escribir no tapan lo que tenía", () => {
    const e = editar("/p/a");
    assert.equal(enMano([e, texto("hola"), pensar()]), e);
    assert.equal(ultimoDicho([e, texto("hola"), pensar()]), "hola");
  });
  it("los cambios guardados salen del -m, con su hash", () => {
    assert.deepEqual(guardados([correr('git add a && git commit -m "Capa de agua"')]).map((g) => [g.mensaje, g.hash]), [["Capa de agua", "a41f9c2"]]);
    assert.equal(mensajeDeCommit("git commit -am 'x y'"), "x y");
    assert.equal(mensajeDeCommit("git commit -m \"$(cat <<'EOF'\nTítulo largo\n\ncuerpo\nEOF\n)\""), "Título largo");
    assert.equal(mensajeDeCommit("git commit --amend --no-edit"), null);
  });
  it("las imágenes, una por archivo", () => {
    assert.deepEqual(imagenesDe([leer("/a.png", true), leer("/b.png", true), leer("/a.png", true)]).map((i) => i.ruta), ["/b.png", "/a.png"]);
  });
  it("va bien sólo si ni las pruebas ni lo último fallaron", () => {
    assert.equal(vaBien([]), true);
    assert.equal(vaBien([correr("ls", 1), editar("/p/a")]), true);
    assert.equal(vaBien([correr("npm test", 1), editar("/p/a")]), false);
    assert.equal(vaBien([editar("/p/a"), correr("make", 1), pensar()]), false);
  });
});

describe("el pedido en una frase", () => {
  it("la primera del Objetivo", () => {
    assert.equal(pedidoDe("# Encargo\n\n## Objetivo\nQue la botella se vea mojada,\ncon gotas. Sin romper el vidrio.\n\n## Archivos\n- a"), "Que la botella se vea mojada, con gotas.");
    assert.equal(pedidoDe("Objetivo: arreglar el botón. Lo demás no."), "arreglar el botón.");
  });
  it("sin Objetivo, la primera del pedido; sin punto, su primer renglón", () => {
    assert.equal(pedidoDe("Arreglá el v1.2 del menú. Después probalo."), "Arreglá el v1.2 del menú.");
    assert.equal(pedidoDe("migrar el índice"), "migrar el índice");
    assert.equal(pedidoDe(""), "");
  });
});

describe("en qué está la escena", () => {
  const h = { en_cola: false, frenado_en: null, fallo: null } as unknown as Parameters<typeof escenaDe>[0];
  it("al que le falta información espera, no terminó; sin respuesta a tiempo quedó frenado", () => {
    assert.equal(escenaDe(h, "falta-info"), "pide");
    assert.equal(escenaDe({ ...h, falta_vencida: true }, "falta-info"), "frenado");
  });
  it("los demás, como siempre", () => {
    assert.equal(escenaDe({ ...h, en_cola: true }, "trabajando"), "cola");
    assert.deepEqual((["trabajando", "colgado", "decision", "murio", "listo", "entregado"] as const).map((e) => escenaDe(h, e)), ["trabajando", "trabado", "pide", "falla", "listo", "listo"]);
    assert.equal(escenaDe({ ...h, frenado_en: 1 }, "murio"), "frenado");
    assert.equal(escenaDe({ ...h, a_medias: "x" }, "listo"), "medias");
    assert.equal(escenaDe({ ...h, a_medias: "x", continua: "y" }, "entregado"), "siguio");
  });
});
