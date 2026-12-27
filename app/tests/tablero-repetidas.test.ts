// `tablero agregar` no junta repetidas: lo igual suma el detalle al que ya está, lo parecido entra y se avisa, y lo que corre solo no
// anota ideas. Contra un tablero TEMPORAL, llamando al CLI de este árbol por adentro.
import assert from "node:assert/strict";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { main } from "../electron/cli/tablero.ts";
import { leerAlta } from "../electron/tablero.ts";
import { yaEstaba } from "../src/datos/tablero.ts";
import { palabras, sonParecidas, titulosIguales } from "../electron/tablero-parecido.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

type Fila = { id: number; columna: string; titulo: string; detalle: string; cerrado: string | null };

async function conTablero(fn: (t: { correr: (...a: string[]) => Promise<{ rc: number; out: string; err: string }>; items: () => Fila[]; poner: (f: (x: Fila) => void) => void }) => Promise<void>) {
  const dir = carpetaTemporal("trama-repetidas-");
  const env = { ...process.env, HOME: dir, USERPROFILE: dir, TABLERO_DIR: path.join(dir, "tablero"), TABLERO_VISTA: path.join(dir, "vista.json"), PA_STATE: path.join(dir, "pa"), PROYECTOS_REGISTRY: path.join(dir, "registry.json"), TABLERO_PANEL: "0" };
  const archivo = path.join(dir, "tablero", "items.jsonl");
  const items = () => readFileSync(archivo, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as Fila);
  try {
    await fn({
      correr: async (...argv) => {
        let out = "";
        let err = "";
        const rc = await main(argv, env, { out: (s) => void (out += s), err: (s) => void (err += s) }, () => "");
        return { rc, out: out.trim(), err: err.trim() };
      },
      items,
      poner: (f) => writeFileSync(archivo, items().map((x) => (f(x), JSON.stringify(x) + "\n")).join("")),
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
const IDEA = ["--columna", "ideas", "--proyecto", "casa"];

test("agregar dos veces lo mismo deja uno solo, con el detalle nuevo sumado una vez y el mismo id", async () => {
  await conTablero(async ({ correr, items }) => {
    const a = await correr("agregar", ...IDEA, "--detalle", "uno", "--", "Medir el arranque en frío");
    const b = await correr("agregar", ...IDEA, "--detalle", "dos", "--", "  medir el ARRANQUE en frio. ");
    await correr("agregar", ...IDEA, "--detalle", "dos", "--", "Medir el arranque en frío");
    assert.equal(b.rc, 0);
    assert.equal(b.out, a.out);
    assert.match(b.err, /ya existe/);
    assert.deepEqual(items().map((x) => x.detalle), ["uno\ndos"]);
    // De otro proyecto es otra cosa.
    assert.notEqual((await correr("agregar", "--columna", "ideas", "--proyecto", "personal", "--", "Medir el arranque en frío")).out, a.out);
  });
});

test("lo parecido se crea y se dice a cuáles se parece; con --igual-va no se pregunta nada", async () => {
  await conTablero(async ({ correr, items }) => {
    const a = await correr("agregar", ...IDEA, "--", "Dar acceso familiar a Immich");
    const b = await correr("agregar", ...IDEA, "--", "Armar acceso familiar a Immich con Tailscale");
    assert.notEqual(b.out, a.out);
    assert.match(b.err, new RegExp(`se parece a #${a.out} \\(ideas\\) «Dar acceso familiar a Immich»`));
    const c = await correr("agregar", ...IDEA, "--igual-va", "--", "Dar acceso familiar a Immich");
    assert.equal(c.err, "");
    assert.equal(items().length, 3);
  });
});

test("lo hecho hace poco también cuenta: suma ahí y dice cómo anotarlo de nuevo; lo hecho hace más de 30 días, no", async () => {
  await conTablero(async ({ correr, items, poner }) => {
    const a = await correr("agregar", ...IDEA, "--", "Ordenar los cables del living");
    await correr("cerrar", a.out);
    const b = await correr("agregar", ...IDEA, "--detalle", "volvió", "--", "Ordenar los cables del living");
    assert.equal(b.out, a.out);
    assert.match(b.err, /ya está hecho .*--igual-va/);
    assert.deepEqual([items()[0].columna, items()[0].detalle], ["hecho", "volvió"]);
    poner((x) => (x.cerrado = new Date(Date.now() - 31 * 86_400_000).toISOString()));
    assert.notEqual((await correr("agregar", ...IDEA, "--", "Ordenar los cables del living")).out, a.out);
  });
});

test("una pregunta para la persona nunca se pierde adentro de una idea igual, ni un item con clave", async () => {
  await conTablero(async ({ correr, items }) => {
    await correr("agregar", ...IDEA, "--", "Cambiar el proveedor de internet");
    const p = await correr("agregar", "--columna", "espera-dueno", "--proyecto", "casa", "--opcion", "Sí", "--opcion", "No", "--defecto", "a", "--", "Cambiar el proveedor de internet");
    await correr("agregar", "--proyecto", "casa", "--clave", "vigia:x", "--", "Cambiar el proveedor de internet");
    assert.equal(p.rc, 0);
    assert.match(p.err, /se parece a/);
    // Con opciones tampoco: se perderían los botones.
    await correr("agregar", ...IDEA, "--opcion", "Fibra", "--opcion", "Cable", "--", "Cambiar el proveedor de internet");
    assert.deepEqual(items().map((x) => x.columna), ["ideas", "espera-dueno", "bandeja", "ideas"]);
  });
});

test("lo que corre solo no crea ideas (código 0 y sin id); un líder y un worker sí", async () => {
  await conTablero(async ({ correr, items }) => {
    const no = [
      ["--columna", "ideas", "--origen", "nightloop-ausente", "--clave", "nlausente:idea-producto-1:ideas"],
      ["--columna", "bandeja", "--origen", "nightloop-ausente", "--clave", "nlausente:idea-shark-1:avance"],
      ["--columna", "ideas", "--origen", "hook"],
      ["--columna", "ideas", "--origen", "pa", "--clave", "pa:20261222-1:1"],
    ];
    await correr("init");
    for (const x of no) {
      const r = await correr("agregar", "--proyecto", "casa", ...x, "--", "Ideas de producto para casa");
      assert.deepEqual([r.rc, r.out], [0, ""], x.join(" "));
      assert.match(r.err, /lo que corre solo no crea ideas/);
    }
    assert.equal(items().length, 0);
    for (const origen of ["jefe", "trabajando", "pa"]) assert.match((await correr("agregar", ...IDEA, "--origen", origen, "--", `Una idea de verdad de ${origen}`)).out, /^\d+$/);
  });
});

test("la comparación: versiones distintas no son lo mismo, y dos palabras en común no alcanzan", () => {
  assert.equal(titulosIguales("Probar v0.3.4", "Probar v0.3.5"), false);
  assert.equal(titulosIguales("¡¿?!", "..."), false);
  const p = (a: string, b: string) => sonParecidas(palabras(a), palabras(b));
  assert.equal(p("Viaje: Fatal Lyrics con screen DP-1", "Atajo de Fatal Lyrics que choca con otro"), false);
  assert.equal(p("Agregar la entrada de Windows en Limine", "Agregar la entrada de Windows en Limine (hoy se entra por el menú)"), true);
});

test("el alta rápida se entera de que ya estaba, abierto o hecho, y de cuál es", async () => {
  await conTablero(async ({ correr }) => {
    const alta = async (titulo: string) => {
      const r = await correr("agregar", "--origen=trama", "--proyecto=casa", "--", titulo);
      return leerAlta(r.out, r.err);
    };
    const a = await alta("Medir el arranque en frío");
    assert.equal(a.ya, null);
    assert.deepEqual(await alta("medir el arranque en frio"), { id: a.id, ya: "abierto" });
    // Lo parecido se anota aparte: es nuevo.
    const otro = await alta("Medir el arranque en frío del celular");
    assert.notEqual(otro.id, a.id);
    assert.equal(otro.ya, null);
    await correr("cerrar", String(a.id));
    assert.deepEqual(await alta("Medir el arranque en frío"), { id: a.id, ya: "hecho" });
  });
  assert.deepEqual(yaEstaba({ id: 7, ya: "abierto" }), { id: 7, hecho: false });
  assert.deepEqual(yaEstaba({ id: 7, ya: "hecho" }, "dell"), { id: "dell:7", hecho: true });
  // Nuevo, o el motor viejo de otra máquina, que contesta sólo el id.
  assert.deepEqual([yaEstaba({ id: 7, ya: null }), yaEstaba(7), yaEstaba(null)], [null, null, null]);
});
