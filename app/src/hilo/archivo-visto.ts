// Leer un archivo para el visor: por el canal de siempre (`archivo:ver`; las imágenes raster van por `imagen:leer` con
// el `sid` del chat/worker/subagente, en esta máquina y en otra), con una caché chica. Lo usan el visor (Visor*.tsx) y las miniaturas (VerArchivo.tsx).
import { useContext, useEffect, useState } from "react";
import { svgEnImg, tipoDeArchivo, type ArchivoVisto } from "../../electron/archivo-ruta";
import { rutaImagen } from "../../electron/imagen-ruta";
import { esEnPc, esFalloImagen } from "../../electron/imagenes";
import { fuente } from "../datos/fuente";
import { MaquinaDelChat, SidDelChat } from "./maquina-chat";

/* Los ya leídos, para que volver a abrir (o repintar la línea) no los pida otra vez: pocos y chicos, un PDF pesa megas. */
const LEIDOS_MAX = 10;
export const PESO_CACHE = 3_000_000;
const leidos = new Map<string, ArchivoVisto>();
const claveVisto = (ruta: string, maquina: string | null) => (maquina ? `${maquina}\0${ruta}` : ruta);

const peso = (v: ArchivoVisto) => (v.tipo === "enPc" || v.tipo === "fallo" ? 0 : "datos" in v ? v.datos.length : v.texto.length);

export function pedirArchivoVisto(ruta: string, maquina: string | null = null, sid: string | null = null): Promise<ArchivoVisto | null> {
  const clave = claveVisto(ruta, maquina);
  if (!maquina) {
    const ya = leidos.get(clave);
    if (ya) return Promise.resolve(ya);
  }
  // En un chat remoto sólo se piden imágenes al host (`imagen:leer`, validado allá); nunca otros archivos ni el disco de acá.
  const porImagen = (): Promise<ArchivoVisto | null> =>
    fuente.imagenLocal(ruta, maquina ?? undefined, sid ?? undefined).then(
      (img) =>
        !img
          ? null
          : esEnPc(img)
            ? { tipo: "fallo", motivo: "protegida" }
            : esFalloImagen(img)
              ? { tipo: "fallo", motivo: img.motivo }
              : { tipo: "imagen", mime: img.tipo, datos: img.datos },
      () => null,
    );
  const imagen = tipoDeArchivo(ruta).tipo === "imagen";
  const raster = imagen && !!rutaImagen(ruta);
  const prom: Promise<ArchivoVisto | null> = maquina
    ? imagen
      ? porImagen()
      : Promise.resolve(null)
    : raster
      ? porImagen()
      : fuente
          .archivoVisto(ruta, sid ?? undefined)
          .catch(() => null)
          .then(svgEnImg)
          .then(async (v) => (imagen && (!v || v.tipo === "enPc") ? ((await porImagen()) ?? v) : v));
  return prom.then((v) => {
    if (v && v.tipo !== "enPc" && v.tipo !== "fallo" && peso(v) <= PESO_CACHE) {
      if (leidos.size >= LEIDOS_MAX) leidos.delete(leidos.keys().next().value!);
      leidos.set(clave, v);
    } else if (!v && maquina) {
      leidos.delete(clave);
    }
    return v;
  });
}

/* El archivo de `ruta` (`undefined` mientras se lee; `null` si ya no está), sólo cuando `activo`. */
export function useArchivoVisto(ruta: string, activo: boolean): ArchivoVisto | null | undefined {
  const maquina = useContext(MaquinaDelChat);
  const sid = useContext(SidDelChat);
  const clave = claveVisto(ruta, maquina);
  const bloqueadoRemoto = !!maquina && tipoDeArchivo(ruta).tipo !== "imagen";
  // Guarda de qué ruta y máquina es lo leído: al pasar a otra imagen no se ve, ni un cuadro, la anterior.
  const [s, setS] = useState<{ clave: string; v: ArchivoVisto | null | undefined }>(() => ({
    clave,
    v: !activo ? undefined : bloqueadoRemoto ? null : leidos.get(clave),
  }));
  useEffect(() => {
    if (!activo) return;
    if (bloqueadoRemoto) return void setS({ clave, v: null });
    let vigente = true;
    setS({ clave, v: leidos.get(clave) });
    void pedirArchivoVisto(ruta, maquina, sid).then((x) => vigente && setS({ clave, v: x }));
    return () => {
      vigente = false;
    };
  }, [ruta, maquina, sid, clave, activo, bloqueadoRemoto]);
  if (bloqueadoRemoto) return activo ? null : undefined;
  return s.clave === clave ? s.v : activo ? leidos.get(clave) : undefined;
}
