// La tanda de «Esperan sudo» (ColaSudo.tsx): lo que la persona va aprobando corre de a uno, en el orden en que lo aprobó, con la contraseña
// escrita una sola vez. Puro, sin React: lo prueba tests/sudo-espera.test.ts.
//
// La contraseña no vive acá: `clave()` la lee del campo en el momento de mandar cada uno y `olvidar()` lo vacía. Se olvida:
//  - al mandar el último: nada más en la cola ni por decidir (`quedan`). No espera a que ese comando termine;
//  - a los `OLVIDO_MS` de escrita, corra o no un comando. Lo que faltaba correr vuelve a esperar la decisión;
//  - en el acto si no sirvió: la cola se corta igual, porque otra contraseña mala frena todo;
//  - al cerrar.
// Vacía no se manda nunca.
import { errorDeRespuestaSudo, esErrorDeClave, type ErrorSudo } from "./sudo-logica.ts";

export type PasoTanda =
  | { paso: "cola" }
  | { paso: "corriendo" }
  | { paso: "corrio"; codigo: number; salida: string }
  | { paso: "rechazado" }
  /** No corrió, y se puede volver a decidir. */
  | { paso: "fallo"; error: ErrorSudo };

/** Lo que dura escrita la contraseña, pase lo que pase. */
export const OLVIDO_MS = 3 * 60_000;

export type DepTanda = {
  clave: () => string;
  olvidar: () => void;
  /** ¿Queda algo por decidir que se pueda correr? `libre`: si ese id se puede decidir todavía. */
  quedan: (libre: (id: string) => boolean) => boolean;
  /** `vencida`: la contraseña se olvidó por tiempo y todavía no se escribió otra. */
  alCambiar: (pasos: ReadonlyMap<string, PasoTanda>, claveMala: { error: ErrorSudo; maquina: string } | null, vencida: boolean) => void;
};

export function crearTanda(d: DepTanda) {
  const pasos = new Map<string, PasoTanda>();
  const cola: { id: string; maquina: string; correr: (clave: string) => Promise<unknown> }[] = [];
  let claveMala: { error: ErrorSudo; maquina: string } | null = null;
  let corriendo = false;
  let vencida = false;
  /** Cuándo se tocó el campo por última vez; `null` sin contraseña escrita. */
  let escrita: number | null = null;
  let reloj: ReturnType<typeof setTimeout> | undefined;
  const avisar = () => d.alCambiar(new Map(pasos), claveMala, vencida);
  const olvidar = () => {
    clearTimeout(reloj);
    escrita = null;
    d.olvidar();
  };
  const vaciar = () => {
    for (const x of cola.splice(0)) pasos.delete(x.id);
  };
  const libre = (id: string) => {
    const p = pasos.get(id)?.paso;
    return !p || p === "fallo";
  };

  /** Con el teléfono bloqueado los relojes se frenan: la ventana llama también al volver, y se mira la hora. */
  function mirar() {
    if (escrita === null || Date.now() - escrita < OLVIDO_MS) return;
    vencida = true;
    vaciar();
    olvidar();
    avisar();
  }

  async function vuelta() {
    if (corriendo) return;
    corriendo = true;
    for (let x = cola.shift(); x; x = cola.shift()) {
      let clave = d.clave();
      if (!clave) {
        pasos.delete(x.id);
        vaciar();
        avisar();
        break;
      }
      pasos.set(x.id, { paso: "corriendo" });
      avisar();
      let r: unknown;
      let tiro: string | null = null;
      try {
        const va = x.correr(clave);
        clave = "";
        if (!cola.length && !d.quedan(libre)) olvidar();
        r = await va;
      } catch (e) {
        tiro = e instanceof Error ? e.message : String(e);
      }
      const e = r as { estado?: unknown; codigo?: unknown; salida?: unknown; motivo?: unknown } | null | undefined;
      const error = errorDeRespuestaSudo(r, tiro);
      if (error && esErrorDeClave(error)) {
        pasos.delete(x.id);
        claveMala = { error, maquina: x.maquina };
        vaciar();
        olvidar();
      } else if (!error && e?.estado === "ejecutado") pasos.set(x.id, { paso: "corrio", codigo: typeof e.codigo === "number" ? e.codigo : -1, salida: typeof e.salida === "string" ? e.salida : "" });
      else pasos.set(x.id, { paso: "fallo", error: error ?? { claveIncorrecta: false, detalle: typeof e?.motivo === "string" ? e.motivo : null } });
      avisar();
    }
    corriendo = false;
  }

  return {
    /** Lo pone a correr. Sin contraseña escrita, o si ya se decidió, no hace nada y da `false`. */
    aprobar(id: string, maquina: string, correr: (clave: string) => Promise<unknown>): boolean {
      if (!d.clave() || !libre(id)) return false;
      claveMala = null;
      pasos.set(id, { paso: "cola" });
      cola.push({ id, maquina, correr });
      avisar();
      void vuelta();
      return true;
    },
    async rechazar(id: string, mandar: () => Promise<unknown>): Promise<void> {
      if (!libre(id)) return;
      pasos.set(id, { paso: "corriendo" });
      avisar();
      const error = await mandar().then((r) => errorDeRespuestaSudo(r), (e) => errorDeRespuestaSudo(undefined, e instanceof Error ? e.message : String(e)));
      pasos.set(id, error ? { paso: "fallo", error } : { paso: "rechazado" });
      avisar();
    },
    /** La persona tocó el campo: lo que se dijo de la contraseña de antes ya no corre, y ésta empieza a contar. */
    escribio() {
      clearTimeout(reloj);
      escrita = d.clave() ? Date.now() : null;
      if (escrita !== null) reloj = setTimeout(mirar, OLVIDO_MS + 50);
      if (!claveMala && !vencida) return;
      claveMala = null;
      vencida = false;
      avisar();
    },
    mirar,
    /** Se fue el freno por contraseñas malas: el aviso ya no corre. Lo escrito sigue venciendo cuando vencía. */
    sinFreno() {
      if (!claveMala) return;
      claveMala = null;
      avisar();
    },
    /** ¿Hay algo corriendo o en la cola? */
    ocupada: () => corriendo || cola.length > 0,
    /** Fin de la tanda: la contraseña se olvida y lo que no empezó no corre. */
    cerrar() {
      vaciar();
      olvidar();
      avisar();
    },
  };
}
export type Tanda = ReturnType<typeof crearTanda>;
