// Lo escrito sin mandar en el celular (src/volver.ts, src/hilo/cajas-locales.ts): vuelve aunque el teléfono cierre la app (se pierde el
// `sessionStorage`), y dos pestañas abiertas no se pisan ni traen de vuelta algo ya mandado.
import { strict as assert } from "node:assert";
import { registerHooks } from "node:module";
import { mock, test } from "node:test";

const almacen = () => {
  const m = new Map<string, string>();
  return {
    m,
    get length() {
      return m.size;
    },
    key: (i: number) => [...m.keys()][i] ?? null,
    getItem: (k: string) => m.get(k) ?? null,
    removeItem: (k: string) => void m.delete(k),
    setItem: (k: string, v: string) => void m.set(k, v),
  };
};
const local = almacen();
const sesion = almacen();
const alIrse: (() => void)[] = [];
Object.assign(globalThis, {
  location: { search: "" },
  window: { hilos: { volver: {}, lider: {} } },
  document: { visibilityState: "visible", documentElement: {}, addEventListener: () => {} },
  addEventListener: (n: string, f: () => void) => void (n === "pagehide" && alIrse.push(f)),
  sessionStorage: sesion,
});
Object.defineProperty(globalThis, "localStorage", { value: local, configurable: true, writable: true });

registerHooks({
  resolve(spec, contexto, seguir) {
    try {
      return seguir(spec, contexto);
    } catch (e) {
      if (!spec.startsWith(".")) throw e;
      try {
        return seguir(`${spec}.ts`, contexto);
      } catch {
        return seguir(`${spec}/index.ts`, contexto);
      }
    }
  },
});
mock.timers.enable({ apis: ["setTimeout"] });
const { traerVuelta } = await import("../src/volver.ts");
const { agregarAdjuntos, leerAdjuntos, vaciarAdjuntos } = await import("../src/hilo/adjuntos.ts");
const { leerBorrador, ponerBorrador, soltarBorrador } = await import("../src/hilo/borradores.ts");

test("cerrar la app del celular (sin sessionStorage) no pierde lo escrito ni la ruta de lo adjunto", () => {
  traerVuelta();
  ponerBorrador("lider:a", { texto: "a medio escribir" });
  agregarAdjuntos("lider:a", [{ nombre: "plano.pdf", ruta: "/tmp/plano.pdf" }]);
  // Sin `pagehide`: el sistema mata la app sin avisar.
  mock.timers.tick(1000);
  const guardado = new Map(local.m);
  soltarBorrador("lider:a");
  vaciarAdjuntos("lider:a");
  mock.timers.tick(1000);
  sesion.m.clear();
  local.m.clear();
  for (const [k, v] of guardado) local.m.set(k, v);
  traerVuelta();
  assert.equal(leerBorrador("lider:a").texto, "a medio escribir");
  assert.deepEqual(leerAdjuntos("lider:a").map(({ id: _, ...a }) => a), [{ nombre: "plano.pdf", ruta: "/tmp/plano.pdf" }]);
});

const { crearCajasLocales, VENCE_MS } = await import("../src/hilo/cajas-locales.ts");
type Caja = import("../src/hilo/cajas-locales.ts").CajaGuardada;

/** Una pestaña de mentira con su propia memoria, sobre el almacén de todas. */
function pestana(a: ReturnType<typeof almacen>, ahora = () => 1000) {
  const cajas: Record<string, Caja> = {};
  const c = crearCajasLocales({ almacen: a, ahora, leer: () => cajas, poner: (k, x) => void (x ? (cajas[k] = x) : delete cajas[k]) });
  const escribir = (texto: string) => {
    if (texto) cajas["lider:a"] = { texto };
    else delete cajas["lider:a"];
    c.guardar();
  };
  c.abrir();
  return { c, cajas, escribir, dice: () => cajas["lider:a"]?.texto ?? "" };
}

test("dos pestañas: lo mandado en una no vuelve en la otra, ni al recargarla", () => {
  const a = almacen();
  const uno = pestana(a);
  uno.escribir("hola");
  const dos = pestana(a);
  assert.equal(dos.dice(), "hola");
  uno.escribir(""); // lo mandó
  dos.c.guardar(); // congelada: no le llegó el aviso, y al cerrarse guarda
  assert.equal(pestana(a).dice(), "");
  dos.c.alCambiar(null); // vuelve a la vista
  assert.equal(dos.dice(), "");
});

test("dos pestañas que escriben a la vez no se pisan", () => {
  const a = almacen();
  let t = 1000;
  const uno = pestana(a, () => t);
  uno.escribir("base");
  const dos = pestana(a, () => t);
  t++;
  uno.escribir("base, sigo en la primera");
  dos.cajas["lider:a"] = { texto: "base, sigo en la segunda" };
  dos.c.alCambiar(null);
  assert.equal(dos.dice(), "base, sigo en la segunda", "lo escrito acá no se cambia");
  t++;
  dos.c.guardar();
  uno.c.alCambiar(null);
  assert.equal(uno.dice(), "base, sigo en la primera");
  dos.escribir(""); // manda la segunda: la primera sigue guardada
  assert.equal(pestana(a, () => t).dice(), "base, sigo en la primera");
});

test("no pisa una caja con algo escrito, y lo viejo se borra solo", () => {
  const a = almacen();
  let t = 1000;
  pestana(a, () => t).escribir("viejo");
  const cajas: Record<string, Caja> = { "lider:a": { texto: "recién" } };
  crearCajasLocales({ almacen: a, ahora: () => t, leer: () => cajas, poner: (k, x) => void (cajas[k] = x!) }).abrir();
  assert.equal(cajas["lider:a"].texto, "recién");
  t += VENCE_MS;
  assert.equal(pestana(a, () => t).dice(), "");
  assert.equal(a.m.size, 0);
});

test("sin lugar, se van los papeles más viejos de otros chats", () => {
  const a = almacen();
  let t = 1000;
  const vieja = pestana(a, () => t);
  vieja.cajas["lider:x"] = { texto: "x".repeat(300) };
  vieja.c.guardar();
  t++;
  const poner = a.setItem;
  a.setItem = (k, v) => {
    if ([...a.m.values()].join("").length + v.length > 500) throw new Error("QuotaExceededError");
    poner(k, v);
  };
  const cajas: Record<string, Caja> = { "lider:b": { texto: "y".repeat(300) } };
  assert.deepEqual(crearCajasLocales({ almacen: a, ahora: () => t, leer: () => cajas, poner: () => {} }).guardar(), []);
  assert.equal(a.m.size, 1);
});
