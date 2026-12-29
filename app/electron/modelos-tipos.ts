// La config de modelos que comparten `pa` y trama (`~/.config/trama/modelos.json`): qué forma tiene, qué vale y cómo se
// junta lo que se edita en Ajustes con lo que ya hay en el archivo. Puro y sin imports de Node: lo usan el main (para no
// escribir nada inválido) y el panel (el borrador). Lo que no conoce lo deja como estaba: otra versión de trama o de `pa`
// puede haber agregado claves, y un Guardar no las borra. Lo prueba tests/modelos-config.test.ts.
import { EFFORTS_CALIDAD, type EffortCalidad } from "./efforts-calidad.ts";
import { esUnidadesAA, migrarValor, UNIDADES_AA, viejaAAa } from "./calidad-migracion.ts";
import { CLAUDE_FIJO } from "./claude-familias.ts";
import { errorT } from "./errores.ts";
import { esFamiliaAdvisor, parValido, type AdvisorConfig, type FamiliaAdvisor } from "./advisor.ts";
import { esPresetContextoOrq, type PresetContextoOrq } from "./autocompact-tope.ts";
import { umbralCierreValido, UMBRAL_CIERRE_MAX, UMBRAL_CIERRE_MIN, validarCierre, type AjustesCierre } from "./valida-ajustes.ts";

export const TIPOS = ["default", "codigo-acotado", "codigo-multi", "frontend", "debug", "diseno", "lectura", "mecanico"] as const;
export type Tipo = (typeof TIPOS)[number];

/** Los niveles de esfuerzo de Claude Code; en Gemini va dentro del nombre y un local no tiene. */
export const EFFORTS_CONFIG = ["low", "medium", "high", "xhigh", "max"] as const;

/** Los Gemini que `pa` sabe lanzar (agy). */
export const GEMINI = [
  "gemini-4-neon-low",
  "gemini-4-neon-medium",
  "gemini-4-neon-high",
  "gemini-4-neon-xhigh",
  "gemini-helium-low",
  "gemini-helium-medium",
  "gemini-helium-high",
  "gemini-helium-xhigh",
  "gemini-4-argon-low",
  "gemini-4-argon-medium",
  "gemini-4-argon-high",
  "gemini-4-hydrogen-low",
  "gemini-4-hydrogen-medium",
  "gemini-4-hydrogen-high",
  "gemini-4-hydrogen-xhigh",
] as const;

/** Los modelos no-Gemini que `agy` sirve con el cupo de Google (`agy:<modelo>-<effort>`). */
export const AGY = [
  "agy:claude-opus-5-5-low",
  "agy:claude-opus-5-5-medium",
  "agy:claude-opus-5-5-high",
  "agy:claude-sonnet-5-5-low",
  "agy:claude-sonnet-5-5-medium",
  "agy:claude-sonnet-5-5-high",
  "agy:gpt-oss-120b-low",
  "agy:gpt-oss-120b-medium",
  "agy:gpt-oss-120b-high",
] as const;

export const REPARTO = ["auto", "fijo"] as const;

export const NOTA_PCT_MIN = 50;
export const NOTA_PCT_MAX = 95;
export const NOTA_PCT_DEFECTO = 85;
export const NOTA_TAREA_PCT_MIN = 30;
export const NOTA_TAREA_PCT_MAX = 90;
export const NOTA_TAREA_PCT_DEFECTO = 60;
const NOTA_NATIVO_TECHO_PCT = 75;

/** Workers vivos a la vez por grupo de cupo (`tope_vivos`): fábrica y máximo. 0 = sin tope. Lo lee `pa` (cli/pa/modelos.ts, `topeVivos`). */
export const TOPE_VIVOS_DEFECTO = 3;
export const TOPE_VIVOS_MAX = 50;
/** Lo que Ajustes ofrece (1 a 10 y apagado); a mano en el archivo vale hasta `TOPE_VIVOS_MAX`. */
export const TOPE_VIVOS_UI_MAX = 10;
const topeVivosEntero = (x: unknown): x is number => typeof x === "number" && Number.isInteger(x) && x >= 0 && x <= TOPE_VIVOS_MAX;
/** Un entero (para todos los grupos) o un objeto `{"*": 3, "claude": 2}` de grupos a enteros. */
export const topeVivosValido = (x: unknown): x is TopeVivosConfig =>
  topeVivosEntero(x) || (typeof x === "object" && x !== null && !Array.isArray(x) && Object.keys(x).length > 0 && Object.values(x).every(topeVivosEntero));
export type TopeVivosConfig = number | Record<string, number>;
/** El número que muestra Ajustes: el del número solo, o el `*` de un objeto (sin `*` vale la fábrica). */
export const topeVivosGeneral = (t: TopeVivosConfig | undefined): number => (typeof t === "number" ? t : (t?.["*"] ?? TOPE_VIVOS_DEFECTO));

export const notaPctValido = (x: unknown): x is number =>
  typeof x === "number" && Number.isInteger(x) && x >= NOTA_PCT_MIN && x <= NOTA_PCT_MAX;

export const notaTareaPctValido = (x: unknown): x is number =>
  x === 0 || (typeof x === "number" && Number.isInteger(x) && x >= NOTA_TAREA_PCT_MIN && x <= NOTA_TAREA_PCT_MAX);

/**
 * El techo en tokens contra el que se mide «cuánto contexto lleva»: el tope de compactación si lo hay (nunca más que la ventana)
 * o la ventana entera con compactación nativa. Es la base de los umbrales y el 100 % del porcentaje que el hook le dice al modelo.
 */
export function baseNota(o: { tope?: number | null; ventana: number }): number {
  const ventana = Number.isFinite(o.ventana) && o.ventana > 0 ? Math.round(o.ventana) : 200_000;
  const tope = typeof o.tope === "number" && Number.isFinite(o.tope) && o.tope > 0 ? Math.round(o.tope) : null;
  return tope ? Math.min(tope, ventana) : ventana;
}

/**
 * Umbrales en tokens para pedir la nota antes de compactar (`fuerte`) y al terminar una tarea (`suave`).
 * Con compactación nativa (`tope == null`), el umbral fuerte nunca supera el 75 % de la ventana (nativa compacta antes del 85 %),
 * y el suave siempre queda estrictamente por debajo del fuerte (o `null` si `tareaPct === 0`).
 */
export function umbralesNota(o: {
  tope?: number | null;
  ventana: number;
  pct?: number | null;
  tareaPct?: number | null;
}): { fuerte: number; suave: number | null } {
  const pct = notaPctValido(o.pct) ? o.pct : NOTA_PCT_DEFECTO;
  const tareaPct = notaTareaPctValido(o.tareaPct) ? o.tareaPct : NOTA_TAREA_PCT_DEFECTO;
  const tope = typeof o.tope === "number" && Number.isFinite(o.tope) && o.tope > 0 ? Math.round(o.tope) : null;
  const base = baseNota(o);
  const pctFuerte = tope ? pct : Math.min(pct, NOTA_NATIVO_TECHO_PCT);
  const fuerte = Math.max(1, Math.round(base * (pctFuerte / 100)));
  if (tareaPct === 0) return { fuerte, suave: null };
  const bruto = Math.round(base * (tareaPct / 100));
  const suave = bruto < fuerte
    ? Math.max(1, bruto)
    : fuerte > 1
      ? Math.max(1, Math.min(fuerte - 1, Math.round(base * (Math.max(1, pctFuerte - 5) / 100))))
      : null;
  return { fuerte, suave };
}
export type ModoReparto = (typeof REPARTO)[number];

export const SIN_CLAUDE = ["claude", "esperar", "fallar"] as const;
export type SinClaude = (typeof SIN_CLAUDE)[number];
/** Qué hace `pa` si el modelo que eligió el reparto no tiene cupo (`sin_cupo`, de cualquier proveedor): lanzar otro, esperar o fallar. */
export const SIN_CUPO = ["otro", "esperar", "fallar"] as const;
export type SinCupo = (typeof SIN_CUPO)[number];
/** Perfil de reparto (`perfil` de modelos.json, lo lee `reparto`): equilibrado (el de siempre), ahorro (workers a gratis/Google), agresivo (el modelo más barato que supere el piso del tipo) o rendimiento. */
// En orden de escala, de más ahorro a más calidad: así los listan la barra de cupos y Ajustes.
export const PERFILES = ["agresivo", "ahorro", "equilibrado", "rendimiento"] as const;
export type Perfil = (typeof PERFILES)[number];
/** Lo que el perfil guarda de la semana de Claude para el líder cuando modelos.json no dice `reserva_lider` (igual que `reparto`). */
export const RESERVA_LIDER_PERFIL: Record<Perfil, number> = { equilibrado: 0, ahorro: 0.35, agresivo: 0.35, rendimiento: 0 };
/** El `gemini.sin_claude` de antes dice lo mismo con otro nombre para el primero (`claude` = `otro`). */
export const sinCupoDe = (v: SinClaude): SinCupo => (v === "claude" ? "otro" : v);
/** Familias de modelo que `reparto` conoce por nombre (`excluir` las acepta además de ids y patrones con `*`). */
export const FAMILIAS = ["fable", "opus", "sonnet", "haiku", "neon", "helium", "argon", "hydrogen", "gpt-oss"] as const;
/** Más entradas en `excluir` que esto no es una lista que alguien arme a mano. */
export const EXCLUIR_MAX = 50;
/** Una entrada de `excluir`: una familia, un id o un prefijo con `*` al final; sin espacios ni comillas. */
export const FORMA_EXCLUIR = /^[A-Za-z0-9][\w.:*/[\]-]{0,79}$/;
/** Más entradas en `calidad` que esto no es una lista que alguien arme a mano. */
export const CALIDAD_MAX = 200;
/** La clave de `calidad`: una familia (`opus`), un id (`opencode:opencode/beam-free`) o un patrón con `*` (`dsh:deepseek/*pro*`). */
export const FORMA_CALIDAD = /^[A-Za-z0-9][\w.:*/[\]-]{0,119}$/;
/** Unidades del índice de inteligencia de AA: un decimal, de 0 a 200 (no hay techo de 100). */
const calidadValida = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= 200 && Math.round(n * 10) === n * 10;
export const CUPO_MIN = 1;
export const CUPO_MAX = 100;
export const URL_OLLAMA = "http://localhost:11434";
/** Más locales que esto no es una lista que alguien arme a mano. */
export const LOCALES_MAX = 50;

/** Familias con tope de compactación propio en `autocompact.por_modelo` (las que `pa`, líderes y orquestador resuelven por nombre). */
export const AUTOCOMPACT_FAMILIAS = ["haiku", "sonnet", "opus", "gemini", "codex"] as const;
/** Rango que acepta `pa` (y `--autocompact` de Claude Code): tokens. */
export const AUTOCOMPACT_MIN = 100_000;
export const AUTOCOMPACT_MAX = 1_000_000;
/** Lo que `pa` usa para Haiku si el archivo no dice nada de él (cuenta mucho más barata por turno; ver autocompact_de en pa). */
export const AUTOCOMPACT_HAIKU = 300_000;
export const autocompactValido = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n >= AUTOCOMPACT_MIN && n <= AUTOCOMPACT_MAX;
/** `null` = nativo (`pa` no pasa `--autocompact`: compacta Claude Code a su manera); un número son tokens. */
export type TopeCompactar = number | null;
export type AutocompactConfig = { defecto: TopeCompactar; por_modelo: Record<string, TopeCompactar> };

/** Un modelo y, si es de Claude, su esfuerzo. */
export type Eleccion = { modelo: string; effort?: string };
/**
 * La de un tipo de worker. `fijo`: elegida en la pantalla, gana también con el reparto automático (sin la marca, ahí queda dormida).
 * `opciones` (sólo con `fijo` y dos o más, sin repetidos): los modelos que la persona eligió para la tarea; Trama elige entre ésos según
 * lo que pide la tarea y el cupo. `modelo` y `effort` son siempre los de la primera: una Trama que no las conoce anda con esa sola.
 * El `effort` de una opción es el que fijó la persona; sin él lo elige Trama.
 */
export type EleccionTarea = Eleccion & { fijo?: true; opciones?: Eleccion[] };
/** Cuántos modelos se pueden elegir para una misma tarea. */
export const OPCIONES_MAX = 6;
/** Modo líder conversacional + orquestador potente con revisión previa (`orquestacion` de modelos.json). */
export type ConfigOrquestacion = { activo: boolean; modelo?: Eleccion; revision_previa?: boolean; preset_contexto?: PresetContextoOrq } & OrquestacionEstilo;

/**
 * Cómo reparte el trabajo un líder (claves de `orquestacion`, todas opcionales; sin ninguna, lo de siempre). `modo`: la forma de Trama, la propia
 * de la persona o ninguna. `estilo`, `cuando` (con `cuando_texto` si es «texto») y `ayudantes` (cuántos workers a la vez) sólo pesan en «trama».
 */
export const MODOS_ORQ = ["trama", "propia", "ninguna"] as const;
export const ESTILOS_ORQ = ["solo", "equilibrado", "equipo"] as const;
export const CUANDOS_ORQ = ["pedido", "grande", "siempre", "texto"] as const;
export type ModoOrq = (typeof MODOS_ORQ)[number];
export type EstiloOrq = (typeof ESTILOS_ORQ)[number];
export type CuandoOrq = (typeof CUANDOS_ORQ)[number];
export type OrquestacionEstilo = { modo?: ModoOrq; estilo?: EstiloOrq; cuando?: CuandoOrq; cuando_texto?: string; ayudantes?: number };
export const CAMPOS_ORQ_ESTILO = ["modo", "estilo", "cuando", "cuando_texto", "ayudantes"] as const;
export const CUANDO_TEXTO_MAX = 300;
export const AYUDANTES_MIN = 1;
export const AYUDANTES_MAX = 8;
export const esModoOrq = (x: unknown): x is ModoOrq => (MODOS_ORQ as readonly unknown[]).includes(x);
export const esEstiloOrq = (x: unknown): x is EstiloOrq => (ESTILOS_ORQ as readonly unknown[]).includes(x);
export const esCuandoOrq = (x: unknown): x is CuandoOrq => (CUANDOS_ORQ as readonly unknown[]).includes(x);
export const ayudantesValidos = (x: unknown): x is number => typeof x === "number" && Number.isInteger(x) && x >= AYUDANTES_MIN && x <= AYUDANTES_MAX;
/** Una línea, sin `%` ni caracteres de control (en Windows puede pasar por cmd.exe), hasta `CUANDO_TEXTO_MAX` y con algo escrito. */
export const cuandoTextoValido = (x: unknown): x is string => typeof x === "string" && x.trim() !== "" && x.length <= CUANDO_TEXTO_MAX && !/[%\p{Cc}\u2028\u2029]/u.test(x);

/** Lo que vale cada estilo si no se dice otra cosa. */
const DE_ESTILO: Record<EstiloOrq, { cuando: CuandoOrq; ayudantes: number }> = {
  solo: { cuando: "pedido", ayudantes: 1 },
  equilibrado: { cuando: "grande", ayudantes: 3 },
  equipo: { cuando: "siempre", ayudantes: 5 },
};

/**
 * Lo que rige de verdad: lo escrito y, para lo que falte o no valga, el default (el de `cuando` y `ayudantes` depende del estilo). La usan
 * también la ventana («Volver a como venía»). «texto» sin texto válido cae al `cuando` del estilo.
 */
export function orquestacionEfectiva(cfg?: OrquestacionEstilo | null): Required<OrquestacionEstilo> {
  const estilo = esEstiloOrq(cfg?.estilo) ? cfg.estilo : "equilibrado";
  const texto = cuandoTextoValido(cfg?.cuando_texto) ? cfg.cuando_texto.trim() : "";
  const cuando = esCuandoOrq(cfg?.cuando) && (cfg.cuando !== "texto" || texto) ? cfg.cuando : DE_ESTILO[estilo].cuando;
  return {
    modo: esModoOrq(cfg?.modo) ? cfg.modo : "trama",
    estilo,
    cuando,
    cuando_texto: texto,
    ayudantes: ayudantesValidos(cfg?.ayudantes) ? cfg.ayudantes : DE_ESTILO[estilo].ayudantes,
  };
}

/** Las claves de estilo que valen de un objeto cualquiera; lo que no vale no está (así cae al default). */
function estiloDe(o: Record<string, unknown>): OrquestacionEstilo {
  return {
    ...(esModoOrq(o.modo) ? { modo: o.modo } : {}),
    ...(esEstiloOrq(o.estilo) ? { estilo: o.estilo } : {}),
    ...(esCuandoOrq(o.cuando) ? { cuando: o.cuando } : {}),
    ...(cuandoTextoValido(o.cuando_texto) ? { cuando_texto: o.cuando_texto.trim() } : {}),
    ...(ayudantesValidos(o.ayudantes) ? { ayudantes: o.ayudantes } : {}),
  };
}
/** Un modelo servido por Ollama: `id` es `ollama:<modelo>` y es lo que se elige en los selectores. */
export type Local = { id: string; nombre: string; url: string; modelo: string };
/** Los motores de líder que no son Claude y reciben (o no) la memoria del dueño: la clave de cada uno en `memoria_compartida`. */
export const MOTORES_MEMORIA = ["gemini", "codex", "grok", "dsh", "opencode", "local"] as const;
export type MotorMemoria = (typeof MOTORES_MEMORIA)[number];
const esMotorMemoria = (k: string): k is MotorMemoria => (MOTORES_MEMORIA as readonly string[]).includes(k);

/** Los tres ajustes de Ajustes > Modelos sobre los ayudantes: seguir solo si queda a medias, avisar encargos repetidos y que otro revise lo delicado. */
export const AYUDANTES = ["seguir_solo", "avisar_repetidos", "revisar_entre_si"] as const;
export type AjusteAyudantes = (typeof AYUDANTES)[number];

/** ¿Este motor recibe la memoria y la ficha del tablero? Sin la clave (o sin el motor) sí. */
export const memoriaCompartidaDe = (c: Pick<ConfigModelos, "memoria_compartida"> | undefined, motor: MotorMemoria): boolean => c?.memoria_compartida?.[motor] !== false;

export type ConfigModelos = {
  /** «No usar modelos que entrenan con tus datos» (OpenCode; lista en opencode-entrenan.ts). Sin la clave, no filtra nada. */
  evitar_modelos_que_entrenan?: boolean;
  lider?: Eleccion;
  reparto?: ModoReparto;
  workers: Partial<Record<Tipo, EleccionTarea>>;
  locales: Local[];
  /** Modelos (familias, ids o prefijos con `*`) que `reparto` nunca elige y que un `-m` no puede usar sin permiso del dueño. */
  excluir: string[];
  /**
   * Inteligencia (0–100) de cada modelo que alguien fijó: la clave es la de `calidad` de modelos.json (familia, id exacto o patrón).
   * Lo que no está acá lo estima `reparto` por el nombre (y `reparto --tabla` lo marca estimada). Sin la clave en el archivo, vacío.
   */
  calidad: Record<string, number>;
  /** Deja correr opus/sonnet con esfuerzo `max` sin pedir permiso. Sin la clave vale `false`. */
  permitir_max: boolean;
  /**
   * Esfuerzos que los workers pueden usar por modelo (clave: familia o id, como `calidad`). Sin la clave valen todos; lista vacía = el modelo
   * queda fuera. Si el esfuerzo del tipo no está permitido, `reparto` usa el más cercano (primero el siguiente más alto).
   */
  efforts_permitidos?: Record<string, EffortCalidad[]>;
  /**
   * Cuántos tokens de contexto junta un worker antes de compactar, por modelo (clave: familia o id) y un `defecto`. `null` = nativo: `pa` no pasa
   * `--autocompact`. Sin la clave (o sin la entrada) manda `pa`: Haiku 300 000, el resto nativo. `PA_AUTOCOMPACT` pisa todo.
   */
  autocompact?: AutocompactConfig;
  /**
   * Lo mismo para los líderes que arranca Trama. Sin la clave, los líderes usan `autocompact` (el de los workers); con la clave, aunque esté
   * vacía, usan la suya (vacía = lo de fábrica: Haiku 300 000, el resto nativo). `pa` no la lee.
   */
  autocompact_lider?: AutocompactConfig;
  /**
   * Lo mismo para el orquestador. Presente (aunque vacía) pisa el preset de contexto del orquestador; ausente usa el preset (o `autocompact` en `manual`).
   */
  autocompact_orquestador?: AutocompactConfig;
  /**
   * Hook «nota-compactar» (motor/hooks/nota-compactar.mjs): pide al modelo una nota al llegar al 85 % del tope de compactación y se la
   * devuelve tras compactar. Booleana; sin la clave vale `true` (prendida). Apagada (`false`), no se registra en líderes ni en workers.
   */
  nota_compactar?: boolean;
  /** Compactar una vez un chat quieto justo antes de que venza su caché. Sin la clave vale `true`. */
  compactar_quieto?: boolean;
  /** Ofrecer «Seguir en un chat limpio» en un chat que ya compactó muchas veces. Sin la clave vale `false`. */
  chat_limpio?: boolean;
  /** Porcentaje del tope (50..95, entero, default 85) desde el cual se pide sí o sí la nota antes de compactar. */
  nota_compactar_pct?: number;
  /** Workers vivos a la vez por grupo de cupo (`tope_vivos`); sin la clave vale `TOPE_VIVOS_DEFECTO`, 0 = sin tope. Lo lee `pa`. */
  tope_vivos?: TopeVivosConfig;
  /** Porcentaje del tope (0 = apagado, o 30..90 entero, default 60) desde el cual se sugiere la nota al terminar una tarea. */
  nota_compactar_tarea_pct?: number;
  /** Advisor de Claude Code para líderes: por familia del modelo principal, la del asesor (`--advisor`). Sin entradas la clave no se escribe (ver advisor.ts). */
  advisor?: AdvisorConfig;
  /** Advisor de Claude Code independiente para el orquestador (sin herencia hacia workers). Sin entradas la clave no se escribe. */
  advisor_orquestador?: AdvisorConfig;
  /** Mostrar avances en vivo en la interfaz (default `true`; sólo se escribe `false` si se apaga). */
  avances_vivo?: boolean;
  /** Cómo trabajan los ayudantes (lo lee `pa`; `AYUDANTES`): sin la clave, prendidos. */
  seguir_solo?: boolean;
  avisar_repetidos?: boolean;
  revisar_entre_si?: boolean;
  /** Modo líder conversacional + orquestador potente con revisión previa (apagado por defecto). */
  orquestacion?: ConfigOrquestacion;
  /**
   * Cierre ordenado cuando se acaba el cupo (electron/cierre-cupo.ts): sólo lo que el dueño tocó. Sin la clave (o sin un campo) vale
   * `CIERRE_DEFECTO` (prendido, umbral 5 %, retomando solo). `umbral`: % que tiene que quedar, entero de 2 a 20.
   */
  cierre?: Partial<AjustesCierre>;
  /**
   * Memoria compartida (2026-11-21): por motor, si el líder recibe la memoria del dueño (`MEMORY.md`) y la ficha del tablero (salida de los hooks de
   * arranque) además de sus CLAUDE.md. Sin la clave, o sin un motor, vale `true` (prendida): sólo lo apagado hace falta anotar. Lo que se manda
   * llega al proveedor de ese motor. Lo lee Trama al abrir un líder de Gemini, ChatGPT, DeepSeek, OpenCode o un modelo local (`contexto-local.ts`).
   */
  memoria_compartida?: Partial<Record<MotorMemoria, boolean>>;
  /** `cupo_max` de un archivo viejo: el motor ya no lo usa; se lee (no rompe) pero Guardar no lo vuelve a escribir. */
  gemini: { cupo_max?: number };
  /** `sin_cupo` del archivo; un `gemini.sin_claude` viejo se lee como éste y se reescribe así al guardar. */
  sin_cupo?: SinCupo;
  /** `perfil` del archivo; sin la clave vale `equilibrado` (y al guardar `equilibrado` la clave sale). */
  perfil?: Perfil;
  /**
   * Hasta qué % de cada ventana del plan de Claude (5 h, semanal) usan los workers; el resto queda para las sesiones propias.
   * En el archivo es `reserva` (lo que se guarda libre, 0–1; número o `{"5h", "7d"}`), la clave que ya lee `reparto`.
   */
  claude: { tope_5h?: number; tope_7d?: number };
  /**
   * Desde qué % USADO de una ventana `reparto` deja de elegir a ese proveedor, sólo lo que el dueño cambió: `google`, `openai` (ChatGPT) o
   * `google:<grupo>` (el del grupo gana). En el archivo es `topes_uso` (enteros de 1 a 100). Sin la entrada vale `TOPE_FABRICA`.
   */
  topes_uso?: Record<string, number>;
  /**
   * Para trabajo de código, desde qué % usado de la ventana de 5 h de un grupo de Google `reparto` lo salta (`GOOGLE_CODIGO_FABRICA` sin la clave).
   * En el archivo es `agy_min_libre_5h` (lo que tiene que quedar libre, 0–1).
   */
  google_codigo_5h?: number;
  /**
   * «Destrabar solo cuando se repite», por modelo (la clave es el id sin esfuerzo: `gemini-4-hydrogen`): sólo lo que se tocó. Sin
   * la clave vale la fábrica (`destrabarPorDefecto`, electron/modelos-tipos.ts: prendido para Gemini 4 Hydrogen, apagado el resto).
   */
  destrabar: Record<string, boolean>;
  /**
   * El plan de suscripción de cada proveedor (`claude`, `google`, `openai`), con el nombre de Priors («Google AI Pro»): con él Ajustes calcula
   * qué parte del precio de API se paga (electron/costo-planes-texto.ts). Sin la entrada vale lo detectado (Claude) o Google AI Pro con `agy`.
   */
  planes?: Record<string, string>;
};

/** Un nombre de plan como los de Priors (letras, números, espacios y signos comunes). */
const FORMA_PLAN = /^[\p{L}\p{N}][\p{L}\p{N} .,()+&'\/¥$-]{0,99}$/u;
const PROVEEDORES_CON_PLAN = ["claude", "google", "openai"];

export const vacia = (): ConfigModelos => ({ workers: {}, locales: [], excluir: [], calidad: {}, permitir_max: false, gemini: {}, claude: {}, destrabar: {} });

/** `reserva` (fracción libre que se guarda) ↔ tope (% usable), enteros. */
export const topeDeReserva = (r: number) => Math.round((1 - r) * 100);
export const reservaDeTope = (t: number) => Math.round((100 - t) * 100) / 10000;
const topeValido = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n >= CUPO_MIN && n <= CUPO_MAX;
const reservaValida = (r: unknown): r is number => typeof r === "number" && Number.isFinite(r) && r >= 0 && r < 1;

/** Los topes que dice un `reserva` ya parseado (un número vale para las dos ventanas; lo que no tiene forma se ignora). */
export function topesDe(reserva: unknown): ConfigModelos["claude"] {
  const c: ConfigModelos["claude"] = {};
  if (reservaValida(reserva)) return { tope_5h: topeDeReserva(reserva), tope_7d: topeDeReserva(reserva) };
  if (esObj(reserva)) {
    if (reservaValida(reserva["5h"])) c.tope_5h = topeDeReserva(reserva["5h"]);
    if (reservaValida(reserva["7d"])) c.tope_7d = topeDeReserva(reserva["7d"]);
  }
  return c;
}

/** Donde `reparto` deja de usar un proveedor si el dueño no dice otra cosa (`LLENA` = 3 % libre): vale para todos los proveedores. */
export const TOPE_FABRICA = 97;
/** El tope aparte de Google para trabajo de código en la ventana de 5 h (`AGY_MIN_LIBRE_5H` = 30 % libre). */
export const GOOGLE_CODIGO_FABRICA = 70;
/** Una clave de `topes_uso`: el proveedor (`google`, `openai`) o un grupo de Google (`google:claude-gpt`). Claude va por `reserva`; OpenCode no informa % usado. */
export const claveTopeValida = (k: string): boolean => k === "google" || k === "openai" || /^google:[a-z0-9][a-z0-9-]{0,40}$/.test(k);

/** Los topes que dice un `topes_uso` ya parseado; lo que no tiene forma se ignora. */
export function topesUsoDe(x: unknown): Record<string, number> {
  const r: Record<string, number> = {};
  if (esObj(x)) for (const [k, v] of Object.entries(x)) if (claveTopeValida(k) && topeValido(v)) r[k] = v;
  return r;
}

/** `agy_min_libre_5h` (lo que tiene que quedar libre, 0–1) como % usado, entero; `undefined` si no es una fracción. */
export const googleCodigoDe = (libre: unknown): number | undefined => (reservaValida(libre) ? topeDeReserva(libre) : undefined);

export const esClaude = (m: string) => m.startsWith("claude-");
export const esGemini = (m: string) => m.startsWith("gemini-");
export const esAgy = (m: string) => m.startsWith("agy:");

// --- «Destrabar solo cuando se repite»: el detector está en destrabar.ts; acá, qué modelos lo traen y cómo se decide.
/** El modelo para el que viene prendido; el resto, apagado hasta que se prende en Ajustes. */
export const DESTRABAR_DE_FABRICA = ["gemini-4-hydrogen"] as const;
/** `gemini-4-hydrogen-low` → `gemini-4-hydrogen`; `agy:claude-opus-5-5-high` → `agy:claude-opus-5-5`. La clave del ajuste por modelo. */
export const claveDestrabo = (modelo: string): string => modelo.replace(/-(low|medium|high|xhigh)$/, "");
/** Prendido de fábrica sólo para Gemini 4 Hydrogen. */
export const destrabarPorDefecto = (modelo: string): boolean => (DESTRABAR_DE_FABRICA as readonly string[]).includes(claveDestrabo(modelo));
/** Lo que dice el ajuste (`destrabar` de modelos.json: sólo las claves que se tocaron) o, sin decir, la fábrica. */
export const destrabarActivo = (modelo: string, ajuste: Record<string, boolean> | undefined): boolean => {
  const v = ajuste?.[claveDestrabo(modelo)];
  return typeof v === "boolean" ? v : destrabarPorDefecto(modelo);
};
/** Los modelos de agy que se ofrecen en Ajustes (uno por modelo, sin esfuerzo). */
export const DESTRABAR_MODELOS: readonly string[] = [...new Set([...GEMINI, ...AGY].map(claveDestrabo))];
export const esOllama = (m: string) => m.startsWith("ollama:");
/** `dsh:<proveedor>/<modelo>` (DeepSeek Harness; electron/dsh.ts lo parsea de verdad): acá sólo la forma, este archivo no importa Node. */
export const esDsh = (m: string) => /^dsh:(?:ollama|opencode|deepseek)\/\S+$/.test(m);
/** `opencode:<proveedor>/<modelo>` (el programa `opencode`; electron/opencode.ts lo parsea de verdad). */
export const esOpencode = (m: string) => /^opencode:[A-Za-z0-9][\w.-]*\/\S+$/.test(m);
/** `codex:<modelo>[-esfuerzo]` (ChatGPT por Codex; el esfuerzo viaja en el id). */
export const esCodex = (m: string) => /^codex:[A-Za-z0-9][\w.-]*$/.test(m);
/** `grok:grok-<versión>-<esfuerzo>` (la suscripción de Grok): sólo los modelos propios, y sólo para workers. */
export const esGrok = (m: string) => /^grok:grok-[a-z0-9][a-z0-9._-]*-(?:low|medium|high|xhigh)$/.test(m);
/** Un id con forma de id (va a un archivo y a una línea de comandos): sin espacios ni comillas. */
const FORMA_ID = /^[A-Za-z0-9][\w.:/[\]-]{0,120}$/;

const esObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);

/** La URL de un servidor Ollama sin la barra final; `null` si no es http(s) con host. */
export function urlOllama(texto: unknown): string | null {
  if (typeof texto !== "string") return null;
  try {
    const u = new URL(texto.trim());
    if ((u.protocol !== "http:" && u.protocol !== "https:") || !u.hostname || u.username || u.password || u.search || u.hash) return null;
    return `${u.protocol}//${u.host}${u.pathname.replace(/\/+$/, "")}`;
  } catch {
    return null;
  }
}

/** Lo que se lee de una elección del archivo; lo que no tiene forma se ignora (el archivo no se toca hasta guardar). */
function eleccionDe(x: unknown): Eleccion | undefined {
  if (!esObj(x) || typeof x.modelo !== "string" || !x.modelo) return undefined;
  return typeof x.effort === "string" && x.effort ? { modelo: x.modelo, effort: x.effort } : { modelo: x.modelo };
}

function localDe(x: unknown): Local | undefined {
  if (!esObj(x) || typeof x.id !== "string" || typeof x.modelo !== "string" || typeof x.url !== "string") return undefined;
  const url = urlOllama(x.url);
  if (!url || !x.modelo) return undefined;
  return { id: x.id, nombre: typeof x.nombre === "string" && x.nombre ? x.nombre : x.modelo, url, modelo: x.modelo };
}

/** Lo que dice un archivo ya parseado, sin exigir que esté perfecto: con lo que se entiende se arma el borrador. */
export function leerConfig(j: Record<string, unknown>): ConfigModelos {
  const c = vacia();
  c.lider = eleccionDe(j.lider);
  if (!c.lider) delete c.lider;
  if (j.reparto === "auto" || j.reparto === "fijo") c.reparto = j.reparto;
  // Antes que los workers: una opción local vale sólo si está en `locales`.
  if (Array.isArray(j.locales)) for (const l of j.locales) { const x = localDe(l); if (x) c.locales.push(x); }
  if (esObj(j.workers)) for (const t of TIPOS) {
    const e = eleccionDe(j.workers[t]);
    if (e?.modelo === "auto") c.reparto = "auto";
    else if (e) {
      const crudo = j.workers[t] as Record<string, unknown>;
      const opciones = opcionesDe(crudo, c.locales);
      c.workers[t] = crudo.fijo === true ? { ...e, fijo: true, ...(opciones.length ? { opciones } : {}) } : e;
    }
  }
  if (Array.isArray(j.excluir)) for (const x of j.excluir) if (typeof x === "string" && FORMA_EXCLUIR.test(x.trim()) && !c.excluir.includes(x.trim()) && c.excluir.length < EXCLUIR_MAX) c.excluir.push(x.trim());
  if (esObj(j.calidad)) for (const [k, v] of Object.entries(j.calidad)) if (FORMA_CALIDAD.test(k) && calidadValida(v) && Object.keys(c.calidad).length < CALIDAD_MAX) c.calidad[k] = migrarValor(v, j);
  c.permitir_max = j.permitir_max === true;
  if (esObj(j.efforts_permitidos)) {
    const ep: Record<string, EffortCalidad[]> = {};
    for (const [k, v] of Object.entries(j.efforts_permitidos)) if (FORMA_CALIDAD.test(k) && Array.isArray(v) && Object.keys(ep).length < CALIDAD_MAX) ep[k] = EFFORTS_CALIDAD.filter((e) => v.includes(e));
    if (Object.keys(ep).length) c.efforts_permitidos = ep;
  }
  const leerTope = (a: Record<string, unknown>): AutocompactConfig => {
    const por: Record<string, TopeCompactar> = {};
    if (esObj(a.por_modelo)) for (const [k, v] of Object.entries(a.por_modelo)) if (FORMA_CALIDAD.test(k) && (v === null || autocompactValido(v)) && Object.keys(por).length < CALIDAD_MAX) por[k] = v;
    return { defecto: autocompactValido(a.defecto) ? a.defecto : null, por_modelo: por };
  };
  if (esObj(j.autocompact)) {
    const a = leerTope(j.autocompact);
    if (a.defecto !== null || Object.keys(a.por_modelo).length) c.autocompact = a;
  }
  if (esObj(j.autocompact_lider)) c.autocompact_lider = leerTope(j.autocompact_lider);
  if (esObj(j.autocompact_orquestador)) c.autocompact_orquestador = leerTope(j.autocompact_orquestador);
  if (typeof j.nota_compactar === "boolean") c.nota_compactar = j.nota_compactar;
  for (const k of ["compactar_quieto", "chat_limpio"] as const) if (typeof j[k] === "boolean") c[k] = j[k];
  if (notaPctValido(j.nota_compactar_pct)) c.nota_compactar_pct = j.nota_compactar_pct;
  if (typeof j.evitar_modelos_que_entrenan === "boolean") c.evitar_modelos_que_entrenan = j.evitar_modelos_que_entrenan;
  if (topeVivosValido(j.tope_vivos)) c.tope_vivos = typeof j.tope_vivos === "number" ? j.tope_vivos : { ...j.tope_vivos };
  if (notaTareaPctValido(j.nota_compactar_tarea_pct)) c.nota_compactar_tarea_pct = j.nota_compactar_tarea_pct;
  if (esObj(j.memoria_compartida)) {
    const mc: Partial<Record<MotorMemoria, boolean>> = {};
    for (const [k, v] of Object.entries(j.memoria_compartida)) if (esMotorMemoria(k) && typeof v === "boolean") mc[k] = v;
    if (Object.keys(mc).length) c.memoria_compartida = mc;
  }
  if (esObj(j.advisor)) {
    const ad: AdvisorConfig = {};
    for (const [k, v] of Object.entries(j.advisor)) if (esFamiliaAdvisor(k) && parValido(k, v)) ad[k] = v as FamiliaAdvisor;
    if (Object.keys(ad).length) c.advisor = ad;
  }
  if (esObj(j.advisor_orquestador)) {
    const ad: AdvisorConfig = {};
    for (const [k, v] of Object.entries(j.advisor_orquestador)) if (esFamiliaAdvisor(k) && parValido(k, v)) ad[k] = v as FamiliaAdvisor;
    if (Object.keys(ad).length) c.advisor_orquestador = ad;
  }
  if (typeof j.avances_vivo === "boolean") c.avances_vivo = j.avances_vivo;
  for (const k of AYUDANTES) if (typeof j[k] === "boolean") c[k] = j[k];
  if (esObj(j.orquestacion)) {
    const o = j.orquestacion;
    const orq: ConfigOrquestacion = { activo: o.activo === true };
    const m = eleccionDe(o.modelo);
    if (m) orq.modelo = m;
    if (typeof o.revision_previa === "boolean") orq.revision_previa = o.revision_previa;
    if (esPresetContextoOrq(o.preset_contexto)) orq.preset_contexto = o.preset_contexto;
    c.orquestacion = Object.assign(orq, estiloDe(o));
  }
  if (esObj(j.cierre)) {
    const ci: Partial<AjustesCierre> = {};
    if (typeof j.cierre.activo === "boolean") ci.activo = j.cierre.activo;
    if (umbralCierreValido(j.cierre.umbral)) ci.umbral = j.cierre.umbral;
    if (typeof j.cierre.retomar_solo === "boolean") ci.retomar_solo = j.cierre.retomar_solo;
    if (Object.keys(ci).length) c.cierre = ci;
  }
  if (esObj(j.gemini)) {
    const g = j.gemini;
    if (typeof g.cupo_max === "number" && Number.isInteger(g.cupo_max) && g.cupo_max >= CUPO_MIN && g.cupo_max <= CUPO_MAX) c.gemini.cupo_max = g.cupo_max;
    if (typeof g.sin_claude === "string" && (SIN_CLAUDE as readonly string[]).includes(g.sin_claude)) c.sin_cupo = sinCupoDe(g.sin_claude as SinClaude);
  }
  if (typeof j.sin_cupo === "string" && (SIN_CUPO as readonly string[]).includes(j.sin_cupo)) c.sin_cupo = j.sin_cupo as SinCupo;
  if (typeof j.perfil === "string" && (PERFILES as readonly string[]).includes(j.perfil)) c.perfil = j.perfil as Perfil;
  c.claude = topesDe(j.reserva);
  const tu = topesUsoDe(j.topes_uso);
  if (Object.keys(tu).length) c.topes_uso = tu;
  c.google_codigo_5h = googleCodigoDe(j.agy_min_libre_5h);
  if (c.google_codigo_5h === undefined) delete c.google_codigo_5h;
  if (esObj(j.destrabar)) for (const [k, v] of Object.entries(j.destrabar)) if (typeof v === "boolean" && FORMA_ID.test(k) && (esGemini(k) || esAgy(k))) c.destrabar[k] = v;
  if (esObj(j.planes)) {
    const pl: Record<string, string> = {};
    for (const [k, v] of Object.entries(j.planes)) if (PROVEEDORES_CON_PLAN.includes(k) && typeof v === "string" && FORMA_PLAN.test(v.trim())) pl[k] = v.trim();
    if (Object.keys(pl).length) c.planes = pl;
  }
  return c;
}

export function validarEleccion(x: unknown, donde: string, locales: Local[]): Eleccion {
  if (!esObj(x)) throw errorT("main.modelosForma");
  const m = x.modelo;
  if (typeof m !== "string" || !FORMA_ID.test(m) || !(esClaude(m) || esGemini(m) || esAgy(m) || esOllama(m) || esDsh(m) || esOpencode(m) || esCodex(m) || (esGrok(m) && donde !== "orquestacion"))) throw errorT("main.modelosModelo", { donde, v: String(m).slice(0, 60) });
  if (esOllama(m) && !locales.some((l) => l.id === m)) throw errorT("main.modelosLocalFalta", { donde, v: m.slice(0, 60) });
  const e: Eleccion = { modelo: m };
  if (x.effort !== undefined && x.effort !== null && x.effort !== "") {
    if (!esClaude(m)) throw errorT("main.modelosEffortAjeno", { donde });
    if (typeof x.effort !== "string" || !(EFFORTS_CONFIG as readonly string[]).includes(x.effort)) throw errorT("main.modelosEffort", { donde, v: String(x.effort).slice(0, 20) });
    e.effort = x.effort;
  }
  return e;
}

/** La primera opción es la de `modelo`/`effort`: si no, la elección la cambió después una Trama que no conoce `opciones`. */
const primeraVigente = (p: Eleccion, entrada: { modelo?: unknown; effort?: unknown }): boolean =>
  p.modelo === entrada.modelo && (p.effort ?? "") === (esClaude(p.modelo) && typeof entrada.effort === "string" ? entrada.effort : "");

/**
 * Las opciones de la entrada de un tipo tal como está en el archivo; vacío si no hay dos o más que valgan o si quedaron viejas. Lo que está
 * roto se saltea sin tirar. La usan la pantalla (vía `leerConfig`), `pa` y `reparto`.
 */
export function opcionesDe(entrada: unknown, locales: Local[] = []): Eleccion[] {
  if (!esObj(entrada) || entrada.fijo !== true || !Array.isArray(entrada.opciones)) return [];
  const out: Eleccion[] = [];
  for (const x of entrada.opciones) {
    let e: Eleccion;
    try {
      e = validarEleccion(x, "worker", locales);
    } catch {
      continue;
    }
    if (out.length < OPCIONES_MAX && !out.some((o) => o.modelo === e.modelo)) out.push(e);
  }
  return out.length > 1 && primeraVigente(out[0]!, entrada) ? out : [];
}

/** Las que llegan a guardar: una mal armada o repetida tira; con menos de dos, sin `fijo` o ya viejas, no se guardan. */
function validarOpciones(x: unknown, entrada: Eleccion, fijo: boolean, donde: string, locales: Local[]): Eleccion[] | undefined {
  if (x === undefined || x === null) return undefined;
  if (!Array.isArray(x) || x.length > OPCIONES_MAX) throw errorT("main.modelosForma");
  const out = x.map((o) => validarEleccion(o, donde, locales));
  if (new Set(out.map((o) => o.modelo)).size !== out.length) throw errorT("main.modelosForma");
  return fijo && out.length > 1 && primeraVigente(out[0]!, entrada) ? out : undefined;
}

/** Lo que llega a guardar, revisado: tira con el motivo si algo no vale (y entonces no se escribe nada). */
export function validarConfig(x: unknown): ConfigModelos {
  if (!esObj(x)) throw errorT("main.modelosForma");
  const raro = Object.keys(x).find((k) => !["lider", "reparto", "workers", "locales", "excluir", "calidad", "efforts_permitidos", "autocompact", "autocompact_lider", "autocompact_orquestador", "nota_compactar", "compactar_quieto", "chat_limpio", "nota_compactar_pct", "nota_compactar_tarea_pct", "tope_vivos", "advisor", "advisor_orquestador", "avances_vivo", ...AYUDANTES, "orquestacion", "cierre", "memoria_compartida", "permitir_max", "gemini", "claude", "sin_cupo", "perfil", "destrabar", "topes_uso", "google_codigo_5h", "planes", "evitar_modelos_que_entrenan"].includes(k));
  if (raro !== undefined) throw errorT("main.modelosCampo", { campo: raro.slice(0, 40) });
  const c = vacia();

  if (x.locales !== undefined) {
    if (!Array.isArray(x.locales)) throw errorT("main.modelosForma");
    if (x.locales.length > LOCALES_MAX) throw errorT("main.modelosDemasiados", { max: LOCALES_MAX });
    for (const l of x.locales) {
      if (!esObj(l) || typeof l.modelo !== "string" || !l.modelo.trim() || !FORMA_ID.test(l.modelo.trim())) throw errorT("main.modelosLocalForma");
      const url = urlOllama(l.url);
      if (!url) throw errorT("main.modelosUrl", { v: String(l.url).slice(0, 60) });
      const modelo = l.modelo.trim();
      if (l.id !== `ollama:${modelo}`) throw errorT("main.modelosLocalId", { id: String(l.id).slice(0, 60), modelo });
      if (c.locales.some((o) => o.id === l.id)) throw errorT("main.modelosLocalRepetido", { id: l.id });
      const nombre = typeof l.nombre === "string" && l.nombre.trim() ? l.nombre.trim().slice(0, 80) : modelo;
      c.locales.push({ id: l.id, nombre, url, modelo });
    }
  }
  if (x.excluir !== undefined && x.excluir !== null) {
    if (!Array.isArray(x.excluir)) throw errorT("main.modelosForma");
    if (x.excluir.length > EXCLUIR_MAX) throw errorT("main.modelosDemasiados", { max: EXCLUIR_MAX });
    for (const v of x.excluir) {
      const e = typeof v === "string" ? v.trim() : "";
      if (!FORMA_EXCLUIR.test(e)) throw errorT("main.modelosExcluir", { v: String(v).slice(0, 60) });
      if (!c.excluir.includes(e)) c.excluir.push(e);
    }
  }
  if (x.calidad !== undefined && x.calidad !== null) {
    if (!esObj(x.calidad)) throw errorT("main.modelosForma");
    const ks = Object.keys(x.calidad);
    if (ks.length > CALIDAD_MAX) throw errorT("main.modelosDemasiados", { max: CALIDAD_MAX });
    for (const k of ks) {
      const v = x.calidad[k];
      if (!FORMA_CALIDAD.test(k) || !calidadValida(v)) throw errorT("main.modelosCalidad", { v: k.slice(0, 60) });
      c.calidad[k] = v;
    }
  }
  if (x.efforts_permitidos !== undefined && x.efforts_permitidos !== null) {
    if (!esObj(x.efforts_permitidos)) throw errorT("main.modelosForma");
    const ks = Object.keys(x.efforts_permitidos);
    if (ks.length > CALIDAD_MAX) throw errorT("main.modelosDemasiados", { max: CALIDAD_MAX });
    const ep: Record<string, EffortCalidad[]> = {};
    for (const k of ks) {
      const v = x.efforts_permitidos[k];
      if (!FORMA_CALIDAD.test(k) || !Array.isArray(v) || v.some((e) => !(EFFORTS_CALIDAD as readonly unknown[]).includes(e))) throw errorT("main.modelosCalidad", { v: k.slice(0, 60) });
      ep[k] = EFFORTS_CALIDAD.filter((e) => v.includes(e));
    }
    if (ks.length) c.efforts_permitidos = ep;
  }
  const validarTope = (v: unknown): AutocompactConfig => {
    if (!esObj(v)) throw errorT("main.modelosForma");
    if (Object.keys(v).some((k) => k !== "defecto" && k !== "por_modelo")) throw errorT("main.modelosForma");
    if (v.defecto !== undefined && v.defecto !== null && !autocompactValido(v.defecto)) throw errorT("main.modelosAutocompact", { v: String(v.defecto).slice(0, 60) });
    const por: Record<string, TopeCompactar> = {};
    if (v.por_modelo !== undefined && v.por_modelo !== null) {
      if (!esObj(v.por_modelo)) throw errorT("main.modelosForma");
      const ks = Object.keys(v.por_modelo);
      if (ks.length > CALIDAD_MAX) throw errorT("main.modelosDemasiados", { max: CALIDAD_MAX });
      for (const k of ks) {
        const n = v.por_modelo[k];
        if (!FORMA_CALIDAD.test(k) || !(n === null || autocompactValido(n))) throw errorT("main.modelosAutocompact", { v: k.slice(0, 60) });
        por[k] = n;
      }
    }
    return { defecto: typeof v.defecto === "number" ? v.defecto : null, por_modelo: por };
  };
  if (x.autocompact !== undefined && x.autocompact !== null) {
    const a = validarTope(x.autocompact);
    if (a.defecto !== null || Object.keys(a.por_modelo).length) c.autocompact = a;
  }
  // Presente aunque vacía: los líderes tienen su propio tope (vacía = lo de fábrica).
  if (x.autocompact_lider !== undefined && x.autocompact_lider !== null) c.autocompact_lider = validarTope(x.autocompact_lider);
  if (x.autocompact_orquestador !== undefined && x.autocompact_orquestador !== null) c.autocompact_orquestador = validarTope(x.autocompact_orquestador);
  if (x.nota_compactar !== undefined && x.nota_compactar !== null) {
    if (typeof x.nota_compactar !== "boolean") throw errorT("main.modelosForma");
    c.nota_compactar = x.nota_compactar;
  }
  for (const k of ["compactar_quieto", "chat_limpio"] as const) {
    const v = x[k];
    if (v === undefined || v === null) continue;
    if (typeof v !== "boolean") throw errorT("main.modelosForma");
    c[k] = v;
  }
  if (typeof x.evitar_modelos_que_entrenan === "boolean") c.evitar_modelos_que_entrenan = x.evitar_modelos_que_entrenan;
  if (x.nota_compactar_pct !== undefined && x.nota_compactar_pct !== null) {
    if (!notaPctValido(x.nota_compactar_pct)) throw errorT("main.modelosNotaPct", { min: NOTA_PCT_MIN, max: NOTA_PCT_MAX });
    c.nota_compactar_pct = x.nota_compactar_pct;
  }
  if (x.tope_vivos !== undefined && x.tope_vivos !== null) {
    if (!topeVivosValido(x.tope_vivos)) throw errorT("main.modelosTopeVivos", { max: TOPE_VIVOS_MAX });
    c.tope_vivos = typeof x.tope_vivos === "number" ? x.tope_vivos : { ...x.tope_vivos };
  }
  if (x.nota_compactar_tarea_pct !== undefined && x.nota_compactar_tarea_pct !== null) {
    if (!notaTareaPctValido(x.nota_compactar_tarea_pct)) throw errorT("main.modelosNotaTareaPct", { min: NOTA_TAREA_PCT_MIN, max: NOTA_TAREA_PCT_MAX });
    c.nota_compactar_tarea_pct = x.nota_compactar_tarea_pct;
  }
  if (x.advisor !== undefined && x.advisor !== null) {
    if (!esObj(x.advisor)) throw errorT("main.modelosForma");
    const ad: AdvisorConfig = {};
    for (const [k, v] of Object.entries(x.advisor)) {
      if (!parValido(k, v)) throw errorT("main.modelosAdvisor", { v: `${k.slice(0, 20)} → ${String(v).slice(0, 20)}` });
      ad[k as FamiliaAdvisor] = v as FamiliaAdvisor;
    }
    if (Object.keys(ad).length) c.advisor = ad;
  }
  if (x.advisor_orquestador !== undefined && x.advisor_orquestador !== null) {
    if (!esObj(x.advisor_orquestador)) throw errorT("main.modelosForma");
    const ad: AdvisorConfig = {};
    for (const [k, v] of Object.entries(x.advisor_orquestador)) {
      if (!parValido(k, v)) throw errorT("main.modelosAdvisor", { v: `${k.slice(0, 20)} → ${String(v).slice(0, 20)}` });
      ad[k as FamiliaAdvisor] = v as FamiliaAdvisor;
    }
    if (Object.keys(ad).length) c.advisor_orquestador = ad;
  }
  if (x.avances_vivo !== undefined && x.avances_vivo !== null) {
    if (typeof x.avances_vivo !== "boolean") throw errorT("main.modelosForma");
    c.avances_vivo = x.avances_vivo;
  }
  for (const k of AYUDANTES) {
    const v = x[k];
    if (v === undefined || v === null) continue;
    if (typeof v !== "boolean") throw errorT("main.modelosForma");
    c[k] = v;
  }
  if (x.orquestacion !== undefined && x.orquestacion !== null) {
    if (!esObj(x.orquestacion)) throw errorT("main.modelosForma");
    const o = x.orquestacion;
    const raroo = Object.keys(o).find((k) => !["activo", "modelo", "revision_previa", "preset_contexto", ...CAMPOS_ORQ_ESTILO].includes(k));
    if (raroo !== undefined) throw errorT("main.modelosCampo", { campo: `orquestacion.${raroo.slice(0, 30)}` });
    if (o.activo !== undefined && typeof o.activo !== "boolean") throw errorT("main.modelosForma");
    const orq: ConfigOrquestacion = { activo: o.activo === true };
    if (o.modelo !== undefined && o.modelo !== null) orq.modelo = validarEleccion(o.modelo, "orquestacion", c.locales);
    if (o.revision_previa !== undefined && o.revision_previa !== null) {
      if (typeof o.revision_previa !== "boolean") throw errorT("main.modelosForma");
      orq.revision_previa = o.revision_previa;
    }
    if (o.preset_contexto !== undefined && o.preset_contexto !== null) {
      if (!esPresetContextoOrq(o.preset_contexto)) throw errorT("main.modelosForma");
      orq.preset_contexto = o.preset_contexto;
    }
    const estilo = estiloDe(o);
    // Lo que se manda a guardar y no vale se rechaza (un `cuando_texto` vacío es «sin texto»); lo ya escrito en el archivo, en cambio, cae al default.
    for (const k of CAMPOS_ORQ_ESTILO) {
      const v = o[k];
      if (v === undefined || v === null || (k === "cuando_texto" && typeof v === "string" && !v.trim())) continue;
      if (estilo[k] === undefined) throw errorT("main.modelosForma");
    }
    c.orquestacion = Object.assign(orq, estilo);
  }
  if (x.memoria_compartida !== undefined && x.memoria_compartida !== null) {
    if (!esObj(x.memoria_compartida)) throw errorT("main.modelosForma");
    const mc: Partial<Record<MotorMemoria, boolean>> = {};
    for (const [k, v] of Object.entries(x.memoria_compartida)) {
      if (!esMotorMemoria(k) || typeof v !== "boolean") throw errorT("main.modelosForma");
      mc[k] = v;
    }
    if (Object.keys(mc).length) c.memoria_compartida = mc;
  }
  if (x.cierre !== undefined && x.cierre !== null) {
    const motivo = validarCierre(x.cierre);
    if (motivo === "ajustes.errCierreUmbral") throw errorT("main.modelosCierreUmbral", { min: UMBRAL_CIERRE_MIN, max: UMBRAL_CIERRE_MAX });
    if (motivo) throw errorT("main.modelosForma");
    const ci = x.cierre as Partial<AjustesCierre>;
    const limpio: Partial<AjustesCierre> = {};
    if (ci.activo !== undefined) limpio.activo = ci.activo;
    if (ci.umbral !== undefined) limpio.umbral = ci.umbral;
    if (ci.retomar_solo !== undefined) limpio.retomar_solo = ci.retomar_solo;
    if (Object.keys(limpio).length) c.cierre = limpio;
  }
  if (x.permitir_max !== undefined && x.permitir_max !== null) {
    if (typeof x.permitir_max !== "boolean") throw errorT("main.modelosForma");
    c.permitir_max = x.permitir_max;
  }
  if (x.reparto !== undefined && x.reparto !== null) {
    if (typeof x.reparto !== "string" || !(REPARTO as readonly string[]).includes(x.reparto)) throw errorT("main.modelosForma");
    c.reparto = x.reparto as ModoReparto;
  }
  if (x.lider !== undefined && x.lider !== null) c.lider = validarEleccion(x.lider, "lider", c.locales);
  if (x.workers !== undefined) {
    if (!esObj(x.workers)) throw errorT("main.modelosForma");
    for (const [tipo, e] of Object.entries(x.workers)) {
      if (!(TIPOS as readonly string[]).includes(tipo)) throw errorT("main.modelosTipo", { tipo: tipo.slice(0, 40) });
      if (e === null || e === undefined) continue;
      if (esObj(e) && e.modelo === "auto" && (e.effort === undefined || e.effort === null || e.effort === "")) {
        c.reparto = "auto";
        continue;
      }
      const fijo = (e as Record<string, unknown>).fijo;
      if (fijo !== undefined && fijo !== null && typeof fijo !== "boolean") throw errorT("main.modelosForma");
      const eleccion = validarEleccion(e, tipo, c.locales);
      const opciones = validarOpciones((e as Record<string, unknown>).opciones, eleccion, fijo === true, tipo, c.locales);
      c.workers[tipo as Tipo] = { ...eleccion, ...(fijo === true ? { fijo: true } : {}), ...(opciones ? { opciones } : {}) };
    }
  }
  if (x.gemini !== undefined) {
    if (!esObj(x.gemini)) throw errorT("main.modelosForma");
    const g = x.gemini;
    const rarog = Object.keys(g).find((k) => k !== "cupo_max" && k !== "sin_claude");
    if (rarog !== undefined) throw errorT("main.modelosCampo", { campo: `gemini.${rarog.slice(0, 30)}` });
    if (g.cupo_max !== undefined && g.cupo_max !== null) {
      if (typeof g.cupo_max !== "number" || !Number.isInteger(g.cupo_max) || g.cupo_max < CUPO_MIN || g.cupo_max > CUPO_MAX)
        throw errorT("main.modelosCupo", { min: CUPO_MIN, max: CUPO_MAX });
      c.gemini.cupo_max = g.cupo_max;
    }
    if (g.sin_claude !== undefined && g.sin_claude !== null) {
      if (typeof g.sin_claude !== "string" || !(SIN_CLAUDE as readonly string[]).includes(g.sin_claude)) throw errorT("main.modelosSinClaude");
      c.sin_cupo = sinCupoDe(g.sin_claude as SinClaude);
    }
  }
  if (x.sin_cupo !== undefined && x.sin_cupo !== null) {
    if (typeof x.sin_cupo !== "string" || !(SIN_CUPO as readonly string[]).includes(x.sin_cupo)) throw errorT("main.modelosSinCupo");
    c.sin_cupo = x.sin_cupo as SinCupo;
  }
  if (x.perfil !== undefined && x.perfil !== null) {
    if (typeof x.perfil !== "string" || !(PERFILES as readonly string[]).includes(x.perfil)) throw errorT("main.modelosPerfil");
    c.perfil = x.perfil as Perfil;
  }
  if (x.claude !== undefined) {
    if (!esObj(x.claude)) throw errorT("main.modelosForma");
    const k = x.claude;
    const rarok = Object.keys(k).find((n) => n !== "tope_5h" && n !== "tope_7d");
    if (rarok !== undefined) throw errorT("main.modelosCampo", { campo: `claude.${rarok.slice(0, 30)}` });
    for (const n of ["tope_5h", "tope_7d"] as const) {
      const v = k[n];
      if (v === undefined || v === null) continue;
      if (!topeValido(v)) throw errorT("main.modelosTopeClaude", { min: CUPO_MIN, max: CUPO_MAX });
      c.claude[n] = v;
    }
  }
  if (x.topes_uso !== undefined && x.topes_uso !== null) {
    if (!esObj(x.topes_uso)) throw errorT("main.modelosForma");
    for (const [k, v] of Object.entries(x.topes_uso)) {
      if (!claveTopeValida(k)) throw errorT("main.modelosCampo", { campo: `topes_uso.${k.slice(0, 30)}` });
      if (!topeValido(v)) throw errorT("main.modelosTopeClaude", { min: CUPO_MIN, max: CUPO_MAX });
      (c.topes_uso ??= {})[k] = v;
    }
  }
  if (x.google_codigo_5h !== undefined && x.google_codigo_5h !== null) {
    if (!topeValido(x.google_codigo_5h)) throw errorT("main.modelosTopeClaude", { min: CUPO_MIN, max: CUPO_MAX });
    c.google_codigo_5h = x.google_codigo_5h;
  }
  if (x.destrabar !== undefined && x.destrabar !== null) {
    if (!esObj(x.destrabar)) throw errorT("main.modelosForma");
    for (const [k, v] of Object.entries(x.destrabar)) {
      if (!FORMA_ID.test(k) || !(esGemini(k) || esAgy(k))) throw errorT("main.modelosModelo", { donde: "destrabar", v: k.slice(0, 60) });
      if (typeof v !== "boolean") throw errorT("main.modelosForma");
      c.destrabar[k] = v;
    }
  }
  if (x.planes !== undefined && x.planes !== null) {
    if (!esObj(x.planes)) throw errorT("main.modelosForma");
    const pl: Record<string, string> = {};
    for (const [k, v] of Object.entries(x.planes)) {
      if (!PROVEEDORES_CON_PLAN.includes(k) || typeof v !== "string" || !FORMA_PLAN.test(v.trim())) throw errorT("main.modelosForma");
      pl[k] = v.trim();
    }
    if (Object.keys(pl).length) c.planes = pl;
  }
  return c;
}

/**
 * El objeto que se escribe: el que había con lo editado encima. Lo desconocido (claves de más arriba, de adentro de una
 * elección, de un local o de `gemini`) sigue donde estaba; lo que el borrador ya no tiene (un worker vuelto a "como hoy",
 * un local quitado, un límite vaciado) se saca. `version` siempre 1.
 */
export function unir(antes: Record<string, unknown> | null, c: ConfigModelos): Record<string, unknown> {
  const base: Record<string, unknown> = antes ? { ...antes } : {};
  base.version = 1;
  const sobre = (viejo: unknown, nuevo: Record<string, unknown>, quitar: string[]) => {
    const o: Record<string, unknown> = esObj(viejo) ? { ...viejo } : {};
    for (const k of quitar) delete o[k];
    return Object.assign(o, nuevo);
  };

  if (c.lider) base.lider = sobre(base.lider, { ...c.lider }, ["effort"]);
  else delete base.lider;

  if (c.reparto) base.reparto = c.reparto;
  else delete base.reparto;

  const w: Record<string, unknown> = esObj(base.workers) ? { ...base.workers } : {};
  for (const t of TIPOS) {
    const e = c.workers[t];
    if (!e) {
      delete w[t];
      continue;
    }
    // Lo desconocido de adentro de una opción sigue con su modelo.
    const previa = w[t];
    const viejas: unknown[] = esObj(previa) && Array.isArray(previa.opciones) ? previa.opciones : [];
    const opciones = e.opciones?.map((o) => sobre(viejas.find((v) => esObj(v) && v.modelo === o.modelo), { ...o }, ["effort"]));
    w[t] = sobre(previa, { ...e, ...(opciones ? { opciones } : {}) }, ["effort", "fijo", "opciones"]);
  }
  if (Object.keys(w).length) base.workers = w;
  else delete base.workers;

  const viejos = Array.isArray(base.locales) ? base.locales : [];
  const ls = c.locales.map((l) => sobre(viejos.find((v) => esObj(v) && v.id === l.id), { ...l }, []));
  if (ls.length || "locales" in base) base.locales = ls;

  // `excluir` y `permitir_max` son de `reparto` y `pa`: sin entradas / en falso la clave sale (el default es el mismo).
  if (c.excluir.length) base.excluir = [...c.excluir];
  else delete base.excluir;
  // `calidad` es de `reparto`: lo que alguien fijó se escribe; sin entradas la clave sale (reparto estima por el nombre).
  if (Object.keys(c.calidad).length) base.calidad = { ...c.calidad };
  else delete base.calidad;
  if (c.permitir_max) base.permitir_max = true;
  else delete base.permitir_max;
  // `calidad`, `calidad_effort` y `minimo_por_tipo` numérico son de la escala vieja 0–100 mientras falte "calidad_unidades": "aa": se pasan a AA
  // (una sola vez: desde acá el archivo lleva el marcador). Lo que la app no edita (calidad_effort, minimo_por_tipo) migra con el mismo marcador.
  if (!esUnidadesAA(base)) {
    const ce = base.calidad_effort;
    if (ce && typeof ce === "object" && !Array.isArray(ce)) base.calidad_effort = Object.fromEntries(Object.entries(ce as Record<string, unknown>).map(([k, d]) => [k, d && typeof d === "object" && !Array.isArray(d) ? Object.fromEntries(Object.entries(d as Record<string, unknown>).map(([e, v]) => [e, typeof v === "number" && Number.isFinite(v) ? viejaAAa(v) : v])) : d]));
    const mp = base.minimo_por_tipo;
    if (mp && typeof mp === "object" && !Array.isArray(mp)) base.minimo_por_tipo = Object.fromEntries(Object.entries(mp as Record<string, unknown>).map(([k, v]) => [k, typeof v === "number" && Number.isFinite(v) ? viejaAAa(v) : v]));
  }
  if (Object.keys(c.calidad).length || base.calidad_effort !== undefined || base.minimo_por_tipo !== undefined) base.calidad_unidades = UNIDADES_AA;
  else delete base.calidad_unidades;
  // `efforts_permitidos` es de `reparto`: sin entradas la clave sale (valen todos los esfuerzos).
  if (c.efforts_permitidos && Object.keys(c.efforts_permitidos).length) base.efforts_permitidos = Object.fromEntries(Object.entries(c.efforts_permitidos).map(([k, v]) => [k, [...v]]));
  else delete base.efforts_permitidos;

  // `autocompact` es de `pa`: sin entradas la clave sale (vale lo de fábrica: Haiku 300 000, el resto nativo).
  if (c.autocompact && (c.autocompact.defecto !== null || Object.keys(c.autocompact.por_modelo).length)) base.autocompact = { defecto: c.autocompact.defecto, por_modelo: { ...c.autocompact.por_modelo } };
  else delete base.autocompact;
  // `autocompact_lider` es de Trama: presente (aunque vacía) = los líderes tienen su propio tope; ausente = usan el de los workers.
  if (c.autocompact_lider) base.autocompact_lider = { defecto: c.autocompact_lider.defecto, por_modelo: { ...c.autocompact_lider.por_modelo } };
  else delete base.autocompact_lider;
  // `autocompact_orquestador` es de Trama: presente (aunque vacía) = el orquestador tiene su propio tope; ausente = manda el preset.
  if (c.autocompact_orquestador) base.autocompact_orquestador = { defecto: c.autocompact_orquestador.defecto, por_modelo: { ...c.autocompact_orquestador.por_modelo } };
  else delete base.autocompact_orquestador;
  // `nota_compactar` es booleana (default true): `false` se escribe; `true` vuelve al default y sale; `undefined` deja lo que hubiera.
  if (c.nota_compactar === false) base.nota_compactar = false;
  else if (c.nota_compactar === true) delete base.nota_compactar;
  // Lo que coincide con el default sale: `compactar_quieto` viene prendido y `chat_limpio`, apagado.
  for (const [k, defecto] of [["compactar_quieto", true], ["chat_limpio", false]] as const) {
    if (c[k] === defecto) delete base[k];
    else if (c[k] !== undefined) base[k] = c[k];
  }
  // Sin la clave en lo que se guarda, la del archivo queda como está.
  if (c.evitar_modelos_que_entrenan !== undefined) base.evitar_modelos_que_entrenan = c.evitar_modelos_que_entrenan;
  if (c.nota_compactar_pct === NOTA_PCT_DEFECTO) delete base.nota_compactar_pct;
  else if (c.nota_compactar_pct !== undefined) base.nota_compactar_pct = c.nota_compactar_pct;
  if (c.nota_compactar_tarea_pct === NOTA_TAREA_PCT_DEFECTO) delete base.nota_compactar_tarea_pct;
  else if (c.nota_compactar_tarea_pct !== undefined) base.nota_compactar_tarea_pct = c.nota_compactar_tarea_pct;
  // `tope_vivos` lo lee `pa`: el 3 de fábrica no se escribe; 0 (sin tope), otro número o un objeto sí.
  if (c.tope_vivos === undefined || c.tope_vivos === TOPE_VIVOS_DEFECTO) delete base.tope_vivos;
  else base.tope_vivos = typeof c.tope_vivos === "number" ? c.tope_vivos : { ...c.tope_vivos };
  // `advisor` lo leen Trama (líderes) y `pa` (workers): sin entradas la clave sale (sin asesor).
  if (c.advisor && Object.keys(c.advisor).length) base.advisor = { ...c.advisor };
  else delete base.advisor;
  // `advisor_orquestador` es independiente para el orquestador: sin entradas la clave sale.
  if (c.advisor_orquestador && Object.keys(c.advisor_orquestador).length) base.advisor_orquestador = { ...c.advisor_orquestador };
  else delete base.advisor_orquestador;
  // `avances_vivo` es booleana (default true): `false` se escribe; `true` borra la clave; `undefined` deja lo que hubiera.
  if (c.avances_vivo === false) base.avances_vivo = false;
  else if (c.avances_vivo === true) delete base.avances_vivo;
  // Los de los ayudantes son booleanas (default true), igual que `avances_vivo`.
  for (const k of AYUDANTES) {
    if (c[k] === false) base[k] = false;
    else if (c[k] === true) delete base[k];
  }
  // `orquestacion`: se escribe si está activo o tiene config no-default; si no, la clave sale.
  if (c.orquestacion) {
    const o = c.orquestacion;
    const estilo = estiloDe(o);
    // Lo que Trama no conoce de adentro se queda; lo conocido sale de la config (lo que ya no está, se saca).
    const wOrq: Record<string, unknown> = esObj(base.orquestacion) ? { ...base.orquestacion } : {};
    for (const k of ["activo", "modelo", "revision_previa", "preset_contexto", ...CAMPOS_ORQ_ESTILO]) delete wOrq[k];
    const tiene = o.activo || !!o.modelo || o.revision_previa === false || (!!o.preset_contexto && o.preset_contexto !== "equilibrado") || Object.keys(estilo).length > 0 || Object.keys(wOrq).length > 0;
    if (tiene) {
      wOrq.activo = o.activo;
      if (o.modelo) wOrq.modelo = sobre(esObj(base.orquestacion) ? base.orquestacion.modelo : undefined, { ...o.modelo }, ["effort"]);
      if (o.revision_previa === false) wOrq.revision_previa = false;
      if (o.preset_contexto && o.preset_contexto !== "equilibrado") wOrq.preset_contexto = o.preset_contexto;
      base.orquestacion = Object.assign(wOrq, estilo);
    } else {
      delete base.orquestacion;
    }
  } else {
    delete base.orquestacion;
  }
  // `memoria_compartida` la lee Trama: sólo lo apagado se escribe (`true` es el default); sin nada, la clave sale.
  const apagados = Object.entries(c.memoria_compartida ?? {}).filter(([, v]) => v === false);
  if (apagados.length) base.memoria_compartida = Object.fromEntries(apagados);
  else delete base.memoria_compartida;
  // `cierre` lo leen Trama (el vigilante) y, por la señal, `pa` y el hook: sólo lo tocado; sin nada, la clave sale.
  if (c.cierre && Object.keys(c.cierre).length) base.cierre = { ...c.cierre };
  else delete base.cierre;

  // `gemini.sin_claude` se retira: lo dice `sin_cupo`, que vale para cualquier proveedor.
  // `gemini.cupo_max` tampoco se escribe más: el motor ya no lo usa, y al guardar sale del archivo.
  const g = sobre(base.gemini, {}, ["cupo_max", "sin_claude"]);
  if (Object.keys(g).length) base.gemini = g;
  else delete base.gemini;
  if (c.sin_cupo) base.sin_cupo = c.sin_cupo;
  else delete base.sin_cupo;
  // `perfil` es de `reparto`: el equilibrado es el de siempre y no se escribe. `reserva_lider`, si alguien la puso a mano, queda como estaba.
  if (c.perfil && c.perfil !== "equilibrado") base.perfil = c.perfil;
  else delete base.perfil;

  // `reserva` es de `reparto`: si lo que había ya dice estos topes se deja tal cual (un 0.155 o un número suelto no se reescriben).
  const t = topesDe(base.reserva);
  const igual = c.claude.tope_5h === t.tope_5h && c.claude.tope_7d === t.tope_7d;
  if (!igual) {
    const r: Record<string, number> = {};
    if (c.claude.tope_5h !== undefined) r["5h"] = reservaDeTope(c.claude.tope_5h);
    if (c.claude.tope_7d !== undefined) r["7d"] = reservaDeTope(c.claude.tope_7d);
    if (Object.keys(r).length) base.reserva = r;
    // Apagada: `null` si había una (así se ve que se apagó a propósito); si no había nada, el archivo no gana una clave.
    else if (base.reserva !== undefined) base.reserva = null;
  }

  // `topes_uso` es de `reparto`: sin entradas la clave sale (vale `TOPE_FABRICA`). Lo que no entiende (un proveedor nuevo) queda como estaba.
  const tuAntes = esObj(base.topes_uso) ? base.topes_uso : {};
  const tuNuevo: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(tuAntes)) if (!claveTopeValida(k) || !topeValido(v)) tuNuevo[k] = v;
  Object.assign(tuNuevo, c.topes_uso ?? {});
  if (Object.keys(tuNuevo).length) base.topes_uso = tuNuevo;
  else delete base.topes_uso;
  // `agy_min_libre_5h`: si lo que había ya dice este tope se deja tal cual (un 0.25 o un 0.255 no se reescriben).
  if (googleCodigoDe(base.agy_min_libre_5h) !== c.google_codigo_5h) {
    if (c.google_codigo_5h !== undefined) base.agy_min_libre_5h = reservaDeTope(c.google_codigo_5h);
    else delete base.agy_min_libre_5h;
  }

  // `destrabar` es de trama (el puente de agy lo lee en cada turno): sin entradas la clave sale (vale la fábrica).
  if (Object.keys(c.destrabar).length) base.destrabar = { ...c.destrabar };
  else delete base.destrabar;
  // `planes` es de trama (Ajustes > Modelos, costo con el plan): sin entradas la clave sale (vale lo detectado).
  if (c.planes && Object.keys(c.planes).length) base.planes = { ...c.planes };
  else delete base.planes;
  return base;
}

// --- Qué corre hoy, sin archivo ------------------------------------------------------

const { opus: OPUS, sonnet: SONNET, haiku: HAIKU } = CLAUDE_FIJO;

/**
 * Los modelos por defecto de cada tipo de tarea: lo barato y mecánico en Haiku, el código en
 * Sonnet y lo que piensa más (debug, diseño) en Opus. `bases` (Opus medium) no es un tipo de `pa` (`TIPOS_VALIDOS`): no
 * tiene fila acá. Es lo que trama muestra; lo que corre sin archivo lo decide `pa`.
 */
export const DEFAULTS_CLAUDE: Record<Tipo, Eleccion> = {
  default: { modelo: SONNET, effort: "high" },
  lectura: { modelo: HAIKU, effort: "xhigh" },
  mecanico: { modelo: HAIKU, effort: "xhigh" },
  "codigo-acotado": { modelo: SONNET, effort: "high" },
  "codigo-multi": { modelo: SONNET, effort: "high" },
  frontend: { modelo: SONNET, effort: "high" },
  debug: { modelo: OPUS, effort: "xhigh" },
  diseno: { modelo: OPUS, effort: "xhigh" },
};

/** Lo mismo cuando sólo hay Gemini (sin `claude`): Neon para todo lo que pesa y Hydrogen sólo para lo mecánico. */
export const DEFAULTS_GEMINI: Record<Tipo, Eleccion> = Object.fromEntries(
  TIPOS.map((t) => [t, { modelo: t === "mecanico" ? "gemini-4-hydrogen-medium" : "gemini-4-neon-high" }]),
) as Record<Tipo, Eleccion>;

/** Los defaults de la máquina: los de Gemini si no hay Claude, los de Claude si no. */
export const defaultsDe = (soloGemini: boolean): Record<Tipo, Eleccion> => (soloGemini ? DEFAULTS_GEMINI : DEFAULTS_CLAUDE);

/** Lo que muestra trama cuando el archivo no dice nada (y `pa` no contesta) y el líder (Opus high). */
export const HOY: { lider: Eleccion; workers: Record<Tipo, Eleccion> } = {
  lider: { modelo: OPUS, effort: "high" },
  workers: DEFAULTS_CLAUDE,
};

/** Con qué lanza `pa` un tipo: el suyo, el `default` del archivo o el que le toca por defecto. */
export function efectivoDe(c: ConfigModelos, tipo: Tipo, soloGemini = false): Eleccion {
  const d = defaultsDe(soloGemini);
  return c.workers[tipo] ?? (tipo === "default" ? undefined : c.workers.default) ?? d[tipo];
}

