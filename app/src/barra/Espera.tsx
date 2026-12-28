// Qué le pasa a un chat, en ícono y palabra: necesita tu respuesta, se cortó, terminó, corre, sigue solo o quedó tibio. La misma tabla para la
// lista (`Calientes.tsx`, `ListaGrupos.tsx`, `ListaPlana.tsx`, `Fila.tsx`) y la cabecera del chat (`ChipEspera`). Sólo lo que necesita una
// respuesta va en amarillo. Qué estado tiene cada chat: `estadoLider` (arbol.ts).
import { Check, CircleAlert, Clock, Flame, Hand, LoaderCircle, type LucideIcon } from "lucide-react";
import { memo } from "react";
import type { EsperaLider } from "../datos/contrato";
import { t } from "../i18n";
import { useIdioma } from "../i18n/react";
import type { Pintor } from "../reloj";
import { cuandoFuturoCorto } from "../tiempo";
import type { EstadoCaliente } from "./calientes-logica";

export const ICONO_ESTADO: Record<EstadoCaliente, LucideIcon> = { espera: Hand, corto: CircleAlert, listo: Check, corre: LoaderCircle, sigue: Clock, tibia: Flame, reciente: Clock };
/** La palabra de cada estado. Lo reciente dice hace cuánto y lo que sigue solo, a qué hora: los escribe un pintor. */
export const PALABRA_ESTADO = { espera: "calientes.pide", corto: "calientes.corto", listo: "calientes.listo", corre: "calientes.corriendo", sigue: "calientes.sigue", tibia: "calientes.tibio" } as const;

/** Por qué está así un chat que dejó de responder, en una frase: el globo de la palabra y el cuerpo de la notificación. */
export const AYUDA_ESPERA: Record<EsperaLider["motivo"], "espera.pide" | "espera.pregunta" | "espera.corto" | "espera.listo"> = { pide: "espera.pide", pregunta: "espera.pregunta", corto: "espera.corto", listo: "espera.listo" };

/** «Sigue 23:52» («Sigue lun 09:00» si es otro día) y, sin hora o pasada, «Sigue solo». `cuando`: epoch ms. */
export const pintorSigue =
  (cuando: number | undefined): Pintor =>
  (a) => {
    const falta = cuando === undefined ? 0 : cuando / 1000 - a;
    if (falta <= 0) return { texto: t("calientes.sigue"), en: Infinity };
    const f = new Date(a * 1000);
    const medianoche = new Date(f.getFullYear(), f.getMonth(), f.getDate() + 1).getTime() / 1000 - a;
    return { texto: t("calientes.sigueA", { h: cuandoFuturoCorto(cuando! / 1000, a) }), en: Math.max(1, Math.min(falta, medianoche)) };
  };

/**
 * `corta`: la cabecera angosta (el celular) no tiene lugar para «Necesita tu respuesta»: se ve «Te necesita» y el largo queda para el
 * lector de pantalla, dentro del mismo chip.
 */
export const ChipEspera = memo(function ChipEspera({ espera, className, corta = false }: { espera: EsperaLider; className?: string; corta?: boolean }) {
  useIdioma();
  const estado = espera.motivo === "corto" || espera.motivo === "listo" ? espera.motivo : "espera";
  const Icono = ICONO_ESTADO[estado];
  const acortar = corta && estado === "espera";
  return (
    <span className={className ? `te-espera ${className}` : "te-espera"} data-espera={estado} data-tip={t(AYUDA_ESPERA[espera.motivo])}>
      <i />
      <Icono className="cab-ico" size={14} strokeWidth={2} aria-hidden />
      {acortar ? (
        <>
          <span className="te-espera-t" aria-hidden>{t("calientes.pideCorto")}</span>
          <span className="te-espera-solo-lector">{t(PALABRA_ESTADO[estado])}</span>
        </>
      ) : (
        <span className="te-espera-t">{t(PALABRA_ESTADO[estado])}</span>
      )}
    </span>
  );
});
