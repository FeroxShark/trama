// La lista del riel (tablero #2964, variante «filas y columnas»), sin React: el estado en palabras de cada proyecto, el resumen de arriba
// (Te necesita, Corriendo, Para integrar) con su cuenta y su filtro, el modo ancho o angosto que se recuerda, y las columnas de uso de
// cada motor. Pura: lo prueba `tests/riel-lista.test.ts`.
import { activo, atencionItem, claveDormidos, claveEspera, dejoRama, fin, liderNecesita, terminadosVisibles, type Arbol, type Atencion, type Carpeta, type Item, type Rama } from "./arbol.ts";
import { cerrado } from "../datos/contrato.ts";
import { vigenciaEnReposo } from "./activas.ts";
import { enMarcha } from "./riel-logica.ts";
import { estadoAnillo, MARGEN_MARCA_S, type LimiteRiel, type NivelAnillo, type VentanaRiel } from "./cupos-riel-logica.ts";
import type { FilaSusc } from "../datos/cuentas.ts";

// --- El modo del riel ---

export type ModoRiel = "ancho" | "angosto";
export const CLAVE_MODO = "trama:riel:modo";

type Caja = Pick<Storage, "getItem" | "setItem">;
const caja = (): Caja | null => (typeof localStorage === "undefined" ? null : localStorage);

/** El modo guardado; sin nada (o con cualquier otra cosa, o sin poder leer), ancho: es el que eligió el dueño. */
export function leerModo(de: Caja | null = caja()): ModoRiel {
  try {
    return de?.getItem(CLAVE_MODO) === "angosto" ? "angosto" : "ancho";
  } catch {
    return "ancho";
  }
}

export function guardarModo(modo: ModoRiel, en: Caja | null = caja()): void {
  try {
    en?.setItem(CLAVE_MODO, modo);
  } catch {
    // Sin lugar para escribir: el modo vale hasta cerrar.
  }
}

/**
 * El modo en que se ve. `angosto` (celular): siempre angosto. `justo` (no entran riel ancho y lista de chats): angosto, salvo que
 * se lo haya agrandado a mano; eso no toca lo guardado, que vuelve a mandar cuando hay lugar.
 */
export const modoVisto = (guardado: ModoRiel, v: { angosto: boolean; justo: boolean; agrandado: boolean }): ModoRiel =>
  v.angosto ? "angosto" : v.justo ? (v.agrandado ? "ancho" : "angosto") : guardado;

// --- Para integrar ---

const ramasDe = (c: Carpeta): Rama[] => [...c.ramas, ...c.espera, ...c.dormidos];
const itemsDe = (r: Rama): Item[] => [...r.vivas, ...r.viejas];

/**
 * Los workers cuya rama espera que alguien la integre, uno por rama (la última corrida que la usó): una rama que ya cerró alguna corrida
 * (integrada, descartada) o en la que sigue trabajando otra no cuenta.
 */
export function paraIntegrar(carpetas: readonly Carpeta[], cerrados: readonly Item[] = []): Set<string> {
  const porRama = new Map<string, Item[]>();
  for (const it of [...carpetas.flatMap((c) => ramasDe(c).flatMap(itemsDe)), ...cerrados]) {
    if (!it.h.rama) continue;
    const clave = `${it.h.proyecto}\n${it.h.rama}`;
    porRama.set(clave, [...(porRama.get(clave) ?? []), it]);
  }
  const out = new Set<string>();
  for (const de of porRama.values()) {
    if (de.some((it) => activo(it) || cerrado(it.estado))) continue;
    const ultima = de.reduce((a, b) => (b.h.inicio > a.h.inicio ? b : a));
    if (dejoRama(ultima)) out.add(ultima.h.id);
  }
  return out;
}

// --- El resumen de arriba y su filtro ---

export type Resumen = "necesita" | "corriendo" | "integrar";
export const RESUMENES: readonly Resumen[] = ["necesita", "corriendo", "integrar"];

/** Lo que se le pasa a `contarResumen` y `filtrarResumen` de cada vuelta. */
export type Contexto = { resueltos?: ReadonlySet<string>; integrar: ReadonlySet<string> };

/**
 * Cuántos hay de cada cosa, contando hilos (líderes y workers): «Te necesita» es lo que falló, lo que se cortó y lo que espera una respuesta
 * (un chat que terminó no suma),
 * «Corriendo» lo que trabaja ahora y «Para integrar» las ramas que quedaron.
 */
export function contarResumen(carpetas: readonly Carpeta[], { resueltos, integrar }: Contexto): Record<Resumen, number> {
  let necesita = 0;
  let corriendo = 0;
  for (const c of carpetas) {
    corriendo += enMarcha(c);
    for (const r of ramasDe(c)) {
      if (r.lider && liderNecesita(r.lider)) necesita++;
      necesita += itemsDe(r).filter((it) => atencionItem(it, resueltos)).length;
    }
  }
  return { necesita, corriendo, integrar: integrar.size };
}

/** El filtro del resumen que vale: el puesto, mientras le quede algo; en 0 no filtra (y la barra lo suelta, para que no vuelva solo). */
export const verDe = (filtro: Resumen | null, cuentas: Record<Resumen, number>): Resumen | null => (filtro && cuentas[filtro] > 0 ? filtro : null);

/** Los pliegues de lo quieto de una carpeta (en espera y dormidos). */
const QUIETOS = [claveEspera(""), claveDormidos("")];

/**
 * ¿Se ve abierto? Una clave con ":" es un pliegue; sin ":", una carpeta. Buscando se abre todo. Filtrando por el resumen se abren las
 * carpetas y lo quieto (lo que la cuenta suma tiene que verse entero); filtrando por un proyecto, el suyo.
 */
export function estaDesplegada(
  clave: string,
  v: { buscando: boolean; filtrando: boolean; filtroProy: string | null; colapsados: ReadonlySet<string>; pliegues: ReadonlySet<string> },
): boolean {
  if (v.buscando) return true;
  if (clave.includes(":")) return v.pliegues.has(clave) || (v.filtrando && QUIETOS.some((p) => clave.startsWith(p)));
  return v.filtrando || clave === v.filtroProy || !v.colapsados.has(clave);
}

const liderCorre = (r: Rama) => !!r.lider && !r.lider.caido && (r.lider.ocupado || (r.lider.subagentes ?? 0) > 0);

/**
 * La lista filtrada por el resumen: queda el líder sólo si él cumple o trae algo que cumple, y de sus workers sólo ésos, a la vista
 * (también los terminados, que si no, no se listan). Sin proyectos vacíos ni «Cerrados».
 */
export function filtrarResumen(a: Arbol, ver: Resumen | null, { resueltos, integrar }: Contexto): Arbol {
  if (!ver) return a;
  const cumple = (it: Item) =>
    ver === "necesita" ? !!atencionItem(it, resueltos) : ver === "corriendo" ? it.estado === "trabajando" && !it.h.en_cola : integrar.has(it.h.id);
  const lider = (r: Rama) => (ver === "necesita" ? !!r.lider && liderNecesita(r.lider) : ver === "corriendo" ? liderCorre(r) : false);
  const lista = (rs: Rama[]) =>
    rs.flatMap((r) => {
      const vivas = itemsDe(r).filter(cumple);
      return lider(r) || vivas.length ? [{ ...r, vivas, viejas: [] }] : [];
    });
  const carpetas = a.carpetas
    .map((c) => ({ ...c, ramas: lista(c.ramas), espera: lista(c.espera), dormidos: lista(c.dormidos) }))
    .filter((c) => c.ramas.length + c.espera.length + c.dormidos.length > 0);
  return { ...a, carpetas, activas: [], cerrados: [] };
}

// --- Los proyectos, con su estado en palabras ---

export type EstadoProyecto = "fallo" | "pide" | "corre" | "quieto";

/** El grupo del riel donde va: lo que te necesita arriba, lo que corre, y lo quieto. */
export type GrupoRiel = "necesita" | "corriendo" | "quieto";
export const grupoDe = (e: EstadoProyecto): GrupoRiel => (e === "fallo" || e === "pide" ? "necesita" : e === "corre" ? "corriendo" : "quieto");
export const GRUPOS_RIEL: readonly GrupoRiel[] = ["necesita", "corriendo", "quieto"];

export type FichaProyecto = {
  proyecto: string;
  estado: EstadoProyecto;
  /** Cuántos trabajan ahora. */
  corriendo: number;
  /** De qué se trata: la pregunta, lo que falló o lo que corre. Vacío: no hay un texto mejor que el estado. */
  detalle: string;
  /** Desde cuándo (epoch s): lo que falló, el fin; lo que corre, el arranque del más viejo; lo quieto, lo último que pasó. 0: no se sabe. */
  desde: number;
  /** Tiene algo de lo que se está filtrando en el resumen. */
  cumple: Record<Resumen, boolean>;
  apagado: boolean;
};

const primera = (texto: string | null | undefined) => (texto ?? "").split("\n").map((x) => x.trim()).find(Boolean) ?? "";
const titulo = (it: Item, titulos: Readonly<Record<string, string>>) => titulos[it.h.id] || it.h.titulo || primera(it.h.tarea);

/**
 * La ficha de cada proyecto del riel, en el orden de `carpetas` (y los `extras`, sólo con conversaciones de Claude Code, quietos).
 * `conResultados`: los que coinciden con la búsqueda; `null`, no se está buscando. `titulos`: los puestos a mano a un hilo.
 */
export function fichasRiel(
  carpetas: readonly Carpeta[],
  ctx: Contexto,
  { conResultados = null, extras = [], titulos = {} }: { conResultados?: ReadonlySet<string> | null; extras?: readonly string[]; titulos?: Readonly<Record<string, string>> } = {},
): FichaProyecto[] {
  const apagado = (p: string) => !!conResultados && !conResultados.has(p);
  const fichas = carpetas.map((c): FichaProyecto => {
    const ramas = ramasDe(c);
    const items = ramas.flatMap(itemsDe);
    const de = (t: Atencion) => items.filter((it) => atencionItem(it, ctx.resueltos) === t).sort((a, b) => fin(b.h) - fin(a.h));
    const fallos = de("fallo");
    const deciden = de("decision");
    const esperan = ramas.filter((r) => r.lider && liderNecesita(r.lider));
    const corriendo = enMarcha(c);
    const corren = items.filter((it) => it.estado === "trabajando" && !it.h.en_cola);
    const lideres = ramas.filter(liderCorre);
    // Un worker que corre sin figurar como "trabajando" (trabado, en cola) no cuenta, pero el proyecto tampoco está quieto.
    const vivo = corriendo > 0 || items.some(activo);
    const estado: EstadoProyecto = fallos.length ? "fallo" : deciden.length || esperan.length ? "pide" : vivo ? "corre" : "quieto";
    let detalle = "";
    let desde = 0;
    if (estado === "fallo") {
      detalle = titulo(fallos[0], titulos);
      desde = fin(fallos[0].h);
    } else if (estado === "pide") {
      detalle = deciden.length ? primera(deciden[0].h.decision) || titulo(deciden[0], titulos) : esperan[0].lider!.titulo ?? "";
    } else if (estado === "corre") {
      desde = corren.length ? Math.min(...corren.map((it) => it.h.inicio)) : 0;
      detalle = corriendo > 1 ? "" : corren.length ? titulo(corren[0], titulos) : lideres[0]?.lider?.titulo ?? "";
    } else {
      desde = Math.max(0, c.reciente ?? 0, ...items.map((it) => fin(it.h)), ...ramas.map((r) => r.lider?.actividad ?? 0));
    }
    return {
      proyecto: c.proyecto,
      estado,
      corriendo,
      detalle,
      desde,
      cumple: { necesita: estado === "fallo" || estado === "pide", corriendo: corriendo > 0, integrar: items.some((it) => ctx.integrar.has(it.h.id)) },
      apagado: apagado(c.proyecto),
    };
  });
  const quietos = extras.map((p): FichaProyecto => ({ proyecto: p, estado: "quieto", corriendo: 0, detalle: "", desde: 0, cumple: { necesita: false, corriendo: false, integrar: false }, apagado: apagado(p) }));
  return [...fichas, ...quietos];
}

/** Lo que lee un lector de pantalla de un proyecto: su estado y de qué se trata; con 2 o más corriendo, cuántos (`visible`). */
export function ariaProyecto(palabra: string, f: Pick<FichaProyecto, "estado" | "corriendo" | "detalle">, visible: string): string {
  const dicho = f.estado === "corre" && f.corriendo > 1 ? visible : f.detalle;
  return dicho ? `${palabra}: ${dicho}` : palabra;
}

// --- La lista única: qué proyecto va abierto ---

/** La lista vieja de plegados vuelve a automático. Sólo el mapa guarda elecciones manuales. */
export function leerAperturas(crudo: string): Map<string, boolean> {
  const datos = JSON.parse(crudo);
  const manual = new Map<string, boolean>();
  if (Array.isArray(datos)) return manual;
  for (const [p, abierto] of Object.entries(datos ?? {})) if (typeof abierto === "boolean") manual.set(p, abierto);
  return manual;
}

/**
 * ¿Va abierto un proyecto en la lista única? Primero la búsqueda, después los filtros y luego la elección manual.
 * En automático se abre con atención, actividad, el chat seleccionado o un líder tibio o reciente.
 * `carpeta`: `undefined` en los proyectos que sólo tienen conversaciones de Claude Code o archivados.
 */
export function proyectoAbierto(
  ficha: FichaProyecto,
  carpeta: Carpeta | undefined,
  v: { manual: boolean | undefined; seleccion: string | null; buscando: boolean; filtroProy: string | null; ver: Resumen | null; ahora: number },
): boolean {
  if (v.buscando) return !ficha.apagado;
  if (ficha.proyecto === v.filtroProy || (v.ver !== null && ficha.cumple[v.ver])) return true;
  if (v.manual !== undefined) return v.manual;
  if (ficha.estado !== "quieto") return true;
  return (carpeta ? ramasDe(carpeta) : []).some(
    (r) =>
      (v.seleccion !== null && (r.lider?.id === v.seleccion || itemsDe(r).some((it) => it.h.id === v.seleccion))) ||
      (!!r.lider && !!vigenciaEnReposo(r.lider, v.ahora)),
  );
}

/** El rótulo «sin líder»: sólo con el proyecto abierto y alguna fila a la vista de lo lanzado sin líder. */
export const muestraSinLider = (carpeta: Carpeta | undefined, v: { abierto: boolean; conTerminados: boolean }): boolean =>
  v.abierto && !!carpeta && carpeta.ramas.some((r) => r.tipo === "sinjefe" && r.vivas.length + terminadosVisibles(r, v.conTerminados).length > 0);

// --- El uso de cada motor ---

export type VentanaUso = VentanaRiel & {
  nivel: NivelAnillo;
  /** Dónde estaría gastando parejo (0 a 1); `null`: no se sabe. */
  esperado: number | null;
  semanal: boolean;
  ts: number;
  /** El nombre entero: «Claude · Semana». */
  nombre: string;
};

export type ColumnaUso = {
  clave: string;
  proveedor: string;
  /** Lo que dice debajo: «Claude», «Fable», «Gemini», «Codex», «Local»… */
  nombre: string;
  h5: VentanaUso | null;
  sem: VentanaUso | null;
  /** Sin ninguna ventana medida: se dice que no tiene tope. */
  sinTope: boolean;
};

const CINCO_H_S = 5 * 3600;

function ventanaDe(l: LimiteRiel, ahoraS: number): VentanaUso {
  const estado = estadoAnillo(l.v, ahoraS, l.semanal);
  let esperado = estado.esperado;
  if (!l.semanal && l.clave.endsWith(":5h") && l.v.pct !== null && l.v.hasta > ahoraS) esperado = Math.max(0, Math.min(1, 1 - (l.v.hasta - ahoraS) / CINCO_H_S));
  return { ...l.v, nivel: estado.nivel, esperado, semanal: l.semanal, ts: l.ts, nombre: l.nombre };
}

/** De qué cuenta de Claude sale un límite y, si es un límite propio de modelo (Fable…), de qué modelo. */
function infoLimiteClaude(l: LimiteRiel): { cuenta: string; modelo: string | null } {
  if (l.clave.startsWith("claude:modelo:")) return { cuenta: l.cuenta ?? "claude", modelo: l.clave.slice("claude:modelo:".length) };
  const partes = l.clave.split(":");
  if (partes[2] === "modelo") return { cuenta: l.cuenta ?? partes[1], modelo: partes.slice(3).join(":") };
  return { cuenta: l.cuenta ?? partes[1], modelo: null };
}

/**
 * Una columna por motor con sus dos barras (5 h y semana), a partir de los límites de `limitesRiel`: la cuenta de Claude en contexto
 * (`cuentaClaude`), cada modelo de Claude con tope propio de esa misma cuenta (sólo semana) y cada grupo de las demás suscripciones. Una suscripción
 * conectada sin ningún límite medido (un motor local, los gratis) también tiene su columna, que dice que no tiene tope.
 */
export function columnasUso(limites: readonly LimiteRiel[], filas: readonly FilaSusc[], cuentaClaude: string | null, ahoraS: number): ColumnaUso[] {
  const columnas = new Map<string, ColumnaUso>();
  const cuentas = [
    ...new Set(
      limites
        .filter((l) => l.proveedor === "claude")
        .map(infoLimiteClaude)
        .filter((x) => x.modelo === null)
        .map((x) => x.cuenta),
    ),
  ];
  const cuenta = cuentaClaude && cuentas.includes(cuentaClaude) ? cuentaClaude : (cuentas[0] ?? null);
  const marcas: { clave: string; l: LimiteRiel }[] = [];
  for (const l of limites) {
    let clave: string;
    let nombre = l.quien;
    let ventana: "h5" | "sem" = l.semanal ? "sem" : "h5";
    if (l.proveedor === "claude") {
      const info = infoLimiteClaude(l);
      if (info.cuenta !== cuenta) continue;
      if (info.modelo !== null) {
        clave = `claude:modelo:${info.modelo}`;
      } else {
        clave = "claude";
        nombre = "Claude";
      }
    } else {
      clave = l.clave.slice(0, l.clave.lastIndexOf(":"));
      if (l.clave.endsWith(":marca")) {
        if (!columnas.has(clave)) columnas.set(clave, { clave, proveedor: l.proveedor, nombre, h5: null, sem: null, sinTope: false });
        marcas.push({ clave, l });
        continue;
      }
    }
    const col = columnas.get(clave) ?? { clave, proveedor: l.proveedor, nombre, h5: null, sem: null, sinTope: false };
    if (!col[ventana]) col[ventana] = ventanaDe(l, ahoraS);
    columnas.set(clave, col);
  }
  for (const { clave, l } of marcas) {
    const col = columnas.get(clave)!;
    const medidas = ([["h5", col.h5], ["sem", col.sem]] as const).filter(([, v]) => v !== null && v.pct !== null);
    if (!medidas.length) {
      // Un 429 sin ninguna ventana medida ocupa la semana, como siempre.
      if (!col.sem) col.sem = ventanaDe(l, ahoraS);
      continue;
    }
    // Con ventanas medidas la marca no las tapa: el 100 va en la llena o en la que vuelve a la misma hora que `agotado`.
    const destino =
      medidas.find(([, v]) => (v!.pct ?? 0) >= 100)?.[0] ??
      medidas.find(([, v]) => v!.hasta > 0 && Math.abs(v!.hasta - l.v.hasta) <= MARGEN_MARCA_S)?.[0] ??
      (col.h5 !== null && col.h5.pct === null
        ? "h5"
        : col.sem !== null && col.sem.pct === null
          ? "sem"
          : medidas.length === 1
            ? medidas[0]![0]
            : (col.h5!.pct ?? -1) > (col.sem!.pct ?? -1)
              ? "h5"
              : "sem");
    const previa = col[destino]!;
    const hasta = (previa.pct ?? 0) >= 100 && previa.hasta > 0 ? previa.hasta : l.v.hasta;
    col[destino] = ventanaDe({ ...l, clave: `${clave}:${destino === "sem" ? "7d" : "5h"}`, nombre: previa.nombre, semanal: previa.semanal, v: { pct: 100, hasta } }, ahoraS);
  }
  const out = [...columnas.values()];
  for (const f of filas) {
    if (f.proveedor === "claude" || out.some((c) => c.clave.startsWith(`${f.s.id}:`))) continue;
    out.push({ clave: `${f.s.id}:`, proveedor: f.proveedor, nombre: f.corto, h5: null, sem: null, sinTope: true });
  }
  return out;
}

const pctDe = (v: VentanaUso | null) => v?.pct ?? -1;

/** El porcentaje más alto de todos (el que encabeza las barritas del modo angosto); `null`: sin ningún dato. */
export function peorUso(columnas: readonly ColumnaUso[]): VentanaUso | null {
  let peor: VentanaUso | null = null;
  for (const c of columnas) for (const v of [c.h5, c.sem]) if (v && v.pct !== null && pctDe(v) > pctDe(peor)) peor = v;
  return peor;
}

/** Un motor del riel angosto y del pie del celular: un número solo, el de la ventana más apretada de su columna principal; `peor` null: sin dato. */
export type MotorUso = { proveedor: string; peor: VentanaUso | null; sinTope: boolean; columnas: ColumnaUso[] };

/**
 * Las columnas juntas por motor, en el orden en que salen. El número es el de la primera (Claude, Gemini, Codex…), la que el logo nombra: así
 * dice lo mismo que esa columna en el detalle. Los topes aparte del mismo motor (Fable, «Claude y GPT por Google») van en el globo y en el detalle.
 */
export function usoPorMotor(columnas: readonly ColumnaUso[]): MotorUso[] {
  const motores = new Map<string, ColumnaUso[]>();
  for (const c of columnas) motores.set(c.proveedor, [...(motores.get(c.proveedor) ?? []), c]);
  return [...motores].map(([proveedor, de]) => ({ proveedor, peor: peorUso(de.slice(0, 1)), sinTope: de[0]!.sinTope, columnas: de }));
}
