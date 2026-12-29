// reparto — qué modelo conviene para un tipo de tarea según la calidad que pide y el cupo que sobra. Port a TypeScript de
// motor/bin/reparto (python): misma CLI, misma salida, mismos archivos de estado (la ayuda entera es AYUDA, al final). Las
// funciones llevan el nombre del original en camelCase y siguen su orden; los comentarios de criterio están en el python.
//
// Diferencias con el python, a propósito:
// - Los locks (agotado.json, enfriado.json, asignaciones.json) son los de base/lock.ts (socket/named pipe) en vez de flock
//   sobre `<archivo>.lock`; el archivo de datos y su reemplazo atómico son los mismos.
// - bin/cuentas no se importa: `listaCuentas` repite su `cargar()` (cuentas.json) y `entornoCuenta` su `entorno()`.
// - Un float entero que el dueño escribe en modelos.json con "calidad_unidades": "aa" (p. ej. 50.0) sale como 50 en el JSON.
import { CLAVE_ENTRENAN, filtrado } from "../opencode-entrenan.ts";
import { agyIdDeNombre, agyParsearModelos, esAgyIgnorado } from "../agy-modelos.ts";
export { agyIdDeNombre, agyParsearModelos };
import { spawn, spawnSync, type SpawnSyncReturns } from "node:child_process";
import { appendFileSync, closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, readdirSync, readSync, realpathSync, renameSync, rmSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { envSinNavegador, fijarAlmacenAgy, hallarAgy, hallarClaude, hallarCodex, hallarGrok } from "../binario.ts";
import { haySesionClaude, hayEntradaAlternativaClaude } from "../credenciales-claude.ts";
import { hijoEnGrupo, matarArbol } from "../procesos.ts";
import { enPath, esEjecutable } from "./base/buscar.ts";
import { tomar } from "./base/lock.ts";
import { familiaDeLimite } from "../cierre-cupo.ts";
import { cierreDe, cierresVigentes, suscripcionDeProveedor, textoSinCupo } from "./cierre-cupo-lectura.ts";
import { esPrincipal } from "./base/principal.ts";
import { motivoCodex, preguntarCodex, sesionCodex } from "./codex-sesion.ts";
import { archivoCupoCodex, cupoCodexFresco, leerCupoCodexGuardado, refrescarCupoCodex, type LecturaCodex } from "./cupo-codex.ts";
import { borrar, causaDe, firmeHasta, marcaNueva, seConserva, vencidaPorLectura, type Marca } from "./cupo-marca.ts";
import { duracion, estimar, reservado, sinAnotadas, sumarLecturas, type Viva, type CorridaCupo, type Estimado, type MuestraCupo } from "./gasto-cupo.ts";
import { finDelDia, modoDePlan, planGrabar as grabarPlan, planLeer as leerPlan, ponerModo, proximoReinicio, reinicioAdelantado, textoModo, venceModo, type ModoGasto, type Plan } from "./modo-gasto.ts";
import { ESPERA_MAX_H, esperaVentana, horaVuelve, textoLlena } from "./cupo-ventana.ts";
import {
  costoMedio,
  DIAS_COSTO,
  leerMedicion,
  muestra,
  muestraModelo,
  muestraTipo,
  pesoDe,
  tasaOk,
  usdPorExito,
  type Fila,
} from "./reparto-costo.ts";
import { fuentesUso, leerUsoClaude, volvioAntes } from "../cupo-volvio.ts";
import { mejor, type Vista } from "../uso.ts";
import { guardadosDe, regaloDe } from "../reinicios-cupo.ts";
import { configTrama, estadoHilos, estadoPa, plataformaActual, type Plataforma } from "../rutas.ts";
import { lanzarSuelto, pidsDeCorridas } from "./base/proc.ts";
import { piezaMotor, type PiezaMotor } from "./pa/entorno.ts";
import { datoDeFila } from "./pa/dato-medicion.ts";
import { sinVentanasAbiertas } from "./pa/ventana.ts";
import { compararVersionGrok, EFFORTS_GROK_PA, grokListo, leerCatalogoGrokSync, nombreGrokLegible, tieneArchivoSesionGrok, veredictoGrok } from "./grok-modelos.ts";
import { CODEX_RESPALDO, EFFORTS_CODEX_PA, aliasMasNuevosCodex, effortsCodexSoportados, familiaCodexDeId, leerCodexModelos, type CodexModelo } from "./codex-modelos.ts";
import { modelosClaudeCuenta } from "../claude-catalogo.ts";
import { claudeActual } from "../claude-actual.ts";
import { opcionesDe, type Eleccion as Opcion } from "../modelos-tipos.ts";
import { anterioresClaude, CLAUDE_FIJO, esFamiliaClaude, nombreClaudeDeId } from "../claude-familias.ts";
import { familiaClaude, reglaDeExcluir } from "../reparto-claude.ts";
import { canonico } from "./pa/modelo-canonico.ts";
import type { Ejecutor } from "./obediencia-correr.ts";
import { claveObediencia, leerObediencia, puntosObediencia, type Obediencia } from "./obediencia-estado.ts";
import { datosCreditos } from "./pa/creditos-claude.ts";
import {
  conFloat,
  copiarMarcas,
  diasEntre,
  esFloat,
  esNum,
  fechaDe,
  fechaLocal,
  fmtF,
  fmtG,
  fnmatchcase,
  isoPy as iso,
  jsonPy,
  leerJson,
  lineasTexto,
  marcarSi,
  maxPor,
  minPor,
  ordenarPor,
  pared,
  parseIsoPy as parseIso,
  pyFloat,
  pyInt,
  pyRound,
  pyStr,
  splitlines,
  sumarDias,
  verdad,
} from "./reparto-py.ts";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Obj = Record<string, any>;
const E = process.env;

const VERSION = 1;
export const QWEN4_DSH = "dsh:ollama/qwen4";
export const QWEN4_LOCAL = "ollama:qwen4";
const ULTIMO_RECURSO_LOCAL = "último recurso: local";

export function esQwen4Local(l: { id: unknown; modelo: unknown; url: unknown }): boolean {
  if (l.id !== QWEN4_LOCAL || l.modelo !== "qwen4" || typeof l.url !== "string") return false;
  try {
    const url = new URL(l.url);
    return ["http:", "https:"].includes(url.protocol) && ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
  } catch {
    return false;
  }
}

// --- unidades de la inteligencia ----------------------------------------------------------------------
const AA_REF_VIEJA: [number, number][] = [[60.0, 43.0], [88.0, 51.0], [100.0, 58.0]];

/** Un decimal; entero si es redondo (43.0 -> 43). */
const _n = (x: number) => pyRound(x, 1);

/** Una cifra de inteligencia para mostrar: un decimal sin ceros de sobra (43.0 -> 43, 47.9 -> 47.9). */
export const fn = (x: unknown) => (typeof x === "number" ? fmtF(x, 1).replace(/0+$/, "").replace(/\.$/, "") : pyStr(x));

/** Una inteligencia de la escala vieja 0-100 -> unidades de AA. */
export function viejaAAa(q: number): number {
  const pts = AA_REF_VIEJA;
  const i = q <= pts[1]![0] ? 0 : 1;
  const [x0, y0] = pts[i]!;
  const [x1, y1] = pts[i + 1]!;
  return _n(Math.max(0.0, y0 + ((y1 - y0) * (q - x0)) / (x1 - x0)));
}

// --- defaults ----------------------------------------------------------------------------------------
const CALIDAD: Obj = {
  opus: 100, fable: 93, neon: 92, helium: 90, sonnet: 88, hydrogen: 88, argon: 85, haiku: 60, "gpt-oss": 45,
  astra: 85, sol: 88, luna: 60,
  "dsh:opencode/big-pickle": 60, "dsh:opencode/deepseek-v4.1-flash-free": 60, "dsh:opencode/glm-5.3-flash-free": 55,
  "dsh:opencode/longcat-2.5-preview-free": 45, "dsh:opencode/flint-40b-free": 40,
  "dsh:ollama/*": 35, "dsh:deepseek/*pro*": 85, "dsh:deepseek/*": 70,
  "opencode:opencode/big-pickle": 60, "opencode:opencode/deepseek-v4.1-flash-free": 60, "opencode:opencode/glm-5.3-flash-free": 55,
  "opencode:opencode/nemotron-3-ultra-free": 55, "opencode:opencode/minimax-m3.1-flash-free": 50, "opencode:opencode/mimo-v2.6-flash-free": 50,
  "opencode:opencode/nemotron-3.5-super-vl-free": 50, "opencode:opencode/flint-40b-free": 40, "opencode:opencode/beam-free": 40,
  "opencode:opencode/nemotron-3.5-lightning-free": 40,
  // NVIDIA NIM (build.nvidia.com, gratis con key; por el programa opencode): el mismo modelo que el *-free de OpenCode.
  "opencode:nvidia/deepseek-ai/deepseek-v4.1-flash": 60,
};
// debug y final piden 48 del índice 5.1 de AA (Opus 5.5 high): fijo en unidades de AA para que no dependa de los defaults sin AA.
const MINIMO_POR_TIPO: Obj = {
  debug: 48, diseno: "sonnet",
  "codigo-multi": "sonnet", frontend: "sonnet",
  final: 48,
  "codigo-acotado": "haiku",
  lectura: "haiku", mecanico: "haiku",
};
// Neon primero donde pesa la calidad: si no está o no tiene cupo, la banda se suelta y decide el puntaje de siempre.
const PREFERIDO_POR_TIPO: Obj = { frontend: "neon", "codigo-multi": "neon", diseno: "neon", debug: "neon", "codigo-acotado": "haiku" };
const SOLO_EN: Obj = {};
// Argon tiene su propio cupo semanal (grupo gemini-4-argon) que se pierde si no se usa: es candidato libre y el empuje por «cupo que se
// pierde» (PESO_PIERDE) lo sube cerca de su reinicio. Antes era solo_final y casi no se usaba.
const USO_POR_MODELO: Obj = {};
const USOS = ["libre", "poco_importante", "solo_final"];
const TIPOS_POCO_IMPORTANTES = ["lectura", "mecanico"];
const TIPOS_FINALES = ["final"];
const EFFORT_POR_TIPO: Obj = {
  debug: "high", diseno: "high", "codigo-multi": "high", frontend: "high", final: "high",
  "codigo-acotado": "medium", lectura: "medium", mecanico: "high",
};
const COSTO: Obj = { opus: 1.0, fable: 2.5, argon: 0.6, neon: 0.35, helium: 0.3, sonnet: 0.35, hydrogen: 0.3, "gpt-oss": 0.15, haiku: 0.12, astra: 1.0, sol: 0.6, terra: 0.3, luna: 0.08 };
const COSTO_FLOAT = ["opus", "astra"]; // los 1.0 de COSTO (en JS no se distinguen de un 1)
const RESERVA = null;
const AVISO_USO = 0.85;
const SIN_CUPO = ["otro", "esperar", "fallar"];
const FAMILIAS_EXCLUIBLES = ["fable", "opus", "sonnet", "haiku", "neon", "helium", "argon", "hydrogen", "gpt-oss", "astra", "sol", "luna", "terra"];
/** Modelos que sólo corren a pedido (`pa -m`, debate y «Revisar con otro modelo»): reparto no los elige solo por calidad. */
const SOLO_A_PEDIDO = ["codex:gpt-6.3-astra"];
const LLENA = 0.03;
const MARGEN = 3.0;
const PESO_SOBRA = 0.5;
const PTS_POR_AA = 3.0;
export const PESO_URGENCIA = 20.0;
const PESO_COSTO = 15.0;
const PESO_CARGA = 12.0;
// Prioridad por cupo: la holgura real de la semanal entra escalada (sin aplastar una semana recién reiniciada). La ventana de 5 h no
// entra en el puntaje (2026-12-13): es velocidad, no presupuesto; llena, la tarea espera su reinicio (cupo-ventana.ts).
const ESCALA_HOLGURA = 0.75;
// Lo que gasta el líder de la semanal de Claude por hora activa, sin medición (`gasto_lider_por_hora` de modelos.json lo cambia): la reserva
// del líder es min(reserva_lider, gasto × horas activas hasta el reinicio). Se mide en statusline/historial.jsonl de los últimos
// GASTO_LIDER_DIAS días, entre muestras sin ningún worker de Claude corriendo, si suman GASTO_LIDER_MIN_H horas o más.
const GASTO_LIDER_POR_HORA = 0.015;
const GASTO_LIDER_DIAS = 14;
const GASTO_LIDER_MIN_H = 24;
// Al empezar la semana un 12 % usado no es pasarse del ritmo: el exceso vale 0 hasta 15 % usado y entero desde 40 %.
const EXCESO_DESDE_USADO = 0.15;
const EXCESO_ENTERO_USADO = 0.4;
const UMBRAL_7D_APRETADO = 0.25;
const UMBRAL_RITMO_SANO = 1.05;
const MARGEN_HOLGURA_BANDA = 0.25;
const MARGEN_HOLGURA_AHORRO = 0.2;
/** `reserva_lider`: tope de lo que se guarda de la semanal de Claude para el líder; `reserva_lider_5h`: lo que se guarda, fijo, de la de 5 h. */
type Perfil = { ritmo: number; sesgo: number; costo: number; reserva_lider: number; reserva_lider_5h: number; relaja: boolean; costo_primero: boolean };
const PERFILES: Record<string, Perfil> = {
  equilibrado: { ritmo: 1.0, sesgo: 0.0, costo: 1.0, reserva_lider: 0.0, reserva_lider_5h: 0.0, relaja: false, costo_primero: false },
  ahorro: { ritmo: 2.5, sesgo: 25.0, costo: 1.0, reserva_lider: 0.35, reserva_lider_5h: 0.1, relaja: true, costo_primero: false },
  agresivo: { ritmo: 2.5, sesgo: 25.0, costo: 1.0, reserva_lider: 0.35, reserva_lider_5h: 0.1, relaja: false, costo_primero: true },
  rendimiento: { ritmo: 0.25, sesgo: 0.0, costo: 0.5, reserva_lider: 0.0, reserva_lider_5h: 0.0, relaja: false, costo_primero: false },
};
const PERFIL_DEFECTO = "equilibrado";
const RELAJA_AHORRO: Obj = { lectura: 50, mecanico: 50 };
const TIPOS_GRATIS_SIN_DATOS = ["lectura", "mecanico"];
// Opus no arranca de cero en estos tipos (medido: US$ 5,7 por corrida y 12-26 % ok): sólo entra por -m o --seguir, que no pasan por reparto.
const TIPOS_SIN_OPUS = ["frontend", "codigo-multi"];
// El mal historial propio pesa desde RINDE_MIN_N corridas con dato de ESA combinación (tipo, modelo y effort); con menos vale el puntaje general.
const RINDE_MIN_N = 5;
const RINDE_MIN_OK = 50;
const RINDE_DIAS = 60;
// En estos tipos el modelo más caro de los que hay no sale solo si cuesta CARO_VECES o más que el más barato que cumple (medido en diseño: el más
// caro salió bien menos veces que uno de un tercio de su costo). Entra con -m, si la persona lo puso de preferido o si no queda otro con cupo.
const TIPOS_SIN_EL_MAS_CARO = ["diseno"];
const CARO_VECES = 2.5;
// Lo medido por (tipo, modelo, effort) (pa --rinde): con MEDIDO_MIN_N corridas con dato o más su ok% pesa en la elección; con menos, como siempre.
// Por debajo de MEDIDO_FUERA_OK queda fuera de ese tipo (vuelve si no queda otro con cupo); uno medido que rinde MEDIDO_MARGEN_OK puntos menos que
// el mejor medido que queda no compite; PESO_MEDIDO: los puntos por cada 50 % de ok arriba o abajo de RINDE_MIN_OK.
// Medido el 2026-11-29 (30 días): Opus high en codigo-multi 15 % ok con 13 corridas a US$ 44 por éxito; Hydrogen 69 % y Sonnet 42 % en frontend.
const MEDIDO_MIN_N = 10;
const MEDIDO_FUERA_OK = 25;
const MEDIDO_MARGEN_OK = 15;
export const PESO_MEDIDO = 15.0;
/** Obediencia (examen de una sola vez, obediencia.json): peso bajo; 100 % = +5, ≤50 % = -5, sin dato 0; `peso_obediencia` en modelos.json lo cambia (0 lo apaga). */
export const PESO_OBEDIENCIA = 5.0;
const PESO_RITMO = 18.0;
const PESO_BONO_RITMO = 10.0;
// Lo que pesa una calidad estimada o un mal historial (pa --rinde): no ganan por inteligencia (la calidad que pasa el piso no suma) y restan.
const PESO_ESTIMADA = 6.0;
const PESO_HISTORIAL = 20.0;
// El empuje de un cupo aparte que se pierde (ritmo por debajo y cerca del reinicio): sólo para el más barato de su grupo y fuera de Claude
// (Claude ya tiene el bono del ritmo). `PIERDE_MIN`: desde cuánto de «se pierde» (0-1) ese candidato entra junto a la banda del preferido.
const PESO_PIERDE = 30.0;
const PIERDE_MIN = 0.5;
/** Los grupos con cupo propio, aparte del resto de la suscripción: lo que no se usa antes del reinicio se pierde sin ahorrar nada. */
const GRUPOS_CUPO_APARTE = ["gemini-4-argon"];
const TOPE_EXCESO = 1.5;
const RITMO_MIN_ESPERADO = 0.1;
const RATIO_GASTAR_HOY = 0.2;
const RATIO_AHORRAR_HOY = 2.5;
export const PLAN_MAX_DIAS = 21;
const ASIGNACION_S = 20.0;
const HORIZONTE_H = 72.0;
const AGY_MIN_LIBRE_5H = 0.3;
const AGY_MIN_LIBRE_TIPOS = ["codigo-*", "frontend", "debug", "diseno"];
const CACHE_S = 120.0;
const CACHE_CORTA_S = 30.0;
// Sin vencimiento por defecto: si Google deja de servir Claude/GPT por agy, `agy models` ya no los lista y reparto no los ofrece.
// Quien quiera cortarlos en una fecha la pone en modelos.json (`grupos_hasta`).
const GRUPOS_HASTA: Obj = {};

type Grupo = [string, string, string[], string[]];
const GRUPOS_GOOGLE: Grupo[] = [
  ["gemini", "Gemini", ["5h", "7d"], ["gemini-4-neon", "gemini-helium", "gemini-4-hydrogen"]],
  ["claude-gpt", "Claude y GPT por Google", ["5h", "7d"], ["agy:claude-opus-5-5", "agy:claude-sonnet-5-5", "agy:gpt-oss-120b"]],
  ["gemini-4-argon", "Gemini 4 Argon", ["7d"], ["gemini-4-argon"]],
];
const EFFORTS_AGY = ["low", "medium", "high"];
const EFFORTS_HYDROGEN = ["low", "medium", "high", "xhigh"];
const EFFORTS_CODEX = [...EFFORTS_CODEX_PA];
function modelosCodexCatalogo(): CodexModelo[] {
  return leerCodexModelos({ env: E, home: home() });
}
function gruposOpenai(): Grupo[] {
  return [["codex", "Codex (ChatGPT)", ["5h", "7d"], modelosCodexCatalogo().map((m) => m.id)]];
}
function filasCodex(): Familia[] {
  return modelosCodexCatalogo().map((m) => [m.id, m.familia, m.nombre, "openai", "codex", m.slug, effortsCodexSoportados(m)]);
}
/** Los modelos de Grok como candidatos. Sólo entran con sesión (`grokDisponible`): sin ella reparto no cambia en nada. */
function filasGrok(): Familia[] {
  return leerCatalogoGrokSync({ env: E, home: home() }).modelos.map((m) => [m.id, m.familia, m.nombre, "grok", "grok", m.slug, [...EFFORTS_GROK_PA]]);
}
const MOTIVO_ENTRENA = "ajuste «No usar modelos que entrenan con tus datos»";
const DSH_OPENCODE_GRATIS = ["big-pickle", "deepseek-v4.1-flash-free", "glm-5.3-flash-free", "flint-40b-free", "longcat-2.5-preview-free"];
const DSH_DEEPSEEK = ["deepseek-v4-flash"];
const DSH_GRUPOS: Obj = { ollama: "dsh-ollama", opencode: "dsh-opencode", deepseek: "dsh-deepseek", "opencode-prog": "opencode-free", "opencode-go": "opencode-go", nvidia: "nvidia-nim" };
const PLANES_OPENCODE = ["gratis", "go", "go-plus"];
const COSTO_GO = 0.02;
const ENFRIAR_H = 5;
const VENCE_GO_H = 5;
const VENCE_FREE_H = 24;
/** El "usage limit" crudo de OpenCode (el corte de un worker `-m opencode:*`): como pa enfría al modelo (PA_ENFRIAR_HORAS),
 * el grupo vuelve en 5 h si el mensaje no dice cuándo. */
const VENCE_CORTE_H = 5;
const OC_GO_PREFIJO = "opencode:opencode-go/";
// NVIDIA NIM (integrate.api.nvidia.com/v1, ~40 req/min por modelo, sin tope diario): gratis por opencode (`opencode:nvidia/<modelo>`), sólo con
// NVIDIA_API_KEY. La lista sale de `nvidia_modelos` de modelos.json (default NVIDIA_DEFECTO). Un 429 es por minuto: pa enfría a ESE modelo
// unos minutos (--enfriar --horas); no hay grupo que agotar.
const NVIDIA_PREFIJO = "opencode:nvidia/";
const NVIDIA_DEFECTO = ["deepseek-ai/deepseek-v4.1-flash"];
const OC_GRATIS_CONOCIDOS = ["big-pickle", "beam-free", "deepseek-v4.1-flash-free", "flint-40b-free", "glm-5.3-flash-free", "mimo-v2.6-flash-free",
  "minimax-m3.1-flash-free", "nemotron-3-ultra-free", "nemotron-3.5-lightning-free", "nemotron-3.5-super-vl-free"];
const COSTO_DSH_PAGO = 1.5;

type Familia = [string, string, string, string, string | null, string | null, string[] | null];
const FAMILIAS_BASE: Familia[] = [
  // Claude oficial: una fila por familia; el id se pisa con el actual de la cuenta (`filaClaude`).
  ...(Object.entries(CLAUDE_FIJO).map(([fam, id]): Familia => [id, fam, nombreClaudeDeId(id), "claude", null, null, null])),
  ["agy:claude-opus-5-5", "opus", "Claude Opus 5.5 (por Google)", "google", "claude-gpt", "claude-opus-5-5", EFFORTS_AGY],
  ["agy:claude-sonnet-5-5", "sonnet", "Claude Sonnet 5.5 (por Google)", "google", "claude-gpt", "claude-sonnet-5-5", EFFORTS_AGY],
  ["agy:gpt-oss-120b", "gpt-oss", "GPT-OSS 120B", "google", "claude-gpt", "gpt-oss-120b", ["medium"]],
  ["gemini-4-neon", "neon", "Gemini 4 Neon", "google", "gemini", "gemini-4-neon", EFFORTS_HYDROGEN],
  ["gemini-helium", "helium", "Gemini Helium", "google", "gemini", "gemini-helium", EFFORTS_HYDROGEN],
  ["gemini-4-argon", "argon", "Gemini 4 Argon", "google", "gemini-4-argon", "gemini-4-argon", EFFORTS_AGY],
  ["gemini-4-hydrogen", "hydrogen", "Gemini 4 Hydrogen", "google", "gemini", "gemini-4-hydrogen", EFFORTS_HYDROGEN],
];
/** El catálogo de la cuenta de Claude no se mira con cupos fijos (tests) salvo que traigan su carpeta. */
const miraCatalogo = () => !E.REPARTO_CUPOS_FIJOS || Boolean(E.CLAUDE_CONFIG_DIR);
/** La fila de una familia de Claude oficial con su modelo actual (el de esa cuenta, si tiene carpeta propia); las demás, igual. */
function filaClaude(c: Familia, cuentaS?: Obj): Familia {
  const [base, fam, , sus] = c;
  if (sus !== "claude" || !esFamiliaClaude(fam) || !miraCatalogo()) return c;
  const dir = get(cuentaS, "dir");
  const id = claudeActual(fam, dir ? { ...E, CLAUDE_CONFIG_DIR: pyStr(dir) } : E, home());
  return id === base ? c : [id, fam, nombreClaudeDeId(id), "claude", null, null, null];
}
export function familiasTodas(): Familia[] {
  return [...FAMILIAS_BASE.map((c) => filaClaude(c)), ...filasCodex(), ...(grokDisponible() ? filasGrok() : [])];
}
function familiasRespaldoAA(): Familia[] {
  return [
    ...FAMILIAS_BASE,
    ...CODEX_RESPALDO.map((m): Familia => [m.id, m.familia, m.nombre, "openai", "codex", m.slug, effortsCodexSoportados(m)]),
  ];
}

// --- utilidades de Python ----------------------------------------------------------------------------
const esDict = (x: unknown): x is Obj => typeof x === "object" && x !== null && !Array.isArray(x);
const get = (o: unknown, k: string, d: unknown = null): any => (esDict(o) && k in o ? o[k] : d);
const home = () => os.homedir();
/** El estado de `pa` y el de la app: `PA_STATE` / `HILOS_STATE`, o el de la plataforma (en Windows `%LOCALAPPDATA%\\trama\\estado\\…`, donde escriben el espejo y la app). */
const estadoPaPlat = () => estadoPa(E, home());
const estadoHilosPlat = () => estadoHilos(E, home());
const expandir = (p: string) => (p === "~" ? home() : p.startsWith("~/") ? path.join(home(), p.slice(2)) : p);
const esArchivo = (p: string) => {
  try {
    return statSync(p).isFile();
  } catch {
    return false;
  }
};
const mtime = (p: string) => statSync(p).mtimeMs / 1000;
const ahoraS = () => Date.now() / 1000;
const pct = (f: number) => `${pyRound(f * 100)} %`;
/** `os.path.realpath` (no estricto: lo que no existe queda como está). */
function realpath(p: string): string {
  let a = path.resolve(p);
  const resto: string[] = [];
  for (;;) {
    try {
      return path.join(realpathSync(a), ...resto);
    } catch {
      const d = path.dirname(a);
      if (d === a) return path.join(a, ...resto);
      resto.unshift(path.basename(a));
      a = d;
    }
  }
}
/** Escribe JSON como `json.dump` (a un .pid temporal y rename). */
function grabarJson(f: string, v: unknown, ascii = true) {
  const tmp = `${f}.${process.pid}`;
  writeFileSync(tmp, jsonPy(v, { ascii }));
  renameSync(tmp, f);
}
/** `str(e)` de una excepción de Python (las de archivo, con su forma). */
function textoError(e: unknown): string {
  const x = e as NodeJS.ErrnoException;
  if (x?.code === "ENOENT" && x.path) return `[Errno 2] No such file or directory: '${x.path}'`;
  if (x?.code === "EACCES" && x.path) return `[Errno 13] Permission denied: '${x.path}'`;
  if (x?.code === "EISDIR" && x.path) return `[Errno 21] Is a directory: '${x.path}'`;
  return x?.message ?? String(e);
}
/** `repr(str)` de Python (para los mensajes con %r). */
const reprTexto = (s: string) => (s.includes("'") && !s.includes('"') ? `"${s.replace(/\\/g, "\\\\")}"` : `'${s.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`);
/** `sum()` de floats de Python 3.12+ (suma compensada de Neumaier). */
function sumaPy(xs: number[]): number {
  let f = 0.0;
  let c = 0.0;
  for (const x of xs) {
    const t = f + x;
    if (Math.abs(f) >= Math.abs(x)) c += f - t + x;
    else c += x - t + f;
    f = t;
  }
  if (c && Number.isFinite(c)) f += c;
  return f;
}
/** Cómo se lanza `cmd args` en esta plataforma: agy por el resolvedor de la app (npm, %LOCALAPPDATA%, /usr/local/bin); un .cmd/.bat de Windows, por cmd.exe. */
function armarComando(cmd: string, args: string[]): { ejecutable: string; argv: string[]; extra: Obj } {
  const exe = cmd === "agy" ? (hallarAgy(E, home()) ?? cmd) : cmd;
  if (process.platform === "win32") {
    const r = cmd === "agy" ? exe : (enPath(cmd) ?? cmd);
    if (/\.(cmd|bat)$/i.test(r)) return { ejecutable: E.ComSpec || "cmd.exe", argv: ["/d", "/s", "/c", `"${[r, ...args].map((x) => `"${x}"`).join(" ")}"`], extra: { windowsVerbatimArguments: true } };
    return { ejecutable: r, argv: args, extra: {} };
  }
  return { ejecutable: exe, argv: args, extra: {} };
}

// --- lecturas en paralelo ------------------------------------------------------------------------------
// Las lecturas lentas (agy /quota, agy models, opencode models, el /api/tags de ollama) se hacían una tras otra, cada una con
// su tope (40 + 20 + 8 + 2 s): con agy lento, `--tabla` pasaba de los 30 s con que la cortan ia-elegir-y-correr y el panel
// del celu. Ahora --tabla, --resumen y --cupos las lanzan juntas antes de armar nada (`leerEnParalelo`), con topes cortos, y
// el resto del código (sincrónico) toma de acá la salida en vez de volver a lanzarlas. Sólo se lanza lo que de todos modos
// se iba a lanzar: lo que tiene caché fresca no se pide.
const SALIDAS = new Map<string, SpawnSyncReturns<string>>();
const SALIDAS_GET = new Map<string, string | null>();
let topesCortos = false;
let topeElegir: number | null = null; // al elegir modelo (`--tipo`, que `pa` corta a los 15 s): agy no tiene más de unos segundos
const claveSalida = (cmd: string, args: string[], env?: NodeJS.ProcessEnv) => [cmd, ...args, env?.HOME ?? ""].join("\0");

/** El tope de una lectura: el del entorno si lo fijaron; si no, el corto en --tabla/--resumen/--cupos y el de siempre en lo demás. */
function tope(env: string | undefined, normal: number, corto: number): number {
  if (env !== undefined && env !== "") return pyFloat(env);
  if (topeElegir !== null) return Math.min(corto, topeElegir);
  return topesCortos ? corto : normal;
}
const topeQuota = () => tope(E.REPARTO_AGY_S, 40, 8);
const topeAgyModelos = () => tope(E.REPARTO_AGY_MODELOS_ESPERA, 20, 8);
const topeOpencode = () => tope(E.REPARTO_OPENCODE_CHEQUEO_S, 8, 5);

/** `correrCapturado` sin bloquear: lo mismo, como promesa (para lanzar varias juntas). */
function correrAsync(cmd: string, args: string[], o: { timeoutS: number; cwd?: string; env?: NodeJS.ProcessEnv }): Promise<SpawnSyncReturns<string>> {
  const { ejecutable, argv, extra } = armarComando(cmd, args);
  return new Promise((resolver) => {
    let out = "";
    let errTxt = "";
    let listo = false;
    const fin = (r: Partial<SpawnSyncReturns<string>>) => {
      if (listo) return;
      listo = true;
      resolver({ pid: 0, output: [null, out, errTxt], stdout: out, stderr: errTxt, status: null, signal: null, ...r } as SpawnSyncReturns<string>);
    };
    let h: ReturnType<typeof spawn>;
    try {
      // Su propio grupo en POSIX: al vencer se mata también lo que lanzó (ej. los hijos de agy o un envoltorio de shell).
      h = spawn(ejecutable, argv, { cwd: o.cwd, env: entornoDe(cmd, o.env), stdio: ["ignore", "pipe", "pipe"], detached: hijoEnGrupo(), windowsHide: true, ...extra });
    } catch (e) {
      fin({ error: e as Error });
      return;
    }
    const reloj = setTimeout(() => {
      // Venció: se mata el árbol entero (grupo en POSIX, taskkill /T /F en Windows) y se sueltan los caños.
      matarArbol(h.pid, "SIGKILL");
      h.stdout?.destroy();
      h.stderr?.destroy();
      h.unref();
      fin({ error: Object.assign(new Error(`${cmd}: venció a los ${o.timeoutS} s`), { code: "ETIMEDOUT" }) });
    }, Math.max(1, o.timeoutS * 1000));
    h.stdout?.setEncoding("utf8").on("data", (d: string) => (out += d));
    h.stderr?.setEncoding("utf8").on("data", (d: string) => (errTxt += d));
    h.on("error", (e) => {
      clearTimeout(reloj);
      fin({ error: e });
    });
    h.on("close", (status, signal) => {
      clearTimeout(reloj);
      fin({ pid: h.pid ?? 0, status, signal });
    });
  });
}

/** El entorno de una lectura: el de la cuenta (o el de reparto) y, si es agy, sin pantalla ni navegador (con la sesión vencida agy abre el login en cada llamada). */
const entornoDe = (cmd: string, env?: NodeJS.ProcessEnv): NodeJS.ProcessEnv => (cmd === "agy" ? envSinNavegador(env ?? E) : (env ?? E));

/** `subprocess.run(..., capture_output=True, text=True, timeout=s)`: el resultado de spawnSync (`error` si no se pudo o venció). Si
 *  `leerEnParalelo` ya lo corrió, devuelve esa salida (una sola vez: la siguiente lectura ya encuentra la caché). */
function correrCapturado(cmd: string, args: string[], o: { timeoutS: number; cwd?: string; env?: NodeJS.ProcessEnv }): SpawnSyncReturns<string> {
  const k = claveSalida(cmd, args, o.env);
  const ya = SALIDAS.get(k);
  if (ya) {
    SALIDAS.delete(k);
    return ya;
  }
  const { ejecutable, argv, extra } = armarComando(cmd, args);
  return spawnSync(ejecutable, argv, { encoding: "utf8", timeout: o.timeoutS * 1000, cwd: o.cwd, env: entornoDe(cmd, o.env), stdio: ["ignore", "pipe", "pipe"], windowsHide: true, maxBuffer: 64 * 1024 * 1024, ...extra });
}

/** `subprocess.run(..., capture_output=True, text=True, timeout=s)`: la salida, o null si no se pudo o venció. */
function correrSync(cmd: string, args: string[], o: { timeoutS: number; cwd?: string; env?: NodeJS.ProcessEnv }): string | null {
  const r = correrCapturado(cmd, args, o);
  if (r.error) return null;
  return r.stdout ?? "";
}

function err(m: string) {
  process.stderr.write(`reparto: ${m}\n`);
}

/** Lock exclusivo mientras se lee-modifica-reemplaza `f` (el python usa flock sobre `<f>.lock`). Sin poder bloquear, sigue sin lock. */
async function bloqueo<T>(f: string, cuerpo: () => T): Promise<T> {
  let lock: Awaited<ReturnType<typeof tomar>> = null;
  try {
    lock = await tomar(f, { esperarMs: 30_000 });
  } catch {
    lock = null;
  }
  try {
    return cuerpo();
  } finally {
    await lock?.liberar();
  }
}

// --- cuentas (bin/cuentas) ---------------------------------------------------------------------------
const PROVEEDORES_CUENTAS: Record<string, [string, string]> = {
  claude: ["Claude", "claude"],
  google: ["Google AI Pro", "agy"],
  chatgpt: ["ChatGPT", "codex"],
  opencode: ["OpenCode", "opencode"],
  grok: ["Grok", "grok"],
};
const ID_OK = /^[a-z0-9][a-z0-9-]{0,39}$/;
const DBUS_ROTO = "unix:path=/nonexistent/trama-sin-llavero";
const homeReal = () => E.TRAMA_CUENTAS_HOME || home();
const rutaCuentas = () => E.TRAMA_CUENTAS || path.join(homeReal(), ".config", "trama", "cuentas.json");
const errCuentas = (m: string) => process.stderr.write(`cuentas: ${m}\n`);

function leerCuentasArchivo(): Obj[] {
  let d: unknown;
  try {
    d = leerJson(readFileSync(rutaCuentas(), "utf8"));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return [];
    errCuentas(`${rutaCuentas()} inválido (${textoError(e)}): uso sólo las cuentas de siempre`);
    return [];
  }
  const out: Obj[] = [];
  const lista = (esDict(d) ? d.cuentas : null) || [];
  for (const c of Array.isArray(lista) ? lista : []) {
    if (!esDict(c) || !(c.proveedor in PROVEEDORES_CUENTAS) || !ID_OK.test(pyStr(get(c, "id", "")))) {
      errCuentas(`entrada inválida en ${rutaCuentas()}: ${jsonPy(c)} (la salteo)`);
      continue;
    }
    out.push(c);
  }
  return out;
}

/** `{proveedor: id}` de cuentas.json ("preferidas"); sin archivo o inválido, `{}`. */
function leerPreferidasArchivo(): Record<string, string> {
  try {
    const d = leerJson(readFileSync(rutaCuentas(), "utf8"));
    const p = esDict(d) ? d.preferidas : null;
    if (!esDict(p)) return {};
    return Object.fromEntries(Object.entries(p).filter(([k, v]) => k in PROVEEDORES_CUENTAS && typeof v === "string")) as Record<string, string>;
  } catch {
    return {};
  }
}

function opencodeBinCuentas(): string | null {
  const c = enPath("opencode");
  if (c) return c;
  const f = path.join(homeReal(), ".opencode", "bin", "opencode");
  return esEjecutable(f) ? f : null;
}

/** Las cuentas de bin/cuentas (`cargar()`): la de siempre de claude y google (y chatgpt / opencode si hay), más las agregadas. */
function listaCuentas(): Obj[] {
  if (E.REPARTO_CUENTAS_BIN && !existsSync(E.REPARTO_CUENTAS_BIN)) {
    return [
      { id: "claude", proveedor: "claude", motor: "claude", nombre: "Claude", dir: null, defecto: true },
      { id: "google", proveedor: "google", motor: "agy", nombre: "Google AI Pro", dir: null, defecto: true },
    ];
  }
  const ent = leerCuentasArchivo();
  const porId = new Map<string, Obj>();
  for (const c of ent) if (!porId.has(c.id)) porId.set(c.id, c);
  const out: Obj[] = [];
  const provs = ["claude", "google"];
  // ChatGPT entra si hay una cuenta agregada o si `codex` está instalado con login (como opencode): sin esto, con varias cuentas, Codex no se repartía.
  if (ent.some((c) => c.proveedor === "chatgpt") || codexDisponible()) provs.push("chatgpt");
  if (opencodeBinCuentas() || ent.some((c) => c.proveedor === "opencode")) provs.push("opencode");
  if (grokDisponible()) provs.push("grok");
  for (const p of provs) {
    const r = porId.get(p);
    out.push({ id: p, proveedor: p, motor: PROVEEDORES_CUENTAS[p]![1], nombre: get(r, "nombre") || PROVEEDORES_CUENTAS[p]![0], dir: null, defecto: true });
  }
  for (const c of ent) {
    if (c.id in PROVEEDORES_CUENTAS || c.proveedor === "grok" || c !== porId.get(c.id)) continue;
    const d = expandir(c.dir || path.join(path.dirname(path.resolve(rutaCuentas())), "cuentas", c.id));
    const cu: Obj = { id: c.id, proveedor: c.proveedor, motor: PROVEEDORES_CUENTAS[c.proveedor]![1], nombre: c.nombre || c.id, dir: path.resolve(d), defecto: false };
    if (c.proveedor === "opencode") cu.plan = PLANES_OPENCODE.includes(c.plan) ? c.plan : "gratis";
    out.push(cu);
  }
  const pref = leerPreferidasArchivo();
  const elegida: Record<string, string> = {};
  for (const p of Object.keys(pref)) if (out.some((x) => x.id === pref[p] && x.proveedor === p)) elegida[p] = pref[p]!;
  for (const c of out) c.preferida = c.id === (elegida[c.proveedor as string] ?? c.proveedor);
  return out;
}

/** `{proveedor: id}` de la cuenta que se usa primero (`cuentas preferir`; sin elegir, la de siempre). Las demás sólo van con --cuenta: reparto nunca pasa solo de una a otra, ni con el cupo agotado. */
function preferidas(): Record<string, string> {
  const o: Record<string, string> = {};
  for (const c of listaCuentas()) if (verdad(c.preferida ?? c.defecto)) o[c.proveedor as string] = c.id as string;
  return o;
}

/** Saca de los candidatos las cuentas que no son la preferida de su proveedor (Claude y Google); sin la preferida entre los cupos vale la de siempre, y sin ella todo queda. */
function soloLaPreferida(cands: Obj[], cupos: Obj): Obj[] {
  const pref = preferidas();
  const subs = get(cupos, "suscripciones", []) as Obj[];
  return cands.filter((c) => {
    const p = get(c, "proveedor");
    if (p !== "claude" && p !== "google") return true;
    const ids = new Set(subs.filter((x) => provDe(x) === p).map((x) => cuentaDe(x)));
    const meta = ids.has(pref[p]) ? pref[p] : ids.has(p) ? p : null;
    return meta === null || get(c, "cuenta") === meta;
  });
}

/** El entorno para correr algo con esa cuenta (`env_de` de bin/cuentas); undefined = el de siempre. */
function envCuenta(c: Obj | null | undefined): NodeJS.ProcessEnv | undefined {
  if (!c || c.defecto) return undefined;
  const e: NodeJS.ProcessEnv = { ...E };
  if (c.proveedor === "claude") {
    for (const v of ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_BASE_URL"]) delete e[v];
    e.CLAUDE_CONFIG_DIR = c.dir;
  } else if (c.proveedor === "google") {
    e.HOME = c.dir;
    e.DBUS_SESSION_BUS_ADDRESS = DBUS_ROTO;
  } else if (c.proveedor === "opencode") {
    e.XDG_DATA_HOME = path.join(c.dir, "data");
    e.XDG_STATE_HOME = path.join(c.dir, "state");
    e.TRAMA_OPENCODE_CUENTA = c.id;
    e.TRAMA_OPENCODE_PLAN = c.plan || "gratis";
  } else {
    delete e.OPENAI_API_KEY;
    e.CODEX_HOME = c.dir;
  }
  return e;
}

const PROVEEDORES = ["claude", "google", "chatgpt", "grok"];
/** Proveedor de una suscripción de --cupos. */
const provDe = (s: Obj) => get(s, "proveedor") || get(s, "id");
const cuentaDe = (s: Obj) => get(s, "cuenta") || get(s, "id") || provDe(s);
/** Sufijo de las claves de grupo: nada para la cuenta de siempre. */
const suf = (cuenta: unknown) => (!cuenta || PROVEEDORES.includes(cuenta as string) || cuenta === "openai" || cuenta === "opencode" ? "" : "@" + cuenta);

// --- configuración -----------------------------------------------------------------------------------
function rutaModelos(): string {
  return E.TRAMA_MODELOS || path.join(configTrama(E, home()), "modelos.json");
}

const TOPES_USO_PROVEEDORES = ["google", "openai"];

/** Una entrada de `topes_uso`: `google`, `openai` o `google:<grupo>` → entero de 1 a 100 (`float` = el número era float en el JSON). */
function topeUsoValido(k: unknown, v: unknown, float: boolean): boolean {
  if (typeof k !== "string" || typeof v !== "number" || !Number.isInteger(v) || float || !(v >= 1 && v <= 100)) return false;
  const kk = k.trim().toLowerCase();
  return TOPES_USO_PROVEEDORES.includes(kk) || (kk.startsWith("google:") && kk.length > 7);
}

function invalido(j: Obj): string | null {
  const num = (v: unknown) => typeof v === "number" && v >= 0 && v < 1;
  const dump = (k: string) => jsonPy(j[k], { ascii: true, float: esFloat(j, k) });
  const r = get(j, "reserva");
  if (r !== null && !num(r) && !(esDict(r) && Object.keys(r).length && Object.keys(r).every((k) => k === "5h" || k === "7d") && Object.values(r).every(num)))
    return `reserva ${dump("reserva")} (un número de 0 a 1, {"5h":…,"7d":…} o null)`;
  if (get(j, "perfil") !== null && !(j.perfil in PERFILES)) return `perfil ${dump("perfil")} (equilibrado, ahorro, agresivo o rendimiento)`;
  const rl = get(j, "reserva_lider");
  if (rl !== null && !num(rl)) return `reserva_lider ${dump("reserva_lider")} (un número de 0 a 1 o null)`;
  const rl5 = get(j, "reserva_lider_5h");
  if (rl5 !== null && !num(rl5)) return `reserva_lider_5h ${dump("reserva_lider_5h")} (un número de 0 a 1 o null)`;
  const gl = get(j, "gasto_lider_por_hora");
  if (gl !== null && !num(gl)) return `gasto_lider_por_hora ${dump("gasto_lider_por_hora")} (la fracción de la semana por hora activa, de 0 a 1, o null)`;
  const tu = get(j, "topes_uso");
  if (tu !== null && !(esDict(tu) && Object.entries(tu).every(([k, v]) => topeUsoValido(k, v, esFloat(tu, k)))))
    return `topes_uso ${dump("topes_uso")} (un objeto google, openai o google:<grupo> → % usado de 1 a 100)`;
  const e = get(j, "excluir");
  if (e !== null && !(Array.isArray(e) && e.every((x) => typeof x === "string" && x.trim()))) return `excluir ${dump("excluir")} (una lista de ids o familias)`;
  const ep = get(j, "efforts_permitidos");
  if (ep !== null && !(esDict(ep) && Object.entries(ep).every(([k, v]) => k.trim() && Array.isArray(v) && v.every((x) => EFFORTS_AA.includes(x)))))
    return `efforts_permitidos ${dump("efforts_permitidos")} (un objeto familia o id → lista de low, medium, high, xhigh, max)`;
  if ("permitir_max" in j && typeof j.permitir_max !== "boolean") return `permitir_max ${dump("permitir_max")} (true o false)`;
  const u = get(j, "uso_por_modelo");
  if (u !== null && !(esDict(u) && Object.entries(u).every(([k, v]) => k.trim() && USOS.includes(v as string)))) return `uso_por_modelo ${dump("uso_por_modelo")} (un objeto modelo → libre, poco_importante o solo_final)`;
  for (const k of ["tipos_poco_importantes", "tipos_finales"]) {
    const t = get(j, k);
    if (t !== null && !(Array.isArray(t) && t.every((x) => typeof x === "string" && x.trim()))) return `${k} ${dump(k)} (una lista de tipos)`;
  }
  if (get(j, "sin_cupo") !== null && !SIN_CUPO.includes(j.sin_cupo)) return `sin_cupo ${dump("sin_cupo")} (otro, esperar o fallar)`;
  return null;
}

/** Defaults mezclados con las claves de modelos.json. Inválido: una línea y defaults. */
function cargarConfigBase(): Obj {
  const calidad: Obj = {};
  for (const [k, v] of Object.entries(CALIDAD)) calidad[k] = viejaAAa(v);
  const cfg: Obj = {
    calidad_usuario: new Set<string>(),
    calidad, minimo_por_tipo: { ...MINIMO_POR_TIPO }, solo_en: { ...SOLO_EN },
    effort_por_tipo: { ...EFFORT_POR_TIPO }, costo: conFloat({ ...COSTO }, ...COSTO_FLOAT), reserva: RESERVA,
    reparto: "auto", grupos_hasta: { ...GRUPOS_HASTA }, hasta_pisado: {}, workers: {}, locales: [],
    llena: LLENA, peso_urgencia: PESO_URGENCIA, peso_costo: PESO_COSTO, peso_carga: PESO_CARGA,
    preferido_por_tipo: { ...PREFERIDO_POR_TIPO },
    agy_min_libre_5h: AGY_MIN_LIBRE_5H, agy_min_libre_tipos: [...AGY_MIN_LIBRE_TIPOS],
    excluir: [], permitir_max: false, efforts_permitidos: {},
    uso_por_modelo: Object.entries(USO_POR_MODELO), tipos_poco_importantes: [...TIPOS_POCO_IMPORTANTES],
    tipos_finales: [...TIPOS_FINALES], sin_cupo: "otro", sin_cupo_de: "default",
    perfil: PERFIL_DEFECTO, reserva_lider: null, reserva_lider_5h: null, gasto_lider_por_hora: null, peso_ritmo: PESO_RITMO, peso_bono_ritmo: PESO_BONO_RITMO, peso_obediencia: PESO_OBEDIENCIA,
    opencode_plan: "gratis", topes_uso: {}, nvidia_modelos: [...NVIDIA_DEFECTO],
  };
  conFloat(cfg, "reserva_lider");
  const p = rutaModelos();
  if (!esArchivo(p)) return cfg;
  let j: Obj;
  try {
    j = leerJson(readFileSync(p, "utf8"));
    if (!esDict(j)) throw new Error("no es un objeto");
  } catch (e) {
    err(`${p} no se pudo leer (${textoError(e)}): uso los defaults`);
    return cfg;
  }
  const malo = invalido(j);
  if (malo) {
    err(`${p} no va (${malo}): uso los defaults`);
    return cfg;
  }
  for (const k of ["calidad", "minimo_por_tipo", "solo_en", "effort_por_tipo", "costo", "preferido_por_tipo"]) {
    if (esDict(j[k])) {
      for (const [kk, v] of Object.entries(j[k] as Obj)) {
        cfg[k][kk] = v;
        marcarSi(cfg[k], kk, esFloat(j[k], kk));
      }
    }
  }
  const nuevo = get(j, "calidad_unidades") === "aa";
  const cv = (v: unknown) => (nuevo ? v : esNum(v) ? viejaAAa(v) : v);
  if (esDict(j.calidad)) for (const [k, v] of Object.entries(j.calidad as Obj)) cfg.calidad[k] = cv(v);
  if (esDict(j.minimo_por_tipo)) for (const [k, v] of Object.entries(j.minimo_por_tipo as Obj)) cfg.minimo_por_tipo[k] = cv(v);
  if (esDict(j.calidad)) cfg.calidad_usuario = new Set(Object.keys(j.calidad));
  if (esDict(j.calidad_effort)) {
    const ce: Obj = {};
    for (const [k, d] of Object.entries(j.calidad_effort as Obj)) {
      if (!esDict(d)) continue;
      ce[k] = {};
      for (const [e, v] of Object.entries(d)) if (EFFORTS_AA.includes(e) && esNum(v)) ce[k][e] = cv(v);
    }
    cfg.calidad_effort_usuario = ce;
  }
  if (esNum(j.reserva) || esDict(j.reserva)) cfg.reserva = j.reserva;
  if (j.perfil in PERFILES && typeof j.perfil === "string") cfg.perfil = j.perfil;
  if (PLANES_OPENCODE.includes(j.opencode_plan)) cfg.opencode_plan = j.opencode_plan;
  // Sólo explícito: sin la clave, igual que el python.
  if (j[CLAVE_ENTRENAN] === true) cfg.sin_entrenar = true;
  if (Array.isArray(j.nvidia_modelos)) cfg.nvidia_modelos = j.nvidia_modelos.filter((m: unknown) => typeof m === "string" && /^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(m));
  if (esNum(j.reserva_lider)) {
    cfg.reserva_lider = j.reserva_lider;
    marcarSi(cfg, "reserva_lider", esFloat(j, "reserva_lider"));
  }
  if (esNum(j.reserva_lider_5h)) cfg.reserva_lider_5h = j.reserva_lider_5h;
  if (esNum(j.gasto_lider_por_hora)) cfg.gasto_lider_por_hora = j.gasto_lider_por_hora;
  if (esDict(j.topes_uso)) {
    cfg.topes_uso = {};
    for (const [k, v] of Object.entries(j.topes_uso as Obj)) if (topeUsoValido(k, v, esFloat(j.topes_uso, k))) cfg.topes_uso[k.trim().toLowerCase()] = v;
  }
  if (Array.isArray(j.excluir)) cfg.excluir = (j.excluir as string[]).filter((x) => x.trim()).map((x) => x.trim().toLowerCase());
  if (typeof j.permitir_max === "boolean") cfg.permitir_max = j.permitir_max;
  if (esDict(j.efforts_permitidos)) {
    cfg.efforts_permitidos = {};
    for (const [k, v] of Object.entries(j.efforts_permitidos as Obj)) cfg.efforts_permitidos[k.trim().toLowerCase()] = (v as string[]).filter((e) => EFFORTS_AA.includes(e));
  }
  if (esDict(j.uso_por_modelo)) cfg.uso_por_modelo = [...Object.entries(j.uso_por_modelo as Obj).map(([k, v]) => [k.trim().toLowerCase(), v]), ...cfg.uso_por_modelo];
  for (const k of ["tipos_poco_importantes", "tipos_finales"]) if (Array.isArray(j[k])) cfg[k] = (j[k] as string[]).map((x) => x.trim().toLowerCase());
  if (SIN_CUPO.includes(j.sin_cupo)) [cfg.sin_cupo, cfg.sin_cupo_de] = [j.sin_cupo, "sin_cupo"];
  else if (esDict(j.gemini) && ["claude", "esperar", "fallar"].includes(j.gemini.sin_claude)) {
    const v = j.gemini.sin_claude;
    [cfg.sin_cupo, cfg.sin_cupo_de] = [v === "claude" ? "otro" : v, "gemini.sin_claude"];
  }
  if (j.reparto === "auto" || j.reparto === "fijo") cfg.reparto = j.reparto;
  if (esDict(j.grupos_hasta)) {
    for (const [gid, h] of Object.entries(j.grupos_hasta as Obj)) if (h === null || typeof h === "string") cfg.grupos_hasta[gid] = cfg.hasta_pisado[gid] = h;
  }
  if (esDict(j.grupos)) {
    for (const [gid, g] of Object.entries(j.grupos as Obj)) if (esDict(g) && "hasta" in g) cfg.grupos_hasta[gid] = cfg.hasta_pisado[gid] = g.hasta;
  }
  if (esDict(j.workers)) cfg.workers = j.workers;
  if (Array.isArray(j.locales)) cfg.locales = j.locales.filter((x: unknown) => esDict(x) && verdad(x.id));
  for (const k of ["llena", "peso_urgencia", "peso_costo", "peso_carga", "agy_min_libre_5h", "peso_ritmo", "peso_bono_ritmo", "peso_obediencia"]) if (esNum(j[k])) cfg[k] = j[k];
  if (Array.isArray(j.agy_min_libre_tipos)) cfg.agy_min_libre_tipos = j.agy_min_libre_tipos.map((x: unknown) => pyStr(x));
  return cfg;
}

// --- Artificial Analysis (inteligencia medida) ------------------------------------------------------
const AA_PREFIJOS = /^(?:opencode|dsh|agy|codex|grok|ollama):/;
const AA_NIVELES: Obj = { minimal: "low", low: "low", medium: "medium", high: "high", xhigh: "xhigh", max: "max" };
const AA_NIVELES_SUFIJO = new Set(Object.keys(AA_NIVELES).filter((k) => k !== "max"));
const AA_CALIFICADORES = new Set(["reasoning", "thinking", "adaptive", "effort", "non", "nonreasoning", "default", "fallback"]);
const EFFORT_TABLA = "high";
const EFFORTS_AA = ["low", "medium", "high", "xhigh", "max"];
const AA_NIVEL_DEFECTO = "high";
const AA_CON_NIVEL_DEFECTO = /claude|gpt|codex|gemini|(?<![a-z])o\d/;
const AA_PRIORIDAD: Obj = { explicito: 3, defecto: 2, sin_razonar: 1, pelado: 0 };
const esNivel = (t: string) => Object.prototype.hasOwnProperty.call(AA_NIVELES, t);

function aaPelar(toks0: string[]): string[] {
  const toks = [...toks0];
  while (toks.length > 1) {
    const t = toks[toks.length - 1]!;
    if (t === "effort") {
      toks.pop();
      if (toks.length > 1 && esNivel(toks[toks.length - 1]!)) toks.pop();
    } else if (AA_CALIFICADORES.has(t) || AA_NIVELES_SUFIJO.has(t)) toks.pop();
    else break;
  }
  return toks;
}

export function aaTokens(nombre: unknown): string[] {
  let s = pyStr(nombre || "").trim().toLowerCase();
  s = s.replace(/\([^)]*\)/g, " ");
  while (AA_PREFIJOS.test(s)) s = s.replace(AA_PREFIJOS, "");
  s = s.split("/").pop()!;
  s = s.replace(/\bx[- ]high\b/g, "xhigh");
  s = s.replace(/\bextra[- ]high\b/g, "xhigh");
  s = s.replace(/\bno[- ]?(?:thinking|reasoning)\b/g, "nonreasoning");
  let toks = s.split(/[^a-z0-9.]+/).map((t) => t.replace(/^\.+|\.+$/g, ""));
  toks = toks.filter((t) => t && t !== "free" && !/^20\d{6}$/.test(t));
  const out: string[] = [];
  for (const t of toks) {
    if (out.length && /^\d{1,2}$/.test(t) && /^(?:[a-z]{1,8})?\d{1,2}$/.test(out[out.length - 1]!)) out[out.length - 1] = `${out[out.length - 1]}.${t}`;
    else out.push(t);
  }
  return aaPelar(out);
}

const _num = (v: unknown): number | null => (typeof v === "number" && v === v ? v : null);
const aaPuntajeM = (m: Obj): [number, string] | null => {
  const i = _num(m.intelligence);
  return i !== null ? [i, "int"] : null;
};

function _aaTexto(s: unknown): string {
  let t = pyStr(s || "").toLowerCase();
  t = t.replace(/\bx[- ]high\b/g, "xhigh");
  return t.replace(/\bextra[- ]high\b/g, "xhigh");
}

function aaEsfuerzoInfo(m: Obj): [string | null, string] {
  const campos = [_aaTexto(m.name), _aaTexto(m.slug)];
  const sin = campos.some((c) => /non[- ]?(?:reasoning|thinking)|no[- ]?(?:reasoning|thinking)/.test(c));
  let nivel: string | null = null;
  for (const c of campos) {
    for (const par of [...c.matchAll(/\(([^)]*)\)/g)].map((x) => x[1]!)) {
      nivel = par.split(/[^a-z0-9]+/).filter(esNivel).map((t) => AA_NIVELES[t])[0] ?? null;
      if (nivel) break;
    }
    if (nivel) break;
  }
  if (nivel === null) {
    for (const c of campos) {
      const mo = /\b(minimal|low|medium|high|xhigh|max)[ -]+(?:reasoning[ -]+)?effort\b/.exec(c) || /\beffort[ :=-]+(minimal|low|medium|high|xhigh|max)\b/.exec(c);
      if (mo) {
        nivel = AA_NIVELES[mo[1]!];
        break;
      }
    }
  }
  if (nivel === null) {
    for (const c of campos) {
      const toks = c.replace(/\([^)]*\)/g, " ").split(/[^a-z0-9]+/).filter(Boolean);
      let i = toks.length;
      while (i > 1 && (AA_CALIFICADORES.has(toks[i - 1]!) || AA_NIVELES_SUFIJO.has(toks[i - 1]!))) {
        if (nivel === null && AA_NIVELES_SUFIJO.has(toks[i - 1]!)) nivel = AA_NIVELES[toks[i - 1]!];
        i -= 1;
      }
      if (nivel) break;
    }
  }
  if (nivel) return [nivel, sin ? "sin_razonar" : "explicito"];
  if (sin) return [null, "sin_razonar"];
  if (/reasoning|thinking|adaptive/.test(campos.join(" "))) return [AA_NIVEL_DEFECTO, "defecto"];
  return [null, "pelado"];
}

type EntradaAA = Record<string, [number, string, string, boolean?]>;
type EfAA = Record<string, [number, number, Obj]>;
type IndiceAA = { fecha: string | null; foto: boolean; indice?: number | null; exacto: Map<string, EntradaAA>; conjunto: Map<string, EntradaAA>; ex_ef: Map<string, EfAA>; co_ef: Map<string, EfAA>; suplemento: Obj | null };
const claveConjunto = (tk: string[]) => [...new Set(tk)].sort().join(" ");

/** Resuelve esfuerzo y tokens (nombre + slug) de una entrada de AA, igual para el cruce API/suplemento y el índice. */
function aaResolverEntrada(m: Obj, bases: Set<string>): [string | null, string, string[][]] {
  const tks: string[][] = [aaTokens(m.name), aaTokens(m.slug)];
  let [nivel, tipo] = aaEsfuerzoInfo(m);
  if (nivel === null && tipo !== "sin_razonar" && tks[0]!.slice(-1)[0] !== "max" && tks[1]!.length > 2 && tks[1]![tks[1]!.length - 1] === "max" && bases.has(aaPelar(tks[1]!.slice(0, -1)).join(" "))) {
    [nivel, tipo] = ["max", "explicito"];
    tks[1] = aaPelar(tks[1]!.slice(0, -1));
  }
  if (nivel === null && tipo === "pelado" && AA_CON_NIVEL_DEFECTO.test((pyStr(m.name || "") + " " + pyStr(m.slug || "")).toLowerCase())) nivel = AA_NIVEL_DEFECTO;
  return [nivel, tipo, tks];
}

function aaClavesCruce(m: Obj, bases: Set<string>): string[] {
  const [nivel, , tks] = aaResolverEntrada(m, bases);
  const out: string[] = [];
  for (const tk of tks) {
    if (!tk.length) continue;
    out.push(`ex:${tk.join(" ")}\0${nivel}`, `co:${claveConjunto(tk)}\0${nivel}`);
  }
  return out;
}

function aaIndice(modelos: Obj[]): [Map<string, EntradaAA>, Map<string, EntradaAA>, Map<string, EfAA>, Map<string, EfAA>] {
  const ents: [Obj, [number, string]][] = [];
  for (const m of modelos) {
    const pm = aaPuntajeM(m);
    if (pm === null) continue;
    ents.push([m, pm]);
  }
  const bases = new Set<string>();
  for (const [m] of ents) for (const tk of [aaTokens(m.name), aaTokens(m.slug)]) if (tk.length) bases.add(tk.join(" "));
  const exacto = new Map<string, EntradaAA>();
  const conjunto = new Map<string, EntradaAA>();
  const exEf = new Map<string, EfAA>();
  const coEf = new Map<string, EfAA>();
  for (const [m, [p, met]] of ents) {
    const [nivel, tipo, tks] = aaResolverEntrada(m, bases);
    const prio = AA_PRIORIDAD[tipo] as number;
    const esSupl = verdad(m._suplemento);
    const extra: Obj = {};
    for (const k of ["coding", "agentic", "cost", "tokens", "time"]) if (_num(m[k]) !== null) extra[k] = _num(m[k]);
    extra.intel = p;
    if (esSupl) {
      extra.suplemento = true;
      if (verdad(m.aproximado)) extra.aproximado = true;
    }
    for (const tk of tks) {
      if (!tk.length) continue;
      for (const [d, de, k] of [[exacto, exEf, tk.join(" ")], [conjunto, coEf, claveConjunto(tk)]] as [Map<string, EntradaAA>, Map<string, EfAA>, string][]) {
        let e = d.get(k);
        if (!e) d.set(k, (e = {}));
        const antE = e[met];
        // La API siempre le gana al suplemento (aunque el suplemento traiga una cifra más alta de una escala vieja).
        const ganaE = !antE || (Boolean(antE[3]) && !esSupl) || (Boolean(antE[3]) === esSupl && p > antE[0]);
        if (ganaE) e[met] = [p, m.name || m.slug, m.slug || "", esSupl];
        if (nivel && EFFORTS_AA.includes(nivel)) {
          let ef = de.get(k);
          if (!ef) de.set(k, (ef = {}));
          const ant = ef[nivel];
          const antSupl = Boolean(ant?.[2]?.suplemento);
          const ganaEf = !ant || (antSupl && !esSupl) || (antSupl === esSupl && (prio > ant[0] || (prio === ant[0] && p > ant[1])));
          if (ganaEf) ef[nivel] = [prio, p, extra];
        }
      }
    }
  }
  return [exacto, conjunto, exEf, coEf];
}

/** El Grok medido más parecido hacia abajo (la versión anterior más cercana de la misma línea): uno más nuevo le inventaría calidad. */
function grokAnterior(aa: IndiceAA, mid: string): string | null {
  const [, ver, linea] = /^grok:grok-(\d+(?:[.-]\d+)?)((?:-[a-z]+)*)$/i.exec(mid) ?? [];
  if (!ver) return null;
  const previas: string[] = [];
  for (const k of aa.exacto.keys()) {
    const m = /^grok (\d+(?:\.\d+)?)((?: [a-z]+)*)$/.exec(k);
    if (!m || m[2]!.replaceAll(" ", "-") !== (linea ?? "").toLowerCase() || compararVersionGrok(m[1]!, ver) >= 0) continue;
    const id = `grok:grok-${m[1]}${m[2]!.replaceAll(" ", "-")}`;
    if (aaEntradaPropia(aa, id)[0]?.int) previas.push(id);
  }
  return previas.sort((a, b) => compararVersionGrok(b.slice(5), a.slice(5)))[0] ?? null;
}

/** El Claude anterior de la familia del que `mid` hereda calidad y costo cuando AA todavía no lo mide; `null` si tiene dato propio. */
function aaHeredado(aa: IndiceAA | null, mid: string): string | null {
  if (!aa || aaEntradaPropia(aa, mid)[0]?.int) return null;
  if (mid.startsWith("grok:")) return grokAnterior(aa, mid);
  return anterioresClaude(mid).find((x) => aaEntradaPropia(aa, x)[0]?.int) ?? null;
}

function aaEntrada(aa: IndiceAA | null, mid: string): [EntradaAA | null, ["ex" | "co", string] | null] {
  return aaEntradaPropia(aa, aaHeredado(aa, mid) ?? mid);
}

function aaEntradaPropia(aa: IndiceAA | null, mid: string): [EntradaAA | null, ["ex" | "co", string] | null] {
  const tk = aaTokens(mid);
  if (!aa || !tk.length) return [null, null];
  const k1 = tk.join(" ");
  if (aa.exacto.has(k1)) return [aa.exacto.get(k1)!, ["ex", k1]];
  const k2 = claveConjunto(tk);
  if (aa.conjunto.has(k2)) return [aa.conjunto.get(k2)!, ["co", k2]];
  return [null, null];
}

function aaBuscar(aa: IndiceAA | null, mid: string): [number, string, string] | null {
  const [e] = aaEntrada(aa, mid);
  if (!e || !("int" in e)) return null;
  return [e.int![0], e.int![1], "int"];
}

function aaBuscarEfforts(aa: IndiceAA | null, mid: string): Obj {
  const [e, clave] = aaEntrada(aa, mid);
  if (!e || !clave) return {};
  const out: Obj = {};
  for (const [nivel, v] of Object.entries((clave[0] === "ex" ? aa!.ex_ef : aa!.co_ef).get(clave[1]) ?? {})) out[nivel] = v[1];
  return out;
}

function aaBuscarExtras(aa: IndiceAA | null, mid: string): Record<string, Obj> {
  const [e, clave] = aaEntrada(aa, mid);
  if (!e || !clave) return {};
  const out: Record<string, Obj> = {};
  for (const [nivel, v] of Object.entries((clave[0] === "ex" ? aa!.ex_ef : aa!.co_ef).get(clave[1]) ?? {})) out[nivel] = { ...v[2] };
  return out;
}

/** Un archivo de `datos/` que viaja con el motor: `env` lo cambia, "0" lo apaga. */
function aaDatosRuta(env: string | undefined, pieza: PiezaMotor): string | null {
  if (env === "0") return null;
  if (env) return env;
  const r = piezaMotor(pieza);
  return esArchivo(r) ? r : null;
}
const aaSuplementoRuta = () => aaDatosRuta(E.REPARTO_AA_SUPLEMENTO, "datos/aa-suplemento.json");

/**
 * La foto de la caché de Artificial Analysis (`datos/aa-foto.json`, la saca `app/scripts/aa-foto.mjs`): vale cuando no hay caché propia
 * (sin API key). Con REPARTO_AA puesto (una caché fija o "0") no se mira, salvo que REPARTO_AA_FOTO la nombre: así los tests que fijan
 * la caché no se mezclan con la del repo. REPARTO_AA_FOTO=0 la apaga.
 */
function aaFoto(): { fecha: string | null; indice: number | null; modelos: Obj[] } | null {
  if (E.REPARTO_AA && !E.REPARTO_AA_FOTO) return null;
  const ruta = aaDatosRuta(E.REPARTO_AA_FOTO, "datos/aa-foto.json");
  if (!ruta) return null;
  try {
    const j = leerJson(readFileSync(ruta, "utf8"));
    const modelos = (j.modelos as unknown[]).filter(esDict);
    return modelos.length ? { fecha: pyStr(j.fecha || "").slice(0, 10) || null, indice: _num(j.indice), modelos } : null;
  } catch {
    return null;
  }
}

function aaSuplemento(): [string | null, string | null, number | null, Obj[]] {
  const ruta = aaSuplementoRuta();
  if (!ruta) return [null, null, null, []];
  try {
    const j = leerJson(readFileSync(ruta, "utf8"));
    const ms = (j.modelos as unknown[]).filter((m): m is Obj => esDict(m) && aaPuntajeM(m) !== null).map((m) => ({ ...m, _suplemento: true }));
    return [pyStr(j.fecha || "").slice(0, 10) || null, pyStr(j.fuente || "") || null, _num(j.indice), ms];
  } catch {
    return [null, null, null, []];
  }
}

function aaCargar(): IndiceAA | null {
  const ruta = E.REPARTO_AA || path.join(stateDir(), "aa-modelos.json");
  if (ruta === "0") return null;
  let fecha: string | null;
  let indiceApi: number | null = null;
  let modelos: Obj[];
  let deFoto = false;
  try {
    const j = leerJson(readFileSync(ruta, "utf8"));
    modelos = (j.modelos as unknown[]).filter(esDict);
    fecha = pyStr(j.fetched || "").slice(0, 10) || null;
    indiceApi = _num(j.indice);
  } catch {
    const foto = aaFoto();
    if (!foto) return null;
    modelos = foto.modelos;
    fecha = foto.fecha;
    indiceApi = foto.indice;
    deFoto = true;
  }
  const [fechaS, fuenteS, indiceSupl, supl] = aaSuplemento();
  if (supl.length) {
    const bases = new Set<string>();
    for (const m of [...modelos, ...supl]) for (const tk of [aaTokens(m.name), aaTokens(m.slug)]) if (tk.length) bases.add(tk.join(" "));
    const api = new Map<string, Obj>();
    for (const m of modelos) {
      if (!aaPuntajeM(m)) continue;
      for (const k of aaClavesCruce(m, bases)) if (!api.has(k)) api.set(k, m);
    }
    for (const m of supl) {
      const mIndice = _num(m.indice) ?? indiceSupl;
      // Si la API trae la versión del índice (5.1…) y el suplemento es de otra (o no la declara), no se mezclan escalas sin avisar:
      // los huecos del suplemento se marcan aproximados y sus costos (de corrida entera) no se copian a entradas de la API.
      const distintaEscala = indiceApi !== null && mIndice !== indiceApi;
      let a: Obj | undefined;
      for (const k of aaClavesCruce(m, bases)) {
        a = api.get(k);
        if (a) break;
      }
      if (a) {
        if (!distintaEscala) {
          for (const campo of ["cost", "tokens", "time"]) if (_num(a[campo]) === null && _num(m[campo]) !== null) a[campo] = m[campo];
        }
      } else {
        if (distintaEscala) {
          const { cost: _c, ...sinCosto } = m;
          modelos.push({ ...sinCosto, aproximado: true });
        } else modelos.push(m);
      }
    }
  }
  const [exacto, conjunto, exEf, coEf] = aaIndice(modelos);
  if (!exacto.size) return null;
  return { fecha, foto: deFoto, indice: indiceApi, exacto, conjunto, ex_ef: exEf, co_ef: coEf, suplemento: supl.length ? { fecha: fechaS, fuente: fuenteS } : null };
}

function aaCalidad(aa: IndiceAA | null, mid: string): [number, string] | null {
  const r = aaBuscar(aa, mid);
  if (!r) return null;
  return [_n(Math.max(0.0, r[0])), r[1]];
}

type Rel = (m: string, e: string) => number | null;
type MapaEf = Record<string, number>;
const relDe = (m: unknown): Rel | null => (m ? (m as { rel?: Rel }).rel : null) ?? null;
/** Un {esfuerzo: calidad} con `rel` (no enumerable: no sale en el JSON). */
function mapaEf(o: MapaEf, rel: Rel | null): MapaEf {
  Object.defineProperty(o, "rel", { value: rel, enumerable: false, writable: true, configurable: true });
  return o;
}

function aaCalidadEfforts(aa: IndiceAA | null, mid: string): MapaEf {
  if (!aa) return {};
  const out: MapaEf = {};
  for (const [e, p] of Object.entries(aaBuscarEfforts(aa, mid))) if (EFFORTS_AA.includes(e)) out[e] = _n(Math.max(0.0, p));
  let tope: number | null = null;
  for (const e of [...EFFORTS_AA].reverse()) {
    if (e in out) tope = out[e] = tope === null ? out[e]! : Math.min(out[e]!, tope);
  }
  // lo heredado se interpola como el anterior: con la pendiente de SU generación
  return mapaEf(out, aaPendiente(aa, aaHeredado(aa, mid) ?? mid));
}

function _curvaLlena(v: Obj): Obj {
  const out: Obj = { ...v };
  const ids = Object.keys(v).map((e) => EFFORTS_AA.indexOf(e)).sort((a, b) => a - b);
  for (let i = ids[0]!; i <= ids[ids.length - 1]!; i++) {
    const e = EFFORTS_AA[i]!;
    if (!(e in out)) {
      const a = Math.max(...ids.filter((j) => j < i));
      const b = Math.min(...ids.filter((j) => j > i));
      out[e] = v[EFFORTS_AA[a]!] + ((v[EFFORTS_AA[b]!] - v[EFFORTS_AA[a]!]) * (i - a)) / (b - a);
    }
  }
  return out;
}

function aaPendiente(aa: IndiceAA | null, mid: string): Rel | null {
  if (!aa) return null;
  const tk = aaTokens(mid);
  if (!tk.length) return null;
  const propio = tk.join(" ");
  const genDe = (t: string[]) => (t.length > 1 && /^v?\d+(?:\.\d+)?$/.test(t[t.length - 1]!) ? t[t.length - 1]! : null);
  const curvas: [string, string | null, Obj][] = [];
  for (const [k, ef] of aa.ex_ef) {
    if (k === propio || Object.keys(ef).length < 2) continue;
    const t = k.split(" ");
    const v: Obj = {};
    for (const [e, x] of Object.entries(ef)) v[e] = x[1];
    curvas.push([t[0]!, genDe(t), _curvaLlena(v)]);
  }
  return (m: string, e: string) => {
    const filtros = [(c: (typeof curvas)[0]) => c[0] === tk[0] && genDe(tk) !== null && c[1] === genDe(tk), (c: (typeof curvas)[0]) => c[0] === tk[0], () => true];
    for (const filtro of filtros) {
      const rs = curvas.filter((c) => filtro(c) && e in c[2] && m in c[2] && c[2][m] > 0).map((c) => c[2][e] / c[2][m]);
      if (rs.length) return sumaPy(rs) / rs.length;
    }
    return null;
  };
}

function calidadEnEffort(mapa: MapaEf | null | undefined, effort: unknown, base: number): number {
  if (!mapa || !Object.keys(mapa).length || !EFFORTS_AA.includes(effort as string)) return base;
  const ef = effort as string;
  if (ef in mapa) return mapa[ef]!;
  const i = EFFORTS_AA.indexOf(ef);
  const ant: [number, number][] = [];
  const sig: [number, number][] = [];
  for (const [e, v] of Object.entries(mapa)) {
    if (!EFFORTS_AA.includes(e)) continue;
    const j = EFFORTS_AA.indexOf(e);
    if (j < i) ant.push([j, v]);
    if (j > i) sig.push([j, v]);
  }
  const maxT = (xs: [number, number][]) => xs.reduce((a, b) => (b[0] > a[0] || (b[0] === a[0] && b[1] > a[1]) ? b : a));
  const minT = (xs: [number, number][]) => xs.reduce((a, b) => (b[0] < a[0] || (b[0] === a[0] && b[1] < a[1]) ? b : a));
  if (ant.length && sig.length) {
    const [i0, v0] = maxT(ant);
    const [i1, v1] = minT(sig);
    return _n(v0 + ((v1 - v0) * (i - i0)) / (i1 - i0));
  }
  const cerca = ant.length ? maxT(ant) : sig.length ? minT(sig) : null;
  if (cerca === null) return base;
  const rel = relDe(mapa);
  const r = rel ? rel(EFFORTS_AA[cerca[0]]!, ef) : null;
  if (r === null) return cerca[1];
  const v = cerca[1] * r;
  return _n(i > cerca[0] ? Math.max(v, cerca[1]) : Math.min(v, cerca[1]));
}

function cargarConfig(): Obj {
  const cfg = cargarConfigBase();
  const aa = (cfg.aa = aaCargar());
  cfg.origen = {};
  for (const k of Object.keys(cfg.calidad)) cfg.origen[k] = cfg.calidad_usuario.has(k) ? "usuario" : "defecto";
  cfg.calidad_effort_usuario ??= {};
  cfg.calidad_ef = {};
  cfg.calidad_modelo = {};
  cfg.origen_modelo = {};
  cfg.calidad_ef_modelo = {};
  if (aa) {
    for (const [base, fam] of familiasTodas()) {
      const r = aaCalidad(aa, base);
      if (!r) continue;
      cfg.calidad_modelo[base] = r[0];
      cfg.origen_modelo[base] = "artificial-analysis";
      cfg.calidad_ef_modelo[base] = aaCalidadEfforts(aa, base);
      if (fam === "grok") continue; // un Grok sin medir no toma la calidad de la familia: podría ser la de uno más nuevo (`grokAnterior`)
      if (!cfg.calidad_usuario.has(fam) && cfg.origen[fam] !== "artificial-analysis") {
        cfg.calidad[fam] = r[0];
        cfg.origen[fam] = "artificial-analysis";
        cfg.calidad_ef[fam] = cfg.calidad_ef_modelo[base];
      }
    }
  }
  return cfg;
}

/** Los ids base que ninguna fuente de Artificial Analysis (caché, foto del repo o suplemento) trae: quedarían con la calidad de fábrica sin que nadie se entere (lo controla `tests/reparto-familias-aa.test.ts`). */
export function familiasSinFilaAA(): string[] {
  const aa = aaCargar();
  return familiasRespaldoAA().filter(([base]) => !aaCalidad(aa, base) && !HEREDAN_CALIDAD_DE_FAMILIA.includes(base)).map(([base]) => base);
}
/** Todos los modelos de respaldo tienen fila de Artificial Analysis en la foto 5.1 o el suplemento. */
const HEREDAN_CALIDAD_DE_FAMILIA: string[] = [];

function mapaEfforts(cfg: Obj, clave: string, mid: string | null = null): MapaEf {
  const usr: Obj = cfg.calidad_effort_usuario?.[clave] || {};
  let base: MapaEf;
  if (cfg.calidad_usuario?.has(clave) || (mid && clave === mid && calidadOrigen(cfg, mid)[1] === "usuario")) {
    base = {};
    for (const e of EFFORTS_AA) if (verdad(usr) && esNum(cfg.calidad[clave])) base[e] = cfg.calidad[clave];
  } else if (mid) base = aaCalidadEfforts(cfg.aa, mid);
  else base = cfg.calidad_ef?.[clave] ?? {};
  const out: MapaEf = { ...base, ...usr };
  return mapaEf(out, !verdad(usr) ? relDe(base) : null);
}

/** El tope de `topes_uso` (% usado) de ese grupo o su proveedor; null si no hay. */
function topeUsoDe(cfg: Obj, sus: string, gid: string | null): number | null {
  const p = sus === "google" ? get(cfg.topes_uso, `${sus}:${gid === null ? "None" : gid}`) : null;
  return p !== null ? p : get(cfg.topes_uso, sus);
}

function ventanaLlena(cfg: Obj, sus: string, gid: string | null, w: Obj): boolean {
  const p = topeUsoDe(cfg, sus, gid);
  if (p !== null) return pyRound(w.usado * 100, 6) >= p;
  return 1 - w.usado < cfg.llena;
}

function familiaDe(mid: unknown): string | null {
  const m = pyStr(mid || "").toLowerCase();
  for (const f of FAMILIAS_EXCLUIBLES) if (m.includes(f)) return f;
  if (m.startsWith("codex:")) return familiaCodexDeId(m) || null;
  if (m.startsWith("grok:")) return "grok";
  return null;
}

/** Lo que `pa` sabe que ahora no sirve (REPARTO_NO_DISPONIBLE, lista por comas con la sintaxis de `excluir`): el plugin de agy sin cargar, un Claude con el límite de la cuenta a la vista. */
export function noDisponibles(env: Record<string, string | undefined> = process.env): string[] {
  return (env.REPARTO_NO_DISPONIBLE ?? "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);
}

/** La regla de `excluir` que saca a ese id, o null. */
export function excluidoPor(mid: unknown, excl: string[] | null | undefined, fam: string | null = null, modeloEntero = true): string | null {
  const m = pyStr(mid || "").toLowerCase();
  return reglaDeExcluir(excl || [], m, fam || familiaDe(m) || "", modeloEntero);
}

function effortsDe(cfg: Obj, mid: string, fam: string | null = null): string[] | null {
  const ep = cfg.efforts_permitidos || {};
  const m = (mid || "").toLowerCase();
  const base = m.replace(/-(low|medium|high|xhigh|max)$/, "");
  for (const k of [m, base, fam]) if (k && k in ep) return ep[k];
  return null;
}

function effortPermitido(cfg: Obj, mid: string, fam: string | null, effort: string, disponibles: string[] = EFFORTS_AA): [string | null, string | null] {
  const perm = effortsDe(cfg, mid, fam);
  if (perm === null) return [effort, null];
  const ok = EFFORTS_AA.filter((e) => perm.includes(e) && disponibles.includes(e));
  if (!ok.length) return [null, `efforts_permitidos deja sin ningún effort a ${fam || mid}`];
  if (ok.includes(effort)) return [effort, null];
  const i = EFFORTS_AA.includes(effort) ? EFFORTS_AA.indexOf(effort) : EFFORTS_AA.indexOf("high");
  const arriba = ok.filter((e) => EFFORTS_AA.indexOf(e) > i);
  const nuevo = arriba.length ? arriba[0]! : ok[ok.length - 1]!;
  return [nuevo, `el effort ${effort} del tipo no está permitido en modelos.json (efforts_permitidos): uso ${nuevo}`];
}

function usoDe(mid: string, uso: [string, string][], fam: string | null = null): [string, string | null] {
  // Una regla de uso_por_modelo todavía puede apuntar a un id con esfuerzo.
  for (const [p, v] of uso || []) if (excluidoPor(mid, [p], fam, false)) return [v, p];
  return ["libre", null];
}

// --- tiempo ------------------------------------------------------------------------------------------
function ahora(): Date {
  const v = E.REPARTO_AHORA;
  if (v) return parseIso(v) || new Date();
  return new Date();
}

export function humano(horas: number | null): string {
  if (horas === null || horas === undefined) return "?";
  if (horas < 1) return `${Math.max(1, pyRound(horas * 60))} min`;
  const mins = pyRound(horas * 60);
  const resto = ((mins % 60) + 60) % 60;
  const ent = Math.floor(mins / 60);
  if (horas < 10) return resto ? `${ent} h ${resto} min` : `${ent} h`;
  if (horas < 48) return `${pyRound(horas)} h`;
  const h = pyRound(horas);
  return `${Math.floor(h / 24)} d ${h % 24} h`;
}

// --- cupos -------------------------------------------------------------------------------------------
function ventana(id: string, usado: unknown, vuelve: unknown): Obj {
  let u: number | null = null;
  if (usado !== null && usado !== undefined) u = Math.max(0.0, Math.min(1.0, pyRound(pyFloat(usado === true ? 1 : usado === false ? 0 : usado), 4)));
  const w: Obj = { id, usado: u, vuelve: vuelve ?? null };
  return u !== null ? conFloat(w, "usado") : w;
}

/** Windows: sin mayúsculas, con `\\` y sin barra final (el disco no distingue); no se resuelven enlaces. */
const claveWin = (p: string) => path.win32.normalize(p).replace(/[\\/]+$/, "").toLowerCase();

export function mismaCarpeta(a: unknown, b: string, plat: Plataforma = plataformaActual(), h: string = home()): boolean {
  try {
    if (typeof a !== "string") return false;
    const exp = (p: string) => (p === "~" ? h : p.startsWith("~/") || p.startsWith("~\\") ? path.join(h, p.slice(2)) : p);
    if (plat === "win32") return claveWin(exp(a)) === claveWin(exp(b));
    return realpath(exp(a)) === realpath(exp(b));
  } catch {
    return false;
  }
}

export function deLaCuenta(cfgdir: unknown, cuenta: Obj | null | undefined, plat: Plataforma = plataformaActual(), h: string = home()): boolean {
  if (!cuenta || cuenta.defecto) return !verdad(cfgdir) || mismaCarpeta(cfgdir, "~/.claude", plat, h);
  return verdad(cfgdir) && mismaCarpeta(cfgdir, cuenta.dir, plat, h);
}

const esNumPy = (v: unknown) => typeof v === "number" || typeof v === "boolean";

/** El límite semanal propio que corta a este modelo de Claude, si lo hay y sigue agotado (100 %) hasta una hora futura: `[nombre, vuelve]`. */
export function limiteDeModelo(modelos: unknown, mid: string, now: Date): [string, string | null] | null {
  if (!Array.isArray(modelos)) return null;
  const id = mid.toLowerCase();
  for (const m of modelos) {
    const fam = familiaDeLimite(get(m, "nombre", get(m, "id")));
    if (!fam || !id.includes(fam)) continue;
    for (const w of get(m, "ventanas", []) || []) {
      const usado = get(w, "usado");
      const vuelve = get(w, "vuelve");
      if (typeof usado !== "number" || usado < 1) continue;
      const t = parseIso(vuelve);
      if (t && t.getTime() <= now.getTime()) continue;
      return [pyStr(get(m, "nombre", get(m, "id"))), typeof vuelve === "string" ? vuelve : null];
    }
  }
  return null;
}

function cuposClaude(estado: string | undefined, now: Date, cuenta: Obj | null = null): Obj {
  const paState = estado || estadoPaPlat();
  const lecturas: Record<string, Vista[]> = { "5h": [], "7d": [] };
  const claves: Record<string, string> = { "5h": "five_hour", "7d": "seven_day" };
  const tsNow = now.getTime() / 1000;
  const DURA: Record<string, number> = { "5h": 5 * 3600, "7d": 7 * 86_400 };
  // De todas las lecturas se elige al final con la regla de la barra (`mejor`): la más nueva sola no vale, una terminal quieta reescribe lo viejo con la hora de ahora.
  const ofrecer = (wid: string, ts: any, pctv: unknown, reset: unknown, sinHora = false, oficial = false) => {
    if (!esNumPy(pctv)) return;
    // Recién reseteada, claude.ai no da la hora hasta que se use: si no contara, seguiría valiendo la lectura llena de antes del reset.
    if (sinHora && (reset === null || reset === undefined) && tsNow - Number(ts) < DURA[wid]!) {
      lecturas[wid]!.push({ ts: Number(ts), pct: Number(pctv), resets_at: null, ...(oficial ? { oficial: true as const } : {}) });
      return;
    }
    if (!esNumPy(reset) || Number(reset) <= tsNow) return;
    lecturas[wid]!.push({ ts: Number(ts), pct: Number(pctv), resets_at: Number(reset), ...(oficial ? { oficial: true as const } : {}) });
  };
  // Los límites semanales propios de un modelo (`por_modelo` de uso.json): la lectura más nueva de cada uno que siga vigente.
  const porModelo = new Map<string, [number, number, number | null]>();
  const ofrecerModelo = (nombre: unknown, ts: any, pctv: unknown, reset: unknown) => {
    if (typeof nombre !== "string" || !nombre.trim() || !esNumPy(pctv)) return;
    if (reset !== null && reset !== undefined && (!esNumPy(reset) || Number(reset) <= tsNow)) return;
    const r = reset === null || reset === undefined ? null : Number(reset);
    const m = porModelo.get(nombre.trim());
    if (m === undefined || ts > m[0]) porModelo.set(nombre.trim(), [ts, Number(pctv) / 100.0, r]);
  };
  const dirSl = path.join(paState, "statusline");
  let archivos: string[] = [];
  try {
    archivos = readdirSync(dirSl).filter((n) => n.endsWith(".json") && !n.startsWith(".")).map((n) => path.join(dirSl, n));
  } catch {
    archivos = [];
  }
  for (const f of archivos) {
    let d: unknown;
    try {
      d = leerJson(readFileSync(f, "utf8"));
    } catch {
      continue;
    }
    const rl = esDict(d) ? get(d, "rate_limits") : null;
    if (!esDict(rl) || !deLaCuenta(get(d, "config_dir"), cuenta)) continue;
    let ts: any = get(d, "ts");
    if (!verdad(ts)) {
      try {
        ts = mtime(f);
      } catch {
        continue;
      }
    }
    for (const [wid, k] of Object.entries(claves)) {
      const w = get(rl, k);
      if (esDict(w)) ofrecer(wid, ts, get(w, "used_percentage"), get(w, "resets_at"));
    }
  }
  const hist = path.join(paState, "statusline", "historial.jsonl");
  let filas: unknown[];
  try {
    filas = splitlines(readFileSync(hist, "utf8").replace(/\r\n?/g, "\n")).slice(-200).filter((x) => x.trim()).map((x) => leerJson(x));
  } catch {
    filas = [];
  }
  for (const r of filas) {
    if (esDict(r) && deLaCuenta(get(r, "config_dir"), cuenta)) {
      ofrecer("5h", get(r, "ts", 0), get(r, "h5"), get(r, "h5_reset"));
      ofrecer("7d", get(r, "ts", 0), get(r, "sem"), get(r, "sem_reset"));
    }
  }
  const usos = fuentesUso(paState, cuenta as { id: string; defecto?: boolean } | null, E, home());
  for (const f of usos) {
    let d: unknown;
    try {
      d = leerJson(readFileSync(f, "utf8"));
    } catch {
      continue;
    }
    if (!esDict(d)) continue;
    for (const [wid, k] of Object.entries(claves)) {
      const w = get(d, k);
      if (esDict(w)) {
        let ts: any = get(w, "ts");
        if (!verdad(ts)) ts = get(d, "ts");
        if (!verdad(ts)) ts = mtime(f);
        ofrecer(wid, ts, get(w, "pct"), get(w, "resets_at"), true, get(w, "oficial") === true);
      }
    }
    // Un uso.json viejo no trae `por_modelo`; uno con una forma rara no tapa las ventanas de arriba.
    const pm = get(d, "por_modelo");
    if (Array.isArray(pm)) {
      for (const w of pm) {
        if (!esDict(w)) continue;
        let ts: any = get(w, "ts");
        if (!verdad(ts)) ts = get(d, "ts");
        if (!verdad(ts)) ts = mtime(f);
        ofrecerModelo(get(w, "modelo"), ts, get(w, "pct"), get(w, "resets_at"));
      }
    }
  }
  const vent: Obj[] = [];
  const vistas: number[] = []; // cuándo se vio cada lectura elegida (ms)
  for (const wid of ["5h", "7d"]) {
    const m = mejor(lecturas[wid]!);
    const v = m ? ventana(wid, m.pct / 100.0, m.resets_at !== null ? iso(new Date(m.resets_at * 1000)) : null) : ventana(wid, null, null);
    vent.push(v);
    // Con la hora en que se vio esa ventana (no la de ahora): la misma lectura no se anota dos veces.
    if (!m) continue;
    vistas.push(m.ts * 1000);
    anotarLectura(m.ts, [{ clave: CLAUDE_OFICIAL + suf(get(cuenta, "id")), ventanas: [v] }]);
  }
  // Sin ningún límite por modelo el objeto queda como siempre (el JSON de `--cupos` no gana nada).
  const conSuHora = (o: Obj): Obj => (oculto(o, "_hora", vistas.length ? Math.min(...vistas) : null), o);
  const modelos = [...porModelo.entries()].map(([nombre, m]) => ({ id: familiaDeLimite(nombre) || nombre.toLowerCase(), nombre, ventanas: [ventana("7d", m[1], m[2] !== null ? iso(new Date(m[2] * 1000)) : null)] }));
  const extra = modelos.length ? { modelos } : {};
  const base: Obj = !cuenta
    ? { id: "claude", nombre: "Claude", ventanas: vent, ...extra }
    : { id: cuenta.id, nombre: cuenta.nombre, proveedor: "claude", cuenta: cuenta.id, ventanas: vent, ...extra };
  const regalo = regaloDeClave(CLAUDE_OFICIAL + suf(get(cuenta, "id")), now);
  if (regalo) base.regalo = regalo; // sólo si existe: sin regalo el JSON queda byte a byte como siempre
  return conSuHora(base);
}

function ttlCache(j: unknown): number {
  const v = E.REPARTO_CACHE_S;
  if (v) return pyFloat(v);
  try {
    for (const g of (j as Obj).command.data.groups) {
      for (const b of get(g, "buckets", [])) {
        const rf = get(b, "remaining_fraction");
        const w = get(b, "window");
        if ((w === "5h" || w === "weekly") && esNumPy(rf) && Number(rf) < 0.5) return CACHE_CORTA_S;
      }
    }
  } catch {
    /* sin dato */
  }
  return CACHE_S;
}

// --- agy sin sesión: nunca un navegador, un aviso y una pausa ------------------------------------------
// (mismo diseño que `agy_pausado`/`agy_fallo` de motor/bin/reparto.) Con la sesión vencida cada `agy -p /quota` abría el login de Google en
// el navegador: la primera lectura que falla deja <state>/agy-sin-sesion[@cuenta].json con una pausa (REPARTO_AGY_PAUSA_S, 600 s) en que no se
// llama a agy (sin dato o la caché) y se avisa UNA vez (stderr + un item del tablero con clave fija; REPARTO_AVISAR=0 lo apaga); una lectura
// buena borra la marca y rearma el aviso.
const AGY_PAUSA_S = 600;
const marcaAgy = (state: string, cuenta: Obj | null) => path.join(state, `agy-sin-sesion${suf(get(cuenta, "id"))}.json`);

function agyPausado(state: string, cuenta: Obj | null): boolean {
  try {
    return ahoraS() < Number(leerJson(readFileSync(marcaAgy(state, cuenta), "utf8")).hasta);
  } catch {
    return false;
  }
}

function agyOk(state: string, cuenta: Obj | null): void {
  try {
    unlinkSync(marcaAgy(state, cuenta));
  } catch {
    /* no había marca */
  }
}

function agyFallo(state: string, cuenta: Obj | null): void {
  const ruta = marcaAgy(state, cuenta);
  let avisado = false;
  try {
    avisado = verdad(leerJson(readFileSync(ruta, "utf8")).avisado);
  } catch {
    /* primera vez */
  }
  const pausa = pyFloat(E.REPARTO_AGY_PAUSA_S ?? AGY_PAUSA_S);
  try {
    mkdirSync(state, { recursive: true });
    writeFileSync(ruta, JSON.stringify({ hasta: ahoraS() + pausa, avisado: true }));
  } catch {
    /* sin marca */
  }
  if (avisado) return;
  const nombre = pyStr(get(cuenta, "nombre") || "Google");
  err(`agy no contestó (¿sesión de ${nombre} vencida?): sin dato de agy por ${Math.round(pausa / 60)} min; si hace falta, iniciá sesión de nuevo con \`agy\``);
  if (E.REPARTO_AVISAR === "0") return;
  const { ejecutable, argv, extra } = armarComando("tablero", [
    "agregar", "agy sin sesión: volvé a iniciar sesión de Google en agy", "--clave", "agy-sin-sesion" + suf(get(cuenta, "id")), "--origen", "reparto",
    "--detalle", `reparto no pudo leer agy (cupo y modelos de ${nombre}). Para volver a usarlo, abrí \`agy\` en una terminal e iniciá sesión; mientras tanto reparto no lo llama ni abre el navegador.`,
  ]);
  try {
    spawnSync(ejecutable, argv, { stdio: "ignore", timeout: 15_000, env: E, windowsHide: true, ...extra });
  } catch {
    /* sin tablero */
  }
}

const ARGS_QUOTA = ["-p", "/quota", "--output-format", "json"];
const CACHE_RESPALDO_S = 900; // si agy no contesta a tiempo, vale una lectura de hasta 15 min (REPARTO_CACHE_RESPALDO_S) antes que "sin dato"

/** Si algún bucket de una lectura de `/quota` tenía su reinicio entre cuando se leyó (`leido`, segundos) y `now`: esa lectura ya no vale como actual. */
function cruzoReinicio(j: unknown, leido: number, now: Date): boolean {
  try {
    for (const g of get(get(get(j as Obj, "command", {}), "data", {}), "groups", [])) {
      for (const b of get(g, "buckets", [])) {
        const r = parseIso(get(b, "reset_time"));
        if (r && r.getTime() > leido * 1000 && r.getTime() <= now.getTime()) return true;
      }
    }
  } catch {
    /* sin dato */
  }
  return false;
}

/** La caché de `agy /quota` de la cuenta: `fresca` si todavía vale (ttlCache), `respaldo` si venció hace poco (sirve si agy no contesta). */
function cacheQuota(state: string, cuenta: Obj | null, now: Date): { fresca: Obj | null; respaldo: Obj | null } {
  try {
    const c = leerJson(readFileSync(path.join(state, `quota${suf(get(cuenta, "id"))}.json`), "utf8"));
    if (!verdad(c.json)) return { fresca: null, respaldo: null };
    const edad = ahoraS() - c.leido;
    if (edad <= ttlCache(c.json) && !cruzoReinicio(c.json, c.leido, now)) return { fresca: conHora(c.json, c.leido), respaldo: null };
    return { fresca: null, respaldo: edad <= pyFloat(E.REPARTO_CACHE_RESPALDO_S ?? CACHE_RESPALDO_S) ? conHora(c.json, c.leido) : null };
  } catch {
    return { fresca: null, respaldo: null };
  }
}

/** `reparto --resumen --corto` (el hook de arranque): nunca llama a agy; sólo la caché, con su edad si venció (ver textoResumenCorto). */
let soloCaché = false;
const EDAD_CUPO: { min: number | null; vencida: boolean } = { min: null, vencida: false };

// --- lo que gasta cada tipo en cada ventana (gasto-cupo.ts) --------------------------------------------
// Cada lectura nueva de Claude (`uso.json`), agy y Codex deja una línea por ventana en <estado>/cupos-historial.jsonl, sin las repetidas
// (`sumarLecturas`). De Claude también vale statusline/historial.jsonl, que sólo se escribe con chats de terminal. Con eso y los horarios de
// medicion.tsv se mide la suba de cada corrida, sin ninguna consulta de más.
const HISTORIAL_CUPOS_MAX = 512 * 1024;
const rutaHistorialCupos = () => path.join(stateDir(), "cupos-historial.jsonl");

function lineasJson(f: string): Obj[] {
  try {
    return readFileSync(f, "utf8").split("\n").filter(Boolean).flatMap((x) => {
      try {
        const j = JSON.parse(x) as unknown;
        return esDict(j) ? [j as Obj] : [];
      } catch {
        return [];
      }
    });
  } catch {
    return [];
  }
}

const leerHistorialCupos = (): MuestraCupo[] => lineasJson(rutaHistorialCupos()).filter((m) => esNumPy(m.t) && esNumPy(m.usado) && typeof m.clave === "string") as MuestraCupo[];

/** Cola del historial que alcanza para los regalos (el archivo ya se recorta a HISTORIAL_CUPOS_MAX al anotar). */
const COLA_HISTORIAL_BYTES = 256 * 1024;
/** El historial leído una sola vez por corrida; `anotarLectura` le suma lo que anota para no releer el archivo. */
let historialParaRegalo: MuestraCupo[] | null = null;

function leerColaHistorialCupos(): MuestraCupo[] {
  if (historialParaRegalo) return historialParaRegalo;
  const f = rutaHistorialCupos();
  let fd: number | null = null;
  try {
    fd = openSync(f, "r");
    const tam = statSync(f).size;
    const desde = Math.max(0, tam - COLA_HISTORIAL_BYTES);
    const buf = Buffer.alloc(tam - desde);
    readSync(fd, buf, 0, buf.length, desde);
    let texto = buf.toString("utf8");
    if (desde > 0) {
      const corte = texto.indexOf("\n"); // la primera línea salió cortada: no vale
      texto = corte >= 0 ? texto.slice(corte + 1) : "";
    }
    historialParaRegalo = texto
      .split("\n")
      .filter(Boolean)
      .flatMap((x) => {
        try {
          const j = JSON.parse(x) as unknown;
          return esDict(j) && esNumPy(j.t) && esNumPy(j.usado) && typeof j.clave === "string" ? [(j as MuestraCupo)] : [];
        } catch {
          return []; // línea rota: se saltea
        }
      });
  } catch {
    historialParaRegalo = [];
  } finally {
    if (fd !== null) closeSync(fd);
  }
  return historialParaRegalo;
}

/** El regalo vigente de una clave, si lo hay (reinicios-cupo.ts). */
const regaloDeClave = (clave: string, now: Date) => regaloDe(leerColaHistorialCupos(), clave, now);

function anotarLectura(tS: number, grupos: { clave: string; ventanas: Obj[] }[]): void {
  const nuevas = grupos.flatMap((g) => g.ventanas.filter((w) => esNumPy(get(w, "usado"))).map((w): MuestraCupo => ({ t: Math.round(tS), clave: g.clave, ventana: w.id, usado: Number(w.usado), vuelve: (parseIso(get(w, "vuelve"))?.getTime() ?? NaN) / 1000 || null })));
  if (!nuevas.length || !Number.isFinite(tS)) return;
  const f = rutaHistorialCupos();
  const tmp = `${f}.${process.pid}`;
  try {
    const filas = sumarLecturas(leerHistorialCupos(), nuevas)?.map((m) => JSON.stringify(m));
    if (!filas) return;
    let texto = filas.join("\n") + "\n";
    if (texto.length > HISTORIAL_CUPOS_MAX) texto = filas.slice(Math.floor(filas.length / 2)).join("\n") + "\n";
    mkdirSync(path.dirname(f), { recursive: true });
    writeFileSync(tmp, texto);
    renameSync(tmp, f);
    if (historialParaRegalo) historialParaRegalo.push(...nuevas); // la cola ya leída queda al día sin releer el archivo
  } catch {
    rmSync(tmp, { force: true }); // sin historial: valen los pisos
  }
}

function muestrasCupo(): MuestraCupo[] {
  const out = leerHistorialCupos();
  for (const m of lineasJson(path.join(estadoPaPlat(), "statusline", "historial.jsonl"))) {
    if (!deLaCuenta(get(m, "config_dir"), null) || !esNumPy(m.ts)) continue;
    if (esNumPy(m.h5) && esNumPy(m.h5_reset)) out.push({ t: Number(m.ts), clave: CLAUDE_OFICIAL, ventana: "5h", usado: Number(m.h5) / 100, vuelve: Number(m.h5_reset) });
    if (esNumPy(m.sem) && esNumPy(m.sem_reset)) out.push({ t: Number(m.ts), clave: CLAUDE_OFICIAL, ventana: "7d", usado: Number(m.sem) / 100, vuelve: Number(m.sem_reset) });
  }
  return out;
}

/** Las corridas de medicion.tsv de los últimos RINDE_DIAS, con su grupo de cupo y su horario (epoch s). */
function corridasDeCupo(now: Date): CorridaCupo[] {
  const out: CorridaCupo[] = [];
  try {
    const desde = now.getTime() / 1000 - RINDE_DIAS * 86400;
    let cols: string[] | null = null;
    for (const linea of readFileSync(E.REPARTO_MEDICION || path.join(estadoPaPlat(), "medicion.tsv"), "utf8").split("\n")) {
      const c = linea.split("\t");
      if (!cols) {
        cols = c;
        continue;
      }
      const v = (n: string) => c[cols!.indexOf(n)] ?? "";
      const fin = Date.parse(c[0] ?? "") / 1000;
      const dura = Number(v("duration_s"));
      const modelo = v("modelo");
      const grupo = /^(haiku|sonnet|opus|fable)$/.test(modelo) ? CLAUDE_OFICIAL : grupoDeModelo(modelo); // `pa -m sonnet`: la familia sola
      if (!(fin > desde) || !(dura > 0) || !grupo || !v("tipo")) continue;
      out.push({ clave: grupo + suf(v("cuenta")), tipo: v("tipo"), inicio: fin - dura, fin });
    }
  } catch {
    /* sin medición */
  }
  return out;
}

type GastoCupo = { de: (tipo: string, clave: string, ventana: string) => Estimado; dura: (tipo: string, clave: string) => number };
function gastoDeCupo(now: Date): GastoCupo {
  let datos: [MuestraCupo[], CorridaCupo[]] | null = null;
  const leer = () => (datos ??= [muestrasCupo(), corridasDeCupo(now)]);
  const hechos = new Map<string, Estimado>();
  return {
    de: (tipo, clave, ventana) => {
      const k = `${tipo}\t${clave}\t${ventana}`;
      if (!hechos.has(k)) hechos.set(k, estimar(...leer(), tipo, clave, ventana));
      return hechos.get(k)!;
    },
    dura: (tipo, clave) => duracion(leer()[1], tipo, clave),
  };
}

/** A qué hora (epoch ms) se tomó cada lectura de `/quota` que devolvió `quotaAgy`. */
const LEIDO_QUOTA = new WeakMap<object, number>();
/** Las que salieron de agy en esta ejecución (no de la caché): se anotan una vez en el historial. */
const LECTURAS_NUEVAS = new Set<object>();
const conHora = (j: Obj, leidoS: unknown): Obj => {
  if (typeof leidoS === "number") LEIDO_QUOTA.set(j, leidoS * 1000);
  return j;
};

function quotaAgy(state: string, _now: Date, cuenta: Obj | null = null): Obj | null {
  const cid = get(cuenta, "id");
  const cache = path.join(state, `quota${suf(cid)}.json`);
  if (soloCaché) {
    try {
      const c = leerJson(readFileSync(cache, "utf8"));
      if (!verdad(c.json)) return null;
      const edad = ahoraS() - c.leido;
      EDAD_CUPO.min = Math.max(EDAD_CUPO.min ?? 0, edad / 60);
      EDAD_CUPO.vencida = EDAD_CUPO.vencida || edad > ttlCache(c.json);
      return conHora(c.json, c.leido);
    } catch {
      return null;
    }
  }
  const { fresca, respaldo } = cacheQuota(state, cuenta, _now);
  if (fresca) return fresca;
  if (agyPausado(state, cuenta)) return respaldo;
  let j: Obj;
  try {
    const salida = correrSync("agy", ARGS_QUOTA, { timeoutS: topeQuota(), cwd: os.tmpdir(), env: envCuenta(cuenta) });
    if (salida === null) return agyFallo(state, cuenta), respaldo;
    j = leerJson(salida);
    if (!verdad(get(get(get(j, "command", {}), "data", {}), "groups"))) return agyFallo(state, cuenta), respaldo;
  } catch {
    return agyFallo(state, cuenta), respaldo;
  }
  agyOk(state, cuenta);
  conHora(j, ahoraS());
  LECTURAS_NUEVAS.add(j);
  try {
    mkdirSync(state, { recursive: true });
    grabarJson(cache, conFloat({ leido: ahoraS(), json: j }, "leido"));
  } catch {
    /* sin caché */
  }
  return j;
}

const AGY_MODELOS_S = 21600; // vida de la lista de `agy models` (depende de la cuenta, la región y la versión de agy)
/** El id de reparto/pa de un modelo de agy: los de Gemini van solos, los demás con el prefijo agy:. */
export const agyIdReparto = (i: string) => (i.startsWith("gemini-") ? i : "agy:" + i);

/** Los modelos que ofrece el agy de esta máquina y esta cuenta (caché AGY_MODELOS_S en <state>/agy-modelos[@cuenta].json; con `refrescar` no se mira).
 *  null si no se sabe (sin agy, sin sesión, no contestó): reparto no filtra nada. Si agy no contesta pero hay una lista vieja, vale la vieja.
 *  REPARTO_AGY_MODELOS_FIJO=<salida de agy models> (tests) no lee nada real. */
/** La caché de `agy models` de la cuenta: la lista (`vieja`, null si no hay) y si todavía vale (AGY_MODELOS_S). */
function cacheAgyModelos(state: string, cuenta: Obj | null): { vieja: { id: string; nombre: string }[] | null; fresca: boolean } {
  try {
    const c = leerJson(readFileSync(path.join(state, `agy-modelos${suf(get(cuenta, "id"))}.json`), "utf8"));
    const vieja = Array.isArray(c.modelos) && c.modelos.length ? c.modelos : null;
    return { vieja, fresca: ahoraS() - c.leido <= pyFloat(E.REPARTO_AGY_MODELOS_S ?? String(AGY_MODELOS_S)) };
  } catch {
    return { vieja: null, fresca: false };
  }
}

function modelosAgy(state: string, cuenta: Obj | null = null, refrescar = false): { id: string; nombre: string }[] | null {
  const fijo = E.REPARTO_AGY_MODELOS_FIJO;
  if (fijo !== undefined) return agyParsearModelos(fijo).length ? agyParsearModelos(fijo) : null;
  if (E.REPARTO_CUPOS_FIJOS || E.REPARTO_AGY === "0") return null;
  const cache = path.join(state, `agy-modelos${suf(get(cuenta, "id"))}.json`);
  const { vieja, fresca } = cacheAgyModelos(state, cuenta);
  if (vieja && fresca && !refrescar) return vieja;
  if (soloCaché) return vieja;
  if (agyPausado(state, cuenta)) return vieja;
  let ms: { id: string; nombre: string }[] = [];
  try {
    const salida = correrSync("agy", ["models"], { timeoutS: topeAgyModelos(), cwd: os.tmpdir(), env: envCuenta(cuenta) });
    ms = agyParsearModelos(salida);
  } catch {
    ms = [];
  }
  if (!ms.length) return agyFallo(state, cuenta), vieja;
  agyOk(state, cuenta);
  try {
    mkdirSync(state, { recursive: true });
    writeFileSync(cache, JSON.stringify({ leido: ahoraS(), modelos: ms }));
  } catch {
    /* sin caché */
  }
  return ms;
}

function idGrupo(nombre: unknown): string {
  const n = pyStr(nombre || "").toLowerCase();
  if (n.includes("argon")) return "gemini-4-argon";
  if (n.includes("claude") || n.includes("gpt")) return "claude-gpt";
  return "gemini";
}

function cuposGoogle(cfg: Obj, state: string, now: Date, cuenta: Obj | null = null): Obj {
  const j = quotaAgy(state, now, cuenta);
  const porId: Obj = {};
  const bucketsPorGid: Record<string, string[]> = {}; // ids de bucket de cada grupo (para los reinicios guardados)
  if (j) {
    for (const g of get(get(get(j, "command", {}), "data", {}), "groups", [])) {
      const gid = idGrupo(get(g, "name"));
      const vs: Obj = {};
      for (const b of get(g, "buckets", [])) {
        if (typeof get(b, "id") === "string") (bucketsPorGid[gid] ??= []).push(get(b, "id"));
        const w = ({ weekly: "7d", "5h": "5h" } as Obj)[get(b, "window")];
        const rf = get(b, "remaining_fraction");
        const rt = parseIso(get(b, "reset_time"));
        if (rt && rt <= now) continue; // el reinicio ya pasó: su porcentaje es de la ventana anterior (sin dato, no lleno)
        if (w && esNumPy(rf)) vs[w] = ventana(w, 1 - Number(rf), get(b, "reset_time"));
      }
      porId[gid] = vs;
    }
  }
  const grupos: Obj[] = [];
  for (const [gid, nombre, wids, baseModelos] of GRUPOS_GOOGLE) {
    const modelos: string[] = [];
    for (const b of baseModelos) for (const e of b.includes("gpt-oss") ? ["medium"] : b.includes("hydrogen") || b.includes("neon") || b.includes("helium") ? EFFORTS_HYDROGEN : EFFORTS_AGY) modelos.push(`${b}-${e}`);
    const vs = porId[gid] ?? {};
    const g: Obj = { id: gid, nombre, modelos, ventanas: wids.map((w) => vs[w] || ventana(w, null, null)) };
    const h = cfg.grupos_hasta[gid];
    if (verdad(h)) g.hasta = h;
    oculto(g, "_lectura", { hora: j ? (LEIDO_QUOTA.get(j) ?? null) : null, ventanas: g.ventanas });
    grupos.push(g);
  }
  if (j && LECTURAS_NUEVAS.delete(j)) anotarLectura(LEIDO_QUOTA.get(j)! / 1000, grupos.map((g) => ({ clave: g.id + suf(get(cuenta, "id")), ventanas: g.ventanas })));
  for (const g of grupos) {
    const regalo = regaloDeClave(g.id + suf(get(cuenta, "id")), now);
    if (regalo) g.regalo = regalo;
    const guardados = j ? guardadosDe(j, bucketsPorGid[g.id] ?? [], now) : null;
    if (guardados) g.guardados = guardados; // sólo si existen: sin ellos el JSON queda byte a byte como siempre
  }
  const ms = modelosAgy(state, cuenta);
  const extra: Obj = ms !== null ? { agy_modelos: ms } : {}; // sin la lista (agy no contestó) reparto no filtra: se prueba y agy dirá
  if (!cuenta) return { id: "google", nombre: "Google AI Pro", grupos, ...extra };
  return { id: cuenta.id, nombre: cuenta.nombre, proveedor: "google", cuenta: cuenta.id, grupos, ...extra };
}

const codexHome = () => E.CODEX_HOME || path.join(home(), ".codex");

function agyDisponible(): boolean {
  if (E.REPARTO_AGY === "0") return false;
  if (E.REPARTO_CUPOS_FIJOS) return true;
  return hallarAgy(E, home()) !== null;
}

let codexAvisado = false;
/** Mientras `leerEnParalelo` pregunta con qué entra codex, nadie lo vuelve a preguntar frenando a las demás lecturas. */
let codexPreguntando = false;
async function prepararSesionCodex(): Promise<void> {
  if (E.REPARTO_CODEX === "0" || !esArchivo(path.join(codexHome(), "auth.json"))) return;
  const bin = hallarCodex(E, home());
  if (!bin) return;
  codexPreguntando = true;
  try {
    await preguntarCodex(bin, { env: E, home: home() });
  } finally {
    codexPreguntando = false;
  }
}

function codexConSesion(): string | null {
  if (codexPreguntando || E.REPARTO_CODEX === "0" || !esArchivo(path.join(codexHome(), "auth.json"))) return null;
  // Como Cuentas: también el `codex.cmd` del prefijo de npm en Windows, que `enPath` no ve.
  const bin = hallarCodex(E, home());
  if (!bin) return null;
  // Sólo con la suscripción de ChatGPT: una clave de API se cobra por uso. Sin saberlo, tampoco se elige solo.
  const v = sesionCodex(bin, { env: E, home: home() });
  if (v === "chatgpt") return bin;
  if (v !== "sin-sesion" && !codexAvisado) {
    codexAvisado = true;
    err(`${motivoCodex(v)}: no lo elijo solo`);
  }
  return null;
}

const codexDisponible = () => codexConSesion() !== null;
/** ¿Hay programa y sesión de Grok? Nunca lanza nada: usa lo último que contestó `grok models` (`prepararGrok`). */
function grokDisponible(): boolean {
  if (E.REPARTO_GROK === "0" || !tieneArchivoSesionGrok(E, home())) return false;
  return veredictoGrok({ env: E, home: home() })?.listo === true && hallarGrok(E, home()) !== null;
}

let grokPendiente: Promise<unknown> | null = null;
/** Pregunta por la sesión de Grok si lo último que se supo venció. Sin archivo de sesión no hace nada. Sólo la primera vez espera (hasta 4 s): después
 *  vale lo último mientras se vuelve a preguntar junto con las otras lecturas (`leerEnParalelo`). */
async function prepararGrok(): Promise<void> {
  if (E.REPARTO_GROK === "0" || E.REPARTO_CUPOS_FIJOS || !tieneArchivoSesionGrok(E, home())) return;
  const antes = veredictoGrok({ env: E, home: home() });
  if (antes?.vigente) return;
  grokPendiente = grokListo({ env: E, home: home() }).catch(() => false);
  if (!antes) await grokPendiente;
}

const archivoDeCupoCodex = () => archivoCupoCodex(stateDir(), codexHome());

async function prepararCupoCodex(): Promise<LecturaCodex | null> {
  if (E.REPARTO_CUPOS_FIJOS || E.REPARTO_CODEX_VIVO === "0") return null;
  const bin = codexConSesion();
  if (!bin) return null;
  const antes = leerCupoCodexGuardado(archivoDeCupoCodex())?.hora ?? 0;
  const l = await refrescarCupoCodex(archivoDeCupoCodex(), bin, {
    env: { ...E, CODEX_HOME: path.resolve(codexHome()) }, reloj: () => ahora().getTime(),
  });
  if (l && l.hora > antes) {
    anotarLectura(l.hora / 1000, [{ clave: "codex", ventanas: Object.entries(l.limites).map(([k, w]) => ({ id: ventanaCodex(k, w.windowDurationMins), usado: w.usedPercent / 100, vuelve: w.resetsAt === null ? null : iso(new Date(w.resetsAt * 1000)) })) }]);
  }
  return l;
}

// --- dsh (DeepSeek Harness) --------------------------------------------------------------------------
const accesoX = (p: string) => {
  try {
    statSync(p);
    return process.platform === "win32" || esEjecutableODir(p);
  } catch {
    return false;
  }
};
function esEjecutableODir(p: string): boolean {
  try {
    if (statSync(p).isDirectory()) return true;
  } catch {
    return false;
  }
  return esEjecutable(p);
}

function binDe(nombre: string, envVar: string, previos: string[]): string | null {
  const h = E[envVar];
  if (h) return accesoX(h) ? h : null;
  const c = enPath(nombre);
  if (c) return c;
  // Windows: npm deja `<nombre>.cmd` en la raíz del prefijo de la instalación (`<casa>\.local`) y en `%APPDATA%\npm`, no en `bin\`.
  const win = process.platform === "win32";
  const dirs = [...previos];
  if (win) dirs.push(path.join(home(), ".local"), ...(E.APPDATA ? [path.join(E.APPDATA, "npm")] : []));
  if (E.npm_config_prefix) dirs.push(win ? E.npm_config_prefix : path.join(E.npm_config_prefix, "bin"));
  dirs.push(path.join(home(), ".npm-global", "bin"), "/usr/local/bin");
  const nombres = win ? [`${nombre}.cmd`, `${nombre}.exe`, nombre] : [nombre];
  return dirs.flatMap((d) => nombres.map((n) => path.join(d, n))).find(accesoX) ?? null;
}
const dshBin = () => binDe("dsh", "HILOS_DSH", [path.join(home(), ".local", "bin")]);

function dshClave(nombre: string): string | null {
  if (nombre !== "OPENCODE_API_KEY" && nombre !== "DEEPSEEK_API_KEY" && nombre !== "NVIDIA_API_KEY") return null;
  if (E[nombre]) return E[nombre]!;
  const f = E.TRAMA_CLAVES || path.join(configTrama(E, home()), "claves.env");
  let v: string | null = null;
  let texto: string;
  try {
    texto = readFileSync(f, "utf8");
  } catch {
    return null;
  }
  const re = new RegExp(`^\\s*(?:export\\s+)?${nombre}\\s*=\\s*(.*?)\\s*$`);
  for (const ln of lineasTexto(texto)) {
    const m = re.exec(ln);
    if (m) {
      v = m[1]!;
      const q = /^(['"])(.*)\1$/.exec(v);
      if (q) v = q[2]!;
    }
  }
  return v && /^[A-Za-z0-9._~+/=:-]+$/.test(v) ? v : null;
}

function dshOllamaUrl(): string {
  let u = E.OLLAMA_HOST || "http://localhost:11434";
  if (!u.startsWith("http")) u = "http://" + u;
  return u.replace(/\/+$/, "");
}

/** GET sincrónico (un node aparte con fetch): el cuerpo, o null si falló, no fue 2xx o venció. */
function getSync(url: string, timeoutS: number): string | null {
  if (SALIDAS_GET.has(url)) {
    const ya = SALIDAS_GET.get(url)!;
    SALIDAS_GET.delete(url);
    return ya;
  }
  const ms = Math.max(1, Math.round(timeoutS * 1000));
  const js = "fetch(process.argv[1],{signal:AbortSignal.timeout(Number(process.argv[2]))}).then(r=>r.ok?r.text():Promise.reject()).then(t=>process.stdout.write(t),()=>process.exit(1))";
  const r = spawnSync(process.execPath, ["-e", js, url, String(ms)], { encoding: "utf8", timeout: ms + 5000, env: { ...E, ELECTRON_RUN_AS_NODE: "1" }, windowsHide: true });
  return r.status === 0 ? r.stdout : null;
}

/** La caché fresca del /api/tags de ollama (REPARTO_DSH_CACHE_S, 60 s) para esta URL, o null. */
function cacheOllama(url: string, now: Date): string[] | null {
  try {
    const c = leerJson(readFileSync(path.join(stateDir(), "dsh-ollama.json"), "utf8"));
    const ttl = pyFloat(E.REPARTO_DSH_CACHE_S ?? 60);
    if (get(c, "url") === url && now.getTime() / 1000 - get(c, "t", 0) < ttl) return [...(get(c, "modelos") || [])];
  } catch {
    /* sin caché */
  }
  return null;
}

function dshOllamaModelos(now: Date): string[] {
  const url = dshOllamaUrl();
  const cache = path.join(stateDir(), "dsh-ollama.json");
  const ya = cacheOllama(url, now);
  if (ya) return ya;
  let modelos: string[];
  try {
    const cuerpo = getSync(url + "/api/tags", pyFloat(E.REPARTO_DSH_CHEQUEO_S ?? 2));
    if (cuerpo === null) throw new Error("sin respuesta");
    modelos = (get(leerJson(cuerpo), "models", []) as unknown[]).filter(esDict).map((m) => m.name || m.model).filter((m) => verdad(m));
  } catch {
    modelos = [];
  }
  try {
    mkdirSync(path.dirname(cache), { recursive: true });
    grabarJson(cache, conFloat({ url, t: now.getTime() / 1000, modelos }, "t"));
  } catch {
    /* sin caché */
  }
  return modelos;
}

function dshEstado(now: Date): Obj {
  const vacio = { ollama: [] as string[], opencode: false, deepseek: false };
  if (E.REPARTO_DSH === "0" || E.REPARTO_SIN_DSH === "1") return vacio;
  const fijo = E.REPARTO_DSH_FIJO;
  if (fijo) {
    try {
      const j = leerJson(fijo);
      return { ollama: [...(get(j, "ollama") || [])], opencode: verdad(get(j, "opencode")), deepseek: verdad(get(j, "deepseek")) };
    } catch {
      return vacio;
    }
  }
  if (!dshBin()) return vacio;
  return { ollama: dshOllamaModelos(now), opencode: verdad(dshClave("OPENCODE_API_KEY")), deepseek: verdad(dshClave("DEEPSEEK_API_KEY")) };
}

const PALABRAS_ALTAS = ["ultra", "super", "pro", "max"];
const PALABRAS_BAJAS = ["flash", "lightning", "mini", "nano"];

function calidadEstimada(mid: string): number {
  const nombre = (mid || "").toLowerCase().split("/").pop()!;
  const palabras = nombre.split(/[^a-z0-9]+/);
  let q = 50;
  if (palabras.some((p) => PALABRAS_ALTAS.includes(p))) q += 10;
  if (palabras.some((p) => PALABRAS_BAJAS.includes(p))) q -= 10;
  return viejaAAa(q);
}

function calidadOrigen(cfg: Obj, mid: string, patrones = true): [number, string] {
  const q = cfg.calidad;
  const usr: Set<string> = cfg.calidad_usuario ?? new Set();
  if (usr.has(mid) && esNum(q[mid])) return [q[mid], "usuario"];
  const pats = Object.keys(q).filter((k) => patrones && (k.startsWith("dsh:") || k.startsWith("opencode:")) && k.includes("*") && esNum(q[k]));
  const ordenados = [...pats].sort((a, b) => b.length - a.length);
  for (const k of ordenados) if (usr.has(k) && fnmatchcase(mid, k)) return [q[k], "usuario"];
  const r = aaCalidad(cfg.aa, mid);
  if (r) return [r[0], "artificial-analysis"];
  if (esNum(q[mid]) && Object.prototype.hasOwnProperty.call(q, mid)) return [q[mid], "defecto"];
  for (const k of ordenados) if (fnmatchcase(mid, k)) return [q[k], "defecto"];
  return [calidadEstimada(mid), "estimada"];
}

const opencodeBin = () => binDe("opencode", "HILOS_OPENCODE", [path.join(home(), ".opencode", "bin"), path.join(home(), ".local", "bin")]);

/** La caché fresca de `opencode models` (REPARTO_OPENCODE_CACHE_S, 1 h) para este binario, o null. */
function cacheOpencode(exe: string, now: Date): { gratis: string[]; go: string[] | null } | null {
  try {
    const c = leerJson(readFileSync(path.join(stateDir(), "opencode-modelos.json"), "utf8"));
    const ttl = pyFloat(E.REPARTO_OPENCODE_CACHE_S ?? 3600);
    if (get(c, "exe") === exe && now.getTime() / 1000 - get(c, "t", 0) < ttl) return { gratis: [...(get(c, "modelos") || [])], go: Array.isArray(get(c, "go")) ? [...c.go] : null };
  } catch {
    /* sin caché */
  }
  return null;
}

function opencodeListado(now: Date): { gratis: string[]; go: string[] | null } {
  const vacio = { gratis: [] as string[], go: null };
  if (E.REPARTO_OPENCODE === "0" || E.REPARTO_SIN_DSH === "1") return vacio;
  const fijo = E.REPARTO_OPENCODE_FIJO;
  if (fijo) {
    try {
      const lista = (leerJson(fijo) as unknown[]).filter((m): m is string => typeof m === "string");
      const go = lista.filter((m) => m.startsWith("opencode-go/")).map((m) => m.split("/").slice(1).join("/"));
      return { gratis: lista.filter((m) => !m.startsWith("opencode-go/")).map((m) => (m.startsWith("opencode/") ? m.split("/").slice(1).join("/") : m)), go: go.length ? go : null };
    } catch {
      return vacio;
    }
  }
  const exe = opencodeBin();
  if (!exe) return vacio;
  const cache = path.join(stateDir(), "opencode-modelos.json");
  const ya = cacheOpencode(exe, now);
  if (ya) return ya;
  let modelos: string[] = [];
  const go: string[] = [];
  try {
    const salida = correrSync(exe, ["models"], { timeoutS: topeOpencode() });
    if (salida !== null) {
      for (const ln of splitlines(salida.replace(/\x1b\[[0-9;]*[A-Za-z]/g, ""))) {
        const m = /^opencode\/(big-pickle|\S*-free)$/.exec(ln.trim());
        if (m && !modelos.includes(m[1]!)) modelos.push(m[1]!);
        const g = /^opencode-go\/(\S+)$/.exec(ln.trim());
        if (g && !go.includes(g[1]!)) go.push(g[1]!);
      }
    }
  } catch {
    /* sin listado */
  }
  if (!modelos.length) modelos = [...OC_GRATIS_CONOCIDOS];
  try {
    mkdirSync(path.dirname(cache), { recursive: true });
    grabarJson(cache, conFloat({ exe, t: now.getTime() / 1000, modelos, go }, "t"));
  } catch {
    /* sin caché */
  }
  return { gratis: modelos, go: go.length ? go : null };
}

const opencodeGratis = (now: Date) => opencodeListado(now).gratis;

const goCacheRuta = () => path.join(estadoHilosPlat(), "opencode-go-topes.json");

function goLeerTabla(ruta: string): Obj | null {
  try {
    const t = leerJson(readFileSync(ruta, "utf8"));
    const ms = (t.modelos as unknown[]).filter((m): m is Obj => esDict(m) && typeof m.id === "string" && !!m.id);
    return get(t, "version") === 1 && ms.length ? { fuente: get(t, "fuente"), fecha: get(t, "fecha"), leido: get(t, "leido"), modelos: ms } : null;
  } catch {
    return null;
  }
}

function goPedirActualizacion() {
  if (E.TRAMA_GO_SIN_RED === "1") return;
  const cache = goCacheRuta();
  for (const [archivo, vale] of [[cache, 3600 * 24], [cache + ".intento", 3600]] as [string, number][]) {
    try {
      if (ahoraS() - mtime(archivo) < vale) return;
    } catch {
      /* no existe */
    }
  }
  const node = enPath("node");
  const mjs = piezaMotor("opencode/go-topes.mjs");
  if (!node || !existsSync(mjs)) return;
  try {
    lanzarSuelto(node, [mjs, "--refrescar", "--si-viejo", "--cache", cache]);
  } catch {
    /* no se pudo */
  }
}

function goTabla(): Obj | null {
  const explicita = E.REPARTO_GO_TABLA;
  if (explicita) {
    const t = goLeerTabla(explicita);
    return t ? { ...t, origen: "respaldo" } : null;
  }
  let t = goLeerTabla(goCacheRuta());
  if (t) return { ...t, origen: "cache" };
  t = goLeerTabla(piezaMotor("opencode/go-topes.json"));
  return t ? { ...t, origen: "respaldo" } : null;
}

const slugGo = (s: unknown) => pyStr(s || "").toLowerCase().replace(/^(?:opencode:)?(?:opencode-go\/)?/, "").replace(/[^a-z0-9]/g, "");

function goModelos(cfg: Obj, now: Date): [string, Obj][] {
  if (cfg.opencode_plan !== "go" && cfg.opencode_plan !== "go-plus") return [];
  if (E.REPARTO_OPENCODE === "0" || E.REPARTO_SIN_DSH === "1") return [];
  if (!E.REPARTO_OPENCODE_FIJO && !opencodeBin()) return [];
  if (!E.REPARTO_GO_TABLA) goPedirActualizacion();
  const tabla = goTabla();
  if (!tabla) return [];
  const listados = opencodeListado(now).go;
  const out: [string, Obj][] = [];
  for (const m of tabla.modelos as Obj[]) {
    if (listados && listados.length) {
      const real = listados.find((l) => slugGo(l) === slugGo(m.id));
      if (real) out.push([real, m]);
    } else out.push([m.id, m]);
  }
  return out;
}

function goTopes(cfg: Obj, mid: string): unknown {
  const plan = cfg.opencode_plan;
  const t = plan === "go" || plan === "go-plus" ? goTabla() : null;
  for (const m of (t?.modelos ?? []) as Obj[]) if (slugGo(m.id) === slugGo(mid)) return get(m, plan);
  return null;
}

/** Los modelos de NVIDIA NIM que se ofrecen: sólo con NVIDIA_API_KEY y opencode instalado (REPARTO_OPENCODE_FIJO en los tests). REPARTO_NVIDIA=0 los apaga. */
function nvidiaModelos(cfg: Obj): string[] {
  if (E.REPARTO_NVIDIA === "0" || E.REPARTO_OPENCODE === "0" || E.REPARTO_SIN_DSH === "1") return [];
  if (!dshClave("NVIDIA_API_KEY")) return [];
  if (!E.REPARTO_OPENCODE_FIJO && !opencodeBin()) return [];
  return [...(cfg.nvidia_modelos || [])];
}

function dshOfertas(cfg: Obj, now: Date): [string, string, string, boolean][] {
  const st = dshEstado(now);
  const out: [string, string, string, boolean][] = [];
  for (const m of opencodeGratis(now)) out.push([`opencode:opencode/${m}`, `${m} (OpenCode, gratis)`, "opencode-prog", true]);
  for (const m of nvidiaModelos(cfg)) out.push([NVIDIA_PREFIJO + m, `${m} (NVIDIA NIM, gratis)`, "nvidia", true]);
  for (const [real, m] of goModelos(cfg, now)) out.push([OC_GO_PREFIJO + real, `${m.nombre || real} (OpenCode Go)`, "opencode-go", false]);
  for (const m of st.ollama) out.push([`dsh:ollama/${m}`, `${m} (Ollama, dsh)`, "ollama", true]);
  if (st.opencode && E.REPARTO_DSH_OPENCODE === "1") {
    const ids = [...DSH_OPENCODE_GRATIS];
    for (const k of Object.keys(cfg.calidad)) {
      const m = /^dsh:opencode\/([^*]+-free)$/.exec(k);
      if (m && !ids.includes(m[1]!)) ids.push(m[1]!);
    }
    for (const m of ids) out.push([`dsh:opencode/${m}`, `${m} (OpenCode, gratis)`, "opencode", true]);
  }
  if (st.deepseek) {
    const ids = [...DSH_DEEPSEEK];
    for (const k of Object.keys(cfg.calidad)) {
      const m = /^dsh:deepseek\/([^*]+)$/.exec(k);
      if (m && !ids.includes(m[1]!)) ids.push(m[1]!);
    }
    for (const m of ids) out.push([`dsh:deepseek/${m}`, `${m} (DeepSeek, de pago)`, "deepseek", false]);
  }
  return out;
}

function claudeInstalado(): boolean {
  if (E.REPARTO_CLAUDE === "0") return false;
  if (E.REPARTO_CUPOS_FIJOS) return true;
  return hallarClaude(E, home(), accesoX) !== null || [path.join(home(), ".local", "bin", "claude"), path.join(home(), ".claude", "local", "claude")].some(accesoX);
}

/**
 * ¿La Claude «de siempre» tiene sesión? Hay un `.credentials.json` con `claudeAiOauth` en su carpeta, o otra forma de entrar (CTX-9): clave o
 * token de auth en el entorno, Bedrock, Vertex, Foundry, o un `apiKeyHelper`/`env` en su `settings.json`. Sólo se mira que exista.
 */
export function claudeConSesion(): boolean {
  if (E.REPARTO_CUPOS_FIJOS || E.REPARTO_CLAUDE === "1") return true; // cupos de prueba: no se mira el disco
  const dir = E.CLAUDE_CONFIG_DIR || path.join(home(), ".claude");
  return hayEntradaAlternativaClaude(E, dir) || haySesionClaude(dir);
}

/** La última lectura en vivo de Codex: la recién hecha o la guardada. */
const guardadaCodex = (lectura?: LecturaCodex | null) => (E.REPARTO_CODEX_VIVO === "0" ? null : lectura ?? leerCupoCodexGuardado(archivoDeCupoCodex()));

function rateLimitsCodex(now: Date, lectura?: LecturaCodex | null): Obj {
  const mejor: Record<string, { t: number; w: Obj }> = {};
  // la hora de la lectura es la de su ventana más vieja (cupo-marca.ts: una marca posterior a cualquiera de ellas no se borra)
  const aVentanas = (): Obj => {
    const vs: Obj = Object.fromEntries(Object.entries(mejor).map(([wid, c]) => [wid, c.w]));
    const horas = Object.values(mejor).map((c) => c.t);
    if (horas.length) oculto(vs, "_hora", Math.min(...horas));
    return vs;
  };
  const guardada = guardadaCodex(lectura);
  if (guardada) {
    for (const [k, w] of Object.entries(guardada.limites)) {
      const vuelve = w.resetsAt === null ? null : new Date(w.resetsAt * 1000);
      if (vuelve !== null && vuelve <= now) continue;
      const wid = ventanaCodex(k, w.windowDurationMins);
      mejor[wid] = { t: guardada.hora, w: ventana(wid, w.usedPercent / 100, iso(vuelve)) };
    }
    if (cupoCodexFresco(guardada.hora, now.getTime())) return aVentanas();
  }
  const base = path.join(codexHome(), "sessions");
  const archivos: string[] = [];
  const hijos = (d: string) => {
    try {
      return readdirSync(d).filter((n) => !n.startsWith(".")).map((n) => path.join(d, n));
    } catch {
      return [];
    }
  };
  for (const a of hijos(base)) for (const b of hijos(a)) for (const c of hijos(b)) for (const f of hijos(c)) if (/^rollout-.*\.jsonl$/s.test(path.basename(f))) archivos.push(f);
  try {
    const t = new Map(archivos.map((f) => [f, mtime(f)]));
    archivos.sort((x, y) => t.get(y)! - t.get(x)!);
  } catch {
    /* sin orden */
  }
  // Por ventana vale la medición más nueva por su timestamp (el mtime del archivo sólo cuando el evento no trae uno): un transcript viejo
  // que sigue recibiendo escrituras sin medición no tapa a otro con una lectura posterior. A igual hora gana el archivo más reciente.
  for (const f of archivos.slice(0, 8)) {
    let filas: string[];
    try {
      filas = splitlines(readFileSync(f, "utf8").replace(/\r\n?/g, "\n")).slice(-400);
    } catch {
      continue;
    }
    for (const linea of [...filas].reverse()) {
      if (!linea.includes("rate_limits")) continue;
      let ev: Obj;
      try {
        ev = leerJson(linea);
      } catch {
        continue;
      }
      if (!esDict(ev)) continue;
      const pl = esDict(ev.payload) ? ev.payload : ev;
      const rl = esDict(pl) ? get(pl, "rate_limits") : null;
      if (!esDict(rl)) continue;
      let tEv = parseIso(get(ev, "timestamp"));
      if (!tEv) {
        try {
          tEv = new Date(mtime(f) * 1000);
        } catch {
          continue;
        }
      }
      for (const k of ["primary", "secondary"]) {
        const w = get(rl, k);
        if (!esDict(w) || !esNumPy(w.used_percent)) continue;
        const wid = ventanaCodex(k, get(w, "window_minutes"));
        const t = tEv.getTime();
        if (mejor[wid] && t <= mejor[wid].t) continue;
        const ra = get(w, "resets_at");
        let vuelve: Date | null;
        if (esNumPy(ra)) vuelve = new Date(Number(ra) * 1000);
        else if (typeof ra === "string") vuelve = parseIso(ra);
        else if (esNumPy(get(w, "resets_in_seconds"))) vuelve = new Date(tEv.getTime() + Number(w.resets_in_seconds) * 1000);
        else vuelve = null;
        if (vuelve !== null && vuelve <= now) continue;
        mejor[wid] = { t, w: ventana(wid, Number(w.used_percent) / 100.0, iso(vuelve)) };
      }
    }
  }
  return aVentanas();
}

const ventanaCodex = (k: string, mins: unknown) => esNumPy(mins) && Number(mins) <= 720 ? "5h" : verdad(mins) ? "7d" : k === "primary" ? "5h" : "7d";

function cuposOpenai(cfg: Obj, now: Date, lectura?: LecturaCodex | null): Obj {
  const vs = rateLimitsCodex(lectura ? ahora() : now, lectura);
  const grupos: Obj[] = [];
  const efsPorId = new Map(modelosCodexCatalogo().map((m) => [m.id, effortsCodexSoportados(m)]));
  for (const [gid, nombre, wids, bases] of gruposOpenai()) {
    const modelos = bases.flatMap((b) => (efsPorId.get(b) ?? EFFORTS_CODEX).map((e) => `${b}-${e}`));
    const g: Obj = { id: gid, nombre, modelos, ventanas: wids.map((w) => vs[w] || ventana(w, null, null)) };
    const h = cfg.grupos_hasta[gid];
    if (verdad(h)) g.hasta = h;
    // una ventana que el plan no tiene no viene en la lectura: para la marca de agotado valen las que sí
    oculto(g, "_lectura", { hora: vs._hora ?? null, ventanas: wids.map((w) => vs[w]).filter(Boolean) });
    const regalo = regaloDeClave(gid, now); // en el historial, Codex anota con la clave del grupo, sin sufijo de cuenta
    if (regalo) g.regalo = regalo; // sólo si existe: sin regalo el JSON queda byte a byte como siempre
    grupos.push(g);
  }
  const plan = guardadaCodex(lectura)?.plan; // sólo el que dijo Codex en vivo: el de un rollout puede ser de un plan viejo
  return { id: "openai", nombre: "ChatGPT", ...(plan ? { plan } : {}), grupos };
}

/** Grok no da una lectura del uso que se pueda leer (docs/reglas/grok.md): va sin dato, y sólo se sabe que se acabó cuando corta (`--agotar`). */
function cuposGrok(): Obj {
  const modelos = filasGrok().flatMap(([id, , , , , , efs]) => (efs ?? []).map((e) => `${id}-${e}`));
  return { id: "grok", nombre: "Grok", grupos: [{ id: "grok", nombre: "Grok", modelos, ventanas: [ventana("5h", null, null)], nota: "sin lectura: se usa hasta que Grok avise el límite" }] };
}

function stateDir(): string {
  if (E.REPARTO_STATE) return E.REPARTO_STATE;
  return path.join(estadoPaPlat(), "reparto");
}

function ventanaAsignacion(): number {
  try {
    return pyFloat(E.REPARTO_ASIGNACION_S ?? ASIGNACION_S);
  } catch {
    return ASIGNACION_S;
  }
}

/** Cuánto reserva cupo una asignación que todavía no es una corrida (s): lo que tarda `pa` en armar el worktree y anotar la ficha, con margen. */
const RESERVA_ASIGNACION_S = 120;

/** Las corridas vivas y las recién asignadas, para reservar lo que les falta gastar (gasto-cupo.ts). La llena `cargaPorGrupo`. */
let enCurso: Viva[] = [];

function cargaPorGrupo(now: Date): Obj {
  enCurso = [];
  const vivas: Viva[] = [];
  const fija = E.REPARTO_CARGA_FIJA;
  if (fija) {
    try {
      const out: Obj = {};
      for (const [k, v] of Object.entries(leerJson(fija) as Obj)) out[k] = pyInt(v);
      return out;
    } catch {
      return {};
    }
  }
  const out: Obj = {};
  const base = estadoPaPlat();
  const vistos = new Set<string>();
  const sumar = (m: string | null, cu: string | null, tipo: string, inicio: string) => {
    let g = m ? grupoDeModelo(m) : null;
    if (g) {
      g += suf(cu);
      out[g] = (out[g] ?? 0) + 1;
      vivas.push({ clave: g, tipo, inicio: Number(inicio) || now.getTime() / 1000 });
    }
  };
  let subdirs: string[] = [];
  try {
    subdirs = readdirSync(base).filter((n) => !n.startsWith("."));
  } catch {
    subdirs = [];
  }
  const porCorrida: [string, string][] = [];
  for (const sd of subdirs) {
    try {
      for (const n of readdirSync(path.join(base, sd))) if (n.endsWith(".pid") && !n.startsWith(".")) porCorrida.push([sd, n]);
    } catch {
      continue;
    }
  }
  let runs: string[] = [];
  try {
    runs = readdirSync(base).filter((n) => n.endsWith(".running") && !n.startsWith("."));
  } catch {
    runs = [];
  }
  // Todos juntos: en Windows preguntar de a uno es un PowerShell por cada corrida, y `pa` corta a reparto a los 15 s.
  const vivos = pidsDeCorridas([...porCorrida.map(([sd, n]) => path.join(base, sd, n)), ...runs.map((n) => path.join(base, n))]);
  for (const [sd, n] of porCorrida) {
    const pidf = path.join(base, sd, n);
    let m: string | null = null;
    let cu: string | null = null;
    let tipo = "";
    let inicio = "";
    try {
      if (vivos.get(pidf) === null) continue; // terminada, muerta, un hilo o un pid reciclado
      for (const ln of lineasTexto(readFileSync(pidf.slice(0, -4) + ".hilo", "latin1"))) {
        if (ln.startsWith("modelo=")) m = ln.slice(7).trim();
        else if (ln.startsWith("cuenta=")) cu = ln.slice(7).trim();
        else if (ln.startsWith("tipo=")) tipo = ln.slice(5).trim();
        else if (ln.startsWith("inicio=")) inicio = ln.slice(7).trim();
      }
    } catch {
      continue;
    }
    vistos.add(`${sd}\0${n.slice(0, -4)}`);
    sumar(m, cu, tipo, inicio);
  }
  for (const n of runs) {
    const c: Obj = {};
    try {
      for (const ln of lineasTexto(readFileSync(path.join(base, n), "latin1"))) {
        const i = ln.indexOf("=");
        const [k, v] = i < 0 ? [ln, ""] : [ln.slice(0, i), ln.slice(i + 1)];
        if (!(k in c)) c[k] = v;
      }
      if (vivos.get(path.join(base, n)) === null) continue; // pa matado, un hilo ajeno o un pid reciclado: no es un worker
    } catch {
      continue;
    }
    if (vistos.has(`${c.proyecto}\0${c.id}`)) continue;
    let tipo = "";
    try {
      tipo = /^tipo=(.*)$/m.exec(readFileSync(path.join(base, String(c.proyecto), `${c.id}.hilo`), "utf8"))?.[1]?.trim() ?? "";
    } catch {
      /* sin ficha: vale como corta */
    }
    sumar(c.modelo ?? null, c.cuenta ?? null, tipo, c.inicio ?? "");
  }
  const asignadas: Viva[] = [];
  try {
    for (const a of leerJson(readFileSync(path.join(stateDir(), "asignaciones.json"), "utf8"))) {
      const edad = now.getTime() / 1000 - get(a, "t", 0);
      if (ventanaAsignacion() > 0 && edad < RESERVA_ASIGNACION_S && verdad(get(a, "grupo"))) asignadas.push({ clave: a.grupo, tipo: pyStr(get(a, "tipo") || ""), inicio: a.t });
      if (now.getTime() / 1000 - get(a, "t", 0) < ventanaAsignacion() && verdad(get(a, "grupo"))) out[a.grupo] = (out[a.grupo] ?? 0) + 1;
    }
  } catch {
    /* sin anotaciones */
  }
  enCurso = sinAnotadas(vivas, asignadas);
  return out;
}

/**
 * Elige y anota la asignación con el mismo lock: varios `pa` lanzados a la vez esperan su turno y cada uno ve lo que reservó el anterior
 * (leer el cupo ya pasó: acá adentro no se llama a nadie).
 */
async function elegirYAnotar(tipo: string, now: Date, elige: () => Eleccion): Promise<Eleccion> {
  if (E.REPARTO_RESERVAR !== "1") return elige();
  const f = path.join(stateDir(), "asignaciones.json");
  let r: Eleccion | null = null;
  try {
    mkdirSync(path.dirname(f), { recursive: true });
  } catch {
    return elige();
  }
  await bloqueo(f, () => {
    r = elige();
    if (r._reservar === undefined) return;
    try {
      let lst: Obj[];
      try {
        lst = (leerJson(readFileSync(f, "utf8")) as Obj[]).filter((a) => now.getTime() / 1000 - get(a, "t", 0) < Math.max(ventanaAsignacion(), RESERVA_ASIGNACION_S));
      } catch {
        lst = [];
      }
      lst.push(conFloat({ grupo: r._reservar, t: now.getTime() / 1000, tipo }, "t"));
      grabarJson(f, lst);
    } catch {
      /* no importa */
    }
  });
  return r ?? elige();
}

/** Las entradas de agotado.json tal cual (cupo-marca.ts), vivas o vencidas. */
function leerMarcas(state: string): Record<string, Marca> {
  let d: unknown;
  try {
    d = leerJson(readFileSync(path.join(state, "agotado.json"), "utf8"));
  } catch {
    return {};
  }
  const out: Record<string, Marca> = {};
  for (const [gid, v] of esDict(d) ? Object.entries(d) : []) if (esDict(v) && typeof v.hasta === "string" && parseIso(v.hasta)) out[gid] = { ...(v as Marca) };
  return out;
}

function leerAgotados(state: string, now: Date): Obj {
  const out: Obj = {};
  for (const [gid, m] of Object.entries(leerMarcas(state))) {
    const dt = parseIso(m.hasta);
    if (dt && dt > now && !BORRADAS.has(gid)) out[gid] = iso(dt);
  }
  return out;
}

/** Las marcas a las que una lectura más nueva les ganó en esta ejecución: `main` las deja vencidas en el archivo al salir. */
const BORRADAS = new Map<string, Marca>();

async function grabarBorradas(now: Date): Promise<void> {
  if (!BORRADAS.size) return;
  const f = path.join(stateDir(), "agotado.json");
  try {
    await bloqueo(f, () => {
      const ms = leerMarcas(stateDir());
      for (const [k, m] of BORRADAS) if (ms[k] && ms[k]!.puesta === m.puesta && ms[k]!.hasta === m.hasta) ms[k] = borrar(m, now);
      grabarMarcas(stateDir(), ms, now);
    });
  } catch {
    /* la próxima lectura la vuelve a borrar */
  }
}

function grabarMarcas(state: string, d: Record<string, Marca>, now: Date) {
  mkdirSync(state, { recursive: true });
  grabarJson(path.join(state, "agotado.json"), Object.fromEntries(Object.entries(d).filter(([, m]) => seConserva(m, now))));
}

/** Con una marca de agotado la ventana vale lleno hasta `hasta`, pero un reinicio medido más tardío (la semana) no se pisa con esa hora. */
function vuelveMarcada(w: Obj, hasta: string | null): string | null {
  const medido = parseIso(get(w, "vuelve"));
  const marca = parseIso(hasta);
  return medido && marca && medido > marca ? iso(medido) : hasta;
}

/** A qué hora a más tardar se puso una marca sin `puesta` (las de antes del 2026-12-17, o del python): la fecha del archivo. */
function fechaMarcas(state: string): number | null {
  if (E.REPARTO_CUPOS_FIJOS) return null;
  try {
    return mtime(path.join(state, "agotado.json")) * 1000;
  } catch {
    return null;
  }
}

/** ¿Una lectura del grupo posterior a la marca, con lugar en todas sus ventanas, la borra? (cupo-marca.ts) */
function ganaLaLectura(d: Obj, g: Obj, clave: string, m: Marca, state: string): boolean {
  const fijos = parseIso(get(d, "leido"));
  if (E.REPARTO_MARCA_FIRME === "1") return false; // pa acaba de chocar: una lectura que no se enteró no vale en este pedido
  const l = g._lectura ?? { hora: E.REPARTO_CUPOS_FIJOS && fijos ? fijos.getTime() : null, ventanas: get(g, "ventanas", []) || [] };
  if (!vencidaPorLectura(m, l, fechaMarcas(state))) return false;
  BORRADAS.set(clave, m);
  return true;
}

/** Lo mismo para la marca de Claude: el cupo volvió antes de la hora (cupo-volvio.ts), según lo que dejó Trama en `uso.json`. */
function volvioClaude(clave: string, m: Marca, cuenta: string | null, state: string, now: Date): boolean {
  if (E.REPARTO_CUPOS_FIJOS || E.REPARTO_MARCA_FIRME === "1") return false;
  const firme = firmeHasta(m);
  const desde = Number.isFinite(firme) ? firme : fechaMarcas(state);
  if (desde === null) return false;
  const corte = { desde: desde / 1000, ventanas: m.ventana ? [{ ventana: m.ventana }] : [] };
  if (!volvioAntes(leerUsoClaude(E.PA_STATE || estadoPaPlat(), cuenta, E, home()), corte, now.getTime() / 1000)) return false;
  BORRADAS.set(clave, m);
  return true;
}

function aplicarAgotados(d: Obj, state: string, now: Date): Obj {
  const ag = leerAgotados(state, now);
  if (!Object.keys(ag).length) return d;
  const marcas = leerMarcas(state);
  for (const s of get(d, "suscripciones", [])) {
    const sf = suf(cuentaDe(s));
    if (provDe(s) === "claude" && CLAUDE_OFICIAL + sf in ag && !volvioClaude(CLAUDE_OFICIAL + sf, marcas[CLAUDE_OFICIAL + sf]!, sf ? cuentaDe(s) : null, state, now)) {
      const hasta = ag[CLAUDE_OFICIAL + sf];
      s.agotado = hasta;
      const vs = verdad(get(s, "ventanas")) ? s.ventanas : [ventana("5h", null, null), ventana("7d", null, null)];
      s.ventanas = vs.map((w: Obj) => ventana(w.id, 1.0, vuelveMarcada(w, hasta)));
    }
    for (const g of get(s, "grupos", []) || []) {
      const clave = pyStr(get(g, "id", "")) + sf;
      if (clave in ag) {
        const m = marcas[clave]!;
        if (ganaLaLectura(d, g, clave, m, state)) continue;
        const hasta = ag[clave];
        g.agotado = hasta;
        const vs: Obj[] = verdad(get(g, "ventanas")) ? g.ventanas : [ventana("5h", null, null)];
        // Sólo la ventana que causó el corte vale llena: la otra conserva lo medido (las 5 h agotadas no dejan la semana en 0 % libre ni
        // hacen decir que vuelve con la semana).
        const causa = m.ventana && vs.some((w) => w.id === m.ventana) ? m.ventana : causaDe(vs, hasta, now);
        g.ventanas = vs.map((w) => (w.id === causa ? ventana(w.id, 1.0, vuelveMarcada(w, hasta)) : w));
      }
    }
  }
  return d;
}

const CLAUDE_OFICIAL = "claude-oficial";

export function grupoDeModelo(mid: unknown): string | null {
  const m = pyStr(mid || "").toLowerCase();
  if (m.startsWith(OC_GO_PREFIJO)) return m;
  if (m.startsWith(NVIDIA_PREFIJO)) return null; // NVIDIA NIM: límite por minuto y por modelo; se enfría ese modelo, no hay grupo
  if (m === "opencode-free" || m.startsWith("opencode:")) return "opencode-free";
  for (const [prov, gid] of Object.entries(DSH_GRUPOS)) if (prov !== "opencode-prog" && (m === gid || m.startsWith(`dsh:${prov}/`))) return gid;
  if (m.startsWith("codex:")) return "codex";
  if (m === "grok" || m.startsWith("grok:")) return "grok";
  for (const [gid, , , bases] of [...GRUPOS_GOOGLE, ...gruposOpenai()]) if (m === gid || bases.some((b) => m === b || m.startsWith(b + "-"))) return gid;
  if (m.startsWith("agy:")) return idGrupo(m.slice(4)); // un modelo que esta cuenta de agy ofrece y la tabla no conoce: su grupo sale del nombre
  if (m === CLAUDE_OFICIAL || m.startsWith("claude-")) return CLAUDE_OFICIAL;
  return null;
}

function leerEnfriados(state: string, now: Date): Obj {
  let d: unknown;
  try {
    d = leerJson(readFileSync(path.join(state, "enfriado.json"), "utf8"));
  } catch {
    return {};
  }
  const out: Obj = {};
  for (const [mid, v] of esDict(d) ? Object.entries(d) : []) {
    const dt = parseIso(esDict(v) ? get(v, "hasta") : null);
    if (dt && dt > now) out[mid.toLowerCase()] = iso(dt);
  }
  return out;
}

async function enfriar(mid0: string, horas: number, now: Date): Promise<number> {
  const mid = (mid0 || "").trim().toLowerCase();
  if (!mid) {
    err("--enfriar quiere un id de modelo");
    return 2;
  }
  const hasta = new Date(now.getTime() + horas * 3600_000);
  const state = stateDir();
  try {
    mkdirSync(state, { recursive: true });
    const f = path.join(state, "enfriado.json");
    await bloqueo(f, () => {
      const actuales = leerEnfriados(state, now);
      actuales[mid] = iso(hasta);
      const o: Obj = {};
      for (const [k, v] of Object.entries(actuales)) o[k] = { hasta: v };
      grabarJson(f, o);
    });
  } catch (e) {
    err(`no pude guardar la marca: ${textoError(e)}`);
    return 1;
  }
  console.log(`${mid} enfriado hasta ${iso(hasta)}`);
  return 0;
}

// --- límite gratis de OpenCode -----------------------------------------------------------------------
// "Free usage limit reached" es de TODA la cuenta: agota el grupo opencode-free entero (24 h, o el "retrying in N" del mensaje).
// El "usage limit" con que opencode corta a un worker `-m opencode:*` también es de toda la cuenta; sin hora, el grupo vuelve en
// 5 h (las mismas que pa enfría al modelo). OJO: el mensaje de pa ("OpenCode cortó por límite de uso") no alcanza: también sale
// por un 429 de un solo modelo, y ahí el grupo no se toca (pa sigue con el siguiente de `-m a,b`).
const RE_LIMITE_GRATIS = /Free usage (?:limit|exceeded)|FreeUsageLimit|provider\.free-limit/i;
const RE_LIMITE_CUENTA = /usage limit/i;
const RE_VUELTA = /retry(?:ing)?\s+in\s+(\d+(?:[.,]\d+)?)\s*(h|hours?|m|min|minutes?|s|secs?|seconds?)?/i;

/** `sys.stdin.read()`: todo lo que llega por stdin, como texto. */
async function leerStdin(): Promise<string> {
  process.stdin.setEncoding("utf8");
  let texto = "";
  for await (const trozo of process.stdin) texto += trozo;
  return texto;
}

/** Si la salida de OpenCode es el límite gratis de la cuenta ("Free usage limit reached", o el "usage limit" con que
 * opencode corta a un worker): cuándo vuelve (con "retrying in N" ésos, si no VENCE_FREE_H horas para el mensaje explícito
 * y VENCE_CORTE_H para el "usage limit"). null si no es ese mensaje. */
function limiteGratisOpencode(texto: string, now: Date): Date | null {
  const t = texto || "";
  const gratis = RE_LIMITE_GRATIS.test(t);
  if (!gratis && !RE_LIMITE_CUENTA.test(t)) return null;
  const m = RE_VUELTA.exec(t);
  if (m) {
    const n = Number(m[1]!.replace(",", "."));
    const u = (m[2] ?? "s").toLowerCase();
    const seg = n * (u.startsWith("h") ? 3600 : u.startsWith("m") ? 60 : 1);
    return new Date(now.getTime() + Math.max(seg, 60) * 1000);
  }
  return new Date(now.getTime() + (gratis ? VENCE_FREE_H : VENCE_CORTE_H) * 3600_000);
}

/** Marca agotado el grupo `opencode-free` entero si `texto` es el límite gratis de OpenCode. 0 si lo marcó, 1 si el texto no lo era. */
async function agotarGratisOpencode(texto: string, cfg: Obj, now: Date): Promise<number> {
  const hasta = limiteGratisOpencode(texto, now);
  if (!hasta) return 1;
  return agotar("opencode-free", iso(hasta), cfg, now);
}

/** Pedido mínimo a un modelo gratis de OpenCode para enterarse del límite sin quemar una corrida de worker (gasta cupo: sólo a mano).
 * Si dice "Free usage limit", marca el grupo (0); si contesta, lo deja como está (1). */
async function sondearOpencode(cfg: Obj, now: Date): Promise<number> {
  const exe = opencodeBin();
  if (!exe) {
    err("opencode no está instalado");
    return 2;
  }
  const gratis = opencodeGratis(now);
  const modelo = gratis.find((m) => m.endsWith("-free")) ?? gratis[0] ?? "big-pickle";
  const cwd = mkdtempSync(path.join(os.tmpdir(), "reparto-sondeo-"));
  const r = correrCapturado(exe, ["run", "-m", "opencode/" + modelo, "OK"], { timeoutS: 120, cwd });
  rmSync(cwd, { recursive: true, force: true });
  if (r.error) {
    err(`no pude sondear opencode: ${textoError(r.error)}`);
    return 2;
  }
  if ((await agotarGratisOpencode((r.stdout ?? "") + (r.stderr ?? ""), cfg, now)) === 0) return 0;
  // OpenCode no informa % usado: que conteste es la única lectura buena que hay, y le gana a una marca anterior
  const m = leerMarcas(stateDir())["opencode-free"];
  if (m && leerAgotados(stateDir(), now)["opencode-free"]) {
    BORRADAS.set("opencode-free", m);
    console.log("opencode contesta: borro la marca de agotado del grupo opencode-free");
  } else console.log("opencode contesta: el grupo opencode-free no se toca");
  return 1;
}

/** Un grupo cuyo cupo se mide por ventanas (agy y Codex; los de OpenCode y dsh no se miden). */
const grupoConCupo = (gid: string): boolean => [...GRUPOS_GOOGLE, ...gruposOpenai()].some((g) => g[0] === gid);

/** Las ventanas medidas de un grupo SIN las marcas de agotado, sólo de lo ya leído (nunca llama a agy ni a Codex). [] si no se sabe. */
function ventanasDelGrupo(cfg: Obj, gid: string, cuenta: string | null, now: Date): Obj[] {
  const antes = soloCaché;
  soloCaché = true;
  try {
    let subs: Obj[];
    if (E.REPARTO_CUPOS_FIJOS) subs = get(leerJson(readFileSync(E.REPARTO_CUPOS_FIJOS, "utf8")), "suscripciones", []);
    else if (gruposOpenai().some((g) => g[0] === gid)) subs = [cuposOpenai(cfg, now)];
    else {
      const c = suf(cuenta) ? (listaCuentas().find((x) => x.id === cuenta) ?? null) : null;
      subs = [cuposGoogle(cfg, stateDir(), now, c)];
    }
    for (const s of subs) if (suf(cuentaDe(s)) === suf(cuenta)) for (const g of get(s, "grupos", []) || []) if (get(g, "id") === gid) return get(g, "ventanas", []) || [];
  } catch {
    /* sin lectura */
  } finally {
    soloCaché = antes;
  }
  return [];
}

async function agotar(mid: string, hastaArg: string | null, cfg: Obj, now: Date, cuenta: string | null = null): Promise<number> {
  let gid = grupoDeModelo(mid);
  if (!gid) {
    err(`${mid} no es un modelo de agy, de codex, de grok, de dsh ni del Claude oficial, ni un grupo: no hay cupo que marcar`);
    return 1;
  }
  const state = stateDir();
  let hasta: Date | null = hastaArg ? parseIso(hastaArg) : null;
  if (hastaArg && !hasta) {
    err("--hasta quiere una fecha ISO (2026-10-23T15:00:00Z)");
    return 2;
  }
  if (!hasta && gid === "opencode-free") hasta = new Date(now.getTime() + VENCE_FREE_H * 3600_000);
  if (!hasta && gid.startsWith(OC_GO_PREFIJO)) hasta = new Date(now.getTime() + VENCE_GO_H * 3600_000);
  // La ventana que causó el corte y su hora de vuelta salen de lo medido (la caché: marcar no lee el cupo otra vez), no de la semanal por defecto
  let ventanas: Obj[] = [];
  if (gid !== CLAUDE_OFICIAL && grupoConCupo(gid)) ventanas = ventanasDelGrupo(cfg, gid, cuenta, now);
  if (!hasta && ventanas.length) {
    const causa = causaDe(ventanas, null, now);
    const v = parseIso(get(ventanas.find((w) => w.id === causa) ?? {}, "vuelve"));
    if (v && v > now) hasta = v;
    else if (causa === "5h") hasta = new Date(now.getTime() + VENCE_CORTE_H * 3600_000);
  }
  if (!hasta && gid === CLAUDE_OFICIAL) {
    try {
      const cand: Record<string, Date | null> = {};
      // Las ventanas que de verdad bloquean (llenas según los topes) mandan: con la semana llena y la de 5 h libre, vuelve con la semana.
      const llenas: Date[] = [];
      const mirar = (sus: Obj, gidV: string | null, v: Obj) => {
        const dt = parseIso(get(v, "vuelve"));
        if (!dt || dt <= now) return;
        cand[pyStr(get(v, "id"))] = dt;
        if (get(v, "usado") !== null && ventanaLlena(cfg, provDe(sus), gidV, v)) llenas.push(dt);
      };
      for (const sus of get(leerCupos(cfg, now), "suscripciones", [])) {
        if (suf(cuentaDe(sus)) !== suf(cuenta)) continue;
        if (gid === CLAUDE_OFICIAL && provDe(sus) === "claude") {
          const vs = ordenarPor((get(sus, "ventanas", []) as Obj[]).filter((v) => (parseIso(get(v, "vuelve")) || now) > now), (v) => [-(get(v, "usado") || 0)]);
          if (vs.length) cand["5h"] = parseIso(vs[0]!.vuelve);
          for (const v of get(sus, "ventanas", []) as Obj[]) mirar(sus, null, v);
        }
      }
      hasta = llenas.length ? new Date(Math.max(...llenas.map((d) => d.getTime()))) : cand["5h"] || cand["7d"] || null;
    } catch {
      hasta = null;
    }
  }
  if (!hasta) hasta = new Date(now.getTime() + 3600_000);
  gid += suf(cuenta);
  // La de Claude también queda anotada: si la persona usa un reset, la marca se cae con una lectura de esa ventana (volvioClaude).
  if (gid.startsWith(CLAUDE_OFICIAL) && !E.REPARTO_CUPOS_FIJOS) ventanas = get(cuposClaude(E.PA_STATE, now, suf(cuenta) ? (listaCuentas().find((x) => x.id === cuenta) ?? null) : null), "ventanas", []) as Obj[];
  const causa = ventanas.length ? causaDe(ventanas, hasta, now) : null;
  try {
    mkdirSync(state, { recursive: true });
    await bloqueo(path.join(state, "agotado.json"), () => {
      const ms = leerMarcas(state);
      ms[gid!] = marcaNueva(ms[gid!], now, hasta!, causa);
      grabarMarcas(state, ms, now);
      BORRADAS.delete(gid!);
    });
  } catch (e) {
    err(`no pude guardar la marca: ${textoError(e)}`);
    return 1;
  }
  console.log(`${gid} agotado hasta ${iso(hasta)}`);
  return 0;
}

/** Las cuentas de Google cuyo cupo lee `leerCupos` (null = la de siempre, sin cuenta), en el mismo orden. */
function cuentasGoogleALeer(): (Obj | null)[] {
  if (!agyDisponible()) return [];
  const cs = listaCuentas();
  if (cs.every((c) => c.defecto) && cs.length === 2) return [null];
  return cs.filter((c) => c.proveedor === "google");
}

/** Lanza juntas, con topes cortos, las lecturas lentas que van a hacer `leerCupos` y la tabla (sólo las que no tienen caché
 *  fresca) y deja las salidas en SALIDAS/SALIDAS_GET; desde acá, las funciones de siempre las toman en vez de lanzarlas de nuevo. */
async function leerEnParalelo(now: Date, elegir = false): Promise<LecturaCodex | null> {
  topesCortos = true;
  if (elegir) topeElegir = pyFloat(E.REPARTO_ELEGIR_S ?? 5);
  if (E.REPARTO_CUPOS_FIJOS) return null;
  const state = stateDir();
  const codex = prepararSesionCodex().then(prepararCupoCodex);
  const tareas: Promise<unknown>[] = grokPendiente ? [grokPendiente] : [];
  const pedir = (cmd: string, args: string[], o: { timeoutS: number; cwd?: string; env?: NodeJS.ProcessEnv }) => {
    const k = claveSalida(cmd, args, o.env);
    if (SALIDAS.has(k)) return;
    tareas.push(correrAsync(cmd, args, o).then((r) => void SALIDAS.set(k, r)));
  };
  try {
    for (const cuenta of cuentasGoogleALeer()) {
      if (agyPausado(state, cuenta)) continue;
      const env = envCuenta(cuenta);
      if (!cacheQuota(state, cuenta, now).fresca) pedir("agy", ARGS_QUOTA, { timeoutS: topeQuota(), cwd: os.tmpdir(), env });
      if (E.REPARTO_AGY_MODELOS_FIJO === undefined && !cacheAgyModelos(state, cuenta).fresca) pedir("agy", ["models"], { timeoutS: topeAgyModelos(), cwd: os.tmpdir(), env });
    }
    if (E.REPARTO_OPENCODE !== "0" && E.REPARTO_SIN_DSH !== "1" && !E.REPARTO_OPENCODE_FIJO) {
      const exe = opencodeBin();
      if (exe && !cacheOpencode(exe, now)) pedir(exe, ["models"], { timeoutS: topeOpencode() });
    }
    if (E.REPARTO_DSH !== "0" && E.REPARTO_SIN_DSH !== "1" && !E.REPARTO_DSH_FIJO && dshBin()) {
      const url = dshOllamaUrl();
      if (!cacheOllama(url, now) && !SALIDAS_GET.has(url + "/api/tags")) {
        const ms = Math.max(1, Math.round(pyFloat(E.REPARTO_DSH_CHEQUEO_S ?? 2) * 1000));
        tareas.push(
          fetch(url + "/api/tags", { signal: AbortSignal.timeout(ms) })
            .then((r) => (r.ok ? r.text() : null))
            .catch(() => null)
            .then((t) => void SALIDAS_GET.set(url + "/api/tags", t)),
        );
      }
    }
  } catch {
    /* lo que no se pudo preparar acá se lee como siempre, una tras otra */
  }
  await Promise.all(tareas);
  return codex;
}

function leerCupos(cfg: Obj, now: Date, codex?: LecturaCodex | null): Obj {
  const state = stateDir();
  const fijos = E.REPARTO_CUPOS_FIJOS;
  if (fijos) {
    const d = leerJson(readFileSync(fijos, "utf8"));
    if (!esDict(d)) throw new Error(`'${Array.isArray(d) ? "list" : typeof d}' object has no attribute 'setdefault'`);
    if (!("version" in d)) d.version = VERSION;
    return aplicarAgotados(d, state, now);
  }
  const cs = listaCuentas();
  let subs: Obj[];
  if (cs.every((c) => c.defecto) && cs.length === 2) {
    subs = [cuposClaude(E.PA_STATE, now)];
    if (agyDisponible()) subs.push(cuposGoogle(cfg, state, now));
    if (codexDisponible()) subs.push(cuposOpenai(cfg, now, codex));
    if (grokDisponible()) subs.push(cuposGrok());
    const nom: Obj = {};
    for (const c of cs) nom[c.id] = c.nombre;
    for (const x of subs) x.nombre = nom[x.id] ?? x.nombre;
  } else {
    subs = [];
    for (const c of cs) {
      if (c.proveedor === "claude") subs.push(cuposClaude(E.PA_STATE, now, c));
      else if (c.proveedor === "google" && agyDisponible()) subs.push(cuposGoogle(cfg, state, now, c));
      else if (c.proveedor === "chatgpt" && c.defecto && codexDisponible()) subs.push(cuposOpenai(cfg, now, codex));
      else if (c.proveedor === "grok" && c.defecto && grokDisponible()) subs.push(cuposGrok());
      else {
        const nota =
          c.proveedor === "chatgpt" && c.defecto
            ? "codex no está instalado o no tiene login (codex login): no se reparte"
            : c.proveedor === "chatgpt"
              ? `el cupo de codex sólo se lee de la cuenta de siempre: esta no se reparte (sí sirve con pa --cuenta ${c.id})`
              : c.proveedor === "google"
                ? "agy no está instalado: no se reparte"
                : "proveedor sin lectura de cupo: no se reparte";
        subs.push({ id: c.id, nombre: c.nombre, proveedor: c.proveedor, cuenta: c.id, ventanas: [ventana("5h", null, null), ventana("7d", null, null)], nota });
      }
    }
  }
  return aplicarAgotados({ version: VERSION, leido: iso(now), suscripciones: subs }, state, now);
}

// --- reparto -----------------------------------------------------------------------------------------
function hastaFin(hasta: unknown): Date | null {
  if (!verdad(hasta)) return null;
  const f = typeof hasta === "string" ? fechaDe(hasta) : null;
  if (!f) return null;
  const d = new Date(f[0], f[1] - 1, f[2] + 1, 0, 0, 0, 0);
  if (f[0] < 100) d.setFullYear(f[0]);
  return d;
}

function hastaDe(cfg: Obj, gid: string, g: Obj | null | undefined): unknown {
  if (gid in cfg.hasta_pisado) return cfg.hasta_pisado[gid];
  return get(g || {}, "hasta") || get(cfg.grupos_hasta, gid);
}

function horasHasta(vuelve: unknown, now: Date): number | null {
  const dt = parseIso(vuelve);
  return dt ? Math.max(0.0, (dt.getTime() - now.getTime()) / 1000 / 3600.0) : null;
}

function urgenciaVentana(v: Obj, now: Date, topeH: number | null = null): number | null {
  if (get(v, "usado") === null) return null;
  const libre = 1 - v.usado;
  let h = horasHasta(get(v, "vuelve"), now);
  if (h === null) h = v.id === "5h" ? 2.5 : 84.0;
  if (topeH !== null) h = Math.min(h, topeH);
  return libre * Math.min(1.0, HORIZONTE_H / Math.max(h, 1.0));
}

// --- plan y ritmo ------------------------------------------------------------------------------------
const diaLocal = (now: Date) => fechaLocal(now);
export const rutaPlan = () => path.join(stateDir(), "plan.json");
export type { Plan };
export const planLeer = (now: Date, ruta = rutaPlan()): Plan => leerPlan(now, ruta);
export const planGrabar = (plan: Plan, now: Date, ruta = rutaPlan()): void => grabarPlan(plan, now, ruta);

function planDe(cfg: Obj, now: Date): Plan {
  if (!("plan" in cfg)) cfg.plan = planLeer(now);
  return cfg.plan;
}

/**
 * El modo de gasto vigente (modo-gasto.ts) sobre la config, para toda elección: `ahorrar` corre con el perfil `ahorro` (o `agresivo`, que ya lo es)
 * y el effort más bajo que alcanza; `gastar`, con `rendimiento`, el effort que mejor mide y 10 % de la ventana de 5 h guardado para el chat.
 * Si el cupo que esperaba se reinició antes de su hora, el modo termina ahí y queda grabado.
 */
const RESERVA_5H_GASTAR = 0.1;
function aplicarModo(cfg: Obj, cupos: Obj, now: Date): void {
  if (cfg._modo !== undefined) return;
  let plan = planDe(cfg, now);
  if (reinicioAdelantado(plan, cupos)) {
    plan = cfg.plan = ponerModo(plan, "normal");
    try {
      planGrabar(plan, now);
    } catch {
      /* sin poder grabar, esta elección igual va en normal */
    }
  }
  cfg._modo = modoDePlan(plan);
  if (cfg._modo === "ahorrar" && !PERFILES[cfg.perfil]!.costo_primero) cfg.perfil = "ahorro";
  if (cfg._modo === "gastar") {
    cfg.perfil = "rendimiento";
    if (cfg.reserva_lider_5h === null || cfg.reserva_lider_5h === undefined) cfg.reserva_lider_5h = RESERVA_5H_GASTAR;
  }
}

/**
 * El effort que pide el modo para un candidato, entre los que tiene permitidos: en ahorro el más bajo que igual pasa el piso del tipo; en gastar, el
 * de mejor calidad desde el del tipo hasta xhigh. Sin curva por effort no se adivina: el del tipo. Uno con mal historial en ese tipo no se elige.
 */
function effortDeModo(modo: ModoGasto | undefined, eTipo: string, efs: string[], mapa: MapaEf, base: number, minimo: number, sirve: (e: string) => boolean): string {
  if ((modo !== "ahorrar" && modo !== "gastar") || !Object.keys(mapa).length) return eTipo;
  const orden = EFFORTS_AA.filter((e) => e !== "max" && efs.includes(e));
  const i = EFFORTS_AA.indexOf(eTipo);
  const q = (e: string) => calidadEnEffort(mapa, e, base);
  if (modo === "ahorrar") return orden.find((e) => EFFORTS_AA.indexOf(e) < i && q(e) >= minimo && sirve(e)) ?? eTipo;
  return orden.filter((e) => EFFORTS_AA.indexOf(e) > i && sirve(e)).reduce((a, e) => (q(e) > q(a) ? e : a), eTipo);
}

function fechasDe(texto: string, now: Date): string[] {
  const hoy = diaLocal(now);
  const out: string[] = [];
  for (let tok of texto.split(",").filter((x) => x.trim()).map((x) => x.trim().toLowerCase())) {
    tok = tok.replace(/mañana/g, "manana").replace(/pasado manana/g, "pasado");
    if (tok === "hoy") out.push(hoy);
    else if (tok === "manana") out.push(sumarDias(hoy, 1));
    else if (tok === "pasado") out.push(sumarDias(hoy, 2));
    else {
      const i = tok.indexOf("..");
      const [a, z] = i < 0 ? [tok, ""] : [tok.slice(0, i), tok.slice(i + 2)];
      const f0 = fechaDe(a);
      const f1 = z ? fechaDe(z) : f0;
      if (!f0 || !f1) throw new Error(`fecha ${reprTexto(tok)} (quiero AAAA-MM-DD, hoy, manana, pasado o A..B)`);
      const d0 = f0.map((x, k) => String(x).padStart(k ? 2 : 4, "0")).join("-");
      const d1 = f1.map((x, k) => String(x).padStart(k ? 2 : 4, "0")).join("-");
      if (d1 < d0 || diasEntre(d0, d1) > PLAN_MAX_DIAS) throw new Error(`rango ${reprTexto(tok)}`);
      for (let k = 0; k <= diasEntre(d0, d1); k++) out.push(sumarDias(d0, k));
    }
  }
  if (!out.length) throw new Error("falta la fecha");
  for (const d of out) {
    if (d < hoy) throw new Error(`${d} ya pasó`);
    if (diasEntre(hoy, d) > PLAN_MAX_DIAS) throw new Error(`${d} está a más de ${PLAN_MAX_DIAS} días`);
  }
  return [...new Set(out)].sort();
}

function horasActivas(desde: Date, hasta: Date, ausentes: Set<string>): number {
  let cur = pared(desde);
  const fin = pared(hasta);
  let total = 0.0;
  while (cur < fin) {
    const sig = Math.min(Math.floor(cur / 86400000) * 86400000 + 86400000, fin);
    if (!ausentes.has(new Date(cur).toISOString().slice(0, 10))) total += (sig - cur) / 1000 / 3600.0;
    cur = sig;
  }
  return total;
}

function ritmoVentana(v: Obj, now: Date, plan: Plan, reserva = 0.0): Obj | null {
  if (get(v, "id") !== "7d" || get(v, "usado") === null) return null;
  const fin = parseIso(get(v, "vuelve"));
  if (fin === null) return null;
  const ini = new Date(fin.getTime() - 168 * 3600_000);
  let ausentes = new Set(plan.ausente);
  const h = Math.max(0.0, (fin.getTime() - now.getTime()) / 1000 / 3600.0);
  let tot = horasActivas(ini, fin, ausentes);
  if (tot <= 0) [ausentes, tot] = [new Set(), 168.0];
  const pasado = horasActivas(ini, new Date(Math.min(Math.max(now.getTime(), ini.getTime()), fin.getTime())), ausentes);
  const esperado = Math.max(RITMO_MIN_ESPERADO, Math.min(1.0, pasado / tot));
  const usadoW = reserva ? Math.min(1.0, v.usado / (1 - reserva)) : v.usado;
  let ratio = usadoW / esperado;
  if (plan.hoy === "gastar") ratio = Math.min(ratio, RATIO_GASTAR_HOY);
  else if (plan.hoy === "ahorrar") ratio = Math.max(ratio, RATIO_AHORRAR_HOY);
  const ha = horasActivas(now, fin, ausentes);
  const nivel = ratio > 1.1 ? "encima" : ratio < 0.9 ? "debajo" : "al-ritmo";
  const r: Obj = { usado: pyRound(v.usado, 4), usado_w: pyRound(usadoW, 4), esperado: pyRound(esperado, 4), ratio: pyRound(ratio, 3), h: pyRound(h, 2), h_activas: pyRound(ha, 2), nivel, forzado: plan.hoy };
  conFloat(r, "esperado", "ratio", "h", "h_activas");
  marcarSi(r, "usado", esFloat(v, "usado"));
  marcarSi(r, "usado_w", reserva ? true : esFloat(v, "usado"));
  return r;
}

/** El ratio que cuenta para el puntaje y la salud: sin castigar una semana recién reiniciada (ver EXCESO_DESDE_USADO). */
function ratioEfectivo(rt: Obj): number {
  if (rt.ratio <= 1 || rt.forzado === "ahorrar") return rt.ratio;
  const peso = Math.max(0.0, Math.min(1.0, (rt.usado_w - EXCESO_DESDE_USADO) / (EXCESO_ENTERO_USADO - EXCESO_DESDE_USADO)));
  return 1 + (rt.ratio - 1) * peso;
}

function puntosRitmo(rt: Obj, urg7: number, pesoRitmo: number, pesoBono: number, mult: number): [number, number] {
  const r = rt.ratio;
  if (r > 1) return [-pesoRitmo * mult * Math.min(ratioEfectivo(rt) - 1, TOPE_EXCESO), 0.0];
  const e = rt.esperado;
  const presion = (1 - r * e) / Math.max(1 - e, 0.02);
  const atras = Math.max(0.0, Math.min(1.0, presion - 1.0));
  const cerca = Math.max(0.25, Math.min(1.0, (96 - rt.h_activas) / 72.0));
  const s = atras * cerca;
  return [pesoBono * Math.max(0.0, s - urg7), s];
}

function reservaLiderDe(cfg: Obj): number {
  const r = cfg.reserva_lider;
  return r !== null && r !== undefined ? r : PERFILES[cfg.perfil]!.reserva_lider;
}
const reservaLiderFloat = (cfg: Obj) => (cfg.reserva_lider !== null && cfg.reserva_lider !== undefined ? esFloat(cfg, "reserva_lider") : true);

/** Lo que se guarda, fijo, de la ventana de 5 h de Claude para el líder: `reserva_lider_5h` de modelos.json o el del perfil. */
function reservaLider5hDe(cfg: Obj): number {
  const r = cfg.reserva_lider_5h;
  return r !== null && r !== undefined ? r : PERFILES[cfg.perfil]!.reserva_lider_5h;
}

/** Una muestra de `statusline/historial.jsonl`: % usado de la semanal (0-100) y su reinicio (epoch s). */
export type MuestraUso = { ts: number; sem: number; sem_reset: number };

/**
 * Lo que gastó el líder de la semanal de Claude por hora (fracción de la semana): la suba de `sem` entre muestras seguidas de la misma
 * semana, sólo en los tramos sin ningún worker del Claude oficial corriendo (`corridas`: [inicio, fin] en epoch s). Los tramos quietos
 * cuentan (gasto 0): la reserva se multiplica por horas activas, no por horas de trabajo. null con menos de `minH` horas sin workers.
 */
export function gastoLiderDe(muestras: MuestraUso[], corridas: [number, number][], minH = GASTO_LIDER_MIN_H): { porHora: number; horas: number } | null {
  const ms = [...muestras].sort((a, b) => a.ts - b.ts);
  let horas = 0;
  let gasto = 0;
  for (let i = 1; i < ms.length; i++) {
    const a = ms[i - 1]!;
    const b = ms[i]!;
    if (b.ts <= a.ts || Math.abs(b.sem_reset - a.sem_reset) > 3600 || b.sem < a.sem) continue;
    if (corridas.some(([ini, fin]) => ini < b.ts && fin > a.ts)) continue;
    horas += (b.ts - a.ts) / 3600;
    gasto += (b.sem - a.sem) / 100;
  }
  return horas >= minH && horas > 0 ? { porHora: gasto / horas, horas } : null;
}

/** [inicio, fin] (epoch s, con un minuto de margen) de los workers del Claude oficial en medicion.tsv que terminaron desde `desde`. */
function corridasClaude(desde: number): [number, number][] {
  const out: [number, number][] = [];
  try {
    const f = E.REPARTO_MEDICION || path.join(E.PA_STATE || path.join(os.homedir(), ".local", "state", "pa"), "medicion.tsv");
    let cols: Record<string, number> | null = null;
    for (const linea of readFileSync(f, "utf8").split("\n")) {
      if (linea === "") continue;
      const c = linea.split("\t");
      if (cols === null) {
        cols = {};
        c.forEach((n, i) => (cols![n] = i));
        continue;
      }
      const v = (n: string) => (n in cols! && cols![n]! < c.length ? c[cols![n]!]! : "");
      const cuenta = v("cuenta");
      if (!canonico(v("modelo"), v("effort"), v("fecha")).modelo.startsWith("claude-") || (cuenta !== "" && cuenta !== "claude")) continue;
      const fin = Date.parse(v("fecha")) / 1000;
      const dur = Number(v("duration_s"));
      if (!Number.isFinite(fin) || fin < desde) continue;
      out.push([fin - (Number.isFinite(dur) ? dur : 0) - 60, fin + 60]);
    }
  } catch {
    /* sin medicion.tsv: ningún worker */
  }
  return out;
}

/**
 * El gasto del líder medido en `statusline/historial.jsonl` (REPARTO_HISTORIAL lo cambia; 0 lo apaga) de los últimos GASTO_LIDER_DIAS días.
 * Con cupos fijos (REPARTO_CUPOS_FIJOS, los tests) el historial real no se mira salvo que REPARTO_HISTORIAL lo nombre.
 */
function medirGastoLider(now: Date): { porHora: number; horas: number } | null {
  if (E.REPARTO_HISTORIAL === "0" || (E.REPARTO_CUPOS_FIJOS && !E.REPARTO_HISTORIAL)) return null;
  const f = E.REPARTO_HISTORIAL || path.join(estadoPaPlat(), "statusline", "historial.jsonl");
  const hasta = now.getTime() / 1000;
  const desde = hasta - GASTO_LIDER_DIAS * 86400;
  const muestras: MuestraUso[] = [];
  let texto: string;
  try {
    texto = readFileSync(f, "utf8");
  } catch {
    return null;
  }
  for (const l of splitlines(texto.replace(/\r\n?/g, "\n"))) {
    if (!l.trim()) continue;
    let r: unknown;
    try {
      r = leerJson(l);
    } catch {
      continue;
    }
    if (!esDict(r) || !deLaCuenta(get(r, "config_dir"), null)) continue;
    const ts = get(r, "ts");
    const sem = get(r, "sem");
    const reset = get(r, "sem_reset");
    if (typeof ts !== "number" || ts < desde || ts > hasta || typeof sem !== "number" || typeof reset !== "number") continue;
    muestras.push({ ts, sem, sem_reset: reset });
  }
  return muestras.length >= 2 ? gastoLiderDe(muestras, corridasClaude(desde)) : null;
}

type GastoLider = { porHora: number; fuente: string };
/** Lo que gasta el líder por hora activa y de dónde sale: `gasto_lider_por_hora` de modelos.json, lo medido o el default. Una vez por cfg. */
function gastoLider(cfg: Obj, now: Date): GastoLider {
  if (cfg._gasto_lider) return cfg._gasto_lider as GastoLider;
  let g: GastoLider;
  if (esNum(cfg.gasto_lider_por_hora)) g = { porHora: cfg.gasto_lider_por_hora, fuente: "gasto_lider_por_hora de modelos.json" };
  else {
    const m = medirGastoLider(now);
    g = m
      ? { porHora: m.porHora, fuente: `medido en ${fmtF(m.horas, 0)} h sin workers de Claude de los últimos ${GASTO_LIDER_DIAS} días` }
      : { porHora: GASTO_LIDER_POR_HORA, fuente: "default: no hay historial de uso para medirlo" };
  }
  oculto(cfg, "_gasto_lider", g);
  return g;
}

/** La reserva del líder en la semanal de Claude y su cuenta: `tope` = reserva_lider, `h` = horas activas hasta el reinicio (null sin reinicio). */
export type ReservaLider = { reserva: number; tope: number; porHora: number; fuente: string; h: number | null };

/**
 * La reserva del líder en la semanal de Claude achica cerca del reinicio: min(reserva_lider, gasto del líder por hora × horas activas hasta
 * el reinicio de esa ventana). Con 37 min al reinicio queda ~1 %, no el 35 % del perfil. Sin fecha de reinicio, el tope.
 */
function reservaLiderAhora(cfg: Obj, w: Obj | null, now: Date): ReservaLider {
  const tope = reservaLiderDe(cfg);
  const g = gastoLider(cfg, now);
  const fin = parseIso(get(w || {}, "vuelve"));
  if (!tope || !fin || fin.getTime() <= now.getTime()) return { reserva: tope, tope, porHora: g.porHora, fuente: g.fuente, h: null };
  const h = horasActivas(now, fin, new Set(planDe(cfg, now).ausente));
  return { reserva: Math.min(tope, g.porHora * h), tope, porHora: g.porHora, fuente: g.fuente, h };
}

/** La reserva del líder de cada Claude con su cuenta (`--explicar`), y la fija de la ventana de 5 h. */
function textoReservasLider(cfg: Obj, cupos: Obj, now: Date): string {
  const claudes = (get(cupos, "suscripciones", []) as Obj[]).filter((s) => provDe(s) === "claude");
  const partes: string[] = [];
  for (const s of claudes) {
    const w = ((get(s, "ventanas", []) || []) as Obj[]).find((v) => get(v, "id") === "7d") ?? null;
    const t = textoReservaLider(reservaLiderAhora(cfg, w, now));
    partes.push(claudes.length > 1 ? `${pyStr(get(s, "nombre", get(s, "id")))}: ${t}` : t);
  }
  if (!partes.length) partes.push(textoReservaLider(reservaLiderAhora(cfg, null, now)));
  const r5 = reservaLider5hDe(cfg);
  return `${partes.join("; ")}. En la de 5 h: ${r5 ? `${pyRound(r5 * 100)} % fijo (reserva_lider_5h)` : "ninguna"}`;
}

/** «0,9 % = el menor entre 35 % (reserva_lider) y 1,5 % por hora × 0,6 h activas hasta el reinicio (default: …)». */
function textoReservaLider(r: ReservaLider): string {
  if (!r.tope) return "ninguna";
  const pctF = (f: number, d: number) => `${fmtF(f * 100, d).replace(".", ",")} %`;
  if (r.h === null) return `${pctF(r.reserva, 0)} (reserva_lider; sin fecha de reinicio no achica)`;
  return `${pctF(r.reserva, r.reserva < 0.1 ? 1 : 0)} = el menor entre ${pctF(r.tope, 0)} (reserva_lider) y ${pctF(r.porHora, 1)} por hora × ${fmtF(r.h, 1).replace(".", ",")} h activas hasta el reinicio (gasto del líder: ${r.fuente})`;
}

function minimoRelajado(cfg: Obj, tipo: string, minimo: number, _minimoFam: unknown, eTipo: string): [number, boolean] {
  if (!PERFILES[cfg.perfil]!.relaja || !(tipo in RELAJA_AHORRO)) return [minimo, false];
  const n = RELAJA_AHORRO[tipo];
  const q = typeof n === "string" && n in cfg.calidad ? calidadEnEffort(mapaEfforts(cfg, n), eTipo, cfg.calidad[n]) : viejaAAa(n);
  return q < minimo ? [q, true] : [minimo, false];
}

/** `rinde_de_modelos`: {tipo\tmodelo → [con_dato, ok]} de los últimos RINDE_DIAS días de medicion.tsv (el criterio de `pa --rinde`). REPARTO_MEDICION lo cambia (tests). */
function rindeDeModelos(now: Date): Map<string, [number, number]> {
  const out = new Map<string, [number, number]>();
  try {
    const f = E.REPARTO_MEDICION || path.join(E.PA_STATE || path.join(os.homedir(), ".local", "state", "pa"), "medicion.tsv");
    const desde = iso(new Date(now.getTime() - RINDE_DIAS * 86400_000))!.slice(0, 10);
    let cols: Record<string, number> | null = null;
    for (const linea of sinVentanasAbiertas(readFileSync(f, "utf8"), path.dirname(f), E, now).split("\n")) {
      if (linea === "") continue;
      const c = linea.split("\t");
      if (cols === null) {
        cols = {};
        c.forEach((n, i) => (cols![n] = i));
        continue;
      }
      const v = (n: string) => (n in cols! && cols![n]! < c.length ? c[cols![n]!]! : "");
      if (c.length < 5 || !/^[0-9]{4}-/.test(c[0]!) || c[0]!.slice(0, 10) < desde) continue;
      // una lectura (`leer=1`) cuenta por `bien` o, sin él, por `is_error`; una escritura sin integración que falló cuenta como no ok; el python congelado la ignora (divergencia a propósito)
      const d = datoDeFila({ leer: v("leer") === "1", integrada: v("integrada"), retrabajo: v("retrabajo"), bien: v("bien"), is_error: v("is_error"), corte: v("corte") });
      if (!d.dato) continue;
      // un solo nombre por modelo; el python congelado agrupa crudo
      const cn = canonico(v("modelo"), v("effort"), v("fecha"));
      // dos claves: `tipo\tmodelo` (la regla de lo que no gasta cupo, sin effort) y `tipo\tmodelo\teffort` (el mal historial, RINDE_MIN_N; lo medido, MEDIDO_MIN_N)
      for (const k of [`${v("tipo")}\t${cn.modelo}`, `${v("tipo")}\t${cn.modelo}\t${cn.effort}`]) {
        const [n, ok] = out.get(k) ?? [0, 0];
        out.set(k, [n + 1, ok + (d.ok ? 1 : 0)]);
      }
    }
  } catch {
    return new Map();
  }
  return out;
}

/** `costo_relativo`: cuánto cuesta gastar este candidato (perfil agresivo): lo gratis 0; Go y DeepSeek, su costo de modelos.json; el resto, el de su familia. */
function costoRelativo(c: Obj, cfg: Obj): number {
  if (c.proveedor === "local") return 0.0;
  if (c.proveedor === "dsh") {
    if (c.gratis) return 0.0;
    return verdad(c.plan_go) ? get(cfg.costo, "opencode-go", COSTO_GO) : get(cfg.costo, "dsh-pago", COSTO_DSH_PAGO);
  }
  return get(cfg.costo, c.familia, 0.3);
}

// --- el costo real medido (medicion.tsv) --------------------------------------------------------------
/** Los modelos de Opus: el ancla (los pesos de la tabla son relativos a Opus). */
const modelosOpus = () => {
  const actual = claudeActual("opus");
  return [actual, ...anterioresClaude(actual), "opus"];
};

/** Las filas de medicion.tsv (REPARTO_MEDICION lo redirige en los tests). */
function filasDeMedicion(now: Date): Fila[] {
  const f = E.REPARTO_MEDICION || path.join(E.PA_STATE || path.join(os.homedir(), ".local", "state", "pa"), "medicion.tsv");
  try {
    return leerMedicion(sinVentanasAbiertas(readFileSync(f, "utf8"), path.dirname(f), E, now));
  } catch {
    return [];
  }
}

/** Lo que hace falta para costingar un tipo: las filas y el ancla (el Opus del tipo: su US$ por corrida y su US$ por éxito). */
type ContextoCosto = { filas: Fila[]; desde: string; anclaUsd: number; anclaExito: number };

/** El contexto de costo (medicion.tsv): null si no hay medición (o si no hay Opus para anclar los pesos). */
function contextoCosto(tipo: string, now: Date): ContextoCosto | null {
  const filas = filasDeMedicion(now);
  if (!filas.length) return null;
  const desde = iso(new Date(now.getTime() - DIAS_COSTO * 86400_000))!.slice(0, 10);
  // el ancla es el Opus del tipo; si ese tipo no tiene corrida de Opus, el Opus de todos los tipos
  const opus = modelosOpus();
  let ancla = muestraTipo(filas, tipo, opus, desde);
  if (costoMedio(ancla) === null) ancla = muestraModelo(filas, opus, desde);
  const anclaUsd = costoMedio(ancla);
  if (anclaUsd === null) return null; // sin Opus no hay con qué comparar los pesos
  const tasaAncla = tasaOk(ancla);
  return { filas, desde, anclaUsd, anclaExito: anclaUsd / (tasaAncla !== null && tasaAncla > 0 ? tasaAncla : 1) };
}

/** El costo de un candidato: el medido (US$ por corrida y US$ por éxito) y, si no hay medida, la estimación con los pesos corregidos. */
type CostoCandidato = { usd: number; exito: number | null; porCorrida: number | null; porExito: number | null };

/** El peso corregido de la familia (Opus = 1): el medido, salvo que modelos.json haya puesto otro costo. */
function pesoCorregido(c: Obj, cfg: Obj): number {
  const fam = c.familia;
  const propio = fam in cfg.costo && cfg.costo[fam] !== COSTO[fam];
  return propio ? (cfg.costo[fam] as number) : pesoDe(fam);
}

/** El costo relativo corregido (Opus = 1): el de la familia con los pesos medidos; los locales y los de OpenCode/DeepSeek, el suyo. */
function costoRelativoCorregido(c: Obj, cfg: Obj): number {
  if (c.proveedor === "local") return 0.0;
  if (c.proveedor === "dsh") {
    if (c.gratis) return 0.0;
    return verdad(c.plan_go) ? get(cfg.costo, "opencode-go", COSTO_GO) : get(cfg.costo, "dsh-pago", COSTO_DSH_PAGO);
  }
  return pesoCorregido(c, cfg);
}

function costoDeCandidato(ctx: ContextoCosto | null, tipo: string, cand: Obj, cfg: Obj): CostoCandidato | null {
  if (!ctx) return null;
  const de = (modelo: string) => muestra(ctx.filas, { tipo, modelo, effort: cand.effort }, ctx.desde);
  let m = de(cand.modelo);
  // un Claude recién salido sin corridas suficientes cuesta lo que costaba el anterior de su familia
  if (costoMedio(m) === null) m = anterioresClaude(cand.modelo).map(de).find((x) => costoMedio(x) !== null) ?? m;
  const medido = costoMedio(m);
  // sin medida: el peso corregido de la familia (Opus = 1) por el costo medio medido de Opus
  const usd = medido !== null ? medido : costoRelativoCorregido(cand, cfg) * ctx.anclaUsd;
  // el US$ por éxito necesita corrida con dato (10 o más): sin eso no se cree
  const exito = usdPorExito(m);
  return {
    usd,
    exito,
    // lo que cuesta una corrida, relativo a Opus (la escala de los pesos de la tabla): lo que entra en el puntaje
    porCorrida: medido !== null ? medido / ctx.anclaUsd : costoRelativoCorregido(cand, cfg),
    // lo que cuesta un éxito, relativo a Opus: lo que ordena en el perfil agresivo
    porExito: exito !== null ? exito / ctx.anclaExito : null,
  };
}

/** Le pone a un candidato su costo real: `costo_real` y `usd_por_exito` en US$; `_costo_run` y `_costo_exito` son los relativos a Opus. */
function aplicarCostoCandidato(cand: Obj, costo: CostoCandidato | null): void {
  if (!costo) return;
  cand.costo_real = costo.usd;
  conFloat(cand, "costo_real");
  if (costo.exito !== null) {
    cand.usd_por_exito = costo.exito;
    conFloat(cand, "usd_por_exito");
  }
  if (costo.porCorrida !== null) Object.defineProperty(cand, "_costo_run", { value: costo.porCorrida, enumerable: false, writable: true, configurable: true });
  if (costo.porExito !== null) Object.defineProperty(cand, "_costo_exito", { value: costo.porExito, enumerable: false, writable: true, configurable: true });
}

/**
 * Lo que no gasta cupo (local, dsh/OpenCode) sin historial propio en ESE tipo sólo entra en TIPOS_GRATIS_SIN_DATOS (vuelve si no queda nada más).
 * Lo comparten `ahorro` y `agresivo`. En esos tipos entra SIN datos, pero no con datos malos: con 5 corridas o más y menos de 50 % ok se
 * descarta igual (medido el 2026-11-25: un gratis que fallaba 11 de 14 lecturas se seguía eligiendo). Sólo el TS: el python congelado no lo hace.
 */
function exigirHistorialSinCupo(c: Obj, tipo: string, rinde: Map<string, [number, number]>, perfil: string): void {
  if (c.proveedor !== "local" && c.proveedor !== "dsh") return;
  const [d, ok] = rinde.get(`${tipo}\t${canonico(c.modelo, c.effort).modelo}`) ?? [0, 0];
  c.historial = { n: d, ok_pct: d ? pyRound(100 * ok / d, 0) : null };
  if (c.descartado_por) return;
  if (TIPOS_GRATIS_SIN_DATOS.includes(tipo)) {
    if (d < RINDE_MIN_N || 100 * ok >= RINDE_MIN_OK * d) return;
    c.descartado_por = `mal historial en ${tipo}: ${c.nombre} no gasta cupo pero de ${d} corridas con dato sólo ${c.historial.ok_pct} % salió bien, y el perfil ${perfil} pide ${RINDE_MIN_OK} % o más (pa --rinde)`;
    c.duro = c.duro_historial = true;
    oculto(c, "_mal_historial", true);
    return;
  }
  if (d < RINDE_MIN_N || 100 * ok < RINDE_MIN_OK * d) {
    c.descartado_por = `sin historial en ${tipo}: ${c.nombre} no gasta cupo pero tiene ${d} corridas con dato (${d ? `${c.historial.ok_pct} % ok` : "sin dato"}), y para tareas que escriben el perfil ${perfil} pide ${RINDE_MIN_N} o más con ${RINDE_MIN_OK} % o más sin retrabajo (pa --rinde)`;
    c.duro = c.duro_historial = true;
  }
}

/**
 * Grok es nuevo y no dice cuánto cupo queda: hasta tener historial propio en ESE tipo sólo entra en TIPOS_GRATIS_SIN_DATOS, en cualquier perfil
 * (con `-m` corre lo que se le pida). Y en Windows no lee: ahí nada le impide escribir (docs/reglas/grok.md).
 */
function prudenciaGrok(out: Obj[], tipo: string, rinde: Map<string, [number, number]>): void {
  for (const c of out) {
    if (c.proveedor !== "grok" || c.descartado_por) continue;
    if (tipo === "lectura" && plataformaActual() === "win32") {
      c.descartado_por = "en Windows Grok no se ofrece para leer: no se le puede impedir que escriba";
      c.duro = true;
      oculto(c, "_no_sirve", true);
      continue;
    }
    if (TIPOS_GRATIS_SIN_DATOS.includes(tipo)) continue;
    const [d, ok] = rinde.get(`${tipo}\t${canonico(c.modelo, c.effort).modelo}`) ?? [0, 0];
    if (d >= RINDE_MIN_N && 100 * ok >= RINDE_MIN_OK * d) continue;
    c.historial = { n: d, ok_pct: d ? pyRound((100 * ok) / d, 0) : null };
    c.descartado_por = `sin historial en ${tipo}: ${c.nombre} tiene ${d} corridas con dato${d ? ` (${c.historial.ok_pct} % ok)` : ""} y para elegirlo solo hacen falta ${RINDE_MIN_N} o más con ${RINDE_MIN_OK} % o más sin retrabajo (pa --rinde); con -m corre igual`;
    c.duro = c.duro_historial = true;
  }
}

/** Lo medido de un candidato en ese tipo, a su effort: `{n, ok_pct}` con MEDIDO_MIN_N corridas con dato o más; si no, null. */
function medidoDe(c: Obj, tipo: string, rinde: Map<string, [number, number]>): { n: number; ok_pct: number } | null {
  const cn = canonico(c.modelo, c.effort);
  const [n, ok] = rinde.get(`${tipo}\t${cn.modelo}\t${cn.effort}`) ?? [0, 0];
  return n >= MEDIDO_MIN_N ? { n, ok_pct: pyRound((100 * ok) / n, 0) } : null;
}

/**
 * Lo medido pesa (todos los proveedores, todos los perfiles): a cada candidato con MEDIDO_MIN_N corridas con dato o más en ESE tipo y effort
 * le suma `medido` y PESO_MEDIDO × (ok% − RINDE_MIN_OK) / 50 al puntaje. Con menos corridas no cambia nada. El descarte por rendir poco
 * (MEDIDO_FUERA_OK) va en `elegir`, después del cierre por cupo, porque vuelve si no queda otro con cupo.
 */
function pesarMedido(out: Obj[], tipo: string, rinde: Map<string, [number, number]>): void {
  for (const c of out) {
    const m = medidoDe(c, tipo, rinde);
    if (!m) continue;
    const pts = pyRound((PESO_MEDIDO * (m.ok_pct - RINDE_MIN_OK)) / 50, 2);
    c.medido = { ...m, pts };
    if (typeof c.puntaje === "number") {
      c.puntaje = pyRound(c.puntaje + pts, 2);
      conFloat(c, "puntaje");
    }
  }
}

/**
 * Lo que dice el examen de obediencia pesa poco: a cada candidato con nota en obediencia.json le suma `puntosObediencia(nota, peso)`
 * (±peso, 0 sin dato) y deja `obediencia = {ok, total, nota, pts}`. Nunca descarta nada ni cambia el orden de los niveles de cupo.
 */
export function pesarObediencia(out: Obj[], obediencia: Obediencia, peso: number): void {
  for (const c of out) {
    const e = obediencia.modelos[claveObediencia(String(c.modelo ?? ""), (c.effort as string | null) ?? null)];
    if (!e || typeof e.nota !== "number") continue;
    const pts = puntosObediencia(e.nota, peso);
    c.obediencia = { ok: e.ok, total: e.total, nota: e.nota, pts };
    if (typeof c.puntaje === "number") {
      c.puntaje = pyRound(c.puntaje + pts, 2);
      conFloat(c, "puntaje");
    }
  }
}

/** ok% medido de un candidato (null sin MEDIDO_MIN_N corridas). */
const okMedido = (c: Obj): number | null => (c.medido ? (c.medido.ok_pct as number) : null);
/** No gasta cupo de Claude: Gemini/agy, Codex, OpenCode/dsh o local. */
const sinCupoClaude = (c: Obj): boolean => c.proveedor !== "claude";

/**
 * Opus no arranca de cero en frontend ni codigo-multi (cualquier perfil): se descarta como candidato; `-m` y `--seguir` no pasan por acá.
 * Con el modo «gastar» no se aplica: la persona pidió los mejores. El motivo dice lo medido de ESE modelo, no un número fijo de otra versión.
 */
function sinOpusDeCero(out: Obj[], tipo: string, modo: ModoGasto | undefined): void {
  if (!TIPOS_SIN_OPUS.includes(tipo) || modo === "gastar") return;
  for (const c of out) {
    if (c.familia !== "opus" || c.descartado_por) continue;
    const h = c.historial as { n: number; ok_pct: number } | undefined;
    const medido = h && h.n >= RINDE_MIN_N ? ` (${c.nombre}${c.effort ? ` ${c.effort}` : ""}: ${h.ok_pct} % sin retrabajo en ${h.n} corridas)` : "";
    c.descartado_por = `Opus no arranca ${tipo} de cero${medido}: es caro para empezar; sólo por -m, --seguir o con el modo gastar`;
    c.duro = true;
    oculto(c, "_politica", true);
  }
}

/** `aplicar_agresivo`: a cada candidato su costo, y la regla dura sobre `minimo_por_tipo`: lo que no gasta cupo sin historial propio sólo entra en TIPOS_GRATIS_SIN_DATOS (vuelve si no queda nada más). */
function aplicarAgresivo(out: Obj[], tipo: string, cfg: Obj, now: Date): void {
  const rinde = rindeDeModelos(now);
  for (const c of out) {
    // el costo real medido si lo hay (el US$ por éxito relativo a Opus: lo que ordena); si no, el de la familia
    c.costo = typeof c._costo_exito === "number" ? (c._costo_exito as number) : costoRelativo(c, cfg);
    conFloat(c, "costo");
    if (c.proveedor === "local" || c.proveedor === "dsh") {
      exigirHistorialSinCupo(c, tipo, rinde, "agresivo");
    }
  }
}

/** `ahorro`: la misma regla de historial que `agresivo` para lo que no gasta cupo (un modelo flojo no escribe código sólo porque su índice pasa el piso). */
function aplicarAhorro(out: Obj[], tipo: string, now: Date): void {
  const rinde = rindeDeModelos(now);
  for (const c of out) exigirHistorialSinCupo(c, tipo, rinde, "ahorro");
}

/** Una propiedad que no sale en el JSON. */
function oculto(o: Obj, k: string, v: unknown): void {
  Object.defineProperty(o, k, { value: v, enumerable: false, writable: true, configurable: true });
}

/** El costo base de un candidato (relativo a Opus): el de su familia o el medido por corrida; lo gratis, 0. */
const costoBase = (c: Obj, cfg: Obj): number => (typeof c._costo_base === "number" ? (c._costo_base as number) : costoRelativo(c, cfg));
/** ¿Es candidato de una suscripción paga con ventanas de cupo (Claude, Google/agy o OpenAI/Codex)? */
const esSuscripcion = (c: Obj): boolean => ["claude", "google", "openai", "grok"].includes(c.proveedor);
/** ¿La suscripción expone sus ventanas dentro de `grupos` (Google, OpenAI/Codex o cualquiera que traiga grupos)? */
const tieneGrupos = (s: Obj): boolean => provDe(s) === "google" || provDe(s) === "openai" || verdad(get(s, "grupos"));
/** Holgura de una suscripción: la de su semanal (la de 5 h sólo sin dato de la semanal); null si no hay dato. */
const holguraDe = (c: Obj): number | null => (typeof c._holgura === "number" ? (c._holgura as number) : null);
/** ¿La ventana semanal (7d) está sana? Sin exceso de ritmo (ratio <= 1,05) y con al menos 25 % libre. */
function semanalSano(c: Obj): boolean {
  if (!esSuscripcion(c)) return true;
  if (typeof c._libre7 === "number" && (c._libre7 as number) < UMBRAL_7D_APRETADO) return false;
  if (c.ritmo && typeof c.ritmo.ratio === "number" && ratioEfectivo(c.ritmo) > UMBRAL_RITMO_SANO) return false;
  return true;
}
/** ¿La suscripción está holgada? Semanal sana (la de 5 h no cuenta: es velocidad, no presupuesto). */
const suscripcionHolgada = (c: Obj): boolean => esSuscripcion(c) && semanalSano(c);
/** Nivel de salud de cupo para el perfil `ahorro`: 0 gratis, 1 semanal sana, 2 semanal apretada o encima del ritmo. */
function nivelCuotaAhorro(c: Obj, cfg: Obj): number {
  if (costoBase(c, cfg) === 0) return 0;
  if (!esSuscripcion(c)) return 1;
  if (!semanalSano(c)) return 2;
  return 1;
}

/**
 * El cupo semanal que se pierde (bono del ritmo) empuja a gastar ESE cupo, pero hacia el más barato de su grupo que alcance, nunca hacia
 * el más caro: a cada candidato vivo de una suscripción el bono le llega en proporción a (más barato del grupo / su costo). La urgencia del
 * reinicio de 5 h no se toca (es la de siempre, compartida con el python congelado).
 * Pasaba que, con el ritmo semanal de Claude bajo, Fable (x2,5) le ganaba a Neon (x0,35) por el bono que en realidad era para Sonnet.
 * El de un grupo con cupo aparte (GRUPOS_CUPO_APARTE: Argon) suma además PESO_PIERDE × lo que se pierde.
 */
function cupoQueSePierde(out: Obj[], cfg: Obj, aplicarBonos = true): void {
  const grupos = new Map<string, Obj[]>();
  for (const c of out) {
    if (c.descartado_por || !esSuscripcion(c)) continue;
    const l = grupos.get(c.clave) ?? [];
    l.push(c);
    grupos.set(c.clave, l);
  }
  for (const l of grupos.values()) {
    const min = Math.min(...l.map((c) => costoBase(c, cfg)));
    for (const c of l) {
      const costo = costoBase(c, cfg);
      const barato = costo <= min + 1e-9;
      oculto(c, "_mas_barato", barato);
      if (!aplicarBonos) continue;
      if (barato) {
        if (GRUPOS_CUPO_APARTE.includes(c.grupo) && (c._pierde as number) > 0) {
          const extra = PESO_PIERDE * (c._pierde as number);
          c.puntaje = pyRound(c.puntaje + extra, 2);
          c.ritmo_pts = pyRound(Number(get(c, "ritmo_pts", 0)) + extra, 2);
          conFloat(c, "puntaje", "ritmo_pts");
        }
        continue;
      }
      const parte = 1 - (min > 0 ? min / costo : 0);
      const sacaR = parte * Number(c._bono_ritmo ?? 0);
      const saca = sacaR;
      if (saca <= 0) continue;
      c.puntaje = pyRound(c.puntaje - saca, 2);
      if (sacaR > 0) c.ritmo_pts = pyRound(c.ritmo_pts - sacaR, 2);
      conFloat(c, "puntaje", "ritmo_pts");
    }
  }
}

/** ¿El cupo de este candidato se perdería? Claude: el ritmo empuja a gastarlo; otro grupo (Argon): lo que se pierde pasa PIERDE_MIN. Sólo el más barato del grupo. */
const seVaAPerder = (c: Obj): boolean =>
  c._mas_barato === true &&
  (c.proveedor === "claude" ? Number(get(c, "ritmo_pts", 0)) > 0 : GRUPOS_CUPO_APARTE.includes(c.grupo) && Number(c._pierde ?? 0) >= PIERDE_MIN);

/** `ahorro`: gana el más barato de los que pasan el piso; al más barato de un grupo cuyo cupo se pierde se le descuenta lo que se pierde
 * (Argon cerca de su reinicio con cupo de sobra cuesta casi 0: ese cupo no se puede guardar). */
function costoAhorro(c: Obj, cfg: Obj): number {
  const base = costoBase(c, cfg);
  if (c._mas_barato !== true) return base;
  const pierde = seVaAPerder(c) || GRUPOS_CUPO_APARTE.includes(c.grupo) ? Number(c._pierde ?? 0) : 0;
  return pyRound(base * (1 - Math.max(0, Math.min(1, pierde))), 4);
}

const efectivo = (_base: string, cfgEffort: string[], eTipo: string) => (cfgEffort.includes(eTipo) ? eTipo : cfgEffort[cfgEffort.length - 1]!);
const utilDe = (q: number, minimo: number) => PTS_POR_AA * (q <= minimo + MARGEN ? q : minimo + MARGEN - (q - minimo - MARGEN) * PESO_SOBRA);
const tipoEn = (tipo: string, pats: string[]) => pats.some((p) => fnmatchcase(tipo, p));
const nombreVentana = (wid: string) => (({ "5h": "de 5 h", "7d": "semanal" }) as Obj)[wid] ?? wid;

/**
 * `lista`: lo que la persona eligió para la tarea (`workers.<tipo>.opciones`). Salen candidatos sólo de ésos y no se les aplican las reglas
 * de «no conviene» (calidad, sin dato, uso_por_modelo, sólo a pedido, de pago); sí el cupo, lo apagado y lo que no sirve.
 */
function armarCandidatos(tipo: string, cfg: Obj, cupos: Obj, now: Date, effort: string | null = null, lista: Opcion[] | null = null): [Obj[], number, unknown] {
  const subs: Obj[] = get(cupos, "suscripciones", []);
  let claudes = subs.filter((s) => provDe(s) === "claude");
  if (!claudes.length) claudes = [{ id: "claude" }];
  let googles = subs.filter((s) => provDe(s) === "google");
  if (!googles.length) googles = [{ id: "google" }];
  if (!agyDisponible()) googles = [];
  // Con cupos fijos (tests) la lista de agy no viene en el archivo: REPARTO_AGY_MODELOS_FIJO la pone igual.
  else if (E.REPARTO_CUPOS_FIJOS && E.REPARTO_AGY_MODELOS_FIJO !== undefined) {
    const fijoMs = agyParsearModelos(E.REPARTO_AGY_MODELOS_FIJO);
    if (fijoMs.length) googles = googles.map((g) => (get(g, "agy_modelos") == null ? { ...g, agy_modelos: fijoMs } : g));
  }
  const openais = subs.filter((s) => get(s, "id") === "openai" || provDe(s) === "openai");
  const groks = subs.filter((s) => provDe(s) === "grok");

  const ofertasDsh = dshOfertas(cfg, now);
  if (!claudeInstalado()) claudes = [];
  // sin sesión la Claude de siempre no se ofrece; las cuentas agregadas (con `cuenta` propia) traen su propia carpeta y sesión
  else if (!claudeConSesion()) claudes = claudes.filter((c) => suf(get(c, "cuenta")) !== "");

  const carga = cargaPorGrupo(now);
  const rinde = rindeDeModelos(now);
  const gasto = gastoDeCupo(now);
  const enfriadosAgy = googles.length ? leerEnfriados(stateDir(), now) : {}; // `pa` enfría el modelo que agy rechazó (--enfriar)
  let eTipo: string = effort || get(cfg.effort_por_tipo, tipo, "high");
  if (eTipo === "max") eTipo = "xhigh";
  const minimoFam = get(cfg.minimo_por_tipo, tipo, "sonnet");
  let minimo: number = minimoFam in cfg.calidad && typeof minimoFam === "string" ? cfg.calidad[minimoFam] : esNum(minimoFam) ? minimoFam : viejaAAa(70);
  if (typeof minimoFam === "string" && minimoFam in cfg.calidad) minimo = calidadEnEffort(mapaEfforts(cfg, minimoFam), eTipo, minimo);
  [minimo, cfg._relajado] = minimoRelajado(cfg, tipo, minimo, minimoFam, eTipo);
  const out: Obj[] = [];
  const reserva = cfg.reserva;
  const perfil = PERFILES[cfg.perfil]!;
  const plan = planDe(cfg, now);
  const resLider = reservaLiderDe(cfg);
  const resLider5 = reservaLider5hDe(cfg);
  const sinRitmo = cfg._sin_ritmo;

  /** Lo que modelos.json (`reserva`) guarda libre de esa ventana de Claude: reemplaza a `llena`. */
  const reservaUsr = (w: Obj): number | null => {
    const r = esDict(reserva) ? get(reserva, w.id) : reserva;
    return r === undefined ? null : r;
  };
  /** Lo que se guarda para el líder: en la semanal achica cerca del reinicio (reservaLiderAhora), en la de 5 h es fija (reserva_lider_5h). */
  const reservaLid = (w: Obj): number => (w.id === "7d" ? (resLider ? reservaLiderAhora(cfg, w, now).reserva : 0) : w.id === "5h" ? resLider5 : 0);
  const reservaDe = (w: Obj): number | null => {
    const r = reservaUsr(w);
    const l = reservaLid(w);
    return l ? Math.max(r || 0.0, l) : r;
  };
  const vuelveTxt = (v: unknown): string => {
    const d = parseIso(v);
    return d ? `, vuelve en ${humano(horasHasta(v, now))} (${horaVuelve(d, now)})` : "";
  };

  // El costo real medido (medicion.tsv): null si no hay medición.
  const ctxCosto = contextoCosto(tipo, now);

  const hacer = (c: Familia, cuentaS: Obj, fijado: string | null = null) => {
    const [base, fam, nombre0, sus, gid, agyBase, efs0] = c;
    let nombre = nombre0;
    let efs = efs0;
    const claude = cuentaS;
    const grupos = new Map<unknown, Obj>();
    for (const g of get(cuentaS, "grupos", []) || []) grupos.set(get(g, "id"), g);
    const clVent: Obj = {};
    for (const w of get(cuentaS, "ventanas", []) || []) clVent[w.id] = w;
    const cuenta = cuentaDe(cuentaS);
    if (suf(cuenta)) nombre = `${nombre} · ${get(cuentaS, "nombre") || cuenta}`;
    const usrModelo = Boolean(cfg.calidad_usuario?.has(base));
    const usrFam = !usrModelo && Boolean(cfg.calidad_usuario?.has(fam));
    const usrEfFam = !usrModelo && verdad(cfg.calidad_effort_usuario?.[fam]);
    const aaDirecto = !usrModelo && !usrFam && !usrEfFam
      ? (cfg.calidad_modelo && base in cfg.calidad_modelo ? cfg.calidad_modelo[base] : aaCalidad(cfg.aa, base)?.[0] ?? null)
      : null;
    const aaModelo = aaDirecto !== null;
    const heredaDe = aaModelo ? aaHeredado(cfg.aa, base) : null;
    const tieneDato = usrModelo || usrFam || aaModelo || fam in cfg.calidad;
    const calidadMejor = usrModelo
      ? cfg.calidad[base]
      : usrFam || usrEfFam
        ? get(cfg.calidad, fam, 0)
        : aaModelo
          ? aaDirecto
          : fam in cfg.calidad
            ? cfg.calidad[fam]
            : calidadEstimada(base);
    const mapaEfx = usrModelo
      ? mapaEfforts(cfg, base)
      : usrFam || usrEfFam
        ? mapaEfforts(cfg, fam)
        : aaModelo
          ? mapaEfforts(cfg, base, base)
          : mapaEfforts(cfg, fam);
    const origenCand = usrModelo
      ? get(cfg.origen, base, "usuario")
      : usrFam
        ? get(cfg.origen, fam, "usuario")
        : aaModelo
          ? "artificial-analysis"
          : get(cfg.origen, fam, "estimada");
    let notaEffort: string | null = null;
    let ePerm: string | null;
    let modelo: string;
    let effortC: string | null;
    let eCal: string;
    let sinEfforts = false;
    let eModo = eTipo;
    const conModo = (disp: string[], id: (e: string) => [string, string]) => {
      const perm = effortsDe(cfg, base, fam);
      const sirve = (e: string) => {
        const [m, ef] = id(e);
        const cn = canonico(m, ef);
        const [n, ok] = rinde.get(`${tipo}\t${cn.modelo}\t${cn.effort}`) ?? [0, 0];
        return !(n >= RINDE_MIN_N && (100 * ok) / n < RINDE_MIN_OK);
      };
      eModo = effortDeModo(cfg._modo, eTipo, disp.filter((e) => perm === null || perm.includes(e)), mapaEfx, calidadMejor, minimo, sirve);
    };
    const fijoAgy = efs !== null && efs.length === 0; // un modelo de agy sin sufijo de esfuerzo (ej. claude-sonnet-4-6-thinking)
    if (efs !== null && sus === "google" && !fijoAgy && get(cuentaS, "agy_modelos") != null) {
      // el agy de esta cuenta ofrece otros modelos que los de siempre: sólo valen los esfuerzos que lista
      const ids = new Set((cuentaS.agy_modelos as Obj[]).map((m) => m.id));
      efs = efs.filter((e) => ids.has(`${agyBase}-${e}`));
      if (!efs.length) return;
    }
    if (sus === "claude" || efs === null) {
      const disp = efs && efs.length ? efs.filter((x) => EFFORTS_AA.includes(x)) : EFFORTS_AA;
      conModo(disp.length ? disp : EFFORTS_AA, (e) => [base, e]);
      [ePerm, notaEffort] = effortPermitido(cfg, base, fam, eModo, disp.length ? disp : EFFORTS_AA);
      [modelo, effortC] = [base, ePerm || eModo];
      eCal = effortC;
      // el esfuerzo que fijó la persona, mientras el modelo lo tenga prendido; si no, el de la tarea
      if (fijado && (effortsDe(cfg, base, fam)?.includes(fijado) ?? true)) {
        [effortC, eCal, ePerm, notaEffort, eModo] = [fijado, fijado === "max" ? "xhigh" : fijado, fijado, null, eTipo];
      }
    } else if (fijoAgy) {
      // Sin sufijo de esfuerzo: si AA lo midió directo vale su dato; si no, estimación conservadora con el esfuerzo low de su familia.
      [ePerm, notaEffort] = aaModelo ? [null, null] : [null, `calidad estimada: la de ${fam} al esfuerzo low (sin dato propio de este modelo)`];
      [modelo, effortC, eCal] = [base, null, aaModelo ? eTipo : "low"];
      // una lista de esfuerzos vacía en Ajustes lo apaga aunque su id no admita un esfuerzo aparte
      if (effortsDe(cfg, base, fam)?.length === 0) {
        [ePerm, notaEffort] = [null, `efforts_permitidos deja sin ningún effort a ${fam || base}`];
        sinEfforts = true;
      }
    } else {
      conModo(efs.filter((x) => EFFORTS_AA.includes(x)), (x) => [`${base}-${x}`, ""]);
      let e = efectivo(base, efs, eModo);
      [ePerm, notaEffort] = effortPermitido(cfg, base, fam, e, efs.filter((x) => EFFORTS_AA.includes(x)));
      e = ePerm || e;
      [modelo, effortC] = [`${base}-${e}`, null];
      eCal = e;
    }
    const hayMapa = Object.keys(mapaEfx).length > 0;
    const calidad = calidadEnEffort(mapaEfx, eCal, calidadMejor);
    const esEstimada = (fijoAgy && !aaModelo && !usrModelo) || !tieneDato;
    const cand: Obj = {
      modelo, effort: effortC, nombre, familia: fam, calidad,
      calidad_mejor: calidadMejor, calidad_por_effort: mapaEfx, effort_calidad: hayMapa ? eCal : null,
      efforts_posibles: hayMapa ? EFFORTS_AA.filter((x) => efs === null || efs.includes(x)) : [],
      cupo_libre: null, vuelve: null, puntaje: null, descartado_por: null,
      aviso: null, grupo: gid || "claude-oficial", cuenta, proveedor: sus,
      estimada: esEstimada, origen: esEstimada ? "estimada" : origenCand, nota_effort: notaEffort,
      // no es `estimada` (esa no se elige para código): compite con lo del anterior y se muestra como estimado
      ...(heredaDe ? { hereda_de: heredaDe } : {}),
    };
    if (ePerm === null && notaEffort && (!fijoAgy || sinEfforts)) {
      cand.descartado_por = `excluido en modelos.json (${notaEffort})`;
      cand.duro = true;
    }
    // El costo real de este candidato: lo medido en las corridas (medicion.tsv) y, si no hay medida, la estimación con los
    // pesos corregidos. `costo_real` y `usd_por_exito` van en US$; los relativos a Opus ordenan.
    aplicarCostoCandidato(cand, costoDeCandidato(ctxCosto, tipo, cand, cfg));
    cand.clave = cand.grupo + suf(cuenta);
    if (eModo !== eTipo && eCal === eModo) oculto(cand, "_effort_modo", eModo);
    let vents: Obj[];
    let topeH: number | null = null;
    if (sus === "claude") {
      vents = ["5h", "7d"].filter((w) => w in clVent).map((w) => clVent[w]);
      if (!vents.length) vents = [ventana("5h", null, null), ventana("7d", null, null)];
    } else {
      const g = grupos.get(gid);
      vents = [...(get(g || {}, "ventanas", []) as Obj[])];
      const hasta = hastaDe(cfg, gid!, g);
      const hf = hastaFin(hasta);
      if (hf !== null) {
        if (now >= hf) {
          cand.descartado_por = `vencido: el grupo "${get(g || {}, "nombre", gid)}" era hasta el ${pyStr(hasta)}`;
          cand.duro = true;
        } else topeH = (hf.getTime() - now.getTime()) / 1000 / 3600.0;
      }
      if (!vents.length) vents = [ventana("7d", null, null)];
    }
    // Un modelo sin dato de AA (familia nueva o no medida) queda visible en --tabla, pero reparto no lo elige solo para código.
    if (!lista && cand.estimada && !cand.duro && !cfg.tipos_poco_importantes.includes(tipo)) {
      cand.descartado_por = "sin dato de Artificial Analysis (calidad estimada: no se elige solo para código)";
      cand.duro = true;
    }
    if (!lista && calidad < minimo && !cand.duro) {
      cand.descartado_por = `calidad ${fn(calidad)} menor que la ${fn(minimo)} que pide ${tipo}`;
      cand.duro = true;
    } else if (!cand.duro && fam in cfg.solo_en && !cfg.solo_en[fam].includes(tipo)) {
      cand.descartado_por = `${nombre} sólo sirve para ${cfg.solo_en[fam].join(" y ")}`;
      cand.duro = true;
    }
    const [u, regla] = lista ? ["libre", null] : usoDe(modelo, cfg.uso_por_modelo, fam);
    if (!cand.duro && u === "poco_importante" && !cfg.tipos_poco_importantes.includes(tipo)) {
      cand.descartado_por = `${nombre} sólo sirve para tareas poco importantes (${cfg.tipos_poco_importantes.join(" y ")}); ${tipo} no lo es (modelos.json uso_por_modelo: ${regla})`;
      cand.duro = true;
    } else if (!cand.duro && u === "solo_final" && !cfg.tipos_finales.includes(tipo)) {
      cand.descartado_por = `${nombre} sólo sirve para tareas finales (${cfg.tipos_finales.join(" y ")}) porque su cupo se gasta muy rápido; ${tipo} no lo es (modelos.json uso_por_modelo: ${regla})`;
      cand.duro = true;
    }
    // Sólo a pedido (`pa -m`): reparto nunca lo elige solo, aunque modelos.json no lo excluya.
    if (!lista && !cand.duro && SOLO_A_PEDIDO.includes(String(base).toLowerCase())) {
      cand.descartado_por = "sólo a pedido con -m (reparto no lo elige solo)";
      cand.duro = true;
    }
    const x = excluidoPor(modelo, cfg.excluir, fam);
    if (x && !cand.duro) {
      cand.descartado_por = `excluido en modelos.json (excluir: ${x})`;
      cand.duro = true;
    }
    const nd = excluidoPor(modelo, noDisponibles(), fam);
    if (nd && !cand.duro) {
      cand.descartado_por = `no disponible ahora según pa (${nd})`;
      cand.duro = true;
    }
    if (sus === "google" && !cand.duro && modelo.toLowerCase() in enfriadosAgy) {
      cand.descartado_por = `agy lo rechazó (modelo que esta cuenta no ofrece): no es candidato hasta ${enfriadosAgy[modelo.toLowerCase()]}`;
      cand.duro = true;
    }
    // Hasta acá, lo que no es cupo: con la lista de la persona separa «no se puede usar» de «sin cupo».
    if (cand.descartado_por) oculto(cand, "_no_sirve", true);
    // Lo que frena por cupo, por ventana: la semanal descarta; la de 5 h hace esperar su reinicio con el mismo modelo si vuelve en
    // ESPERA_MAX_H o menos (cupo-ventana.ts) y si no descarta como siempre. El poco cupo de 5 h de agy para código cuenta como 5 h llena.
    type Freno = { ventana: string; vuelve: unknown; texto: string; duro?: boolean; agotado?: boolean };
    let freno5: Freno | null = null;
    if (sus === "google" && !cand.descartado_por && !verdad(get(grupos.get(gid) || {}, "agotado")) && tipoEn(tipo, cfg.agy_min_libre_tipos)) {
      const w5 = vents.find((w) => w.id === "5h" && get(w, "usado") !== null);
      if (w5 !== undefined && 1 - w5.usado < cfg.agy_min_libre_5h) {
        const texto = `poco cupo en agy: al grupo "${get(grupos.get(gid) || {}, "nombre", gid)}" le queda ${pyRound((1 - w5.usado) * 100)} % de la ventana de 5 h (para ${tipo} hace falta ${pyRound(cfg.agy_min_libre_5h * 100)} % o más)${vuelveTxt(get(w5, "vuelve"))}`;
        freno5 = { ventana: "5h", vuelve: get(w5, "vuelve"), texto, duro: true };
      }
    }
    const conocidas = vents.filter((w) => get(w, "usado") !== null);
    cand.ventanas = conocidas.map((w) => marcarSi({ id: w.id, libre: pyRound(1 - w.usado, 4), vuelve: get(w, "vuelve") }, "libre", esFloat(w, "usado")));
    if (conocidas.length) {
      const lib = minPor(conocidas, (w) => [1 - w.usado, get(w, "vuelve") || ""]);
      cand.cupo_libre = pyRound(1 - lib.usado, 4);
      marcarSi(cand, "cupo_libre", esFloat(lib, "usado"));
      cand.vuelve = get(lib, "vuelve");
    } else cand.aviso = "sin dato del cupo (no se descarta, pero no se sabe si queda)";
    if (conocidas.length < vents.length && conocidas.length) cand.aviso = `falta el dato de una ventana (${vents.filter((w) => get(w, "usado") === null).map((w) => w.id).join(", ")})`;
    const nombreSus = sus === "claude" ? pyStr(get(cuentaS, "nombre") || "Claude") : pyStr(get(grupos.get(gid) || {}, "nombre", gid));
    /** Si esa ventana frena al candidato: llena (topes_uso / llena), en reserva (Claude) o agotada por un corte de cupo. */
    const frenoDe = (w: Obj): Freno | null => {
      const libre = 1 - w.usado;
      const rw = reservaDe(w);
      if (sus === "claude" && rw !== null && rw !== undefined && libre <= rw) {
        const lid = reservaLid(w);
        const lider = lid > 0 && lid >= (reservaUsr(w) || 0);
        let texto: string;
        if (!lider) texto = `reserva comprometida: Claude ${nombreVentana(w.id)} al ${pyRound(w.usado * 100)} % (modelos.json guarda el ${pyRound(rw * 100)} %)`;
        else if (w.id === "5h") texto = `reserva del líder: a Claude ${nombreVentana(w.id)} le queda ${pyRound(libre * 100)} % y se guarda el ${pyRound(rw * 100)} % para la conversación (reserva_lider_5h)`;
        else {
          const rl = reservaLiderAhora(cfg, w, now);
          const cuenta = rl.reserva < rl.tope ? `, lo que gasta el líder en ${humano(rl.h)} activas hasta el reinicio; el tope es ${pyRound(rl.tope * 100)} %` : "";
          texto = `reserva del líder: a Claude ${nombreVentana(w.id)} le queda ${pyRound(libre * 100)} % y se guarda el ${fmtF(rw * 100, rw < 0.1 ? 1 : 0).replace(".", ",")} % para la conversación (reserva_lider${cuenta})`;
        }
        return { ventana: w.id, vuelve: get(w, "vuelve"), texto: texto + vuelveTxt(get(w, "vuelve")) };
      }
      const llena = sus !== "claude" ? ventanaLlena(cfg, sus, gid, w) : (reservaUsr(w) === null || reservaUsr(w) === undefined) && libre < cfg.llena;
      if (llena && sus !== "claude" && verdad(get(grupos.get(gid) || {}, "agotado"))) {
        // Codex agotado por corte de cupo: duro (ni de último recurso lo elige reparto hasta el reset)
        if (sus === "grok") return { ventana: w.id, vuelve: get(w, "vuelve"), texto: `Grok dijo que se acabó el cupo, vuelve en ${humano(horasHasta(get(w, "vuelve"), now))}`, duro: true, agotado: true };
        const texto = `ventana ${w.id} llena: ${sus === "openai" ? "codex" : "agy (429)"} dijo que se acabó el cupo, vuelve en ${humano(horasHasta(get(w, "vuelve"), now))}`;
        return { ventana: w.id, vuelve: get(w, "vuelve"), texto, duro: sus === "openai", agotado: true };
      }
      if (llena) return { ventana: w.id, vuelve: get(w, "vuelve"), texto: `ventana ${w.id} llena (${pyRound(w.usado * 100)} % usado)${vuelveTxt(get(w, "vuelve"))}` };
      return null;
    };
    if (!cand.descartado_por) {
      if (sus === "claude" && verdad(get(claude, "agotado")) && conocidas.length) {
        cand.descartado_por = `Claude dijo que se acabó el cupo (límite), vuelve en ${humano(horasHasta(get(conocidas[0]!, "vuelve"), now))}`;
      } else {
        let freno7: Freno | null = null;
        for (const w of conocidas) {
          const f = frenoDe(w);
          if (f && w.id === "5h") freno5 = freno5 ?? f;
          else if (f) freno7 = freno7 ?? f;
        }
        // la semanal manda sobre la 5 h (una 5 h llena puede esperar, una semanal llena no); un corte de cupo (429) es el de siempre
        const f = freno5?.agotado ? freno5 : (freno7 ?? freno5);
        if (f && f === freno5 && !f.agotado && esperaVentana("5h", f.vuelve, now)) {
          // 5 h = velocidad: no cambia el modelo ni el effort; si gana, pa lo deja en cola hasta el reinicio
          cand.espera = { ventana: "5h", vuelve: f.vuelve, texto: `${nombreSus} ${textoLlena("5h", f.vuelve, now)}` };
          oculto(cand, "_espera_por", f.texto);
        } else if (f) {
          cand.descartado_por = f.texto;
          if (f.duro) cand.duro = true;
          oculto(cand, "_freno", { ventana: f.ventana, vuelve: f.vuelve, sus: nombreSus });
        }
      }
    }
    // ¿Entra la tarea en lo que queda? La primera ventana en que el estimado de este tipo no cabe (gasto-cupo.ts). No entra: se descarta con el
    // motivo; si es la de 5 h y vuelve pronto, queda en cola como con la ventana llena.
    // Lo que otras corridas en curso todavía van a gastar no está libre (menos la parte que la lectura ya incluye).
    const lectura = sus === "claude" ? cuentaS._hora : (grupos.get(gid)?._lectura?.hora ?? null);
    const fijos = E.REPARTO_CUPOS_FIJOS ? parseIso(get(cupos, "leido")) : null;
    const lecturaS = typeof lectura === "number" ? lectura / 1000 : fijos ? fijos.getTime() / 1000 : null;
    for (const w of [...conocidas].sort((a, b) => (a.id === "7d" ? -1 : 0) - (b.id === "7d" ? -1 : 0))) {
      const libre = 1 - w.usado;
      const est = { ...gasto.de(tipo, cand.clave, w.id) };
      // un tope puesto a mano en modelos.json (topes_uso, reserva) dice hasta dónde quiere usarla la persona: le gana al piso, no a lo medido
      const tope = sus === "claude" ? reservaUsr(w) : topeUsoDe(cfg, sus, gid);
      if (!est.n && tope !== null && tope !== undefined) est.gasto = Math.min(est.gasto, sus === "claude" ? tope : 1 - tope / 100);
      const res = reservado(enCurso, cand.clave, lecturaS, (t) => gasto.de(t, cand.clave, w.id).gasto, (t) => gasto.dura(t, cand.clave));
      if (libre - res.total >= est.gasto - 1e-9) continue;
      const cual = w.id === "7d" ? "semanal" : "de 5 h";
      const cuanto = `~${fn(pyRound(est.gasto * 100, est.gasto < 0.1 ? 1 : 0))} % (${est.n ? `medido en ${est.n} corridas` : "piso fijo, sin corridas medidas"})`;
      const yaRes = res.n ? `, ${pyRound(res.total * 100)} % reservado por ${res.n} worker${res.n === 1 ? "" : "s"} en curso,` : "";
      const texto = `no entra: a ${nombreSus} le queda ${pyRound(libre * 100)} % de la ventana ${cual}${yaRes} y ${tipo} gasta ${cuanto}${vuelveTxt(get(w, "vuelve"))}`;
      oculto(cand, "_no_entra", { ventana: w.id, vuelve: get(w, "vuelve"), texto });
      if (cand.descartado_por || cand.espera) break;
      if (w.id === "5h" && esperaVentana("5h", get(w, "vuelve"), now)) {
        cand.espera = { ventana: "5h", por_estimacion: true, vuelve: get(w, "vuelve"), texto: `${nombreSus}: lo que queda de la ventana de 5 h no alcanza para ${tipo} (${pyRound(libre * 100)} % libre${yaRes}, gasta ${cuanto}), vuelve ${horaVuelve(parseIso(get(w, "vuelve"))!, now)}` };
        oculto(cand, "_espera_por", texto);
      } else {
        cand.descartado_por = texto;
        oculto(cand, "_freno", { ventana: w.id, vuelve: get(w, "vuelve"), sus: nombreSus, corto: `no entra ${tipo} en la ventana ${cual}` });
      }
      break;
    }
    // El límite semanal propio del modelo (Fable: «hasta 50 % del límite semanal»): agotado, ese modelo no se elige aunque la semana general tenga lugar.
    if (sus === "claude" && !cand.descartado_por) {
      const lm = limiteDeModelo(get(claude, "modelos"), modelo, now);
      if (lm) cand.descartado_por = `límite semanal de ${lm[0]} agotado (100 % usado)${lm[1] ? `, vuelve en ${humano(horasHasta(lm[1], now))}` : ""}`;
    }
    // Lo estimado y el mal historial (pa --rinde: 5 corridas o más de ese tipo, modelo y effort, con menos de la mitad sin retrabajo) no ganan por inteligencia:
    // su calidad cuenta como si apenas pasara el piso, y además restan.
    const cn = canonico(modelo, effortC);
    const [hd, hok] = rinde.get(`${tipo}\t${cn.modelo}\t${cn.effort}`) ?? [0, 0];
    if (hd) cand.historial = { n: hd, ok_pct: pyRound((100 * hok) / hd, 0) };
    const malHistorial = hd >= RINDE_MIN_N && 100 * hok < RINDE_MIN_OK * hd;
    const utilBase = utilDe(Number(calidad), minimo);
    const util = cand.estimada || malHistorial ? Math.min(utilBase, utilDe(minimo, minimo)) : utilBase;
    let castigo = cand.estimada ? PESO_ESTIMADA : 0.0;
    if (malHistorial) castigo += PESO_HISTORIAL * (1 - (100 * hok) / hd / RINDE_MIN_OK);
    let rt: Obj | null = null;
    let urg7: number | null = null;
    let libre5: number | null = null;
    let libre7: number | null = null;
    for (const w of vents) {
      let topeW = topeH;
      if (w.id === "7d" && !sinRitmo) {
        rt = ritmoVentana(w, now, plan, sus === "claude" ? reservaLid(w) : 0.0);
        if (rt && rt.h_activas < rt.h) topeW = topeH === null ? rt.h_activas : Math.min(topeH, rt.h_activas);
      }
      if (get(w, "usado") !== null) {
        const libre = 1 - w.usado;
        if (w.id === "5h") libre5 = libre;
        else if (w.id === "7d") {
          libre7 = libre;
          urg7 = urgenciaVentana(w, now, topeW);
        }
      }
    }
    // La holgura es la de la semanal (el presupuesto); la de 5 h sólo si no hay dato de la semanal. La de 5 h no pesa (2026-12-13): es
    // velocidad, y llena hace esperar su reinicio. La semana recién reiniciada no se aplasta por quedar 168 h.
    const holgura = libre7 ?? libre5;
    oculto(cand, "_libre7", libre7);
    oculto(cand, "_holgura", holgura);
    const urg = ESCALA_HOLGURA * (holgura ?? 0.0);
    cand.urgencia = pyRound(urg, 3);
    cand.carga = get(carga, cand.clave, 0);
    const multCosto = sinRitmo ? 1.0 : perfil.costo;
    // El costo que entra en el puntaje: el real medido por corrida (relativo a Opus, la escala de los pesos) si lo hay;
    // si no, el de la familia (o el costo por tarea de AA relativo a Opus para una familia nueva que no está en COSTO).
    let costoFamilia = get(cfg.costo, fam, null);
    if (costoFamilia === null) {
      const cM = aaModelo ? _num(aaBuscarExtras(cfg.aa, base)[eCal]?.cost) : null;
      const cO = aaModelo ? _num(aaBuscarExtras(cfg.aa, claudeActual("opus")).high?.cost) : null;
      costoFamilia = cM !== null && cO !== null && cM > 0 && cO > 0 ? pyRound(Math.max(0.05, Math.min(3.0, cM / cO)), 3) : 0.3;
    }
    const costoPuntaje = typeof cand._costo_run === "number" ? (cand._costo_run as number) : costoFamilia;
    let pts = pyRound(util + cfg.peso_urgencia * urg - multCosto * cfg.peso_costo * costoPuntaje - cfg.peso_carga * cand.carga - castigo, 2);
    oculto(cand, "_costo_base", costoPuntaje);
    oculto(cand, "_costo_familia", costoFamilia);
    oculto(cand, "_pierde", 0.0);
    if (rt) {
      const baseRitmo = urg7 !== null ? Math.min(urg, urg7) : urg;
      let [pR, sR] = puntosRitmo(rt, baseRitmo, cfg.peso_ritmo, cfg.peso_bono_ritmo, perfil.ritmo);
      pts += pR;
      if (rt.ratio <= 1) oculto(cand, "_pierde", sR);
      oculto(cand, "_bono_ritmo", Math.max(0.0, pR));
      if (sus === "claude" && perfil.sesgo) {
        pR -= perfil.sesgo * (1 - Math.max(sR, urg7 || 0.0));
        pts -= perfil.sesgo * (1 - Math.max(sR, urg7 || 0.0));
      }
      cand.ritmo = rt;
      cand.ritmo_pts = pyRound(pR, 2);
    } else if (sus === "claude" && perfil.sesgo && !sinRitmo) {
      pts -= perfil.sesgo;
      cand.ritmo_pts = -perfil.sesgo;
    }
    cand.puntaje = pyRound(pts, 2);
    conFloat(cand, "urgencia", "puntaje", "ritmo_pts");
    out.push(cand);
  };
  const poner = (c: Familia, cs: Obj) => {
    if (!lista) return hacer(c, cs);
    const [base, fam, nombre, sus, gid, agyBase, efs] = c;
    for (const o of lista) {
      if (sus === "claude" || !efs?.length) {
        if (o.modelo === base) hacer(c, cs, o.effort ?? null);
        continue;
      }
      // en los demás el esfuerzo va en el nombre
      const ef = efs.find((e) => o.modelo === `${base}-${e}`);
      if (ef) hacer([base, fam, nombre, sus, gid, agyBase, [ef]], cs);
    }
  };
  // Fable es un candidato más (calidad 93, costo 2,5× Opus): entra por calidad y cupo y sólo sale si Ajustes lo excluye (`excluir: ["fable"]`).
  const familias = familiasTodas().filter((c) => c[3] !== "grok");
  if (groks.length) familias.push(...filasGrok());
  for (const c of familias) {
    for (const cs of c[3] === "claude" ? claudes : c[3] === "openai" ? openais : c[3] === "grok" ? groks : googles) poner(filaClaude(c, cs), cs);
  }
  // Familias nuevas de Claude que ofrece el catálogo de esta cuenta y FAMILIAS_BASE no conoce: entran solas con sus efforts y AA (o estimadas).
  if (miraCatalogo()) {
    for (const cs of claudes) {
      const envCat = get(cs, "dir") ? { ...E, CLAUDE_CONFIG_DIR: pyStr(cs.dir) } : E;
      for (const m of modelosClaudeCuenta(envCat, home()) ?? []) {
        if (!m.principal) continue;
        const fam = (m.familia || familiaClaude(m.id) || m.id).toLowerCase();
        // de las familias conocidas entra sólo el actual (`filaClaude`); las anteriores siguen valiendo con -m
        if (esFamiliaClaude(fam)) continue;
        const nom = /^claude/i.test(m.nombre) ? m.nombre : `Claude ${m.nombre}`;
        const efs = m.efforts.length ? m.efforts.filter((e) => EFFORTS_AA.includes(e)) : null;
        poner([m.id, fam, nom, "claude", null, null, efs && efs.length ? efs : null], cs);
      }
    }
  }
  // Familias nuevas que lista `agy models` y FAMILIAS_BASE no conoce (incluidos Gemini nuevos, salvo Flash y Orchestrator): se agrupan por
  // base con sus efforts, entran en su grupo de cupo y toman calidad/costo de AA (o quedan visibles como estimadas, fuera de código).
  const familiaAgyNueva = (baseAgy: string, mid: string): string => {
    const f = familiaDe(mid);
    if (f) return f;
    if (baseAgy.startsWith("gemini-")) {
      const partes = baseAgy.slice("gemini-".length).split("-").filter(Boolean);
      for (let i = partes.length - 1; i >= 0; i--) if (/^[a-z][a-z0-9]*$/i.test(partes[i]!)) return partes[i]!.toLowerCase();
      return baseAgy.toLowerCase();
    }
    return "agy";
  };
  const nombreAgyNuevo = (baseAgy: string, raw: string, esGem: boolean): string => {
    const limpio = raw.replace(/\s*\((?:low|medium|high|xhigh)\)\s*$/i, "").trim();
    const siglas: Record<string, string> = { gpt: "GPT", oss: "OSS" };
    const bonito = !limpio || limpio.toLowerCase() === baseAgy.toLowerCase() || limpio.toLowerCase().startsWith(baseAgy.toLowerCase() + "-")
      ? baseAgy.split("-").filter(Boolean).map((p) => siglas[p.toLowerCase()] ?? (/^\d/.test(p) ? p : p[0]!.toUpperCase() + p.slice(1))).join(" ")
      : limpio;
    return esGem || /\(por google\)/i.test(bonito) ? bonito : `${bonito} (por Google)`;
  };
  for (const cs of googles) {
    const agrupados = new Map<string, { nombre: string; efforts: string[] }>();
    const sueltos: { id: string; nombre: string }[] = [];
    for (const m of (get(cs, "agy_modelos", []) || []) as { id: string; nombre: string }[]) {
      if (esAgyIgnorado(m.id)) continue;
      if (FAMILIAS_BASE.some((f) => f[3] === "google" && (m.id === f[5] || (f[5] && m.id.startsWith(f[5] + "-") && f[6]!.includes(m.id.slice(f[5]!.length + 1)))))) continue;
      const sufEf = /^(.+)-(low|medium|high|xhigh)$/.exec(m.id);
      if (sufEf) {
        const [, baseAgy, ef] = sufEf;
        const g = agrupados.get(baseAgy!) ?? { nombre: m.nombre, efforts: [] };
        if (!g.efforts.includes(ef!)) g.efforts.push(ef!);
        agrupados.set(baseAgy!, g);
      } else {
        sueltos.push(m);
      }
    }
    for (const [baseAgy, g] of agrupados) {
      const mid = agyIdReparto(baseAgy);
      const fam = familiaAgyNueva(baseAgy, mid);
      const nom = nombreAgyNuevo(baseAgy, g.nombre, baseAgy.startsWith("gemini-"));
      const efs = EFFORTS_AA.filter((e) => g.efforts.includes(e));
      poner([mid, fam, nom, "google", idGrupo(nom || baseAgy), baseAgy, efs], cs);
    }
    for (const m of sueltos) {
      const mid = agyIdReparto(m.id);
      const fam = familiaDe(mid);
      poner([mid, fam || "agy", `${m.nombre} (por Google)`, "google", idGrupo(m.nombre || m.id), m.id, []], cs);
    }
  }
  // Un Claude elegido que no es el actual de su familia (el catálogo ya no lo ofrece como fila).
  for (const o of lista ?? []) {
    if (!o.modelo.startsWith("claude-") || out.some((c) => c.modelo === o.modelo)) continue;
    const fam = familiaClaude(o.modelo) || familiaDe(o.modelo) || o.modelo;
    for (const cs of claudes) hacer([o.modelo, fam, nombreClaudeDeId(o.modelo), "claude", null, null, null], cs, o.effort ?? null);
  }
  for (const loc of cfg.locales as Obj[]) {
    // Qwen 4 sólo entra como último recurso para mecánico, o si la persona lo eligió.
    if (lista ? !lista.some((o) => o.modelo === loc.id) : loc.id === QWEN4_LOCAL) continue;
    let [calidad, origen] = calidadOrigen(cfg, loc.id, false);
    if (origen === "estimada") calidad = viejaAAa(35);
    const cand: Obj = {
      estimada: origen === "estimada", origen, modelo: loc.id, effort: null, nombre: get(loc, "nombre", loc.id), familia: "local",
      calidad, cupo_libre: 1.0, vuelve: null, puntaje: null, descartado_por: null,
      aviso: null, grupo: "local", urgencia: 0.0, cuenta: null, proveedor: "local", clave: "local",
    };
    if (!lista && calidad < minimo) {
      cand.descartado_por = `calidad ${fn(calidad)} menor que la ${fn(minimo)} que pide ${tipo}`;
      cand.duro = true;
      // un local sin calidad medida (la 35 es una estimación) no puede dejar a la persona sin worker si es lo único que hay: si no queda
      // ningún candidato sin descartar, `elegir` relaja la calidad (no el excluido ni el no disponible)
      if (origen === "estimada" && !excluidoPor(loc.id, cfg.excluir, "local") && !excluidoPor(loc.id, noDisponibles(), "local")) cand.duro_calidad = true;
    } else if (excluidoPor(loc.id, cfg.excluir, "local")) {
      cand.descartado_por = `excluido en modelos.json (excluir: ${excluidoPor(loc.id, cfg.excluir, "local")})`;
      cand.duro = true;
    } else if (excluidoPor(loc.id, noDisponibles(), "local")) {
      cand.descartado_por = `no disponible ahora según pa (${excluidoPor(loc.id, noDisponibles(), "local")})`;
      cand.duro = true;
    }
    if (cand.descartado_por) oculto(cand, "_no_sirve", true);
    cand.puntaje = pyRound(utilDe(Number(calidad), minimo) + 0.5 * cfg.peso_urgencia, 2);
    conFloat(cand, "cupo_libre", "urgencia", "puntaje");
    aplicarCostoCandidato(cand, costoDeCandidato(ctxCosto, tipo, cand, cfg));
    out.push(cand);
  }
  const agot = ofertasDsh.length ? leerAgotados(stateDir(), now) : {};
  const enfr = ofertasDsh.length ? leerEnfriados(stateDir(), now) : {};
  for (const [mid, nombre, prov, gratis] of ofertasDsh) {
    if (lista ? !lista.some((o) => o.modelo === mid) : mid === QWEN4_DSH) continue;
    let [calidad, origen] = calidadOrigen(cfg, mid);
    const estimada = origen === "estimada";
    const esGo = prov === "opencode-go";
    const gid: string = esGo ? mid.toLowerCase() : DSH_GRUPOS[prov];
    const mapaEfx = origen === "artificial-analysis" ? mapaEfforts(cfg, mid, mid) : mapaEf({}, null);
    const hayMapa = Object.keys(mapaEfx).length > 0;
    const calidadMejor = calidad;
    let notaEffort: string | null = null;
    let eDsh: string | null = null;
    if (hayMapa) {
      [eDsh, notaEffort] = effortPermitido(cfg, mid, "dsh", eTipo, EFFORTS_AA.filter((e) => e in mapaEfx));
      calidad = calidadEnEffort(mapaEfx, eDsh || eTipo, calidad);
    }
    const cand: Obj = {
      calidad_mejor: calidadMejor, nota_effort: notaEffort, calidad_por_effort: mapaEfx, effort_calidad: hayMapa ? eDsh || eTipo : null, estimada, origen, modelo: mid, effort: null, nombre, familia: "dsh", calidad,
      cupo_libre: gratis ? 1.0 : null, vuelve: null, puntaje: null, descartado_por: null,
      aviso: gratis || esGo ? null : "se paga con tu key de DeepSeek (no se sabe el precio)", grupo: gid, urgencia: 0.0,
      cuenta: null, proveedor: "dsh", clave: gid, gratis, ...(esGo ? { plan_go: cfg.opencode_plan } : {}),
    };
    const x = excluidoPor(mid, cfg.excluir, mid.startsWith("opencode:") ? "opencode" : "dsh");
    const nd = excluidoPor(mid, noDisponibles(), mid.startsWith("opencode:") ? "opencode" : "dsh");
    if (hayMapa && eDsh === null) {
      cand.descartado_por = `excluido en modelos.json (${notaEffort})`;
      cand.duro = true;
    } else if (!lista && calidad < minimo) {
      cand.descartado_por = `calidad ${fn(calidad)} menor que la ${fn(minimo)} que pide ${tipo}`;
      cand.duro = true;
      // sólo la calidad se puede relajar al final (`elegir`): un excluido, no disponible, enfriado o agotado no revive por eso
      if (!x && !nd && !filtrado(mid, cfg.sin_entrenar) && !(mid.toLowerCase() in enfr) && !(gid in agot)) cand.duro_calidad = true;
    } else if (x) {
      cand.descartado_por = `excluido en modelos.json (excluir: ${x})`;
      cand.duro = true;
    } else if (filtrado(mid, cfg.sin_entrenar)) {
      cand.descartado_por = MOTIVO_ENTRENA;
      cand.duro = true;
    } else if (nd) {
      cand.descartado_por = `no disponible ahora según pa (${nd})`;
      cand.duro = true;
    } else if (mid.toLowerCase() in enfr) {
      cand.descartado_por = `cortó por límite de uso (pa salió 97): enfriándose hasta ${enfr[mid.toLowerCase()]}`;
      cand.vuelve = enfr[mid.toLowerCase()];
    } else if (gid in agot) {
      cand.descartado_por = `dijo sin cupo (429): vuelve ${agot[gid]}`;
      cand.vuelve = agot[gid];
    }
    if (prov === "opencode-prog" && gid in agot) {
      // el límite gratis es de toda la cuenta: figura sin cupo aunque otra regla ya lo haya descartado
      cand.cupo_libre = 0;
      cand.vuelve = agot[gid];
      cand.agotado_grupo = true;
    }
    // Se paga por uso, fuera de una suscripción: sólo con -m. `duro` sin `duro_calidad` ni `duro_historial`: nada lo hace volver.
    if ((hayMapa && eDsh === null) || x || filtrado(mid, cfg.sin_entrenar) || nd) oculto(cand, "_no_sirve", true);
    if (!lista && !gratis && !esGo) {
      if (!cand.descartado_por) {
        cand.descartado_por = "se paga aparte con tu key de DeepSeek: sólo con -m";
        oculto(cand, "_solo_m", true);
      }
      cand.duro = true;
      delete cand.duro_calidad;
    }
    const util = utilDe(Number(calidad), minimo);
    cand.carga = get(carga, gid, 0);
    aplicarCostoCandidato(cand, costoDeCandidato(ctxCosto, tipo, cand, cfg));
    const costo = -cfg.peso_costo * (esGo ? get(cfg.costo, "opencode-go", COSTO_GO) : get(cfg.costo, "dsh-pago", COSTO_DSH_PAGO));
    cand.puntaje = pyRound(util + (gratis ? 0.5 * cfg.peso_urgencia : costo) - cfg.peso_carga * cand.carga, 2);
    conFloat(cand, "urgencia", "puntaje");
    if (gratis) conFloat(cand, "cupo_libre");
    out.push(cand);
  }
  pesarMedido(out, tipo, rinde);
  pesarObediencia(out, leerObediencia(), cfg.peso_obediencia);
  if (perfil.costo_primero) aplicarAgresivo(out, tipo, cfg, now);
  else if (cfg.perfil === "ahorro") aplicarAhorro(out, tipo, now);
  if (!lista) sinOpusDeCero(out, tipo, cfg._modo);
  if (groks.length) prudenciaGrok(out, tipo, rinde);
  cupoQueSePierde(out, cfg, !sinRitmo);
  return [out, minimo, minimoFam];
}

/** El candidato limpio para el JSON (con sus marcas de float). */
function limpio(c: Obj): Obj {
  const o: Obj = {};
  for (const k of ["modelo", "effort", "nombre", "calidad", "cupo_libre", "vuelve", "puntaje", "descartado_por", "aviso", "grupo", "carga", "cuenta", "estimada", "hereda_de", "ritmo", "ritmo_pts", "calidad_mejor", "calidad_por_effort", "effort_calidad", "costo", "costo_real", "usd_por_exito", "historial", "medido", "obediencia", "espera"]) if (k in c) o[k] = c[k];
  return copiarMarcas(c, o);
}

/** El modelo que la persona (o el default) prefiere para ese tipo, o null. */
const preferidoDe = (cfg: Obj, tipo: string): unknown => Object.entries(cfg.preferido_por_tipo as Obj).find(([p]) => fnmatchcase(tipo, p))?.[1] ?? null;

/**
 * En TIPOS_SIN_EL_MAS_CARO, saca de la elección al modelo más caro de los que sirven para el tipo, si cuesta CARO_VECES o más que el más barato
 * que cumple. Sale del costo de cada familia (modelos.json, la tabla o Artificial Analysis), nunca de un nombre. Lo apagado y lo gratis no
 * cuentan; el que la persona puso de preferido se queda. Marca `_fuera_caro`: vuelve si no queda otro con cupo.
 */
function sacarElMasCaro(cands: Obj[], tipo: string, cfg: Obj): void {
  if (!TIPOS_SIN_EL_MAS_CARO.includes(tipo)) return;
  const costoDe = (c: Obj): number => (typeof c._costo_familia === "number" ? (c._costo_familia as number) : costoRelativo(c, cfg));
  const sirven = cands.filter((c) => !c.duro && costoDe(c) > 0);
  if (!sirven.length) return;
  const max = Math.max(...sirven.map(costoDe));
  const barato = minPor(sirven, (c) => [costoDe(c)]);
  if (max < CARO_VECES * costoDe(barato) - 1e-9) return;
  const pref = preferidoDe(cfg, tipo);
  for (const c of sirven) {
    if (c.descartado_por || costoDe(c) < max - 1e-9 || c.modelo === pref || c.familia === pref) continue;
    c.descartado_por = `el más caro para ${tipo}: ${c.nombre} cuesta ${fmtG(pyRound(max / costoDe(barato), 1))} veces lo que ${barato.nombre}, que también sirve; entra con -m o si no queda otro con cupo`;
    oculto(c, "_fuera_caro", true);
  }
}

/** Lo que cuesta usar un candidato para comparar dentro de su grupo de cupo: el peso de su familia (lo medido por corrida mezcla tareas distintas). */
const costoDeFamilia = (c: Obj, cfg: Obj): number => (typeof c._costo_familia === "number" ? (c._costo_familia as number) : costoRelativo(c, cfg));

/**
 * Nunca se elige solo uno igual o peor Y más caro: queda afuera si otro de su mismo grupo de cupo tiene calidad mayor o igual y costo menor
 * o igual, con al menos una estricta. La calidad es la del effort que cada uno usaría en este modo. Quien domina cuenta aunque lo haya sacado
 * una política nuestra (Opus de cero, el más caro, lo que rinde poco), pero no si lo apagó la persona, no está disponible o no tiene cupo, ni si su
 * calidad es estimada. Si cuestan lo mismo no hay nada más caro que evitar y manda lo medido: no tapa a otro uno que nosotros sacamos, ni uno
 * con menos ok% medido (o sin medir) que el otro, si ése rinde RINDE_MIN_OK o más.
 * Lo gratis no se compara: no puede ser más caro, y un gratis con buenas corridas no cede ante otro que nunca se probó.
 * El que la persona puso a mano de preferido se queda. Marca `_dominado`: vuelve si no queda ningún otro vivo.
 */
function sacarDominados(cands: Obj[], tipo: string, cfg: Obj): void {
  const politica = (c: Obj): boolean => c._politica === true || c._fuera_medido === true || c._fuera_caro === true;
  const pueden = cands.filter((c) => !c.estimada && (!c.descartado_por || politica(c)));
  const pref = preferidoDe(cfg, tipo);
  const aMano = (c: Obj): boolean => pref !== null && pref !== PREFERIDO_POR_TIPO[tipo] && (c.modelo === pref || c.familia === pref);
  const fuera: [Obj, Obj][] = [];
  for (const c of cands) {
    if ((c.descartado_por && !c._fuera_medido && !c._fuera_caro) || aMano(c)) continue;
    const costo = costoDeFamilia(c, cfg);
    if (costo <= 0) continue;
    const okC = okMedido(c) ?? -1;
    const mejores = pueden.filter((o) => {
      if (o === c || o.clave !== c.clave) return false;
      const [dq, dc] = [Number(o.calidad) - Number(c.calidad), costo - costoDeFamilia(o, cfg)];
      return dq >= 0 && dc >= -1e-9 && (dc > 1e-9 || (dq > 0 && !politica(o) && !(okC >= RINDE_MIN_OK && (okMedido(o) ?? -1) < okC)));
    });
    if (mejores.length) fuera.push([c, maxPor(mejores, (o) => [o.calidad, -costoDeFamilia(o, cfg)])]);
  }
  for (const [c, o] of fuera) {
    const [cc, co] = [costoDeFamilia(c, cfg), costoDeFamilia(o, cfg)];
    c.descartado_por ??= `${o.nombre} es igual o mejor y no cuesta más con el mismo cupo: calidad ${fn(o.calidad)} contra ${fn(c.calidad)}, costo x${fmtG(co)} contra x${fmtG(cc)}; ${c.nombre} entra con -m o si no queda otro`;
    oculto(c, "_fuera_medido", false);
    oculto(c, "_fuera_caro", false);
    oculto(c, "_dominado", o);
    if (c._mas_barato !== true) continue;
    // era el más barato de su grupo: lo pasa a ser el más barato de los que quedan
    oculto(c, "_mas_barato", false);
    const quedan = cands.filter((x) => x.clave === c.clave && !x.descartado_por);
    if (quedan.length && !quedan.some((x) => x._mas_barato === true)) oculto(minPor(quedan, (x) => [costoBase(x, cfg)]), "_mas_barato", true);
  }
}

/** Lo que no gasta cupo ni plata: los locales y los gratis de OpenCode o dsh. */
const esGratis = (c: Obj): boolean => c.proveedor === "local" || (c.proveedor === "dsh" && c.gratis === true);
/**
 * Modo «gastar»: un gratis de menor calidad no le saca el lugar a la suscripción con cupo que ganaría sin él. Si empata o la supera, compite; una
 * suscripción que espera su ventana de 5 h no cuenta como con cupo.
 */
function sinGratisPeores(pool: Obj[]): Obj[] {
  const subs = pool.filter((c) => esSuscripcion(c) && !c.espera);
  if (!subs.length) return pool;
  const s = maxPor(subs, (c) => [c.puntaje, c.calidad]);
  return pool.filter((c) => !esGratis(c) || Number(c.calidad) >= Number(s.calidad));
}

type Eleccion = Obj & { _reservar?: string };

const normTipo = (t: string) => (t || "").toLowerCase().replace(/ñ/g, "n");

/** Los nombres de las tareas como los dice Ajustes. */
const NOMBRE_TAREA: Obj = {
  default: "las demás tareas", "codigo-acotado": "código", "codigo-multi": "cambios grandes", frontend: "pantallas", debug: "arreglar fallas",
  diseno: "diseño", lectura: "buscar y leer", mecanico: "tareas repetidas",
};

/** La lista que vale para ese tipo (la suya o, si no tiene entrada, la de `default`), o null. */
function listaDeTipo(cfg: Obj, tipo: string): { clave: string; opciones: Opcion[] } | null {
  const w: Obj = cfg.workers || {};
  const clave = tipo && tipo in w ? tipo : "default" in w ? "default" : null;
  if (clave === null) return null;
  const opciones = opcionesDe(w[clave], cfg.locales);
  return opciones.length ? { clave, opciones } : null;
}

/** «a, b y c». */
const juntar = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(", ")} y ${xs[xs.length - 1]}` : (xs[0] ?? ""));

/** El cierre por cupo (Ajustes > cierre) sobre los candidatos que seguían en pie. */
function aplicarCierres(cands: Obj[], now: Date): void {
  const cierres = cierresVigentes(estadoPaPlat(), Math.floor(now.getTime() / 1000));
  if (!cierres.length) return;
  for (const c of cands) {
    const e = c.descartado_por ? null : cierreDe(cierres, suscripcionDeProveedor(get(c, "proveedor")), get(c, "cuenta"), get(c, "proveedor") === "google" ? get(c, "grupo") : null, pyStr(get(c, "modelo", "")));
    if (!e) continue;
    c.descartado_por = textoSinCupo(e, now.getTime() / 1000);
    if (e.vuelve !== null) c.vuelve = iso(new Date(e.vuelve * 1000));
  }
}

/** El que gana entre los que quedaron en pie: por el costo en `agresivo` y `ahorro`, por puntaje en los demás. */
function ganadorDe(pool: Obj[], cfg: Obj): Obj {
  let gana: Obj;
  if (PERFILES[cfg.perfil]!.costo_primero) {
    gana = minPor(pool, (c) => [c.costo, -c.puntaje, -c.calidad]);
  } else if (cfg.perfil === "ahorro") {
    // En ahorro: gratis primero (Nivel 0), luego suscripciones con la semanal sana (Nivel 1) y con la semanal apretada (Nivel 2); la de 5 h no cuenta.
    // Dentro de cada suscripción nunca gana uno caro sobre el más barato de su grupo; entre Nivel 1 con mucha diferencia de holgura
    // (MARGEN_HOLGURA_AHORRO), la suscripción que sobra no queda tapada por el peso de API.
    const holgurasN1 = pool
      .filter((c) => nivelCuotaAhorro(c, cfg) === 1 && esSuscripcion(c) && c._mas_barato !== false && holguraDe(c) !== null)
      .map((c) => holguraDe(c)!);
    const maxHolguraN1 = holgurasN1.length ? Math.max(...holgurasN1) : null;
    gana = minPor(pool, (c) => {
      const nivel = nivelCuotaAhorro(c, cfg);
      const caroEnGrupo = esSuscripcion(c) && c._mas_barato === false ? 1 : 0;
      const hc = holguraDe(c);
      const relegado =
        nivel === 1 && caroEnGrupo === 0 && esSuscripcion(c) && !seVaAPerder(c) && maxHolguraN1 !== null && hc !== null && maxHolguraN1 - hc >= MARGEN_HOLGURA_AHORRO ? 1 : 0;
      return [nivel, caroEnGrupo, relegado, costoAhorro(c, cfg), -c.puntaje, -c.calidad];
    });
  } else {
    gana = maxPor(pool, (c) => [c.puntaje, c.calidad]);
  }
  // empate por lo medido: si gana Claude con ok% medido, uno que no gasta cupo de Claude con ok% medido igual o mayor gana
  const okG = okMedido(gana);
  if (gana.proveedor === "claude" && okG !== null) {
    const otros = pool.filter((c) => sinCupoClaude(c) && (okMedido(c) ?? -1) >= okG);
    if (otros.length) {
      const g1 = maxPor(otros, (c) => [okMedido(c)!, c.puntaje, c.calidad]);
      oculto(g1, "_empate_medido", gana);
      gana = g1;
    }
  }
  const g0 = gana;
  return maxPor(pool.filter((c) => c.modelo === g0.modelo), (c) => [c.cupo_libre !== null ? c.cupo_libre : -1.0, !suf(get(c, "cuenta")), c.puntaje]);
}

/**
 * Elegir sólo entre lo que la persona marcó para la tarea. `r` null: no hay ninguna que sirva ahora (o sin cupo ninguna y `sin_cupo` es
 * «otro»): elige el reparto libre y `aparte` dice por qué se sale de la lista.
 */
function elegirEntre(
  tipo: string, lista: { clave: string; opciones: Opcion[] }, cfg: Obj, cupos: Obj, now: Date, mismoProveedor: string | null, soloCuenta: string | null,
): { r: Eleccion | null; aparte: string; opciones: Obj[] } {
  const avisos: string[] = [];
  let [cands, minimo] = armarCandidatos(tipo, cfg, cupos, now, null, lista.opciones);
  aplicarCierres(cands, now);
  // no tener historial es un «no conviene»: en la lista de la persona no descarta
  for (const c of cands) if (c.duro_historial) [c.descartado_por, c.duro] = [null, false];
  cands = soloCuenta ? cands.filter((c) => get(c, "cuenta") === soloCuenta) : soloLaPreferida(cands, cupos);
  let vivos = cands.filter((c) => !c.descartado_por);
  const mp = mismoProveedor ? vivos.filter((c) => get(c, "proveedor") === (mismoProveedor === "chatgpt" ? "openai" : mismoProveedor)) : [];
  if (mp.length) vivos = mp;

  const opciones: Obj[] = lista.opciones.map((o) => {
    const suyos = cands.filter((c) => c.modelo === o.modelo);
    const c = suyos.find((x) => !x.descartado_por && !x.espera) ?? suyos.find((x) => !x.descartado_por) ?? suyos.find((x) => !x._no_sirve) ?? suyos[0];
    const estado = !c ? "no_sirve" : !c.descartado_por ? (c.espera ? "espera" : "con_cupo") : c._no_sirve ? "no_sirve" : "sin_cupo";
    return {
      modelo: o.modelo, effort: o.effort ?? null, nombre: c ? pyStr(c.nombre) : o.modelo, estado,
      detalle: !c ? "no está instalado, no tiene sesión o no se ofrece para esto" : (c.descartado_por ?? c.espera?.texto ?? null),
      cupo_libre: c?.cupo_libre ?? null, vuelve: c ? (c._freno?.vuelve ?? c._no_entra?.vuelve ?? c.vuelve ?? null) : null, elegida: false,
    };
  });
  const nombres = (estado: string) => opciones.filter((o) => o.estado === estado).map((o) => o.nombre as string);
  const deTus = `tus ${lista.opciones.length} para ${NOMBRE_TAREA[lista.clave === "default" ? "default" : tipo] ?? tipo}`;
  const porQueNo = () => opciones.filter((o) => o.estado === "sin_cupo" || o.estado === "no_sirve").map((o) => `${o.nombre}: ${o.detalle}`).join("; ");

  let gana: Obj;
  let motivo: string;
  const todoLleno = !vivos.length;
  let vuelveAntes: string | null = null;
  if (todoLleno) {
    const sinCupo = cands.filter((c) => c.descartado_por && !c._no_sirve);
    if (!sinCupo.length) return { r: null, aparte: `Ninguna de ${deTus} se puede usar ahora (${porQueNo()}): elijo fuera de tu lista.`, opciones };
    if (cfg.sin_cupo === "otro") return { r: null, aparte: `Ninguna de ${deTus} tiene cupo ahora (${porQueNo()}): elijo fuera de tu lista.`, opciones };
    const cuando = (c: Obj) => c._freno?.vuelve ?? c._no_entra?.vuelve ?? c.vuelve;
    gana = minPor(sinCupo, (c) => [verdad(cuando(c)) ? horasHasta(cuando(c), now) : 1e9, -c.puntaje]);
    vuelveAntes = parseIso(cuando(gana)) ? iso(parseIso(cuando(gana))!) : null;
    motivo = `Ninguna de ${deTus} tiene cupo ahora (${porQueNo()}). La primera en volver es ${gana.nombre}${vuelveAntes ? `, en ${humano(horasHasta(vuelveAntes, now))}` : ""}.`;
  } else {
    // primero las que tienen cupo ya; entre ésas, las que llegan a la calidad que pide la tarea
    const ya = vivos.filter((c) => !c.espera);
    const conCupo = ya.length ? ya : vivos;
    const llegan = conCupo.filter((c) => c.calidad >= minimo);
    let pool = llegan.length ? llegan : conCupo;
    if (cfg._modo === "gastar" && !cfg.tipos_poco_importantes.includes(tipo)) {
      const tope = Math.max(...pool.map((c) => Number(c.calidad)));
      pool = pool.filter((c) => Number(c.calidad) >= tope - MARGEN);
    }
    gana = ganadorDe(pool, cfg);
    const porque: string[] = [];
    const sin = nombres("sin_cupo");
    const no = nombres("no_sirve");
    if (sin.length) porque.push(`${juntar(sin)} ${sin.length > 1 ? "están" : "está"} sin cupo`);
    if (no.length) porque.push(`${juntar(no)} no se ${no.length > 1 ? "pueden" : "puede"} usar`);
    const quedan = nombres("con_cupo").length > 1;
    motivo = `De ${deTus}: ${gana.nombre}${porque.length ? `, porque ${porque.join(" y ")}` : ""}${quedan ? `${porque.length ? " y, de las que quedan," : ", porque"} es la que más conviene para esta tarea por calidad, costo y cupo` : ""}.`;
    if (gana.effort) motivo += ` Effort ${gana.effort}${lista.opciones.some((o) => o.modelo === gana.modelo && o.effort === gana.effort) ? " (el que fijaste)" : ""}.`;
    if (gana.calidad < minimo) motivo += ` Ninguna de las que tienen cupo llega a la calidad que pide ${tipo}.`;
    if (gana.espera) motivo += ` ${gana.espera.texto}, queda en cola con ${gana.nombre}.`;
  }
  for (const o of opciones) o.elegida = o.modelo === gana.modelo;
  for (const c of cands) if (c.aviso && !c.descartado_por) avisos.push(`${c.modelo}: ${c.aviso}`);
  avisos.push(...avisosDeUso(cupos, now));
  const pf = PERFILES[cfg.perfil]!;
  const r: Eleccion = {
    version: VERSION, modelo: gana.modelo, effort: gana.effort, cuenta: get(gana, "cuenta"), motivo, opciones,
    candidatos: ordenarPor(cands, (c) => [c.descartado_por !== null, -(c.puntaje || 0)]).map(limpio),
    avisos, tipo, perfil: cfg.perfil, ritmo: resumenRitmo(cfg, cupos, now), todo_lleno: todoLleno, sin_cupo: cfg.sin_cupo, vuelve_antes: vuelveAntes,
    perfil_info: { id: cfg.perfil, costo_primero: pf.costo_primero, reserva_lider_pct: pyRound(100 * reservaLiderDe(cfg), 0), relaja: pf.relaja },
  };
  if (!todoLleno && esDict(gana.espera)) r.espera = { ...gana.espera };
  if (E.REPARTO_RESERVAR === "1" && !todoLleno && !gana.espera?.por_estimacion) Object.defineProperty(r, "_reservar", { value: get(gana, "clave", gana.grupo), enumerable: false });
  return { r, aparte: "", opciones };
}

function elegir(tipo0: string, cfg: Obj, cupos: Obj, now: Date, mismoProveedor: string | null = null, soloCuenta: string | null = null): Eleccion {
  const tipo = normTipo(tipo0);
  const lista = listaDeTipo(cfg, tipo);
  if (!lista) return elegirLibre(tipo0, cfg, cupos, now, mismoProveedor, soloCuenta);
  const x = elegirEntre(tipo, lista, cfg, cupos, now, mismoProveedor, soloCuenta);
  if (x.r) return x.r;
  // fuera de la lista se elige como en automático (la «fija» del archivo es la primera, que acá ya no sirve), y se dice
  const libre: Obj = { ...cfg, reparto: "auto" };
  copiarMarcas(cfg, libre);
  const r = elegirLibre(tipo0, libre, cupos, now, mismoProveedor, soloCuenta);
  r.motivo = `${x.aparte} ${r.motivo}`;
  r.opciones = x.opciones;
  r.fuera_de_lista = true;
  return r;
}

function elegirLibre(tipo0: string, cfg: Obj, cupos: Obj, now: Date, mismoProveedor: string | null = null, soloCuenta: string | null = null, contra = false): Eleccion {
  const tipo = normTipo(tipo0);
  const avisos: string[] = [];
  if (!(tipo in cfg.minimo_por_tipo)) avisos.push(`tipo "${tipo}" desconocido: pido calidad de Sonnet`);
  if (cfg.reparto === "fijo") {
    const sonnet = claudeActual("sonnet");
    const w = get(cfg.workers, tipo) || get(cfg.workers, "default") || { modelo: sonnet, effort: "high" };
    let ef = get(w, "effort");
    if (ef === "max" && !pyStr(get(w, "modelo", "")).toLowerCase().includes("haiku")) ef = "xhigh";
    // la persona apagó ese modelo en Ajustes (`excluir`): la asignación fija no lo salva, se elige entre los que quedan
    const apagado = excluidoPor(get(w, "modelo", sonnet), cfg.excluir);
    const entrena = filtrado(pyStr(get(w, "modelo", "")), cfg.sin_entrenar);
    // Codex sólo por la suscripción: la asignación fija tampoco lo salva (`codexConSesion` dice por qué).
    const porUso = pyStr(get(w, "modelo", "")).toLowerCase().startsWith("codex:") && !codexDisponible();
    if (entrena) avisos.push(`el modelo fijo de ${tipo} (${get(w, "modelo", sonnet)}) usa tus datos para entrenar (${MOTIVO_ENTRENA}): elijo otro`);
    if (!apagado && !entrena && !porUso) {
      return {
        version: VERSION, modelo: get(w, "modelo", sonnet), effort: ef, cuenta: null,
        motivo: `El reparto está en "fijo" en modelos.json: uso el modelo que ese archivo asigna al tipo ${tipo}.`,
        candidatos: [], avisos: [...avisos, ...avisosDeUso(cupos, now)], tipo,
        todo_lleno: false, sin_cupo: cfg.sin_cupo, vuelve_antes: null,
      };
    }
    if (apagado) avisos.push(`el modelo fijo de ${tipo} (${get(w, "modelo", sonnet)}) está excluido en modelos.json (excluir: ${apagado}): elijo otro`);
    if (porUso) avisos.push(`el modelo fijo de ${tipo} (${get(w, "modelo", sonnet)}) es de codex y no entra con la suscripción de ChatGPT: elijo otro`);
  }
  let [cands, minimo, minimoFam] = armarCandidatos(tipo, cfg, cupos, now);
  // Cierre por cupo (Ajustes > cierre, `$PA_STATE/cierre-cupo.json`): una suscripción bajo el umbral no se elige; si no queda ninguna con cupo
  // sale `todo_lleno` con `vuelve_antes` y `pa` hace cola hasta entonces (cupo.ts).
  aplicarCierres(cands, now);
  // Lo medido que rinde menos de MEDIDO_FUERA_OK en este tipo queda fuera (sólo si nada más lo descartó: un apagado en Ajustes sigue apagado)
  for (const c of cands) {
    const ok = okMedido(c);
    // en «gastar» no hay corte fijo: la persona pidió los mejores, y uno que rinde claramente menos que otro medido ya no compite (más abajo)
    if (cfg._modo === "gastar" && esSuscripcion(c)) continue;
    if (c.descartado_por || ok === null || ok >= MEDIDO_FUERA_OK) continue;
    c.descartado_por = `rinde poco en ${tipo}: ${c.nombre}${c.effort ? ` ${c.effort}` : ""} salió bien ${ok} % de ${c.medido.n} corridas (pa --rinde), menos que el ${MEDIDO_FUERA_OK} % que pide; vuelve si no queda otro con cupo`;
    oculto(c, "_fuera_medido", true);
  }
  sacarElMasCaro(cands, tipo, cfg);
  let relajado = false;
  if (!cands.some((c) => !c.duro)) {
    for (const c of cands) {
      if (c.duro_calidad || c.duro_historial) {
        c.descartado_por = null;
        delete c.duro;
        c.relajado = true;
        relajado = true;
      }
    }
  }
  if (soloCuenta) cands = cands.filter((c) => get(c, "cuenta") === soloCuenta);
  else cands = soloLaPreferida(cands, cupos); // la cuenta la elige la persona (`cuentas preferir`), nunca el cupo
  sacarDominados(cands, tipo, cfg);
  let vivos = cands.filter((c) => !c.descartado_por);
  let volvioDominado: Obj[] = [];
  let volvioMedido: Obj[] = [];
  let volvioCaro: Obj[] = [];
  if (!vivos.length) {
    // nada más tiene cupo: primero vuelve el más caro
    volvioCaro = cands.filter((c) => c._fuera_caro === true);
    for (const c of volvioCaro) c.descartado_por = null;
    vivos = volvioCaro;
  }
  if (!vivos.length) {
    // nada más tiene cupo: lo que quedó fuera por rendir poco vuelve a entrar (y el motivo lo dice)
    volvioMedido = cands.filter((c) => c._fuera_medido === true);
    for (const c of volvioMedido) c.descartado_por = null;
    vivos = volvioMedido;
  }
  if (!vivos.length) {
    // último: el que es igual o peor y más caro que otro que tampoco se puede usar
    volvioDominado = cands.filter((c) => c._dominado);
    for (const c of volvioDominado) c.descartado_por = null;
    vivos = volvioDominado;
  }
  if (!vivos.length && tipo === "mecanico" && !soloCuenta && E.REPARTO_SIN_DSH !== "1" && E.REPARTO_DSH !== "0") {
    const qwen = (cfg.locales as { id: unknown; modelo: unknown; url: unknown }[]).find(esQwen4Local);
    if (qwen && ![cfg.excluir, noDisponibles()].some((reglas) =>
      excluidoPor(QWEN4_LOCAL, reglas, "local") || excluidoPor(QWEN4_DSH, reglas, "dsh"))) {
      const [calidad, origen] = calidadOrigen(cfg, QWEN4_LOCAL, false);
      const local = {
        modelo: QWEN4_DSH, effort: null, nombre: get(qwen, "nombre", "Qwen 4"),
        calidad: origen === "estimada" ? viejaAAa(35) : calidad, estimada: origen === "estimada",
        cupo_libre: 1, vuelve: null, puntaje: null, descartado_por: null, aviso: ULTIMO_RECURSO_LOCAL,
        grupo: "local", cuenta: null,
      };
      return {
        version: VERSION, modelo: local.modelo, effort: null, cuenta: null, tipo,
        motivo: `${ULTIMO_RECURSO_LOCAL} (${local.nombre}). No quedó otro candidato con cupo para mecánico.`,
        candidatos: [...cands.map(limpio), local], avisos: [...avisos, ...avisosDeUso(cupos, now)],
        todo_lleno: false, sin_cupo: cfg.sin_cupo, vuelve_antes: null,
      };
    }
  }
  let todoLleno = false;
  let banda: string | null = null;
  let pool: Obj[];
  if (vivos.length && mismoProveedor) {
    const mp = vivos.filter((c) => get(c, "proveedor") === (mismoProveedor === "chatgpt" ? "openai" : mismoProveedor));
    if (mp.length) vivos = mp;
  }
  // Lo medido manda entre lo medido: uno que rinde MEDIDO_MARGEN_OK puntos menos que el mejor medido vivo no compite (lo sin medir, como siempre)
  let dominados: Obj[] = [];
  // gastar: un gratis de menor calidad no le saca el lugar a la suscripción que ganaría sin él (antes de que lo medido la corra)
  if (cfg._modo === "gastar") vivos = sinGratisPeores(vivos);
  const mejorOk = Math.max(-1, ...vivos.map((c) => okMedido(c) ?? -1));
  if (mejorOk >= 0) {
    dominados = vivos.filter((c) => okMedido(c) !== null && okMedido(c)! < mejorOk - MEDIDO_MARGEN_OK);
    vivos = vivos.filter((c) => !dominados.includes(c));
  }
  let primeroGratis = false;
  if (vivos.length && !mismoProveedor && E.REPARTO_CON_CHEQUEO === "1" && TIPOS_CON_CHEQUEO.includes(tipo)) {
    // una tarea mecánica o de lectura que trae su chequeo aguanta un modelo flojo: los gratis de OpenCode con todo el cupo van primero
    const gr = vivos.filter((c) => get(c, "grupo") === "opencode-free" && (verdad(get(c, "cupo_libre")) ? c.cupo_libre : 0.0) >= 0.999);
    if (gr.length) [vivos, primeroGratis] = [gr, true];
  }
  if (vivos.length) {
    pool = vivos;
    let pref = preferidoDe(cfg, tipo) as string | null;
    if (cfg._relajado || PERFILES[cfg.perfil]!.costo_primero) pref = null;
    // la banda se ancla en el preferido sólo si está vivo: uno agotado o sin cupo no puede dejar afuera
    // a los más baratos (un gratis de OpenCode sin cupo hacía ganar a Sonnet en vez de Haiku); sólo en el TS
    if (pref !== null && !vivos.some((c) => c.modelo === pref || c.familia === pref)) pref = null;
    if (pref !== null && typeof pref === "string" && pref in cfg.calidad) {
      const ePref = get(cfg.effort_por_tipo, tipo, "high");
      const q0 = calidadEnEffort(mapaEfforts(cfg, pref), ePref === "max" ? "xhigh" : ePref, cfg.calidad[pref]);
      // la banda es de calidad Y de costo: uno más caro que el preferido no entra mientras el preferido o uno de su banda tenga cupo
      // (Fable x2,5 entraba en la banda de Neon x0,35 por calidad y le ganaba)
      const prefs = vivos.filter((c) => c.modelo === pref || c.familia === pref);
      const costoPref = Math.min(...prefs.map((c) => costoBase(c, cfg)));
      const en = vivos.filter((c) => q0 <= c.calidad && c.calidad <= q0 + MARGEN && costoBase(c, cfg) <= costoPref + 1e-9);
      if (en.length && en.length < vivos.length) {
        [pool, banda] = [en, pref];
        // un cupo que se perdería (el ritmo de Claude por debajo, Argon cerca de su reinicio) entra junto a la banda, pero sólo el más
        // barato de su grupo: el preferido ya no manda solo y decide el puntaje (o el costo, en ahorro)
        const pierden = vivos.filter((c) => !en.includes(c) && seVaAPerder(c));
        if (pierden.length) [pool, banda] = [[...en, ...pierden], null];
        // si el preferido está apretado (semana apretada o por encima del ritmo), ya tiene carga o hay otra suscripción holgada con
        // mucha más cuota libre, suma el candidato más barato de cada otra suscripción holgada (Fable/Opus nunca entran sobre Sonnet)
        const prefApretado = prefs.every((c) => !semanalSano(c));
        const prefCargado = prefs.every((c) => Number(c.carga ?? 0) > 0);
        const holguraPref = Math.max(...prefs.map((c) => holguraDe(c) ?? 0));
        const clavesPref = new Set(prefs.map((c) => c.clave));
        const alternativas = vivos.filter((c) => {
          if (pool.includes(c) || !suscripcionHolgada(c) || clavesPref.has(c.clave) || c._mas_barato !== true) return false;
          if (prefApretado) return true;
          if (prefCargado && Number(c.carga ?? 0) === 0) return true;
          const hc = holguraDe(c);
          return hc !== null && hc >= holguraPref + MARGEN_HOLGURA_BANDA && (!c.ritmo || Number(c.ritmo.ratio) <= 1.0);
        });
        if (alternativas.length) [pool, banda] = [[...pool, ...alternativas], null];
        // lo medido que rinde bien (RINDE_MIN_OK o más y no menos que lo medido de la banda) entra junto a ella: el índice externo no le gana a lo medido
        const okBanda = Math.max(RINDE_MIN_OK, ...en.map((c) => okMedido(c) ?? -1));
        const rindenBien = vivos.filter((c) => !pool.includes(c) && (okMedido(c) ?? -1) >= okBanda);
        if (rindenBien.length) [pool, banda] = [[...pool, ...rindenBien], null];
      }
    }
    if (cfg._modo === "gastar" && !cfg.tipos_poco_importantes.includes(tipo)) {
      // gastar: los de mejor calidad que siguen en pie (hasta MARGEN del mejor) y lo medido que rinde tanto como ellos; entre ésos, el puntaje
      // reparte entre suscripciones. Una calidad estimada o con mal historial no cuenta como la mejor.
      const deFiar = vivos.filter((c) => !c.estimada && !c._mal_historial);
      const tope = Math.max(...deFiar.map((c) => Number(c.calidad)));
      const mejores = deFiar.filter((c) => Number(c.calidad) >= tope - MARGEN);
      const okMejores = Math.max(RINDE_MIN_OK, ...mejores.map((c) => okMedido(c) ?? -1));
      if (mejores.length) [pool, banda] = [sinGratisPeores([...mejores, ...vivos.filter((c) => !mejores.includes(c) && (okMedido(c) ?? -1) >= okMejores)]), null];
    }
  } else {
    pool = cands.filter((c) => !c.duro && c._fuera_medido !== true);
    todoLleno = true;
  }
  avisos.push(...avisosDeUso(cupos, now));
  const extra: Obj = { todo_lleno: todoLleno, sin_cupo: cfg.sin_cupo, vuelve_antes: null };
  // Si no quedó nada con cupo y había uno de pago que habría servido, se dice por qué no salió.
  const soloConM = (todoLleno || !pool.length) && cands.some((c) => c._solo_m) ? " DeepSeek se paga aparte, así que no lo uso solo: si querés pagarlo, pedilo con -m." : "";
  if (!pool.length) {
    return { version: VERSION, modelo: null, effort: null, motivo: `Ningún modelo sirve para el tipo ${tipo} con la configuración actual.${soloConM}`, candidatos: cands.map(limpio), avisos, tipo, ...extra };
  }
  let gana: Obj;
  if (todoLleno) {
    // el más barato: el costo real medido si lo hay, si no el de la familia (los locales, gratis)
    // (antes que uno con la ventana llena, uno al que le queda algo aunque no alcance: llega más lejos y lo hecho sigue en la misma rama)
    gana = minPor(pool, (c) => [c._no_entra && c.descartado_por === c._no_entra.texto ? 0 : 1, typeof c._costo_exito === "number" ? (c._costo_exito as number) : c.familia !== "local" ? get(cfg.costo, c.familia, 0.3) : 0.0, verdad(c.vuelve) ? horasHasta(c.vuelve, now) : 1e9, -c.calidad]);
    const vs = pool.filter((c) => parseIso(get(c, "vuelve"))).map((c) => parseIso(c.vuelve)!);
    extra.vuelve_antes = vs.length ? iso(new Date(Math.min(...vs.map((d) => d.getTime())))) : null;
  } else gana = ganadorDe(pool, cfg);
  let motivo = motivoDe(gana, pool, tipo, minimo, minimoFam, todoLleno, now, cands);
  motivo += soloConM;
  if (gana._effort_modo) motivo += cfg._modo === "ahorrar" ? ` Modo ahorro: con effort ${gana._effort_modo} ya alcanza para ${tipo}.` : ` Modo gastar: effort ${gana._effort_modo}, el que mejor mide.`;
  if (gana.nota_effort) motivo += ` Effort ${gana.effort || gana.modelo.split("-").pop()}: ${gana.nota_effort} (calidad ${fn(gana.calidad)}).`;
  if (relajado && gana.relajado && gana.duro_historial) motivo += ` No queda ningún otro modelo que sirva: entra ${gana.nombre} aunque ${gana._mal_historial ? "tiene mal" : "no tiene"} historial en ${tipo} (perfil ${cfg.perfil}).`;
  else if (relajado && gana.relajado) motivo += ` Ningún modelo llega a la calidad ${fn(minimo)} que pide ${tipo}: uso el mejor que hay (calidad ${fn(gana.calidad)}, ajustable con "calidad" en modelos.json).`;
  if (primeroGratis) motivo += ` Con chequeo, ${tipo} ofrece primero los gratis de OpenCode (cupo entero, no gastan Claude ni agy).`;
  if (PERFILES[cfg.perfil]!.costo_primero && !todoLleno && !gana.duro_historial) {
    // con medición, el costo es el real medido (y el US$ por éxito, que es lo que se compara)
    const medido = typeof gana._costo_exito === "number";
    const porExito = medido && typeof gana.usd_por_exito === "number" ? `, US$ ${fmtG(gana.usd_por_exito as number)} por éxito` : "";
    motivo += ` Perfil agresivo: de los que pasan el piso de ${tipo}, el más barato (costo relativo ${fmtG(gana.costo)}${medido ? ", medido" : ""}${porExito}).`;
  }
  if (cfg.perfil === "ahorro" && !todoLleno && pool.length > 1) {
    const ca = costoAhorro(gana, cfg);
    const cb = costoBase(gana, cfg);
    const masBaratoPool = minPor(pool, (c) => [costoAhorro(c, cfg), -c.puntaje, -c.calidad]);
    if (ca <= costoAhorro(masBaratoPool, cfg) + 1e-9) {
      motivo += ` Perfil ahorro: de los que pasan el piso de ${tipo}, el más barato (costo relativo ${fmtG(ca)}${ca < cb ? `, ${fmtG(cb)} menos el cupo que se pierde si no se usa` : ""}).`;
    } else {
      const nGana = nivelCuotaAhorro(gana, cfg);
      const nBarato = nivelCuotaAhorro(masBaratoPool, cfg);
      if (nBarato === 2 && nGana < 2) {
        motivo += ` Perfil ahorro: prioriza el cupo semanal holgado de ${gana.nombre} (costo relativo ${fmtG(ca)}) antes que ${masBaratoPool.nombre}, que va apretado en la semana.`;
      } else {
        motivo += ` Perfil ahorro: prioriza ${gana.nombre} porque le sobra mucha más cuota libre (${pct(holguraDe(gana) ?? 0)} contra ${pct(holguraDe(masBaratoPool) ?? 0)} de ${masBaratoPool.nombre}; costo relativo ${fmtG(ca)}).`;
      }
    }
  }
  if (gana._empate_medido) {
    const cl = gana._empate_medido as Obj;
    motivo += ` Por lo medido en ${tipo} (pa --rinde): ${gana.nombre} sale bien ${okMedido(gana)} % (${gana.medido.n} corridas), no menos que ${cl.nombre} (${okMedido(cl)} %), y no gasta cupo de Claude.`;
  } else if (gana.medido) motivo += ` Medido en ${tipo} (pa --rinde): ${okMedido(gana)} % ok en ${gana.medido.n} corridas.`;
  if (dominados.length) motivo += ` Por lo medido en ${tipo} no compiten: ${dominados.map((c) => `${c.nombre} (${okMedido(c)} %)`).join(", ")}; rinden ${MEDIDO_MARGEN_OK} puntos o más por debajo del mejor medido (${mejorOk} %).`;
  if (volvioMedido.includes(gana)) motivo += ` Ningún otro modelo tiene cupo: entra ${gana.nombre} aunque rinde poco en ${tipo} (${okMedido(gana)} % ok).`;
  if (volvioCaro.includes(gana)) motivo += ` Ningún otro modelo tiene cupo: entra ${gana.nombre} aunque es el más caro para ${tipo}.`;
  if (volvioDominado.includes(gana)) motivo += ` No queda ningún otro con cupo que se pueda usar para ${tipo}: entra ${gana.nombre} aunque ${gana._dominado.nombre} es igual o mejor y no cuesta más.`;
  if (banda) motivo += ` Para ${tipo} se prefiere la calidad de ${banda}: los modelos más caros o menos parejos sólo entran si no queda cupo de esa banda.`;
  // Qué ventana frenó y cuándo vuelve: la de 5 h del que gana deja la tarea en cola con el mismo modelo; la llena de otra suscripción la
  // manda a éste («Claude semanal llena: vuelve lun 12:00, va con Gemini 4 Neon»).
  let espera: Obj | null = null;
  if (!todoLleno && esDict(gana.espera)) {
    espera = { ...gana.espera };
    motivo += ` ${espera.texto}, queda en cola con ${gana.nombre} (la ventana de 5 h no cambia el modelo ni el effort).`;
  }
  if (!todoLleno) {
    const frenos = new Map<string, Obj>();
    for (const c of cands) if (c._freno && c.clave !== gana.clave && !frenos.has(c.clave)) frenos.set(c.clave, c._freno as Obj);
    for (const f of frenos.values()) motivo += f.corto ? ` ${f.sus}: ${f.corto}, va con ${gana.nombre}.` : ` ${f.sus} ${textoLlena(f.ventana, f.vuelve, now)}, va con ${gana.nombre}.`;
  }
  const ritmoInfo = !contra ? resumenRitmo(cfg, cupos, now) : [];
  if (!contra && !todoLleno) motivo += cambioPorRitmo(tipo, cfg, cupos, now, gana, cands, mismoProveedor, soloCuenta);
  for (const c of cands) if (c.aviso && !c.descartado_por) avisos.push(`${c.modelo}: ${c.aviso}`);
  const r: Eleccion = {
    version: VERSION, modelo: gana.modelo, effort: gana.effort, cuenta: get(gana, "cuenta"), motivo,
    candidatos: ordenarPor(cands, (c) => [c.descartado_por !== null, -(c.puntaje || 0)]).map(limpio),
    avisos, tipo, perfil: cfg.perfil, ritmo: ritmoInfo, ...extra,
  };
  if (espera) r.espera = espera;
  const planR = planDe(cfg, now);
  if (!contra && planR.hoy) r.modo = { id: planR.hoy, hasta: iso(venceModo(planR, now)), texto: textoModo(planR, now) };
  const pf = PERFILES[cfg.perfil]!;
  r.perfil_info = { id: cfg.perfil, costo_primero: pf.costo_primero, reserva_lider_pct: pyRound(100 * reservaLiderDe(cfg), 0), relaja: pf.relaja };
  // Si todavía no entra, su propia reserva le quitaría lugar en la próxima consulta de la cola.
  if (E.REPARTO_RESERVAR === "1" && !contra && !espera?.por_estimacion) Object.defineProperty(r, "_reservar", { value: get(gana, "clave", gana.grupo), enumerable: false });
  return r;
}

function resumenRitmo(cfg: Obj, cupos: Obj, now: Date): Obj[] {
  const plan = planDe(cfg, now);
  const res = reservaLiderDe(cfg);
  const out: Obj[] = [];
  for (const s of get(cupos, "suscripciones", [])) {
    const filas: [unknown, unknown, Obj[]][] =
      !tieneGrupos(s) ? [[get(s, "nombre", get(s, "id")), null, get(s, "ventanas", [])]] : (get(s, "grupos", []) || []).map((g: Obj) => [get(s, "nombre", get(s, "id")), get(g, "id"), get(g, "ventanas", [])]);
    for (const [nombre, gid, vs] of filas) {
      for (const w of vs) {
        // la reserva del líder achica cerca del reinicio (reservaLiderAhora); la fila lleva la cuenta para --explicar y --plan ver
        const rl = provDe(s) === "claude" && res && get(w, "id") === "7d" ? reservaLiderAhora(cfg, w, now) : null;
        const r = rl ? rl.reserva : 0.0;
        const rt = ritmoVentana(w, now, plan, r);
        if (rt) {
          const fila = copiarMarcas(rt, { ...rt, suscripcion: get(s, "id"), cuenta: get(s, "cuenta"), proveedor: provDe(s), nombre, grupo: gid, ventana: "7d", reserva_lider: r || null });
          if (r) marcarSi(fila, "reserva_lider", rl && rl.reserva < rl.tope ? true : reservaLiderFloat(cfg));
          if (rl && rl.reserva < rl.tope) Object.assign(fila, { reserva_lider_tope: rl.tope, gasto_lider_por_hora: pyRound(rl.porHora, 5), gasto_lider_fuente: rl.fuente });
          out.push(fila);
        }
      }
    }
  }
  return out;
}

const veces = (x: number) => fmtF(x, 1).replace(".", ",") + "×";

function textoUsadoRitmo(rt: Obj): string {
  const base = `${pyRound(rt.usado * 100)} %`;
  const res = typeof rt.reserva_lider === "number" && rt.reserva_lider > 0 ? (rt.reserva_lider as number) : 0;
  if (!res || rt.usado_w === rt.usado) return base;
  const resT = res < 0.1 ? fmtF(res * 100, 1).replace(".", ",") : String(pyRound(res * 100));
  const achica = typeof rt.reserva_lider_tope === "number" ? ` de ${pyRound(rt.reserva_lider_tope * 100)} %, achica antes del reinicio` : "";
  return `${base} (${pyRound(rt.usado_w * 100)} % del cupo de workers, reserva líder ${resT} %${achica})`;
}

function cambioPorRitmo(tipo: string, cfg: Obj, cupos: Obj, now: Date, gana: Obj, cands: Obj[], mismoProveedor: string | null, soloCuenta: string | null): string {
  const plan = planDe(cfg, now);
  if (cfg.perfil === "equilibrado" && !plan.ausente.length && !plan.hoy && !cands.some((c) => verdad(c.ritmo_pts))) return "";
  const base: Obj = { ...cfg, perfil: "equilibrado", _sin_ritmo: true, _modo: "normal", plan: { ausente: [], hoy: null, actualizado: null } };
  copiarMarcas(cfg, base);
  const r0 = elegirLibre(tipo, base, cupos, now, mismoProveedor, soloCuenta, true);
  if (!r0.modelo || (r0.modelo === gana.modelo && get(r0, "cuenta") === get(gana, "cuenta"))) return "";
  const antes = (r0.candidatos as Obj[]).find((c) => c.modelo === r0.modelo && get(c, "cuenta") === get(r0, "cuenta")) ?? {};
  // el mismo modelo con otro effort (lo cambia el modo): eso ya lo dijo el motivo
  if (gana._effort_modo && get(antes, "nombre") === gana.nombre && get(antes, "cuenta") === get(gana, "cuenta")) return "";
  const causas: string[] = [];
  const rtc = cands.find((c) => get(c, "proveedor") === "claude" && c.ritmo && !c.descartado_por)?.ritmo || cands.find((c) => get(c, "proveedor") === "claude" && c.ritmo)?.ritmo || null;
  if (plan.hoy) causas.push(plan.hasta ? `modo ${textoModo(plan, now)}` : `el plan dice ${plan.hoy === "gastar" ? "gastar" : "ahorrar"} hoy`);
  else if (rtc && rtc.ratio > 1.1) causas.push(`Claude va ${veces(rtc.ratio)} por encima del ritmo semanal`);
  else if (rtc && rtc.ratio < 0.9) causas.push(`Claude va ${veces(rtc.ratio)} del ritmo semanal (sobra cupo antes del reinicio)`);
  if (plan.ausente.length && rtc && rtc.h_activas < rtc.h) causas.push(`hay días ausentes antes del reinicio (quedan ${humano(rtc.h_activas)} de trabajo)`);
  // el perfil que puso el modo ya está dicho
  if (cfg.perfil !== "equilibrado" && modoDePlan(plan) === "normal") causas.push(`perfil ${cfg.perfil}`);
  if (!causas.length) causas.push("el ritmo semanal");
  const gratis = (gana.gratis || get(gana, "proveedor") === "local") && !gana.nombre.includes("gratis") ? " gratis" : "";
  const txt = causas.join(", ");
  return ` ${txt[0]!.toUpperCase() + txt.slice(1)}: uso ${gana.nombre}${gratis} en lugar de ${get(antes, "nombre", r0.modelo)}.`;
}

function avisosDeUso(cupos: Obj, now: Date): string[] {
  const out: string[] = [];
  for (const s of get(cupos, "suscripciones", [])) {
    const filas: [unknown, Obj[]][] = !tieneGrupos(s) ? [[get(s, "nombre", get(s, "id")), get(s, "ventanas", [])]] : (get(s, "grupos", []) || []).map((g: Obj) => [get(g, "nombre", get(g, "id")), get(g, "ventanas", [])]);
    for (const [nombre, vs] of filas) {
      for (const w of vs) {
        if (get(w, "usado") !== null && w.usado >= AVISO_USO) {
          const h = horasHasta(get(w, "vuelve"), now);
          out.push(`${pyStr(nombre)} ${nombreVentana(w.id)} al ${pct(w.usado)}${h !== null ? `, vuelve en ${humano(h)}` : ""}`);
        }
      }
    }
  }
  return out;
}

function motivoDe(gana: Obj, pool: Obj[], tipo: string, minimo: number, _minimoFam: unknown, todoLleno: boolean, now: Date, _cands: Obj[]): string {
  const pide = `${tipo} pide calidad ${fn(minimo)} o más`;
  if (todoLleno) {
    return `Todos los cupos que sirven para ${tipo} están llenos o en reserva; el más barato que alcanza la calidad (${tipo} pide ${fn(minimo)}) es ${gana.nombre}, que ${verdad(gana.vuelve) ? `vuelve en ${humano(horasHasta(gana.vuelve, now))}` : "no dice cuándo vuelve"}. Va a toparse con el límite.`;
  }
  const partes = [`${gana.nombre} alcanza para ${tipo} (calidad ${fn(gana.calidad)}; ${pide})`];
  if (get(gana, "proveedor") === "dsh") {
    partes.push(gana.gratis ? "Es gratis y no gasta ningún cupo" : gana.plan_go ? `Va por tu plan ${gana.plan_go === "go-plus" ? "Go Plus" : "Go"} de OpenCode (cupo propio por modelo, costo marginal ~0)` : "Se paga con tu key de DeepSeek");
  } else if (gana.cupo_libre !== null) {
    const h = horasHasta(gana.vuelve, now);
    partes.push(`Le queda ${pct(gana.cupo_libre)} libre y vuelve en ${humano(h)}`);
  } else partes.push("No hay dato de su cupo, así que no se lo puede descartar");
  const otros = pool.filter((c) => c !== gana);
  if (otros.length) {
    const sig = maxPor(otros, (c) => [c.puntaje, c.calidad]);
    partes.push(`Le gana a ${sig.nombre} (${fmtF(gana.puntaje, 1)} contra ${fmtF(sig.puntaje, 1)} puntos)`);
  }
  if (gana.grupo === "claude-gpt" && (gana.familia === "opus" || gana.familia === "sonnet")) partes.push("El Claude de Google se gasta antes que la ventana de 5 h del Claude oficial");
  if (gana.hereda_de) partes.push(`Artificial Analysis todavía no lo mide: calidad y costo estimados, los de ${pyStr(gana.hereda_de).startsWith("grok:") ? nombreGrokLegible(pyStr(gana.hereda_de).slice(5)) : nombreClaudeDeId(gana.hereda_de)}`);
  else if (gana.estimada && gana.proveedor === "grok") partes.push("Artificial Analysis no lo mide, ni a uno anterior: calidad estimada");
  return partes.join(". ") + ".";
}

// --- explicación en castellano llano -----------------------------------------------------------------
function explicar(r: Obj, now: Date, cupos: Obj, cfg: Obj): string {
  const L = [`Tipo de tarea: ${pyStr(get(r, "tipo"))}`];
  for (const a of get(r, "avisos", [])) L.push(`Ojo: ${a}.`);
  const res = cfg.reserva;
  let resT: string;
  if (res === null || res === undefined) resT = "ninguna";
  else if (esDict(res)) resT = Object.entries(res).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([k, v]) => `${nombreVentana(k)} ${pct(v)}`).join(", ");
  else resT = pct(res);
  L.push(`Reserva del Claude oficial: ${resT}. Excluidos: ${cfg.excluir.join(", ") || "ninguno"}. Si no hay cupo: ${cfg.sin_cupo}${cfg.sin_cupo_de !== "gemini.sin_claude" ? "" : " (de gemini.sin_claude)"}.`);
  const plan = planDe(cfg, now);
  L.push(`Perfil: ${cfg.perfil}. Reserva para el líder (semanal de Claude): ${textoReservasLider(cfg, cupos, now)}. Plan: ausente ${plan.ausente.join(", ") || "ningún día"}; hoy ${plan.hasta ? textoModo(plan, now) : plan.hoy === "gastar" ? "gastar" : plan.hoy === "ahorrar" ? "ahorrar" : "sin pista"}.`);
  for (const rt of get(r, "ritmo", [])) L.push(`  Ritmo ${pyStr(rt.nombre) + (verdad(get(rt, "grupo")) ? ` – ${rt.grupo}` : "")} semanal: usado ${textoUsadoRitmo(rt)}, esperado ${pct(rt.esperado)} -> ${veces(rt.ratio)}`);
  const reglas = (cfg.uso_por_modelo as [string, string][]).filter(([, v]) => v !== "libre");
  if (reglas.length) {
    L.push(`Uso por modelo: ${reglas.map(([k, v]) => `${k} → ${v.replace(/_/g, " ")}`).join("; ")}. Tareas poco importantes: ${cfg.tipos_poco_importantes.join(", ") || "ninguna"}. Tareas finales: ${cfg.tipos_finales.join(", ") || "ninguna"}.`);
  }
  if (cfg.tipos_finales.includes(get(r, "tipo"))) L.push("Esta tarea cuenta como final: los modelos de uso solo final pueden entrar.");
  L.push("");
  L.push("Cupos que mira:");
  for (const s of get(cupos, "suscripciones", [])) {
    if (!tieneGrupos(s)) {
      L.push(`  ${s.nombre}: ${ventanasTxt(get(s, "ventanas", []), now)}`);
      if (provDe(s) === "claude") for (const m of get(s, "modelos", []) || []) L.push(`  ${s.nombre} – ${get(m, "nombre", get(m, "id"))}: ${ventanasTxt(get(m, "ventanas", []), now)}`);
    } else {
      for (const g of get(s, "grupos", []) || []) {
        const ex = verdad(get(g, "hasta")) ? `  (hasta el ${g.hasta})` : "";
        L.push(`  ${s.nombre} – ${g.nombre}: ${ventanasTxt(get(g, "ventanas", []), now)}${ex}`);
      }
      for (const m of get(s, "modelos", []) || []) L.push(`  ${s.nombre} – ${get(m, "nombre", get(m, "id"))}: ${ventanasTxt(get(m, "ventanas", []), now)}`);
    }
  }
  L.push("");
  L.push("Candidatos (de mejor a peor puntaje):");
  for (const c of get(r, "candidatos", [])) {
    const nom = c.modelo + (verdad(get(c, "effort")) ? " " + c.effort : "");
    if (c.descartado_por) L.push(`  ✗ ${nom} — descartado: ${c.descartado_por}`);
    else {
      const cupo = c.cupo_libre !== null ? `cupo libre ${pct(c.cupo_libre)}` : "sin dato de cupo";
      L.push(`  ✓ ${nom} — calidad ${pyStr(c.calidad, esFloat(c, "calidad"))}, ${cupo}, ${fmtF(c.puntaje, 1)} puntos${verdad(get(c, "aviso")) ? `  [${c.aviso}]` : ""}`);
    }
  }
  L.push("");
  if (verdad(get(r, "modelo"))) L.push(`Elijo: ${r.modelo}${verdad(get(r, "effort")) ? ` (effort ${r.effort})` : ""}`);
  else L.push("No elijo ninguno.");
  L.push(r.motivo);
  if (esDict(get(r, "espera"))) {
    L.push(`${r.espera.texto}, queda en cola: pa no cambia el modelo; con --async la deja en cola y sale sola al reinicio, en primer plano no la lanza (sale 75). Si el reinicio estuviera a más de ${ESPERA_MAX_H} h, lo de sin_cupo.`);
  }
  if (verdad(get(r, "todo_lleno")) && verdad(get(r, "modelo"))) {
    const t: Obj = {
      otro: 'Con sin_cupo "otro", pa lo lanza igual y, si choca el límite sin haber hecho nada, lo marca agotado y relanza con el siguiente.',
      esperar: `Con sin_cupo "esperar", pa no lo lanza: con --async hace cola hasta que vuelva un cupo${verdad(get(r, "vuelve_antes")) ? ` (el primero vuelve en ${humano(horasHasta(r.vuelve_antes, now))})` : ""}.`,
      fallar: 'Con sin_cupo "fallar", pa no lo lanza (sale 96).',
    };
    L.push(t[get(r, "sin_cupo", "otro")]);
  }
  return L.join("\n");
}

function ventanasTxt(vs: Obj[], now: Date): string {
  if (!verdad(vs)) return "sin ventanas";
  const out: string[] = [];
  for (const w of vs) {
    if (get(w, "usado") === null) out.push(`${w.id} sin dato`);
    else {
      const h = horasHasta(get(w, "vuelve"), now);
      out.push(`${w.id} ${pct(1 - w.usado)} libre${h !== null ? ` (vuelve en ${humano(h)})` : ""}`);
    }
  }
  return out.join(", ");
}

// --- resolver un id de modelo ------------------------------------------------------------------------
/** Cómo lanzar un id de reparto. {motor: claude|agy|codex|grok|ollama|dsh|opencode, modelo, effort?}. null si no se reconoce. */
export function resolver(mid: string): Obj | null {
  if (mid.startsWith("agy:")) return { motor: "agy", modelo: mid.slice(4), id: mid, nota: `agy --model ${mid.slice(4)}` };
  if (mid.startsWith("gemini-")) return { motor: "agy", modelo: mid, id: mid, nota: `agy --model ${mid}` };
  const aliases = aliasMasNuevosCodex(modelosCodexCatalogo());
  const soloAlias = aliases[mid.toLowerCase()];
  if (soloAlias) return { motor: "codex", modelo: soloAlias.slug, id: soloAlias.id, nota: `codex exec -m ${soloAlias.slug}` };
  let m = new RegExp(`^codex:(.+)-(${EFFORTS_CODEX.join("|")})$`, "s").exec(mid);
  if (m) {
    const slug = aliases[m[1]!.toLowerCase()]?.slug ?? m[1]!;
    const idResuelto = `codex:${slug}-${m[2]}`;
    return { motor: "codex", modelo: slug, effort: m[2], id: idResuelto, nota: `codex exec -m ${slug} -c model_reasoning_effort=${m[2]}` };
  }
  m = new RegExp(`^grok:(grok-.+)-(${EFFORTS_GROK_PA.join("|")})$`, "s").exec(mid);
  if (m) return { motor: "grok", modelo: m[1], effort: m[2], id: mid, nota: `grok -m ${m[1]} --reasoning-effort ${m[2]}` };
  if (mid.startsWith("ollama:")) return { motor: "ollama", modelo: mid.slice(7), id: mid };
  m = /^dsh:(ollama|opencode|deepseek)\/(.+)$/s.exec(mid);
  if (m) return { motor: "dsh", modelo: m[2], proveedor: m[1], id: mid, nota: `pa -m ${mid} (motor/dsh/correr.mjs)` };
  m = /^opencode:([A-Za-z0-9][A-Za-z0-9._-]*)\/(.+)$/s.exec(mid);
  if (m) return { motor: "opencode", modelo: m[2], proveedor: m[1], id: mid, nota: `pa -m ${mid} (motor/opencode/correr.mjs)` };
  if (mid.startsWith("claude-")) return { motor: "claude", modelo: mid, id: mid };
  return null;
}

function cuentaPara(mid: string, cupos: Obj, _now: Date): Obj | null {
  const r = resolver(mid);
  if (r && r.motor === "codex") return { cuenta: "chatgpt", proveedor: "chatgpt", cupo_libre: null, agotada: false };
  if (r && r.motor === "grok") return { cuenta: "grok", proveedor: "grok", cupo_libre: null, agotada: false };
  if (!r || (r.motor !== "claude" && r.motor !== "agy")) return null;
  const prov = r.motor === "claude" ? "claude" : "google";
  const gid = prov === "claude" ? null : grupoDeModelo(mid);
  let mejor: [unknown[], unknown, number, boolean, boolean] | null = null;
  const elegida = preferidas()[prov];
  for (const s of get(cupos, "suscripciones", [])) {
    if (provDe(s) !== prov) continue;
    let vs: Obj[];
    let agot: boolean;
    if (prov === "claude") [vs, agot] = [get(s, "ventanas", []) || [], verdad(get(s, "agotado"))];
    else {
      const g = ((get(s, "grupos", []) || []) as Obj[]).find((g) => get(g, "id") === gid) ?? {};
      [vs, agot] = [get(g, "ventanas", []) || [], verdad(get(g, "agotado"))];
    }
    const conUso = vs.filter((w) => get(w, "usado") !== null);
    const us = conUso.map((w) => w.usado as number);
    const maxW = conUso.length ? maxPor(conUso, (w) => [w.usado]) : null;
    const libre = !us.length ? -1.0 : 1 - Math.max(...us);
    const k = [cuentaDe(s) === elegida, !agot, libre, !suf(cuentaDe(s))];
    const kk = (a: unknown[], b: unknown[]) => {
      for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return (a[i] as number) > (b[i] as number);
      return false;
    };
    if (mejor === null || kk(k, mejor[0])) mejor = [k, cuentaDe(s), libre, agot, maxW ? esFloat(maxW, "usado") : true];
  }
  if (!mejor) return { cuenta: prov, proveedor: prov, cupo_libre: null, agotada: false };
  const o: Obj = { cuenta: mejor[1], proveedor: prov, cupo_libre: mejor[2] < 0 ? null : pyRound(mejor[2], 4), agotada: mejor[3] };
  return marcarSi(o, "cupo_libre", mejor[4]);
}

// --- sustituir un claude-* por el mismo modelo por agy --------------------------------------------------
const TIPOS_CON_CHEQUEO = ["mecanico", "lectura"]; // con chequeo, reparto ofrece primero los gratis de OpenCode (REPARTO_CON_CHEQUEO=1, lo pone pa)
const SUST_SIN_TIPOS = ["frontend", "diseno"]; // necesitan la herramienta Skill, que agy no tiene: quedan en Claude
const SUST_MARGEN = 0.1; // agy tiene que estar al menos esto más libre que el Claude oficial
const SUST_MIN_LIBRE = 0.25; // y a agy le tiene que quedar al menos esto (sus cupos son chicos y se acaban en minutos)

/** `sustituir` de reparto: ¿conviene correr este claude-* por agy (el MISMO modelo, con el effort equivalente)? Ver la versión de python. */
function sustituir(mid0: string, tipo0: string | null, effort: string | null, cfg: Obj, cupos: Obj, now: Date): Obj {
  const mid = (mid0 || "").trim().toLowerCase();
  const tipo = (tipo0 || "").toLowerCase().replace(/ñ/g, "n");
  const r: Obj = { version: VERSION, sustituir: false, de: mid, a: null, tipo: tipo || null, effort: null, motivo: "", cupo_agy: null, cupo_claude: null, vuelve_agy: null };
  const marcas = () => {
    for (const k of ["cupo_agy", "cupo_claude"]) if (r[k] !== null) conFloat(r, k);
    return r;
  };
  if (!/^claude-(?:opus|sonnet)-[a-z0-9.-]+$/.test(mid)) {
    r.motivo = `${mid} no tiene el mismo modelo por agy`;
    return r;
  }
  if (cfg.reparto === "fijo") {
    r.motivo = "el reparto está fijo en modelos.json";
    return r;
  }
  if (SUST_SIN_TIPOS.includes(tipo)) {
    r.motivo = `${tipo} necesita la herramienta Skill y agy no la tiene`;
    return r;
  }
  const e = (effort || get(cfg.effort_por_tipo, tipo || "codigo-acotado", "high")).toLowerCase();
  if (!EFFORTS_AGY.includes(e)) {
    r.motivo = `agy no tiene el effort ${e}`;
    return r;
  }
  r.effort = e;
  let [cands] = armarCandidatos(tipo || "codigo-acotado", cfg, cupos, now, e);
  cands = soloLaPreferida(cands, cupos);
  const agy = cands.find((c) => c.modelo.toLowerCase() === `agy:${mid}-${e}`);
  if (!agy) {
    r.motivo = `agy no ofrece ${mid} en effort ${e}`;
    return r;
  }
  r.cupo_agy = agy.cupo_libre;
  r.vuelve_agy = agy.vuelve;
  if (agy.descartado_por) {
    r.motivo = `agy: ${agy.descartado_por}`;
    return marcas();
  }
  const cl = claudeOficial(cands, mid);
  r.cupo_claude = cl ? cl.cupo_libre : null;
  if (agy.cupo_libre === null) {
    r.motivo = "agy sin dato de cupo";
    return marcas();
  }
  if (agy.cupo_libre < SUST_MIN_LIBRE) {
    r.motivo = `a agy le queda ${pct(agy.cupo_libre)} libre (menos del ${pct(SUST_MIN_LIBRE)})`;
    return marcas();
  }
  if (cl && cl.cupo_libre !== null && agy.cupo_libre < cl.cupo_libre + SUST_MARGEN) {
    r.motivo = `el Claude oficial tiene ${pct(cl.cupo_libre)} libre y agy ${pct(agy.cupo_libre)}`;
    return marcas();
  }
  r.sustituir = true;
  r.a = agy.modelo;
  r.motivo = `agy tiene ${pct(agy.cupo_libre)} libre${verdad(agy.vuelve) ? ` (vuelve en ${humano(horasHasta(agy.vuelve, now))})` : ""} y el Claude oficial ${cl && cl.cupo_libre !== null ? pct(cl.cupo_libre) : "sin dato"}`;
  return marcas();
}

/** El candidato del Claude oficial de ese id; uno anterior (ya no es candidato) comparte el cupo del actual de su familia. */
function claudeOficial(cands: Obj[], mid: string): Obj | undefined {
  const oficiales = cands.filter((c) => get(c, "proveedor") === "claude");
  return oficiales.find((c) => c.modelo.toLowerCase() === mid) ?? oficiales.find((c) => anterioresClaude(c.modelo).includes(mid));
}

/** `otro_camino` de reparto: el MISMO modelo de agy por el Claude oficial, si está habilitado. Ver la versión de python. */
function otroCamino(mid0: string, cfg: Obj, cupos: Obj, now: Date): Obj {
  const mid = (mid0 || "").trim().toLowerCase();
  const r: Obj = { version: VERSION, camino: false, de: mid, modelo: null, effort: null, cuenta: null, motivo: "" };
  const m = /^agy:(claude-(?:opus|sonnet)-[a-z0-9.-]+?)-(low|medium|high)$/.exec(mid);
  if (!m) {
    r.motivo = `${mid} no tiene el mismo modelo por Claude`;
    return r;
  }
  const [base, e] = [m[1]!, m[2]!];
  const [cands] = armarCandidatos("codigo-acotado", cfg, cupos, now, e);
  const cl = claudeOficial(soloLaPreferida(cands, cupos), base);
  if (!cl) {
    r.motivo = `el Claude oficial no ofrece ${base}`;
    return r;
  }
  const d = cl.descartado_por;
  if (d && !String(d).startsWith("reserva")) {
    r.motivo = `Claude: ${d}`;
    return r;
  }
  r.camino = true;
  r.modelo = base;
  r.effort = verdad(get(cl, "effort")) ? cl.effort : e;
  r.cuenta = get(cl, "cuenta");
  r.motivo = `el mismo modelo por el Claude oficial (${cl.cupo_libre !== null ? pct(cl.cupo_libre) : "sin dato"} libre)`;
  return r;
}

function registrarSustitucion(r: Obj, now: Date) {
  const fila: Obj = { ts: iso(now), de: r.de, a: r.a, tipo: get(r, "tipo"), cupo_agy: get(r, "cupo_agy"), cupo_claude: get(r, "cupo_claude") };
  for (const k of ["cupo_agy", "cupo_claude"]) if (fila[k] !== null) conFloat(fila, k);
  try {
    mkdirSync(stateDir(), { recursive: true });
    appendFileSync(path.join(stateDir(), "sustituciones.jsonl"), jsonPy(fila) + "\n");
  } catch {
    /* nunca rompe */
  }
}

/** `caminos_hoy`: una línea con qué camino conviene hoy por familia (para arriba del resumen del líder). "" si no hay nada que decir. */
function caminosHoy(cfg: Obj, cupos: Obj, now: Date): string {
  if (cfg.reparto === "fijo") return "";
  const partes: string[] = [];
  const [cands] = armarCandidatos("codigo-acotado", cfg, cupos, now);
  const ids: string[] = [];
  for (const fam of ["opus", "sonnet"]) {
    for (const c of cands) if (get(c, "proveedor") === "claude" && c.familia === fam && !ids.includes(c.modelo) && !excluidoPor(c.modelo, cfg.excluir, fam)) ids.push(c.modelo);
  }
  for (const mid of ids) {
    const r = sustituir(mid, null, null, cfg, cupos, now);
    partes.push(`${mid} → ${r.sustituir ? `agy (${pct(r.cupo_agy)} libre; Claude ${r.cupo_claude !== null ? pct(r.cupo_claude) : "sin dato"})` : `Claude (${r.motivo})`}`);
  }
  const [gratis] = armarCandidatos("mecanico", cfg, cupos, now);
  const libres = gratis.filter((c) => get(c, "grupo") === "opencode-free" && !c.descartado_por);
  if (libres.length) {
    const mejor = maxPor(libres, (c) => [c.calidad]);
    partes.push(`mecanico/lectura con chequeo → OpenCode gratis (${mejor.modelo}, ${pct(mejor.cupo_libre !== null ? mejor.cupo_libre : 1.0)} libre)`);
  } else if (gratis.some((c) => get(c, "grupo") === "opencode-free")) partes.push("mecanico/lectura con chequeo → sin OpenCode gratis hoy");
  if (!partes.length) return "";
  return `Camino hoy (un -m claude-* pasa solo a agy si conviene; --exacto lo evita): ${partes.join(" · ")}.`;
}

// --- main --------------------------------------------------------------------------------------------
/** «24/12 a las 20:17» en hora local, o null si la fecha no se puede leer. */
function fechaHoraCriolla(v: unknown): string | null {
  const d = parseIso(v);
  if (!d) return null;
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getDate())}/${p(d.getMonth() + 1)} a las ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** La línea del regalo para la salida en texto, o null si no hay regalo legible. */
function lineaRegalo(r: unknown): string | null {
  if (!esDict(r)) return null;
  const cuando = fechaHoraCriolla(r.cuando);
  const vence = fechaHoraCriolla(r.vence);
  if (!cuando || !vence) return null;
  return `regalo: se llenó antes de la hora el ${cuando}; vence el ${vence}`;
}

export function textoCupos(d: Obj, now: Date): string {
  const L = [`Cupos leídos ${pyStr(get(d, "leido", "?"))}`];
  for (const s of get(d, "suscripciones", [])) {
    if (!tieneGrupos(s)) {
      L.push(`${s.nombre}: ${ventanasTxt(get(s, "ventanas", []), now)}${verdad(get(s, "nota")) ? `  (${s.nota})` : ""}`);
      const regalo = lineaRegalo(get(s, "regalo"));
      if (regalo) L.push(`  ${regalo}`);
      for (const m of get(s, "modelos", []) || []) L.push(`  ${get(m, "nombre", get(m, "id"))}: ${ventanasTxt(get(m, "ventanas", []), now)}`);
    } else {
      L.push(`${s.nombre}:`);
      for (const g of get(s, "grupos", []) || []) {
        L.push(`  ${g.nombre}: ${ventanasTxt(get(g, "ventanas", []), now)}${verdad(get(g, "hasta")) ? `  (hasta el ${g.hasta})` : ""}${verdad(get(g, "nota")) ? `  (${g.nota})` : ""}`);
        const regalo = lineaRegalo(get(g, "regalo"));
        if (regalo) L.push(`    ${regalo}`);
      }
    }
  }
  return L.join("\n");
}

function proveedorDe(c: Obj): string {
  if (c.proveedor !== "dsh") return c.proveedor;
  return c.modelo.startsWith("opencode:") ? "opencode" : c.modelo.split(":").slice(1).join(":").split("/")[0];
}

function extrasTabla(cfg: Obj, c: Obj): Obj {
  const ex = get(c, "origen") === "artificial-analysis" ? aaBuscarExtras(cfg.aa, c.modelo) : {};
  const out: Obj = {};
  for (const [campo, clave] of [["coding_por_effort", "coding"], ["agentic_por_effort", "agentic"], ["costo_por_effort", "cost"], ["tokens_por_effort", "tokens"], ["tiempo_por_effort", "time"]] as [string, string][]) {
    const d: Obj = {};
    for (const [e, v] of Object.entries(ex)) if (clave in v) d[e] = clave === "coding" || clave === "agentic" ? _n(v[clave]) : pyRound(v[clave], 4);
    if (clave !== "coding" && clave !== "agentic") conFloat(d, ...Object.keys(d));
    if (Object.keys(d).length) out[campo] = d;
  }
  if (Object.keys(ex).length) {
    const f: Obj = {};
    for (const [e, v] of Object.entries(ex)) f[e] = !v.suplemento ? "api" : v.aproximado ? "suplemento~" : "suplemento";
    out.fuente_por_effort = f;
  }
  return out;
}

function effortsEstimadosTabla(c: Obj): Obj {
  const medido: MapaEf = get(c, "calidad_por_effort") || {};
  const est = ((get(c, "efforts_posibles") || []) as string[]).filter((e) => !(e in medido));
  if (!Object.keys(medido).length || !est.length) return {};
  const q: Obj = {};
  for (const e of est) q[e] = calidadEnEffort(medido, e, c.calidad_mejor);
  return { efforts_estimados: est, calidad_estimada_por_effort: q };
}

/** La obediencia de la fila de `--tabla` (un id, sin effort fijo): la del effort que muestra la tabla (EFFORT_TABLA), si hay examen. */
function obedienciaDeTabla(c: Obj, cfg: Obj): Obj {
  const e = leerObediencia().modelos[claveObediencia(String(c.modelo ?? ""), EFFORT_TABLA)];
  if (!e || typeof e.nota !== "number") return {};
  return { obediencia: { ok: e.ok, total: e.total, nota: e.nota, pts: puntosObediencia(e.nota, cfg.peso_obediencia) } };
}

function tabla(cfg: Obj, cupos: Obj, now: Date): Obj[] {
  const [cands] = armarCandidatos("lectura", cfg, cupos, now, EFFORT_TABLA);
  const out: Obj[] = [];
  for (const c of cands) {
    let fam = c.familia;
    if (fam === "dsh") fam = c.modelo.startsWith("opencode:") ? "opencode" : "dsh";
    const x = excluidoPor(c.modelo, cfg.excluir, fam) ?? (filtrado(c.modelo, cfg.sin_entrenar) ? "entrena con tus datos" : null);
    const gratis = c.proveedor === "local" || verdad(get(c, "gratis"));
    const fila: Obj = {
      id: c.modelo, nombre: c.nombre, proveedor: proveedorDe(c), cuenta: get(c, "cuenta"),
      grupo: c.grupo, familia: c.familia, familia_excluir: fam, calidad: c.calidad, effort_usado: get(c, "effort_calidad"), calidad_por_effort: get(c, "calidad_por_effort") || {}, estimada: verdad(get(c, "estimada")) || verdad(get(c, "hereda_de")),
      ...(c.hereda_de ? { hereda_de: c.hereda_de } : {}),
      ...effortsEstimadosTabla(c),
      ...extrasTabla(cfg, c),
      origen: get(c, "origen") || (verdad(get(c, "estimada")) ? "estimada" : "defecto"),
      aa_fecha: get(c, "origen") === "artificial-analysis" && cfg.aa ? cfg.aa.fecha : null,
      ...(get(c, "origen") === "artificial-analysis" && cfg.aa?.foto ? { aa_foto: true } : {}),
      gratis, ...(verdad(get(c, "plan_go")) ? { plan: c.plan_go, go: goTopes(cfg, c.modelo) } : {}),
      cupo_libre: c.cupo_libre, vuelve: c.vuelve, ventanas: get(c, "ventanas", []), ...obedienciaDeTabla(c, cfg),
      urgencia: get(c, "urgencia", 0.0), permitido: !x, excluido_por: x,
      agotado: verdad(get(c, "agotado_grupo")) || (verdad(c.descartado_por) && ["dijo sin cupo", "Claude dijo", "ventana"].some((p) => c.descartado_por.startsWith(p))),
    };
    // por qué el cupo lo deja afuera ahora (para una tarea corta; con --tipo T sale el de ese tipo)
    if (c._no_entra) fila.motivo_cupo = c._no_entra.texto;
    else if (c._freno) fila.motivo_cupo = c.descartado_por;
    conFloat(fila, "urgencia");
    marcarSi(fila, "cupo_libre", esFloat(c, "cupo_libre"));
    out.push(fila);
  }
  return out;
}

function textoTabla(filas: Obj[], now: Date): string {
  const L = [`${"modelo".padEnd(46)} ${"proveedor".padEnd(9)} ${"int.".padStart(5)}  ${"esfuerzo".padEnd(17)} ${"costo".padEnd(6)} ${"cupo libre".padEnd(10)} permitido`];
  for (const f of filas) {
    let cupo = f.cupo_libre === null ? "-" : pct(f.cupo_libre);
    // el cupo gratis de OpenCode es de toda la cuenta y no se mide en %: agotado se dice con palabras, no con "0 %"
    if (verdad(f.agotado) && f.grupo === "opencode-free") cupo = "SIN CUPO";
    if (verdad(f.vuelve)) cupo += ` (vuelve en ${humano(horasHasta(f.vuelve, now))})`;
    const ef = get(f, "effort_usado");
    const efTxt = !verdad(ef) ? "-" : `${ef} ${((get(f, "efforts_estimados") || []) as string[]).includes(ef) || verdad(get(f, "hereda_de")) ? "estimado" : "medido"}`;
    const id = f.id + (suf(get(f, "cuenta")) ? " · " + f.cuenta : "");
    L.push(`${id.padEnd(46)} ${pyStr(f.proveedor).padEnd(9)} ${fmtF(f.calidad, 1).padStart(5)}${f.estimada ? "~" : " "}  ${efTxt.padEnd(17)} ${(f.gratis ? "gratis" : get(f, "plan") ? "Go" : "pago").padEnd(6)} ${cupo.padEnd(10)} ${f.permitido ? "sí" : `no (${f.excluido_por})`}${f.motivo_cupo ? ` · ${f.motivo_cupo}` : ""}${f.hereda_de ? ` · ~ hereda de ${f.hereda_de}` : ""}`);
  }
  return L.join("\n");
}

const RESUMEN_MAX = 24;
const RESUMEN_EFFORTS: [string, string][] = [["low", "low"], ["medium", "med"], ["high", "high"], ["xhigh", "xhigh"], ["max", "max"]];

function paraQueSirve(f: Obj): string {
  const [fam, mid] = [f.familia, f.id];
  const porFamilia: Obj = {
    opus: "bases críticas, bug sin pista, o tras un fallo de uno menor",
    fable: "lo más difícil, sólo con -m y motivo; el más caro (x2,5 de Opus), gasta cupo de Claude",
    sonnet: "pedido ambiguo, varias partes, o si Haiku ya falló",
    haiku: "default si la tarea se describe con precisión (archivos, qué cambiar, listo, chequeo): lectura, mecánico, código e interfaz chica",
    neon: "código, interfaz, diseño y bugs difíciles; cupo de Gemini, contexto largo (1M)",
    helium: "código e interfaz; cupo de Gemini, contexto largo (1M)",
    argon: "diseño y segunda opinión; contexto largo (1M)",
    hydrogen: "código e interfaz al nivel de Sonnet; cupo de Gemini",
    "gpt-oss": "mecánico simple; sigue poco el contrato",
    astra: "tareas grandes (ChatGPT, cupo de Codex)",
    sol: "código medio (ChatGPT, cupo de Codex)",
    terra: "tareas grandes de investigación y datos (ChatGPT, cupo de Codex)",
    luna: "tareas chicas (ChatGPT, cupo de Codex)",
  };
  if (fam in porFamilia) return porFamilia[fam];
  if (f.proveedor === "local" || mid.toLowerCase().startsWith("ollama:") || mid.toLowerCase().startsWith("dsh:ollama")) return "mecánico y lectura; lento y usa la GPU del dueño";
  if (f.calidad >= 45) return "código acotado con chequeo; no gasta cupo de pago";
  if (f.calidad >= 38) return "mecánico, lectura y código chico con chequeo";
  return "sólo mecánico con chequeo determinista";
}

function resumen(cfg: Obj, cupos: Obj, now: Date): Obj[] {
  const porId = new Map<string, Obj>();
  for (const f of tabla(cfg, cupos, now)) {
    if (!f.permitido) continue;
    const v = porId.get(f.id);
    if (v === undefined || (f.cupo_libre !== null ? f.cupo_libre : 2) > (v.cupo_libre !== null ? v.cupo_libre : 2)) porId.set(f.id, f);
  }
  const out: Obj[] = [];
  for (const f of porId.values()) {
    const intel: Record<string, [number, boolean]> = {};
    for (const [e, v] of Object.entries((get(f, "calidad_por_effort") || {}) as Obj)) intel[e] = [v, verdad(get(f, "hereda_de"))];
    for (const [e, v] of Object.entries((get(f, "calidad_estimada_por_effort") || {}) as Obj)) if (!(e in intel)) intel[e] = [v, true];
    let costo: number | null;
    let costoF = true;
    if (f.gratis) costo = null;
    else if (verdad(get(f, "plan"))) {
      costo = get(cfg.costo, "opencode-go", COSTO_GO);
      if ("opencode-go" in cfg.costo) costoF = esFloat(cfg.costo, "opencode-go");
    } else if (f.familia in cfg.costo) {
      costo = cfg.costo[f.familia];
      costoF = esFloat(cfg.costo, f.familia);
    } else costo = f.familia === "dsh" ? COSTO_DSH_PAGO : 0.3;
    const fila: Obj = {
      id: f.id, proveedor: f.proveedor, familia: f.familia, calidad: f.calidad, estimada: f.estimada,
      effort_usado: get(f, "effort_usado"), intel, costo, gratis: f.gratis, plan: get(f, "plan"),
      cupo_libre: f.cupo_libre, vuelve: f.vuelve, agotado: f.agotado, sirve_para: paraQueSirve(f),
    };
    marcarSi(fila, "costo", costoF);
    marcarSi(fila, "cupo_libre", esFloat(f, "cupo_libre"));
    out.push(fila);
  }
  return ordenarPor(out, (r) => [-r.calidad, r.id]);
}

/** Lo medido que usa `--tipo`, por tipo: (modelo, effort) con MEDIDO_MIN_N corridas con dato o más, del mejor ok% al peor. */
function medidoPorTipo(now: Date): Record<string, { modelo: string; effort: string; n: number; ok_pct: number; fuera: boolean }[]> {
  const out: Record<string, { modelo: string; effort: string; n: number; ok_pct: number; fuera: boolean }[]> = {};
  for (const [k, [n, ok]] of rindeDeModelos(now)) {
    const p = k.split("\t");
    if (p.length !== 3 || !p[0] || n < MEDIDO_MIN_N) continue;
    const ok_pct = pyRound((100 * ok) / n, 0);
    (out[p[0]!] ??= []).push({ modelo: p[1]!, effort: p[2]!, n, ok_pct, fuera: ok_pct < MEDIDO_FUERA_OK });
  }
  for (const l of Object.values(out)) l.sort((a, b) => b.ok_pct - a.ok_pct || b.n - a.n);
  return Object.fromEntries(Object.entries(out).sort(([a], [b]) => (a < b ? -1 : 1)));
}

function textoMedido(m: ReturnType<typeof medidoPorTipo>): string[] {
  const tipos = Object.keys(m);
  if (!tipos.length) return [];
  return [
    `Medido por tipo (pa --rinde, ${RINDE_DIAS} días, ${MEDIDO_MIN_N}+ corridas; pesa en --tipo, menos de ${MEDIDO_FUERA_OK} % queda fuera):`,
    ...tipos.map((t) => `  ${t}: ${m[t]!.map((x) => `${x.modelo}${x.effort ? ` ${x.effort}` : ""} ${x.ok_pct} % (${x.n})${x.fuera ? " FUERA" : ""}`).join(" · ")}`),
  ];
}

/** Lo que la persona eligió por tarea, para el líder; "" si no hay ninguna lista. */
function textoListas(cfg: Obj): string {
  const partes = Object.keys(cfg.workers || {}).flatMap((k) => {
    const l = listaDeTipo(cfg, k);
    if (!l || l.clave !== k) return [];
    return [`${k === "default" ? "las demás tareas" : k}: ${l.opciones.map((o) => `${o.modelo}${o.effort ? ` (effort ${o.effort})` : ""}`).join(", ")}`];
  });
  return partes.length ? `La persona eligió estos modelos por tarea (con --tipo y sin -m elijo entre ésos; con -m sólo valen ésos): ${partes.join("; ")}.` : "";
}

/** Lo que va arriba del resumen: las listas por tarea y el camino de hoy. */
const encabezadoResumen = (cfg: Obj, cupos: Obj, now: Date) => [textoListas(cfg), caminosHoy(cfg, cupos, now)].filter(Boolean).join("\n");

function textoResumen(filas: Obj[], now: Date, caminos = ""): string {
  const L = [
    ...(caminos ? [caminos] : []),
    "Modelos habilitados hoy (reparto --resumen; se refresca con ese comando). Delegá con `--tipo` y sin `-m`: reparto elige. Fijá `-m <id>` y `--effort <e>` sólo con motivo (segunda opinión, base crítica, tras un fallo).",
    "int. = índice de inteligencia de Artificial Analysis por effort (~ = estimado); costo relativo a Opus = 1,0; cupo = libre ahora (y cuándo vuelve).",
  ];
  for (const r of filas.slice(0, RESUMEN_MAX)) {
    let efs: string;
    if (Object.keys(r.intel).length) efs = RESUMEN_EFFORTS.filter(([e]) => e in r.intel).map(([e, c]) => `${c} ${fn(r.intel[e][0])}${r.intel[e][1] ? "~" : ""}`).join(" ");
    else efs = `${fn(r.calidad)}${r.estimada ? "~" : ""}`;
    let precio: string;
    if (r.gratis) precio = "gratis";
    else if (verdad(get(r, "plan"))) precio = "plan Go";
    else precio = `pago x${fmtG(pyRound(r.costo, 2))}`;
    let cupo: string;
    if (r.cupo_libre === null) cupo = "cupo sin límite";
    else if (r.agotado) cupo = "SIN CUPO" + (verdad(r.vuelve) ? ` (vuelve en ${humano(horasHasta(r.vuelve, now))})` : "");
    else cupo = `cupo ${pct(r.cupo_libre)}` + (verdad(r.vuelve) && r.cupo_libre < 0.999 ? ` (vuelve en ${humano(horasHasta(r.vuelve, now))})` : "");
    L.push(`-m ${r.id} · int. ${efs} · ${precio} · ${cupo} · ${r.sirve_para}`);
  }
  if (filas.length > RESUMEN_MAX) L.push(`(+${filas.length - RESUMEN_MAX} modelos más: reparto --tabla)`);
  if (!filas.length) L.push("(ningún modelo habilitado: revisá `excluir` en modelos.json)");
  L.push(...textoMedido(medidoPorTipo(now)));
  L.push("Guía: Haiku por defecto si se describe con precisión, Sonnet si es ambiguo o Haiku falló, Opus sólo bases, bug sin pista o tras un fallo de Sonnet; si hay chequeo, preferí los cupos gratis. Detalle: skill trama-orquestar.");
  return L.join("\n");
}

/** `reparto --resumen --corto` (hook de arranque, < 1,5 KB): el camino de hoy, los 5 modelos libres de más calidad (con su cupo) y «más: reparto --resumen».
 * Cupo de Google sin caché: «cupo sin medir»; con caché vencida: el cupo viejo con «(cupo de hace N min)». */
function textoResumenCorto(filas: Obj[], caminos = ""): string {
  const L = caminos ? [caminos] : [];
  for (const r of filas.filter((f) => !f.agotado).slice(0, 5)) {
    let efs: string;
    if (Object.keys(r.intel).length) efs = RESUMEN_EFFORTS.filter(([e]) => e in r.intel).map(([e, c]) => `${c} ${fn(r.intel[e][0])}`).join(" ");
    else efs = fn(r.calidad);
    const precio = r.gratis ? "gratis" : verdad(get(r, "plan")) ? "plan Go" : `pago x${fmtG(pyRound(r.costo, 2))}`;
    let cupo: string;
    if (r.cupo_libre === null) cupo = r.proveedor === "google" ? "cupo sin medir" : "cupo sin límite";
    else {
      cupo = `cupo ${pct(r.cupo_libre)}`;
      if (r.proveedor === "google" && EDAD_CUPO.vencida) cupo += ` (cupo de hace ${Math.round(EDAD_CUPO.min ?? 0)} min)`;
    }
    L.push(`-m ${r.id} · int. ${efs} · ${precio} · ${cupo}`);
  }
  L.push("más: reparto --resumen");
  return L.join("\n");
}

function aaDiag(cfg: Obj, filas: Obj[]): Obj {
  const aa: IndiceAA | null = cfg.aa;
  const out: Obj = { aa_fecha: aa ? aa.fecha : null, unidades: "Índice de inteligencia de AA (sin calibrar)", modelos: [] };
  const vistos = new Set<string>();
  for (const f of filas) {
    const mid = f.id;
    if (vistos.has(mid)) continue;
    vistos.add(mid);
    const [e] = aa ? aaEntrada(aa, mid) : [null, null];
    const r = aa ? aaBuscar(aa, mid) : null;
    const d: Obj = { id: mid, tokens: aaTokens(mid).join(" "), calidad: f.calidad, origen: f.origen, permitido: f.permitido, aa: null, efforts: {} };
    const hereda = aaHeredado(aa, mid);
    if (hereda) d.hereda_de = hereda;
    if (r && e) {
      const met = r[2];
      d.aa = conFloat({ nombre: r[1], slug: e[met]![2], metrica: met, indice: pyRound(r[0], 2) }, "indice");
      const crudos = aaBuscarEfforts(aa, mid);
      const cal = aaCalidadEfforts(aa, mid);
      const fuentes: Obj = {};
      for (const [ef, v] of Object.entries(aaBuscarExtras(aa, mid))) fuentes[ef] = (v.suplemento && "suplemento") || "api";
      const efs: Obj = {};
      for (const ef of EFFORTS_AA) if (ef in crudos && ef in cal) efs[ef] = conFloat({ indice: pyRound(crudos[ef], 2), usado: cal[ef], estado: "medido", fuente: get(fuentes, ef, "api") }, "indice");
      if (Object.keys(efs).length) {
        for (const ef of EFFORTS_AA) if (!(ef in efs)) efs[ef] = { indice: null, usado: calidadEnEffort(cal, ef, d.aa.indice), estado: "estimado", fuente: null };
        const ord: Obj = {};
        for (const ef of EFFORTS_AA) ord[ef] = efs[ef];
        d.efforts = ord;
      } else d.efforts = efs;
    }
    out.modelos.push(d);
  }
  return out;
}

function textoAaDiag(d: Obj): string {
  const L: string[] = [];
  if (d.aa_fecha === null) L.push("sin caché de Artificial Analysis (aa-modelos.json): ningún modelo se mide; valen los defaults y la estimación por el nombre");
  else {
    L.push(`Artificial Analysis, dato del ${d.aa_fecha}. Unidades: ${d.unidades}`);
    L.push("(medido = lo trae AA o la tabla suplementaria; estimado = interpolado entre los medidos, no es un dato de AA)");
  }
  for (const m of d.modelos) {
    L.push("");
    L.push(`${m.id}${m.permitido ? "" : "   [excluido en modelos.json]"}`);
    if (m.aa) {
      const a = m.aa;
      L.push(`  AA: ${pyStr(a.nombre)} [${a.slug || "-"}]  índice de inteligencia ${pyStr(a.indice, true)}`);
      const efs = Object.entries(m.efforts as Obj).map(([ef, v]) => `${ef} ${fn(v.usado)} (${v.estado}${v.fuente === "suplemento" ? " en " + v.fuente : ""})`).join(" · ");
      L.push(`  por effort: ${efs || "ninguno medido"}`);
    } else L.push(`  AA: sin coincidencia (buscado como "${m.tokens}"); cifra ${pyStr(m.calidad)} de origen ${m.origen}`);
  }
  return L.join("\n");
}

function textoPlan(plan: Plan, ritmo: Obj[], now: Date): string {
  const L: string[] = [];
  L.push(`Días ausentes: ${plan.ausente.join(", ") || "ninguno"}`);
  if (plan.hasta) L.push(`Modo: ${textoModo(plan, now)}`);
  else L.push(`Hoy: ${plan.hoy === "gastar" ? "gastar (usar más las suscripciones)" : plan.hoy === "ahorrar" ? "ahorrar (cuidar las suscripciones)" : "sin pista"}`);
  for (const r of ritmo) {
    const quien = pyStr(r.nombre) + (verdad(get(r, "grupo")) ? ` – ${r.grupo}` : "");
    const nota = r.nivel === "encima" ? " (por encima: los workers usan más modelos gratis)" : r.nivel === "debajo" ? " (por debajo: se aprovecha antes del reinicio)" : " (al ritmo)";
    L.push(`Ritmo ${quien} semanal: usado ${textoUsadoRitmo(r)}, esperado ${pyRound(r.esperado * 100)} % -> ${veces(r.ratio)}${nota}`);
  }
  return L.join("\n");
}

function cmdPlan(args: string[], jsonOut: boolean, cfg: Obj, now: Date, codex: LecturaCodex | null): number {
  const sub = (args.length ? args[0]! : "ver").toLowerCase();
  let plan = planLeer(now);
  let cupos: Obj;
  try {
    cupos = leerCupos(cfg, now, codex);
  } catch {
    cupos = { suscripciones: [] };
  }
  cfg.plan = plan;
  const antes = resumenRitmo(cfg, cupos, now);
  let msg: string | null;
  if (sub === "ausente" && args.length >= 2) {
    let nuevas: string[];
    try {
      nuevas = fechasDe(args.slice(1).join(","), now);
    } catch (e) {
      err(`--plan ausente: ${(e as Error).message}`);
      return 2;
    }
    plan.ausente = [...new Set([...plan.ausente, ...nuevas])].sort();
    msg = `Ausente: ${nuevas.join(", ")}`;
  } else if (sub === "presente" && args.length >= 2) {
    let quitar: string[];
    try {
      quitar = fechasDe(args.slice(1).join(","), now);
    } catch (e) {
      err(`--plan presente: ${(e as Error).message}`);
      return 2;
    }
    plan.ausente = plan.ausente.filter((d) => !quitar.includes(d));
    msg = `Ya no ausente: ${quitar.join(", ")}`;
  } else if ((sub === "gastar-hoy" || sub === "ahorrar-hoy") && args.length === 1) {
    plan = ponerModo(plan, sub.split("-")[0] as ModoGasto);
    msg = `Hoy: ${plan.hoy === "gastar" ? "gastar más de las suscripciones" : "ahorrar las suscripciones"}`;
  } else if (["ahorrar", "ahorro", "gastar"].includes(sub) && args.length <= 2) {
    // hasta cuándo: `hoy` (sin decir nada), un día (ese día entero) o `reinicio` (hasta que se reinicie el cupo semanal)
    const modo: ModoGasto = sub === "gastar" ? "gastar" : "ahorrar";
    const cuando = (args[1] ?? "hoy").toLowerCase();
    if (cuando === "reinicio") {
      const r = proximoReinicio(cupos, now);
      if (!r) {
        err(`--plan ${sub} reinicio: no sé cuándo se reinicia el cupo semanal; decí un día (AAAA-MM-DD)`);
        return 2;
      }
      plan = ponerModo(plan, modo, new Date(r.vuelve), { id: r.id, vuelve: r.vuelve, usado: r.usado });
    } else {
      let dias: string[];
      try {
        dias = fechasDe(cuando, now);
      } catch (e) {
        err(`--plan ${sub}: ${(e as Error).message}`);
        return 2;
      }
      if (dias.length !== 1) {
        err(`--plan ${sub}: un solo día, el último que vale`);
        return 2;
      }
      plan = ponerModo(plan, modo, dias[0] === diaLocal(now) ? null : finDelDia(dias[0]!));
    }
    msg = `Modo ${textoModo(plan, now)}`;
  } else if (sub === "normal" && args.length === 1) {
    plan = ponerModo(plan, "normal");
    msg = "Modo normal";
  } else if (sub === "borrar" && args.length === 1) {
    plan = { ausente: [], hoy: null, actualizado: null };
    msg = "Plan borrado";
  } else if (sub === "ver" && args.length <= 1) msg = null;
  else {
    err("uso: reparto --plan ausente <AAAA-MM-DD>[,..] | presente <fecha> | ahorrar [hoy|<fecha>|reinicio] | gastar [hoy|<fecha>|reinicio] | normal | gastar-hoy | ahorrar-hoy | ver | borrar");
    return 2;
  }
  if (msg) planGrabar(plan, now);
  cfg.plan = plan;
  const despues = resumenRitmo(cfg, cupos, now);
  if (jsonOut) {
    const o = marcarSi({ version: VERSION, plan, perfil: cfg.perfil, reserva_lider: reservaLiderDe(cfg), ritmo_antes: msg ? antes : null, ritmo: despues }, "reserva_lider", reservaLiderFloat(cfg));
    console.log(jsonPy(o));
    return 0;
  }
  if (msg) {
    console.log(msg + ".");
    for (let i = 0; i < Math.min(antes.length, despues.length); i++) {
      const [x, y] = [antes[i]!, despues[i]!];
      if (x.ratio !== y.ratio) console.log(`Ritmo ${pyStr(y.nombre)} semanal: ${veces(x.ratio)} -> ${veces(y.ratio)} (esperado ${pyRound(x.esperado * 100)} % -> ${pyRound(y.esperado * 100)} %).`);
    }
  }
  console.log(textoPlan(plan, despues, now));
  return 0;
}

function uso(): number {
  process.stdout.write(AYUDA);
  return 2;
}

const salidaJson = (v: unknown) => console.log(jsonPy(v));

// --- examen de obediencia (docs/diseno/examen-obediencia.md §3 y §5) ---------------------------------

/** Tokens por caso (§3.2), para el estimado que se muestra antes de correr. */
const TOKENS_CASO = { "un-turno": { entrada: 450, cache: 2000, salida: 180 }, juguete: { entrada: 2000, cache: 15000, salida: 600 } };
/** Lo que paga de más el primer caso de un turno de cada modelo (el prefijo, todavía sin caché). */
const TOKENS_PREFIJO = 2000;
const USO_EXAMEN = "uso: reparto --examen-obediencia [--modelo ID] [--solo-faltantes] [--solo-casos-nuevos] [--incluir-gratis] [--correr] [--json]\nSin --correr sólo muestra qué correría y el costo estimado: no llama a ningún modelo.";

/** % libre de la ventana más apretada de una fila de --tabla; null si no se sabe. */
function libreDeFila(f: Obj): number | null {
  if (verdad(f.agotado)) return 0;
  const libres = ((f.ventanas || []) as Obj[]).map((v) => v.libre).filter((l): l is number => typeof l === "number");
  return libres.length ? Math.max(0, Math.round(Math.min(...libres) * 100)) : null;
}

/**
 * `reparto --examen-obediencia`: el único disparador del examen, siempre a mano. Los candidatos son los permitidos de --tabla.
 * Sin `--correr` imprime el plan y el costo estimado; con `--correr` corre y guarda `obediencia.json`. `inyectado` es de los tests.
 */
async function cmdExamen(args: string[], jsonOut: boolean, cfg: Obj, now: Date, inyectado: { ejecutor?: Ejecutor }, codex: LecturaCodex | null): Promise<number> {
  const banderas = new Set<string>();
  let soloModelo: string | null = null;
  for (let i = 0; i < args.length; i++) {
    const x = args[i]!;
    if (x === "--modelo" && args[i + 1]) soloModelo = args[++i]!;
    else if (["--solo-faltantes", "--solo-casos-nuevos", "--incluir-gratis", "--correr"].includes(x)) banderas.add(x);
    else {
      err(USO_EXAMEN);
      return 2;
    }
  }
  const [soloFaltantes, soloCasosNuevos, incluirGratis, correr] = ["--solo-faltantes", "--solo-casos-nuevos", "--incluir-gratis", "--correr"].map((b) => banderas.has(b)) as [boolean, boolean, boolean, boolean];
  const { CASOS } = await import("./obediencia-casos.ts");
  const obed = await import("./obediencia-correr.ts");
  const { claveObediencia, leerObediencia } = await import("./obediencia-estado.ts");

  const filasDe = (cuando: Date): Obj[] => {
    const cupos = leerCupos(cfg, cuando, cuando === now ? codex : null);
    return soloLaPreferida(tabla(cfg, cupos, cuando), cupos);
  };
  const id = (m: unknown) => canonico(pyStr(m)).modelo;
  let filas = filasDe(now);
  if (soloModelo !== null) {
    filas = filas.filter((f) => id(f.id) === id(soloModelo));
    if (!filas.length) {
      err(`${soloModelo}: no está en reparto --tabla`);
      return 1;
    }
  }

  const saltados: { modelo: string; motivo: string }[] = [];
  const saltar = (modelo: string, motivo: string) => {
    if (!saltados.some((s) => s.modelo === modelo)) saltados.push({ modelo, motivo });
  };
  const cierres = cierresVigentes(estadoPaPlat(), Math.floor(now.getTime() / 1000));
  const nd = noDisponibles();
  const elegibles = filas.filter((f) => {
    const x = f.excluido_por || excluidoPor(f.id, nd, f.familia_excluir);
    if (x) {
      saltar(id(f.id), f.excluido_por ? `excluido en Ajustes por «${x}»` : `no disponible ahora según pa (${x})`);
      return false;
    }
    const cierre = cierreDe(cierres, suscripcionDeProveedor(f.proveedor), f.cuenta, f.proveedor === "google" ? f.grupo : null, f.id);
    if (cierre) {
      saltar(id(f.id), textoSinCupo(cierre, now.getTime() / 1000));
      return false;
    }
    // El motor real hoy sólo sabe correr Claude: lo demás no se promete en el plan ni en el costo.
    if (!inyectado.ejecutor && !id(f.id).startsWith("claude-")) {
      saltar(id(f.id), "motor sin ejecutor mínimo todavía");
      return false;
    }
    return true;
  });
  const modelos = elegibles.map((f) => f.id as string);
  const familiaDeId = new Map(elegibles.map((f) => [id(f.id), f.familia_excluir as string]));
  const ajustes = {
    excluidoPor: (m: string) => excluidoPor(m, cfg.excluir, familiaDeId.get(id(m)) ?? null),
    effortsPermitidosDe: (m: string) => effortsDe(cfg, m, familiaDeId.get(id(m)) ?? null),
  };
  // Se vuelve a leer antes de cada modelo: la tanda anterior gastó cupo.
  const cupoLibre = (grupo: string): number | null => {
    const ids = new Set(modelos.map(id).filter((m) => obed.grupoDeCupo(m) === grupo));
    const libres = filasDe(ahora())
      .filter((f) => ids.has(id(f.id)))
      .map(libreDeFila)
      .filter((l): l is number => l !== null);
    return libres.length ? Math.min(...libres) : null;
  };

  const planeado = obed.planearExamen(modelos, ajustes, { incluirGratis });

  if (!correr) {
    const medidos = leerObediencia().modelos;
    const plan: { modelo: string; effort: string; grupo: string; casos: number; hereda_de: string | null; cupo_libre: number | null }[] = [];
    const estimado = { casos: 0, entrada: 0, cache: 0, salida: 0 };
    for (const s of planeado.saltados) saltar(s.modelo, s.motivo);
    for (const t of planeado.trabajos) {
      const previa = medidos[claveObediencia(t.modelo, t.effort)];
      if (soloFaltantes && previa?.nota != null) {
        saltar(t.modelo, "ya medido (--solo-faltantes)");
        continue;
      }
      if (soloCasosNuevos && !previa) {
        saltar(t.modelo, "sin medir: --solo-casos-nuevos sólo toca modelos ya medidos");
        continue;
      }
      // Hereda los casos de un turno sólo si su oficial corre en esta misma tanda.
      const hereda = t.dedupDe && plan.some((p) => p.modelo === t.dedupDe) ? t.dedupDe : null;
      const casos = CASOS.filter((c) => (!soloCasosNuevos || previa!.por_caso[c.id] == null) && !(hereda && c.modo === "un-turno"));
      if (!casos.length) {
        saltar(t.modelo, "sin casos nuevos");
        continue;
      }
      const libre = cupoLibre(t.grupo);
      if (libre !== null && libre < obed.MIN_CUPO_LIBRE) {
        saltar(t.modelo, `cupo ${t.grupo} al ${libre} % libre (mínimo ${obed.MIN_CUPO_LIBRE} %)`);
        continue;
      }
      plan.push({ modelo: t.modelo, effort: t.effort, grupo: t.grupo, casos: casos.length, hereda_de: hereda, cupo_libre: libre });
      estimado.casos += casos.length;
      if (casos.some((c) => c.modo === "un-turno")) estimado.entrada += TOKENS_PREFIJO;
      for (const c of casos) {
        estimado.entrada += TOKENS_CASO[c.modo].entrada;
        estimado.cache += TOKENS_CASO[c.modo].cache;
        estimado.salida += TOKENS_CASO[c.modo].salida;
      }
    }
    if (jsonOut) {
      console.log(jsonPy({ version: VERSION, correr: false, plan, saltados, estimado }));
      return 0;
    }
    const L = ["Examen de obediencia: vista previa (no se llamó a ningún modelo)."];
    for (const p of plan) L.push(`  ${p.modelo} ${p.effort}: ${p.casos} casos${p.hereda_de ? ` (hereda los de un turno de ${p.hereda_de})` : ""}, cupo ${p.cupo_libre === null ? "sin dato" : `${p.cupo_libre} % libre`}`);
    if (!plan.length) L.push("  nada para correr");
    for (const s of saltados) L.push(`  fuera: ${s.modelo}: ${s.motivo}`);
    L.push(`Costo estimado: ${estimado.casos} casos; ~${estimado.entrada} tokens de entrada nueva, ~${estimado.salida} de salida y ~${estimado.cache} de caché. Por suscripción, sin API.`);
    if (plan.length) L.push("Para correrlo: el mismo comando con --correr.");
    console.log(L.join("\n"));
    return 0;
  }

  // El motor real usa la cuenta de Claude elegida, la misma cuyo cupo se mira.
  const cuentaClaude = elegibles.find((f) => f.proveedor === "claude")?.cuenta;
  const env = envCuenta(listaCuentas().find((c) => c.proveedor === "claude" && c.id === cuentaClaude));
  const r = await obed.correrExamen({
    modelos,
    ajustes,
    ejecutor: inyectado.ejecutor ?? obed.crearEjecutorClaude({ env }),
    incluirGratis,
    soloFaltantes,
    soloCasosNuevos,
    cupoLibre,
    cerrado: (grupo) => {
      const vigentes = cierresVigentes(estadoPaPlat(), Math.floor(ahora().getTime() / 1000));
      const del = elegibles.filter((f) => obed.grupoDeCupo(id(f.id)) === grupo);
      return del.length > 0 && del.every((f) => cierreDe(vigentes, suscripcionDeProveedor(f.proveedor), f.cuenta, f.proveedor === "google" ? f.grupo : null, f.id) !== null);
    },
  });
  for (const s of r.saltados) saltar(s.modelo, s.motivo);
  if (jsonOut) console.log(jsonPy({ version: VERSION, correr: true, corridos: r.corridos, saltados }));
  else {
    for (const c of r.corridos) {
      const nota = c.nota === null ? "sin nota" : `${c.nota} %`;
      const cobertura = c.sin_dato ? `, ${c.sin_dato} sin dato` : "";
      console.log(`${c.clave.replace("\t", " ")}: ${c.ok}/${c.total} (${nota}${cobertura})`);
      for (const f of c.fallos) console.log(`  ${f.caso}: ${f.ok === null ? "sin dato" : "no cumple"} (${f.motivo})`);
    }
    if (!r.corridos.length) console.log("no se corrió ningún modelo");
    for (const s of saltados) console.log(`fuera: ${s.modelo.replace("\t", " ")}: ${s.motivo}`);
  }
  const huboError = r.corridos.some((c) => c.fallos.some((f) => f.ok === null));
  return huboError && !r.corridos.some((c) => c.nota !== null) ? 1 : 0;
}

export async function main(argv: string[], inyectado: { ejecutor?: Ejecutor } = {}): Promise<number> {
  try {
    return await mainDe(argv, inyectado);
  } finally {
    await grabarBorradas(ahora());
  }
}

async function mainDe(argv: string[], inyectado: { ejecutor?: Ejecutor }): Promise<number> {
  let a = [...argv];
  const jsonOut = a.includes("--json");
  const expl = a.includes("--explicar");
  a = a.filter((x) => x !== "--json" && x !== "--explicar");
  const opt: Record<string, string> = {};
  for (const k of ["--cuenta", "--mismo-proveedor", "--horas"]) {
    const i = a.indexOf(k, 1);
    if (i >= 1) {
      if (i + 1 >= a.length) return uso();
      opt[k] = a[i + 1]!;
      a.splice(i, 2);
    }
  }
  let horas = ENFRIAR_H;
  if ("--horas" in opt) {
    try {
      horas = pyFloat(opt["--horas"]);
      if (horas <= 0) throw new Error();
    } catch {
      err("--horas quiere un número de horas mayor que cero (ej. 5)");
      return 2;
    }
  }
  if ("--mismo-proveedor" in opt && !PROVEEDORES.includes(opt["--mismo-proveedor"]!)) {
    err("--mismo-proveedor quiere claude, google, chatgpt o grok");
    return 2;
  }
  if (!a.length || a[0] === "-h" || a[0] === "--help") return uso();
  if (["--tipo", "--cupos", "--tabla", "--resumen", "--entra", "--plan"].includes(a[0]!)) await prepararGrok();
  const cfg = cargarConfig();
  const now = ahora();
  let codex: LecturaCodex | null = null;
  const cupos = (): Obj | null => {
    try {
      const d = leerCupos(cfg, now, codex);
      aplicarModo(cfg, d, now);
      return d;
    } catch (e) {
      err(`no pude leer los cupos: ${textoError(e)}`);
      return null;
    }
  };
  if (a[0] === "--plan") return cmdPlan(a.slice(1), jsonOut, cfg, now, await prepararCupoCodex());
  if (a[0] === "--examen-obediencia") {
    return cmdExamen(a.slice(1), jsonOut, cfg, now, inyectado, await leerEnParalelo(now));
  }
  // Los listados que se piden desde afuera con un tope (ia-elegir-y-correr, el panel del celu): lecturas juntas y con tope corto.
  if (a[0] === "--cupos" || ((a[0] === "--tabla" || a[0] === "--resumen") && a.length === 1)) codex = await leerEnParalelo(now);
  // Elegir modelo: `pa` corta a los 15 s. Con agy sin sesión de Google cada lectura colgaba 40 + 20 s, `pa` mataba a reparto antes de que dejara la
  // pausa de agy (agyFallo) y se repetía en cada corrida. Ahora: lecturas juntas y de a REPARTO_ELEGIR_S (5) s; si agy no contesta vale la última caché.
  if (a[0] === "--tipo") codex = await leerEnParalelo(now, true);
  if (a[0] === "--cupos") {
    const d = leerCupos(cfg, now, codex);
    // los créditos de API (pa/creditos-claude.ts): apagados y sin nada gastado, la salida queda como siempre
    const creditos = datosCreditos({ env: E, home: home(), plat: plataformaActual(), state: estadoPaPlat(), io: { out: () => {}, err } });
    if (creditos) d.creditos_claude = creditos;
    console.log(jsonOut ? jsonPy(d, { indent: process.stdout.isTTY ? 2 : null }) : textoCupos(d, now) + (creditos ? `\n${creditos.texto}` : ""));
    return 0;
  }
  if (a[0] === "--tabla" && a.length === 1) {
    const d = cupos();
    if (!d) return 1;
    const filas = tabla(cfg, d, now);
    console.log(jsonOut ? jsonPy({ version: VERSION, leido: get(d, "leido"), modelos: filas }) : textoTabla(filas, now));
    return 0;
  }
  if (a[0] === "--resumen" && a.length === 2 && a[1] === "--corto") {
    soloCaché = true;
    const d = cupos();
    if (!d) return 1;
    console.log(textoResumenCorto(resumen(cfg, d, now), encabezadoResumen(cfg, d, now)));
    return 0;
  }
  if (a[0] === "--resumen" && a.length === 1) {
    const d = cupos();
    if (!d) return 1;
    const filas = resumen(cfg, d, now);
    if (jsonOut) {
      const modelos = filas.map((r) => {
        const intel: Obj = {};
        for (const [e, [v, est]] of Object.entries(r.intel as Record<string, [number, boolean]>)) intel[e] = { valor: v, estimada: est };
        return copiarMarcas(r, { ...r, intel });
      });
      salidaJson({ version: VERSION, leido: get(d, "leido"), modelos, medido: medidoPorTipo(now) });
    } else console.log(textoResumen(filas, now, encabezadoResumen(cfg, d, now)));
    return 0;
  }
  if (a[0] === "--aa-diag" && a.length === 1) {
    const d = cupos();
    if (!d) return 1;
    const r = aaDiag(cfg, tabla(cfg, d, now));
    console.log(jsonOut ? jsonPy(r) : textoAaDiag(r));
    return 0;
  }
  if (a[0] === "--tipo" && a.length === 2) {
    const d = cupos();
    if (!d) return 1;
    const r = await elegirYAnotar(a[1]!, now, () => elegir(a[1]!, cfg, d, now, opt["--mismo-proveedor"] ?? null, opt["--cuenta"] ?? null));
    if (expl) r.explicacion = explicar(r, now, d, cfg);
    if (jsonOut) salidaJson(r);
    else if (expl) console.log(r.explicacion);
    else console.log(`${pyStr(r.modelo)}${verdad(get(r, "effort")) ? " " + r.effort : ""} — ${r.motivo}`);
    return verdad(get(r, "modelo")) ? 0 : 1;
  }
  if (a[0] === "--entra" && a.length === 4 && a[2] === "--tipo") {
    codex = await leerEnParalelo(now, true);
    const d = cupos();
    if (!d) return 1;
    const clave = `${grupoDeModelo(a[1]) ?? ""}${suf(opt["--cuenta"])}`;
    const c = armarCandidatos(a[3]!, cfg, d, now)[0].find((x) => x.clave === clave && x._no_entra);
    const r: Obj = c ? { entra: false, ...c._no_entra } : { entra: true, ventana: null, vuelve: null, texto: `${a[1]}: ${a[3]} entra en lo que queda (o no se sabe cuánto queda)` };
    console.log(jsonOut ? jsonPy(r) : r.texto);
    return r.entra ? 0 : 1;
  }
  if (a[0] === "--sustituir" && a.length >= 2) {
    const sub: Record<string, string | null> = { "--tipo": null, "--effort": null };
    const resto = a.slice(2);
    let registrar = false;
    for (let i = 0; i < resto.length; ) {
      if (resto[i]! in sub && i + 1 < resto.length) {
        sub[resto[i]!] = resto[i + 1]!;
        i += 2;
      } else if (resto[i] === "--registrar") {
        registrar = true;
        i += 1;
      } else return uso();
    }
    const d = cupos();
    if (!d) return 1;
    const r = sustituir(a[1]!, sub["--tipo"] ?? null, sub["--effort"] ?? null, cfg, d, now);
    if (registrar && r.sustituir) registrarSustitucion(r, now);
    console.log(jsonOut ? jsonPy(r) : r.sustituir ? `${r.de} → ${r.a}: ${r.motivo}` : `${r.de} se queda en Claude: ${r.motivo}`);
    return r.sustituir ? 0 : 1;
  }
  if (a[0] === "--otro-camino" && a.length === 2) {
    const d = cupos();
    if (!d) return 1;
    const r = otroCamino(a[1]!, cfg, d, now);
    console.log(jsonOut ? jsonPy(r) : r.camino ? `${r.de} → ${r.modelo} ${r.effort}: ${r.motivo}` : `${r.de} sin otro camino: ${r.motivo}`);
    return r.camino ? 0 : 1;
  }
  if (a[0] === "--agotar" && (a.length === 2 || a.length === 4) && (a.length === 2 || a[2] === "--hasta")) return agotar(a[1]!, a.length === 4 ? a[3]! : null, cfg, now, opt["--cuenta"] ?? null);
  if (a[0] === "--enfriar" && a.length === 2) return enfriar(a[1]!, horas, now);
  if (a[0] === "--opencode-limite" && a.length === 1) return agotarGratisOpencode(await leerStdin(), cfg, now);
  if (a[0] === "--sondear-opencode" && a.length === 1) return sondearOpencode(cfg, now);
  if (a[0] === "--enfriado" && a.length === 2) {
    const mid = a[1]!.trim().toLowerCase();
    let hasta = leerEnfriados(stateDir(), now)[mid];
    // el límite gratis es de toda la cuenta: un gratis de OpenCode figura enfriado por el grupo
    if (!hasta && grupoDeModelo(mid) === "opencode-free") hasta = leerAgotados(stateDir(), now)["opencode-free"];
    // Codex cortó por cupo del plan: el grupo `codex` agotado vale para todo `codex:*` (pa -m no lo lanza hasta el reset)
    if (!hasta && grupoDeModelo(mid) === "codex") {
      // una lectura ya guardada, posterior a la marca y con lugar, le gana (sin consultar a Codex otra vez)
      if (leerAgotados(stateDir(), now)["codex"]) aplicarAgotados(E.REPARTO_CUPOS_FIJOS ? leerJson(readFileSync(E.REPARTO_CUPOS_FIJOS, "utf8")) : { suscripciones: [cuposOpenai(cfg, now)] }, stateDir(), now);
      hasta = leerAgotados(stateDir(), now)["codex"];
    }
    if (!hasta && grupoDeModelo(mid) === "grok") hasta = leerAgotados(stateDir(), now)["grok"];
    if (hasta) console.log(hasta);
    return hasta ? 0 : 1;
  }
  if (a[0] === "--excluido" && a.length === 2) {
    const x = excluidoPor(a[1], cfg.excluir, a[1]!.toLowerCase().startsWith("ollama:") ? "local" : null);
    if (x) console.log(x);
    return x ? 0 : 1;
  }
  if (a[0] === "--agy-modelos" && (a.length === 1 || (a.length === 2 && a[1] === "--refrescar"))) {
    let cuenta: Obj | null = null;
    if ("--cuenta" in opt) {
      cuenta = listaCuentas().find((c) => c.id === opt["--cuenta"] && c.proveedor === "google") ?? null;
      if (!cuenta) {
        err(`${opt["--cuenta"]} no es una cuenta de Google (agy)`);
        return 2;
      }
    }
    const ms = modelosAgy(stateDir(), cuenta, a.length === 2);
    if (ms === null) {
      err("agy no listó sus modelos (¿sin sesión o sin agy?): no se sabe cuáles ofrece");
      return 1;
    }
    console.log(jsonOut ? jsonPy({ modelos: ms.map((m) => ({ ...m, reparto: agyIdReparto(m.id) })) }) : ms.map((m) => agyIdReparto(m.id)).join("\n"));
    return 0;
  }
  if (a[0] === "--olvidar-agotados" && a.length === 1) {
    for (const nombre of ["agotado.json", "enfriado.json"]) {
      try {
        unlinkSync(path.join(stateDir(), nombre));
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
      }
    }
    return 0;
  }
  if (a[0] === "--cuenta-para" && a.length === 2) {
    const d = cupos();
    if (!d) return 1;
    const r = cuentaPara(a[1]!, d, now);
    if (!r) {
      err(`${a[1]} no se corre con una cuenta (no es claude-* ni de agy)`);
      return 1;
    }
    console.log(jsonOut ? jsonPy(r) : pyStr(r.cuenta));
    return 0;
  }
  if (a[0] === "--resolver" && a.length === 2) {
    const r = resolver(a[1]!);
    if (!r) {
      err(`id de modelo desconocido: ${a[1]}`);
      return 1;
    }
    console.log(jsonOut ? jsonPy(r) : `${r.motor} ${r.modelo}`);
    return 0;
  }
  return uso();
}

const AYUDA = "reparto — qué modelo conviene para un tipo de tarea según la calidad que pide y el cupo que sobra.\n\n  reparto --cupos [--json]                     cupo de cada suscripción (Claude oficial, Google AI Pro/agy y ChatGPT/codex)\n  reparto --tabla [--json]                     todos los modelos que conoce: id, inteligencia (~ = estimada), gratis/pago,\n                                               cupo libre y cuándo vuelve, urgencia y si modelos.json los permite\n  reparto --resumen [--json]                   bloque corto (~30 líneas) para que el LÍDER elija modelo y effort: por modelo habilitado, id para `-m`,\n                                               inteligencia (AA) por effort, costo relativo, gratis/pago, cupo libre y cuándo vuelve, y para qué sirve\n  reparto --aa-diag [--json]                   por modelo local: con qué entrada de Artificial Analysis se emparejó, índice de inteligencia de AA (sin calibrar) por effort, medido o estimado\n  reparto --tipo T [--json] [--explicar]       modelo y effort que conviene para el tipo T\n  reparto --resolver ID [--json]               cómo se lanza un id de modelo (claude / agy / codex / ollama / dsh)\n  reparto --sustituir ID [--tipo T] [--effort E] [--registrar] [--json]\n                                               ¿conviene correr ese claude-* por agy (el mismo modelo, effort equivalente low|medium|high)? Compara el cupo libre\n                                               (el peor de 5 h y semanal) de agy con el del Claude oficial; sale 0 si conviene (`a` = id de agy), 1 si no. frontend y\n                                               diseno (necesitan Skill), xhigh y max quedan en Claude. --registrar anota la sustitución (<estado>/sustituciones.jsonl)\n  reparto --otro-camino ID [--json]            un worker de agy falló por cupo con ese agy:claude-*: ¿el mismo modelo se puede correr por el Claude oficial (habilitado, sin agotar,\n                                               en la cuenta que eligió la persona)? Sale 0 y dice modelo y effort, o 1 y por qué no. Nunca otro modelo ni otra cuenta\n  reparto --agotar ID [--hasta ISO]            marca agotado el grupo de agy o de codex de ese modelo (o grupo), o el\n                                               Claude oficial (claude-*), hasta que vuelve\n  reparto --enfriar ID [--horas N]             un modelo cortó por límite (pa sale 97): no es candidato N horas (default 5); es por modelo, no por grupo\n  reparto --opencode-limite                    lee por stdin la salida de OpenCode: si dice \"Free usage limit\", agota el grupo opencode-free (24 h, o el \"retrying in N\" del mensaje);\n                                               si dice \"usage limit\" (el corte de un worker de -m opencode:*), también (5 h, o el \"retrying in N\")\n  reparto --sondear-opencode                   un pedido mínimo a un modelo gratis de OpenCode; si dice el límite gratis (\"Free usage limit\", \"usage limit\")\n                                               agota el grupo (gasta cupo: sólo a mano, nunca solo)\n  reparto --enfriado ID                        si ese modelo sigue enfriado: imprime hasta cuándo y sale 0; si no, sale 1\n  reparto --excluido ID                        si modelos.json excluye ese id: imprime la regla y sale 0; si no, sale 1\n  reparto --agy-modelos [--refrescar] [--cuenta C] [--json]\n                                               los modelos que ofrece el agy de esta máquina y cuenta (`agy models`, se guarda 6 h; --refrescar la vuelve a pedir)\n  reparto --olvidar-agotados                   borra las marcas de agotado y de enfriado\n  reparto --plan ausente F[,F..] | presente F  días que no se trabaja (AAAA-MM-DD, hoy, manana, o A..B): el presupuesto semanal se reparte\n                                               entre los demás días (antes de una ausencia + reinicio, hoy se gasta más)\n  reparto --plan ahorrar|gastar [hoy|F|reinicio]  el modo de gasto y hasta cuándo: sólo hoy, hasta el día F inclusive o hasta que se reinicie el cupo\n                                               semanal; vencido vuelve solo a normal. ahorrar: modelo y effort mínimos que alcanzan; gastar: los mejores\n  reparto --plan normal                        termina el modo (los días ausentes quedan)\n  reparto --plan gastar-hoy | ahorrar-hoy      lo mismo que gastar / ahorrar sin fecha (vence solo a medianoche)\n  reparto --plan ver [--json] | borrar         lo que hay guardado (<estado>/plan.json) y el ritmo de cada ventana semanal | lo borra\n  reparto --cuenta-para ID [--json]            la cuenta de su proveedor que eligió la persona (`cuentas preferir`) para ese modelo\n\nVarias cuentas por proveedor (bin/cuentas, ~/.config/trama/cuentas.json): cada cuenta es una suscripción aparte\nen --cupos (campos proveedor y cuenta), los candidatos salen de la cuenta preferida de cada proveedor (`cuentas preferir`; sin\nelegir, la de siempre) y --tipo dice la cuenta (campo cuenta). Nunca se pasa sola de una cuenta a otra, ni con el cupo agotado: eso\nlo decide la persona. --agotar ID --cuenta C marca agotado el grupo de esa cuenta; --tipo T --cuenta C elige sólo entre los\nmodelos de esa cuenta (pa --cuenta sin -m, aunque no sea la preferida); --tipo T --mismo-proveedor P prefiere\nlos modelos de P (el relanzamiento por falta de cupo de pa: el mismo proveedor, en la misma cuenta, antes de cambiar).\n\nInteligencia (`calidad`): en UNIDADES REALES del ÍNDICE DE INTELIGENCIA de Artificial Analysis (el general, el que AA mide completo; sin calibrar a 100).\nCoding y agentic de AA quedan como datos extra (--tabla: coding_por_effort / agentic_por_effort), nunca como base.\nSale de modelos.json (con \"calidad_unidades\": \"aa\"; sin eso son números de la escala vieja 0-100 y se migran al leer, ver vieja_a_aa);\nun modelo de opencode/dsh sin entrada se estima por el nombre (base 50, +10 con ultra/super/pro/max, -10 con flash/lightning/mini/nano,\nde la escala vieja, convertido a AA) y --tabla lo marca estimada. Los mínimos por tipo (\"sonnet\"...) valen el índice de inteligencia de esa familia\nal esfuerzo del tipo. `efforts_permitidos` {\"sonnet\": [\"low\",\"high\"]}: los esfuerzos que los workers pueden usar por familia o id. Cuenta igual en el puntaje.\nSi la app bajó los índices de Artificial Analysis (<estado>/aa-modelos.json; REPARTO_AA=<archivo> lo cambia, 0 lo apaga) valen antes que los\ndefaults y la estimación, pero después de lo que fija modelos.json. --tabla dice de dónde sale cada cifra en `origen`\n(usuario | artificial-analysis | defecto | estimada) y la fecha del dato en `aa_fecha`. Por esfuerzo, `calidad_por_effort` es lo MEDIDO (de la API o de\ndatos/aa-suplemento.json: REPARTO_AA_SUPLEMENTO=<archivo> lo cambia, 0 lo apaga; la API manda) y `efforts_estimados` + `calidad_estimada_por_effort`\nlo que se estima por interpolación (ver `fuente_por_effort`: api | suplemento | suplemento~ si la cifra es aproximada).\n\nRitmo y perfil (2026-10-26): cada ventana SEMANAL de una suscripción tiene un ritmo = usado / esperado; \"esperado\" = qué fracción de la\nsemana (ponderada por los días de trabajo del plan) ya pasó. Pasarse del ritmo resta puntos; ir por debajo y cerca del reinicio suma.\nmodelos.json `perfil` = equilibrado (default) | ahorro (workers a gratis/Google casi siempre, Claude sólo si nada más llega o si va\natrasado) | agresivo (el más barato que supere el piso\nde `minimo_por_tipo`, que no se relaja; un gratis sin historial en `pa --rinde` no escribe y Flash sólo lee; reserva del líder 0,35) | rendimiento (calidad primero); `reserva_lider` = fracción de la semana de Claude que queda para el líder (ver RITMO abajo).\n\nDónde deja de usarse cada proveedor (2026-10-27): `topes_uso` {\"google\": 90, \"google:claude-gpt\": 80, \"openai\": 95} = desde qué % USADO de una ventana no se elige\n(el del grupo gana al del proveedor; sin entrada, `llena`: 97 %). Claude se dice con `reserva` ({\"5h\": 0.2, \"7d\": 0.2} = lo que se guarda libre; sin ella, 97 %\nmás la reserva de `perfil`/`reserva_lider` en la semanal). `agy_min_libre_5h` (0,30 = desde 70 % usado) es el tope aparte de Google para trabajo de código en 5 h.\nOpenCode no informa % usado: se deja de usar cuando corta por límite (`--enfriar` ese modelo, y `--opencode-limite`/`--agotar` el grupo `opencode-free` entero,\nque es de toda la cuenta: \"Free usage limit\" 24 h, \"usage limit\" 5 h, o el \"retrying in N\" del mensaje).\n\nSin dependencias (python3 estándar).\nEntorno (para tests): REPARTO_CUPOS_FIJOS=archivo.json (mismo formato que `--cupos --json`, no lee\nnada real), REPARTO_AHORA=ISO (la hora de \"ahora\"), REPARTO_STATE (caché de agy y grupos agotados; default\n<PA_STATE o ~/.local/state/pa>/reparto: el MISMO lugar para `pa` y para quien lo llame a mano), PA_STATE\n(statusline de Claude; también dónde mira los workers vivos para repartir la carga), TRAMA_MODELOS (modelos.json), REPARTO_CACHE_S (vida de la caché de agy: 120 s, y 30 s\nsi algún grupo tiene menos de la mitad de su ventana de 5 h o semanal), REPARTO_CON_CHEQUEO=1 (la tarea trae su chequeo: mecanico y lectura ofrecen primero los gratis de OpenCode con todo el cupo; lo pone pa), REPARTO_CARGA_FIJA='{\"grupo\": n}' (workers vivos por grupo,\nsin mirar el estado de pa), REPARTO_ASIGNACION_S (vida de esa anotación, 20; 0 la apaga), REPARTO_RESERVAR=1 (anota el grupo elegido: lo pone pa en su elección real),\nCODEX_HOME (credenciales y sesiones de codex; default ~/.codex), REPARTO_CODEX=0 (como si codex no estuviera).\nModelos de agy (`agy models`, por cuenta; cambian con la cuenta, la región y la versión): reparto sólo elige entre los que agy lista (los que no conoce entran con la calidad\nestimada, esfuerzo low de su familia, y --tabla los marca ~). REPARTO_AGY_MODELOS_FIJO=<salida de agy models> (tests: no lee nada real), REPARTO_AGY_MODELOS_S (vida de la lista, 21600 s).\ndsh (DeepSeek Harness: modelos gratis de OpenCode u Ollama, o DeepSeek): sus modelos son candidatos sólo si `dsh` está instalado y,\nsegún el proveedor, hay key (OPENCODE_API_KEY / DEEPSEEK_API_KEY en el entorno o en ~/.config/trama/claves.env) o Ollama responde\n(OLLAMA_HOST, default http://localhost:11434; la lista de modelos se guarda 60 s). REPARTO_DSH=0 los apaga (REPARTO_SIN_DSH=1 también:\nlo pone pa en --leer, donde dsh no va), REPARTO_CLAUDE=0 (como si claude no estuviera), REPARTO_DSH_FIJO='{\"ollama\":[\"m\"],\"opencode\":true,\n\"deepseek\":false}' (tests: no mira nada real). La calidad de cada modelo de dsh sale de `calidad` de modelos.json (\"dsh:opencode/glm-5.3-flash-free\": 55;\nadmite patrones con *); sin Claude, Gemini ni Codex y con la calidad por debajo de lo que pide el tipo, igual se elige el mejor gratis de dsh.\nopencode (el programa `opencode`: sus modelos gratis, `opencode:opencode/<modelo>`; grupo `opencode-free`): candidatos sólo si `opencode` está instalado;\nla lista sale de `opencode models` (los `*-free` y `big-pickle` de `opencode/`; se guarda 1 h), REPARTO_OPENCODE=0 los apaga (REPARTO_SIN_DSH=1 también),\nREPARTO_OPENCODE_FIJO='[\"opencode/beam-free\"]' (tests: no mira nada real). Los gratis de OpenCode por dsh (`dsh:opencode/*-free`) ya no se ofrecen solos:\nOpenCode los rechaza desde cualquier programa que no sea opencode (REPARTO_DSH_OPENCODE=1 los vuelve a ofrecer, con OPENCODE_API_KEY). La calidad sale de\n`calidad` (\"opencode:opencode/glm-5.3-flash-free\": 55; admite *), como la de dsh.\nOpenCode Go (plan pago de OpenCode, APAGADO por defecto): con `\"opencode_plan\": \"go\"` o `\"go-plus\"` en modelos.json los modelos de motor/opencode/go-topes.json\n(se leen de opencode.ai/go con motor/opencode/go-topes.mjs a un caché en ~/.local/state/hilos; go-topes.json es el respaldo sin red; REPARTO_GO_TABLA=<archivo> lo cambia) entran como candidatos `opencode:opencode-go/<modelo>` con costo marginal ~0\n(`costo[\"opencode-go\"]`, 0,02), por calidad de AA al esfuerzo que se usaría, como cualquier otro. Cada modelo de Go tiene su cupo: un 429 (`--agotar`) marca agotado SOLO\nese modelo (5 h), no el grupo `opencode-free`. Sin esa clave (o con \"gratis\") no cambia nada.\nNVIDIA NIM (build.nvidia.com, gratis, ~40 pedidos por minuto por modelo; por opencode, `opencode:nvidia/<modelo>`; grupo `nvidia-nim`): candidatos sólo con NVIDIA_API_KEY\n(entorno o ~/.config/trama/claves.env) y `opencode` instalado. Los modelos salen de `nvidia_modelos` de modelos.json (default [\"deepseek-ai/deepseek-v4.1-flash\"]; [] lo apaga),\nREPARTO_NVIDIA=0 los apaga. Un 429 es por minuto: pa enfría SÓLO ese modelo unos minutos (`--enfriar ID --horas`), no hay grupo que agotar. La calidad sale de `calidad`.\n";

if (esPrincipal(import.meta.url)) {
  fijarAlmacenAgy(); // agy lee la sesión siempre del archivo (ver binario.ts)
  main(process.argv.slice(2)).then(
    (rc) => {
      process.exitCode = rc;
    },
    (e) => {
      process.stderr.write(`reparto: ${e instanceof Error ? (e.stack ?? e.message) : String(e)}\n`);
      process.exitCode = 1;
    },
  );
}
