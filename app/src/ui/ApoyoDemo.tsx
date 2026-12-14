// La vista de prueba de las piezas de apoyo (`captura=apoyo-demo`): anillos, pastillas y un ⓘ abierto. Datos inventados.
// Reusa el marco de la demo de las barras de cupo.
import { CheckCheck, Clock, TriangleAlert, X } from "lucide-react";
import { useEffect, useRef } from "react";
import { t } from "../i18n";
import { Anillo, Info, Pastilla, Tooltip } from "./apoyo";
import "./barra-cupo.css";

const FRACCIONES = [0.2, 0.85, 1, null];

export function ApoyoDemo() {
  const caja = useRef<HTMLParagraphElement>(null);
  // El clic abre la ayuda sin demora: así sale en la foto.
  useEffect(() => caja.current?.querySelector("button")?.click(), []);
  return (
    <main className="bcupo-demo">
      <section className="bcupo-demo-panel" aria-label={t("apoyo.demoAnillo")}>
        <h1 className="bcupo-demo-titulo">{t("apoyo.demoAnillo")}</h1>
        {([16, 24, 40] as const).map((tamano) => (
          <p key={tamano} style={{ display: "flex", gap: "var(--esp-3)", alignItems: "center", margin: 0 }}>
            {FRACCIONES.map((f) => (
              <Anillo key={String(f)} fraccion={f} tamano={tamano}>
                {f === null ? "—" : `${f * 100} %`}
              </Anillo>
            ))}
          </p>
        ))}
      </section>
      <section className="bcupo-demo-panel" aria-label={t("apoyo.demoPastilla")}>
        <h1 className="bcupo-demo-titulo">{t("apoyo.demoPastilla")}</h1>
        <p style={{ display: "flex", flexWrap: "wrap", gap: "var(--esp-2)", margin: 0 }}>
          <Pastilla icono={CheckCheck} tono="ok" contador={2}>
            {t("apoyo.demoListo")}
          </Pastilla>
          <Pastilla icono={TriangleAlert} tono="aviso" contador={1}>
            {t("apoyo.demoEspera")}
          </Pastilla>
          <Pastilla icono={X} tono="error" contador={1}>
            {t("apoyo.demoFalla")}
          </Pastilla>
          <Tooltip texto={t("apoyo.demoTexto")}>
            <Pastilla icono={Clock} tabIndex={0}>
              12 m
            </Pastilla>
          </Tooltip>
          <Pastilla icono={Clock} tono="acento" aria-pressed onClick={() => {}} contador={9}>
            {t("apoyo.demoTodas")}
          </Pastilla>
        </p>
        <p ref={caja} style={{ display: "flex", alignItems: "center", gap: "var(--esp-2)", margin: "var(--esp-8) 0 0" }}>
          {t("apoyo.demoInfo")}
          <Info lado="abajo">{t("apoyo.demoTexto")}</Info>
        </p>
      </section>
    </main>
  );
}
