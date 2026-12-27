// `tablero agregar` no deja entrar basura a espera-dueno: título de menos de 8 letras, y una pregunta
// a espera-dueno sin 2 a 4 opciones y un defecto (salvo los orígenes de texto libre). Corre el CLI de
// verdad contra un tablero TEMPORAL; el real no se toca.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { POSIX } from "./plataforma.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const TMP = carpetaTemporal("hilos-agregar-");
after(() => rmSync(TMP, { recursive: true, force: true }));
Object.assign(process.env, { TABLERO_DIR: path.join(TMP, "tablero"), PA_STATE: path.join(TMP, "pa"), PROYECTOS_REGISTRY: path.join(TMP, "registry.json") });
delete process.env.TABLERO_VISTA;

// El launcher de ESTE árbol (no el `tablero` del PATH, que puede ser otra copia): corre el TS compilado.
const CLI = fileURLToPath(new URL("../../motor/bin/tablero", import.meta.url));
const hayCli = POSIX && existsSync(CLI);

const correr = (...args: string[]) => {
  const r = spawnSync(CLI, args, { env: process.env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  return { rc: r.status, out: r.stdout.trim(), err: r.stderr.trim() };
};

test("título de menos de 8 letras se rechaza; con 8 o más entra", { skip: !hayCli }, () => {
  for (const t of ["nada.", "¿Sí o no?", "   ", "12345 6789"]) {
    const r = correr("agregar", "--columna", "ideas", "--", t);
    assert.equal(r.rc, 2, `«${t}» tendría que rechazarse`);
    assert.equal(r.out, "");
  }
  const ok = correr("agregar", "--columna", "ideas", "--", "Un título");
  assert.equal(ok.rc, 0);
  assert.match(ok.out, /^\d+$/);
});

test("pregunta a espera-dueno sin opciones, con una sola o sin defecto: se rechaza y dice cómo armarla", { skip: !hayCli }, () => {
  const sinOpciones = correr("agregar", "--columna", "espera-dueno", "--tipo", "pregunta", "--", "Pregunta sin botones");
  assert.equal(sinOpciones.rc, 2);
  assert.match(sinOpciones.err, /2 a 4 --opcion y un --defecto/);
  assert.match(sinOpciones.err, /--opcion "Sí, publicar" --opcion "No, esperar" --defecto a/);
  assert.equal(correr("agregar", "--columna", "espera-dueno", "--opcion", "a", "--defecto", "a", "--", "Pregunta con una").rc, 2);
  assert.equal(correr("agregar", "--columna", "espera-dueno", "--opcion", "a", "--opcion", "b", "--", "Pregunta sin defecto").rc, 2);
  // Sin --tipo, una pregunta es lo que no tiene `prueba`: también cuenta.
  assert.equal(correr("agregar", "--columna", "espera-dueno", "--", "Pregunta sin tipo").rc, 2);
});

test("pregunta con dos opciones y defecto entra; una prueba a espera-dueno no necesita opciones", { skip: !hayCli }, () => {
  const ok = correr("agregar", "--columna", "espera-dueno", "--tipo", "pregunta", "--opcion", "Sí", "--opcion", "No", "--defecto", "2", "--", "Elegir el logo nuevo");
  assert.equal(ok.rc, 0);
  assert.match(ok.out, /^\d+$/);
  const prueba = correr("agregar", "--columna", "espera-dueno", "--prueba", "npm test", "--", "Probar el instalador");
  assert.equal(prueba.rc, 0);
});

test("los llamadores automáticos (pa, reparto, repos-empujar) entran sin opciones; un origen cualquiera no", { skip: !hayCli }, () => {
  for (const origen of ["pa", "reparto", "repos-empujar"]) {
    const r = correr("agregar", "--columna", "espera-dueno", "--origen", origen, "--", `Aviso automático de ${origen}`);
    assert.equal(r.rc, 0, `origen ${origen} tendría que entrar`);
  }
  assert.equal(correr("agregar", "--columna", "espera-dueno", "--origen", "worker", "--", "Aviso de un worker").rc, 2);
});
