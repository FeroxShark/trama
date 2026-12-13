import assert from "node:assert/strict";
import { test } from "node:test";
import { separarAdjuntosTexto, type AdjuntoPendiente } from "../src/privado/adjuntos.ts";
import { colaVacia, moverCola, siguienteDeCola, type PasoCola } from "../src/privado/cola-logica.ts";
import { menuEnPrivado, reemplazarComando, tabCompleta } from "../src/privado/comandos.ts";
import { compactarPrivado, despacharPrivado, registrarCompactarDe, type Envio } from "../src/privado/envio.ts";

/** La caja de un chat con lo que se le fue haciendo. */
function caja(cambios: Partial<Envio> = {}, turno = false) {
  const hechos: string[] = [];
  const envio: Envio = {
    conModos: true,
    formato: (ruta) => `Adjunto: ${ruta}`,
    ocupado: () => turno,
    encolar: (texto) => void hechos.push(`encolar:${texto}`),
    mandar: async (texto, reponer) => void hechos.push(`mandar:${texto}:${reponer ? "repone" : "sin caja"}`),
    limpiar: () => void hechos.push("limpiar"),
    cambiarModo: async (modo) => { hechos.push(`modo:${modo}`); return true; },
    vaciarTexto: () => void hechos.push("vaciar"),
    reponerTexto: (texto) => void hechos.push(`reponer:${texto}`),
    soltarAdjuntos: () => void hechos.push("soltar"),
    ...cambios,
  };
  return { envio, hechos };
}

const adjunto: AdjuntoPendiente = { id: 1, nombre: "a.txt", ruta: "/boveda/estado/adjuntos/x/a.txt", vista: null, esImagen: false };

test("despachar: libre manda con los adjuntos, ocupado encola, vacío no hace nada", async () => {
  const libre = caja();
  await despacharPrivado("hola", [adjunto], libre.envio);
  assert.deepEqual(libre.hechos, ["soltar", "vaciar", `mandar:hola\nAdjunto: ${adjunto.ruta}:repone`]);

  const ocupada = caja({}, true);
  await despacharPrivado("después", [], ocupada.envio);
  assert.deepEqual(ocupada.hechos, ["soltar", "vaciar", "encolar:después"]);

  const vacia = caja();
  await despacharPrivado("   ", [], vacia.envio);
  assert.deepEqual(vacia.hechos, []);
});

test("despachar: /clear limpia y /plan cambia el modo antes de mandar", async () => {
  const limpia = caja();
  await despacharPrivado("/clear", [], limpia.envio);
  assert.deepEqual(limpia.hechos, ["vaciar", "limpiar"]);

  const plan = caja();
  await despacharPrivado("/plan revisá esto", [], plan.envio);
  assert.deepEqual(plan.hechos, ["vaciar", "modo:plan", "soltar", "vaciar", "mandar:revisá esto:repone"]);
});

test("despachar: si /plan no puede cambiar el modo, no manda y devuelve el borrador con sus adjuntos", async () => {
  const c = caja({ cambiarModo: async () => false });
  await despacharPrivado("/plan borrá todo", [adjunto], c.envio);
  assert.deepEqual(c.hechos, ["vaciar", "reponer:/plan borrá todo"]);
});

test("compactar: manda o encola /compact sin tocar el borrador ni los adjuntos", async () => {
  const libre = caja();
  await compactarPrivado(libre.envio);
  assert.deepEqual(libre.hechos, ["mandar:/compact:sin caja"]);

  const ocupada = caja({}, true);
  await compactarPrivado(ocupada.envio);
  assert.deepEqual(ocupada.hechos, ["encolar:/compact"]);
});

test("registro de Compactar: al reabrir un chat anterior el botón sigue, y uno oculto o sin modos no lo pisa", () => {
  let puesto: (() => void) | null = null;
  const registrar = (fn: (() => void) | null) => { puesto = fn; };
  const de = { a: () => {}, b: () => {} };
  const efectos = new Map<"a" | "b", (() => void) | undefined>();
  // Como React: primero todas las limpiezas y después los efectos, en el orden de los chats.
  const pintar = (visible: "a" | "b") => {
    for (const limpiar of efectos.values()) limpiar?.();
    for (const id of ["a", "b"] as const) efectos.set(id, registrarCompactarDe(id === visible, true, registrar, de[id]));
  };

  pintar("a");
  assert.equal(puesto, de.a);
  pintar("b");
  assert.equal(puesto, de.b);
  pintar("a");
  assert.equal(puesto, de.a);

  assert.equal(registrarCompactarDe(true, false, registrar, de.b), undefined);
  assert.equal(puesto, de.a);
});

test("un adjunto con espacios en el nombre se separa del cuerpo del mensaje", () => {
  const ruta = "/boveda/estado/adjuntos/x/mi informe.pdf";
  assert.deepEqual(separarAdjuntosTexto(`Mirá esto\nAdjunto: ${ruta}`), { cuerpo: "Mirá esto", rutas: [ruta] });
});

const tras = (...pasos: PasoCola[]) => pasos.reduce(moverCola, colaVacia);
const dos: PasoCola[] = [{ tipo: "encolar", texto: "uno", id: 1 }, { tipo: "encolar", texto: "dos", id: 2 }];

test("cola: sale sola en orden si el turno termina bien", () => {
  const e = tras(...dos, { tipo: "fin", error: false });
  assert.equal(siguienteDeCola(e)?.texto, "uno");
  assert.equal(siguienteDeCola(moverCola(e, { tipo: "sacar" }))?.texto, "dos");
});

test("cola: «Parar» y un turno con error la pausan, y escribir algo más no la reanuda", () => {
  for (const paso of [{ tipo: "parar" }, { tipo: "fin", error: true }] satisfies PasoCola[]) {
    const e = tras(...dos, paso, { tipo: "fin", error: false }, { tipo: "encolar", texto: "tres", id: 3 });
    assert.equal(siguienteDeCola(e), null);
    assert.equal(e.items.length, 3);
  }
  // Sin nada encolado no queda una pausa esperando al próximo mensaje.
  assert.equal(siguienteDeCola(tras({ tipo: "parar" }, ...dos))?.texto, "uno");
});

test("cola: «Mandar ya» reanuda y el final del turno que cortó no la vuelve a pausar", () => {
  const e = tras(...dos, { tipo: "mandarYa", id: 2, enCurso: true }, { tipo: "fin", error: true });
  assert.equal(siguienteDeCola(e)?.texto, "dos");
  // Sólo ese final: un error del turno siguiente la pausa.
  assert.equal(siguienteDeCola(tras(...dos, { tipo: "mandarYa", id: 2, enCurso: true }, { tipo: "fin", error: true },
    { tipo: "sacar" }, { tipo: "fin", error: true })), null);
});

test("cola: un envío fallido vuelve al frente en pausa, y bloquear la vacía", () => {
  const e = tras(...dos, { tipo: "sacar" }, { tipo: "fallo", item: { id: 1, texto: "uno" } });
  assert.deepEqual(e.items.map((x) => x.id), [1, 2]);
  assert.equal(siguienteDeCola(e), null);
  assert.deepEqual(moverCola(e, { tipo: "vaciar" }), colaVacia);
});

test("menú «/»: Tab completa una vez y después deja salir el foco", () => {
  const menu = menuEnPrivado("/comp", 5, [], true)!;
  assert.equal(tabCompleta("/comp", menu, menu.filas[0]), true);
  const hecho = reemplazarComando("/comp", menu, menu.filas[0]);
  const otra = menuEnPrivado(hecho.texto, hecho.caret, [], true)!;
  assert.equal(tabCompleta(hecho.texto, otra, otra.filas[0]), false);
});
