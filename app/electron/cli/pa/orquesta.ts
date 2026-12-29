// Lanzar un worker de punta a punta (etapa 11 del port, motor/docs/port-windows-plan.md): lo que motor/bin/pa hace entre «Avisos al
// jefe» y `claude`, que las piezas de las etapas 6-8 no cubren solas: las comprobaciones de --seguir (conversación ya corriendo,
// caché frío, sesión compactada), el límite de sesión, la sesión (nueva o retomada), `claude --version`, --async, el lugar y el
// puesto, el worktree, los archivos sucios, --actualizar, y el armado de la `Corrida` que recibe `lanzarClaude`.
//
// Todos los motores: claude y ollama (el mismo claude CLI) por lanzarClaude; agy, codex y dsh/opencode por `ejecutarOtro`
// (otros-motores.ts). Esperar cupo (sin_cupo=esperar) y relanzar por falta de cupo con reparto: ver cupo.ts.
import { jefeDePa } from "../../jefe-vigente.ts";
import { randomUUID } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { escribirAtomico, escribirAtomicoSync } from "../base/archivo.ts";
import { enlazarArchivo } from "../base/enlaces.ts";
import { correr } from "../base/proc.ts";
import { esEjecutable } from "../base/buscar.ts";
import { entornoCmd, paraLanzar, resolverClaude } from "../../binario.ts";
import { prefijoDe, repartoProceso } from "./programas.ts";
import { type DeProyecto, type Proyecto as ProyectoCli } from "./cli.ts";
import {
  argsHijo,
  ENV_ID_RESERVADO,
  ENV_JEFE_MAQUINA,
  escribirArchivoJefe,
  estaReclamado,
  excedeTopeArgumentos,
  ID_RECLAMADO,
  lanzarAsync,
  mensajeTopeArgumentos,
  reclamarIdReservado,
  resolverContextoRemoto,
} from "./async.ts";
import { armarActualizar } from "./auditar.ts";
import { armarSeguirCon, guardarOriginal, guardarPedidos, leerOriginal, pedidosHasta, secretoDelResumen } from "./seguir-con.ts";
import { leerEspera, ponerEspera, quitarEspera } from "./espera-cupo.ts";
import { isoSegundos } from "./ramas.ts";
import { hiloPoner, esArchivo, idCorrida, leerCampo, leerTexto, listar, pidCorridaVivo } from "./corridas.ts";
import { Salida, avisarFalta, type Env, type Pa } from "./entorno.ts";
import { comprimidoDe, estadoTranscriptSync, hayTranscriptSync, restaurarTranscript } from "../../transcript-zst.ts";
import { advisorDe, argsClaude, contratoClaude, presetDe, carpetaProyectos, claudeFalla, claudeRc, correrClaude, escapar, limiteDe, lanzarClaude, llevaWeb, nombreWorker, settingsWorker, type Corrida, type Ganchos, type OpcionesLanzar } from "./lanzar.ts";
import { TIPOS_VALIDOS } from "./modelos.ts";
import { topeDeTurnos } from "./opciones.ts";
import { grupoDeModelo, QWEN4_DSH } from "../reparto.ts";
import { Admision, avisarParalelo, grupoDeTope, otrosWriters, runningVivo } from "./puestos.ts";
import { avisoDeSolape, revisarSolapes } from "./solapes.ts";
import { pagarConCreditos } from "./creditos-claude.ts";
import { esperarCupo, esperarReinicio, qwen4AClaude, relanzarPorCupo, relanzarPorFallback } from "./cupo.ts";
import { ganchosDe } from "./ganchos.ts";
import { cacheDeSesion } from "./hilos.ts";
import { fijarProyecto as fijarProy } from "./ramas-base.ts";
import { campoJson, contarCompactaciones, horaMinuto, leerSalida, textoResultado } from "./resultado-lanzar.ts";
import { avisoApartadas, avisoClavesAjenas } from "./rescate.ts";
import { edadSucios, suciosDe } from "./sucios.ts";
import { estadoGit, guardarDuenoDelEstado, motivoSinGit, porqueSinCopia, prepararWorktree, type Proyecto as ProyectoWt } from "./worktrees.ts";
import type { Llamada } from "./politica.ts";
import { ORDEN_PARAR } from "./matar.ts";
import { tieneCierre, vigilarCola } from "./muerte.ts";
import { Modelos } from "./modelos.ts";
import { soltarLimite } from "../../cupo-volvio.ts";
import { modoDePa } from "./aviso-modo.ts";
import { cierreDeModelo, cierresVigentes, textoSinCupo } from "../cierre-cupo-lectura.ts";
import { dshProveedor, esNvidia, esOpencode, horasEnfriar } from "./motores/modelos.ts";
import { esOllamaNube } from "./motores/privacidad.ts";
import { PAUSA_JUEGO_MS, type OpcionesJuego } from "./juego-worker.ts";
import { conDevolucion } from "./devolver.ts";
import { seguirSolo } from "./seguir-solo.ts";
import { planDePa } from "./aviso-modo.ts";
import { esperarRitmo, type Reloj } from "./ritmo.ts";
import { cuentaEnvDe, ejecutarOtro, esMotorOtro, juegoEnCurso, localesDe } from "./otros-motores.ts";
import { claseDeCorrida } from "./memoria.ts";


/** `ejecutar` de todos los motores: decide por el motor DE AHORA, porque `relanzarPorCupo` puede pasar una corrida de agy a Claude (otro camino) o de Claude a agy, codex o dsh. */
const ejecutarOtraVez = (claude?: string): NonNullable<OpcionesLanzar["ejecutar"]> => (lz, op) =>
  esMotorOtro(lz.c.motor) ? ejecutarOtro(lz, op) : correrClaude(lz, { claude, alArrancar: op.alArrancar });

export interface OpcionesOrquesta extends OpcionesLanzar {
  /** Ganchos que se suman a los propios (medir, tablero…). */
  ganchos?: Ganchos;
  /** Cuántas veces mirar (cada `pausaMs`) si el hijo de --async ya tomó puesto (default 100 × 100 ms). */
  vueltasAsync?: number;
  pausaAsyncMs?: number;
  /** Con qué se relanza `pa` para el hijo de --async (default: este node con este script). */
  comandoAsync?: string[];
  /** La política de juego de un encargo remoto (inyectable para pruebas). */
  juego?: OpcionesJuego;
  /** El reloj de la espera por el ritmo de 5 h (inyectable para pruebas). */
  relojRitmo?: Reloj;
  /** Tope de argumentos del sistema, inyectable para pruebas. */
  topeArgs?: number;
}

/** Mide `bin args` como se lanzaría. Un `.cmd` de Windows que no es de npm no acepta los saltos de línea del encargo: acá se mide igual y, si no se puede lanzar, lo dice el lanzamiento. */
function excesoAlLanzar(pa: Pa, bin: string, args: string[], tope?: number) {
  let lanz = { file: bin, args, verbatim: false };
  try {
    lanz = /\.m?js$/i.test(bin) ? { file: process.execPath, args: [bin, ...args], verbatim: false } : paraLanzar(bin, args, pa.env, pa.plat);
  } catch {
    /* se mide la línea sin armar */
  }
  return excedeTopeArgumentos(lanz.file, lanz.args, pa.plat, tope, lanz.verbatim);
}

/** Comprueba que el argv de `claude` (prompt + contrato + flags) entre en el tope del sistema antes de lanzar. */
function verificarArgsClaude(pa: Pa, c: Corrida, o: OpcionesOrquesta, conSettings: boolean) {
  const bin = o.claude ?? resolverClaude(pa.env, pa.home, pa.esEjecutable ?? ((f) => esEjecutable(f, pa.plat)), pa.plat);
  const contrato = contratoClaude(pa, c);
  const paMudo: Pa = { ...pa, io: { out: () => {}, err: () => {} } };
  // En Windows la línea entera incluye `--settings` (sin encierro de Linux, así que es rápido); en Linux cada arg se mide por separado.
  const settings = conSettings || pa.plat === "win32"
    ? settingsWorker(paMudo, {
        hb: path.join(pa.state, `${c.slug}.heartbeat`),
        leer: c.leer,
        espejo: c.espejo,
        variante: o.hooks?.variante,
        node: o.hooks?.node,
        modelo: c.modelo,
        autocompact: c.autocompact,
        local: Boolean(c.local) || c.motor === "ollama",
        preset: c.preset,
        tipo: c.tipo,
        cwd: conSettings && pa.plat !== "win32" ? c.rutaTrabajo : undefined,
      })
    : "";
  const args = argsClaude(pa, c, { contrato, settings, nombre: nombreWorker(c) });
  return excesoAlLanzar(pa, bin, args, o.topeArgs);
}

const ahoraS = () => Math.floor(Date.now() / 1000);
const mtimeS = (f: string): number | null => {
  try {
    return Math.floor(statSync(f).mtimeMs / 1000);
  } catch {
    return null;
  }
};
const mtimeTranscript = (f: string): number | null => {
  try {
    return Math.floor(estadoTranscriptSync(f).mtimeMs / 1000);
  } catch {
    return null;
  }
};
const hay = (f: string) => existsSync(f);
/** `[[ -f f ]]`. */
const esArch = (f: string) => esArchivo(f);

/** Los transcripts `<sid>.jsonl` de la sesión bajo cualquier carpeta de proyecto, en el orden del glob (también los que están sólo comprimidos). */
function transcriptsDe(pa: Pa, sid: string): string[] {
  const proj = carpetaProyectos(pa);
  return listar(proj)
    .map((d) => path.join(proj, d, `${sid}.jsonl`))
    .filter((f) => esArch(f) || hayTranscriptSync(f));
}

/** `sesion_edad_min`: minutos desde el último uso de la sesión (mtime del transcript, o del archivo que guarda su id). "" si no hay. */
export function sesionEdadMin(pa: Pa, sid: string, archivo: string): number | null {
  let mejor: number | null = null;
  for (const f of transcriptsDe(pa, sid)) {
    const m = mtimeTranscript(f);
    if (m !== null && (mejor === null || m > mejor)) mejor = m;
  }
  if (mejor === null) mejor = mtimeS(archivo);
  if (mejor === null) return null;
  return Math.floor((ahoraS() - mejor) / 60);
}

/** `seguir_compactada`: [cuántas veces compactó, si la última corrida de esa conversación terminó bien] o null. */
export function seguirCompactada(pa: Pa, dir: string, sfile: string, runId: string): { comp: number; terminada: boolean } | null {
  const sid = leerTexto(runId ? path.join(dir, `${runId}.sid`) : sfile);
  if (!sid) return null;
  let comp = "";
  for (const f of transcriptsDe(pa, sid)) {
    comp = contarCompactaciones(f);
    break;
  }
  if (!/^[0-9]+$/.test(comp) || Number(comp) <= 0) return null;
  let ultima = "";
  for (const n of listar(dir, (x) => x.endsWith(".sid"))) {
    const f = path.join(dir, n);
    if (esArch(f) && leerTexto(f) === sid) ultima = f.slice(0, -".sid".length);
  }
  let terminada = false;
  if (ultima && esArch(`${ultima}.json`)) {
    const j = leerSalida(`${ultima}.json`);
    if (j && campoJson(j, "subtype") === "success" && j.is_error !== true && textoResultado(j).split("\n").some((l) => l.includes("RESULTADO:"))) terminada = true;
  }
  return { comp: Number(comp), terminada };
}

/** `claude_sano`: `claude --version` (30 s). Devuelve el error si no anda. */
export async function claudeSano(pa: Pa, claude?: string): Promise<{ ok: boolean; error: string }> {
  const bin = claude ?? resolverClaude(pa.env, pa.home, pa.esEjecutable ?? ((f) => esEjecutable(f, pa.plat)), pa.plat);
  const l = paraLanzar(bin, ["--version"], pa.env, pa.plat);
  const r = await correr(l.file, l.args, { env: pa.env, timeoutMs: 30_000, killAfterMs: 1000, plat: pa.plat, verbatim: l.verbatim });
  return { ok: r.codigo === 0, error: `${r.salida}${r.errores}`.replace(/\n+$/, "") };
}

/** `tablero_mudo 2 ficha <slug> --corta`: la ficha del proyecto, o "" (sin tablero, si falla, si tarda más de 2 s). */
async function fichaDe(pa: Pa, slug: string): Promise<string> {
  const tb = prefijoDe(pa, "tablero", pa.env.PA_TABLERO, pa.env.PA_TABLERO || path.join(pa.bin, "tablero"));
  if (!pa.env.TABLERO_DIR && pa.env.PA_STATE) return "";
  if (!esEjecutable(tb[tb.length - 1]!, pa.plat)) {
    avisarFalta(pa, "tablero", tb[tb.length - 1]!);
    return "";
  }
  try {
    const r = await correr(tb[0]!, [...tb.slice(1), "ficha", slug, "--corta"], { env: entornoCmd(tb, pa.env), timeoutMs: 2000, killAfterMs: 1000, plat: pa.plat });
    return r.codigo === 0 ? r.salida.replace(/\n+$/, "") : "";
  } catch {
    return "";
  }
}

/**
 * ¿La tarea lleva la ficha del proyecto? Son los pendientes del dueño y lo que va a otra empresa no se recupera: sólo con Claude o con un modelo
 * que corre en la máquina (`ollama:…` y `dsh:ollama/…`, salvo los `…-cloud`, que corren en ollama.com).
 */
export function llevaFicha(motor: string, modelo: string): boolean {
  if (motor === "claude") return true;
  const deOllama = motor === "ollama" || (motor === "dsh" && !esOpencode(modelo) && dshProveedor(modelo) === "ollama");
  return deOllama && !esOllamaNube(modelo);
}

const corteBytes120 = (t: string) => {
  let s = "";
  let b = 0;
  for (const c of t) {
    b += Buffer.byteLength(c);
    if (b > 120) break;
    s += c;
  }
  return s;
};

/** `DeProyecto.lanzar`: ver el encabezado. */
export function lanzarProyecto(o: OpcionesOrquesta = {}): DeProyecto {
  return (l, pa, p) => orquestar(l, pa, p, o);
}

async function orquestar(l: Llamada, pa: Pa, p: ProyectoCli, o: OpcionesOrquesta): Promise<number> {
  const { io, state } = pa;
  const env = pa.env;
  const slug = p.slug;
  const dir = p.dir;
  const ruta = p.ruta;
  const sfile = p.sfile;
  const leer = l.leer;
  const modelos = new Modelos(env, io, pa.home, pa.plat);

  // --- motor
  let motor = l.motor;
  let conClaude = motor === "claude" || motor === "ollama";

  // --- jefe remoto e id reservado (capacidad apagada por defecto; falla cerrado)
  if (env.PA_ASYNC && env[ENV_ID_RESERVADO]) {
    io.err(`pa: ${ENV_ID_RESERVADO} no va en el hijo de --async (el padre ya reclama el id).\n`);
    return 2;
  }
  const remoto = resolverContextoRemoto(pa);
  if (!remoto.ok) {
    io.err(remoto.mensaje);
    return remoto.codigo;
  }

  // --- dueño del estado: dos carpetas con el mismo nombre comparten `$STATE/<slug>` (también con --leer y --aca, que no pasan por el
  // worktree). Va acá y no en un helper común: `--hilos` consulta el mismo estado y no puede salir 87.
  if (!(await guardarDuenoDelEstado({ pa, proyecto: l.proyecto, ruta, slug, dir, ts: "", motor }))) return 87;

  // --- con qué git cuenta la carpeta. Se dice acá, antes de reclamar el id y de soltar al hijo de --async, así lo lee quien lanza.
  if (!leer) {
    const e = await estadoGit({ pa, proyecto: l.proyecto, ruta, slug, dir, ts: "", motor });
    const motivo = motivoSinGit(ruta, e);
    if (motivo) {
      io.err(motivo);
      return 87;
    }
    if (e.estado !== "ok" && !env.PA_ASYNC)
      io.err(`pa: aviso: ${porqueSinCopia(e)}. El worker va a trabajar directo sobre tus archivos, sin copia para volver atrás.\n`);
  }

  // Corte temprano si un id reservado ya fue reclamado antes (el reclamo atómico definitivo corre antes del fork).
  if (remoto.idReservado && estaReclamado(dir, remoto.idReservado)) {
    io.err(`pa: la corrida reservada '${remoto.idReservado}' de '${slug}' ya fue reclamada; no lanzo un segundo proceso.\n`);
    return ID_RECLAMADO;
  }

  // --- --leer --seguir
  if (leer && l.seguir) {
    if (!l.runId) {
      io.err("pa: --leer --seguir necesita --id <corrida>: las corridas --leer no guardan un casillero de sesión (es del worker que escribe). El id lo imprime pa --async; ver también: pa --estado.\n");
      return 2;
    }
    const c = path.join(dir, `${l.runId}.corrida`);
    if (esArch(c) && leerCampo(c, "rama")) {
      io.err(`pa: la corrida ${l.runId} de '${slug}' escribió en su worktree (rama ${leerCampo(c, "rama")}); un --leer corre en el tree principal y no la ve. Retomala sin --leer.\n`);
      return 2;
    }
  }
  // La conversación que ya está corriendo en otro proceso no se retoma.
  if (l.seguir) {
    let sidPedido = "";
    if (l.runId) sidPedido = leerTexto(path.join(dir, `${l.runId}.sid`));
    else if (!leer) sidPedido = leerTexto(sfile);
    if (sidPedido) {
      const mios = listar(state, (n) => n === `${slug}.running` || (n.startsWith(`${slug}@`) && n.endsWith(".running")) || (n.startsWith(`${slug}.leer-`) && n.endsWith(".running")));
      for (const n of mios) {
        const f = path.join(state, n);
        if (!esArch(f) || !runningVivo(f) || leerCampo(f, "sid") !== sidPedido) continue;
        io.err(`pa: esa conversación ya está corriendo (${n}). Esperala con: pa --esperar '${l.proyecto}' --id ${leerCampo(f, "id")}\n`);
        return 75;
      }
    }
  }
  // El casillero `<slug>.session` es del último writer que terminó bien; si es de otro jefe (o de otra máquina) se pide --id.
  if (l.seguir && !leer && !l.runId && esArch(`${sfile}.ts`)) {
    const tsCas = leerTexto(`${sfile}.ts`);
    const cc = path.join(dir, `${tsCas}.corrida`);
    if (tsCas && esArch(cc)) {
      const jCas = jefeDePa(pa, leerCampo(cc, "jefe_id"), tsCas);
      const mCas = leerCampo(cc, "jefe_maquina") || leerCampo(path.join(dir, `${tsCas}.jefe`), "jefe_maquina");
      const yo = remoto.jefeId;
      const yoMaq = remoto.jefeMaquina;
      if (mCas !== yoMaq || (jCas && yo && jCas !== yo)) {
        const quien = mCas ? `${leerCampo(cc, "jefe") || jCas}@${mCas}` : leerCampo(cc, "jefe");
        io.err(`pa: la última sesión guardada de '${slug}' (corrida ${tsCas}) es de otro jefe (${quien}). No la retomo sin --id: pa '${l.proyecto}' --seguir --id <tu corrida> '...'\n`);
        return 2;
      }
    }
  }
  // Con jefe remoto, `--seguir --id` sólo puede retomar una corrida del mismo jefe y la misma máquina.
  if (l.seguir && l.runId && remoto.jefeMaquina) {
    const cc = path.join(dir, `${l.runId}.corrida`);
    const jf = path.join(dir, `${l.runId}.jefe`);
    const jOrig = leerCampo(cc, "jefe_id") || leerCampo(jf, "jefe_id");
    const mOrig = leerCampo(cc, "jefe_maquina") || leerCampo(jf, "jefe_maquina");
    if (jOrig !== remoto.jefeId || mOrig !== remoto.jefeMaquina) {
      io.err(`pa: la corrida '${l.runId}' de '${slug}' no pertenece al jefe remoto ${remoto.jefeId}@${remoto.jefeMaquina}.\n`);
      return 2;
    }
  }

  // --- --seguir sobre una sesión de caché frío
  let frio = false;
  let frioId = ""; // la corrida de la sesión fría: de ella sale el resumen de traspaso
  const fijo = /^[0-9]+$/.test(env.PA_CACHE_FRIO_MIN ?? "") ? Number(env.PA_CACHE_FRIO_MIN) : NaN;
  const frioMin = Number.isFinite(fijo) ? fijo : null;
  // Grok guarda la conversación en su casa: retomarla no depende del caché de Claude.
  if (l.seguir && frioMin !== 0 && motor !== "grok") {
    let fsid = "";
    let farch = "";
    if (l.runId) {
      farch = path.join(dir, `${l.runId}.sid`);
      fsid = leerTexto(farch);
    } else if (!leer) {
      farch = sfile;
      fsid = leerTexto(sfile);
    }
    if (fsid) {
      const cache = frioMin === null ? cacheDeSesion(pa, fsid) : null;
      const ahora = ahoraS();
      const edad = cache ? Math.floor((ahora - cache.desde) / 60) : sesionEdadMin(pa, fsid, farch);
      const vencido = cache ? ahora >= cache.desde + cache.ttl : edad !== null && edad > (frioMin ?? 55);
      if (edad !== null && vencido) {
        frio = true;
        frioId = l.runId || leerTexto(`${sfile}.ts`);
        io.err(`pa: sesión de hace ${edad >= 120 ? `${Math.floor(edad / 60)}h` : `${edad}min`}: caché frío, arranco nueva.\n`);
      }
    }
  }

  // --- --seguir sobre una sesión que ya compactó
  if (l.seguir && !frio) {
    const c = seguirCompactada(pa, dir, sfile, l.runId);
    if (c) {
      if (c.terminada && !l.force) {
        io.err(`pa: NO retomo: esa sesión de '${slug}' ya compactó ${c.comp} vez/veces. Retomarla arranca con el contexto casi lleno y vuelve a compactar enseguida (una tarea chica costó 5 compactaciones).\n`);
        io.err("pa: lanzá una corrida limpia con la tarea autocontenida (sin --seguir). Si de verdad necesitás ese hilo: agregá --force.\n");
        return 2;
      }
      if (!c.terminada) io.err(`pa: (esa sesión ya compactó ${c.comp} vez/veces; la retomo igual porque la corrida quedó sin cerrar)\n`);
    }
  }

  // --- cierre por cupo: la suscripción de este modelo quedó bajo el umbral de Ajustes (`$PA_STATE/cierre-cupo.json`); un -m forzado también se frena
  const cierre = cierreDeModelo(cierresVigentes(pa.state), l.modelo, l.cuentaUsada || null);
  // los créditos de API no gastan el plan: con ellos prendidos ni el cierre ni el límite guardado frenan (creditos-claude.ts)
  const conCreditos = () => motor === "claude" && pagarConCreditos({ env, home: pa.home, plat: pa.plat, state: pa.state, io }, l, l.modelo);
  if (cierre && !conCreditos()) {
    io.err(`pa: ${textoSinCupo(cierre)} (${l.modelo}; quedan ${cierre.restante} %, umbral ${cierre.umbral} %). No lanzo; con otra suscripción: -m <modelo>.\n`);
    return 76;
  }

  // --- límite de sesión conocido
  const limite = limiteDe(pa, l.cuentaUsada);
  if (motor === "claude" && esArch(limite)) {
    const hasta = leerTexto(limite);
    const vigente = /^[0-9]+$/.test(hasta) && Number(hasta) > ahoraS() && !soltarLimite(pa.state, l.cuentaUsada, l.modelo, env, pa.home);
    if (vigente && !conCreditos()) {
      io.err(`pa: límite de sesión de la suscripción hasta las ${horaMinuto(Number(hasta), env.TZ)}. No lanzo.\n`);
      io.err(`pa: si creés que ya se liberó: rm ${limite}\n`);
      return 76;
    }
    // pagando con créditos el límite del plan sigue valiendo para las demás
    if (!vigente) rmSync(limite, { force: true });
  }

  // --- sesión: limpia por default
  let sid = "";
  let resume = false;
  let edadH: number | null = null;
  if (l.seguir && l.runId) {
    const f = path.join(dir, `${l.runId}.sid`);
    if (!esArch(f)) {
      io.err(`pa: no tengo el session_id de la corrida '${l.runId}' de '${slug}' (falta ${f}).\n`);
      return 1;
    }
    sid = leerTexto(f);
    resume = true;
    edadH = Math.floor((ahoraS() - (mtimeS(f) ?? ahoraS())) / 3600);
  } else if (l.seguir && esArch(sfile)) {
    sid = leerTexto(sfile);
    resume = true;
    edadH = Math.floor((ahoraS() - (mtimeS(sfile) ?? ahoraS())) / 3600);
  }
  let retomaTrabajo = resume;
  if (frio) {
    resume = false;
    retomaTrabajo = true;
  }
  if (!resume) sid = randomUUID();
  let tsRetomada = "";
  if (retomaTrabajo) {
    tsRetomada = l.runId || leerTexto(`${sfile}.ts`);
    if (!tsRetomada) tsRetomada = "-";
  }
  if (l.actualizar) tsRetomada = l.actualizar;
  if (l.retomaDe) tsRetomada = l.retomaDe; // --seguir-con: el puesto y la rama de esa corrida, con sesión limpia

  // --- comprobar tope de argumentos de Claude antes de `claude --version` y antes de forkar `--async`
  if (conClaude) {
    const previa: Corrida = {
      proyecto: l.proyecto,
      slug,
      ts: "",
      ruta,
      rutaTrabajo: ruta,
      rama: "",
      base: "",
      origen: "",
      puesto: "",
      leer,
      usaWorktree: !leer && !l.aca,
      tengoLock: false,
      modelo: l.modelo,
      esfuerzo: l.esfuerzo,
      cuenta: l.cuentaUsada,
      tarea: l.tarea,
      tareaJefe: l.tarea,
      lanzo: "jefe",
      tipo: l.tipo,
      preset: l.preset || undefined,
      advisor: l.advisor || undefined,
      sid,
      resume,
      conMcp: l.conMcp,
      web: llevaWeb({ web: l.web, leer, tipo: l.tipo, tarea: l.tarea }),
      maxTurns: l.maxTurns,
      maxBudget: l.maxBudget,
      espejo: l.espejo || undefined,
      autocompact: l.autocompactPedido ? (l.autocompactPedido === "nativo" ? "" : l.autocompactPedido) : modelos.autocompactDe(l.modelo, pa.autocompact),
      modeloFlojo: !leer && Boolean(l.flojo),
      baseDelta: [],
      jefe: remoto.jefe,
      jefeId: remoto.jefeId,
      async: Boolean(l.async || env.PA_ASYNC),
      motor,
      local: motor === "ollama" ? { url: l.localUrl, modelo: l.localModelo } : undefined,
    };
    const exceso = verificarArgsClaude(pa, previa, o, false);
    if (exceso) {
      io.err(mensajeTopeArgumentos(exceso, l.modelo));
      return 2;
    }
  }

  // --- repetido o pisándose con otro vivo (solapes.ts); lo mira quien lanza, no el hijo de --async ni la que sigue a una que esperaba
  if (!leer && !env.PA_ASYNC && !env.PA_SIGUE_ESPERA) {
    const rc = await revisarSolapes(pa, { proyecto: l.proyecto, slug, dir, ruta, tarea: l.tarea, retoma: tsRetomada, igual: l.igual, briefArchivo: l.briefArchivo });
    if (rc) return rc;
  }

  // --- claude instalado y sano (el hijo de --async no lo repite)
  if (!env.PA_ASYNC && conClaude) {
    const s = await claudeSano(pa, o.claude);
    if (!s.ok) {
      const rc = claudeRc(pa);
      io.err(claudeFalla(pa, rc, s.error));
      return rc;
    }
  }

  // --- async: relanzarse desacoplado y volver
  if (l.async) {
    // con el ritmo de 5 h prendido el hijo puede tener que volver a elegir: necesita lo pedido, no sólo lo elegido (ritmo.ts)
    if (l.sinRitmo) env.PA_SIN_RITMO = "1";
    else if (l.pedido && planDePa(pa).ritmo) env.PA_RITMO_PEDIDO = JSON.stringify(l.pedido);
    const x0: ProyectoWt = { pa, proyecto: l.proyecto, ruta, slug, dir, ts: "", motor };
    await lanzarAsync(pa, {
      proyecto: l.proyecto,
      slug,
      dir,
      leer,
      hijoArgs: argsHijo({
        proyecto: l.proyecto,
        modelo: l.modelo,
        leer,
        seguir: l.seguir,
        mcp: l.conMcp,
        web: l.web,
        maxTurns: l.maxTurns || 0,
        maxTurnsDefault: !l.maxTurnsDado,
        maxBudget: l.maxBudget,
        runId: l.runId,
        actualizar: l.actualizar,
        retomaDe: l.retomaDe,
        baseRama: l.baseRama,
        sucioMio: l.sucioMio,
        aca: l.aca,
        force: l.force,
        tipo: l.tipo,
        fase: l.fase,
        tareaId: l.tareaId,
        subtarea: l.subtarea,
        titulo: l.titulo,
        indivisible: l.indivisible,
        rubrica: l.rubrica,
        okDueno: l.okDueno,
        cuenta: l.cuenta,
        espejo: l.espejo,
        effortPedido: l.esfuerzoPedido,
        preset: l.preset,
        advisor: l.advisor,
        autocompactPedido: l.autocompactPedido,
      }),
      tarea: l.tarea,
      auditarSha: l.auditarSha,
      pedidos: l.pedidos,
      topeArgs: o.topeArgs,
      pedido: { tarea: l.tarea, modelo: l.modelo, effort: l.esfuerzo, cuenta: l.cuenta, titulo: l.titulo },
      repartoTipo: l.repartoTipoRelanzable,
      repartoFallo: l.repartoFallo,
      fallbackResto: l.fbResto,
      pagoOk: l.pagoOk,
      comando: o.comandoAsync,
      avisarParalelo: (ts) => avisarParalelo({ ...x0, ts }, ts),
      vueltas: o.vueltasAsync,
      pausaMs: o.pausaAsyncMs,
      idReservado: remoto.idReservado || undefined,
    });
    return 0;
  }

  // --- puesto
  let ts = env.PA_TS || idCorrida();
  if (remoto.idReservado) {
    const rec = reclamarIdReservado(dir, remoto.idReservado, {
      leer,
      jefe: remoto.jefe,
      jefeId: remoto.jefeId,
      jefeMaquina: remoto.jefeMaquina,
    });
    if (!rec.ok) {
      io.err(`pa: la corrida reservada '${remoto.idReservado}' de '${slug}' ya fue reclamada (${rec.motivo}); no lanzo un segundo proceso.\n`);
      return ID_RECLAMADO;
    }
    ts = remoto.idReservado;
  }
  // Si el lanzador de `--async` cayó antes de anotar `<ts>.pid`, el hijo desacoplado deja su propio pid con el mismo id.
  if (env.PA_ASYNC && env.PA_TS) {
    const pidF = path.join(dir, `${ts}.pid`);
    if (!leerTexto(pidF)) {
      mkdirSync(dir, { recursive: true });
      escribirAtomicoSync(pidF, String(process.pid));
    }
  }
  // Con jefe remoto en primer plano (o si faltó el `.jefe` previo), la relación queda en `.jefe` también en `--leer`.
  if (remoto.jefeMaquina && !esArch(path.join(dir, `${ts}.jefe`))) {
    mkdirSync(dir, { recursive: true });
    escribirArchivoJefe(path.join(dir, `${ts}.jefe`), {
      jefe: remoto.jefe,
      jefeId: remoto.jefeId,
      jefeMaquina: remoto.jefeMaquina,
      pedido: { tarea: l.tarea, modelo: l.modelo, effort: l.esfuerzo, cuenta: l.cuenta, titulo: l.titulo },
    });
  }
  // reparto no eligió (falló): queda anotado junto a la corrida y el resultado lo muestra; el default no es una elección de reparto
  const falloReparto = l.repartoFallo || env.PA_REPARTO_FALLO || "";
  delete env.PA_REPARTO_FALLO;
  if (falloReparto) {
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, `${ts}.reparto-fallo`), `${falloReparto}\nmodelo=${l.modelo}\n`);
  }
  const tareaJefe = l.tarea;
  const lanzo = /^[a-z0-9_-]+$/.test(env.PA_ORIGEN || "jefe") ? env.PA_ORIGEN || "jefe" : "jefe";
  const modeloWt = () => (l.motor === "ollama" && l.localModelo ? l.localModelo : l.modelo);
  const xw: ProyectoWt = { pa, proyecto: l.proyecto, ruta, slug, dir, ts, motor, modelo: modeloWt() };
  // La que Trama relanza por cupo sigue donde estaba: si esa corrida fue con --aca, ésta también.
  if (env.PA_SIGUE_ESPERA && leerCampo(path.join(dir, `${tsRetomada}.corrida`), "puesto") === "aca") l.aca = true;
  const parar = new AbortController();
  const adm = new Admision(xw, {
    leer,
    clase: claseDeCorrida(Boolean(leer), l.tipo ?? ""),
    aca: l.aca,
    juego: o.juego,
    tsRetomada,
    sesionLimpia: Boolean(l.retomaDe),
    async: Boolean(env.PA_ASYNC),
    // tope de workers vivos por grupo de cupo (`tope_vivos`): el modelo y la cuenta se leen cada vez, porque la espera de cupo los cambia
    cupo: {
      topes: modelos.topeVivos(),
      modo: () => modoDePa(pa),
      grupoDe: (m, c) => grupoDeTope(m, c, grupoDeModelo),
      actual: () => ({ modelo: l.modelo, cuenta: l.cuentaUsada }),
    },
    alMensaje: (m) => {
      if (m.orden === ORDEN_PARAR.orden) parar.abort();
    },
  });
  // --- la que sigue a una que esperaba cupo. Con --async se anuncia antes de hacer cola (`relevo`): mientras ésta viva, nadie relanza a la otra; si muere
  // en cola, la otra sigue en espera y se relanza de nuevo (retomar-workers.ts). Recién con el puesto tomado y la rama lista la reemplaza.
  const vieja = tsRetomada && tsRetomada !== "-" ? tsRetomada : "";
  const esperaba = vieja ? leerEspera(dir, vieja) : null;
  let anunciada = false;
  // La relanza Trama (retomar-workers.ts) por ese corte: si entre que lo tomó y ahora la pararon o la siguió otra, no es un `--seguir` cualquiera.
  const porCorte = env.PA_SIGUE_ESPERA || "";
  delete env.PA_SIGUE_ESPERA;
  if (porCorte && !(esperaba?.esperando && String(esperaba.retomas) === porCorte)) {
    io.err(`pa: la corrida ${vieja || "?"} ya no espera cupo (la pararon o la siguió otra): no la sigo.\n`);
    if (env.PA_ASYNC) await escribirAtomico(path.join(dir, `${ts}.listo`), `salida=\nrc=1\nsid=${sid}\nmotivo=ya no espera cupo, no corrió nada\n`).catch(() => {});
    return 1;
  }
  if (esperaba?.esperando) {
    if (esperaba.relevo && esperaba.relevo !== ts && pidCorridaVivo(path.join(dir, `${esperaba.relevo}.pid`), pa.plat) !== null) {
      io.err(`pa: a la corrida ${vieja} ya la sigue ${esperaba.relevo}, que está en cola. No lanzo otra.\n`);
      if (env.PA_ASYNC) await escribirAtomico(path.join(dir, `${ts}.listo`), `salida=\nrc=1\nsid=${sid}\nmotivo=ya la sigue ${esperaba.relevo}, no corrió nada\n`).catch(() => {});
      return 1;
    }
    if (env.PA_ASYNC) {
      ponerEspera(dir, vieja, { ...esperaba, relevo: ts });
      anunciada = true;
    }
  }
  /** Hereda la cuenta de cuántas veces siguió sola y saca a la vieja de la vista. false: mientras hacía cola la pararon, o la siguió otra. */
  const ocuparEspera = async (): Promise<boolean> => {
    if (!esperaba?.esperando) return true;
    const ahora = leerEspera(dir, vieja);
    if (!ahora?.esperando || (anunciada && ahora.relevo !== ts)) return false;
    ponerEspera(dir, ts, { esperando: false, vuelve: ahora.vuelve, retomas: ahora.retomas, modelo: ahora.modelo, effort: ahora.effort });
    await hiloPoner(dir, vieja, "archivado", isoSegundos()).catch(() => {});
    quitarEspera(dir, vieja);
    return true;
  };
  // mientras espera, una señal que la cierre deja escrito el motivo (muerte.ts); desde que toma puesto las señales son de lanzar.ts
  const dejarDeVigilar = env.PA_ASYNC ? vigilarCola(dir, ts) : () => {};
  let tengoLock = false;
  let ritmo: Awaited<ReturnType<typeof esperarRitmo>> = null;
  try {
    // 5 h llena (o la semanal de un -m claude-*) que vuelve pronto (el hijo de --async): cola sin puesto hasta el reinicio, mismo modelo
    await esperarReinicio(pa, l, adm, dir, ts);
    // sin_cupo=esperar con todo lleno (el hijo de --async): cola sin puesto hasta que reparto ofrezca un candidato con cupo
    const sinCupo = await esperarCupo(pa, l, adm, dir, ts);
    if (sinCupo !== null) {
      // vencida la espera sin puesto ni .running: el `.listo` deja el 96 y su causa, si no `--esperar` ve un pid muerto sin resultado (82)
      if (env.PA_ASYNC)
        await escribirAtomico(path.join(dir, `${ts}.listo`), `salida=\nrc=${sinCupo}\nsid=${sid}\nmotivo=sin cupo: venció la espera de cupo (sin_cupo=esperar), no corrió nada\n`).catch(() => {});
      return sinCupo;
    }
    // ritmo del cupo de 5 h, con el modelo ya elegido y todavía sin puesto (ritmo.ts)
    ritmo = await esperarRitmo(pa, l, adm, dir, o.relojRitmo);
    if (ritmo && "rc" in ritmo) return ritmo.rc;
    if (ritmo) {
      // la vuelta es un lanzamiento nuevo: el aviso del primer intento no vale. El `.cola` y la vigilancia siguen hasta que pone los suyos
      rmSync(path.join(dir, `${ts}.reparto-fallo`), { force: true });
      let rc = 1;
      let dijo = "";
      try {
        rc = await l.reelegir!(ritmo.esperado, (t) => {
          if (!t.startsWith("pa: si creés")) dijo = t.trim().split("\n").at(-1)!.replace(/^pa: /, "").replace(/[.]$/, "") || dijo;
        });
        return rc;
      } catch (e) {
        if (e instanceof Salida) rc = e.codigo;
        else dijo = `falló por dentro: ${e instanceof Error ? e.message : String(e)}`;
        throw e;
      } finally {
        // no llegó a tomar puesto: sin un `.listo` el trabajo desaparece (o queda como un pid muerto sin causa)
        if (rc !== 0 && !tieneCierre(dir, ts)) {
          const motivo = `no arrancó tras esperar por el ritmo de 5 h (código ${rc})${dijo ? `: ${dijo.replace(/\s+/g, " ")}` : ""}`;
          await escribirAtomico(path.join(dir, `${ts}.listo`), `salida=\nrc=${rc}\nsid=${sid}\nmotivo=${motivo}\nritmo=1\n`).catch(() => {});
          rmSync(path.join(dir, `${ts}.cola`), { force: true });
        }
      }
    }
    // Qwen 4 con un juego abierto no toma puesto para después rechazarse: si lo eligió reparto va a Claude; si no, hace cola (o sale 75).
    let enCola = false;
    while (l.modelo === QWEN4_DSH) {
      const juego = await juegoEnCurso(pa);
      if (!juego) break;
      if (!(await qwen4AClaude(pa, l))) {
        io.err(`pa: ${juego}: va con ${l.modelo}.\n`);
        break;
      }
      if (!env.PA_ASYNC) {
        io.err(`pa: ${juego}. No lanzo; con --async queda en cola hasta que se pueda.\n`);
        return 75;
      }
      mkdirSync(dir, { recursive: true });
      if (!enCola) io.err(`pa: ${juego}: queda en cola hasta que se cierre.\n`);
      enCola = true;
      adm.escribirCola(`juego: ${juego}`);
      await new Promise((r) => setTimeout(r, o.juego?.pausaMs ?? PAUSA_JUEGO_MS));
    }
    if (enCola) rmSync(path.join(dir, `${ts}.cola`), { force: true });
    // la espera pudo cambiar el modelo y con él el motor y la cuenta: lo que sigue (ficha, autocompact, la llamada) lo usa
    motor = l.motor;
    conClaude = motor === "claude" || motor === "ollama";
    xw.motor = motor;
    xw.modelo = modeloWt();
    if (leer) {
      await adm.esperarLugar();
      mkdirSync(dir, { recursive: true });
      writeFileSync(path.join(dir, `${ts}.leer`), "");
      // sin lock nadie limpia el .running de un --leer que murió a lo bruto: cada --leer barre los muertos de su proyecto
      for (const n of listar(state, (x) => x.startsWith(`${slug}.leer-`) && x.endsWith(".running"))) {
        const f = path.join(state, n);
        if (esArch(f) && !runningVivo(f)) for (const g of [f, f.replace(/\.running$/, ".heartbeat"), `${f.replace(/\.running$/, ".heartbeat")}.turnos`]) rmSync(g, { force: true });
      }
    } else {
      await adm.tomarPuesto();
      tengoLock = adm.tengoLock;
    }
  } finally {
    dejarDeVigilar();
  }
  const puesto = leer ? "" : adm.puesto;
  const run = leer ? path.join(state, `${slug}.leer-${ts}.running`) : adm.run;
  const hb = leer ? path.join(state, `${slug}.leer-${ts}.heartbeat`) : adm.hb;
  rmSync(`${hb}.turnos`, { force: true });

  // Todo camino de salida de acá para abajo deja el .ultimo (y el .listo de --async): es el trap de EXIT del bash.
  const salidaTemprana = async (rc: number, motivo = ""): Promise<number> => {
    const linea = `salida=\nrc=${rc}\nsid=${sid}\n${motivo ? `motivo=${motivo.replace(/\s+/g, " ").trim()}\n` : ""}`;
    if (tengoLock) {
      await escribirAtomico(p.ult, linea).catch(() => {});
      if (env.PA_ASYNC) await escribirAtomico(path.join(dir, `${ts}.listo`), linea).catch(() => {});
    } else if (leer && env.PA_ASYNC) await escribirAtomico(path.join(dir, `${ts}.listo`), linea).catch(() => {});
    for (const f of [run, hb, `${hb}.turnos`]) rmSync(f, { force: true });
    await adm.soltarTodo();
    return rc;
  };

  try {
    // --- worktree
    const t = await prepararWorktree(xw, tsRetomada, puesto, { leer, desde: l.baseRama });
    if (t.codigo !== 0) return await salidaTemprana(t.codigo);
    if (!leer) avisarParalelo(xw, ts);
    if (!(await ocuparEspera())) {
      io.err(`pa: la corrida ${vieja} ya no espera cupo (la pararon o la siguió otra): no la sigo.\n`);
      return await salidaTemprana(130);
    }

    // --- archivos sucios que ya había
    let sucios: string[] = [];
    if (!(l.seguir || l.sucioMio || leer)) sucios = await suciosDe(ruta, state, env);
    const baseDelta = t.usaWorktree ? [] : sucios;
    let tarea = l.tarea;
    if (sucios.length > 0 && t.usaWorktree) {
      io.err(`pa: el tree principal de '${slug}' tiene ${sucios.length} archivo(s) sin commitear${edadSucios(ruta, sucios)}. El worker no los ve: trabaja aislado en su worktree.\n`);
    } else if (sucios.length > 0) {
      tarea = `${tarea}\n\nAVISO DEL ORQUESTADOR: cuando arrancaste, el repo YA tenía ${sucios.length} archivos sin commitear\nde otra sesión. No son tuyos:\n${sucios.slice(0, 20).map((x) => `  ${x}\n`).join("")}No los toques ni los metas en tus commits: commiteá SOLO los archivos que tocaste, uno por\nuno. Si tu cambio cae encima de uno de esos, trabajá arriba de lo que hay y decilo en DECISION\nen vez de bundlearlo o revertirlo.`;
      io.err(`pa: '${slug}' arranca SUCIO: ${sucios.length} archivo(s) sin commitear que NO son de este worker${edadSucios(ruta, sucios)}.\n`);
      io.err("    Los va a esquivar, y gastar turnos en eso. Si es trabajo huérfano: commitealo, mandalo a una rama, o tiralo.\n");
    }

    if (t.clavesAjenas?.length) tarea = `${tarea}\n\n${avisoClavesAjenas(t.clavesAjenas)}`;
    if (t.aMedias) tarea = `${tarea}\n\nAVISO DEL ORQUESTADOR: el worktree quedó a medias (${t.aMedias}) por la corrida que retomás. Miralo con git status antes de tocar nada, terminalo sin descartar lo resuelto y no commitees marcas de choque.`;
    if (t.apartadas?.length) tarea = `${tarea}\n\n${avisoApartadas(t.apartadas)}`;
    if (t.clavesApartadas?.length) tarea = `${tarea}\n\nAVISO DEL ORQUESTADOR: antes de arrancarte, pa apartó estos archivos de claves que estaban en tu carpeta de trabajo: ${t.clavesApartadas.map((f) => `\`${f}\``).join(", ")}. No es un error tuyo: a tu modelo no se le dejan a la vista. Quedaron guardados, no los busques; si sin ellos no podés seguir, decilo en DECISION.`;

    // --- el transcript de una sesión retomada tiene que verse desde el cwd de la corrida
    const transcript = path.join(carpetaProyectos(pa), escapar(t.rutaTrabajo), `${sid}.jsonl`);
    // `claude --resume` lee el archivo de verdad: si estaba comprimido se descomprime ahora (y queda marcado como en uso, transcript-zst.ts).
    if (resume) {
      let fallo = "";
      for (const f of transcriptsDe(pa, sid)) {
        try {
          await restaurarTranscript(f);
        } catch (e) {
          // Aunque haya un `.jsonl`, con el comprimido al lado es sólo lo último: seguir así sería seguir sin memoria.
          fallo ||= `${comprimidoDe(f)}: ${e instanceof Error ? e.message : e}`;
        }
      }
      if (fallo) {
        io.err(`pa: no pude descomprimir la conversación de esa sesión, así que no la sigo (${fallo}).\n`);
        io.err("    El comprimido quedó como estaba. Si falta lugar en el disco, liberalo y repetí el comando; para empezar de cero, sin --seguir.\n");
        return await salidaTemprana(1);
      }
    }
    if (resume && !hay(transcript)) {
      for (const f of transcriptsDe(pa, sid)) {
        if (lstatSync(f).isSymbolicLink()) continue;
        try {
          // En Windows un symlink de archivo pide privilegios (`EPERM`) y la sesión se perdía callada: ahí va hardlink o copia.
          enlazarArchivo(f, transcript, { plat: pa.plat });
          io.err(`pa: el transcript de la sesión vivía en ${path.dirname(f)}; lo enlacé para retomarla desde ${t.rutaTrabajo}.\n`);
        } catch {
          /* `ln -s … 2>/dev/null` */
        }
        break;
      }
    }

    // --- --actualizar: la tarea es fija
    let actualizar: Corrida["actualizar"];
    if (l.actualizar) {
      const r = await armarActualizar(fijarProy(pa, l.proyecto, ruta), l.actualizar, { rama: t.rama, base: t.base, extra: tarea });
      tarea = r.tarea;
      actualizar = { shaMain: r.shaMain };
    }

    // --- --seguir en caché frío: la sesión es nueva, así que lleva el mismo resumen de traspaso que --seguir-con (sin él sólo vería el texto corto)
    let originalTraspaso = "";
    if (frio && frioId && !l.actualizar && !l.retomaDe) {
      const r = await armarSeguirCon(pa, { slug, dir }, frioId, "", tarea, "caché frío: sesión nueva");
      const secreto = r.ok ? secretoDelResumen(motor, l.modelo, r.tarea, l.localModelo ?? "") : "";
      if (secreto) io.err(`pa: (no mando el resumen de la sesión fría a '${l.modelo}': ${secreto}. Va sólo el pedido.)\n`);
      else if (r.ok) {
        if (r.aviso) io.err(r.aviso);
        tarea = r.tarea;
        originalTraspaso = r.original;
      } else io.err(`pa: (no pude armar el resumen de la sesión fría: ${r.mensaje.replace(/^pa: /, "").trim()} Va sólo el pedido.)\n`);
    }

    const solape = leer ? { texto: "", solapa: "" } : await avisoDeSolape(pa, p, ts, l.tarea);
    tarea += solape.texto;

    // --- lo que hereda un --seguir (o --actualizar) de la corrida que retoma
    let origen = "";
    const cRet = path.join(dir, `${tsRetomada}.corrida`);
    if (tsRetomada && tsRetomada !== "-" && esArch(cRet)) origen = leerCampo(cRet, "origen");
    if (!origen) origen = tsRetomada;
    if (origen === "-") origen = "";
    // rama nueva (la de la corrida retomada ya entró o no está): esta corrida es la dueña, para `--ramas` y la integración
    const ramaPropia = t.usaWorktree && t.rama !== leerCampo(cRet, "rama");
    let tipo = l.tipo;
    let fase = l.fase;
    let tareaId = l.tareaId;
    let subtarea = l.subtarea;
    let rubrica = l.rub?.norm ?? "";
    let preset = l.preset;
    let skills: string[] = [];
    let web = l.web;
    const hRet = path.join(dir, `${tsRetomada}.hilo`);
    if (tsRetomada && esArch(hRet)) {
      if (!tipo) {
        tipo = leerCampo(hRet, "tipo");
        if (!new RegExp(`^(${TIPOS_VALIDOS})$`).test(tipo)) tipo = "";
      }
      fase ||= leerCampo(hRet, "fase");
      preset ||= leerCampo(hRet, "preset");
      if (resume) skills = leerCampo(hRet, "skills").split(",").filter(Boolean);
      web ||= leerCampo(hRet, "web") === "1";
      tareaId ||= leerCampo(hRet, "tarea_id");
      subtarea ||= leerCampo(hRet, "subtarea");
      if (!l.rubrica && !rubrica) rubrica = leerCampo(hRet, "rubrica");
    }
    // El tipo definitivo (puede venir de la corrida que retoma): el tope por tipo se recalcula con él.
    if (!l.maxTurnsDado) l.maxTurns = String(topeDeTurnos(tipo, pa.plan, leer, Boolean(l.indivisible)));

    // --- la ficha va en la TAREA (no en el contrato: el contrato es el prefijo del caché)
    const ficha = !resume && llevaFicha(motor, l.modelo) ? await fichaDe(pa, slug) : "";
    const paralelos = leer
      ? ""
      : otrosWriters(xw, ts)
          .map((w) => `- ${w.id} (${w.puesto === "aca" ? "tree principal" : `puesto ${w.puesto}`}): ${corteBytes120(w.tarea)}`)
          .join("\n");

    const cuentaEnv = cuentaEnvDe(l.cuentaEnv);
    const c: Corrida = {
      proyecto: l.proyecto,
      slug,
      ts,
      ruta,
      rutaTrabajo: t.rutaTrabajo,
      rama: t.rama,
      base: t.base,
      origen,
      ramaPropia,
      puesto,
      espera: adm.espera,
      leer,
      usaWorktree: t.usaWorktree,
      sinCopia: t.sinCopia,
      tengoLock,
      modelo: l.modelo,
      esfuerzo: l.esfuerzo,
      efVacio: l.efVacio,
      cuenta: l.cuentaUsada,
      cuentaEnv,
      tarea,
      tareaJefe,
      lanzo,
      tipo,
      preset: preset || undefined,
      skills,
      advisor: l.advisor || undefined,
      fase,
      tareaId,
      rubrica,
      subtarea,
      titulo: l.titulo,
      indivisible: l.indivisible,
      sid,
      resume,
      conMcp: l.conMcp,
      web: llevaWeb({ web, leer, tipo, tarea: tareaJefe }),
      maxTurns: l.maxTurns,
      maxBudget: l.maxBudget,
      sinPlan: l.sinPlan,
      espejo: l.espejo || undefined,
      actualizar,
      autocompact: l.autocompactPedido ? (l.autocompactPedido === "nativo" ? "" : l.autocompactPedido) : conClaude ? modelos.autocompactDe(l.modelo, pa.autocompact) : "",
      ficha,
      modeloFlojo: !leer && Boolean(l.flojo),
      paralelos,
      solapa: solape.solapa,
      baseDelta,
      edadH,
      jefe: remoto.jefe,
      jefeId: remoto.jefeId,
      async: Boolean(env.PA_ASYNC),
      motor,
      local: motor === "ollama" ? { url: l.localUrl, modelo: l.localModelo } : undefined,
      ocEffort: l.ocEffort,
      locales: motor === "dsh" ? localesDe(modelos) : undefined,
    };
    // un relanzamiento por cupo recalcula el tope desde `pa.autocompact`: el pedido tiene que seguir mandando
    if (l.autocompactPedido) pa.autocompact = l.autocompactPedido === "nativo" ? "nativo" : Number(l.autocompactPedido);
    if (preset && !presetDe(pa, { preset })) io.err(`pa: el preset '${preset}' no existe en presets.json: va sin preset (sólo el apagado global).\n`);
    if (c.advisor && conClaude && !advisorDe(pa, c)) io.err(`pa: --advisor ${c.advisor} no se pasa: el par con '${c.modelo}' no vale o algo del entorno lo apaga.\n`);
    const envRun: Env = { ...env };
    if (remoto.jefeMaquina) envRun[ENV_JEFE_MAQUINA] = remoto.jefeMaquina;
    delete envRun[ENV_ID_RESERVADO];
    if (t.cargoTargetDir) envRun.CARGO_TARGET_DIR = t.cargoTargetDir;
    const paRun: Pa = t.cargoTargetDir || env[ENV_ID_RESERVADO] ? { ...pa, env: envRun } : pa;
    const g: Ganchos = ganchosDe(pa, l, {
      enfriar: async (m, salida) => {
        // enfriar_modelo: lo que dijo OpenCode va a --opencode-limite (agota el grupo gratis si era su límite); NVIDIA no comparte ese límite
        if (salida !== undefined && !esNvidia(m)) await repartoProceso(pa).opencodeLimite?.(salida);
        await repartoProceso(pa).enfriar?.(m, horasEnfriar(m, env));
      },
      // Codex cortó por cupo: el grupo `codex` agotado en reparto hasta el reset (nunca rompe)
      agotar: async (m, o) => {
        await repartoProceso(pa).agotar?.(m, o);
      },
      // un relanzamiento por cupo o por fallback cambia el modelo (y quizá la cuenta): el lugar del tope pasa al grupo nuevo
      relanzarPorCupo: async (lz, intento) => {
        const r = await relanzarPorCupo(pa, l, undefined, undefined, { soltar: () => adm.soltarLugar(), entrar: (m, cuenta) => adm.reentrar(m, cuenta) })(lz, intento);
        if (r) await adm.cambiarGrupo(lz.c.modelo, lz.c.cuenta);
        return r;
      },
      relanzarPorFallback: async (lz) => {
        const r = await relanzarPorFallback(pa, l)(lz);
        if (r) await adm.cambiarGrupo(lz.c.modelo, lz.c.cuenta);
        return r;
      },
      seguirSolo: (rc, lz) => seguirSolo(pa, l, lz, rc, { comando: o.comandoAsync, vueltas: o.vueltasAsync, pausaMs: o.pausaAsyncMs }),
      ...o.ganchos,
      soltar: async () => {
        await adm.soltarTodo();
        await o.ganchos?.soltar?.();
      },
    });
    // Con el prompt final armado (ficha, traspaso en frío, avisos de sucios, contrato y settings): volver a medir antes de lanzar Claude.
    if (conClaude) {
      const excesoFinal = verificarArgsClaude(paRun, c, o, true);
      if (excesoFinal) {
        const msg = mensajeTopeArgumentos(excesoFinal, c.modelo);
        io.err(msg);
        return await salidaTemprana(2, msg.replace(/^pa: /, ""));
      }
    }
    // Propaga el encargo original aparte (0600) a la corrida del traspaso para que un segundo traspaso no arrastre el primero.
    if (!l.actualizar) {
      // En una corrida nueva el original es lo que escribió el jefe, con sus renglones: la `.hilo` lo aplana a uno solo.
      const orig = originalTraspaso || (!tsRetomada ? tareaJefe : tsRetomada !== "-" ? leerOriginal(dir, tsRetomada) : "");
      if (orig) guardarOriginal(dir, ts, orig);
    }
    // Todos los pedidos hasta ésta, para el traspaso siguiente. `--seguir-con` ya trae la lista armada (su tarea es el traspaso).
    const anterior = tsRetomada && tsRetomada !== "-" ? tsRetomada : "";
    guardarPedidos(dir, ts, l.pedidos ?? (anterior ? await pedidosHasta(pa, dir, anterior, tareaJefe) : []));
    // Reintentos, sesión nueva y cambios de modelo pasan todos por `ejecutar`: del segundo en adelante, otra vez por la compuerta.
    const ejecutar = o.ejecutar ?? ejecutarOtraVez(o.claude);
    let lanzamientos = 0;
    const conCompuerta: NonNullable<OpcionesLanzar["ejecutar"]> = (lz, op) => {
      const negativa = lanzamientos++ ? adm.negativaRelanzo(lz.c.modelo) : "";
      if (negativa) {
        io.err(`pa: ${negativa}. No relanzo el worker.\n`);
        return Promise.resolve(75);
      }
      if (!esMotorOtro(lz.c.motor)) {
        const bin = o.claude ?? resolverClaude(lz.pa.env, lz.pa.home, lz.pa.esEjecutable ?? ((f) => esEjecutable(f, lz.pa.plat)), lz.pa.plat);
        const exceso = excesoAlLanzar(lz.pa, bin, lz.args, o.topeArgs);
        if (exceso) {
          const msg = mensajeTopeArgumentos(exceso, lz.c.modelo);
          io.err(msg);
          try {
            writeFileSync(lz.err, msg, { flag: "a" });
          } catch {
            /* sin .err */
          }
          return Promise.resolve(2);
        }
      }
      return ejecutar(lz, op);
    };
    // pa --parar / --matar: en Windows por el canal de control del lock; en Linux, SIGTERM
    const rc = await lanzarClaude(paRun, c, { ...o, ganchos: g, senal: o.senal ?? parar.signal, ejecutar: conDevolucion(conCompuerta) });
    return rc;
  } finally {
    await adm.soltarTodo();
  }
}
