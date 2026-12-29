// Cómo se escriben los números de «elegir y comparar»: tareas por semana, parte de la semana y el nombre corto de cada esfuerzo.
import { idioma, t, type ClaveSola } from "../../i18n";
import { redondo, type PuntoLinea } from "../../../electron/comparar-modelos";

const local = () => (idioma() === "en" ? "en-US" : "es-AR");

/** 2.739 → «2,7 mil» / «2.7K». */
export const cantidad = (n: number): string => new Intl.NumberFormat(local(), { notation: "compact", maximumSignificantDigits: 2 }).format(redondo(n));

/** La parte de la semana que se lleva una tarea: `porSemana` 2.700 → «0,04 %». */
export const parteSemana = (porSemana: number): string => new Intl.NumberFormat(local(), { style: "percent", maximumSignificantDigits: 1 }).format(1 / porSemana);

export const veces = (n: number): string => new Intl.NumberFormat(local(), { maximumSignificantDigits: 2 }).format(n);

const NIVELES = ["minimal", "low", "medium", "high", "xhigh", "max"];
/** «high» → «Alto». Un esfuerzo que no se conoce se dice tal cual. */
export const nivel = (effort: string): string => (NIVELES.includes(effort) ? t(`elegir.nivel.${effort}` as ClaveSola) : effort);

/** «~2,7 mil/sem», o `null` sin dato. */
export const porSemanaCorto = (p: PuntoLinea | null | undefined): string | null => (p?.porSemana ? t("elegir.porSem", { n: cantidad(p.porSemana) }) : null);
export const calidad = (p: PuntoLinea | null | undefined): number | null => (p?.inteligencia == null ? null : Math.round(p.inteligencia));
