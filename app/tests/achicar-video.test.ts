// Achicar un video antes de adjuntarlo: las cuentas (datos/achicar-video-plan.ts) y lo que hace la función con el Worker (avance,
// cortar, motivos), con un Worker de mentira. El achicado de verdad, con WebCodecs, lo corre scripts/prueba-achicar-video.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { achicarVideo, ErrorVideo, esVideo, nombreAchicado, type MotivoVideo } from "../src/datos/achicar-video.ts";
import {
  avanceTotal, BPP_MAXIMO, entraCopiado, factorSegunda, kbitsAudioDeseados, kbitsTotales, medidas, PISO_VIDEO_KBITS, planear,
} from "../src/datos/achicar-video-plan.ts";

const MB = 1024 * 1024;
const TOPE = 25 * MB;
const base = { ancho: 1920, alto: 1080, fps: 30, tope: TOPE, kbitsAudio: 128 };

test("es video: por el tipo y, si viene vacío, por la extensión", () => {
  assert.ok(esVideo({ name: "a.bin", type: "video/mp4" }));
  assert.ok(esVideo({ name: "IMG_1.MOV", type: "" }));
  assert.ok(esVideo({ name: "clip.webm", type: "" }));
  assert.ok(!esVideo({ name: "notas.mp4", type: "text/plain" }));
  assert.ok(!esVideo({ name: "codigo.ts", type: "" }));
  assert.ok(!esVideo({ name: "sin-extension", type: "" }));
});

test("el nombre sale igual, con .mp4", () => {
  assert.equal(nombreAchicado("IMG_1.MOV"), "IMG_1.mp4");
  assert.equal(nombreAchicado("mi.video.webm"), "mi.video.mp4");
  assert.equal(nombreAchicado("clip"), "clip.mp4");
  assert.equal(nombreAchicado(""), "video.mp4");
});

test("medidas: misma proporción, pares, nunca más grande; el vertical queda vertical", () => {
  assert.deepEqual(medidas(1920, 1080, 1280), { ancho: 1280, alto: 720 });
  assert.deepEqual(medidas(1080, 1920, 1280), { ancho: 720, alto: 1280 });
  assert.deepEqual(medidas(640, 360, 1280), { ancho: 640, alto: 360 });
  assert.deepEqual(medidas(321, 241, 1280), { ancho: 320, alto: 240 });
  assert.deepEqual(medidas(1920, 1080, 480), { ancho: 480, alto: 270 });
});

test("cuanto más largo, más chico: 1280, 960, 720, 480 y al final menos cuadros", () => {
  const lados = [60, 150, 270, 600, 900].map((duracion) => {
    const p = planear({ ...base, duracion, kbitsAudio: kbitsAudioDeseados(kbitsTotales(TOPE, duracion)) })!;
    return [Math.max(p.ancho, p.alto), p.cuadros];
  });
  assert.deepEqual(lados, [[1280, 30], [960, 30], [720, 30], [480, 30], [480, 15]]);
});

test("lo planeado entra en el tope, y no pide más bits de los que se ven", () => {
  for (const duracion of [1, 10, 60, 150, 300, 600, 900, 1100]) {
    const kbitsAudio = kbitsAudioDeseados(kbitsTotales(TOPE, duracion));
    const p = planear({ ...base, duracion, kbitsAudio })!;
    assert.ok(((p.kbitsVideo + kbitsAudio) * 125 * duracion) < TOPE * 0.92, `${duracion} s se pasa`);
    assert.ok(p.kbitsVideo <= (p.ancho * p.alto * p.cuadros * BPP_MAXIMO) / 1000 + 1);
    assert.ok(p.kbitsVideo >= PISO_VIDEO_KBITS - 5);
  }
});

test("tan largo que ni en lo más chico queda algo que se entienda: null", () => {
  assert.equal(planear({ ...base, duracion: 30 * 60, kbitsAudio: 32 }), null);
  assert.ok(planear({ ...base, duracion: 18 * 60, kbitsAudio: 32 }));
  assert.equal(planear({ ...base, duracion: 3600, kbitsAudio: 0 }), null);
});

test("no sube los cuadros de un original lento, y sin dato usa 30", () => {
  assert.equal(planear({ ...base, duracion: 60, fps: 12 })!.cuadros, 12);
  assert.equal(planear({ ...base, duracion: 60, fps: 60 })!.cuadros, 30);
  assert.equal(planear({ ...base, duracion: 60, fps: 0 })!.cuadros, 30);
});

test("segunda vuelta: menos video, sin contar el audio, y nunca «largo» por el factor", () => {
  const f = factorSegunda(30 * MB, TOPE, 2 * MB);
  assert.ok(f > 0.6 && f < 0.75, String(f));
  assert.equal(factorSegunda(26 * MB, TOPE, 0), (TOPE * 0.85) / (26 * MB));
  assert.ok(factorSegunda(TOPE + 1, TOPE, 0) <= 0.9);
  const antes = planear({ ...base, duracion: 1000, kbitsAudio: 32 })!;
  const despues = planear({ ...base, duracion: 1000, kbitsAudio: 32, factor: 0.5 })!;
  assert.ok(despues.kbitsVideo < antes.kbitsVideo);
});

test("el AAC se copia si entra sin comerse al video", () => {
  assert.ok(entraCopiado(128, 3000));
  assert.ok(entraCopiado(96, 500));
  assert.ok(!entraCopiado(128, 300));
  assert.ok(!entraCopiado(320, 5000));
});

test("el avance de las dos vueltas no vuelve para atrás", () => {
  const serie = [...[0, 0.5, 1].map((p) => avanceTotal(0, p)), ...[0, 0.5, 1].map((p) => avanceTotal(1, p))];
  assert.deepEqual(serie, [...serie].sort((a, b) => a - b));
  assert.ok(serie.at(-1)! < 1, "el 1 lo pone quien recibe el resultado");
});

// ---- la función, con un Worker de mentira ----

type Falso = { onmessage: ((e: { data: unknown }) => void) | null; onerror: ((e: { message: string }) => void) | null; bajado: boolean; pedido: unknown };

/** Pone un navegador de mentira (página segura, WebCodecs y Worker) y deja manejar el Worker que se lance. */
async function conNavegador(prueba: (workers: Falso[]) => Promise<void>): Promise<void> {
  const g = globalThis as unknown as Record<string, unknown>;
  const antes = ["isSecureContext", "VideoEncoder", "VideoDecoder", "Worker"].map((k) => [k, Object.getOwnPropertyDescriptor(g, k)] as const);
  const workers: Falso[] = [];
  class W implements Falso {
    onmessage: Falso["onmessage"] = null;
    onerror: Falso["onerror"] = null;
    bajado = false;
    pedido: unknown = null;
    constructor() {
      workers.push(this);
    }
    postMessage(m: unknown) {
      this.pedido = m;
    }
    terminate() {
      this.bajado = true;
    }
  }
  for (const [k, v] of [["isSecureContext", true], ["VideoEncoder", class {}], ["VideoDecoder", class {}], ["Worker", W]] as const)
    Object.defineProperty(g, k, { value: v, configurable: true, writable: true });
  try {
    await prueba(workers);
  } finally {
    for (const [k, d] of antes)
      if (d) Object.defineProperty(g, k, d);
      else delete g[k];
  }
}

const video = (bytes: number, nombre = "a.mov") => new File([new Uint8Array(bytes)], nombre, { type: "video/quicktime" });
const motivo = (m: MotivoVideo) => (e: unknown) => e instanceof ErrorVideo && e.motivo === m;

test("lo que ya entra vuelve tal cual, sin mirar nada más", async () => {
  const f = video(100);
  assert.equal(await achicarVideo(f, { tope: 100 }), f);
});

test("sin WebCodecs o sin página segura: sin-soporte", async () => {
  await assert.rejects(achicarVideo(video(101), { tope: 100 }), motivo("sin-soporte"));
});

test("el resultado sale con .mp4 y el avance llega a 1 sin retroceder; el Worker se baja", () =>
  conNavegador(async (workers) => {
    const vistos: number[] = [];
    const p = achicarVideo(video(101), { tope: 100, avance: (a) => vistos.push(a.hecho / a.total) });
    const w = workers[0]!;
    for (const hecho of [0.2, 0.6, 0.4, 0.9]) w.onmessage!({ data: { tipo: "avance", hecho } });
    w.onmessage!({ data: { tipo: "listo", datos: new ArrayBuffer(90) } });
    const r = await p;
    assert.deepEqual([r.name, r.type, r.size], ["a.mp4", "video/mp4", 90]);
    assert.deepEqual(vistos, [0.2, 0.6, 0.9, 1]);
    assert.ok(w.bajado);
  }));

test("cortar baja el Worker en el acto; cortado de antes, ni se lanza", () =>
  conNavegador(async (workers) => {
    const c = new AbortController();
    const p = achicarVideo(video(101), { tope: 100, senal: c.signal });
    c.abort();
    await assert.rejects(p, motivo("cortado"));
    assert.ok(workers[0]!.bajado);
    await assert.rejects(achicarVideo(video(101), { tope: 100, senal: c.signal }), motivo("cortado"));
    assert.equal(workers.length, 1);
  }));

test("los motivos del Worker llegan como ErrorVideo; si se cae, sin-soporte; si devuelve de más, no sale", () =>
  conNavegador(async (workers) => {
    for (const m of ["largo", "roto", "sin-soporte"] as const) {
      const p = achicarVideo(video(101), { tope: 100 });
      workers.at(-1)!.onmessage!({ data: { tipo: "error", motivo: m, detalle: "x" } });
      await assert.rejects(p, motivo(m));
    }
    const caido = achicarVideo(video(101), { tope: 100 });
    workers.at(-1)!.onerror!({ message: "sin memoria" });
    await assert.rejects(caido, motivo("sin-soporte"));
    const demas = achicarVideo(video(101), { tope: 100 });
    workers.at(-1)!.onmessage!({ data: { tipo: "listo", datos: new ArrayBuffer(101) } });
    await assert.rejects(demas, motivo("largo"));
    assert.ok(workers.every((w) => w.bajado));
  }));
