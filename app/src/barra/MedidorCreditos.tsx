// El saldo de los créditos de API de Claude en la línea de uso (CuposRiel.tsx), sólo si están conectados: una columna más, en dólares.
// Sin créditos, con la clave rota o sin saber cuánto va, lo dicen un ícono y una palabra. Tocarla abre su tarjeta en Ajustes.
import { Coins } from "lucide-react";
import type { CSSProperties } from "react";
import type { EstadoCreditos } from "../../electron/creditos-claude-tipos";
import { usdQuedan } from "../datos/creditos";
import { t } from "../i18n";
import { abrirAjustes } from "../paneles/ajustes-nav";
import { IcAtencion } from "../ui/iconos";

function dicho(e: EstadoCreditos) {
  const aviso = e.problema === "clave" ? ("rojo" as const) : e.problema ? ("ambar" as const) : null;
  return {
    aviso,
    cifra: e.quedan === null ? "US$ —" : usdQuedan(e.quedan),
    nombre: t(e.problema === "clave" ? "cr.usoNoAnda" : "cr.usoNombre"),
    aria:
      e.problema === "clave"
        ? t("cr.usoAriaClave")
        : e.problema === "agotado"
          ? t("cr.usoAriaAgotado")
          : e.quedan === null
            ? t("cr.usoAriaCuenta")
            : t("cr.usoAria", { v: usdQuedan(e.quedan) }),
  };
}

/** El renglón hablado del saldo (el botón del teléfono lleva el suyo encima: se le suma). */
export const dichoCreditos = (e: EstadoCreditos) => dicho(e).aria.replace(/ (Abrir en Ajustes|Open in Settings)\.$/, "");

export function MedidorCreditos({ e }: { e: EstadoCreditos }) {
  const d = dicho(e);
  return (
    <button type="button" className="med" data-creditos="" aria-label={d.aria} data-tip={d.aria} onClick={() => abrirAjustes("cupos", "cr.titulo")}>
      <span className="med-cab">
        <span className="uso-ico">
          <Coins strokeWidth={2} aria-hidden="true" />
        </span>
        {d.aviso ? <IcAtencion className="uso-alerta" data-nivel={d.aviso} strokeWidth={2.5} /> : null}
      </span>
      <span className="med-n" data-nivel={d.aviso ?? undefined}>{d.cifra}</span>
      <span className="med-linea" data-sin={e.quedan === null ? "" : undefined}>
        {e.quedan === null ? null : <i style={{ "--p": `${Math.max(0, Math.min(100, (e.quedan / e.tope) * 100))}%` } as CSSProperties} />}
      </span>
      <span className="med-nombre">{d.nombre}</span>
    </button>
  );
}

/** En el teléfono la línea de uso es un solo botón (abre el detalle): el saldo va adentro, al final. */
export function CreditosMini({ e }: { e: EstadoCreditos }) {
  const d = dicho(e);
  return (
    <span className="uso-fila" data-creditos="">
      <span className="uso-ico">
        <Coins strokeWidth={2} aria-hidden="true" />
      </span>
      {d.aviso ? <IcAtencion className="uso-marca" data-nivel={d.aviso} strokeWidth={2.5} /> : null}
      <b className="uso-n">{d.cifra}</b>
    </span>
  );
}
