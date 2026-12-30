// Un video grande antes de subirlo: de a uno (un 1080p ocupa cientos de MB de memoria), con su avance sin ir para atrás y cortable
// de verdad, también mientras espera su turno.
import { achicarPorDefecto } from "../datos/achicar-cargar.ts";
import { errorVideo, type Achicar } from "../datos/achicar-video-tipos.ts";
import type { Control } from "../datos/subir-por-partes.ts";

let turno: Promise<unknown> = Promise.resolve();

export function achicarEnTurno(f: File, tope: number, control: Control, achicar: Achicar = achicarPorDefecto): Promise<File> {
  const { senal } = control;
  return new Promise<File>((ok, mal) => {
    const cortar = () => mal(errorVideo("cortado"));
    if (senal?.aborted) return cortar();
    senal?.addEventListener("abort", cortar, { once: true });
    control.achicando?.(null);
    turno = turno.then(async () => {
      try {
        if (senal?.aborted) return;
        let visto = 0;
        control.achicando?.(0);
        const chico = await achicar(f, {
          tope,
          senal,
          avance: ({ hecho, total }) => {
            const parte = Math.min(1, total > 0 ? hecho / total : 0);
            if (parte <= visto || senal?.aborted) return;
            visto = parte;
            control.achicando?.(parte);
          },
        });
        // La pieza lo garantiza; si igual se pasa, no sube.
        if (chico.size > tope) mal(errorVideo("largo"));
        else ok(chico);
      } catch (e) {
        mal(e);
      } finally {
        senal?.removeEventListener("abort", cortar);
      }
    });
  });
}
