// La cuenta del dibujo del equipo (Ajustes > Modelos), sin React: qué modelo se ve en cada tarjeta y por qué, cómo se agrupan
// los modelos del elegidor, qué muestra «Probar sin gastar» y qué se manda al guardar las reglas. Lo prueba tests/equipo-logica.test.ts.
import type { CuandoOrq, EstiloOrq, ModoOrq } from "../../../electron/modelos-tipos";
import { efectivoBorrador, esAutomatico, ponerEstiloOrq, liderEfectivo, TIPOS, type Borrador, type Eleccion, type Modelo, type Tipo } from "../modelos-borrador";
import type { EfectivoPa } from "../../../electron/modelos-config";
import { soltarModeloTarea, type CambioReglas, type ReglaLider } from "./contrato";

/** Las cuatro tareas que se ven siempre; el resto entra con «Agregar otra tarea». */
export const TAREAS_PRINCIPALES: readonly Tipo[] = ["codigo-acotado", "diseno", "lectura", "debug"];
export const OTRAS_TAREAS: readonly Tipo[] = ["codigo-multi", "frontend", "mecanico", "default"];

type Marcada = Eleccion & { fijo?: boolean };

/** ¿El modelo de esa tarea lo eligió la persona? En automático sólo cuentan las elecciones con la marca `fijo` (las viejas duermen). */
export function elegidaPorVos(b: Borrador, tipo: Tipo): boolean {
  const w = b.workers[tipo] as Marcada | undefined;
  return !!w && (!esAutomatico(b) || w.fijo === true);
}

/** Las principales, las que la persona eligió (nunca quedan escondidas) y las que agregó a mano, en orden fijo. */
export function tareasVisibles(b: Borrador, agregadas: readonly Tipo[]): Tipo[] {
  return [...TAREAS_PRINCIPALES, ...OTRAS_TAREAS.filter((t) => agregadas.includes(t) || elegidaPorVos(b, t))];
}

export type Origen = "vos" | "trama" | "demas";
export type EnTarjeta = { eleccion: Eleccion; origen: Origen; motivo: string };
/** Lo que dice `pa` (si ya contestó) y con qué contexto leerlo. */
export type Hoy = { ef: EfectivoPa | null; soloGemini: boolean; sinCambios: boolean };

/** Con qué correría la tarea si la persona no eligiera nada. */
export function hoyUsaria(b: Borrador, tipo: Tipo, h: Hoy): { eleccion: Eleccion; motivo: string } {
  const sin = soltarModeloTarea(b, tipo);
  if (esAutomatico(b)) {
    const r = h.ef?.reparto?.[tipo];
    if (r) return { eleccion: { modelo: r.modelo, ...(r.effort ? { effort: r.effort } : {}) }, motivo: r.motivo };
  } else if (h.sinCambios && !b.workers[tipo]) {
    const w = h.ef?.workers[tipo];
    if (w) return { eleccion: w, motivo: "" };
  }
  return { eleccion: efectivoBorrador(sin, tipo, h.soloGemini), motivo: "" };
}

export function modeloDeTarea(b: Borrador, tipo: Tipo, h: Hoy): EnTarjeta {
  if (elegidaPorVos(b, tipo)) return { eleccion: b.workers[tipo]!, origen: "vos", motivo: "" };
  // En fijo, una tarea sin modelo propio usa el de «Todo lo demás» si la persona puso uno.
  const demas = !esAutomatico(b) && tipo !== "default" && b.workers.default !== undefined;
  return { ...hoyUsaria(b, tipo, h), origen: demas ? "demas" : "trama" };
}

export function modeloDelChat(b: Borrador, h: Hoy): { eleccion: Eleccion; origen: Origen } {
  if (b.lider) return { eleccion: b.lider, origen: "vos" };
  return { eleccion: (h.sinCambios && h.ef?.lider) || liderEfectivo(b), origen: "trama" };
}

// --- Las formas de trabajo -------------------------------------------------------------------------

/**
 * Elegir una forma: cuándo y cuántos reparte (el estilo) y con qué perfil de reparto corren los ayudantes. «Equipo completo» va con
 * `rendimiento`; las otras dos, con `equilibrado`. `ahorro` y `agresivo` son una elección de la persona y no se tocan, igual que los
 * modelos que eligió a mano.
 */
export function ponerForma(b: Borrador, estilo: EstiloOrq): Borrador {
  const n = ponerEstiloOrq(b, estilo);
  const actual = n.perfil ?? "equilibrado";
  if (estilo === "equipo") return actual === "equilibrado" ? { ...n, perfil: "rendimiento" } : n;
  if (actual !== "rendimiento") return n;
  const { perfil: _, ...resto } = n;
  return resto as Borrador;
}

// --- El elegidor -----------------------------------------------------------------------------------

/** Gemini, `agy` y Grok llevan el esfuerzo pegado al id; Claude y los locales no. */
export function partirEsfuerzo(id: string): { base: string; effort: string | null } {
  const m = /^((?:gemini-|agy:|grok:).+?)-(low|medium|high|xhigh)$/.exec(id);
  return m ? { base: m[1]!, effort: m[2]! } : { base: id, effort: null };
}

export type Familia = { base: string; modelo: Modelo; /** esfuerzo → id, sólo en los que lo llevan en el id */ ids: Record<string, string> };

/** Un renglón por modelo: las variantes de esfuerzo se juntan y el esfuerzo se elige abajo. */
export function agrupar(modelos: readonly Modelo[]): Familia[] {
  const por = new Map<string, Familia>();
  for (const m of modelos) {
    const { base, effort } = partirEsfuerzo(m.id);
    const f = por.get(base) ?? { base, modelo: m, ids: {} };
    if (effort) f.ids[effort] = m.id;
    por.set(base, f);
  }
  return [...por.values()];
}

/** El id que toca al elegir una familia: conserva el esfuerzo de antes si lo tiene; si no, `high`, `medium` o el primero. */
export function idDeFamilia(f: Familia, effortAntes: string | null | undefined): string {
  return f.ids[effortAntes ?? ""] ?? f.ids.high ?? f.ids.medium ?? Object.values(f.ids)[0] ?? f.modelo.id;
}

/** El nombre sin el esfuerzo ni el «(por Google)»: la empresa va aparte. */
export const soloNombre = (nombre: string): string => nombre.split(" · ")[0]!.replace(/\s*\((por|via) Google\)$/, "");

// --- Probar sin gastar -----------------------------------------------------------------------------

export type ParteEjemplo = { id: string; tipo: Tipo; grande: boolean };
/** Tres pedidos fijos y las partes que tendrían. `grande: false`: es un cambio chico. */
export const EJEMPLOS: readonly { id: "carrito" | "boton" | "lista"; partes: ParteEjemplo[] }[] = [
  { id: "carrito", partes: [{ id: "pantalla", tipo: "diseno", grande: true }, { id: "codigo", tipo: "codigo-acotado", grande: true }, { id: "probar", tipo: "debug", grande: true }] },
  { id: "boton", partes: [{ id: "texto", tipo: "mecanico", grande: false }] },
  { id: "lista", partes: [{ id: "leer", tipo: "lectura", grande: true }, { id: "falla", tipo: "debug", grande: true }] },
];

/** `chat`: lo haría el chat; `reparte`: cada parte va a su ayudante; `pedido`: reparte sólo si se lo piden; `propia` y `regla`: no se puede saber. */
export type Ensayo = "chat" | "reparte" | "pedido" | "propia" | "regla";
export function ensayo(o: { modo: ModoOrq; estilo: EstiloOrq; cuando: CuandoOrq }, partes: readonly ParteEjemplo[]): Ensayo {
  if (o.modo === "propia") return "propia";
  if (o.modo === "ninguna" || o.estilo === "solo") return "chat";
  if (o.cuando === "pedido") return "pedido";
  if (o.cuando === "texto") return "regla";
  return o.cuando === "grande" && partes.every((p) => !p.grande) ? "chat" : "reparte";
}

// --- Reglas ----------------------------------------------------------------------------------------

/** La que se prende y apaga en modelos.json (`avances_vivo`), no en las reglas. */
export const REGLA_AVANCES = "avances";

/** Lo que hay que mandar para que lo guardado quede como lo editado; `null` si no cambió nada. */
export function cambioDeReglas(antes: readonly ReglaLider[], ahora: readonly ReglaLider[]): CambioReglas | null {
  const fabrica: NonNullable<CambioReglas["fabrica"]> = {};
  for (const r of ahora) {
    if (r.mia) continue;
    const a = antes.find((x) => x.id === r.id);
    if (!a) continue;
    const x: { activa?: boolean; texto?: string | null } = {};
    if (r.id !== REGLA_AVANCES && a.activa !== r.activa) x.activa = r.activa;
    if (a.texto !== r.texto) x.texto = r.texto === r.textoFabrica ? null : r.texto;
    if (Object.keys(x).length) fabrica[r.id] = x;
  }
  const mias = (l: readonly ReglaLider[]) => l.filter((r) => r.mia).map((r) => ({ id: r.id, titulo: r.titulo ?? "", texto: r.texto, activa: r.activa }));
  const cambiaron = JSON.stringify(mias(antes)) !== JSON.stringify(mias(ahora));
  if (!Object.keys(fabrica).length && !cambiaron) return null;
  return { ...(Object.keys(fabrica).length ? { fabrica } : {}), ...(cambiaron ? { mias: mias(ahora) } : {}) };
}

export { TIPOS };
