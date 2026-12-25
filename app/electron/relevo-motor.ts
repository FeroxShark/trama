// Seguir una conversación con un modelo de OTRO motor (Claude, Gemini, dsh, opencode). El líder es el mismo (mismo `sid`, fila y
// título), pero cada motor guarda su transcript aparte y no entiende el del otro: el motor nuevo arranca una sesión suya con un
// "relevo" —lo hablado hasta acá, sólo texto— y la vista junta los transcripts con una raya en cada cambio. Puro (sin
// archivos): lo prueba `tests/relevo-motor.test.ts`; lider.ts lee los transcripts y lanza el proceso.
import { deDueno, dueno } from "./dueno.ts";
import { abrirSobre, paraRelevo } from "./mensaje-lider.ts";
import { convNueva, type Cambio, type Corte, type Crudo, type Det, type EstadoConv } from "./lider-arma.ts";

/** Los motores que no se mezclan en una misma sesión (`familiaDeModelo`, modelos-config.ts). */
export type Familia = "claude" | "gemini" | "dsh" | "opencode" | "codex" | "grok";

/** Cuánto pesa, como mucho, el historial que se le pasa al motor nuevo (caracteres): lo más nuevo entra, lo viejo se omite. */
export const TOPE_RELEVO = 40_000;
/** Y cuánto de un mismo mensaje: uno enorme (un pegado, una novela) no se come el cupo de los demás. */
const TOPE_MENSAJE = 6_000;
/** Un comando o herramienta resumido en una línea. */
const TOPE_LINEA = 90;
/** Cuánto entra de un plan (`ExitPlanMode`), una pregunta (`AskUserQuestion`) y su respuesta. */
const TOPE_PLAN = 600;
const TOPE_PREGUNTA = 400;
const TOPE_RESPUESTA = 300;
/** Cuántas herramientas se listan por tramo de trabajo del modelo (lo que hizo entre dos mensajes de la persona): las demás, contadas. */
const TOPE_HERRAMIENTAS = 8;

/** Prefijo que `agy-puente.ts` y `dsh-puente.ts` le anteponen a un mensaje enviado a mitad de turno (`NOTA_DIRECTO`). */
const PREFIJO_DIRECTO = /^\[Mensaje [^\n\]]*mientras trabajabas[^\n\]]*\]\s*/i;
/** Formato antiguo de imagen temporal en transcripts de Gemini (`agy-puente.ts`): la carpeta se borra al turno siguiente. */
const IMAGEN_TEMP_AGY = /\[[^\n\]]*adjunt[oó] una imagen:[^\n\]]*view_file[^\n\]]*\]/gi;
/** Prompt interno de `nota-compactar` que inyecta Trama antes de compactar en Gemini/Codex (es y en). */
const PROMPT_NOTA_COMPACTAR = /^\[Trama\s*·\s*(?:contexto|context)\]/i;
/** Sólo el comando `/compact`, sin texto real de la persona. */
const SOLO_COMPACT = /^\/compact$/i;
const PREFIJO_TRAMA = "[trama] ";

/** Quita el aviso `[trama] …\n\n` (o un prefijo `[trama] ` suelto) si el texto llegó sin pasar por `sinAviso`. */
function quitarAvisoTrama(texto: string): string {
  while (texto.startsWith(PREFIJO_TRAMA)) {
    const i = texto.indexOf("\n\n");
    if (i < 0) return texto.slice(PREFIJO_TRAMA.length);
    texto = texto.slice(i + 2);
  }
  return texto;
}

const sinNotaDirecto = (t: string): string => t.replace(PREFIJO_DIRECTO, "").trim();
/** ¿Lo mandó otro agente? En el relevo no lleva el nombre de la persona. */
const deOtroAgente = (texto: string): boolean => abrirSobre(sinNotaDirecto(quitarAvisoTrama(texto).trim())) !== null;

/**
 * Limpia un mensaje de usuario de ruido interno de puentes:
 * - Devuelve `null` si es únicamente `/compact` o el prompt interno `nota-compactar` (no es un pedido de la persona).
 * - Quita el prefijo `[trama] ` y el aviso `NOTA_DIRECTO` de mensajes a mitad de turno.
 * - Reemplaza rutas temporales muertas de imágenes de Gemini (`view_file`) por `[imagen]`.
 */
export function limpiarTextoUsuario(texto: string): string | null {
  let t = quitarAvisoTrama(texto).trim();
  if (!t) return "";
  if (SOLO_COMPACT.test(t) || PROMPT_NOTA_COMPACTAR.test(t)) return null;
  t = sinNotaDirecto(t);
  if (!t || SOLO_COMPACT.test(t) || PROMPT_NOTA_COMPACTAR.test(t)) return null;
  return paraRelevo(t).replace(IMAGEN_TEMP_AGY, "[imagen]").trim();
}

/** Un modelo "genérico" de cada familia, para anotar de dónde venía una sesión cuando no se sabe el modelo exacto. */
export const MODELO_DE_FAMILIA: Record<Familia, string> = { claude: "claude", gemini: "gemini", dsh: "dsh:", opencode: "opencode:", codex: "codex:", grok: "grok:" };

/** La hora (ms) de un mensaje; `null` si no la trae. */
export const msDe = (m: Crudo): number | null => {
  const t = m.ts ? Date.parse(m.ts) : NaN;
  return Number.isFinite(t) ? t : null;
};

/** Una raya de "siguió con otro modelo": un mensaje de sistema sin texto, con la hora del cambio. */
const rayaDe = (c: Cambio): Crudo => ({
  rol: "assistant",
  texto: "",
  herramientas: [],
  det: [],
  ts: new Date(c.ts).toISOString(),
  modelo: null,
  mid: null,
  usage: null,
  uuid: null,
  marcas: { cambio: { modelo: c.a } },
});

/**
 * Los transcripts de cada motor, juntos y en orden, con una raya en cada cambio. `porFamilia`: lo leído de cada transcript;
 * `inicial`: el motor con que empezó la conversación; `cambios`: de la más vieja a la más nueva (cada uno con el motor al que pasó).
 * Si un motor aparece en dos tramos (Claude → Gemini → Claude) cada tramo toma los mensajes de su ventana de tiempo.
 * Todos los mensajes conservan su `uuid` (los puentes de agy / dsh / opencode ponen uno propio a cada línea) y llevan `motor`, el
 * motor de cuyo transcript salen: volver atrás, editar y ramificar señalan un mensaje de cualquier tramo (`lider.ts`, `rebobinar`).
 * La `previa` (anterior a una compactación) sólo vale en el último tramo, donde el `claude` carga su propio archivo.
 */
export function unirConvs(porFamilia: Map<Familia, EstadoConv>, inicial: Familia, cambios: { cambio: Cambio; a: Familia }[]): EstadoConv {
  const tramos: { fam: Familia; desde: number; hasta: number }[] = [];
  let fam = inicial;
  let desde = -Infinity;
  for (const c of cambios) {
    tramos.push({ fam, desde, hasta: c.cambio.ts });
    fam = c.a;
    desde = c.cambio.ts;
  }
  tramos.push({ fam, desde, hasta: Infinity });
  const veces = new Map<Familia, number>();
  for (const t of tramos) veces.set(t.fam, (veces.get(t.fam) ?? 0) + 1);
  // Un mensaje sin hora (una marca) va con el anterior de su transcript.
  const horas = new Map<Crudo, number>();
  for (const [, est] of porFamilia) {
    let ultima = -Infinity;
    for (const m of est.todos) {
      ultima = msDe(m) ?? ultima;
      horas.set(m, ultima);
    }
  }
  const todos: Crudo[] = [];
  let compactaciones = 0;
  tramos.forEach((t, k) => {
    const est = porFamilia.get(t.fam) ?? convNueva();
    const esElUltimo = k === tramos.length - 1;
    const suyos = (veces.get(t.fam) ?? 0) > 1 ? est.todos.filter((m) => (horas.get(m) ?? -Infinity) >= t.desde && (horas.get(m) ?? -Infinity) < t.hasta) : est.todos;
    for (const m of suyos) {
      const { previa: _previa, ...resto } = m;
      todos.push({ ...(esElUltimo ? m : resto), motor: t.fam });
    }
    compactaciones += suyos.filter((m) => m.marcas.compacto).length;
    if (!esElUltimo) todos.push(rayaDe(cambios[k].cambio));
  });
  const ultimo = porFamilia.get(tramos[tramos.length - 1].fam);
  return { todos, porId: new Map(), compactaciones, compactada: ultimo?.compactada ?? false, cola: null, posDe: new Map() };
}

/** Los mensajes hasta el que tiene ese `uuid` (inclusive); `null` si no está. */
export function hastaMensaje(est: EstadoConv, uuid: string): EstadoConv | null {
  const k = est.todos.findIndex((m) => m.uuid === uuid);
  return k < 0 ? null : { ...est, todos: est.todos.slice(0, k + 1) };
}

/**
 * Aplica los cortes (volver atrás en un motor que no puede retroceder su sesión, ver `Guardado.cortes`): de cada uno, en orden, se
 * quita lo que viene después del mensaje `uuid` y es anterior al momento del corte. Lo posterior (lo que se habló ya de nuevo) queda.
 * Puro: devuelve una lista nueva. Un `uuid` que no está se ignora.
 */
export function aplicarCortes(todos: Crudo[], cortes: Corte[]): Crudo[] {
  let lista = todos;
  for (const c of [...cortes].sort((a, b) => a.ts - b.ts)) {
    const k = lista.findIndex((m) => m.uuid === c.uuid);
    if (k < 0) continue;
    let ultima = -Infinity;
    const horas = lista.map((m) => (ultima = msDe(m) ?? ultima));
    lista = lista.filter((_, i) => i <= k || horas[i] >= c.ts);
  }
  return lista;
}

/** Un comando, en un renglón corto. */
const unaLinea = (s: string, tope = TOPE_LINEA) => {
  const l = s.split("\n").map((x) => x.trim()).find(Boolean) ?? "";
  return l.length > tope ? `${l.slice(0, tope - 1)}…` : l;
};

/** Colapsa espacios y saltos en una sola línea limpia, recortada a `tope` caracteres. */
const compacto = (s: string, tope: number): string => {
  const l = s.replace(/\s+/g, " ").trim();
  return l.length > tope ? `${l.slice(0, Math.max(1, tope - 1)).trimEnd()}…` : l;
};

/** Quita el `…\n` que `colaDe` antepone cuando recorta un `tool_result`. */
const limpiarCola = (s: string): string => s.replace(/^…\s*\n?/, "").trim();

/**
 * Resume un `Det` de `ExitPlanMode` o `AskUserQuestion` para el relevo y el traspaso (`null` para cualquier otra herramienta).
 * Conserva el plan propuesto, las preguntas hechas a la persona y su respuesta/resultado dentro de topes acotados.
 */
export function detalleEspecialDeHerramienta(
  d: Pick<Det, "nombre" | "entrada" | "resultado"> | undefined,
): { tipo: "plan" | "pregunta"; cuerpo: string; linea: string } | null {
  if (!d) return null;
  if (d.nombre === "ExitPlanMode") {
    const plan = typeof d.entrada?.plan === "string" ? compacto(d.entrada.plan, TOPE_PLAN) : "";
    const resp = d.resultado?.texto ? compacto(limpiarCola(d.resultado.texto), TOPE_RESPUESTA) : "";
    if (!plan && !resp) return null;
    const sufijo = resp ? ` — ${d.resultado?.error ? "rechazado" : "respuesta"}: ${resp}` : "";
    const cuerpo = plan ? `${plan}${sufijo}` : `${d.resultado?.error ? "rechazado" : "respuesta"}: ${resp}`;
    const linea = plan ? `[propuso un plan: ${plan}${sufijo}]` : `[propuso un plan${sufijo}]`;
    return { tipo: "plan", cuerpo, linea };
  }
  if (d.nombre === "AskUserQuestion") {
    const qs = Array.isArray(d.entrada?.questions)
      ? (d.entrada.questions as Array<{ question?: unknown }>)
          .map((q) => (typeof q?.question === "string" ? q.question.replace(/\s+/g, " ").trim() : ""))
          .filter(Boolean)
      : [];
    const ansObj =
      d.entrada?.answers && typeof d.entrada.answers === "object" && !Array.isArray(d.entrada.answers)
        ? (d.entrada.answers as Record<string, unknown>)
        : null;
    const ansPares = ansObj
      ? Object.entries(ansObj)
          .filter(([, v]) => typeof v === "string" && v.trim())
          .map(([k, v]) => (qs.length === 1 && k === qs[0] ? String(v).trim() : `${k}: ${String(v).trim()}`))
      : [];
    const respCruda = ansPares.length ? ansPares.join("; ") : d.resultado?.texto ? limpiarCola(d.resultado.texto) : "";
    const resp = respCruda ? compacto(respCruda, TOPE_RESPUESTA) : "";
    if (!qs.length && !resp) return null;
    const preg = qs.length ? compacto(qs.join(" / "), TOPE_PREGUNTA) : "";
    const cuerpo = preg ? (resp ? `${preg} — respuesta: ${resp}` : preg) : `respuesta: ${resp}`;
    const linea = preg
      ? resp
        ? `[preguntó al usuario: ${preg} — respuesta: ${resp}]`
        : `[preguntó al usuario: ${preg}]`
      : `[preguntó al usuario — respuesta: ${resp}]`;
    return { tipo: "pregunta", cuerpo, linea };
  }
  return null;
}

/** Lo que hizo una herramienta, en una línea y sin lo que devolvió: "[corrió: git status]", "[usó Read: /x/y.ts]", o el resumen de `ExitPlanMode` / `AskUserQuestion`. */
export function lineaDeHerramienta(m: Crudo, k: number): string {
  const d = m.det[k];
  const esp = detalleEspecialDeHerramienta(d);
  if (esp) return esp.linea;
  const cmd = d && d.nombre === "Bash" && typeof d.entrada.command === "string" ? d.entrada.command : null;
  if (cmd) return `[corrió: ${unaLinea(cmd)}]`;
  return `[usó ${unaLinea(m.herramientas[k] ?? d?.nombre ?? "?")}]`;
}

/** ¿Es un mensaje de la conversación (el usuario o el modelo), y no una marca o algo que inyecta Claude Code o un puente? */
function hablado(m: Crudo): boolean {
  const x = m.marcas;
  if (x.meta || x.error != null || x.compacto || x.destrabo || x.cambio) return false;
  // Una tarea de fondo que terminó, un mensaje de otra sesión, etc.: no lo escribió la persona.
  if (m.rol === "user" && x.origen && x.origen !== "human") return false;
  // `/compact` solo y el prompt interno `nota-compactar` que inyectan los puentes no son mensajes de la persona.
  if (m.rol === "user" && !m.imagenes?.length && limpiarTextoUsuario(m.texto) === null) return false;
  return true;
}

/** Lo que dijo un mensaje en limpio: el texto (recortado), las imágenes, herramientas y planes/preguntas destacados. */
type Dicho = { rol: "user" | "assistant"; modelo: string | null; texto: string; herr: string[]; especiales: string[]; ajeno?: boolean };

function dichoDe(m: Crudo, topeMensaje = TOPE_MENSAJE): Dicho {
  const imgs = (m.imagenes ?? []).map(() => "[imagen]").join(" ");
  let texto = m.rol === "user" ? (limpiarTextoUsuario(m.texto) ?? "") : m.texto.trim();
  if (texto.length > topeMensaje) texto = `${texto.slice(0, topeMensaje)}… [mensaje recortado]`;
  if (m.rol === "user") return { rol: "user", modelo: null, texto: [texto, imgs].filter(Boolean).join(" "), herr: [], especiales: [], ajeno: deOtroAgente(m.texto) };
  const herr: string[] = [];
  const especiales: string[] = [];
  const total = Math.max(m.herramientas.length, m.det.length);
  for (let k = 0; k < total; k++) {
    const esp = detalleEspecialDeHerramienta(m.det[k]);
    if (esp) especiales.push(esp.linea);
    else herr.push(lineaDeHerramienta(m, k));
  }
  return { rol: "assistant", modelo: m.modelo && m.modelo !== "<synthetic>" ? m.modelo : null, texto, herr, especiales };
}

/** Lo que dijo el modelo entre dos mensajes de la persona, en un solo bloque: un encabezado, sus textos, herramientas y planes/preguntas (las herramientas repetidas seguidas, una; las que pasan el tope, contadas; planes y preguntas siempre entran). */
function bloqueAsistente(partes: Dicho[]): string {
  const modelo = partes.find((d) => d.modelo)?.modelo ?? null;
  const lineas: string[] = [];
  let herr: string[] = [];
  const volcar = () => {
    const unicas = herr.filter((h, i) => h !== herr[i - 1]);
    lineas.push(...unicas.slice(0, TOPE_HERRAMIENTAS));
    if (unicas.length > TOPE_HERRAMIENTAS) lineas.push(`[… y ${unicas.length - TOPE_HERRAMIENTAS} herramientas más]`);
    herr = [];
  };
  for (const d of partes) {
    if (d.texto) {
      volcar();
      lineas.push(d.texto);
    }
    herr.push(...d.herr);
    if (d.especiales.length) {
      volcar();
      lineas.push(...d.especiales);
    }
  }
  volcar();
  return lineas.length ? `${modelo ? `Asistente (${modelo})` : "Asistente"}: ${lineas.join("\n")}` : "";
}

/**
 * Los mensajes hablados como bloques para el modelo nuevo: uno por mensaje de la persona y uno por cada tramo de trabajo del modelo
 * (los mensajes seguidos del modelo —una llamada a una herramienta cada uno— se juntan: antes cada uno repetía su encabezado).
 */
function bloquesDe(hablados: Crudo[], quien: string, topeMensaje: number): { t: string; n: number }[] {
  const bloques: { t: string; n: number }[] = [];
  let tramo: Dicho[] = [];
  const cerrar = () => {
    const b = bloqueAsistente(tramo);
    if (b) bloques.push({ t: b, n: tramo.length });
    tramo = [];
  };
  for (const m of hablados) {
    const d = dichoDe(m, topeMensaje);
    if (d.rol === "assistant") {
      tramo.push(d);
      continue;
    }
    cerrar();
    if (d.texto) bloques.push({ t: d.ajeno ? d.texto : `${quien}: ${d.texto}`, n: 1 });
  }
  cerrar();
  return bloques;
}

export type Relevo = {
  /** El texto completo (la nota y la conversación). `""`: no hay nada hablado todavía. */
  texto: string;
  /** Cuántos mensajes quedaron afuera por el tope (los más viejos). */
  omitidos: number;
  /** Cuántos mensajes entraron. */
  incluidos: number;
};

/**
 * Lo hablado hasta ahora en una conversación (`todos`, ya con los transcripts de todos los motores juntos), armado para el motor que
 * sigue: los textos del usuario y del modelo, lo más nuevo al final; cada herramienta, una línea; las imágenes, "[imagen]". Entra lo
 * más reciente hasta `tope` caracteres y se avisa cuántos mensajes anteriores se omitieron. `desde` (ms): sólo lo posterior a esa
 * hora, para un motor que vuelve a una sesión suya y ya tiene lo anterior. `de` y `a`: los modelos, para la nota.
 */
export function armarRelevo(todos: Crudo[], x: { de: string; a: string; tope?: number; desde?: number; motivo?: "volver" | "ramificar" }): Relevo {
  const tope = x.tope != null && Number.isFinite(x.tope) && x.tope > 0 ? Math.floor(x.tope) : TOPE_RELEVO;
  const topeMensaje = Math.min(TOPE_MENSAJE, Math.max(200, tope));
  const quien = dueno();
  const horas = new Map<Crudo, number>();
  let ultima = -Infinity;
  for (const m of todos) {
    ultima = msDe(m) ?? ultima;
    horas.set(m, ultima);
  }
  const bloques = bloquesDe(
    todos.filter((m) => hablado(m) && (x.desde === undefined || (horas.get(m) ?? -Infinity) > x.desde)),
    quien,
    topeMensaje,
  );
  if (!bloques.length) return { texto: "", omitidos: 0, incluidos: 0 };
  // De lo último a lo primero, hasta llenar el cupo; el más nuevo siempre entra (recortado si hace falta).
  const entran: string[] = [];
  let usado = 0;
  let incluidos = 0;
  for (let i = bloques.length - 1; i >= 0; i--) {
    const b = bloques[i];
    const costo = b.t.length + 2;
    if (usado + costo > tope && entran.length) break;
    entran.unshift(costo > tope ? `${b.t.slice(0, Math.max(0, tope - 40))}… [recortado]` : b.t);
    usado += costo;
    incluidos += b.n;
  }
  const omitidos = bloques.reduce((a, b) => a + b.n, 0) - incluidos;
  const nota = [
    x.motivo === "volver"
      ? "# Historial de esta conversación (se volvió atrás)"
      : x.motivo === "ramificar"
        ? "# Historial de esta conversación (rama)"
        : "# Historial de esta conversación (cambio de motor)",
    x.motivo === "volver"
      ? `Esta conversación ${deDueno()} se retomó desde un mensaje anterior: lo que se habló después se descartó y para vos nunca pasó. ${
          x.desde === undefined ? "Abajo está lo hablado hasta ahí." : "Lo anterior ya lo tenés en tu propia sesión; abajo está sólo lo que falta hasta ahí."
        } Seguís vos (\`${x.a}\`), en la misma carpeta y con las mismas herramientas.`
      : x.motivo === "ramificar"
        ? `Esta conversación ${deDueno()} es una rama de otra: arranca desde un mensaje de esa conversación (que venía con \`${x.de}\`) y seguís vos (\`${x.a}\`), en la misma carpeta y con las mismas herramientas.`
        : x.desde === undefined
      ? `Esta conversación ${deDueno()} empezó con \`${x.de}\` y ahora seguís vos (\`${x.a}\`), en la misma carpeta y con las mismas herramientas.`
      : `Ya habías hablado en esta conversación ${deDueno()}, pero siguió un rato con \`${x.de}\` sin vos, y ahora volvés vos (\`${x.a}\`), en la misma carpeta. Lo anterior ya lo tenés en tu propia sesión; abajo está sólo lo que pasó mientras no estabas.`,
    `Abajo está lo hablado: sólo los textos, sin lo que devolvieron las herramientas (cada una aparece resumida en un renglón, por ejemplo "[corrió: git status]"). Tomalo como contexto y seguí desde el último mensaje, sin repetir lo que ya está hecho.`,
    ...(omitidos ? [`(se omitieron ${omitidos} mensajes anteriores)`] : []),
  ].join("\n");
  return { texto: `${nota}\n\n${entran.join("\n\n")}`, omitidos, incluidos };
}

/** El título con el que empieza todo relevo que arma Trama: lo que no lo trae lo dejó el modelo (el resumen del cierre por cupo). */
const MARCA_RELEVO = "# Historial de esta conversación";
const TITULO_RESUMEN = "## Resumen que dejó el modelo al cerrar por cupo";
const TITULO_NOTA = "## Nota del modelo antes de compactar";

/**
 * Lo que el modelo dejó escrito en `relevos/<sid>.md` (el resumen del cierre por cupo), si es de él: un relevo armado por Trama
 * empieza con `MARCA_RELEVO` y se vuelve a armar desde el transcript, así que no cuenta, salvo la sección del resumen que ya traía.
 * `null` si no hay nada que pasar.
 */
export function resumenDelModelo(previo: string | null | undefined): string | null {
  const t = (previo ?? "").trim();
  if (!t) return null;
  if (!t.startsWith(MARCA_RELEVO)) return t;
  // Un relevo de Trama que ya traía el resumen (dos cambios de motor seguidos): el resumen sigue viajando.
  const i = t.indexOf(`\n${TITULO_RESUMEN}\n`);
  if (i < 0) return null;
  const resto = t.slice(i + TITULO_RESUMEN.length + 2);
  const fin = resto.indexOf(`\n\n${TITULO_NOTA}\n`);
  return (fin < 0 ? resto : resto.slice(0, fin)).trim() || null;
}

/** Recorta un texto al tope del relevo (se queda con el final, que es lo más reciente). */
const aTope = (t: string, tope: number) => (t.length > tope ? `[recortado] …${t.slice(t.length - tope)}` : t);

/**
 * Suma al relevo lo que el modelo dejó escrito para el que sigue: su resumen del cierre por cupo y su nota antes de compactar,
 * cada uno con su título y con el mismo tope que el relevo. Sin ninguno de los dos devuelve `texto` tal cual.
 */
export function sumarAlRelevo(texto: string, x: { resumen?: string | null; nota?: string | null; tope?: number }): string {
  const tope = x.tope != null && Number.isFinite(x.tope) && x.tope > 0 ? Math.floor(x.tope) : TOPE_RELEVO;
  const partes: string[] = [];
  if (texto) partes.push(texto);
  const resumen = x.resumen?.trim();
  const nota = x.nota?.trim();
  if (resumen) partes.push(`${TITULO_RESUMEN}\n${aTope(resumen, tope)}`);
  if (nota) partes.push(`${TITULO_NOTA}\n${aTope(nota, tope)}`);
  return partes.join("\n\n");
}
