// La página de scripts/prueba-achicar-video.mjs: toma el archivo del <input> y lo pasa por `achicarVideo`, midiendo el avance, el
// tiempo y el hueco más largo del hilo de la interfaz; el resultado, además, se reproduce.
import { achicarVideo, ErrorVideo } from "../../src/datos/achicar-video.ts";

/** ¿Se reproduce acá? Lo abre, salta a la mitad y lo deja andar un momento. */
async function reproducir(f: File) {
  const v = document.createElement("video");
  v.muted = true;
  v.src = URL.createObjectURL(f);
  const esperar = (ev: string) =>
    new Promise<void>((ok, mal) => {
      v.addEventListener(ev, () => ok(), { once: true });
      v.addEventListener("error", () => mal(new Error(v.error?.message ?? "no se reproduce")), { once: true });
    });
  try {
    await esperar("loadeddata");
    v.currentTime = v.duration / 2;
    await esperar("seeked");
    const desde = v.currentTime;
    await v.play();
    while (v.currentTime <= desde) await esperar("timeupdate");
    return { ancho: v.videoWidth, alto: v.videoHeight, duracion: v.duration };
  } finally {
    v.pause();
    URL.revokeObjectURL(v.src);
  }
}

async function correr(tope: number, cortarEn: number) {
  const f = document.querySelector("input")!.files![0]!;
  const avances: number[] = [];
  const corte = new AbortController();
  let hueco = 0;
  let antes = performance.now();
  const latido = () => {
    const ahora = performance.now();
    hueco = Math.max(hueco, ahora - antes);
    antes = ahora;
  };
  const reloj = setInterval(latido, 20);
  const desde = antes;
  const medidas = () => ({ ms: Math.round(performance.now() - desde), avances, hueco: Math.round(hueco) });
  try {
    const r = await achicarVideo(f, {
      tope,
      senal: corte.signal,
      avance: (a) => {
        avances.push(a.hecho / a.total);
        if (cortarEn && a.hecho >= cortarEn) corte.abort();
      },
    });
    latido();
    const m = medidas();
    if (r === f) return { ok: true, mismo: true, ...m };
    return { ok: true, mismo: false, nombre: r.name, tipo: r.type, bytes: new Uint8Array(await r.arrayBuffer()), reproduce: await reproducir(r), ...m };
  } catch (e) {
    return { ok: false, motivo: e instanceof ErrorVideo ? e.motivo : String(e), detalle: String(e), ...medidas() };
  } finally {
    clearInterval(reloj);
  }
}

Object.assign(window, { correr });
