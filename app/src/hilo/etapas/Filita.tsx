// La filita de la lista de chats: en el chat con ayudantes en marcha, el dibujo de cada etapa que tiene a alguien y cuántos, en lugar
// de «N workers · M corriendo». Con la misma regla que la franja.
import type { ReactNode } from "react";
import type { Hilo } from "../../datos/contrato";
import { t } from "../../i18n";
import { cuentaPorLugar, enMarcha, equipoDe } from "./etapas-logica";
import { useLugares } from "./etapas-vivo";
import { ICONO_LUGAR } from "./iconos";
import "./franja-estilos.css";

const NADIE: ReadonlySet<string> = new Set();

/** `null` sin ninguno en marcha. `rotulo`: lo mismo en palabras, para quien no ve los dibujos. */
export function useFilita(hilos: readonly Hilo[]): { rotulo: string; dibujo: ReactNode } | null {
  const ahora = Math.floor(Date.now() / 1000);
  const equipo = hilos.some((h) => enMarcha(h, ahora)) ? equipoDe(hilos, NADIE, ahora) : [];
  const lugares = useLugares(equipo);
  if (!equipo.length) return null;
  const cuentas = cuentaPorLugar(equipo.map((h) => lugares.get(h.id)?.lugar ?? "piensa"));
  const rotulo = cuentas.map(({ lugar, n }) => t("etapas.filita", { etapa: t(`etapas.${lugar}`), n })).join(", ");
  return {
    rotulo,
    dibujo: (
      <span className="filita" role="img" aria-label={rotulo} title={rotulo}>
        {cuentas.map(({ lugar, n }) => {
          const Icono = ICONO_LUGAR[lugar];
          return (
            <span key={lugar} className="filita-paso" data-lugar={lugar} aria-hidden="true">
              <Icono size={13} strokeWidth={2.4} />
              {n}
            </span>
          );
        })}
      </span>
    ),
  };
}
