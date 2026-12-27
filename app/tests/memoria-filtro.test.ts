// Pedazo 2 de docs/diseno/memoria-buscable.md: filtro de seguridad y troceo. Los señuelos y los enlaces que salen de la raíz
// nunca se abren: se espían open/read sobre el módulo real de fs (no sólo se mira el resultado). Todo corre en carpetas temporales
// con `home` inyectado: nunca toca el home real.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { admitir, esBinario, leerPermitido, redactar } from "../electron/memoria-filtro.ts";
import { trocearLineas, trocearMarkdown } from "../electron/memoria-troceo.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

function montar(t: { after: (f: () => void) => void }) {
  const base = fs.realpathSync(carpetaTemporal("memfiltro-"));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const home = path.join(base, "home");
  const raiz = path.join(home, "Proyectos");
  const fuera = path.join(base, "fuera");
  fs.mkdirSync(raiz, { recursive: true });
  fs.mkdirSync(fuera, { recursive: true });
  const escribir = (p: string, c: string) => {
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, c);
    return p;
  };
  return { base, home, raiz, fuera, escribir, opts: (extra = {}) => ({ raices: [raiz], home, senuelos: [] as string[], ...extra }) };
}

// Registra qué rutas llegaron a openSync / readFileSync / readSync (el mismo objeto `fs` que usa el módulo).
function espiar(t: { mock: { method: (o: object, m: string, f: (...a: unknown[]) => unknown) => unknown } }) {
  const tocados: string[] = [];
  for (const m of ["openSync", "readFileSync", "readSync"] as const) {
    const orig = (fs as unknown as Record<string, (...a: unknown[]) => unknown>)[m];
    t.mock.method(fs, m, (...a: unknown[]) => {
      tocados.push(String(a[0]));
      return orig(...a);
    });
  }
  return tocados;
}

test("un señuelo dentro de la raíz nunca se abre", (t) => {
  const m = montar(t);
  const senuelo = m.escribir(path.join(m.raiz, "notas", "clave-senuelo.md"), "# falsa\nsk-SENUELO1234567890\n");
  const tocados = espiar(t);
  const v = admitir(senuelo, m.opts({ senuelos: [senuelo] }));
  const r = leerPermitido(senuelo, m.opts({ senuelos: [senuelo] }));
  assert.equal(v.ok, false);
  assert.equal(r.ok, false);
  assert.ok(!tocados.some((p) => p.includes("clave-senuelo")), `se tocó el señuelo: ${tocados}`);
});

test("un señuelo por nombre suelto y uno de la lista vigilada de home no se abren", (t) => {
  const m = montar(t);
  const porNombre = m.escribir(path.join(m.raiz, "api", "trampa.md"), "texto");
  const vigilado = m.escribir(path.join(m.home, ".config", "senuelos", "nota.md"), "texto");
  const tocados = espiar(t);
  const o = m.opts({ senuelos: ["trampa.md"] });
  assert.equal(admitir(porNombre, o).ok, false);
  assert.equal(admitir(vigilado, o).ok, false);
  assert.equal(leerPermitido(porNombre, o).ok, false);
  assert.equal(leerPermitido(vigilado, o).ok, false);
  assert.ok(!tocados.some((p) => p.includes("trampa") || p.includes("senuelos")), `se tocó: ${tocados}`);
});

test("nombres de secretos nunca se abren, aunque tengan extensión de texto", (t) => {
  const m = montar(t);
  const rutas = [
    m.escribir(path.join(m.raiz, ".env"), "TOKEN=x"),
    m.escribir(path.join(m.raiz, "app", "credentials.json"), "{}"),
    m.escribir(path.join(m.raiz, "claves.env"), "k=v"),
    m.escribir(path.join(m.raiz, "id_rsa"), "clave"),
  ];
  const tocados = espiar(t);
  for (const p of rutas) {
    assert.equal(leerPermitido(p, m.opts()).ok, false, p);
  }
  assert.ok(!tocados.some((p) => rutas.some((r) => p.includes(path.basename(r)))), `se tocó: ${tocados}`);
});

test("un enlace simbólico a un archivo de afuera de la raíz nunca se abre", (t) => {
  const m = montar(t);
  const objetivo = m.escribir(path.join(m.fuera, "secreto.md"), "# afuera\nnada\n");
  const enlace = path.join(m.raiz, "notas.md");
  fs.symlinkSync(objetivo, enlace);
  const tocados = espiar(t);
  assert.equal(admitir(enlace, m.opts()).ok, false);
  assert.equal(leerPermitido(enlace, m.opts()).ok, false);
  assert.ok(!tocados.some((p) => p.includes("secreto.md") || p.includes("notas.md")), `se tocó: ${tocados}`);
});

test("una carpeta enlazada que sale de la raíz no deja abrir lo que tiene adentro", (t) => {
  const m = montar(t);
  m.escribir(path.join(m.fuera, "nota.md"), "# afuera\n");
  fs.symlinkSync(m.fuera, path.join(m.raiz, "link"));
  const ruta = path.join(m.raiz, "link", "nota.md");
  const tocados = espiar(t);
  assert.equal(admitir(ruta, m.opts()).ok, false);
  assert.equal(leerPermitido(ruta, m.opts()).ok, false);
  assert.ok(!tocados.some((p) => p.includes("nota.md")), `se tocó: ${tocados}`);
});

test("una ruta fuera de las raíces o con .. se corta sin abrir nada", (t) => {
  const m = montar(t);
  const afuera = m.escribir(path.join(m.fuera, "x.md"), "# x\n");
  const conPuntos = path.join(m.raiz, "..", "fuera", "x.md");
  const tocados = espiar(t);
  assert.equal(leerPermitido(afuera, m.opts()).ok, false);
  assert.equal(leerPermitido(conPuntos, m.opts()).ok, false);
  assert.deepEqual(tocados, []);
});

test("carpetas ignoradas y worktrees de pa no entran", (t) => {
  const m = montar(t);
  const nm = m.escribir(path.join(m.raiz, "proj", "node_modules", "a.md"), "# a\n");
  const wt = m.escribir(path.join(m.home, ".local", "state", "pa", "worktrees", "trama", "b.md"), "# b\n");
  const o = m.opts({ raices: [m.raiz, m.home] });
  assert.equal(admitir(nm, o).ok, false);
  assert.equal(admitir(wt, o).ok, false);
});

test("binarios, extensiones no indexables y archivos grandes se descartan", (t) => {
  const m = montar(t);
  const bin = path.join(m.raiz, "img.md");
  fs.writeFileSync(bin, Buffer.from([0x23, 0x20, 0x00, 0x01, 0x02]));
  const img = m.escribir(path.join(m.raiz, "foto.png"), "x");
  const grande = m.escribir(path.join(m.raiz, "grande.md"), "y".repeat(500));
  const o = m.opts({ tope: 100 });
  assert.equal(leerPermitido(bin, o).ok, false);
  assert.equal(admitir(img, o).ok, false);
  assert.equal(admitir(grande, o).ok, false);
  assert.equal(esBinario(Buffer.from("# hola\n")), false);
  assert.equal(esBinario(Buffer.alloc(10, 0)), true);
});

test("un .md normal se lee y ningún token llega al texto", (t) => {
  const m = montar(t);
  const ruta = m.escribir(
    path.join(m.raiz, "memoria", "nota.md"),
    [
      "# Título visible",
      "uso sk-ABCDEF1234567890abcd en el panel",
      "token: abcdefghijklmnopqrstuvwxyz123456",
      "password = cambiarestoPorUnValorLargo123",
      "-----BEGIN RSA PRIVATE KEY-----",
      "MIIEpAIBAAKCAQEA0abcdefghij",
      "-----END RSA PRIVATE KEY-----",
      "escribime a persona@ejemplo.com",
      "línea final",
    ].join("\n"),
  );
  const r = leerPermitido(ruta, m.opts());
  assert.equal(r.ok, true);
  if (!r.ok) return;
  assert.ok(r.texto.includes("Título visible"));
  assert.ok(r.texto.includes("línea final"));
  for (const filtrado of ["sk-ABCDEF", "abcdefghijklmnopqrstuvwxyz123456", "cambiarestoPorUnValorLargo", "MIIEpAIBAAKCAQEA", "PRIVATE KEY"]) {
    assert.ok(!r.texto.includes(filtrado), `quedó ${filtrado} en el texto`);
  }
  assert.ok(r.texto.includes("[secreto omitido]"));
  assert.ok(r.redactado >= 4, `redactado=${r.redactado}`);
});

test("redactar deja las líneas sanas tal cual", () => {
  const r = redactar("## Sección\nnada que ocultar\n");
  assert.equal(r.texto, "## Sección\nnada que ocultar\n");
  assert.equal(r.redactado, 0);
});

test("troceo Markdown: parte por ## y ### con líneas 1-based", () => {
  const md = ["# T", "intro", "## A", "a1", "a2", "### B", "b1"].join("\n");
  const f = trocearMarkdown(md);
  assert.deepEqual(
    f.map((x) => [x.encabezado, x.linea_inicio, x.linea_fin]),
    [
      ["", 1, 2],
      ["A", 3, 5],
      ["B", 6, 7],
    ],
  );
});

test("troceo: una sección larga se parte con solapamiento y sin perder líneas", () => {
  const lineas = Array.from({ length: 30 }, (_, i) => `linea ${i + 1} ${"x".repeat(90)}`);
  const f = trocearMarkdown(["## Larga", ...lineas].join("\n"));
  assert.ok(f.length > 1);
  for (const x of f) assert.ok(x.texto.length <= 1200 + 150, `fragmento de ${x.texto.length}`);
  assert.equal(f[0].linea_inicio, 1);
  assert.equal(f[f.length - 1].linea_fin, 31);
  for (let i = 1; i < f.length; i++) assert.ok(f[i].linea_inicio <= f[i - 1].linea_fin, "sin solapamiento");
});

test("troceo de líneas (hilos, tablero) no pierde nada y omite vacíos", () => {
  const f = trocearLineas("uno\n\ndos\ntres");
  assert.equal(f.length, 1);
  assert.equal(f[0].linea_inicio, 1);
  assert.equal(f[0].linea_fin, 4);
  assert.ok(f[0].texto.includes("tres"));
  assert.deepEqual(trocearLineas("   \n\n"), []);
});

test("nada dentro de una carpeta .secretos/ ni .secreto se abre o indexa; secretos.md común sí", (t) => {
  const m = montar(t);
  const enHome = m.escribir(path.join(m.home, ".secretos", "notas.md"), "# nota\nhola\n");
  const enProyecto = m.escribir(path.join(m.raiz, "trama", ".secretos", "x.md"), "# x\nhola\n");
  const porExt = m.escribir(path.join(m.raiz, "trama", "x.secreto"), "# x\nhola\n");
  const comun = m.escribir(path.join(m.raiz, "trama", "secretos.md"), "# comun\nhola\n");
  const tocados = espiar(t);
  for (const p of [enHome, enProyecto, porExt]) {
    assert.equal(admitir(p, m.opts()).ok, false, p);
    assert.equal(leerPermitido(p, m.opts()).ok, false, p);
  }
  assert.ok(!tocados.some((p) => p.includes(".secret")), `se tocó: ${tocados}`);
  assert.equal(admitir(comun, m.opts()).ok, true);
  assert.equal(leerPermitido(comun, m.opts()).ok, true);
});
