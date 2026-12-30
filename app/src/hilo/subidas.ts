// La cola de lo que se sube desde la caja de un chat, aparte de la vista (Adjuntar.tsx la dibuja): la usan el clip y lo compartido desde
// otra app. Con copia en IndexedDB (datos/sin-mandar.ts): lo que una recarga agarra a medio subir vuelve con «Reintentar».
import { ARCHIVO_MAX, IMAGENES_MAX, type Imagen } from "../../electron/imagenes";
import { fuente } from "../datos/fuente";
import { motivoVideo } from "../datos/achicar-video-tipos";
import { copiasDeSubidas } from "../datos/sin-mandar";
import { t } from "../i18n";
import { mensaje } from "../puente";
import { colaDeSubidas, type Fallo, type Tarea } from "./adjuntar-logica";
import { agregarAdjuntos, ErrorAdjunto, leerAdjuntos, origenesDe, prepararAdjunto, type Archivo } from "./adjuntos";
import { leerBorrador, llenarBorrador } from "./borradores";
import { esClaveDeSalida } from "./salida";

export const subidas = colaDeSubidas(undefined, copiasDeSubidas);

/** Por qué no se pudo adjuntar, para la caja y el editor. */
const VIDEO = { "sin-soporte": "adjunto.videoSinSoporte", largo: "adjunto.videoLargo", roto: "adjunto.videoRoto", cortado: "adjunto.videoCortado" } as const;

export const explicarAdjunto = (e: unknown): Fallo => {
  const video = motivoVideo(e);
  if (video) return { motivo: t(VIDEO[video]), reintentable: video === "cortado" };
  return !(e instanceof ErrorAdjunto)
    ? { motivo: mensaje(e), reintentable: true }
    : e.heic
      ? { motivo: t("adjunto.heic"), reintentable: false }
      : e.grande
        ? { motivo: t("adjunto.grande", { v: e.grande, n: ARCHIVO_MAX / 1024 / 1024 }), reintentable: false }
        : { motivo: t("adjunto.leer"), reintentable: true };
};

/** Subir a la caja de un chat (`clave`), en su máquina. */
export const tareaDeCaja = (clave: string, maquina?: string): Tarea<Imagen | Archivo> => ({
  preparar: (f, control) => prepararAdjunto(f, (n, d) => fuente.liderArchivo(n, d, maquina, control), control).then((a) => ({ ...a, origen: f })),
  adjuntas: () => origenesDe(leerAdjuntos(clave)),
  entregar: (listos) => {
    if (agregarAdjuntos(clave, listos)) llenarBorrador(clave, leerBorrador(clave).texto, t("adjunto.muchas", { n: IMAGENES_MAX }));
  },
  explicar: explicarAdjunto,
});

/** Al abrir la página: lo que quedó a medio subir vuelve a su caja. */
export async function restaurarSubidas(): Promise<void> {
  // Lo de un mensaje ya mandado vuelve con su mensaje (salida-app.ts), no a la caja.
  for (const c of (await copiasDeSubidas.quedadas()).filter((c) => !esClaveDeSalida(c.clave)).sort((a, b) => a.ts - b.ts))
    subidas.restaurar(c.clave, new File([c.datos], c.como ?? c.nombre, { type: c.tipo }), c.id, t(c.perdida ? "adjunto.videoSinCopia" : "adjuntar.quedo"), tareaDeCaja(c.clave, c.maquina), !c.perdida);
}
