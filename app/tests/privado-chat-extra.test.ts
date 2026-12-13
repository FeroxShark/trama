import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import * as registro from "../electron/privado/registro.ts";
import {
  archivosDeDatos,
  esImagenPrivada,
  nombreDeArchivo,
  separarAdjuntosTexto,
  textoConAdjuntos,
  tieneArchivos,
} from "../src/privado/adjuntos.ts";
import { encolar, ponerPrimero, promoverEnCola, quitarDeCola, sacarPrimero } from "../src/privado/cola-logica.ts";
import {
  ejecutaDirecto,
  menuEnPrivado,
  moverSeleccion,
  parsearComandoPrivado,
  reemplazarComando,
  sugerenciasPrivado,
} from "../src/privado/comandos.ts";
import {
  actividadDe,
  contarCambios,
  cuerpoHerramienta,
  primeraLineaPensada,
  resumenHerramienta,
  rutaCorta,
  ultimaLineaPensada,
} from "../src/privado/herramientas.ts";
import { aplicar, NOTA_COMPACTADO, vaciar } from "../src/privado/hilo.ts";

// --- Cola en memoria ---------------------------------------------------------

test("cola: encola en orden, ignora vacíos, quita, promueve para Mandar ya y reincorpora sin duplicar", () => {
  let cola = encolar([], "   ", 1);
  assert.deepEqual(cola, []);

  cola = encolar(cola, "primero", 1);
  cola = encolar(cola, "segundo", 2);
  cola = encolar(cola, "tercero", 3);
  assert.deepEqual(cola.map((x) => x.texto), ["primero", "segundo", "tercero"]);

  const promovida = promoverEnCola(cola, 3);
  assert.deepEqual(promovida.map((x) => x.id), [3, 1, 2]);
  assert.deepEqual(promoverEnCola(promovida, 999).map((x) => x.id), [3, 1, 2]);

  const sacado = sacarPrimero(promovida);
  assert.ok(sacado);
  assert.equal(sacado.item.id, 3);
  assert.deepEqual(sacado.resto.map((x) => x.id), [1, 2]);

  const repuesta = ponerPrimero(sacado.resto, sacado.item);
  assert.deepEqual(repuesta.map((x) => x.id), [3, 1, 2]);
  assert.deepEqual(ponerPrimero(repuesta, sacado.item).map((x) => x.id), [3, 1, 2]);

  const sinUno = quitarDeCola(repuesta, 1);
  assert.deepEqual(sinUno.map((x) => x.id), [3, 2]);
  assert.equal(sacarPrimero([]), null);
});

// --- Menú «/» ----------------------------------------------------------------

test("menú «/»: ofrece /compact, /clear, /plan y skills del init, filtrando comandos de terminal y duplicados", () => {
  const skills = [
    { nombre: "resumir", descripcion: "Resume el archivo", args: "<ruta>" },
    { nombre: "plan", descripcion: "Duplicado", args: null },
    { nombre: "doctor", descripcion: "Sólo terminal", args: null },
    { nombre: "mi-compactador", descripcion: "Compacta notas", args: null },
  ];

  const todos = sugerenciasPrivado("/", skills, true);
  assert.deepEqual(todos.map((x) => x.nombre), ["compact", "clear", "plan", "resumir", "mi-compactador"]);

  // Prefijo antes que subcadena: "comp" trae compact primero y mi-compactador después.
  const comp = sugerenciasPrivado("/comp", skills, true);
  assert.deepEqual(comp.map((x) => x.nombre), ["compact", "mi-compactador"]);

  // En dsh sólo se ofrece /clear.
  const dsh = sugerenciasPrivado("/", skills, false);
  assert.deepEqual(dsh.map((x) => x.nombre), ["clear"]);
});

test("menú «/»: abre en /token al inicio o tras espacio, no dentro de una ruta ni en medio de una palabra", () => {
  const skills = [{ nombre: "resumir", descripcion: null, args: "<archivo>" }];

  const inicio = menuEnPrivado("/pl", 3, skills, true);
  assert.ok(inicio);
  assert.deepEqual(inicio.filas.map((x) => x.nombre), ["plan"]);
  assert.deepEqual(reemplazarComando("/pl", inicio, inicio.filas[0]), { texto: "/plan", caret: 5 });
  assert.equal(ejecutaDirecto(inicio.filas[0]), true);

  const trasEspacio = menuEnPrivado("hola /res", 9, skills, true);
  assert.ok(trasEspacio);
  assert.deepEqual(trasEspacio.filas.map((x) => x.nombre), ["resumir"]);
  assert.equal(ejecutaDirecto(trasEspacio.filas[0]), false);
  assert.deepEqual(reemplazarComando("hola /res", trasEspacio, trasEspacio.filas[0]), { texto: "hola /resumir ", caret: 14 });
  assert.deepEqual(reemplazarComando("hola /res notas.md", trasEspacio, trasEspacio.filas[0]), {
    texto: "hola /resumir notas.md",
    caret: 14,
  });

  // Rutas con segunda barra o mitad de palabra no abren el menú.
  assert.equal(menuEnPrivado("/boveda/proyectos/a", 19, skills, true), null);
  assert.equal(menuEnPrivado("foo/plan", 8, skills, true), null);

  assert.equal(moverSeleccion(0, 3, "ArrowDown"), 1);
  assert.equal(moverSeleccion(0, 3, "ArrowUp"), 2);
  assert.equal(moverSeleccion(2, 3, "Home"), 0);
  assert.equal(moverSeleccion(0, 3, "End"), 2);
  assert.equal(moverSeleccion(0, 3, "a"), null);
});

test("parsearComandoPrivado resuelve /plan y /clear y deja /compact y skills como texto", () => {
  assert.deepEqual(parsearComandoPrivado("/plan", true), { tipo: "plan", resto: "" });
  assert.deepEqual(parsearComandoPrivado("/plan ordená el índice", true), { tipo: "plan", resto: "ordená el índice" });
  assert.deepEqual(parsearComandoPrivado("/plan", false), { tipo: "texto" });
  assert.deepEqual(parsearComandoPrivado("/clear", true), { tipo: "limpiar" });
  assert.deepEqual(parsearComandoPrivado("/clear", false), { tipo: "limpiar" });
  assert.deepEqual(parsearComandoPrivado("/compact", true), { tipo: "texto" });
  assert.deepEqual(parsearComandoPrivado("/resumir nota.md", true), { tipo: "texto" });
});

// --- Pegado, arrastre y adjuntos ---------------------------------------------

test("pegado y arrastre: extrae múltiples archivos de items o files y detecta imágenes locales", () => {
  const f1 = new File(["hola"], "notas.txt", { type: "text/plain" });
  const f2 = new File(["img"], "", { type: "image/png" });

  const deItems = archivosDeDatos({
    items: [
      { kind: "string", getAsFile: () => null },
      { kind: "file", getAsFile: () => f1 },
      { kind: "file", getAsFile: () => f2 },
    ],
    files: [f1],
    types: ["Files"],
  });
  assert.deepEqual(deItems, [f1, f2]);
  assert.equal(tieneArchivos({ types: ["Files"] }), true);
  assert.equal(tieneArchivos({ types: ["text/plain"] }), false);

  const deFiles = archivosDeDatos({ items: [], files: [f1, f2] });
  assert.deepEqual(deFiles, [f1, f2]);
  assert.deepEqual(archivosDeDatos(null), []);

  assert.equal(esImagenPrivada("image/png"), true);
  assert.equal(esImagenPrivada("application/octet-stream", "foto.WEBP"), true);
  assert.equal(esImagenPrivada("text/plain", "notas.txt"), false);
  assert.equal(nombreDeArchivo(f1), "notas.txt");
  assert.equal(nombreDeArchivo(f2, 1), "imagen.png");
  assert.equal(nombreDeArchivo(f2, 2), "imagen-2.png");
  assert.equal(nombreDeArchivo({ name: "", type: "application/pdf" }, 1), "adjunto");

  const combinado = textoConAdjuntos("Mirá esto", ["/boveda/estado/adjuntos/c/foto.png"], (r) => `Adjunto: ${r}`);
  assert.equal(combinado, "Mirá esto\nAdjunto: /boveda/estado/adjuntos/c/foto.png");
  assert.deepEqual(separarAdjuntosTexto(combinado), {
    cuerpo: "Mirá esto",
    rutas: ["/boveda/estado/adjuntos/c/foto.png"],
  });
  assert.deepEqual(separarAdjuntosTexto("Attachment: /boveda/estado/adjuntos/c/doc.pdf"), {
    cuerpo: "",
    rutas: ["/boveda/estado/adjuntos/c/doc.pdf"],
  });
});

// --- Herramientas, razonamiento y actividad en vivo --------------------------

test("herramientas: arma comando, ruta, diff con +/− y actividad en vivo", () => {
  assert.equal(rutaCorta("/boveda/proyectos/general/src/app.ts"), "src/app.ts");
  assert.equal(rutaCorta("/boveda/estado/claude/mcp.json"), "estado/claude/mcp.json");

  const bash = cuerpoHerramienta("Bash", { command: "ls -la", description: "Lista archivos" });
  assert.deepEqual(bash, { tipo: "comando", comando: "ls -la", cortado: false });
  assert.equal(resumenHerramienta("Bash", { command: "ls -la", description: "Lista archivos" }), "Lista archivos");
  assert.equal(contarCambios(bash), null);

  const edit = cuerpoHerramienta("Edit", {
    file_path: "/boveda/proyectos/general/a.txt",
    old_string: "uno\ndos",
    new_string: "uno\ntres\ncuatro",
  });
  assert.equal(edit.tipo, "diff");
  assert.deepEqual(contarCambios(edit), { mas: 2, menos: 1 });
  assert.equal(resumenHerramienta("Edit", { file_path: "/boveda/proyectos/general/a.txt" }), "a.txt");

  const write = cuerpoHerramienta("Write", { file_path: "/boveda/proyectos/general/nuevo.md", content: "a\nb" });
  assert.equal(write.tipo, "diff");
  assert.deepEqual(contarCambios(write), { mas: 2, menos: 0 });

  assert.equal(primeraLineaPensada("\n  Primero veo el archivo\nDespués edito"), "Primero veo el archivo");
  assert.equal(ultimaLineaPensada("Primero veo el archivo\nDespués edito\n"), "Después edito");

  assert.deepEqual(actividadDe({ que: "herramienta", nombre: "Bash", detalle: "git status", desc: "Mira el estado" }), {
    clave: "privado.actividad.herramienta",
    nombre: "Bash",
    detalle: "Mira el estado",
    clase: "comando",
  });
  assert.equal(actividadDe({ que: "compactando", nombre: null, detalle: null }).clave, "privado.actividad.compactando");
});

test("hilo: acumula razonamiento en vivo, guarda entrada de herramientas, actividad, skills y compacto", () => {
  let h = vaciar();
  h = aplicar(h, { tipo: "comandos", lista: [{ nombre: "resumir", descripcion: "Resume", args: null }] });
  assert.equal(h.comandos.length, 1);

  h = aplicar(h, { tipo: "hace", hace: { que: "pensando", nombre: null, detalle: null } });
  h = aplicar(h, { tipo: "pensamiento", texto: "Analizo el pedido" });
  assert.equal(h.pensando, "Analizo el pedido");
  assert.equal(h.hace?.que, "pensando");

  h = aplicar(h, {
    tipo: "mensaje",
    mid: null,
    modelo: null,
    pensado: "Analizo el pedido entero",
    texto: "Listo.",
    herramientas: ["Bash: ls"],
    det: [{ id: "b1", nombre: "Bash", entrada: { command: "ls" } }],
  });
  assert.equal(h.pensando, "");
  assert.deepEqual(h.lineas.map((l) => l.t), ["pensamiento", "asistente", "herramienta"]);
  assert.deepEqual(h.lineas[2].t === "herramienta" ? h.lineas[2].entrada : null, { command: "ls" });

  h = aplicar(h, { tipo: "aviso", aviso: { clase: "compacto", auto: false, antes: 12000 } });
  assert.deepEqual(h.lineas.at(-1), { t: "aviso", texto: NOTA_COMPACTADO });

  h = aplicar(h, { tipo: "fin", error: null, ttl: null });
  assert.equal(h.hace, null);
});

// --- Renombrar chat en registro.json -----------------------------------------

test("registro: renombrarChat guarda el título limpio sin cambiar tocado y rechaza inválidos", (tTest) => {
  const raiz = mkdtempSync(path.join(os.tmpdir(), "trama-privado-renombrar-"));
  tTest.after(() => rmSync(raiz, { recursive: true, force: true }));

  const { id } = registro.nuevoChat(raiz, "general", "claude");
  const antes = registro.listar(raiz).chats[0];
  assert.equal(registro.renombrarChat(raiz, id, "  Notas   del barrio  "), "Notas del barrio");
  const despues = registro.listar(raiz).chats[0];
  assert.equal(despues.titulo, "Notas del barrio");
  assert.equal(despues.tocado, antes.tocado);

  assert.throws(() => registro.renombrarChat(raiz, id, "   "), /nombre/);
  assert.throws(() => registro.renombrarChat(raiz, id, "con\nsalto"), /nombre/);
  assert.throws(() => registro.renombrarChat(raiz, id, "a".repeat(81)), /nombre/);
  assert.throws(() => registro.renombrarChat(raiz, "00000000-0000-4000-8000-000000000000", "Otro"), /falta/);
});
