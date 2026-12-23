// Por qué espera un worker en cola, dicho para la persona. `pa` lo escribe en español y con megas (electron/cli/pa/puestos.ts): en la fila del
// celular va una frase corta traducida y, al tocarla, esto. Pura: `tests/cola-motivo.test.ts`.
import { motivoCola } from "../hilo/estado-chat-logica.ts";
import { idioma, locale, t } from "../i18n/index.ts";

const RAM = /disponible (\d+) MB, reservada (\d+) MB.*?hacen falta (\d+) MB/;

export const colaCorta = (crudo: string | null | undefined): string => t(`cola.corta.${motivoCola(crudo)}`);

/** El detalle: la memoria, en gigas; lo demás, la razón traducida y, en español, también lo que dijo `pa`. */
export function colaDetalle(crudo: string | null | undefined): string {
  const m = RAM.exec(crudo ?? "");
  if (m) {
    const gb = (mb: string) => (Number(mb) / 1024).toLocaleString(locale(), { maximumFractionDigits: 1 });
    return t("cola.memoria", { hay: gb(m[1]), aparte: gb(m[2]), hacen: gb(m[3]) });
  }
  const razon = `${t(`estadoChat.cola.${motivoCola(crudo)}`)}.`;
  return crudo && idioma() === "es" ? `${razon} (${crudo.trim()})` : razon;
}
