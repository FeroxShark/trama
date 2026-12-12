// Junta el contexto previo al debate con un corredor de sólo lectura inyectado.
import { sinDatosPrivados } from "./auditoria-contexto.ts";
import { LECTOR_MAX, promptLector, recortarInforme, tituloLector, type ConsignaLector } from "./debate-texto.ts";
import { redactar } from "./memoria-filtro.ts";

export const ESPERA_LECTOR_MS = 4 * 60_000;

export type EntradaInforme = {
  plan: string;
  pedido: string | null;
  cwd?: string;
  lectores: readonly ConsignaLector[];
  señal: AbortSignal;
};
export type InformeContexto = { texto: string; lectores: number };
type CorrerLector = (x: { consigna: ConsignaLector; prompt: string; cwd?: string; señal: AbortSignal }) => Promise<string>;

/** Elige un modelo para las tres lecturas, con el primer esfuerzo habilitado de su lista. */
export function elegirLector(x: {
  candidatos: readonly { modelo: string; efforts: readonly string[] }[];
  permitido(modelo: string): boolean;
  effortApagado(modelo: string, effort: string): boolean;
  cupo(modelo: string): number | null;
}): { modelo: string; effort: string } | null {
  let elegido: { modelo: string; effort: string } | null = null;
  let mayorCupo = -Infinity;
  for (const { modelo, efforts } of x.candidatos) {
    if (!x.permitido(modelo)) continue;
    const effort = efforts.find((e) => !x.effortApagado(modelo, e));
    if (effort === undefined) continue;
    const cupo = x.cupo(modelo) ?? -Infinity;
    if (elegido === null || cupo > mayorCupo) {
      elegido = { modelo, effort };
      mayorCupo = cupo;
    }
  }
  return elegido;
}

/** El filtro de memoria también saca llaves privadas multilínea y tokens largos. */
const textoSeguro = (texto: string): string => redactar(sinDatosPrivados(texto)).texto;

async function leer(consigna: ConsignaLector, d: EntradaInforme & { correr: CorrerLector }): Promise<string | null> {
  if (d.señal.aborted) return null;
  const propio = new AbortController();
  let detener!: () => void;
  const corte = new Promise<null>((resolver) => {
    detener = () => {
      resolver(null);
      propio.abort();
    };
  });
  const timer = setTimeout(detener, ESPERA_LECTOR_MS);
  d.señal.addEventListener("abort", detener, { once: true });
  try {
    const prompt = promptLector({ plan: d.plan, pedido: d.pedido, consigna });
    const salida = await Promise.race([corte, d.correr({ consigna, prompt, cwd: d.cwd, señal: propio.signal })]);
    if (propio.signal.aborted || !salida?.trim()) return null;
    return textoSeguro(salida).trim() || null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    d.señal.removeEventListener("abort", detener);
  }
}

/** Corre hasta tres lectores en paralelo y conserva lo que llegó, en el orden de las consignas. */
export async function armarInforme(d: EntradaInforme & { correr: CorrerLector }): Promise<InformeContexto | null> {
  if (d.señal.aborted) return null;
  const entrada = { ...d, plan: textoSeguro(d.plan), pedido: d.pedido === null ? null : textoSeguro(d.pedido) };
  const partes = await Promise.all([...new Set(d.lectores)].map(async (consigna) => {
    const texto = await leer(consigna, entrada);
    return texto ? `### ${tituloLector(consigna)}\n${recortarInforme(texto, LECTOR_MAX)}` : null;
  }));
  const respuestas = partes.filter((parte) => parte !== null);
  return respuestas.length ? { texto: recortarInforme(respuestas.join("\n\n")), lectores: respuestas.length } : null;
}
