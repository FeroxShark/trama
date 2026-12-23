// Los workers de `pa` que cortó el límite de Claude y se quedaron sin proceso (la PC se apagó, o el semanal vuelve en días): Trama los sigue cuando
// se renueva el cupo, con `pa --seguir --id` (el tope, la RAM y la reserva los mira `pa` al admitirlos). Los que tienen un `pa` esperando adentro
// siguen solos y acá no se tocan. La cuenta y la hora viven en disco (`<id>.cupo`, cli/pa/espera-cupo.ts): cada lista de `pa --hilos` las trae, así que
// abrir Trama después de la hora también los sigue. Lo de afuera se inyecta; lo prueba tests/retomar-workers.test.ts.
import { MAX_RETOMAS } from "./cli/pa/espera-cupo.ts";

/** Se espera un poco más que la hora dicha: la renovación puede tardar. */
export const MARGEN_S = 60;
/** Si `pa` no lo pudo relanzar, cuánto se espera para probar otra vez (cuenta como una de las veces). */
export const REPROBAR_S = 600;
/** De a tramos, mirando la hora real: el reloj de Node no cuenta el tiempo con la máquina suspendida. */
const MAX_ESPERA_MS = 60_000;

export type FilaEspera = {
  id: string;
  proyecto: string;
  /** Epoch s en que vuelve el cupo; sin esto no espera. */
  espera_cupo?: number | null;
  /** Le queda un `pa` esperando: sigue solo. */
  espera_viva?: boolean;
  /** La corrida que la iba a seguir murió haciendo cola: hay que relanzarla otra vez. */
  espera_cayo?: boolean;
  /** Las veces que siguió solo, contando la que viene. */
  espera_vez?: number;
  /** Lo lanzó un líder de otra máquina: acá no se relanza a su nombre. */
  jefe_maquina?: string | null;
};

export type Deps<F extends FilaEspera> = {
  /** Epoch s. */
  ahora: () => number;
  /** `cierre.retomar_solo` de Ajustes, con lo que valga hoy. */
  retomarSolo: () => boolean;
  /** ¿Una lectura posterior al corte dice que el cupo ya volvió, antes de la hora? (cupo-volvio.ts) */
  volvio: (h: F) => boolean;
  /** Hasta cuándo sigue cerrada la suscripción de ese worker por otra ventana (epoch s), o null. */
  cerradoHasta: (h: F) => number | null;
  /** Se lleva ese corte: true una sola vez por corte, también entre reinicios. */
  tomar: (h: F) => boolean;
  /** `pa --seguir --id`; el código con que salió. */
  relanzar: (h: F) => Promise<number>;
  /** Deja anotada otra hora (una vez más de la cuenta), o que ya no espera (`null`: pasa a ser un fallo y se avisa). */
  posponer: (h: F, vuelve: number | null) => void;
  /** Cambió algo en disco: hay que volver a leer la lista. */
  releer: () => void;
  poner: (ms: number, fn: () => void) => unknown;
  cancelar: (h: unknown) => void;
};

export function crearRetomarWorkers<F extends FilaEspera>(d: Deps<F>) {
  let esperan = new Map<string, F>();
  let reloj: unknown;
  let corriendo: Promise<void> | null = null;
  let parado = false;
  /** Los cortes que ya siguieron en esta sesión, y cuándo: una lista leída justo antes los puede traer todavía en espera. */
  const hechos = new Map<string, number>();
  /** Los que se llevó otro (otra Trama, o ésta antes de cerrarse) y siguen en espera: hasta cuándo se le da tiempo. */
  const ajenos = new Map<string, number>();

  const corte = (h: F) => `${h.id}:${h.espera_vez ?? 1}`;
  const cuando = (h: F) => {
    const cerrado = d.cerradoHasta(h) ?? 0;
    const vuelve = h.espera_cupo! > d.ahora() && d.volvio(h) ? 0 : h.espera_cupo!;
    return Math.max(Math.max(vuelve, cerrado) + MARGEN_S, ajenos.get(corte(h)) ?? 0);
  };
  const otraVez = (h: F) => d.posponer(h, (h.espera_vez ?? 1) < MAX_RETOMAS ? d.ahora() + REPROBAR_S : null);

  function armar() {
    if (reloj !== undefined) d.cancelar(reloj);
    reloj = undefined;
    if (parado || !esperan.size) return;
    const falta = (Math.min(...[...esperan.values()].map(cuando)) - d.ahora()) * 1000;
    reloj = d.poner(Math.min(Math.max(falta, 0), MAX_ESPERA_MS), () => {
      reloj = undefined;
      void tanda();
    });
  }

  async function uno(h: F): Promise<void> {
    // El ajuste se mira a la hora de seguir: apagado mientras esperaba, no sigue.
    if (!d.retomarSolo()) return d.posponer(h, null);
    if (!d.tomar(h)) {
      // Se cerró justo entre tomarlo y relanzarlo: pasado el rato, se prueba como otra vez.
      if (ajenos.has(corte(h))) return otraVez(h);
      return void ajenos.set(corte(h), d.ahora() + REPROBAR_S);
    }
    const rc = await d.relanzar(h).catch(() => 1);
    if (rc === 0) hechos.set(corte(h), d.ahora());
    else otraVez(h);
  }

  /** De a uno: cada `pa` entra a la cola con lo que tomó el anterior ya contado. */
  function tanda(): Promise<void> {
    corriendo ??= (async () => {
      await Promise.resolve(); // sin esto, una tanda vacía termina antes de quedar anotada en `corriendo`
      let hubo = false;
      for (const h of [...esperan.values()]) {
        if (parado || cuando(h) > d.ahora()) continue;
        esperan.delete(h.id);
        hubo = true;
        await uno(h);
      }
      corriendo = null;
      if (hubo && !parado) d.releer();
      armar();
    })();
    return corriendo;
  }

  return {
    /** Una lista nueva de `pa --hilos`. */
    mirar(lista: readonly F[]): void {
      if (corriendo || parado) return;
      const nuevas = new Map<string, F>();
      let sueltas = false;
      for (const h of lista) {
        if (h.espera_cupo == null || h.espera_viva) continue;
        const hecho = hechos.get(corte(h));
        if (hecho !== undefined && !h.espera_cayo && d.ahora() < hecho + REPROBAR_S) continue;
        if ((hecho !== undefined || h.espera_cayo) && !h.jefe_maquina && d.retomarSolo()) {
          // La que la seguía murió en cola (o antes de llegar a anunciarse): cuenta como una de las veces.
          otraVez(h);
          sueltas = true;
        } else if (h.jefe_maquina || !d.retomarSolo()) {
          d.posponer(h, null);
          sueltas = true;
        } else nuevas.set(h.id, h);
      }
      esperan = nuevas;
      armar();
      if (sueltas) d.releer();
    },
    /** Lo que se está relanzando ahora (los tests lo esperan). */
    enCurso: () => corriendo ?? Promise.resolve(),
    parar(): void {
      parado = true;
      armar();
    },
  };
}
