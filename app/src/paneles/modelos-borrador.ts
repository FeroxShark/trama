// Lo que se está editando en Ajustes > Modelos antes de Guardar. Puro (sin React ni puente): nace de lo que dice el main
// (`EstadoModelos`), se cambia con estas funciones y se compara con lo guardado; Cancelar es volver a nacer de lo guardado.
// Lo que el borrador no define ("como hoy") no se escribe: el archivo sólo dice lo que se eligió. Lo prueba
// tests/modelos-borrador.test.ts.
import type { EstadoModelos } from "../../electron/modelos-config";
import {
  AGY,
  AYUDANTES_MAX,
  AYUDANTES_MIN,
  claveDestrabo,
  CUANDO_TEXTO_MAX,
  orquestacionEfectiva,
  type CuandoOrq,
  type EstiloOrq,
  type ModoOrq,
  type OrquestacionEstilo,
  CUPO_MAX,
  CUPO_MIN,
  DESTRABAR_MODELOS,
  destrabarActivo,
  destrabarPorDefecto,
  efectivoDe,
  esAgy,
  esClaude,
  esGemini,
  esGrok,
  esOllama,
  EXCLUIR_MAX,
  FAMILIAS,
  GEMINI,
  GOOGLE_CODIGO_FABRICA,
  HOY,
  NOTA_PCT_DEFECTO,
  NOTA_PCT_MAX,
  NOTA_PCT_MIN,
  NOTA_TAREA_PCT_DEFECTO,
  NOTA_TAREA_PCT_MAX,
  NOTA_TAREA_PCT_MIN,
  OPCIONES_MAX,
  notaPctValido,
  notaTareaPctValido,
  PERFILES,
  TOPE_VIVOS_DEFECTO,
  TOPE_VIVOS_UI_MAX,
  topeVivosGeneral,
  SIN_CUPO,
  TIPOS,
  TOPE_FABRICA,
  URL_OLLAMA,
  urlOllama,
  type AutocompactConfig,
  type ConfigModelos,
  type Eleccion,
  type EleccionTarea,
  type Local,
  type ModoReparto,
  type Perfil,
  type SinCupo,
  type Tipo,
  type TopeVivosConfig,
} from "../../electron/modelos-tipos";
import type { PresetContextoOrq } from "../../electron/autocompact-tope";
import type { AdvisorConfig } from "../../electron/advisor";
import { AYUDANTES, MOTORES_MEMORIA, type AjusteAyudantes, type MotorMemoria } from "../../electron/modelos-tipos";
import type { AjustesCierre } from "../../electron/valida-ajustes";
import type { EffortCalidad } from "../../electron/efforts-calidad";
import { defDe, effortDeModelo, TABLA } from "../hilo/modelos";

export { DESTRABAR_MODELOS };
export { AGY, CUPO_MAX, CUPO_MIN, EXCLUIR_MAX, FAMILIAS, GEMINI, GOOGLE_CODIGO_FABRICA, PERFILES, SIN_CUPO, TIPOS, TOPE_FABRICA, URL_OLLAMA };
export { OPCIONES_MAX, TOPE_VIVOS_DEFECTO, TOPE_VIVOS_UI_MAX };
export type { CuandoOrq, Eleccion, EstiloOrq, Local, ModoOrq, Perfil, SinCupo, Tipo };

/** Los topes van como texto mientras se escriben; el resto es la config tal cual. */
export type Borrador = {
  lider?: Eleccion;
  reparto?: ModoReparto;
  workers: Partial<Record<Tipo, EleccionTarea>>;
  locales: Local[];
  /** Lo que `reparto` nunca elige (familias, ids o prefijos con `*`). */
  excluir: string[];
  /** Inteligencia 0–100 que alguien fijó, por clave de `calidad` (lo demás lo estima `reparto`). */
  calidad: Record<string, number>;
  /** Deja correr opus/sonnet con esfuerzo `max` sin pedir permiso. */
  permitir_max: boolean;
  /** Esfuerzos permitidos por clave de `calidad`; sin la clave valen todos, `[]` saca al modelo. */
  efforts_permitidos: Record<string, EffortCalidad[]>;
  /** «Contexto antes de compactar» (`autocompact` del archivo): `defecto` y el tope por familia; `null` es nativo. Sin entradas la clave no se escribe. */
  autocompact: AutocompactConfig;
  /** El de los líderes (`autocompact_lider`); `null` = igual que los workers (la clave no se escribe). */
  autocompactLider: AutocompactConfig | null;
  /** El del orquestador (`autocompact_orquestador`); `null` = usa el preset de contexto. */
  autocompactOrquestador: AutocompactConfig | null;
  /** Compactar un chat quieto antes de que venza su caché (`compactar_quieto`, prendido por defecto) y ofrecer seguir en uno limpio (`chat_limpio`, apagado por defecto). */
  compactarQuieto?: boolean;
  chatLimpio?: boolean;
  /** Compactar con nota del modelo (`nota_compactar`); prendida por defecto. */
  notaCompactar?: boolean;
  /** Porcentaje (50..95) desde el cual se pide sí o sí la nota (`nota_compactar_pct`), como texto mientras se edita. */
  notaCompactarPct?: string;
  /** Si está prendida la sugerencia al terminar una tarea (`nota_compactar_tarea_pct !== 0`). */
  notaCompactarTarea?: boolean;
  /** Porcentaje (30..90) desde el cual se sugiere al terminar una tarea (`nota_compactar_tarea_pct`), como texto. */
  notaCompactarTareaPct?: string;
  /** Advisor de Claude Code (`advisor` del archivo): familia del modelo → familia del asesor. Sin entradas la clave no se escribe. */
  advisor: AdvisorConfig;
  /** Advisor independiente del orquestador. */
  advisorOrquestador: AdvisorConfig;
  /** Muestra avances cortos mientras se trabaja; prendido por defecto. */
  avancesVivo: boolean;
  /** Cómo trabajan los ayudantes (`seguir_solo`, `avisar_repetidos`, `revisar_entre_si`); prendidos por defecto. */
  ayudantes: Record<AjusteAyudantes, boolean>;
  /** Modo líder liviano + orquestador, con sus defaults explícitos para el borrador. */
  /** `modo`, `estilo`, `cuando`, `cuandoTexto` y `ayudantes` (cómo reparte un líder): sólo lo elegido; sin nada no se escribe. */
  orquestacion: { activo: boolean; modelo?: Eleccion; revisionPrevia: boolean; presetContexto: PresetContextoOrq; modo?: ModoOrq; estilo?: EstiloOrq; cuando?: CuandoOrq; cuandoTexto?: string; ayudantes?: number };
  /** Cierre ordenado cuando se acaba el cupo (`cierre` del archivo): sólo lo que se tocó; lo demás vale `CIERRE_DEFECTO`. Sin campos la clave no se escribe. */
  cierre: Partial<AjustesCierre>;
  /** Memoria compartida (`memoria_compartida` del archivo): sólo los motores apagados (`false`); los que faltan reciben la memoria y la ficha del tablero. */
  memoriaCompartida: Partial<Record<MotorMemoria, boolean>>;
  /** Workers vivos a la vez por grupo de cupo (`tope_vivos`); sin elegir vale 3 y no se escribe. Con un objeto a mano, Ajustes cambia sólo el `*`. */
  topeVivos?: TopeVivosConfig;
  /** Qué hace `pa` si un modelo no tiene cupo; sin elegir se escribe nada y vale `otro`. */
  sin_cupo?: SinCupo;
  /** Perfil de reparto; sin elegir vale `equilibrado` y no se escribe nada. */
  perfil?: Perfil;
  /** «Guardar un % para mis sesiones»: apagado de fábrica (sin `reserva`); prendido, los topes de abajo valen. */
  guardar: boolean;
  /** Los topes de Claude (5 h y semanal) como texto mientras se escriben. */
  tope5: string;
  tope7: string;
  /** «Dónde pa deja de usar cada uno»: el % usado de los proveedores que se cambiaron (`google`, `openai`, `google:<grupo>`); lo que no está vale la fábrica. */
  topes: Record<string, number>;
  /** El tope aparte de Google para código en la ventana de 5 h (% usado); `null`: el de fábrica. */
  codigoGoogle: number | null;
  /** «Destrabar solo cuando se repite», por modelo: sólo lo que se tocó (lo demás vale la fábrica). */
  destrabar: Record<string, boolean>;
  /** El plan elegido a mano por proveedor (`claude`, `google`, `openai`); lo que no está vale lo detectado. Sin entradas la clave no se escribe. */
  planes: Record<string, string>;
};

/** Las claves de estilo del archivo, con el nombre que usa el borrador; las que no están, no están. */
const estiloBorrador = (o: OrquestacionEstilo | undefined): Pick<Borrador["orquestacion"], "modo" | "estilo" | "cuando" | "cuandoTexto" | "ayudantes"> => ({
  ...(o?.modo ? { modo: o.modo } : {}),
  ...(o?.estilo ? { estilo: o.estilo } : {}),
  ...(o?.cuando ? { cuando: o.cuando } : {}),
  ...(o?.cuando_texto ? { cuandoTexto: o.cuando_texto } : {}),
  ...(o?.ayudantes ? { ayudantes: o.ayudantes } : {}),
});

/** Y de vuelta, como van al archivo. Un texto en blanco es «sin texto». */
const estiloConfig = (o: Borrador["orquestacion"]): OrquestacionEstilo => ({
  ...(o.modo ? { modo: o.modo } : {}),
  ...(o.estilo ? { estilo: o.estilo } : {}),
  ...(o.cuando ? { cuando: o.cuando } : {}),
  ...(o.cuandoTexto?.trim() ? { cuando_texto: o.cuandoTexto } : {}),
  ...(o.ayudantes !== undefined ? { ayudantes: o.ayudantes } : {}),
});

export const borradorDe = (e: EstadoModelos): Borrador => ({
  ...(e.config.lider ? { lider: { ...e.config.lider } } : {}),
  ...(e.config.reparto ? { reparto: e.config.reparto } : {}),
  workers: Object.fromEntries(Object.entries(e.config.workers).map(([k, v]) => [k, { ...v }])),
  locales: e.config.locales.map((l) => ({ ...l })),
  excluir: [...e.config.excluir],
  calidad: { ...e.config.calidad },
  permitir_max: e.config.permitir_max,
  efforts_permitidos: Object.fromEntries(Object.entries(e.config.efforts_permitidos ?? {}).map(([k, v]) => [k, [...v]])),
  autocompact: { defecto: e.config.autocompact?.defecto ?? null, por_modelo: { ...(e.config.autocompact?.por_modelo ?? {}) } },
  autocompactLider: e.config.autocompact_lider ? { defecto: e.config.autocompact_lider.defecto, por_modelo: { ...e.config.autocompact_lider.por_modelo } } : null,
  autocompactOrquestador: e.config.autocompact_orquestador ? { defecto: e.config.autocompact_orquestador.defecto, por_modelo: { ...e.config.autocompact_orquestador.por_modelo } } : null,
  compactarQuieto: e.config.compactar_quieto ?? true,
  chatLimpio: e.config.chat_limpio ?? false,
  notaCompactar: e.config.nota_compactar ?? true,
  notaCompactarPct: String(e.config.nota_compactar_pct ?? NOTA_PCT_DEFECTO),
  notaCompactarTarea: e.config.nota_compactar_tarea_pct !== 0,
  notaCompactarTareaPct: String(
    e.config.nota_compactar_tarea_pct && e.config.nota_compactar_tarea_pct > 0 ? e.config.nota_compactar_tarea_pct : NOTA_TAREA_PCT_DEFECTO,
  ),
  advisor: { ...(e.config.advisor ?? {}) },
  advisorOrquestador: { ...(e.config.advisor_orquestador ?? {}) },
  avancesVivo: e.config.avances_vivo ?? true,
  ayudantes: Object.fromEntries(AYUDANTES.map((k) => [k, e.config[k] ?? true])) as Borrador["ayudantes"],
  orquestacion: {
    activo: e.config.orquestacion?.activo ?? false,
    ...(e.config.orquestacion?.modelo ? { modelo: { ...e.config.orquestacion.modelo } } : {}),
    revisionPrevia: e.config.orquestacion?.revision_previa ?? true,
    presetContexto: e.config.orquestacion?.preset_contexto ?? "equilibrado",
    ...estiloBorrador(e.config.orquestacion),
  },
  cierre: { ...(e.config.cierre ?? {}) },
  memoriaCompartida: { ...(e.config.memoria_compartida ?? {}) },
  ...(e.config.tope_vivos !== undefined ? { topeVivos: typeof e.config.tope_vivos === "number" ? e.config.tope_vivos : { ...e.config.tope_vivos } } : {}),
  ...(e.config.sin_cupo ? { sin_cupo: e.config.sin_cupo } : {}),
  ...(e.config.perfil ? { perfil: e.config.perfil } : {}),
  guardar: e.config.claude.tope_5h !== undefined || e.config.claude.tope_7d !== undefined,
  tope5: e.config.claude.tope_5h === undefined ? "" : String(e.config.claude.tope_5h),
  tope7: e.config.claude.tope_7d === undefined ? "" : String(e.config.claude.tope_7d),
  topes: { ...(e.config.topes_uso ?? {}) },
  codigoGoogle: e.config.google_codigo_5h ?? null,
  destrabar: { ...e.config.destrabar },
  planes: { ...(e.config.planes ?? {}) },
});

/** Un porcentaje escrito (los topes): `null` vacío (sin definir), el número si vale, `"mal"` si no. */
export function cupoDe(texto: string): number | null | "mal" {
  const s = texto.trim();
  if (!s) return null;
  if (!/^\d{1,3}$/.test(s)) return "mal";
  const n = Number(s);
  return n >= CUPO_MIN && n <= CUPO_MAX ? n : "mal";
}

function notaPctTexto(texto: string | undefined, defecto: number, min: number, max: number): number | "mal" {
  if (texto === undefined) return defecto;
  const s = texto.trim();
  if (!/^\d{1,3}$/.test(s)) return "mal";
  const n = Number(s);
  return n >= min && n <= max ? n : "mal";
}

/** La config que se guardaría, o `null` si un tope escrito no vale. */
export function configDe(b: Borrador): ConfigModelos | null {
  // Sin reserva lo escrito en los topes no cuenta (ni se valida). Uno vacío no se escribe: `reparto` lee cada ventana por separado y le deja la fábrica.
  const t5 = b.guardar ? cupoDe(b.tope5) : null;
  const t7 = b.guardar ? cupoDe(b.tope7) : null;
  if (t5 === "mal" || t7 === "mal") return null;
  const notaActiva = b.notaCompactar ?? true;
  const notaPct = notaActiva ? notaPctTexto(b.notaCompactarPct, NOTA_PCT_DEFECTO, NOTA_PCT_MIN, NOTA_PCT_MAX) : NOTA_PCT_DEFECTO;
  const tareaActiva = b.notaCompactarTarea ?? true;
  const notaTareaPct = !notaActiva
    ? NOTA_TAREA_PCT_DEFECTO
    : !tareaActiva
      ? 0
      : notaPctTexto(b.notaCompactarTareaPct, NOTA_TAREA_PCT_DEFECTO, NOTA_TAREA_PCT_MIN, NOTA_TAREA_PCT_MAX);
  if (notaPct === "mal" || notaTareaPct === "mal") return null;
  const workers: ConfigModelos["workers"] = {};
  for (const t of TIPOS) if (b.workers[t]) workers[t] = { ...b.workers[t]! };
  return {
    ...(b.lider ? { lider: { ...b.lider } } : {}),
    ...(b.reparto ? { reparto: b.reparto } : {}),
    workers,
    locales: b.locales.map((l) => ({ ...l })),
    excluir: [...b.excluir],
    calidad: { ...b.calidad },
    permitir_max: b.permitir_max,
    ...(Object.keys(b.efforts_permitidos).length ? { efforts_permitidos: Object.fromEntries(Object.entries(b.efforts_permitidos).map(([k, v]) => [k, [...v]])) } : {}),
    ...(b.autocompact.defecto !== null || Object.keys(b.autocompact.por_modelo).length ? { autocompact: { defecto: b.autocompact.defecto, por_modelo: { ...b.autocompact.por_modelo } } } : {}),
    ...(b.autocompactLider ? { autocompact_lider: { defecto: b.autocompactLider.defecto, por_modelo: { ...b.autocompactLider.por_modelo } } } : {}),
    ...(b.autocompactOrquestador ? { autocompact_orquestador: { defecto: b.autocompactOrquestador.defecto, por_modelo: { ...b.autocompactOrquestador.por_modelo } } } : {}),
    compactar_quieto: b.compactarQuieto ?? true,
    chat_limpio: b.chatLimpio ?? false,
    nota_compactar: notaActiva,
    ...(notaActiva && notaPctValido(notaPct) ? { nota_compactar_pct: notaPct } : {}),
    ...(notaActiva && notaTareaPctValido(notaTareaPct) ? { nota_compactar_tarea_pct: notaTareaPct } : {}),
    ...(Object.keys(b.advisor).length ? { advisor: { ...b.advisor } } : {}),
    ...(Object.keys(b.advisorOrquestador).length ? { advisor_orquestador: { ...b.advisorOrquestador } } : {}),
    ...(b.avancesVivo === false ? { avances_vivo: false } : {}),
    ...b.ayudantes,
    ...(b.orquestacion.activo || b.orquestacion.modelo || b.orquestacion.revisionPrevia === false || b.orquestacion.presetContexto !== "equilibrado" || Object.keys(estiloConfig(b.orquestacion)).length
      ? {
          orquestacion: {
            activo: b.orquestacion.activo,
            ...(b.orquestacion.modelo ? { modelo: { ...b.orquestacion.modelo } } : {}),
            ...(b.orquestacion.revisionPrevia === false ? { revision_previa: false } : {}),
            ...(b.orquestacion.presetContexto !== "equilibrado" ? { preset_contexto: b.orquestacion.presetContexto } : {}),
            ...estiloConfig(b.orquestacion),
          },
        }
      : {}),
    ...(Object.keys(b.cierre).length ? { cierre: { ...b.cierre } } : {}),
    ...(Object.keys(b.memoriaCompartida).length ? { memoria_compartida: { ...b.memoriaCompartida } } : {}),
    gemini: {},
    ...(b.topeVivos !== undefined && b.topeVivos !== TOPE_VIVOS_DEFECTO ? { tope_vivos: typeof b.topeVivos === "number" ? b.topeVivos : { ...b.topeVivos } } : {}),
    ...(b.sin_cupo ? { sin_cupo: b.sin_cupo } : {}),
    ...(b.perfil ? { perfil: b.perfil } : {}),
    claude: { ...(t5 !== null ? { tope_5h: t5 } : {}), ...(t7 !== null ? { tope_7d: t7 } : {}) },
    ...(Object.keys(b.topes).length ? { topes_uso: { ...b.topes } } : {}),
    ...(b.codigoGoogle !== null ? { google_codigo_5h: b.codigoGoogle } : {}),
    destrabar: { ...b.destrabar },
    ...(Object.keys(b.planes).length ? { planes: { ...b.planes } } : {}),
  };
}

/** Lo mismo con las claves en un orden fijo, para comparar. */
const huella = (c: ConfigModelos) =>
  JSON.stringify([
    c.lider ?? null,
    c.reparto ?? "auto",
    TIPOS.map((t) => c.workers[t] ?? null),
    c.locales.map((l) => [l.id, l.nombre, l.url, l.modelo]),
    c.excluir,
    Object.entries(c.calidad ?? {}).sort(([a], [z]) => (a < z ? -1 : 1)),
    c.permitir_max,
    Object.entries(c.efforts_permitidos ?? {}).sort(([a], [z]) => (a < z ? -1 : 1)),
    c.autocompact?.defecto ?? null,
    Object.entries(c.autocompact?.por_modelo ?? {}).sort(([a], [z]) => (a < z ? -1 : 1)),
    c.autocompact_lider ? [c.autocompact_lider.defecto, Object.entries(c.autocompact_lider.por_modelo).sort(([a], [z]) => (a < z ? -1 : 1))] : null,
    c.autocompact_orquestador ? [c.autocompact_orquestador.defecto, Object.entries(c.autocompact_orquestador.por_modelo).sort(([a], [z]) => (a < z ? -1 : 1))] : null,
    c.compactar_quieto ?? true,
    c.chat_limpio ?? false,
    c.nota_compactar ?? true,
    c.nota_compactar_pct ?? NOTA_PCT_DEFECTO,
    c.nota_compactar_tarea_pct ?? NOTA_TAREA_PCT_DEFECTO,
    Object.entries(c.advisor ?? {}).sort(([a], [z]) => (a < z ? -1 : 1)),
    Object.entries(c.advisor_orquestador ?? {}).sort(([a], [z]) => (a < z ? -1 : 1)),
    c.avances_vivo ?? true,
    AYUDANTES.map((k) => c[k] ?? true),
    [c.orquestacion?.activo ?? false, c.orquestacion?.modelo ?? null, c.orquestacion?.revision_previa ?? true, c.orquestacion?.preset_contexto ?? "equilibrado"],
    // «trama» y «equilibrado» escritos son lo mismo que no decir nada.
    [c.orquestacion?.modo ?? "trama", c.orquestacion?.estilo ?? "equilibrado", c.orquestacion?.cuando ?? null, c.orquestacion?.cuando_texto?.trim() ?? null, c.orquestacion?.ayudantes ?? null],
    Object.entries(c.cierre ?? {}).sort(([a], [z]) => (a < z ? -1 : 1)),
    MOTORES_MEMORIA.map((m) => c.memoria_compartida?.[m] !== false),
    c.tope_vivos ?? TOPE_VIVOS_DEFECTO,
    c.sin_cupo ?? null,
    c.perfil ?? "equilibrado",
    c.claude.tope_5h ?? TOPE_FABRICA,
    c.claude.tope_7d ?? TOPE_FABRICA,
    Object.entries(c.topes_uso ?? {}).sort(([a], [z]) => (a < z ? -1 : 1)),
    c.google_codigo_5h ?? null,
    Object.entries(c.destrabar).sort(([a], [z]) => (a < z ? -1 : 1)),
    Object.entries(c.planes ?? {}).sort(([a], [z]) => (a < z ? -1 : 1)),
  ]);

/** Hay algo distinto de lo guardado (o un tope a medio escribir que no vale). */
export function sucio(e: EstadoModelos, b: Borrador): boolean {
  const c = configDe(b);
  return c === null || huella(c) !== huella(e.config);
}

// --- Qué se puede elegir ------------------------------------------------------------------

export type Proveedor = "anthropic" | "google" | "grok" | "ollama" | "otro";
export type Modelo = { id: string; nombre: string; proveedor: Proveedor; desc: "neon" | "helium" | "argon" | "hydrogen" | "agy" | "grok" | "local" | "otro" | null };

/** `grok:grok-4.6-high` → `Grok 4.6 · high`. */
export function nombreGrok(id: string): string {
  const m = /^grok:grok-(.+)-(low|medium|high|xhigh)$/.exec(id);
  return m ? `Grok ${m[1]!.split("-").map((p) => p.charAt(0).toUpperCase() + p.slice(1)).join(" ")} · ${m[2]}` : id;
}

/** Los de Grok, uno por esfuerzo (va en el nombre, como en Gemini). Para los workers: el chat elige modelo y esfuerzo aparte. */
export const modelosDeGrok = (g: EstadoModelos["grok"]): Modelo[] =>
  g?.listo ? g.modelos.flatMap((m) => m.efforts.map((e): Modelo => ({ id: `grok:${m.slug}-${e}`, nombre: nombreGrok(`grok:${m.slug}-${e}`), proveedor: "grok", desc: "grok" }))) : [];

/** "gemini-4-argon-high" → "Gemini 4 Argon · high". */
const NOMBRES_AGY: Record<string, string> = {
  "claude-opus-5-5": "Claude Opus 5.5 (por Google)",
  "claude-sonnet-5-5": "Claude Sonnet 5.5 (por Google)",
  "gpt-oss-120b": "GPT-OSS 120B (por Google)",
};

export function nombreGemini(id: string): string {
  const a = /^agy:(.+)-(low|medium|high)$/.exec(id);
  if (a) return `${NOMBRES_AGY[a[1]!] ?? `${a[1]} (por Google)`} · ${a[2]}`;
  const m = /^gemini-(.+)-(low|medium|high|xhigh)$/.exec(id);
  if (!m) return id;
  const familia = m[1]!.split("-").map((p) => p.charAt(0).toUpperCase() + p.slice(1)).join(" ");
  return `Gemini ${familia} · ${m[2]}`;
}

/** Todo lo que se ofrece en un selector de modelo: los de Claude de la tabla, los Gemini de `pa` y los locales de la config. */
export function modelosPara(locales: Local[], actuales: string[] = [], agy = true, grok?: EstadoModelos["grok"]): Modelo[] {
  const lista: Modelo[] = [
    ...TABLA.filter((m) => m.empresa === "anthropic").map((m): Modelo => ({ id: m.id, nombre: m.nombre, proveedor: "anthropic", desc: null })),
    ...(agy ? GEMINI.map((id): Modelo => ({ id, nombre: nombreGemini(id), proveedor: "google", desc: id.includes("neon") ? "neon" : id.includes("helium") ? "helium" : id.includes("argon") ? "argon" : "hydrogen" })) : []),
    ...(agy ? AGY.map((id): Modelo => ({ id, nombre: nombreGemini(id), proveedor: "google", desc: "agy" })) : []),
    ...modelosDeGrok(grok),
    ...locales.map((l): Modelo => ({ id: l.id, nombre: l.nombre, proveedor: "ollama", desc: "local" })),
  ];
  for (const id of actuales) {
    if (!id || id === "auto" || lista.some((m) => m.id === id)) continue;
    lista.push({ id, nombre: esGemini(id) || esAgy(id) ? nombreGemini(id) : esGrok(id) ? nombreGrok(id) : id, proveedor: esGrok(id) ? "grok" : esClaude(id) ? "anthropic" : esGemini(id) || esAgy(id) ? "google" : esOllama(id) ? "ollama" : "otro", desc: "otro" });
  }
  return lista;
}

/** El nombre corto de un modelo para decir con cuál corre algo. */
export function nombreDe(id: string, locales: Local[]): string {
  if (esOllama(id)) return locales.find((l) => l.id === id)?.nombre ?? id.slice("ollama:".length);
  if (esGemini(id) || esAgy(id)) return nombreGemini(id);
  if (esGrok(id)) return nombreGrok(id);
  return defDe(id)?.nombre ?? id;
}

/** Una elección de ese modelo conservando el esfuerzo de antes si el modelo lo tiene; sólo Claude lleva esfuerzo. */
export function eleccionDe(modelo: string, antes?: Eleccion): Eleccion {
  if (!esClaude(modelo)) return { modelo };
  return { modelo, effort: effortDeModelo(modelo, antes?.effort) ?? defDe(modelo)?.effortDefecto ?? "high" };
}

/** Lo que dice `Corre con …` / `Hoy: …` de una elección. */
export const textoEleccion = (e: Eleccion, locales: Local[]) => (e.effort ? `${nombreDe(e.modelo, locales)} · ${e.effort}` : nombreDe(e.modelo, locales));

// --- Cambios ---------------------------------------------------------------------------------

/** `id` vacío = "como hoy": la clave sale del archivo. */
export function elegirLider(b: Borrador, id: string): Borrador {
  const { lider: _, ...resto } = b;
  return id ? { ...resto, lider: eleccionDe(id, b.lider) } : resto;
}

export function elegirEffortLider(b: Borrador, effort: string): Borrador {
  return b.lider && esClaude(b.lider.modelo) ? { ...b, lider: { modelo: b.lider.modelo, effort } } : b;
}

export const ponerAvancesVivo = (b: Borrador, avancesVivo: boolean): Borrador => ({ ...b, avancesVivo });
export const ponerAyudantes = (b: Borrador, k: AjusteAyudantes, v: boolean): Borrador => ({ ...b, ayudantes: { ...b.ayudantes, [k]: v } });
export const ponerOrquestacionActiva = (b: Borrador, activo: boolean): Borrador => ({ ...b, orquestacion: { ...b.orquestacion, activo } });
export function elegirModeloOrquestador(b: Borrador, id: string): Borrador {
  const { modelo: _, ...resto } = b.orquestacion;
  return { ...b, orquestacion: id ? { ...resto, modelo: eleccionDe(id, b.orquestacion.modelo) } : resto };
}
export function elegirEffortOrquestador(b: Borrador, effort: string): Borrador {
  const modelo = b.orquestacion.modelo;
  return modelo && esClaude(modelo.modelo) ? { ...b, orquestacion: { ...b.orquestacion, modelo: { modelo: modelo.modelo, effort } } } : b;
}
export const ponerRevisionPrevia = (b: Borrador, revisionPrevia: boolean): Borrador => ({ ...b, orquestacion: { ...b.orquestacion, revisionPrevia } });
export const ponerPresetContextoOrq = (b: Borrador, presetContexto: PresetContextoOrq): Borrador => ({ ...b, orquestacion: { ...b.orquestacion, presetContexto } });

// Cómo reparte un líder. Lo que coincide con lo que trae el estilo no se guarda.
export const ponerModoOrq = (b: Borrador, modo: ModoOrq): Borrador => ({ ...b, orquestacion: { ...b.orquestacion, modo } });

/** Elegir un estilo vuelve a la forma de Trama y saca lo que se había cambiado a mano. */
export function ponerEstiloOrq(b: Borrador, estilo: EstiloOrq): Borrador {
  const { cuando: _c, cuandoTexto: _t, ayudantes: _a, ...resto } = b.orquestacion;
  return { ...b, orquestacion: { ...resto, modo: "trama", estilo } };
}

/** `texto`: lo que se escribe con `cuando` en «texto»; se le sacan los saltos de línea y el `%` (no pasan por cmd.exe). */
export function ponerCuandoOrq(b: Borrador, cuando: CuandoOrq, texto?: string): Borrador {
  const { cuando: _, ...resto } = b.orquestacion;
  const deEstilo = orquestacionEfectiva({ estilo: resto.estilo }).cuando;
  return {
    ...b,
    orquestacion: {
      ...resto,
      ...(cuando === deEstilo ? {} : { cuando }),
      ...(texto === undefined ? {} : { cuandoTexto: texto.replace(/[\p{Cc}\u2028\u2029]+/gu, " ").replaceAll("%", "").slice(0, CUANDO_TEXTO_MAX) }),
    },
  };
}

export function ponerAyudantesOrq(b: Borrador, n: number): Borrador {
  if (!Number.isFinite(n)) return b;
  const v = Math.max(AYUDANTES_MIN, Math.min(AYUDANTES_MAX, Math.round(n)));
  const { ayudantes: _, ...resto } = b.orquestacion;
  return { ...b, orquestacion: { ...resto, ...(v === orquestacionEfectiva({ estilo: resto.estilo }).ayudantes ? {} : { ayudantes: v }) } };
}

/** Lo que muestra la pantalla: los valores que rigen. `tocado`: hay algo distinto de lo que trae el estilo. */
export function orqVista(b: Borrador): { modo: ModoOrq; estilo: EstiloOrq; cuando: CuandoOrq; cuandoTexto: string; ayudantes: number; tocado: boolean } {
  const o = b.orquestacion;
  const { modo, estilo, ayudantes } = orquestacionEfectiva(estiloConfig(o));
  const deEstilo = orquestacionEfectiva({ estilo });
  // `cuando` y su texto salen de lo elegido: con «texto» todavía sin escribir, la pantalla tiene que mostrar el campo.
  const cuando = o.cuando ?? deEstilo.cuando;
  return { modo, estilo, cuando, cuandoTexto: o.cuandoTexto ?? "", ayudantes, tocado: cuando !== deEstilo.cuando || ayudantes !== deEstilo.ayudantes };
}

export function elegirWorker(b: Borrador, tipo: Tipo, id: string): Borrador {
  const workers = { ...b.workers };
  if (id) workers[tipo] = eleccionDe(id, workers[tipo]);
  else delete workers[tipo];
  return { ...b, workers };
}

export function elegirEffortWorker(b: Borrador, tipo: Tipo, effort: string): Borrador {
  const e = b.workers[tipo];
  if (!e || !esClaude(e.modelo)) return b;
  // La primera opción es la de `modelo`/`effort`: van juntas.
  const opciones = e.opciones?.map((o) => (o.modelo === e.modelo ? { ...o, effort } : o));
  return { ...b, workers: { ...b.workers, [tipo]: { ...e, effort, ...(opciones ? { opciones } : {}) } } };
}

/** Sólo lo que va al archivo: el esfuerzo es de Claude (en los demás va en el nombre del modelo). */
const soloEleccion = ({ modelo, effort }: Eleccion): Eleccion => ({ modelo, ...(effort && esClaude(modelo) ? { effort } : {}) });

/** Las elecciones de un tipo: con `modelo` en la primera y, si son dos o más, todas en `opciones`; sin ninguna, «que elija Trama». */
function conEleccionesDeTarea(b: Borrador, tipo: Tipo, elecciones: Eleccion[]): Borrador {
  const [primera] = elecciones;
  if (!primera) return soltarModeloTarea(b, tipo);
  return { ...b, workers: { ...b.workers, [tipo]: { ...primera, fijo: true, ...(elecciones.length > 1 ? { opciones: elecciones } : {}) } } };
}

/** La elección hecha para un tipo en la pantalla: con la marca gana aun con Automático prendido (no lo apaga). */
export function fijarModeloTarea(b: Borrador, tipo: Tipo, eleccion: Eleccion): Borrador {
  return conEleccionesDeTarea(b, tipo, [soloEleccion(eleccion)]);
}

/** Lo que la persona eligió para un tipo, en orden; vacío = «que elija Trama» (una entrada sin la marca no cuenta). */
export function opcionesDeTarea(b: Borrador, tipo: Tipo): Eleccion[] {
  const e = b.workers[tipo];
  return e?.fijo ? (e.opciones ?? [e]).map(soloEleccion) : [];
}

/** Suma ese modelo a los elegidos del tipo o, si ya estaba, lo saca. Con `OPCIONES_MAX` elegidos no entra otro. */
export function alternarModeloTarea(b: Borrador, tipo: Tipo, eleccion: Eleccion): Borrador {
  const antes = opcionesDeTarea(b, tipo);
  if (antes.some((o) => o.modelo === eleccion.modelo)) return conEleccionesDeTarea(b, tipo, antes.filter((o) => o.modelo !== eleccion.modelo));
  return antes.length < OPCIONES_MAX ? conEleccionesDeTarea(b, tipo, [...antes, soloEleccion(eleccion)]) : b;
}

/** «Que elija Trama»: saca la entrada del tipo. */
export function soltarModeloTarea(b: Borrador, tipo: Tipo): Borrador {
  const { [tipo]: _, ...workers } = b.workers;
  return { ...b, workers };
}

/** "Un solo modelo para todo": el líder y cada tipo de worker (con `default`) con ese modelo, en un toque. */
export function todoEn(b: Borrador, id: string): Borrador {
  if (!id) return b;
  const workers: Borrador["workers"] = {};
  for (const t of TIPOS) workers[t] = eleccionDe(id, b.workers[t]);
  return { ...b, reparto: "fijo", lider: eleccionDe(id, b.lider), workers };
}

// --- Automático, lo que no se usa y el esfuerzo max --------------------------------------------------

/** Sin la clave `reparto` vale automático (el default de `pa`): sólo `fijo` lo apaga. */
export const esAutomatico = (b: Borrador): boolean => b.reparto !== "fijo";

/** Prender escribe `auto`, apagar `fijo`; los modelos de la tabla manual se conservan para cuando se vuelva a ella. */
export const ponerAutomatico = (b: Borrador, on: boolean): Borrador => ({ ...b, reparto: on ? "auto" : "fijo" });

/** Cómo se escribe una entrada de `excluir` (minúsculas, sin espacios); `null` si no sirve. */
export const excluidoDe = (texto: string): string | null => {
  const s = texto.trim().toLowerCase();
  return /^[a-z0-9][\w.:*/[\]-]{0,79}$/.test(s) ? s : null;
};

export function agregarExcluido(b: Borrador, texto: string): Borrador {
  const id = excluidoDe(texto);
  return !id || b.excluir.includes(id) || b.excluir.length >= EXCLUIR_MAX ? b : { ...b, excluir: [...b.excluir, id] };
}

export const quitarExcluido = (b: Borrador, id: string): Borrador => ({ ...b, excluir: b.excluir.filter((x) => x !== id) });

export const ponerPermitirMax = (b: Borrador, on: boolean): Borrador => ({ ...b, permitir_max: on });

/** Prende o apaga «Destrabar solo cuando se repite» para un modelo; lo que coincide con la fábrica no se anota (el archivo queda corto). */
export function ponerDestrabar(b: Borrador, modelo: string, on: boolean): Borrador {
  const clave = claveDestrabo(modelo);
  const destrabar = { ...b.destrabar };
  if (on === destrabarPorDefecto(clave)) delete destrabar[clave];
  else destrabar[clave] = on;
  return { ...b, destrabar };
}

/** Elige el plan de un proveedor; `""` vuelve a lo detectado (la entrada sale). */
export function elegirPlan(b: Borrador, proveedor: string, plan: string): Borrador {
  const { [proveedor]: _, ...resto } = b.planes;
  return { ...b, planes: plan ? { ...resto, [proveedor]: plan } : resto };
}

/** ¿Está prendido para ese modelo según el borrador? */
export const destrabarOn = (b: Borrador, modelo: string): boolean => destrabarActivo(modelo, b.destrabar);

/** Un local nuevo (`ollama:<modelo>`); si ya está, no se repite. */
export function agregarLocal(b: Borrador, url: string, modelo: string): Borrador {
  const id = `ollama:${modelo}`;
  const u = urlOllama(url);
  if (!u || !modelo || b.locales.some((l) => l.id === id)) return b;
  return { ...b, locales: [...b.locales, { id, nombre: modelo, url: u, modelo }] };
}

/** Quita un local y lo que lo usaba vuelve a "como hoy" (no queda una elección que apunte a algo que no existe). */
export function quitarLocal(b: Borrador, id: string): Borrador {
  // De las tareas sale sólo ese modelo: los otros elegidos quedan.
  let sin = b;
  for (const t of TIPOS) {
    const e = sin.workers[t];
    if (e?.opciones?.some((o) => o.modelo === id)) sin = conEleccionesDeTarea(sin, t, opcionesDeTarea(sin, t).filter((o) => o.modelo !== id));
    else if (e?.modelo === id) sin = soltarModeloTarea(sin, t);
  }
  const r: Borrador = { ...sin, locales: b.locales.filter((l) => l.id !== id) };
  if (r.lider?.modelo === id) delete r.lider;
  if (r.orquestacion.modelo?.modelo === id) delete r.orquestacion.modelo;
  return r;
}

/** Con qué corre un tipo según el borrador (sus filas, el `default` o lo de hoy). */
export function efectivoBorrador(b: Borrador, tipo: Tipo, soloGemini = false): Eleccion {
  return efectivoDe({ lider: b.lider, workers: b.workers, locales: b.locales, excluir: [], calidad: {}, permitir_max: false, gemini: {}, claude: {}, destrabar: {} }, tipo, soloGemini);
}

export const liderEfectivo = (b: Borrador): Eleccion => b.lider ?? HOY.lider;

// --- Topes de Claude -------------------------------------------------------------------------------

export type Ventana5o7 = "5h" | "7d";
/** Una ventana del plan de Claude que ya pasó el tope: cuánto va y cuál era el tope. */
export type Cruce = { ventana: Ventana5o7; pct: number; tope: number };

/** El tope que vale para una ventana: el escrito o, si no está, el de fábrica de `reparto`. */
export function topeEfectivo(b: Borrador, v: Ventana5o7): number {
  const n = cupoDe(v === "5h" ? b.tope5 : b.tope7);
  return typeof n === "number" ? n : TOPE_FABRICA;
}

/**
 * Qué ventanas del plan ya cruzaron su tope con lo que se ve del uso (`pct` de 0 a 100; `null`: sin dato, no se afirma nada).
 * Cruzar es llegar al tope: `reparto` descarta a Claude cuando lo libre es igual o menor que la reserva.
 */
export function cruces(b: Borrador, uso: { five_hour: { pct: number } | null; seven_day: { pct: number } | null } | null): Cruce[] {
  if (!uso || !b.guardar) return [];
  const r: Cruce[] = [];
  const mira = (v: Ventana5o7, w: { pct: number } | null) => {
    const tope = topeEfectivo(b, v);
    if (w && w.pct >= tope) r.push({ ventana: v, pct: Math.round(w.pct), tope });
  };
  mira("5h", uso.five_hour);
  mira("7d", uso.seven_day);
  return r;
}

// --- Bajar un modelo de Ollama -----------------------------------------------------------------------

/** Lo mismo que `NOMBRE_MODELO` del main (`ollama-bajar.ts`): lo que se escribe en el campo para bajar. */
export const nombreModeloValido = (s: string) => /^[A-Za-z0-9][\w.:/-]{0,120}$/.test(s.trim());

/** Porcentaje entero de la capa que baja; `null` si todavía no se sabe el total. */
export const porcentaje = (b: { completado: number | null; total: number | null }): number | null =>
  b.total && b.completado !== null ? Math.max(0, Math.min(100, Math.floor((b.completado / b.total) * 100))) : null;

/** Pone el tope de workers vivos por grupo que muestra Ajustes (0 = apagado): sobre un objeto a mano cambia sólo el `*`. */
export function ponerTopeVivos(b: Borrador, n: number): Borrador {
  const v = Number.isFinite(n) ? Math.max(0, Math.min(TOPE_VIVOS_UI_MAX, Math.round(n))) : TOPE_VIVOS_DEFECTO;
  if (b.topeVivos !== undefined && typeof b.topeVivos === "object") return { ...b, topeVivos: { ...b.topeVivos, "*": v } };
  return { ...b, topeVivos: v };
}

/** El número que muestra Ajustes. */
export const topeVivosDe = (b: Borrador): number => topeVivosGeneral(b.topeVivos);
