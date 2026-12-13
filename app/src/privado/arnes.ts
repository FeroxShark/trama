// Arnés de un chat de Privado: opciones locales, etiqueta discreta y error específico si falta dsh o node.
import { t } from "../i18n/index.ts";
import type { ArnesPrivado, ChatPrivado } from "./tipos.ts";

export const ARNESES: readonly ArnesPrivado[] = ["claude", "dsh"];
export const ARNES_DEFECTO: ArnesPrivado = "claude";

/** Los chats guardados antes de sumar arneses usan Claude Code. */
export function arnesDe(chat?: Pick<ChatPrivado, "arnes"> | null): ArnesPrivado {
  return chat?.arnes === "dsh" ? "dsh" : "claude";
}

export function claveArnes(arnes: ArnesPrivado): "privado.arnes.claude" | "privado.arnes.dsh" {
  return arnes === "dsh" ? "privado.arnes.dsh" : "privado.arnes.claude";
}

export function etiquetaArnes(arnes: ArnesPrivado): string {
  return t(claveArnes(arnes));
}

/** Línea discreta de arnés y modelo local para la fila de la lista y la cabecera del chat. */
export function metaChat(arnes: ArnesPrivado, modelo: string | null): string {
  const nombre = etiquetaArnes(arnes);
  return modelo ? `${nombre} · ${modelo}` : nombre;
}

/** Si enviar en un chat de dsh devuelve `sin-dsh` (o el viejo `falta`), faltan DeepSeek Harness, node o la app fuera del asar. */
export function codigoErrorEnvio(codigo: string, arnes: ArnesPrivado): string {
  if (codigo === "sin-dsh") return "falta-dsh";
  return codigo === "falta" && arnes === "dsh" ? "falta-dsh" : codigo;
}
