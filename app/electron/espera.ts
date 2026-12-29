// "Te espera": por qué está quieto cada líder. Si hay un permiso o una pregunta con botones sin contestar es `pide`; al
// terminar un turno se clasifica UNA vez con lo que ya existe (sin ningún modelo): `pregunta`, `corto` o `listo`, y aparte
// si sigue solo. Sin Electron ni reloj: se deriva de lo que ya llega (`ocupado` y `pide` de cada lista de líderes).
// Abrir la conversación apaga sólo `listo`; lo demás sigue hasta que el dueño contesta o escribe, o el chat vuelve a trabajar.
// Lo usa nucleo.ts sobre cada lectura del statusline; lo prueba tests/espera.test.ts.
import { fondoAbierto, pideRespuesta, proximaHora, type MensajeFondo, type MotivoEspera, type SigueSolo } from "./sin-contestar.ts";

export type { MotivoEspera, SigueSolo };
/** Por qué espera y desde cuándo (epoch ms): la misma forma que `EsperaLider` de src/datos/contrato.ts. */
export type EsperaLider = { motivo: MotivoEspera; desde: number };
export type Clasificacion = { motivo: MotivoEspera; sigueSolo?: SigueSolo };

/** Lo que hace falta para clasificar un turno terminado; todo sale de lo que el motor ya tiene. */
export type DatosFin = {
  mensajes: readonly MensajeFondo[];
  /** El error con que terminó el turno (`fin`); `null` si terminó bien, lo paró el dueño o no se sabe. */
  errorFin: string | null;
  /** Quedó una pregunta con botones sin contestar. */
  preguntaAbierta: boolean;
  conProceso: boolean;
  subagentes: boolean;
  /** Cuándo (epoch ms) va a retomar solo el cierre por cupo; `null` si no va a hacerlo. */
  retomaCupo: number | null;
  ahora: number;
};

export function clasificarFin(d: DatosFin): Clasificacion {
  let sigueSolo: SigueSolo | undefined;
  if (d.retomaCupo !== null && d.retomaCupo > d.ahora) sigueSolo = { que: "hora", cuando: d.retomaCupo };
  else if (d.conProceso && (d.subagentes || fondoAbierto(d.mensajes))) sigueSolo = { que: "fondo" };
  else if (d.conProceso) {
    const cuando = proximaHora(d.mensajes, d.ahora);
    if (cuando !== null) sigueSolo = { que: "hora", cuando };
  }
  const ultimo = d.mensajes.findLast((m) => m.rol === "assistant" && (m.texto?.trim() || m.error != null));
  const fallo = d.errorFin !== null || (ultimo?.error != null);
  // Lo que cortó el cupo y va a retomar solo no espera al dueño.
  const motivo: MotivoEspera = d.preguntaAbierta
    ? "pide"
    : fallo
      ? sigueSolo?.que === "hora" && d.retomaCupo !== null ? "listo" : "corto"
      : ultimo?.texto && pideRespuesta(ultimo.texto) ? "pregunta" : "listo";
  return { motivo, ...(sigueSolo ? { sigueSolo } : {}) };
}

/** El chat terminó TODO: nada que contestar, ningún worker vivo (`null`: no se sabe), no retoma solo y nada en cola. */
export function terminoTodo(x: { espera?: EsperaLider; sigueSolo?: SigueSolo; workers: number | null; cola: number }): boolean {
  return x.espera?.motivo === "listo" && x.workers === 0 && !x.sigueSolo && x.cola === 0;
}

type Visto = { vivo: boolean; ocupado: boolean; pide?: boolean };
type Estado = {
  /** Estaba respondiendo la última vez que se lo vio. */
  ocupado: boolean;
  /** Tenía algo sin contestar la última vez que se lo vio. */
  pide: boolean;
  /** El dueño ya contestó o escribió sobre el pedido que sigue pendiente: no vuelve a esperar hasta que llegue otro. */
  contestadoPide: boolean;
  /** Abrió el chat mientras se clasificaba: un `listo` que llegue ya está visto. */
  abierto: boolean;
  /** Cambia con cada turno: una clasificación que llega tarde se descarta. */
  vez: number;
  espera: EsperaLider | null;
  sigueSolo: SigueSolo | null;
};

export function crearEspera(
  ahora: () => number = Date.now,
  o: {
    /** Lee el último mensaje y lo demás de un líder; se llama una sola vez por turno terminado. Sin ella, todo es `listo`. */
    clasificar?: (sid: string) => Promise<Clasificacion>;
    /** Llegó una clasificación: hay que volver a publicar la lista. */
    alCambiar?: () => void;
  } = {},
) {
  const estados = new Map<string, Estado>();
  /** Lo recuperado al arrancar, hasta que el líder aparezca vivo. */
  const recuperadas = new Map<string, EsperaLider>();
  /** Los que ya trabajaron o a los que ya se les escribió: lo recuperado de ellos está viejo. */
  const tocados = new Set<string>();

  const nuevo = (ocupado: boolean): Estado => ({ ocupado, pide: false, contestadoPide: false, abierto: false, vez: 0, espera: null, sigueSolo: null });
  function tocar(sid: string) {
    tocados.add(sid);
    recuperadas.delete(sid);
  }
  /** Pone en el líder de la lectura lo que se sabe de él; una hora ya pasada no se manda. */
  function anotar(l: { espera?: EsperaLider; sigueSolo?: SigueSolo }, e: Estado) {
    if (e.espera) l.espera = e.espera;
    else if (l.espera) delete l.espera;
    const s = e.sigueSolo;
    if (s && (s.cuando === undefined || s.cuando > ahora())) l.sigueSolo = s;
    else if (l.sigueSolo) delete l.sigueSolo;
  }
  /** Deja atrás lo del turno anterior. */
  function limpiar(e: Estado) {
    e.vez++;
    e.espera = null;
    e.sigueSolo = null;
    e.abierto = false;
  }

  function terminar(sid: string, e: Estado) {
    const vez = ++e.vez;
    const desde = e.espera?.desde ?? ahora();
    e.abierto = false;
    const poner = (c: Clasificacion) => {
      e.sigueSolo = c.sigueSolo ?? null;
      // La hora es la de antes si ya esperaba: una sola notificación por turno.
      e.espera = c.motivo === "listo" && e.abierto ? null : { motivo: c.motivo, desde };
    };
    if (!o.clasificar) return poner({ motivo: "listo" });
    const llego = (c: Clasificacion) => {
      if (estados.get(sid) !== e || e.vez !== vez) return;
      poner(c);
      o.alCambiar?.();
    };
    // Ante la duda, pregunta: peor es callar algo que necesita.
    void o.clasificar(sid).then(llego, () => llego({ motivo: "pregunta" }));
  }

  return {
    /**
     * Anota `espera` y `sigueSolo` en cada líder de la lista y olvida a los que ya no están. `conCola`: los que tienen algo
     * en cola, que sale solo al terminar el turno: no esperan. Un líder visto por primera vez no espera (salvo lo recuperado).
     */
    aplicar<L extends { id: string } & Visto & { espera?: EsperaLider; sigueSolo?: SigueSolo }>(lideres: L[], conCola: ReadonlySet<string> = new Set(), quietas: ReadonlySet<string> = new Set()): void {
      const vistos = new Set<string>();
      for (const l of lideres) {
        vistos.add(l.id);
        const antes = estados.get(l.id);
        // Se está compactando quieto (compacta-quieto.ts): no es un turno que la persona tenga que mirar. Queda como estaba.
        if (antes && quietas.has(l.id) && l.vivo) {
          anotar(l, antes);
          continue;
        }
        const pide = l.vivo && l.pide === true;
        const e = antes ?? nuevo(false);
        if (!antes) estados.set(l.id, e);
        if (l.ocupado && !e.ocupado) tocar(l.id);
        if (!l.vivo) {
          limpiar(e);
        } else if (pide) {
          if (!e.pide) e.contestadoPide = false;
          // Terminó el turno con una pregunta todavía abierta (se le escribió otra cosa): vuelve a esperar.
          else if (e.ocupado && !l.ocupado && !conCola.has(l.id)) e.contestadoPide = false;
          const desde = e.espera?.desde;
          const era = e.espera?.motivo;
          if (era !== "pide" || e.contestadoPide) limpiar(e);
          if (!e.contestadoPide && era !== "pide") e.espera = { motivo: "pide", desde: desde ?? ahora() };
        } else if (l.ocupado) {
          // Trabaja otra vez (le escribieron, salió la cola, contestó el pedido): ya no espera.
          limpiar(e);
        } else if (e.ocupado || (e.pide && !e.contestadoPide)) {
          // Terminó su turno (o quedó sin el pedido que tenía): se clasifica, salvo que lo siga la cola.
          if (conCola.has(l.id)) limpiar(e);
          else terminar(l.id, e);
        }
        const vieja = recuperadas.size ? recuperadas.get(l.id) : undefined;
        if (vieja && l.vivo && !l.ocupado && !pide && !conCola.has(l.id)) {
          e.espera = vieja;
          recuperadas.delete(l.id);
        }
        if (!pide) e.contestadoPide = false;
        e.ocupado = l.ocupado;
        e.pide = pide;
        anotar(l, e);
      }
      for (const sid of estados.keys()) if (!vistos.has(sid)) estados.delete(sid);
    },
    /**
     * El tablero cambió: los turnos terminados se vuelven a mirar, sin apagar nada mientras tanto. Sólo cambia entre esperar por una
     * pregunta abierta (`pide`) y lo demás; lo que la persona ya contestó no vuelve.
     */
    revisar(): void {
      for (const [sid, e] of estados) {
        const antes = e.espera;
        if (!o.clasificar || !antes || e.pide || e.ocupado) continue;
        const vez = e.vez;
        void o.clasificar(sid).then((c) => {
          if (estados.get(sid) !== e || e.vez !== vez || e.espera !== antes || (antes.motivo === "pide") === (c.motivo === "pide")) return;
          e.espera = c.motivo === "listo" && e.abierto ? null : { motivo: c.motivo, desde: antes.desde };
          if (c.sigueSolo) e.sigueSolo = c.sigueSolo;
          o.alCambiar?.();
        }, () => {});
      }
    },
    /** El dueño abrió esa conversación: se apaga `listo` y nada más. `true` si había algo que apagar. */
    visto(sid: string): boolean {
      const e = estados.get(sid);
      if (!e) return false;
      e.abierto = true;
      if (e.espera?.motivo !== "listo") return false;
      e.espera = null;
      return true;
    },
    /** El dueño contestó o escribió: ya no espera nada. `true` si había algo que apagar. */
    contestado(sid: string): boolean {
      tocar(sid);
      const e = estados.get(sid);
      if (!e) return false;
      const habia = e.espera !== null || e.sigueSolo !== null;
      limpiar(e);
      if (e.pide) e.contestadoPide = true;
      return habia;
    },
    /**
     * Lo que se sabe de un chat de antes de reiniciar. `listo` no se recupera, ni lo de uno que ya trabajó o al que ya se le
     * escribió. `true` si quedó anotado.
     */
    recuperar(sid: string, c: Clasificacion, desde: number): boolean {
      if (c.motivo === "listo" || tocados.has(sid) || estados.get(sid)?.espera) return false;
      recuperadas.set(sid, { motivo: c.motivo, desde });
      return true;
    },
    /** Cuántos necesitan al dueño ahora (`listo` no cuenta). */
    cuantos: () => [...estados.values()].filter((e) => e.espera && e.espera.motivo !== "listo").length,
  };
}

export type Espera = ReturnType<typeof crearEspera>;
