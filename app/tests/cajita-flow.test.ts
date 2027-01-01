// Qué muestra la cajita en vivo de cada worker en Flow (src/hilo/flujo/cajita-logica.ts), desde el paso que manda el motor.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { PasoVivo } from "../electron/worker-vivo-tipos.ts";
import { cajitaDe, MINIMO_IMAGEN_MS, renglonesALaVista, ventanaDeRenglones, type Cajita } from "../src/hilo/flujo/cajita-logica.ts";
import { escenaDeWorker } from "../src/hilo/trabajando.ts";
import type { Trabajando } from "../src/hilo/trabajando-tipos.ts";

const escena = (paso: PasoVivo | null): Trabajando => ({ ...escenaDeWorker(paso), desde: 0, workers: [], resumen: null });
const lee = (id: string, texto: string | null, ruta = "/obra/a.ts", error = false): PasoVivo => ({ id, nombre: "Read", detalle: ruta, entrada: { file_path: ruta }, resultado: texto === null ? null : { texto, error }, evento: null });
const escribe = (id: string, viejo: string[], nuevo: string[]): PasoVivo => ({ id, nombre: "Edit", detalle: "/obra/a.ts", entrada: { file_path: "/obra/a.ts" }, resultado: { texto: "", error: false }, evento: { tipo: "escribe", id, herramienta: "Edit", archivo: "/obra/a.ts", viejo, nuevo, entero: true } });
const corre = (id: string, lineas: string[] | null): PasoVivo => ({ id, nombre: "Bash", detalle: "npm test", entrada: { command: "npm test" }, resultado: lineas ? { texto: "", error: false } : null, evento: lineas ? { tipo: "salida", id, lineas, error: false } : null });
const textos = (c: Cajita) => c.renglones.map((r) => r.texto);

test("escribir, leer, correr y mirar dan contenido", () => {
  const e = cajitaDe(null, escena(escribe("1", ["a", "b"], ["a", "c"])), 0);
  assert.equal(e.tipo, "codigo");
  assert.equal(e.titulo, "a.ts");
  assert.equal(e.renglones[e.punta!]!.texto, "c");
  const l = cajitaDe(null, escena(lee("2", "uno\ndos")), 0);
  assert.deepEqual([l.tipo, textos(l), l.punta], ["codigo", ["uno", "dos"], null]);
  const c = cajitaDe(null, escena(corre("3", ["12 pasan"])), 0);
  assert.deepEqual([c.tipo, textos(c)], ["consola", ["12 pasan"]]);
  const i = cajitaDe(null, escena(lee("4", null, "/obra/foto.png")), 0);
  assert.deepEqual([i.tipo, i.imagen, i.titulo, i.calma], ["imagen", "/obra/foto.png", "foto.png", false]);
});

test("lo leído va sin el número de adelante, salvo que sea del archivo", () => {
  assert.deepEqual(textos(cajitaDe(null, escena(lee("1", "9\tuno\n10\t  dos\n11\t")), 0)), ["uno", "  dos", ""]);
  assert.deepEqual(textos(cajitaDe(null, escena(lee("2", "nombre\n10\tdos")), 0)), ["nombre", "10\tdos"]);
});

test("al pensar, o con un paso que todavía no trae nada, queda lo anterior en calma", () => {
  const antes = cajitaDe(null, escena(lee("1", "uno")), 0);
  for (const siguiente of [null, lee("3", null)]) {
    const c = cajitaDe(antes, escena(siguiente), 9000);
    assert.deepEqual(c, { ...antes, calma: true });
    assert.equal(cajitaDe(c, escena(siguiente), 10_000), c, "la misma, para no redibujar");
  }
  assert.deepEqual(cajitaDe(antes, null, 9000), { ...antes, calma: true });
  const sigue = cajitaDe({ ...antes, calma: true }, escena(corre("2", ["listo"])), 9000);
  assert.deepEqual([sigue.tipo, sigue.calma], ["consola", false]);
});

test("el que nunca mostró nada da «nada»", () => {
  for (const e of [null, escena(null), escena(lee("1", null))]) assert.equal(cajitaDe(null, e, 0).tipo, "nada");
  assert.equal(cajitaDe(cajitaDe(null, null, 0), escena(null), 1).tipo, "nada");
});

test("una imagen se queda al menos 2,5 s desde que apareció", () => {
  const foto = cajitaDe(null, escena(lee("1", null, "/obra/foto.png")), 1000);
  const vista = cajitaDe(foto, escena(lee("1", "", "/obra/foto.png")), 2000);
  assert.equal(vista.desde, 1000, "que siga el mismo paso no reinicia la cuenta");
  const nuevo = escena(lee("2", "uno"));
  const sostenida = cajitaDe(vista, nuevo, 1000 + MINIMO_IMAGEN_MS - 1);
  assert.deepEqual([sostenida.tipo, sostenida.calma], ["imagen", true]);
  assert.equal(cajitaDe(sostenida, nuevo, 1000 + MINIMO_IMAGEN_MS).tipo, "codigo");
});

const bash = (id: string, command: string, lineas: string[] | null = null): PasoVivo => ({ ...corre(id, lineas), detalle: command, entrada: { command } });

test("un comando sin salida todavía muestra el comando entero, sin el cd, desde el primer renglón", () => {
  const command = "cd /obra/una-carpeta-larga\npython3 - <<'E'\nimport sys\nfor i in range(3):\n    print(i)\nE\ngit commit -qm listo";
  const c = cajitaDe(null, escena(bash("1", command)), 0);
  assert.deepEqual([c.tipo, textos(c)], ["comando", ["python3 - <<'E'", "import sys", "for i in range(3):", "    print(i)", "E", "git commit -qm listo"]]);
  assert.deepEqual(renglonesALaVista(c, 2).map((r) => r.texto), ["python3 - <<'E'", "import sys"]);
  const llego = cajitaDe(c, escena(bash("1", command, ["0", "1"])), 10);
  assert.deepEqual([llego.tipo, textos(llego)], ["consola", ["0", "1"]]);
  assert.ok(llego.titulo!.startsWith("python3 - <<'E' import sys"), llego.titulo!);
  const enUnRenglon = cajitaDe(null, escena(bash("2", "cd /obra && npm run build; ls dist || echo no")), 0);
  assert.deepEqual(textos(enUnRenglon), ["npm run build;", "ls dist ||", "echo no"]);
  assert.deepEqual(textos(cajitaDe(null, escena(bash("3", "cd /obra")), 0)), ["cd /obra"]);
});

test("sed -i: lo que sale y lo que entra en la tarjeta del archivo, sin mezclar otro", () => {
  const command = `cd /obra; A="[-0.60, -0.635]"; sed -i 's/\\[-0.60, -0.635\\]/[-0.60, -0.63]/' cabeza/construir.py; sed -i 's/\\[-.60\\]/[-.61]/' web/pelo.js; grep -c "x" cabeza/construir.py; blender -b`;
  const c = cajitaDe(null, escena(bash("1", command)), 0);
  assert.deepEqual([c.tipo, c.titulo], ["codigo", "construir.py"]);
  assert.deepEqual(c.renglones, [
    { k: "menos", texto: "[-0.60, -0.635]" },
    { k: "mas", texto: "[-0.60, -0.63]" },
  ]);
  assert.equal(c.renglones[c.punta!]!.k, "mas");
});

test("ninguna escena de escribir o correr un comando deja la pantalla vacía", () => {
  const comandos = [
    "sed -i -f cambios.sed a.py",
    "sed -i '3d' a.py",
    "sed -i 's/x/y/' \"$f\"; sed -i '/z/d' b.py",
    "echo hola | tee a.txt",
    "Set-Content -Path a.txt -Value hola",
    "cat > vacio.txt <<'E'\nE",
    "sed -i 's/a/b/' .env",
    "cat > .env <<'E'\nA=1\nE",
    "cat .env | head",
    "sleep 5; tail -n1 registro.txt",
    "npm test",
  ];
  for (const [i, command] of comandos.entries()) {
    const e = escena(bash(String(i), command));
    if (e.estado !== "escribiendo" && e.estado !== "corriendo") continue;
    assert.notEqual(cajitaDe(null, e, 0).tipo, "nada", command);
  }
});

test("una imagen que no se pudo leer no se muestra", () => {
  assert.equal(cajitaDe(null, escena(lee("1", "", "/obra/no-esta.png", true)), 0).tipo, "nada");
});

test("a la vista: la punta siempre adentro y, en consola, los últimos", () => {
  const renglones = Array.from({ length: 30 }, (_, i) => ({ k: "igual" as const, texto: String(i) }));
  const base = cajitaDe(null, escena(lee("1", "x")), 0);
  for (let punta = 0; punta < 30; punta++)
    for (const cuantos of [1, 4, 30, 50]) {
      const v = ventanaDeRenglones({ ...base, renglones, punta }, cuantos);
      assert.equal(v.renglones.length, Math.min(30, cuantos));
      assert.equal(v.renglones[v.punta!]!.texto, String(punta));
    }
  assert.deepEqual(renglonesALaVista({ ...base, tipo: "consola", renglones }, 2).map((r) => r.texto), ["28", "29"]);
  assert.deepEqual(renglonesALaVista({ ...base, renglones, punta: null }, 2).map((r) => r.texto), ["0", "1"]);
  assert.deepEqual(renglonesALaVista({ ...base, renglones }, 0), []);
});
