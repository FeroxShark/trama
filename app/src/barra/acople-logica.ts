// Lógica pura del acomodo de paneles acoplables (Chats, Contexto, Cupo y Tablero en las zonas izquierda, derecha y abajo).
// Sin React, DOM ni localStorage: lo prueba `tests/acople-logica.test.ts`.

/** Clave de almacenamiento del acomodo en localStorage. */
export const CLAVE_ACOPLE = "hilos:acople";

export type Zona = "izq" | "der" | "abajo";
export type PanelId = "chats" | "mision" | "contexto" | "cupo" | "tablero";

export type Acople = {
  zonas: Record<Zona, PanelId[]>;
  /** Ancho (`izq`, `der`) o alto (`abajo`) en px de letra 13. */
  tam: Record<Zona, number>;
  /** Peso relativo de cada panel dentro de su zona. */
  partes: Partial<Record<PanelId, number>>;
  plegados: PanelId[];
  /** Recuerda de qué zona salió cada panel cerrado para devolverlo ahí al abrir. */
  cerrados: Partial<Record<PanelId, Zona>>;
  /** `VERSION_ACOPLE` en lo ya acomodado para «Misión»; lo guardado sin esto se reacomoda una sola vez. */
  version?: number;
};

export type Rect = {
  left: number;
  top: number;
  right: number;
  bottom: number;
};

export type GeoDestino = {
  ventana: Rect;
  zonas: Record<Zona, Rect | null>;
  paneles: Record<Zona, readonly Rect[]>;
};

export type Destino = {
  zona: Zona;
  indice: number;
};

export const ZONAS: readonly Zona[] = ["izq", "der", "abajo"];
export const PANELES: readonly PanelId[] = ["chats", "mision", "contexto", "cupo", "tablero"];

const ZONA_FABRICA: Record<PanelId, Zona> = {
  chats: "izq",
  mision: "der",
  contexto: "der",
  cupo: "der",
  tablero: "der",
};

/** 2: «Misión» con el alto de su columna; «Cupo» y «Tablero» quedan cerrados (se abren desde el menú de paneles). */
const VERSION_ACOPLE = 2;

const TAM_DEFECTO: Record<Zona, number> = {
  izq: 416,
  der: 400,
  abajo: 340,
};

export const ANCHO_MIN = 240;
const ANCHO_MAX = 520;
const ALTO_MIN = 160;
const ALTO_MAX = 2000;
const PANEL_MIN = 120;
const FRANJA_VACIA = 96;

const acotar = (v: number, min: number, max: number): number => Math.max(min, Math.min(max, v));

const esZona = (x: unknown): x is Zona => x === "izq" || x === "der" || x === "abajo";

const esPanelId = (x: unknown): x is PanelId => x === "chats" || x === "mision" || x === "contexto" || x === "cupo" || x === "tablero";

const esObjeto = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);

const clonar = (a: Acople): Acople => ({
  zonas: {
    izq: [...a.zonas.izq],
    der: [...a.zonas.der],
    abajo: [...a.zonas.abajo],
  },
  tam: { ...a.tam },
  partes: { ...a.partes },
  plegados: [...a.plegados],
  cerrados: { ...a.cerrados },
  version: a.version,
});

/** Zona donde está un panel abierto, o `null` si está cerrado. */
export function zonaDe(a: Acople, panel: PanelId): Zona | null {
  for (const z of ZONAS) {
    if (a.zonas[z].includes(panel)) return z;
  }
  return null;
}

/**
 * Lo que muestra la columna derecha plegada: «Misión» primero (aunque esté cerrada, para volver a ella) y, del resto, sólo lo abierto.
 * Con «Misión» en otra zona no se repite, y sin nada abierto a la derecha no hay tira.
 */
export function panelesDeTira(a: Acople, vivos: readonly PanelId[]): PanelId[] {
  const abiertos = a.zonas.der.filter((p) => vivos.includes(p));
  const zona = zonaDe(a, "mision");
  if (!abiertos.length || !vivos.includes("mision") || (zona !== null && zona !== "der")) return abiertos;
  return ["mision", ...abiertos.filter((p) => p !== "mision")];
}

/** Acomodo inicial de fábrica: a la derecha sólo «Misión», que integra lo de los otros tres (se abren desde el menú de paneles). */
export function acopleDeFabrica(): Acople {
  return {
    zonas: { izq: ["chats"], der: ["mision"], abajo: [] },
    tam: { ...TAM_DEFECTO },
    partes: {},
    plegados: [],
    cerrados: { contexto: "der", cupo: "der", tablero: "der" },
    version: VERSION_ACOPLE,
  };
}

/** El acomodo de antes de «Misión» (Contexto, Cupo y Tablero sueltos): de acá salen las capturas de esos paneles. */
export function acopleClasico(): Acople {
  return {
    zonas: { izq: ["chats"], der: ["contexto", "cupo", "tablero"], abajo: [] },
    tam: { ...TAM_DEFECTO, izq: 320 }, // Las capturas clásicas conservan el ancho anterior.
    partes: {},
    plegados: ["cupo", "tablero"],
    cerrados: { mision: "der" },
    version: VERSION_ACOPLE,
  };
}

/** Mueve un panel a `zona` en la posición `indice` (al final si se omite); si estaba cerrado, lo abre. */
export function mover(a: Acople, panel: PanelId, zona: Zona, indice?: number): Acople {
  const res = clonar(a);
  const origen = zonaDe(res, panel);
  if (origen) {
    res.zonas[origen] = res.zonas[origen].filter((p) => p !== panel);
    for (const p of res.zonas[origen]) delete res.partes[p];
  }
  for (const p of res.zonas[zona]) delete res.partes[p];
  delete res.partes[panel];
  delete res.cerrados[panel];

  const destinoLista = res.zonas[zona];
  const pos =
    indice === undefined || !Number.isFinite(indice)
      ? destinoLista.length
      : acotar(Math.trunc(indice), 0, destinoLista.length);
  destinoLista.splice(pos, 0, panel);
  return res;
}

/** Cierra un panel recordando de qué zona salió. */
export function cerrar(a: Acople, panel: PanelId): Acople {
  const res = clonar(a);
  const z = zonaDe(res, panel);
  if (!z) {
    if (!(panel in res.cerrados)) res.cerrados[panel] = ZONA_FABRICA[panel];
    return res;
  }
  res.zonas[z] = res.zonas[z].filter((p) => p !== panel);
  res.cerrados[panel] = z;
  delete res.partes[panel];
  for (const p of res.zonas[z]) delete res.partes[p];
  return res;
}

/** Reabre un panel cerrado al final de la zona de la que salió. */
export function abrir(a: Acople, panel: PanelId): Acople {
  const res = clonar(a);
  const actual = zonaDe(res, panel);
  if (!actual) {
    const z = res.cerrados[panel] ?? ZONA_FABRICA[panel];
    delete res.cerrados[panel];
    res.zonas[z].push(panel);
    delete res.partes[panel];
    for (const p of res.zonas[z]) delete res.partes[p];
  } else {
    delete res.cerrados[panel];
  }
  return res;
}

/** Alterna el estado plegado de un panel. */
export function alternarPlegado(a: Acople, panel: PanelId): Acople {
  const res = clonar(a);
  if (res.plegados.includes(panel)) {
    res.plegados = res.plegados.filter((p) => p !== panel);
  } else {
    res.plegados.push(panel);
  }
  return res;
}

/** Cambia el tamaño de una zona acotando `izq`/`der` a 240..520 y `abajo` a 160..`limite`. */
export function redimensionar(a: Acople, zona: Zona, px: number, limite?: number): Acople {
  const res = clonar(a);
  if (!Number.isFinite(px)) return res;
  if (zona === "izq" || zona === "der") {
    res.tam[zona] = acotar(px, ANCHO_MIN, ANCHO_MAX);
  } else {
    const max = limite !== undefined && Number.isFinite(limite) ? Math.max(ALTO_MIN, limite) : ALTO_MAX;
    res.tam.abajo = acotar(px, ALTO_MIN, max);
  }
  return res;
}

/** Mueve el divisor entre `panelDeArriba` y el panel siguiente en `zona` sin dejar ninguno bajo 120 px. */
export function repartir(a: Acople, zona: Zona, panelDeArriba: PanelId, deltaPx: number, largoZona: number): Acople {
  const res = clonar(a);
  if (!Number.isFinite(deltaPx) || !Number.isFinite(largoZona) || largoZona <= 0) return res;

  const lista = res.zonas[zona];
  const idx = lista.indexOf(panelDeArriba);
  if (idx < 0 || idx + 1 >= lista.length) return res;

  const panelDeAbajo = lista[idx + 1];
  if (res.plegados.includes(panelDeArriba) || res.plegados.includes(panelDeAbajo)) return res;

  const desplegados = lista.filter((p) => !res.plegados.includes(p));
  const pesoDe = (p: PanelId): number => {
    const v = res.partes[p];
    return typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 1;
  };
  const sumaPesos = desplegados.reduce((acc, p) => acc + pesoDe(p), 0);
  if (sumaPesos <= 0) return res;

  const pxActual = (p: PanelId): number => (largoZona * pesoDe(p)) / sumaPesos;
  const ha = pxActual(panelDeArriba);
  const hb = pxActual(panelDeAbajo);
  const totalPar = ha + hb;
  if (totalPar < 2 * PANEL_MIN) return res;

  const nuevoA = acotar(ha + deltaPx, PANEL_MIN, totalPar - PANEL_MIN);
  const nuevoB = totalPar - nuevoA;

  for (const p of desplegados) {
    if (p === panelDeArriba) res.partes[p] = nuevoA;
    else if (p === panelDeAbajo) res.partes[p] = nuevoB;
    else res.partes[p] = pxActual(p);
  }
  return res;
}

/** Normaliza cualquier entrada arbitraria devolviendo siempre un `Acople` válido. */
export function normalizar(x: unknown): Acople {
  if (!esObjeto(x)) return acopleDeFabrica();

  const zonas: Record<Zona, PanelId[]> = { izq: [], der: [], abajo: [] };
  const vistos = new Set<PanelId>();

  if (esObjeto(x.zonas)) {
    for (const z of ZONAS) {
      const lista = x.zonas[z];
      if (!Array.isArray(lista)) continue;
      for (const item of lista) {
        if (esPanelId(item) && !vistos.has(item)) {
          zonas[z].push(item);
          vistos.add(item);
        }
      }
    }
  }

  const cerrados: Partial<Record<PanelId, Zona>> = {};
  if (esObjeto(x.cerrados)) {
    for (const p of PANELES) {
      if (vistos.has(p) || !Object.prototype.hasOwnProperty.call(x.cerrados, p)) continue;
      const val = x.cerrados[p];
      if (val !== undefined && val !== null && val !== false) {
        cerrados[p] = esZona(val) ? val : ZONA_FABRICA[p];
        vistos.add(p);
      }
    }
  }

  // Un acomodo guardado antes de «Misión»: toma el lugar de «Contexto» (abierto, cerrado o plegado como estaba) y «Contexto» queda cerrado.
  const antesDeMision = !vistos.has("mision");
  if (antesDeMision) {
    const zona = ZONAS.find((z) => zonas[z].includes("contexto"));
    if (zona) {
      zonas[zona][zonas[zona].indexOf("contexto")] = "mision";
      cerrados.contexto = zona;
    } else if (cerrados.contexto) {
      cerrados.mision = cerrados.contexto;
    } else {
      zonas[ZONA_FABRICA.mision].unshift("mision");
      cerrados.contexto = ZONA_FABRICA.contexto;
    }
    vistos.add("mision");
    vistos.add("contexto");
  }

  // Un acomodo guardado antes de que existiera «Tablero»: aparece plegado (sólo su encabezado), sin comerle lugar a los demás.
  const tableroNuevo = !vistos.has("tablero");
  for (const p of PANELES) {
    if (!vistos.has(p)) {
      zonas[ZONA_FABRICA[p]].push(p);
      vistos.add(p);
    }
  }

  const rawTam = esObjeto(x.tam) ? x.tam : null;
  const tamNum = (z: Zona, min: number, max: number): number => {
    const v = rawTam?.[z];
    return typeof v === "number" && Number.isFinite(v) ? acotar(v, min, max) : TAM_DEFECTO[z];
  };
  const tam: Record<Zona, number> = {
    izq: tamNum("izq", ANCHO_MIN, ANCHO_MAX),
    der: tamNum("der", ANCHO_MIN, ANCHO_MAX),
    abajo: tamNum("abajo", ALTO_MIN, ALTO_MAX),
  };

  const partes: Partial<Record<PanelId, number>> = {};
  if (esObjeto(x.partes)) {
    for (const p of PANELES) {
      if (p in cerrados) continue;
      const v = x.partes[p];
      if (typeof v === "number" && Number.isFinite(v) && v > 0) {
        partes[p] = v;
      }
    }
  }
  // «Misión» hereda también el tamaño de «Contexto»: con los demás en px, un peso de 1 la dejaría aplastada.
  if (antesDeMision && !("mision" in cerrados) && esObjeto(x.partes)) {
    const v = x.partes.contexto;
    if (typeof v === "number" && Number.isFinite(v) && v > 0) partes.mision = v;
  }

  let plegados: PanelId[];
  if (Array.isArray(x.plegados)) {
    const vistosPleg = new Set<PanelId>();
    plegados = [];
    for (const item of x.plegados) {
      if (esPanelId(item) && !vistosPleg.has(item)) {
        plegados.push(item);
        vistosPleg.add(item);
      }
    }
    if (tableroNuevo && !vistosPleg.has("tablero")) plegados.push("tablero");
  } else {
    // Sin nada guardado sobre plegados: cupo y tablero plegados (si están a la vista no le comen lugar a «Misión»).
    plegados = ["cupo", "tablero"];
  }
  if (antesDeMision && plegados.includes("contexto")) plegados = plegados.map((p) => (p === "contexto" ? "mision" : p));

  // Lo guardado antes de la versión 2 (también lo que ya había migrado a «Misión»): con ella a la vista, «Cupo» y «Tablero» salen de la
  // columna derecha y de la suya (repiten lo que ella ya trae), y ella se queda con el alto. Siguen en el menú de paneles.
  if (x.version !== VERSION_ACOPLE) {
    const suya = ZONAS.find((z) => zonas[z].includes("mision"));
    if (suya) {
      for (const p of ["cupo", "tablero"] as const) {
        const z = ZONAS.find((v) => zonas[v].includes(p));
        if (!z || (z !== "der" && z !== suya)) continue;
        zonas[z] = zonas[z].filter((v) => v !== p);
        cerrados[p] = z;
        delete partes[p];
      }
      if (suya === "der" || cerrados.cupo === suya || cerrados.tablero === suya) {
        delete partes.mision;
        plegados = plegados.filter((p) => p !== "mision");
      }
    }
  }

  return { zonas, tam, partes, plegados, cerrados, version: VERSION_ACOPLE };
}

const enRect = (r: Rect, x: number, y: number): boolean => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;

const indiceEnZona = (zona: Zona, paneles: readonly Rect[], x: number, y: number): number => {
  const horizontal = zona === "abajo";
  const pos = horizontal ? x : y;
  for (let i = 0; i < paneles.length; i++) {
    const r = paneles[i];
    const mid = horizontal ? (r.left + r.right) / 2 : (r.top + r.bottom) / 2;
    if (pos < mid) return i;
  }
  return paneles.length;
};

/** Calcula en qué zona e índice cae el puntero `(x, y)`, o `null` sobre el centro o fuera de la ventana. */
export function destino(geo: GeoDestino, x: number, y: number): Destino | null {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  const v = geo.ventana;
  if (!enRect(v, x, y)) return null;

  for (const z of ZONAS) {
    const r = geo.zonas[z];
    if (r && enRect(r, x, y)) {
      return { zona: z, indice: indiceEnZona(z, geo.paneles[z] ?? [], x, y) };
    }
  }

  const franjas: Record<Zona, Rect> = {
    izq: { left: v.left, top: v.top, right: Math.min(v.right, v.left + FRANJA_VACIA), bottom: v.bottom },
    der: { left: Math.max(v.left, v.right - FRANJA_VACIA), top: v.top, right: v.right, bottom: v.bottom },
    abajo: { left: v.left, top: Math.max(v.top, v.bottom - FRANJA_VACIA), right: v.right, bottom: v.bottom },
  };

  for (const z of ZONAS) {
    if (geo.zonas[z] === null && enRect(franjas[z], x, y)) {
      return { zona: z, indice: 0 };
    }
  }

  return null;
}

/** Construye el acomodo inicial a partir de los valores viejos de la barra lateral. */
export function desdeViejo(viejo: { ancho?: number | null; abierta?: boolean | null }): Acople {
  let res = acopleDeFabrica();
  if (typeof viejo.ancho === "number" && Number.isFinite(viejo.ancho)) {
    res = redimensionar(res, "izq", viejo.ancho);
  }
  if (viejo.abierta === false) {
    res = cerrar(res, "chats");
  }
  return res;
}

export type RenglonMenuPanel = {
  zona: Zona;
  deshabilitada: boolean;
};

export type RenglonMenuPaneles = {
  panel: PanelId;
  abierto: boolean;
  zona: Zona | null;
};

export type CajaRelativa = {
  left: number;
  top: number;
  width: number;
  height: number;
};

const CLAVE_BARRA_ANCHO = "hilos:barra:ancho";
const CLAVE_BARRA_ABIERTA = "hilos:barra:abierta";

// Paneles visibles en zona, filtrados por los que existen en vivos.
export function panelesEnZona(a: Acople, zona: Zona, vivos: readonly PanelId[]): PanelId[] {
  const vivosSet = new Set(vivos);
  return a.zonas[zona].filter((p) => vivosSet.has(p));
}

// Indica si todos los paneles visibles de zona están plegados (para colapsar la zona de abajo a su encabezado).
export function zonaTodoPlegado(a: Acople, zona: Zona, vivos: readonly PanelId[]): boolean {
  const lista = panelesEnZona(a, zona, vivos);
  return lista.length > 0 && lista.every((p) => a.plegados.includes(p));
}

export const ANCHO_CENTRO_MIN = 416; // 26rem en px de letra 13
export const ANCHO_TIRA = 44; // 2.75rem en px de letra 13
export const ANCHO_DIVISOR = 8; // 0.5rem (--esp-2) en px de letra 13

export type EstadoCostado = {
  /** Si la zona tiene al menos un panel visible. */
  visible: boolean;
  /** Si la zona ya está como tira porque todos sus paneles están plegados. */
  todoPlegado: boolean;
  /** Ancho guardado de la zona en px de letra 13. */
  tam: number;
};

export type DisposicionCostados = {
  /** Zonas de costado forzadas a mostrarse como tira por falta de espacio. */
  forzadas: Record<"izq" | "der", boolean>;
  /** Ancho efectivo (en px de letra 13) de cada costado abierto, o `null` si está vacío o en tira. */
  anchos: Record<"izq" | "der", number | null>;
};

/**
 * Calcula cómo entran las zonas izquierda y derecha garantizando al menos `ANCHO_CENTRO_MIN` (26 rem) para el centro:
 * 1. Con sus tamaños guardados si alcanzan.
 * 2. Si no, achicando los costados abiertos proporcionalmente hasta `ANCHO_MIN` (240).
 * 3. Si aun así no entra, pasando la zona derecha a tira forzada (`ANCHO_TIRA`).
 * 4. Si todavía no alcanza con la izquierda al mínimo, pasando también la izquierda a tira forzada.
 */
export function disposicionCostados(
  anchoDisponible: number,
  costados: Record<"izq" | "der", EstadoCostado>,
): DisposicionCostados {
  const anchoBase = (z: "izq" | "der"): number | null =>
    costados[z].visible && !costados[z].todoPlegado ? acotar(costados[z].tam, ANCHO_MIN, ANCHO_MAX) : null;

  if (!Number.isFinite(anchoDisponible)) {
    return {
      forzadas: { izq: false, der: false },
      anchos: { izq: anchoBase("izq"), der: anchoBase("der") },
    };
  }

  const abiertaIzq = costados.izq.visible && !costados.izq.todoPlegado;
  const abiertaDer = costados.der.visible && !costados.der.todoPlegado;
  const wIzq = anchoBase("izq") ?? 0;
  const wDer = anchoBase("der") ?? 0;

  const divisores = (costados.izq.visible ? ANCHO_DIVISOR : 0) + (costados.der.visible ? ANCHO_DIVISOR : 0);
  const tirasPlegadas =
    (costados.izq.visible && costados.izq.todoPlegado ? ANCHO_TIRA : 0) +
    (costados.der.visible && costados.der.todoPlegado ? ANCHO_TIRA : 0);
  const libre = anchoDisponible - ANCHO_CENTRO_MIN - divisores - tirasPlegadas;

  if (abiertaIzq && abiertaDer) {
    if (wIzq + wDer <= libre) {
      return { forzadas: { izq: false, der: false }, anchos: { izq: wIzq, der: wDer } };
    }
    if (2 * ANCHO_MIN <= libre) {
      const excIzq = Math.max(0, wIzq - ANCHO_MIN);
      const excDer = Math.max(0, wDer - ANCHO_MIN);
      const totalExc = excIzq + excDer;
      const extra = libre - 2 * ANCHO_MIN;
      const nuevoIzq =
        totalExc > 0 ? acotar(Math.round(ANCHO_MIN + (extra * excIzq) / totalExc), ANCHO_MIN, wIzq) : ANCHO_MIN;
      const nuevoDer = acotar(Math.floor(libre - nuevoIzq), ANCHO_MIN, wDer);
      return { forzadas: { izq: false, der: false }, anchos: { izq: nuevoIzq, der: nuevoDer } };
    }
    // Primero pasa la zona derecha a tira forzada; la izquierda intenta quedarse abierta.
    const libreSinDer = libre - ANCHO_TIRA;
    if (libreSinDer >= wIzq) {
      return { forzadas: { izq: false, der: true }, anchos: { izq: wIzq, der: null } };
    }
    if (libreSinDer >= ANCHO_MIN) {
      return { forzadas: { izq: false, der: true }, anchos: { izq: Math.floor(libreSinDer), der: null } };
    }
    return { forzadas: { izq: true, der: true }, anchos: { izq: null, der: null } };
  }

  if (abiertaIzq) {
    if (wIzq <= libre) return { forzadas: { izq: false, der: false }, anchos: { izq: wIzq, der: null } };
    if (ANCHO_MIN <= libre) return { forzadas: { izq: false, der: false }, anchos: { izq: Math.floor(libre), der: null } };
    return { forzadas: { izq: true, der: false }, anchos: { izq: null, der: null } };
  }

  if (abiertaDer) {
    if (wDer <= libre) return { forzadas: { izq: false, der: false }, anchos: { izq: null, der: wDer } };
    if (ANCHO_MIN <= libre) return { forzadas: { izq: false, der: false }, anchos: { izq: null, der: Math.floor(libre) } };
    return { forzadas: { izq: false, der: true }, anchos: { izq: null, der: null } };
  }

  return { forzadas: { izq: false, der: false }, anchos: { izq: null, der: null } };
}

const soloChats = (paneles: readonly PanelId[]): boolean => paneles.length === 1 && paneles[0] === "chats";

/**
 * El riel enmarca a Chats sólo si ocupa la izquierda por sí solo y está desplegado.
 * Mientras se ve en el cajón sigue en tira forzada. Antes de medir vale el acomodo guardado.
 */
export function rielEnmarcaChats(
  a: Acople,
  vivos: readonly PanelId[],
  disposicion: DisposicionCostados | null = null,
): boolean {
  return soloChats(panelesEnZona(a, "izq", vivos)) && !a.plegados.includes("chats") && !disposicion?.forzadas.izq;
}

/**
 * Si el ancho disponible incluye el riel, pasá su ancho compacto. Si se midió aparte, omitilo.
 * Con Chats solo, el riel entra en la columna o comparte su tira. El cajón se superpone al centro.
 */
export function disposicionAcople(
  a: Acople,
  vivos: readonly PanelId[],
  anchoDisponible: number,
  anchoRiel = 0,
): DisposicionCostados {
  const izq = panelesEnZona(a, "izq", vivos);
  const der = panelesEnZona(a, "der", vivos);
  const plegadaIzq = zonaTodoPlegado(a, "izq", vivos);
  let extraRiel = Number.isFinite(anchoRiel) ? Math.max(0, anchoRiel) : 0;
  if (soloChats(izq)) {
    // Desplegado ya entra en la columna. Si se plegó, disposicionCostados ya reserva ANCHO_TIRA.
    extraRiel = plegadaIzq ? Math.max(0, extraRiel - ANCHO_TIRA) : 0;
  }
  return disposicionCostados(anchoDisponible - extraRiel, {
    izq: { visible: izq.length > 0, todoPlegado: plegadaIzq, tam: a.tam.izq },
    der: { visible: der.length > 0, todoPlegado: zonaTodoPlegado(a, "der", vivos), tam: a.tam.der },
  });
}

/**
 * Cómo va el riel: `marco` (columna única, con Chats adentro), `plegado` (la columna achicada a monogramas: Chats no se dibuja)
 * o `clasico` (riel aparte y Chats como cualquier panel).
 */
export type EstadoRiel = "marco" | "plegado" | "clasico";

/** Anchos del riel aparte en px de letra 13 (14rem y 4rem, riel-lista.css). */
export const ANCHO_RIEL = { ancho: 224, angosto: 64 } as const;

/**
 * `anchoTotal` incluye el riel (`null`: todavía sin medir). `anchoClasico` es lo que ocupa el riel cuando va aparte; `plegado`,
 * que la persona lo achicó (Ctrl+B). Si la columna no entra, vale lo clásico.
 */
export function disposicionConRiel(
  a: Acople,
  vivos: readonly PanelId[],
  anchoTotal: number | null,
  anchoClasico: number,
  plegado: boolean,
): { estado: EstadoRiel; disposicion: DisposicionCostados | null } {
  const columna = anchoTotal === null ? null : disposicionAcople(a, vivos, anchoTotal);
  if (rielEnmarcaChats(a, vivos, columna)) {
    if (!plegado) return { estado: "marco", disposicion: columna };
    const resto = anchoTotal === null ? null : disposicionAcople(cerrar(a, "chats"), vivos, anchoTotal - ANCHO_RIEL.angosto - ANCHO_DIVISOR);
    return { estado: "plegado", disposicion: resto };
  }
  const aparte = anchoTotal === null ? null : disposicionAcople(a, vivos, anchoTotal - anchoClasico - ANCHO_DIVISOR);
  return { estado: "clasico", disposicion: aparte };
}

// Un divisor entre dos paneles queda inerte si alguno de los dos está plegado.
export function divisorPanelInerte(a: Acople, panelA: PanelId, panelB: PanelId): boolean {
  return a.plegados.includes(panelA) || a.plegados.includes(panelB);
}

// Devuelve el tamaño de zona al valor de fábrica.
export function restablecerZona(a: Acople, zona: Zona): Acople {
  const res = clonar(a);
  res.tam[zona] = TAM_DEFECTO[zona];
  return res;
}

// Vuelve al reparto parejo los paneles de zona borrando sus pesos manuales.
export function restablecerPartes(a: Acople, zona: Zona): Acople {
  const res = clonar(a);
  for (const p of res.zonas[zona]) delete res.partes[p];
  return res;
}

// Renglones del menú "…" de un panel: las tres zonas, marcando como deshabilitada donde ya está.
export function renglonesMenuPanel(a: Acople, panel: PanelId): RenglonMenuPanel[] {
  const actual = zonaDe(a, panel);
  return ZONAS.map((zona) => ({ zona, deshabilitada: actual === zona }));
}

// Renglones del menú "Paneles" según vivos: sólo los paneles vivos, con su estado actual.
export function renglonesMenuPaneles(a: Acople, vivos: readonly PanelId[]): RenglonMenuPaneles[] {
  const vistos = new Set<PanelId>();
  const res: RenglonMenuPaneles[] = [];
  for (const p of vivos) {
    if (!esPanelId(p) || vistos.has(p)) continue;
    vistos.add(p);
    const zona = zonaDe(a, p);
    res.push({ panel: p, abierto: zona !== null, zona });
  }
  return res;
}

// Lee el acomodo guardado en CLAVE_ACOPLE o migra desde las claves viejas de la barra lateral.
export function leerAcople(leer: (clave: string) => string | null): Acople {
  const crudo = leer(CLAVE_ACOPLE);
  if (crudo !== null) {
    try {
      return normalizar(JSON.parse(crudo));
    } catch {
      return acopleDeFabrica();
    }
  }
  const crudoAncho = leer(CLAVE_BARRA_ANCHO);
  const numAncho = crudoAncho !== null ? Number(crudoAncho) : NaN;
  const ancho = Number.isFinite(numAncho) && numAncho > 0 ? numAncho : null;
  const crudoAbierta = leer(CLAVE_BARRA_ABIERTA);
  const abierta = crudoAbierta === null ? null : crudoAbierta !== "0";
  return desdeViejo({ ancho, abierta });
}

const aCajaRelativa = (r: Rect, v: Rect): CajaRelativa => ({
  left: r.left - v.left,
  top: r.top - v.top,
  width: Math.max(0, r.right - r.left),
  height: Math.max(0, r.bottom - r.top),
});

// Rectángulos relativos a geo.ventana para dibujar las zonas de soltar al arrastrar.
export function cajasSoltar(geo: GeoDestino): Record<Zona, CajaRelativa> {
  const v = geo.ventana;
  const anchoV = Math.max(0, v.right - v.left);
  const altoV = Math.max(0, v.bottom - v.top);

  const izq = geo.zonas.izq
    ? aCajaRelativa(geo.zonas.izq, v)
    : { left: 0, top: 0, width: Math.min(FRANJA_VACIA, anchoV), height: altoV };

  const der = geo.zonas.der
    ? aCajaRelativa(geo.zonas.der, v)
    : { left: Math.max(0, anchoV - FRANJA_VACIA), top: 0, width: Math.min(FRANJA_VACIA, anchoV), height: altoV };

  let abajo: CajaRelativa;
  if (geo.zonas.abajo) {
    abajo = aCajaRelativa(geo.zonas.abajo, v);
  } else {
    const minLeft = geo.zonas.izq ? izq.left + izq.width : 0;
    const maxRight = geo.zonas.der ? der.left : anchoV;
    abajo = {
      left: minLeft,
      top: Math.max(0, altoV - FRANJA_VACIA),
      width: Math.max(0, maxRight - minLeft),
      height: Math.min(FRANJA_VACIA, altoV),
    };
  }

  return { izq, der, abajo };
}

// Posición relativa a geo.ventana de la línea de inserción entre paneles al arrastrar, o null si la zona está vacía.
export function barraInsercion(geo: GeoDestino, dest: Destino): CajaRelativa | null {
  const paneles = geo.paneles[dest.zona] ?? [];
  if (paneles.length === 0) return null;
  const v = geo.ventana;
  const horizontal = dest.zona === "abajo";
  const antes = dest.indice < paneles.length;
  const r = antes ? paneles[dest.indice] : paneles[paneles.length - 1];
  if (horizontal) {
    return {
      left: (antes ? r.left - 5 : r.right + 2) - v.left,
      top: r.top - v.top,
      width: 3,
      height: Math.max(0, r.bottom - r.top),
    };
  }
  return {
    left: r.left - v.left,
    top: (antes ? r.top - 5 : r.bottom + 2) - v.top,
    width: Math.max(0, r.right - r.left),
    height: 3,
  };
}
