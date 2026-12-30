// Forma de los JSON del contrato con `pa` (ver CLAUDE.md). Todo trae
// `version`: si no es la conocida se muestra el error, no se adivina.

export const VERSION = 1;

export type { AvisoWorker } from "../../electron/avisos-worker.ts";
export type { DecisionMarca, EstadoDecision, FotoDecision, MarcaMensaje, MarcasChat, OpcionDecision, TableroRefMarca } from "../../electron/marcas-chat.ts";
import type { Remitente } from "../../electron/mensaje-lider.ts";
import type { Ausencia } from "../../electron/ausencia.ts";
import type { PerdidaCache } from "../../electron/cache-perdida.ts";
import type { RevisionEstado } from "../../electron/revision-plan-texto.ts";
export type { RevisionEstado };
export type { ArchivoTocado, Cambio, CambioPasos, Cortado, Detalle, Encabezado, EstadoPaso, Paso, TipoPaso, VistaPasos } from "./pasos";

export type Estado =
  | "trabajando"
  | "colgado"
  | "listo"
  | "decision"
  /** Frenó porque le faltó información (FALTA en su resultado): el líder tiene que dársela. No es un fallo ni «terminó». */
  | "falta-info"
  | "entregado"
  | "archivado"
  | "integrado"
  | "descartado"
  | "revertido"
  | "murio";

export type CacheFrio = null | "modelo" | "otro_dir" | "vencido";

/** "1", "2", … (cuántos hay lo decide `PA_PUESTOS`) o "aca" (tree principal). */
export type Puesto = string;

/** Una fila de `pa --hilos --json`. Tiempos en epoch (segundos). */
export type Hilo = {
  id: string;
  proyecto: string;
  tarea: string;
  /** Cómo se llama en la barra: el de `pa --titulo` o, sin él, el objetivo del brief (corto, lo arma la barra); sólo si difiere de `tarea`. Un título puesto a mano va en `tarea`. */
  titulo?: string;
  modelo: string;
  effort: string;
  origen: string;
  /** El líder que la lanzó (nombre de su sesión, p. ej. "ana-e4") y su session_id. Sin líder: `null`. */
  jefe?: string | null;
  jefe_id?: string | null;
  /** Máquina del jefe si es de otra (`jefe_id` ya con su prefijo en la vista juntada). Ausente en las locales. */
  jefe_maquina?: string | null;
  /** Id del hilo que retomó (`--seguir`), si retomó uno. */
  sigue_de: string | null;
  estado: Estado;
  en_cola: boolean;
  inicio: number;
  duracion_s: number | null;
  puesto: Puesto | null;
  /** Segundos que esperó un puesto (o lugar del tope) antes de arrancar; `null` o ausente en las corridas de antes de que se anotara. */
  espera_s?: number | null;
  rama: string | null;
  commits: number;
  decision: string | null;
  /** El worker contestó "DECISION: nada". */
  decision_nada: boolean | null;
  resultado: string | null;
  archivado: boolean | null;
  /** Consulta de sólo lectura (`--leer`). Sin rama no hay nada que cerrar. */
  leer: boolean;
  cache_ttl_s: number | null;
  cache_vence: number | null;
  cache_frio: CacheFrio;
  cache_modelo: string | null;
  /** Tope `--autocompact` (tokens) con que `pa` lanzó la corrida; `null` o ausente: la ventana nativa (vale el settings). */
  autocompact?: number | null;
  /**
   * `pa --hilos --json`: el RESULTADO trajo VERIFICACION con comando y salida (`true`), no la trajo (`false`) o `pa` todavía no lo sabe
   * (`null`, o el campo no viene: un `pa` viejo). Sólo `false` se marca: la UI no dice nada de los demás.
   */
  verificado?: boolean | null;
  /** `pa --hilos --json`: cómo le fue a `pa` al repetir la prueba del encargo. En "rojo" la rama no se integra sola (electron/seguro.ts). Sin venir: no había qué repetir. */
  verificacion?: "ok" | "rojo" | "ocupado" | "no-repetida";
  /** `pa --hilos --json`: si otro modelo revisó el cambio (cli/pa/revisor.ts). Sin venir: no hacía falta. `no-se-pudo` nunca cuenta como `bien`. */
  revision?: "pendiente" | "bien" | "observada" | "no-se-pudo";
  /** El id de la corrida que lo revisó, y por qué no se pudo. */
  revision_de?: string;
  revision_motivo?: string;
  /**
   * `pa --hilos --json`: frenó a medias (se le llenó el contexto, se quedó sin turnos o sin tiempo) y, si siguió solo, el id de la
   * corrida que lo sigue (cli/pa/seguir-solo.ts). Sin venir: terminó como siempre.
   */
  a_medias?: string;
  continua?: string;
  /** `pa --hilos --json`: un worker `entregado` que falló (código de salida distinto de 0 o `is_error`): la barra dice «No terminó», no «Terminó». Ausente en un `pa` viejo. */
  fallo?: boolean;
  /** Lo pone el main, no `pa`: cuándo vio morir la app a este worker (electron/vigia.ts). Sin verlo, no viene. */
  murio_en?: number | null;
  /**
   * Lo pone el main, no `pa`: cuándo lo frenó a propósito `pa --parar` (lo dice el evento `parar`; la lista
   * lo trae como `murio`). Con esto no es un fallo: la barra dice "frenado", sin rojo.
   */
  frenado_en?: number | null;
  /** Lo pone el main (electron/cola-pa.ts): por qué espera un worker en cola ("tope global: 5 workers vivos"). */
  cola_motivo?: string | null;
  /** Lo cortó el límite de Claude y sigue solo a esta hora (epoch s): está `en_cola`, ni corre ni falló (cli/pa/espera-cupo.ts). */
  espera_cupo?: number | null;
  /** Lo pone el main: murió en la cola, sin llegar a arrancar (nunca tuvo tarea escrita ni rama). */
  sin_arrancar?: boolean;
  /** `falta-info` que nadie contestó a tiempo: ya no pide nada, va con las que no terminaron (se le puede contestar igual). */
  falta_vencida?: boolean;
  /** Lo pone el main (cola-pa.ts): la sacó `pa --parar` antes de que arrancara. Va con `frenado_en`: no es un fallo ni un worker del líder, sólo se encuentra buscando. */
  sacada?: boolean;
  /** Lo arma la app con el evento `inicio`, antes de que la lista lo traiga: sin tarea, líder ni rama todavía. */
  arrancando?: boolean;
  /**
   * Lo pone el main, no `pa`: la máquina donde corre (`maquinas.json`). Sin
   * venir es la de esta trama: sin otra máquina configurada no viene nunca. Con él, `id` lleva el prefijo
   * `maquina:` (`conMaquina`) para no chocar con un id igual de la otra.
   */
  maquina?: string;
};

/** El id de una fila de otra máquina: `servidor:20261014-…` (los de esta máquina van sin prefijo). */
export const conMaquina = (maquina: string | undefined, id: string) => (maquina ? `${maquina}:${id}` : id);
/** Al revés: la máquina (`undefined`, esta) y el id como lo conoce su motor. */
export function sinMaquina(id: string): { maquina: string | undefined; id: string } {
  const i = id.indexOf(":");
  return i < 0 ? { maquina: undefined, id } : { maquina: id.slice(0, i), id: id.slice(i + 1) };
}

/** Una línea de `eventos.jsonl` de `pa` (`inicio`, `fin`, `parar`, …): llega al instante, la lista tarda. */
export type EventoPa = {
  tipo: string;
  id: string;
  proyecto: string;
  ts: number;
  rc?: number;
  jefe_id?: string;
  jefe?: string | null;
  tarea?: string;
  titulo?: string;
  modelo?: string;
  effort?: string;
  origen?: string;
  rama?: string;
  leer?: boolean;
  jefe_maquina?: string;
};

export type RespuestaHilos = { version: number; hilos: Hilo[] };

/**
 * Ventana de uso del plan (`rate_limits.*` del statusline, o el `rate_limit_event` del stream de un líder).
 * `resets_at` `null`: hay porcentaje pero no se sabe cuándo se reinicia.
 */
export type Ventana = { pct: number; resets_at: number | null };

/** El límite semanal propio de un modelo de Claude (hoy Fable): `modelo` es el nombre tal cual lo dice claude.ai. */
export type VentanaModelo = Ventana & { modelo: string };

/** Una ventana de cupo de una suscripción (`5h`, `7d`…): `pct` 0..100 (`null`: sin dato) y cuándo vuelve (epoch s, `null`: no se sabe). */
export type VentanaCupo = {
  id: string;
  pct: number | null;
  vuelve: number | null;
  /** La ventana no rige ahora (Google: con la semana agotada el límite de 5 h "no aplica"): no es un 0 %, es «no aplica». */
  deshabilitada?: boolean;
  /** Los pedidos contados en la ventana y su tope (OpenCode: los cuenta Trama). Sin tope (los gratis), `pct` es `null` y se dice cuántos van. */
  pedidos?: number;
  tope?: number;
};

/** El proveedor vació el uso antes de hora: se usa hasta `vence` (epoch s) y no hay nada que canjear. */
export type RegaloCupo = { ventana: string; vence: number };
/** Reinicios guardados (Antigravity): cuántos quedan y cuántos se pueden canjear ya. Los canjea la persona allá, Trama nunca. */
export type GuardadosCupo = { quedan: number; canjeables: number; motivo: "poco-uso" | "solo-titular" | null };
/** Sólo vienen si existen: sin ellos, no hay o no se sabe. */
export type Reinicios = { regalo?: RegaloCupo; guardados?: GuardadosCupo };

/** Un grupo de modelos de una suscripción con sus propias ventanas; `hasta` (YYYY-MM-DD) si el cupo vence en una fecha. */
export type GrupoCupo = Reinicios & {
  id: string;
  nombre: string;
  ventanas: VentanaCupo[];
  hasta?: string;
  /** `reparto` lo marcó sin cupo (un 429) hasta ese momento (epoch s): una marca, no un 100 % medido. */
  agotado?: number;
};

/**
 * Una suscripción conectada que no es Claude (esa sale de `five_hour`/`seven_day`), tal como la dice
 * `reparto --cupos --json`: con `ventanas` propias o repartida en `grupos`. `ts`: cuándo se leyó (epoch s).
 */
export type SuscripcionCupo = Reinicios & {
  id: string;
  nombre: string;
  /** De qué proveedor es (`claude`, `google`, `chatgpt`) y cuál es su cuenta (id); la de siempre tiene el id del proveedor. Falta en un `reparto` viejo. */
  proveedor?: string;
  cuenta?: string;
  /** El plan de la cuenta, si el proveedor lo dice (ChatGPT: «free», «plus»…). */
  plan?: string;
  ts: number;
  ventanas?: VentanaCupo[];
  grupos?: GrupoCupo[];
  /** Límites semanales propios de cada modelo de Claude (Fable…) para una cuenta agregada de Claude. */
  por_modelo?: VentanaModelo[];
  /** Lo mismo que en el grupo, para una suscripción con ventanas propias. */
  agotado?: number;
};

/**
 * Lo que el main arma con `~/.local/state/pa/statusline/*.json` y con lo que dijo el stream de
 * los líderes de la app (electron/uso.ts). Una ventana en `null`: no se sabe ("sin dato").
 */
export type Uso =
  | (Reinicios & {
      version: 1;
      /** Cuándo se vio lo más nuevo que se muestra (0: nada). */
      ts: number;
      five_hour: Ventana | null;
      seven_day: Ventana | null;
      /**
       * Los límites semanales propios de un modelo de Claude (`weekly_scoped` de `get_usage`: hoy Fable, «hasta 50 % del límite
       * semanal»), uno por modelo y con el nombre que dice claude.ai. Sin el campo: no se sabe de ninguno.
       */
      por_modelo?: VentanaModelo[];
      /** Las demás suscripciones conectadas (Google AI Pro, y las que vengan) y las cuentas agregadas de Claude, una fila cada una. */
      suscripciones?: SuscripcionCupo[];
      /** Cómo se llama la cuenta de siempre de Claude, si `reparto` lo dice. */
      claudeNombre?: string;
      /** Si la primera lectura de `reparto` sigue en curso. */
      leyendo?: boolean;
    })
  | { version: number; error: string };

/**
 * Un líder: una sesión interactiva de Claude Code que sigue viva (su
 * `~/.claude/sessions/<pid>.json` existe y el pid vive), una de la app sin
 * proceso, o una que quedó sin proceso y todavía importa (`caido`). Con ellos
 * habla el usuario; los workers (`pa`) cuelgan del líder que los lanzó (`jefe_id`).
 * Modelo y caché salen de su statusline, si tiene.
 */
export type Lider = {
  /** session_id: el `jefe_id` de sus workers. */
  id: string;
  /**
   * Su título (B20): el de Claude Code (/rename o el nombre de la sesión, salvo el
   * interno "trama-xxxx"), el que generó solo o su primer mensaje. "" si nada.
   */
  nombre: string;
  /**
   * La carpeta donde va: el proyecto de su primer worker o `GENERAL`. El main
   * pone la de su `cwd`; la barra la corrige con los workers (`src/barra/arbol.ts`).
   */
  proyecto: string;
  /** El modelo, lindo ("Opus 5.5"). */
  titulo: string;
  /** Última actividad (epoch). */
  actividad: number;
  /**
   * Cuándo se creó la conversación (epoch): lo primero de su transcript o, sin transcript
   * todavía, el arranque de su sesión. No cambia: de acá sale su lugar en la barra.
   */
  creado: number;
  cache_ttl_s: number | null;
  /** Cuándo vence su caché (epoch s); `null`: no se sabe, y entonces no se muestra nada. */
  cache_vence: number | null;
  /**
   * "app": lo lanzó trama (`claude -p` suyo, se le escribe desde acá). "terminal":
   * abierto en otro lado (kitty, otra trama): se lee nomás.
   */
  origen: "terminal" | "app";
  /**
   * Se maneja desde el celular (Claude Code Remote Control): `origen` es "terminal" y no se le escribe desde Trama. Sin venir, no.
   */
  remota?: boolean;
  /** El pid de su proceso (para "Ir a la ventana"), o `null` si no corre. */
  pid: number | null;
  /** Hay un proceso vivo con la sesión (un líder de la app puede estar dormido: se retoma con `--resume`). */
  vivo: boolean;
  /** Está respondiendo. */
  ocupado: boolean;
  /**
   * Tiene un permiso o una pregunta sin contestar (uno de la app: un pedido pendiente de su stream; uno de
   * terminal: lo que dice su sesión en `waitingFor`). Sin venir, no.
   */
  pide?: boolean;
  /**
   * Lo pone el main (electron/espera.ts): el líder espera al usuario. `pide`: tiene un permiso o una pregunta
   * con botones sin contestar; `pregunta`: su último mensaje le pide algo; `corto`: el turno cortó por error o
   * límite y no siguió solo; `listo`: terminó y no necesita nada, queda en pausa hasta que el dueño pida algo más.
   * `desde` en ms: identifica el turno (una notificación por líder y por turno). Abrir la conversación apaga
   * `listo`; `pide`, `pregunta` y `corto` siguen hasta que el dueño conteste, escriba o el chat vuelva a trabajar.
   * Sin venir, no espera.
   */
  espera?: EsperaLider;
  /** El turno terminó pero el chat retoma sin el dueño: tarea de fondo abierta o tarea programada. */
  sigueSolo?: SigueSolo;
  /** El id ("claude-opus-5-5") y el esfuerzo, si se saben. */
  modelo: string | null;
  effort: string | null;
  /** Cuántos subagentes suyos corren (lo suma la barra con `useSubagentes`; el main no lo manda). Con alguno corriendo la sesión está activa, no enfriándose. */
  subagentes?: number;
  /** El modo de permisos de un líder de la app ("bypassPermissions", "plan"…; src/hilo/modos.ts). */
  modo?: string;
  /** La cuenta agregada de Claude con que corre un líder de la app (id); sin ella, la de siempre (o la de su motor). */
  cuenta?: string;
  /** Ultracode (flujos de varios agentes de Claude Code) y Fast (modo rápido) prendidos en un líder de la app con un modelo oficial de Anthropic; sin venir, apagados. */
  ultracode?: boolean;
  fast?: boolean;
  /** «Me voy a dormir» en un líder de la app: hasta cuándo no está la persona y qué dejó decidir solo. */
  ausencia?: Ausencia;
  /** El chat limpio en que siguió éste («Seguir en un chat limpio», electron/chat-limpio.ts) y cuándo (epoch s). */
  sigueEn?: { sid: string; ts: number };
  /** Cuántas compactaciones llevaba cuando se descartó la oferta de seguir en uno limpio: no vuelve hasta que lleve más. */
  limpioNo?: number;
  /** El proyecto (slug) que nombra su primer mensaje: su carpeta mientras no tenga workers (B20). */
  inferido?: string | null;
  /** Es la sesión de Shark (su cwd es `$SHARK_HOME`): va a la carpeta `SHARK`. Sin venir, no. */
  shark?: boolean;
  /** La carpeta donde corre (su cwd): contra ella se abren las carpetas relativas que nombra el chat (`prompts/x/`). Sin venir, no se sabe. */
  cwd?: string;
  /**
   * Quedó sin proceso y no es de la app: no se le escribe hasta retomarlo (`fuente.liderRetomar`).
   * "murio": lo mataron (OOM, kill -9; lo dice el main o `caidos`). "cerro": ya no está su sesión
   * y dejó workers a la vista (lo arma la barra, `lideresSinProceso`).
   */
  caido?: "murio" | "cerro";
  /** Por qué murió, si se supo (lo que dijo su proceso o por qué no se pudo levantar): va en el tooltip de Murió. */
  motivo?: string;
  /** Murió porque su conversación está con otra cuenta de Claude (id; `claude`, la de siempre): se ofrece retomarla con ésa. */
  otraCuenta?: string;
  /**
   * La máquina donde corre (`maquinas.json`), como en `Hilo`: sin venir, la de esta trama. Con él, `id`
   * lleva el prefijo `maquina:` y también el `jefe_id` de sus workers de esa máquina.
   */
  maquina?: string;
};

/** Por qué un líder espera al usuario y desde cuándo (epoch ms). `pide`, `pregunta` y `corto` necesitan al dueño; `listo`, no. */
export type MotivoEspera = "pide" | "pregunta" | "corto" | "listo";
export type EsperaLider = { motivo: MotivoEspera; desde: number };
/** El turno terminó pero el chat retoma sin el dueño: `fondo` (tarea abierta) o `hora` (tarea programada, `cuando` en epoch ms). */
export type SigueSolo = { que: "fondo" | "hora"; cuando?: number };

const MOTIVOS_ESPERA: readonly MotivoEspera[] = ["pide", "pregunta", "corto", "listo"];

/** Lo que llegó del main como espera, validado; lo que no tiene forma se descarta. */
export function esperaDe(x: unknown): EsperaLider | undefined {
  const o = x as { motivo?: unknown; desde?: unknown } | null;
  if (typeof o?.motivo !== "string" || !MOTIVOS_ESPERA.includes(o.motivo as MotivoEspera)) return undefined;
  if (typeof o.desde !== "number" || !Number.isFinite(o.desde)) return undefined;
  return { motivo: o.motivo as MotivoEspera, desde: o.desde };
}

/** Lo que llegó del main como retoma-solo, validado; sin `cuando` si no se sabe con certeza. */
export function sigueSoloDe(x: unknown): SigueSolo | undefined {
  const o = x as { que?: unknown; cuando?: unknown } | null;
  if (o?.que !== "fondo" && o?.que !== "hora") return undefined;
  const cuando = o.que === "hora" && typeof o.cuando === "number" && Number.isFinite(o.cuando) ? o.cuando : undefined;
  return o.que === "hora" && cuando === undefined ? undefined : { que: o.que, ...(cuando !== undefined ? { cuando } : {}) };
}

/**
 * Una conversación de Claude Code que no es de Trama (electron/claude-code.ts, `VistaConv`). `proyecto`: el slug de su carpeta, `GENERAL`
 * o `null` (una carpeta que no es un proyecto registrado). `existe`: su carpeta sigue en el disco. `ajena`: es de otra cuenta de Claude.
 */
export type ConvClaudeCode = { sid: string; titulo: string; ms: number; modelo: string | null; cwd: string; proyecto: string | null; existe: boolean; ajena: boolean };

/** La lista del main, validada: lo que no tiene forma se descarta. */
export function convsClaudeCodeDe(x: unknown): ConvClaudeCode[] {
  if (!Array.isArray(x)) return [];
  const r: ConvClaudeCode[] = [];
  for (const c of x as Record<string, unknown>[]) {
    if (typeof c?.sid !== "string" || typeof c.titulo !== "string" || typeof c.ms !== "number" || typeof c.cwd !== "string") continue;
    r.push({
      sid: c.sid,
      titulo: c.titulo,
      ms: c.ms,
      modelo: typeof c.modelo === "string" ? c.modelo : null,
      cwd: c.cwd,
      proyecto: typeof c.proyecto === "string" ? c.proyecto : null,
      existe: c.existe !== false,
      ajena: c.ajena === true,
    });
  }
  return r;
}

/** Cómo salió un chat de la barra: «Archivar» lo archiva; Cerrar, Borrar y Quitar lo cierran (electron/historial-chats.ts). */
export type ComoSalio = "archivado" | "cerrado";

/** Un chat del historial: una conversación que Trama lanzó y ya no está en la barra. `cuando`: cuándo salió (epoch ms); `ms` sigue siendo su última actividad. */
export type ChatHistorial = ConvClaudeCode & { como: ComoSalio; cuando: number };

/** La lista del historial del main, validada: lo que no tiene forma se descarta. */
export function chatsHistorialDe(x: unknown): ChatHistorial[] {
  const r: ChatHistorial[] = [];
  const base = convsClaudeCodeDe(x);
  const crudos = Array.isArray(x) ? (x as Record<string, unknown>[]) : [];
  for (const c of base) {
    const o = crudos.find((y) => y?.sid === c.sid);
    r.push({ ...c, como: o?.como === "archivado" ? "archivado" : "cerrado", cuando: typeof o?.cuando === "number" ? o.cuando : c.ms });
  }
  return r;
}

/** Por qué no se pudo borrar un chat del historial: tiene un turno en curso, volvió a la barra, ya no está, no hay papelera o ésta falló. */
export type MotivoNoBorrado = "enCurso" | "abierto" | "noEsta" | "sinPapelera" | "fallo";
export type ResultadoBorrarChat = { ok: true } | { ok: false; motivo: MotivoNoBorrado };
const NO_BORRADO: readonly string[] = ["enCurso", "abierto", "noEsta", "sinPapelera", "fallo"];

/** Lo que contesta borrar un chat del historial, validado (lo raro es un fallo). */
export function borradoChatDe(x: unknown): ResultadoBorrarChat {
  const o = x as { ok?: unknown; motivo?: unknown } | null;
  if (o?.ok === true) return { ok: true };
  return { ok: false, motivo: typeof o?.motivo === "string" && NO_BORRADO.includes(o.motivo) ? (o.motivo as MotivoNoBorrado) : "fallo" };
}

/** Lo que contesta retomar un líder: listo para escribirle, o por qué no se pudo. */
export type Retomado = { ok: true } | { ok: false; motivo: MotivoRetomar };
/** Está abierto en otro proceso (terminal, otra trama), su conversación ya no está en disco, o su carpeta no existe. */
export type MotivoRetomar = "abierto" | "sinSesion" | "sinCarpeta";

const MOTIVOS: readonly string[] = ["abierto", "sinSesion", "sinCarpeta"];

/** La respuesta del main, validada; lo que no tiene forma es un error. */
export function retomadoDe(x: unknown): Retomado {
  const r = x as { ok?: unknown; motivo?: unknown } | null;
  if (r?.ok === true) return { ok: true };
  if (r?.ok === false && typeof r.motivo === "string" && MOTIVOS.includes(r.motivo)) return { ok: false, motivo: r.motivo as MotivoRetomar };
  throw new Error("lider:retomar");
}

/** Lo que contesta traer a la app un líder abierto en una terminal (`fuente.liderTraer`). */
export type Traido = { ok: true } | { ok: false; motivo: MotivoTraer };
/** `trabajando`: está haciendo algo y traerlo lo corta (hay que confirmarlo). `abierto`: no se lo pudo cerrar allá. */
export type MotivoTraer = MotivoRetomar | "trabajando";

export function traidoDe(x: unknown): Traido {
  const r = x as { ok?: unknown; motivo?: unknown } | null;
  if (r?.ok === false && r.motivo === "trabajando") return { ok: false, motivo: "trabajando" };
  try {
    return retomadoDe(x);
  } catch {
    throw new Error("lider:traer");
  }
}

/** Qué está haciendo un líder de la app (espejo de `Hace` en electron/lider-arma.ts). */
export type HaceLider =
  | { que: "pidiendo" | "pensando" | "escribiendo" | "compactando"; nombre: null; detalle: null }
  /** `extra`: dónde busca Grep/Glob (su carpeta) o a quién delega Agent (su tipo de subagente). `desc`: lo que el modelo dijo que hace (la descripción de un Bash), el título de la tarjeta. */
  | { que: "herramienta"; nombre: string; detalle: string | null; extra?: string; desc?: string };

/** Un aviso en línea del chat de un líder (espejo de `Aviso` en electron/lider-arma.ts). */
export type AvisoLider =
  | { clase: "reintento"; intento: number; max: number; espera_ms: number; estado: number | null; error: string | null }
  | { clase: "limite"; rechazado: boolean; ventana: string | null; hasta: number | null; uso: number | null; extra?: true; cierre?: { suscripcion: string; restante: number } }
  | { clase: "error"; texto: string; codigo: string | null }
  | { clase: "compacto"; auto: boolean; antes: number | null; /** Lo que quedó (`postTokens`), si el motor lo dice. */ despues?: number | null }
  | { clase: "nota"; texto: string; grave: boolean }
  | { clase: "cuenta"; anterior: string | null }
  | { clase: "cuentaSigue"; motivo: "sinSesion" | "sinConversacion" }
  | { clase: "modelo"; de: string; a: string }
  | { clase: "salio"; codigo: number | null; texto: string | null };

/** Un slash command de Claude Code o una skill (espejo de `Comando` en electron/lider-arma.ts). */
export type ComandoClaude = { nombre: string; descripcion: string | null; args: string | null; agy?: boolean };

/** Los output styles (`/output-style`): el que está en uso y los que lista el CLI (espejo de `Estilos` en electron/lider.ts). */
export type Estilos = { actual: string | null; lista: string[] };

export type EstadoPregunta = import("../../electron/preguntas-chat.ts").EstadoPregunta;

/** Una pregunta de AskUserQuestion (espejo de `Pregunta` en electron/preguntas.ts). */
export type Pregunta = { question: string; header: string; options: { label: string; description: string; foto?: import("../../electron/marcas-chat.ts").FotoDecision }[]; multiSelect: boolean; foto?: import("../../electron/marcas-chat.ts").FotoDecision };

/** Lo que llega del stream de un líder de la app (electron/lider.ts). */
export type EventoLider =
  /** Lo que el modelo escribe y la salida de sus comandos, mientras trabaja (electron/trabajo-stream.ts). */
  | import("../hilo/trabajando-tipos.ts").EventoTrabajo
  | { tipo: "parcial"; texto: string }
  /** El razonamiento que va llegando; el mensaje entero trae el suyo en `pensado`. */
  | { tipo: "pensamiento"; texto: string }
  | { tipo: "mensaje"; mid: string | null; texto: string; herramientas: string[]; modelo: string | null; det?: Herramienta[]; pensado?: string }
  /** Lo que devolvió una herramienta (el final, recortado): se pega a su `det` por `id`. */
  /** `chat`: una AskUserQuestion que sigue abierta, o que se contestó escribiendo en el chat (electron/preguntas-chat.ts). */
  | { tipo: "resultado"; id: string; texto: string; error: boolean; imagenes?: { tipo: string; datos: string }[]; ts?: string; chat?: EstadoPregunta }
  | { tipo: "fin"; error: string | null; ttl: number | null }
  | { tipo: "control"; id: string; ok: boolean; error?: string }
  | { tipo: "hace"; hace: HaceLider }
  | { tipo: "tokens"; salida: number; nuevo: boolean }
  | { tipo: "aviso"; aviso: AvisoLider }
  | { tipo: "estado"; ocupado: boolean; vivo: boolean }
  /** El `claude` entregó al modelo un mensaje de "Mandar ya" (antes esperaba a que terminara el paso en curso). */
  | { tipo: "entregado"; texto: string }
  /** Quedó lista la foto de «después» de un turno (puntos de control): se releen. */
  | { tipo: "puntos" }
  /** La revisión de un plan hecha por otro modelo cambió de estado (progreso, entrega, fallo): `src/hilo/revision-vivo.ts`. */
  | { tipo: "revision"; estado: RevisionEstado }
  /** El modo de permisos de la sesión (B13). */
  | { tipo: "modo"; modo: string }
  /**
   * Un pedido de permiso (`can_use_tool`); `plan`: el de ExitPlanMode; `preguntas`: las de
   * AskUserQuestion (`null` si no); `motivo`: por qué pregunta, si lo dijo un hook. Se contesta con `fuente.liderPermiso`.
   */
  | { tipo: "permiso"; id: string; herramienta: string; detalle: string | null; plan: string | null; preguntas: Pregunta[] | null; tool_use_id: string | null; motivo?: string; /** Ya no frena al líder (se le escribió en el chat), pero sigue abierta. */ suelta?: true; /** Suelta: las de la tanda ya contestadas, con su respuesta. */ contestadas?: Record<string, string>; /** Suelta: las que el líder retiró. */ retiradas?: string[] }
  /** El pedido se contestó o `claude` lo retiró. */
  | { tipo: "permisoFuera"; id: string }
  /** Los slash commands que ofrece la sesión. */
  | { tipo: "comandos"; lista: ComandoClaude[]; agy?: boolean }
  /** El output style en uso y, si lo dijo el initialize, los que hay. */
  | { tipo: "estilos"; actual: string | null; lista: string[] | null }
  /** Para el anillo de contexto (B16): el `usage` del mensaje que empieza y la ventana de cada modelo (del `result`). */
  | { tipo: "contexto"; usage?: Tokens; ventanas?: Record<string, number> }
  /** `error`: salió mal (stderr resumido, o "" si no dijo nada); `null`, bien o cerrado adrede. */
  | { tipo: "salio"; codigo: number | null; error: string | null };

/** Un archivo que tocó un turno del líder (puntos de control, electron/puntos.ts): `A` nuevo, `M` cambiado, `D` borrado. */
export type ArchivoPunto = { ruta: string; estado: "A" | "M" | "D"; mas: number; menos: number };
/** El punto de control de un turno: cuándo salió el mensaje y cuándo terminó (epoch ms) y los archivos que tocó (`ocultos`: cuántos más se ven sólo en la PC). */
export type PuntoControl = { id: string; ts: number; fin: number | null; terminado: boolean; archivos: ArchivoPunto[]; ocultos?: number; vuelto?: number };

/** Los puntos de control como llegan del main (sin validar): sólo lo que la vista usa; lo que no cierra se descarta. */
export function puntosValidos(x: unknown): PuntoControl[] {
  if (!Array.isArray(x)) return [];
  const out: PuntoControl[] = [];
  for (const p of x as Record<string, unknown>[]) {
    if (!p || typeof p.id !== "string" || typeof p.ts !== "number" || !Number.isFinite(p.ts)) continue;
    const archivos: ArchivoPunto[] = [];
    for (const a of Array.isArray(p.archivos) ? (p.archivos as Record<string, unknown>[]) : []) {
      if (!a || typeof a.ruta !== "string" || (a.estado !== "A" && a.estado !== "M" && a.estado !== "D")) continue;
      archivos.push({ ruta: a.ruta, estado: a.estado, mas: Number(a.mas) || 0, menos: Number(a.menos) || 0 });
    }
    out.push({
      id: p.id,
      ts: p.ts,
      fin: typeof p.fin === "number" ? p.fin : null,
      terminado: typeof p.despues === "string",
      archivos,
      ...(typeof p.ocultos === "number" && p.ocultos > 0 ? { ocultos: p.ocultos } : {}),
      ...(typeof p.vuelto === "number" ? { vuelto: p.vuelto } : {}),
    });
  }
  return out;
}

/** `analista`: el chat de Ramas (B22), que no va en la barra. */
/** Un líder de terminal que murió sin cerrar: su sesión quedó en `~/.claude/sessions` sin proceso (electron/vigia.ts). */
export type Caido = { id: string; nombre: string; ts: number; cwd?: string; actividad?: number };

export type RespuestaLideres = { version: number; lideres: Lider[]; analista?: Lider | null; caidos?: Caido[]; /** Las otras máquinas que contestaron con su lista, aunque esté vacía (una apagada no está). */ maquinas?: string[] };

/** La carpeta de los líderes sin workers. Va primera. */
export const GENERAL = "general";

/**
 * La carpeta de Shark (el asistente de voz de `asistente-voz`): su sesión jefe y los workers que lanza van
 * acá y no a la de `asistente-voz`. Qué líder es de Shark: `Lider.shark` (el main, por su cwd) o, si no
 * vino, un nombre que empieza con "shark-" (el que Claude Code deriva de esa carpeta). Ver `esShark`.
 */
export const SHARK = "Shark";

/** Un líder de Shark: lo marcó el main por su cwd (`$SHARK_HOME`) o su nombre empieza con "shark-". */
export const esShark = (l: { shark?: boolean; nombre: string }) => l.shark === true || /^shark-/i.test(l.nombre);

/** Lo que el main arma con los statusline: las barras de uso y los líderes. `uso` es `null` si no hay de dónde sacarlo. */
export type Statusline = { uso: Uso | null; lideres: RespuestaLideres };

/** `~/.local/state/hilos/leidos.json`: id → epoch en que el usuario lo abrió. */
export type Leidos = Record<string, number>;

/**
 * `~/.local/state/hilos/nombres.json` (B20): lo que el usuario le cambió a la barra.
 * `titulos`: id de un run o session_id → título que gana sobre la tarea o el
 * nombre; `proyectos`: session_id → carpeta a la que movió un líder; `ocultos`:
 * carpetas con los workers terminados escondidos; `anclados`: los session_id fijados arriba, en el orden en que se fijaron;
 * `orden`: lo que reordenó arrastrando.
 */
export type Nombres = { titulos: Record<string, string>; proyectos: Record<string, string>; /** Carpetas que la barra decidió sola y ya no recalcula (`armarArbol`). */ fijadas?: Record<string, string>; ocultos: string[]; anclados: string[]; orden: Orden };

/**
 * El orden puesto a mano (arrastrando en la barra): `carpetas`, los proyectos en el orden
 * elegido; `lideres`, por carpeta, los session_id en el orden elegido. Lo que no está en una
 * lista va después, con el orden de siempre (`src/barra/orden.ts`).
 */
export type Orden = { carpetas: string[]; lideres: Record<string, string[]>; /** Orden por prioridad (`prioridadDe`, arbol.ts): sin venir o `true`, prendido (de fábrica); `false`, el orden fijo a mano. */ prioridad?: boolean; /** Cómo se ordena lo que no se movió a mano: `recientes` (de fábrica, lo último que se usó arriba), `az` o `proyecto` (la isla «Anteriores» agrupada). */ modo?: "recientes" | "az" | "proyecto" };

/** Un mensaje de `pa --hilo <id> --json` (src/datos/paHilo.ts) o del transcript de un líder. */
export type Mensaje = {
  /** Posición en la conversación entera (0 = el pedido). */
  i: number;
  rol: "user" | "assistant";
  texto: string;
  herramientas: string[];
  /** ISO 8601. */
  ts: string | null;
  modelo: string | null;
  /**
   * De dónde salió, si no lo escribió el usuario ni lo contestó el modelo (B18,
   * src/hilo/sistema-logica.ts). Los trae el transcript de un líder y `pa --hilo` (B19).
   */
  /** `isMeta`: lo inyectó Claude Code (el cuerpo de una skill, una imagen, un caveat). */
  meta?: boolean;
  /** `isCompactSummary`: el resumen con que sigue después de compactar. */
  resumen?: boolean;
  /** `origin.kind`: "human", "task-notification", "peer", "auto-continuation"… */
  origen?: string | null;
  /** Mensaje sintético de error de la API (`isApiErrorMessage`): su código ("rate_limit", "server_error"…). */
  error?: string | null;
  /** `system/compact_boundary`: compactó acá (texto vacío). `pa --hilo` no dice si fue auto (`null`). */
  compacto?: { auto: boolean | null; antes: number | null };
  /** `system/trama_destrabo`: trama cortó un bucle de un líder Gemini y le mandó el aviso (`agotado`: a la segunda vez para). */
  destrabo?: { que: string; agotado: boolean };
  /** Sólo en la vista (src/hilo/vivo.ts): lo que el usuario mandó a mitad de un turno y el modelo todavía no recibió (el eco `entregado` lo quita). Nunca lo trae el transcript. */
  enCola?: boolean;
  /**
   * Sólo en la vista: un aviso automático de Trama que salió de la cola (electron/avisos-worker.ts). El transcript no lo marca: se reconoce
   * por su texto (`esAvisoTrama`, src/hilo/sistema-logica.ts). Va como fila de sistema, no como pedido del usuario.
   */
  aviso?: true;
  /** Lo mandó otro agente por el MCP de Trama (electron/mensaje-lider.ts); `texto` es sólo su cuerpo. Nunca es de la persona. */
  remitente?: Remitente;
  /** Sólo un líder de Claude: este pedido no encontró la caché y releyó el chat, con el porqué (electron/cache-perdida.ts). */
  cachePerdida?: PerdidaCache;
  /** La conversación siguió desde acá con un modelo de otro motor (otro transcript): una raya "Siguió con <modelo> · <hora>". `modelo`: el nuevo. */
  cambio?: { modelo: string };
  /** Cada herramienta con su entrada (B19, src/hilo/herramientas.ts), en el orden de `herramientas`. */
  det?: Herramienta[];
  /** Las imágenes que mandó el usuario a un líder (B26), en base64 (`pendiente`: todavía viajando tras la primera pantalla). */
  imagenes?: { tipo: string; datos: string; pendiente?: true }[];
  /** El razonamiento del modelo en ese mensaje (sólo un líder, si su transcript lo trae). */
  pensado?: string;
  /** Sólo un líder: ids de procesos de fondo que cerraron justo después de este mensaje (un aviso `task-notification` que no es un mensaje). */
  cierres?: string[];
  /**
   * Sólo un líder: el `uuid` de la última línea de este mensaje en el transcript (también los puentes de agy / dsh / opencode lo escriben), y `previo`, el del mensaje
   * anterior. Con ellos se vuelve atrás, se edita o se ramifica (`--resume-session-at` en Claude, un relevo en los demás); sin `uuid` (marcas, un mensaje
   * recién escrito) no hay acciones sobre el mensaje. `previa`: es anterior a la última compactación; ahí volver o
   * ramificar abre un líder nuevo con una copia de la cadena (el `claude` no alcanza esos `uuid` en su propio archivo).
   */
  uuid?: string;
  previo?: string;
  previa?: boolean;
};

/**
 * Una herramienta que usó el modelo: el nombre y la entrada, con los textos
 * recortados a 2000 caracteres (`cortado`: alguno se recortó). `resultado`: el
 * final de lo que devolvió, sólo en un líder (`pa --hilo` no trae los tool_result).
 */
export type Herramienta = {
  nombre: string;
  entrada: Record<string, unknown>;
  cortado?: boolean;
  /** El `tool_use_id`, para pegarle el resultado cuando llega. */
  id?: string | null;
  resultado?: { texto: string; error: boolean; imagenes?: { tipo: string; datos: string; pendiente?: true }[]; ts?: string | null; chat?: EstadoPregunta } | null;
};

/** Los tokens del último turno: lo que pesa la conversación si se relee entera. */
export type Tokens = {
  input_tokens?: number;
  cache_creation_input_tokens?: number;
  cache_read_input_tokens?: number;
  output_tokens?: number;
  /** Las llamadas de un mensaje que hizo varias (el advisor): los campos de arriba son su suma (electron/uso-contexto.ts). */
  iterations?: (Omit<Tokens, "iterations"> & { type?: string })[];
};

/**
 * Una página de `pa --hilo <id> --json [-n N] [--antes N]`: los mensajes
 * `[desde, hasta)` de `total`. Sin transcript (`null`), `mensajes` viene vacío.
 */
export type RespuestaHilo = {
  version: number;
  id: string;
  proyecto: string;
  transcript: string | null;
  total: number;
  desde: number;
  hasta: number;
  mensajes: Mensaje[];
  usage: Tokens | null;
  modelo: string | null;
  /** Cuántas veces compactó la sesión. Sólo en el transcript de un líder: `pa --hilo` no lo trae. */
  compactaciones?: number | null;
  /** Lo que pesó el primer pedido después de su última compactación, en tokens (sólo un líder). */
  dejo?: number;
  /** Compactó después del último mensaje del asistente: `usage` es de antes de compactar. */
  compactada?: boolean;
  /** Con qué modelo y esfuerzo quedó escrita la caché del chat (sólo un líder de Claude): contra esto se avisa un cambio. */
  cacheDe?: { modelo: string; effort: string | null };
  /** Se leyó sólo la cola de un transcript grande: hay mensajes anteriores sin contar todavía. */
  parcial?: boolean;
  /** Byte desde donde empezó la lectura parcial (para saber si dos lecturas parciales comparten los mismos índices `i`). */
  colaInicio?: number;
  /** `compactaciones` y `dejo` son sólo los de la cola leída: los del chat entero se piden aparte (`liderConteo`). */
  conteoPendiente?: boolean;
  /** `[ancho, alto]` de las imágenes que el líder nombra en esta página, por ruta (sólo un líder; un motor viejo no las manda). */
  medidas?: Record<string, [number, number]>;
  /** Faltan llegar las imágenes en base64 de esta página (`soloImagenes`). */
  imagenesPendientes?: boolean;
  /** Al pasar de una página parcial a índices reales (scroll hacia arriba): cuánto se corren los índices `i` ya cargados. */
  desplazamiento?: number;
};

/** Las imágenes reales de un mensaje, llegadas después de pintar el texto. */
export type ImagenesDeMensaje = {
  i: number;
  uuid?: string;
  imagenes?: { tipo: string; datos: string }[];
  det?: Record<string, { tipo: string; datos: string }[]>;
};

export type RespuestaImagenes = {
  version: number;
  id: string;
  imagenes: ImagenesDeMensaje[];
};

const CERRADOS: ReadonlySet<Estado> = new Set(["archivado", "integrado", "descartado", "revertido"]);

/** Ya cerrado: vive en "Cerrados", al fondo de la lista. */
export const cerrado = (e: Estado) => CERRADOS.has(e);

/**
 * Settle (darlo por cerrado) sólo lo que terminó y sigue en la lista: queda
 * a la vista hasta entonces.
 */
export const cerrable = (e: Estado) => e === "listo" || e === "decision" || e === "falta-info" || e === "entregado" || e === "murio";

/**
 * Qué hace el Settle (la misma regla que electron/settle.ts, que es la que
 * manda): lo de la app con rama sin integrar se integra; lo que lanzó un líder
 * (`origen` "jefe") sólo se archiva, la rama es del líder; sin rama, se archiva.
 */
export const comoSettle = (h: Pick<Hilo, "origen" | "rama">): "integrar" | "archivar" =>
  h.rama && h.origen !== "jefe" ? "integrar" : "archivar";
