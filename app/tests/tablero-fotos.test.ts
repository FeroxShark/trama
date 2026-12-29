// Las fotos de una pregunta del tablero: `--imagen` y `--opcion-imagen` en los dos CLI (el de TS y el de Python, TRAMA_TABLERO=py) con la
// misma salida, el bloque `IMAGEN:` de un worker, un tablero viejo sin fotos y las rutas que no sirven. Todo en un tablero temporal; las
// imágenes se generan acá.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, truncateSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync } from "node:zlib";
import { achicarPng, medidaDe, nombraFoto, trozo } from "../electron/cli/tablero-fotos.ts";
import { bloqueDe } from "../electron/cli/pa/decision-bloque.ts";
import { argsFotos } from "../electron/cli/pa/ganchos.ts";
import { desdeItem } from "../src/datos/pendientes.ts";
import { validar } from "../src/datos/tablero.ts";
import { tarjetaDeItem } from "../src/hilo/preguntas-logica.ts";
import { acomodoDe, formaDe, formaPropia, sonAlgunas } from "../src/hilo/fotos-forma.ts";
import { POSIX } from "./plataforma.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const TMP = carpetaTemporal("tablero-fotos-");
after(() => rmSync(TMP, { recursive: true, force: true }));
const PY = fileURLToPath(new URL("../../motor/bin/tablero", import.meta.url));
const TS = fileURLToPath(new URL("../dist-electron/cli/tablero.js", import.meta.url));

/** Un PNG liso (o con ruido) de `w`×`h`: RGB de 8 bits, sin filtro. */
function png(w: number, h: number, color: [number, number, number], ruido = false): Buffer {
  const f = Buffer.alloc((w * 3 + 1) * h);
  let s = 7;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      for (let c = 0; c < 3; c++) f[y * (w * 3 + 1) + 1 + x * 3 + c] = ruido ? (s = (s * 1103515245 + 12345) & 0x7fffffff) >> 16 : color[c]!;
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from("\x89PNG\r\n\x1a\n", "latin1"), trozo("IHDR", ihdr), trozo("IDAT", deflateSync(f)), trozo("IEND", Buffer.alloc(0))]);
}
const foto = (nombre: string, b: Buffer) => {
  const r = path.join(TMP, nombre);
  writeFileSync(r, b);
  return r;
};
const ROJA = foto("roja.png", png(40, 30, [200, 30, 30]));
const AZUL = foto("azul.png", png(30, 60, [30, 30, 200]));
const GRANDE = foto("grande.png", png(2400, 900, [10, 120, 60]));

type R = { rc: number | null; out: string; err: string };
function tablero(cual: "ts" | "py", dir: string, args: string[]): R {
  const env: NodeJS.ProcessEnv = { ...process.env, TABLERO_DIR: dir, PA_STATE: path.join(TMP, "pa"), PROYECTOS_REGISTRY: path.join(TMP, "registry.json"), TABLERO_PANEL: "0", TRAMA_TABLERO: cual, TRAMA_DUENO: "Marta" };
  delete env.TABLERO_VISTA;
  const r = spawnSync(cual === "ts" ? process.execPath : PY, cual === "ts" ? [TS, ...args] : args, { env, encoding: "utf8", windowsHide: true });
  // En el JSON de `--json` una ruta de Windows sale con las barras duplicadas: se tapa también esa forma.
  const tapar = (s: string) => s.replaceAll(JSON.stringify(dir).slice(1, -1), "<dir>").replaceAll(dir, "<dir>");
  return { rc: r.status, out: tapar(r.stdout), err: tapar(r.stderr) };
}
const CLIS = POSIX ? (["ts", "py"] as const) : (["ts"] as const);
let n = 0;
/** Los mismos pasos en cada CLI, cada uno en su tablero: la salida y lo que queda guardado tienen que dar igual. Devuelve lo del TS. */
function enLosDos(pasos: string[][]): { rs: R[]; dir: string; items: Record<string, any>[]; fotos: string[] } {
  const todo = CLIS.map((c) => {
    const dir = path.join(TMP, `t${++n}-${c}`);
    const rs = pasos.map((p) => tablero(c, dir, p));
    const ruta = path.join(dir, "items.jsonl");
    const items = existsSync(ruta) ? readFileSync(ruta, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];
    const carpeta = path.join(dir, "imagenes");
    return { rs, dir, items, fotos: existsSync(carpeta) ? readdirSync(carpeta).filter((f) => f !== ".gitignore").sort() : [] };
  });
  const sinHora = (x: unknown) => JSON.stringify(x).replace(/\d{4}-\d\d-\d\dT[\d:]+(?:Z|[+-]\d\d:\d\d)/g, "<ts>").replace(/\(\d+m\)/g, "(m)");
  for (const t of todo.slice(1)) {
    assert.equal(sinHora(t.rs), sinHora(todo[0]!.rs));
    assert.equal(sinHora(t.items), sinHora(todo[0]!.items));
    assert.deepEqual(t.fotos, todo[0]!.fotos);
  }
  return todo[0]!;
}
const PREGUNTA = ["agregar", "Elegir el dibujo de la portada", "--columna", "espera-dueno", "--tipo", "pregunta", "--opcion", "Uno", "--opcion", "Dos", "--defecto", "a"];

test("agregar guarda una copia achicada de cada foto y `ver`, `--json` y la vista dan su ruta entera", () => {
  const { rs, dir, items, fotos } = enLosDos([[...PREGUNTA, "--opcion-imagen", `a=${ROJA}`, "--opcion-imagen", `2=${GRANDE}`, "--imagen", AZUL], ["ver", "1"], ["ver", "1", "--json"]]);
  assert.deepEqual(rs.map((r) => [r.rc, r.err]), [[0, ""], [0, ""], [0, ""]]);
  const [a, b] = items[0]!.opciones;
  assert.deepEqual([a.imagen.ancho, a.imagen.alto], [40, 30]);
  assert.deepEqual([b.imagen.ancho, b.imagen.alto], [1600, 600], "la grande quedó en 1600 px de lado");
  assert.match(a.imagen.ruta, /^1-a-[0-9a-f]{12}\.png$/, "en el archivo va sólo el nombre");
  assert.equal(fotos.length, 3);
  const copia = readFileSync(path.join(dir, "imagenes", b.imagen.ruta));
  assert.deepEqual(medidaDe(copia, "image/png"), [1600, 600]);
  assert.ok(rs[1]!.out.includes(`imagen: ${path.join("<dir>", "imagenes", items[0]!.imagen.ruta)}`));
  assert.ok(rs[1]!.out.includes(`[foto: ${path.join("<dir>", "imagenes", a.imagen.ruta)}]`));
  assert.equal(JSON.parse(rs[2]!.out).opciones[0].imagen.ruta, path.join("<dir>", "imagenes", a.imagen.ruta));
  const vista = JSON.parse(readFileSync(path.join(dir, "vista.json"), "utf8"));
  assert.equal(vista.columnas["espera-dueno"][0].opciones[1].imagen.ruta, path.join(dir, "imagenes", b.imagen.ruta));
  assert.equal(readFileSync(path.join(dir, "imagenes", ".gitignore"), "utf8"), "*\n", "no entran a la historia del tablero");
});

test("una ruta que no sirve corta con el motivo y no anota nada", (t) => {
  const texto = foto("texto.png", Buffer.from("no soy una imagen"));
  const pesada = foto("pesada.png", png(4, 4, [1, 2, 3]));
  truncateSync(pesada, 50 * 1024 * 1024);
  const rota = foto("rota.png", Buffer.from("\x89PNG\r\n\x1a\n", "latin1"));
  const ruido = foto("ruido.jpg", Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, 0, 10, 0, 10]), Buffer.alloc(4 * 1024 * 1024)]));
  const casos: [string, RegExp][] = [
    [`${TMP}/sub/../roja.png`, /no puede llevar «\.\.»/],
    [path.join(TMP, "no-esta.png"), /no pude leer la foto/],
    [TMP, /no es un archivo/],
    [texto, /no es una imagen \(PNG, JPG, WebP, GIF o BMP\)/],
    [pesada, /pesa más de 20 MB/],
    [rota, /dañada/],
    [ruido, /pesa más de 3 MB y no la puedo achicar/],
  ];
  if (POSIX) {
    symlinkSync(ROJA, path.join(TMP, "enlace.png"));
    casos.push([path.join(TMP, "enlace.png"), /es un enlace/]);
  } else t.diagnostic("sin enlaces en Windows");
  const { rs, items } = enLosDos([...casos.map(([r]) => [...PREGUNTA, "--imagen", r]), ...casos.map(([r]) => [...PREGUNTA, "--opcion-imagen", `a=${r}`]), [...PREGUNTA, "--opcion-imagen", `z=${ROJA}`], [...PREGUNTA, "--opcion-imagen", ROJA]]);
  casos.forEach(([, re], i) => {
    for (const r of [rs[i]!, rs[casos.length + i]!]) {
      assert.equal(r.rc, 2);
      assert.match(r.err, re);
    }
  });
  assert.match(rs.at(-2)!.err, /--opcion-imagen 'z' no es una de las opciones \(a, b\)/);
  assert.match(rs.at(-1)!.err, /va como <letra>=<ruta>/);
  assert.equal(items.length, 0);
});

test("cerrar no borra las fotos; editar saca la reemplazada y archivar las purga", () => {
  const base = [...PREGUNTA, "--opcion-imagen", `a=${ROJA}`, "--imagen", AZUL];
  const cerrada = enLosDos([base, ["cerrar", "1"]]);
  assert.equal(cerrada.fotos.length, 2);
  const editada = enLosDos([base, ["editar", "1", "--opcion-imagen", `a=${AZUL}`, "--imagen", ""]]);
  assert.deepEqual(editada.rs.map((r) => r.rc), [0, 0]);
  assert.deepEqual(editada.fotos, [editada.items[0]!.opciones[0].imagen.ruta]);
  assert.equal(editada.items[0]!.imagen, undefined);
  const archivada = enLosDos([base, ["cerrar", "1"], ["archivar", "--dias=-1"]]);
  assert.match(archivada.rs[2]!.out, /archivados: 1/);
  assert.deepEqual(archivada.fotos, []);
  const mes = readdirSync(path.join(archivada.dir, "hecho"))[0]!;
  assert.ok(!readFileSync(path.join(archivada.dir, "hecho", mes), "utf8").includes("imagen"));
});

test("avisa si el texto nombra una imagen y no vino ninguna foto", () => {
  const { rs } = enLosDos([
    [...PREGUNTA, "--contexto", "Están en la imagen opciones.png"],
    [...PREGUNTA.map((x) => (x.startsWith("Elegir") ? "Otra cosa distinta por completo" : x)), "--contexto", "Están en opciones.png", "--imagen", ROJA],
    [...PREGUNTA, "--imagen", ROJA, "--proyecto", "casa"],
    [...PREGUNTA, "--imagen", ROJA, "--proyecto", "casa"],
  ]);
  assert.match(rs[0]!.err, /nombra una imagen y no pasaste ninguna foto.*tablero editar 1 --imagen/);
  assert.equal(rs[0]!.out, "1\n");
  assert.equal(rs[1]!.err, "");
  assert.match(rs[3]!.err, /las fotos no se sumaron/, "se fundió con la que ya estaba");
  assert.deepEqual(["mirá a.webp", "x.JPG.", "png", "foto.pngx", "sin nada"].map(nombraFoto), [true, true, false, false, false]);
});

test("un tablero viejo sin fotos se lee igual, y un nombre raro en `imagen` nunca sale como ruta", () => {
  const viejo = { id: 1, columna: "espera-dueno", proyecto: "", titulo: "Pregunta de antes", detalle: "", prueba: "", origen: "", clave: "", head: null, creado: "2026-01-01T00:00:00+00:00", tocado: "2026-01-01T00:00:00+00:00", cerrado: null, hasta: null, opciones: [{ id: "a", texto: "Sí" }, { id: "b", texto: "No" }], por_defecto: "a" };
  const malo = { ...viejo, id: 2, titulo: "Con una ruta metida a mano", imagen: { ruta: "../../secreto.png", ancho: 1, alto: 1 }, opciones: [{ id: "a", texto: "Sí", imagen: "x" }, { id: "b", texto: "No", imagen: { ruta: "/etc/x.png" } }] };
  const salidas = CLIS.map((c) => {
    const dir = path.join(TMP, `viejo-${c}`);
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, "items.jsonl"), [viejo, malo].map((x) => JSON.stringify(x) + "\n").join(""));
    return tablero(c, dir, ["listar", "--json"]);
  });
  for (const s of salidas) assert.equal(s.out, salidas[0]!.out);
  const [v, m] = JSON.parse(salidas[0]!.out);
  assert.deepEqual(v, { ...viejo, tipo: "pregunta" });
  assert.ok(!JSON.stringify(m).includes("imagen"));
  const t = validar({ version: 1, vista: { version: 1, columnas: { "espera-dueno": [v, m] } }, hecho: [], proyectos: [], pospuestosLista: [], aviso: null });
  const tarjeta = tarjetaDeItem(desdeItem(t.columnas["espera-dueno"][0]!));
  assert.ok(!("foto" in tarjeta) && tarjeta.opciones.every((o) => !("foto" in o)), "sin fotos la tarjeta es la de siempre");
});

test("la tarjeta trae la foto de cada opción y la de la pregunta, con la máquina del item", () => {
  const im = (r: string) => ({ ruta: r, ancho: 40, alto: 30 });
  const crudo = { id: "servidor:3", maquinaNombre: "Servidor", columna: "espera-dueno", titulo: "¿Cuál?", tipo: "pregunta", imagen: im("/t/imagenes/3-p.png"), opciones: [{ id: "a", texto: "A", imagen: im("/t/a.png") }, { id: "b", texto: "B", imagen: { ruta: 5 } }] };
  const t = validar({ version: 1, vista: { version: 1, columnas: { "espera-dueno": [crudo] } }, hecho: [], proyectos: [], pospuestosLista: [], aviso: null });
  const c = tarjetaDeItem(desdeItem(t.columnas["espera-dueno"][0]!));
  assert.deepEqual(c.foto, { ...im("/t/imagenes/3-p.png"), maquina: "servidor" });
  assert.deepEqual(c.opciones.map((o) => o.foto?.ruta), ["/t/a.png", undefined]);
});

test("el bloque del worker: IMAGEN debajo de la PREGUNTA o de una OPCION, y nunca lo rompe", () => {
  const b = bloqueDe(["PREGUNTA: ¿Cuál va?", "MOTIVO: se-ve", "CONTEXTO: mirá las dos", "IMAGEN: `/x/todas.png`", "OPCION: La clara", "IMAGEN: capturas/clara.png", "OPCION: La oscura", "- **IMAGEN:** ninguna", "DEFECTO: 1"].join("\n"));
  assert.deepEqual(b.preguntas, [{ p: "¿Cuál va?", c: "mirá las dos", o: ["La clara", "La oscura"], d: "1", m: "se-ve", f: "/x/todas.png", fo: { 0: "capturas/clara.png" } }]);
  const sin = bloqueDe("PREGUNTA: ¿Va?\nOPCION: Sí\nOPCION: No\nDEFECTO: 2").preguntas![0]!;
  assert.deepEqual(Object.keys(sin), ["p", "c", "o", "d"]);
});

test("una foto que no sirve se saltea y queda en el log; la pregunta conserva las otras", () => {
  const log: string[] = [];
  const q = { p: "¿Cuál va?", c: "", o: ["A", "B", "C"], d: "", f: "../afuera.png", fo: { 0: "roja.png", 2: "no-esta.png" } };
  assert.deepEqual(argsFotos(q, TMP, TMP, (s) => log.push(s)), [`--opcion-imagen=a=${TMP}${path.sep}roja.png`]);
  assert.equal(log.length, 2);
  assert.match(log[0]!, /va sin una foto: la ruta de la foto no puede llevar «\.\.»/);
});

test("achicar: promedia el color, conserva la forma y un PNG roto da null", () => {
  const x = achicarPng(png(300, 200, [100, 150, 200]), 60)!;
  assert.deepEqual([x.ancho, x.alto], [60, 40]);
  const y = achicarPng(x.datos, 1)!;
  assert.deepEqual([y.ancho, y.alto], [1, 1]);
  assert.equal(achicarPng(png(9, 9, [0, 0, 0]).subarray(0, 45), 4), null);
  assert.ok(achicarPng(png(200, 200, [0, 0, 0], true), 100)!.datos.length > 1000);
});

test("el marco de un grupo de fotos es uno solo: manda la más alta, y mezcladas da cuadrado", () => {
  const f = (ancho: number, alto: number) => ({ ancho, alto });
  assert.equal(formaDe([f(1600, 900), f(1600, 1000)]), 1.6);
  assert.equal(formaDe([f(412, 915), f(412, 800)]), 0.45);
  assert.equal(formaDe([f(412, 915), f(1600, 900)]), 1);
  assert.equal(formaDe([f(0, 0)]), 1.6);
});

test("las paradas van lado a lado, las acostadas apiladas y mezcladas cada una con su forma", () => {
  const f = (ancho: number, alto: number) => ({ ancho, alto });
  assert.equal(acomodoDe([f(444, 768), f(412, 915), f(1440, 2934)]), "paradas");
  // Casi cuadrada (898×838) o cuadrada cuenta como acostada; sin medida, como una captura común.
  assert.equal(acomodoDe([f(898, 838), f(600, 600), f(0, 0)]), "acostadas");
  assert.equal(acomodoDe([f(412, 915), f(1920, 1080)]), "mezcla");
  assert.equal(formaPropia(f(444, 768)), 0.578);
  assert.equal(formaPropia(f(100, 2000)), 0.3);
});

test("con foto sólo en algunas opciones van en renglones: ni con todas ni con ninguna", () => {
  const foto = { ruta: "/a.png", ancho: 444, alto: 768 };
  assert.equal(sonAlgunas([{}, {}, { foto }]), true);
  assert.equal(sonAlgunas([{ foto }, { foto }]), false);
  assert.equal(sonAlgunas([{}, {}]), false);
});
