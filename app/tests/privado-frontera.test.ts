import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import ts from "typescript";

const app = path.join(import.meta.dirname, "..");
const electron = path.join(app, "electron");
const src = path.join(app, "src");
const relativo = (raiz: string, archivo: string) => path.relative(raiz, archivo).split(path.sep).join("/");
const esCodigo = (archivo: string) => /\.[cm]?[jt]sx?$/.test(archivo);
const extensiones = [".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"];

function archivosDe(carpeta: string): string[] {
  return readdirSync(carpeta, { recursive: true, withFileTypes: true })
    .filter((entrada) => entrada.isFile())
    .map((entrada) => path.join(entrada.parentPath, entrada.name));
}

function resolver(archivo: string, ruta: string): string | undefined {
  const destino = path.resolve(path.dirname(archivo), ruta);
  const ext = path.extname(destino);
  const candidatos = [destino];
  if (!ext) {
    candidatos.push(...extensiones.map((x) => destino + x), ...extensiones.map((x) => path.join(destino, "index" + x)));
  } else if (/^\.[cm]?jsx?$/.test(ext)) {
    const base = destino.slice(0, -ext.length);
    candidatos.push(base + ext.replace("j", "t"));
    if (ext === ".js") candidatos.push(base + ".tsx");
  }
  return candidatos.find((candidato) => statSync(candidato, { throwIfNoEntry: false })?.isFile());
}

function modulo(nodo: ts.Node): ts.Expression | undefined {
  if (ts.isImportDeclaration(nodo) && !nodo.importClause?.isTypeOnly) return nodo.moduleSpecifier;
  if (ts.isExportDeclaration(nodo) && !nodo.isTypeOnly) return nodo.moduleSpecifier;
  if (ts.isImportEqualsDeclaration(nodo) && !nodo.isTypeOnly && ts.isExternalModuleReference(nodo.moduleReference)) {
    return nodo.moduleReference.expression;
  }
  if (ts.isCallExpression(nodo)) {
    const fn = nodo.expression;
    if (fn.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(fn) && fn.text === "require")) return nodo.arguments[0];
  }
}

function recorrer(entradas: string[], prohibido: (destino: string, externo: boolean) => boolean) {
  const vistos = new Set<string>();
  function visitar(archivo: string) {
    if (vistos.has(archivo) || !esCodigo(archivo)) return;
    vistos.add(archivo);
    const fuente = ts.createSourceFile(archivo, readFileSync(archivo, "utf8"), ts.ScriptTarget.Latest, true);
    function leer(nodo: ts.Node) {
      const ref = modulo(nodo);
      if (ref && ts.isStringLiteralLike(ref)) {
        const ruta = ref.text;
        const linea = fuente.getLineAndCharacterOfPosition(ref.getStart(fuente)).line + 1;
        const desde = `${relativo(app, archivo)}:${linea}`;
        const externo = !/^\.{1,2}\//.test(ruta);
        const destino = externo ? ruta : resolver(archivo, ruta);
        assert.ok(destino, `${desde}: no se pudo resolver ${ruta}`);
        assert.ok(!prohibido(destino, externo), `${desde}: importa ${ruta}`);
        if (!externo) visitar(destino);
      }
      ts.forEachChild(nodo, leer);
    }
    leer(fuente);
  }
  for (const entrada of entradas) visitar(entrada);
}

test("el motor de Privado depende sólo de módulos puros y de node:*", () => {
  const prohibidos = /^(?:nucleo|log|bitacora|lider|remoto[^/]*|motor[^/]*|maquinas|locales|pa|titulo-chat|puntos|proyectos-auto|contexto-local)\.ts$|^cli\//;
  recorrer(archivosDe(path.join(electron, "privado")), (destino, externo) => (
    externo ? !destino.startsWith("node:") : prohibidos.test(relativo(electron, destino))
  ));
});

test("la vista de Privado queda aislada del hilo común y del almacenamiento web", () => {
  const entradas = archivosDe(path.join(src, "privado"));
  const prohibidos = new Set(["volver.ts", "datos/fuente.ts", "puente.ts"]);
  recorrer(entradas, (destino, externo) => {
    if (externo) return false;
    const ruta = relativo(src, destino);
    // El dictado de la caja (grabar y pasar a WAV) no tiene imports: se permite junto con el markdown.
    return prohibidos.has(ruta) || (ruta.startsWith("hilo/") && ruta !== "hilo/markdown.ts" && ruta !== "hilo/dictado.ts");
  });
  const prohibido = /localStorage|sessionStorage|indexedDB|document\.cookie|window\.trama|console\./;
  for (const archivo of entradas) {
    const lineas = readFileSync(archivo, "utf8").split("\n");
    const indice = lineas.findIndex((linea) => prohibido.test(linea));
    assert.equal(indice, -1, `${relativo(src, archivo)}:${indice + 1}: acceso prohibido`);
  }
});

test("el recorrido detecta un import prohibido a través de un archivo intermedio", (t) => {
  const carpeta = mkdtempSync(path.join(os.tmpdir(), "trama-privado-frontera-"));
  t.after(() => rmSync(carpeta, { recursive: true, force: true }));
  const entrada = path.join(carpeta, "entrada.ts");
  const intermedio = path.join(carpeta, "intermedio.tsx");
  writeFileSync(entrada, 'export * from "./intermedio";');
  const prohibido = (destino: string, externo: boolean) => externo && destino === "electron";
  const tipos = 'import type { App } from "electron";\nimport "./entrada.js";\n';
  writeFileSync(intermedio, tipos);
  assert.doesNotThrow(() => recorrer([entrada], prohibido));
  for (const importacion of ['import { app } from "electron";', 'export * from "electron";', 'import("electron");', 'require("electron");']) {
    writeFileSync(intermedio, tipos + importacion);
    assert.throws(() => recorrer([entrada], prohibido), /intermedio\.tsx:3: importa electron/);
  }
});

// Adentro de la bóveda cualquier nombre puede ser un enlace del agente: por ruta no se borra, no se crea en cadena, no se
// lee ni se escribe. Eso lo hace `privado/sin-enlaces.ts`. Lo de la lista son rutas de afuera de la bóveda.
const FUERA_DE_LA_BOVEDA: Record<string, string[]> = {
  "privado-canales.ts": ["ruta", 'join(app, "package.json")', 'join(paquete, "package.json")'],
  "privado-dictado.ts": ["path.join(trama, nombre)", "trama", "trabajo"],
  "privado-modelo.ts": ["`/proc/${pid}/limits`"],
  "privado/boveda.ts": ["`/proc/${pid}/task/${pid}/children`", "sitio.base", "temporal", "runtimeTrama"],
  "privado/guardian.ts": ['"/proc/self/mountinfo"'],
  "privado/manejadores.ts": ["ruta", "dirname(ruta)"],
  "privado/pantalla.ts": ["dirname(ruta)", "temporal", "rutaBandera(d)"],
};

/** Las llamadas por ruta de `node:fs` de un fuente: su primer argumento tal cual está escrito (`fd` es un descriptor). */
function porRuta(nombre: string, texto: string): string[] {
  const fuente = ts.createSourceFile(nombre, texto, ts.ScriptTarget.Latest, true);
  const vigiladas = /^(?:rm|rmSync|mkdir|mkdirSync|writeFile|writeFileSync|readFile|readFileSync|appendFile|appendFileSync)$/;
  const importadas = new Map<string, string>();
  const espacios = new Set<string>();
  for (const s of fuente.statements) {
    if (!ts.isImportDeclaration(s) || !/^"(?:node:)?fs(?:\/promises)?"$/.test(s.moduleSpecifier.getText(fuente))) continue;
    const de = s.importClause?.namedBindings;
    if (s.importClause?.name) espacios.add(s.importClause.name.text);
    if (de && ts.isNamespaceImport(de)) espacios.add(de.name.text);
    if (de && ts.isNamedImports(de)) for (const i of de.elements) importadas.set(i.name.text, (i.propertyName ?? i.name).text);
  }
  const halladas: string[] = [];
  function leer(nodo: ts.Node) {
    if (ts.isCallExpression(nodo)) {
      const fn = nodo.expression;
      const real = ts.isIdentifier(fn) ? importadas.get(fn.text)
        : ts.isPropertyAccessExpression(fn) && espacios.has(fn.expression.getText(fuente).split(".")[0]) ? fn.name.text : undefined;
      const ruta = nodo.arguments[0]?.getText(fuente);
      // `mkdir` de un solo nivel no atraviesa nada que no le hayan dado.
      const suelto = /^mkdir/.test(real ?? "") && !/recursive/.test(nodo.arguments[1]?.getText(fuente) ?? "");
      if (real && vigiladas.test(real) && ruta !== undefined && ruta !== "fd" && !suelto) halladas.push(ruta);
    }
    ts.forEachChild(nodo, leer);
  }
  leer(fuente);
  return halladas;
}

test("el host no borra, crea en cadena, lee ni escribe por ruta dentro de la bóveda", () => {
  const archivos = archivosDe(electron).filter((a) => {
    const r = relativo(electron, a);
    return esCodigo(a) && /^privado/.test(r) && r !== "privado/sin-enlaces.ts";
  });
  assert.ok(archivos.length > 8);
  for (const archivo of archivos) {
    const r = relativo(electron, archivo);
    for (const ruta of porRuta(r, readFileSync(archivo, "utf8"))) {
      assert.ok(FUERA_DE_LA_BOVEDA[r]?.includes(ruta), `${r}: toca «${ruta}» por ruta; dentro de la bóveda va por privado/sin-enlaces.ts`);
    }
  }
});

test("la regla de la bóveda ve las llamadas por ruta, con alias o con el módulo entero", () => {
  const fuente = `import { rm as borrar, mkdir } from "node:fs/promises";
import * as fs from "node:fs";
borrar(join(raiz, "estado"), { recursive: true });
mkdir(a, { recursive: true });
mkdir(b);
fs.readFileSync(join(raiz, "x"));
fs.promises.writeFile(raiz, "x");
fs.writeFileSync(fd, "x");
archivo.writeFile("x");`;
  assert.deepEqual(porRuta("x.ts", fuente), ['join(raiz, "estado")', "a", 'join(raiz, "x")', "raiz"]);
});
