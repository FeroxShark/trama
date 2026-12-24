// En el celular, compartir desde otra app recarga la página: lo adjunto sin mandar de las cajas vuelve (src/volver.ts, `sessionStorage`).
import { strict as assert } from "node:assert";
import { registerHooks } from "node:module";
import { test } from "node:test";

/** El `sessionStorage` de mentira, con cupo en caracteres. */
const guardado = new Map<string, string>();
const CUPO = 2000;
const alIrse: (() => void)[] = [];
Object.assign(globalThis, {
  location: { search: "" },
  window: { hilos: { volver: {}, lider: {} } },
  document: { visibilityState: "visible", documentElement: {}, addEventListener: () => {} },
  addEventListener: (n: string, f: () => void) => void (n === "pagehide" && alIrse.push(f)),
  sessionStorage: {
    getItem: (k: string) => guardado.get(k) ?? null,
    removeItem: (k: string) => void guardado.delete(k),
    setItem: (k: string, v: string) => {
      if (v.length > CUPO) throw new Error("QuotaExceededError");
      guardado.set(k, v);
    },
  },
});

// Lo de `src/` se importa sin extensión (lo resuelve Vite).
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
const { traerVuelta } = await import("../src/volver.ts");
const { agregarAdjuntos, leerAdjuntos, vaciarAdjuntos } = await import("../src/hilo/adjuntos.ts");

const sinId = (clave: string) => leerAdjuntos(clave).map(({ id: _, ...a }) => a);

test("volver en el celular: los adjuntos vuelven tras la recarga; una imagen que no entra en el cupo no se lleva al resto", () => {
  const foto = { tipo: "image/jpeg", datos: "A".repeat(100) };
  const enorme = { tipo: "image/png", datos: "B".repeat(CUPO) };
  const plano = { nombre: "plano.pdf", ruta: "/tmp/plano.pdf" };
  traerVuelta();
  agregarAdjuntos("lider:a", [enorme, foto, plano]);
  agregarAdjuntos("lider:b", [foto]);
  alIrse.at(-1)!();
  vaciarAdjuntos("lider:a");
  vaciarAdjuntos("lider:b");
  traerVuelta();
  assert.deepEqual(sinId("lider:a"), [plano, foto]);
  assert.deepEqual(sinId("lider:b"), [foto]);
});
