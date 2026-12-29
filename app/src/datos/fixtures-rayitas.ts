// Un chat inventado de 3000 mensajes (unos 20 MB de transcript) con la red frenada, del que la vista sólo leyó la cola: para probar la barra
// de las rayitas donde más cuesta (`HILOS_VARIANTE=rayitas-3000`, scripts/prueba-rayitas-celu.mjs).
import { decisionesDeMensajes, marcasDeMensajes } from "../../electron/marcas-chat.ts";
import type { Mensaje, RespuestaHilo } from "./contrato";

const CICLOS = 750;
/** Lo que la cola deja afuera sin contar: los números de la vista van corridos en esto. */
const COLA = 2849;
/** Red de celular con poca señal: lo que tarda la vuelta (ms) y lo que baja por ms (KB). */
const VUELTA = 400;
const KB_MS = 0.05;
/** Lo que pesa comprimido, medido con un transcript de 20 MB: cada mensaje de una página y cada marca (KB). */
const KB_MENSAJE = 0.24;
const KB_MARCA = 0.052;

const TEMAS = ["la barra del chat", "el catálogo de invierno", "los avisos del celular", "la portada nueva", "el orden de la lista", "las fotos del local"];
const PEDIDOS = ["Fijate", "Cambiame", "Probá otra vez", "Contame cómo quedó", "Dejá más prolijo", "Sacame una foto de"];

let hecha: Mensaje[] | null = null;
function charla(): Mensaje[] {
  if (hecha) return hecha;
  const r: Mensaje[] = [];
  // Doce días: a cada ciclo le toca un rato de la mañana o de la tarde.
  const inicio = Date.now() - 12 * 86_400_000;
  const ts = (c: number, k: number) => new Date(inicio + ((c + k / 4) * 12 * 86_400_000) / CICLOS).toISOString();
  const poner = (rol: "user" | "assistant", texto: string, c: number, k: number) =>
    r.push({ i: r.length, rol, texto, herramientas: [], ts: ts(c, k), modelo: rol === "user" ? null : "claude-opus-5-6" } as Mensaje);
  for (let c = 0; c < CICLOS; c++) {
    const tema = TEMAS[c % TEMAS.length]!;
    poner("user", `Pedido ${c + 1}: ${PEDIDOS[(c * 5) % PEDIDOS.length]!.toLowerCase()} ${tema}`, c, 0);
    poner("assistant", `Miro ${tema} y te digo.`, c, 1);
    poner("assistant", `Ya vi qué pasa con ${tema}.`, c, 2);
    poner("assistant", `Listo ${tema}. ${"Quedó andando y lo probé en las dos medidas. ".repeat(1 + (c % 4) * 2)}`, c, 3);
  }
  return (hecha = r);
}

const viaje = (kb: number) => new Promise<void>((ok) => setTimeout(ok, VUELTA + kb / KB_MS));

export async function paginaLenta(sid: string, antes: number | null, opts: { n?: number; parcial?: boolean } | undefined, uuid: (i: number) => string): Promise<RespuestaHilo> {
  const c = charla();
  const cola = antes === null;
  const d = opts?.parcial ? COLA : 0;
  const hasta = cola ? c.length : Math.min(c.length, antes + d);
  const desde = Math.max(0, hasta - (opts?.n ?? 50));
  const corre = cola ? COLA : 0;
  if (!cola) await viaje((hasta - desde) * KB_MENSAJE);
  return {
    version: 1,
    id: sid,
    proyecto: "",
    transcript: "/inventado.jsonl",
    total: c.length - corre,
    desde: desde - corre,
    hasta: hasta - corre,
    ...(cola ? { parcial: true, colaInicio: 19_888_764 } : {}),
    ...(!cola && d ? { desplazamiento: d } : {}),
    mensajes: c.slice(desde, hasta).map((m) => ({ ...m, i: m.i - corre, uuid: uuid(m.i), ...(m.i > 0 ? { previo: uuid(m.i - 1) } : {}) })),
    usage: null,
    modelo: null,
    compactaciones: 0,
  };
}

export async function marcasLentas(antes: number, parcial: boolean) {
  const lista = charla();
  const d = parcial ? COLA : 0;
  const x = { antes: antes + d, limpiar: (m: Mensaje) => m, abierta: () => false };
  const mensajes = marcasDeMensajes(lista, x);
  // Leer 20 MB por primera vez le lleva al main unos 220 ms.
  await viaje(mensajes.length * KB_MARCA + 220 * KB_MS);
  return { mensajes, decisiones: decisionesDeMensajes(lista, x), ...(parcial ? { desplazamiento: d } : {}) };
}
