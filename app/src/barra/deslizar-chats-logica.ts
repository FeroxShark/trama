// Lógica pura de las transiciones de lugar en la lista de chats (`deslizar-chats.tsx`, Calientes + Anteriores). Sin DOM ni React:
// arma la firma de orden, detecta qué chats cambiaron de bloque o saltaron fuera de orden, acota los desplazamientos al borde visible
// (nunca desde 3000 px) y calcula el plan de FLIP (y el fundido corto en prefers-reduced-motion). La prueba `tests/deslizar-chats.test.ts`.
import { gruposPlanos, type EntradaPlana } from "./lista-plana-logica.ts";

/** Bloque de la lista en el que vive un chat: arriba de todo («Fijados»), «Calientes» o abajo («Anteriores»). */
export type BloqueChat = "fij" | "cal" | "ant";

/** Entrada de la firma de orden: clave única del chat (`l:<sid>` o `s:<id>`) y su bloque. */
export type EntradaFirma = { clave: string; bloque: BloqueChat };

/** Posición vertical medida en coordenadas del contenido que scrollea (`scrollTop`). */
export type Pos = { y: number; h: number; bloque: BloqueChat };

/** Tramo visible del contenedor `.lista` en coordenadas del contenido que scrollea. */
export type VentanaLista = { arriba: number; alto: number };

/** Qué hacer con cada chat que se movió o apareció en la vista. Sólo `transform` (translateY) y `opacity`. */
export type PasoDeslizar = {
  clave: string;
  /** Desplazamiento vertical inicial en px (`translateY(dy) -> none`). 0 si sólo funde. */
  dy: number;
  /** Si entra fundiendo (`opacity: 0 -> 1`): entrada desde fuera de la vista, nuevo o reduced-motion. */
  fundir: boolean;
  /** Capa de apilado durante la animación: 2 si cambió de bloque, 1 si saltó en el suyo, 0 si sólo acompañó. */
  capa: 0 | 1 | 2;
};

export type PlanEntrada = {
  antesOrden: readonly EntradaFirma[];
  despuesOrden: readonly EntradaFirma[];
  /** Posiciones medidas ANTES del cambio (sólo los cercanos a la vista + los que venían animándose). */
  antesPos: ReadonlyMap<string, Pos>;
  /** Posiciones medidas DESPUÉS del cambio (sólo los cercanos a la vista). */
  despuesPos: ReadonlyMap<string, Pos>;
  /** Índices mínimo y máximo de `antesOrden` que cayeron en el tramo medido (para saber si un no medido venía de arriba o abajo). */
  rangoMedidoAntes: { min: number; max: number } | null;
  /** Posición vertical del bloque `.lista-plana` antes y después (en coords de scroll), si existía/existe. */
  bloqueAnteriores: { antes: number | null; despues: number | null };
  /** La de «Calientes», que baja o sube cuando «Fijados» crece o se achica arriba. */
  bloqueCalientes?: { antes: number | null; despues: number | null };
  /** Encabezados de grupo de «Por proyecto» (`g:<proyecto>` -> y en coords de scroll). */
  gruposAntes?: ReadonlyMap<string, number>;
  gruposDespues?: ReadonlyMap<string, number>;
  ventana: VentanaLista;
  reducir: boolean;
};

export type PlanDeslizar = {
  /** Desplazamiento de la isla `.lista-plana` entera al crecer o achicarse «Calientes» arriba. */
  dyBloqueAnteriores: number;
  /** Si `.lista-plana` sube un nivel de apilado mientras un chat baja a ella (para pasar sobre vecinos de «Calientes»). */
  elevarBloqueAnteriores: boolean;
  /** Desplazamiento del bloque «Calientes» entero. */
  dyBloqueCalientes: number;
  /** Si el encabezado de «Calientes» recién apareció (pasó de vacío a tener chats): fundido corto. */
  apareceCalientes: boolean;
  /** Lo mismo con el de «Fijados». */
  apareceFijados: boolean;
  chats: PasoDeslizar[];
  grupos: { clave: string; dy: number }[];
};

/** Por debajo de medio píxel no vale la pena animar (evita temblores por redondeo subpíxel). */
export const UMBRAL_PX = 0.5;

/** Margen arriba y abajo de la vista que se mide y observa; lo más lejano ni se mide ni se anima. */
export function margenVista(alto: number): number {
  if (alto <= 0) return 0;
  return Math.max(120, Math.min(240, Math.round(alto * 0.25)));
}

const acotar = (v: number, lim: number) => Math.max(-lim, Math.min(lim, v));
const dentroDeVista = (y: number, h: number, v: VentanaLista) => y + h > v.arriba && y < v.arriba + v.alto;

/**
 * Orden visible de los chats de «Calientes» y «Anteriores» (respetando el agrupado «Por proyecto» y sus pliegues).
 * Dos renders con las mismas claves y bloques producen la misma firma y no miden nada en el DOM.
 */
export function entradasFirma(
  calientes: readonly ({ tipo: "lider"; c: { lider: { id: string } } } | { tipo: "suelto"; x: { item: { h: { id: string } } } })[],
  entradasPlana: readonly EntradaPlana[],
  grupoPlegado?: (proyecto: string) => boolean,
): EntradaFirma[] {
  const out: EntradaFirma[] = [];
  const vistas = new Set<string>();
  const sumar = (clave: string, bloque: BloqueChat) => {
    if (vistas.has(clave)) return;
    vistas.add(clave);
    out.push({ clave, bloque });
  };
  // «Calientes» en el orden en que se ve (líderes y después sueltos: `entradasCalientes`).
  for (const e of calientes) sumar(e.tipo === "lider" ? `l:${e.c.lider.id}` : `s:${e.x.item.h.id}`, "cal");
  const planas = grupoPlegado
    ? gruposPlanos(entradasPlana).flatMap((g) => (grupoPlegado(g.proyecto) ? [] : g.entradas))
    : entradasPlana;
  for (const e of planas) {
    if (e.rama.lider) sumar(`l:${e.rama.lider.id}`, "ant");
    else if (e.rama.vivas[0]) sumar(`s:${e.rama.vivas[0].h.id}`, "ant");
  }
  return out;
}

/** Firma en texto plano: un `===` en `getSnapshotBeforeUpdate` basta para saltarse toda lectura de layout. */
export const firmaTexto = (entradas: readonly EntradaFirma[]): string => entradas.map((e) => `${e.bloque}:${e.clave}`).join("\n");

export type ContextoDeslizar = {
  filtro: string | null;
  ver: string | null;
  modo: string;
  prioridad: boolean;
  calPlegados: ReadonlySet<string>;
  pliegues: ReadonlySet<string>;
  aperturas: ReadonlyMap<string, boolean>;
  angosto: boolean;
};

/**
 * Clave de corte: cuando cambia cualquiera de estos (proyecto elegido, filtro de estado, orden del menú, pliegue de grupo o workers,
 * cambio de ancho escritorio ↔ celular) la lista cambia de golpe, sin deslizar.
 */
export function contextoDeslizar(c: ContextoDeslizar): string {
  const calP = [...c.calPlegados].sort().join(",");
  const wP = [...c.pliegues].filter((k) => k.startsWith("workers:")).sort().join(",");
  const gP = [...c.aperturas]
    .filter(([k, v]) => k.startsWith("chats:") && v === true)
    .map(([k]) => k)
    .sort()
    .join(",");
  return `${c.filtro ?? ""}|${c.ver ?? ""}|${c.modo}|${c.prioridad ? 1 : 0}|${c.angosto ? 1 : 0}|${calP}|${wP}|${gP}`;
}

/** Índices dentro de `seq` que forman una subsecuencia creciente más larga (LIS): son los vecinos que conservaron su orden relativo. */
function indicesLis(seq: readonly number[]): Set<number> {
  const n = seq.length;
  if (n === 0) return new Set();
  const tails: number[] = [];
  const prev = new Int32Array(n).fill(-1);
  for (let i = 0; i < n; i++) {
    const v = seq[i];
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (seq[tails[mid]] < v) lo = mid + 1;
      else hi = mid;
    }
    if (lo > 0) prev[i] = tails[lo - 1];
    tails[lo] = i;
  }
  const enLis = new Set<number>();
  for (let k = tails[tails.length - 1]; k >= 0; k = prev[k]) enLis.add(k);
  return enLis;
}

/**
 * Qué chats cambiaron de bloque (`cambioBloque`) y cuáles saltaron fuera de orden (`saltan`, incluye los de bloque).
 * Sirve tanto para subir su `z-index` mientras viajan como para fundir sólo al que se movió en `prefers-reduced-motion`.
 */
export function clavesSaltadoras(
  antes: readonly EntradaFirma[],
  despues: readonly EntradaFirma[],
): { cambioBloque: Set<string>; saltan: Set<string> } {
  const bloqueAntes = new Map<string, BloqueChat>();
  for (const e of antes) bloqueAntes.set(e.clave, e.bloque);
  const cambioBloque = new Set<string>();
  const saltan = new Set<string>();
  for (const e of despues) {
    const prev = bloqueAntes.get(e.clave);
    if (prev !== undefined && prev !== e.bloque) {
      cambioBloque.add(e.clave);
      saltan.add(e.clave);
    }
  }
  for (const bloque of ["fij", "cal", "ant"] as const) {
    const enDespues = new Set<string>();
    for (const e of despues) if (e.bloque === bloque && bloqueAntes.get(e.clave) === bloque) enDespues.add(e.clave);
    if (enDespues.size < 2) continue;
    const posEnAntes = new Map<string, number>();
    let idx = 0;
    for (const e of antes) if (e.bloque === bloque && enDespues.has(e.clave)) posEnAntes.set(e.clave, idx++);
    const clavesD: string[] = [];
    const seq: number[] = [];
    let igual = true;
    for (const e of despues) {
      if (e.bloque !== bloque) continue;
      const p = posEnAntes.get(e.clave);
      if (p === undefined) continue;
      if (p !== clavesD.length) igual = false;
      clavesD.push(e.clave);
      seq.push(p);
    }
    if (igual) continue;
    const estables = indicesLis(seq);
    for (let i = 0; i < clavesD.length; i++) if (!estables.has(i)) saltan.add(clavesD[i]);
  }
  return { cambioBloque, saltan };
}

/**
 * Calcula qué animar entre el antes y el después:
 * - Con `reducir`: ningún desplazamiento; sólo un fundido corto en el chat que cambió de lugar o apareció a la vista.
 * - Normal: la caja `.lista-plana` desliza si «Calientes» creció/achicó arriba; cada chat y encabezado de grupo dentro o entrando a la
 *   vista desliza desde donde estaba (o desde el borde visible si venía de lejos, nunca desde 3000 px), restando el corrimiento de su
 *   bloque para no duplicar `transform`.
 */
export function planificarDeslizar(e: PlanEntrada): PlanDeslizar {
  const { antesOrden, despuesOrden, antesPos, despuesPos, rangoMedidoAntes, bloqueAnteriores, gruposAntes, gruposDespues, ventana, reducir } = e;
  const vistaAbajo = ventana.arriba + ventana.alto;
  const aparece = (b: BloqueChat) => !antesOrden.some((x) => x.bloque === b) && despuesOrden.some((x) => x.bloque === b);
  const apareceCalientes = aparece("cal");
  const apareceFijados = aparece("fij");
  const { cambioBloque, saltan } = clavesSaltadoras(antesOrden, despuesOrden);
  const antesIndice = new Map<string, number>();
  for (let i = 0; i < antesOrden.length; i++) antesIndice.set(antesOrden[i].clave, i);
  const despuesIndice = new Map<string, number>();
  for (let i = 0; i < despuesOrden.length; i++) despuesIndice.set(despuesOrden[i].clave, i);

  if (reducir) {
    const chats: PasoDeslizar[] = [];
    for (const [clave, posD] of despuesPos) {
      if (!dentroDeVista(posD.y, posD.h, ventana)) continue;
      if (saltan.has(clave) || !antesIndice.has(clave)) chats.push({ clave, dy: 0, fundir: true, capa: 0 });
    }
    return { dyBloqueAnteriores: 0, elevarBloqueAnteriores: false, dyBloqueCalientes: 0, apareceCalientes, apareceFijados, chats, grupos: [] };
  }

  let dyBloqueAnteriores = 0;
  if (bloqueAnteriores.antes !== null && bloqueAnteriores.despues !== null && ventana.alto > 0) {
    const margen = margenVista(ventana.alto);
    const hayAntVisible = [...despuesPos.values()].some((p) => p.bloque === "ant") || bloqueAnteriores.despues <= vistaAbajo + margen;
    if (hayAntVisible) {
      const crudo = bloqueAnteriores.antes - bloqueAnteriores.despues;
      if (Math.abs(crudo) > UMBRAL_PX) dyBloqueAnteriores = acotar(crudo, ventana.alto);
    }
  }

  let dyBloqueCalientes = 0;
  const cal = e.bloqueCalientes;
  if (cal && cal.antes !== null && cal.despues !== null && ventana.alto > 0 && Math.abs(cal.antes - cal.despues) > UMBRAL_PX) {
    dyBloqueCalientes = acotar(cal.antes - cal.despues, ventana.alto);
  }

  const chats: PasoDeslizar[] = [];
  let bajaAAnteriores = false;

  for (const [clave, posD] of despuesPos) {
    const posA = antesPos.get(clave);
    const visibleDespues = dentroDeVista(posD.y, posD.h, ventana);
    const dyPadre = posD.bloque === "ant" ? dyBloqueAnteriores : posD.bloque === "cal" ? dyBloqueCalientes : 0;
    const cruza = cambioBloque.has(clave);
    const salta = saltan.has(clave);
    const capa: 0 | 1 | 2 = cruza ? 2 : salta ? 1 : 0;

    if (posA) {
      const visibleAntes = dentroDeVista(posA.y, posA.h, ventana);
      // Si estuvo fuera de la vista antes Y sigue fuera después, nadie lo ve: no se anima.
      if (!visibleAntes && !visibleDespues) continue;

      let yOrigen = posA.y;
      let fundir = false;
      // Si el que saltó venía fuera de la vista, entra desde el borde cercano (no espera offscreen ni cruza 3000 px).
      if (!visibleAntes && visibleDespues) {
        if (salta) {
          yOrigen = posA.y >= vistaAbajo ? vistaAbajo : ventana.arriba - posD.h;
          fundir = true;
        } else if (ventana.alto > 0 && Math.abs(posA.y - posD.y) > ventana.alto) {
          yOrigen = posA.y >= vistaAbajo ? vistaAbajo : ventana.arriba - posD.h;
        }
      }

      let dySelf = yOrigen - posD.y - dyPadre;
      if (ventana.alto > 0) dySelf = acotar(dySelf, ventana.alto * 1.5);
      if (Math.abs(dySelf) > UMBRAL_PX) {
        chats.push({ clave, dy: dySelf, fundir, capa });
        if (cruza && posD.bloque === "ant") bajaAAnteriores = true;
      } else if (cruza) {
        // Cambió de bloque cayendo justo a la misma altura: un fundido corto suaviza el cambio de fila a isla.
        chats.push({ clave, dy: 0, fundir: true, capa });
        if (posD.bloque === "ant") bajaAAnteriores = true;
      }
      continue;
    }

    // No estaba en `antesPos`: o estaba lejos fuera de la vista (no se midió a propósito) o es un chat nuevo.
    if (!visibleDespues) continue;
    const prevIdx = antesIndice.get(clave);
    if (prevIdx !== undefined) {
      const nextIdx = despuesIndice.get(clave) ?? 0;
      const deArriba = rangoMedidoAntes ? prevIdx < rangoMedidoAntes.min : prevIdx < nextIdx;
      const yOrigen = deArriba ? ventana.arriba - posD.h : vistaAbajo;
      const dySelf = ventana.alto > 0 ? acotar(yOrigen - posD.y - dyPadre, ventana.alto * 1.5) : yOrigen - posD.y - dyPadre;
      chats.push({ clave, dy: Math.abs(dySelf) > UMBRAL_PX ? dySelf : 0, fundir: true, capa });
      if (cruza && posD.bloque === "ant") bajaAAnteriores = true;
    } else {
      chats.push({ clave, dy: 0, fundir: true, capa: 0 });
    }
  }

  const grupos: { clave: string; dy: number }[] = [];
  if (gruposAntes && gruposDespues && ventana.alto > 0) {
    for (const [clave, yD] of gruposDespues) {
      const yA = gruposAntes.get(clave);
      if (yA === undefined) continue;
      // Encabezado completamente fuera de la vista antes y después: no se anima.
      if ((yA > vistaAbajo && yD > vistaAbajo) || (yA + 40 < ventana.arriba && yD + 40 < ventana.arriba)) continue;
      const dySelf = acotar(yA - yD - dyBloqueAnteriores, ventana.alto);
      if (Math.abs(dySelf) > UMBRAL_PX) grupos.push({ clave, dy: dySelf });
    }
  }

  return {
    dyBloqueAnteriores,
    elevarBloqueAnteriores: dyBloqueAnteriores !== 0 && bajaAAnteriores,
    dyBloqueCalientes,
    apareceCalientes,
    apareceFijados,
    chats,
    grupos,
  };
}
