// La tanda de «Esperan sudo» (ColaSudo.tsx): lo que la persona va aprobando corre de a uno, en el orden en que lo aprobó, con la contraseña
// escrita una sola vez. Puro, sin React: lo prueba tests/sudo-espera.test.ts.
//
// La contraseña no vive acá: `clave()` la lee del campo en el momento de mandar cada uno y `olvidar()` lo vacía. Se olvida cuando no queda
// nada por correr ni por decidir (`cerrar`, lo decide la ventana), y en el acto si no sirvió: ahí la cola se corta y lo que faltaba vuelve
// a esperar la decisión, porque otra contraseña mala frena todo.
import { errorDeRespuestaSudo, esErrorDeClave, type ErrorSudo } from "./sudo-logica.ts";

export type PasoTanda =
  | { paso: "cola" }
  | { paso: "corriendo" }
  | { paso: "corrio"; codigo: number; salida: string }
  | { paso: "rechazado" }
  /** No corrió, y se puede volver a decidir. */
  | { paso: "fallo"; error: ErrorSudo };

export type DepTanda = {
  clave: () => string;
  olvidar: () => void;
  alCambiar: (pasos: ReadonlyMap<string, PasoTanda>, claveMala: { error: ErrorSudo; maquina: string } | null) => void;
};

export function crearTanda(d: DepTanda) {
  const pasos = new Map<string, PasoTanda>();
  const cola: { id: string; maquina: string; correr: (clave: string) => Promise<unknown> }[] = [];
  let claveMala: { error: ErrorSudo; maquina: string } | null = null;
  let corriendo = false;
  const avisar = () => d.alCambiar(new Map(pasos), claveMala);
  const vaciar = () => {
    for (const x of cola.splice(0)) pasos.delete(x.id);
  };
  const libre = (id: string) => {
    const p = pasos.get(id)?.paso;
    return !p || p === "fallo";
  };

  async function vuelta() {
    if (corriendo) return;
    corriendo = true;
    for (let x = cola.shift(); x; x = cola.shift()) {
      pasos.set(x.id, { paso: "corriendo" });
      avisar();
      let r: unknown;
      let tiro: string | null = null;
      try {
        r = await x.correr(d.clave());
      } catch (e) {
        tiro = e instanceof Error ? e.message : String(e);
      }
      const e = r as { estado?: unknown; codigo?: unknown; salida?: unknown; motivo?: unknown } | null | undefined;
      const error = errorDeRespuestaSudo(r, tiro);
      if (error && esErrorDeClave(error)) {
        pasos.delete(x.id);
        claveMala = { error, maquina: x.maquina };
        vaciar();
        d.olvidar();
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
    /** La persona tocó el campo: lo que se dijo de la contraseña de antes ya no corre. */
    escribio() {
      if (!claveMala) return;
      claveMala = null;
      avisar();
    },
    /** ¿Hay algo corriendo o en la cola? */
    ocupada: () => corriendo || cola.length > 0,
    /** Fin de la tanda: la contraseña se olvida y lo que no empezó no corre. */
    cerrar() {
      vaciar();
      d.olvidar();
      avisar();
    },
  };
}
export type Tanda = ReturnType<typeof crearTanda>;
