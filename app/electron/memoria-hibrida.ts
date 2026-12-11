// Búsqueda híbrida de la memoria buscable (pedazo 1): rama léxica (FTS5 BM25) + rama semántica (coseno) fusionadas con RRF.
// Sin embedder disponible (o si falla) responde sólo por palabras con modo "palabras". Lo puro vive acá; el almacén en memoria-almacen.ts.
import { AlmacenMemoria, PISO_COSENO, type AciertoFragmento, type FiltrosMemoria } from "./memoria-almacen.ts";

export const K_RRF = 60;
export const TOPE_CANDIDATOS = 40;
/** Si el AND devuelve menos de estas filas, se reintenta con OR. */
export const MIN_FILAS_AND = 5;
export const MAX_POR_DOCUMENTO = 2;
export const LARGO_FRAGMENTO = 400;

export type OrigenHit = "hibrido" | "palabras" | "semantico";

export interface ResultadoMemoria {
  fuente: AciertoFragmento["fuente"];
  clave: string;
  titulo: string;
  ruta: string;
  linea_inicio: number;
  linea_fin: number;
  proyecto: string;
  /** mtime del archivo, epoch ms. */
  fecha: number;
  fragmento: string;
  puntaje: number;
  origen: OrigenHit;
}

export interface RespuestaMemoria {
  modo: "hibrido" | "palabras";
  resultados: ResultadoMemoria[];
}

export type Embedder = (consulta: string) => Promise<Float32Array | number[] | null>;

/** RRF: suma 1/(k + rango) por cada lista en la que aparece el id (rango desde 1). */
export function fusionarRRF(listas: { id: number }[][], k = K_RRF): Map<number, number> {
  const puntajes = new Map<number, number>();
  for (const lista of listas) {
    lista.forEach((item, i) => {
      puntajes.set(item.id, (puntajes.get(item.id) ?? 0) + 1 / (k + i + 1));
    });
  }
  return puntajes;
}

/** Colapsa espacios y corta a `largo` caracteres con «…» al final (en límite de palabra si se puede). */
export function recortar(texto: string, largo = LARGO_FRAGMENTO): string {
  const limpio = texto.replace(/\s+/g, " ").trim();
  if (limpio.length <= largo) return limpio;
  const corte = limpio.slice(0, largo);
  const espacio = corte.lastIndexOf(" ");
  return `${(espacio > largo * 0.6 ? corte.slice(0, espacio) : corte).trimEnd()}…`;
}

export async function buscarHibrido(
  almacen: AlmacenMemoria,
  consulta: string,
  opciones: { filtros?: FiltrosMemoria; limite?: number; embedder?: Embedder } = {},
): Promise<RespuestaMemoria> {
  const filtros = opciones.filtros ?? {};
  const limite = opciones.limite ?? 8;

  let lexico = almacen.buscarLexico(consulta, { ...filtros, limite: TOPE_CANDIDATOS }, "and");
  if (lexico.length < MIN_FILAS_AND) {
    const or = almacen.buscarLexico(consulta, { ...filtros, limite: TOPE_CANDIDATOS }, "or");
    if (or.length > lexico.length) lexico = or;
  }

  let vectorial: AciertoFragmento[] | null = null;
  if (opciones.embedder) {
    try {
      const v = await opciones.embedder(consulta);
      if (v) vectorial = almacen.buscarVectorial(v, { ...filtros, limite: TOPE_CANDIDATOS }, PISO_COSENO);
    } catch {
      vectorial = null; // servidor caído: degrada a palabras sin romper la búsqueda
    }
  }

  if (vectorial === null) {
    const resultados = lexico.map((h) => aResultado(h, "palabras", h.puntaje));
    return { modo: "palabras", resultados: porDocumento(resultados).slice(0, limite) };
  }

  const fusion = fusionarRRF([lexico, vectorial].map((l) => l.map((h) => ({ id: h.fragmento_id }))));
  const vistos = new Map<number, AciertoFragmento>();
  for (const h of [...lexico, ...vectorial]) if (!vistos.has(h.fragmento_id)) vistos.set(h.fragmento_id, h);
  const enLexico = new Set(lexico.map((h) => h.fragmento_id));
  const enVectorial = new Set(vectorial.map((h) => h.fragmento_id));

  const resultados = [...fusion.entries()]
    .map(([id, puntaje]) => {
      const h = vistos.get(id)!;
      const origen: OrigenHit = enLexico.has(id) && enVectorial.has(id) ? "hibrido" : enLexico.has(id) ? "palabras" : "semantico";
      return aResultado(h, origen, puntaje);
    })
    .sort((a, b) => b.puntaje - a.puntaje || desempateReciente(a, b));
  return { modo: "hibrido", resultados: porDocumento(resultados).slice(0, limite) };
}

/** Desempate suave por recencia, sólo entre hilos y tablero (empates exactos de RRF). */
function desempateReciente(a: ResultadoMemoria, b: ResultadoMemoria): number {
  const reciente = (r: ResultadoMemoria) => r.fuente === "hilo" || r.fuente === "tablero";
  return reciente(a) && reciente(b) ? b.fecha - a.fecha : 0;
}

/** Deja a lo sumo MAX_POR_DOCUMENTO fragmentos por documento, respetando el orden recibido. */
function porDocumento(resultados: ResultadoMemoria[]): ResultadoMemoria[] {
  const cuenta = new Map<string, number>();
  return resultados.filter((r) => {
    const n = cuenta.get(r.clave) ?? 0;
    if (n >= MAX_POR_DOCUMENTO) return false;
    cuenta.set(r.clave, n + 1);
    return true;
  });
}

function aResultado(h: AciertoFragmento, origen: OrigenHit, puntaje: number): ResultadoMemoria {
  return {
    fuente: h.fuente,
    clave: h.clave,
    titulo: h.titulo,
    ruta: h.ruta,
    linea_inicio: h.linea_inicio,
    linea_fin: h.linea_fin,
    proyecto: h.proyecto,
    fecha: h.mtime_ms,
    fragmento: recortar(h.texto),
    puntaje,
    origen,
  };
}
