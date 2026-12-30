// Las rayitas del chat: qué mensajes de la persona y qué decisiones hay, dónde va cada una, el dial del celular y cuál es la actual.
// Puro (sin React ni DOM): lo prueba `tests/rayitas.test.ts`.
import type { DecisionMarca, MarcasChat, Mensaje, OpcionDecision } from "../datos/contrato";
import type { Item as ItemTablero, Tablero } from "../datos/tablero.ts";
import { separarAdjuntos } from "../../electron/adjunto.ts";
import { decisionesDeHerramienta, decisionesDeMensajes, loMandoLaApp, tableroRefsDeMensajes } from "../../electron/marcas-chat.ts";
import { HERRAMIENTA_PREGUNTAS } from "../../electron/preguntas.ts";
import { porLetra } from "../../electron/letra-opcion.ts";
import { pideRespuesta } from "../../electron/sin-contestar.ts";
import type { Tarjeta } from "./preguntas-logica.ts";
import { sistemaDe } from "./sistema-logica.ts";
import { dejadosDeAviso, esDelWorker } from "./tablero-dejado.ts";
import type { Item } from "./turnos.ts";

export type Rayita = {
  /** Su lugar en la conversación entera (`Mensaje.i`). */
  i: number;
  /** La clave de su marca en el chat (`Marca`). */
  key: string;
  /** Clave de respaldo en el chat (`m<i>`) si `key` no tiene marca propia en el DOM. */
  irA?: string;
  texto: string;
  ts: number | null;
  fotos: number;
  /** Quedó una pregunta sin responder. */
  pregunta: boolean;
  /** Si esta parada es una decisión (rombo lleno con «?» si espera, rombo hueco si ya se eligió o descartó). */
  decision?: DecisionMarca;
  /** Si espera en vivo en `PreguntasDelChat`, la clave de su `Tarjeta` para poder reusarla y contestarla. */
  claveAbierta?: string;
};

export const esDecision = (r: Pick<Rayita, "decision">): boolean => !!r.decision;

export type EstadoMarca = "yo" | "espera" | "elegida" | "descartada";
export const estadoMarca = (r: Pick<Rayita, "decision">): EstadoMarca => r.decision?.estado ?? "yo";

/** Lo que muestra el globo, en un renglón corrido. */
const TOPE_TEXTO = 160;
const enLinea = (s: string) => {
  const t = s.slice(0, TOPE_TEXTO * 3).replace(/\s+/g, " ").trim();
  return t.length > TOPE_TEXTO ? `${t.slice(0, TOPE_TEXTO).replace(/\s\S*$/, "")}…` : t;
};
const epoch = (ts: string | null | undefined) => {
  const t = ts ? Date.parse(ts) / 1000 : NaN;
  return Number.isFinite(t) ? t : null;
};

const fotosDeDecision = (d: DecisionMarca) => (d.foto ? 1 : 0) + d.opciones.filter((o) => !!o.foto).length;

/** Convierte una `DecisionMarca` en su parada de la barra. */
export function rayitaDeDecision(d: DecisionMarca, claveAbierta?: string): Rayita {
  return {
    i: d.i,
    key: d.key,
    ...(d.irA ? { irA: d.irA } : {}),
    texto: enLinea(d.pregunta),
    ts: epoch(d.ts),
    fotos: fotosDeDecision(d),
    pregunta: d.estado === "espera",
    decision: d,
    ...(claveAbierta ? { claveAbierta } : {}),
  };
}

export const deDecisiones = (ds: readonly DecisionMarca[]): Rayita[] => ds.map((d) => rayitaDeDecision(d));

/** Un item del tablero de tipo pregunta → su `DecisionMarca` (con fotos de opciones y lo contestado, si hay). */
export function decisionDeTablero(
  item: ItemTablero,
  cerrado: boolean,
  { i, irA, ts }: { i: number; irA: string; ts: string | null },
): DecisionMarca {
  const ops: OpcionDecision[] = item.opciones.map((o) => ({
    id: o.id,
    etiqueta: o.texto,
    ...(o.id === item.porDefecto ? { sugerida: true as const } : {}),
    ...(o.foto ? { foto: o.foto } : {}),
  }));
  const opciones = porLetra(ops, (o) => o.etiqueta);
  const resp = item.respuesta;
  const elegidas = resp?.opcion && opciones.some((o) => o.id === resp.opcion) ? [resp.opcion] : [];
  const elegida = resp ? (resp.opcionTexto?.trim() || resp.texto.trim() || null) : null;
  const estado = resp ? "elegida" : cerrado ? "descartada" : "espera";
  const id = `t:${item.id}`;
  return {
    i,
    id,
    key: `dec:${id}`,
    irA,
    ts: resp?.fecha || ts || item.creado || null,
    pregunta: item.tituloSimple.trim() || item.titulo.trim(),
    ...(item.contexto.trim() ? { contexto: item.contexto.trim() } : {}),
    ...(item.foto ? { foto: item.foto } : {}),
    opciones,
    elegida,
    elegidas,
    estado,
    tableroId: item.id,
  };
}

/** Una pregunta abierta de `PreguntasDelChat` que todavía no apareció en un turno del historial. */
function decisionDeTarjeta(t: Tarjeta, { i, irA, ts, toolUseId }: { i: number; irA: string; ts: string | null; toolUseId?: string | null }): DecisionMarca {
  const id = t.origen === "tablero" && t.item ? `t:${t.item.id}` : toolUseId && t.q !== undefined ? `${toolUseId}#${t.q}` : t.clave;
  return {
    i,
    id,
    key: `dec:${id}`,
    irA,
    ts,
    pregunta: t.pregunta,
    ...(t.contexto ? { contexto: t.contexto } : {}),
    ...(t.foto ? { foto: t.foto } : {}),
    opciones: t.opciones.map((o) => ({
      id: o.id,
      etiqueta: o.etiqueta,
      ...(o.detalle ? { detalle: o.detalle } : {}),
      ...(o.sugerida ? { sugerida: true as const } : {}),
      ...(o.foto ? { foto: o.foto } : {}),
    })),
    elegida: null,
    elegidas: [],
    estado: "espera",
    ...(t.varias ? { varias: true as const } : {}),
    ...(toolUseId ? { toolUseId } : {}),
    ...(t.item ? { tableroId: t.item.id } : {}),
  };
}

function itemsDelTablero(t: Tablero | null | undefined): { item: ItemTablero; cerrado: boolean }[] {
  if (!t) return [];
  const abiertos = Object.values(t.columnas).flat();
  return [...abiertos.map((item) => ({ item, cerrado: false })), ...t.pospuestosLista.map((item) => ({ item, cerrado: false })), ...t.hecho.map((item) => ({ item, cerrado: true }))];
}

export type ExtrasRayitas = {
  preguntas?: readonly Tarjeta[];
  tandas?: readonly { id: string; tool_use_id: string | null }[];
  tablero?: Tablero | null;
};

/** Las de lo que la vista tiene cargado. `abiertas`: las claves de los turnos con una pregunta sin responder. */
export function deItems(items: readonly Item[], abiertas: ReadonlySet<string>, extras?: ExtrasRayitas): Rayita[] {
  const r: Rayita[] = [];
  const tandas = extras?.tandas ?? [];
  const preguntas = extras?.preguntas ?? [];
  const tabLista = itemsDelTablero(extras?.tablero);
  const abiertasPorTool = new Map<string, Tarjeta[]>();
  const toolDePedido = new Map<string, string>();
  for (const td of tandas) if (td.tool_use_id) toolDePedido.set(td.id, td.tool_use_id);
  for (const p of preguntas) {
    const tid = p.pedido ? toolDePedido.get(p.pedido) : undefined;
    if (tid) abiertasPorTool.set(tid, [...(abiertasPorTool.get(tid) ?? []), p]);
  }
  const vistasDecision = new Set<string>();
  const vistasTablero = new Set<string>();
  const claveAbiertaDe = (d: DecisionMarca): string | undefined => {
    if (d.estado !== "espera") return undefined;
    if (d.tableroId !== undefined) return preguntas.find((p) => p.item?.id === d.tableroId)?.clave;
    if (d.toolUseId) return abiertasPorTool.get(d.toolUseId)?.find((p) => p.pregunta === d.pregunta)?.clave;
    return undefined;
  };
  let ultimoYo = -1;
  let ultimoI = 0;
  let ultimaKey = "m0";
  let ultimoTs: string | null = null;
  for (const x of items) {
    const idx = Number(x.key.slice(1));
    if (Number.isFinite(idx)) {
      ultimoI = idx;
      ultimaKey = x.key;
    }
    if (x.tipo === "yo") {
      if (loMandoLaApp(x.texto)) continue;
      ultimoYo = r.length;
      if (x.ts !== null) ultimoTs = new Date(x.ts * 1000).toISOString();
      r.push({ i: idx, key: x.key, texto: enLinea(separarAdjuntos(x.texto).texto), ts: x.ts, fotos: x.imagenes?.length ?? 0, pregunta: false });
      continue;
    }
    if (x.tipo === "sistema") {
      if (x.s.tipo === "linea" && x.s.clase === "aviso" && tabLista.length) {
        for (const ref of dejadosDeAviso(x.s.aviso)) {
          if (ref.por !== "worker") continue;
          for (const { item, cerrado } of tabLista) {
            if (item.maquina || item.tipo !== "pregunta" || !esDelWorker(item.clave, ref.worker)) continue;
            if (!cerrado && item.columna !== "espera-dueno") continue;
            const tk = String(item.id);
            if (vistasTablero.has(tk)) continue;
            vistasTablero.add(tk);
            const d = decisionDeTablero(item, cerrado, { i: idx, irA: x.key, ts: ultimoTs });
            vistasDecision.add(d.id);
            r.push(rayitaDeDecision(d, claveAbiertaDe(d)));
          }
        }
      }
      continue;
    }
    // Turno del modelo.
    const tsTurno = x.hasta ?? x.desde;
    const isoTurno = tsTurno !== null ? new Date(tsTurno * 1000).toISOString() : null;
    if (isoTurno) ultimoTs = isoTurno;
    if (ultimoYo >= 0 && abiertas.has(x.key)) r[ultimoYo]!.pregunta = true;
    for (const paso of x.orden ?? x.pasos) {
      for (const uso of paso.usos) {
        if (uso.det?.nombre !== HERRAMIENTA_PREGUNTAS) continue;
        const ds = decisionesDeHerramienta(uso.det, {
          i: idx,
          irA: x.key,
          ts: isoTurno,
          abierta: (id) => abiertasPorTool.has(id) || abiertas.has(`llamada:${id}`) || abiertas.has(x.key),
        });
        for (const d of ds) {
          if (vistasDecision.has(d.id)) continue;
          vistasDecision.add(d.id);
          r.push(rayitaDeDecision(d, claveAbiertaDe(d)));
        }
      }
    }
    if (x.dejados?.length && tabLista.length) {
      for (const ref of x.dejados) {
        if (ref.por !== "llamada") continue;
        const f = tabLista.find((y) => !y.item.maquina && y.item.id === ref.id && y.item.tipo === "pregunta");
        if (!f) continue;
        const tk = String(f.item.id);
        if (vistasTablero.has(tk)) continue;
        vistasTablero.add(tk);
        const d = decisionDeTablero(f.item, f.cerrado, { i: idx, irA: x.key, ts: isoTurno });
        vistasDecision.add(d.id);
        r.push(rayitaDeDecision(d, claveAbiertaDe(d)));
      }
    }
  }
  // Una pregunta abierta en vivo cuya llamada todavía no apareció en un turno (o viene sólo de `pendientes`): va al final.
  for (const p of preguntas) {
    const tid = p.pedido ? toolDePedido.get(p.pedido) ?? null : null;
    const ya =
      (p.item && vistasTablero.has(String(p.item.id))) ||
      r.some((x) => x.claveAbierta === p.clave || (tid && x.decision?.toolUseId === tid && x.decision.pregunta === p.pregunta));
    if (ya) continue;
    const d = decisionDeTarjeta(p, { i: ultimoI + 1, irA: ultimaKey, ts: ultimoTs, toolUseId: tid });
    if (vistasDecision.has(d.id)) continue;
    vistasDecision.add(d.id);
    r.push(rayitaDeDecision(d, p.clave));
  }
  return r;
}

/** Las de lo que falta cargar, del índice del main (o de páginas enteras, donde no lo hay). */
export function deMensajes(
  ms: readonly (Mensaje & { fotos?: number; pregunta?: boolean })[],
  opts?: { tablero?: Tablero | null; abierta?: (id: string) => boolean },
): Rayita[] {
  const usuarios: Rayita[] = ms.flatMap((m) => {
    const fotos = m.fotos ?? m.imagenes?.length ?? 0;
    if (m.rol !== "user" || (!m.texto.trim() && !fotos) || sistemaDe(m) || loMandoLaApp(m.texto)) return [];
    return [{ i: m.i, key: `m${m.i}`, texto: enLinea(separarAdjuntos(m.texto).texto), ts: epoch(m.ts), fotos, pregunta: !!m.pregunta }];
  });
  const decs = deDecisiones(decisionesDeMensajes(ms, { abierta: opts?.abierta ?? (() => false) }));
  const tab: Rayita[] = [];
  if (opts?.tablero) {
    const lista = itemsDelTablero(opts.tablero);
    for (const ref of tableroRefsDeMensajes(ms)) {
      const f = lista.find((y) => !y.item.maquina && y.item.id === ref.id && y.item.tipo === "pregunta");
      if (f) tab.push(rayitaDeDecision(decisionDeTablero(f.item, f.cerrado, { i: ref.i, irA: `m${ref.i}`, ts: ref.ts })));
    }
  }
  if (!decs.length && !tab.length) return usuarios;
  return [...usuarios, ...decs, ...tab].sort((a, b) => a.i - b.i || Number(esDecision(a)) - Number(esDecision(b)));
}

/** Lo que devolvió `lider:marcas`: un `MarcasChat` o, de una Trama vieja, la lista sola de mensajes. */
export function deMarcasChat(crudo: unknown, tablero?: Tablero | null): Rayita[] {
  if (Array.isArray(crudo)) return deMensajes(crudo as Mensaje[]);
  const c = crudo as Partial<MarcasChat> | null;
  if (!c || !Array.isArray(c.mensajes)) return [];
  const usuarios = deMensajes(c.mensajes as unknown as Mensaje[]);
  const decs = Array.isArray(c.decisiones) ? deDecisiones(c.decisiones) : [];
  const tab: Rayita[] = [];
  if (tablero && Array.isArray(c.tablero)) {
    const lista = itemsDelTablero(tablero);
    for (const ref of c.tablero) {
      const f = lista.find((y) => !y.item.maquina && y.item.id === ref.id && y.item.tipo === "pregunta");
      if (f) tab.push(rayitaDeDecision(decisionDeTablero(f.item, f.cerrado, { i: ref.i, irA: `m${ref.i}`, ts: ref.ts })));
    }
  }
  return [...usuarios, ...decs, ...tab].sort((a, b) => a.i - b.i || Number(esDecision(a)) - Number(esDecision(b)));
}

/** La misma rayita contada desde otro lado: `d` más adelante. Las decisiones tienen clave propia, que no cambia. */
export function correrRayita(r: Rayita, d: number): Rayita {
  if (!d) return r;
  const clave = (k: string) => (/^m-?\d+$/.test(k) ? `m${Number(k.slice(1)) + d}` : k);
  return { ...r, i: r.i + d, key: clave(r.key), ...(r.irA ? { irA: clave(r.irA) } : {}) };
}

/** Lo de antes de lo cargado y lo cargado, sin repetir (tampoco decisiones que ya están en lo cargado). */
export function unir(antes: readonly Rayita[], cargadas: readonly Rayita[], desde: number): Rayita[] {
  const ids = new Set(cargadas.flatMap((x) => (x.decision ? [x.decision.id] : [])));
  const tabs = new Set(cargadas.flatMap((x) => (x.decision?.tableroId !== undefined ? [String(x.decision.tableroId)] : [])));
  return [
    ...antes.filter(
      (x) =>
        x.i < desde &&
        (!x.decision || (!ids.has(x.decision.id) && (x.decision.tableroId === undefined || !tabs.has(String(x.decision.tableroId))))),
    ),
    ...cargadas,
  ];
}

const mismaDecision = (a: DecisionMarca | undefined, b: DecisionMarca | undefined) => {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.id === b.id &&
    a.estado === b.estado &&
    a.elegida === b.elegida &&
    a.pregunta === b.pregunta &&
    a.opciones.length === b.opciones.length &&
    a.elegidas.length === b.elegidas.length &&
    a.elegidas.every((v, k) => v === b.elegidas[k])
  );
};

/** Las mismas rayitas: así un cambio que no las toca no vuelve a dibujar nada. */
export const iguales = (a: readonly Rayita[], b: readonly Rayita[]) =>
  a.length === b.length &&
  a.every(
    (x, k) =>
      x.key === b[k]!.key &&
      x.texto === b[k]!.texto &&
      x.ts === b[k]!.ts &&
      x.fotos === b[k]!.fotos &&
      x.pregunta === b[k]!.pregunta &&
      x.claveAbierta === b[k]!.claveAbierta &&
      mismaDecision(x.decision, b[k]!.decision),
  );

// --- Dónde va cada una (px desde el borde de arriba del chat) --------------------------------------------------------------------

/** De una rayita a la siguiente cuando sobra lugar. */
export const PASO = 13;
/** El hueco entre un día y el otro. */
const CORTE = 10;
/** Lo que ocupan las flechas y el contador, abajo (en la PC). */
const PIE = 78;
const AIRE = 48;
/** Con menos que esto de una a otra serían una mancha: se dibuja una cada tantas (tocar sigue llegando a todas). */
export const PASO_MIN = 3;

const dia = (ts: number | null) => (ts === null ? null : new Date(ts * 1000).toDateString());

export function distribuir(
  rs: readonly Pick<Rayita, "ts">[],
  alto: number,
  { pie = PIE, aire = AIRE, pasoMax = PASO }: { pie?: number; aire?: number; pasoMax?: number } = {},
): { ys: number[]; paso: number } {
  const n = rs.length;
  if (!n) return { ys: [], paso: pasoMax };
  const dias = rs.map((r) => dia(r.ts));
  const corta = dias.map((d, k) => k > 0 && d !== null && dias[k - 1] !== null && d !== dias[k - 1]);
  const lugar = Math.max(n * 0.1, alto - aire - pie);
  // Muchos días en poco lugar: el hueco se achica antes que las rayitas.
  const cuantos = corta.filter(Boolean).length;
  const corte = cuantos ? Math.min(CORTE, (lugar * 0.25) / cuantos) : 0;
  const paso = Math.min(pasoMax, (lugar - cuantos * corte) / n);
  let y = Math.max(16, (alto - pie - (paso * n + cuantos * corte)) / 2);
  const ys = corta.map((c) => {
    if (c) y += corte;
    const medio = y + paso / 2;
    y += paso;
    return medio;
  });
  return { ys, paso };
}

/** Cuáles se dibujan: todas o, si no entran, una cada `PASO_MIN`. Las fijas (decisiones) siempre quedan. */
export function dibujadas(ys: readonly number[], paso: number, esFija?: (k: number) => boolean): number[] {
  if (!esFija && paso >= PASO_MIN) return ys.map((_, k) => k);
  const fijas = esFija ? ys.map((_, k) => k).filter((k) => esFija(k)) : [];
  if (paso >= PASO_MIN && !fijas.length) return ys.map((_, k) => k);
  const setFijas = new Set(fijas);
  const r: number[] = [];
  let ultima = -Infinity;
  const cercaDeFija = (y: number) => fijas.some((fk) => Math.abs(ys[fk]! - y) < 6);
  ys.forEach((y, k) => {
    if (setFijas.has(k)) {
      r.push(k);
      ultima = y;
      return;
    }
    if (y - ultima < PASO_MIN || (fijas.length && cercaDeFija(y))) return;
    r.push(k);
    ultima = y;
  });
  return r;
}

/** Una marca al lado de una rayita. `junto`: se corre para no pisar el cuadradito de al lado. */
export type MarcaRayita = { k: number; que: "pregunta" | "fotos"; junto: boolean };

/** Las marcas que entran sin pisarse; si chocan, queda la más nueva. La pregunta gana: es lo que espera a la persona. */
export function marcasQueEntran(rs: readonly Pick<Rayita, "fotos" | "pregunta" | "decision">[], ys: readonly number[]): MarcaRayita[] {
  const elegir = (tiene: (k: number) => boolean, hueco: number) => {
    const r: number[] = [];
    let ultima = Infinity;
    for (let k = rs.length - 1; k >= 0; k--) {
      if (rs[k]!.decision || !tiene(k) || ultima - ys[k]! < hueco) continue;
      r.push(k);
      ultima = ys[k]!;
    }
    return r.reverse();
  };
  const decsEspera = rs.flatMap((r, k) => (r.decision?.estado === "espera" ? [ys[k]!] : []));
  const preguntas = elegir((k) => rs[k]!.pregunta && !decsEspera.some((y) => Math.abs(y - ys[k]!) < 18), 12);
  const fotos = elegir((k) => rs[k]!.fotos > 0 && !rs[k]!.pregunta, 8);
  return [
    ...preguntas.map((k) => ({ k, que: "pregunta" as const, junto: fotos.some((f) => Math.abs(ys[f]! - ys[k]!) < 10) })),
    ...fotos.map((k) => ({ k, que: "fotos" as const, junto: false })),
  ].sort((a, b) => a.k - b.k);
}

/** La más cercana a la altura `y`; -1 si cae lejos de las puntas. */
export function cercana(ys: readonly number[], y: number, margen = 14): number {
  if (!ys.length || y < ys[0]! - margen || y > ys.at(-1)! + margen) return -1;
  let a = 0;
  let b = ys.length - 1;
  while (b - a > 1) {
    const m = (a + b) >> 1;
    if (ys[m]! <= y) a = m;
    else b = m;
  }
  return Math.abs(ys[a]! - y) <= Math.abs(ys[b]! - y) ? a : b;
}

/** La parada que queda bajo el dedo (o el mouse): las decisiones tienen imán, y la que espera tira un poco más. */
export function bajoDedo(rs: readonly Pick<Rayita, "decision">[], ys: readonly number[], y: number, iman = 13, margen = Infinity): number {
  if (!ys.length) return -1;
  if (Number.isFinite(margen) && (y < ys[0]! - margen || y > ys.at(-1)! + margen)) return -1;
  let mejor = -1;
  let dist = iman;
  for (let k = 0; k < rs.length; k++) {
    const dec = rs[k]!.decision;
    if (!dec) continue;
    const d = Math.abs(ys[k]! - y);
    if (d <= dist) {
      dist = d - (dec.estado === "espera" ? 2 : 0);
      mejor = k;
    }
  }
  if (mejor >= 0) return mejor;
  return cercana(ys, y, Number.isFinite(margen) ? margen : Infinity);
}

/**
 * El dedo sobre la barra, seguido: qué parada tiene al lado (`k`) y cuánto se pasó de ella (`f`, -0,5 a 0,5). Arriba de la primera y
 * abajo de la última, la punta.
 */
export function lugarDelDedo(ys: readonly number[], y: number): { k: number; f: number } {
  const n = ys.length;
  if (!n) return { k: -1, f: 0 };
  if (y <= ys[0]!) return { k: 0, f: 0 };
  if (y >= ys[n - 1]!) return { k: n - 1, f: 0 };
  let a = 0;
  let b = n - 1;
  while (b - a > 1) {
    const m = (a + b) >> 1;
    if (ys[m]! <= y) a = m;
    else b = m;
  }
  const t = (y - ys[a]!) / Math.max(0.001, ys[b]! - ys[a]!);
  return t <= 0.5 ? { k: a, f: t } : { k: b, f: t - 1 };
}

/** Cuánto del camino entre dos paradas se ve recorrido: cerca de cada una se queda en ella, y en el medio pasa sin saltos. */
export function calado(f: number, quieto = 0.2): number {
  const t = Math.abs(f);
  if (t <= quieto) return 0;
  const u = (t - quieto) / (1 - 2 * quieto);
  return Math.sign(f) * u * u * (3 - 2 * u);
}

/** Qué quiso hacer el dedo desde donde apoyó: correr la barra (de arriba a abajo), otra cosa (de costado) o todavía no se sabe. */
export function gestoEnBarra(dx: number, dy: number, umbral = 4, margen = false): "correr" | "soltar" | "esperar" {
  const h = Math.abs(dx);
  const v = Math.abs(dy);
  if (margen) {
    // En el margen de la barra sólo suelta si es claramente de costado (mismo criterio que `tomarGesto`: 12 px y 1,5 veces); en la duda, espera.
    if (h >= 12 && h >= v * 1.5) return "soltar";
    if (v >= umbral && v >= h) return "correr";
    return "esperar";
  }
  if (Math.max(h, v) < umbral) return "esperar";
  return v >= h ? "correr" : "soltar";
}

/** Una parada del dial del celular, en posición relativa a la zona de la conversación. */
export type ParadaDial = { k: number; d: number; dx: number; y: number; escala: number; opacidad: number; sel: boolean };

/** Las paradas visibles del dial alrededor de `centroK`: sólo unas pocas (nunca las 300), movidas con transform y opacity. */
export function dialParadas(n: number, centroK: number, cy: number, altoZona: number, pc = false): ParadaDial[] {
  if (n <= 0 || centroK < 0 || centroK >= n) return [];
  const desde = Math.max(0, centroK - 7);
  const hasta = Math.min(n - 1, centroK + 7);
  const r: ParadaDial[] = [];
  for (let k = desde; k <= hasta; k++) {
    const d = k - centroK;
    const y = cy + d * 27;
    const panza = Math.exp(-((d / 2.2) ** 2));
    const lejos = Math.abs(y - cy) > 176 || y < 8 || y > altoZona - 8;
    r.push({
      k,
      d,
      dx: (pc ? 1 : -1) * panza * 20,
      y,
      escala: 1 + panza * 0.45,
      opacidad: lejos ? 0 : Math.max(0.3, 1 - Math.abs(d) / 9),
      sel: d === 0,
    });
  }
  return r;
}

/** La última decisión sin contestar del chat (para el renglón fijo arriba), o `null` si no hay ninguna. */
export function pendienteDeChat(rs: readonly Rayita[]): { k: number; r: Rayita } | null {
  for (let k = rs.length - 1; k >= 0; k--) {
    if (rs[k]!.decision?.estado === "espera") return { k, r: rs[k]! };
  }
  return null;
}

/** Cuánto se estira la que está a `d` lugares de la del mouse (1: ella misma), como una onda. */
export const onda = (d: number) => Math.exp(-((d / 2.4) ** 2));
/** Más allá de esto la onda no se nota. */
export const ALCANCE = 6;

/** El último mensaje que empieza por encima de `limite` (`arriba(k)`: dónde empieza el `k`, creciente). -1: ninguno. */
export function ultimaArriba(n: number, arriba: (k: number) => number, limite: number): number {
  let a = -1;
  let b = n;
  while (b - a > 1) {
    const m = (a + b) >> 1;
    if (arriba(m) <= limite) a = m;
    else b = m;
  }
  return a;
}

/**
 * Las claves de los turnos que dejaron una pregunta sin responder: las que siguen abiertas en el chat (`lugares`: la clave del turno o
 * `llamada:<id>`) y, con el líder quieto, lo último que dijo si pide una respuesta. Lo que ya tuvo un mensaje detrás no se puede saber.
 */
export function conPregunta(items: readonly Item[], lugares: ReadonlySet<string>, ocupado: boolean): Set<string> {
  const r = new Set<string>();
  const llamadas = [...lugares].some((x) => x.startsWith("llamada:"));
  for (const x of items) {
    if (lugares.has(x.key)) r.add(x.key);
    if (llamadas && x.tipo === "turno" && (x.orden ?? x.pasos).some((p) => p.usos.some((u) => lugares.has(`llamada:${u.det?.id}`)))) r.add(x.key);
  }
  const ultimo = items.findLast((x) => x.tipo !== "sistema");
  if (!ocupado && ultimo?.tipo === "turno" && ultimo.texto && pideRespuesta(ultimo.texto)) r.add(ultimo.key);
  return r;
}
