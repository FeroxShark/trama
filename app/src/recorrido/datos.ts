// El Recorrido con los chats de verdad: qué pasos hay con lo que la ventana ya sabe (la lista de líderes) y, sólo con la pantalla
// abierta, el detalle del paso que se ve y del siguiente (su último mensaje, sus fotos y lo que pregunta). Contestar y pedir van por
// los mismos caminos que la caja del chat: el permiso de la pregunta, el tablero o la cola del líder.
import { imagenesDe } from "../../electron/imagenes-nombradas";
import { rutaImagen } from "../../electron/imagen-ruta";
import { armarAviso } from "../datos/avisar";
import { fuente } from "../datos/fuente";
import { fuenteTablero } from "../datos/fuenteTablero";
import type { Lider } from "../datos/contrato";
import type { Foto } from "../datos/tablero";
import { urlDe } from "../hilo/adjuntos";
import { effortPara } from "../hilo/elegir";
import { effortsLeidos } from "../hilo/efforts";
import { pedirImagen } from "../hilo/Imagenes";
import { MODELO_DEFAULT, modeloDe } from "../hilo/opciones";
import { modeloDeInicio } from "../datos/iniciar";
import { esEnPc, esFalloImagen } from "../../electron/imagenes";
import { abiertasDelChat, resultadoRespuestas, tandasPendientes, tocadaDe, type Tarjeta } from "../hilo/preguntas-logica";
import { preguntasDelChat, refsDelChat } from "../hilo/tablero-dejado";
import { turnos } from "../hilo/turnos";
import { contestarPregunta } from "../hilo/vivo";
import { t } from "../i18n";
import { estadoRecorrido } from "./control";
import { textoDe } from "./frase";
import { armarPasos, esNuevo, type Paso, type Recorrido, type Ultimo } from "./pasos";

/** Cuántos mensajes se piden de cada chat: el último que dijo y lo justo para ver lo que dejó en el tablero. */
const MENSAJES = 8;
const FOTOS_MAX = 2;

export type Detalle = {
  ultimo: Ultimo;
  preguntas: Tarjeta[];
  /** La tanda que espera en el chat (`AskUserQuestion`), si hay. */
  tanda: { id: string; tool_use_id: string | null } | null;
  /** Por qué desde acá no se contesta (se abre el chat); `null`: se contesta. */
  soloAbrir: string | null;
  /** ruta de foto → `src`. */
  fotos: ReadonlyMap<string, string>;
};

/** Desde acá no se le escribe: en una terminal se lee nomás, y uno que murió hay que retomarlo. */
export const noSeEscribe = (l: Lider): string | null => (l.caido ? t("recorrido.soloAbrir.caido") : l.origen !== "app" ? t("recorrido.soloAbrir.terminal") : null);

async function srcDe(ruta: string, l: Lider): Promise<string | null> {
  const img = await pedirImagen(ruta, l.maquina ?? null, l.id);
  return img && !esEnPc(img) && !esFalloImagen(img) ? urlDe(img) : null;
}

/** El detalle de un chat: su última página (no el transcript entero) y lo que tiene preguntado. */
export async function detalleDe(l: Lider): Promise<Detalle> {
  const app = l.origen === "app" && !l.caido;
  const [conv, pendientes] = await Promise.all([
    fuente.liderConversacion(l.id, null, { n: MENSAJES, parcial: true }),
    app ? fuente.liderPendientes(l.id) : Promise.resolve([]),
  ]);
  const mensajes = conv.mensajes;
  const dicho = [...mensajes].reverse().find((m) => m.rol === "assistant" && m.texto.trim() && !m.meta);
  const fotos = new Map<string, string>();
  const lista: Foto[] = [];
  const poner = (ruta: string, src: string | null) => {
    if (!src || fotos.has(ruta) || lista.length >= FOTOS_MAX) return;
    fotos.set(ruta, src);
    lista.push({ ruta, ancho: 0, alto: 0 });
  };
  if (dicho) {
    for (const u of imagenesDe(dicho.texto).slice(0, FOTOS_MAX)) {
      const ruta = rutaImagen(u)?.ruta;
      if (ruta) poner(ruta, await srcDe(ruta, l));
    }
    const adjuntas = (dicho as { imagenes?: { tipo: string; datos: string }[] }).imagenes ?? [];
    adjuntas.forEach((i, n) => i.datos && poner(`mensaje:${l.id}:${dicho.i}:${n}`, urlDe(i)));
  }

  const tandas = tandasPendientes(pendientes);
  const refs = refsDelChat(turnos(mensajes, conv.transcript));
  const tablero = app && refs.length ? await fuenteTablero.leer().catch(() => null) : null;
  const preguntas = app ? abiertasDelChat(tandas, preguntasDelChat(refs, tablero)) : [];
  // La foto de la pregunta y las de sus opciones (las del tablero): se leen con las del mensaje.
  if (preguntas[0]?.foto) {
    const src = await srcDe(preguntas[0].foto.ruta, l);
    if (src) fotos.set(preguntas[0].foto.ruta, src);
  }
  for (const o of preguntas[0]?.opciones ?? []) {
    if (!o.foto) continue;
    const src = await srcDe(o.foto.ruta, l);
    if (src) fotos.set(o.foto.ruta, src);
  }
  const primera = preguntas[0];
  const tanda = primera?.origen === "modelo" ? (tandas.find((x) => x.id === primera.pedido) ?? null) : null;
  // Un permiso de herramienta o un plan no se deciden a ciegas: se ven en el chat.
  const permiso = pendientes.some((p) => !p.preguntas?.length);
  const soloAbrir =
    noSeEscribe(l) ??
    (tanda && tanda.preguntas.length > 1 ? t("recorrido.soloAbrir.varias", { n: tanda.preguntas.length }) : permiso && !primera ? t("recorrido.permiso") : null);
  return { ultimo: { frase: textoDe(dicho?.texto ?? ""), fotos: lista }, preguntas, tanda, soloAbrir, fotos };
}

/** ¿Es nuevo para este dispositivo? Lo que pasó después de lo último que se vio de ese chat. */
export function pasosDe(lideres: readonly Lider[], detalles: ReadonlyMap<string, Detalle>, vistos: Readonly<Record<string, number>>, enSesion: ReadonlySet<string>, ahora: number, desde = estadoRecorrido().desde): Recorrido {
  const preguntas: Record<string, readonly Tarjeta[]> = {};
  const ultimos: Record<string, Ultimo> = {};
  for (const [id, d] of detalles) {
    preguntas[id] = d.preguntas;
    ultimos[id] = d.ultimo;
  }
  const r = armarPasos({ lideres, preguntas, ultimos, vistoHasta: 0, ahora });
  return { pasos: r.pasos.filter((p) => enSesion.has(p.id) || esNuevo(p, vistos, desde)), siguen: r.siguen };
}

const eleccion = (l: Lider) => {
  const m = modeloDeInicio(null, l, MODELO_DEFAULT, modeloDe);
  return { modelo: m.modelo, effort: m.effort ?? effortPara(m.modelo, effortsLeidos() ?? {}) };
};

/** Un mensaje a un chat abierto: por su cola, como la caja (a mitad de un turno espera; libre sale ya). */
export async function mandarAlChat(l: Lider, texto: string, imagenes?: { tipo: string; datos: string }[]): Promise<void> {
  await fuente.liderEncolar(l.id, { texto, ...eleccion(l), ...(imagenes?.length ? { imagenes } : {}) });
}

/** La respuesta de un paso: a la pregunta que espera (permiso o tablero) o, sin ninguna, como mensaje. Rechaza si no salió. */
export async function responder(l: Lider, d: Detalle, paso: Paso, texto: string): Promise<void> {
  const q = d.preguntas[0];
  if (q?.origen === "modelo" && d.tanda && q.q !== undefined) {
    const answers = { [q.pregunta]: texto };
    await fuente.liderPermiso(l.id, d.tanda.id, true, undefined, answers);
    contestarPregunta(l.id, d.tanda.id, d.tanda.tool_use_id, { texto: resultadoRespuestas(answers), error: false });
    return;
  }
  if (q?.item) {
    const o = q.opciones.find((x) => x.etiqueta === texto) ?? null;
    const tocada = tocadaDe(q.item, o, o ? undefined : texto);
    if (tocada) {
      await fuenteTablero.responder(q.item.id, tocada.cli.tipo === "pregunta" ? { ...tocada.cli, siAbierta: true as const } : tocada.cli);
      return mandarAlChat(l, armarAviso(q.item.item.proyecto, tocada));
    }
  }
  // La pregunta se sabía y ya no se puede armar la respuesta: mejor decirlo que mandarlo por otro lado.
  if (paso.pregunta && !q) throw new Error(t("recorrido.yaNoEspera"));
  return mandarAlChat(l, texto);
}

export const modeloNuevo = () => {
  const { modelo } = modeloDeInicio(null, null, MODELO_DEFAULT, modeloDe);
  return { modelo, effort: effortPara(modelo, effortsLeidos() ?? {}) };
};
