// El aviso de «sin contestar»: un líder termina su turno pidiendo algo (o deja una pregunta abierta), el dueño no contesta en N minutos y el motor manda UN
// aviso al panel del celular. Sin ningún modelo: un reloj y texto que ya existe. Corre en el motor, no en la ventana; el cableado está
// en nucleo.ts y la regla entera en docs/reglas/lideres.md. Acá va lo puro, con el reloj, el envío y las lecturas inyectados: lo
// prueba `tests/sin-contestar.test.ts`. Sin imports.

export type ConfigSinContestar = { activo: boolean; minutos: number; panel: string };
export const CONFIG_SIN_CONTESTAR: ConfigSinContestar = { activo: true, minutos: 30, panel: "" };
export const MINUTOS_MIN = 5;
export const MINUTOS_MAX = 240;
/** Pasado este rato desde el plazo (la PC estuvo apagada o suspendida), el aviso ya no sirve. */
export const VENCIDO_MS = 2 * 3_600_000;
/** Espera antes de cada reintento si el panel no contesta. */
export const REINTENTOS_MS = [30_000, 120_000, 300_000] as const;
/** Sin saber si quedan workers vivos (la lista de `pa` no llegó), se vuelve a mirar en este rato. */
export const LUEGO_MS = 60_000;
export const TOPE_ENVIO_MS = 10_000;
const TOPE_TEXTO = 300;
const TOPE_PANEL = 300;
/** El panel rechaza un nombre de líder o de proyecto más largo, o con saltos de línea. */
const TOPE_NOMBRE = 80;
/** Una espera guardada más vieja que esto no sirve ni para no repetir. */
const OLVIDO_MS = 7 * 86_400_000;

/** La dirección del panel, sin barra al final; "" si no es `http(s)://…`. */
export function direccionPanel(v: unknown): string {
  if (typeof v !== "string" || !v.trim() || v.trim().length > TOPE_PANEL) return "";
  try {
    const u = new URL(v.trim());
    if ((u.protocol !== "http:" && u.protocol !== "https:") || u.username || u.password || u.search || u.hash) return "";
    return u.href.replace(/\/+$/, "");
  } catch {
    return "";
  }
}

/** Lo guardado más lo que viene: sólo los campos válidos; los minutos, dentro de los topes. */
export function configSinContestar(antes: ConfigSinContestar, x: unknown): ConfigSinContestar {
  const o = (x && typeof x === "object" ? x : {}) as { activo?: unknown; minutos?: unknown; panel?: unknown };
  return {
    activo: typeof o.activo === "boolean" ? o.activo : antes.activo,
    minutos: typeof o.minutos === "number" && Number.isFinite(o.minutos) ? Math.min(MINUTOS_MAX, Math.max(MINUTOS_MIN, Math.round(o.minutos))) : antes.minutos,
    // Vacío la borra; una dirección mal escrita no pisa la que había.
    panel: typeof o.panel === "string" ? (o.panel.trim() ? direccionPanel(o.panel) || antes.panel : "") : antes.panel,
  };
}

/** Markdown a texto corrido: sin bloques de código, marcas ni direcciones de los enlaces. */
export function textoPlano(md: string): string {
  return md
    .replace(/```[\s\S]*?(```|$)/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/<\/?[a-zA-Z][^>]*>/g, " ")
    .replace(/^\s{0,3}(#{1,6}\s+|>\s?|[-*+]\s+|\d+[.)]\s+)/gm, "")
    .replace(/^\s*\|?[\s:|-]{3,}\|?\s*$/gm, " ")
    .replace(/(\*\*|__|~~|`|\*)/g, "")
    .replace(/\|/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** El final del texto, hasta `tope` letras, cortado en una palabra. */
export function finalDe(texto: string, tope = TOPE_TEXTO): string {
  const letras = [...texto];
  if (letras.length <= tope) return texto;
  const cola = letras.slice(-(tope - 1)).join("");
  const espacio = cola.indexOf(" ");
  return "…" + (espacio >= 0 && espacio < 40 ? cola.slice(espacio + 1) : cola);
}

// Conservamos las posiciones y los saltos de línea para poder recuperar el pedido original, incluso si tiene Markdown.
const ocultar = (s: string) => s.replace(/[^\n]/g, " ");
function ocultarCodigo(s: string): string {
  // Los comandos que tiene que correr el dueño pueden venir tanto en una línea como en un bloque de código.
  return s.replace(/[^\n]+/g, (linea) => /^[\s`]*![ \t]+\S/.test(linea) ? linea : ocultar(linea));
}

const PEDIDOS = [
  /(?:^|(?<=[\s`]))![ \t]+\S/g,
  /(?<![\p{L}\p{N}_])(?:cont[eé]stame|contest[aá]me|dime|dec[ií]me|escrib[ií]me|confirm[aá]me|eleg[ií]|pas[aá]me|pásame|respond[eé]me|respóndeme|avis[aá]me|avísame|mand[aá]me|mándame|envi[aá]me|envíame|indic[aá]me|mostr[aá]me|confirmá|aprobá|corré|ejecutá|necesito que|me falta que|esper(?:o|a|ando) (?:tu|que me)|quedo a la espera de tu)(?![\p{L}\p{N}_])/giu,
  /\b(?:please(?!\s+(?:note|be aware)\b)|let me know|i need you to|awaiting your|waiting for your|write me|text me|can you|could you|would you|you need to)\b/gi,
  /(?:^|(?<=[.!?;,\n:]))[ \t*#>\d.)-]*(?:elige|responde|contesta|confirma|aprueba|ejecuta|confirm|reply|respond|answer|choose|pick|approve|run|execute|send me|tell me|share|paste|provide|decide)\b(?!\s*(?::|(?:was|is|has|completed|finished|passed|sent)\b))/gi,
];
// Una negación se limita a su cláusula: «no hace falta que contestes, pero decime…» sí pide algo.
const NEGACION = /\b(?:no (?:hace falta|es necesario|necesit(?:o|[aá]s?)|ten[eé]s que|tienes que|te pido|esper[oó])|no (?:me )?(?:contestes|respondas|confirmes|apruebes|corras|ejecutes|mandes|envíes)|no (?:necesito|hace falta|hay que) (?:nada|que hagas|hacer nada|respuesta|confirmaci[oó]n)|no hagas nada|(?:you )?(?:don't|do not|don’t) (?:need|have) to|i (?:don't|do not|don’t) need you to|no need (?:for you )?to|no (?:reply|response|confirmation|approval) (?:is )?(?:needed|required|necessary)|no action needed|nothing (?:else )?(?:to do|is needed)|(?:please )?(?:don't|do not|don’t) (?:reply|respond|confirm|approve|run|answer|send|execute))\b[^.!?;\n,]*?(?=\s+(?:pero|sino|but|however)\b|[.!?;\n,]|$)/gi;

/** Saca código, enlaces, citas y marcas: lo que no es texto visible del dueño. */
function hacerVisible(md: string): string {
  return md
    .replace(/^ {0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^ {0,3}\1[ \t]*$|(?![\s\S]))/gm, ocultarCodigo)
    .replace(/(?:^|\n\n)(?: {4}|\t)[^\n]*(?:\n(?: {4}|\t)[^\n]*)*/g, ocultarCodigo)
    .replace(/(`+)([\s\S]*?)\1/g, ocultarCodigo)
    .replace(/!\[[^\]]*\]\((?:[^()]|\([^()]*\))*\)/g, ocultar)
    .replace(/\]\((?:[^()]|\([^()]*\))*\)/g, ocultar)
    .replace(/(?:https?:\/\/|www\.)[^\s<>"«»“”]+/gi, ocultar)
    .replace(/«[^»]*»|"[^"]*"|“[^”]*”/g, ocultar)
    .replace(/<\/?[a-zA-Z][^>]*>/g, ocultar)
    .replace(/\*\*|__|~~/g, ocultar);
}

/** Busca el último indicio de que el dueño tiene algo que responder o hacer. */
function pedidoEnVisible(visible: string): { indice: number; largo: number } | null {
  const pregunta = visible.lastIndexOf("?");
  const afirmativo = visible.replace(NEGACION, ocultar);
  const pedido = PEDIDOS.flatMap((p) => [...afirmativo.matchAll(p)]).sort((a, b) => a.index - b.index).at(-1);
  if (pedido && pedido.index > pregunta) return { indice: pedido.index, largo: pedido[0].length };
  return pregunta >= 0 ? { indice: pregunta, largo: 1 } : null;
}

function pedidoEn(md: string): { indice: number; largo: number; visible: string } | null {
  const visible = hacerVisible(md);
  const p = pedidoEnVisible(visible);
  return p ? { ...p, visible } : null;
}

/** Una pregunta respondida en la frase siguiente («¿Por qué pasaba? Porque…») no pide nada. */
const AUTO_RESPUESTA = /(?:^|[.!?;\n]\s*)[¿]?[^.!?\n]*\?\s*(?=(?:porque|es que|ya que|la raz[oó]n|resulta que|se debe|por eso|s[ií],|no,|fue |era |hubo |qued[oó] |lo hice|se (?:cort|ca[ií]|romp|arregl|recuper|resolv|solucion)|ya (?:se |lo |est|qued|termin|hice|seg)|because|since|the reason|actually|yes,|no,))/gi;
/** «Si querés, después puedo…» es una oferta, no un pedido; si pide algo («Si querés, decime…»), se conserva. */
const OPCIONAL = /(?:^|[.!?;\n]\s*)(?:si quer[eé]s|si quieres|si te interesa|si lo necesit[aá]s|if you want|if you'?d like|if you prefer)\b[^\n.!?]*(?:[.!?]|$)/gi;
/** Cuánto del cierre del mensaje se mira para decidir si pide algo. */
const COLA_TAM = 700;

/** El final del último mensaje, sin preguntas que se contestan solas ni ofertas opcionales. */
export function finalParaPedido(md: string): string {
  const letras = [...hacerVisible(md)];
  let inicio = Math.max(0, letras.length - COLA_TAM);
  if (inicio > 0) {
    const ventana = letras.slice(inicio, inicio + 250);
    const salto = ventana.indexOf("\n");
    const punto = ventana.findIndex((c, i) => /[.!?]/.test(c) && /\s/.test(ventana[i + 1] ?? ""));
    const corte = salto >= 0 ? salto + 1 : punto >= 0 ? punto + 1 : 0;
    inicio += corte;
  }
  return letras
    .slice(inicio)
    .join("")
    .replace(AUTO_RESPUESTA, ocultar)
    .replace(OPCIONAL, (clause) => (pedidoEnVisible(clause) ? clause : ocultar(clause)));
}

/** ¿El final del último mensaje le pide algo al dueño? Se mira el cierre, no el mensaje entero. */
export function pideRespuesta(md: string): boolean {
  return pedidoEnVisible(finalParaPedido(md)) !== null;
}

/** "pregunta": su cierre pide algo; "listo": terminó y no necesita respuesta. */
export function motivoDeTexto(md: string): "pregunta" | "listo" {
  return pideRespuesta(md) ? "pregunta" : "listo";
}

/** El final habitual si incluye el pedido; si quedó atrás, el fragmento donde se lo hizo. */
function textoDePedido(md: string): string {
  const pedido = pedidoEn(md);
  if (!pedido) return "";
  const { indice, largo, visible } = pedido;
  const antes = [...visible.slice(0, indice).matchAll(/\n|[.!?]\s+/g)].at(-1);
  const inicio = antes ? antes.index + antes[0].length : 0;
  const resto = visible.slice(indice + largo);
  const corte = resto.search(/\n|[.!?](?=\s|$)/);
  const fin = visible[indice] === "?" ? indice + 1 : corte < 0 ? md.length : indice + largo + corte + (resto[corte] === "\n" ? 0 : 1);
  const fragmento = textoPlano(md.slice(inicio, fin));
  const final = finalDe(textoPlano(md));
  if (fragmento && final.includes(fragmento)) return final;
  if ([...fragmento].length <= TOPE_TEXTO) return fragmento;
  if (visible[indice] === "?") return finalDe(textoPlano(md.slice(inicio, indice + 1)));
  const letras = [...textoPlano(md.slice(indice, fin))];
  return letras.length <= TOPE_TEXTO ? letras.join("") : letras.slice(0, TOPE_TEXTO - 1).join("") + "…";
}

const nombreDePanel = (s: string) => [...s.replace(/[\x00-\x1f\x7f]+/g, " ").trim()].slice(0, TOPE_NOMBRE).join("").trim();

type MensajeFondo = {
  rol?: string;
  texto?: string;
  ts?: string | null;
  origen?: string | null;
  cierres?: string[];
  det?: { nombre: string; entrada: Record<string, unknown>; resultado?: { texto: string; error?: boolean } | null }[];
};
// Las mismas formas que lee `tareasDeFondo` (src/hilo/fondo-logica.ts), que el motor no puede importar: un test los compara.
const ID_BASH = /^[^\n]*?(?:running in background with ID|moved to the background \(ID): ?([\w-]+)/;
const ID_AGENT = /\bagentId: ?([\w-]+)/;
const CIERRE = /<task-id>\s*([^<\s]+)\s*<\/task-id>/g;

/** ¿Quedó algo lanzado en segundo plano que todavía no avisó que terminó? */
export function fondoAbierto(mensajes: readonly MensajeFondo[]): boolean {
  const abiertas = new Set<string>();
  for (const m of mensajes) {
    if (m.rol === "user" && m.origen !== "human" && m.texto?.includes("<task-notification>")) for (const c of m.texto.matchAll(CIERRE)) abiertas.delete(c[1]);
    for (const h of m.det ?? []) {
      if (h.nombre === "TaskStop" || h.nombre === "KillShell") {
        const id = h.entrada.task_id || h.entrada.shell_id;
        if (typeof id === "string" && h.resultado && !h.resultado.error) abiertas.delete(id.trim());
        continue;
      }
      const r = h.resultado;
      if (!r || r.error) continue;
      const bash = h.nombre === "Bash";
      if (!bash && !((h.nombre === "Agent" || h.nombre === "Task") && h.entrada.run_in_background === true)) continue;
      const id = (bash ? ID_BASH : ID_AGENT).exec(r.texto)?.[1];
      if (id) abiertas.add(id);
    }
    for (const id of m.cierres ?? []) abiertas.delete(id);
  }
  return abiertas.size > 0;
}

/** Por qué espera un líder y cómo retoma solo (espejo de los tipos de src/datos/contrato.ts). */
export type MotivoEspera = "pide" | "pregunta" | "corto" | "listo";
export type SigueSolo = { que: "fondo" | "hora"; cuando?: number };

/** `M H * * *` o `M H D M *`, en hora local: lo único que se puede saber con certeza de un `CronCreate`. */
const CRON_NUM = /^\s*(\d{1,2})\s+(\d{1,2})\s+(\*|\d{1,2})\s+(\*|\d{1,2})\s+\*\s*$/;

function proximaDeCron(expr: string, desde: number): number | null {
  const m = CRON_NUM.exec(expr);
  if (!m) return null;
  const min = Number(m[1]);
  const hora = Number(m[2]);
  const dia = m[3] === "*" ? null : Number(m[3]);
  const mes = m[4] === "*" ? null : Number(m[4]);
  if (min > 59 || hora > 23 || (dia !== null && (dia < 1 || dia > 31)) || (mes !== null && (mes < 1 || mes > 12))) return null;
  const base = new Date(desde);
  for (let i = 0; i <= 32; i++) {
    const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() + i, hora, min, 0, 0);
    const t = d.getTime();
    if (t <= desde || (dia !== null && d.getDate() !== dia) || (mes !== null && d.getMonth() + 1 !== mes)) continue;
    return t;
  }
  return null;
}

function fechaDe(x: unknown): number | null {
  if (typeof x !== "string" && typeof x !== "number") return null;
  const t = typeof x === "number" ? x : Date.parse(x);
  return Number.isFinite(t) ? t : null;
}

/**
 * Próxima tarea programada con hora conocida (`CronCreate`, `ScheduleWakeup`), o `null` si no se puede saber con certeza.
 * Los `CronDelete` que salieron bien descartan su tarea; los resultados con error no cuentan.
 */
export function proximaHora(mensajes: readonly MensajeFondo[], ahora: number): number | null {
  const borrados = new Set<string>();
  const programadas: { id: string | null; cuando: number }[] = [];
  for (const m of mensajes) {
    for (const h of m.det ?? []) {
      const r = h.resultado;
      if (!r || r.error) continue;
      if (h.nombre === "CronDelete") {
        const id = h.entrada.id ?? h.entrada.cron_id;
        if (typeof id === "string") borrados.add(id.trim());
        continue;
      }
      if (h.nombre === "CronCreate") {
        const expr = h.entrada.cron ?? h.entrada.expresion;
        if (typeof expr !== "string") continue;
        const cuando = proximaDeCron(expr, ahora);
        if (cuando !== null) programadas.push({ id: typeof h.entrada.id === "string" ? h.entrada.id.trim() : null, cuando });
        continue;
      }
      if (h.nombre !== "ScheduleWakeup") continue;
      const explicita = fechaDe(h.entrada.at ?? h.entrada.when ?? h.entrada.fecha ?? h.entrada.wakeAt);
      const ms = typeof h.entrada.delayMs === "number" ? h.entrada.delayMs : typeof h.entrada.delay_ms === "number" ? h.entrada.delay_ms : null;
      const seg = typeof h.entrada.delaySeconds === "number" ? h.entrada.delaySeconds : typeof h.entrada.delay_seconds === "number" ? h.entrada.delay_seconds : typeof h.entrada.segundos === "number" ? h.entrada.segundos : null;
      const retraso = [ms, typeof seg === "number" ? seg * 1000 : null].find((x) => typeof x === "number" && Number.isFinite(x) && x >= 0);
      const llamada = fechaDe(m.ts);
      const cuando = explicita ?? (typeof retraso === "number" && llamada !== null ? llamada + retraso : null);
      if (cuando !== null) programadas.push({ id: null, cuando });
    }
  }
  const futuras = programadas.filter((p) => (!p.id || !borrados.has(p.id)) && p.cuando > ahora && p.cuando - ahora <= 30 * 86_400_000);
  return futuras.length ? Math.min(...futuras.map((p) => p.cuando)) : null;
}

/** Lo que hace falta saber de un líder en el momento de avisar. */
export type Mirado = {
  lider: string;
  proyecto: string;
  /** Epoch s, sólo si cache.ts lo sabe. */
  cacheVence: number | null;
  /** Está en un turno. */
  ocupado: boolean;
  /** Workers vivos suyos; `null`: todavía no se sabe. */
  workers: number | null;
  /** Tareas de fondo o subagentes vivos. */
  fondo: boolean;
  /** Algo en su cola de mensajes (esperando o en camino). */
  cola: boolean;
  /** El último mensaje con texto de la conversación. */
  ultimo: { rol: string; texto: string } | null;
};

/** De dónde sale lo de `Mirado`; en la app, `lideres.json`, la barra, `pa` y el transcript. */
export type Fuentes = {
  lideres: () => Promise<readonly { sid: string; rol?: string }[]>;
  barra: (sid: string) => Promise<{ lider: string; proyecto: string; cacheVence: number | null } | null>;
  ocupado: (sid: string) => boolean | Promise<boolean>;
  workers: (sid: string) => Promise<number | null>;
  subagentes: (sid: string) => Promise<boolean>;
  cola: (sid: string) => boolean;
  mensajes: (sid: string) => Promise<readonly MensajeFondo[]>;
  /** ¿Tiene proceso? Sin él no queda nada de fondo vivo. */
  conProceso: (sid: string) => boolean;
};

/**
 * Lo de un líder, o `null` si no es un líder de la app. Los chats de Privado no están en `lideres.json` (viven en su bóveda): de ellos no
 * se lee ni el nombre ni el texto. Tampoco el analista de Ramas ni uno cerrado o archivado (ya salieron de la lista).
 */
export async function mirarLider(f: Fuentes, sid: string): Promise<Mirado | null> {
  if (!(await f.lideres()).some((l) => l.sid === sid && l.rol !== "analista")) return null;
  const barra = await f.barra(sid);
  if (!barra) return null;
  const mensajes = await f.mensajes(sid);
  const ultimo = mensajes.findLast((m) => m.texto?.trim() && (m.rol === "assistant" || m.rol === "user"));
  return {
    ...barra,
    ocupado: await f.ocupado(sid),
    workers: await f.workers(sid),
    fondo: f.conProceso(sid) && (fondoAbierto(mensajes) || (await f.subagentes(sid))),
    cola: f.cola(sid),
    ultimo: ultimo ? { rol: ultimo.rol!, texto: ultimo.texto! } : null,
  };
}

export type Aviso = {
  origen: "pc" | "laptop";
  sid: string;
  turno: string;
  lider: string;
  proyecto: string;
  texto: string;
  cache_vence: number | null;
  minutos: number;
};

/** El POST al panel, con 10 s de tope. El error lleva sólo el estado HTTP o el código de red: nunca lo mandado. */
export async function enviarAlPanel(panel: string, aviso: Aviso, pedir: typeof fetch = fetch, topeMs = TOPE_ENVIO_MS): Promise<void> {
  const r = await pedir(`${panel}/api/trama/sin-contestar`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Panel": "1" },
    body: JSON.stringify(aviso),
    redirect: "error",
    signal: AbortSignal.timeout(topeMs),
  });
  await r.body?.cancel().catch(() => {});
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
}

/** `laptop` si la máquina se llama así o (Linux) tiene batería; si no, `pc`. */
export function origenDe(nombres: readonly string[], conBateria: boolean): "pc" | "laptop" {
  return conBateria || nombres.some((n) => /laptop|notebook|port[aá]til/i.test(n)) ? "laptop" : "pc";
}

/** Lo que se guarda de cada líder que espera: nada del chat salvo la pregunta que hizo. */
type Espera = { turno: string; desde: number; pide?: boolean; pregunta?: string; avisado?: boolean; intentos?: number; proximo?: number };

export type DepsSinContestar = {
  /** Epoch ms. */
  ahora: () => number;
  poner: (ms: number, f: () => void) => unknown;
  soltar: (reloj: unknown) => void;
  config: () => Promise<ConfigSinContestar>;
  mirar: (sid: string) => Promise<Mirado | null>;
  enviar: (panel: string, aviso: Aviso) => Promise<void>;
  origen: () => "pc" | "laptop";
  guardar: (json: string) => unknown;
  log: (linea: string) => void;
};

export function crearSinContestar(d: DepsSinContestar) {
  const esperas = new Map<string, Espera>();
  const relojes = new Map<string, unknown>();
  const enVuelo = new Set<Espera>();

  const guardar = () => void d.guardar(JSON.stringify({ version: 1, esperas: Object.fromEntries(esperas) }));
  function soltar(sid: string) {
    if (relojes.has(sid)) d.soltar(relojes.get(sid));
    relojes.delete(sid);
  }
  function poner(sid: string, ms: number) {
    soltar(sid);
    relojes.set(sid, d.poner(Math.max(0, ms), () => {
      relojes.delete(sid);
      void disparar(sid).catch((e) => d.log(`no se pudo revisar la espera: ${String((e as Error)?.name ?? "error")}`));
    }));
  }
  async function programar(sid: string) {
    const e = esperas.get(sid);
    if (!e || e.avisado) return soltar(sid);
    const { minutos } = await d.config();
    if (esperas.get(sid) !== e) return;
    poner(sid, Math.max(e.desde + minutos * 60_000, e.proximo ?? 0) - d.ahora());
  }
  function quitar(sid: string) {
    soltar(sid);
    if (esperas.delete(sid)) guardar();
  }

  async function disparar(sid: string) {
    const e = esperas.get(sid);
    if (!e || e.avisado || enVuelo.has(e)) return;
    enVuelo.add(e);
    try {
      await avisar(sid, e);
    } finally {
      enVuelo.delete(e);
    }
  }

  async function avisar(sid: string, e: Espera) {
    const cfg = await d.config();
    if (esperas.get(sid) !== e) return;
    const plazo = e.desde + cfg.minutos * 60_000;
    if (d.ahora() < Math.max(plazo, e.proximo ?? 0)) return programar(sid);
    if (d.ahora() > plazo + VENCIDO_MS || !cfg.activo || !cfg.panel) return quitar(sid);
    const m = await d.mirar(sid);
    if (esperas.get(sid) !== e) return;
    if (!m || m.cola) return quitar(sid);
    // Con una pregunta abierta el turno sigue y lo frena el dueño, haya o no workers: sólo un turno terminado mira lo demás.
    let texto: string;
    if (!e.pide) {
      if (m.ocupado || m.fondo || (m.workers ?? 0) > 0 || m.ultimo?.rol === "user") return quitar(sid);
      texto = m.ultimo?.rol === "assistant" ? textoDePedido(m.ultimo.texto) : "";
      if (!texto) return quitar(sid);
      if (m.workers === null) {
        e.proximo = d.ahora() + LUEGO_MS;
        return programar(sid);
      }
    } else texto = finalDe(textoPlano(e.pregunta ?? m.ultimo?.texto ?? ""));
    if (!texto) return quitar(sid);
    try {
      await d.enviar(cfg.panel, {
        origen: d.origen(),
        sid,
        turno: e.turno,
        lider: nombreDePanel(m.lider) || sid.slice(0, 8),
        proyecto: nombreDePanel(m.proyecto),
        texto,
        cache_vence: m.cacheVence,
        minutos: Math.round((d.ahora() - e.desde) / 60_000),
      });
      e.avisado = true;
      delete e.proximo;
    } catch (err) {
      e.intentos = (e.intentos ?? 0) + 1;
      if (e.intentos > REINTENTOS_MS.length) {
        e.avisado = true;
        d.log(`no se pudo avisar al panel (turno ${e.turno}, ${e.intentos} intentos): ${String((err as Error)?.message ?? "error").slice(0, 80)}`);
      } else e.proximo = d.ahora() + REINTENTOS_MS[e.intentos - 1];
    }
    if (esperas.get(sid) !== e) return;
    guardar();
    await programar(sid);
  }

  function empezar(sid: string, extra: Pick<Espera, "pide" | "pregunta">) {
    const antes = esperas.get(sid);
    // El mismo turno avisado dos veces (un `fin` repetido): sin un mensaje o un turno nuevo en el medio no vuelve a empezar.
    if (antes && !antes.pide && !extra.pide) return;
    const desde = d.ahora();
    esperas.set(sid, { turno: `${sid}:${Math.floor(desde / 1000)}`, desde, ...extra });
    guardar();
    void programar(sid);
  }

  return {
    /** Terminó un turno. */
    termino: (sid: string) => empezar(sid, {}),
    /** Quedó una pregunta o un permiso sin contestar (el turno sigue abierto). `pregunta`: su texto, si es una pregunta. */
    pregunto: (sid: string, pregunta: string | null) => empezar(sid, { pide: true, ...(pregunta ? { pregunta: finalDe(textoPlano(pregunta)) } : {}) }),
    /** Entró un mensaje, arrancó otro turno, contestó lo que se le pedía, o se cerró o archivó. */
    cancelar: quitar,
    /** Cambiaron los minutos. */
    reprogramar: () => Promise.all([...esperas.keys()].map(programar)).then(() => {}),
    /** Lo guardado antes de reiniciar. Lo que ya se anotó en esta vida gana; sin archivo no hay nada viejo que avisar. */
    async cargar(json: string | null) {
      let j: { version?: unknown; esperas?: unknown };
      try {
        j = JSON.parse(json ?? "");
      } catch {
        return;
      }
      if (j?.version !== 1 || !j.esperas || typeof j.esperas !== "object") return;
      for (const [sid, x] of Object.entries(j.esperas as Record<string, Espera>)) {
        if (esperas.has(sid) || typeof x?.turno !== "string" || typeof x.desde !== "number" || d.ahora() - x.desde > OLVIDO_MS) continue;
        esperas.set(sid, x);
        await programar(sid);
      }
    },
    parar() {
      for (const sid of [...relojes.keys()]) soltar(sid);
    },
  };
}

export type SinContestar = ReturnType<typeof crearSinContestar>;
