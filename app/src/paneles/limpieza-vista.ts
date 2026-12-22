// Ajustes > Proyectos > Limpieza: lo puro de la vista (cuántas cosas dice el plan, el tamaño legible y los días que se ofrecen). Sin React.
import type { ConfigLimpieza, PlanLimpieza, UltimaTarea } from "../datos/limpieza";
import { t } from "../i18n/index.ts";
import { cuando } from "../tiempo.ts";

/** Los días de antigüedad que se ofrecen (todos válidos para `pa --limpiar --dias`, 1 a 365). El default es el 7. */
export const DIAS_OFRECIDOS = [3, 7, 14, 30] as const;

/** Un tamaño con una cifra útil: 1,2 GB, 640 MB, 12 KB. `coma`: separador decimal del idioma. */
export function tamano(bytes: number, coma = ","): string {
  const u = ["B", "KB", "MB", "GB", "TB"];
  let n = Math.max(0, bytes);
  let i = 0;
  while (n >= 1024 && i < u.length - 1) {
    n /= 1024;
    i++;
  }
  const s = i === 0 || n >= 10 ? String(Math.round(n)) : (Math.round(n * 10) / 10).toString().replace(".", coma);
  return `${s} ${u[i]}`;
}

/** Cuántas cosas quita el plan (puestos, ramas y carpetas de build). */
export const cuantas = (p: PlanLimpieza) => p.worktrees.length + p.ramas.length + p.builds.length;

/** Qué interruptores se ven prendidos: lo guardado, tal cual (quien ya limpiaba worktrees la ve prendida). `espera`: falta contestar el aviso, y
 *  hasta entonces no corre ninguna; eso se dice aparte. */
export const prendidas = (c: ConfigLimpieza) => ({ auto: c.auto, comprimir: c.comprimir, espera: !c.contestado });

/** Cómo le fue a la última pasada semanal de una tarea, en una línea. `que`: cómo se cuentan sus cosas. */
export function textoUltima(u: UltimaTarea | undefined, que: "lmp.nCosas" | "lmp.nConvs", coma = ","): string {
  if (!u) return t("lmp.ultimaNunca");
  const c = cuando(u.t / 1000);
  if (u.error) return t("lmp.ultimaFallo", { cuando: c, e: u.error });
  const hizo = u.n ? t("lmp.ultimaHizo", { cuando: c, n: t(que, { n: u.n }), tam: tamano(u.bytes, coma) }) : t("lmp.ultimaNada", { cuando: c });
  return [hizo, u.fallos ? t("lmp.ultimaFallos", { n: u.fallos }) : "", u.aMedias ? t("lmp.ultimaAMedias") : ""].filter(Boolean).join(" ");
}
