// El reposo con cosas en marcha (2026-12-08): con un comando corriendo, workers en marcha y tareas de fondo, la ventana pintaba
// 60 cuadros por segundo sin que nadie escribiera (renderer 45-50 % de un núcleo). Lo que no termina nunca lo mueve
// src/barra/latido.ts en pocos pasos por segundo; una animación CSS infinita compone en cada vblank. Este test cuida lo estático:
// ninguna animación CSS infinita nueva fuera de la lista (cada una con su motivo) y el latido lejos de 60 pasos. Lo medido (cuadros
// y script por segundo con la app offscreen) lo cuida scripts/prueba-reposo.mjs en el CI.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

const src = path.resolve(import.meta.dirname, "../src");

function cssDe(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((d) =>
    d.isDirectory() ? cssDe(path.join(dir, d.name)) : d.name.endsWith(".css") ? [path.join(dir, d.name)] : [],
  );
}

/** Las animaciones CSS infinitas que se permiten, por archivo y nombre del keyframe, con su motivo. */
const PERMITIDAS: Record<string, string> = {
  "index.css:ultra-color": "el panel del esfuerzo con ultracode, abierto: en escalones y se pausa sin foco ([data-sin-foco])",
  "index.css:ultra-pixeles": "el panel del esfuerzo con ultracode, abierto: en escalones y se pausa sin foco ([data-sin-foco])",
  "index.css:avz-va": "barra de avance sin porcentaje, mientras dura algo que se pidió; se pausa sin foco",
  "hilo/debate.css:dbt-parpadeo": "el cursor del debate mientras llega texto: sólo opacidad, la lleva el compositor (sin foco, pausarla no bajó ningún número: #2440)",
  "hilo/escena-trabaja.css:lt-barre": "gesto del logo mientras el modelo trabaja: en escalones (hasta 30 por segundo) y quieto sin foco",
  "hilo/escena-trabaja.css:lt-ronda": "gesto del logo mientras el modelo trabaja: en escalones (hasta 30 por segundo) y quieto sin foco",
  "hilo/escena-trabaja.css:lt-teclea": "gesto del logo mientras el modelo trabaja: en escalones (hasta 30 por segundo) y quieto sin foco",
  "hilo/escena-trabaja.css:lt-reparte": "gesto del logo mientras el modelo trabaja: en escalones (hasta 30 por segundo) y quieto sin foco",
  "hilo/escena-trabaja.css:lt-rayo": "los rayos del logo al escribir, sólo mientras el modelo trabaja: en escalones (hasta 30 por segundo) y quieta sin foco",
  "hilo/escena-trabaja.css:lt-vuelta": "los rayos del logo al pensar, sólo mientras el modelo trabaja: en escalones (hasta 30 por segundo) y quieta sin foco",
  "hilo/escena-trabaja.css:lt-late": "el logo entero al pensar, sólo mientras el modelo trabaja: en escalones (hasta 30 por segundo) y quieta sin foco",
  "hilo/escena-trabaja.css:lt-parpadeo": "el ojo al leer, sólo mientras el modelo trabaja: en escalones (hasta 30 por segundo) y quieta sin foco",
  "hilo/escena-trabaja.css:lt-recorre": "la pupila al leer, sólo mientras el modelo trabaja: en escalones (hasta 30 por segundo) y quieta sin foco",
  "hilo/dictado-caja.css:dic-latido-suave": "el logo que escucha, sólo mientras se graba: en escalones (12,5 por segundo) y quieto sin foco",
  "hilo/dictado-caja.css:dic-vaiven": "el logo mientras transcribe: en escalones (12,5 por segundo) y quieto sin foco",
  "hilo/dictado-caja.css:dic-trazo-espera": "los trazos mientras transcribe: en escalones (12,5 por segundo) y quietos sin foco",
  "hilo/necesita.css:lt-respira": "gesto lento del logo mientras espera una respuesta en «Te necesita»: en escalones (6,25 por segundo) y quieto sin foco",
  "hilo/etapas/cabecera-equipo.css:eqc-busca": "la lupa de un ayudante en la cabecera, sólo mientras trabaja: en escalones (hasta 12 por segundo) y quieto sin foco",
  "hilo/etapas/cabecera-equipo.css:eqc-escribe": "el lápiz de un ayudante en la cabecera, sólo mientras trabaja: en escalones (hasta 12 por segundo) y quieto sin foco",
  "hilo/etapas/cabecera-equipo.css:eqc-prueba": "el frasco de un ayudante en la cabecera, sólo mientras trabaja: en escalones (hasta 17 por segundo) y quieto sin foco",
  "hilo/etapas/cabecera-equipo.css:eqc-revisa": "el ojo de un ayudante en la cabecera, sólo mientras trabaja: en escalones (hasta 19 por segundo) y quieto sin foco",
  "paneles/ramas-tarjetas.css:pn-gira": "aplicando ramas, mientras dura lo pedido",
  "paneles/contexto-panel.css:cp-au-gira": "revisando la auditoría, mientras dura lo pedido",
  "paneles/paneles.css:pn-brillo": "un panel cargando",
  "paneles/paneles.css:pl-gira": "probando un modelo local, mientras dura lo pedido",
};

test("ninguna animación CSS infinita fuera de la lista (lo que corre sin fin lo mueve latido.ts)", () => {
  const halladas: string[] = [];
  for (const archivo of cssDe(src)) {
    const css = readFileSync(archivo, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    const rel = path.relative(src, archivo).split(path.sep).join("/");
    // Cada declaración `animation: …;` (con varias separadas por coma) o `animation-iteration-count: infinite`.
    for (const m of css.matchAll(/animation(?:-iteration-count)?\s*:\s*([^;}]+)[;}]/g)) {
      for (const parte of m[1].split(",")) {
        if (!/\binfinite\b/.test(parte)) continue;
        const nombre = parte.trim().split(/\s+/).find((x) => /^[a-z][\w-]*$/i.test(x) && !/^(infinite|linear|ease|ease-in|ease-out|ease-in-out|alternate|reverse|normal|both|forwards|backwards)$/.test(x)) ?? "?";
        halladas.push(`${rel}:${nombre}`);
      }
    }
  }
  const nuevas = halladas.filter((h) => !(h in PERMITIDAS));
  assert.deepEqual(nuevas, [], `animaciones CSS infinitas nuevas (moverlas con src/barra/latido.ts o sumarlas con su motivo): ${nuevas.join(", ")}`);
  assert.ok(halladas.length > 0, "el escaneo encontró las de la lista");
});

test("ultracode: sus animaciones infinitas van en escalones (hasta 30 por segundo) y se pausan sin foco", () => {
  const css = readFileSync(path.join(src, "index.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const partes = [...css.matchAll(/animation\s*:\s*([^;}]+)[;}]/g)].flatMap((m) => m[1].split(",")).filter((x) => /\bultra-/.test(x));
  assert.equal(partes.length, 2, "ultra-color y ultra-pixeles");
  for (const x of partes) {
    const [, seg, pasos] = /([\d.]+)s\s+steps\((\d+)\)/.exec(x) ?? [];
    assert.ok(pasos, `sin escalones pide un cuadro por vblank: ${x.trim()}`);
    assert.ok(Number(pasos) / Number(seg) <= 30, `${x.trim()}: ${Number(pasos) / Number(seg)} pasos/s`);
  }
  assert.match(css, /\[data-sin-foco\] \.cm-lleno\[data-ultra\]::before\s*\{\s*animation-play-state: paused;/);
});

test("el logo que sale a trabajar: sus animaciones infinitas van en escalones (hasta 30 por segundo)", () => {
  const css = readFileSync(path.join(src, "hilo/escena-trabaja.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const infinitas = [...css.matchAll(/animation\s*:\s*(lt-[\w-]+) ([\d.]+)s[^;]*?steps\((\d+)\)[^;]*infinite[^;]*;/g)];
  assert.equal(infinitas.length, [...css.matchAll(/\binfinite\b/g)].length, "todas con steps()");
  // El tramo que se mueve más corto de cada una, en % de su duración (los quietos no pintan).
  const tramos: Record<string, number> = { "lt-rayo": 25, "lt-vuelta": 100, "lt-barre": 25, "lt-ronda": 20, "lt-teclea": 25, "lt-reparte": 25, "lt-late": 100, "lt-parpadeo": 4, "lt-recorre": 25 };
  for (const [, nombre, seg, pasos] of infinitas) {
    const porSegundo = Number(pasos) / ((Number(seg) * tramos[nombre]) / 100);
    assert.ok(porSegundo <= 30, `${nombre}: ${porSegundo} pasos/s`);
  }
});

test("los rayos del logo arrancan juntos: la onda va en los valores, no en un retraso por rayo (57 recálculos por segundo en vez de 15)", () => {
  const css = readFileSync(path.join(src, "hilo/escena-trabaja.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const reglas = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(([, sel]) => /data-mov/.test(sel!) && /\.lt-(rayo|giro|entero)\b/.test(sel!));
  assert.ok(reglas.length > 5);
  for (const [, sel, cuerpo] of reglas) assert.doesNotMatch(cuerpo!, /animation-delay|--i\b/, sel!.trim());
});

test("el techo de la caja gira con latido.ts, no con CSS", () => {
  assert.match(readFileSync(path.join(src, "hilo/Techo.tsx"), "utf8"), /<Girando className="techo-anillo"/);
  assert.match(readFileSync(path.join(src, "hilo/Actividad.tsx"), "utf8"), /tv-aro gira-arco/);
  assert.doesNotMatch(readFileSync(path.join(src, "hilo/techo-caja.css"), "utf8"), /@keyframes|infinite/);
});

test("el latido por timer va lejos de 60 pasos y el compositor va en escalones (60, 24 en batería, 0 oculta)", () => {
  const ts = readFileSync(path.join(src, "barra/latido.ts"), "utf8");
  const foco = Number(/export const PASOS_FOCO = (\d+);/.exec(ts)?.[1]);
  const sinFoco = Number(/export const PASOS_SIN_FOCO = (\d+);/.exec(ts)?.[1]);
  assert.ok(foco > 0 && foco <= 30, `timer con foco: ${foco} pasos/s`);
  assert.ok(sinFoco > 0 && sinFoco < foco && sinFoco <= 24, `timer sin foco: ${sinFoco} pasos/s`);
  assert.match(ts, /document\.hidden/, "oculta o minimizada no late");

  const comp = readFileSync(path.join(src, "barra/latido-compositor.ts"), "utf8");
  const compFoco = Number(/export const PASOS_COMPOSITOR_FOCO = (\d+);/.exec(comp)?.[1]);
  const ahorroFoco = Number(/export const PASOS_AHORRO_FOCO = (\d+);/.exec(comp)?.[1]);
  const ahorroSinFoco = Number(/export const PASOS_AHORRO_SIN_FOCO = (\d+);/.exec(comp)?.[1]);
  assert.ok(compFoco >= 55 && compFoco <= 60, `compositor con foco: ${compFoco} pasos/s`);
  assert.equal(ahorroFoco, 24, "en batería con foco cae a 24 pasos/s");
  assert.equal(ahorroSinFoco, 10, "en batería sin foco cae a 10 pasos/s");
  assert.match(comp, /steps\(/, "el compositor va en escalones para no componer a 200 Hz");
  assert.match(comp, /document\.hidden/, "oculta o minimizada suelta las animaciones del compositor");
  assert.match(comp, /checkVisibility/, "no anima piezas ocultas (display: none caería al hilo principal)");

  const islas = readFileSync(path.join(src, "barra/calientes-islas.css"), "utf8");
  assert.doesNotMatch(islas, /--recorrido-canto/, "la luz del canto no recalcula el estilo de la tarjeta por variable CSS");
});

test("latido-compositor: escala por foco, salta nodos ocultos, frena al ocultar o con movimiento reducido y baja en batería", async () => {
  const colecciones: Record<string, FakeEl[]> = { "recorre-canto": [], "gira-arco": [], gira: [], lanzadera: [] };
  let hidden = false;
  let hasFocus = true;
  let reducido = false;
  let charging = true;
  const batListeners: Array<() => void> = [];
  const timers = new Map<number, () => void>();
  let nextTimer = 1;

  type FakeAnim = {
    keyframes: unknown;
    opts: Record<string, unknown>;
    cancelled: boolean;
    startTime: number | null;
    currentTime: number | null;
    paused: boolean;
    cancel: () => void;
    pause: () => void;
  };
  type FakeEl = {
    isConnected: boolean;
    visible: boolean;
    anims: FakeAnim[];
    checkVisibility: () => boolean;
    animate: (keyframes: unknown, opts: Record<string, unknown>) => FakeAnim;
  };
  const crear = (visible = true): FakeEl => {
    const el: FakeEl = {
      isConnected: true,
      visible,
      anims: [],
      checkVisibility: () => el.visible,
      animate(keyframes, opts) {
        const a: FakeAnim = {
          keyframes,
          opts,
          cancelled: false,
          startTime: null,
          currentTime: null,
          paused: false,
          cancel() {
            a.cancelled = true;
          },
          pause() {
            a.paused = true;
          },
        };
        el.anims.push(a);
        return a;
      },
    };
    return el;
  };

  const prev = {
    window: (globalThis as Record<string, unknown>).window,
    document: (globalThis as Record<string, unknown>).document,
    matchMedia: (globalThis as Record<string, unknown>).matchMedia,
    location: (globalThis as Record<string, unknown>).location,
    navigator: Object.getOwnPropertyDescriptor(globalThis, "navigator"),
  };
  try {
    Object.assign(globalThis, {
      location: { search: "", hash: "" },
      matchMedia: () => ({
        get matches() {
          return reducido;
        },
        addEventListener() {},
      }),
      document: {
        get hidden() {
          return hidden;
        },
        hasFocus: () => hasFocus,
        getElementsByClassName: (c: string) => colecciones[c] ?? [],
      },
      window: {
        setTimeout: (fn: () => void) => {
          const id = nextTimer++;
          timers.set(id, fn);
          return id;
        },
        clearTimeout: (id: number) => timers.delete(id),
      },
    });
    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      value: {
        getBattery: () =>
          Promise.resolve({
            get charging() {
              return charging;
            },
            addEventListener: (_t: string, f: () => void) => batListeners.push(f),
          }),
      },
    });

    const mod = await import(`../src/barra/latido-compositor.ts?prueba=${Date.now()}`);
    assert.equal(mod.pasosCompositor(false), 60);
    assert.equal(mod.pasosCompositor(true), 24);

    // En reposo (0 piezas): nada corriendo ni barrido pendiente.
    assert.equal(mod.sincronizarCompositor(), false);
    assert.equal(mod.piezasDelCompositor(), 0);
    assert.equal(timers.size, 0);

    const canto = crear(true);
    const gira = crear(true);
    const oculto = crear(false);
    colecciones["recorre-canto"].push(canto);
    colecciones["gira-arco"].push(gira, oculto);

    // Con foco: anima los visibles a 60 pasos/s, salta el oculto (`display: none`).
    assert.equal(mod.sincronizarCompositor(), true);
    assert.equal(mod.piezasDelCompositor(), 2);
    assert.equal(oculto.anims.length, 0, "un ícono oculto nunca abre animación WAAPI");
    assert.equal(gira.anims.at(-1)?.opts.id, mod.ID_ANIMACION);
    assert.equal(gira.anims.at(-1)?.opts.easing, "steps(84, jump-end)");
    assert.equal(canto.anims.at(-1)?.opts.pseudoElement, "::after");
    assert.equal((canto.anims.at(-1)?.keyframes as unknown[]).length, 145, "144 escalones (60×2,4 s) + cierre");

    // Sin foco: la misma animación queda en pausa (la adelanta latido.ts: tests/compositor-sin-foco.test.ts).
    hasFocus = false;
    mod.sincronizarCompositor();
    assert.equal(gira.anims.length, 1);
    assert.equal(gira.anims[0]?.cancelled, false);
    assert.equal(gira.anims[0]?.paused, true);

    // En batería: cae a 24 con foco al dispararse `chargingchange` (sin foco, los 10 los da el timer).
    await Promise.resolve();
    charging = false;
    for (const f of batListeners) f();
    assert.equal(gira.anims.at(-1)?.paused, true);
    hasFocus = true;
    mod.sincronizarCompositor();
    assert.equal(gira.anims.at(-1)?.opts.easing, "steps(34, jump-end)", "24 pasos/s × 1,4 s ≈ 34");
    charging = true;
    for (const f of batListeners) f();
    assert.equal(gira.anims.at(-1)?.opts.easing, "steps(84, jump-end)");

    // Ventana oculta (`document.hidden`): suelta todas las animaciones y frena el barrido.
    hidden = true;
    assert.equal(mod.sincronizarCompositor(), false);
    assert.equal(mod.piezasDelCompositor(), 0);
    assert.equal(timers.size, 0);

    // Al volver a verse, retoma; con `prefers-reduced-motion`, suelta todo.
    hidden = false;
    assert.equal(mod.sincronizarCompositor(), true);
    assert.equal(mod.piezasDelCompositor(), 2);
    reducido = true;
    assert.equal(mod.sincronizarCompositor(), false);
    assert.equal(mod.piezasDelCompositor(), 0);
    assert.equal(timers.size, 0);
  } finally {
    if (prev.window === undefined) delete (globalThis as Record<string, unknown>).window;
    else (globalThis as Record<string, unknown>).window = prev.window;
    if (prev.document === undefined) delete (globalThis as Record<string, unknown>).document;
    else (globalThis as Record<string, unknown>).document = prev.document;
    if (prev.matchMedia === undefined) delete (globalThis as Record<string, unknown>).matchMedia;
    else (globalThis as Record<string, unknown>).matchMedia = prev.matchMedia;
    if (prev.location === undefined) delete (globalThis as Record<string, unknown>).location;
    else (globalThis as Record<string, unknown>).location = prev.location;
    if (prev.navigator) Object.defineProperty(globalThis, "navigator", prev.navigator);
  }
});
