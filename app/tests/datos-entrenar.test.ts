// El aviso de quién puede entrenar con los chats (src/barra/datos-entrenar.ts), lo que se sabe de cada proveedor y lo que se guarda.
import assert from "node:assert/strict";
import { readFileSync, rmSync } from "node:fs";
import path from "node:path";
import test, { after } from "node:test";
import { avisoDatos, filasDatos } from "../src/barra/datos-entrenar.ts";
import { PROVEEDORES_USO } from "../src/datos/proveedores.ts";
import { es } from "../src/i18n/es.ts";
import { en } from "../src/i18n/en.ts";
import { t } from "../src/i18n/index.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

// Las preferencias se guardan en una carpeta de prueba: se fija antes de cargar el módulo.
const estado = carpetaTemporal("trama-datos-");
process.env.HILOS_STATE = estado;
after(() => rmSync(estado, { recursive: true, force: true }));
const { datosApagadoValido, guardarDatosApagado } = await import("../electron/preferencias.ts");

const con = (...ids: string[]) => ids.map((proveedor) => ({ proveedor, nombre: PROVEEDORES_USO[proveedor]?.marca ?? proveedor }));
const TODOS = con("claude", "google", "chatgpt", "opencode", "grok");
const HOY = "2026-12-24";

test("sólo salen los conectados, primero los que vienen prendidos; Claude y Grok, «no se sabe»", () => {
  assert.deepEqual(filasDatos(TODOS, {}).map((f) => [f.id, f.estado]), [["google", "prendido"], ["chatgpt", "prendido"], ["claude", "nosabe"], ["grok", "nosabe"], ["opencode", "modelos"]]);
  assert.deepEqual(filasDatos(con("claude", "nvidia"), {}).map((f) => f.id), ["claude"]);
  assert.equal(avisoDatos(filasDatos(con("nvidia"), {})), null);
});

test("marcar y desmarcar: dice que lo marcó la persona y desde cuándo, y el aviso baja hasta quedar chico y gris", () => {
  const aviso = (apagados: Record<string, string>) => avisoDatos(filasDatos(TODOS, apagados))!;
  assert.equal(aviso({}).tono, "pide");
  assert.ok(aviso({}).texto.includes("Google") && aviso({}).texto.includes("ChatGPT"));
  const uno = filasDatos(TODOS, { google: HOY });
  assert.equal(uno[0]!.estado, "vos");
  assert.notEqual(uno[0]!.texto, t("susc.e.prendido"));
  assert.ok(!aviso({ google: HOY }).texto.includes("Google"));
  assert.equal(aviso({ google: HOY, chatgpt: HOY }).tono, "nosabe");
  const listo = aviso({ google: HOY, chatgpt: HOY, claude: HOY, grok: HOY });
  assert.equal(listo.tono, "listo");
  assert.ok(listo.detalle?.includes("OpenCode"), "OpenCode no se puede marcar: se sigue diciendo");
  assert.equal(filasDatos(TODOS, { opencode: HOY }).find((f) => f.id === "opencode")!.estado, "modelos");
  assert.deepEqual(filasDatos(TODOS, {}), filasDatos(TODOS, datosApagadoValido({})), "deshacer vuelve a lo de antes");
});

test("nunca se afirma que está apagado o comprobado: lo dice la persona", () => {
  assert.match(es["susc.e.vos"], /^Según vos/);
  assert.match(es["susc.a.listo"], /^Según vos/);
  assert.match(en["susc.e.vos"], /according to you/);
  for (const [k, v] of Object.entries(es)) if (k.startsWith("susc.")) assert.doesNotMatch(String(v), /comprobad|verificad/i, k);
});

test("cada proveedor con datos trae su página oficial y, si se puede apagar, los pasos y dónde", () => {
  for (const [id, { datos }] of Object.entries(PROVEEDORES_USO)) {
    if (!datos) continue;
    assert.match(datos.fuente, /^https:\/\//, id);
    if (datos.entrena === "modelos") assert.ok(datos.nota && !datos.pasos.length, id);
    else assert.ok(datos.pasos.length >= 3 && (datos.enlace || datos.comando), id);
  }
});

test("un proveedor nuevo con datos entra en el aviso sin tocar nada más", () => {
  PROVEEDORES_USO.nuevo = { marca: "Nuevo", datos: { entrena: "prendido", fuente: "https://ejemplo.test/", comando: "nuevo", pasos: [] } };
  try {
    assert.ok(avisoDatos(filasDatos(con("nuevo"), {}))!.texto.startsWith("Nuevo"));
  } finally {
    delete PROVEEDORES_USO.nuevo;
  }
});

test("lo guardado con mala forma se descarta", () => {
  assert.deepEqual(datosApagadoValido({ google: HOY, claude: "ayer", "../x": HOY, chatgpt: 3 }), { google: HOY });
  for (const x of [null, [], "x", 4]) assert.deepEqual(datosApagadoValido(x), {});
});

test("marcar guarda el día en preferencias.json y deshacer lo saca", async () => {
  const enDisco = () => JSON.parse(readFileSync(path.join(estado, "preferencias.json"), "utf8")).datosApagado;
  assert.deepEqual(await guardarDatosApagado("google", true, new Date(2026, 11, 24, 23, 30)), { google: HOY });
  assert.deepEqual(enDisco(), { google: HOY });
  assert.deepEqual(await guardarDatosApagado("../x", true), { google: HOY }, "un proveedor con mala forma no entra");
  assert.deepEqual(await guardarDatosApagado("google", false), {});
  assert.deepEqual(enDisco() ?? {}, {});
});
