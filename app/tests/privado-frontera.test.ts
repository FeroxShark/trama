import assert from "node:assert/strict";
import { readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import ts from "typescript";
import { carpetaTemporal } from "../scripts/temporales.mjs";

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
  const carpeta = carpetaTemporal("trama-privado-frontera-");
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

// Adentro de la bóveda cualquier nombre puede ser un enlace del agente: el host entra por `privado/sin-enlaces.ts`. Toda
// otra llamada por ruta (o por descriptor) a `node:fs` en Privado está anotada abajo como `función › llamada(rutas)`, con
// cuántas veces aparece: una nueva, o la misma desde otra función, hace fallar hasta que se revise y se anote.
const PERMITIDAS: Record<string, string[]> = {
  // Afuera de la bóveda.
  "privado-canales.ts": [
    'carpetasDsh › readFileSync(join(paquete, "package.json"))',
    'distParaDsh › readFileSync(join(app, "package.json"))',
    "leerTexto › readFileSync(ruta)",
  ],
  "privado-dictado.ts": [
    "barrer › readdirSync(trama)", "barrer › rmSync(path.join(trama, nombre))",
    "correr › mkdir(trama)", "correr › mkdir(datosHandy)", "correr › rm(trabajo)",
  ],
  "privado-modelo.ts": ["noVuelca › readFile(`/proc/${pid}/limits`)", "anotaElServidor › readFile(`/proc/${pid}/cmdline`)", "anotaElServidor › readFile(`/proc/${pid}/environ`)"],
  "privado/boveda.ts": [
    "abrir › mkdirSync(runtimeTrama)", "abrir › readFileSync(`/proc/${pid}/task/${pid}/children`)",
    "carpeta › mkdirSync(ruta)", "crear › mkdirSync(sitio.base)", 'crear › renameSync(temporal, join(sitio.base, "cifrado"))',
    "crear › rmSync(temporal)",
    // Por descriptor (lo abre `abrirArchivoSinEnlaces`).
    "escribirSinEnlace › writeFileSync(fd)",
    "hijoEnOtraRed › readFileSync(`/proc/${pidGuardian}/task/${pidGuardian}/children`)",
  ],
  // En la bóveda, por `enCarpetaSinEnlaces` (nombres sueltos en la carpeta del host); el socket y la carpeta de trabajo
  // de la consulta van en `$XDG_RUNTIME_DIR/trama`, fuera de la bóveda.
  "privado/delegar.ts": [
    "abrirCanal › mkdir(carpeta)", "anotarConsulta › writeFileSync(fd)", "borrarConsultas › unlinkSync(join(c, `${chat}.jsonl`))",
    "correrClaude › rm(carpeta)", "escribirJson › openSync(temporal)", "escribirJson › writeFileSync(fd)",
    "escribirJson › renameSync(temporal, join(carpeta, nombre))", "escribirJson › unlinkSync(temporal)",
    "prepararCarpetaHost › readdirSync(carpeta)",
  ],
  "privado/guardian.ts": ['montado › readFileSync("/proc/self/mountinfo")'],
  "privado/manejadores.ts": [
    "guardarAjustes › mkdir(dirname(ruta))", "guardarAjustes › open(temporal)", "guardarAjustes › rename(temporal, ruta)",
    "guardarAjustes › unlink(temporal)", "leerAjustes › readFileSync(ruta)",
    // En la bóveda: `ruta` cuelga del descriptor que dio `enCarpetaSinEnlaces`; `wx` y `unlink` no siguen el último enlace.
    "adjuntar › open(ruta)", "adjuntar › unlink(ruta)",
  ],
  "privado/pantalla.ts": [
    "ponerBandera › mkdir(dirname(ruta))", "ponerBandera › open(temporal)", "ponerBandera › rename(temporal, ruta)",
    "ponerBandera › rm(temporal)", "sacarBandera › rm(rutaBandera(d))",
  ],
  // En la bóveda, sólo nombres sueltos en `raiz` (de confianza) o en una carpeta de `enCarpetaSinEnlaces`: `wx`, `rename`,
  // `unlink` y `rm` no siguen el enlace, y `fd` ya viene abierto sin enlaces.
  "privado/registro.ts": [
    "agregar › writeFileSync(fd)", "borrarChat › unlinkSync(join(ruta, `${id}.jsonl`))", "guardar › openSync(temporal)",
    "borrar › rmSync(ruta)", 'borrarRastros › readdirSync(carpeta)',
    "guardar › writeFileSync(fd)", 'guardar › renameSync(temporal, join(raiz, "registro.json"))', "guardar › unlinkSync(temporal)",
  ],
  "privado/relevo.ts": ["prepararAfuera › unlinkSync(sock)"],
  // Dentro de `enCarpetaSinEnlaces`.
  "privado/sesion.ts": ["haySesionDeClaude › readdirSync(ruta)"],
};

const VIGILADAS = new Set(["rm", "mkdir", "writeFile", "readFile", "appendFile", "open", "unlink", "rename", "readdir", "rmdir",
  "symlink", "link", "cp", "copyFile", "truncate", "createReadStream", "createWriteStream"].flatMap((n) => [n, `${n}Sync`]));
const DOS_RUTAS = /^(?:rename|symlink|link|cp|copyFile)(?:Sync)?$/;

/** El nombre de la función con nombre que contiene a `nodo`. */
function funcionDe(nodo: ts.Node): string {
  for (let n = nodo.parent; n; n = n.parent) {
    if ((ts.isFunctionDeclaration(n) || ts.isMethodDeclaration(n)) && n.name) return n.name.getText();
    if ((ts.isVariableDeclaration(n) || ts.isPropertyAssignment(n)) && n.initializer
      && (ts.isArrowFunction(n.initializer) || ts.isFunctionExpression(n.initializer))) return n.name.getText();
  }
  return "(módulo)";
}

/** Los usos de `node:fs` vigilados de un fuente. */
function usosDeFs(nombre: string, texto: string): string[] {
  const fuente = ts.createSourceFile(nombre, texto, ts.ScriptTarget.Latest, true);
  const esFs = /^["'](?:node:)?fs(?:\/promises)?["']$/;
  const importadas = new Map<string, string>();
  const espacios = new Set<string>();
  for (const s of fuente.statements) {
    if (!ts.isImportDeclaration(s) || !esFs.test(s.moduleSpecifier.getText(fuente))) continue;
    const de = s.importClause?.namedBindings;
    if (s.importClause?.name) espacios.add(s.importClause.name.text);
    if (de && ts.isNamespaceImport(de)) espacios.add(de.name.text);
    if (de && ts.isNamedImports(de)) for (const i of de.elements) {
      const real = (i.propertyName ?? i.name).text;
      if (real === "promises") espacios.add(i.name.text);
      else importadas.set(i.name.text, real);
    }
  }
  const usos: string[] = [];
  function leer(nodo: ts.Node) {
    if (ts.isImportDeclaration(nodo)) return;
    const ref = modulo(nodo);
    if (ref && esFs.test(ref.getText(fuente))) usos.push(`${funcionDe(nodo)} › ${nodo.getText(fuente)}`);
    const esNombre = ts.isIdentifier(nodo) && importadas.has(nodo.text)
      && !(ts.isPropertyAccessExpression(nodo.parent) && nodo.parent.name === nodo);
    const esMiembro = ts.isPropertyAccessExpression(nodo) && espacios.has(nodo.expression.getText(fuente).split(".")[0]);
    if (esNombre || esMiembro) {
      const real = esMiembro ? nodo.name.text : importadas.get((nodo as ts.Identifier).text)!;
      if (VIGILADAS.has(real)) {
        const llamada = ts.isCallExpression(nodo.parent) && nodo.parent.expression === nodo ? nodo.parent : undefined;
        const rutas = llamada?.arguments.slice(0, DOS_RUTAS.test(real) ? 2 : 1).map((a) => a.getText(fuente)).join(", ");
        // Sin llamarla (pasada como valor o con otro nombre) no se sabe qué va a tocar.
        usos.push(`${funcionDe(nodo)} › ${real}${llamada ? `(${rutas})` : " sin llamar"}`);
      }
    }
    ts.forEachChild(nodo, leer);
  }
  leer(fuente);
  return usos.sort();
}

test("el host sólo toca archivos en Privado donde está anotado", () => {
  const archivos = archivosDe(electron).filter((a) => {
    const r = relativo(electron, a);
    return esCodigo(a) && /^privado/.test(r) && r !== "privado/sin-enlaces.ts";
  });
  assert.ok(archivos.length > 8);
  const hallados: Record<string, string[]> = {};
  for (const archivo of archivos) {
    const r = relativo(electron, archivo);
    const usos = usosDeFs(r, readFileSync(archivo, "utf8"));
    if (usos.length) hallados[r] = usos;
  }
  const ordenadas = Object.fromEntries(Object.entries(PERMITIDAS).map(([r, usos]) => [r, [...usos].sort()]));
  assert.deepEqual(hallados, ordenadas, "dentro de la bóveda va por privado/sin-enlaces.ts; lo demás se anota en PERMITIDAS");
});

test("la regla de la bóveda ve las llamadas con alias, con el módulo entero o sin llamar", () => {
  const fuente = `import { rm as borrar, openSync, lstatSync } from "node:fs/promises";
import * as fs from "node:fs";
function uno() { borrar(join(raiz, "estado"), { recursive: true }); openSync(fd); lstatSync(x); }
const dos = async () => { fs.promises.rename(a, b); await new Promise(() => fs.rmdirSync(c)); };
const otro = openSync;
import("node:fs");
archivo.writeFile("x");`;
  assert.deepEqual(usosDeFs("x.ts", fuente), [
    "(módulo) › import(\"node:fs\")", "(módulo) › openSync sin llamar", "dos › rename(a, b)", "dos › rmdirSync(c)",
    'uno › openSync(fd)', 'uno › rm(join(raiz, "estado"))',
  ]);
});
