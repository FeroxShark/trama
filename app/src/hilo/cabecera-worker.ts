// La línea bajo el título de un worker en la cabecera (Vista.tsx): proyecto, la marca del modelo (`ui/MarcaModelo.tsx`) y, acá, la cola de
// commits y archivos tocados. Lo que es cero no sale. Sin React: lo prueba `node --test`.
import { t } from "../i18n/index.ts";

export type DatosCabeceraWorker = {
  commits: number;
  archivos: number;
};

/** «2 commits · 5 archivos», con los datos que haya, separados por " · " (vacío si no hay ninguno). */
export function colaCabeceraWorker(d: DatosCabeceraWorker): string {
  const partes: string[] = [];
  if (d.commits > 0) partes.push(d.commits === 1 ? t("vista.meta.commit1") : t("vista.meta.commitN", { n: d.commits }));
  if (d.archivos > 0) partes.push(d.archivos === 1 ? t("vista.meta.archivo1") : t("vista.meta.archivoN", { n: d.archivos }));
  return partes.join(" · ");
}
