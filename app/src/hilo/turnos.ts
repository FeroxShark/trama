// La conversación de `pa --hilo` como la muestra la vista: cada pedido de
// El usuario y, por cada tanda seguida de mensajes del worker, un turno con lo que
// contestó (su último texto) y el trabajo de antes colapsado en "Trabajó X m".
// Lo que no es del usuario ni del modelo (src/hilo/sistema-logica.ts) va aparte y corta
// la tanda. Puro: lo prueba `tests/turnos.test.ts`.
import type { PerdidaCache } from "../../electron/cache-perdida.ts";
import type { Mensaje } from "../datos/contrato";
import { agrupar, usosDe, type Uso } from "./herramientas.ts";
import { sistemaDe, type Sistema } from "./sistema-logica.ts";
import { dejadosDeMensaje, type RefDejado } from "./tablero-dejado.ts";
import { turnoTieneNota } from "./nota-compactar.ts";

/** Un renglón del trabajo: un texto suelto del worker y las herramientas que usó después (B19). */
export type Paso = { texto: string; usos: Uso[] };

export type Item =
  /** `ts`: epoch (s) de cuando lo mandó el usuario (`null` si no se sabe). */
  | { tipo: "yo"; key: string; texto: string; ts: number | null; imagenes?: { tipo: string; datos: string; pendiente?: true }[]; punto?: Punto; enCola?: boolean }
  /** Una línea o una tarjeta de sistema (B18). */
  | { tipo: "sistema"; key: string; s: Sistema }
  | {
      tipo: "turno";
      key: string;
      pasos: Paso[];
      /**
       * Todo lo que dijo y usó el modelo, en el orden en que pasó: cada texto con las herramientas que usó después (también el que
       * contesta, con las que siguen si el turno todavía corre). Con más de un texto, la vista los deja a todos a la vista, intercalados con el
       * trabajo. Falta en un turno armado a mano.
       */
      orden?: Paso[];
      /** Lo que contestó: el último texto del turno (`null` si todavía no dijo nada). */
      texto: string | null;
      /** El modelo que lo hizo (el del último mensaje que lo dice); falta si el transcript no lo trae. */
      modelo?: string;
      /**
       * Los textos del modelo que cerraron un mensaje sin herramientas y después el turno siguió (un hook de fin de turno lo hizo seguir): el
       * resumen de antes de la continuación. Un turno que oculta el trabajo (`razon`) los pinta como mensajes propios; sin esto quedaban
       * sólo como el primer renglón de la lista plegada. Falta si no hay.
       */
      cerrados?: string[];
      /** Epoch (s): el pedido que lo disparó o, si no está en la página, el primer mensaje. */
      desde: number | null;
      /** Epoch (s) del último mensaje. */
      hasta: number | null;
      /** Su razonamiento (sólo un líder): el de cada mensaje, juntos; `null` si no hay. */
      pensado?: string | null;
      /** Lo mismo, un texto por mensaje del modelo y en orden: cada pensamiento termina siendo su propia línea plegada. */
      pensamientos?: string[];
      /** Dónde se puede volver, editar o ramificar (acciones por mensaje); falta si no se sabe. */
      punto?: Punto;
      /** Lo que este turno dejó en el tablero para la persona (`tablero agregar` que devolvió su id): el chat lo dice con una tarjeta debajo. Falta si no dejó nada. */
      dejados?: RefDejado[];
      /** El turno no encontró la caché y releyó el chat, con el porqué (el primer pedido que la perdió). Falta si la aprovechó. */
      perdida?: PerdidaCache;
    };

/**
 * Un lugar de la conversación al que se puede volver: `uuid` de su último mensaje, `n` = cuántos mensajes hay hasta él
 * (inclusive) y, en un pedido del usuario, `previo` (el `uuid` del mensaje de antes) y `antes` = cuántos hay antes de él.
 */
export type Punto = { uuid: string; n: number; previo?: string; antes: number; previa?: true };

/**
 * Los mensajes de la persona que no cambiaron, con el mismo objeto de la pasada anterior: `turnos()` arma todo de nuevo con cada pedazo de texto
 * que llega, y con objetos nuevos cada globo del chat se volvía a dibujar 20 veces por segundo (#2440).
 */
export function conservar(antes: readonly Item[], ahora: Item[]): Item[] {
  const previos = new Map(antes.map((x) => [x.key, x]));
  return ahora.map((x) => {
    const a = previos.get(x.key);
    return x.tipo === "yo" && a?.tipo === "yo" && mismoYo(a, x) ? a : x;
  });
}

type ItemYo = Extract<Item, { tipo: "yo" }>;
const mismoYo = (a: ItemYo, b: ItemYo) =>
  a.texto === b.texto &&
  a.ts === b.ts &&
  a.imagenes === b.imagenes &&
  a.enCola === b.enCola &&
  a.punto?.uuid === b.punto?.uuid &&
  a.punto?.n === b.punto?.n &&
  a.punto?.antes === b.punto?.antes &&
  a.punto?.previo === b.punto?.previo &&
  a.punto?.previa === b.punto?.previa;

const epoch = (ts: string | null) => {
  const t = ts ? Date.parse(ts) / 1000 : NaN;
  return Number.isFinite(t) ? t : null;
};

/** Devuelve la key del último turno del asistente antes de compactar si trajo nota cerrada (`undefined` si no). */
function notaPreviaCompacto(items: Item[]): string | undefined {
  for (let k = items.length - 1; k >= 0; k--) {
    const it = items[k];
    if (it.tipo === "sistema" && it.s.tipo === "linea" && it.s.clase === "compacto") return undefined;
    if (it.tipo === "turno") return turnoTieneNota(it) ? it.key : undefined;
  }
  return undefined;
}

/**
 * Claude Code anota después de un pedido con imágenes un mensaje automático `[Image: source: …]` (también `[Image: original …]`, si la
 * achicó). `true` si no trae otra cosa y el pedido de arriba muestra por lo menos tantas imágenes como rutas nombra.
 */
function repiteImagen(s: Sistema, antes: Item | undefined): boolean {
  if (s.tipo !== "tarjeta" || s.clase !== "imagen" || antes?.tipo !== "yo" || !antes.imagenes?.length) return false;
  const lineas = s.crudo.split("\n").map((x) => x.trim()).filter(Boolean);
  const rutas = lineas.filter((x) => x.startsWith("[Image: source:")).length;
  return lineas.every((x) => /^\[Image\b[^\]]*\]$/.test(x)) && rutas <= antes.imagenes.length;
}

/**
 * `transcript`: la ruta del transcript, para mostrar las rutas relativas al
 * proyecto (src/hilo/herramientas.ts, `relativa`).
 */
export function turnos(mensajes: Mensaje[], transcript: string | null = null): Item[] {
  const items: Item[] = [];
  const sis = mensajes.map(sistemaDe);
  let i = 0;
  while (i < mensajes.length) {
    const m = mensajes[i];
    const s = sis[i];
    if (s) {
      // La ruta de una imagen que el globo de justo antes ya muestra: no se repite en una tarjeta aparte.
      if (repiteImagen(s, items.at(-1))) {
        i++;
        continue;
      }
      // Compactó y siguió con el resumen: una sola raya, que se abre al resumen.
      const r = sis[i + 1];
      if (s.tipo === "linea" && s.clase === "compacto") {
        const nota = notaPreviaCompacto(items);
        if (r?.tipo === "tarjeta" && r.clase === "resumen") {
          items.push({ tipo: "sistema", key: `m${m.i}`, s: { ...s, resumen: r.crudo, ...(nota ? { nota } : {}) } });
          i += 2;
          continue;
        }
        if (nota) {
          items.push({ tipo: "sistema", key: `m${m.i}`, s: { ...s, nota } });
          i++;
          continue;
        }
      }
      items.push({ tipo: "sistema", key: `m${m.i}`, s });
      i++;
      continue;
    }
    if (m.rol === "user") {
      if (m.texto.trim() || m.imagenes?.length)
        items.push({
          tipo: "yo",
          key: `m${m.i}`,
          texto: m.texto,
          ts: epoch(m.ts),
          ...(m.imagenes?.length ? { imagenes: m.imagenes } : {}),
          ...(m.enCola ? { enCola: true } : {}),
          ...(m.uuid ? { punto: { uuid: m.uuid, n: m.i + 1, antes: m.i, ...(m.previo ? { previo: m.previo } : {}), ...(m.previa ? { previa: true as const } : {}) } } : {}),
        });
      i++;
      continue;
    }
    let j = i;
    while (j < mensajes.length && mensajes[j].rol === "assistant" && !sis[j]) j++;
    const tanda = mensajes.slice(i, j);
    let ultimo = -1;
    tanda.forEach((x, k) => {
      if (x.texto.trim()) ultimo = k;
    });
    const pasos: Paso[] = [];
    // Las llamadas de cada mensaje se arman una sola vez; cada recorrido de abajo las junta en sus propios arreglos.
    const todos = tanda.map((x) => usosDe(x.herramientas, x.det, transcript));
    tanda.forEach((x, k) => {
      const usos = [...todos[k]];
      if (k === ultimo) {
        // Las herramientas del mensaje que contesta también son trabajo.
        if (usos.length) pasos.push({ texto: "", usos });
        return;
      }
      const prev = pasos[pasos.length - 1];
      if (!x.texto.trim() && prev && !prev.texto && k - 1 !== ultimo) prev.usos.push(...usos);
      else if (x.texto.trim() || usos.length) pasos.push({ texto: x.texto.trim(), usos });
    });
    // Lo mismo, sin apartar al que contesta: cada texto abre un paso y las herramientas siguientes (de su mensaje o de los que vienen sin texto) lo siguen.
    const orden: Paso[] = [];
    tanda.forEach((x, k) => {
      const texto = x.texto.trim();
      const usos = [...todos[k]];
      const prev = orden[orden.length - 1];
      if (!texto && prev) prev.usos.push(...usos);
      else if (texto || usos.length) orden.push({ texto, usos });
    });
    // Un texto sin herramientas que no es el último mensaje: el modelo cerró ahí y algo (un hook) lo hizo seguir.
    const cerrados = tanda.flatMap((x, k) => (k < tanda.length - 1 && k !== ultimo && x.texto.trim() && !todos[k].length ? [x.texto.trim()] : []));
    // Desde el pedido del usuario, o lo que lo despertó (una tarea de fondo, un mensaje de otra sesión).
    const antes = i > 0 && mensajes[i - 1].rol === "user" ? epoch(mensajes[i - 1].ts) : null;
    items.push({
      tipo: "turno",
      key: `m${tanda[0].i}`,
      pasos,
      orden,
      texto: ultimo >= 0 ? tanda[ultimo].texto : null,
      ...(cerrados.length ? { cerrados } : {}),
      desde: antes ?? epoch(tanda[0].ts),
      hasta: epoch(tanda[tanda.length - 1].ts),
      pensado: tanda.map((x) => x.pensado).filter(Boolean).join("\n\n") || null,
      pensamientos: tanda.map((x) => x.pensado?.trim() ?? "").filter(Boolean),
      ...modeloDeTanda(tanda),
      ...dejadosDe(tanda),
      ...perdidaDeTanda(tanda),
      ...(tanda[tanda.length - 1].uuid ? { punto: { uuid: tanda[tanda.length - 1].uuid!, n: tanda[tanda.length - 1].i + 1, antes: tanda[tanda.length - 1].i, ...(tanda[tanda.length - 1].previa ? { previa: true as const } : {}) } } : {}),
    });
    i = j;
  }
  return items;
}

const modeloDeTanda = (tanda: Mensaje[]): { modelo?: string } => {
  const modelo = tanda.findLast((x) => x.modelo)?.modelo;
  return modelo ? { modelo } : {};
};

const perdidaDeTanda = (tanda: Mensaje[]): { perdida?: PerdidaCache } => {
  const perdida = tanda.find((x) => x.cachePerdida)?.cachePerdida;
  return perdida ? { perdida } : {};
};

/** Lo que dejó una tanda de mensajes del líder en el tablero (sin repetir un id entre mensajes), listo para esparcir en el turno. */
function dejadosDe(tanda: Mensaje[]): { dejados?: RefDejado[] } {
  const vistos = new Set<number>();
  const dejados = tanda.flatMap((x) => dejadosDeMensaje(x.det)).filter((r) => r.por === "llamada" && !vistos.has(r.id) && !!vistos.add(r.id));
  return dejados.length ? { dejados } : {};
}

/** El paso en curso, en una línea: la herramienta y su descripción (`nombre: null`: sólo texto). */
export type Actual = { nombre: string | null; texto: string; veces: number };

/**
 * Lo último que hizo un turno que todavía corre: su última herramienta ("Bash",
 * "Corre los tests"; `veces` si repitió la misma seguida) o, si el último paso
 * no usó ninguna, el primer renglón de lo que dijo. Es lo que muestra el
 * trabajo cerrado mientras trabaja. `null`: todavía no hizo nada.
 */
export function pasoActual(pasos: Paso[]): Actual | null {
  const p = pasos.at(-1);
  if (!p) return null;
  const g = agrupar(p.usos).at(-1);
  if (g) return { nombre: g.uso.nombre, texto: g.uso.resumen, veces: g.todos.length };
  const texto = p.texto.split("\n")[0].slice(0, 240);
  return texto ? { nombre: null, texto, veces: 1 } : null;
}

/** Una página más vieja delante de lo que ya hay (por `i`, sin repetir). */
export function juntar(viejos: Mensaje[], nuevos: Mensaje[]): Mensaje[] {
  if (!viejos.length) return nuevos;
  if (!nuevos.length) return viejos;
  const corte = nuevos[0].i;
  return [...viejos.filter((m) => m.i < corte), ...nuevos];
}

const DECISION = /^[ \t]*(?:\*\*)?DECISION:?(?:\*\*)?:?[ \t]*/m;

/**
 * Lo que un worker deja en "DECISION:" al final de su respuesta, separado del
 * resto: `pa` da la pregunta en una sola línea y recortada, y acá se quiere
 * entera y con sus listas. `null` si no hay DECISION o dice "nada".
 */
export function partirDecision(texto: string): { antes: string; decision: string } | null {
  let m: RegExpExecArray | null = null;
  const re = new RegExp(DECISION.source, "gm");
  for (let x = re.exec(texto); x; x = re.exec(texto)) {
    m = x;
    if (x[0].length === 0) re.lastIndex++;
  }
  if (!m) return null;
  const decision = texto.slice(m.index + m[0].length).trim();
  if (!decision || /^nada\.?$/i.test(decision)) return null;
  return { antes: texto.slice(0, m.index).trimEnd(), decision };
}

const unaLinea = (s: string) =>
  s
    .split("\n")
    .map((x) => x.trim())
    .find((x) => x !== "")
    ?.replace(/\s+/g, " ") ?? "";

/**
 * Un líder sin /rename ni título propio se llama como la primera línea de su primer mensaje
 * (`tituloLider`, electron/tema.ts). Arriba de la conversación ese nombre no dice nada que la
 * primera burbuja no diga: si es un eco de ella (y ella está a la vista), no se muestra.
 */
export function repiteElPrimero(nombre: string, items: Item[]): boolean {
  const primero = items.find((x) => x.tipo === "yo");
  return !!nombre && primero?.tipo === "yo" && unaLinea(primero.texto) === nombre;
}
