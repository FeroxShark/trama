// La cola persistente de los avisos de workers para el líder que los lanzó (por `jefe_id`). Antes el aviso iba directo a la cola de
// mensajes (cola.ts) sólo si el líder tenía proceso en ese instante y, si no, se perdía en silencio (sin proceso tras reiniciar el líder
// o Trama; un líder ocioso con un simple "terminó"); y lo que esperaba el cierre de una tanda vivía sólo en memoria. Ahora:
//  - cada aviso de un worker se anota en disco al detectarlo (`registrar`) y queda `retenido` hasta que su tanda se cierra o, si
//    Trama se reinició en el medio, hasta que el líder no tenga más workers vivos (`soltarHuerfanos`);
//  - el que ya se le puede decir (`liberar`) queda `pendiente`; `entregar` lo encola SÓLO si el líder tiene proceso. Sin proceso espera
//    (y se anota que estuvo ausente): cuando el líder vuelve, un único aviso de resumen con todo lo que terminó mientras no estaba;
//  - un `fin` (o una decisión) para un líder ocioso con proceso espera `GRUPO_MS` (los que terminen en ese rato salen juntos) y
//    entonces lo despierta con un turno nuevo, sin esperar a que el usuario escriba; una falla, un corte por cupo o un colgado
//    salen ya, aunque esté ocioso (nadie más se entera). Si el líder empieza un turno antes, sale a mitad de ese turno;
//  - es `entregado` sólo cuando la cola confirma que se mandó (`salida`); si no salió vuelve a pendiente, y al arrancar lo `encolado`
//    que no está en la cola vuelve a pendiente (`reconciliar`);
//  - los de un worker que corre en otra máquina entran por `importarRemotos`: recién con el disco confirmado se acusan y se
//    entregan, y la clave (con la máquina) se recuerda mientras la otra pueda reenviarlos;
//  - `descubrir` rescata a los workers de un líder que terminaron mientras Trama estaba apagada (nadie los vio terminar).
// Sin Electron, sin disco propio ni reloj: lo de afuera se inyecta. Lo prueba tests/avisos-pendientes.test.ts.

import { anotar as anotarSalud } from "./salud-eventos.ts";
import { avisoDeRemoto, esperaCupo, jefeLocal, motivoDe, resultadoEnAviso, revisionEnAviso, tareaCorta, textoParaLider, vivo, type AvisoWorker, type FilaWorker } from "./avisos-worker.ts";
import { workersRemotosActivos } from "./cli/pa/async.ts";
import { FALTA_RECUERDA_S, FALTA_VENCE_S } from "./cli/pa/falta.ts";
import type { Env } from "./cli/pa/entorno.ts";
import type { AvisoRemoto } from "./workers-remotos.ts";

/** Una fila de `pa --hilos` con lo que hace falta para saber cuándo terminó. */
export type FilaHilo = FilaWorker & {
  inicio?: number | null;
  duracion_s?: number | null;
  archivado?: boolean | null;
  /** Cuándo murió (epoch s). Un `murio` no tiene `duracion_s`: sale del `.json`, que justamente falta. */
  murio_en?: number | null;
  /** La hora en que `pa` lo vio terminar (el `fin=` del `.hilo`): cuenta la espera de cupo, que `duracion_s` no trae. */
  fin?: number | null;
  /** Frenó con FALTA y otra corrida de su cadena ya la contestó. */
  falta_contestada?: boolean;
  /** `falta-info` que nadie contestó a tiempo: ya no pide. */
  falta_vencida?: boolean;
};

export type EstadoEntrada = "retenido" | "pendiente" | "encolado" | "entregado" | "descartado";

export type Entrada = {
  /** `<worker>:<tipo>`. */
  clave: string;
  jefe_id: string;
  worker: string;
  aviso: AvisoWorker;
  estado: EstadoEntrada;
  /** epoch ms de cuando se anotó. */
  ts: number;
  /** Se quiso entregar y el líder no tenía proceso (o la entrega se perdió): sale como resumen, aunque esté ocioso. */
  ausente?: true;
};

/** Lo que se le encola al líder (la forma de `Encolado` de cola.ts, sin id). */
export type ParaCola = { texto: string; modelo: string; effort: string; aviso: true; avisos: string[] };

export type Deps = {
  /** Lo que se guarda en disco; falla en silencio (se reintenta en el próximo cambio). */
  guardar: (json: string) => Promise<void> | void;
  /**
   * Como `guardar`, pero falla si no quedó escrito (y en el mismo orden que él): sin esto no se importa nada de otra máquina,
   * porque no se podría acusar.
   */
  confirmar?: (json: string) => Promise<void>;
  /** La notificación de la ventana por un aviso de otra máquina recién importado. */
  emitir?: (a: AvisoWorker) => void;
  /** Guarda acá el resultado de un worker de otra máquina que no entra en el aviso y devuelve la ruta; `null` si no pudo. */
  guardarResultado?: (maquina: string, corrida: string, texto: string) => string | null;
  /** De dónde sale la capacidad de workers en otra máquina (apagada sin `TRAMA_WORKERS_REMOTOS=1`). */
  env?: Env;
  /** El modelo y el esfuerzo del líder de la app con proceso, o `null` si no tiene (no se lo despierta por un aviso). */
  proceso: (sid: string) => { modelo: string; effort: string } | null;
  /** Quién es hoy el líder de ese worker (jefe-vigente.ts: su chat pudo seguir en uno limpio). Sin esto, el que lo lanzó. */
  vigente?: (jefe: string, worker: string) => string;
  /** ¿La sesión del líder todavía existe (en `lideres.json` o viva)? Sin esto se asume que sí. Si ya no existe, una `decisionLider` cae al tablero. */
  existeLider?: (sid: string) => boolean;
  /** Respaldo: anota en el tablero una `decisionLider` cuyo líder desapareció antes de recibir el aviso. */
  alTablero?: (a: AvisoWorker) => Promise<void> | void;
  /** ¿Está a mitad de un turno, y acepta mensajes ahí? */
  puedeEnTurno: (sid: string) => boolean;
  encolar: (sid: string, x: ParaCola) => void;
  /** La última lista buena de `pa --hilos`. */
  filas: () => readonly FilaHilo[];
  /** `descubrir`: el `result` completo de un worker que terminó (para su resultado compacto en el aviso). Sin esto, el aviso va sin él. */
  leerResultado?: (h: FilaWorker) => Promise<string>;
  /** `descubrir`: el final de lo que dejó escrito un worker que murió, para decir por qué. Sin esto, el aviso va sin motivo. */
  leerRastro?: (h: FilaWorker) => Promise<string>;
  /** Cómo está la integración de un worker que terminó, al momento de decírselo al líder («integrada sola» o «espera integración: …»). */
  integracion?: (id: string) => string | undefined;
  /** `descubrir`: ¿un worker listado `murio` sigue corriendo? Sin esto, no. */
  procesoVivo?: (h: FilaWorker) => Promise<boolean>;
  ahora?: () => number;
  /** Pone `f` a correr dentro de `ms`; devuelve cómo cancelarlo. Por defecto `setTimeout` (sin atar el proceso). */
  temporizar?: (f: () => void, ms: number) => () => void;
};

/** Cuánto se espera, con el líder ocioso, antes de despertarlo por workers que terminaron (los que terminen en ese rato salen juntos). */
export const GRUPO_MS = 20_000;

/** Lo ya entregado se guarda este tiempo (evita repetir y deja descubrir lo nuevo). */
const GUARDAR_ENTREGADOS_MS = 3 * 24 * 3600_000;
/** Un pendiente que nadie recogió en tanto tiempo ya no importa (el worker ya se limpió hace mucho). */
const VENCE_PENDIENTE_MS = 14 * 24 * 3600_000;
const MAX_ENTRADAS = 1000;

const TERMINADOS = new Set(["listo", "decision", "falta-info", "entregado"]);
/** Estados que dicen que alguien ya se ocupó del worker (integrarlo, archivarlo, descartarlo): su aviso no tiene sentido. */
const CERRADOS = new Set(["archivado", "integrado", "descartado", "revertido"]);

/** Los avisos de otra máquina que un cierre (o un cuelgue más nuevo) de la misma corrida deja viejos. */
const OPERATIVO = /:(colgado(:\d+)?|corte)$/;

const esEntrada = (x: unknown): x is Entrada => {
  const e = x as Entrada;
  return !!e && typeof e.clave === "string" && typeof e.jefe_id === "string" && typeof e.worker === "string" && typeof e.ts === "number" && !!e.aviso && typeof e.estado === "string";
};

export function crearAvisosPendientes(d: Deps) {
  const ahora = d.ahora ?? Date.now;
  let entradas: Entrada[] = [];
  /** epoch s de la última lista que se miró: los workers que terminaron después y nadie anotó se descubren. `null`: primera vez. */
  let ultimaVez: number | null = null;
  /** Los que andaban en esa lista. Uno de ellos que ahora está muerto murió después, diga lo que diga `murio_en`. `null`: no se guardó. */
  let vivos: ReadonlySet<string> | null = null;
  /** Las claves ya recibidas de otra máquina → cuándo (epoch ms): un reenvío no repite el aviso. */
  let remotos: Record<string, number> = {};
  /** Importadas que todavía no se confirmaron en disco: no se entregan. */
  const sinConfirmar = new Map<string, AvisoWorker>();
  const temporizar =
    d.temporizar ??
    ((f: () => void, ms: number) => {
      const r = setTimeout(f, ms);
      r.unref?.();
      return () => clearTimeout(r);
    });
  /** El rato de agrupación de cada líder ocioso con avisos esperando. */
  const relojes = new Map<string, () => void>();
  const soltarReloj = (jefe: string) => {
    relojes.get(jefe)?.();
    relojes.delete(jefe);
  };

  /** Lo que va al disco de esas dos: no avanza hasta que `descubrir` terminó, así lo que faltaba si Trama se cae en el medio se mira al volver. */
  let miradas = 0;
  let enDisco: { ultimaVez: number | null; vivos: ReadonlySet<string> | null } = { ultimaVez: null, vivos: null };
  const aJson = () => {
    const t = ahora();
    entradas = entradas.filter((e) => (e.estado === "entregado" || e.estado === "descartado" ? t - e.ts < GUARDAR_ENTREGADOS_MS : t - e.ts < VENCE_PENDIENTE_MS));
    if (entradas.length > MAX_ENTRADAS) entradas = entradas.slice(-MAX_ENTRADAS);
    return JSON.stringify({ version: 1, ultimaVez: enDisco.ultimaVez, ...(enDisco.vivos ? { vivos: [...enDisco.vivos] } : {}), entradas, ...(Object.keys(remotos).length ? { remotos } : {}) });
  };
  const guardar = () => {
    try {
      void Promise.resolve(d.guardar(aJson())).catch(() => {});
    } catch {
      // Se reintenta con el próximo cambio.
    }
  };

  const vigente = (a: AvisoWorker) => (a.jefe_id ? (d.vigente?.(a.jefe_id, a.id) ?? a.jefe_id) : "");
  const de = (clave: string, ...estados: EstadoEntrada[]) => entradas.find((e) => e.clave === clave && (!estados.length || estados.includes(e.estado)));
  const cambiar = (claves: readonly string[], desde: EstadoEntrada, hasta: EstadoEntrada, marca?: { ausente: true }) => {
    let cambio = false;
    for (const e of entradas)
      if (claves.includes(e.clave) && e.estado === desde) {
        e.estado = hasta;
        if (marca) e.ausente = true;
        cambio = true;
      }
    return cambio;
  };

  /** Lo encolado que alguien sacó de la cola: pasa a descartado y queda anotado en la salud. */
  const descartar = (claves: readonly string[], motivo: string) => {
    let cambio = false;
    for (const e of entradas)
      if (claves.includes(e.clave) && e.estado === "encolado") {
        e.estado = "descartado";
        anotarSalud({ tipo: "aviso-descartado", motivo });
        cambio = true;
      }
    return cambio;
  };

  /** ¿Ya no tiene sentido decírselo? El worker lo cerró alguien, o volvió a andar, o el colgado ya se movió. */
  function revisado(e: Entrada): boolean {
    const lista = d.filas();
    if (!lista.length) return false;
    const f = lista.find((h) => h.id === e.worker);
    // Si no está en la lista no se sabe (puede ser una lectura parcial): se queda hasta que venza.
    if (!f) return false;
    // Aunque ya la hayan integrado, que tenía problemas (o que nadie la miró) se dice igual.
    if (e.aviso.esRevision && e.aviso.revision !== "bien") return f.estado === "descartado";
    if (f.archivado || CERRADOS.has(f.estado)) return true;
    if (e.aviso.faltaInfo && f.falta_contestada) return true;
    if (e.aviso.sigueEsperando !== undefined) return f.estado !== "falta-info" || f.falta_vencida === true;
    if (e.aviso.tipo === "colgado") return f.estado !== "colgado";
    return vivo(f);
  }

  /** Un aviso de un worker recién detectado: se anota (retenido hasta que se le pueda decir al líder). */
  function registrar(a: AvisoWorker) {
    const jefe = vigente(a);
    if (!jefe || a.tipo === "tanda") return;
    const previa = de(a.clave);
    if (previa && previa.ts >= a.ts) return;
    // El mismo worker y tipo otra vez (se relanzó con `--seguir` y volvió a terminar): reemplaza al viejo.
    entradas = entradas.filter((e) => e.clave !== a.clave);
    entradas.push({ clave: a.clave, jefe_id: jefe, worker: a.id, aviso: a, estado: "retenido", ts: a.ts });
    guardar();
  }

  /** Ya se le puede decir al líder: el aviso suelto o las líneas de su tanda. */
  function liberar(a: AvisoWorker) {
    const claves = a.tipo === "tanda" ? (a.lineas ?? []).map((l) => l.clave) : [a.clave];
    if (cambiar(claves, "retenido", "pendiente")) guardar();
  }

  /**
   * La bandeja de `maquina` (lo que todavía no se acusó). Devuelve las claves de ella que se pueden acusar: las que ya están
   * confirmadas en disco acá. Sin confirmación, ninguna (la próxima vuelta reintenta con las mismas claves).
   */
  async function importarRemotos(maquina: string, bandeja: readonly AvisoRemoto[]): Promise<string[]> {
    if (!d.confirmar || !workersRemotosActivos(d.env ?? (process.env as Env))) return [];
    const t = ahora();
    const claves: string[] = [];
    const presentes = new Set<string>();
    for (const r of bandeja) {
      const a = avisoDeRemoto(maquina, r, t);
      if (!a) continue;
      claves.push(r.clave);
      presentes.add(a.clave);
      if (a.clave in remotos) continue;
      remotos[a.clave] = t;
      // Acá no hay `pa --hilo` de esa corrida: si no entra entero, el líder lo lee de un archivo.
      if (a.tipo === "fin" && r.resultado && (a.recortado || !a.resumen)) {
        const entero = d.guardarResultado?.(maquina, r.corrida, r.resultado);
        if (entero) a.entero = entero;
      }
      for (const e of entradas)
        if (e.worker === a.id && e.estado === "pendiente" && OPERATIVO.test(e.clave)) {
          e.estado = "descartado";
          anotarSalud({ tipo: "aviso-descartado", motivo: "revisado" });
        }
      entradas.push({ clave: a.clave, jefe_id: vigente(a), worker: a.id, aviso: a, estado: "pendiente", ts: t });
      sinConfirmar.set(a.clave, a);
    }
    // Se olvida lo que la otra máquina ya no ofrece (el acuse le llegó) y es viejo.
    for (const [k, ts] of Object.entries(remotos)) if (k.startsWith(`${maquina}:`) && !presentes.has(k) && t - ts > GUARDAR_ENTREGADOS_MS) delete remotos[k];
    if (!claves.length) return [];
    try {
      await d.confirmar(aJson());
    } catch {
      return [];
    }
    for (const k of presentes) {
      const a = sinConfirmar.get(k);
      if (a && sinConfirmar.delete(k)) d.emitir?.(a);
    }
    return claves;
  }

  const api = {
    registrar,
    liberar,
    importarRemotos,

    /**
     * El único recordatorio de un worker que sigue en `falta-info` a los `FALTA_RECUERDA_S`: a su líder, si tiene proceso, y
     * cuando el primer aviso ya salió. Queda anotado como otra entrada (`<worker>:recordatorio`), así no se repite ni al reiniciar.
     */
    recordar(lista: readonly FilaHilo[]) {
      let cambio = false;
      for (const h of lista) {
        if (h.estado !== "falta-info" || h.falta_vencida || h.archivado) continue;
        const fin = h.fin ?? (h.inicio == null || h.duracion_s == null ? null : h.inicio + h.duracion_s);
        const espera = fin === null ? 0 : Math.floor(ahora() / 1000) - fin;
        if (espera < FALTA_RECUERDA_S || espera >= FALTA_VENCE_S) continue;
        const propio = jefeLocal(h);
        const jefe = propio ? (d.vigente?.(propio, h.id) ?? propio) : "";
        if (!jefe || !d.proceso(jefe)) continue;
        const clave = `${h.id}:recordatorio`;
        if (entradas.some((e) => e.worker === h.id && (e.clave === clave || (e.estado !== "entregado" && e.estado !== "descartado")))) continue;
        const aviso: AvisoWorker = {
          tipo: "fin",
          clave,
          id: h.id,
          proyecto: h.proyecto,
          tarea: h.titulo || tareaCorta(h.tarea),
          modelo: h.modelo ?? "",
          jefe_id: jefe,
          jefe: h.jefe ?? null,
          motivo: "",
          faltaInfo: true,
          sigueEsperando: Math.floor(espera / 60),
          ts: ahora(),
        };
        entradas.push({ clave, jefe_id: jefe, worker: h.id, aviso, estado: "pendiente", ts: aviso.ts });
        cambio = true;
      }
      if (cambio) guardar();
    },
    /** Lo que quedó guardado de la vez anterior. Lo que no se entiende se ignora. */
    cargar(json: string | null) {
      try {
        const j = JSON.parse(json ?? "");
        if (j?.version !== 1) return;
        if (typeof j.ultimaVez === "number") ultimaVez = j.ultimaVez;
        if (Array.isArray(j.vivos)) vivos = new Set(j.vivos.filter((x: unknown) => typeof x === "string"));
        enDisco = { ultimaVez, vivos };
        if (Array.isArray(j.entradas)) entradas = j.entradas.filter(esEntrada);
        if (j.remotos && typeof j.remotos === "object") remotos = { ...j.remotos };
      } catch {
        // Sin archivo, o roto: nada pendiente.
      }
    },

    /**
     * Lo retenido de un líder que ya no tiene workers vivos y cuya tanda no se cerró (Trama se reinició en el medio): se libera.
     * En la marcha normal la tanda se cierra sola y esto no encuentra nada.
     */
    soltarHuerfanos() {
      const conVivos = new Set(d.filas().filter((h) => vivo(h) && !esperaCupo(h)).map(jefeLocal));
      let cambio = false;
      for (const e of entradas)
        if (e.estado === "retenido" && !conVivos.has(e.jefe_id)) {
          e.estado = "pendiente";
          cambio = true;
        }
      if (cambio) guardar();
    },

    /** Al arrancar, con la cola de mensajes ya leída: lo `encolado` que no está en ella se perdió a mitad de camino y se vuelve a decir. */
    reconciliar(clavesEnCola: ReadonlySet<string>) {
      let cambio = false;
      for (const e of entradas)
        if (e.estado === "encolado" && !clavesEnCola.has(e.clave)) {
          e.estado = "pendiente";
          e.ausente = true;
          cambio = true;
        }
      if (cambio) guardar();
    },

    /** El chat `antes` siguió en `ahoraEs`: lo que todavía no se le dijo a él se le dice al nuevo. */
    mover(antes: string, ahoraEs: string) {
      let cambio = false;
      for (const e of entradas)
        if (e.jefe_id === antes && e.estado !== "entregado" && e.estado !== "descartado") {
          e.jefe_id = ahoraEs;
          cambio = true;
        }
      soltarReloj(antes);
      if (cambio) guardar();
    },

    /** La cola de mensajes dice qué pasó con lo que llevaba (`Deps.salida` de cola.ts). */
    salida(_sid: string, claves: readonly string[], que: "entregado" | "quitado" | "vaciado") {
      const cambio =
        que === "entregado" ? cambiar(claves, "encolado", "entregado") : que === "quitado" ? descartar(claves, "quitado") : cambiar(claves, "encolado", "pendiente", { ausente: true });
      if (cambio) guardar();
    },

    /**
     * Mira (sin esperar) a qué líderes se les puede decir algo: uno, o todos los que tienen pendientes. Sin proceso del líder se
     * espera (y se anota la ausencia); con proceso a mitad de un turno sale todo junto; ocioso, sólo si hay una falla (o si estuvo
     * ausente: es el resumen al retomarlo), y un simple "terminó" espera `GRUPO_MS` y lo despierta (`ya`: ese rato se cumplió).
     */
    entregar(sid?: string, ya = false) {
      const listo = (e: Entrada) => e.estado === "pendiente" && !sinConfirmar.has(e.clave);
      const jefes = sid !== undefined ? [sid] : [...new Set(entradas.filter(listo).map((e) => e.jefe_id))];
      let cambio = false;
      for (const jefe of jefes) {
        const todos = entradas.filter((e) => e.jefe_id === jefe && listo(e));
        if (!todos.length) {
          soltarReloj(jefe);
          continue;
        }
        for (const e of todos)
          if (revisado(e)) {
            e.estado = "descartado";
            anotarSalud({ tipo: "aviso-descartado", motivo: "revisado" });
            cambio = true;
          }
        const pend = todos.filter((e) => e.estado === "pendiente");
        if (!pend.length) {
          soltarReloj(jefe);
          continue;
        }
        const proc = d.proceso(jefe);
        if (!proc) {
          soltarReloj(jefe);
          if (d.existeLider && !d.existeLider(jefe)) {
            for (const e of pend) {
              if (e.aviso.decisionLider) void Promise.resolve(d.alTablero?.(e.aviso)).catch(() => {});
              e.estado = "descartado";
              anotarSalud({ tipo: "aviso-descartado", motivo: "sin-lider" });
              cambio = true;
            }
            continue;
          }
          for (const e of pend) if (!e.ausente) ((e.ausente = true), (cambio = true));
          continue;
        }
        const retomado = pend.some((e) => e.ausente);
        const urgente = pend.some((e) => e.aviso.tipo !== "fin");
        if (!retomado && !urgente && !ya && !d.puedeEnTurno(jefe)) {
          // Ocioso: se junta lo que termine en este rato y después se lo despierta con todo.
          if (!relojes.has(jefe)) relojes.set(jefe, temporizar(() => (relojes.delete(jefe), api.entregar(jefe, true)), GRUPO_MS));
          continue;
        }
        soltarReloj(jefe);
        // El último aviso de cada worker: un cupo y después su fin dicen lo mismo con lo último.
        const ultimos = new Map<string, Entrada>();
        for (const e of [...pend].sort((a, b) => a.ts - b.ts)) ultimos.set(e.worker, e);
        const lineas = [...ultimos.values()].map((e) => {
          const integracion = e.aviso.tipo === "fin" && !e.aviso.siguioCon ? d.integracion?.(e.worker) : undefined;
          return integracion ? { ...e.aviso, integracion } : e.aviso;
        });
        const base = lineas[0];
        const esperan = d.filas().filter((h) => esperaCupo(h) && jefeLocal(h) === jefe).map((h) => h.espera_cupo!);
        const aviso: AvisoWorker = {
          tipo: "tanda",
          clave: `${jefe}:tanda`,
          id: base.id,
          proyecto: base.proyecto,
          tarea: "",
          modelo: "",
          jefe_id: jefe,
          jefe: base.jefe,
          motivo: "",
          n: lineas.length,
          fallas: lineas.filter((l) => l.tipo !== "fin").length,
          lineas,
          ...(retomado ? { retomado: true } : {}),
          ...(esperan.length ? { esperan: { n: esperan.length, vuelve: Math.min(...esperan) } } : {}),
          ts: ahora(),
        };
        const claves = pend.map((e) => e.clave);
        d.encolar(jefe, { texto: textoParaLider(aviso), modelo: proc.modelo, effort: proc.effort, aviso: true, avisos: claves });
        for (const e of pend) e.estado = "encolado";
        cambio = true;
      }
      if (cambio) guardar();
    },

    /**
     * Los workers de un líder que terminaron sin que nadie lo anotara (Trama apagada, o murieron entre dos lecturas sin evento): se
     * registran y se liberan. Compara cuándo terminaron contra la última lista que se miró. Va después de `avisosWorker.hilos`.
     */
    async descubrir(lista: readonly FilaHilo[]): Promise<void> {
      miradas++;
      try {
        await api.mirarTerminados(lista);
      } finally {
        if (--miradas === 0) enDisco = { ultimaVez, vivos };
      }
      guardar();
    },

    /**
     * Lo que dio la revisión de los que se avisaron «en revisión» (cli/pa/revisor.ts): si ese aviso todavía no salió, va en él; si ya
     * salió, uno solo y corto. Sale de lo anotado en disco, así que un reinicio de Trama en el medio no lo pierde.
     */
    async mirarRevisiones(lista: readonly FilaHilo[]): Promise<void> {
      for (const h of lista) {
        if (!h.revision || h.revision === "pendiente") continue;
        const deFin = (e: Entrada) => e.worker === h.id && e.aviso.tipo === "fin" && !e.aviso.esRevision && e.aviso.revision === "pendiente";
        if (!entradas.some(deFin)) continue;
        const r = await revisionEnAviso(h, d.leerResultado);
        const e = entradas.find(deFin); // de nuevo: mientras se leía pudo salir
        if (!e) continue;
        const salio = e.estado === "encolado" || e.estado === "entregado";
        const { resumen: _r, recortado: _c, decision: _d, faltaInfo: _f, sinResumen: _s, decisionLider: _l, decisionTexto: _t, ...corto } = e.aviso;
        e.aviso = { ...e.aviso, revision: undefined, ...(salio ? {} : r) };
        if (salio) {
          const a: AvisoWorker = { ...corto, ...r, clave: `${h.id}:revision`, esRevision: true, ts: ahora() };
          registrar(a);
          liberar(a);
        }
        guardar();
      }
    },

    /** El cuerpo de `descubrir`, sin dar por mirada la lista en el disco. */
    async mirarTerminados(lista: readonly FilaHilo[]): Promise<void> {
      const t = Math.floor(ahora() / 1000);
      const desde = ultimaVez;
      const andaban = vivos;
      const andan = new Set(lista.filter((h) => vivo(h)).map((h) => h.id));
      ultimaVez = t;
      vivos = andan;
      if (desde === null) return;
      for (const h of lista) {
        const jefe = jefeLocal(h);
        const murio = h.estado === "murio";
        const terminado = TERMINADOS.has(h.estado) || (murio && !h.frenado_en);
        if (!jefe || !terminado || h.archivado || h.inicio == null) continue;
        const andaba = andaban?.has(h.id) === true;
        const fin = murio ? h.murio_en : (h.fin ?? (h.duracion_s == null ? null : h.inicio + h.duracion_s));
        // La hora de una muerte puede ser la del último archivo que tocó o la de una limpieza posterior: si se sabe quién andaba, manda eso.
        const nuevo = andaba || (murio && andaban ? h.inicio > desde - 5 : fin != null && fin > desde - 5);
        if (!nuevo) continue;
        // Ya anotado: después de que terminó o, de un muerto que andaba, después de esa lectura. Haberlo visto colgado no es haberlo visto terminar.
        const dicho = (murio && andaba ? desde : (fin ?? h.inicio)) * 1000;
        if (entradas.some((e) => e.worker === h.id && e.aviso.tipo !== "colgado" && e.ts >= dicho)) continue;
        if (murio && (await d.procesoVivo?.(h).catch(() => false))) {
          andan.add(h.id);
          continue;
        }
        const detalle = motivoDe(`${murio ? ((await d.leerRastro?.(h).catch(() => "")) ?? "") : ""}\n${h.resultado ?? ""}`);
        const raw = h.estado === "murio" ? "" : await d.leerResultado?.(h).catch(() => "") ?? "";
        const a: AvisoWorker = {
          tipo: h.estado === "murio" ? "falla" : "fin",
          clave: `${h.id}:${h.estado === "murio" ? "falla" : "fin"}`,
          id: h.id,
          proyecto: h.proyecto,
          tarea: h.titulo || tareaCorta(h.tarea),
          modelo: h.modelo ?? "",
          jefe_id: jefe,
          jefe: h.jefe ?? null,
          motivo: h.estado === "murio" ? detalle : "",
          ...(h.estado === "decision" ? { decision: true } : {}),
          ...(h.estado === "falta-info" ? { faltaInfo: true } : {}),
          ...(h.sin_arrancar ? { sinArrancar: true } : {}),
          // Como en avisos-worker.ts: el que quedó a medias lo dice, y el que siguió solo no trae resultado (llega con la que sigue).
          ...(h.a_medias && h.estado !== "murio" ? { aMedias: true } : {}),
          ...(h.continua && h.estado !== "murio" ? { siguioCon: h.continua } : { ...resultadoEnAviso(raw), ...(h.estado === "murio" ? {} : await revisionEnAviso(h, d.leerResultado)) }),
          ts: ahora(),
        };
        registrar(a);
        liberar(a);
      }
    },

    /** Lo que hay anotado de un líder (para probar y para ver). */
    entradas: (sid?: string): readonly Entrada[] => entradas.filter((e) => sid === undefined || e.jefe_id === sid),
    /** Las claves de los avisos que lleva lo encolado en la cola de mensajes (para `reconciliar`). */
    clavesDe: (colas: readonly { lista: readonly { avisos?: readonly string[] }[] }[]): Set<string> => new Set(colas.flatMap((c) => c.lista.flatMap((x) => x.avisos ?? []))),
  };
  return api;
}

export type AvisosPendientes = ReturnType<typeof crearAvisosPendientes>;
