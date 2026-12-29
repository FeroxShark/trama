// Etapa 8 del port (motor/docs/port-windows-plan.md): lo que maneja corridas sin ser la corrida.
//   --async            relanzarse desacoplado (`lanzarAsync`) y volver apenas el hijo tomó puesto o hizo cola
//   --esperar          bloquear hasta que termine la corrida (o la más vieja del jefe) y entregar su resultado
//   --esperar-todos    cobrar todas las corridas async del jefe, de todos los proyectos
//   --estado           qué corre, qué está en cola, la RAM, las sesiones guardadas, lo sin verificar y los límites
//   --parar / --matar  en matar.ts
// Port de cmd_estado, cmd_esperar, cmd_esperar_todos y el bloque «async: relanzarse desacoplado» de motor/bin/pa: mismos textos,
// mismos códigos y los mismos archivos de estado. Lo prueban tests/cli-pa-async.test.ts y los casos `pa-async` de paridad.
//
// Corre suelto (`node async.ts --estado`, `--esperar …`, `--esperar-todos …`, `--parar <id>`, `<proyecto> --parar <id>`,
// `<proyecto> --matar [--leer] [--id ID]`) hasta que el despachador de `pa` en TS llame a estas funciones.
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { caminoDe, configTrama, homeDe, plataformaActual, type Plataforma } from "../../rutas.ts";
import { enScope, SLICE_PA, unidadNueva } from "../../scope.ts";
import { probar } from "../base/lock.ts";
import { lanzarSuelto } from "../base/proc.ts";
import { esPrincipal } from "../base/principal.ts";
import {
  ahoraS,
  carpetasDeProyecto,
  dormir,
  esArchivo,
  fechaHora,
  horaMinuto,
  idCorrida,
  kill0,
  leerCampo,
  leerTexto,
  listar,
  masViejoQue,
  pidCorridaVivo,
  proyectoDeId,
  rutaDeProyecto,
  runningVivo,
  slugCrudo,
  slugDe,
  transcurrido,
  workersSueltos,
  filaIntegrada,
} from "./corridas.ts";
import { bloqueDe } from "./decision-bloque.ts";
import { avisoSinEncierro } from "./encierro.ts";
import { ENV_PAGO_OK } from "./pago.ts";
import { avisoSinCelularDeLog } from "./ramas.ts";
import { leerSalida, textoResultado } from "./resultado-lanzar.ts";
import { topeAhora } from "./aviso-modo.ts";
import { cargaAlcanza } from "./carga.ts";
import { clasesMedidas, costoEstimadoMb } from "./memoria.ts";
import { ramAlcanza } from "./puestos.ts";
import { leerMuerte, muerteDe } from "./muerte.ts";
import { jefeDePa } from "../../jefe-vigente.ts";
import { Salida, jefeId, jefeNombre, prologo, salir, type Env, type Io, type Pa } from "./entorno.ts";
import { cmdParar, matarProyecto } from "./matar.ts";
import { cerrarSobrantes, listaDe, procesosPorCorrida } from "./procesos-corrida.ts";
import { claudeFalla, mostrarResultado } from "./resultado.ts";
import { pagaConCreditos, textoCreditos } from "./creditos-claude.ts";
import { podarRamaVaciaPorCorrida } from "./worktrees.ts";

/** Interno entre `--esperar-todos` y su `--esperar --id`: el resultado ya lo entregó otra espera. Nunca sale de pa. */
export const OTRA_ESPERA = 94;
/** Cuánto espera `--esperar`, con el resultado ya mostrado, a que la corrida termine de anotar sus preguntas en el tablero. */
const ESPERA_PREGUNTAS_MS = 8000;

/** Interruptor de la capacidad de workers en otra máquina: apagada por defecto hasta completar todos los pedazos. */
export const ENV_WORKERS_REMOTOS = "TRAMA_WORKERS_REMOTOS";
/** Variable de entorno con la máquina de origen del jefe remoto (ej. `laptop`). */
export const ENV_JEFE_MAQUINA = "PA_JEFE_MAQUINA";
/** Variable de entorno con el id de corrida reservado antes del fork (sólo con la capacidad encendida). */
export const ENV_ID_RESERVADO = "PA_ID_RESERVADO";
/** Código de salida cuando un id de corrida reservado ya fue reclamado antes: no se lanza un segundo hijo. */
export const ID_RECLAMADO = 89;

/** Variable interna: ruta del archivo temporal con la tarea para el hijo de `--async` (0600, se borra al leerla). */
export const ENV_TAREA_ASYNC = "PA_TAREA_ARCHIVO";
/** El commit que audita el hijo de un `--auditar --async`: no puede ir como `--auditar`, que armaría la tarea de nuevo. */
export const ENV_AUDITAR_SHA = "PA_AUDITAR_SHA";
/** Lo mismo para la lista de pedidos de un `--seguir-con --async` (`<id>.pedidos-async`, JSON). */
export const ENV_PEDIDOS_ASYNC = "PA_PEDIDOS_ARCHIVO";
/** Tope de un argumento en Linux (`MAX_ARG_STRLEN` = 128 KB, incluido el byte NUL final). */
export const TOPE_ARG_LINUX = 128 * 1024 - 1;
/** Tope de la línea de comandos entera en Windows (`CreateProcessW`: 32.767 caracteres, incluido el NUL final). */
export const TOPE_LINEA_WINDOWS = 32_767;

export interface ExcesoArgumentos {
  plat: Plataforma;
  /** Bytes UTF-8 del argumento más largo en Linux, o caracteres de la línea entera en Windows. */
  medida: number;
  /** Bytes UTF-8 del argumento (Linux) o de la línea entera (Windows). */
  bytes: number;
  /** El tope aplicado (bytes en Linux, caracteres en Windows). */
  tope: number;
}

/** Cómo cita libuv un argumento al armar la línea de `CreateProcessW` en Windows. */
function citarWin(a: string): string {
  if (!a) return '""';
  if (!/[\s"]/.test(a)) return a;
  return `"${a.replace(/(\\+)(?="|$)/g, "$1$1").replace(/"/g, '\\"')}"`;
}

/**
 * Mide si `[cmd, ...args]` supera el tope de argumentos del sistema:
 * - Linux/POSIX: cada argumento en bytes UTF-8 contra `tope` (default 131.071 bytes = 128 KB menos el NUL).
 * - Windows: toda la línea de comandos (`cmd` + todos los argumentos citados, contrato incluido) en caracteres contra `tope` (default 32.767, que incluye el NUL).
 */
export function excedeTopeArgumentos(
  cmd: string,
  args: readonly string[],
  plat: Plataforma = plataformaActual(),
  tope?: number,
  verbatim = false,
): ExcesoArgumentos | null {
  if (plat === "win32") {
    const limite = tope ?? TOPE_LINEA_WINDOWS;
    const linea = verbatim ? [citarWin(cmd), ...args].join(" ") : [cmd, ...args].map(citarWin).join(" ");
    if (linea.length >= limite) return { plat, medida: linea.length, bytes: Buffer.byteLength(linea, "utf8"), tope: limite };
    return null;
  }
  const limite = tope ?? TOPE_ARG_LINUX;
  let max = 0;
  for (const a of [cmd, ...args]) {
    const b = Buffer.byteLength(a, "utf8");
    if (b > max) max = b;
  }
  return max > limite ? { plat, medida: max, bytes: max, tope: limite } : null;
}

/** Mensaje claro cuando los argumentos superan el tope del sistema: cuánto miden, cuál es el tope y qué hacer. */
export function mensajeTopeArgumentos(e: ExcesoArgumentos, quien = ""): string {
  const a = quien ? ` '${quien}'` : "";
  if (e.plat === "win32") {
    return `pa: no lanzo${a}: la línea de comandos (contrato incluido) mide ${e.medida} caracteres (${e.bytes} bytes) y supera el tope de Windows (${e.tope} caracteres). Pasá el encargo largo por archivo (indicando la ruta para leerlo) o acortalo.\n`;
  }
  const kb = Math.ceil(e.medida / 1024);
  const topeKb = Math.round((e.tope + 1) / 1024);
  return `pa: no lanzo${a}: un argumento (contrato incluido) mide ${e.medida} bytes (~${kb} KB) y supera el tope del sistema (${e.tope} bytes, ~${topeKb} KB por argumento). Pasá el encargo largo por archivo (indicando la ruta para leerlo) o acortalo.\n`;
}

const MAQUINA_ID_RE = /^[a-z][a-z0-9-]{0,15}$/;
const ID_RESERVADO_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/;
const JEFE_ID_REMOTO_RE = /^[A-Za-z0-9._-]{1,128}$/;
const RASTROS_CORRIDA = ["reclamo", "pid", "log", "jefe", "leer", "cola", "puesto", "corrida", "hilo", "listo", "entregado", "sid", "json", "tarea"] as const;

const planoLinea = (t: string, max = 2000) => t.replace(/[\r\n]+/g, " ").slice(0, max);

/** Archivo de config de la capacidad: `~/.config/trama/workers-remotos.json` (en Windows, `%LOCALAPPDATA%\trama\config\`). */
export const ARCHIVO_WORKERS_REMOTOS = "workers-remotos.json";

/** ¿Dice `{"activada": true}` el archivo de config? Cualquier error (no existe, JSON roto, tipo raro) da falso. */
function activadaEnArchivo(env: Env): boolean {
  try {
    const plat = plataformaActual();
    const ruta = caminoDe(plat).join(configTrama(env, homeDe(env, plat), plat), ARCHIVO_WORKERS_REMOTOS);
    const j = JSON.parse(readFileSync(ruta, "utf8")) as unknown;
    return Boolean(j) && typeof j === "object" && !Array.isArray(j) && (j as Record<string, unknown>).activada === true;
  } catch {
    return false;
  }
}

/**
 * ¿Está encendida la capacidad de workers en otra máquina? Apagada por defecto. Manda la variable si está definida
 * (`1` enciende, cualquier otro valor apaga); si no, cuenta `activada: true` del archivo. Lee el archivo en cada llamada
 * (es chico: sin caché, así un cambio se ve al toque).
 */
export const workersRemotosActivos = (env: Env): boolean => {
  const v = env[ENV_WORKERS_REMOTOS];
  if (v !== undefined) return v === "1";
  return activadaEnArchivo(env);
};

export const maquinaRemotaValida = (m: string): boolean => MAQUINA_ID_RE.test(m);
export const idReservadoValido = (id: string): boolean => ID_RESERVADO_RE.test(id) && !id.includes("..");
export const jefeIdRemotoValido = (id: string): boolean => JEFE_ID_REMOTO_RE.test(id);

export type ContextoRemoto =
  | { ok: true; jefe: string; jefeId: string; jefeMaquina: string; idReservado: string }
  | { ok: false; codigo: number; mensaje: string };

/**
 * Resuelve y valida el jefe (local o remoto) y el id reservado.
 * Falla cerrado (código 2) si se pide jefe remoto con la capacidad apagada, si algún identificador es inválido o si hay
 * conflicto entre fuentes. Un id reservado con jefe local no la necesita: así `lanzar_worker` (cli/mcp-trama.ts) no lanza dos. Con jefe remoto nunca cae al árbol de procesos local.
 */
export function resolverContextoRemoto(pa: Pa, idReservadoPedido?: string): ContextoRemoto {
  const maq = pa.env[ENV_JEFE_MAQUINA] ?? "";
  const idEnv = pa.env[ENV_ID_RESERVADO] ?? "";
  const idPed = idReservadoPedido ?? "";
  if (idPed && idEnv && idPed !== idEnv) {
    return { ok: false, codigo: 2, mensaje: "pa: el id reservado del pedido no coincide con PA_ID_RESERVADO.\n" };
  }
  const idReservado = idPed || idEnv;
  if (!maq && !idReservado) {
    return { ok: true, jefe: jefeNombre(pa), jefeId: jefeId(pa), jefeMaquina: "", idReservado: "" };
  }
  if (maq && !workersRemotosActivos(pa.env)) {
    return { ok: false, codigo: 2, mensaje: `pa: la capacidad de workers en otra máquina está apagada por defecto (${ENV_WORKERS_REMOTOS}=1, o activada: true en ~/.config/trama/${ARCHIVO_WORKERS_REMOTOS}).\n` };
  }
  if (idReservado) {
    if (!idReservadoValido(idReservado)) {
      return { ok: false, codigo: 2, mensaje: `pa: id de corrida reservado inválido: '${planoLinea(idReservado, 80)}'.\n` };
    }
    if (pa.env.PA_TS && pa.env.PA_TS !== idReservado) {
      return { ok: false, codigo: 2, mensaje: "pa: PA_TS y el id de corrida reservado no coinciden.\n" };
    }
  }
  if (maq) {
    if (!maquinaRemotaValida(maq)) {
      return { ok: false, codigo: 2, mensaje: `pa: ${ENV_JEFE_MAQUINA} inválido: '${planoLinea(maq, 80)}'.\n` };
    }
    const sid = pa.env.PA_JEFE_ID ?? "";
    if (!jefeIdRemotoValido(sid)) {
      return { ok: false, codigo: 2, mensaje: "pa: un jefe remoto requiere un PA_JEFE_ID válido.\n" };
    }
    const nombre = planoLinea(pa.env.PA_JEFE ?? "", 200);
    return { ok: true, jefe: nombre, jefeId: sid, jefeMaquina: maq, idReservado };
  }
  return { ok: true, jefe: jefeNombre(pa), jefeId: jefeId(pa), jefeMaquina: "", idReservado };
}

/** ¿Ese id ya fue reclamado o ya tiene rastros en `dir`? */
export function estaReclamado(dir: string, id: string): boolean {
  if (!idReservadoValido(id)) return false;
  return RASTROS_CORRIDA.some((e) => existsSync(path.join(dir, `${id}.${e}`)));
}

export interface MetaReclamo {
  leer: boolean;
  jefe: string;
  jefeId: string;
  jefeMaquina: string;
}

export type ResultadoReclamo = { ok: true; archivo: string } | { ok: false; motivo: "ya-reclamado" | "rastro-existente" };

/**
 * Reclama un id de corrida reservado UNA sola vez de forma atómica (`wx` / `O_CREAT|O_EXCL`) antes del fork.
 * El archivo `<id>.reclamo` nunca se borra: si el lanzador cae o se repite el pedido, un segundo intento falla cerrado
 * sin crear otro hijo ni pisar los rastros del primero.
 */
export function reclamarIdReservado(dir: string, id: string, meta: MetaReclamo): ResultadoReclamo {
  mkdirSync(dir, { recursive: true });
  for (const e of RASTROS_CORRIDA) {
    if (e === "reclamo") continue;
    if (existsSync(path.join(dir, `${id}.${e}`))) return { ok: false, motivo: "rastro-existente" };
  }
  const archivo = path.join(dir, `${id}.reclamo`);
  const contenido =
    `id=${id}\n` +
    `reclamado_en=${ahoraS()}\n` +
    `pid_lanzador=${process.pid}\n` +
    `leer=${meta.leer ? "1" : "0"}\n` +
    `jefe=${planoLinea(meta.jefe, 200)}\n` +
    `jefe_id=${planoLinea(meta.jefeId, 200)}\n` +
    (meta.jefeMaquina ? `jefe_maquina=${meta.jefeMaquina}\n` : "");
  try {
    writeFileSync(archivo, contenido, { flag: "wx" });
    return { ok: true, archivo };
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "EEXIST") return { ok: false, motivo: "ya-reclamado" };
    throw e;
  }
}

/** Escribe `<id>.jefe` con los campos del jefe (y `jefe_maquina` si es remoto) más el pedido opcional. */
export function escribirArchivoJefe(
  archivo: string,
  datos: { jefe: string; jefeId: string; jefeMaquina?: string; pedido?: { tarea: string; modelo: string; effort?: string; cuenta?: string; titulo?: string } },
): void {
  const q = datos.pedido;
  const pedido = q ? `tarea=${planoLinea(q.tarea)}\nmodelo=${planoLinea(q.modelo)}\neffort=${planoLinea(q.effort ?? "")}\ncuenta=${planoLinea(q.cuenta ?? "")}\n${q.titulo ? `titulo=${planoLinea(q.titulo)}\n` : ""}` : "";
  const maq = datos.jefeMaquina ? `jefe_maquina=${datos.jefeMaquina}\n` : "";
  writeFileSync(archivo, `jefe=${planoLinea(datos.jefe, 200)}\njefe_id=${datos.jefeId}\n${maq}${pedido}`);
}

/**
 * ¿Una corrida con `(jefeCorrida, maqCorrida)` pertenece al jefe `(yo, yoMaquina)` que espera?
 * Una espera local (`yoMaquina === ""`) nunca coincide con una corrida de jefe remoto, aun con el mismo SID.
 */
export function mismoJefeEspera(yo: string, yoMaquina: string, jefeCorrida: string, maqCorrida: string): boolean {
  if (maqCorrida !== yoMaquina) return false;
  if (yoMaquina) return Boolean(yo) && jefeCorrida === yo;
  return !yo || !jefeCorrida || jefeCorrida === yo;
}

/** Jefe para `--esperar` / `--esperar-todos`: valida `PA_JEFE_MAQUINA` si vino (falla cerrado con capacidad apagada). */
function jefeParaEspera(pa: Pa): { yo: string; yoMaquina: string } {
  const maq = pa.env[ENV_JEFE_MAQUINA] ?? "";
  if (!maq) return { yo: jefeId(pa), yoMaquina: "" };
  const r = resolverContextoRemoto(pa);
  if (!r.ok) {
    pa.io.err(r.mensaje);
    return salir(r.codigo);
  }
  return { yo: r.jefeId, yoMaquina: r.jefeMaquina };
}

const pad = (s: string, n: number) => s + " ".repeat(Math.max(0, n - [...s].length));

// ============================================================================ --estado

/** Una corrida que murió en cola hace más de esto ya no es un pendiente: `pa --estado` la cuenta en una línea en vez de listarla (B155). */
const VENCE_MURIO_EN_COLA_MS = 7 * 86_400_000;

/** ¿El `.pid` de una corrida muerta en cola tiene más de `VENCE_MURIO_EN_COLA_MS`? (sin poder leerlo, no vence). */
function murioHaceMucho(pid: string): boolean {
  try {
    return Date.now() - statSync(pid).mtimeMs > VENCE_MURIO_EN_COLA_MS;
  } catch {
    return false;
  }
}

/** Una corrida `--async` que todavía no tomó puesto (sin `.puesto` ni `.corrida`) y no terminó, tal como la ve `pa --estado`. */
export interface SinPuesto {
  slug: string;
  /** `$STATE/<slug>`. */
  dir: string;
  id: string;
  /** `$STATE/<slug>/<id>.pid`. */
  pid: string;
  leer: boolean;
  /** `cola`: espera un lugar y su proceso vive; `murio`: el proceso ya no existe y nunca tomó puesto. */
  estado: "cola" | "murio";
}

/**
 * Las corridas async sin puesto de todos los proyectos: sin `.puesto` (se escribe apenas toman el lock) siguen esperando; con el pid muerto y sin
 * `.listo`, murieron en cola (el 82 de `--esperar --id`). Una `--leer` no toma puesto: espera lugar del tope (`.cola`), está arrancando (su
 * `.running` ya sale como CORRIENDO) o murió antes de arrancar. Las archivadas (`archivado=` en su `.hilo`, como las deja `pa --limpiar`)
 * ya no están. Lo usan `pa --estado` (las muestra) y `pa --limpiar` (cierra las muertas): una sola definición de «muerta en cola».
 */
export function corridasSinPuesto(state: string, filtro: (id: string) => boolean = () => true): SinPuesto[] {
  const r: SinPuesto[] = [];
  for (const slug of carpetasDeProyecto(state)) {
    const d = path.join(state, slug);
    for (const n of listar(d, (x) => x.endsWith(".pid") && filtro(x.slice(0, -4)))) {
      const ts = n.slice(0, -4);
      const x = (e: string) => path.join(d, `${ts}.${e}`);
      if (existsSync(x("puesto")) || existsSync(x("corrida"))) continue;
      if (existsSync(x("listo")) || existsSync(x("entregado"))) continue;
      if (leerCampo(x("hilo"), "archivado")) continue;
      const enCola = pidCorridaVivo(path.join(d, n)) !== null;
      const leer = existsSync(x("leer"));
      if (leer && enCola && (existsSync(path.join(state, `${slug}.leer-${ts}.running`)) || !existsSync(x("cola")))) continue;
      r.push({ slug, dir: d, id: ts, pid: path.join(d, n), leer, estado: enCola ? "cola" : "murio" });
    }
  }
  return r;
}

/** Más de estas corridas muertas en cola en un día (sin contar las que alguien bajó) y se le avisa al líder. */
export const MUERTAS_POR_DIA = 5;

/** El aviso de «hoy murieron muchas en cola», o "" si no hace falta o ya salió hoy: es uno por día para toda la máquina (`$STATE/aviso-muertas`). */
export function avisoMuertasEnCola(pa: Pa, ahora = new Date()): string {
  const hoy = fechaHora(ahora).slice(0, 10);
  const marca = path.join(pa.state, "aviso-muertas");
  if (leerTexto(marca) === hoy) return "";
  // el id empieza con su día: sólo se miran las de hoy y ayer (una de ayer puede haber muerto hoy)
  const dias = [ahora, new Date(ahora.getTime() - 86_400_000)].map((d) => idCorrida(0, d).slice(0, 8));
  const causas = new Map<string, number>();
  let n = 0;
  for (const c of corridasSinPuesto(pa.state, (id) => dias.includes(id.slice(0, 8)))) {
    if (c.estado !== "murio") continue;
    const m = muerteDe(c.dir, c.id);
    if (m.clase === "parada" || fechaHora(new Date(m.ts * 1000)).slice(0, 10) !== hoy) continue;
    n++;
    const causa = m.motivo.split(";")[0]!;
    causas.set(causa, (causas.get(causa) ?? 0) + 1);
  }
  if (n <= MUERTAS_POR_DIA) return "";
  try {
    writeFileSync(marca, hoy);
  } catch {
    /* sin marca, a lo sumo sale de nuevo */
  }
  const [causa, k] = [...causas].sort((a, b) => b[1] - a[1])[0]!;
  return `pa: aviso: hoy murieron ${n} corridas en cola, sin arrancar. Lo que más se repite (${k}): ${causa}. Miralas con pa --estado y relanzá las que hagan falta. (Este aviso sale una vez por día.)\n`;
}

/** `pa --estado`. */
export async function cmdEstado(pa: Pa): Promise<void> {
  const { state, io } = pa;
  let hubo = false;
  let viejas = 0;
  const corriendo = new Set<string>();
  for (const n of listar(state, (x) => x.endsWith(".running"))) {
    const f = path.join(state, n);
    if (!esArchivo(f)) continue;
    hubo = true;
    const slug = leerCampo(f, "proyecto");
    const leer = leerCampo(f, "leer") === "1";
    if (runningVivo(f)) {
      corriendo.add(leerCampo(f, "id"));
      // el .heartbeat va al lado del .running (uno por writer, uno por cada --leer)
      const hb = f.replace(/\.running$/, ".heartbeat");
      let l = `CORRIENDO  ${pad(slug, 20)} hace ${transcurrido(leerCampo(f, "inicio"))}`;
      if (leer) l += `  · lectura (id: ${leerCampo(f, "id")})`;
      else {
        const p = leerCampo(f, "puesto");
        l += `  · ${p === "aca" ? "tree principal" : `puesto ${p || "1"}`} (id: ${leerCampo(f, "id")})`;
      }
      if (pagaConCreditos(state, leerCampo(f, "id"))) l += "  · se paga con créditos de API";
      // un latido sin hora (la corrida todavía no usó ninguna herramienta) no es actividad: daba «hace 499548h»
      const epoch = existsSync(hb) ? leerCampo(hb, "epoch") : "";
      if (Number(epoch) > 0) l += `  · ${leerCampo(hb, "envuelo") === "1" ? "en" : "último"} ${leerCampo(hb, "tool")} hace ${transcurrido(epoch)}`;
      io.out(l + "\n");
    } else {
      io.out(`HUÉRFANO   ${pad(slug, 20)} (el claude murió; se limpia solo en el próximo pa${leer ? " --leer" : ""}, o: rm ${f})\n`);
    }
  }
  // Corridas --async ENCOLADAS (y las que murieron en cola o antes de arrancar): ver `corridasSinPuesto`.
  for (const c of corridasSinPuesto(state)) {
    const x = (e: string) => path.join(c.dir, `${c.id}.${e}`);
    if (c.estado === "cola") {
      hubo = true;
      if (c.leer) io.out(`EN COLA    ${pad(c.slug, 20)} (--leer id: ${c.id}, ${leerTexto(x("cola"))})\n`);
      else io.out(`EN COLA    ${pad(c.slug, 20)} (id: ${c.id}, ${existsSync(x("cola")) ? leerTexto(x("cola")) : "esperando un puesto libre"})\n`);
      continue;
    }
    if (murioHaceMucho(c.pid)) {
      viejas++;
      continue;
    }
    hubo = true;
    const m = muerteDe(c.dir, c.id);
    const quien = `${c.leer ? "--leer " : ""}id: ${c.id}, ${m.motivo}`;
    if (m.clase === "parada") io.out(`BAJADA     ${pad(c.slug, 20)} (${quien})\n`);
    else io.out(`${c.leer ? `MURIÓ      ${pad(c.slug, 20)}` : `MURIÓ EN COLA ${pad(c.slug, 17)}`} (${quien}; mirá ${x("log")})\n`);
  }
  // Las que esperaron por el ritmo de 5 h y después no pudieron arrancar (orquesta.ts): tienen `.listo` sin haber tomado puesto.
  for (const slug of carpetasDeProyecto(state)) {
    const d = path.join(state, slug);
    for (const n of listar(d, (x) => x.endsWith(".listo"))) {
      const f = path.join(d, n);
      const id = n.slice(0, -".listo".length);
      if (leerCampo(f, "ritmo") !== "1" || murioHaceMucho(f)) continue;
      hubo = true;
      io.out(`NO ARRANCÓ ${pad(slug, 20)} (id: ${id}, ${leerCampo(f, "motivo")}; mirá ${path.join(d, `${id}.log`)})\n`);
    }
  }
  io.out(avisoMuertasEnCola(pa));
  if (!hubo) io.out("no hay workers corriendo.\n");
  if (viejas > 0) io.out(`MURIÓ EN COLA hace más de 7 días: ${viejas} (no se listan).\n`);
  // Lo que dejó una corrida terminada y es de su worktree o de /tmp/pa-prueba-* (de más de 10 min) se cierra; lo que no sale se avisa abajo.
  try {
    await cerrarSobrantes({ plat: pa.plat, state, vivas: corriendo });
  } catch {
    /* nunca rompe a pa */
  }
  // Lo que dejó corriendo una corrida de este estado que ya terminó (procesos-corrida.ts, sólo Linux): lo que sigue se avisa.
  for (const [id, q] of procesosPorCorrida({ plat: pa.plat })) {
    const slug = corriendo.has(id) ? "" : proyectoDeId(state, id);
    if (!slug) continue;
    io.out(`QUEDÓ VIVO ${pad(slug, 20)} (id: ${id}, la corrida terminó y dejó ${q.length === 1 ? "1 proceso" : `${q.length} procesos`}: ${listaDe(q)}; si sobran: kill ${q.map((x) => x.pid).join(" ")})\n`);
  }

  // RAM: lo que decide si entra otro worker; sin lugares tomados entra siempre. Cada clase medida cobra su costo, igual que la admisión:
  // la cuenta es la de la más barata y la de la más cara; sin clases medidas, el costo fijo.
  const vivos = (await lugaresTomados(pa)) + workersSueltos(state);
  const tope = topeAhora(pa, pa.tope);
  const medidas = pa.env.PA_RAM_WORKER_MB ? [] : clasesMedidas(state).map((clase) => ({ clase, costo: costoEstimadoMb(state, clase, pa.ramWorkerMb) })).sort((a, b) => a.costo - b.costo);
  const barata = medidas[0]?.clase ?? "";
  const cara = medidas[medidas.length - 1]?.clase ?? "";
  const ram = ramAlcanza({ pa }, vivos, barata);
  const ramCara = ramAlcanza({ pa }, vivos, cara);
  const carga = cargaAlcanza(pa, vivos, { mirar: true }).motivo;
  const cuenta =
    medidas.length > 1
      ? `hacen falta ${ram.haceFalta} MB (${barata}, la más barata) a ${ramCara.haceFalta} MB (${cara}, la más cara)`
      : medidas.length === 1
        ? `hacen falta ${ram.haceFalta} MB (${barata})`
        : `hacen falta ${ram.haceFalta} MB (${pa.ramWorkerMb} + ${pa.ramReservaMb})`;
  io.out(
    `\nRAM        disponible ${ram.disp >= 0 ? ram.disp : "?"} MB · reservada ${ram.reservada} MB (workers recién admitidos, ${pa.ramRecienMin} min) · ${cuenta} · ${vivos} vivos de ${tope} (tope${tope < pa.tope ? ", modo ahorro" : ""})\n`,
  );
  if (ram.motivo) io.out(`           un worker nuevo haría cola: ${ram.motivo.replace(/^RAM: /, "")}\n`);
  else if (vivos >= tope) io.out(`           un worker nuevo haría cola: tope global (${tope} vivos)\n`);
  else if (carga) io.out(`           un worker nuevo haría cola: ${carga.replace(/^carga: /, "")}\n`);
  else if (ramCara.motivo) io.out(`           un worker nuevo entra si es «${barata}»; uno de «${cara}» haría cola: faltan ${ramCara.haceFalta - (ramCara.disp - ramCara.reservada)} MB libres para uno\n`);
  else io.out("           un worker nuevo entra ahora.\n");

  io.out("\n");
  const sesiones = listar(state, (x) => x.endsWith(".session")).filter((x) => esArchivo(path.join(state, x)));
  for (const n of sesiones) {
    const f = path.join(state, n);
    io.out(`sesión     ${pad(n.slice(0, -".session".length), 20)} ${leerTexto(f)}  (guardada ${fechaHora(statSync(f).mtime)})\n`);
  }
  if (!sesiones.length) io.out("no hay sesiones guardadas.\n");

  // Corridas de los últimos 3 días sin evidencia de verificación (`verificado=0` en su .hilo, no archivadas), y proyectos cuyas
  // lecciones pasaron el tope (lecciones.necesita-poda).
  let sv = 0;
  for (const slug of carpetasDeProyecto(state)) {
    const d = path.join(state, slug);
    for (const n of listar(d, (x) => x.endsWith(".hilo"))) {
      const f = path.join(d, n);
      let t: string;
      try {
        if (Date.now() - statSync(f).mtimeMs >= 3 * 86400_000) continue;
        t = readFileSync(f, "utf8");
      } catch {
        continue;
      }
      const lineas = t.split("\n");
      const id = n.slice(0, -".hilo".length);
      const rojo = lineas.includes("verificacion=rojo") && !filaIntegrada(state, id);
      if (!rojo && !lineas.includes("verificado=0")) continue;
      if (lineas.some((l) => /^archivado=./.test(l))) continue;
      if (sv++ >= 15) continue;
      if (rojo) {
        io.out(`EN ROJO       ${pad(slug, 17)} (id: ${id}, pa repitió su verificación y falla; pa ${slug} --seguir --id ${id} "arreglá lo que falla")\n`);
        continue;
      }
      io.out(`SIN VERIFICAR ${pad(slug, 17)} (id: ${id}, el RESULTADO no trae VERIFICACION; pa ${slug} --seguir --id ${id} "corré la verificación y pegá la salida")\n`);
    }
  }
  for (const slug of carpetasDeProyecto(state)) {
    const f = path.join(state, slug, "lecciones.necesita-poda");
    if (esArchivo(f)) io.out(`NECESITA-PODA ${pad(slug, 17)} (lecciones.md: ${leerTexto(f)}; pa ${slug} --lecciones-podar)\n`);
  }

  for (const n of ["limite.hasta", ...listar(state, (x) => /^limite\..+\.hasta$/.test(x))]) {
    const f = path.join(state, n);
    if (!esArchivo(f)) continue;
    const lh = leerTexto(f);
    if (!/^[0-9]+$/.test(lh) || Number(lh) <= ahoraS()) continue; // vacío o basura = sin límite
    const cuenta = n.replace(/^limite/, "").replace(/\.hasta$/, "").replace(/^\./, "");
    io.out(`\nLÍMITE de sesión${cuenta ? ` (cuenta ${cuenta})` : ""} hasta las ${horaMinuto(new Date(Number(lh) * 1000))}: los workers no van a arrancar hasta entonces.\n`);
  }
  const creditos = textoCreditos({ env: pa.env, home: pa.home, plat: pa.plat, state, io });
  if (creditos) io.out(`\n${creditos}\n`);
  if (pa.plan === "pro") io.out("\nplan pro (modo ahorro): opus con effort medium por default, tope 100 turnos, sin subagentes, resultado por --esperar.\n");
  else io.out("\nplan max.\n");
}

/**
 * Cuántos lugares del tope global están tomados: `lock/@tope@<k>`, de 1 al tope (o al k más alto que haya dejado un pa con otro
 * PA_TOPE). Se sondea sin tomar nada (`probar`), así no le hace ver a nadie un lugar ocupado.
 */
async function lugaresTomados(pa: Pa): Promise<number> {
  let max = pa.tope;
  for (const n of listar(pa.lockdir, (x) => x.startsWith("@tope@"))) {
    const k = n.slice("@tope@".length);
    if (/^[0-9]+$/.test(k) && Number(k) > max) max = Number(k);
  }
  const ks = Array.from({ length: max }, (_, i) => i + 1);
  const tomados = await Promise.all(ks.map((k) => probar(path.join(pa.lockdir, `@tope@${k}`), { plat: pa.plat, env: pa.env, timeoutMs: 1000 })));
  return tomados.filter(Boolean).length;
}

// ============================================================================ --esperar

export type OpcionesEsperar = {
  /** Cada cuánto se mira (ms). El bash: 500 (y 200 antes de dar por muerta una corrida con --id). */
  pausaMs?: number;
};

/** `pa --esperar <proyecto> [--timeout N] [--id ID]`. Devuelve el rc de la corrida entregada (o tira `Salida`). */
export async function cmdEsperar(pa: Pa, args: string[], oe: OpcionesEsperar = {}): Promise<number> {
  const { io, state, lockdir } = pa;
  const pausa = oe.pausaMs ?? 500;
  const [proy = "", ...resto] = args;
  let timeout = 0;
  let id = "";
  for (let i = 0; i < resto.length; ) {
    const a = resto[i]!;
    const b = resto[i + 1];
    if (a === "--timeout") {
      if (!/^[0-9]+$/.test(b ?? "")) {
        io.err("pa --esperar: --timeout quiere un número de segundos.\n");
        salir(2);
      }
      timeout = Number(b);
      i += 2;
    } else if (a === "--id") {
      if (!b) {
        io.err("pa --esperar: --id quiere el id de la corrida.\n");
        salir(2);
      }
      id = b!;
      i += 2;
    } else {
      io.err(`pa --esperar: opción desconocida: ${a}\n`);
      salir(2);
    }
  }
  if (!proy) {
    io.err("uso: pa --esperar <proyecto> [--timeout SEGUNDOS] [--id <id-de-corrida>]\n");
    salir(2);
  }
  const { yo, yoMaquina } = jefeParaEspera(pa);

  // El slug es el basename de la ruta REAL y no siempre un nombre del registry: como `pa --async` imprime el slug, se acepta tal
  // cual si ya corrió algo con ese nombre. Con el bash eso lo decía el archivo de lock (flock lo crea); los locks de TS no dejan
  // archivo, así que también cuentan las marcas de corrida en `$STATE/<slug>/`.
  const yaCorrio = (s: string) =>
    existsSync(path.join(lockdir, s)) ||
    listar(lockdir, (n) => n.startsWith(`${s}@`)).length > 0 ||
    listar(path.join(state, s), (n) => /\.(leer|pid|listo|entregado|corrida|puesto|hilo|json)$/.test(n)).length > 0;
  let slug = slugCrudo(proy);
  if (!yaCorrio(slug)) {
    const ruta = rutaDeProyecto(pa, proy);
    if (ruta === null) salir(1);
    slug = slugDe(ruta!);
  }
  if (!yaCorrio(slug)) {
    io.err(`pa: nunca corrió un worker en '${slug}'.\n`);
    salir(1);
  }

  // Cada corrida deja su `<slug>/<ts>.listo` y acá se entrega el más viejo sin entregar, renombrándolo a `.entregado`: dos
  // --esperar seguidos traen dos resultados distintos, en orden. Sin --id: sólo los del que ESCRIBE (no los --leer), sólo los de
  // MI jefe (distinguiendo jefe remoto de un SID local igual), y los de más de un día se saltean (`--id` los trae igual).
  const d = path.join(state, slug);
  let f = "";
  let vencidos = 0;
  const jefeDe = (t: string) => jefeDePa(pa, leerCampo(path.join(d, `${t}.corrida`), "jefe_id") || leerCampo(path.join(d, `${t}.jefe`), "jefe_id"), t);
  const jefeMaquinaDe = (t: string) => leerCampo(path.join(d, `${t}.corrida`), "jefe_maquina") || leerCampo(path.join(d, `${t}.jefe`), "jefe_maquina");
  const esMia = (t: string) => mismoJefeEspera(yo, yoMaquina, jefeDe(t), jefeMaquinaDe(t));
  const pendiente = (): boolean => {
    if (id) {
      f = path.join(d, `${id}.listo`);
      return existsSync(f);
    }
    f = "";
    vencidos = 0;
    for (const n of listar(d, (x) => x.endsWith(".listo"))) {
      const c = path.join(d, n);
      const t = n.slice(0, -".listo".length);
      if (existsSync(path.join(d, `${t}.leer`))) continue;
      if (!esMia(t)) continue;
      if (masViejoQue(c, 1440)) {
        vencidos++;
        continue;
      }
      f = c;
      break;
    }
    return f !== "";
  };
  const avisoVencidos = () => {
    if (vencidos <= 0) return;
    io.err(`pa: (salteé ${vencidos} resultado(s) de '${slug}' de más de un día; están en ${d}, traelos con --esperar --id <corrida> si los querés)\n`);
    vencidos = 0;
  };
  const yaEntregada = (t: string): never => {
    io.err(`pa: la corrida ${t} de '${slug}' ya se entregó (${path.join(d, `${t}.entregado`)}): la cobró otra espera, no la entrego de nuevo.\n`);
    return salir(pa.env.PA_ESPERA_TODOS ? OTRA_ESPERA : 1);
  };
  const entregar = async (): Promise<number> => {
    // El rename decide quién la entrega: con dos esperas sobre el mismo .listo, la que pierde no muestra nada.
    let e = f.replace(/\.listo$/, ".entregado");
    for (;;) {
      try {
        renameSync(f, e);
        break;
      } catch {
        if (id) yaEntregada(id);
        if (!pendiente()) {
          io.err(`pa: nada pendiente en '${slug}': el resultado que había se lo llevó otra espera.\n`);
          salir(1);
        }
        e = f.replace(/\.listo$/, ".entregado");
      }
    }
    const rc = leerCampo(e, "rc");
    const out = leerCampo(e, "salida");
    if (out && esArchivo(out)) await mostrarResultado(pa, out);
    else if (leerCampo(e, "motivo")) io.err(`pa: ${leerCampo(e, "motivo")}.\n`);
    if (rc === "81" || rc === "84") claudeFalla(pa, rc);
    // Uno que esperó en cola todavía no lo sabía al lanzarse.
    io.err(avisoSinEncierro(f.replace(/\.listo$/, ".log")));
    // Las preguntas van al tablero DESPUÉS del `.listo`: si dejó alguna, se le da un rato a la corrida para terminar de anotarlas.
    if (out && bloqueDe(textoResultado(leerSalida(out))).preguntas) {
      const limite = Date.now() + ESPERA_PREGUNTAS_MS;
      while (Date.now() < limite && pidCorridaVivo(f.replace(/\.listo$/, ".pid")) !== null) await dormir(100);
      io.err(avisoSinCelularDeLog(f.replace(/\.listo$/, ".log")));
    }
    // el id va visible: si este resultado ya había llegado por mensaje, acá se nota
    io.out(`— corrida ${path.basename(f).replace(/\.listo$/, "")} · rc=${rc || "0"}\n`);
    if (leerCampo(f.replace(/\.listo$/, ".hilo"), "revision") === "pendiente") io.out("en revisión: otro modelo está mirando el cambio; lo que dé queda en `pa --hilos` (revision)\n");
    const autopsia = f.replace(/\.listo$/, ".autopsia.md");
    if (esArchivo(autopsia)) pa.io.out(`autopsia: ${autopsia}\n`);
    return (Number(rc) || 0) & 255;
  };

  pendiente();
  avisoVencidos();
  if (id) {
    if (yoMaquina && !esMia(id)) {
      io.err(`pa: la corrida ${id} de '${slug}' no pertenece al jefe remoto ${yo}@${yoMaquina}.\n`);
      salir(2);
    }
    if (existsSync(path.join(d, `${id}.entregado`))) yaEntregada(id);
    if (!["log", "corrida", "puesto"].some((e) => existsSync(path.join(d, `${id}.${e}`)))) {
      io.err(`pa: no existe la corrida ${id} de '${slug}' (sin ${path.join(d, `${id}.log`)}).\n`);
      salir(1);
    }
  }
  // Las corridas --leer que el pelado no entrega: se avisan, con el comando para cobrarlas.
  const notaLeer = () => {
    const ids: string[] = [];
    for (const n of listar(d, (x) => x.endsWith(".listo"))) {
      const t = n.slice(0, -".listo".length);
      if (!existsSync(path.join(d, `${t}.leer`))) continue;
      if (jefeMaquinaDe(t) !== yoMaquina) continue;
      ids.push(`${t} (terminada)`);
    }
    for (const n of listar(state, (x) => x.startsWith(`${slug}.leer-`) && x.endsWith(".running"))) {
      const r = path.join(state, n);
      if (!runningVivo(r)) continue;
      const tid = leerCampo(r, "id");
      const m = leerCampo(r, "jefe_maquina") || (tid ? jefeMaquinaDe(tid) : "");
      if (m !== yoMaquina) continue;
      ids.push(`${tid} (corriendo)`);
    }
    if (!ids.length) return;
    io.err(`pa: '${slug}' tiene ${ids.length} corrida(s) --leer que \`--esperar\` sin --id no entrega (es del que escribe):\n`);
    for (const r of ids) io.err(`    pa --esperar '${proy}' --id ${r.slice(0, r.indexOf(" "))}   # ${r.slice(r.indexOf(" ") + 1)}\n`);
  };
  const runnings = (conLeer: boolean) => [
    `${slug}.running`,
    ...listar(state, (n) => n.startsWith(`${slug}@`) && n.endsWith(".running")),
    ...(conLeer ? listar(state, (n) => n.startsWith(`${slug}.leer-`) && n.endsWith(".running")) : []),
  ].map((n) => path.join(state, n));
  // Viva = su `$ts.pid` (async: en cola o corriendo) vive, o hay un `.running` vivo con ese id (primer plano).
  const corridaViva = (t: string) => {
    if (pidCorridaVivo(path.join(d, `${t}.pid`)) !== null) return true;
    return runnings(true).some((r) => esArchivo(r) && leerCampo(r, "id") === t && runningVivo(r));
  };
  // Writers de MI jefe que siguen vivos (corriendo o en cola): lo que espera el pelado.
  const hayWritersMios = () => {
    for (const r of runnings(false)) {
      if (!esArchivo(r) || !runningVivo(r)) continue;
      const tid = leerCampo(r, "id");
      const j = jefeDePa(pa, leerCampo(r, "jefe_id"), tid) || (tid ? jefeDe(tid) : "");
      const m = leerCampo(r, "jefe_maquina") || (tid ? jefeMaquinaDe(tid) : "");
      if (!mismoJefeEspera(yo, yoMaquina, j, m)) continue;
      return true;
    }
    for (const n of listar(d, (x) => x.endsWith(".pid"))) {
      const t = n.slice(0, -".pid".length);
      if (["leer", "listo", "entregado"].some((e) => existsSync(path.join(d, `${t}.${e}`)))) continue;
      if (pidCorridaVivo(path.join(d, n)) === null) continue;
      if (!esMia(t)) continue;
      return true;
    }
    return false;
  };

  const fin = timeout > 0 ? ahoraS() + timeout : 0;
  if (id) {
    for (;;) {
      if (pendiente()) return entregar();
      if (!corridaViva(id)) {
        await dormir((pausa * 2) / 5);
        if (pendiente()) return entregar(); // alcanzó a terminar entre el chequeo y acá
        // terminó y otra espera se llevó el .listo mientras ésta esperaba
        if (existsSync(path.join(d, `${id}.entregado`))) yaEntregada(id);
        if (existsSync(path.join(d, `${id}.pid`))) {
          const log = path.join(d, `${id}.log`);
          if (existsSync(path.join(d, `${id}.leer`))) io.err(`pa: la corrida --leer ${id} de '${slug}' murió sin dejar resultado (el proceso ya no vive). Mirá ${log}.\n`);
          else if (existsSync(path.join(d, `${id}.puesto`)) || existsSync(path.join(d, `${id}.corrida`))) {
            await podarRamaVaciaPorCorrida(pa, slug, id).catch(() => {});
            io.err(`pa: la corrida ${id} de '${slug}' murió corriendo (ya había tomado puesto) sin dejar resultado. Mirá ${log}.\n`);
          }
          else io.err(`pa: la corrida ${id} de '${slug}' murió en cola (el proceso ya no vive) sin dejar resultado. Mirá ${log}.\n`);
          const m = leerMuerte(d, id);
          if (m) io.err(`pa: motivo: ${m.motivo}.\n`);
          salir(82);
        }
        // sin .pid: corrió en primer plano (su resultado salió por stdout, no deja .listo)
        io.err(`pa: la corrida ${id} de '${slug}' no dejó resultado para entregar (¿corrió en primer plano? mirá ${path.join(d, `${id}.json`)}).\n`);
        salir(1);
      }
      if (fin > 0 && ahoraS() >= fin) {
        io.err(`pa: la corrida ${id} de '${slug}' sigue trabajando después de ${timeout}s.\n`);
        salir(75);
      }
      await dormir(pausa);
    }
  }
  for (;;) {
    if (pendiente()) return entregar();
    if (!hayWritersMios()) {
      await dormir(pausa);
      if (pendiente()) return entregar();
      io.err(`pa: nada pendiente en '${slug}': ni worker tuyo corriendo ni resultado tuyo sin entregar.\n`);
      avisoVencidos();
      notaLeer();
      salir(1);
    }
    if (fin > 0 && ahoraS() >= fin) {
      io.err(`pa: '${slug}' sigue trabajando después de ${timeout}s.\n`);
      salir(75);
    }
    await dormir(pausa);
  }
}

// ============================================================================ --esperar-todos

/** `pa --esperar-todos [--timeout N]`: cobra todas las corridas async del jefe; sale con el primer rc distinto de 0. */
export async function cmdEsperarTodos(pa: Pa, args: string[], oe: OpcionesEsperar = {}): Promise<number> {
  const { io, state } = pa;
  let timeout = 0;
  for (let i = 0; i < args.length; ) {
    if (args[i] === "--timeout") {
      if (!/^[0-9]+$/.test(args[i + 1] ?? "")) {
        io.err("pa --esperar-todos: --timeout quiere un número de segundos.\n");
        salir(2);
      }
      timeout = Number(args[i + 1]);
      i += 2;
    } else {
      io.err(`pa --esperar-todos: opción desconocida: ${args[i]}\n`);
      salir(2);
    }
  }
  const { yo, yoMaquina } = jefeParaEspera(pa);
  const fin = timeout > 0 ? ahoraS() + timeout : 0;
  const cola: [string, string][] = [];
  for (const slug of carpetasDeProyecto(state)) {
    const d = path.join(state, slug);
    for (const n of listar(d, (x) => x.endsWith(".pid"))) {
      const p = path.join(d, n);
      if (!esArchivo(p)) continue;
      const t = n.slice(0, -".pid".length);
      if (existsSync(path.join(d, `${t}.entregado`))) continue;
      const listo = path.join(d, `${t}.listo`);
      if (existsSync(listo)) {
        if (masViejoQue(listo, 1440)) continue; // vencido
      } else if (pidCorridaVivo(p) === null) continue; // ni resultado ni vivo
      const j = jefeDePa(pa, leerCampo(path.join(d, `${t}.corrida`), "jefe_id") || leerCampo(path.join(d, `${t}.jefe`), "jefe_id"), t);
      const m = leerCampo(path.join(d, `${t}.corrida`), "jefe_maquina") || leerCampo(path.join(d, `${t}.jefe`), "jefe_maquina");
      if (!mismoJefeEspera(yo, yoMaquina, j, m)) continue;
      cola.push([slug, t]);
    }
  }
  if (!cola.length) {
    io.err("pa: nada pendiente tuyo (ninguna corrida async viva ni sin cobrar).\n");
    return 1;
  }
  io.err(`pa: esperando ${cola.length} corrida(s)…\n`);
  let rc = 0;
  let n = 0;
  let otras = 0;
  for (const [slug, t] of cola) {
    const extra: string[] = [];
    if (fin) extra.push("--timeout", String(Math.max(1, fin - ahoraS())));
    // Cada una con el `--esperar --id` de siempre; su stdout se junta y sale con su encabezado.
    let sal = "";
    const hijo: Pa = { ...pa, env: { ...pa.env, PA_ESPERA_TODOS: "1" }, io: { out: (s) => (sal += s), err: io.err } };
    let rc1: number;
    try {
      rc1 = await cmdEsperar(hijo, [slug, "--id", t, ...extra], oe);
    } catch (e) {
      if (!(e instanceof Salida)) throw e;
      rc1 = e.codigo;
    }
    if (rc1 === OTRA_ESPERA) {
      otras++;
      continue;
    }
    n++;
    // La que frenó a medias y siguió sola lanzó otra después de armada la lista (seguir-solo.ts): se cobra en esta misma espera.
    const sigue = leerCampo(path.join(state, slug, `${t}.hilo`), "continua");
    if (sigue && !cola.some(([s, x]) => s === slug && x === sigue) && !existsSync(path.join(state, slug, `${sigue}.entregado`))) cola.push([slug, sigue]);
    io.out(`\n══ ${slug} (corrida ${t}) ══\n`);
    sal = sal.replace(/\n+$/, "");
    if (sal) io.out(sal + "\n");
    if (rc === 0 && rc1 !== 0) rc = rc1;
  }
  io.out(`\n— ${n} corrida(s) cobradas${otras ? ` (${otras} ya las había entregado otra espera)` : ""} · rc=${rc}\n`);
  return rc;
}

// ============================================================================ --async

/** Lo que el hijo de `--async` recibe en la línea de comandos (el `hijo_args` del bash), sacado de lo que se parseó. */
export interface OpcionesHijo {
  proyecto: string;
  modelo: string;
  /** Si se omite, la tarea viaja aparte (por archivo de la corrida en `lanzarAsync`). */
  tarea?: string;
  leer?: boolean;
  seguir?: boolean;
  mcp?: boolean;
  /** `--web` (sólo TS). */
  web?: boolean;
  /** "" o 0 = sin tope: va SIEMPRE (si no, el hijo se aplicaría el default y `--max-turns 0` no apagaría nada). */
  maxTurns?: string | number;
  /** El tope era un default del padre (nadie pidió `--max-turns`): no va, y el hijo lo calcula con el tipo que herede de la corrida que retoma. */
  maxTurnsDefault?: boolean;
  maxBudget?: string;
  runId?: string;
  actualizar?: string;
  retomaDe?: string;
  baseRama?: string;
  sucioMio?: boolean;
  aca?: boolean;
  force?: boolean;
  tipo?: string;
  fase?: string;
  tareaId?: string;
  subtarea?: string;
  titulo?: string;
  indivisible?: string;
  rubrica?: string;
  okDueno?: boolean;
  cuenta?: string;
  /** Ya movido a espejos/ (el hijo sólo arma el deny). */
  espejo?: string;
  /** El --effort que pidió el jefe (no el que salió de modelos.json). */
  effortPedido?: string;
  /** `--preset`, `--advisor` y `--autocompact` pedidos (sólo TS). */
  preset?: string;
  advisor?: string;
  autocompactPedido?: string;
}

/** `hijo_args`: en el mismo orden que el bash. */
export function argsHijo(o: OpcionesHijo): string[] {
  const a = [o.proyecto, "-m", o.modelo];
  if (o.leer) a.push("--leer");
  if (o.seguir) a.push("--seguir");
  if (o.mcp) a.push("--mcp");
  if (o.web) a.push("--web");
  if (!o.maxTurnsDefault) a.push("--max-turns", String(o.maxTurns || 0));
  if (o.maxBudget) a.push("--max-budget-usd", o.maxBudget);
  if (o.runId) a.push("--id", o.runId);
  if (o.actualizar) a.push("--actualizar", o.actualizar);
  if (o.retomaDe) a.push("--retoma-de", o.retomaDe);
  if (o.baseRama) a.push("--base", o.baseRama);
  if (o.sucioMio) a.push("--sucio-mio");
  if (o.aca) a.push("--aca");
  if (o.force) a.push("--force");
  if (o.tipo) a.push("--tipo", o.tipo);
  if (o.fase) a.push("--fase", o.fase);
  if (o.tareaId) a.push("--tarea", o.tareaId);
  if (o.subtarea) a.push("--subtarea", o.subtarea);
  if (o.titulo) a.push("--titulo", o.titulo);
  if (o.indivisible) a.push("--indivisible", o.indivisible);
  if (o.rubrica) a.push("--rubrica", o.rubrica);
  if (o.okDueno) a.push("--ok-dueno");
  if (o.cuenta) a.push("--cuenta", o.cuenta);
  if (o.espejo) a.push("--espejo", o.espejo);
  if (o.effortPedido) a.push("--effort", o.effortPedido);
  if (o.preset) a.push("--preset", o.preset);
  if (o.advisor) a.push("--advisor", o.advisor);
  if (o.autocompactPedido) a.push("--autocompact", o.autocompactPedido);
  if (o.tarea !== undefined) a.push("--", o.tarea);
  return a;
}

export interface PedidoAsync {
  /** El nombre que escribió el jefe (va en el «para esperarlo»). */
  proyecto: string;
  slug: string;
  /** `$STATE/<slug>`. */
  dir: string;
  leer: boolean;
  /** De `argsHijo`. */
  hijoArgs: string[];
  /** Si viene, la tarea va al hijo por `<id>.tarea` (0600, se borra al leerla) en vez de por argumento. */
  tarea?: string;
  /** La lista de pedidos posteriores al encargo: va al hijo por `<id>.pedidos-async`, igual que la tarea. */
  pedidos?: string[];
  /** Tope de argumentos inyectable (para pruebas). */
  topeArgs?: number;
  /** PA_REPARTO_TIPO / PA_FALLBACK_RESTO para el hijo (lo que eligió el padre). */
  repartoTipo?: string;
  /** De `--auditar`: el commit auditado, para el hijo. */
  auditarSha?: string;
  /** El pedido, para mostrar la corrida mientras espera cupo o puesto (todavía no tiene `.hilo`): va en el `.jefe`, antes del fork. */
  pedido?: { tarea: string; modelo: string; effort?: string; cuenta?: string; titulo?: string };
  /** Por qué reparto no eligió (si falló): el hijo lo deja en `<id>.reparto-fallo` para que lo muestre el resultado. */
  repartoFallo?: string;
  fallbackResto?: string;
  /** Los modelos que se pagan aparte que este `pa` ya aprobó (pago.ts): el hijo pasa por el mismo control. Sin el dato, los que traiga el entorno. */
  pagoOk?: string;
  /** Con qué se relanza `pa` (default: este mismo node con este mismo script). */
  comando?: string[];
  /** `avisar_paralelo ts puesto` (etapa 7): avisa si hay otros writers en el proyecto. */
  avisarParalelo?: (ts: string, puesto: string) => void | Promise<void>;
  /** Cuántas veces mirar (cada `pausaMs`) si el hijo ya tomó puesto. El bash: 100 × 100 ms. */
  vueltas?: number;
  pausaMs?: number;
  /** Id de corrida reservado antes del fork (se reclama una sola vez con `wx`). */
  idReservado?: string;
}

/**
 * `--async`: relanzarse desacoplado (setsid + nohup en Linux, `detached` sin consola en Windows) y volver. El Bash tool del
 * orquestador tiene tope de 10 min; con --async el pa real vive fuera de esa sesión y el resultado se recoge con `--esperar`.
 * Antes del fork quedan `.leer`, `.log` y `.jefe` (con jefe remoto también en `--leer`); después, `.pid`. Si viene un id reservado,
 * se reclama una sola vez con `wx` antes de crear ningún otro archivo ni forkar. No vuelve hasta que el hijo tomó puesto, hizo cola
 * o terminó (si no, un `--esperar` pegado atrás podría no ver nada vivo). Devuelve el id de la corrida; tira `Salida(1)` si el hijo
 * murió antes de tomar puesto, `Salida(ID_RECLAMADO)` si el id reservado ya estaba reclamado.
 */
export async function lanzarAsync(pa: Pa, p: PedidoAsync): Promise<string> {
  const { io, state } = pa;
  const ctx = resolverContextoRemoto(pa, p.idReservado);
  if (!ctx.ok) {
    io.err(ctx.mensaje);
    return salir(ctx.codigo);
  }
  const jefe = ctx.jefe;
  const jefeIdV = ctx.jefeId;
  const jefeMaquinaV = ctx.jefeMaquina;
  const cmd = p.comando ?? [process.execPath, process.argv[1]!];
  const envBase: Env = {
    ...pa.env,
    TRAMA_LIDER_ETIQUETA: "",
    PA_JEFE: jefe,
    PA_JEFE_ID: jefeIdV,
    PA_ASYNC: "1",
    PA_REPARTO_TIPO: p.repartoTipo ?? "",
    PA_REPARTO_FALLO: p.repartoFallo ?? "",
    PA_FALLBACK_RESTO: p.fallbackResto ?? "",
  };
  if (p.pagoOk !== undefined) envBase[ENV_PAGO_OK] = p.pagoOk;
  if (jefeMaquinaV) envBase[ENV_JEFE_MAQUINA] = jefeMaquinaV;
  delete envBase[ENV_ID_RESERVADO];
  delete envBase[ENV_TAREA_ASYNC];
  delete envBase[ENV_PEDIDOS_ASYNC];
  delete envBase[ENV_AUDITAR_SHA];
  if (p.auditarSha) envBase[ENV_AUDITAR_SHA] = p.auditarSha;
  // Medimos antes de crear archivos ni forkar: así un argumento que supera el tope nunca cae en «murió antes de tomar el lock».
  const pre = enScope(cmd[0]!, [...cmd.slice(1), ...p.hijoArgs], { unidad: unidadNueva("pa", ctx.idReservado || "00000000-000000-0"), slice: SLICE_PA, env: envBase, plat: pa.plat });
  const exceso = excedeTopeArgumentos(pre.cmd, pre.args, pa.plat, p.topeArgs);
  if (exceso) {
    io.err(mensajeTopeArgumentos(exceso, p.slug));
    salir(2);
  }
  // Si viene id reservado, se reclama atómicamente ANTES de tocar archivos o forkar; si no, el pid va en el id.
  let ts: string;
  if (ctx.idReservado) {
    const rec = reclamarIdReservado(p.dir, ctx.idReservado, { leer: p.leer, jefe, jefeId: jefeIdV, jefeMaquina: jefeMaquinaV });
    if (!rec.ok) {
      io.err(`pa: la corrida reservada '${ctx.idReservado}' de '${p.slug}' ya fue reclamada (${rec.motivo}); no lanzo un segundo proceso.\n`);
      salir(ID_RECLAMADO);
    }
    ts = ctx.idReservado;
  } else {
    ts = idCorrida();
  }
  const x = (e: string) => path.join(p.dir, `${ts}.${e}`);
  const log = x("log");
  mkdirSync(p.dir, { recursive: true });
  // la marca de --leer y el .log van ANTES del fork: `--esperar --id` los mira y puede llegar antes que el hijo
  if (p.leer) writeFileSync(x("leer"), "");
  writeFileSync(log, "");
  // de quién es la corrida, ANTES del fork: mientras espera en cola no tiene `.corrida`. También en `--leer`: sin esto Trama la
  // dibujaba suelta, fuera del chat que la lanzó, hasta que tomaba puesto.
  escribirArchivoJefe(x("jefe"), { jefe, jefeId: jefeIdV, jefeMaquina: jefeMaquinaV, pedido: p.pedido });
  const env: Env = { ...envBase, PA_TS: ts };
  if (p.tarea !== undefined) {
    const rutaTarea = x("tarea");
    writeFileSync(rutaTarea, p.tarea, { mode: 0o600 });
    env[ENV_TAREA_ASYNC] = rutaTarea;
  }
  if (p.pedidos !== undefined) {
    const rutaPedidos = x("pedidos-async");
    writeFileSync(rutaPedidos, JSON.stringify(p.pedidos), { mode: 0o600 });
    env[ENV_PEDIDOS_ASYNC] = rutaPedidos;
  }
  let lanzado: number | undefined;
  let errorSpawn = "";
  try {
    // En su propio scope (Linux): si al chat que lo lanzó lo matan por memoria, esta corrida sigue. El pid es el mismo.
    const e = enScope(cmd[0]!, [...cmd.slice(1), ...p.hijoArgs], { unidad: unidadNueva("pa", ts), slice: SLICE_PA, env, plat: pa.plat });
    lanzado = lanzarSuelto(e.cmd, e.args, { env, log, plat: pa.plat });
  } catch (err) {
    lanzado = undefined;
    errorSpawn = err instanceof Error ? err.message : String(err);
  }
  // el pid del hijo, ya: mientras espera en cola es la ÚNICA señal de que sigue vivo
  writeFileSync(x("pid"), lanzado ? String(lanzado) : "");
  let murio = false;
  const vueltas = p.vueltas ?? 100;
  for (let i = 0; i < vueltas; i++) {
    if (!kill0(lanzado)) {
      murio = true;
      break;
    }
    if (existsSync(x("listo"))) break;
    if (p.leer) {
      // --leer no toma puesto: arrancó cuando su .running tiene el pid del claude (así un --matar inmediato lo encuentra)
      if (leerCampo(path.join(state, `${p.slug}.leer-${ts}.running`), "pid")) break;
      if (existsSync(x("cola"))) break;
    } else if (existsSync(x("puesto")) || existsSync(x("cola"))) break;
    await dormir(p.pausaMs ?? 100);
  }
  // kill0 solo no alcanza: uno que tomó puesto, corrió y salió en <0,1 s se ve igual que uno que nunca llegó. El .listo lo
  // deja la salida del hijo SÓLO después de tomar puesto: su ausencia distingue «murió antes de arrancar».
  if (murio && !existsSync(x("listo"))) {
    // Casi siempre es un pedido rechazado (argumentos que no van): lo que dijo el hijo va acá mismo y la corrida no deja archivos,
    // así Trama no muestra un worker fantasma «Sin tarea / Murió».
    const dijo = (() => {
      try {
        return readFileSync(log, "utf8").trim().slice(-2000);
      } catch {
        return "";
      }
    })();
    for (const e of ["log", "jefe", "pid", "leer", "muerte", "err", "tarea", "pedidos-async", "original", "pedidos"]) rmSync(x(e), { force: true });
    const que = p.leer ? "murió antes de arrancar" : "murió antes de tomar el lock de un puesto";
    const detalle = dijo || errorSpawn;
    io.err(`pa: '${p.slug}' (id: ${ts}) ${que}.${detalle ? `\n${detalle}` : ""}\n`);
    salir(1);
  }
  const enCola = () => `pa: '${p.slug}' lanzado en background, EN COLA: ${leerTexto(x("cola"))} (id: ${ts}, log: ${log}). Arranca solo cuando se libere.\n`;
  if (!p.leer && existsSync(x("puesto"))) {
    const pst = leerTexto(x("puesto"));
    await p.avisarParalelo?.(ts, pst);
    io.out(`pa: '${p.slug}' lanzado en background en ${pst === "aca" ? "el tree principal" : `el puesto ${pst}`} (id: ${ts}, log: ${log}).\n`);
  } else if (existsSync(x("cola"))) io.out(enCola());
  else io.out(`pa: '${p.slug}' lanzado en background (id: ${ts}, log: ${log}).\n`);
  if (p.leer) io.err(avisoSinEncierro(log));
  io.out(`pa: para esperarlo: pa --esperar '${p.proyecto}' --id ${ts}\n`);
  return ts;
}

// ============================================================================ entrada suelta

/** Lo de esta etapa, con el prólogo de pa. Lo que no es de acá sale 2 (lo atiende el `pa` bash hasta que esté todo portado). */
export async function main(argv: string[], env: Env = process.env, io: Io = { out: (s) => process.stdout.write(s), err: (s) => process.stderr.write(s) }): Promise<number> {
  try {
    const pa = prologo(argv, env, io);
    const [a = "", ...resto] = argv;
    switch (a) {
      case "--estado":
        await cmdEstado(pa);
        return 0;
      case "--esperar":
        return await cmdEsperar(pa, resto);
      case "--esperar-todos":
        return await cmdEsperarTodos(pa, resto);
      case "--parar":
        return await cmdParar(pa, resto[0]);
    }
    if (resto[0] === "--parar") return await cmdParar(pa, resto[1]);
    if (a && !a.startsWith("-") && resto.includes("--matar")) {
      let runId = "";
      let leer = false;
      for (let i = 0; i < resto.length; i++) {
        const r = resto[i]!;
        if (r === "--matar") continue;
        else if (r === "--leer") leer = true;
        else if (r === "--id") runId = resto[++i] ?? "";
        else if (r === "--sin-jefe") pa.env = { ...pa.env, PA_JEFE: "", PA_JEFE_ID: "" };
        else {
          io.err(`pa: opción desconocida: ${r}\n`);
          return 2;
        }
      }
      const ruta = rutaDeProyecto(pa, a);
      if (ruta === null) return 1;
      return await matarProyecto(pa, a, ruta, { runId, leer });
    }
    io.err(`pa (TS): '${argv.join(" ")}' todavía no está portado; usá el pa de bash.\n`);
    return 2;
  } catch (e) {
    if (e instanceof Salida) return e.codigo;
    throw e;
  }
}

if (esPrincipal(import.meta.url)) {
  main(process.argv.slice(2)).then(
    (c) => {
      process.exitCode = c;
    },
    (e: unknown) => {
      process.stderr.write(`pa: ${e instanceof Error ? (e.stack ?? e.message) : String(e)}\n`);
      process.exitCode = 1;
    },
  );
}
