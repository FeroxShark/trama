// Lo que la ventana sabe de conectar Grok (electron/grok-login.ts): la fase, el enlace y el código, vueltos a mirar acá porque llegan de afuera.
// El enlace se muestra y se abre sólo si es https de un dominio oficial de xAI. Puro: lo prueba tests/grok-ventana.test.ts.
import { enlaceOficialGrok } from "../../electron/grok-enlace.ts";

export const FASES_GROK = ["nada", "pidiendo", "codigo", "comprobando", "listo", "cancelado", "vencido", "fallo"] as const;
export type FaseGrok = (typeof FASES_GROK)[number];
export type LoginGrok = { fase: FaseGrok; url: string | null; codigo: string | null; vence: number | null; error: string | null };

/** La página oficial de cómo se instala; Trama nunca corre el instalador. */
export const URL_INSTALAR_GROK = "https://docs.x.ai/build/overview";

/** Sólo la forma esperada; un código sin un enlace oficial no se muestra. */
export function loginGrokValido(x: unknown): LoginGrok | null {
  const o = (x ?? {}) as Record<string, unknown>;
  if (!FASES_GROK.includes(o.fase as FaseGrok)) return null;
  const url = o.fase === "codigo" ? enlaceOficialGrok(o.url) : null;
  if (o.fase === "codigo" && !url) return null;
  return {
    fase: o.fase as FaseGrok,
    url,
    codigo: url && typeof o.codigo === "string" && /^[A-Z0-9-]{3,40}$/i.test(o.codigo) ? o.codigo : null,
    vence: url && typeof o.vence === "number" && Number.isFinite(o.vence) ? o.vence : null,
    error: typeof o.error === "string" && o.error ? o.error : null,
  };
}

export const loginEnCurso = (l: LoginGrok | null): boolean => l?.fase === "pidiendo" || l?.fase === "codigo" || l?.fase === "comprobando";
