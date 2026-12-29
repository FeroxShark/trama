// Los avisos de los workers de `pa`: cuando uno termina, falla o se cuelga se entera solo el líder que lo lanzó (por la cola de
// electron/cola.ts: un solo mensaje cuando termina su tanda, con una línea por worker; o uno por worker si lo eligió en Ajustes.
// Cupo y colgado van al momento) y, si corresponde, el dueño (notificación y barra). Se deriva de lo que ya llega:
// cada lista de `pa --hilos` (los cambios de estado de un worker vivo) y cada línea de `eventos.jsonl` (`inicio`, `fin` con su
// `rc`). Sin Electron, sin disco ni reloj propio: lo de afuera (leer el `.err`, los cupos, entregar) se inyecta, y lo prueba
// tests/avisos-worker.test.ts con workers falsos.

import { FALTA_VENCE_S } from "./cli/pa/falta.ts";
import { decisionParaLiderDe } from "./cli/pa/decision-bloque.ts";
import { revisionDicha, type Revision } from "./revision-dicha.ts";
import { tituloTarea } from "./titulo-tarea.ts";
import type { AvisoRemoto } from "./workers-remotos.ts";

/** Lo que se usa de una fila de `pa --hilos`. */
export type FilaWorker = {
  id: string;
  proyecto: string;
  estado: string;
  en_cola?: boolean;
  tarea?: string | null;
  /** El título que puso `pa --titulo`; gana sobre el objetivo del brief. */
  titulo?: string | null;
  modelo?: string | null;
  jefe_id?: string | null;
  jefe?: string | null;
  /** El jefe es un líder de otra máquina (`pa --hilos`): acá no se le avisa a nadie, el aviso viaja por la bandeja. */
  jefe_maquina?: string | null;
  /** Corrida de sólo lectura (`pa --leer`). */
  leer?: boolean;
  resultado?: string | null;
  /** Commits de la rama del worker por encima de su base (`pa --hilos`). */
  commits?: number | null;
  /** Lo frenó a propósito `pa --parar` (lo pone el main): no es un fallo. */
  frenado_en?: number | null;
  sin_arrancar?: boolean;
  /** Lo cortó el límite de Claude y sigue solo a esta hora (epoch s): ni corre, ni terminó, ni falló. */
  espera_cupo?: number | null;
  /** Ya siguió solo estas veces y el límite lo volvió a cortar: no sigue más. */
  cupo_retomas?: number | null;
  /** Frenó a medias (contexto, turnos o tiempo) y, si siguió sola, el id de la que sigue (cli/pa/seguir-solo.ts). */
  a_medias?: string | null;
  continua?: string | null;
  /** Si otro modelo revisó el cambio (cli/pa/revisor.ts), quién y por qué no se pudo. */
  revision?: Revision;
  revision_de?: string;
  revision_motivo?: string;
};

/** Una línea de `eventos.jsonl` (lo que importa acá). */
export type EventoWorker = { tipo: string; id: string; rc?: number };

export type TipoAviso = "fin" | "falla" | "cupo" | "colgado" | "tanda";

/** Cómo se avisa al líder que lanzó al worker: un mensaje al terminar su tanda (una línea por worker), o uno por cada worker. */
export type ModoAvisoLider = "tanda" | "worker";

/** Lo que se avisa: va al renderer (que lo escribe en el idioma de la app) y, para el líder, a `textoParaLider`. */
export type AvisoWorker = {
  tipo: TipoAviso;
  /** `<id>:<tipo>`: una sola vez por worker y tipo. */
  clave: string;
  id: string;
  proyecto: string;
  /** El worker corre en otra máquina (su nombre en `maquinas.json`): `id` y `clave` llevan ese prefijo. */
  maquina?: string;
  /** La tarea en pocas palabras. */
  tarea: string;
  modelo: string;
  jefe_id: string | null;
  jefe: string | null;
  /** En una línea; vacío cuando terminó bien. */
  motivo: string;
  /** Corrida de sólo lectura: el aviso al líder le pide anotar si sirvió (`pa --bien`). */
  leer?: boolean;
  /** `fin`: terminó pidiendo una decisión. */
  decision?: boolean;
  /** `fin`: la DECISION no entró al tablero (prosa o PREGUNTA sin MOTIVO válido); le toca resolverla al líder. */
  decisionLider?: boolean;
  /** `fin`: texto entero de la DECISION para el líder (por si su sesión desaparece antes de entregar y hay que caer al tablero). */
  decisionTexto?: string;
  /** `fin`: frenó porque le faltó información (FALTA en su resultado; estado `falta-info`): no «terminó», dejó algo que el líder tiene que dar. */
  faltaInfo?: boolean;
  /** El recordatorio de un `faltaInfo` sin contestar: hace cuántos minutos que espera (avisos-pendientes.ts). */
  sigueEsperando?: number;
  /** `fin`: terminó sin el bloque RESULTADO, pero con commits y el repo limpio (el trabajo está). */
  sinResumen?: boolean;
  /** `fin`: no terminó, quedó a medias. `siguioCon`: ya siguió solo con este id, y su resultado llega con ése. */
  aMedias?: boolean;
  siguioCon?: string;
  /** `fin`: su resultado compacto (`compactarResultado`: RESULTADO, VERIFICACION, DECISION y SIGUE, ≤ 1500 caracteres); `recortado`: se cortó. */
  resumen?: string;
  recortado?: boolean;
  /** `fin` de otra máquina: el archivo de ésta donde quedó su resultado, si no entra en el aviso (electron/avisos-pendientes.ts). */
  entero?: string;
  /** `fin`: cómo está su integración, al momento de decírselo al líder («integrada sola» o «espera integración: <motivo>»; `integracionDe` de autointegrar.ts). */
  integracion?: string;
  /** `fin`: cómo está la revisión de otro modelo, lo que encontró (una línea cada uno) y por qué no se pudo. */
  revision?: Revision;
  problemas?: string[];
  revisionMotivo?: string;
  /** `fin`: no es el de que terminó (ése ya salió, «en revisión») sino el de lo que dio la revisión (avisos-pendientes.ts). */
  esRevision?: true;
  /** `cupo`: el proveedor y cuándo vuelve (epoch s; `null`: no se sabe). */
  proveedor?: string;
  vuelve?: number | null;
  /** `cupo`: ya siguió solo estas veces y no insiste (cada uno lo dice en su idioma: `comoTermino`, src/avisos-worker.ts). */
  retomas?: number;
  /** `falla`: murió en la cola sin arrancar; `rc`: con qué código salió `pa`, si lo dijo. */
  sinArrancar?: boolean;
  rc?: number;
  /** `colgado`: minutos sin actividad. */
  minutos?: number;
  /** `tanda`: cuántos eran y cuántos fallaron. `lineas` (lo que se le dice al líder): el último aviso de cada worker de la tanda. */
  n?: number;
  fallas?: number;
  lineas?: AvisoWorker[];
  /** `tanda`: es el resumen de lo que terminó mientras el líder no estaba (electron/avisos-pendientes.ts). */
  retomado?: boolean;
  /** Al líder: cuántos de los suyos esperan que se renueve el cupo y siguen solos, y desde cuándo (epoch s). */
  esperan?: { n: number; vuelve: number };
  /** epoch ms */
  ts: number;
};

/** Pa da por colgado a un worker sin latido hace esto (motor/bin/pa, `hechos_de`). */
export const COLGADO_PA_MS = 10 * 60_000;
/** Sin eventos y sin nada en vuelo durante esto cuenta como falla. */
export const COLGADO_MS = 15 * 60_000;
/** Código con que `pa` sale cuando el worker terminó sin el bloque RESULTADO (motor/bin/pa, «78»). */
const RC_SIN_RESUMEN = 78;
/** Lo que `pa` escribe en el .err cuando, al cerrar, no quedó nada sin commitear por esa corrida (delta_sucios). */
const REPO_LIMPIO = /quedó limpio/;
/** Cada cuánto se mira si alguno cruzó el umbral. */
export const REVISAR_MS = 60_000;
const MAX_AVISADOS = 2000;

const VIVOS = new Set(["trabajando", "colgado"]);
/** A qué líder de ESTA máquina se le avisa: un jefe de otra no es ninguno, aunque acá haya un sid igual. */
export const jefeLocal = (h: Pick<FilaWorker, "jefe_id" | "jefe_maquina">): string => (h.jefe_maquina ? "" : (h.jefe_id ?? ""));
export const vivo = (h: Pick<FilaWorker, "estado" | "en_cola">) => VIVOS.has(h.estado) || h.en_cola === true;
/** Espera que se renueve el cupo y sigue solo. */
export const esperaCupo = (h: Pick<FilaWorker, "espera_cupo">) => typeof h.espera_cupo === "number";
/** Terminó él solo (con resultado): lo demás que no es vivo ya lo movió una persona (integrar, archivar…) o murió. */
const TERMINADOS = new Set(["listo", "decision", "falta-info", "entregado"]);

const ERROR_CUPO = /RESOURCE_EXHAUSTED|Individual quota reached|quota|rate.?limit|usage limit|hit your limit|session limit|weekly limit|\b\d+-hour limit|hit your [\w.]+ limit|Too Many Requests|FreeUsageLimit|límite de uso|(^|[^0-9])429([^0-9]|$)/i;

/** ¿El texto es de un corte por cupo (429, quota, límite de uso)? */
export const esDeCupo = (texto: string) => ERROR_CUPO.test(texto);

export type Proveedor = { id: "claude" | "google" | "chatgpt" | "opencode" | "otro"; nombre: string };

/** De quién es el modelo con el que corría el worker. */
export function proveedorDe(modelo: string | null | undefined): Proveedor {
  const m = (modelo ?? "").toLowerCase();
  if (m.startsWith("claude")) return { id: "claude", nombre: "Claude" };
  if (m.startsWith("gemini") || m.startsWith("agy:")) return { id: "google", nombre: "Google" };
  if (m.startsWith("codex:") || m.startsWith("gpt")) return { id: "chatgpt", nombre: "ChatGPT" };
  if (m.startsWith("opencode:") || m.startsWith("dsh:")) return { id: "opencode", nombre: "OpenCode" };
  if (m.startsWith("grok:")) return { id: "otro", nombre: "Grok" };
  return { id: "otro", nombre: modelo?.trim() || "?" };
}

/** Lo que se sabe de los cupos (la forma de `CuposLeidos`, electron/cupos.ts, sin importarlo). */
export type CuposMin = {
  claude?: { cincoH: number | null; sieteD: number | null; reseteaCincoH?: number; reseteaSieteD?: number };
  suscripciones: {
    proveedor?: string;
    agotado?: number;
    ventanas?: { pct: number | null; vuelve: number | null; deshabilitada?: boolean }[];
    grupos?: { agotado?: number; ventanas: { pct: number | null; vuelve: number | null; deshabilitada?: boolean }[] }[];
  }[];
};

/** Cuándo vuelve el cupo de un proveedor (epoch s), o `null` si no se sabe. Lo primero que vuelve entre lo agotado. */
export function vuelveDe(cupos: CuposMin | null | undefined, proveedor: Proveedor["id"], ahoraS: number): number | null {
  if (!cupos) return null;
  const hs: number[] = [];
  if (proveedor === "claude" && cupos.claude) {
    const c = cupos.claude;
    if (c.cincoH !== null && c.cincoH >= 100 && c.reseteaCincoH) hs.push(Math.round(c.reseteaCincoH / 1000));
    if (c.sieteD !== null && c.sieteD >= 100 && c.reseteaSieteD) hs.push(Math.round(c.reseteaSieteD / 1000));
  }
  const llenas = (vs: { pct: number | null; vuelve: number | null; deshabilitada?: boolean }[] = []) =>
    vs.filter((v) => !v.deshabilitada && v.pct !== null && v.pct >= 100 && v.vuelve !== null).map((v) => v.vuelve as number);
  for (const s of cupos.suscripciones) {
    if (s.proveedor !== proveedor) continue;
    if (s.agotado) hs.push(s.agotado);
    hs.push(...llenas(s.ventanas));
    for (const g of s.grupos ?? []) {
      if (g.agotado) hs.push(g.agotado);
      hs.push(...llenas(g.ventanas));
    }
  }
  const futuras = hs.filter((h) => h > ahoraS);
  return futuras.length ? Math.min(...futuras) : null;
}

const una = (s: string, tope: number) => {
  const l = s.replace(/\s+/g, " ").trim();
  return l.length > tope ? `${l.slice(0, tope - 1)}…` : l;
};

/** La tarea en pocas palabras: la línea «Objetivo:» del brief (sin el rótulo) o, sin ella, su primera línea que no sea «Contexto:» (`tituloTarea`). */
export const tareaCorta = (tarea: string | null | undefined, tope = 60): string => tituloTarea(tarea, tope);

/**
 * Por qué falló, en una línea, de lo que dejó (`texto`: el final de su `.err` y el resultado). Con un corte por cupo, el
 * renglón que lo dice; si no, el último renglón con algo. Sin nada: el proceso se cortó sin decir por qué.
 */
export function motivoDe(texto: string, tope = 140): string {
  const lineas = texto.split("\n").map((l) => l.replace(/\x1b\[[0-9;]*m/g, "").trim()).filter(Boolean);
  const cupo = lineas.find((l) => esDeCupo(l));
  const l = cupo ?? lineas[lineas.length - 1];
  return l ? una(l, tope) : "";
}

export type Deps = {
  /** El `result` completo de un worker que terminó (su `.json`); sin acceso, `""`. Sale compacto en el aviso al líder (`compactarResultado`). */
  leerResultado?: (h: FilaWorker) => Promise<string>;
  /** El texto crudo para entender por qué murió (el final de su `.err` y su resultado); sin acceso, `""`. */
  leerRastro: (h: FilaWorker) => Promise<string>;
  /** ¿Sigue corriendo (su `.running` con el pid vivo, o su `.json` vacío recién creado)? Sin dato: no. */
  procesoVivo?: (h: FilaWorker) => Promise<boolean>;
  cupos?: () => CuposMin | null;
  /** Lo que se le dice al líder que lanzó al worker (`textoParaLider`). Sin esto, a nadie. */
  alLider?: (a: AvisoWorker) => void;
  /** Cómo se avisa al líder; sin esto, al terminar la tanda. Se mira en cada aviso (Ajustes lo cambia sin reiniciar). */
  avisoLider?: () => ModoAvisoLider;
  emitir: (a: AvisoWorker) => void;
  /**
   * Cada aviso de un worker (fin, falla, cupo, colgado) en el momento en que se detecta, sea cual sea el modo y esté o no el líder:
   * se anota en disco (electron/avisos-pendientes.ts) antes de decidir cuándo se le dice. `alLider` sólo dice que ya se le puede decir.
   */
  registrar?: (a: AvisoWorker) => void;
  ahora?: () => number;
};

type Tanda = {
  ids: Set<string>;
  fallas: number;
  /** El último aviso de cada worker de la tanda (por id): lo que se le dice al líder al cerrarla. */
  lineas: Map<string, AvisoWorker>;
};

/** Lo de la revisión para el aviso: con problemas, los trae del resultado del que revisó. `{}`: no hacía falta revisarla. */
export async function revisionEnAviso(h: FilaWorker, leer?: (h: FilaWorker) => Promise<string>): Promise<Pick<AvisoWorker, "revision" | "problemas" | "revisionMotivo">> {
  if (!h.revision) return {};
  if (h.revision !== "observada") return { revision: h.revision, ...(h.revision_motivo ? { revisionMotivo: h.revision_motivo } : {}) };
  const texto = h.revision_de ? await leer?.({ ...h, id: h.revision_de }).catch(() => "") : "";
  return { revision: "observada", problemas: revisionDicha(texto ?? "").problemas };
}

export function crearAvisosWorker(d: Deps) {
  const ahora = d.ahora ?? Date.now;
  /** Estado de cada worker en la lectura anterior. */
  const antes = new Map<string, FilaWorker>();
  let base = false;
  /** Los que arrancaron o terminaron desde que corre esto (rápido: pueden no haberse visto vivos en la lista). */
  const iniciados = new Set<string>();
  const rcs = new Map<string, number>();
  /** id → desde cuándo (ms) se lo ve colgado, y los que ya se avisaron. */
  const colgadoDesde = new Map<string, number>();
  const avisados = new Set<string>();
  const tandas = new Map<string, Tanda>();
  /** Las últimas filas vistas de lo colgado (el aviso las necesita al cruzar el umbral). */
  const filas = new Map<string, FilaWorker>();
  let pendiente: Promise<unknown> = Promise.resolve();

  /** Al dueño (ventana y celular): una vez por worker y tipo. `null`: ya se había avisado. */
  function emitir(a: Omit<AvisoWorker, "clave" | "ts">): AvisoWorker | null {
    const clave = `${a.id}:${a.tipo}`;
    if (avisados.has(clave)) return null;
    avisados.add(clave);
    if (avisados.size > MAX_AVISADOS) for (const k of [...avisados].slice(0, MAX_AVISADOS / 2)) avisados.delete(k);
    const aviso: AvisoWorker = { ...a, clave, ts: ahora() };
    d.emitir(aviso);
    return aviso;
  }

  const tandaDe = (clave: string): Tanda => {
    let t = tandas.get(clave);
    if (!t) tandas.set(clave, (t = { ids: new Set(), fallas: 0, lineas: new Map() }));
    return t;
  };

  /**
   * Lo de un worker que terminó, falló, se colgó o se quedó sin cupo: al dueño, y al líder que lo lanzó. Cupo y colgado (puede
   * necesitar relanzar) van al líder al momento; lo demás, al momento si el líder lo pidió por worker, o en la línea de su tanda.
   */
  function avisarWorker(a: Omit<AvisoWorker, "clave" | "ts">) {
    const aviso = emitir(a);
    if (!aviso) return;
    d.registrar?.(aviso);
    if (a.tipo === "cupo" || a.tipo === "colgado" || d.avisoLider?.() === "worker") d.alLider?.(aviso);
    tandaDe(a.jefe_id ?? "").lineas.set(a.id, aviso);
  }

  /** Lo del resultado de un worker que terminó bien, para el aviso del líder (nada si no se puede leer). */
  const conResumen = async (h: FilaWorker) => ({ ...resultadoEnAviso((await d.leerResultado?.(h).catch(() => "")) ?? ""), ...(await revisionEnAviso(h, d.leerResultado)) });

  const base_ = (h: FilaWorker) => ({
    id: h.id,
    proyecto: h.proyecto,
    tarea: h.titulo || tareaCorta(h.tarea),
    modelo: h.modelo ?? "",
    jefe_id: jefeLocal(h) || null,
    jefe: h.jefe ?? null,
    ...(h.leer ? { leer: true } : {}),
  });

  async function falla(h: FilaWorker, rc: number | undefined, rastro?: string) {
    rastro ??= await d.leerRastro(h).catch(() => "");
    const texto = `${rastro}\n${h.resultado ?? ""}`;
    const detalle = motivoDe(texto);
    if (h.cupo_retomas) {
      avisarWorker({ ...base_(h), tipo: "cupo", motivo: "", retomas: h.cupo_retomas, proveedor: proveedorDe(h.modelo).nombre, vuelve: vuelveDe(d.cupos?.(), proveedorDe(h.modelo).id, Math.floor(ahora() / 1000)) });
    } else if (esDeCupo(texto)) {
      const p = proveedorDe(h.modelo);
      avisarWorker({ ...base_(h), tipo: "cupo", motivo: detalle, proveedor: p.nombre, vuelve: vuelveDe(d.cupos?.(), p.id, Math.floor(ahora() / 1000)) });
    } else {
      avisarWorker({ ...base_(h), tipo: "falla", motivo: detalle, ...(h.sin_arrancar ? { sinArrancar: true } : {}), ...(rc !== undefined && rc !== 0 ? { rc } : {}) });
    }
  }

  async function terminoVivo(h: FilaWorker): Promise<boolean> {
    const rc = rcs.get(h.id);
    if (h.estado === "murio") {
      if (h.frenado_en) return false;
      await falla(h, rc);
      return true;
    }
    if (TERMINADOS.has(h.estado)) {
      const armarExtra = (res: ResultadoEnAviso) => ({
        ...(h.estado === "decision" ? { decision: true } : {}),
        ...(h.estado === "falta-info" ? { faltaInfo: true } : {}),
        ...(h.a_medias ? { aMedias: true } : {}),
        ...res,
      });
      if (rc !== undefined && rc !== 0) {
        // Sin el bloque RESULTADO pero con commits y el repo limpio: el trabajo está, no es una falla (se lo dice «terminó sin resumen»).
        const rastro = await d.leerRastro(h).catch(() => "");
        if (rc === RC_SIN_RESUMEN && (h.commits ?? 0) > 0 && REPO_LIMPIO.test(rastro)) {
          avisarWorker({ ...base_(h), tipo: "fin", motivo: "", sinResumen: true, ...armarExtra(await conResumen(h)) });
          return false;
        }
        await falla(h, rc, rastro);
        return true;
      }
      // Siguió solo: su resultado llega una sola vez, con el de la que sigue.
      if (h.continua) avisarWorker({ ...base_(h), tipo: "fin", motivo: "", aMedias: true, siguioCon: h.continua });
      else avisarWorker({ ...base_(h), tipo: "fin", motivo: "", ...armarExtra(await conResumen(h)) });
    }
    return false;
  }

  /** Se acabó la tanda (no le queda ningún worker vivo): el dueño ve el resumen si eran dos o más; el líder, una línea por worker. */
  function cerrarTanda(clave: string) {
    const t = tandas.get(clave);
    if (!t) return;
    tandas.delete(clave);
    const id = [...t.ids].sort()[0] ?? "";
    const h = filas.get(id);
    const de = { id, proyecto: h?.proyecto ?? "", tarea: "", modelo: "", jefe_id: clave === "" ? null : clave, jefe: h?.jefe ?? null, motivo: "" };
    if (t.ids.size >= 2) emitir({ ...de, tipo: "tanda", n: t.ids.size, fallas: t.fallas });
    const lineas = [...t.lineas.values()];
    if (lineas.length && d.avisoLider?.() !== "worker") {
      d.alLider?.({ ...de, tipo: "tanda", n: lineas.length, fallas: lineas.filter((l) => l.tipo !== "fin").length, lineas, clave: `${id}:tanda`, ts: ahora() });
    }
  }

  async function procesar(lista: readonly FilaWorker[]) {
    const vistos = new Set<string>();
    const vivosPor = new Map<string, number>();
    for (const h of lista) {
      vistos.add(h.id);
      const prev = antes.get(h.id);
      const clave = jefeLocal(h);
      if (esperaCupo(h)) {
        // Sale de la tanda (los que sí terminaron no esperan a que vuelva el cupo) y entra a la próxima cuando siga.
        avisados.delete(`${h.id}:terminado`);
        colgadoDesde.delete(h.id);
        tandas.get(clave)?.ids.delete(h.id);
        filas.set(h.id, h);
        antes.set(h.id, h);
        continue;
      }
      // Lo siguió otra corrida (`--seguir --id` archiva la que esperaba): lo que pase se avisa de ésa.
      if (h.estado === "archivado" && prev && esperaCupo(prev)) {
        antes.set(h.id, h);
        continue;
      }
      if (vivo(h)) {
        // Volvió a andar (un `--seguir`, un relanzo): lo que le pase de nuevo se avisa.
        avisados.delete(`${h.id}:terminado`);
        if (h.estado !== "colgado") avisados.delete(`${h.id}:colgado`);
        filas.set(h.id, h);
        tandaDe(clave).ids.add(h.id);
        vivosPor.set(clave, (vivosPor.get(clave) ?? 0) + 1);
        if (h.estado === "colgado") {
          if (!colgadoDesde.has(h.id)) colgadoDesde.set(h.id, ahora());
        } else colgadoDesde.delete(h.id);
      } else {
        colgadoDesde.delete(h.id);
        // Terminó desde la lectura anterior, o nació y terminó entre dos (un fallo al arrancar tarda segundos; la lista, ~11 s).
        const visto = prev ? vivo(prev) : base && iniciados.has(h.id);
        if (visto && !avisados.has(`${h.id}:terminado`)) {
          // Lo lista muerto pero sigue corriendo (su `.running` o su pid viven): no es un fin ni una falla. No se toca `antes`,
          // así la próxima lectura lo mira otra vez desde lo último que se vio vivo.
          if (await d.procesoVivo?.(h)) {
            vivosPor.set(clave, (vivosPor.get(clave) ?? 0) + 1);
            continue;
          }
          avisados.add(`${h.id}:terminado`);
          const huboFalla = await terminoVivo(h);
          rcs.delete(h.id);
          const t = tandaDe(clave);
          t.ids.add(h.id);
          if (huboFalla) t.fallas++;
        }
      }
      antes.set(h.id, h);
    }
    for (const id of [...antes.keys()]) if (!vistos.has(id)) (antes.delete(id), colgadoDesde.delete(id), filas.delete(id));
    // Una tanda termina cuando ya no le queda ningún worker vivo (y vio terminar alguno).
    if (base) for (const clave of [...tandas.keys()]) if (!vivosPor.get(clave)) cerrarTanda(clave);
    base = true;
  }

  return {
    /** Una lectura nueva de `pa --hilos`. Devuelve cuando terminó de avisar (los tests la esperan). */
    hilos(lista: readonly FilaWorker[]): Promise<void> {
      // De a una: el motivo se lee del disco y dos lecturas seguidas no tienen que cruzarse.
      pendiente = pendiente.then(() => procesar(lista)).catch(() => {});
      return pendiente as Promise<void>;
    },
    /** Líneas nuevas de `eventos.jsonl`. */
    eventos(es: readonly EventoWorker[]) {
      for (const e of es) {
        if (e.tipo === "inicio") {
          iniciados.add(e.id);
          // Un reintento arranca de nuevo: el código con que salió el intento anterior ya no vale (B150).
          rcs.delete(e.id);
        } else if (e.tipo === "fin") {
          iniciados.add(e.id);
          if (typeof e.rc === "number") rcs.set(e.id, e.rc);
        }
        colgadoDesde.delete(e.id);
      }
    },
    /** Mira si algún colgado ya cruzó el umbral. Lo llama un reloj (`REVISAR_MS`) mientras haya workers vivos. */
    revisar(): void {
      const t = ahora();
      for (const [id, desde] of colgadoDesde) {
        // `pa` lo da por colgado tras 10 min sin latido: sin eventos desde entonces suma lo que lleva así.
        const sin = COLGADO_PA_MS + (t - desde);
        if (sin < COLGADO_MS) continue;
        const h = filas.get(id);
        if (!h) continue;
        avisarWorker({ ...base_(h), tipo: "colgado", motivo: "", minutos: Math.floor(sin / 60_000) });
      }
    },
    /** ¿Hay algo que vigilar? (el reloj corre sólo entonces). */
    vigilando: () => colgadoDesde.size > 0,
  };
}

export type AvisosWorker = ReturnType<typeof crearAvisosWorker>;

const hora = (epochS: number, ahoraMs: number) => {
  const d = new Date(epochS * 1000);
  const hm = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  return epochS * 1000 - ahoraMs > 12 * 3600_000 ? `${["dom", "lun", "mar", "mié", "jue", "vie", "sáb"][d.getDay()]} ${hm}` : hm;
};

/** Cómo terminó un worker, en una oración sin su nombre: «terminó…» o «falló: …». */
function comoTermino(a: AvisoWorker): string {
  // Las dos empiezan igual: la vista reconoce el estado por ese principio (`DICHO`).
  if (a.tipo === "fin" && a.faltaInfo) return `frenó: le falta información.${a.sigueEsperando === undefined ? "" : ` Sigue esperando hace ${a.sigueEsperando} min.`}`;
  // De otra máquina, el resultado de la que sigue no llega solo acá (la bandeja es de la corrida que se encargó): se dice de dónde leerlo.
  if (a.tipo === "fin" && a.siguioCon && a.maquina) return `quedó a medias y siguió solo en ${a.maquina} con el id ${a.siguioCon}: no lo relances. Lo que dé se lee con \`pa --hilo ${a.siguioCon}\` en ${a.maquina}.`;
  if (a.tipo === "fin" && a.siguioCon) return `quedó a medias y siguió solo con el id ${a.siguioCon}: no lo relances, el resultado llega con ése.`;
  if (a.tipo === "fin" && a.aMedias) return `quedó a medias${a.decision ? " pidiendo una decisión" : ""}.`;
  if (a.esRevision) return a.revision === "no-se-pudo" ? "terminó y no se pudo revisar." : "terminó y ya lo revisó otro modelo.";
  if (a.tipo === "fin") return `terminó${a.decision ? " pidiendo una decisión" : a.sinResumen ? " sin resumen" : ""}.`;
  if (a.tipo === "colgado") return `falló: parece colgado, sin actividad hace ${a.minutos ?? 15} min.`;
  if (a.tipo === "cupo") {
    const vuelve = a.vuelve ? `vuelve a las ${hora(a.vuelve, a.ts)}` : "no sé cuándo vuelve";
    return `falló: ${a.proveedor ?? "el proveedor"} sin cupo (${vuelve}).${a.retomas ? ` Ya siguió solo ${a.retomas} veces y el límite lo volvió a cortar: no insisto.` : a.motivo ? ` ${a.motivo}` : ""}`;
  }
  const por = a.motivo || (a.sinArrancar ? "murió en la cola sin arrancar" : a.rc ? `salió con código ${a.rc}` : "el proceso se cortó sin dejar mensaje");
  return `falló: ${por}.`;
}

/** El id de la corrida en la máquina que la ejecuta (sin el prefijo con que se la nombra acá). */
const corridaDe = (a: Pick<AvisoWorker, "id" | "maquina">) => (a.maquina ? a.id.slice(a.maquina.length + 1) : a.id);

const SIN_ESPACIOS = /^[A-Za-z0-9._-]+$/;

/**
 * Un aviso de la bandeja de otra máquina (workers-remotos.ts) como aviso de acá: la máquina va en el id y en la clave, así dos
 * corridas con el mismo id no se pisan. `null` si no tiene la forma esperada (no se importa ni se acusa).
 */
export function avisoDeRemoto(maquina: string, r: AvisoRemoto, ts: number): AvisoWorker | null {
  const texto = (v: unknown): v is string => typeof v === "string";
  if (!SIN_ESPACIOS.test(maquina) || !r || !texto(r.corrida) || !SIN_ESPACIOS.test(r.corrida)) return null;
  if (!texto(r.clave) || !r.clave.startsWith(`${r.corrida}:`) || !texto(r.jefe_id) || !r.jefe_id) return null;
  if (!texto(r.proyecto) || !texto(r.resultado) || !texto(r.falta) || !texto(r.motivo)) return null;
  const base = {
    clave: `${maquina}:${r.clave}`,
    id: `${maquina}:${r.corrida}`,
    maquina,
    proyecto: r.proyecto,
    tarea: "",
    modelo: "",
    jefe_id: r.jefe_id,
    jefe: null,
    ts,
  };
  const falla = (motivo: string) => ({ ...base, tipo: "falla" as const, motivo: `en ${maquina}, ${motivo}`, ...(r.rc ? { rc: r.rc } : {}) });
  const detalle = motivoDe(r.motivo || r.resultado);
  switch (r.tipo) {
    case "fin":
    case "falta": {
      const res = resultadoEnAviso(r.resultado);
      // Sin bloque RESULTADO, lo que faltó igual tiene que llegar.
      if (r.tipo === "falta" && !res.resumen) Object.assign(res, { resumen: `${FRENO_FALTA}\nFALTA: ${una(r.falta, 290)}`, recortado: true });
      // Siguió solo allá: como el de acá, sólo se dice eso. Su resultado queda en la otra máquina, con la corrida que sigue.
      if (r.continua) return { ...base, tipo: "fin", motivo: "", aMedias: true, siguioCon: r.continua };
      return { ...base, tipo: "fin", motivo: "", ...(r.tipo === "falta" ? { faltaInfo: true } : {}), ...(r.aMedias ? { aMedias: true } : {}), ...res };
    }
    case "falla":
      return falla(detalle || `salió con código ${r.rc ?? "?"}`);
    case "corte":
      return falla("se cortó sin dejar resultado; para repetirlo hay que mandar un pedido nuevo");
    case "rechazado":
      return { ...falla(`pa no lo pudo lanzar (código ${r.rc ?? "?"})`), sinArrancar: true };
    case "colgado":
      return { ...base, tipo: "colgado", motivo: "", minutos: COLGADO_PA_MS / 60_000 };
    default:
      return null;
  }
}

/**
 * Cómo empieza todo aviso de Trama al líder. Es la marca que la vista reconoce (src/hilo/sistema-logica.ts) también en el
 * historial, donde no hay metadato: el texto no cambia.
 */
export const MARCA_AVISO_TRAMA = "[Aviso automático de Trama]";
/** Cómo empieza el que recibe un chat al volver el cupo (electron/cierre-chats.ts). Puede llevar adentro otro aviso, que ya se vio. */
export const MARCA_VOLVIO_CUPO = `${MARCA_AVISO_TRAMA} Volvió el cupo`;

/** Lo más que ocupa el resultado de un worker en el aviso al líder. */
export const TOPE_RESUMEN = 1500;
/** Lo que se queda de cada parte del bloque del worker (con los saltos de línea suman `TOPE_RESUMEN`). */
const PARTES_RESUMEN: readonly (readonly [string, number])[] = [["RESULTADO", 600], ["VERIFICACION", 500], ["DECISION", 250], ["SIGUE", 146]];
/**
 * Con FALTA o HALLAZGO (opcionales, al final del bloque) van primero, en ese orden, y le sacan lugar a VERIFICACION (lo que el
 * líder más puede ir a buscar con `pa --hilo`). Con el renglón de `FRENO_FALTA` y los saltos de línea no pasan de `TOPE_RESUMEN`.
 */
const PARTES_CON_AVISOS: readonly (readonly [string, number])[] = [["FALTA", 290], ["HALLAZGO", 230], ["RESULTADO", 450], ["VERIFICACION", 200], ["DECISION", 180], ["SIGUE", 110]];
/** La primera línea del resumen cuando el worker frenó por falta de información. */
export const FRENO_FALTA = "Frenó: le faltó información.";
/** Cómo empieza el resumen de un worker que dio por terminado algo con el chequeo en rojo (lo repitió `pa`: electron/cli/pa/verificar.ts). */
export const EN_ROJO = "EN ROJO, ";
/** El renglón que `pa` agrega al RESULTADO cuando el chequeo falla de verdad, con la cola de su salida. */
const RENGLON_ROJO = /^(verificado por pa: FALLA [^\n]*)((?:\n {4}│ [^\n]*)*)\n?/m;
/** Lo que ocupa ese renglón en el resumen, y de qué partes sale (la suma sigue dentro de `TOPE_RESUMEN`). */
const TOPE_ROJO = 240;
const LUGAR_ROJO: Readonly<Record<string, number>> = { RESULTADO: 141, VERIFICACION: 100 };
/** El renglón que `pa` agrega cuando el bloque no cierra: partes que faltan, sin salida pegada, archivos que no coinciden (cli/pa/revisar-resultado.ts). */
const RENGLON_REVISADO = /^revisado por pa: [^\n]*\n?/m;
const TOPE_REVISADO = 180;
const LUGAR_REVISADO: Readonly<Record<string, number>> = { RESULTADO: 131, VERIFICACION: 50 };
/** Cualquier encabezado del bloque del worker (`RESULTADO:`, `ARCHIVOS:`, `FRENÓ:`…): corta la parte anterior. */
const ENCABEZADO = /^\s*\**(RESULTADO|ARCHIVOS|VERIFICACI[OÓ]N|DECISI[OÓ]N|SIGUE|FREN[OÓ]|HALLAZGO|FALTA|CAMBIO|PROBAR|PREGUNTA|MOTIVO|CONTEXTO|OPCI[OÓ]N|DEFECTO)\**:\**[ \t]*/;

/**
 * El bloque que dejó un worker (`result` de su `.json`) en poco: RESULTADO, VERIFICACION, DECISION y SIGUE, cada uno con su tope
 * (juntos, `TOPE_RESUMEN`); lo que se pasa se corta con «…» y `recortado` lo dice. Sin bloque RESULTADO: vacío. Si trae FALTA o
 * HALLAZGO (no «nada»), van primero (FALTA antes), y con FALTA el resumen arranca con `FRENO_FALTA`. Si `pa` repitió el chequeo y dio
 * rojo, eso va antes que todo (`EN_ROJO`). Lo que `pa` vio que no cierra en el bloque («revisado por pa: …») va en su renglón, antes de las partes.
 */
export function compactarResultado(result: string): { texto: string; recortado: boolean } {
  const partes = new Map<string, string[]>();
  let actual: string[] | null = null;
  let limpio = result.replace(/\x1b\[[0-9;]*m/g, "");
  const rojo = RENGLON_ROJO.exec(limpio);
  if (rojo) limpio = limpio.slice(0, rojo.index) + limpio.slice(rojo.index + rojo[0].length);
  const revisado = RENGLON_REVISADO.exec(limpio);
  if (revisado) limpio = limpio.slice(0, revisado.index) + limpio.slice(revisado.index + revisado[0].length);
  for (let linea of limpio.split("\n")) {
    const m = linea.match(ENCABEZADO);
    if (m) {
      const nombre = m[1].replace("Ó", "O");
      actual = partes.has(nombre) ? null : [];
      if (actual) partes.set(nombre, actual);
      linea = linea.slice(m[0].length);
    }
    if (actual) actual.push(linea.trimEnd());
  }
  if (!partes.has("RESULTADO")) return { texto: "", recortado: false };
  const cuerpoDe = (nombre: string) => (partes.get(nombre) ?? []).join("\n").trim();
  const vale = (nombre: string) => {
    const c = cuerpoDe(nombre);
    return c !== "" && !/^\**nada\.?\**$/i.test(c);
  };
  const falta = vale("FALTA");
  const conAvisos = falta || vale("HALLAZGO");
  let recortado = false;
  const lineas: string[] = falta ? [FRENO_FALTA] : [];
  if (rojo) {
    const cola = rojo[2]!.split("\n").map((l) => l.replace(/^ {4}│ /, "").trim()).filter(Boolean);
    const dicho = EN_ROJO + [rojo[1]!, ...cola].join(" │ ");
    if (dicho.length > TOPE_ROJO) recortado = true;
    lineas.unshift(dicho.length > TOPE_ROJO ? dicho.slice(0, TOPE_ROJO - 1).trimEnd() + "…" : dicho);
  }
  if (revisado) {
    const dicho = revisado[0].trim();
    if (dicho.length > TOPE_REVISADO) recortado = true;
    lineas.push(dicho.length > TOPE_REVISADO ? dicho.slice(0, TOPE_REVISADO - 1).trimEnd() + "…" : dicho);
  }
  for (const [nombre, tope] of conAvisos ? PARTES_CON_AVISOS : PARTES_RESUMEN) {
    const cuerpo = cuerpoDe(nombre);
    if (!cuerpo || ((nombre === "SIGUE" || nombre === "FALTA" || nombre === "HALLAZGO") && !vale(nombre))) continue;
    const encabezado = `${nombre}: `;
    const lugar = tope - encabezado.length - (rojo ? (LUGAR_ROJO[nombre] ?? 0) : 0) - (revisado ? (LUGAR_REVISADO[nombre] ?? 0) : 0);
    if (cuerpo.length > lugar) recortado = true;
    lineas.push(encabezado + (cuerpo.length > lugar ? cuerpo.slice(0, lugar - 1).trimEnd() + "…" : cuerpo));
  }
  return { texto: lineas.join("\n"), recortado };
}

/** Lo que dice el aviso de un worker que terminó sin el bloque del contrato. */
export const SIN_BLOQUE = "revisado por pa: falta el bloque RESULTADO";

type ResultadoEnAviso = Pick<AvisoWorker, "resumen" | "recortado" | "decision" | "decisionLider" | "decisionTexto">;

/**
 * Lo que el aviso al líder dice del resultado de un worker (`raw`: su `result`), corra acá o en otra máquina: el bloque compacto, siempre
 * con su encabezado RESULTADO, si quedó algo afuera (entonces `detalleDe` dice cómo leerlo entero) y si la DECISION le toca al líder.
 */
export function resultadoEnAviso(raw: string): ResultadoEnAviso {
  if (!raw) return {};
  const compacto = compactarResultado(raw);
  // Sin bloque no hay nada para resumir, pero el líder tiene que saberlo (y de dónde leer lo que dejó: `recortado`).
  const r = compacto.texto ? compacto : { texto: SIN_BLOQUE, recortado: true };
  const dl = decisionParaLiderDe(raw);
  return {
    ...(r.texto ? { resumen: r.texto, ...(r.recortado ? { recortado: true } : {}) } : {}),
    ...(dl.paraLider ? { decision: true, decisionLider: true, ...(dl.texto ? { decisionTexto: dl.texto } : {}) } : {}),
  };
}

/** De dónde lee el líder el resultado entero: el archivo que lo guarda acá, o el comando (y en qué máquina corre). Los últimos mensajes, sin tope. */
function resultadoEntero(a: Pick<AvisoWorker, "id" | "maquina" | "entero">): string {
  if (a.entero) return a.entero;
  const comando = `\`pa --hilo ${corridaDe(a)} -n 2 --tope 0\``;
  return a.maquina ? `${comando} en ${a.maquina}` : comando;
}

/**
 * Qué hace el líder con un worker que frenó por falta de información. Va en el aviso (es una instrucción para un modelo): lo resuelve
 * él y sigue el mismo worker; al dueño sólo le pasa lo que es de verdad suyo, como las preguntas obvias del CLAUDE.md.
 */
export function comoResolverFalta(a: Pick<AvisoWorker, "id" | "proyecto" | "maquina">): string[] {
  const proy = a.proyecto || "<proyecto>";
  if (a.maquina) {
    return [
      "Resolvelo vos; no se lo pases al dueño. Según lo que falte:",
      `- un dato que sabés o podés averiguar: sigue el mismo worker en ${a.maquina}, ${seguirEnRemoto(a)};`,
      "- si con lo que hay alcanza: dalo por terminado.",
      "Al dueño sólo si es una decisión suya (cambia lo que ve, cuesta plata o no se deshace): `tablero agregar --simple …`.",
    ];
  }
  return [
    "Resolvelo vos; no se lo pases al dueño. Según lo que falte:",
    `- un dato que sabés o podés averiguar: contestale y sigue el mismo worker, \`pa ${proy} --async --seguir --id ${a.id} "<la respuesta>"\` (o lanzar_worker con id);`,
    `- una herramienta (Chrome, Gmail, Notion…): seguilo con \`--mcp\` (\`pa ${proy} --async --seguir --mcp --id ${a.id} "<qué hacer>"\`), o relanzalo con otro método;`,
    "- si con lo que hay alcanza: dalo por terminado.",
    "Al dueño sólo si es una decisión suya (cambia lo que ve, cuesta plata o no se deshace): `tablero agregar --simple …`.",
  ];
}

/** La continuación de una corrida de otra máquina: por la herramienta, con la máquina explícita (`pa` acá no la conoce). */
const seguirEnRemoto = (a: Pick<AvisoWorker, "id" | "proyecto" | "maquina">) =>
  `lanzar_worker con maquina: "${a.maquina}", proyecto: "${a.proyecto}", id: "${corridaDe(a)}" y la respuesta en \`tarea\``;

/** Lo que se le dice al líder de la revisión de otro modelo. Los problemas no se arreglan solos: decide él. */
function lineasDeRevision(a: AvisoWorker): string[] {
  if (a.revision === "pendiente") return ["En revisión: otro modelo está mirando el cambio. Te aviso lo que dé."];
  if (a.revision === "bien") return ["Revisado por otro modelo: sin problemas."];
  if (a.revision === "no-se-pudo") return [`Sin revisar por otro modelo: ${a.revisionMotivo || "no se sabe por qué"}. No cuenta como revisado.`];
  if (a.revision !== "observada") return [];
  const ps = a.problemas ?? [];
  return [`Otro modelo lo revisó y encontró problemas${ps.length ? "" : " (están en `pa --hilo` de su corrida)"}. Decidí vos qué hacer:`, ...ps.map((p) => `- ${p}`)];
}

/** Las líneas de más de un aviso `fin` con resultado: su integración y su resultado compacto, con sangría (así no se confunden con la línea del worker). */
function detalleDe(a: AvisoWorker, sangria: string, yaExplicado?: AvisoWorker): string[] {
  if (a.esRevision) return [...(a.integracion ? [`Integración: ${a.integracion}`] : []), ...lineasDeRevision(a)].map((l) => sangria + l);
  const extra: string[] = [];
  const sinBloque = a.resumen === SIN_BLOQUE && !!a.maquina; // el de otra máquina lo dice con su propia línea, más abajo
  const resumen = a.resumen && !sinBloque ? a.resumen.split("\n") : [];
  if (resumen[0]?.startsWith(EN_ROJO)) extra.push(resumen.shift()!); // lo primero que lee el líder, antes que «integrada sola»
  if (a.integracion) extra.push(`Integración: ${a.integracion}`);
  extra.push(...lineasDeRevision(a), ...resumen);
  // De otra máquina no hay nada acá para revisar: sin resumen, se dice igual de dónde leerlo.
  if (a.tipo === "fin" && a.maquina && (!a.resumen || sinBloque)) extra.push(`(sin bloque RESULTADO; lo que dejó: ${resultadoEntero(a)})`);
  if (a.resumen && !sinBloque && a.recortado) extra.push(`(recortado; entero: ${resultadoEntero(a)})`);
  // Una lectura no se integra: lo que dice el líder (`bien`) es lo único que le dice al reparto si rindió.
  if (a.leer && a.tipo === "fin") extra.push(`¿Sirvió? \`pa --bien ${a.id} si|no|parcial\``);
  // Frenó por falta de información: lo resuelve el líder que lo lanzó, no el dueño (no entra al tablero: `faltaParaLider`, ganchos.ts).
  // El texto largo va una sola vez por aviso: los demás con FALTA de la tanda lo referencian en una línea.
  if (a.tipo === "fin" && a.sigueEsperando !== undefined) extra.push(...salidasDeFalta(a));
  else if (a.tipo === "fin" && a.faltaInfo) {
    const como = a.maquina ? seguirEnRemoto(a) : `\`pa ${a.proyecto || "<proyecto>"} --async --seguir --id ${a.id} "<la respuesta>"\``;
    // Uno de otra máquina no se explica con las instrucciones de uno de acá, ni al revés.
    const igual = yaExplicado && !yaExplicado.maquina === !a.maquina;
    extra.push(...(igual ? [`Resolvelo como el de ${yaExplicado.id} (más arriba): ${como}.`] : comoResolverFalta(a)));
  }
  // Una DECISION que no entró al tablero (prosa o PREGUNTA sin MOTIVO válido): le toca al líder.
  if (a.tipo === "fin" && a.decisionLider) {
    extra.push("Decisión (no entró al tablero) — te toca a vos: resolvela o, si es de la persona, preguntásela.");
  }
  return extra.map((l) => sangria + l);
}

/** El recordatorio: las tres salidas de un worker que sigue esperando lo que le falta. */
function salidasDeFalta(a: Pick<AvisoWorker, "id" | "proyecto">): string[] {
  return [
    "Nadie le contestó. Tres salidas:",
    `- contestale y sigue el mismo worker: \`pa ${a.proyecto || "<proyecto>"} --async --seguir --id ${a.id} "<la respuesta>"\`;`,
    "- relanzalo de otra forma;",
    `- cerralo: \`pa --archivar ${a.id}\`.`,
    `Si no hacés nada, a las ${FALTA_VENCE_S / 3600} h de frenar deja de pedir (el resultado y la rama quedan).`,
  ];
}

/**
 * El mensaje para el líder que lanzó a los workers. Va en español y en un solo lugar (es una instrucción para un modelo, no texto
 * de la interfaz). Un worker: una línea con su id. Una tanda: una línea por worker, con su id, y cuántos fallaron. Vacío si no hay nada.
 * Un worker que terminó trae además (con sangría, debajo de su línea) su resultado compacto y el estado de su integración, para que
 * el líder no gaste turnos en `pa --hilo` y `pa --integrar` para enterarse.
 */
export function textoParaLider(a: AvisoWorker): string {
  const texto = textoTerminados(a);
  if (!texto || !a.esperan) return texto;
  const { n, vuelve } = a.esperan;
  return `${texto}\n${n === 1 ? "Otro espera que se renueve el cupo y sigue solo" : `Otros ${n} esperan que se renueve el cupo y siguen solos`} a las ${hora(vuelve, a.ts)}: no ${n === 1 ? "lo relances" : "los relances"}, te aviso cuando ${n === 1 ? "termine" : "terminen"}.`;
}

function textoTerminados(a: AvisoWorker): string {
  if (a.tipo === "tanda") {
    const lineas = a.lineas ?? [];
    if (!lineas.length) return "";
    if (lineas.length === 1 && !a.retomado) return textoParaLider(lineas[0]);
    const fallas = lineas.filter((l) => l.tipo !== "fin").length;
    const cabeza = a.retomado
      ? `${MARCA_AVISO_TRAMA} Mientras no estabas terminaron ${lineas.length} ${lineas.length === 1 ? "worker" : "workers"} de los que lanzaste y no se revisaron${fallas ? `, ${fallas} con falla` : ""}:`
      : `${MARCA_AVISO_TRAMA} Terminaron los ${lineas.length} workers que lanzaste${fallas ? `, ${fallas} con falla` : ""}:`;
    let explicado: AvisoWorker | undefined;
    const cuerpo = lineas.flatMap((l) => {
      const det = detalleDe(l, "    ", explicado);
      if (!explicado && l.tipo === "fin" && l.faltaInfo && l.sigueEsperando === undefined) explicado = l;
      return [`- «${l.tarea || l.id}» (${l.id}): ${comoTermino(l)}`, ...det];
    });
    const revisar = lineas.every((l) => l.resumen || l.siguioCon) ? "Lo que falte, con `pa --hilo <id>`." : "Revisá cada uno con `pa --hilo <id>`.";
    return [cabeza, ...cuerpo, ...(lineas.every((l) => l.maquina) ? [] : [revisar])].join("\n");
  }
  const cabeza = `${MARCA_AVISO_TRAMA} Worker «${a.tarea || a.id}» ${comoTermino(a)} Id: ${a.id}.${a.resumen || a.maquina || a.siguioCon || a.esRevision ? "" : ` Revisalo con \`pa --hilo ${a.id}\`.`}`;
  return [cabeza, ...detalleDe(a, "    ")].join("\n");
}

/** Cómo quedó un worker en un aviso: terminó, terminó pidiendo una decisión, terminó sin resumen, frenó por falta de información, o falló. */
export type EstadoAviso = "termino" | "decision" | "sinResumen" | "faltaInfo" | "falla" | "medias" | "siguio";

/** Lo que la vista saca de un aviso ya escrito: qué workers, cuáles fallaron. Una tanda trae una entrada por worker. */
export type AvisoTexto = { tanda: boolean; falla: boolean; /** No es de un worker: volvió el cupo y el chat sigue solo (electron/cierre-chats.ts). */ volvioCupo?: boolean; trabajos: { id: string; tarea: string; falla: boolean; estado: EstadoAviso }[] };

/** El estado de un worker a partir de lo que dice su aviso («terminó», «terminó pidiendo una decisión», «terminó sin resumen», «quedó a medias», «falló»). */
const estadoDe = (dicho: string): EstadoAviso => (dicho === "falló" ? "falla" : dicho.includes("decisión") ? "decision" : dicho.includes("sin resumen") ? "sinResumen" : dicho.startsWith("frenó") ? "faltaInfo" : dicho.includes("siguió solo") ? "siguio" : dicho.startsWith("quedó a medias") ? "medias" : "termino");
/** Lo que se dice de un worker al principio de su línea o de su aviso solo: el verbo y lo que lo califica. */
const DICHO = "((?:terminó|quedó a medias)(?: y siguió solo| pidiendo una decisión| sin resumen)?|frenó: le falta información|falló)";

/** ¿Es un aviso automático de Trama? Por la marca con que empieza (`MARCA_AVISO_TRAMA`). */
export const esAvisoTrama = (texto: string): boolean => texto.trimStart().startsWith(MARCA_AVISO_TRAMA);

/**
 * Lo que dice un aviso ya escrito (el de `textoParaLider`): sus workers, con id y si fallaron. Un texto con la marca que no
 * se entiende igual es un aviso, sin workers (la vista lo muestra genérico). `null` si no es un aviso.
 */
export function avisoDeTexto(texto: string): AvisoTexto | null {
  if (!esAvisoTrama(texto)) return null;
  const t = texto.trim();
  if (t.startsWith(MARCA_VOLVIO_CUPO)) return { tanda: false, falla: false, volvioCupo: true, trabajos: [] };
  const lineas = [...t.matchAll(new RegExp(`^- «(.*?)» \\(([^)\\s]+)\\): ${DICHO}`, "gm"))].map((m) => ({ tarea: m[1], id: m[2], falla: m[3] === "falló", estado: estadoDe(m[3]) }));
  if (lineas.length) return { tanda: true, falla: lineas.some((l) => l.falla), trabajos: lineas };
  const uno = t.match(new RegExp(`^\\[Aviso automático de Trama\\] Worker «(.*?)» ${DICHO}[\\s\\S]*? Id: (\\S+?)\\.(?=\\s|$)`));
  if (uno) return { tanda: false, falla: uno[2] === "falló", trabajos: [{ tarea: uno[1], id: uno[3], falla: uno[2] === "falló", estado: estadoDe(uno[2]) }] };
  // Un texto con la marca que no se entiende: si dice «falló» o «con falla», cuenta como falla.
  return { tanda: false, falla: /falló|con falla/.test(t), trabajos: [] };
}
