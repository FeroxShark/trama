// Mirar los pasos de UN worker mientras está abierto: la lectura, los lotes que llegan y qué se recuerda. Sin React: lo usa
// `usePasos` (src/hilo/usePasos.ts) y lo prueba `tests/recientes.test.ts`.
import { aplicar, type CambioPasos, type VistaPasos } from "./pasos.ts";
import { reusar } from "./recientes.ts";

export type FuentePasos = {
  pasosMirar(id: string): Promise<VistaPasos | null>;
  pasosSoltar(): void;
  alCambiarPasos(fn: (c: CambioPasos) => void): () => void;
};
export type Recuerdo = { ver(id: string): VistaPasos | undefined; poner(id: string, v: VistaPasos): void };

/** Pide la vista de `id` y la tiene al día; `poner` recibe sólo la de este worker y nada después de la baja (lo que devuelve). */
export function seguirVista(id: string, fuente: FuentePasos, vistas: Recuerdo, poner: (vista: VistaPasos | null) => void): () => void {
  let vivo = true;
  // La vista que ya se tiene, para que un lote que llega se aplique sobre ella y no sobre un render viejo.
  let actual: VistaPasos | null = null;
  const dejar = (vista: VistaPasos | null) => {
    actual = vista;
    if (vista) vistas.poner(id, vista);
    if (vivo) poner(vista);
  };
  const pedir = () =>
    fuente.pasosMirar(id).then(
      (v) => {
        if (vivo) dejar(reusar(actual ?? vistas.ver(id), v));
      },
      // Un error de lectura no borra lo que ya se ve.
      () => {
        if (vivo) dejar(actual ?? vistas.ver(id) ?? null);
      },
    );
  const baja = fuente.alCambiarPasos((c) => {
    // Un lote antes de la primera lectura: la lectura que viene ya lo trae.
    if (!actual) return;
    const r = aplicar(actual, c);
    if (!r) return;
    if ("pedirDeNuevo" in r) void pedir();
    else if (r.vista !== actual) dejar(r.vista);
  });
  void pedir();
  return () => {
    vivo = false;
    baja();
    fuente.pasosSoltar();
  };
}
