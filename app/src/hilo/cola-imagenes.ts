// La cola de imágenes pedidas por red: dos a la vez, lo que se ve primero y las animaciones al final. Lo que salió de pantalla
// antes de empezar se saca. Sin DOM ni React: lo prueba tests/imagen-cola.test.ts.

/** En qué turno va (menor, antes). Se pregunta al elegir el próximo: lo que se ve cambia mientras espera. */
export const TURNO = { visible: 0, cerca: 1, animacion: 2 } as const;

export type PedidoEnCola = {
  /** Sin él, va como lo visible. */
  turno?: () => number;
  /** Quien pidió ya no la quiere (salió de pantalla): si no empezó y nadie más la espera, no se pide. */
  señal?: AbortSignal;
};

type Trabajo = {
  correr: () => Promise<unknown>;
  interesados: Set<() => number>;
  empezado: boolean;
  promesa: Promise<unknown>;
  resolver: (x: unknown) => void;
  rechazar: (e: unknown) => void;
};

/** `plazoMs`: lo que tarda de más en contestar deja su lugar a la siguiente (un pedido colgado no frena al resto). */
export function crearColaImagenes(aLaVez = 2, plazoMs = 45_000) {
  const trabajos = new Map<string, Trabajo>();
  let corriendo = 0;
  let porElegir = false;

  // En otra vuelta: lo que se pide en el mismo repintado se ordena junto.
  function avanzar(): void {
    if (porElegir) return;
    porElegir = true;
    queueMicrotask(() => {
      porElegir = false;
      while (corriendo < aLaVez) {
        let elegida: [string, Trabajo] | null = null;
        let mejor = Infinity;
        for (const par of trabajos) {
          if (par[1].empezado) continue;
          const turno = Math.min(...[...par[1].interesados].map((f) => f()));
          if (turno < mejor) (elegida = par), (mejor = turno);
        }
        if (!elegida) return;
        correr(...elegida);
      }
    });
  }

  function correr(clave: string, t: Trabajo): void {
    t.empezado = true;
    corriendo++;
    let ocupa = true;
    const soltar = () => {
      if (!ocupa) return;
      ocupa = false;
      corriendo--;
      avanzar();
    };
    const plazo = setTimeout(soltar, plazoMs);
    const listo = () => {
      clearTimeout(plazo);
      trabajos.delete(clave);
      soltar();
    };
    void Promise.resolve()
      .then(t.correr)
      .then(
        (x) => (listo(), t.resolver(x)),
        (e) => (listo(), t.rechazar(e)),
      );
  }

  /** `undefined` si se sacó sin pedirse. Dos con la misma `clave` comparten el pedido. */
  function pedir<T>(clave: string, correrlo: () => Promise<T>, { turno = () => TURNO.visible, señal }: PedidoEnCola = {}): Promise<T | undefined> {
    if (señal?.aborted) return Promise.resolve(undefined);
    let t = trabajos.get(clave);
    if (!t) {
      let resolver!: Trabajo["resolver"];
      let rechazar!: Trabajo["rechazar"];
      const promesa = new Promise<unknown>((si, no) => ((resolver = si), (rechazar = no)));
      t = { correr: correrlo, interesados: new Set(), empezado: false, promesa, resolver, rechazar };
      trabajos.set(clave, t);
    }
    const trabajo = t;
    // Una función propia: dos que piden igual cuentan por separado.
    const interes = () => turno();
    trabajo.interesados.add(interes);
    señal?.addEventListener(
      "abort",
      () => {
        trabajo.interesados.delete(interes);
        if (trabajo.empezado || trabajo.interesados.size || trabajos.get(clave) !== trabajo) return;
        trabajos.delete(clave);
        trabajo.resolver(undefined);
      },
      { once: true },
    );
    avanzar();
    return trabajo.promesa as Promise<T | undefined>;
  }

  return { pedir, esperando: () => [...trabajos.values()].filter((t) => !t.empezado).length, corriendo: () => corriendo };
}
