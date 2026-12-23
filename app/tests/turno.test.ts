// El turno de las pruebas pesadas, con procesos de verdad: uno espera a otro diciendo a quién, lo recibe cuando el dueño muere (aun con
// SIGKILL), la integración pasa delante y un hijo del dueño no espera. Cada caso usa su propia clave: nunca toca el turno real.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { paraleloPorMemoria, tomarTurno } from "../electron/turno.ts";
import { esperarHasta } from "./esperar.ts";

const OMITIR = process.platform !== "linux" && process.platform !== "win32";
const entorno = (clave: string) => ({ TRAMA_TURNO_CLAVE: `prueba-${process.pid}-${clave}` });

/** Otro proceso que pide el turno y se queda con él. `salida` junta lo que dice. */
function otro(clave: string, nombre: string, prioridad = false): { p: ChildProcess; salida: () => string } {
  const codigo = `import { tomarTurno } from ${JSON.stringify(new URL("../electron/turno.ts", import.meta.url).href)};
    const t = await tomarTurno(${JSON.stringify(nombre)}, { prioridad: ${prioridad}, pasoMs: 20 });
    console.log(t ? "TENGO" : "NADA");
    setInterval(() => {}, 1000);`;
  const env = { ...process.env, ...entorno(clave) };
  delete env.TRAMA_TURNO;
  delete env.PA_CORRIDA;
  const p = spawn(process.execPath, ["--input-type=module", "-e", codigo], { env, stdio: ["ignore", "pipe", "inherit"], windowsHide: true });
  let t = "";
  p.stdout!.on("data", (d) => (t += d));
  return { p, salida: () => t };
}

test("el segundo espera diciendo a quién y lo recibe cuando el dueño muere sin avisar", { skip: OMITIR }, async () => {
  const a = otro("a", "npm test de A");
  try {
    await esperarHasta(() => a.salida().includes("TENGO"));
    const b = otro("a", "npm test de B");
    try {
      await esperarHasta(() => b.salida().includes("esperando a npm test de A"));
      assert.ok(!b.salida().includes("TENGO"));
      a.p.kill("SIGKILL");
      await esperarHasta(() => b.salida().includes("TENGO"));
    } finally {
      b.p.kill("SIGKILL");
    }
  } finally {
    a.p.kill("SIGKILL");
  }
});

test("adentro de una batería que ya tiene el turno no se espera, aunque el `env` que se pasa no lo diga", { skip: OMITIR }, async () => {
  const antes = process.env.TRAMA_TURNO;
  process.env.TRAMA_TURNO = "1";
  try {
    const dijo: string[] = [];
    const t = await tomarTurno("integración", { env: {}, prioridad: true, esperaMs: 0, avisar: (l) => dijo.push(l) });
    assert.ok(t);
    // no lo tomó: otro que lo pida con la misma entrada tampoco espera
    assert.ok(await tomarTurno("otra", { env: {}, prioridad: true, esperaMs: 0, avisar: (l) => dijo.push(l) }));
    assert.deepEqual(dijo, []);
  } finally {
    if (antes === undefined) delete process.env.TRAMA_TURNO;
    else process.env.TRAMA_TURNO = antes;
  }
});

test("la integración que llega última pasa delante", { skip: OMITIR }, async () => {
  const a = otro("p", "A");
  const hijos = [a];
  try {
    await esperarHasta(() => a.salida().includes("TENGO"));
    const b = otro("p", "B");
    hijos.push(b);
    await esperarHasta(() => b.salida().includes("esperando"));
    const c = otro("p", "integración", true);
    hijos.push(c);
    await esperarHasta(() => c.salida().includes("esperando"));
    a.p.kill("SIGKILL");
    await esperarHasta(() => c.salida().includes("TENGO"));
    assert.ok(!b.salida().includes("TENGO"), b.salida());
  } finally {
    for (const h of hijos) h.p.kill("SIGKILL");
  }
});

test("quien se cansa de esperar recibe null; quien ya está adentro del turno no lo pide", { skip: OMITIR }, async () => {
  const env = entorno("n");
  const mio = await tomarTurno("yo", { env });
  assert.ok(mio);
  try {
    // Este mismo proceso es «un hijo del dueño» en Linux; en Windows lo marca TRAMA_TURNO.
    const adentro = await tomarTurno("adentro", { env: { ...env, TRAMA_TURNO: process.platform === "linux" ? undefined : "1" }, esperaMs: 0 });
    assert.ok(adentro);
    const a = otro("n2", "A");
    try {
      await esperarHasta(() => a.salida().includes("TENGO"));
      assert.equal(await tomarTurno("B", { env: entorno("n2"), esperaMs: 0, avisar: () => {} }), null);
      assert.ok(await tomarTurno("suelta", { env: { ...entorno("n2"), TRAMA_TURNO: "suelta" }, esperaMs: 0 }));
    } finally {
      a.p.kill("SIGKILL");
    }
  } finally {
    mio.soltar();
  }
});

test("el paralelo sale de los hilos y de la memoria disponible", () => {
  assert.equal(paraleloPorMemoria(11, 500, 16_000), 11);
  assert.equal(paraleloPorMemoria(11, 500, 7_000), 5);
  assert.equal(paraleloPorMemoria(11, 500, 3_000), 2);
  assert.equal(paraleloPorMemoria(1, 500, 3_000), 1);
});
