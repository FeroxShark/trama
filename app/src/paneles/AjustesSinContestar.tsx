// Ajustes > General: el aviso al panel del celular cuando un líder queda sin contestar (electron/sin-contestar.ts). Lo manda el motor,
// sin ningún modelo; acá sólo se guarda si está prendido, a los cuántos minutos y la dirección del panel. Cada cambio se guarda al salir
// del campo (o con Enter).
import { useEffect, useRef, useState } from "react";
import { BellRing } from "lucide-react";
import { CONFIG_SIN_CONTESTAR, direccionPanel, MINUTOS_MAX, MINUTOS_MIN, type ConfigSinContestar } from "../../electron/sin-contestar";
import { fuente } from "../datos/fuente";
import { t } from "../i18n";
import { useIdioma } from "../i18n/react";
import { MODO } from "../modo";
import { Interruptor } from "../ui/componentes";
import type { FilaDato } from "./AjustesEditar";

export function AjustesSinContestar({ Dato }: { Dato: FilaDato }) {
  useIdioma();
  const [c, setC] = useState<ConfigSinContestar | null>(null);
  const [minutos, setMinutos] = useState("");
  const [panel, setPanel] = useState("");
  const raiz = useRef<HTMLDivElement>(null);
  const poner = (x: ConfigSinContestar) => {
    setC(x);
    setMinutos(String(x.minutos));
    setPanel(x.panel);
  };
  useEffect(() => {
    void fuente.sinContestar().then(poner, () => poner(CONFIG_SIN_CONTESTAR));
  }, []);
  // Captura `ajustes-sin-contestar`: las filas a la vista.
  const cargado = c !== null;
  useEffect(() => {
    if (cargado && MODO.captura === "ajustes-sin-contestar") raiz.current?.scrollIntoView({ block: "center" });
  }, [cargado]);
  if (!c) return null;
  const guardar = (x: Partial<ConfigSinContestar>) => void fuente.guardarSinContestar({ ...c, ...x }).then(poner, () => {});
  const panelMal = !!panel.trim() && !direccionPanel(panel);
  const salirPanel = () => {
    if (!panelMal && direccionPanel(panel) !== c.panel) guardar({ panel });
  };
  const salirMinutos = () => {
    const n = Number(minutos);
    if (!minutos.trim() || !Number.isFinite(n)) setMinutos(String(c.minutos));
    else guardar({ minutos: n });
  };
  const enter = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") e.currentTarget.blur();
  };
  return (
    <div ref={raiz} style={{ display: "contents" }}>
      <Dato nombre="ajustes.sinContestar" que="ajustes.sinContestarQue" icono={<BellRing size={16} strokeWidth={2} aria-hidden="true" />}>
        <div className="pn-sel">
          <Interruptor activo={c.activo} aria-label={t("ajustes.sinContestar")} alCambiar={(v) => guardar({ activo: v })} />
        </div>
      </Dato>
      <Dato nombre="ajustes.sinContestarMin" que="ajustes.sinContestarMinQue">
        <div className="pn-sel">
          <div className="pn-campo-fila">
            <input
              className="pn-campo pn-campo-num"
              type="number"
              inputMode="numeric"
              min={MINUTOS_MIN}
              max={MINUTOS_MAX}
              step={5}
              value={minutos}
              disabled={!c.activo}
              aria-label={t("ajustes.sinContestarMin")}
              onChange={(e) => setMinutos(e.target.value)}
              onBlur={salirMinutos}
              onKeyDown={enter}
            />
            <span className="pn-unidad">{t("ajustes.sinContestarUnidad")}</span>
          </div>
        </div>
      </Dato>
      <Dato nombre="ajustes.sinContestarPanel" que="ajustes.sinContestarPanelQue">
        <div className="pn-sel">
          <input
            className="pn-campo"
            type="url"
            inputMode="url"
            spellCheck={false}
            autoComplete="off"
            placeholder="http://panel:8080"
            value={panel}
            disabled={!c.activo}
            aria-label={t("ajustes.sinContestarPanel")}
            aria-invalid={panelMal}
            onChange={(e) => setPanel(e.target.value)}
            onBlur={salirPanel}
            onKeyDown={enter}
          />
          {panelMal ? (
            <p className="pn-error" role="alert">
              {t("ajustes.sinContestarPanelMal")}
            </p>
          ) : !c.panel ? (
            <p className="pn-nota" role="status">
              {t("ajustes.sinContestarSinPanel")}
            </p>
          ) : null}
        </div>
      </Dato>
    </div>
  );
}
