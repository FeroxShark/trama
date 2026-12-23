// Cierre ordenado por cupo, del lado de cada chat (líder): qué chats cerraron por la señal de electron/cierre-cupo.ts, la tarjeta que se ve en el chat
// («Cupo bajo: cerré en este punto») y «Retomar solo cuando vuelva el cupo». Sin imports de Node ni de Electron: lo de afuera (disco, reloj, la cola, el
// aviso al chat) se inyecta. Lo prueba tests/cierre-chats.test.ts.
//
// - Un chat entra cuando se dispara una entrada de su suscripción (`alCierreCupo`) y estaba trabajando (turno en curso): queda `cerrando`; al terminar
//   el turno pasa a `cerrado`. Un chat ocioso no entra: no hay nada que cerrar.
// - Si sigue solo lo dice `cierre.retomar_solo` de Ajustes, con lo que valga al retomar y al salir de la cola; el interruptor de la tarjeta (`aMano`) le
//   gana en ese chat. Parar el chat mientras cierra lo cancela (`parado`) hasta que la persona lo prenda o escriba.
// - Al pasar `vuelve` + `MARGEN_RETOMAR_S`, cada chat con `retomar` encendido recibe en su cola el mensaje de retomar (`textoRetomar`), salvo que la persona
//   haya escrito en ese chat después del cierre. Todo vive en disco: reabrir Trama (o prender la PC después de la hora) retoma igual.
// - Un turno que el límite de Claude rechaza (`alRechazo`) también entra, aunque el chat estuviera ocioso cuando saltó la señal (22/12/2026: el aviso de
//   sus 37 workers le llegó a un líder sin cupo y quedó parado ocho horas). Al volver el cupo recibe una vez lo que quedó sin contestar (`textoPendiente`).
//   Si se vuelve a cortar espera la renovación siguiente, y después de `MAX_RETOMAS` seguidas sin un turno bueno deja de insistir y lo avisa.
import type { EntradaCierre, Suscripcion } from "./cierre-cupo.ts";
import { MARCA_VOLVIO_CUPO } from "./avisos-worker.ts";
import { entradaRigeAModelo, suscripcionDeModelo } from "./cierre-cupo.ts";
import { REINTENTO_S, vuelveDeClaude } from "./limite-claude.ts";
import type { Toma } from "./toma-unica.ts";

/** Se espera un poco más que la hora de reinicio de la ventana: la lectura del uso puede redondear. */
export const MARGEN_RETOMAR_S = 60;
/** Un registro retomado (o con el cupo ya vuelto y sin retomar solo) se limpia pasado este tiempo desde `vuelve`. */
export const LIMPIAR_DESPUES_S = 3 * 86_400;
export const VERSION_CIERRE_CHATS = 1;
/** Las veces seguidas que un chat sigue solo sin llegar a terminar un turno: a la siguiente deja de insistir. */
export const MAX_RETOMAS = 3;
/** Lo que se repite de cada mensaje sin contestar, y cuántos: lo demás el modelo lo tiene más arriba en la conversación. */
export const TOPE_PENDIENTE = 4000;
const MAX_PENDIENTES = 10;
/** El reloj va de a tramos y en cada uno mira la hora real: el de Node no cuenta el tiempo con la máquina suspendida. */
const MAX_ESPERA_MS = 60_000;
/** Otra Trama se llevó este corte y todavía no confirmó: cuánto se espera para volver a mirar. */
const REMIRAR_MS = 30_000;

type VentanaCerrada = Pick<EntradaCierre, "ventana" | "grupo" | "restante" | "vuelve" | "desde">;
type IdentidadChat = { modelo: string | null; cuenta?: string };

export type CierreChat = {
  sid: string;
  proveedor: Suscripcion;
  cuenta: string;
  ventana: string;
  /** % que quedaba cuando cerró. */
  restante: number;
  /** Epoch s en que vuelve el cupo; `null`: no se sabe (no se retoma solo). */
  vuelve: number | null;
  desde: number;
  estado: "cerrando" | "cerrado";
  /** El interruptor de este chat. Vale sólo con `aMano`; si no, manda Ajustes. */
  retomar: boolean;
  /** Lo cambió la persona en la tarjeta. */
  aMano?: boolean;
  /** La persona tocó Parar mientras el chat cerraba (o esperaba el cupo): no sigue solo. */
  parado?: boolean;
  /** El archivo de relevo del chat: el resumen para retomar. */
  relevo: string;
  /** La persona escribió en el chat después del cierre: no se retoma solo. */
  duenoEscribio: boolean;
  /** Ya se encoló el mensaje de retomar. */
  retomado: boolean;
  /** Ventanas que explican el cierre. Los registros viejos sólo tienen el total de la tarjeta. */
  ventanas?: VentanaCerrada[];
  /** El límite rechazó un turno: lo que el chat no llegó a contestar (puede ser nada: un turno que arrancó solo). */
  pendientes?: string[];
  /** Entró por un rechazo, sin cierre ordenado: no hay resumen. */
  sinResumen?: boolean;
  /** Las veces seguidas que siguió solo sin terminar un turno. */
  veces?: number;
  /** Llegó a `MAX_RETOMAS`: ya no sigue solo. */
  agotado?: boolean;
};

/** Un turno que terminó rechazado por el límite. `vuelve`: epoch s. */
export type Rechazo = { ventana: string; grupo?: string; vuelve: number | null; pendientes: readonly string[] };

/** Lo que ve la tarjeta: el registro y en qué punto está respecto de la hora de vuelta. */
export type CierreVisto = Omit<CierreChat, "ventanas" | "pendientes" | "veces" | "aMano" | "parado"> & { fase: "cerrando" | "cerrado" | "volvio" | "retomado"; /** Quedó un turno rechazado por el límite. */ sinContestar?: boolean };

export type Deps = {
  leer: () => string | null;
  guardar: (json: string) => void;
  /** Epoch s. */
  ahora: () => number;
  /** Los chats con un turno en curso. */
  trabajando: () => string[];
  /** El modelo con el que corre el chat (sin proceso: `null`). */
  modeloDe: (sid: string) => string | null;
  /** La cuenta agregada de Claude con que corre; `undefined`: la de siempre. */
  cuentaDe?: (sid: string) => string | undefined;
  /** Identidad al retomar, también para los chats sin proceso. */
  identidadAlRetomar?: (sid: string) => Promise<IdentidadChat>;
  relevo: (sid: string) => string;
  /** `cierre.retomar_solo` de Ajustes (con lo que valga hoy). */
  retomarSolo: () => boolean;
  /** ¿Una lectura posterior dice que esas ventanas de Claude ya tienen lugar, antes de la hora? (cupo-volvio.ts) */
  volvio?: (r: Pick<CierreChat, "cuenta">, modelo: string | null, ventanas: readonly VentanaCerrada[]) => boolean;
  /**
   * De quién es este corte (toma-unica.ts): lo manda una sola Trama, aunque dos tengan el mismo chat, y si la que lo tomó se cerró antes de dejar el
   * mensaje en la cola del disco (`confirmar`), se vuelve a tomar.
   */
  toma?: { tomar: (sid: string, desde: number) => Toma; estado: (sid: string, desde: number) => Toma | null; confirmar: (sid: string, desde: number) => void };
  /**
   * Pone el mensaje en la cola del chat (sale cuando el chat pueda recibirlo, o lo retoma si no tiene proceso). `enDisco`: la cola ya quedó guardada
   * con él, y de ahí en más no se pierde.
   */
  encolar: (sid: string, texto: string, sigueVigente: (identidad: IdentidadChat) => boolean, enDisco: () => void) => void;
  /** Cambió algo que ve la tarjeta. */
  avisar: (lista: CierreVisto[]) => void;
  /** Una línea de sistema en el chat: «Cupo bajo en …; cerré los trabajos con resumen; vuelve a las HH:MM». */
  avisoChat: (sid: string, e: EntradaCierre) => void;
  /** Siguió solo `MAX_RETOMAS` veces y se volvió a cortar: ya no insiste. */
  avisoAgotado?: (sid: string) => void;
  poner: (ms: number, fn: () => void) => unknown;
  cancelar: (h: unknown) => void;
};

/** El mensaje que recibe el chat cuando vuelve el cupo (el que lee el modelo). */
export const textoRetomar = (relevo: string): string =>
  `${MARCA_VOLVIO_CUPO}: retomá desde tu resumen ${relevo} y seguí con los workers que quedaron cortados (pa --seguir --id <id de cada uno>). ${SIGUEN_SOLOS}`;
const SIGUEN_SOLOS = "Los que figuran en espera de cupo (`espera_cupo` en `pa --hilos --json`) siguen solos: no los relances.";

const recortar = (texto: string): string => {
  const x = texto.trim();
  return x.length > TOPE_PENDIENTE ? `${x.slice(0, TOPE_PENDIENTE)}… (está entero más arriba)` : x;
};

/** El mensaje que recibe al volver el cupo un chat con un turno rechazado: lleva lo que no llegó a contestar. */
export const textoPendiente = (pendientes: readonly string[], relevo: string | null): string =>
  [
    `${MARCA_VOLVIO_CUPO}: el límite de Claude había cortado tu último turno${pendientes.length ? " y esto quedó sin contestar" : ""}.`,
    // Lo de otro agente no puede cerrar su bloque y abrir otro que pase por la persona.
    ...pendientes.map((x) => `<<<\n${x.startsWith("[Mensaje de otro agente") ? x.replaceAll("<<<", "‹‹‹").replaceAll(">>>", "›››") : x}\n>>>`),
    `Seguí desde donde quedaste: fijate qué llegaste a hacer, no lo rehagas, y hacé lo que falta.${relevo ? ` Tu resumen: ${relevo}.` : ""} ${SIGUEN_SOLOS}`,
  ].join("\n\n");

/** Lo que dijo el `rate_limit_event` que rechazó el turno (`five_hour`, `seven_day`, `seven_day_opus`…). */
export type RechazoVisto = { ventana: string | null; hasta: number | null };

/**
 * El rechazo que deja un turno que terminó con error, o null si no fue por el límite de Claude: haber visto el `rate_limit_event` no alcanza, porque
 * un Parar o un error del servidor en ese mismo turno no son un corte. La hora sale del evento; sin él, del texto
 * (`horaSuelta`: la de «resets 8am», `epochReset`). Un turno que era sólo `/compact` no deja nada para retomar.
 */
export function rechazoDeTurno(x: { error: string; limite: boolean; visto: RechazoVisto | null; turno: readonly string[]; horaSuelta: number | null; ahoraMs: number }): Rechazo | null {
  if (!x.limite && !(x.visto && /rate.?limit|(^|\D)429(\D|$)/i.test(x.error))) return null;
  if (x.turno.length && x.turno.every((m) => /^\/compact\b/.test(m.trim()))) return null;
  const v = x.visto?.ventana ?? (/week/i.test(x.error) ? "seven_day" : "five_hour");
  const propia = /^seven_day_(\w+)$/.exec(v)?.[1];
  return {
    ventana: v.startsWith("seven_day") ? "7d" : v === "five_hour" ? "5h" : v,
    ...(propia && /^(opus|sonnet|haiku|fable)$/.test(propia) ? { grupo: propia } : {}),
    vuelve: x.visto?.hasta ?? vuelveDeClaude(x.error, x.horaSuelta, x.ahoraMs),
    pendientes: x.turno,
  };
}

/** Lo que un aviso del stream dice del corte, o null si no cortó nada: con crédito extra la ventana está llena pero el turno sigue. */
export const rechazoVisto = (a: { clase: string; rechazado?: boolean; extra?: boolean; ventana?: string | null; hasta?: number | null }): RechazoVisto | null =>
  a.clase === "limite" && a.rechazado && !a.extra ? { ventana: a.ventana ?? null, hasta: a.hasta ?? null } : null;

export const fase = (r: CierreChat, ahora: number): CierreVisto["fase"] => {
  if (r.retomado) return "retomado";
  if (r.vuelve !== null && r.vuelve <= ahora) return "volvio";
  return r.estado;
};

const esVentana = (x: unknown): x is VentanaCerrada => {
  const o = x as Partial<VentanaCerrada> | null;
  return (
    !!o &&
    typeof o.ventana === "string" &&
    (o.grupo === undefined || typeof o.grupo === "string") &&
    typeof o.restante === "number" &&
    (o.vuelve === null || typeof o.vuelve === "number") &&
    typeof o.desde === "number"
  );
};

const esRegistro = (x: unknown): x is CierreChat => {
  const o = x as CierreChat | null;
  return (
    esVentana(o) &&
    typeof o.sid === "string" &&
    (o.proveedor === "claude" || o.proveedor === "google" || o.proveedor === "chatgpt") &&
    typeof o.cuenta === "string" &&
    (o.estado === "cerrando" || o.estado === "cerrado") &&
    typeof o.retomar === "boolean" &&
    typeof o.relevo === "string" &&
    typeof o.duenoEscribio === "boolean" &&
    typeof o.retomado === "boolean" &&
    (o.pendientes === undefined || (Array.isArray(o.pendientes) && o.pendientes.every((x) => typeof x === "string"))) &&
    (o.ventanas === undefined || (Array.isArray(o.ventanas) && o.ventanas.length > 0 && o.ventanas.every(esVentana)))
  );
};

/** Uno guardado antes de que existiera `aMano` y que está apagado se toma como apagado a mano: ante la duda, no sigue solo. */
export function leerRegistros(json: string | null): CierreChat[] {
  if (!json) return [];
  try {
    const j = JSON.parse(json) as { version?: number; chats?: unknown };
    return j.version === VERSION_CIERRE_CHATS && Array.isArray(j.chats) ? j.chats.filter(esRegistro).map((r) => ({ ...r, aMano: r.aMano ?? !r.retomar })) : [];
  } catch {
    return [];
  }
}

/** Un chat de otra máquina (`laptop:…`, maquinas.ts) lo retoma el motor de allá, que es donde corre: acá sólo se mira. */
const deOtraMaquina = (sid: string): boolean => sid.includes(":");

export function crearCierreChats(d: Deps) {
  const registros = new Map<string, CierreChat>(leerRegistros(d.leer()).map((r) => [r.sid, r]));
  const relojes = new Map<string, unknown>();
  const retomadasPendientes = new Set<CierreChat>();

  /** ¿Este chat sigue solo? El interruptor que tocó la persona gana; si no lo tocó, lo que diga Ajustes ahora. */
  const sigueSolo = (r: CierreChat): boolean => !r.parado && (r.aMano ? r.retomar : d.retomarSolo());

  const lista = (): CierreVisto[] => {
    const ahora = d.ahora();
    return [...registros.values()].map(({ ventanas, pendientes, veces, aMano, parado, ...r }) => ({ ...r, retomar: sigueSolo({ ...r, aMano, parado }), ...(pendientes ? { sinContestar: true } : {}), fase: fase(r, ahora) }));
  };
  function guardar() {
    d.guardar(JSON.stringify({ version: VERSION_CIERRE_CHATS, chats: [...registros.values()] }, null, 2) + "\n");
    d.avisar(lista());
  }

  function soltarReloj(sid: string) {
    const h = relojes.get(sid);
    if (h !== undefined) d.cancelar(h);
    relojes.delete(sid);
  }

  const identidadActual = (sid: string): IdentidadChat => ({ modelo: d.modeloDe(sid), cuenta: d.cuentaDe?.(sid) ?? "claude" });
  const rigeAlChat = (r: Pick<CierreChat, "proveedor" | "cuenta">, { modelo, cuenta }: IdentidadChat): boolean =>
    suscripcionDeModelo(modelo) === r.proveedor && (r.proveedor !== "claude" || cuenta === undefined || cuenta === r.cuenta);

  const ventanaDe = ({ ventana, grupo, restante, vuelve, desde }: VentanaCerrada): VentanaCerrada => ({ ventana, grupo, restante, vuelve, desde });
  const ventanasDe = (r: CierreChat): VentanaCerrada[] => r.ventanas ?? [ventanaDe(r)];

  function conVentanas(r: CierreChat, ventanas: VentanaCerrada[], esperaTodas = false): CierreChat {
    const horas = ventanas.flatMap((v) => v.vuelve === null ? [] : [v.vuelve]);
    const vuelve = horas.length === 0 || (esperaTodas && horas.length !== ventanas.length) ? null : Math.max(...horas);
    return {
      ...r,
      ventanas,
      ventana: ventanas[ventanas.length - 1].ventana,
      restante: Math.min(...ventanas.map((v) => v.restante)),
      desde: Math.min(...ventanas.map((v) => v.desde)),
      vuelve,
    };
  }

  /** Sin modelo, todavía no se sabe si el cierre sigue rigiendo. */
  function vigente(r: CierreChat, identidad: IdentidadChat): CierreChat | null {
    const { modelo } = identidad;
    if (!modelo) return r;
    if (!rigeAlChat(r, identidad)) return null;
    const ventanas = ventanasDe(r);
    const aplican = ventanas.filter((v) => entradaRigeAModelo({ proveedor: r.proveedor, grupo: v.grupo }, modelo));
    if (aplican.length === ventanas.length) return r;
    return aplican.length ? conVentanas(r, aplican, r.vuelve === null) : null;
  }

  function actualizar(r: CierreChat, nuevo: CierreChat | null): boolean {
    if (r === nuevo) return false;
    if (nuevo) registros.set(r.sid, nuevo);
    else {
      soltarReloj(r.sid);
      registros.delete(r.sid);
    }
    return true;
  }

  /** ¿Toca retomar a este chat ahora? */
  const debeRetomar = (r: CierreChat, ahora: number): boolean => sigueSolo(r) && !r.retomado && !r.duenoEscribio && !r.agotado && r.vuelve !== null && ahora >= r.vuelve + MARGEN_RETOMAR_S;

  /** Un «Volvió el cupo» que ya se mandó a la cola, ¿todavía corresponde? */
  const corresponde = (r: CierreChat | undefined, identidad: IdentidadChat): boolean => !!r && r.retomado && sigueSolo(r) && !r.duenoEscribio && vigente(r, identidad) === r;

  function retomar(r: CierreChat) {
    const { sid } = r;
    const comprobar = (identidad: IdentidadChat) => {
      if (registros.get(sid) !== r || !identidad.modelo) return;
      const ref = vigente(r, identidad);
      if (ref && debeRetomar(ref, d.ahora())) {
        // La marca va antes que el registro: uno «retomado» en disco con la marca sin confirmar es uno que se cortó a la mitad (`arrancar`).
        const toma = d.toma?.tomar(sid, ref.desde) ?? "mia";
        if (toma === "espera") {
          if (actualizar(r, ref)) guardar();
          ponerReloj(sid, REMIRAR_MS);
          return;
        }
        const retomado = { ...ref, estado: "cerrado" as const, retomado: true, veces: (ref.veces ?? 0) + 1 };
        actualizar(r, retomado);
        guardar();
        // Otra Trama con el mismo estado ya lo mandó: acá sólo queda la tarjeta.
        if (toma === "hecha") return;
        const texto = ref.pendientes ? textoPendiente(ref.pendientes, ref.sinResumen ? null : ref.relevo) : textoRetomar(ref.relevo);
        d.encolar(sid, texto, (actual) => registros.get(sid)?.desde === retomado.desde && corresponde(registros.get(sid), actual), () => d.toma?.confirmar(sid, retomado.desde));
      } else if (actualizar(r, ref)) {
        guardar();
        armar(sid);
      }
    };
    if (!d.identidadAlRetomar) return comprobar(identidadActual(sid));
    if (retomadasPendientes.has(r)) return;
    retomadasPendientes.add(r);
    void d.identidadAlRetomar(sid).then((identidad) => {
      if (retomadasPendientes.delete(r)) comprobar(identidad);
    }, () => retomadasPendientes.delete(r));
  }

  function ponerReloj(sid: string, ms: number) {
    soltarReloj(sid);
    const reloj = d.poner(ms, () => {
      if (relojes.get(sid) !== reloj) return;
      relojes.delete(sid);
      // Todavía no es la hora: se vuelve a armar con lo que falte, salvo que el cupo haya vuelto antes.
      if (!mirarVuelta([sid])) armar(sid);
    });
    relojes.set(sid, reloj);
  }

  /** Deja puesto el reloj que retoma a este chat (uno por chat); si la hora ya pasó, retoma en el acto. */
  function armar(sid: string) {
    soltarReloj(sid);
    const r = registros.get(sid);
    if (!r || r.retomado || !sigueSolo(r) || r.duenoEscribio || r.agotado || r.vuelve === null) return;
    const falta = (r.vuelve + MARGEN_RETOMAR_S - d.ahora()) * 1000;
    if (falta <= 0) return retomar(r);
    ponerReloj(sid, Math.min(falta, MAX_ESPERA_MS));
  }

  /**
   * El cupo pudo volver antes de la hora (un reset de límite) sin que ninguna entrada lo avise: un chat cortado de golpe no tiene ninguna. Con lugar en
   * todo lo que lo cerró pasa a «Volvió el cupo» y sigue como a su hora. Se mira en cada tramo del reloj y con cada lectura del uso.
   */
  function mirarVuelta(sids: Iterable<string> = [...registros.keys()]): boolean {
    const ahora = d.ahora();
    const tocados: string[] = [];
    for (const sid of sids) {
      const r = registros.get(sid);
      if (!r || r.retomado || r.proveedor !== "claude" || r.vuelve === null || r.vuelve <= ahora) continue;
      const ventanas = ventanasDe(r).filter((v) => v.vuelve === null || v.vuelve > ahora);
      if (!d.volvio?.(r, d.modeloDe(sid), ventanas)) continue;
      if (r.duenoEscribio) actualizar(r, null);
      else registros.set(sid, { ...r, vuelve: ahora, ventanas: ventanasDe(r).map((v) => ({ ...v, vuelve: Math.min(v.vuelve ?? ahora, ahora) })) });
      tocados.push(sid);
    }
    if (!tocados.length) return false;
    guardar();
    for (const sid of tocados) armar(sid);
    return true;
  }

  /** Se disparó una entrada: los chats de esa suscripción que están trabajando cierran. Devuelve cuáles. */
  function alCierre(e: EntradaCierre): string[] {
    const tocados: string[] = [];
    const agotados: string[] = [];
    for (const sid of d.trabajando()) {
      if (deOtraMaquina(sid)) continue;
      const identidad = identidadActual(sid);
      if (!rigeAlChat(e, identidad)) continue;
      // El límite propio de un modelo (Fable) sólo cierra a los chats de ese modelo.
      if (!entradaRigeAModelo(e, identidad.modelo)) continue;
      const previo = registros.get(sid);
      const mismoCierre = previo?.proveedor === e.proveedor && previo.cuenta === e.cuenta ? vigente(previo, identidad) : null;
      const antes = mismoCierre && !mismoCierre.retomado && (mismoCierre.vuelve === null || mismoCierre.vuelve > d.ahora()) ? mismoCierre : null;
      const otras = antes ? ventanasDe(antes) : [];
      const veces = mismoCierre?.veces ?? 0;
      const agotado = veces >= MAX_RETOMAS;
      if (agotado && !mismoCierre?.agotado) agotados.push(sid);
      registros.set(sid, conVentanas({
        sid,
        proveedor: e.proveedor,
        cuenta: e.cuenta,
        ventana: e.ventana,
        restante: e.restante,
        vuelve: e.vuelve,
        desde: e.desde,
        estado: antes?.estado ?? "cerrando",
        retomar: antes?.retomar ?? d.retomarSolo(),
        aMano: antes?.aMano ?? false,
        ...(antes?.parado ? { parado: true } : {}),
        relevo: d.relevo(sid),
        duenoEscribio: antes?.duenoEscribio ?? false,
        retomado: false,
        ...(antes?.pendientes ? { pendientes: antes.pendientes } : {}),
        ...(veces ? { veces } : {}),
        ...(agotado ? { agotado: true } : {}),
      }, [...otras, ventanaDe(e)]));
      tocados.push(sid);
      d.avisoChat(sid, e);
    }
    if (tocados.length) {
      guardar();
      for (const sid of tocados) armar(sid);
      for (const sid of agotados) d.avisoAgotado?.(sid);
    }
    return tocados;
  }

  /**
   * El límite rechazó un turno de este chat, estuviera o no cerrando: queda anotado con lo que no llegó a contestar. Lo de antes se junta (otro aviso, o
   * un mensaje de la persona, que también rebotó). Sin hora de vuelta no se puede retomar y queda como está.
   */
  function alRechazo(sid: string, x: Rechazo): void {
    if (deOtraMaquina(sid)) return;
    const identidad = identidadActual(sid);
    if (x.vuelve === null || suscripcionDeModelo(identidad.modelo) !== "claude") return;
    const ahora = d.ahora();
    const previo = registros.get(sid);
    const mismo = previo && rigeAlChat(previo, identidad) ? previo : null;
    const sigue = mismo && !mismo.retomado ? mismo : null;
    const veces = mismo?.veces ?? 0;
    const agotado = veces >= MAX_RETOMAS;
    // Lo que se le reenvió al volver el cupo ya está en la lista: no se mete un reenvío adentro de otro.
    const nuevos = x.pendientes.filter((p) => p.trim() && !p.trimStart().startsWith(MARCA_VOLVIO_CUPO)).map(recortar);
    const pendientes = [...new Set([...(mismo?.pendientes ?? []), ...nuevos])].slice(-MAX_PENDIENTES);
    const ventana: VentanaCerrada = {
      ventana: x.ventana,
      ...(x.grupo ? { grupo: x.grupo } : {}),
      restante: 0,
      vuelve: x.vuelve > ahora ? x.vuelve : ahora + REINTENTO_S,
      desde: ahora,
    };
    // El rechazo dice qué ventana cortó: reemplaza a la misma que ya estaba; otra que sigue baja se conserva.
    const otras = (sigue ? ventanasDe(sigue) : []).filter((v) => (v.ventana !== x.ventana || v.grupo !== x.grupo) && v.vuelve !== null && v.vuelve > ahora);
    registros.set(sid, conVentanas({
      sid,
      proveedor: "claude",
      cuenta: identidad.cuenta ?? "claude",
      ventana: x.ventana,
      restante: 0,
      vuelve: ventana.vuelve,
      desde: ahora,
      estado: "cerrado",
      retomar: mismo?.retomar ?? d.retomarSolo(),
      aMano: mismo?.aMano ?? false,
      ...(mismo?.parado ? { parado: true } : {}),
      relevo: d.relevo(sid),
      duenoEscribio: false,
      retomado: false,
      pendientes,
      ...(mismo && !mismo.sinResumen ? {} : { sinResumen: true }),
      ...(veces ? { veces } : {}),
      ...(agotado ? { agotado: true } : {}),
    }, [...otras, ventana]));
    guardar();
    armar(sid);
    if (agotado && !mismo?.agotado) d.avisoAgotado?.(sid);
  }

  /**
   * Terminó bien un turno: lo que había quedado sin contestar ya está, y la cuenta de veces empieza de nuevo. Salvo que el chat esté cerrando o cerrado:
   * ése es el turno del cierre ordenado, y seguir y volver a cerrar en cada ventana también es insistir.
   */
  function turnoBien(sid: string): void {
    const r = registros.get(sid);
    // El cupo ya volvió y el chat no está cerrando (ni cerrado con el turno del cierre): la cuenta de veces también se borra.
    const cuentaVencida = !!r && r.vuelve !== null && r.vuelve <= d.ahora() && r.estado !== "cerrando" && (!!r.veces || !!r.agotado);
    if (!r || (!r.pendientes && !cuentaVencida && (!r.retomado || (!r.veces && !r.agotado)))) return;
    // Entró sólo por el rechazo y ya contestó: no hay nada cerrado que mostrar.
    if (r.sinResumen && !r.retomado) actualizar(r, null);
    else {
      const { pendientes, veces, agotado, ...resto } = r;
      const cuenta = r.retomado || cuentaVencida ? {} : { ...(veces ? { veces } : {}), ...(agotado ? { agotado } : {}) };
      registros.set(sid, { ...resto, ...cuenta });
    }
    guardar();
    armar(sid);
  }

  /**
   * Volvió el cupo de una ventana (a su hora o con un reinicio antes de tiempo). Si otra ventana de esa cuenta sigue baja, el chat sigue cerrado hasta
   * esa. Si no, la tarjeta pasa a «Volvió el cupo»; y si la persona ya siguió escribiendo en ese chat, no queda nada que avisar y se va.
   */
  function alVolvio(e: EntradaCierre, vigentes: readonly EntradaCierre[]): void {
    const ahora = d.ahora();
    const mismaCuenta = vigentes.filter((v) => v.proveedor === e.proveedor && v.cuenta === e.cuenta);
    const tocados = new Set<string>();
    for (const [sid, previo] of registros) {
      if (previo.proveedor !== e.proveedor || previo.cuenta !== e.cuenta) continue;
      const identidad = identidadActual(sid);
      const r = vigente(previo, identidad);
      if (actualizar(previo, r)) tocados.add(sid);
      if (!r || r.retomado) continue;
      // Un chat de otro modelo no estaba cerrado por el límite propio de éste, ni lo retiene el de otro.
      const aplica = (v: EntradaCierre): boolean => identidad.modelo
        ? entradaRigeAModelo(v, identidad.modelo)
        : v.proveedor !== "claude" || !v.grupo || ventanasDe(r).some((anterior) => anterior.grupo === v.grupo);
      if (!aplica(e)) continue;
      const siguen = mismaCuenta.filter(aplica);
      tocados.add(sid);
      if (siguen.length) {
        registros.set(sid, conVentanas(r, siguen.map(ventanaDe), true));
      } else if (r.duenoEscribio) {
        actualizar(r, null);
      } else {
        const vuelve = Math.min(r.vuelve ?? ahora, ahora);
        const ventanas = r.ventanas?.map((v) => ({ ...v, vuelve: Math.min(v.vuelve ?? ahora, ahora) }));
        registros.set(sid, { ...r, vuelve, ventanas });
      }
    }
    if (!tocados.size) return;
    guardar();
    for (const sid of tocados) armar(sid);
  }

  /** Cambió el estado de los chats: se comprueba el cupo y si terminó el turno. */
  function revisar(): void {
    const activos = new Set(d.trabajando());
    const armarDeNuevo: string[] = [];
    let cambio = false;
    for (const [sid, previo] of registros) {
      const identidad = identidadActual(sid);
      const r = vigente(previo, identidad);
      const ref = r?.estado === "cerrando" && !activos.has(sid) ? { ...r, estado: "cerrado" as const } : r;
      if (actualizar(previo, ref)) cambio = true;
      if (ref && (r !== previo || (!relojes.has(sid) && identidad.modelo && debeRetomar(ref, d.ahora())))) armarDeNuevo.push(sid);
    }
    if (cambio) guardar();
    for (const sid of armarDeNuevo) armar(sid);
  }

  /** La selección de la caja puede cambiar antes de que el proceso viejo se relance. */
  function revisarIdentidad(sid: string, identidad: IdentidadChat): void {
    const r = registros.get(sid);
    if (r && actualizar(r, vigente(r, identidad))) {
      guardar();
      armar(sid);
    }
  }

  /** La persona escribió en este chat: si cerró por cupo, ya no se retoma solo; si el cupo ya volvió, la tarjeta no tiene más nada que decir y se va. */
  function duenoEscribio(sid: string): void {
    const r = registros.get(sid);
    if (!r) return;
    if (r.retomado || r.agotado || (r.vuelve !== null && r.vuelve <= d.ahora())) {
      soltarReloj(sid);
      registros.delete(sid);
      guardar();
      return;
    }
    // Ya había escrito: sólo queda por levantar lo que Parar o la cuenta dejaron después.
    if (r.duenoEscribio && !r.parado && !r.veces) return;
    // Volvió a meterse: lo que hubiera parado o contado antes no le pesa a lo que pida ahora.
    const { veces, parado, ...resto } = r;
    registros.set(sid, { ...resto, duenoEscribio: true });
    soltarReloj(sid);
    guardar();
  }

  /**
   * ¿El «Volvió el cupo» que está en la cola de este chat todavía corresponde? Se pregunta al salir: mientras el chat estaba ocupado la persona pudo escribir,
   * apagar «Seguir solo», cambiar de suscripción o cerrar el chat, o el límite pudo cortarlo otra vez. Vale también para uno encolado antes de reabrir Trama.
   */
  function vale(sid: string): boolean {
    const r = registros.get(sid);
    // Trama se cerró con el mensaje ya en la cola del disco y el registro sin guardar: la marca confirmada dice que es el de este corte.
    const salio = r && !r.retomado && !r.agotado && d.toma?.estado(sid, r.desde) === "hecha" ? { ...r, retomado: true } : r;
    const vale = corresponde(salio, identidadActual(sid));
    // Se descartó porque Ajustes o Parar lo frenaron: no quedó retomado. Como corte nuevo (otro `desde`, otra marca de toma) sale al volver a prenderlo.
    if (!vale && r?.retomado && !r.agotado && !sigueSolo(r) && registros.get(sid) === r) {
      registros.set(sid, { ...r, retomado: false, desde: d.ahora(), veces: Math.max(0, (r.veces ?? 1) - 1) });
      guardar();
    }
    return vale;
  }

  /** Al leer la cola del disco: el «Volvió el cupo» de este chat está ahí. Si Trama se cerró justo antes de confirmarlo, se confirma ahora. */
  function yaEnCola(sid: string): void {
    const r = registros.get(sid);
    if (r && d.toma?.estado(sid, r.desde) === "espera") d.toma.confirmar(sid, r.desde);
  }

  /** La persona tocó Parar: un chat que está cerrando (o espera el cupo, o tiene el «Volvió el cupo» en la cola) no sigue solo. */
  function paro(sid: string): void {
    const r = registros.get(sid);
    if (!r || r.parado) return;
    registros.set(sid, { ...r, parado: true });
    soltarReloj(sid);
    guardar();
  }

  /** Cambió «Retomar solo» en Ajustes: los chats que esperan sin interruptor propio se frenan o se arman, y la tarjeta lo muestra. */
  function ajustesCambiaron(): void {
    if (!registros.size) return;
    d.avisar(lista());
    for (const sid of [...registros.keys()]) armar(sid);
  }

  /** La persona cerró o borró el chat: no hay nada que retomar. */
  function olvidar(sid: string): void {
    if (!registros.has(sid)) return;
    soltarReloj(sid);
    registros.delete(sid);
    guardar();
  }

  /** El interruptor de la tarjeta. */
  function ponerRetomar(sid: string, on: boolean): void {
    const r = registros.get(sid);
    if (!r) return;
    const { parado, ...resto } = r;
    registros.set(sid, { ...resto, retomar: on, aMano: true });
    guardar();
    armar(sid);
  }

  /** Al abrir Trama: limpia lo viejo, arma un reloj por chat y retoma lo que ya pasó de hora (la PC estaba apagada). */
  function arrancar(identidadDe = identidadActual): void {
    const ahora = d.ahora();
    let cambio = false;
    for (const [sid, previo] of registros) {
      let r = vigente(previo, identidadDe(sid));
      if (actualizar(previo, r)) cambio = true;
      if (!r) continue;
      // Trama se cerró entre anotarlo como retomado y dejar el mensaje en la cola: no salió, y se retoma ahora.
      if (r.retomado && d.toma?.estado(sid, r.desde) === "espera") {
        r = { ...r, retomado: false, veces: Math.max(0, (r.veces ?? 1) - 1) };
        registros.set(sid, r);
        cambio = true;
      }
      // Lo que quedó «cerrando» de la vez anterior no tiene turno: terminó con la app.
      if (r.estado === "cerrando") {
        registros.set(sid, { ...r, estado: "cerrado" });
        cambio = true;
      }
      // El cupo volvió y la persona ya había seguido en ese chat: no queda nada que avisar.
      const yaSiguio = r.duenoEscribio && r.vuelve !== null && r.vuelve <= ahora;
      if (yaSiguio || (r.vuelve !== null && ahora > r.vuelve + LIMPIAR_DESPUES_S && (r.retomado || !sigueSolo(r) || r.duenoEscribio || r.agotado))) {
        actualizar(r, null);
        cambio = true;
      }
    }
    if (cambio) guardar();
    for (const sid of [...registros.keys()]) armar(sid);
  }

  function parar(): void {
    for (const sid of [...relojes.keys()]) soltarReloj(sid);
    retomadasPendientes.clear();
  }

  return { lista, mirarVuelta, alCierre, alRechazo, turnoBien, alVolvio, revisar, revisarIdentidad, duenoEscribio, vale, yaEnCola, paro, ajustesCambiaron, olvidar, ponerRetomar, arrancar, parar, de: (sid: string) => lista().find((r) => r.sid === sid) ?? null };
}

export type CierreChats = ReturnType<typeof crearCierreChats>;
