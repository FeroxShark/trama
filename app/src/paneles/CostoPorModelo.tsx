// Costo equivalente en USD por modelo, en el período de Estadísticas: los tokens del registro histórico (todas las sesiones,
// líderes y workers) × el precio de cada modelo (precios.ts, con lo que el usuario cambió en Ajustes > Modelos). Es
// equivalente: la suscripción no cobra por token. Un modelo sin precio figura como "sin precio" y no suma al total.
import { ChevronRight, TriangleAlert } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { VERSION } from "../datos/contrato";
import type { Consulta } from "../datos/paneles";
import { pedirHistorial } from "./Historial";
import { locale, t } from "../i18n";
import { Info, Pastilla, Tooltip } from "../ui/apoyo";
import { nombreLindo } from "./estadisticas-logica";
import { tokens } from "./resumen";
import { costoPorRol, filasCosto, tablaEfectiva, type Tabla } from "./precios";
import { leerCambios } from "./precios-guardados";

const usd = (x: number) =>
  `US$ ${x.toLocaleString(locale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function CostoPorModelo({ dias, vuelta, alFallar }: { dias: 7 | 30; vuelta: number; alFallar: () => void }) {
  const [consulta, setConsulta] = useState<Consulta | null>(null);
  // Los precios se leen al montar: lo que se cambie en Ajustes se ve al volver a Estadísticas.
  const [tabla] = useState<Tabla>(() => tablaEfectiva(leerCambios()));

  useEffect(() => {
    let vivo = true;
    // Si el registro falla, lo muestra Historial (más abajo, y `alFallar` abre su pliegue); acá la sección simplemente no aparece.
    pedirHistorial(dias).then(
      (r) => {
        if (!vivo) return;
        if (r.version === VERSION && !("error" in r)) setConsulta(r);
        else alFallar();
      },
      () => vivo && alFallar(),
    );
    return () => {
      vivo = false;
    };
  }, [dias, vuelta]); // eslint-disable-line react-hooks/exhaustive-deps

  const cuenta = useMemo(() => (consulta ? filasCosto(consulta.modelos, tabla) : null), [consulta, tabla]);
  const roles = useMemo(() => (consulta ? costoPorRol(consulta.roles, tabla) : null), [consulta, tabla]);
  if (!cuenta) return null;

  const sinPrecio = cuenta.filas.filter((f) => f.costo === null).map((f) => nombreLindo(f.modelo));
  const conRol = roles?.filter((r) => r.tokens > 0) ?? [];
  const costoRol = (r: (typeof conRol)[number]) => (r.costo === 0 && r.sinPrecio ? t("est.costoSinPrecio") : usd(r.costo));
  return (
    <section className="pn-sec est-costo">
      <h2 className="pn-h">
        {t("est.costo")}
        <Info className="est-h-fin">
          <div className="est-tip-lista">
            <p>{t("est.costoNota")}</p>
            {roles ? <p>{t("est.costoRolesNota")}</p> : null}
          </div>
        </Info>
      </h2>
      {cuenta.filas.length === 0 ? (
        <div className="pn-aviso">{t("est.costoVacio")}</div>
      ) : (
        <>
          <div className="est-total">
            <b>{usd(cuenta.total)}</b>
            {sinPrecio.length ? (
              <Tooltip texto={sinPrecio.join(" · ")}>
                <Pastilla icono={TriangleAlert} tono="aviso" tabIndex={0}>
                  {t("est.costoSinPrecioN", { n: sinPrecio.length })}
                </Pastilla>
              </Tooltip>
            ) : null}
          </div>
          {conRol.length ? (
            <>
              <div className="pn-pila" aria-hidden="true">
                {conRol.map((r) => (
                  <i key={r.rol} data-rol={r.rol} style={{ flexGrow: r.costo }} />
                ))}
              </div>
              <ul className="pn-leyenda est-roles" aria-label={t("est.costoRoles")}>
                {conRol.map((r) => (
                  <Tooltip key={r.rol} texto={t("est.tokensN", { t: tokens(r.tokens) })}>
                    <li data-rol={r.rol} tabIndex={0}>
                      {t(`hist.${r.rol}`)} <b>{costoRol(r)}</b>
                    </li>
                  </Tooltip>
                ))}
              </ul>
            </>
          ) : null}
          <details className="est-modelos">
            <summary>
              {t("est.porModelo")}
              <ChevronRight size={14} strokeWidth={2} aria-hidden />
            </summary>
            <ul className="pn-costo">
              {cuenta.filas.map((f) => (
                <li key={f.modelo} className="pn-costo-fila" data-tip={f.modelo}>
                  <span className="pn-t-n">{nombreLindo(f.modelo)}</span>
                  <span className="pn-num pn-tok">{tokens(f.tokens)}</span>
                  <span className="pn-num" data-sin-precio={f.costo === null ? "" : undefined}>
                    {f.costo === null ? t("est.costoSinPrecio") : usd(f.costo)}
                  </span>
                </li>
              ))}
            </ul>
          </details>
        </>
      )}
    </section>
  );
}
