// Lanzar un worker de claude: el settings del worker (hooks de latido y guardia), el contrato y el argv de `claude -p`, el
// rastro de la corrida (.sid, .corrida, .hilo, .running, eventos), correr al claude con su salida en `<ts>.json`, clasificar
// cómo terminó (límite de sesión 76, sobrecarga 77, sin turnos 78 con auto-cierre, claude roto 81/84, fallo 1, sin RESULTADO
// 78) y el cierre de `al_salir` (.ultimo, .listo, fin en el .hilo). Port de la parte de motor/bin/pa que va desde «hooks
// propios del worker» hasta el final (etapa 6 de motor/docs/port-windows-plan.md), sólo para el motor `claude`.
//
// Lo de antes (argumentos, política de modelos, puesto, worktree, async) lo arma quien llama y lo pasa en `Corrida`; lo que
// todavía no está portado (medicion.tsv, tablero, estado de la tarea madre, relanzar por cupo con reparto, ramas que se solapan)
// entra por `Ganchos`, y sin gancho no se hace. En Windows no hay SIGTERM: el cierre ordenado entra por `senal` (un AbortSignal
// que el canal de control del lock dispara en `--parar`/`--matar`), y hace lo mismo que el trap TERM/INT del bash.
import { execFile, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { familiaDeLimite } from "../../cierre-cupo.ts";
import { archivoLimite, archivoLimiteFamilia, claudeSinLugar, familiaCortada, fraseDeVentana, leerUsoClaude, usoAlTope, USO_FRESCO_S, type AlTope } from "../../cupo-volvio.ts";
import { esLimiteDeClaude, vuelveDeClaude } from "../../limite-claude.ts";
import { argvUso, cortar, lineaInicio, lineaUso, parsearLinea } from "../../lider-arma.ts";
import { hijoEnGrupo } from "../../procesos.ts";
import { guardada, juntar, oficialDe, type Lectura, type Vista } from "../../uso.ts";
import { archivoUsoCuenta } from "../../uso-cuentas.ts";
import { leerEspera, MAX_RETOMAS, quitarEspera } from "./espera-cupo.ts";
import { agregarLinea, escribirAtomico, escribirAtomicoSync } from "../base/archivo.ts";
import { esEjecutable } from "../base/buscar.ts";
import { paraLanzar, resolverClaude } from "../../binario.ts";
import { tomar } from "../base/lock.ts";
import { arbol, inicioDe, matarArbol, vivo } from "../base/proc.ts";
import { comandoCierreCupo, comandoHook, comandoNotaCompactar, comillasShell, EVENTOS_NOTA_COMPACTAR, hookSalidaLarga, matcherShell, SALIDA_DE_ERROR_MAX, type VarianteHook } from "../hooks.ts";
import { CIERRE_TAREA, CIERRE_TURNOS, SIN_JEFE, conFrasePruebas, conJefe } from "./contrato.ts";
import { refrescarDeCorrida } from "./sesion.ts";
import { contratoActualizar } from "./auditar.ts";
import { ENV_JEFE_MAQUINA, maquinaRemotaValida, workersRemotosActivos } from "./async.ts";
import { caminoDe, configTrama, type Plataforma } from "../../rutas.ts";
import { leerApagadosTrama, sumarFragmento } from "../../apagados.ts";
import { archivoPresets, leerPresets } from "../../presets.ts";
import { apagadasPorPreset, type PresetSkills, presetsFabrica, resolverPreset } from "../../presets-tipos.ts";
import { envDeSettings, familiaAdvisor, motivoAdvisor, parValido } from "../../advisor.ts";
import { skillsClaude } from "./skills-motores.ts";
import { ajustarSkills, skillsPedidas, tipoDeDiseno } from "./skills-worker.ts";
import { leerUmbralYa } from "../../contexto.ts";
import { ventanaDe } from "../../contexto-previa.ts";
import { terminalAgentesGuardada } from "../../preferencias.ts";
import { envTerminalAgentes } from "../../terminal-agentes.ts";
import { ENV_FUERA, modoCreditos, prepararPago, reglaClaves, settingsDe, type Pago } from "./creditos-claude.ts";
import { Modelos } from "./modelos.ts";
import { baseNota, umbralesNota } from "../../modelos-tipos.ts";
import { anotarRestos, crearTemporal, encierroLector, limpiarRestos, type Restos } from "./encierro.ts";
import { avisarFalta, conDueno, valorEnv, type Env, type Pa } from "./entorno.ts";
import {
  campoJson,
  decisionDe,
  decisionEsNada,
  epochReset,
  guardarAutopsia,
  horaMinuto,
  leerCampo,
  leerSalida,
  mostrarResultado,
  sigueDe,
  statsResultado,
  textoResultado,
  transcriptDe,
  verificadoDe,
  type Solapamiento,
} from "./resultado-lanzar.ts";
import { corregirDespertar, esDespertar } from "./despertar.ts";
import { verificarBrief } from "./objetivo.ts";
import { VAR_CORRIDA, avisoBajados, avisoQuedaron, bajarDeCorrida, procesosDeCorrida, quedaronAlTerminar, avisoServicios, serviciosDeCorrida } from "./procesos-corrida.ts";
import { deltaSucios, grandesDe, limpiarBuild, rutaPorcelain, suciosDe } from "./sucios.ts";
import { commiteables } from "./rescate.ts";
import { git } from "../base/git.ts";
import { commitearCambiosDelWorker, podarRamaVaciaDeCorrida } from "./worktrees.ts";
import { codexAgotadoHasta, codexResetDicho } from "./cupo-codex.ts";
import { errorDeGrok, grokAgotadoHasta, grokSinConversacion } from "./cupo-grok.ts";
import { contratoBase, entornoOllama, claveDeModelo } from "./motores/llamada.ts";
import { arreglarJsonOllama } from "./motores/salida.ts";
import { hookPisada } from "./solapes.ts";
import { avisoSacadas, entornoDeCorrida } from "./entorno-worker.ts";
import { bajarPrioridad, conBajaPrioridad } from "./prioridad.ts";
import { avisoLimpiados, dejarVivos, limpiarScope, unidadDeCorrida } from "./limpiar-scope.ts";
import { anotarMemoria, claseDeCorrida, medirScope } from "./memoria.ts";
import type { Local } from "./motores/chequeo.ts";
import { esNvidia, esOpencode, minutosEnfriarNvidia, type Motor } from "./motores/modelos.ts";

/** Todo lo que `pa` ya decidió antes de lanzar (argumentos, política, puesto, worktree). Los nombres son los del bash. */
export interface Corrida {
  /** El proyecto como lo nombró el jefe (`$proyecto`, el que va en los «pa '<proy>' …» de los mensajes). */
  proyecto: string;
  slug: string;
  /** El id de la corrida (`AAAAMMDD-HHMMSS-pid`). */
  ts: string;
  /** El tree principal. */
  ruta: string;
  rutaTrabajo: string;
  rama: string;
  base: string;
  /** El ts de la corrida que sacó la rama (un --seguir), o "". */
  origen: string;
  /** La rama la sacó esta corrida aunque retome otra: su `.corrida` no lleva `origen` (el `.hilo` sí). */
  ramaPropia?: boolean;
  /** "" (--leer), "aca" o el número de puesto. */
  puesto: string;
  /** Segundos que esperó lugar y puesto antes de arrancar (0 o sin dato: no esperó). Lo anotan el `.hilo` y `medicion.tsv`. */
  espera?: number;
  leer: boolean;
  usaWorktree: boolean;
  /** Corrió sobre los archivos originales por no haber git del que sacar una copia: el porqué. Va en el RESULTADO. */
  sinCopia?: string;
  /** ¿Tenemos el lock del puesto? (sin él no se escribe el .ultimo: es del que está corriendo). */
  tengoLock: boolean;
  modelo: string;
  /** `--effort` que se pasa ("" = el de settings). */
  esfuerzo: string;
  /** Lo que va al .hilo si no hay effort (`ef_vacio`; default `settings`). */
  efVacio?: string;
  cuenta: string;
  /** El `env -u … CLAUDE_CONFIG_DIR=…` de la cuenta: va SÓLO en el proceso del claude. */
  cuentaEnv?: { poner?: Record<string, string>; quitar?: string[] };
  /** La tarea que se le manda (con los avisos que le sumó pa). */
  tarea: string;
  /** La tarea como la escribió el jefe (la del .hilo). */
  tareaJefe: string;
  /** `PA_ORIGEN` validado (default `jefe`). */
  lanzo: string;
  tipo?: string;
  /** `--preset` (o el heredado del `.hilo`): qué skills carga; sin él, el del tipo si hay `presets.json`. */
  preset?: string;
  /** Las skills que nombró el pedido de la corrida que se retoma (`skills=` del `.hilo`): se cargan igual en cada vuelta. */
  skills?: string[];
  /** `--advisor` pedido (sólo workers de Claude; nunca se hereda de modelos.json). */
  advisor?: string;
  fase?: string;
  tareaId?: string;
  /** La rúbrica normalizada (`RUB_NORM`). */
  rubrica?: string;
  subtarea?: string;
  titulo?: string;
  /** `--indivisible`: el motivo (sólo TS); va a la última columna de medicion.tsv. */
  indivisible?: string;
  /** El session id: el nuevo (uuid) o el que se retoma. */
  sid: string;
  resume: boolean;
  conMcp: boolean;
  /** ¿Lleva búsqueda web (WebSearch/WebFetch o la del motor)? `llevaWeb` lo decide; sin el dato, como siempre: la lleva. */
  web?: boolean;
  /** Al plan no le entra (creditos-claude.ts, «cuando-no-alcance» o «siempre»): o paga con créditos de API o no corre. */
  sinPlan?: boolean;
  /** "" = sin tope. */
  maxTurns: string;
  maxBudget: string;
  /** El test espejo ya colocado (--espejo), o "". */
  espejo?: string;
  /** --actualizar: el HEAD del tree principal sobre el que se rebasea. */
  actualizar?: { shaMain: string };
  /** `--autocompact` que se pasa ("" = la ventana nativa: no se pasa). */
  autocompact: string;
  /** La ficha del proyecto (`tablero ficha --corta`), ya calculada; "" = no va. */
  ficha?: string;
  /** ¿Modelo de poca inteligencia? (reparto --tabla < PA_CALIDAD_BAJA). */
  modeloFlojo?: boolean;
  /** Los otros writers del proyecto, ya formateados («- id (puesto k): tarea», uno por línea). */
  paralelos?: string;
  /** Los ids de los vivos anteriores que tienen archivos de este encargo (solapes.ts): van a `solapa=` del `.hilo`. */
  solapa?: string;
  /** Las líneas porcelain sucias al arrancar (vacío en un worktree). */
  baseDelta: string[];
  /** Horas de la sesión que se retoma (para el aviso del final), o null. */
  edadH?: number | null;
  /** El nombre y el id del jefe (`jefe_nombre`, `jefe_id`). */
  jefe: string;
  jefeId: string;
  /** El que corre en segundo plano (`PA_ASYNC`): deja `.listo`. */
  async: boolean;
  /** El motor que corre al worker (default `claude`). agy, codex y dsh/opencode los corre `OpcionesLanzar.ejecutar`. */
  motor?: Motor;
  /** ollama:* — el servidor local y su modelo: el MISMO claude CLI contra él (`--model <modelo local>`). */
  local?: { url: string; modelo: string };
  /** opencode: el effort pedido (su `--variant`). */
  ocEffort?: string;
  /** `locales` de modelos.json (dsh:ollama saca de ahí su url). */
  locales?: Local[] | null;
}

/** Lo que todavía vive en otras partes del port. Sin el gancho, ese paso no se hace (como si fallara en silencio, `|| true`). */
export interface Ganchos {
  /** `medir`: la fila de medicion.tsv (con el JSON previo de una corrida que se quedó sin turnos). */
  medir?: (out: string, l: Lanzamiento) => Promise<void>;
  /** `anotar_estado`: estado.tsv de la tarea madre (sólo con tarea_id). */
  anotarEstado?: (rc: number, l: Lanzamiento) => Promise<void>;
  /** `anotar_tablero`: DECISION/SIGUE/preguntas al tablero. */
  anotarTablero?: (l: Lanzamiento) => Promise<void>;
  /** `seguirSolo` (seguir-solo.ts): si quedó a medias, lanza la que sigue. true = siguió sola. */
  seguirSolo?: (rc: number, l: Lanzamiento) => Promise<boolean>;
  /** `prepararRevision` (revisor.ts): si otro modelo tiene que revisar el cambio lo deja `pendiente` y devuelve lo que lanza la revisión. */
  revisar?: (l: Lanzamiento, rc: number) => Promise<(() => void) | undefined>;
  /** Soltar el puesto y el lugar del tope global (el `exec 9>&- 6>&-`). */
  soltar?: () => Promise<void>;
  /** `enfriar_modelo`: marca ese modelo de OpenCode como enfriado en reparto (nunca rompe). `salida`: lo que dijo OpenCode
   * (si es el límite gratis de la cuenta — "Free usage limit" o el "usage limit" crudo de OpenCode — agota el grupo entero; el
   * mensaje de pa solo no alcanza: también sale por un 429 de un modelo). */
  enfriar?: (modelo: string, salida?: string) => Promise<void>;
  /** `reparto --agotar`: marca agotado el grupo de ese modelo (Codex: `codex`, de la cuenta) hasta `hasta` (ISO). Nunca rompe. */
  agotar?: (modelo: string, o?: { hasta?: string; cuenta?: string }) => Promise<void>;
  /** `-m a,b,c` con --async: tras un corte de OpenCode (97) sin trabajo hecho, cambia la corrida al siguiente de la lista (mismo id). true si cambió y hay que correr de nuevo. */
  relanzarPorFallback?: (l: Lanzamiento) => Promise<boolean>;
  /** Relanzar con otro modelo por falta de cupo (reparto): true si cambió la corrida y hay que correr de nuevo (hasta 3 veces). */
  relanzarPorCupo?: (l: Lanzamiento, intento: number) => Promise<boolean>;
  /** Las ramas sin integrar que tocan lo mismo (la cola de `linea_rama`). */
  solapamiento?: Solapamiento;
}

export interface OpcionesLanzar {
  ganchos?: Ganchos;
  /** Dispara el cierre ordenado (el trap TERM/INT): mata el árbol del claude y sale 130. */
  senal?: AbortSignal;
  /** Escuchar SIGTERM/SIGINT del proceso (default true fuera de Windows). */
  senalesProceso?: boolean;
  /** Variante de los hooks del settings (default `sh` en Linux/mac, `mjs` en Windows) y el node que corre los `.mjs`. */
  hooks?: { variante?: VarianteHook; node?: string };
  /** La espera antes del reintento por 529 (default 60 s, como el bash). */
  espera529Ms?: number;
  /** Cuánto se espera a que salga lo que el worker dejó vivo antes de avisarlo (por defecto 2000). */
  graciaProcesosMs?: number;
  /** El ejecutable de claude (default: `claude` del PATH de `pa.env`). */
  claude?: string;
  /** Vigilancia de uso al 100 % (plazos, lectura fresca y primitivas de proceso, inyectables en pruebas). */
  uso?: OpcionesUso;
  /** Cómo se corre al worker (default `correrClaude`): agy, codex y dsh/opencode lo reemplazan (otros-motores.ts). Devuelve el código. */
  ejecutar?: (l: Lanzamiento, o: { alArrancar: (pid: number) => void }) => Promise<number>;
}

/** Opciones de la vigilancia del 100 % de uso de Claude (defaults pensados para producción; las pruebas inyectan tiempos y primitivas). */
export interface OpcionesUso {
  /** Cada cuántos ms se revisa el uso (default: `PA_USO_MIRAR_S * 1000` o 30 s). */
  mirarMs?: number;
  /** Plazo tras el primer SIGTERM antes de repetir el corte al árbol (default: 5 s). */
  graciaTermMs?: number;
  /** Plazo tras el segundo corte antes de terminar el árbol con SIGKILL (default: 5 s). */
  graciaKillMs?: number;
  /** Mínimo (s) entre dos consultas de lectura fresca cuando falla (default: 120 s; entre las que salen bien, 90 s). */
  reintentoUsoS?: number;
  /** Tope (ms) de la consulta `get_usage` (default: 20 s). */
  timeoutPedirMs?: number;
  /** Cómo pedir una lectura fresca del uso (default: `pedirUsoClaude`). `null` si no se pudo leer. */
  pedir?: (senal: AbortSignal) => Promise<Lectura | null>;
  /** Primitivas de proceso (inyectables para pruebas de Windows y de PIDs reciclados). */
  inicioDe?: (pid: number) => string | undefined;
  vivo?: (pid: number, inicio?: string) => boolean;
  arbol?: (pid: number) => number[];
  senal?: (pid: number, s: NodeJS.Signals) => void;
  matarArbol?: (pid: number, s: NodeJS.Signals) => void;
  /** Hora actual en epoch s (inyectable). */
  ahoraS?: () => number;
}

/** El estado vivo de una corrida mientras se lanza: lo que en el bash son variables globales. */
export interface Lanzamiento {
  pa: Pa;
  c: Corrida;
  dir: string;
  out: string;
  err: string;
  run: string;
  hb: string;
  sfile: string;
  ult: string;
  transcript: string;
  settings: string;
  contrato: string;
  nombreWorker: string;
  args: string[];
  /** El env de más para el claude (PA_RECORTE, PA_MAX_TURNS, PA_CIERRE). */
  envClaude: Env;
  inicio: number;
  /** El pid del claude mientras corre. */
  hijo: number | null;
  /** El JSON de la corrida que se quedó sin turnos (lo suma `medir`). */
  jsonPrevio: string;
  eventoInicio: boolean;
  /** Cortó por cupo del plan (Codex): `medir` no lo cuenta como fallo del modelo (la fila queda sin `is_error`). */
  cupoCorte?: boolean;
  /** Terminó por un límite de uso aunque nadie la haya podido seguir (salidas 76 y 97): columna `corte` de medicion.tsv. */
  finPorCupo?: boolean;
  /** Sale cortada pero sigue sola a su hora: queda su `<id>.cupo` (espera-cupo.ts). */
  esperaCupo?: boolean;
  /** El auto-cierre de Grok: la sesión que se quedó sin turnos, que se retoma con el pedido corto (los otros motores no lo tienen). */
  cierre?: { sid: string };
  /** Los modelos que se cortaron por cupo antes del último (la corrida siguió con otro, o con el mismo al volver). */
  cortes?: string[];
  /** La detuvo `pa` porque el uso guardado marca esa ventana al 100 %: es un corte por cupo (`relanzarPorCupo`). */
  topeUso?: AlTope;
  /** La llamada en curso o la última la pagaron los créditos de API, no el plan (creditos-claude.ts). */
  pagoApi?: boolean;
  /** Lo que costó en créditos, sumando las llamadas de la corrida. */
  pagadoUsd?: number;
  /** No se lanzó: al plan no le entraba y con créditos no se pudo. */
  sinPago?: boolean;
  /** Bajaron la corrida (TERM, --matar): la espera de cupo de `relanzarPorCupo` no sigue. */
  matado?: boolean;
  /** La tarea sin la nota de «ya está empezada» (continuar.ts), para no apilar notas si se corta otra vez. */
  tareaEntera?: string;
  /** Por qué Qwen 4 no levantó ya admitido (lo pone `ejecutarOtro`; `relanzarPorCupo` pasa la corrida a Claude). */
  qwen4Caido?: string;
  /** Ya se relanzó con Claude por Qwen 4: no se repite en la misma corrida. */
  qwen4Relanzado?: boolean;
  /** El entorno ya filtrado para el motor de ahora (`entornoBase`). */
  entorno?: { motor: string; env: Env };
  /** La carpeta temporal propia de un lector encerrado (encierro.ts): se borra al terminar. */
  temporal?: string;
  /** Lo que ya estaba en el `.git` antes de encerrar al lector: lo demás que deje el encierro se borra al terminar. */
  restos?: Restos | null;
  /** El último claude salió dentro de su scope `pa-corrida-<id>.scope` (correrClaude): sólo entonces se limpia al terminar. */
  conScope?: boolean;
}

// ---------------------------------------------------------------- rutas y nombres

/** `suf_puesto`: "" para el puesto 1 (o vacío), `@k` para el resto. */
export const sufPuesto = (p: string) => (!p || p === "1" ? "" : `@${p}`);

/** `escapar`: la carpeta de proyecto de claude para una ruta (todo lo que no es alfanumérico, `-`). */
export const escapar = (s: string) => s.replace(/[^A-Za-z0-9]/g, "-");

/** La carpeta de proyectos de claude (`PA_PROJ`, o `projects` dentro de `CLAUDE_CONFIG_DIR`, o `~/.claude/projects`). */
export const carpetaProyectos = (pa: Pa) => pa.env.PA_PROJ || path.join(configClaudeDe(pa), "projects");

/** `limite_de`: el archivo del límite de sesión de una cuenta. */
export function limiteDe(pa: Pa, cuenta: string): string {
  return archivoLimite(pa.state, cuenta);
}

/** El `.running` y el `.heartbeat` de la corrida (el de un --leer es por corrida; el de un writer, por puesto). */
export function rastroDe(pa: Pa, c: Pick<Corrida, "slug" | "ts" | "leer" | "puesto">): { run: string; hb: string } {
  const base = c.leer ? path.join(pa.state, `${c.slug}.leer-${c.ts}`) : path.join(pa.state, `${c.slug}${sufPuesto(c.puesto)}`);
  return { run: `${base}.running`, hb: `${base}.heartbeat` };
}

// ---------------------------------------------------------------- settings del worker

/** La carpeta de configuración de Claude que ve el worker: la de la cuenta (`CLAUDE_CONFIG_DIR`) o `~/.claude`. */
export function configClaudeDe(pa: Pa, c?: Pick<Corrida, "cuentaEnv">): string {
  const puesta = c?.cuentaEnv?.poner?.CLAUDE_CONFIG_DIR;
  if (puesta) return puesta;
  const quitada = (c?.cuentaEnv?.quitar ?? []).some((k) => (pa.plat === "win32" ? k.toUpperCase() === "CLAUDE_CONFIG_DIR" : k === "CLAUDE_CONFIG_DIR"));
  const heredada = quitada ? undefined : valorEnv(pa.env, "CLAUDE_CONFIG_DIR", pa.plat);
  return heredada || caminoDe(pa.plat).join(pa.home, ".claude");
}

/**
 * ¿El `settings.json` del usuario ya registra el `destructive-guard`? (el instalador de Trama lo deja ahí). Si está, el nuestro
 * sobra: los dos hooks corren en cada llamada a Bash y el guard decide dos veces lo mismo. Se queda el del usuario (es el mismo
 * guard: el de `~/.claude/hooks` es un enlace al del motor) y el nuestro se registra sólo cuando el usuario no tiene ninguno:
 * el guard nunca deja de estar.
 */
export function guardEnSettings(configClaude: string): boolean {
  try {
    const j = JSON.parse(readFileSync(path.join(configClaude, "settings.json"), "utf8")) as { hooks?: { PreToolUse?: unknown } };
    const grupos = Array.isArray(j.hooks?.PreToolUse) ? j.hooks.PreToolUse : [];
    return grupos.some((g) => {
      const hs = g && typeof g === "object" && Array.isArray((g as { hooks?: unknown }).hooks) ? ((g as { hooks: unknown[] }).hooks as unknown[]) : [];
      return hs.some((h) => typeof (h as { command?: unknown })?.command === "string" && /destructive-guard\.(sh|mjs)/.test((h as { command: string }).command));
    });
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------- preset de skills

/** El preset de la corrida: el pedido, o el del tipo si hay `presets.json`. null: ni uno ni otro (o el pedido no existe). */
export function presetDe(pa: Pa, o: { preset?: string; tipo?: string; leer?: boolean }): { nombre: string; preset: PresetSkills } | null {
  const dir = configTrama(pa.env, pa.home, pa.plat);
  if (!o.preset && !existsSync(archivoPresets(dir))) return null;
  return resolverPreset(leerPresets(dir), { preset: o.preset, tipo: o.tipo?.toLowerCase().replace("diseño", "diseno"), leer: o.leer });
}

/** ¿Lo corre Claude Code (también contra un modelo local)? Los otros motores no usan este `--settings`. */
const conClaude = (c: Pick<Corrida, "motor">) => !c.motor || c.motor === "claude" || c.motor === "ollama";

/** El JSON de `--settings` del worker: latido, guardia, cierre por cupo, nota-compactar, el plugin caveman apagado y el deny del espejo. */
export function settingsWorker(
  pa: Pa,
  o: {
    hb: string;
    leer: boolean;
    espejo?: string;
    variante?: VarianteHook;
    node?: string;
    configClaude?: string;
    modelo?: string;
    autocompact?: string;
    local?: boolean;
    umbralNota?: number | null;
    umbralTareaNota?: number | null;
    preset?: string;
    tipo?: string;
    /** Donde corre el worker de Claude: un lector va encerrado ahí (encierro.ts). Sin el dato, no. */
    cwd?: string;
  },
): string {
  const variante = o.variante ?? (pa.plat === "win32" ? "mjs" : "sh");
  const cam = caminoDe(pa.plat);
  const hooks = pa.hooks ?? cam.join(cam.dirname(pa.bin), "hooks");
  // sin latido no hay `colgado`, y sin la guardia el worker corre sin freno: que se vea (stderr), nunca callado
  if (pa.motor ? !pa.motor.hooksOk : !existsSync(cam.join(hooks, `latido.${variante}`))) avisarFalta(pa, "los hooks del worker (latido, destructive-guard)", hooks);
  const opc = { node: o.node, plataforma: pa.plat === "win32" ? ("win32" as const) : ("linux" as const) };
  const guard = comandoHook("destructive-guard", variante, hooks, opc);
  const latido = comandoHook("latido", variante, hooks, opc);
  const hb = comillasShell(pa.plat === "win32" ? o.hb.replace(/\\/g, "/") : o.hb, opc.plataforma);
  const modo = o.leer ? " leer" : "";
  // Cierre por cupo (motor/hooks/cierre-cupo.mjs): le avisa al worker, una vez por ventana, que cierre. Sin el archivo no se registra.
  const cierreCupo = existsSync(cam.join(hooks, "cierre-cupo.mjs")) ? [{ hooks: [{ type: "command", command: comandoCierreCupo(hooks, opc), timeout: 10 }] }] : [];
  const filtroInyecciones = existsSync(cam.join(hooks, "filtro-inyecciones.mjs")) ? [{
    matcher: `WebFetch|WebSearch|Read|${matcherShell(pa.plat)}|mcp__.*`,
    hooks: [{ type: "command", command: comandoHook("filtro-inyecciones", "mjs", hooks, opc), timeout: 10 }],
  }] : [];
  // Nota antes de compactar (motor/hooks/nota-compactar.mjs): pide la nota al llegar al umbral configurado y la devuelve tras compactar.
  // Sólo para el `claude` oficial (no Ollama) y si `nota_compactar` en modelos.json está prendida (default: true).
  const mod = new Modelos(pa.env, pa.io, pa.home, pa.plat);
  const conNota = !o.local && existsSync(cam.join(hooks, "nota-compactar.mjs")) && mod.notaCompactar();
  let umbralNota: number | null = null;
  let umbralTareaNota: number | null = null;
  let baseNotaTokens: number | null = null;
  if (conNota) {
    if (typeof o.umbralNota === "number" && Number.isFinite(o.umbralNota) && o.umbralNota > 0) {
      umbralNota = Math.round(o.umbralNota);
      umbralTareaNota = typeof o.umbralTareaNota === "number" && Number.isFinite(o.umbralTareaNota) && o.umbralTareaNota > 0 ? Math.round(o.umbralTareaNota) : null;
    } else if (o.autocompact || o.modelo) {
      // Sin tope de Trama manda el `autoCompactWindow` del settings de Claude Code (igual que el líder, `leerUmbralYa`): si no, el
      // umbral salía de la ventana entera y Claude Code compactaba antes de que se pidiera la nota.
      const tope = o.autocompact && /^[0-9]+$/.test(o.autocompact)
        ? Number(o.autocompact)
        : !o.autocompact && !o.local ? leerUmbralYa(o.configClaude ?? configClaudeDe(pa)) : null;
      const ventana = o.modelo ? ventanaDe(o.modelo) : tope ?? 200_000;
      const u = umbralesNota({
        tope,
        ventana,
        pct: mod.notaCompactarPct(),
        tareaPct: mod.notaCompactarTareaPct(),
      });
      umbralNota = u.fuerte;
      umbralTareaNota = u.suave;
      baseNotaTokens = baseNota({ tope, ventana });
    }
  }
  const cmdNota = conNota ? comandoNotaCompactar(hooks, { ...opc, umbral: umbralNota, umbralTarea: umbralTareaNota, base: baseNotaTokens, deTrama: true }) : "";
  const porEventoNota: Record<string, Record<string, unknown>[]> = {};
  if (conNota) {
    for (const e of EVENTOS_NOTA_COMPACTAR) {
      const matcher = "matcher" in e ? { matcher: e.matcher } : {};
      (porEventoNota[e.evento] ??= []).push({ ...matcher, hooks: [{ type: "command", command: cmdNota, timeout: 10 }] });
    }
  }
  // claves.env, para todo worker de Claude, pague o no con créditos. Cubre: Read, Grep, Glob y los comandos que Claude Code reconoce (esta
  // regla), y lo que la guardia ve nombrado en la terminal. No cubre: un programa que arme la ruta o la abra por su cuenta. No es un
  // aislamiento: un worker que escribe corre como la persona. Sólo la terminal de un lector en Linux la tiene tapada de verdad (encierro.ts).
  const deny = [reglaClaves(pa.env, pa.plat), ...(o.espejo ? denyEspejo(o.espejo, pa.home, pa.plat) : [])];
  // La guardia del usuario y la nuestra no se registran las dos: si él ya tiene una, el guard corre una vez por Bash.
  const guardOtro = guardEnSettings(o.configClaude ?? configClaudeDe(pa));
  const s: Record<string, unknown> = {
    crossSessionInbound: "accept",
    claudeMdExcludes: [pa.plat === "win32" ? path.win32.join(pa.home, "CLAUDE.md") : `${pa.home}/CLAUDE.md`],
    enabledPlugins: { "caveman@caveman": false },
    // Claude Code pide firmar los commits y la guardia frena esa firma: un turno perdido por commit. Vacío es sin firma; `false` a secas
    // lo rechazan las versiones viejas.
    attribution: { commit: "", pr: "", sessionUrl: false },
    hooks: {
      PreToolUse: [
        ...(guardOtro ? [] : [{ matcher: matcherShell(pa.plat), hooks: [{ type: "command", command: guard }] }]),
        // Si la guardia se cuelga o se cae, el comando no corre: sin `onFailure` (Claude Code 2.1.295) un hook que falla o vence deja pasar.
        { hooks: [{ type: "command", command: `${latido} ${hb} pre${modo}`, timeout: 20, onFailure: "block" }] },
      ],
      PostToolUse: [
        { hooks: [{ type: "command", command: `${latido} ${hb} post` }] },
        ...filtroInyecciones,
        ...hookSalidaLarga(hooks, matcherShell(pa.plat), opc),
        ...(o.leer ? [] : hookPisada(pa, hooks, hb, opc)),
        ...cierreCupo,
        ...(porEventoNota.PostToolUse ?? []),
      ],
      UserPromptSubmit: [...cierreCupo, ...(porEventoNota.UserPromptSubmit ?? [])],
      ...(porEventoNota.PreCompact ? { PreCompact: porEventoNota.PreCompact } : {}),
      ...(porEventoNota.SessionStart ? { SessionStart: porEventoNota.SessionStart } : {}),
    },
  };
  s.permissions = { deny };
  // Los comandos embebidos de una skill (!`…`) los corre Claude Code al cargarla, sin pasar por ningún hook: el candado de sólo lectura no
  // los ve. En un lector no corren.
  if (o.leer) s.disableSkillShellExecution = true;
  // Y lo que corre su terminal no puede escribir ni leer claves, aunque un comando disfrazado pase la lista (encierro.ts).
  const encierro = o.leer && o.cwd ? encierroLector(pa, { cwd: o.cwd, configClaude: o.configClaude ?? configClaudeDe(pa) }) : null;
  if (encierro) s.sandbox = encierro;
  // El apagado global de Trama (apagados.ts): skills, MCP, herramientas y memoria que ningún worker carga. Ilegible o sin archivo: nada.
  try {
    const f = path.join(configTrama(pa.env, pa.home, pa.plat), "apagados-claude.json");
    if (existsSync(f)) sumarFragmento(s, JSON.parse(readFileSync(f, "utf8")));
  } catch {
    /* como si no hubiera */
  }
  // El preset de ESTE worker: apaga skills encima del apagado global, sin tocar `apagados-claude.json`.
  const preset = presetDe(pa, o)?.preset;
  if (preset && preset.modo !== "todo") {
    const globales = leerApagadosTrama(configTrama(pa.env, pa.home, pa.plat)).skills;
    const apagadas = apagadasPorPreset(skillsClaude(o.configClaude ?? configClaudeDe(pa)).skills, preset, globales);
    if (apagadas.length) s.skillOverrides = { ...(s.skillOverrides as object | undefined), ...Object.fromEntries(apagadas.map((n) => [n, "off"])) };
  }
  return JSON.stringify(s);
}

// ---------------------------------------------------------------- contrato

/** `lecciones_bloque`: las últimas 12 líneas de lecciones.md (tope 1500 caracteres), con su encabezado; "" si no hay. */
export function leccionesBloque(dir: string): string {
  const f = path.join(dir, "lecciones.md");
  let txt: string;
  try {
    if (!statSync(f).size) return "";
    txt = readFileSync(f, "utf8");
  } catch {
    return "";
  }
  const ls = txt.split("\n");
  if (ls[ls.length - 1] === "") ls.pop();
  let t = ls.slice(-12).join("\n").replace(/\n+$/, "");
  const cs = Array.from(t);
  if (cs.length > 1500) {
    t = cs.slice(-1500).join("");
    const i = t.indexOf("\n");
    if (i >= 0) t = t.slice(i + 1);
  }
  if (!t) return "";
  return `\nLecciones de corridas anteriores en este proyecto (no repitas esos errores):\n${t}`;
}

const TXT_FLOJO =
  'Trabajá en pasos chicos: un cambio por vez, corré la verificación después de CADA cambio y commiteá cuando pase antes de seguir con el próximo. Si algo falla, arreglalo antes de tocar otra cosa. Quedate en los archivos de la tarea: nada de refactors ni de "ya que estoy". Si la tarea es más grande de lo que pinta, hacé la parte que cierra, commiteala y decí en DECISION cómo partir el resto.';
/** El contrato de `--leer` menciona las herramientas que tiene cada motor. */
const txtLeer = (motor: string): string => {
  if (motor === "codex") {
    return "Modo LECTURA: podés leer archivos y correr comandos de lectura. No escribís nada. Para buscar en internet usá web_search. Si una herramienta te bloquea el acceso, decilo en DECISION. Sólo afirmá lo que pudiste comprobar.";
  }
  if (motor === "grok")
    return "Modo LECTURA: no escribís nada. El sandbox de Grok deja el disco en sólo lectura y la terminal sin red, y sólo corre comandos que leen (ls, cat, head, tail, wc, sort, git log/diff/show/status, find…). Para buscar en los archivos usá la herramienta grep y no rg en la terminal. Para internet, web_search y web_fetch. Si algo te lo bloquea, decilo en DECISION: no afirmes que leíste o comprobaste lo que no pudiste abrir.";
  const agy = motor === "agy";
  const terminal = agy ? "run_command" : "Bash";
  const web = agy ? "search_web y read_url_content" : "WebSearch y WebFetch";
  return (
    `Modo LECTURA: no escribís nada. ${terminal} corre SOLO comandos que leen: git de lectura (log, diff, show, status, grep, ls-files, blame, branch --list…), wc, cat, head, tail, cut, sort, uniq, grep, rg, jq, ls, du, stat, find, awk y sed -n, unidos con |, &&, || o ;. Nada de redirecciones a archivos, $(...), variables, find -exec, sed -i ni scripts: un hook bloquea todo lo demás. ` +
    `Para buscar en internet tenés ${web}. ` +
    "Si una herramienta te la bloquea un hook, decilo en DECISION: no afirmes que abriste, leíste o comprobaste lo que no pudiste abrir (nada de «URLs comprobadas» sin haberlas leído)."
  );
};
const TXT_PRO =
  "Modo ahorro (la suscripción es chica): leé SOLO lo que la tarea necesita; si te dieron rutas, empezá por ahí y no recorras el repo. Buscá con Grep/Glob antes de abrir archivos enteros, y leé rangos (offset/limit) en archivos largos. Filtrá la salida de los comandos (`| tail -n 40`, `| grep -E 'FAIL|error'`): todo lo que entra al contexto se vuelve a pagar en cada turno. Verificá con el test más acotado que pruebe tu cambio, no la suite entera, salvo que la tarea lo pida. No lances subagentes. Si la tarea resulta mucho más grande de lo que pinta, hacé la parte que cierra, commiteala y decí en DECISION cómo partir el resto.";

/** Las skills de diseño que un worker de frontend o diseño carga al empezar, si están instaladas (la misma lista que `motor/bin/pa`). */
export const SKILLS_DISENO = ["frontend-design:frontend-design", "ui-ux-pro-max", "taste-skill"];

/** Lo que hay en `~/.claude/settings.json` (`enabledPlugins`) y en `plugins/installed_plugins.json` (`plugins`). */
interface PluginsClaude {
  enabledPlugins?: Record<string, unknown>;
  plugins?: Record<string, { installPath?: string }[]>;
}

/** Un JSON de `~/.claude`; si falta o está roto, null. */
function leerJsonClaude<T>(f: string): T | null {
  try {
    return JSON.parse(readFileSync(f, "utf8")) as T;
  } catch {
    return null;
  }
}

/** Las de `SKILLS_DISENO` que están instaladas: `nombre` con su `SKILL.md` en `~/.claude/skills`, o `plugin:skill` con el plugin habilitado (`enabledPlugins`, true) y `skills/<skill>/SKILL.md` en su installPath. */
export function skillsDisenoInstaladas(home: string, claude: string = path.join(home, ".claude")): string[] {
  const habilitados = leerJsonClaude<PluginsClaude>(path.join(claude, "settings.json"))?.enabledPlugins ?? {};
  const instalados = leerJsonClaude<PluginsClaude>(path.join(claude, "plugins", "installed_plugins.json"))?.plugins ?? {};
  return SKILLS_DISENO.filter((s) => {
    if (!s.includes(":")) return existsSync(path.join(claude, "skills", s, "SKILL.md"));
    const [plugin, skill] = s.split(":");
    return Object.keys(habilitados).some(
      (k) => habilitados[k] === true && k.split("@")[0] === plugin && (instalados[k] ?? []).some((e) => !!e.installPath && existsSync(path.join(e.installPath, "skills", skill!, "SKILL.md"))),
    );
  });
}

/** La línea del contrato que obliga a cargar esas skills al empezar ("" si no hay ninguna). */
export function lineaSkillsDiseno(instaladas: string[]): string {
  if (!instaladas.length) return "";
  return `Al empezar, antes de tocar nada, cargá con la herramienta Skill estas skills de diseño, que están instaladas en esta máquina: ${instaladas.join(", ")}. Son parte del trabajo de interfaz, no opcionales.`;
}

/**
 * Lo que el worker no puede leer ni nombrar de la carpeta del espejo (`--espejo`): `Read(//ruta/**)` (la doble barra es «absoluta» en las
 * reglas de Claude Code) y la ruta suelta en Bash. En Windows la ruta se escribe con `/` y la unidad en minúscula (`//c/Users/...`: así
 * Claude Code normaliza las rutas de Windows antes de comparar), se cubren las dos barras y el worker tiene también PowerShell.
 */
export function denyEspejo(espejo: string, home: string, plat: Plataforma): string[] {
  const cam = caminoDe(plat);
  const d = cam.dirname(espejo);
  if (plat !== "win32") {
    const r = `~${d.startsWith(home) ? d.slice(home.length) : d}`;
    return [`Read(/${d}/**)`, `Bash(*${d}*)`, `Bash(*${r}*)`];
  }
  const barras = d.replace(/\\/g, "/");
  const posix = barras.replace(/^([A-Za-z]):/, (_m, l: string) => `/${l.toLowerCase()}`);
  const h = home.replace(/\\/g, "/");
  const r = `~${barras.toLowerCase().startsWith(h.toLowerCase()) ? barras.slice(h.length) : barras}`;
  const nombres = [...new Set([d, barras, r])];
  return [`Read(/${posix}/**)`, ...nombres.flatMap((n) => [`Bash(*${n}*)`, `PowerShell(*${n}*)`])];
}

/** El bloque del proyecto en el mapa de interconexiones (`mapa_proy`; PA_MAPA_DIR sólo para los tests). */
export const mapaDe = (pa: Pa, slug: string) => caminoDe(pa.plat).join(pa.env.PA_MAPA_DIR || caminoDe(pa.plat).join(configTrama(pa.env, pa.home, pa.plat), "mapa"), `${slug}.md`);

/**
 * El texto de `--append-system-prompt` de un worker (el system prompt): lo ESTABLE, idéntico byte a byte entre corridas del
 * mismo plan, para que el caché del prompt se reutilice (si cambia una letra, se vuelve a pagar todo el prefijo). Lo que
 * cambia en cada corrida (el jefe, el worktree, las lecciones, los otros writers, el mapa) va al final del prompt: `bloqueVariable`.
 */
export function contratoClaude(pa: Pa, c: Corrida): string {
  const motor = c.motor ?? "claude";
  // Git Bash sólo lo puede haber elegido un worker de claude; los demás motores en Windows corren en PowerShell.
  const powershell = (motor !== "claude" && motor !== "ollama") || terminalAgentesGuardada() === "powershell";
  let k = conFrasePruebas(contratoBase(motor), { plat: pa.plat, guardia: !!rutaGuardia(pa), powershell });
  k = conDueno(k, pa.env, pa.home).replace(/\n+$/, "");
  if (!c.leer && c.modeloFlojo) k += `\n${TXT_FLOJO}`;
  // Un worker de frontend o diseño carga las skills de diseño instaladas al empezar (la herramienta Skill sólo existe en claude).
  if (!c.leer && (c.motor ?? "claude") === "claude" && (c.tipo === "frontend" || c.tipo === "diseno")) {
    const linea = lineaSkillsDiseno(skillsDisenoInstaladas(pa.home, configClaudeDe(pa)));
    if (linea) k += `\n${linea}`;
  }
  if (c.leer) k += `\n${txtLeer(c.motor ?? "claude")}`;
  if (pa.plan === "pro") k += `\n${TXT_PRO}`;
  return k;
}

/** El aviso de que el worker está en su propio worktree (con su rama): lo que cambia en cada corrida. */
export const avisoWorktree = (c: Pick<Corrida, "rama" | "rutaTrabajo">): string =>
  `Estás en la rama ${c.rama} de un worktree propio (${c.rutaTrabajo}), sacada del HEAD del tree principal del proyecto. Commiteá ahí, archivo por archivo. No cambies de rama, no mergees, no toques el tree principal: integra el jefe.`;

/** El tope de pasos dicho de entrada, para los motores a los que no se les puede avisar en el medio. */
export const avisoTope = (tope: number, leer = false): string =>
  `Tenés un tope de ${tope} pasos (cada comando, edición o búsqueda es uno) y al pasarlo la corrida se corta sin resultado. Cerca del paso ${Math.floor((tope * 8 + 9) / 10)} no empieces nada nuevo: ${leer ? "cerrá la búsqueda" : "cerrá, commiteá"} y escribí el RESULTADO con lo que haya.`;

/**
 * El bloque que cambia en cada corrida: el jefe (o la falta de él), las lecciones del proyecto, el worktree, el mapa y los
 * otros writers. Va al FINAL del prompt (`-p`), no en el system prompt: así el prefijo que se cachea es siempre el mismo.
 */
export function bloqueVariable(pa: Pa, c: Corrida): string {
  const p: string[] = [];
  // El jefe (o la falta de él): cambia de una sesión a otra.
  if ((c.motor ?? "claude") === "claude" || c.motor === "ollama") p.push(c.jefe ? conJefe(c.jefe) : SIN_JEFE);
  // Las lecciones del proyecto (las últimas 12): cambian cuando alguien anota una.
  if (!c.leer) {
    const l = leccionesBloque(path.join(pa.state, c.slug));
    if (l) p.push(l.trim());
  }
  // Codex, dsh y opencode no tienen un hook que avise a mitad de la corrida: el tope va dicho de entrada (los demás reciben el aviso al 80 %).
  if ((c.motor === "codex" || c.motor === "grok" || c.motor === "dsh") && Number(c.maxTurns) > 0) p.push(avisoTope(Number(c.maxTurns), c.leer));
  // El worktree (o la rama que hay que rebasear).
  if (c.actualizar) p.push(contratoActualizar(c.rama, c.rutaTrabajo, c.actualizar.shaMain).trim());
  else if (c.usaWorktree) p.push(avisoWorktree(c));
  // El mapa de interconexiones del proyecto.
  const mapa = mapaDe(pa, c.slug);
  if (!c.leer && !c.actualizar && existsSync(mapa) && statSync(mapa).isFile()) {
    p.push(
      `Si tu cambio modificó lo que este proyecto expone, consume o escribe para OTROS proyectos (CLIs, puertos, archivos compartidos, units), actualizá su bloque del mapa en ${mapa} y poné la fecha de hoy en su \`verificado:\`. Sólo ese archivo: no abras el índice general del mapa (es generado) ni los bloques de otros proyectos. Si no cambió nada de eso, no lo toques.`,
    );
  }
  // Los otros writers del proyecto.
  const paralelos = (c.paralelos ?? "").replace(/\n+$/, "");
  if (!c.leer && paralelos) {
    p.push(
      `En este mismo proyecto están corriendo AHORA otros workers, cada uno en su worktree y su rama:\n${paralelos}\nComparten con vos el target de cargo, node_modules/.venv y lo que corra en la máquina (puertos, bases locales). No mates procesos que no lanzaste vos. Un puerto ocupado o un "Blocking waiting for file lock" de cargo puede ser el otro: esperá y reintentá, no lo 'arregles'. No instales ni saques dependencias (un hook lo bloquea): si hace falta, decilo en DECISION. No coordines con ellos ni toques sus ramas: si tocan lo mismo, se resuelve al integrar.`,
    );
  }
  return p.join("\n");
}

/** El nombre con el que el jefe le escribe al worker: `pa/<slug>`, `pa/<slug>@k`, `pa/<slug>@aca`. */
export const nombreWorker = (c: Pick<Corrida, "slug" | "leer" | "puesto">) => `pa/${c.slug}${c.leer ? "" : sufPuesto(c.puesto)}`;

/**
 * Sin MCP: `--strict-mcp-config` con una config vacía. Apagado por defecto, también en los escritores (un worker con Notion o
 * Gmail podría mandar un mail o editar una página): `--mcp` se lo devuelve. Apagado también apaga los conectores de claude.ai
 * (Notion, Gmail, Google Docs): con `--strict-mcp-config` no entra ninguna herramienta `mcp__`.
 */
// Sin MCP tampoco va Claude en Chrome: se prende aparte, desde la configuración del usuario, y pesa en el primer turno.
const mcpApagado = ["--strict-mcp-config", "--mcp-config", '{"mcpServers":{}}', "--no-chrome"];
const sinMcp = (c: Pick<Corrida, "conMcp">) => !c.conMcp;

/** Las únicas herramientas de un `--leer`: leer, git de lectura por Bash y buscar en internet (WebSearch/WebFetch no escriben archivos). */
export const HERRAMIENTAS_LEER = "Read,Grep,Glob,Bash,ToolSearch,SendMessage,WebSearch,WebFetch";
/**
 * Las de un `--leer` según la plataforma. En Windows la shell de Claude Code es `PowerShell` (terminal por defecto, `terminal-agentes.ts`;
 * sin Git para Windows ni existe `Bash`): sin ella el lector no podría correr ni el `git` de lectura. No abre nada: el latido le aplica a
 * `PowerShell` la misma lista de git de lectura que a `Bash` (`latido.mjs`, `esShell`). En Linux no cambia.
 */
export const herramientasLeer = (plat: Plataforma): string => (plat === "win32" ? HERRAMIENTAS_LEER.replace(",Bash,", ",Bash,PowerShell,") : HERRAMIENTAS_LEER);

/**
 * ¿Este worker usa las skills? Entonces no se le apagan los comandos. Con preset pedido: sí, salvo uno que no carga ninguna
 * (`solo` vacío, como `minimo`). Sin preset pedido: frontend y diseño, que las cargan con la herramienta Skill. Y siempre que el pedido
 * nombre una (`skillsPedidas`). Cuáles carga lo decide `skills-worker.ts`.
 */
export function usaSkills(c: Pick<Corrida, "tipo" | "preset"> & Partial<Pick<Corrida, "skills" | "tarea" | "tareaJefe" | "rutaTrabajo" | "cuentaEnv">>, pa?: Pa): boolean {
  return (pa !== undefined && skillsPedidas(configClaudeDe(pa, c), c).length > 0) || usaSkillsPorTipo(c, pa);
}

/** Lo mismo sin mirar las nombradas: ¿las lleva por su tipo o su preset? */
export function usaSkillsPorTipo(c: Pick<Corrida, "tipo" | "preset">, pa?: Pa): boolean {
  if (!c.preset) return tipoDeDiseno(c.tipo);
  const p = (pa ? leerPresets(configTrama(pa.env, pa.home, pa.plat)) : presetsFabrica()).presets[c.preset];
  return !(p?.modo === "solo" && !p.skills.length);
}

/** El `--advisor` de la corrida: sólo el pedido, para un Claude de verdad, con un par que `claude` acepta y sin nada que lo apague. */
export function advisorDe(pa: Pa, c: Pick<Corrida, "advisor" | "motor" | "local" | "modelo" | "cuentaEnv">): string {
  if (!c.advisor || (c.motor ?? "claude") !== "claude" || c.local || !parValido(familiaAdvisor(c.modelo), c.advisor)) return "";
  let settings = "";
  try {
    settings = readFileSync(path.join(configClaudeDe(pa, c), "settings.json"), "utf8");
  } catch {
    /* sin settings.json: sólo el entorno */
  }
  return motivoAdvisor({ ...pa.env, ...envDeSettings(settings) }) ? "" : c.advisor;
}

/**
 * Herramientas de claude que un worker escritor no usa: se apagan con `--disallowedTools` porque cada definición pesa en el
 * primer turno (medido con haiku y los mismos args: 20531 tokens de cache_creation con sólo `Agent` apagado, 9740 con esta lista).
 * Salen: subagentes y workflows (Agent, Workflow), tareas programadas (Cron*, ScheduleWakeup, RemoteTrigger), worktrees
 * (EnterWorktree/ExitWorktree: pa ya le da el suyo), notebooks, DesignSync, ReportFindings, TodoWrite y ListAgents (0 usos en
 * más de mil transcripts de workers: el nombre del jefe ya va en el prompt). Quedan Bash, Read, Edit, Write, ToolSearch,
 * SendMessage, Monitor, TaskStop, WebFetch y WebSearch: los transcripts de workers los usan. `Skill` no se baja nunca: sin skills (`--disable-slash-commands`) ya no existe, y frontend/diseño
 * la necesitan.
 */
export const HERRAMIENTAS_APAGADAS = [
  "Agent",
  "Workflow",
  "CronCreate",
  "CronDelete",
  "CronList",
  "ScheduleWakeup",
  "RemoteTrigger",
  "EnterWorktree",
  "ExitWorktree",
  "NotebookEdit",
  "DesignSync",
  "ReportFindings",
  "TodoWrite",
  "ListAgents",
].join(",");

/** Las herramientas web de Claude: un escritor que no las necesita va sin ellas (`Corrida.web === false`). La red de la terminal no cambia. */
export const HERRAMIENTAS_WEB = ["WebFetch", "WebSearch"];
const apagadasDe = (c: Pick<Corrida, "web">): string => (c.web === false ? [HERRAMIENTAS_APAGADAS, ...HERRAMIENTAS_WEB].join(",") : HERRAMIENTAS_APAGADAS);

/** Una dirección web en el pedido (`https://…`, `www.…`); las de esta máquina no cuentan. */
const DIRECCION_WEB = /\bhttps?:\/\/(?!localhost\b|127\.|0\.0\.0\.0|\[::1\])[^\s/]+|\bwww\.[a-z0-9-]+\.[a-z]{2,}/i;

/** ¿Esta corrida lleva búsqueda web? Con `--web`, si sólo lee (`--leer`, tipo lectura: su contrato le dice que busque) o si el pedido nombra una dirección web. */
export const llevaWeb = (o: { web?: boolean; leer?: boolean; tipo?: string; tarea: string }): boolean =>
  Boolean(o.web) || Boolean(o.leer) || o.tipo === "lectura" || DIRECCION_WEB.test(o.tarea);

/** El prompt de la corrida: la tarea, la ficha del proyecto y al final lo que cambia en cada corrida. */
export function promptDe(pa: Pa, c: Corrida): string {
  let p = c.tarea;
  if (!c.resume && c.ficha) p += `\n\nDónde quedó este proyecto:\n${c.ficha}`;
  const v = c.resume ? "" : bloqueVariable(pa, c);
  if (v) p += `\n\n${v}`;
  return p;
}

/** El argv de `claude` para la corrida (el `args` de `armar_llamada`). */
export function argsClaude(pa: Pa, c: Corrida, o: { contrato: string; settings: string; nombre: string }): string[] {
  const a = ["-p", promptDe(pa, c), "--model", c.local?.modelo ?? c.modelo];
  if (c.esfuerzo) a.push("--effort", c.esfuerzo);
  a.push("--output-format", "json", "--append-system-prompt", o.contrato, "--permission-mode", "bypassPermissions");
  if (c.autocompact) a.push("--autocompact", c.autocompact);
  const advisor = advisorDe(pa, c);
  if (advisor) a.push("--advisor", advisor);
  a.push("--settings", o.settings, "--name", o.nombre);
  if (sinMcp(c)) a.push(...mcpApagado);
  if (c.leer) a.push("--tools", herramientasLeer(pa.plat) + (usaSkills(c, pa) ? ",Skill" : ""));
  // Sin subagentes (el abanico de Haikus ya no aplica) y sin las skills y comandos: sólo el worker de diseño los carga.
  if (!c.leer) a.push("--disallowedTools", apagadasDe(c));
  if (!usaSkills(c, pa)) a.push("--disable-slash-commands");
  // Las secciones de la máquina (cwd, entorno, estado de git) salen del system prompt al primer mensaje: el prefijo que se
  // cachea es el mismo en todas las corridas y el caché se reutiliza.
  a.push("--exclude-dynamic-system-prompt-sections");
  if (c.maxTurns) a.push("--max-turns", c.maxTurns);
  if (c.maxBudget) a.push("--max-budget-usd", c.maxBudget);
  if (c.resume) a.push("--resume", c.sid);
  else a.push("--session-id", c.sid);
  return a;
}

/** El argv del auto-cierre de una corrida que se quedó sin turnos: un resume corto con CIERRE_TAREA. */
export function argsCierre(pa: Pa, c: Corrida, o: { contrato: string; settings: string; nombre: string; sid: string }): string[] {
  const a = ["-p", CIERRE_TAREA, "--model", c.local?.modelo ?? c.modelo];
  if (c.esfuerzo) a.push("--effort", c.esfuerzo);
  a.push("--output-format", "json", "--append-system-prompt", o.contrato, "--permission-mode", "bypassPermissions");
  if (c.autocompact) a.push("--autocompact", c.autocompact);
  const advisor = advisorDe(pa, c);
  if (advisor) a.push("--advisor", advisor);
  a.push("--settings", o.settings, "--name", o.nombre, "--resume", o.sid, "--max-turns", String(CIERRE_TURNOS));
  if (sinMcp(c)) a.push(...mcpApagado);
  if (!c.leer) a.push("--disallowedTools", apagadasDe(c));
  if (!usaSkills(c, pa)) a.push("--disable-slash-commands");
  a.push("--exclude-dynamic-system-prompt-sections");
  if (c.maxBudget) a.push("--max-budget-usd", c.maxBudget);
  return a;
}

/**
 * El env de más para el claude según el plan y el tope de turnos (los `export PA_RECORTE / PA_MAX_TURNS` del bash).
 * PA_RECORTE es cuántas líneas de la salida de los tests se dejan pasar al modelo: 150 en plan pro y 300 en max (antes 0:
 * apagado). Recortar la salida de los tests es lo que más abarata un worker: lo que no entra al contexto no se vuelve a pagar.
 */
export function envDeLaLlamada(pa: Pa, c: Corrida): Env {
  const e: Env = { PA_RECORTE: pa.plan === "pro" ? pa.env.PA_RECORTE || "150" : pa.env.PA_RECORTE || "300" };
  // Búsqueda diferida de herramientas siempre activa (el default "auto" la prende recién al pasar el 10% del contexto): con los MCP
  // del usuario heredados, sólo los nombres entran al contexto hasta que el worker los busca con ToolSearch. Lo que el usuario
  // fijó en su entorno manda.
  if (!pa.env.ENABLE_TOOL_SEARCH) e.ENABLE_TOOL_SEARCH = "true";
  if (!pa.env.BASH_MAX_OUTPUT_LENGTH) e.BASH_MAX_OUTPUT_LENGTH = SALIDA_DE_ERROR_MAX;
  if (c.maxTurns) e.PA_MAX_TURNS = c.maxTurns;
  return e;
}

/** Arma todo lo de la llamada: settings, contrato, nombre, argv y rutas. No escribe nada. */
export function armarLanzamiento(pa: Pa, c: Corrida, o: OpcionesLanzar = {}): Lanzamiento {
  const dir = path.join(pa.state, c.slug);
  const { run, hb } = rastroDe(pa, c);
  const settings = ajustarSkills(pa, configClaudeDe(pa, c), c, usaSkills(c, pa), settingsWorker(pa, {
    hb,
    leer: c.leer,
    espejo: c.espejo,
    variante: o.hooks?.variante,
    node: o.hooks?.node,
    configClaude: configClaudeDe(pa, c),
    modelo: c.modelo,
    autocompact: c.autocompact,
    local: Boolean(c.local) || c.motor === "ollama",
    preset: c.preset,
    tipo: c.tipo,
    cwd: conClaude(c) ? c.rutaTrabajo : undefined,
  }));
  const contrato = contratoClaude(pa, c);
  const nombre = nombreWorker(c);
  return {
    pa,
    c,
    dir,
    out: path.join(dir, `${c.ts}.json`),
    err: path.join(dir, `${c.ts}.err`),
    run,
    hb,
    sfile: path.join(pa.state, `${c.slug}.session`),
    ult: path.join(pa.state, `${c.slug}.ultimo`),
    transcript: path.join(carpetaProyectos(pa), escapar(c.rutaTrabajo), `${c.sid}.jsonl`),
    settings,
    contrato,
    nombreWorker: nombre,
    args: argsClaude(pa, c, { contrato, settings, nombre }),
    envClaude: envDeLaLlamada(pa, c),
    inicio: 0,
    hijo: null,
    jsonPrevio: "",
    eventoInicio: false,
  };
}

// ---------------------------------------------------------------- rastro en disco

const plano = (s: string) => s.split("\n").join(" ");
const ahoraS = () => Math.floor(Date.now() / 1000);

/** `evento`: una línea en eventos.jsonl (inicio, fin…). Nunca rompe a pa. */
export async function evento(pa: Pa, tipo: string, id: string, proyecto: string, rc?: number | string): Promise<void> {
  const e: Record<string, unknown> = { version: 1, ts: ahoraS(), tipo, id, proyecto };
  if (rc !== undefined && rc !== "") e.rc = typeof rc === "number" ? rc : Number.isFinite(Number(rc)) && /^-?[0-9.eE+]+$/.test(rc) ? Number(rc) : rc;
  try {
    await agregarLinea(path.join(pa.state, "eventos.jsonl"), JSON.stringify(e));
  } catch {
    /* nunca rompe a pa */
  }
}

/** `hilo_poner`: pone (o reemplaza) `campo=valor` en el `.hilo`, aplanado a una línea, bajo lock. */
export async function hiloPoner(dir: string, id: string, campo: string, valor: string): Promise<void> {
  const h = path.join(dir, `${id}.hilo`);
  const lock = await tomar(h, { esperarMs: 10_000 }).catch(() => null);
  try {
    let ls: string[] = [];
    try {
      ls = readFileSync(h, "utf8").split("\n");
      if (ls[ls.length - 1] === "") ls.pop();
    } catch {
      /* lo crea */
    }
    ls = ls.filter((l) => !l.startsWith(`${campo}=`));
    ls.push(`${campo}=${plano(valor)}`);
    writeFileSync(h, ls.join("\n") + "\n");
  } catch {
    /* nunca rompe a pa */
  } finally {
    await lock?.liberar().catch(() => {});
  }
}

/** `anotar_fin`: la hora en que pa vio terminar la corrida (no pisa una ya escrita). */
export async function anotarFin(dir: string, id: string): Promise<void> {
  if (!id || !(existsSync(path.join(dir, `${id}.hilo`)) || existsSync(path.join(dir, `${id}.pid`)))) return;
  if (leerCampo(path.join(dir, `${id}.hilo`), "fin")) return;
  await hiloPoner(dir, id, "fin", String(ahoraS()));
}

/** `anotar_decision`: DECISION, decision_nada, SIGUE y verificado en el `.hilo` (y `verificado` en el `.json`). */
export async function anotarDecision(l: Lanzamiento): Promise<{ decision: string; sigue: string }> {
  let res = "";
  try {
    if (statSync(l.out).size > 0) res = textoResultado(leerSalida(l.out));
  } catch {
    res = "";
  }
  const d = decisionDe(res);
  const s = sigueDe(res);
  await hiloPoner(l.dir, l.c.ts, "decision", d);
  let decision = "";
  if (decisionEsNada(d)) await hiloPoner(l.dir, l.c.ts, "decision_nada", "1");
  else {
    await hiloPoner(l.dir, l.c.ts, "decision_nada", "0");
    decision = decisionDe(res, true);
  }
  await hiloPoner(l.dir, l.c.ts, "sigue", s);
  const sigue = s && !decisionEsNada(s) ? s : "";
  if (!l.c.leer && res.includes("RESULTADO:")) {
    const vv = verificadoDe(res);
    await hiloPoner(l.dir, l.c.ts, "verificado", vv ? "1" : "0");
    const j = leerSalida(l.out);
    if (j) {
      try {
        await escribirAtomico(l.out, JSON.stringify({ ...j, verificado: vv }, null, 2) + "\n");
      } catch {
        /* como el `|| rm -f tmp` */
      }
    }
  }
  return { decision, sigue };
}

/**
 * `jefe_maquina` de un jefe remoto, o "" (local o capacidad apagada). Sale del entorno del proceso, donde ya la validó el
 * arranque (`resolverContextoRemoto`); en los rastros sólo se escribe cuando es remoto, así los locales quedan como estaban.
 */
function maquinaDelJefe(l: Lanzamiento): string {
  const m = l.pa.env[ENV_JEFE_MAQUINA] ?? "";
  return workersRemotosActivos(l.pa.env) && maquinaRemotaValida(m) ? m : "";
}

/** El `.hilo` de la corrida (si no existe): el registro durable que lee la app. */
/** Con qué se pagó la corrida y cuánto, en el `.hilo` y en su JSON. Sólo con los créditos prendidos. */
export async function anotarPago(l: Lanzamiento): Promise<void> {
  const pago = l.pagadoUsd === undefined ? "plan" : "creditos";
  const usd = l.pagadoUsd === undefined ? "" : l.pagadoUsd.toFixed(4);
  await hiloPoner(l.dir, l.c.ts, "pago", pago);
  if (usd) await hiloPoner(l.dir, l.c.ts, "pago_usd", usd);
  const j = leerSalida(l.out);
  if (!j) return;
  try {
    escribirAtomicoSync(l.out, JSON.stringify({ ...j, pago, ...(usd ? { pago_usd: Number(usd) } : {}) }));
  } catch {
    /* el .json queda como estaba */
  }
}

export function escribirHilo(l: Lanzamiento): void {
  const f = path.join(l.dir, `${l.c.ts}.hilo`);
  if (existsSync(f)) return;
  const c = l.c;
  const campos: [string, string][] = [
    ["tarea", plano(c.tareaJefe)],
    ["modelo", c.modelo],
    ["effort", c.esfuerzo || c.efVacio || "settings"],
    ["inicio", String(l.inicio)],
    ["proyecto", c.slug],
    ["ruta_trabajo", c.rutaTrabajo],
    ["rama", c.rama],
    ["origen", c.origen],
    ["leer", c.leer ? "1" : "0"],
    ["puesto", c.puesto],
    ["espera", String(c.espera ?? 0)],
    ["lanzo", c.lanzo],
    ...(c.solapa ? [["solapa", c.solapa] as [string, string]] : []),
    ["jefe", c.jefe],
    ["jefe_id", c.jefeId],
    ["tipo", c.tipo ?? ""],
    ["cuenta", c.cuenta],
    ["fase", c.fase ?? ""],
    ["tarea_id", c.tareaId ?? ""],
    ["rubrica", c.rubrica ?? ""],
    ["subtarea", c.subtarea ?? ""],
    ["titulo", plano(c.titulo ?? "")],
    // El tope de compactación de esta corrida: el anillo y el panel de contexto leen lo mismo que Claude Code (CTX-43).
    ["autocompact", c.autocompact],
  ];
  if (c.preset) campos.push(["preset", c.preset]);
  const skills = skillsPedidas(configClaudeDe(l.pa, c), c);
  if (skills.length) campos.push(["skills", skills.join(",")]);
  // sólo el que escribe y la lleva: un --seguir la hereda
  if (c.web && !c.leer) campos.push(["web", "1"]);
  const maquina = maquinaDelJefe(l);
  if (maquina) campos.push(["jefe_maquina", maquina]);
  try {
    writeFileSync(f, campos.map(([k, v]) => `${k}=${v}\n`).join(""));
  } catch {
    /* `2>/dev/null || true` */
  }
}

/** `escribir_running`: quién labura (pid = el CLAUDE, no pa), desde cuándo y dónde escribe. Lo lee `workers`. */
export function escribirRunning(l: Lanzamiento): void {
  const c = l.c;
  const campos: [string, string][] = [
    ["pid", l.hijo ? String(l.hijo) : ""],
    ["pa_pid", String(process.pid)],
    ["inicio", String(l.inicio)],
    ["proyecto", c.slug],
    ["id", c.ts],
    ["ruta", c.ruta],
    ["ruta_trabajo", c.rutaTrabajo],
    ["rama", c.rama],
    ["modelo", c.modelo],
    ["cuenta", c.cuenta],
    ["leer", c.leer ? "1" : "0"],
    ["jefe", c.jefe],
    ["jefe_id", c.jefeId],
    ["puesto", c.puesto],
    ["salida", l.out],
    ["sid", c.sid],
    ["transcript", l.transcript],
    ["tarea", plano(c.tarea)],
  ];
  const maquina = maquinaDelJefe(l);
  if (maquina) campos.push(["jefe_maquina", maquina]);
  writeFileSync(l.run, campos.map(([k, v]) => `${k}=${v}\n`).join(""));
}

/** `.sid` y `.corrida` de la corrida (el .corrida sólo si no existe: un resume ya tiene el suyo). */
export function escribirCorrida(l: Lanzamiento): void {
  const c = l.c;
  mkdirSync(l.dir, { recursive: true });
  writeFileSync(path.join(l.dir, `${c.ts}.sid`), c.sid);
  const f = path.join(l.dir, `${c.ts}.corrida`);
  if (existsSync(f)) return;
  const maquina = maquinaDelJefe(l);
  writeFileSync(
    f,
    `ruta_trabajo=${c.rutaTrabajo}\nrama=${c.rama}\nbase=${c.base}\nproyecto=${c.proyecto}\norigen=${c.ramaPropia ? "" : c.origen}\nleer=${c.leer ? 1 : 0}\npuesto=${c.puesto}\njefe=${c.jefe}\njefe_id=${c.jefeId}\n${maquina ? `jefe_maquina=${maquina}\n` : ""}`,
  );
}

/** El `<ts>.sid` de la corrida (atómico): `--seguir --id <ts>` retoma esa sesión, así que tiene que ser la última que de verdad existió. */
function escribirSidCorrida(l: Lanzamiento, sid: string): void {
  try {
    escribirAtomicoSync(path.join(l.dir, `${l.c.ts}.sid`), sid);
  } catch {
    /* como el resto del rastro: no tira la corrida */
  }
}

/**
 * `guardar_sesion`: el casillero `<slug>.session` (+ `.ts`) para `--seguir`; un --leer no lo toca. Otro `pa` puede estar leyéndolo:
 * primero el `.ts` y los dos atómicos, así quien ve la sesión ya tiene su corrida (si no, `origen=` quedaba vacío).
 */
export function guardarSesion(l: Lanzamiento, sid: string): void {
  if (l.c.leer) return;
  escribirAtomicoSync(`${l.sfile}.ts`, l.c.ts);
  escribirAtomicoSync(l.sfile, sid);
}

// ---------------------------------------------------------------- correr

/** La guardia de pruebas del motor (motor/scripts/guardia_pruebas.py), si está. */
export function rutaGuardia(pa: { bin?: string }): string {
  const f = pa.bin ? path.join(path.dirname(pa.bin), "scripts", "guardia_pruebas.py") : "";
  return f && existsSync(f) ? f : "";
}

/** El entorno de `pa` sin las claves de la persona (entorno-worker.ts): la base del worker de cualquier motor. Se calcula una vez por lanzamiento. */
export function entornoBase(l: Lanzamiento): Env {
  if (l.entorno?.motor === (l.c.motor ?? "claude")) return l.entorno.env;
  const r = entornoDeCorrida(l.pa, l.c);
  // de quién es la corrida: `mandar_mensaje` del worker sólo va a ese líder (cli/mcp-trama.ts)
  if (l.c.jefeId) r.env.PA_JEFE_ID = l.c.jefeId;
  if (l.c.jefe) r.env.PA_JEFE = l.c.jefe;
  r.env.PA_PROYECTO = l.c.slug;
  // la nombra el contrato de todos los motores (conFrasePruebas), no sólo el de claude
  const guardia = rutaGuardia(l.pa);
  if (guardia) r.env.PA_GUARDIA = guardia;
  // las que el motor o la cuenta reponen después del filtro sí llegan: no van en el aviso
  const repuestas = [claveDeModelo(l.c.motor, l.c.modelo), ...Object.keys(l.c.cuentaEnv?.poner ?? {})];
  const aviso = l.entorno ? "" : avisoSacadas(r.sacadas.filter((k) => !repuestas.includes(k)), l.c.slug);
  if (aviso) l.pa.io.err(aviso);
  l.entorno = { motor: l.c.motor ?? "claude", env: r.env };
  return r.env;
}

/** El env del claude: el de pa, más PA_WORKER y los editores de git apagados, más la cuenta (sólo en este proceso). */
export function entornoClaude(l: Lanzamiento): Env {
  // La terminal de los agentes (Ajustes > General, Windows): PowerShell por defecto; en Linux no suma nada (terminal-agentes.ts).
  const e: Env = { ...entornoBase(l), ...envTerminalAgentes(l.pa.plat, terminalAgentesGuardada()), ...l.envClaude, PA_WORKER: "1", GIT_EDITOR: "true", GIT_SEQUENCE_EDITOR: "true" };
  // la etiqueta de la corrida: lo que el worker deje vivo se encuentra por ella (procesos-corrida.ts)
  if (l.c.ts) e[VAR_CORRIDA] = l.c.ts;
  if (l.pagoApi) for (const k of ENV_FUERA) delete e[k];
  // un local: las ANTHROPIC_* del servidor van SÓLO en este proceso (regla de facturación)
  if (l.c.local) Object.assign(e, entornoOllama({}, l.c.local.url, l.c.local.modelo));
  const sacar = l.c.cuentaEnv?.quitar ?? [];
  const poner = l.c.cuentaEnv?.poner ?? {};
  if (l.pa.plat === "win32") {
    const mayus = new Set([...sacar, ...Object.keys(poner)].map((k) => k.toUpperCase()));
    for (const k of Object.keys(e)) if (mayus.has(k.toUpperCase())) delete e[k];
  } else {
    for (const k of sacar) delete e[k];
  }
  Object.assign(e, poner);
  // Con la copia de `nota-compactar` en sus settings, la registrada por la persona no corre en este worker (ver el hook).
  e.TRAMA_NOTA_SESION = l.settings?.includes("--de-trama") ? l.c.sid : undefined;
  for (const k of Object.keys(e)) if (e[k] === undefined) delete e[k];
  return e;
}

/** `dsh_sin_cupo`: el proveedor contestó 429 / rate limit. Sólo el final de stderr y el result: el stream trae lo que el modelo dijo. */
export function dshSinCupo(err: string, texto: string): boolean {
  return /rate.?limit|Too Many Requests|quota|usage limit|Free usage (?:limit|exceeded)|FreeUsageLimit|cortó por límite de uso|(^|[^0-9])429([^0-9]|$)/i.test(colaDe(err) + texto);
}

/** Los últimos 4000 bytes de un archivo (`tail -c 4000`), o "" si no se puede leer. */
export function colaDe(archivo: string): string {
  try {
    const b = readFileSync(archivo);
    return b.subarray(Math.max(0, b.length - 4000)).toString("utf8");
  } catch {
    return "";
  }
}

const NUM_SENAL: Record<string, number> = { SIGHUP: 1, SIGINT: 2, SIGQUIT: 3, SIGKILL: 9, SIGTERM: 15 };

/** Corre el claude con `l.args` en el worktree, stdout a `<ts>.json` y stderr a `<ts>.err`. Devuelve el código (127 si no se pudo lanzar). */
export async function correrClaude(l: Lanzamiento, o: { claude?: string; alArrancar?: (pid: number) => void } = {}): Promise<number> {
  const env = entornoClaude(l);
  if (l.c.leer && (JSON.parse(l.settings) as { sandbox?: unknown }).sandbox) {
    // Una vez por corrida: en un reintento ya está lo que dejó el primero.
    if (l.restos === undefined) l.restos = await anotarRestos(l.pa, l.c.rutaTrabajo);
    l.temporal ||= crearTemporal(l.pa);
    if (l.temporal) env.CLAUDE_CODE_TMPDIR = l.temporal;
  }
  const bin = o.claude ?? resolverClaude(env, l.pa.home, l.pa.esEjecutable ?? ((f) => esEjecutable(f, l.pa.plat)), l.pa.plat);
  const fo = openSync(l.out, "w");
  const fe = openSync(l.err, "w");
  return new Promise((resolve) => {
    let listo = false;
    const fin = (rc: number) => {
      if (listo) return;
      listo = true;
      resolve(rc);
    };
    try {
      // un guion de node (el claude falso de las pruebas) no se ejecuta solo en Windows: se corre con este node
      const guion = /\.m?js$/i.test(bin);
      const lanz = guion ? { file: process.execPath, args: [bin, ...l.args], verbatim: false } : paraLanzar(bin, l.args, env, l.pa.plat);
      // en Linux, dentro de trama-workers.slice con prioridad baja (prioridad.ts)
      const unidad = unidadDeCorrida(l.c.ts);
      const baja = conBajaPrioridad(lanz.file, lanz.args, env, l.pa.plat, undefined, { unidad: unidad || undefined });
      l.conScope = baja.cmd !== lanz.file && unidad !== "";
      const h = spawn(baja.cmd, baja.args, { cwd: l.c.rutaTrabajo, env: env as NodeJS.ProcessEnv, stdio: ["ignore", fo, fe], windowsHide: true, ...(lanz.verbatim ? { windowsVerbatimArguments: true } : {}) });
      h.on("error", (e) => {
        try {
          writeFileSync(l.err, `pa: no pude lanzar ${bin}: ${e.message}\n`, { flag: "a" });
        } catch {
          /* nada */
        }
        fin(127);
      });
      // cuánto ocupa esta corrida: con eso `pa` reserva para las próximas de su tipo (memoria.ts)
      const medicion = l.conScope && h.pid ? medirScope(h.pid, unidad) : null;
      h.on("exit", (code, sig) => {
        const medida = medicion?.terminar();
        if (medida) anotarMemoria(l.pa.state, l.c.ts, claseDeCorrida(Boolean(l.c.leer), l.c.tipo ?? ""), medida);
        // un local: el .json dice motor "ollama", el modelo de pa y no cuesta US$ (el CLI podría inventar un precio)
        if (l.c.motor === "ollama") arreglarJsonOllama(l.out, l.c.modelo);
        fin(code ?? 128 + (sig ? (NUM_SENAL[sig] ?? 0) : 0));
      });
      if (h.pid) {
        if (baja.cmd === lanz.file) bajarPrioridad(h.pid, env);
        o.alArrancar?.(h.pid);
      }
    } catch (e) {
      try {
        writeFileSync(l.err, `pa: no pude lanzar ${bin}: ${(e as Error).message}\n`, { flag: "a" });
      } catch {
        /* nada */
      }
      fin(127);
    } finally {
      closeSync(fo);
      closeSync(fe);
    }
  });
}

// ---------------------------------------------------------------- claude roto

/** `es_claude_roto`: el error de una instalación rota (auto-update a medias, binario que no está). */
export const esClaudeRoto = (t: string) =>
  t.includes("native binary not installed") || t.includes("claude: not found") || t.includes("claude: No such file") || t.includes("failed to run command 'claude'");

export const CLAUDE_ARREGLO = "node ~/.local/lib/node_modules/@anthropic-ai/claude-code/install.cjs";

/** `claude_rc`: 84 si claude existe pero no está en el PATH de este proceso, 81 si está roto. */
export function claudeRc(pa: Pa): 81 | 84 {
  const cam = caminoDe(pa.plat);
  const conocido = pa.env.CLAUDE_CONOCIDO || cam.join(pa.home, ".local", "bin", pa.plat === "win32" ? "claude.exe" : "claude");
  const ejec = pa.esEjecutable ?? ((f: string) => esEjecutable(f, pa.plat));
  return resolverClaude(pa.env, pa.home, ejec, pa.plat) === "claude" && ejec(conocido) ? 84 : 81;
}

/** `claude_falla`: el mensaje de 81 (roto) u 84 (fuera del PATH). */
export function claudeFalla(pa: Pa, rc: 81 | 84, error: string): string {
  const cam = caminoDe(pa.plat);
  const conocido = pa.env.CLAUDE_CONOCIDO || cam.join(pa.home, ".local", "bin", pa.plat === "win32" ? "claude.exe" : "claude");
  if (rc === 84) {
    return (
      `pa: claude no está en el PATH de este proceso (PATH=${pa.env.PATH ?? pa.env.Path ?? ""}). No está roto: existe en ${conocido}.\n` +
      `pa: agregá ${cam.dirname(conocido)} al PATH del servicio/timer/cron que llama a pa. NO hace falta reinstalar claude.\n`
    );
  }
  let s = "pa: la instalación de claude está ROTA. No es un fallo del worker ni del proyecto.\n";
  if (error)
    s += error
      .split("\n")
      .filter((x) => x !== "")
      .slice(0, 6)
      .map((x) => `    ${x}\n`)
      .join("");
  s += `pa: si fue un auto-update ("native binary not installed"), se arregla con:\n    ${CLAUDE_ARREGLO}\npa: no relances workers hasta que \`claude --version\` ande.\n`;
  return s;
}

// ---------------------------------------------------------------- al salir

/**
 * `al_salir` (el trap de EXIT): fin en el .hilo, medir, estado de la tarea, DECISION/SIGUE, build del puesto, `.ultimo` (si
 * tenemos el lock) y `.listo` (si es async), borra el rastro vivo, suelta el puesto, tablero y el evento `fin`. Nunca tira.
 */
export async function alSalir(l: Lanzamiento, rc: number, g: Ganchos = {}, entregarResultado?: () => Promise<void>): Promise<void> {
  const nunca = async (f: () => Promise<unknown> | unknown) => {
    try {
      await f();
    } catch {
      /* `|| true` */
    }
  };
  const { pa, c } = l;
  await nunca(() => anotarFin(l.dir, c.ts));
  if (!l.esperaCupo) await nunca(() => quitarEspera(l.dir, c.ts));
  const hayOut = Boolean(l.out);
  if (hayOut && g.medir) await nunca(() => g.medir!(l.out, l));
  if (hayOut && c.tareaId && g.anotarEstado) await nunca(() => g.anotarEstado!(rc, l));
  if (hayOut) await nunca(() => anotarDecision(l));
  if (c.tengoLock && c.usaWorktree) {
    await nunca(() => limpiarBuild(c.rutaTrabajo, pa.state, pa.env));
    await nunca(() => podarRamaVaciaDeCorrida(pa, c));
  }
  // La rama puede recién quedar limpia después de borrar el build. Entregar el resultado
  // después de la poda definitiva, mientras todavía tenemos el puesto.
  let siguio = false;
  if (hayOut && g.seguirSolo) await nunca(async () => void (siguio = await g.seguirSolo!(rc, l)));
  // Antes de entregar, para que el aviso diga «en revisión»; se lanza al final (revisor.ts). Va después de `seguirSolo`: la que siguió sola todavía no se revisa.
  let revisar: (() => void) | undefined;
  if (hayOut && !siguio && g.revisar) await nunca(async () => void (revisar = await g.revisar!(l, rc)));
  if (entregarResultado) await nunca(entregarResultado);
  const linea = `salida=${l.out}\nrc=${rc}\nsid=${c.sid}\n`;
  const listo = path.join(l.dir, `${c.ts}.listo`);
  if (c.tengoLock) {
    await nunca(() => escribirAtomico(l.ult, linea));
    if (c.async) await nunca(() => escribirAtomico(listo, linea));
  } else if (c.leer && c.async) {
    await nunca(() => escribirAtomico(listo, linea));
  }
  for (const f of [l.run, l.hb, `${l.hb}.turnos`]) await nunca(() => rmSync(f, { force: true }));
  if (l.temporal) await nunca(() => rmSync(l.temporal!, { recursive: true, force: true }));
  if (l.restos) await nunca(() => limpiarRestos(l.restos!));
  if (g.soltar) await nunca(() => g.soltar!());
  if (hayOut && !siguio && g.anotarTablero) await nunca(() => g.anotarTablero!(l));
  if (l.eventoInicio) await evento(pa, "fin", c.ts, c.slug, rc);
  if (revisar) await nunca(revisar);
  await refrescarDeCorrida(pa, l.dir, c.ts, c.jefeId);
}

// ---------------------------------------------------------------- lanzar

const dormir = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const USO_PEDIR_MS = 20_000;
const USO_SALIR_MS = 2000;
const USO_GRACIA_TERM_MS = 5000;
const USO_GRACIA_KILL_MS = 5000;
const USO_REINTENTO_S = 120;
/** Desde este porcentaje, una lectura de más de `USO_CERCA_S` ya no alcanza: el 100 % (y el gasto extra) puede estar encima. */
const USO_CERCA_PCT = 90;
const USO_CERCA_S = 90;
/** Una marca de «estoy pidiendo» más vieja que esto quedó de un proceso muerto. */
const USO_MARCA_VIEJA_MS = 60_000;

/**
 * ¿Falta una lectura fresca para decidir si ese modelo de Claude está al 100 %?
 * Sin lectura en disco, o con alguna ventana relevante de hace más de `frescaS` s: sí, hay que pedir una nueva antes de decidir.
 * También si una ventana sin reiniciar está en 90 % o más y su lectura tiene más de 90 s.
 */
export function usoNecesitaRefresco(l: Lectura | null, modelo: string, ahora: number, frescaS = USO_FRESCO_S): boolean {
  if (!l) return true;
  const m = modelo.toLowerCase();
  const vistas: Vista[] = [];
  if (l.five_hour) vistas.push(l.five_hour);
  if (l.seven_day) vistas.push(l.seven_day);
  for (const x of l.por_modelo ?? []) {
    const g = familiaDeLimite(x.modelo);
    if (g && m.includes(g)) vistas.push(x);
  }
  if (!vistas.length) return true;
  return vistas.some((x) => ahora - x.ts > frescaS || (x.pct >= USO_CERCA_PCT && (x.resets_at === null || x.resets_at > ahora) && ahora - x.ts > USO_CERCA_S));
}

/**
 * Marca por cuenta para que los workers no pidan el uso a la vez (creada con `wx` en el estado de `pa`).
 * Devuelve cómo soltarla, o null si otro está pidiendo. Si no se puede escribir, se pide igual: es peor pagar extra.
 */
function marcarPedido(estado: string, cuenta: string): (() => void) | null {
  const archivo = path.join(estado, `uso-pidiendo.${(cuenta || "claude").replace(/[^\w.-]/g, "_")}`);
  for (let intento = 0; intento < 2; intento++) {
    try {
      mkdirSync(estado, { recursive: true });
      closeSync(openSync(archivo, "wx"));
      let suelta = false;
      return () => {
        if (suelta) return;
        suelta = true;
        try {
          rmSync(archivo, { force: true });
        } catch {
          /* vence sola */
        }
      };
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") break;
      try {
        if (Date.now() - statSync(archivo).mtimeMs <= USO_MARCA_VIEJA_MS) return null;
        rmSync(archivo, { force: true });
      } catch {
        return null; // la soltaron justo: a la próxima mirada está la lectura del otro
      }
    }
  }
  return () => {};
}

/** Guarda una lectura fresca de Claude en el `uso.json` de esa cuenta, mezclada con lo que había. Nunca tira. */
async function guardarUsoFresco(pa: Pa, cuenta: string, nueva: Lectura): Promise<void> {
  try {
    const archivo = !cuenta || cuenta === "claude" ? path.join(pa.state, "uso.json") : archivoUsoCuenta(pa.state, cuenta, pa.plat);
    let antes: Lectura | null = null;
    try {
      antes = guardada(JSON.parse(readFileSync(archivo, "utf8")));
    } catch {
      /* archivo ausente o viejo */
    }
    const fusionada = juntar(antes, nueva);
    mkdirSync(path.dirname(archivo), { recursive: true });
    await escribirAtomico(archivo, JSON.stringify({ version: 1, ...fusionada }));
  } catch {
    /* mejor esfuerzo: la lectura fresca igual ya está en memoria */
  }
}

/**
 * Pide a `claude` el uso oficial (`get_usage`, sin turno ni consumo del plan) cuando la lectura en disco quedó vieja.
 * Si falla, vence el tope o se aborta, devuelve null y no deja ningún proceso vivo.
 */
export function pedirUsoClaude(
  pa: Pa,
  c: Pick<Corrida, "cuenta" | "cuentaEnv" | "rutaTrabajo">,
  o: { claude?: string; timeoutMs?: number; senal?: AbortSignal } = {},
): Promise<Lectura | null> {
  if (o.senal?.aborted) return Promise.resolve(null);
  const env: Env = { ...pa.env };
  const sacarUso = ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_BASE_URL", ...(c.cuentaEnv?.quitar ?? [])];
  const ponerUso = c.cuentaEnv?.poner ?? {};
  if (pa.plat === "win32") {
    const mayus = new Set([...sacarUso, ...Object.keys(ponerUso)].map((k) => k.toUpperCase()));
    for (const k of Object.keys(env)) if (mayus.has(k.toUpperCase())) delete env[k];
  } else {
    for (const k of sacarUso) delete env[k];
  }
  Object.assign(env, ponerUso);
  for (const k of Object.keys(env)) if (env[k] === undefined) delete env[k];
  const bin = o.claude ?? resolverClaude(env, pa.home, pa.esEjecutable ?? ((f) => esEjecutable(f, pa.plat)), pa.plat);
  const argv = argvUso();
  const guion = /\.m?js$/i.test(bin);
  const lanz = guion ? { file: process.execPath, args: [bin, ...argv], verbatim: false } : paraLanzar(bin, argv, env, pa.plat);
  const cwd = existsSync(pa.home) ? pa.home : c.rutaTrabajo;
  const ID = "pa-uso";
  return new Promise((resolve) => {
    let p: ReturnType<typeof spawn>;
    try {
      p = spawn(lanz.file, lanz.args, {
        cwd,
        env: env as NodeJS.ProcessEnv,
        stdio: ["pipe", "pipe", "ignore"],
        windowsHide: true,
        detached: hijoEnGrupo(pa.plat),
        ...(lanz.verbatim ? { windowsVerbatimArguments: true } : {}),
      });
    } catch {
      return resolve(null);
    }
    let resto = "";
    let lectura: Lectura | null = null;
    let hecho = false;
    let tSalir: NodeJS.Timeout | undefined;
    let tKillUso: NodeJS.Timeout | undefined;
    const bajarHijo = (fuerte: boolean) => {
      if (p.exitCode !== null || p.signalCode !== null || !p.pid) return;
      matarArbol(p.pid, fuerte ? "SIGKILL" : "SIGTERM", { plat: pa.plat });
    };
    const fin = (forzar = false) => {
      if (hecho) return;
      hecho = true;
      clearTimeout(t);
      o.senal?.removeEventListener("abort", alAbortar);
      try {
        p.stdin?.end();
      } catch {
        /* ya cerrado */
      }
      if (forzar) bajarHijo(true);
      else if (p.exitCode === null && p.signalCode === null) {
        tSalir = setTimeout(() => {
          bajarHijo(false);
          tKillUso = setTimeout(() => bajarHijo(true), 1000);
          tKillUso.unref();
        }, USO_SALIR_MS);
        tSalir.unref();
      }
      resolve(lectura);
    };
    const alAbortar = () => fin(true);
    o.senal?.addEventListener("abort", alAbortar, { once: true });
    const t = setTimeout(() => fin(true), o.timeoutMs ?? USO_PEDIR_MS);
    t.unref();
    const procesarLinea = (linea: string): boolean => {
      const lu = oficialDe(linea, ahoraS());
      if (lu) lectura = lectura ? juntar(lectura, lu) : lu;
      for (const e of parsearLinea(linea)) {
        if (e.tipo === "control" && e.id === ID) {
          fin(false);
          return true;
        }
      }
      return false;
    };
    p.stdout?.setEncoding("utf8");
    p.stdout?.on("data", (trozo: string) => {
      const cortado = cortar(resto, trozo);
      resto = cortado.resto;
      for (const linea of cortado.lineas) if (procesarLinea(linea)) return;
    });
    p.stdout?.on("end", () => {
      if (resto) procesarLinea(resto);
      resto = "";
    });
    p.stdin?.on("error", () => {});
    p.on("error", () => fin(true));
    p.on("close", () => {
      clearTimeout(tSalir);
      clearTimeout(tKillUso);
      fin(false);
    });
    try {
      p.stdin?.write(lineaInicio(`${ID}-inicio`));
      p.stdin?.write(lineaUso(ID));
    } catch {
      fin(true);
    }
  });
}

/** El propio `pa` y sus padres (Linux: /proc): nunca se les manda una señal al bajar un worker. */
function ancestrosPropios(plat: Plataforma, propio = process.pid): Set<number> {
  const no = new Set<number>([propio]);
  if (plat !== "linux") return no;
  for (let p = propio; p > 1; ) {
    try {
      const stat = readFileSync(`/proc/${p}/stat`, "utf8");
      const i = stat.lastIndexOf(")");
      p = i >= 0 ? Number(stat.slice(i + 1).trim().split(/\s+/)[1]) || 0 : 0;
    } catch {
      break;
    }
    if (p <= 1 || no.has(p)) break;
    no.add(p);
  }
  return no;
}

/**
 * Lanza el worker y lo lleva hasta el final: escribe el rastro, corre al claude, clasifica cómo terminó, muestra el resultado y
 * cierra (al_salir). Devuelve el código de salida de `pa` (el contrato: 0, 1, 76, 77, 78, 81, 84, 130). Lo que el bash manda a
 * stdout/stderr sale por `pa.io`.
 */
export async function lanzarClaude(pa: Pa, c: Corrida, o: OpcionesLanzar = {}): Promise<number> {
  const g = o.ganchos ?? {};
  const l = armarLanzamiento(pa, c, o);
  const { io } = pa;
  const ctx = { env: pa.env, home: pa.home, plat: pa.plat, state: pa.state, io };
  const modo = modoCreditos(ctx);
  rmSync(`${l.hb}.turnos`, { force: true });
  escribirCorrida(l);
  l.inicio = ahoraS();
  escribirHilo(l);
  escribirRunning(l);
  await evento(pa, "inicio", c.ts, c.slug);
  l.eventoInicio = true;
  await refrescarDeCorrida(pa, l.dir, c.ts, c.jefeId);

  // TERM/INT (o el pedido de cierre del canal de control): bajar al claude con nosotros y salir 130.
  let matado = false;
  const matar = () => {
    if (matado) return;
    matado = true;
    l.matado = true;
    if (l.hijo) {
      try {
        matarArbol(l.hijo, "SIGTERM", { plat: pa.plat });
      } catch {
        /* ya no estaba */
      }
    }
  };
  const escuchar = o.senalesProceso ?? pa.plat !== "win32";
  if (escuchar) {
    process.on("SIGTERM", matar);
    process.on("SIGINT", matar);
  }
  o.senal?.addEventListener("abort", matar);
  if (o.senal?.aborted) matar();

  // Al 100 %, `claude -p` no se corta si la cuenta tiene uso extra: sigue y se cobra aparte sin avisar (con `--output-format json` no llega el
  // `rate_limit_event`). Se mira lo que Trama ya guarda; con lectura vieja se pide una nueva por `get_usage` (sin cortar a ciegas si falla).
  // Al detener, si no baja tras el primer SIGTERM, repite el corte y termina con SIGKILL al árbol verificado de este proceso (en Windows,
  // `taskkill /T /F` vía `matarArbol`), comprobando que cada PID sigue siendo el mismo proceso y sin tocar a nadie más.
  const vigilarUso = (inicioDelHijo: () => string | undefined): (() => void) => {
    // lo que se paga con créditos no gasta la ventana del plan
    if (l.pagoApi) return () => {};
    if ((c.motor ?? "claude") !== "claude" || c.local) return () => {};
    const ou = o.uso ?? {};
    const relojAhoraS = ou.ahoraS ?? ahoraS;
    const mirarMs = ou.mirarMs ?? (Number(pa.env.PA_USO_MIRAR_S) || 30) * 1000;
    const graciaTermMs = ou.graciaTermMs ?? USO_GRACIA_TERM_MS;
    const graciaKillMs = ou.graciaKillMs ?? USO_GRACIA_KILL_MS;
    const reintentoUsoS = ou.reintentoUsoS ?? USO_REINTENTO_S;
    const noTocar = ancestrosPropios(pa.plat);
    const usoVivo = pa.env.PA_USO_VIVO !== "0" && (pa.env.PA_USO_VIVO === "1" || Boolean(o.claude) || process.env.TRAMA_AISLAR !== "1");
    const pedirFn = ou.pedir ?? (usoVivo ? (senal: AbortSignal) => pedirUsoClaude(pa, c, { claude: o.claude, timeoutMs: ou.timeoutPedirMs, senal }) : null);
    const leerInicio = ou.inicioDe ?? ((pid: number) => (pa.plat === "linux" ? inicioDe(pid, { plat: "linux" }) : undefined));
    const listarArbol = ou.arbol ?? ((pid: number) => {
      try {
        return arbol(pid, { plat: pa.plat });
      } catch {
        return [pid];
      }
    });
    const senalFn = ou.senal ?? ((pid: number, s: NodeJS.Signals) => process.kill(pid, s));
    const matarArbolFn = ou.matarArbol ?? ((pid: number, s: NodeJS.Signals) => matarArbol(pid, s, { plat: pa.plat }));
    const esElMismo = (pid: number, ini: string | undefined): boolean => {
      if (!Number.isInteger(pid) || pid <= 1 || noTocar.has(pid)) return false;
      if (ou.vivo) return ou.vivo(pid, ini);
      // En Linux sin `starttime` no se puede probar que el PID no se recicló: no se señala.
      if (pa.plat === "linux" && ini === undefined) return false;
      return vivo(pid, ini, { plat: pa.plat });
    };

    let activo = true;
    let pidiendo = false;
    let ultimoPedidoS = 0;
    let pausaS = 0;
    let soltarMarca: (() => void) | null = null;
    let tSegundo: NodeJS.Timeout | undefined;
    let tKill: NodeJS.Timeout | undefined;
    let abortarUso: AbortController | null = null;

    const detenerPorTope = (tope: AlTope) => {
      if (!activo || matado || !l.hijo || l.topeUso) return;
      const pid = l.hijo;
      const ini = inicioDelHijo();
      if (!esElMismo(pid, ini)) return;
      abortarUso?.abort();
      abortarUso = null;
      l.topeUso = tope;
      io.err(`pa: el uso de Claude llegó al 100 % (${fraseDeVentana(tope.ventana)}): detengo el worker de '${c.slug}' para que no gaste por fuera de la suscripción.\n`);

      if (pa.plat === "win32") {
        const cortarWin = (s: NodeJS.Signals): boolean => {
          if (!activo || matado || l.hijo !== pid || !esElMismo(pid, inicioDelHijo())) return false;
          try {
            matarArbolFn(pid, s);
          } catch {
            /* ya no estaba */
          }
          return true;
        };
        if (!cortarWin("SIGTERM")) return;
        tSegundo = setTimeout(() => {
          if (!cortarWin("SIGKILL")) return;
          tKill = setTimeout(() => {
            if (!cortarWin("SIGKILL")) return;
            io.err(`pa: el worker de '${c.slug}' no bajó tras el aviso por cupo: vuelvo a cortar su árbol.\n`);
          }, graciaKillMs);
          tKill.unref();
        }, graciaTermMs);
        tSegundo.unref();
        return;
      }

      // Linux / POSIX: anotar el árbol y sus `starttime` para no tocar procesos ajenos ni PIDs reciclados.
      const rastreados = new Map<number, string | undefined>([[pid, ini]]);
      const recolectar = () => {
        for (const p of listarArbol(pid)) {
          if (!Number.isInteger(p) || p <= 1 || noTocar.has(p) || rastreados.has(p)) continue;
          rastreados.set(p, leerInicio(p));
        }
      };
      const senalarArbol = (senales: NodeJS.Signals[]): number => {
        const raizViva = l.hijo === pid && esElMismo(pid, inicioDelHijo());
        if (raizViva) recolectar();
        // Hijos/nietos primero (en orden inverso al BFS), la raíz al final sólo si sigue siendo el mismo proceso.
        const orden = [...rastreados.keys()].filter((p) => p !== pid).reverse();
        if (raizViva) orden.push(pid);
        let enviadas = 0;
        for (const p of orden) {
          const pIni = p === pid ? inicioDelHijo() : rastreados.get(p);
          if (!esElMismo(p, pIni)) continue;
          let paso = false;
          for (const s of senales) {
            try {
              senalFn(p, s);
              paso = true;
            } catch {
              /* ya no estaba */
            }
          }
          if (paso) enviadas++;
        }
        return enviadas;
      };

      // Primer corte: SIGTERM al proceso raíz (si responde bien, cierra ordenado con sus hijos).
      recolectar();
      try {
        senalFn(pid, "SIGTERM");
      } catch {
        /* ya no estaba */
      }

      tSegundo = setTimeout(() => {
        if (!activo || matado || l.hijo !== pid) return;
        if (!senalarArbol(["SIGTERM", "SIGCONT"])) return;
        tKill = setTimeout(() => {
          if (!activo || matado || l.hijo !== pid) return;
          if (senalarArbol(["SIGKILL"]) > 0) {
            io.err(`pa: el worker de '${c.slug}' no bajó tras el aviso por cupo: corto su árbol con SIGKILL.\n`);
          }
        }, graciaKillMs);
        tKill.unref();
      }, graciaTermMs);
      tSegundo.unref();
    };

    const revisar = () => {
      if (!activo || matado || !l.hijo || l.topeUso) return;
      const ahora = relojAhoraS();
      const uso = leerUsoClaude(pa.state, c.cuenta, pa.env, pa.home);
      const tope = usoAlTope(uso, c.modelo, ahora, USO_FRESCO_S);
      if (tope) {
        detenerPorTope(tope);
        return;
      }
      if (!pedirFn || pidiendo || !usoNecesitaRefresco(uso, c.modelo, ahora, USO_FRESCO_S)) return;
      if (ultimoPedidoS > 0 && ahora - ultimoPedidoS < pausaS) return;
      const soltar = marcarPedido(pa.state, c.cuenta);
      if (!soltar) return;
      // Otro worker pudo guardar su lectura entre la mirada de arriba y la marca.
      if (!usoNecesitaRefresco(leerUsoClaude(pa.state, c.cuenta, pa.env, pa.home), c.modelo, ahora, USO_FRESCO_S)) return soltar();
      soltarMarca = soltar;
      pidiendo = true;
      const ac = new AbortController();
      abortarUso = ac;
      void pedirFn(ac.signal).then(
        async (nueva) => {
          pidiendo = false;
          if (abortarUso === ac) abortarUso = null;
          ultimoPedidoS = relojAhoraS();
          pausaS = nueva ? USO_CERCA_S : reintentoUsoS;
          if (!activo || matado || !l.hijo || l.topeUso || !nueva) return soltar();
          // La marca se suelta recién con la lectura en disco, para que la use el otro.
          await guardarUsoFresco(pa, c.cuenta, nueva);
          soltar();
          if (!activo || matado || !l.hijo || l.topeUso) return;
          const topeNuevo = usoAlTope(nueva, c.modelo, relojAhoraS(), USO_FRESCO_S);
          if (topeNuevo) detenerPorTope(topeNuevo);
        },
        () => {
          pidiendo = false;
          if (abortarUso === ac) abortarUso = null;
          ultimoPedidoS = relojAhoraS();
          pausaS = reintentoUsoS;
          soltar();
        },
      );
    };

    const reloj = setInterval(revisar, mirarMs);
    reloj.unref();
    return () => {
      activo = false;
      clearInterval(reloj);
      clearTimeout(tSegundo);
      clearTimeout(tKill);
      abortarUso?.abort();
      abortarUso = null;
      soltarMarca?.();
    };
  };

  const correr = async (): Promise<number> => {
    if (matado) return 130;
    let hijoInicio: string | undefined;
    const capturarInicio = (pid: number) => {
      if (o.uso?.inicioDe) {
        hijoInicio = o.uso.inicioDe(pid);
        return;
      }
      if (pa.plat === "linux") {
        hijoInicio = inicioDe(pid, { plat: "linux" });
        return;
      }
      if (pa.plat === "win32") {
        // Sin bloquear el arranque: captura `StartTime` en segundo plano para comprobar identidad antes de `taskkill`.
        execFile(
          "powershell",
          ["-NoProfile", "-NonInteractive", "-Command", `$ErrorActionPreference='SilentlyContinue'; $p = Get-Process -Id ${pid} -ErrorAction SilentlyContinue; if ($p) { try { $p.StartTime.ToFileTimeUtc() } catch {} }`],
          { encoding: "utf8", windowsHide: true, timeout: 10_000 },
          (_e, out) => {
            const t = String(out ?? "").trim();
            if (l.hijo === pid && /^\d+$/.test(t)) hijoInicio = t;
          },
        );
      }
    };
    const alArrancar = (pid: number) => {
      l.hijo = pid;
      hijoInicio = undefined;
      capturarInicio(pid);
      escribirRunning(l);
      if (matado) matar();
    };
    l.topeUso = undefined;
    // ¿Esta llamada la pagan los créditos de API? (creditos-claude.ts; apagado de fábrica)
    let pago: Pago | null = null;
    const conCreditos = modo !== "nunca" && conClaude(c) && !c.local && c.motor !== "ollama";
    if (conCreditos && (modo === "siempre" || c.sinPlan)) {
      const p = await prepararPago(ctx, {
        id: c.ts,
        args: l.args,
        settings: settingsDe(configClaudeDe(pa, c), c.rutaTrabajo),
        hooks: pa.hooks ?? path.join(path.dirname(pa.bin), "hooks"),
        node: o.hooks?.node,
      });
      if (!("no" in p)) pago = p;
      else {
        // sin créditos vuelve al plan, salvo que al plan no le entre: ahí no se lanza
        const lleno = c.sinPlan || claudeSinLugar(pa.state, c.cuenta, c.modelo, pa.env, pa.home, ahoraS());
        io.err(`pa: no uso los créditos de API: ${p.no}. ${lleno ? "Y al plan no le entra: no lanzo." : "Va con el plan."}\n`);
        if (lleno) {
          l.sinPago = true;
          return 76;
        }
      }
    } else if (c.sinPlan) {
      io.err("pa: al plan no le entra y los créditos de API están apagados: no lanzo.\n");
      l.sinPago = true;
      return 76;
    }
    const argsDelPlan = l.args;
    l.pagoApi = pago !== null;
    if (pago) {
      l.args = pago.args;
      io.err(`pa: esta llamada se paga con créditos de API (tope US$ ${pago.tope}), no con el plan.\n`);
    }
    const dejarDeMirar = vigilarUso(() => hijoInicio);
    const rc = await (o.ejecutar ? o.ejecutar(l, { alArrancar }) : correrClaude(l, { claude: o.claude, alArrancar })).finally(dejarDeMirar);
    l.hijo = null;
    l.args = argsDelPlan;
    // Terminó bien justo cuando se lo iba a detener: no hay corte.
    const fin = leerSalida(l.out);
    if (rc === 0 && typeof fin?.result === "string" && fin.is_error !== true) l.topeUso = undefined;
    // El motor ya salió pero la corrida sigue viva (decide si la retoma otro, espera el cupo o cierra): el `.running` pasa a nombre de pa,
    // así nadie la da por muerta ni le poda la rama todavía vacía (`ramaEnUsoVivo`, worktrees.ts).
    escribirRunning(l);
    // Una tarea de fondo que termina después de la respuesta final deja en el `.json` sólo ese último mini-turno: se corrige
    // con el transcript antes de que nadie lo lea (despertar.ts). Nunca rompe a pa.
    try {
      const j = leerSalida(l.out);
      if (esDespertar(j)) corregirDespertar(l.out, transcriptDe(j, carpetaProyectos(pa)) || l.transcript, l.inicio * 1000 - 5000);
    } catch {
      /* el .json queda como estaba */
    }
    if (pago) {
      const r = await pago.terminar({ rc, out: l.out, err: l.err });
      l.pagadoUsd = (l.pagadoUsd ?? 0) + r.usd;
      io.err(`pa: créditos de API: esta llamada costó US$ ${r.usd.toFixed(2)}.\n`);
      if (r.corte) io.err(`pa: la API ${r.corte === "saldo" ? "dijo que no queda saldo" : "rechazó la clave"}: corto los créditos de API y no reintento con ellos.\n`);
      if (r.topeAlcanzado) io.err(`pa: llegó al tope de US$ ${pago.tope} de esta llamada. Para darle más: --max-budget-usd.\n`);
    }
    if (conCreditos) await anotarPago(l);
    return rc;
  };

  let intentoCommit = false;
  const guardarCambios = async () => {
    if (intentoCommit || (c.motor !== "codex" && c.motor !== "grok") || c.leer || !c.usaWorktree || !c.tengoLock) return;
    intentoCommit = true;
    try {
      await commitearCambiosDelWorker({ pa, proyecto: c.proyecto, ruta: c.ruta, slug: c.slug, dir: l.dir, ts: c.ts }, c.rutaTrabajo, c.rama);
    } catch (e) {
      io.err(`pa: no pude commitear los cambios del worker ${c.ts}: ${(e as Error).message}\n`);
    }
  };

  const bajarRestos = async () => {
    // Lo que el worker dejó corriendo (un servidor de prueba, un script de espera) se baja si está en el cgroup de pa; lo que no se
    // puede bajar se avisa (procesos-corrida.ts). Nunca rompe a pa.
    try {
      // lo del scope de la corrida (limpiar-scope.ts) se baja primero; lo que quede con la etiqueta, por el cgroup (procesos-corrida.ts)
      const dejar = dejarVivos({ ...pa.env, ...l.envClaude });
      if (!dejar && l.conScope) io.err(avisoLimpiados(await limpiarScope({ plat: pa.plat, unidad: unidadDeCorrida(c.ts), env: { ...pa.env, ...l.envClaude } })));
      const q = await quedaronAlTerminar(c.ts, { plat: pa.plat, graciaMs: o.graciaProcesosMs });
      if (q.length && !dejar) {
        const bajados = await bajarDeCorrida(c.ts, { plat: pa.plat });
        io.err(avisoBajados(c.ts, bajados));
        io.err(avisoQuedaron(c.ts, procesosDeCorrida(c.ts, { plat: pa.plat }).filter((p) => !bajados.some((b) => b.pid === p.pid))));
      } else io.err(avisoQuedaron(c.ts, q));
      io.err(avisoServicios(c.ts, c.usaWorktree ? serviciosDeCorrida(c.rutaTrabajo, { plat: pa.plat }) : []));
    } catch {
      /* sin aviso */
    }
  };

  let topeTurnos = false;
  const salir = async (rc: number, entregarResultado?: () => Promise<void>) => {
    if (escuchar) {
      process.off("SIGTERM", matar);
      process.off("SIGINT", matar);
    }
    o.senal?.removeEventListener("abort", matar);
    await guardarCambios();
    await bajarRestos();
    const autopsia = await guardarAutopsia(l.out, {
      proj,
      rc,
      transcript: l.transcript,
      modelo: c.modelo,
      effort: c.ocEffort || c.esfuerzo,
      motor: c.motor === "dsh" && esOpencode(c.modelo) ? "opencode" : c.motor || "claude",
      topeTurnos,
      limiteSesion: rc === 76 || rc === 97 || l.cupoCorte === true,
    }).catch(() => "");
    await alSalir(l, rc, g, entregarResultado);
    if (autopsia) io.out(`autopsia: ${autopsia}\n`);
    return rc;
  };

  const res = () => textoResultado(leerSalida(l.out));
  const esError = () => leerSalida(l.out)?.is_error === true;
  const fallo = (rc: number) => rc !== 0 || esError() || l.topeUso !== undefined;
  const leerErr = () => {
    try {
      return readFileSync(l.err, "utf8");
    } catch {
      return "";
    }
  };
  const proj = carpetaProyectos(pa);
  const delta = () => deltaSucios(c.rutaTrabajo, c.baseDelta, l.inicio, pa.state, pa.env);
  const conPa = (msg: string) =>
    msg
      .split("\n")
      .filter((x, i, a) => x !== "" || i < a.length - 1)
      .map((x) => `pa: ${x}\n`)
      .join("");
  /** Terminó y dejó archivos sin commitear: su rama está incompleta, y el RESULTADO solo no lo dice. */
  const avisoSueltos = async (): Promise<string> => {
    // Un `__pycache__` o un `.env` no se le piden: no van en ningún commit.
    const rs = await commiteables((a) => git(a, { cwd: c.rutaTrabajo, env: pa.env }), c.rutaTrabajo, (await suciosDe(c.rutaTrabajo, pa.state, pa.env)).map(rutaPorcelain));
    if (!rs.length) return "";
    const cuales = rs.slice(0, 5).join(", ") + (rs.length > 5 ? "…" : "");
    const grandes = await grandesDe(c.rutaTrabajo, pa.state, pa.env);
    const enormes = grandes.length ? ` ${grandes.join(", ")}: muy grande para saber si es código o lo armó una herramienta. Si la arma una herramienta, va en el .gitignore; si es trabajo, la tiene que commitear el worker.` : "";
    return `pa: OJO: terminó con ${rs.length} archivo(s) sin commitear (${cuales}): a su rama le faltan.${enormes} Cerralo con: pa '${c.proyecto}' --seguir --id ${c.ts} 'commiteá lo que hiciste y reportá'.\n`;
  };
  const verificarResultado = async () => {
    if (!pa.env.PA_INTENTO_OBJETIVO) {
      const j = leerSalida(l.out);
      if (typeof j?.result === "string") {
        const cabecera = /^[*#> \t-]*RESULTADO[*]*:[^\r\n]*/m.exec(j.result);
        if (cabecera) {
          try {
            const directo = c.sinCopia ? `pa: trabajó directo sobre tus archivos, sin copia para volver atrás (${c.sinCopia}).\n` : "";
            const aviso = c.usaWorktree
              ? await verificarBrief({ ...pa, env: { ...pa.env, [VAR_CORRIDA]: c.ts } }, c.tareaJefe, c.rutaTrabajo, j.result, rutaGuardia(pa), (v) => (v?.ocupado ? hiloPoner(l.dir, c.ts, "verificacion", "ocupado") : undefined))
              : "sin comando verificable (corrida sin worktree)";
            // Se mira al final: lo que haya creado el propio chequeo también frena a --integrar.
            const sueltos = c.usaWorktree ? await avisoSueltos() : "";
            // El RESULTADO viaja también por --esperar y al líder. Conservá el bloque VERIFICACION del worker.
            const i = cabecera.index + cabecera[0].length;
            j.result = `${j.result.slice(0, i)}\n${directo}${sueltos}${aviso}${j.result.slice(i)}`;
            escribirAtomicoSync(l.out, JSON.stringify(j));
          } catch {
            /* El aviso nunca cambia el código de salida de la corrida. */
          }
        }
      }
    }
  };
  const mostrar = async () => {
    io.out(await mostrarResultado(l.out, { proj, env: pa.env, solapamiento: g.solapamiento }));
  };

  let rc = await correr();
  if (matado) {
    io.err(`pa: matado; el worker de '${c.slug}' también.\n`);
    return salir(130);
  }
  if (l.sinPago) {
    l.finPorCupo = true;
    return salir(76);
  }

  // sin cupo, al arrancar o a la mitad: lo decide quien tenga reparto (hasta 3 veces). Antes se baja lo que dejó el intento cortado.
  for (let i = 1; i <= 3 && g.relanzarPorCupo && !l.pagoApi && fallo(rc); i++) {
    await bajarRestos();
    const sigue = await g.relanzarPorCupo(l, i);
    if (matado) {
      // El apagado (o cualquier TERM que no sea de `--parar` ni `--matar`: ésos borran la espera antes de la señal) no cancela nada: queda
      // anotada y la relanza Trama. En Windows el pedido de parar llega por el canal (`o.senal`).
      l.esperaCupo = !o.senal?.aborted && leerEspera(l.dir, c.ts)?.esperando === true;
      return salir(130);
    }
    if (!sigue) break;
    l.settings = ajustarSkills(pa, configClaudeDe(pa, l.c), l.c, usaSkills(l.c, pa), settingsWorker(pa, {
      hb: l.hb,
      leer: l.c.leer,
      espejo: l.c.espejo,
      variante: o.hooks?.variante,
      node: o.hooks?.node,
      configClaude: configClaudeDe(pa, l.c),
      modelo: l.c.modelo,
      autocompact: l.c.autocompact,
      local: Boolean(l.c.local) || l.c.motor === "ollama",
      preset: l.c.preset,
      tipo: l.c.tipo,
      cwd: conClaude(l.c) ? l.c.rutaTrabajo : undefined,
    }));
    l.args = argsClaude(pa, l.c, { contrato: l.contrato, settings: l.settings, nombre: l.nombreWorker });
    escribirRunning(l);
    rc = await correr();
  }

  // -m a,b,c con --async: un corte de OpenCode (97) sin trabajo hecho pasa al siguiente de la lista EN ESTA corrida (mismo id y puesto)
  while (g.relanzarPorFallback && fallo(rc) && c.motor === "dsh" && esOpencode(c.modelo) && dshSinCupo(l.err, res())) {
    await g.enfriar?.(c.modelo, colaDe(l.err) + res()).catch(() => {});
    if (!(await g.relanzarPorFallback(l))) break;
    escribirRunning(l);
    rc = await correr();
  }

  if (fallo(rc)) {
    const texto = res();
    // 00. Codex cortó por cupo del plan: se marca el grupo agotado hasta el reset (reparto lo saltea y `-m codex:*` no arranca) y la
    // corrida no cuenta como fallo del modelo en medicion.tsv. La salida sigue como cualquier fallo.
    const hastaCodex = c.motor === "codex" && !l.cupoCorte ? codexAgotadoHasta(`${leerErr()}\n${texto}`, pa.env, Math.floor(Date.now() / 1000)) : null;
    if (hastaCodex !== null) {
      l.cupoCorte = true;
      const dicho = codexResetDicho(`${leerErr()}\n${texto}`, pa.env, Math.floor(Date.now() / 1000));
      const hasta = dicho === null ? undefined : new Date(dicho * 1000).toISOString();
      await g.agotar?.(c.modelo, { cuenta: c.cuenta || undefined, hasta }).catch(() => {});
      io.err(`pa: Codex cortó por cupo con ${c.modelo}: lo marco agotado en reparto ${hasta ? `hasta ${hasta}` : "hasta que vuelva la ventana llena"} o hasta que una lectura nueva diga que hay lugar.\n`);
    }
    // 00 bis. Grok no da una lectura de su cupo: el error de límite es lo único que se sabe. Queda agotado hasta la hora que diga, o un plazo corto.
    const hastaGrok = c.motor === "grok" && !l.cupoCorte ? grokAgotadoHasta(errorDeGrok(leerSalida(l.out), colaDe(l.err)), pa.env, Math.floor(Date.now() / 1000)) : null;
    if (hastaGrok !== null) {
      l.cupoCorte = true;
      const hasta = new Date(hastaGrok * 1000).toISOString();
      await g.agotar?.(c.modelo, { cuenta: c.cuenta || undefined, hasta }).catch(() => {});
      io.err(`pa: Grok cortó por el límite de uso con ${c.modelo}: lo marco agotado en reparto hasta ${hasta}.\n`);
    }
    // 0. OpenCode cortó por límite de uso (los gratis lo hacen seguido): código propio, y ESE modelo queda enfriado en reparto.
    if (c.motor === "dsh" && esOpencode(c.modelo) && dshSinCupo(l.err, texto)) {
      await g.enfriar?.(c.modelo, colaDe(l.err) + texto).catch(() => {});
      io.err(`pa: OpenCode cortó por límite de uso con ${c.modelo}: lo enfrío ${esNvidia(c.modelo) ? `${minutosEnfriarNvidia(pa.env)} min (NVIDIA NIM limita por minuto)` : `${pa.env.PA_ENFRIAR_HORAS || "5"} h`} en reparto. Probá con otro modelo (-m a,b,c pasa solo al siguiente).\n`);
      io.err(`${texto}\n`);
      l.finPorCupo = true;
      return salir(97);
    }
    // 1. límite de sesión de la suscripción: no se arregla reintentando.
    const deClaude = (c.motor === undefined || c.motor === "claude") && (l.topeUso !== undefined || esLimiteDeClaude(texto, leerSalida(l.out)));
    if (!l.pagoApi && (deClaude || texto.includes("session limit"))) {
      const suelta = epochReset(texto, pa.env);
      const hasta = l.topeUso ? l.topeUso.hasta : deClaude ? vuelveDeClaude(texto, suelta, Date.now(), pa.env.TZ || undefined) : suelta;
      // el límite propio de una familia (Fable) frena sólo a sus modelos, no a la cuenta
      const familia = deClaude ? familiaCortada(l.topeUso ? fraseDeVentana(l.topeUso.ventana) : texto, c.modelo) : "";
      const retomas = leerEspera(l.dir, c.ts)?.retomas ?? 0;
      if (!l.esperaCupo && retomas >= MAX_RETOMAS) io.err(`pa: límite de Claude: la corrida ya siguió sola ${retomas} veces y se volvió a cortar; no insisto.\n`);
      if (!l.esperaCupo && retomas >= MAX_RETOMAS) await hiloPoner(l.dir, c.ts, "cupo_retomas", String(retomas)).catch(() => {});
      if (hasta !== null) {
        try {
          writeFileSync(familia ? archivoLimiteFamilia(pa.state, c.cuenta, familia) : limiteDe(pa, c.cuenta), String(hasta));
        } catch {
          /* nada */
        }
        io.err(`pa: límite de ${familia ? `la familia ${familia} (los demás modelos de Claude siguen)` : "sesión de la suscripción"}. Se libera ${horaMinuto(hasta, pa.env.TZ)}. Sesión de '${c.slug}' INTACTA.\n`);
      } else {
        io.err(`pa: límite de sesión de la suscripción (no pude parsear la hora de reset). Sesión de '${c.slug}' INTACTA.\n`);
      }
      io.err(`${texto}\n`);
      l.finPorCupo = true;
      return salir(76);
    }
    // 2. 529: server-side y temporal. Un reintento, con el MISMO sid.
    if (texto.includes("529") || texto.includes("Overloaded")) {
      io.err("pa: API sobrecargada (529). Reintento único en 60s…\n");
      await dormir(o.espera529Ms ?? 60_000);
      rc = await correr();
      if (fallo(rc)) {
        io.err(`pa: sigue sobrecargada. Sesión de '${c.slug}' INTACTA, reintentá más tarde.\n`);
        io.err(`${res()}\n`);
        return salir(77);
      }
    }
  }

  // 3. la sesión guardada ya no existe: el ÚNICO caso donde relanzar limpio es correcto.
  const sinGrok = c.motor === "grok" && grokSinConversacion(errorDeGrok(leerSalida(l.out), leerErr()));
  if (fallo(rc) && c.resume && (sinGrok || leerErr().includes("No conversation found with session ID"))) {
    if (sinGrok) {
      io.err(`pa: la sesión de Grok de '${c.slug}' no existe (se cortó antes de crearla o se borró); arranco una sesión nueva en la misma rama.\n`);
      c.tarea += `\n\n---\nLa conversación anterior de esta tarea no se guardó. Seguís en la misma rama${c.rama ? ` (${c.rama})` : ""} y la misma carpeta: mirá lo que ya está hecho (git log ${c.base || "HEAD"}..HEAD, git status) antes de seguir.`;
      const original = c.origen && leerCampo(path.join(l.dir, `${c.origen}.hilo`), "tarea");
      if (original && original !== plano(c.tareaJefe)) c.tarea += `\n\nLa tarea original de esa conversación era:\n${original}`;
    } else io.err(`pa: la sesión guardada de '${c.slug}' ya no existe; arranco una limpia.\n`);
    if (!c.leer) rmSync(l.sfile, { force: true });
    c.resume = false;
    c.sid = randomUUID();
    escribirSidCorrida(l, c.sid);
    l.transcript = path.join(proj, escapar(c.rutaTrabajo), `${c.sid}.jsonl`);
    const i = l.args.indexOf("--resume");
    if (i >= 0) l.args.splice(i, 2, "--session-id", c.sid);
    escribirRunning(l);
    rc = await correr();
  }

  // 3b. se quedó sin turnos: auto-cierre con un resume corto, y si no, 78.
  if (campoJson(leerSalida(l.out), "subtype") === "error_max_turns") {
    topeTurnos = true;
    const nuevoSid = campoJson(leerSalida(l.out), "session_id");
    if (nuevoSid) {
      guardarSesion(l, nuevoSid);
      escribirSidCorrida(l, nuevoSid);
    }
    io.err(`${res()}\n`);
    io.err(statsResultado(leerSalida(l.out), proj));
    io.err(`pa: el worker de '${c.slug}' se quedó sin turnos (tope ${c.maxTurns || "?"}).\n`);
    if (nuevoSid && !pa.env.PA_CIERRE && !c.leer) {
      io.err(`pa: lo cierro solo (resume de hasta ${CIERRE_TURNOS} turnos)…\n`);
      const previo = path.join(l.dir, `${c.ts}.sin-turnos.json`);
      try {
        writeFileSync(previo, readFileSync(l.out));
      } catch {
        /* nada */
      }
      l.jsonPrevio = previo;
      if (c.motor === "grok") l.cierre = { sid: nuevoSid };
      l.args = argsCierre(pa, c, { contrato: l.contrato, settings: l.settings, nombre: l.nombreWorker, sid: nuevoSid });
      l.envClaude = { ...l.envClaude, PA_MAX_TURNS: String(CIERRE_TURNOS), PA_CIERRE: "1" };
      rmSync(`${l.hb}.turnos`, { force: true });
      rc = await correr();
      if (!fallo(rc) && res().includes("RESULTADO:")) {
        io.err("pa: cerrado. (El worker se había quedado sin turnos; esto es el resultado del cierre.)\n");
        await guardarCambios();
        await verificarResultado();
        const s2 = campoJson(leerSalida(l.out), "session_id");
        if (s2) guardarSesion(l, s2);
        io.err(conPa((await delta()).msg));
        return salir(0, mostrar);
      }
      io.err(`pa: el cierre automático tampoco terminó bien${c.motor === "grok" ? ": faltó el RESULTADO" : ""}.\n`);
    } else if (c.motor === "grok" && !nuevoSid) io.err("pa: faltó el RESULTADO y Grok no dijo qué sesión retomar: no lo relanzo.\n");
    io.err(conPa((await delta()).msg));
    io.err(`pa: para cerrarlo a mano: pa '${c.proyecto}' --seguir${c.puesto === "aca" ? " --aca" : ""} --id ${c.ts} 'commiteá lo que hiciste y reportá'.\n`);
    return salir(78);
  }

  // 3c. la instalación de claude se rompió: código propio y el arreglo escrito.
  if (fallo(rc) && (c.motor === undefined || c.motor === "claude" || c.motor === "ollama") && (rc === 127 || esClaudeRoto(leerErr()))) {
    const rcC = claudeRc(pa);
    io.err(claudeFalla(pa, rcC, leerErr()));
    return salir(rcC);
  }

  // 4. cualquier otro fallo: el motivo de verdad (.result), sin tocar la sesión guardada.
  if (fallo(rc)) {
    io.err(`pa: el worker de '${c.slug}' falló.\n`);
    const texto = res();
    if (texto) io.err(`${texto}\n`);
    else {
      const ls = leerErr().split("\n");
      if (ls[ls.length - 1] === "") ls.pop();
      io.err(ls.slice(-20).map((x) => `${x}\n`).join(""));
    }
    return salir(1);
  }

  // --- salida
  // El resumen de la rama ya tiene que contar el commit antes de anunciar que la corrida terminó.
  await guardarCambios();
  await verificarResultado();
  const nuevoSid = campoJson(leerSalida(l.out), "session_id");
  if (nuevoSid) guardarSesion(l, nuevoSid);

  if (!res().includes("RESULTADO:")) {
    io.err(`pa: el worker de '${c.slug}' terminó SIN el bloque RESULTADO (arriba está lo que dijo).\n`);
    const d = await delta();
    const msg = d.msg.replace(/\n$/, "");
    if (d.hay) io.err(`pa: ${msg} Cerralo con: pa '${c.proyecto}' --seguir${c.puesto === "aca" ? " --aca" : ""} --id ${c.ts} 'commiteá lo que hiciste y reportá'.\n`);
    else io.err(`pa: ${msg} No hay nada que cerrar. Si te mandó el resultado por SendMessage, ése es el bueno; si no, pedíselo con: pa '${c.proyecto}' --seguir${c.puesto === "aca" ? " --aca" : ""} --id ${c.ts} 'reportá lo que hiciste'.\n`);
    return salir(78, mostrar);
  }

  return salir(0, async () => {
    await mostrar();
    if (c.resume && c.edadH != null && c.edadH >= 24) io.out(`— (retomaste una sesión de hace ${c.edadH}h; sin --seguir arranca limpia y pesa menos)\n`);
  });
}
