// Lo que gira o viaja (src/barra/latido-compositor.ts) con el latido de verdad (src/barra/latido.ts), con y sin foco. Una animación
// corriendo hace que Chromium dibuje en cada vblank aunque no cambie de valor (60 por segundo; 200 a 200 Hz: #2440). Sin foco, entonces,
// ninguna corre: quedan en pausa y las adelanta el latido, todas en la misma fase; al volver el foco siguen solas desde ahí.
// El reloj es de `mock.timers`; las animaciones son falsas, con las reglas de WAAPI que se usan (pausa, `currentTime`, `startTime`).
import { beforeEach, mock, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith(".") && !path.extname(spec) && ctx.parentURL?.includes("/src/")) {
      const f = path.join(path.dirname(fileURLToPath(ctx.parentURL)), `${spec}.ts`);
      if (existsSync(f)) return next(`${spec}.ts`, ctx);
    }
    return next(spec, ctx);
  },
});

mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"], now: 1_000_000 });
mock.method(performance, "now", () => Date.now() - 1_000_000);
/** De a 1 ms: adentro de un `tick` largo el reloj ya marca el final. */
const pasar = (ms: number, cada?: () => void) => {
  for (let k = 0; k < ms; k++) {
    mock.timers.tick(1);
    cada?.();
  }
};

/** Una animación web: corriendo, la hora sale del reloj; en pausa, es la que le pusieron. */
class Animacion {
  estado: "running" | "paused" | "idle" = "running";
  private inicio = performance.now();
  private fija = 0;
  get playState() {
    return this.estado;
  }
  get currentTime() {
    return this.estado === "running" ? performance.now() - this.inicio : this.fija;
  }
  set currentTime(t: number) {
    if (this.estado === "running") this.inicio = performance.now() - t;
    else this.fija = t;
  }
  set startTime(t: number) {
    this.inicio = t;
    this.estado = "running";
  }
  pause() {
    this.fija = this.currentTime;
    this.estado = "paused";
  }
  cancel() {
    this.estado = "idle";
  }
}
class Pieza {
  isConnected = true;
  anims: Animacion[] = [];
  checkVisibility = () => true;
  animate() {
    const a = new Animacion();
    this.anims.push(a);
    return a;
  }
  get ultima() {
    return this.anims.at(-1)!;
  }
}

let foco = true;
let oculta = false;
let cargando = true;
const alCambiarCarga: (() => void)[] = [];
const deVentana = new Map<string, () => void>();
const deDocumento = new Map<string, () => void>();
const colecciones: Record<string, Pieza[]> = { "recorre-canto": [], "gira-arco": [], gira: [], lanzadera: [] };
Object.assign(globalThis, {
  location: { search: "", hash: "" },
  matchMedia: () => ({ matches: false, addEventListener() {} }),
  requestAnimationFrame: (f: () => void) => setTimeout(f, 16),
  cancelAnimationFrame: (id: never) => clearTimeout(id),
  document: {
    get hidden() {
      return oculta;
    },
    hasFocus: () => foco,
    documentElement: {},
    addEventListener: (t: string, f: () => void) => deDocumento.set(t, f),
    getElementsByClassName: (c: string) => colecciones[c] ?? [],
  },
  window: {
    setTimeout: (f: () => void, ms: number) => setTimeout(f, ms),
    clearTimeout: (id: never) => clearTimeout(id),
    addEventListener: (t: string, f: () => void) => deVentana.set(t, f),
  },
});
Object.defineProperty(globalThis, "navigator", {
  configurable: true,
  value: {
    getBattery: async () => ({
      get charging() {
        return cargando;
      },
      addEventListener: (_: string, f: () => void) => alCambiarCarga.push(f),
    }),
  },
});

const { latir, PASOS_SIN_FOCO } = await import("../src/barra/latido.ts");

const enfocar = (si: boolean) => {
  foco = si;
  deVentana.get(si ? "focus" : "blur")?.();
};
const ocultar = (si: boolean) => {
  oculta = si;
  deDocumento.get("visibilitychange")?.();
};
const enchufar = (si: boolean) => {
  cargando = si;
  alCambiarCarga.forEach((f) => f());
};
const montar = (clase: string) => {
  const p = new Pieza();
  colecciones[clase].push(p);
  latir();
  return p;
};
/** En `ms`, cuántas veces cambió de pose una pieza en pausa; las demás tienen que ir siempre con ella. */
function pasos(piezas: Pieza[], ms: number) {
  let n = 0;
  let antes = piezas[0].ultima.currentTime;
  pasar(ms, () => {
    const horas = piezas.map((p) => p.ultima.currentTime);
    assert.ok(horas.every((h) => h === horas[0]), `en fase: ${horas}`);
    if (horas[0] !== antes) n++;
    antes = horas[0];
  });
  return n;
}

beforeEach(async () => {
  for (const c of Object.values(colecciones)) c.length = 0;
  enfocar(true);
  ocultar(false);
  pasar(1500);
  await Promise.resolve();
  enchufar(true);
});

test("sin foco ninguna animación corre sola: las adelanta el latido, todas en fase, sin congelarse", () => {
  const piezas = [montar("recorre-canto"), montar("gira-arco")];
  pasar(337);
  piezas.push(montar("lanzadera"));
  assert.deepEqual(piezas.map((p) => p.ultima.playState), ["running", "running", "running"], "con foco corren solas");
  enfocar(false);
  assert.deepEqual(piezas.map((p) => p.ultima.playState), ["paused", "paused", "paused"], "una corriendo ya hace dibujar en cada vblank");
  const n = pasos(piezas, 2000);
  assert.ok(Math.abs(n - 2 * PASOS_SIN_FOCO) <= 2, `${n} pasos en 2 s`);
  assert.ok(performance.now() - piezas[0].ultima.currentTime <= 1000 / PASOS_SIN_FOCO + 1, "van con el reloj");
});

test("una pieza que aparece sin foco, sin nada más latiendo, entra en pausa, en fase y se mueve", () => {
  enfocar(false);
  const p = montar("gira");
  assert.equal(p.ultima.playState, "paused");
  assert.equal(p.ultima.currentTime, performance.now());
  assert.ok(pasos([p], 1000) >= PASOS_SIN_FOCO - 1);
});

test("al volver el foco siguen las mismas animaciones, solas y sin saltar", () => {
  const p = montar("gira-arco");
  const q = montar("recorre-canto");
  enfocar(false);
  pasar(1234);
  const antes = p.ultima.currentTime;
  enfocar(true);
  for (const x of [p, q]) {
    assert.equal(x.anims.length, 1, "no se vuelve a crear");
    assert.equal(x.ultima.playState, "running");
    assert.equal(x.ultima.currentTime, performance.now(), "en la fase del reloj");
  }
  const salto = p.ultima.currentTime - antes;
  assert.ok(salto >= 0 && salto <= 1000 / PASOS_SIN_FOCO + 1, `avanza ${salto} ms, menos de un paso`);
});

test("en batería sin foco van a 10 pasos por segundo; oculta se sueltan y al volver siguen", () => {
  const p = montar("gira-arco");
  enfocar(false);
  enchufar(false);
  assert.equal(p.ultima.playState, "paused");
  const n = pasos([p], 2000);
  assert.ok(n >= 19 && n <= 21, `${n} pasos en 2 s`);
  ocultar(true);
  assert.equal(p.ultima.playState, "idle");
  ocultar(false);
  assert.equal(p.ultima.playState, "paused");
  assert.ok(pasos([p], 1000) >= 9);
});
