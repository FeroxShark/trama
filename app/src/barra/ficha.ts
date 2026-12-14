// Lo que dice una fila de worker además del título: con qué modelo corre
// (el nombre corto de la familia) y dónde (el ícono de la máquina), con la ficha
// entera en el tooltip. Sin React: lo prueban los tests.
import type { Hilo } from "../datos/contrato.ts";
import { t } from "../i18n/index.ts";
import { esfuerzoDe, nivelDe, partirGptId } from "./esfuerzo.ts";

import { familiaDe, logoDeModelo, type Familia, type LogoDeMotor } from "./marca-familia.ts";

export { familiaDe, type Familia };

/** El nombre corto de cada familia: va en la fila tal cual (nada de letras sueltas que no se entienden). */
export const CORTO: Record<Exclude<Familia, "otro">, string> = { opus: "Opus", sonnet: "Sonnet", fable: "Fable", haiku: "Haiku" };

function rotulosGpt(id: string | null | undefined): { nombre: string; modelo: string } | null {
  const gpt = partirGptId(id);
  if (!gpt) return null;
  const versionado = /^gpt-(\d+(?:\.\d+)*)(?:-(.+))?$/.exec(gpt.slug);
  if (!versionado) {
    const nombre = `GPT${gpt.slug.slice(3).replaceAll("-", " ")}`;
    return { nombre, modelo: nombre };
  }
  const [, version, apodo] = versionado;
  const modelo = `GPT-${version}`;
  if (!apodo) return { nombre: modelo, modelo };
  const variante = apodo[0].toUpperCase() + apodo.slice(1).replaceAll("-", " ");
  return { nombre: `${variante} ${version}`, modelo: `${modelo} ${variante}` };
}

/**
 * El modelo con su versión para el historial y el tooltip («Opus 5.5», «Hydrogen 4», «GPT-6.2 Sol»).
 * Para los demás, las dos primeras palabras del id. `null` sin modelo.
 */
export function modeloCorto(modelo: string | null | undefined): string | null {
  const id = modelo?.trim().toLowerCase().replace(/\[.*\]$/, "");
  if (!id) return null;
  const gpt = rotulosGpt(id);
  if (gpt) return gpt.modelo;
  const f = familiaDe(id);
  // Claude: la familia y su versión ("claude-opus-5-5" → "Opus 5.5"), así se distingue de otra generación.
  if (f !== "otro") {
    const v = id.match(new RegExp(`${f}-(\\d+)(?:[-.](\\d+))?`));
    return v ? `${CORTO[f]} ${v[1]}${v[2] ? `.${v[2]}` : ""}` : CORTO[f];
  }
  // Lo demás: sin el motor (agy:, opencode:, dsh:), el proveedor (opencode/), "-free" ni el esfuerzo pegado al final.
  const base = id.replace(/^[\w-]+:/, "").replace(/^.*\//, "").replace(/-free$/, "").replace(/-(?:minimal|low|medium|high|max)$/, "");
  const p = base.split(/[-_:\s]+/).filter(Boolean);
  const cap = (w: string) => (/^v?\d/.test(w) ? w.toUpperCase().replace(/^V/, "V") : w[0].toUpperCase() + w.slice(1));
  // Gemini: la variante y la versión ("gemini-4-hydrogen" → "Hydrogen 4"), que es lo que cambia entre uno y otro.
  if (p[0] === "gemini" && p.length > 2) return `${cap(p.slice(2).find((w) => !/^\d/.test(w)) ?? p[2])} ${p[1]}`;
  return p.slice(0, 2).map(cap).join(" ").slice(0, 18) || null;
}

/**
 * Dónde corre un worker. Hoy todo es "local" (esta máquina); "nube" queda
 * listo para cuando `pa` lance corridas remotas.
 */
export type Lugar = "local" | "nube";

export const lugarDe = (_h: Hilo): Lugar => "local";

/** El tooltip de la fila: proyecto, máquina, rama y modelo completo, un dato por renglón. */
export function ficha(h: Hilo, maquina: string | null): string {
  const lugar = lugarDe(h);
  const esf = esfuerzoDe(h.modelo, h.effort);
  const donde = lugar === "nube" ? t("ficha.nube") : maquina ? t("ficha.localEn", { maquina }) : t("ficha.local");
  return [
    t("ficha.proyecto", { v: h.proyecto }),
    t("ficha.maquina", { v: donde }),
    t("ficha.rama", { v: h.rama ?? t("comun.sinRama") }),
    t("ficha.modelo", { v: `${h.modelo || t("comun.sinDato")}${esf ? ` · ${esf.nivel}` : h.effort && h.effort !== "-" ? ` · ${h.effort}` : ""}` }),
    ...(esf ? [t("ficha.esfuerzo", { v: esf.nivel, n: esf.lleno, total: esf.niveles.length })] : []),
  ].join("\n");
}

/** El chip gris de la fila: la familia y el esfuerzo («Sonnet high»), y en la barra angosta la inicial («S high»). */
export type ChipModelo = { familia: Familia; logo: LogoDeMotor | null; largo: string; corto: string; nombre: string; nivel: string | null; modelo: string };

/**
 * Qué dice el chip de modelo y esfuerzo de un worker o de un líder. `null` sin modelo (no se inventa). Claude: la familia
 * («Sonnet», «Opus»); Codex: apodo y versión («Sol 6.2»); otros motores: la primera palabra («Hydrogen», «Deepseek»). El esfuerzo sale de `nivelDe`
 * (el id manda); `off` de los locales no se muestra. Sin esfuerzo no hay inicial suelta: el nombre entero. La versión completa va en el tooltip (`modelo`).
 */
export function chipModelo(modelo: string | null | undefined, effort: string | null | undefined): ChipModelo | null {
  const gpt = rotulosGpt(modelo);
  const m = gpt?.modelo ?? modeloCorto(modelo);
  if (!m) return null;
  const f = gpt ? "otro" : familiaDe(modelo);
  const nombre = gpt?.nombre ?? (f !== "otro" ? CORTO[f] : m.split(" ")[0]);
  const n = nivelDe(modelo, effort);
  const nivel = n && n !== "off" ? n : null;
  // Fable ya lo resuelve su marca de familia (con su color).
  const logo = logoDeModelo(modelo);
  return { familia: f, logo: logo === "anthropic" ? null : logo, largo: nivel ? `${nombre} ${nivel}` : nombre, corto: nivel ? `${nombre[0].toUpperCase()} ${nivel}` : nombre, nombre, nivel, modelo: m };
}

/** El tooltip del chip: el modelo con su versión y el esfuerzo en palabras. */
export const chipModeloTip = (c: ChipModelo): string => (c.nivel ? t("fila.modeloTip", { m: c.modelo, e: c.nivel }) : t("fila.modeloTipSolo", { m: c.modelo }));
