import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs, { closeSync, constants, existsSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, rmSync, symlinkSync, truncateSync, writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { anotar, ErrorRegistro, historial, listar, NOTA_HISTORIAL_APARTADO, nuevoChat, TOPE_HISTORIAL } from "../electron/privado/registro.ts";
import { ARCHIVOS_INICIALES, CARPETAS_BOVEDA, prepararBoveda } from "../electron/privado/boveda.ts";
import { validarMcpJson } from "../electron/privado/sesion.ts";
import { abrirArchivoSinEnlaces, borrarArbolSinEnlaces, enCarpetaSinEnlaces, leerArchivoSinEnlaces, leerColaSinEnlaces, TOPE_ARCHIVO } from "../electron/privado/sin-enlaces.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const opciones = { skip: process.platform !== "linux" };

function carpeta(t: TestContext): string {
  const ruta = carpetaTemporal("privado-sin-enlaces-");
  t.after(() => rmSync(ruta, { recursive: true, force: true }));
  return ruta;
}

const gigante = (ruta: string, bytes: number) => {
  writeFileSync(ruta, "");
  truncateSync(ruta, bytes);
};

test("un enlace en una carpeta intermedia o en la última no se sigue", opciones, (t) => {
  for (const enlace of ["a", "a/b", "a/b/c"]) {
    const raiz = carpeta(t);
    const afuera = carpeta(t);
    mkdirSync(join(afuera, "b", "c"), { recursive: true });
    const partes = enlace.split("/");
    mkdirSync(join(raiz, ...partes.slice(0, -1)), { recursive: true });
    symlinkSync(afuera, join(raiz, enlace));
    assert.throws(() => enCarpetaSinEnlaces(raiz, ["a", "b", "c"], false, (ruta) => writeFileSync(join(ruta, "x"), "x")));
    assert.deepEqual(readdirSync(afuera, { recursive: true }).sort(), ["b", "b/c"]);
  }
});

test("los descriptores siguen abiertos hasta que termina un trabajo asíncrono", opciones, async (t) => {
  const raiz = carpeta(t);
  await enCarpetaSinEnlaces(raiz, ["a", "b"], true, async (ruta) => {
    await new Promise((ok) => setImmediate(ok));
    writeFileSync(join(ruta, "x"), "hola");
  });
  assert.equal(readFileSync(join(raiz, "a", "b", "x"), "utf8"), "hola");
  assert.throws(() => enCarpetaSinEnlaces(raiz, [".."], false, () => {}));
});

test("un archivo que es enlace, FIFO, carpeta o gigante no se abre", opciones, (t) => {
  const raiz = carpeta(t);
  const afuera = carpeta(t);
  writeFileSync(join(afuera, "secreto"), "ajeno");
  symlinkSync(join(afuera, "secreto"), join(raiz, "enlace"));
  assert.throws(() => leerArchivoSinEnlaces(join(raiz, "enlace")), { code: "ELOOP" });
  assert.throws(() => abrirArchivoSinEnlaces(join(raiz, "enlace"), constants.O_WRONLY | constants.O_TRUNC), { code: "ELOOP" });
  assert.equal(readFileSync(join(afuera, "secreto"), "utf8"), "ajeno");
  execFileSync("mkfifo", [join(raiz, "fifo")]);
  assert.throws(() => leerArchivoSinEnlaces(join(raiz, "fifo")), /no es un archivo/);
  mkdirSync(join(raiz, "dir"));
  assert.throws(() => leerArchivoSinEnlaces(join(raiz, "dir")), /no es un archivo/);
  gigante(join(raiz, "grande"), TOPE_ARCHIVO + 1);
  assert.throws(() => leerArchivoSinEnlaces(join(raiz, "grande")), /demasiado grande/);
});

test("un archivo que crece después de abrirlo tampoco pasa del tope", (t) => {
  const ruta = join(carpeta(t), "h");
  writeFileSync(ruta, "0123456789");
  const real = fs.fstatSync;
  let miradas = 0;
  // La primera mirada (la del tope) lo ve todavía chico; la segunda, ya crecido.
  t.mock.method(fs, "fstatSync", (fd: number) => {
    const estado = real(fd);
    if (++miradas === 1) estado.size = 4;
    return estado;
  });
  syncBuiltinESMExports();
  t.after(() => {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  });
  assert.equal(leerArchivoSinEnlaces(ruta, 4), "0123");
  assert.equal(miradas, 2);
});

test("la cola de un archivo largo trae sólo líneas enteras", (t) => {
  const ruta = join(carpeta(t), "h");
  writeFileSync(ruta, "uno\ndos\ntres\n");
  assert.equal(leerColaSinEnlaces(ruta, 100), "uno\ndos\ntres\n");
  assert.equal(leerColaSinEnlaces(ruta, 9), "dos\ntres\n");
  assert.equal(leerColaSinEnlaces(ruta, 8), "tres\n");
});

test("listar, historial y mcp.json tienen tope de tamaño", opciones, (t) => {
  const raiz = carpeta(t);
  const { id } = nuevoChat(raiz, "general");
  mkdirSync(join(raiz, "estado", "hilos"), { recursive: true });
  mkdirSync(join(raiz, "estado", "claude"));
  const hilo = join(raiz, "estado", "hilos", `${id}.jsonl`);
  // Un historial enorme no deja el chat sin abrir: se lee el final.
  gigante(hilo, TOPE_HISTORIAL + 1024);
  const ultimo = { t: "yo", texto: "último", ts: 2 };
  writeFileSync(hilo, `\n${JSON.stringify(ultimo)}\n`, { flag: "a" });
  assert.deepEqual(historial(raiz, id), [ultimo]);
  gigante(join(raiz, "estado", "claude", "mcp.json"), TOPE_ARCHIVO + 1);
  assert.deepEqual(validarMcpJson(raiz), { ok: false, detalle: "no se pudo leer" });
  gigante(join(raiz, "registro.json"), TOPE_ARCHIVO + 1);
  assert.throws(() => listar(raiz), (e) => e instanceof ErrorRegistro && e.codigo === "registro");
});

test("borrar un árbol borra los enlaces, nunca su destino", opciones, (t) => {
  const raiz = carpeta(t);
  const afuera = carpeta(t);
  writeFileSync(join(afuera, "ajeno"), "no tocar");
  mkdirSync(join(raiz, "arbol", "a", "b"), { recursive: true });
  writeFileSync(join(raiz, "arbol", "a", "b", "x"), "x");
  symlinkSync(afuera, join(raiz, "arbol", "a", "a-carpeta"));
  symlinkSync(join(afuera, "ajeno"), join(raiz, "arbol", "a-archivo"));
  execFileSync("mkfifo", [join(raiz, "arbol", "fifo")]);
  const fd = openSync(join(raiz, "arbol"), constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
  try {
    borrarArbolSinEnlaces(fd);
  } finally {
    closeSync(fd);
  }
  assert.deepEqual(readdirSync(join(raiz, "arbol")), []);
  assert.equal(existsSync(join(raiz, "arbol")), true);
  assert.equal(readFileSync(join(afuera, "ajeno"), "utf8"), "no tocar");
});

test("con enlaces en las carpetas esperadas la bóveda se prepara igual: los aparta sin tocar su destino", opciones, (t) => {
  const raiz = carpeta(t);
  const afuera = carpeta(t);
  writeFileSync(join(afuera, "ajeno"), "no tocar");
  mkdirSync(join(raiz, "estado", "dsh"), { recursive: true });
  symlinkSync(afuera, join(raiz, "proyectos"));
  symlinkSync(afuera, join(raiz, "estado", "claude"));
  symlinkSync("/no/existe", join(raiz, "estado", "hilos"));
  writeFileSync(join(raiz, "estado", "adjuntos"), "un archivo donde va una carpeta");
  prepararBoveda(raiz);
  for (const nombre of CARPETAS_BOVEDA) assert.equal(lstatSync(join(raiz, nombre)).isDirectory(), true, nombre);
  for (const { ruta, texto } of ARCHIVOS_INICIALES) assert.equal(readFileSync(join(raiz, ruta), "utf8"), texto);
  assert.deepEqual(readdirSync(afuera), ["ajeno"]);
  assert.equal(readdirSync(raiz).filter((n) => /^proyectos\.enlace-\d+$/.test(n)).length, 1);
  const apartados = readdirSync(join(raiz, "estado")).filter((n) => /\.enlace-\d+$/.test(n)).map((n) => n.split(".")[0]).sort();
  assert.deepEqual(apartados, ["adjuntos", "claude", "hilos"]);
  prepararBoveda(raiz);
});

test("al preparar la bóveda se borran los restos del dictado viejo, sin seguir enlaces", opciones, (t) => {
  const raiz = carpeta(t);
  const afuera = carpeta(t);
  writeFileSync(join(afuera, "ajeno"), "no tocar");
  const datos = join(raiz, "estado", "dictado", "u", "datos");
  mkdirSync(datos, { recursive: true });
  writeFileSync(join(datos, "handy.log"), "texto dictado");
  symlinkSync(afuera, join(datos, "enlace"));
  prepararBoveda(raiz);
  assert.equal(existsSync(join(raiz, "estado", "dictado")), false);
  // Si lo que quedó es un enlace, se va el enlace y no su destino.
  symlinkSync(afuera, join(raiz, "estado", "dictado"));
  prepararBoveda(raiz);
  assert.equal(readdirSync(join(raiz, "estado")).includes("dictado"), false);
  assert.equal(readFileSync(join(afuera, "ajeno"), "utf8"), "no tocar");
});

test("un registro.json que es enlace se aparta: la bóveda sigue y la lista lo dice", opciones, (t) => {
  const raiz = carpeta(t);
  const afuera = carpeta(t);
  writeFileSync(join(afuera, "ajeno"), "no tocar");
  symlinkSync(join(afuera, "ajeno"), join(raiz, "registro.json"));
  assert.deepEqual(listar(raiz), { v: 1, proyectos: ["general"], chats: [], apartado: true });
  assert.equal(readdirSync(raiz).filter((n) => /^registro\.json\.enlace-\d+$/.test(n)).length, 1);
  nuevoChat(raiz, "general");
  assert.equal(listar(raiz).chats.length, 1);
  assert.equal(readFileSync(join(afuera, "ajeno"), "utf8"), "no tocar");
});

test("un historial que es enlace o FIFO se aparta, al leer y al escribir, y el chat lo dice", opciones, (t) => {
  const raiz = carpeta(t);
  const afuera = carpeta(t);
  writeFileSync(join(afuera, "ajeno"), "no tocar");
  const { id } = nuevoChat(raiz, "general");
  mkdirSync(join(raiz, "estado", "hilos"), { recursive: true });
  const hilo = join(raiz, "estado", "hilos", `${id}.jsonl`);
  const nota = { tipo: "aviso", aviso: { clase: "nota", texto: NOTA_HISTORIAL_APARTADO, grave: false } };

  symlinkSync(join(afuera, "ajeno"), hilo);
  const leido = historial(raiz, id);
  assert.deepEqual(leido.map((i) => i.t === "ev" && i.e), [nota]);

  rmSync(hilo);
  execFileSync("mkfifo", [hilo]);
  anotar(raiz, id, { t: "yo", texto: "sigo", ts: 2 });
  const despues = historial(raiz, id);
  assert.equal(despues.length, 2);
  assert.deepEqual(despues[1], { t: "yo", texto: "sigo", ts: 2 });
  assert.equal(readFileSync(join(afuera, "ajeno"), "utf8"), "no tocar");
  assert.ok(readdirSync(join(raiz, "estado", "hilos")).some((n) => n.startsWith(`${id}.jsonl.enlace-`)));
  // La ventana reconoce la misma marca (no puede importar el módulo del host).
  const vista = readFileSync(join(import.meta.dirname, "..", "src", "privado", "ChatPrivado.tsx"), "utf8");
  assert.ok(vista.includes(`"${NOTA_HISTORIAL_APARTADO}"`));
});
