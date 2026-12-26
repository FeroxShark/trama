// Editar un mensaje ya mandado: se sigue desde el de antes con el texto nuevo (las rutas de archivos que traía se conservan).
// El editor ya se cerró: si no sale, lo escrito y sus adjuntos pasan a la caja, sin pisar lo que haya. Lo prueba tests/nada-callado.test.ts.
import type { Imagen } from "../../electron/imagenes";
import { agregarAdjuntos, archivosDe, imagenesDe, leerAdjuntos, restaurarImagenes, textoConArchivos, type Adjunto } from "./adjuntos";
import { leerBorrador, llenarBorrador } from "./borradores";
import { unir } from "./envios-borrador";

/** Lo que no salió vuelve a la caja. */
function aLaCaja(clave: string, texto: string, adjuntos: readonly Adjunto[], error: string) {
  const fotos = new Set(imagenesDe(leerAdjuntos(clave)).map((i) => i.datos));
  restaurarImagenes(clave, imagenesDe(adjuntos).filter((i) => !fotos.has(i.datos)));
  const rutas = new Set(archivosDe(leerAdjuntos(clave)).map((a) => a.ruta));
  agregarAdjuntos(clave, archivosDe(adjuntos).filter((a) => !rutas.has(a.ruta)));
  llenarBorrador(clave, unir(leerBorrador(clave).texto, texto), error);
}

export type PuntoEdicion = { previo?: string | null; antes: number; previa?: boolean };

export function editarPedido(
  x: { punto?: PuntoEdicion | null },
  nuevo: string,
  adjuntos: readonly Adjunto[],
  d: {
    clave: string;
    linea: (ruta: string) => string;
    rebobinar: (uuid: string, n: number, t: string, imagenes: Imagen[] | undefined, alFallar: ((msg: string) => void) | undefined, previa?: boolean) => void;
  },
): void {
  if (!x.punto?.previo) return;
  const imgs = imagenesDe(adjuntos);
  const t = textoConArchivos(nuevo.trim(), archivosDe(adjuntos), d.linea);
  d.rebobinar(x.punto.previo, x.punto.antes, t, imgs.length ? imgs : undefined, (msg) => aLaCaja(d.clave, nuevo.trim(), adjuntos, msg), x.punto.previa);
}
