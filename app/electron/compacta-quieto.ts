// Compactar un chat quieto justo antes de que venza su caché, para no releerlo entero a la vuelta. La cuenta, la decisión y el reloj; lo de
// afuera (el líder, `pa`, los borradores) se inyecta: el cableado está en nucleo.ts y la regla en docs/reglas/lideres.md.
// Lo prueba tests/compacta-quieto.test.ts. Sin Electron, sin disco.
//
// De dónde salen los números (77 chats reales, 170 compactaciones, 23/11 a 22/12/2026, en tokens; pesos por token respecto de uno de entrada:
// escribir en la caché de una hora 2, leer de ella 0,1, salida 5):
//  - compactar con la caché viva cuesta releer el contexto (0,1 × C) y escribir el resumen (16.500 caracteres de mediana, unos 5.000 tokens);
//  - volver en frío reescribe todo menos unas 13.000 de sistema: 133.630 de mediana (83 vueltas); ya compactado, 65.421 (28 vueltas);
//  - lo que pesa el primer pedido después de compactar: 73.054 de mediana (169 veces);
//  - de los chats de 100.000 o más quietos hace 55 minutos, el 62 % volvió después de la hora, el 8 % antes y el 30 % nunca.
// Con eso conviene desde unos 109.000 tokens (90.000 si la persona dijo que se va, que es volver en frío seguro).

const PESO = { escribir: 2, leer: 0.1, salida: 5 } as const;
/** Lo que pesa un chat recién compactado si de éste no se sabe. */
export const DEJA_DEFECTO = 73_000;
/** Un chat ya compactado que volvió a crecer (avisos de workers, sin que nadie escriba) hasta esta vez lo que quedó, se mira de nuevo. */
const CRECIO = 1.5;
const RESUMEN = 5_000;
const SISTEMA = 13_000;
const VUELVE = { frio: 0.62, antes: 0.08 } as const;

/** Cuánto antes del vencimiento se compacta: compactar tarda 1 minuto (96 s el 10 % más lento) y el pedido tiene que salir con la caché viva. */
export const MARGEN_S = 300;
/** Con menos que esto por delante ya no: releer sin caché costaría lo mismo que se quiere evitar. */
export const MINIMO_S = 90;
/** Si la persona dijo que se va, no hace falta esperar a la hora (la PC puede suspenderse): alcanza con este rato quieto. */
export const AUSENTE_S = 300;
/** Sin saber si quedan workers, se vuelve a mirar en este rato. */
export const LUEGO_MS = 60_000;
/** Con la caché corta (5 minutos) no hay margen: sólo la de una hora. */
const TTL_MIN_S = 3_600;

/** Lo que cuesta compactar ahora y lo que se espera ahorrar, en tokens de entrada. `dejo`: lo que dejó la compactación anterior de ese chat. */
export function cuentaCompactar(o: { tokens: number; dejo?: number | null; ausente?: boolean }): { costo: number; ahorro: number } {
  const queda = Math.max(o.dejo ?? DEJA_DEFECTO, SISTEMA);
  const frio = o.ausente ? 1 : VUELVE.frio;
  const antes = o.ausente ? 0 : VUELVE.antes;
  const enFrio = PESO.escribir * (o.tokens - queda);
  // Si vuelve antes de la hora, sin compactar releía barato; compactado, reescribe lo que quedó.
  const siVuelve = PESO.leer * o.tokens - PESO.escribir * (queda - SISTEMA);
  return { costo: Math.round(PESO.leer * o.tokens + PESO.salida * RESUMEN), ahorro: Math.round(frio * enFrio + antes * siVuelve) };
}

/** Lo que hace falta saber de un chat para decidir. Epoch en segundos. */
export type Quieto = {
  /** Es un `claude` oficial de la app con proceso: los demás no tienen una caché que venza, o relanzarlos la perdería. */
  sirve: boolean;
  ocupado: boolean;
  /** Tokens de contexto; `null`: no se sabe, o ya compactó y nadie habló después. */
  tokens: number | null;
  dejo: number | null;
  /** Cuánto dura su caché y cuándo se usó por última vez. */
  ttl: number | null;
  visto: number;
  /** Ya compactó (solo o a mano) y la persona no escribió desde entonces. Sólo frena mientras no haya vuelto a crecer (`CRECIO`). */
  yaCompacto: boolean;
  /** «Me voy a dormir» prendido: hasta cuándo no está. */
  ausenteHasta: number | null;
  /** Hay algo escrito sin mandar. */
  borrador: boolean;
  /** Una pregunta o un permiso sin contestar, o el último mensaje le pide algo a la persona. */
  pregunta: boolean;
  /** Workers vivos; `null`: todavía no se sabe. */
  workers: number | null;
  fondo: boolean;
  cola: boolean;
};

export type PorQueNo = "apagado" | "no-sirve" | "trabajando" | "sin-cache" | "vencida" | "ya-compacto" | "workers" | "fondo" | "cola" | "borrador" | "pregunta" | "chico";
export type Decision = { que: "compactar" } | { que: "esperar"; hasta: number } | { que: "no"; por: PorQueNo };

/** Cuándo toca mirarlo (epoch s); `null` si su caché no es de una hora. */
export function cuandoMirar(q: Pick<Quieto, "ttl" | "visto" | "ausenteHasta">): number | null {
  if (!q.ttl || q.ttl < TTL_MIN_S || q.visto <= 0) return null;
  const vence = q.visto + q.ttl;
  return q.ausenteHasta !== null && q.ausenteHasta > vence ? Math.min(q.visto + AUSENTE_S, vence - MARGEN_S) : vence - MARGEN_S;
}

export function decidirQuieto(q: Quieto, activo: boolean, ahora: number): Decision {
  const no = (por: PorQueNo): Decision => ({ que: "no", por });
  if (!activo) return no("apagado");
  if (!q.sirve) return no("no-sirve");
  if (q.ocupado) return no("trabajando");
  const cuando = cuandoMirar(q);
  if (cuando === null) return no("sin-cache");
  const vence = q.visto + q.ttl!;
  if (vence - ahora < MINIMO_S) return no("vencida");
  if (q.yaCompacto && (q.tokens === null || q.dejo === null || q.tokens < CRECIO * q.dejo)) return no("ya-compacto");
  if (ahora < cuando) return { que: "esperar", hasta: cuando };
  if ((q.workers ?? 0) > 0) return no("workers");
  if (q.fondo) return no("fondo");
  if (q.cola) return no("cola");
  if (q.borrador) return no("borrador");
  if (q.pregunta) return no("pregunta");
  if (q.tokens === null) return no("chico");
  const { costo, ahorro } = cuentaCompactar({ tokens: q.tokens, dejo: q.dejo, ausente: q.ausenteHasta !== null && q.ausenteHasta > vence });
  if (ahorro <= costo) return no("chico");
  return q.workers === null ? { que: "esperar", hasta: ahora + LUEGO_MS / 1000 } : { que: "compactar" };
}

/** Cuánto vale lo que dijo una vista que se fue sin avisar (un celular que se apagó): después ya no frena nada. */
export const ESCRIBIENDO_MS = 24 * 3600_000;

/**
 * En qué chats dijo una vista (el celular, la ventana de otra máquina) que hay algo escrito sin mandar: sus borradores no están en este
 * disco. Por vista: que una vacíe su caja no tapa lo que dejó escrito otra. Las vistas lo repiten mientras siga (src/hilo/escribiendo.ts).
 */
export function crearEscribiendo(ahora: () => number) {
  const chats = new Map<string, Map<string, number>>();
  return {
    anotar(sid: string, vista: string, hay: boolean) {
      const vs = chats.get(sid) ?? new Map<string, number>();
      if (hay) vs.set(vista, ahora());
      else vs.delete(vista);
      if (vs.size) chats.set(sid, vs);
      else chats.delete(sid);
    },
    hay: (sid: string): boolean => [...(chats.get(sid)?.values() ?? [])].some((ts) => ahora() - ts < ESCRIBIENDO_MS),
  };
}

export type DepsQuieto = {
  /** Epoch ms. */
  ahora: () => number;
  poner: (ms: number, f: () => void) => unknown;
  soltar: (reloj: unknown) => void;
  activo: () => boolean;
  /** `null`: ya no es un líder de la app. */
  mirar: (sid: string) => Promise<Quieto | null>;
  compactar: (sid: string) => Promise<void> | void;
  log: (linea: string) => void;
};

/** El reloj de cada chat. Mirar lee el transcript y la lista de `pa`, así que se hace una vez, cerca del vencimiento. */
export function crearCompactaQuieto(d: DepsQuieto) {
  const relojes = new Map<string, unknown>();
  const mirando = new Set<string>();
  function soltar(sid: string) {
    if (relojes.has(sid)) d.soltar(relojes.get(sid));
    relojes.delete(sid);
  }
  function programar(sid: string, q: Pick<Quieto, "ttl" | "visto" | "ausenteHasta">) {
    soltar(sid);
    const cuando = cuandoMirar(q);
    if (cuando !== null) ponerReloj(sid, cuando * 1000 - d.ahora());
  }
  function ponerReloj(sid: string, ms: number) {
    soltar(sid);
    relojes.set(sid, d.poner(Math.max(0, ms), () => {
      relojes.delete(sid);
      void revisar(sid).catch((e) => d.log(`no se pudo mirar ${sid.slice(0, 8)}: ${String((e as Error)?.name ?? "error")}`));
    }));
  }
  async function revisar(sid: string): Promise<Decision | null> {
    if (mirando.has(sid)) return null;
    mirando.add(sid);
    try {
      if (!d.activo()) return { que: "no", por: "apagado" };
      const q = await d.mirar(sid);
      // Se le escribió, o se cerró, mientras se miraba: `soltar` ya no tenía reloj que sacar.
      if (!q) return null;
      const r = decidirQuieto(q, d.activo(), Math.floor(d.ahora() / 1000));
      if (r.que === "esperar") ponerReloj(sid, r.hasta * 1000 - d.ahora());
      else if (r.que === "compactar") {
        d.log(`${sid.slice(0, 8)}: quieto con ${q.tokens} tokens, se compacta antes de que venza la caché`);
        await d.compactar(sid);
      } else d.log(`${sid.slice(0, 8)}: no se compacta quieto (${r.por})`);
      return r;
    } finally {
      mirando.delete(sid);
    }
  }
  return {
    /** Terminó un turno, o cambió hasta cuándo no está la persona. */
    programar,
    /** Empezó un turno, entró un mensaje o se cerró. */
    soltar,
    revisar,
    parar: () => [...relojes.keys()].forEach(soltar),
  };
}
