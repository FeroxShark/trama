// La política de modelos de `pa` (motor/bin/pa, desde «política de modelos» hasta efforts_permitidos): qué modelo y effort corre,
// qué se niega (exit 2), qué apagó el dueño (exit 98), --tipo/--fase/--tarea/--subtarea/--rubrica, reparto, la cuenta y las
// validaciones de cada motor. Todo antes de resolver el proyecto y de lanzar nada. Los chequeos que miran afuera (agy y su
// plugin, codex y su login, dsh, el servidor de Ollama) son de la etapa 10: entran por `Motores`.
import { readFileSync, statSync } from "node:fs";
import path from "node:path";
import { esAgyIgnorado } from "../../agy-modelos.ts";
import { claudeActual } from "../../claude-actual.ts";
import { ahoraS, leerTexto } from "./corridas.ts";
import { salir, conDueno, dondeSeBusco, heredaCuentaClaude, type Pa } from "./entorno.ts";
import { limiteDe } from "./lanzar.ts";
import { errorModeloAgy, errorModeloGrok, GROK_SIN_LEER_WIN, grokEquivalente, geminiEquivalente as equivalenteDeMotores } from "./motores/modelos.ts";
import { chequeoOllamaNube, esCandado, textoDe, type ResultadoChequeo } from "./motores/chequeo.ts";
import {
  DSH_MODELOS, GEMINI_MODELOS, OC_MODELOS, TIPOS_VALIDOS, calza, esCodex, esDsh, esGemini, esGrok, esLocal, esOpencode,
  type Modelos, type Politica,
} from "./modelos.ts";
import { motivoCodex, sesionCodex } from "../codex-sesion.ts";
import { conCuenta, cuentaEnvDe } from "./motores/llamada.ts";
import { hallarCodex } from "../../binario.ts";
import { esEjecutable } from "../base/buscar.ts";
import { familiaCodexDeId, resolverCodexPedido, resumenCodexAceptados } from "../codex-modelos.ts";
import { resolverGrokPedido } from "../grok-modelos.ts";
import { topeDeTurnos, type Opciones } from "./opciones.ts";
import { deducirTipo, TIPO_DE_RESPALDO, TIPOS_EXPLICADOS } from "./tipo-tarea.ts";
import { ENV_JEFE_MAQUINA } from "./async.ts";
import { topeReparto, type Cuentas, type Reparto } from "./programas.ts";
import { claudeSinLugar, limiteFamilia, soltarLimite } from "../../cupo-volvio.ts";
import { pagarConCreditos } from "./creditos-claude.ts";
import { familiaDeLimite } from "../../cierre-cupo.ts";
import { resolverRubrica, type Rubrica } from "./rubrica.ts";
import { esperaVentana, frenoDeVentanas, textoLlena } from "../cupo-ventana.ts";
import { slugDeNombre } from "../../slug.ts";
import { ENV_PAGO_OK, pagoSinElegir, sumarAprobado } from "./pago.ts";
import type { Pedido } from "./ritmo.ts";

export type Motor = "claude" | "agy" | "codex" | "grok" | "dsh" | "ollama";

/** Una llamada a `pa <proyecto>` ya parseada, con lo que la política resolvió (las variables globales del bash). */
export interface Llamada extends Opciones {
  /** ¿Este camino lanza un worker? (no: --matar, --ramas, --olvidar, --integrar, --descartar, AGENTS.md y lecciones). */
  lanza: boolean;
  rub: Rubrica | null;
  /** El -m del jefe (vacío = lo eligió la tabla). */
  modeloPedido: string;
  vinoDeReparto: boolean;
  repartoFallo: string;
  /** El tipo con el que reparto eligió (para pedirle otro candidato si el elegido no tiene cupo). */
  repartoTipoRelanzable: string;
  /** El padre de --async marcó sin_cupo=esperar: el hijo hace cola. */
  repartoEsperar: boolean;
  /** Al plan no le entra y va con créditos de API (creditos-claude.ts). */
  sinPlan?: boolean;
  /** El commit que audita una corrida de `--auditar` (lo pone quien arma la tarea; el hijo de `--async` lo hereda). "": no es una auditoría. */
  auditarSha: string;
  /** El padre de --async dejó la corrida en cola hasta que vuelva una ventana (5 h llena, o la semanal de un -m claude-*): ISO y el texto. */
  esperaHasta: string;
  esperaMotivo: string;
  /** El tipo de tarea si espera porque no entra en lo que queda (`reparto --entra`): la cola lo vuelve a preguntar en cada vuelta. "" = espera la hora. */
  esperaTipo: string;
  /** El claude-* que pidió el jefe cuando pa lo pasó a agy porque había más cupo (vacío = no se sustituyó nada). */
  sustituidoDe: string;
  /** Lo que contestó reparto (`rep_json`). */
  repJson: string;
  /** Lo que le queda a una corrida --async de su lista -m a,b,c (PA_FALLBACK_RESTO). */
  fbResto: string;
  /** Los modelos que se pagan aparte ya aprobados para esta corrida (PA_PAGO_OK, pago.ts). */
  pagoOk: string;
  motor: Motor;
  /** El modelo de agy/codex/dsh que se pidió, si se cayó al equivalente Claude. */
  geminiPedido: string;
  /** La cuenta con la que corre (vacío: un local) y el prefijo `env -u … K=V` de su entorno. */
  cuentaUsada: string;
  cuentaEnv: string[];
  cuentaSeguir: string;
  ocEffort: string;
  localUrl: string;
  localModelo: string;
  /** Los pedidos posteriores al encargo que ya traía esta conversación (seguir-con.ts): quedan en `<id>.pedidos`. */
  pedidos?: string[];
  /** "-" para medicion.tsv y el .hilo cuando el motor no tiene effort aparte. */
  efVacio: string;
  politica: Politica;
  /** El modelo (en minúsculas) que el pre-chequeo de lo que eligió reparto ya dio por bueno: el bloque de su motor no lo chequea otra vez. */
  chequeado: string;
  /** ¿El effort lo pidió alguien (flag, entorno, modelos.json, reparto, rúbrica) o lo puso el default de pa? */
  esfPedido: boolean;
  /** ¿Modelo de poca inteligencia? (lo calcula cli.ts antes de lanzar). */
  flojo?: boolean;
  /** Para el ritmo de 5 h (ritmo.ts): lo pedido antes de la política y, en el hijo de --async, cómo volver a elegir tras esperar. */
  pedido?: Pedido;
  reelegir?: (esperado: number, oir: (t: string) => void) => Promise<number>;
}

/** ¿La tarea trae su chequeo (un brief con «Cómo verificar» o «Listo cuando»)? Con chequeo, mecanico y lectura ofrecen primero los gratis de OpenCode. */
export const traeChequeo = (tarea: string) => /C[oó]mo verificar|Listo cuando/i.test(tarea);

export function llamadaDe(o: Opciones): Llamada {
  return {
    ...o,
    lanza: true,
    rub: null,
    modeloPedido: "",
    vinoDeReparto: false,
    repartoFallo: "",
    repartoTipoRelanzable: "",
    repartoEsperar: false,
    auditarSha: "",
    esperaHasta: "",
    esperaMotivo: "",
    esperaTipo: "",
    sustituidoDe: "",
    repJson: "",
    fbResto: "",
    pagoOk: "",
    motor: "claude",
    geminiPedido: "",
    cuentaUsada: "",
    cuentaEnv: [],
    cuentaSeguir: "",
    ocEffort: "",
    localUrl: "",
    localModelo: "",
    efVacio: "",
    politica: { sinCupo: "otro", sinCupoDe: "default", permitirMax: false },
    chequeado: "",
    esfPedido: false,
  };
}

/**
 * Los chequeos de motor que miran afuera (etapa 10). Devuelven el motivo por el que NO va ("" = va): un texto pelado, o un `Motivo` si
 * es el candado de contenido (la política decide por esa clase, no por el texto).
 */
export interface Motores {
  chequearGemini(modelo: string, l: Llamada): Promise<ResultadoChequeo>;
  chequearCodex(modelo: string, l: Llamada): Promise<ResultadoChequeo>;
  chequearGrok(modelo: string, l: Llamada): Promise<ResultadoChequeo>;
  chequearDsh(modelo: string, l: Llamada): Promise<ResultadoChequeo>;
  /** "ok" o el motivo (`local_estado`). */
  estadoLocal(url: string, modelo: string): Promise<string>;
}

export interface DepsPolitica {
  modelos: Modelos;
  reparto: Reparto;
  cuentas: Cuentas;
  motores: Motores;
  /** `proyecto-ruta <p>` callado: la ruta real o null. */
  proyectoRuta: (p: string) => string | null;
  /** `command -v claude`. */
  claudeEnPath: () => boolean;
  /** ¿La Claude de siempre tiene sesión (credenciales o clave en el entorno)? Sólo cuenta si además está instalada. */
  claudeConSesion: () => boolean;
}

// ------------------------------------------------------------------------------------------- helpers del bash

/** `leer_campo archivo campo`: el valor de la primera línea `campo=…` ("" si no hay). */
export function leerCampo(f: string, campo: string): string {
  try {
    for (const l of readFileSync(f, "utf8").split("\n")) if (l.startsWith(`${campo}=`)) return l.slice(campo.length + 1);
  } catch {
    /* sin archivo */
  }
  return "";
}

/** `slug_de`: ruta real → clave de estado (basename, caracteres raros a `-`, minúscula). */
export const slugDe = (ruta: string) => slugDeNombre(path.basename(ruta));

const esArchivo = (f: string) => {
  try {
    return statSync(f).isFile();
  } catch {
    return false;
  }
};
const leerRecortado = (f: string) => {
  try {
    return readFileSync(f, "utf8").replace(/\n+$/, "");
  } catch {
    return "";
  }
};

/** `gemini_equivalente`: el modelo y effort del Claude oficial que reemplaza a uno de agy. */
export function geminiEquivalente(m: string): [string, string] {
  const igual = equivalenteDeMotores(m);
  if (igual) return igual.split(" ") as [string, string];
  // modelos que sólo ofrece el agy de esa cuenta (p. ej. Claude 4.6 Thinking): la misma familia del Claude oficial
  if (m.startsWith("agy:claude-opus-")) return [claudeActual("opus"), "medium"];
  if (m.startsWith("agy:claude-sonnet-")) return [claudeActual("sonnet"), "medium"];
  if (m.startsWith("agy:gpt-")) return [claudeActual("sonnet"), "medium"];
  if (m.startsWith("gemini-")) return [claudeActual("sonnet"), "high"];
  return ["", ""];
}

/** `codex_equivalente`. */
export function codexEquivalente(m: string): [string, string] {
  const e = m.slice(m.lastIndexOf("-") + 1);
  const fam = familiaCodexDeId(m);
  if (fam === "astra") return [claudeActual("opus"), e];
  if (fam === "luna") return [claudeActual("haiku"), e === "low" ? "medium" : e === "medium" ? "high" : "xhigh"];
  if (m.startsWith("codex:")) return [claudeActual("sonnet"), e];
  return ["", ""];
}

/** `local_de`: url y modelo de un `ollama:…` (de `locales` en modelos.json; si no está, el Ollama de siempre). */
export function localDe(id: string, pa: Pa, modelos: Modelos): { url: string; modelo: string } {
  const locales = (() => {
    try {
      return modelos.cargar(true) ? (JSON.parse(modelos.clave("locales") || "[]") as unknown[]) : [];
    } catch {
      return [];
    }
  })();
  const l = locales.find((x): x is Record<string, unknown> => !!x && typeof x === "object" && (x as Record<string, unknown>).id === id);
  if (l) return { url: String(l.url ?? ""), modelo: String(l.modelo ?? "") };
  let u = pa.env.OLLAMA_HOST || "http://localhost:11434";
  if (!u.startsWith("http")) u = `http://${u}`;
  return { url: u, modelo: id.slice(id.indexOf(":") + 1) };
}

/** `proveedor_de_modelo` (y `proveedor_cuenta_de` con `cuenta`: opencode también tiene cuentas). */
export function proveedorDe(m: string, cuenta = false): string {
  if (cuenta && esOpencode(m)) return "opencode";
  if (esLocal(m) || esDsh(m)) return "";
  if (esCodex(m)) return "chatgpt";
  if (esGrok(m)) return "grok";
  if (esGemini(m)) return "google";
  return "claude";
}

/** El archivo de cuentas (`CUENTAS_JSON`). */
const cuentasJson = (pa: Pa) =>
  pa.env.TRAMA_CUENTAS || path.join(pa.env.TRAMA_CUENTAS_HOME || pa.home, ".config", "trama", "cuentas.json");

type CuentaFila = { id?: unknown; proveedor?: unknown };
function filasCuentas(pa: Pa): CuentaFila[] | null {
  const f = cuentasJson(pa);
  if (!esArchivo(f)) return null;
  try {
    const c = (JSON.parse(readFileSync(f, "utf8")) as { cuentas?: unknown }).cuentas;
    return Array.isArray(c) ? (c as CuentaFila[]) : [];
  } catch {
    return [];
  }
}

/** `cuenta_proveedor`: el proveedor de una cuenta ("" si no existe). */
export function cuentaProveedor(id: string, pa: Pa): string {
  if (["claude", "google", "chatgpt", "grok", "opencode"].includes(id)) return id;
  const p = filasCuentas(pa)?.find((c) => c && c.id === id)?.proveedor;
  return p === undefined || p === null || p === false ? "" : String(p);
}

// ------------------------------------------------------------------------------------------- la política

/** Un mensaje por stderr y `exit codigo`. */
function corta(pa: Pa, codigo: number, msg: string): never {
  pa.io.err(`${msg}\n`);
  return salir(codigo);
}

/** `cuenta_preparar`: deja la cuenta y su entorno en la llamada; false (con aviso, salvo `callado`) si no va. */
async function cuentaPreparar(id: string, prov: string, l: Llamada, pa: Pa, deps: DepsPolitica, callado = false): Promise<boolean> {
  const aviso = (s: string) => {
    if (!callado) pa.io.err(`${s}\n`);
    return false;
  };
  l.cuentaEnv = [];
  if (["claude", "google", "chatgpt", "grok", "opencode"].includes(id)) {
    if (id !== prov) return aviso(`pa: la cuenta '${id}' es de ${id} y el modelo '${l.modelo}' es de ${prov}.`);
    l.cuentaUsada = id;
    // El líder que llama puede correr con una cuenta agregada: sin sacar su carpeta, el worker de la de siempre la heredaría.
    if (id === "claude" && heredaCuentaClaude(pa)) l.cuentaEnv = ["env", "-u", "CLAUDE_CONFIG_DIR"];
    return true;
  }
  const r = await deps.cuentas.env(id);
  if (r.rc !== 0) return aviso(`pa: ${r.salida || `no pude leer la cuenta ${id}`}`);
  let j: { proveedor?: unknown; sacar?: unknown; poner?: unknown } = {};
  try {
    j = JSON.parse(r.salida);
  } catch {
    j = {};
  }
  const p = typeof j.proveedor === "string" ? j.proveedor : "";
  if (p !== prov) return aviso(`pa: la cuenta '${id}' es de ${p || "?"} y el modelo '${l.modelo}' es de ${prov}.`);
  l.cuentaUsada = id;
  const e: string[] = [];
  for (const s of Array.isArray(j.sacar) ? j.sacar : []) e.push("-u", String(s));
  if (j.poner && typeof j.poner === "object") for (const [k, v] of Object.entries(j.poner)) e.push(`${k}=${typeof v === "string" ? v : JSON.stringify(v)}`);
  l.cuentaEnv = e.length ? ["env", ...e] : [];
  return true;
}

/** `cuenta_elegir`: la cuenta que eligió la persona (`cuentas preferir`; sin elegir, la de siempre). Nunca por el cupo. */
async function cuentaElegir(prov: string, _l: Llamada, pa: Pa, _deps: DepsPolitica): Promise<string> {
  if (prov === "opencode") return "opencode";
  const filas = filasCuentas(pa);
  if (!filas || !filas.some((c) => c && c.proveedor === prov && c.id !== prov)) return prov;
  let c = "";
  try {
    const x = (JSON.parse(readFileSync(cuentasJson(pa), "utf8")) as { preferidas?: Record<string, unknown> | null }).preferidas?.[prov];
    c = typeof x === "string" ? x : "";
  } catch {
    c = "";
  }
  if (!(c && cuentaProveedor(c, pa) === prov)) c = "";
  return c || prov;
}

/**
 * Por qué `pa` no puede usar codex sin -m por la cuenta: con clave de API (se cobra por uso) o sin saber con qué entra. "" con la
 * suscripción, y también sin el programa o sin sesión: de eso avisa el chequeo del motor, como siempre.
 */
function codexPorUso(pa: Pa, cuentaEnv: string[]): string {
  const e = cuentaEnvDe(cuentaEnv);
  const env = conCuenta(pa.env, { sacar: e.quitar, poner: e.poner });
  const bin = hallarCodex(env, pa.home, (f) => esEjecutable(f, pa.plat), pa.plat);
  if (!bin) return "";
  const v = sesionCodex(bin, { env, home: pa.home, plat: pa.plat });
  return v === "clave" || v === "desconocido" ? motivoCodex(v) : "";
}

/** `cuenta_resolver`: la cuenta del proveedor del modelo. Una --cuenta que no va sale 2. */
export async function cuentaResolver(prov: string, l: Llamada, pa: Pa, deps: DepsPolitica): Promise<void> {
  if (!prov) {
    if (l.cuenta) corta(pa, 2, `pa: --cuenta no va con '${l.modelo}': un modelo local no usa ninguna suscripción.`);
    l.cuentaUsada = "";
    l.cuentaEnv = [];
    return;
  }
  if (l.cuenta) {
    if (!(await cuentaPreparar(l.cuenta, prov, l, pa, deps))) salir(2);
    return;
  }
  // --seguir: la misma cuenta que la retomada, si es del mismo proveedor y sigue existiendo.
  if (l.cuentaSeguir && cuentaProveedor(l.cuentaSeguir, pa) === prov && (await cuentaPreparar(l.cuentaSeguir, prov, l, pa, deps, true))) return;
  const c = await cuentaElegir(prov, l, pa, deps);
  if (!(await cuentaPreparar(c, prov, l, pa, deps))) await cuentaPreparar(prov, prov, l, pa, deps);
}

/**
 * El entorno de la cuenta de ChatGPT con la que correría `modelo` (--cuenta si es de ChatGPT, la de --seguir o la preferida), para
 * controlar con qué entra ésa y no la de siempre. No toca `l`: si el modelo termina en Claude, la cuenta usada es la de Claude.
 */
async function cuentaDeCodex(modelo: string, l: Llamada, pa: Pa, deps: DepsPolitica): Promise<string[]> {
  const copia = { ...l, modelo, cuenta: l.cuenta && cuentaProveedor(l.cuenta, pa) === "chatgpt" ? l.cuenta : "" };
  await cuentaResolver("chatgpt", copia, pa, deps);
  return copia.cuentaEnv;
}

/** El id de la corrida que retoma un --seguir (el --id, o el último del puesto si no es --leer), con su slug. */
function corridaSeguida(l: Llamada, pa: Pa, deps: DepsPolitica): { slug: string; ts: string } | null {
  const ruta = deps.proyectoRuta(l.proyecto);
  if (!ruta) return null;
  const slug = slugDe(ruta);
  let ts = l.runId;
  if (!ts && !l.leer) ts = leerRecortado(path.join(pa.state, `${slug}.session.ts`));
  return { slug, ts };
}

/** El JSON de reparto, o null si no se puede leer. */
function json(s: string): Record<string, unknown> | null {
  try {
    const x = JSON.parse(s) as unknown;
    return x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}
const texto = (x: unknown) => (x === null || x === undefined || x === false ? "" : typeof x === "string" ? x : JSON.stringify(x));

/** El effort de settings.json de Claude (`effortLevel`), para el default de opus con plan max. */
function effortDeSettings(pa: Pa): string {
  const f = pa.env.PA_CLAUDE_SETTINGS || path.join(pa.env.CLAUDE_CONFIG_DIR || path.join(pa.home, ".claude"), "settings.json");
  try {
    return texto((JSON.parse(readFileSync(f, "utf8")) as Record<string, unknown>).effortLevel);
  } catch {
    return "";
  }
}

/** `--seguir` con Grok: la corrida que se retoma tiene que ser de Grok (la sesión vive en su casa) y del mismo modo, porque Grok guarda el sandbox con la sesión. */
function exigirMismaSesionGrok(l: Llamada, pa: Pa, deps: DepsPolitica): void {
  const s = corridaSeguida(l, pa, deps);
  const hilo = s?.ts ? path.join(pa.state, s.slug, `${s.ts}.hilo`) : "";
  if (!hilo || !esArchivo(hilo)) return;
  const de = leerCampo(hilo, "modelo");
  if (de && !esGrok(de)) corta(pa, 2, `pa: la corrida ${s!.ts} es de ${de}: Grok no puede retomar esa conversación. Para pasársela con un resumen: --seguir-con ${l.modelo} --id ${s!.ts}.`);
  const leia = leerCampo(hilo, "leer");
  if (leia && (leia === "1") !== Boolean(l.leer)) corta(pa, 2, `pa: la corrida ${s!.ts} ${leia === "1" ? "era --leer" : "no era --leer"} y Grok no cambia eso al retomar. Repetila ${leia === "1" ? "con" : "sin"} --leer.`);
}

/** Una tarea de --seguir, --aca, --mcp (o --leer) que el motor no tiene: sale 2. */
function noVan(l: Llamada, pa: Pa, nombre: string, motor: string, conLeer = false) {
  const casos: [boolean, string][] = [
    [l.seguir, `--seguir (${motor} no retoma una sesión de pa)`],
    [l.aca, `--aca/--sucio-mio (un worker de ${motor} trabaja siempre en su worktree)`],
    [l.conMcp, `--mcp (los MCP de claude.ai no existen en ${motor})`],
  ];
  if (conLeer) casos.push([l.leer, `--leer (${motor} no tiene un modo de sólo lectura que alcance al bash)`]);
  for (const [si, t] of casos) if (si) corta(pa, 2, `pa: ${t} no va con '${nombre}'. Sacalo, o usá un modelo Claude.`);
}

/**
 * Un worker nuevo lleva `--tipo`: de él salen el modelo, el tope de turnos y lo que se mide. Si falta, se deduce de la tarea y se dice; si no se
 * puede, es un error de uso (2) con la lista y cómo seguir. Lo que retoma otra corrida hereda el suyo. No se corta, y va como TIPO_DE_RESPALDO: un
 * encargo de otra máquina (no hay a quién preguntarle), el modo Objetivo (lo cierra su verificador) y `--rubrica` (el modelo ya salió de la tabla).
 */
export function exigirTipo(l: Llamada, pa: Pa, tarea = l.tarea): void {
  if (l.tipo || !tarea.trim() || pa.env.PA_ASYNC || l.seguir || l.seguirCon || l.retomaDe || l.actualizar) return;
  const sinCortar = pa.env[ENV_JEFE_MAQUINA] ? "el pedido viene de otra máquina" : l.objetivo ? "lo cierra el verificador" : l.rubrica ? "el modelo sale de la rúbrica" : "";
  const d = deducirTipo(tarea, l.leer) ?? (sinCortar ? { tipo: l.rub?.tipo || TIPO_DE_RESPALDO, porque: `no se pudo deducir y ${sinCortar}` } : null);
  if (!d)
    corta(
      pa,
      2,
      [
        "pa: no lancé nada: falta --tipo y de la tarea no se deduce. Repetí la misma llamada con uno de éstos:",
        ...TIPOS_EXPLICADOS.map(([t, q]) => `    --tipo ${t.padEnd(15)} ${q}`),
        `  Ej.: pa ${l.proyecto} --tipo ${TIPO_DE_RESPALDO} "<la misma tarea>" (si dudás, ése).`,
      ].join("\n"),
    );
  l.tipo = d!.tipo;
  if (!l.maxTurnsDado) l.maxTurns = String(topeDeTurnos(l.tipo, l.plan, l.leer, Boolean(l.indivisible)));
  pa.io.err(`pa: sin --tipo: lo tomo como ${l.tipo} (${d!.porque}). Si no es eso: --tipo ${TIPOS_EXPLICADOS.map(([t]) => t).filter((t) => t !== l.tipo).join("|")}.\n`);
}

/**
 * La política entera, en el orden del bash. Deja todo en la llamada (modelo, effort, motor, cuenta…) o corta con `Salida` (2, 3,
 * 75, 95, 96 o 98) después de explicar por stderr.
 */
export async function aplicarPolitica(l: Llamada, pa: Pa, deps: DepsPolitica): Promise<Llamada> {
  const { env, io } = pa;
  const { modelos, reparto } = deps;
  const conEffort = () => (l.esfuerzo ? ` effort ${l.esfuerzo}` : "");
  const ponerEffort = (e: string) => {
    l.esfuerzo = e;
    env.PA_EFFORT = e;
  };
  // También el pedido: el hijo de --async lo recibe como --effort, y un modelo que lo lleva en el nombre (agy, codex) lo rechaza.
  const sacarEffort = () => {
    l.esfuerzo = "";
    l.esfuerzoPedido = "";
    delete env.PA_EFFORT;
  };
  const politica = () => (l.politica = modelos.politica());

  l.lanza =
    !(l.matar || l.ramas || l.ramasPodar || l.olvidar || l.agentsMd || l.unificarMd || l.lecciones || l.leccionesPodar) && !l.leccion && !(l.integrar || l.descartar || l.noIntegrar);
  // El tipo se valida igual que el effort: sólo donde se lanza (un PA_TIPO heredado no traba la gestión).
  l.tipo = l.tipo.toLowerCase();
  if (l.tipo === "diseño") l.tipo = "diseno";
  if (l.lanza && l.tipo && !calza(TIPOS_VALIDOS, l.tipo))
    corta(pa, 2, `pa: --tipo '${l.tipo}' no existe. Válidos: ${TIPOS_VALIDOS.replace(/\|/g, ", ")}${env.PA_TIPO ? " (ojo: puede venir de PA_TIPO)" : ""}.`);
  // --fase y --tarea: una palabra (letras, números, . _ -), para que sirvan de clave en `pa --rinde --por`.
  if (l.lanza) {
    for (const [nombre, v] of [["fase", l.fase], ["tarea", l.tareaId], ["subtarea", l.subtarea]] as const) {
      if (v && !/^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/.test(v))
        corta(pa, 2, `pa: --${nombre} '${v}' no va: una sola palabra de hasta 40 caracteres (letras, números, . _ -), ej. F4 o mi-tarea.`);
    }
    if (l.fase) l.fase = l.fase.toUpperCase();
  }
  // --rubrica: sin -m, la tabla da el modelo y el effort (y -m/--effort le ganan). Fila "no se lanza": sale 3.
  if (l.lanza && l.rubrica) {
    const r = (l.rub = resolverRubrica(l.rubrica, modelos, io));
    if (r.rc === 3) io.err(`pa: rúbrica (${r.norm}): fila ${r.fila} no se lanza. ${r.nota}\n`);
    if (r.rc) salir(r.rc);
    const elegidos = l.modeloDeM ? null : modelos.lista(l.tipo || r.tipo)?.opciones;
    if (elegidos && !elegidos.some((o) => o.modelo === r.modelo)) {
      io.err(`pa: rúbrica (${r.norm}) → fila ${r.fila} daba ${r.modelo}, pero para esta tarea la persona eligió otros en Trama: elijo entre ésos.\n`);
      if (r.tipo && !l.tipo) l.tipo = r.tipo;
    } else if (!l.modeloDeM) {
      l.modelo = r.modelo;
      l.modeloDeM = true;
      if (r.effort && !l.esfuerzo) {
        ponerEffort(r.effort);
        l.esfuerzoFlag = true;
      }
      if (r.tipo && !l.tipo) l.tipo = r.tipo;
      io.err(`pa: rúbrica (${r.norm}) → fila ${r.fila}: ${l.modelo}${conEffort()}.\n`);
    } else io.err(`pa: rúbrica (${r.norm}) → fila ${r.fila} daba ${r.modelo}${r.effort ? ` ${r.effort}` : ""}; vale tu -m ${l.modelo}.\n`);
  }

  if (l.lanza) exigirTipo(l, pa);

  // Con varios modelos elegidos en Trama para la tarea, el jefe tiene la última palabra, pero dentro de la lista. Lo que sigue o audita
  // otra corrida (y el hijo de --async, que ya viene revisado) va como siempre.
  const lista = l.lanza && !l.seguir ? modelos.lista(l.tipo || (l.leer ? "lectura" : "")) : null;
  const enLista = (m: string) => lista?.opciones.find((o) => o.modelo.toLowerCase() === m.toLowerCase());
  const mano = lista && l.modelo && !env.PA_ASYNC && !l.seguirCon && !l.retomaDe && !l.actualizar && !l.auditar;
  if (mano) {
    const o = enLista(l.modelo);
    if (!o)
      corta(
        pa,
        2,
        `pa: no lancé nada: para ${l.tipo || "esta tarea"} la persona eligió en Trama ${lista.opciones.map((x) => `${x.modelo}${x.effort ? ` (effort ${x.effort})` : ""}`).join(", ")}, y '${l.modelo}' no está. Usá -m con uno de ésos, o sacá -m y elige reparto entre ellos.`,
      );
    l.modelo = o!.modelo;
    if (o!.effort && !l.esfuerzo && !modelos.effortApagado(o!.modelo, o!.effort)) ponerEffort(o!.effort);
  }

  // Sin -m, si reparto está en auto, reparto elige modelo y effort según calidad y cupo libre. Con --seguir se conserva el modelo
  // de la corrida que se retoma. Si reparto falla o vence el tope, cae a modelos.json o al default.
  l.modeloPedido = l.modelo;
  const esf0 = { esfuerzo: l.esfuerzo, flag: l.esfuerzoFlag, env: env.PA_EFFORT };
  l.repartoTipoRelanzable = env.PA_REPARTO_TIPO ?? "";
  delete env.PA_REPARTO_TIPO;
  l.repartoEsperar = !!env.PA_REPARTO_ESPERAR;
  delete env.PA_REPARTO_ESPERAR;
  l.esperaHasta = env.PA_ESPERA_HASTA ?? "";
  l.esperaMotivo = env.PA_ESPERA_MOTIVO ?? "";
  delete env.PA_ESPERA_HASTA;
  delete env.PA_ESPERA_MOTIVO;
  l.esperaTipo = env.PA_ESPERA_TIPO ?? "";
  delete env.PA_ESPERA_TIPO;
  if (env.PA_CREDITOS_CLAUDE === "1") l.sinPlan = true;
  delete env.PA_CREDITOS_CLAUDE;
  // El modelo de pago que la persona eligió a mano en la ventana para este lanzamiento (paneles.ts). Los workers no lo heredan.
  l.pagoOk = env[ENV_PAGO_OK] ?? "";
  delete env[ENV_PAGO_OK];
  const conCreditos = (modelo: string) => pagarConCreditos({ env, home: pa.home, plat: pa.plat, state: pa.state, io }, l, modelo);
  /**
   * La ventana que frena vuelve pronto (cupo-ventana.ts): con --async la corrida queda en cola hasta entonces con el mismo modelo y effort
   * (el hijo espera en `esperarReinicio`, cupo.ts); en primer plano no se lanza (75), como con el tope lleno.
   */
  const dejarEnCola = (texto: string, vuelve: string, tipoEntra = "") => {
    if (l.async) {
      env.PA_ESPERA_HASTA = vuelve;
      env.PA_ESPERA_MOTIVO = texto;
      if (tipoEntra) env.PA_ESPERA_TIPO = tipoEntra;
      io.err(`pa: ${texto}, queda en cola: sale sola al reinicio${tipoEntra ? ", o antes si se libera lugar," : ""} con ${l.modelo}${conEffort()}.\n`);
      return;
    }
    corta(pa, 75, `pa: ${texto}. No lanzo: con --async queda en cola y sale sola al reinicio con ${l.modelo}${conEffort()}.`);
  };
  /** Pide a reparto el modelo y el effort y aplica lo que contesta; true si dio un modelo. `noDisp`: lo que pa sabe que ahora no sirve (REPARTO_NO_DISPONIBLE). */
  const elegirConReparto = async (tipoRep: string, noDisp: string[]): Promise<boolean> => {
    const r = reparto.ejecutable() ? await reparto.elegir(tipoRep, { reservar: true, sinDsh: l.leer, cuenta: l.cuenta, noDisponible: noDisp, ...(traeChequeo(l.tarea) ? { conChequeo: true } : {}) }) : { rc: 127, salida: "" };
    l.repJson = r.salida;
    const j = r.rc === 0 && r.salida ? json(r.salida) : null;
    const mRep = j ? texto(j.modelo) : "";
    const eRep = j ? texto(j.effort) : "";
    const motRep = j ? texto(j.motivo).replace(/[\r\n\t|]+/g, " ") : "";
    if (mRep) {
      l.modelo = mRep;
      l.vinoDeReparto = true;
      l.repartoTipoRelanzable = tipoRep;
      const m = l.modelo;
      if (eRep && !esGemini(m) && !esCodex(m) && !esGrok(m) && !esLocal(m) && !esDsh(m) && !l.esfuerzo) ponerEffort(eRep);
      const suf = /^(.*)-(low|medium|high)$/.exec(l.modelo);
      if (l.esfuerzoFlag && (esGemini(m) || esCodex(m) || esGrok(m)) && suf && /^(low|medium|high)$/.test(l.esfuerzo.toLowerCase())) {
        const base = suf[1]!;
        l.modelo = base === "agy:gpt-oss-120b" ? `${base}-medium` : `${base}-${l.esfuerzo.toLowerCase()}`;
        l.esfuerzoFlag = false;
        sacarEffort();
      }
      io.err(`pa: reparto (${tipoRep}) → ${l.modelo}${conEffort()}: ${motRep}\n`);
      // Si lo que frena es el gasto estimado, puede liberarse lugar antes del reinicio.
      const esp = j!.espera as { texto?: unknown; vuelve?: unknown; por_estimacion?: unknown } | null | undefined;
      const conEspera = esp && typeof esp.texto === "string" && typeof esp.vuelve === "string";
      const pagaApi = (j!.todo_lleno === true || Boolean(conEspera)) && conCreditos(m);
      if (!pagaApi && j!.todo_lleno !== true && esp && typeof esp.texto === "string" && typeof esp.vuelve === "string") dejarEnCola(esp.texto, esp.vuelve, esp.por_estimacion === true ? tipoRep : "");
      // Todo lleno: reparto dio el más barato que alcanza. sin_cupo dice qué hacer.
      if (j!.todo_lleno === true && !pagaApi) {
        politica();
        if (l.politica.sinCupo === "fallar")
          corta(pa, 96, `pa: no hay cupo para ${tipoRep} (todo lleno o en reserva) y modelos.json dice sin_cupo=fallar (${l.politica.sinCupoDe}): no lanzo.`);
        if (l.politica.sinCupo === "esperar") {
          if (l.async) {
            env.PA_REPARTO_ESPERAR = "1";
            io.err(`pa: no hay cupo para ${tipoRep} y modelos.json dice sin_cupo=esperar: queda en cola hasta que haya.\n`);
          } else
            corta(
              pa,
              75,
              `pa: no hay cupo para ${tipoRep} (todo lleno o en reserva) y modelos.json dice sin_cupo=esperar: lanzalo con --async (hace cola hasta que haya cupo).`,
            );
        }
      }
    } else if (noDisp.length) return false;
    else if (r.rc === 124 || r.rc === 137) l.repartoFallo = `timeout tras ${topeReparto(env)}s`;
    else if (r.rc === 127) l.repartoFallo = `no existe ${reparto.ruta}${pa.motor ? `; motor ${pa.motor.dir} (vía ${pa.motor.via}), busqué en ${dondeSeBusco(pa.motor)}` : ""}`;
    else l.repartoFallo = `rc ${r.rc}${r.salida ? `: ${r.salida.split("\n")[0]!.slice(0, 160)}` : ""}`;
    return Boolean(mRep);
  };
  // Con reparto automático, el modelo que la persona eligió para este tipo en Trama (`fijo`) gana. Los controles son los de siempre: si hoy
  // no se puede usar, elige reparto y se avisa; sin cupo manda sin_cupo.
  let fijoDescartado = false;
  let delFijo = false;
  /** Por qué en esta llamada no se puede usar un modelo elegido en Trama ("" = se puede; el cupo se mira aparte). */
  const porQueNoVa = async (m: string): Promise<string> => {
    const claude = m.toLowerCase().startsWith("claude-");
    return (esCodex(m) ? codexPorUso(pa, await cuentaDeCodex(m, l, pa, deps)) : "") ||
      (modelos.entrena(m) ? "usa tus datos para entrenar" : "") ||
      (modelos.excluidoPor(m) !== null ? "está excluido en modelos.json" : "") ||
      (claude && modelos.effortsPermitidosDe(m)?.length === 0 ? "tiene todos los esfuerzos apagados" : "") ||
      (!claude && !esLocal(m) && (l.aca || l.conMcp || l.maxBudget) ? "no sirve con --aca, --mcp ni --max-budget-usd" : "");
  };
  // Con dos o más, reparto elige sólo entre ésos (con cualquier `reparto`); si no contesta, queda como con uno solo: el primero.
  const yaNo: string[] = [];
  if (lista && !l.modelo && !env.PA_ASYNC && env.PA_REPARTO !== "0" && (l.tarea || l.actualizar) && reparto.ejecutable() && deps.proyectoRuta(l.proyecto) !== null) {
    for (const o of lista.opciones) if (await porQueNoVa(o.modelo)) yaNo.push(o.modelo);
    // si ninguno va y hay que salir de la lista, que tampoco salga de un motor que no sirve para esta llamada
    if (l.aca || l.conMcp || l.maxBudget) yaNo.push("agy:*", "gemini-*", "codex:*", "grok:*", "dsh:*", "opencode:*");
    delFijo = await elegirConReparto(l.tipo || (l.leer ? "lectura" : "codigo-acotado"), yaNo);
  }
  const fj = !l.modelo && l.lanza && !l.seguir && modelos.reparto() === "auto" ? modelos.fijado(l.tipo || (l.leer ? "lectura" : "")) : null;
  if (fj) {
    const m = fj.modelo;
    const tipoF = l.tipo || (l.leer ? "lectura" : "codigo-acotado");
    const claude = m.toLowerCase().startsWith("claude-");
    let no = await porQueNoVa(m);
    let sinCupo: { vuelve: string } | null = null;
    if (!no && !esLocal(m)) {
      const enTabla = reparto.ejecutable() ? sinCupoHasta(await tablaReparto(deps), m) : null;
      const tope = claude ? claudeSinLugar(pa.state, l.cuenta, m, env, pa.home, ahoraS()) : null;
      if (enTabla !== null) sinCupo = { vuelve: enTabla };
      else if (tope) sinCupo = { vuelve: new Date(tope.hasta * 1000).toISOString() };
    }
    if (sinCupo && conCreditos(m)) sinCupo = null;
    if (sinCupo) {
      politica();
      if (l.politica.sinCupo === "fallar") corta(pa, 96, `pa: ${m} (elegido en Trama para ${tipoF}) no tiene cupo y modelos.json dice sin_cupo=fallar (${l.politica.sinCupoDe}): no lanzo.`);
      if (l.politica.sinCupo === "otro") no = "no tiene cupo ahora";
    }
    if (no) {
      fijoDescartado = true;
      // Una --cuenta del proveedor del descartado no le sirve al que venga.
      if (l.cuenta && esCodex(m) && cuentaProveedor(l.cuenta, pa) === "chatgpt") l.cuenta = "";
      io.err(`pa: elegiste '${m}' para ${tipoF}, pero ${no}: elige reparto.\n`);
    } else {
      delFijo = true;
      l.modelo = m;
      if (fj.effort && !l.esfuerzo && !modelos.effortApagado(m, fj.effort)) ponerEffort(fj.effort);
      io.err(`pa: ${tipoF} → ${m}${conEffort()}: lo elegiste en Trama.\n`);
      // sin_cupo=esperar: la cola de siempre; si no se sabe cuándo vuelve, sigue y lo resuelve el corte por cupo.
      if (sinCupo?.vuelve) dejarEnCola(`${m} no tiene cupo`, sinCupo.vuelve);
    }
  }
  if (!l.modelo && l.lanza && modelos.reparto() === "auto") {
    if (l.seguir) {
      const s = l.runId || !l.tipo ? corridaSeguida(l, pa, deps) : null;
      const hilo = s && s.ts ? path.join(pa.state, s.slug, `${s.ts}.hilo`) : "";
      if (hilo && esArchivo(hilo)) {
        const m = leerCampo(hilo, "modelo");
        const e = leerCampo(hilo, "effort");
        if (esGrok(m)) l.modelo = e && e !== "-" && !m.endsWith(`-${e}`) ? `${m}-${e}` : m;
        else if (m.startsWith("claude-")) {
          l.modelo = m;
          if (!l.esfuerzo && e && e !== "-" && e !== "settings") ponerEffort(e);
        } else if (esCodex(m) || esGemini(m) || esDsh(m) || esOpencode(m)) {
          // Estos motores no retoman sesiones: sin cortar acá, --seguir caía al default (Claude), no hallaba la sesión y arrancaba una
          // limpia, sin la conversación y con cupo de Claude.
          const id = s?.ts || l.runId;
          io.err(
            `pa: la corrida ${id} es de ${m}, que no retoma sesiones; --seguir la abriría con otro modelo y sin la conversación.\n` +
              `pa: para seguirla con ese modelo (le pasa un resumen de lo que hizo): pa '${l.proyecto}' --seguir-con ${m} --id ${id} "<pedido>"\n` +
              `pa: si era --leer, lanzá otra: pa '${l.proyecto}' --leer -m ${m} "<pedido>"\n`,
          );
          salir(2);
        }
      }
    } else if (
      (l.tarea || l.actualizar) &&
      !env.PA_ASYNC &&
      !l.aca &&
      !l.conMcp &&
      !l.maxBudget &&
      !/^(xhigh|max)$/.test(l.esfuerzo.toLowerCase()) &&
      deps.proyectoRuta(l.proyecto) !== null
    ) {
      const tipoRep = l.tipo || (l.leer ? "lectura" : "codigo-acotado");
      await elegirConReparto(tipoRep, []);
    }
  }
  // modelos.json: con reparto=fijo o si reparto falló, el tipo (o `default`) elige modelo y effort.
  if (!l.modelo && l.lanza && modelos.cargar()) {
    // Uno fijado que se descartó arriba no vuelve por acá.
    const w = fijoDescartado ? null : modelos.worker(l.tipo);
    const porUso = w?.modelo && esCodex(w.modelo) ? codexPorUso(pa, await cuentaDeCodex(w.modelo, l, pa, deps)) : "";
    if (porUso) {
      // Lo mismo que abajo con uno que entrena: el que elija reparto, o el default de siempre.
      io.err(`pa: modelos.json pide '${w!.modelo}', pero ${porUso}: uso otro (para elegirlo a mano: -m ${w!.modelo}).\n`);
      // Una --cuenta de ChatGPT no le sirve al que venga.
      if (l.cuenta && cuentaProveedor(l.cuenta, pa) === "chatgpt") l.cuenta = "";
      if (!l.repartoFallo && env.PA_REPARTO !== "0" && !l.seguir && !l.aca && !l.conMcp && !l.maxBudget) await elegirConReparto(l.tipo || (l.leer ? "lectura" : "codigo-acotado"), []);
    } else if (w?.modelo && modelos.entrena(w.modelo)) {
      // Regla fija con un modelo filtrado: el siguiente que no entrene. Sin reparto (o si pide Claude), queda el default de siempre.
      io.err(`pa: modelos.json pide '${w.modelo}', que usa tus datos para entrenar y «No usar modelos que entrenan» está prendido: uso otro.\n`);
      if (!l.seguir && !l.aca && !l.conMcp && !l.maxBudget) await elegirConReparto(l.tipo || (l.leer ? "lectura" : "codigo-acotado"), []);
    } else if (w?.modelo) {
      l.modelo = w.modelo;
      if (w.effort && !l.esfuerzo) ponerEffort(w.effort);
    }
  }
  if (!l.modelo) {
    // Default Sonnet; --tipo mecanico (sin --leer ni --seguir) → Haiku.
    l.modelo = claudeActual(l.tipo === "mecanico" && !l.leer && !l.seguir ? "haiku" : "sonnet", pa.env, pa.home);
  }
  if (l.repartoFallo) io.err(`pa: reparto falló (${l.repartoFallo}); sigo con ${l.modelo}.\n`);
  // --- Un -m claude-* (opus o sonnet) con el mismo modelo por agy y más cupo libre allá: corre por agy (el cupo de Claude es de la semana de la
  // persona). --exacto lo evita; frontend y diseno (necesitan Skill), xhigh/max, --seguir, --aca, --mcp y --max-budget-usd quedan en Claude.
  // Se resuelve antes de decidir la cola por ventana llena: si sustituye, corre por agy sin esperar el reinicio de Claude ni salir 75.
  // El candado de siempre sigue: si agy no puede correr (plugin, privacidad), cae al equivalente Claude. Cada sustitución se anota (reparto --registrar).
  l.sustituidoDe = "";
  if (
    l.lanza && !l.seguir && !env.PA_ASYNC && l.modeloPedido && !mano && !l.exacto && !l.aca && !l.conMcp && !l.maxBudget && (l.tarea || l.actualizar) &&
    /^claude-(opus|sonnet)-/i.test(l.modelo) && reparto.sustituir && reparto.ejecutable() && modelos.reparto() === "auto" && !l.vinoDeReparto
  ) {
    const r = await reparto.sustituir(l.modelo, { tipo: l.tipo || (l.leer ? "lectura" : ""), effort: l.esfuerzo.toLowerCase() });
    const j = r.rc === 0 && r.salida ? json(r.salida) : null;
    if (j && j.sustituir === true && texto(j.a)) {
      io.err(`pa: ${l.modelo} → ${texto(j.a)}: ${texto(j.motivo)}. Con --exacto corre tal cual.\n`);
      l.sustituidoDe = l.modelo;
      l.modelo = texto(j.a);
      l.esfuerzoFlag = false;
      sacarEffort();
    }
  }

  // Sin -m, pa sigue con lo que sugiere la tabla, pero lo avisa. Con -m (sin sustituir), reparto sólo interviene si ese modelo no tiene cupo.
  if (l.lanza && !l.seguir && !env.PA_ASYNC) {
    if (delFijo) {
      // Ya se dijo de dónde salió.
    } else if (!l.modeloPedido) {
      io.err(
        `pa: aviso: sin -m. Sigo con ${l.modelo}${conEffort()} (lo sugirió la tabla). 'reparto --resumen' lista las opciones con inteligencia, costo y cupo.\n`,
      );
    } else if (!l.sustituidoDe && reparto.ejecutable() && modelos.reparto() === "auto") {
      const tabla = await tablaReparto(deps);
      const vuelve = sinCupoHasta(tabla, l.modelo);
      // la ventana que lo frena vuelve pronto: la de 5 h con cualquier -m, la semanal sólo con un claude-* pedido a mano
      const freno = vuelve ? frenoDeModelo(tabla, l.modelo) : null;
      // la misma hora que reparto (REPARTO_AHORA, que fijan las pruebas), así la tabla y la espera hablan del mismo momento
      const ahora = (env.REPARTO_AHORA && Number.isFinite(Date.parse(env.REPARTO_AHORA)) ? new Date(Date.parse(env.REPARTO_AHORA)) : null) ?? new Date(ahoraS() * 1000);
      if (freno && freno.vuelve && esperaVentana(freno.ventana, freno.vuelve, ahora, /^claude-/i.test(l.modelo))) {
        if (!conCreditos(l.modelo)) dejarEnCola(`${l.modelo}: ${textoLlena(freno.ventana, freno.vuelve, ahora)}`, freno.vuelve);
      } else if (vuelve !== null && !conCreditos(l.modelo)) {
        const scTipo = l.tipo || (l.leer ? "lectura" : "codigo-acotado");
        const alt = await reparto.elegir(scTipo);
        const ja = alt.rc === 0 ? json(alt.salida) : null;
        const scAlt = ja && ja.modelo !== null && ja.modelo !== undefined ? `-m ${texto(ja.modelo)}${texto(ja.effort) ? ` --effort ${texto(ja.effort)}` : ""}` : "";
        politica();
        io.err(
          `pa: aviso: ${l.modelo} no tiene cupo ahora${vuelve ? ` (vuelve ${vuelve})` : ""}.${scAlt ? ` Alternativa que sugiere reparto para ${scTipo}: ${scAlt}.` : ""} 'reparto --resumen' lista las opciones.\n`,
        );
        if (l.politica.sinCupo === "fallar") corta(pa, 96, `pa: modelos.json dice sin_cupo=fallar (${l.politica.sinCupoDe}): no lanzo con ${l.modelo}.`);
      } else {
        // tiene cupo, pero quizá no para ESTA tarea (gasto-cupo.ts). El modelo lo eligió la persona: no se cambia ni se frena por una
        // estimación. Con --async espera el reinicio si cae dentro del mismo tope que la espera tras un corte; si no, sólo se avisa.
        const tipoE = l.tipo || (l.leer ? "lectura" : "codigo-acotado");
        const e = (await reparto.entra?.(l.modelo, { tipo: tipoE, cuenta: l.cuenta || undefined }).catch(() => null)) ?? null;
        if (e && !e.entra && !conCreditos(l.modelo)) {
          politica();
          const falta = Date.parse(e.vuelve) - ahora.getTime();
          const topeMin = Number(env.PA_GEMINI_ESPERA_MAX_MIN);
          const espera = falta > 0 && falta <= (env.PA_GEMINI_ESPERA_MAX_MIN && Number.isFinite(topeMin) ? topeMin : 720) * 60_000;
          if (l.async && espera && l.politica.sinCupo !== "fallar") dejarEnCola(`${l.modelo}: ${e.texto}`, e.vuelve, tipoE);
          else
            io.err(
              `pa: aviso: ${l.modelo}: ${e.texto}. Lo lanzo igual porque lo pediste con -m: se puede cortar a la mitad.${espera && !l.async ? " Con --async queda en cola y sale sola al reinicio." : ""}\n`,
            );
        }
      }
    }
  }

  // --- Lo que reparto eligió y ahora no sirve (plugin de agy sin cargar, codex sin sesión, dsh sin instalar, un Claude con el límite de
  // la cuenta a la vista) no se lanza ni cae a un Claude que tampoco va: se le pide a reparto el siguiente candidato sin ese (a lo sumo 4
  // veces). Si reparto no da otro, sigue el camino de siempre (el equivalente Claude, o 95/96).
  l.chequeado = "";
  if (l.lanza && l.vinoDeReparto && !env.PA_ASYNC && l.repartoTipoRelanzable) {
    const noDisp: string[] = [...yaNo];
    for (let vuelta = 0; vuelta < 4; vuelta++) {
      const m = l.modelo.toLowerCase();
      let motivo = "";
      let patrones: string[] = [];
      if (esGemini(m)) {
        await cuentaResolver("google", l, pa, deps);
        motivo = textoDe(await deps.motores.chequearGemini(m, l));
        patrones = ["agy:*", "gemini-*"];
      } else if (esCodex(m)) {
        motivo = textoDe(await deps.motores.chequearCodex(m, { ...l, cuentaEnv: await cuentaDeCodex(l.modelo, l, pa, deps) }));
        patrones = ["codex:*"];
      } else if (esGrok(m)) {
        motivo = textoDe(await deps.motores.chequearGrok(m, l));
        patrones = ["grok:*"];
      } else if (esDsh(m)) {
        motivo = textoDe(await deps.motores.chequearDsh(l.modelo, l));
        patrones = [m];
      } else if (!esLocal(m)) {
        await cuentaResolver(proveedorDe(l.modelo, true), l, pa, deps);
        const hasta = leerTexto(limiteDe(pa, l.cuentaUsada));
        if (/^[0-9]+$/.test(hasta) && Number(hasta) > ahoraS() && !soltarLimite(pa.state, l.cuentaUsada, l.modelo, env, pa.home) && !conCreditos(l.modelo)) {
          motivo = `la cuenta ${l.cuentaUsada || "claude"} tiene el límite de sesión de la suscripción`;
          patrones = ["claude-*"];
        } else if (limiteFamilia(pa.state, l.cuentaUsada, l.modelo, env, pa.home, ahoraS()) !== null && !conCreditos(l.modelo)) {
          motivo = `la cuenta ${l.cuentaUsada || "claude"} tiene el límite propio de ese modelo`;
          patrones = [`claude-${familiaDeLimite(l.modelo)}*`];
        }
      }
      if (!motivo) {
        l.chequeado = m;
        break;
      }
      const antes = { modelo: l.modelo, esfuerzo: l.esfuerzo, flag: l.esfuerzoFlag, env: env.PA_EFFORT };
      for (const p of patrones) if (!noDisp.includes(p)) noDisp.push(p);
      io.err(`pa: ${l.modelo} no sirve ahora (${motivo}): le pido a reparto el siguiente candidato.\n`);
      l.esfuerzo = esf0.esfuerzo;
      l.esfuerzoFlag = esf0.flag;
      if (esf0.env === undefined) delete env.PA_EFFORT;
      else env.PA_EFFORT = esf0.env;
      l.vinoDeReparto = false;
      const dio = await elegirConReparto(l.repartoTipoRelanzable, noDisp);
      // con sin_cupo «esperar» o «fallar» no se sale de lo que eligió la persona
      if (dio && l.modelo !== antes.modelo && (!lista || enLista(l.modelo) || politica().sinCupo === "otro")) continue;
      l.modelo = antes.modelo;
      l.esfuerzo = antes.esfuerzo;
      l.esfuerzoFlag = antes.flag;
      if (antes.env === undefined) delete env.PA_EFFORT;
      else env.PA_EFFORT = antes.env;
      l.vinoDeReparto = true;
      break;
    }
  }

  // Un otro motor que el candado de contenido no deja salir (secreto en el pedido o repo con secretos). Con un -m explícito NO se pasa
  // a Claude (sale 96): el pedido era de otro motor y sin_cupo no decide acá. Si el modelo lo eligió reparto, modelos.json o una
  // sustitución, sigue cayendo a Claude (el aviso trae lo que lo disparó) pero sólo si Claude está instalado y con sesión.
  const caeAClaudePorCandado = (modelo: string, motivo: string): void => {
    if (l.modeloPedido && !l.vinoDeReparto && !l.sustituidoDe)
      corta(
        pa,
        96,
        `pa: no lanzo '${modelo}': ${motivo}. Pediste ese modelo con -m y pa no lo pasa a Claude por su cuenta. Sacá eso del brief, o relanzá con -m claude-… (o sin -m, que elige reparto).`,
      );
    if (!deps.claudeEnPath() || !deps.claudeConSesion())
      corta(pa, 96, `pa: no lanzo '${modelo}': ${motivo}, y no hay una Claude instalada y con sesión adonde caer. Sacá eso del brief.`);
  };

  // --- Gemini y Claude/GPT por agy, ChatGPT por codex, dsh/opencode y locales: validar, o caer al equivalente Claude ---
  l.motor = "claude";
  l.geminiPedido = "";
  if (l.lanza && l.seguir && !l.cuenta) {
    const s = corridaSeguida(l, pa, deps);
    if (s && s.ts) l.cuentaSeguir = leerCampo(path.join(pa.state, s.slug, `${s.ts}.hilo`), "cuenta");
  }
  if (l.lanza && esGemini(l.modelo)) await cuentaResolver("google", l, pa, deps);
  if (l.lanza && esGemini(l.modelo)) {
    const modeloMin = l.modelo.toLowerCase();
    if (!calza(GEMINI_MODELOS, modeloMin)) {
      // el catálogo de agy cambia con la cuenta, la región y la versión: vale lo que el agy de esta cuenta ofrece (reparto --agy-modelos), también un Gemini nuevo que reparto ya puede elegir. Flash y Orchestrator no
      const cuentaAgy = l.cuentaUsada && !["claude", "google", "chatgpt", "grok"].includes(l.cuentaUsada) ? l.cuentaUsada : undefined;
      let ofrecidos = ((await deps.reparto.agyModelos?.({ cuenta: cuentaAgy })) ?? []).filter((m) => !esAgyIgnorado(m));
      if (!ofrecidos.includes(modeloMin)) {
        // sin ninguno fuera de los conocidos (sin agy o sin sesión, reparto devuelve los de siempre) la lista no dice nada nuevo
        if (ofrecidos.every((m) => calza(GEMINI_MODELOS, m))) ofrecidos = [];
        corta(
          pa,
          2,
          `${errorModeloAgy(l.modelo)}${ofrecidos.length ? `, y los que ofrece el agy de esta cuenta: ${ofrecidos.join(" ")}` : ""}.`,
        );
      }
    }
    l.modelo = l.modelo.toLowerCase();
    if (l.esfuerzoFlag) corta(pa, 2, `pa: --effort no va con '${l.modelo}': en agy el effort es parte del nombre (…-low, …-medium, …-high).`);
    sacarEffort();
    noVan(l, pa, l.modelo, "agy");
    if (l.maxBudget) corta(pa, 2, `pa: --max-budget-usd no va con '${l.modelo}' (agy se paga con el cupo, no en US$).`);
    politica();
    if (!env.PA_ASYNC) {
      const res = l.chequeado === l.modelo ? "" : await deps.motores.chequearGemini(l.modelo, l);
      const motivo = textoDe(res);
      if (esCandado(res)) caeAClaudePorCandado(l.modelo, motivo);
      if (!motivo) l.motor = "agy";
      else if (l.vinoDeReparto || l.sustituidoDe || l.politica.sinCupo === "otro" || esCandado(res)) {
        const [m, e] = geminiEquivalente(l.modelo);
        io.err(`pa: ${l.modelo} → ${m} effort ${e}: ${motivo}.\n`);
        l.geminiPedido = l.modelo;
        l.modelo = m;
        ponerEffort(e);
      } else
        corta(pa, 96, `pa: ${l.modelo} no está disponible (${motivo}) y modelos.json dice sin_cupo=${l.politica.sinCupo}: no caigo a Claude. Esperar no lo arregla.`);
    } else l.motor = "agy";
  }
  if (l.lanza && esCodex(l.modelo)) {
    const resCodex = resolverCodexPedido(l.modelo.toLowerCase(), { env: pa.env, home: pa.home });
    if (!resCodex)
      corta(pa, 2, `pa: modelo '${l.modelo}' no va. Modelos de codex en pa: ${resumenCodexAceptados({ env: pa.env, home: pa.home })}.`);
    l.modelo = resCodex.id;
    if (l.esfuerzoFlag) corta(pa, 2, `pa: --effort no va con '${l.modelo}': en codex el effort es parte del nombre (…-low, …-medium, …-high).`);
    sacarEffort();
    noVan(l, pa, l.modelo, "codex");
    if (l.maxBudget) corta(pa, 2, `pa: --max-budget-usd no va con '${l.modelo}' (codex se paga con la suscripción de ChatGPT, no en US$).`);
    politica();
    if (!env.PA_ASYNC) {
      const res = l.chequeado === l.modelo ? "" : await deps.motores.chequearCodex(l.modelo, { ...l, cuentaEnv: await cuentaDeCodex(l.modelo, l, pa, deps) });
      const motivo = textoDe(res);
      if (esCandado(res)) caeAClaudePorCandado(l.modelo, motivo);
      if (!motivo) l.motor = "codex";
      else if (l.vinoDeReparto || l.politica.sinCupo === "otro" || esCandado(res)) {
        const [m, e] = codexEquivalente(l.modelo);
        io.err(`pa: ${l.modelo} → ${m} effort ${e}: ${motivo}.\n`);
        l.geminiPedido = l.modelo;
        l.modelo = m;
        ponerEffort(e);
      } else
        corta(pa, 96, `pa: ${l.modelo} no está disponible (${motivo}) y modelos.json dice sin_cupo=${l.politica.sinCupo}: no caigo a Claude. Esperar no lo arregla.`);
    } else l.motor = "codex";
  }
  if (l.lanza && esGrok(l.modelo)) {
    const o = { env: pa.env, home: pa.home, plat: pa.plat };
    const r = resolverGrokPedido(l.modelo, { ...o, consultarCli: !env.PA_ASYNC });
    if (!r) corta(pa, 2, `${errorModeloGrok(l.modelo, o)}.`);
    l.modelo = r.id;
    if (l.esfuerzoFlag) corta(pa, 2, `pa: --effort no va con '${l.modelo}': en Grok el effort es parte del nombre (…-low, …-medium, …-high, …-xhigh).`);
    sacarEffort();
    noVan({ ...l, seguir: false }, pa, l.modelo, "Grok");
    if (l.seguir) exigirMismaSesionGrok(l, pa, deps);
    if (l.leer && pa.plat === "win32") corta(pa, 2, `pa: ${GROK_SIN_LEER_WIN} no va con '${l.modelo}'. Sacalo, o usá un modelo Claude.`);
    if (l.maxBudget) corta(pa, 2, `pa: --max-budget-usd no va con '${l.modelo}' (Grok se paga con la suscripción de X, no en US$).`);
    politica();
    if (!env.PA_ASYNC) {
      const res = l.chequeado === l.modelo ? "" : await deps.motores.chequearGrok(l.modelo, l);
      const motivo = textoDe(res);
      if (esCandado(res)) caeAClaudePorCandado(l.modelo, motivo);
      if (!motivo) l.motor = "grok";
      else if (!l.seguir && (l.vinoDeReparto || l.politica.sinCupo === "otro" || esCandado(res))) {
        const [m, e] = grokEquivalente(l.modelo).split(" ") as [string, string];
        io.err(`pa: ${l.modelo} → ${m} effort ${e}: ${motivo}.\n`);
        l.geminiPedido = l.modelo;
        l.modelo = m;
        ponerEffort(e);
      } else
        corta(pa, 96, `pa: ${l.modelo} no está disponible (${motivo})${l.seguir ? " y su conversación sólo la retoma Grok" : ` y modelos.json dice sin_cupo=${l.politica.sinCupo}`}: no caigo a Claude. Esperar no lo arregla.`);
    } else l.motor = "grok";
  }
  if (l.lanza && esDsh(l.modelo)) {
    let eng = "dsh";
    const resto = l.modelo.slice(l.modelo.indexOf(":") + 1);
    if (esOpencode(l.modelo)) {
      eng = "opencode";
      l.modelo = `opencode:${resto}`;
      if (!calza(OC_MODELOS, l.modelo))
        corta(
          pa,
          2,
          `pa: modelo '${l.modelo}' no va. Los de opencode son opencode:<proveedor>/<modelo> (ej. opencode:opencode/deepseek-v4.1-flash-free; la lista sale de \`opencode models\`).`,
        );
    } else {
      const prov = resto.includes("/") ? resto.slice(0, resto.indexOf("/")) : resto;
      const mod = resto.includes("/") ? resto.slice(resto.indexOf("/") + 1) : resto;
      l.modelo = `dsh:${prov.replace(/[A-Z]/g, (c) => c.toLowerCase())}/${mod}`;
      if (!calza(DSH_MODELOS, l.modelo))
        corta(
          pa,
          2,
          `pa: modelo '${l.modelo}' no va. Los de dsh son dsh:<ollama|opencode|deepseek>/<modelo> (ej. dsh:ollama/qwen3-coder:30b); los gratis de OpenCode van con opencode:opencode/<modelo>.`,
        );
    }
    if (esOpencode(l.modelo)) l.ocEffort = l.esfuerzo;
    else {
      if (l.esfuerzoFlag) corta(pa, 2, `pa: --effort no va con '${l.modelo}': ${eng} no tiene effort.`);
      sacarEffort();
    }
    noVan(l, pa, l.modelo, eng, true);
    if (l.maxBudget) corta(pa, 2, `pa: --max-budget-usd no va con '${l.modelo}' (${eng} no mide el gasto en US$).`);
    if (l.cuenta && !esOpencode(l.modelo)) corta(pa, 2, `pa: --cuenta no va con '${l.modelo}': ${eng} no usa ninguna suscripción de pa.`);
    if (!env.PA_ASYNC) {
      const res = l.chequeado === l.modelo.toLowerCase() ? "" : await deps.motores.chequearDsh(l.modelo, l);
      const motivo = textoDe(res);
      if (esCandado(res)) caeAClaudePorCandado(l.modelo, motivo);
      if (!motivo) l.motor = "dsh";
      else if (l.vinoDeReparto && deps.claudeEnPath()) {
        const sonnet = claudeActual("sonnet", pa.env, pa.home);
        io.err(`pa: ${l.modelo} → ${sonnet} effort high: ${motivo}.\n`);
        l.geminiPedido = l.modelo;
        l.modelo = sonnet;
        ponerEffort("high");
      } else corta(pa, 95, `pa: no lanzo '${l.modelo}': ${motivo}.`);
    } else l.motor = "dsh";
  }
  // Un `ollama:…-cloud` no es local. Va antes de elegir la cuenta: si el candado lo manda a Claude, la cuenta es de Claude.
  if (l.lanza && esLocal(l.modelo) && !env.PA_ASYNC) {
    const res = chequeoOllamaNube(localDe(l.modelo, pa, modelos).modelo, { proyecto: l.proyecto, tarea: l.tarea, env, auditarSha: l.auditarSha });
    if (textoDe(res)) {
      caeAClaudePorCandado(l.modelo, textoDe(res));
      const sonnet = claudeActual("sonnet", pa.env, pa.home);
      io.err(`pa: ${l.modelo} → ${sonnet} effort high: ${textoDe(res)}.\n`);
      l.geminiPedido = l.modelo;
      l.modelo = sonnet;
      ponerEffort("high");
    }
  }
  // La cuenta de Claude (o ninguna, para un local). Si agy cayó al equivalente Claude, la --cuenta pedida era de Google.
  if (l.lanza && l.motor !== "agy") {
    if (l.geminiPedido && l.cuenta) {
      io.err(`pa: la cuenta ${l.cuenta} es de ${cuentaProveedor(l.cuenta, pa) === "chatgpt" ? "ChatGPT" : "agy"} y caí a ${l.modelo}: uso una cuenta de Claude.\n`);
      l.cuenta = "";
    }
    await cuentaResolver(proveedorDe(l.modelo, true), l, pa, deps);
  }
  if (l.cuentaUsada && !["claude", "google", "chatgpt", "grok", "opencode"].includes(l.cuentaUsada)) io.err(`pa: cuenta ${l.cuentaUsada}.\n`);
  if (l.lanza && esLocal(l.modelo)) {
    if (!/^[Oo][Ll][Ll][Aa][Mm][Aa]:\S+$/.test(l.modelo)) corta(pa, 2, `pa: modelo '${l.modelo}' no va: un local es ollama:<modelo> (ej. ollama:qwen3-coder:30b).`);
    l.modelo = `ollama:${l.modelo.slice(l.modelo.indexOf(":") + 1)}`;
    if (l.esfuerzoFlag) corta(pa, 2, `pa: --effort no va con '${l.modelo}': un modelo local no tiene effort.`);
    if (l.maxBudget) corta(pa, 2, `pa: --max-budget-usd no va con '${l.modelo}' (un local no se paga en US$).`);
    sacarEffort();
    const loc = localDe(l.modelo, pa, modelos);
    l.localUrl = loc.url;
    l.localModelo = loc.modelo;
    if (!env.PA_ASYNC) {
      const est = await deps.motores.estadoLocal(l.localUrl, l.localModelo);
      if (est !== "ok") corta(pa, 95, `pa: no lanzo '${l.modelo}': ${est}. Levantá el servidor (ollama serve) o elegí otro modelo con -m.`);
    }
    l.motor = "ollama";
  }
  if (l.motor !== "claude") l.efVacio = "-";

  // --- lo que el dueño no deja sin --ok-dueno: excluidos (98) y effort max (2); Fable ya no tiene veto ---
  const ojoEnv = env.PA_EFFORT ? " (ojo: puede venir de PA_EFFORT)" : "";
  const ef = l.esfuerzo.toLowerCase();
  if (l.lanza) politica();
  if (l.lanza && modelos.entrena(l.modelo)) corta(pa, 98, `pa: '${l.modelo}' usa tus datos para entrenar y «No usar modelos que entrenan con tus datos» está prendido (Ajustes > OpenCode). Elegí otro con -m.`);
  // Uno que se paga aparte no sale porque lo nombre el jefe, una regla o la tabla: lo tiene que haber elegido la persona (en Ajustes para
  // esta tarea, en la ventana, o aprobándolo: --ok-dueno). El hijo de --async también pasa por acá: el padre le manda lo aprobado (PA_PAGO_OK).
  if (l.lanza) {
    if (pagoSinElegir(l.modelo, { env, modelos, tipo: l.tipo, leer: l.leer, okDueno: l.okDueno, aprobados: l.pagoOk }))
      corta(
        pa,
        98,
        conDueno(`pa: '${l.modelo}' se paga aparte del plan y @DUENO@ no lo eligió: no lancé nada. Que una regla o un pedido lo nombren no alcanza. Avisale; si te dice que sí para esta corrida, repetila con --ok-dueno. Si no, sacá -m y elige reparto.`, env, pa.home),
      );
    l.pagoOk = sumarAprobado(l.pagoOk, l.modelo);
  }
  if (l.lanza && !l.okDueno) {
    const m = l.modelo.toLowerCase();
    const conOk = conDueno("Si @DUENO@ aprobó esta corrida, repetila con --ok-dueno", env, pa.home);
    const excl = l.modeloDeM && !env.PA_ASYNC ? modelos.excluidoPor(l.modelo) : null;
    if (excl !== null)
      corta(pa, 98, `pa: modelo '${l.modelo}' está excluido en modelos.json (excluir: ${excl}). ${conOk}; si no, elegí otro con -m o sacalo de excluir.`);
    if (ef === "max" && !m.includes("haiku") && !l.politica.permitirMax) {
      if (m.includes("opus"))
        corta(pa, 2, `pa: effort 'max' con opus no va sin --ok-dueno: rinde 1,5 puntos más por 65 % más de costo. ${conOk}; si no, usá low, medium, high o xhigh${ojoEnv}.`);
      corta(pa, 2, `pa: effort 'max' con '${l.modelo}' no va sin --ok-dueno (sin flag, max sólo con ${claudeActual("haiku", pa.env, pa.home)}). ${conOk}; si no, usá low, medium, high o xhigh${ojoEnv}.`);
    }
  }
  // Defaults sin --effort: haiku xhigh, sonnet high; opus: plan pro medium, --leer high, plan max el de settings si es medium|high|xhigh.
  l.esfPedido = !!l.esfuerzo;
  if (!l.esfuerzo && l.motor === "claude") {
    const m = l.modelo.toLowerCase();
    if (m.includes("haiku")) l.esfuerzo = "xhigh";
    else if (m.includes("sonnet")) l.esfuerzo = "high";
    else if (pa.plan === "pro") l.esfuerzo = "medium";
    else if (l.leer) l.esfuerzo = "high";
    else if (m.includes("opus") && !["", "medium", "high", "xhigh"].includes(effortDeSettings(pa).toLowerCase())) l.esfuerzo = "high";
  }
  // efforts_permitidos: un effort pedido que el dueño apagó no corre sin --ok-dueno (98); el default se corre al primero permitido.
  if (l.lanza && l.motor === "claude" && !esLocal(l.modelo)) {
    const ok = modelos.effortsPermitidosDe(l.modelo);
    if (ok !== null && !l.okDueno) {
      const siOk = conDueno("si @DUENO@ aprobó esta corrida, repetila con --ok-dueno", env, pa.home);
      if (l.esfPedido) {
        if (!ok.includes(l.esfuerzo.toLowerCase()))
          corta(
            pa,
            98,
            `pa: effort '${l.esfuerzo}' con '${l.modelo}' está apagado en modelos.json (efforts_permitidos: ${ok.length ? ok.join(", ") : "ninguno"}). Usá uno de esos con --effort, o ${siOk}.${ojoEnv}`,
          );
      } else if (!ok.length)
        corta(pa, 98, `pa: modelos.json (efforts_permitidos) no deja ningún effort a '${l.modelo}': no lo lanzo. Prendé alguno en Ajustes > Modelos, o ${siOk}.`);
      else if (!ok.includes(l.esfuerzo.toLowerCase())) {
        io.err(
          `pa: sin --effort, uso ${ok[0]} con '${l.modelo}' (el primero que deja efforts_permitidos de modelos.json; el de siempre, ${l.esfuerzo || "ninguno"}, está apagado).\n`,
        );
        l.esfuerzo = ok[0]!;
      }
    }
  }
  // Con la ventana de Claude al 100 % (o el límite propio del modelo) no se lanza, ni aunque reparto diga «todo lleno, va el más barato» o venga
  // con -m: con el uso extra activado el trabajo entero se cobra aparte. Con --async espera el reinicio si entra en lo que `pa` espera.
  if (l.lanza && !env.PA_ASYNC && l.motor === "claude" && !esLocal(l.modelo) && !env.PA_ESPERA_HASTA && !env.PA_REPARTO_ESPERAR) {
    const tope = claudeSinLugar(pa.state, l.cuentaUsada, l.modelo, env, pa.home, ahoraS());
    if (tope && !conCreditos(l.modelo)) {
      const vuelve = new Date(tope.hasta * 1000).toISOString();
      const texto = `${l.modelo}: ${textoLlena(tope.ventana.ventana, vuelve, new Date(ahoraS() * 1000))}`;
      const topeMin = Number(env.PA_GEMINI_ESPERA_MAX_MIN);
      const espera = (tope.hasta - ahoraS()) / 60 <= (env.PA_GEMINI_ESPERA_MAX_MIN && Number.isFinite(topeMin) ? topeMin : 720);
      if (l.async && espera && l.politica.sinCupo !== "fallar") dejarEnCola(texto, vuelve);
      else corta(pa, 76, `pa: ${texto} (100 % usado). No lanzo, para no gastar por fuera de la suscripción; con otra suscripción: -m <modelo>. ¿El cupo volvió antes de la hora? Con Trama abierta se confirma solo en unos minutos, o tocá «Actualizar límites».`);
    }
  }
  return l;
}

// ------------------------------------------------------------------------------------------- la tabla de reparto

const tablas = new WeakMap<DepsPolitica, Promise<string>>();
/** `reparto --tabla --json`, una sola consulta por llamada (TABLA_JSON). */
export function tablaReparto(deps: DepsPolitica): Promise<string> {
  let t = tablas.get(deps);
  if (!t) {
    t = deps.reparto.ejecutable() ? deps.reparto.tabla() : Promise.resolve("");
    tablas.set(deps, t);
  }
  return t;
}

type FilaTabla = { id?: unknown; agotado?: unknown; cupo_libre?: unknown; vuelve?: unknown; calidad?: unknown };
const filasDe = (tabla: string, id: string): FilaTabla[] => {
  const m = json(tabla)?.modelos;
  return Array.isArray(m) ? (m as FilaTabla[]).filter((f) => f && f.id === id) : [];
};

/** La ventana que frena al modelo (la de la cuenta que vuelve antes), según las `ventanas` de su fila de `--tabla`; null si ninguna está llena. */
export function frenoDeModelo(tabla: string, id: string): { ventana: string; vuelve: string | null } | null {
  let mejor: { ventana: string; vuelve: string | null } | null = null;
  for (const f of filasDe(tabla, id) as (FilaTabla & { ventanas?: unknown })[]) {
    const fr = frenoDeVentanas(f.ventanas);
    if (!fr) continue;
    if (!mejor || (fr.vuelve !== null && (mejor.vuelve === null || fr.vuelve < mejor.vuelve))) mejor = fr;
  }
  return mejor;
}

/** null si el modelo tiene cupo o no está en la tabla; si ninguna de sus cuentas tiene cupo, cuándo vuelve ("" si no se sabe). */
export function sinCupoHasta(tabla: string, id: string): string | null {
  const fs = filasDe(tabla, id);
  if (!fs.length) return null;
  const libre = (f: FilaTabla) =>
    (f.agotado === null || f.agotado === undefined || f.agotado === false) &&
    (f.cupo_libre === null || f.cupo_libre === undefined || (typeof f.cupo_libre === "number" && f.cupo_libre >= 0.03));
  if (fs.some(libre)) return null;
  const v = fs.map((f) => f.vuelve).filter((x) => x !== null && x !== undefined && x !== false);
  // jq ordena los números antes que los textos, y `"sin " + número` falla: sin aviso.
  if (v.some((x) => typeof x !== "string")) return null;
  return (v as string[]).sort()[0] ?? "";
}

/** El cupo libre (0-100 %) del modelo según la tabla: el de su cuenta con más; null si no está en la tabla o no se sabe. */
export function cupoLibreDe(tabla: string, id: string): number | null {
  const v = filasDe(tabla, id).map((f) => f.cupo_libre).filter((x): x is number => typeof x === "number" && Number.isFinite(x));
  return v.length ? Math.max(...v) * 100 : null;
}

/** `calidad_de_modelo`: la inteligencia del modelo según la tabla ("" si no se sabe). */
export async function calidadDeModelo(deps: DepsPolitica, id: string): Promise<string> {
  if (!id) return "";
  const t = await tablaReparto(deps);
  if (!t) return "";
  const c = filasDe(t, id)[0]?.calidad;
  return c === null || c === undefined || c === false ? "" : typeof c === "string" ? c : JSON.stringify(c);
}

/** `modelo_flojo`: la calidad si es menor que PA_CALIDAD_BAJA (46), o null. */
export async function modeloFlojo(pa: Pa, deps: DepsPolitica, id: string): Promise<string | null> {
  const c = await calidadDeModelo(deps, id);
  if (!/^[0-9]+([.][0-9]+)?$/.test(c)) return null;
  const u = Number(pa.env.PA_CALIDAD_BAJA || "46") || 0;
  return Number(c) < u ? c : null;
}
