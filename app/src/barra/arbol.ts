// El árbol de la barra: carpeta de proyecto → líder → sus workers. Los líderes
// son las sesiones de Claude Code con las que habla el usuario; los workers, las
// corridas de `pa` que lanzó cada uno (`jefe_id`). Puro: lo prueba
// `tests/arbol.test.ts`.
import { cerrable, cerrado, esShark, GENERAL, SHARK, type Caido, type Estado, type Hilo, type Leidos, type Lider, type Orden } from "../datos/contrato.ts";
import { fraseConocida, t } from "../i18n/index.ts";
import { compararActivas, flotar, repartir, type Foto } from "./activas.ts";
import { modoOrden, porManual, type ModoOrden } from "./orden.ts";
import type { Recientes } from "./recientes.ts";
import { dondeSeVe } from "../../electron/reemplazos.ts";

/** Un líder sin workers a la vista, sin responder y sin actividad en esto, va plegado en "N líderes en espera". */
export const ESPERA_S = 30 * 60;
/**
 * El único corte por antigüedad de la barra: pasada una semana sin actividad algo se da por muerto, y recién ahí cambia de lugar.
 * Un líder sin proceso (cerrado, dormido o muerto) y sin workers a la vista, con más de esto sin actividad, va plegado al final de su
 * carpeta en "N dormidos"; un worker cuyo líder ya no vive se muestra (bajo su líder sin proceso, o en "sin líder") hasta esto.
 * Nada se esconde por tiempo, sólo se pliega, y ninguna otra constante de antigüedad corta antes (ni 6 h, ni "ayer"): un día calendario no cuenta.
 */
export const MUERTO_S = 7 * 24 * 3600;

export type Item = { h: Hilo; estado: Estado };

/**
 * Lo que cuelga dentro de una carpeta: un líder con sus workers, los huérfanos
 * ("sin líder") o lo que lanzó el usuario sin líder (la app). `vivas` se ve siempre:
 * lo que trabaja y lo que pide algo. `viejas` es lo que terminó y se esconde
 * solo (`seOculta`): va plegado en "N terminados" o en "N terminadas". Bajo
 * un líder, en la barra (`plegarTerminados`), también lo que murió o frenó
 * `pa`, en "N terminados". Lo que `pa` ya cerró (integrado, archivado, …) se va
 * a "Cerrados".
 */
export type Rama = {
  clave: string;
  /**
   * "sinjefe": lo que `pa` lanzó sin jefe (jefe vacío, o un id que no es de nadie que conozcamos ni tenga nombre). Va en su propio
   * grupo «sin jefe», nunca colgado de un líder del mismo proyecto. "huerfanos": su líder ya no está (con nombre).
   */
  tipo: "lider" | "huerfanos" | "sueltas" | "sinjefe";
  lider: Lider | null;
  vivas: Item[];
  viejas: Item[];
  /**
   * Sólo en "sin líder": quién lanzó lo que cuelga acá, por nombre. `muertos`, los líderes
   * que murieron sin cerrar (los mataron, se colgó la máquina); `idos`, los que ya no están.
   */
  muertos?: string[];
  idos?: string[];
  /** Los suyos que fallaron, apartados en su línea «N fallaron» (`sin-terminar.ts`). */
  fallidos?: Item[];
};

/**
 * `ramas`: los líderes en su orden fijo (`ordenLideres`) y, al final, lo suelto y lo huérfano.
 * `espera`: los líderes ociosos, plegados al final en "N líderes en espera"
 * (pliegue de clave `espera:<proyecto>`). `dormidos`: los sin proceso de más de una semana, plegados
 * después de ésos en "N dormidos" (`dormidos:<proyecto>`).
 */
export type Carpeta = {
  proyecto: string;
  ramas: Rama[];
  espera: Rama[];
  dormidos: Rama[];
  cuenta: number;
  /** Lo último que se usó en esta carpeta (epoch s; en "Recientes" es lo que la ordena). */
  reciente?: number;
  /** Los líderes de esta carpeta que hoy están en "Activas" (calientes): no se ven acá, pero conservan su lugar en el orden. */
  calientes?: Lider[];
};

/** La clave de "Activas" entre las carpetas plegables (`colapsados`): no es un proyecto, no puede chocar con un slug. */
export const ACTIVAS = "\u0001activas";

/** La clave del pliegue de los líderes en espera de una carpeta. */
export const claveEspera = (proyecto: string) => `espera:${proyecto}`;
/** La clave del pliegue de los líderes dormidos de una carpeta. */
export const claveDormidos = (proyecto: string) => `dormidos:${proyecto}`;

/** La clave del pliegue de «Archivados (N)» de una carpeta (cerrado de fábrica). */
export const claveArchivados = (proyecto: string) => `archivados:${proyecto}`;

/** El Settle de un líder se guarda junto a lo leído (`leidos.json`), con este prefijo: id → epoch del Settle. */
export const SETTLE = "settle:";

/** Mapa de líderes settleados vigentes (`ts > 0`): una marca puesta en `0` al retomar un chat del historial no lo oculta. */
export const settleadosDe = (leidos: Leidos): Map<string, number> =>
  new Map(Object.entries(leidos).flatMap(([k, ts]) => (k.startsWith(SETTLE) && ts > 0 ? [[k.slice(SETTLE.length), ts] as const] : [])));

/**
 * Cómo se ve el nombre de una carpeta: la del home (`GENERAL`, donde arranca
 * un líder nuevo) lleva el usuario del sistema o, si no se sabe, `home`; un
 * proyecto, su `titulo` del registry si tiene (a `pa` va siempre el nombre).
 */
export const nombreCarpeta = (proyecto: string, usuario: string | null | undefined, home: string, titulo?: string | null) =>
  proyecto === GENERAL ? usuario?.trim() || home : titulo?.trim() || proyecto;

export type Arbol = {
  /** "Activas": las ramas de los líderes calientes de todas las carpetas, juntas arriba (`activas.ts`). Vacío buscando o sin foto. */
  activas: Rama[];
  carpetas: Carpeta[];
  /** Lo cerrado que no quedó en ningún árbol: "Cerrados · N", al fondo. */
  cerrados: Item[];
  /** Los líderes de la barra por id (también los que quedaron sin proceso), con la carpeta que les tocó. */
  lideres: Map<string, Lider>;
  /** Los que se hacen cargo de sus workers: todos menos los que quedaron sin proceso (`caido`). */
  aCargo: Set<string>;
  /** Los reemplazos con que se armó (retirado → reemplazo): para ubicar por carpeta un hilo cuyo `proyecto` es el de `pa`. */
  reemplazos?: ReadonlyMap<string, string>;
  /**
   * Las carpetas que se decidieron en esta pasada sin que nadie las eligiera (por los workers o por el primer mensaje) y
   * todavía no están en `fijadas`: quien arma la barra las guarda con el líder y a partir de ahí no se recalculan.
   */
  decididas: Map<string, string>;
};

/** Cuándo terminó (o empezó, si sigue); lo que murió, cuándo lo vio morir la app (si lo vio). */
export const fin = (h: Hilo) => h.murio_en ?? h.inicio + (h.duracion_s ?? 0);

/** La lanzó un líder: lo que pregunte es para el líder, no para el usuario. */
export const deLider = (h: Hilo) => h.origen === "jefe";

/** Pasado esto desde su arranque, un worker sin datos deja de ser "Arrancando…": ya no es que `pa` no los escribió todavía. */
export const ARRANQUE_S = 120;

/**
 * Recién lanzado: `pa --hilos` lo lista antes de escribir su `.hilo` (tarea, líder, rama) y la app lo
 * pinta desde el evento de arranque (`Hilo.arrancando`). Mientras faltan sus datos dice "Arrancando…", no
 * "Sin tarea / sin líder / sin rama".
 */
export const arrancando = (h: Pick<Hilo, "tarea" | "estado" | "rama" | "inicio" | "arrancando" | "en_cola">, ahora: number) =>
  h.estado === "trabajando" && !h.en_cola && !h.tarea && !h.rama && (h.arrancando === true || ahora - h.inicio < ARRANQUE_S);

/** Lo frenó a propósito `pa --parar`: lo lista como `murio`, pero no se cayó ni falló. */
export const frenado = (it: Item) => it.estado === "murio" && it.h.frenado_en != null;

/** El estado que se muestra. Sólo pide algo al usuario ("Te necesita") lo que no lanzó un líder. */
export function estadoVisto(h: Hilo, optimista?: Estado): Estado {
  const e = optimista ?? h.estado;
  return e === "decision" && deLider(h) ? "listo" : e;
}

/** Frenó por falta de información y nadie le contestó a tiempo: ya no pide nada. */
export const faltaVencida = (it: Item) => it.estado === "falta-info" && it.h.falta_vencida === true;
/** Frenó por falta de información y todavía espera respuesta. */
export const esperaInfo = (it: Item) => it.estado === "falta-info" && !it.h.falta_vencida;

/** Trabajando, trabado o en cola. */
export const activo = (it: Item) => it.estado === "trabajando" || it.estado === "colgado" || it.h.en_cola;
/** Terminó bien y dejó commits en una rama: nadie los integró ni los descartó. */
export const dejoRama = (it: Item) => !activo(it) && (it.estado === "listo" || it.estado === "entregado") && !!it.h.rama && it.h.commits > 0 && !esFallo(it);

/**
 * ¿Se esconde solo? (B15) Lo que terminó y no le pide nada al usuario no ocupa la
 * barra. Queda a la vista lo que trabaja (o está trabado o en cola), lo que
 * falló y, si no hay un líder vivo que se haga cargo (`conLider`), lo que
 * espera una decisión y lo que dejó una rama con commits sin integrar.
 */
export function seOculta(it: Item, conLider: boolean, ahora?: number): boolean {
  // Le falta información: no se pliega en «N terminados», el chip es lo que dice que el trabajo quedó a medias.
  if (activo(it) || it.estado === "murio" || it.estado === "falta-info") return false;
  // Entregó pero falló hace poco: no se pliega, «No terminó» no puede verse como un «Terminó» más.
  if (esFallo(it, ahora)) return false;
  if (conLider || cerrado(it.estado)) return true;
  // Sin líder la decisión es del usuario, aunque la haya lanzado uno (`estadoVisto` la muestra como terminada).
  if (it.estado === "decision" || it.h.estado === "decision") return false;
  return !(it.h.rama && it.h.commits > 0);
}

/**
 * Lo que se lista debajo de un líder (`plegarTerminados`): lo que trabaja (o está trabado o en cola) y lo que
 * espera al usuario ("te necesita"). Murió, terminó o `pa --parar` frenó se pliega en "N terminados"; lo que
 * falló y sigue pidiendo atención lo vuelve a subir `aRiel`. Una rama con commits sin integrar no ocupa la
 * barra: la lista el panel de Ramas.
 */
export const aLaVista = (it: Item, conLider: boolean): boolean => activo(it) || it.estado === "decision" || esperaInfo(it) || (!conLider && it.h.estado === "decision");

/**
 * Lo que pide atención en la lista (rediseño 0.4): un worker que falló (no lo frenó a propósito `pa --parar`) o que pide una
 * decisión, y un líder que pide o pregunta algo o que se cortó (`liderNecesita`). El resto (corriendo, terminó) queda calmo.
 */
export type Atencion = "fallo" | "decision";

/** Un `entregado` que falló sólo pide atención si terminó hace menos de esto: los viejos llevan palabra e ícono, pero no chip (B149). */
export const FALLO_RECIENTE_S = 86400;

/** Un worker entregado que falló (rc ≠ 0 o `is_error`): «No terminó». */
export const noTermino = (it: Item) => it.estado === "entregado" && it.h.fallo === true && !it.h.continua;

/** Falló y todavía cuenta: murió sin que lo frenara `pa --parar`, o entregó fallado hace menos de 24 h. `ahora` en epoch s (inyectable en tests). */
export const esFallo = (it: Item, ahora: number = Math.floor(Date.now() / 1000)) =>
  (it.estado === "murio" && !frenado(it)) || (noTermino(it) && ahora - fin(it.h) < FALLO_RECIENTE_S);

/** `resueltos` (`atencion-vigente.ts`): los workers que ya no piden atención (fallo relanzado, visto, decisión contestada). */
export const atencionItem = (it: Item, resueltos?: ReadonlySet<string>, ahora?: number): Atencion | null =>
  resueltos?.has(it.h.id) ? null : esFallo(it, ahora) ? "fallo" : it.estado === "decision" ? "decision" : null;

/**
 * Qué le pasa a un chat, de lo más urgente a lo menos: `espera` (necesita una respuesta), `corto` (se cortó y no sigue solo), `corre`, `listo`
 * (terminó y no necesita nada) y `sigue` (retoma solo). `null`: quieto, sin nada que decir, o sin proceso.
 */
export type EstadoLider = "espera" | "corto" | "listo" | "corre" | "sigue";

type ParaEstado = Pick<Lider, "ocupado" | "caido" | "espera" | "pide" | "sigueSolo" | "subagentes">;

/** `vivos`: cuántos workers suyos siguen en marcha. Con alguno, un turno terminado no es «Terminó»: el chat retoma cuando le contesten. */
export function estadoLider(l: ParaEstado, vivos = 0): EstadoLider | null {
  if (l.caido) return null;
  const motivo = l.espera?.motivo;
  // Un permiso frena el turno por la mitad: hace falta la persona aunque el chat figure respondiendo. Lo demás se apaga al volver a responder.
  if (motivo === "pide") return "espera";
  if (!l.ocupado) {
    // `pide` sigue prendido aunque la pregunta ya se haya visto: falta contestarla.
    if (motivo === "pregunta" || l.pide) return "espera";
    if (motivo === "corto") return "corto";
  }
  if (l.ocupado || (l.subagentes ?? 0) > 0 || vivos > 0) return "corre";
  if (l.sigueSolo) return "sigue";
  return motivo === "listo" ? "listo" : null;
}

/** El chat no avanza sin la persona: pide o pregunta algo, o se cortó. Es lo único que cuentan «Te necesita» y sus números. */
export const liderNecesita = (l: ParaEstado): boolean => {
  const e = estadoLider(l);
  return e === "espera" || e === "corto";
};

/** Adónde lleva tocar un chip de resumen: el líder o worker, y qué hay que abrir para verlo (carpetas y pliegues). */
export type Destino = {
  id: string;
  lider: boolean;
  /** La rama del worker (la clave de su pliegue): abierta, sus filas se ven. */
  rama: string;
  /** Está entre lo que se ve siempre (`vivas`), no entre lo plegado en "N terminados". */
  viva: boolean;
  /** Carpeta (o "Activas") y pliegues de líderes en espera o dormidos que hay que abrir. */
  abrir: string[];
};
export type Pendientes = { fallos: Destino[]; esperan: Destino[] };

/** Lo que pide atención, en el orden en que se ve la lista (Activas, y cada carpeta con sus ramas, en espera y dormidos). */
export function pendientes(a: Arbol, resueltos?: ReadonlySet<string>): Pendientes {
  const out: Pendientes = { fallos: [], esperan: [] };
  const vistos = new Set<string>();
  const ver = (r: Rama, abrir: string[]) => {
    const conLider = r.tipo === "lider" && r.lider;
    if (conLider && liderNecesita(r.lider!) && !vistos.has(r.lider!.id)) {
      vistos.add(r.lider!.id);
      out.esperan.push({ id: r.lider!.id, lider: true, rama: r.clave, viva: true, abrir });
    }
    for (const [lista, viva] of [[r.vivas, true], [r.viejas, false]] as const)
      for (const it of lista) {
        const t = atencionItem(it, resueltos);
        if (!t || vistos.has(it.h.id)) continue;
        vistos.add(it.h.id);
        (t === "fallo" ? out.fallos : out.esperan).push({ id: it.h.id, lider: false, rama: r.clave, viva, abrir });
      }
  };
  for (const r of a.activas) ver(r, [ACTIVAS]);
  for (const c of a.carpetas) {
    for (const r of c.ramas) ver(r, [c.proyecto]);
    for (const r of c.espera) ver(r, [c.proyecto, claveEspera(c.proyecto)]);
    for (const r of c.dormidos) ver(r, [c.proyecto, claveDormidos(c.proyecto)]);
  }
  return out;
}

/**
 * ¿El worker tiene Settle propio? Sólo si terminó y no tiene un líder que se haga cargo
 * (viejo, lanzado desde la app, huérfano o de un líder sin proceso): los de un líder se van
 * con el Settle del líder. `lideres`: los que se hacen cargo (`Arbol.aCargo`).
 */
export const settleWorker = (h: Hilo, estado: Estado, lideres: { has(id: string): boolean }) =>
  cerrable(estado) && !(h.jefe_id && lideres.has(h.jefe_id));

/**
 * Qué ofrece el Settle propio de un worker. Lo que murió no se integra con tests a
 * ciegas: sin commits (o sin rama) no hay nada que perder y se quita de una; con
 * commits, el usuario elige entre Integrar y Quitar (este confirma). El resto, Settle.
 */
export type Salida = "settle" | "quitar" | "elegir";

export const salidaDe = (h: Pick<Hilo, "rama" | "commits">, estado: Estado): Salida =>
  estado !== "murio" ? "settle" : h.rama && (h.commits ?? 0) > 0 ? "elegir" : "quitar";

/** Lo que pide un botón del Settle propio: el Settle de siempre, o Integrar / Quitar de lo que murió. */
export type Como = "settle" | "integrar" | "quitar";

/** El Settle propio de un worker (`settleWorker`) y qué ofrece; `null` si no tiene. */
export const salidaWorker = (h: Hilo, estado: Estado, lideres: { has(id: string): boolean }): Salida | null =>
  settleWorker(h, estado, lideres) ? salidaDe(h, estado) : null;

/**
 * El error de `pa` en una fila: lo que dijo entero va al tooltip; en la fila, si es
 * largo, una clave corta (i18n) en vez de stderr cortado a mitad de palabra.
 * `null`: ya es corto, va tal cual.
 */
export function claveError(texto: string): `fila.error${"Conflictos" | "Ocupado" | "SinTests" | "Pa"}` | null {
  if (texto.length <= 48 && !texto.includes("\n")) return null;
  if (/conflict/i.test(texto)) return "fila.errorConflictos";
  if (/sigue viva|la está usando|sigue ocupado|reintentá/i.test(texto)) return "fila.errorOcupado";
  if (/no tiene `tests`/.test(texto)) return "fila.errorSinTests";
  return "fila.errorPa";
}

/**
 * Lo que se ve de un error de `pa` en una fila: el corto de `claveError`, o la frase simple si es de los
 * códigos que `pa` da seguido (`fraseConocida`) y no tenía uno propio; lo desconocido, crudo como hoy.
 */
export function errorCorto(texto: string): string {
  const k = claveError(texto);
  const frase = k === null || k === "fila.errorPa" ? fraseConocida(texto) : null;
  return frase ?? (k ? t(k) : texto);
}

/** Quitar: con rama, `pa --descartar` (borra la rama); sin rama no hay qué descartar y se archiva. */
export const comoQuitar = (h: Pick<Hilo, "rama">): "descartar" | "archivar" => (h.rama ? "descartar" : "archivar");

export type SettleLider = {
  /** Quieto: no responde y no tiene workers trabajando ni en cola. Si no, el botón no aparece. */
  puede: boolean;
  /** Los workers terminados que se archivan (`pa --archivar`). */
  archivar: string[];
  /** Cuántas ramas con commits quedan sin integrar: si hay, se confirma en línea antes. */
  ramas: number;
};

/** El Settle de un líder ("esta conversación terminó") con los workers que cuelgan de él. */
export function settleLider(l: Pick<Lider, "ocupado">, workers: Item[]): SettleLider {
  const terminados = workers.filter((it) => cerrable(it.estado) && !it.h.en_cola);
  return {
    puede: !l.ocupado && !workers.some(activo),
    archivar: terminados.map((it) => it.h.id),
    // Un `--seguir` trabaja sobre la rama del que retoma: se cuenta una vez.
    ramas: new Set(terminados.filter((it) => it.h.rama && it.h.commits > 0).map((it) => it.h.rama)).size,
  };
}

/** Para buscar: sin mayúsculas ni tildes ("Líder" = "lider"). */
export const normal = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Cuánto coincide `q` (ya `normal`) con lo mejor de `xs`: 3 igual, 2 empieza, 1 contiene, 0 nada. */
export function puntaje(q: string, ...xs: (string | null | undefined)[]): number {
  let n = 0;
  for (const x of xs) {
    if (!x) continue;
    const s = normal(x);
    n = Math.max(n, s === q ? 3 : s.startsWith(q) ? 2 : s.includes(q) ? 1 : 0);
  }
  return n;
}

const coincide = (q: string, ...xs: (string | null | undefined)[]) => puntaje(q, ...xs) > 0;

const porInicio = (a: Item, b: Item) => b.h.inicio - a.h.inicio;

/**
 * El orden de la barra es fijo: cada sesión tiene su lugar y no lo cambia por lo que
 * hace (quién escribió último, quién responde, quién tiene workers trabajando). Eso lo
 * dice el indicador de la fila, nunca la posición. Los líderes de una carpeta van por
 * cuándo se crearon, el más viejo arriba: uno nuevo entra al final y no corre a nadie.
 * Sale sólo de datos que no cambian, así que es el mismo tras relanzar y en el celular.
 * Lo único que lo cambia es el usuario arrastrando (`Opciones.orden`): eso gana sobre esto.
 */
export const ordenLideres = (a: Pick<Lider, "id" | "creado">, b: Pick<Lider, "id" | "creado">) =>
  a.creado - b.creado || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/**
 * Las carpetas, por el nombre que se ve (título del registry o nombre), sin mayúsculas
 * ni tildes; la del home va primera siempre (ahí vive Nuevo líder). Sin `localeCompare`:
 * el orden no depende del idioma de la máquina ni del navegador del celular.
 */
export function ordenCarpetas(a: string, b: string, titulos?: ReadonlyMap<string, string>): number {
  if (a === b) return 0;
  if (a === GENERAL || b === GENERAL) return a === GENERAL ? -1 : 1;
  const x = normal(titulos?.get(a)?.trim() || a);
  const y = normal(titulos?.get(b)?.trim() || b);
  return x < y ? -1 : x > y ? 1 : a < b ? -1 : 1;
}

/** Cómo se ordena lo que el usuario no movió a mano: el modo y, en "Recientes", la foto congelada de la actividad (`recientes.ts`). */
export type Criterio = { modo?: ModoOrden; recientes?: Recientes };

type DeOrden = Pick<Lider, "id" | "creado" | "actividad" | "nombre">;

/** La última actividad de un líder: la de la foto (congelada) o, si es nuevo y todavía no está, la de ahora. */
export const recienteLider = (l: Pick<Lider, "id" | "actividad">, c?: Criterio): number => c?.recientes?.lideres.get(l.id) ?? l.actividad;

/**
 * El orden de lo que no se movió a mano. Sin criterio, el fijo de siempre (`ordenLideres`). "Recientes": el que se usó
 * último arriba, y a igual, el fijo. "A-Z": por nombre, sin mayúsculas ni tildes.
 */
const porCriterioLideres = (c?: Criterio) => (a: DeOrden, b: DeOrden) => {
  if (!c?.modo) return ordenLideres(a, b);
  if (c.modo === "az") {
    const x = normal(a.nombre);
    const y = normal(b.nombre);
    return x < y ? -1 : x > y ? 1 : ordenLideres(a, b);
  }
  return recienteLider(b, c) - recienteLider(a, c) || ordenLideres(a, b);
};

/**
 * Las carpetas como se ven: la del home primera siempre (no se mueve), después las que el usuario
 * acomodó arrastrando, en ese orden, y al final las que nunca movió: por nombre o, en "Recientes",
 * la de lo más reciente primero (`reciente`: su última actividad, que sabe quien arma las carpetas).
 */
export function compararCarpetas(
  orden: Orden | undefined,
  titulos?: ReadonlyMap<string, string>,
  reciente?: (proyecto: string) => number,
): (a: string, b: string) => number {
  const porNombre = (a: string, b: string) => ordenCarpetas(a, b, titulos);
  const defecto = reciente && modoOrden(orden) !== "az" ? (a: string, b: string) => reciente(b) - reciente(a) || porNombre(a, b) : porNombre;
  const manual = porManual<string>(orden?.carpetas, (p) => p, defecto);
  return (a, b) => (a === b ? 0 : a === GENERAL || b === GENERAL ? (a === GENERAL ? -1 : 1) : manual(a, b));
}

/** Los líderes de una carpeta como se ven: los que el usuario acomodó arrastrando y, después, el resto (por creación, o por el modo si hay `recientes`). */
export const compararLideres = (orden: Orden | undefined, proyecto: string, recientes?: Recientes) =>
  porManual<DeOrden>(orden?.lideres[proyecto], (l) => l.id, porCriterioLideres(criterioDe(orden, recientes)));

/** El criterio de un orden: sin `recientes` (nadie midió actividad) rige el fijo de siempre. */
const criterioDe = (orden: Orden | undefined, recientes?: Recientes): Criterio | undefined =>
  recientes ? { modo: modoOrden(orden), recientes } : undefined;

/**
 * Todos los líderes de una carpeta en el orden que les toca, también los plegados en "N líderes
 * en espera": la lista entera sobre la que se mueve uno al arrastrarlo.
 */
export const lideresEnOrden = (c: Carpeta, orden: Orden | undefined, recientes?: Recientes): string[] =>
  [...c.ramas, ...c.espera, ...c.dormidos]
    .flatMap((r) => (r.lider ? [r.lider] : []))
    .concat(c.calientes ?? [])
    .sort(compararLideres(orden, c.proyecto, recientes))
    .map((l) => l.id);

/**
 * Los que se reordenan entre sí, en el orden en que se ven: los líderes de una carpeta (también los plegados
 * en espera) o, con `null`, las carpetas menos la del home, que va primera siempre. Sin esa carpeta, `null`.
 */
export function visiblesDe(grupos: readonly Carpeta[], orden: Orden, titulos: ReadonlyMap<string, string>, carpeta: string | null, recientes?: Recientes): string[] | null {
  if (carpeta === null)
    return grupos
      .map((x) => x.proyecto)
      .filter((p) => p !== GENERAL)
      .sort(compararCarpetas(orden, titulos, recientes ? (p) => grupos.find((x) => x.proyecto === p)?.reciente ?? 0 : undefined));
  const g = grupos.find((x) => x.proyecto === carpeta);
  return g ? lideresEnOrden(g, orden, recientes) : null;
}

/**
 * Los líderes que ya no están en la lista del main (cerraron, o los mataron y su sesión
 * ya no queda) pero dejaron algo a la vista: un worker que trabaja, falló, espera una
 * decisión o tiene una rama sin integrar (lo que `seOculta` no esconde), del último día.
 * Siguen en la barra con sus workers colgando, sin proceso (`caido`), para retomarlos.
 * "murio" si se sabe que lo mataron (`caidos`); si no, "cerro".
 */
export function lideresSinProceso(
  hilos: readonly Hilo[],
  { lideres, caidos, optimista, ahora }: { lideres: readonly Lider[]; caidos?: readonly Caido[]; optimista?: ReadonlyMap<string, Estado>; ahora: number },
): Lider[] {
  const estan = new Set(lideres.map((l) => l.id));
  const por = new Map<string, { nombre: string; actividad: number; pide: boolean }>();
  // Cuándo se creó no se sabe (ya no está su sesión): su lugar es el de su primer worker, que no cambia.
  const creado = new Map<string, number>();
  for (const h of hilos) {
    if (!h.jefe_id || !deLider(h) || estan.has(h.jefe_id)) continue;
    creado.set(h.jefe_id, Math.min(creado.get(h.jefe_id) ?? Infinity, h.inicio));
    const it: Item = { h, estado: estadoVisto(h, optimista?.get(h.id)) };
    if (!activo(it) && fin(h) < ahora - MUERTO_S) continue;
    let x = por.get(h.jefe_id);
    if (!x) por.set(h.jefe_id, (x = { nombre: "", actividad: 0, pide: false }));
    x.nombre ||= h.jefe ?? "";
    x.actividad = Math.max(x.actividad, Math.min(ahora, fin(h)));
    x.pide ||= !seOculta(it, false);
  }
  const caido = new Map((caidos ?? []).map((c) => [c.id, c]));
  const out: Lider[] = [];
  for (const [id, x] of por) {
    if (!x.pide) continue;
    const c = caido.get(id);
    out.push({
      id,
      nombre: c?.nombre || x.nombre,
      proyecto: GENERAL,
      titulo: "",
      actividad: x.actividad,
      creado: creado.get(id) ?? 0,
      cache_ttl_s: null,
      cache_vence: 0,
      origen: "terminal",
      pid: null,
      vivo: false,
      ocupado: false,
      modelo: null,
      effort: null,
      caido: c ? "murio" : "cerro",
    });
  }
  return out;
}

type Opciones = {
  optimista?: ReadonlyMap<string, Estado>;
  lideres: Lider[];
  /** Líderes settleados (id → epoch del Settle): no se ven hasta que tengan actividad nueva. */
  settleados?: ReadonlyMap<string, number>;
  busqueda?: string;
  /** Líderes que el usuario movió a otra carpeta (B20, "Mover a proyecto…"): session_id → carpeta. */
  mover?: ReadonlyMap<string, string>;
  /**
   * Los proyectos retirados que tienen reemplazo (slug → slug del reemplazo, `mapaReemplazos`): lo que corrió ahí, y los líderes con ese cwd
   * o ese nombre, se ven en la carpeta del reemplazo. Un retirado sin reemplazo no está acá: conserva la suya. Lo movido a mano a una
   * carpeta que no es retirada manda sobre todo esto.
   */
  reemplazos?: ReadonlyMap<string, string>;
  /**
   * Las carpetas ya decididas por inferencia (session_id → carpeta, `nombres.json`): una vez decidida, la carpeta de un líder
   * no se recalcula (ni por un worker que aparece o se va, ni por un registry que no se pudo leer, ni por otro primer
   * mensaje tras compactar o retomar). Sólo `mover` (lo que eligió el usuario) la pisa.
   */
  fijadas?: ReadonlyMap<string, string>;
  /** Carpetas con los workers terminados escondidos (B20): todo lo que no trabaja va al "+N" o a "N terminadas". */
  ocultos?: ReadonlySet<string>;
  /** El `titulo` del registry de cada proyecto (slug → título): la carpeta se busca también por él. */
  titulos?: ReadonlyMap<string, string>;
  /** Los líderes que murieron sin cerrar (`RespuestaLideres.caidos`): "sin líder" los nombra. */
  caidos?: readonly Caido[];
  /** El orden que el usuario puso arrastrando (`nombres.json`): gana sobre el de siempre. */
  orden?: Orden;
  /** Con "Activas" prendido (de fábrica), la foto de lo caliente (ya congelada por quien arma la barra); sin ella, cada líder en su carpeta. */
  prioridad?: Foto;
  /** La foto de la actividad (congelada por quien arma la barra): con ella, "Recientes" y "A-Z" rigen lo que no se movió a mano. Sin ella, el orden fijo de siempre. */
  recientes?: Recientes;
  /**
   * La barra con riel (rediseño 0.4): no hay sección "Activas". Cada líder se queda en su proyecto y `prioridad` sólo hace
   * flotar los proyectos con algo caliente (el home también) y no deja plegar a un líder caliente entre los quietos.
   */
  sinActivas?: boolean;
  /** Epoch en segundos. */
  ahora: number;
};

/**
 * Arma las carpetas. Sin búsqueda, sólo las que tienen algo activo: un líder
 * (vivo o sin proceso: `caido`), un worker trabajando o en cola, un huérfano que
 * pide algo, o algo que lanzó el usuario y no cerró. Los workers de un líder sin
 * proceso cuelgan de él con las reglas de un huérfano (nadie se hace cargo). Con búsqueda (sin mayúsculas ni tildes), primero la
 * carpeta cuyo nombre o título coincide (igual > empieza > contiene) con todo lo
 * suyo; después las que tienen líderes (por nombre) o hilos (por su título) que
 * coinciden. Lo que no trabaja se pliega igual que sin buscar, y lo cerrado
 * también (en su carpeta, no en "Cerrados").
 */
export function armarArbol(hilos: Hilo[], { optimista, lideres: todos, settleados, busqueda = "", mover, reemplazos, fijadas, ocultos, titulos, caidos, orden, prioridad, recientes, sinActivas, ahora }: Opciones): Arbol {
  const rem = (p: string) => dondeSeVe(p, reemplazos);
  // La carpeta donde se ve un worker. Su `proyecto` no se toca: sigue siendo el de `pa` (integrar, actualizar y demás van a ése).
  const deHilo = (h: Hilo) => rem(h.proyecto);
  const lideres = settleados?.size ? todos.filter((l) => !((settleados.get(l.id) ?? 0) > 0 && l.actividad <= settleados.get(l.id)!)) : todos;
  const q = normal(busqueda.trim());
  const buscando = q !== "";
  // Cuánto coincide cada carpeta por su nombre o su título (General no tiene: es el home).
  const puntos = new Map<string, number>();
  const deCarpeta = (p: string) => {
    let n = puntos.get(p);
    if (n === undefined) puntos.set(p, (n = !buscando || p === GENERAL ? 0 : puntaje(q, p, titulos?.get(p))));
    return n;
  };

  // Cada líder va a la carpeta que eligió el usuario; si no, a la de su primer worker;
  // sin workers, a la del proyecto que nombra su primer mensaje (`inferido`, del
  // main) y si no nombra ninguno, a "general". Lo que se decidió así (workers o primer mensaje) se fija con el líder (`fijadas`,
  // `decididas`): no se recalcula, así que no salta de carpeta cuando un worker aparece o se va. El primero y no el más nuevo: un
  // líder que reparte trabajo en varios proyectos no salta de carpeta con cada worker.
  // Shark (el asistente de voz) va siempre a su carpeta propia, con sus workers, salvo que el usuario lo mueva.
  const primero = new Map<string, Hilo>();
  const vivos = new Set(lideres.map((l) => l.id));
  for (const h of hilos) {
    if (!h.jefe_id || !vivos.has(h.jefe_id)) continue;
    const y = primero.get(h.jefe_id);
    if (!y || h.inicio < y.inicio || (h.inicio === y.inicio && h.id < y.id)) primero.set(h.jefe_id, h);
  }
  const lid = new Map<string, Lider>();
  const decididas = new Map<string, string>();
  for (const l of lideres) {
    // Lo movido a mano manda (a un retirado con reemplazo, no: esa carpeta ya no existe); si no, lo ya fijado, y si no, el worker y lo que nombra el primer mensaje.
    const aMano = mover?.get(l.id);
    const sola = primero.get(l.id)?.proyecto ?? l.inferido ?? undefined;
    const fijada = fijadas?.get(l.id);
    const proyecto = (aMano !== undefined ? rem(aMano) : undefined) ?? (esShark(l) ? SHARK : undefined) ?? (fijada !== undefined ? rem(fijada) : undefined) ?? (sola !== undefined ? rem(sola) : undefined) ?? GENERAL;
    if (sola && aMano === undefined && !esShark(l) && fijada === undefined) decididas.set(l.id, sola);
    lid.set(l.id, l.proyecto === proyecto ? l : { ...l, proyecto });
  }

  const caido = new Map((caidos ?? []).filter((c) => !vivos.has(c.id)).map((c) => [c.id, c]));
  type Armando = { lideres: Map<string, Rama>; huerfanos: Rama; sueltas: Rama; sinJefe: Rama };
  const carpetas = new Map<string, Armando>();
  const carpeta = (p: string) => {
    let c = carpetas.get(p);
    if (!c)
      carpetas.set(
        p,
        (c = {
          lideres: new Map(),
          huerfanos: { clave: `huerfanos:${p}`, tipo: "huerfanos", lider: null, vivas: [], viejas: [] },
          sueltas: { clave: `sueltas:${p}`, tipo: "sueltas", lider: null, vivas: [], viejas: [] },
          sinJefe: { clave: `sinjefe:${p}`, tipo: "sinjefe", lider: null, vivas: [], viejas: [] },
        }),
      );
    return c;
  };
  const ramaLider = (l: Lider) => {
    const c = carpeta(l.proyecto);
    let r = c.lideres.get(l.id);
    if (!r) c.lideres.set(l.id, (r = { clave: `lider:${l.id}`, tipo: "lider", lider: l, vivas: [], viejas: [] }));
    return r;
  };

  if (!buscando) for (const l of lid.values()) ramaLider(l);
  // Buscando: el líder que coincide por nombre (o por su carpeta) trae a sus workers, plegados.
  const traen = new Set<string>();
  if (buscando)
    for (const l of lid.values())
      if (deCarpeta(l.proyecto) || coincide(q, l.nombre, l.titulo)) {
        traen.add(l.id);
        ramaLider(l);
      }

  // Lo que no trabaja de una carpeta con los terminados ocultos, plegado siempre.
  // Buscando, también lo que falló y lo cerrado: los resultados no se despliegan todos.
  const plegar = (it: Item, p: string, conLider: boolean) =>
    (ocultos?.has(p) && !activo(it)) || seOculta(it, conLider, ahora) || (buscando && !activo(it) && (it.estado === "murio" || cerrado(it.estado)));

  // Sin jefe: `pa` lo lanzó sin sesión de líder (jefe vacío, p. ej. por ssh), o con un id que no es de nadie que conozcamos
  // (ni líder caído con nombre). Con nombre y su líder ya no está, sigue en "sin líder" (`huerfanos`), como siempre.
  const sinJefe = (h: Hilo) => !h.jefe_id || (!h.jefe && !caido.has(h.jefe_id));

  // Una rama sin integrar no caduca por vieja (es lo que se ve en «Para integrar»), salvo que alguna corrida ya la haya cerrado.
  const claveRama = (h: Hilo) => `${h.proyecto}\n${h.rama}`;
  const ramasCerradas = new Set(hilos.flatMap((h) => (h.rama && cerrado(estadoVisto(h, optimista?.get(h.id))) ? [claveRama(h)] : [])));
  const porIntegrar = (it: Item) => dejoRama(it) && !ramasCerradas.has(claveRama(it.h));

  const sueltos: Item[] = [];
  for (const h of hilos) {
    // Lo que `pa --parar` sacó de la cola no es un worker del líder: ni cuenta ni se lista. Buscando, sigue en el historial (frenado).
    if (h.sacada && !buscando) continue;
    const it: Item = { h, estado: estadoVisto(h, optimista?.get(h.id)) };
    const l = h.jefe_id ? lid.get(h.jefe_id) : undefined;
    // Un hilo coincide por su título (o porque su carpeta coincide), no por la rama ni el id.
    if (buscando && !(l && traen.has(l.id)) && !deCarpeta(l?.proyecto ?? deHilo(h)) && !coincide(q, h.tarea)) continue;
    if (l) {
      // Lo que `pa` ya cerró no queda colgando: va a "Cerrados" (buscando, plegado en su carpeta).
      // Lo viejo de un líder sin proceso tampoco, como lo de un huérfano.
      if (!buscando && (cerrado(it.estado) || (l.caido && !activo(it) && fin(h) < ahora - MUERTO_S && !porIntegrar(it)))) sueltos.push(it);
      else {
        const r = ramaLider(l);
        (plegar(it, l.proyecto, !l.caido) ? r.viejas : r.vivas).push(it);
      }
    } else if (deLider(h) && !arrancando(h, ahora)) {
      // Huérfano: su líder ya no vive. (Uno recién lanzado todavía no dice quién es su líder: va suelto.)
      if (!buscando && !activo(it) && fin(h) < ahora - MUERTO_S && !porIntegrar(it)) {
        sueltos.push(it);
        continue;
      }
      const r = sinJefe(h) ? carpeta(deHilo(h)).sinJefe : carpeta(deHilo(h)).huerfanos;
      (plegar(it, deHilo(h), false) ? r.viejas : r.vivas).push(it);
    } else if (cerrado(it.estado) && !buscando) sueltos.push(it);
    else {
      const r = carpeta(deHilo(h)).sueltas;
      (plegar(it, deHilo(h), false) ? r.viejas : r.vivas).push(it);
    }
  }

  const cerrados = sueltos.filter((it) => cerrado(it.estado));
  const salida: { c: Carpeta; puntos: number; caliente: boolean }[] = [];
  const activas: Rama[] = [];
  for (const [proyecto, a] of carpetas) {
    // Cada líder en su lugar de siempre: ni responder ni tener workers trabajando lo mueve.
    const fijo = compararLideres(orden, proyecto, recientes);
    // Los calientes se van a "Activas" (sin repetirse acá); los fríos quedan en el orden del usuario, que no cambia nunca.
    const todosLs = [...a.lideres.values()].sort((x, y) => fijo(x.lider!, y.lider!));
    const { activas: arriba, frias: ls } = repartir(todosLs.map((r) => ({ id: r.lider!.id, r })), buscando || sinActivas ? undefined : prioridad);
    for (const x of arriba) activas.push(x.r);
    const frios = ls.map((x) => x.r);
    // Sin "Activas", lo caliente se queda a la vista en su proyecto: no se pliega entre los quietos.
    const enCalor = (r: Rama) => !!sinActivas && !!prioridad?.lideres.has(r.lider!.id);
    // Ocioso: nada colgando (ni escondido en su "+N"), sin responder y sin actividad en 30 min (buscando no se pliega nada).
    // Uno sin proceso no espera nada: queda a la vista hasta que el usuario lo retome o lo archive.
    const ocioso = (r: Rama) =>
      !buscando && !enCalor(r) && !r.lider!.ocupado && !r.lider!.caido && r.vivas.length + r.viejas.length === 0 && r.lider!.actividad < ahora - ESPERA_S;
    // Dormido: sin proceso, nada colgando y más de una semana quieto (`MUERTO_S`) (también el Murió): no se esconde, se pliega al final.
    const dormido = (r: Rama) =>
      !buscando && !enCalor(r) && !r.lider!.vivo && !r.lider!.ocupado && r.vivas.length + r.viejas.length === 0 && r.lider!.actividad < ahora - MUERTO_S;
    const dormidos = frios.filter(dormido);
    const espera = frios.filter((r) => !dormido(r) && ocioso(r));
    const ramas = [...frios.filter((r) => !dormido(r) && !ocioso(r)), a.sueltas, a.huerfanos, a.sinJefe].filter(
      (r) => r.tipo === "lider" || r.vivas.length + r.viejas.length > 0,
    );
    for (const r of [...ramas, ...arriba.map((x) => x.r)]) {
      r.vivas.sort(porInicio);
      r.viejas.sort(porInicio);
    }
    // "Sin líder" dice de quién eran: no es lo mismo un líder que cerró que uno que murió.
    const muertos = new Set<string>();
    const idos = new Set<string>();
    for (const { h } of [...a.huerfanos.vivas, ...a.huerfanos.viejas]) {
      const c = h.jefe_id ? caido.get(h.jefe_id) : undefined;
      if (c) muertos.add(c.nombre || h.jefe || c.id.slice(0, 8));
      else if (h.jefe) idos.add(h.jefe);
    }
    a.huerfanos.muertos = [...muertos];
    a.huerfanos.idos = [...idos];
    const items = ramas.flatMap((r) => [...r.vivas, ...r.viejas]);
    // Lo del usuario, aunque esté plegado, y lo huérfano que trabaja o pide algo.
    const visible = buscando || frios.length > 0 || a.sueltas.vivas.length + a.sueltas.viejas.length > 0 || a.huerfanos.vivas.length > 0 || a.sinJefe.vivas.length > 0 || items.some(porIntegrar);
    if (!visible) {
      // Carpeta quieta: no se ve; lo cerrado de ella sigue en "Cerrados".
      for (const it of items) if (cerrado(it.estado)) cerrados.push(it);
      continue;
    }
    // Un proyecto con algo caliente flota: un líder en "Activas" o workers vivos sin líder caliente.
    const caliente = !buscando && !!prioridad && (arriba.length > 0 || prioridad.carpetas.has(proyecto) || frios.some(enCalor));
    // Lo último que se usó en la carpeta: lo suyo en la foto y lo de sus líderes (con workers y todo).
    const reciente = recientes ? Math.max(recientes.carpetas.get(proyecto) ?? 0, ...todosLs.map((r) => recienteLider(r.lider!, { recientes }))) : undefined;
    salida.push({
      c: { proyecto, ramas, espera, dormidos, cuenta: items.length, ...(reciente !== undefined ? { reciente } : null), ...(arriba.length ? { calientes: arriba.map((x) => x.r.lider!) } : null) },
      puntos: deCarpeta(proyecto),
      caliente,
    });
  }
  // Buscando, primero la carpeta que coincide por nombre o título; si no, el orden fijo (o el que puso el usuario).
  const recienteDe = new Map(salida.map((x) => [x.c.proyecto, x.c.reciente ?? 0]));
  const porCarpeta = compararCarpetas(orden, titulos, recientes ? (p) => recienteDe.get(p) ?? 0 : undefined);
  salida.sort((a, b) => b.puntos - a.puntos || porCarpeta(a.c.proyecto, b.c.proyecto));
  // Con "Activas": los proyectos calientes arriba (el home sigue primero: ahí vive Nuevo líder); entre sí y entre los fríos, el orden del usuario.
  const orden1 = prioridad && !buscando ? flotar(salida, (x) => x.caliente, sinActivas ? undefined : (x) => x.c.proyecto === GENERAL) : salida;
  if (prioridad && !buscando) {
    const cmp = compararActivas(prioridad);
    activas.sort((x, y) => cmp(x.lider!, y.lider!));
  }
  cerrados.sort((a, b) => fin(b.h) - fin(a.h));
  const aCargo = new Set<string>();
  for (const l of lid.values()) if (!l.caido) aCargo.add(l.id);
  return { activas, carpetas: orden1.map((x) => x.c), cerrados, lideres: lid, aCargo, decididas, ...(reemplazos?.size ? { reemplazos } : {}) };
}

/**
 * El único modo de la barra, sobre el árbol de `armarArbol`: en toda rama (de un líder, "sin líder" y lo del
 * usuario), lo que no se lista (`aLaVista`) pasa de `vivas` a `viejas` y se pliega en "N terminados" / "N
 * terminadas". Pura: no toca los totales, sólo dónde cae cada worker.
 */
export function plegarTerminados(a: Arbol): Arbol {
  const plegar = (r: Rama): Rama => {
    // Sin un líder vivo, lo que pregunta un worker lo contesta el usuario.
    const conLider = !!r.lider && !r.lider.caido;
    const escondidas = r.vivas.filter((it) => !aLaVista(it, conLider));
    if (!escondidas.length) return r;
    return { ...r, vivas: r.vivas.filter((it) => aLaVista(it, conLider)), viejas: [...escondidas, ...r.viejas].sort(porInicio) };
  };
  return { ...a, activas: a.activas.map(plegar), carpetas: a.carpetas.map((c) => ({ ...c, ramas: c.ramas.map(plegar) })) };
}

/**
 * Los terminados de una rama que la barra lista (su «N terminados»): ninguno, salvo buscando. Lo que corre o pide algo (`vivas`) se ve
 * siempre, bajo su líder o, sin líder, colgando de la carpeta (sin cabecera «sin líder»). Los terminados siguen en el chat del líder y
 * en la búsqueda.
 */
export const terminadosVisibles = (r: Rama, conTerminados: boolean): Item[] => (conTerminados ? r.viejas : []);

/**
 * Las filas que se ven, en orden (para el teclado y para decidir si se
 * virtualiza). `abierta(clave)` dice si una carpeta (clave = proyecto) o el
 * pliegue de una rama (clave de la rama) está abierto.
 */
export function filasVisibles(a: Arbol, abierta: (clave: string) => boolean, verCerrados: boolean, conTerminados = true, plegados: (r: Rama) => boolean = () => false): Item[] {
  const out: Item[] = [];
  // "Activas" va primero, como en la pantalla: el teclado recorre las filas en el orden en que se ven.
  if (a.activas.length && abierta(ACTIVAS)) {
    for (const r of a.activas) {
      const abre = abierta(r.clave);
      if (!plegados(r)) out.push(...r.vivas);
      if (abre && conTerminados) out.push(...r.viejas);
    }
  }
  for (const c of a.carpetas) {
    if (!abierta(c.proyecto)) continue;
    for (const r of c.ramas) {
      const abre = abierta(r.clave);
      // Los workers plegados en su línea resumen no se recorren.
      if (!plegados(r)) out.push(...r.vivas);
      if (abre && conTerminados) out.push(...r.viejas);
    }
    // Los líderes en espera no tienen workers colgando (si no, no estarían en espera).
  }
  if (verCerrados) out.push(...a.cerrados);
  return out;
}

/** Dónde quedó un líder en la barra: su carpeta y si cayó entre los "N líderes en espera" o los "N dormidos". */
export type Lugar = { sid: string; proyecto: string; espera: boolean; dormido: boolean };

/** `null`: no está en la barra (todavía no llegó, se archivó, o la búsqueda no lo trae). */
export function lugarLider(a: Arbol, sid: string): Lugar | null {
  if (a.activas.some((r) => r.lider?.id === sid)) return { sid, proyecto: ACTIVAS, espera: false, dormido: false };
  const proyecto = a.lideres.get(sid)?.proyecto;
  const c = proyecto === undefined ? undefined : a.carpetas.find((x) => x.proyecto === proyecto);
  if (!c) return null;
  const es = (r: Rama) => r.lider?.id === sid;
  if (c.espera.some(es)) return { sid, proyecto: c.proyecto, espera: true, dormido: false };
  if (c.dormidos.some(es)) return { sid, proyecto: c.proyecto, espera: false, dormido: true };
  return c.ramas.some(es) ? { sid, proyecto: c.proyecto, espera: false, dormido: false } : null;
}

/**
 * Qué hay que abrir para que el líder que se está viendo quede a la vista: su
 * carpeta (clave = proyecto) cuando cambia la selección o él cambia de carpeta, y
 * el pliegue de espera o el de dormidos si cayó ahí. `antes` es lo último que se desplegó: sin
 * cambio no devuelve nada, así lo que el usuario pliega a mano se respeta.
 */
export function aDesplegar(antes: Lugar | null, ahora: Lugar | null): string[] {
  if (!ahora) return [];
  const cambio = !antes || antes.sid !== ahora.sid || antes.proyecto !== ahora.proyecto;
  const claves = cambio ? [ahora.proyecto] : [];
  if (ahora.espera && (cambio || !antes.espera)) claves.push(claveEspera(ahora.proyecto));
  if (ahora.dormido && (cambio || !antes.dormido)) claves.push(claveDormidos(ahora.proyecto));
  return claves;
}
