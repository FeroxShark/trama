// Ajustes > Privado: las dos salidas del chat (internet, y «Consultar a Claude» con su lista de lo que nunca sale). Se guardan dentro de la
// bóveda (electron/privado/delegar.ts), así que sólo se ven y se cambian con Privado abierto. La lista arranca escondida:
// esta ventana no se oscurece para las capturas como la de Privado.
import { useEffect, useId, useState } from "react";
import { Check, CircleAlert } from "lucide-react";
import { t } from "../i18n";
import type { PuentePrivado } from "../privado/tipos.ts";
import { Boton, Interruptor } from "../ui/componentes";
import type { FilaDato } from "./AjustesEditar";

type Valores = { activa: boolean; prohibidas: string[]; disponible: boolean; internet: boolean };

export function AjustesConsultas({ Dato, puente, abierta }: { Dato: FilaDato; puente: PuentePrivado; abierta: boolean }) {
  const id = useId();
  const [valores, setValores] = useState<Valores | null>(null);
  const [lista, setLista] = useState<string | null>(null);
  const [aviso, setAviso] = useState<"guardada" | "falla" | null>(null);

  useEffect(() => {
    let sigue = true;
    const olvidar = () => {
      setValores(null);
      setLista(null);
      setAviso(null);
    };
    if (!abierta) return olvidar();
    void puente.consultas().then(
      (r) => {
        if (sigue && r.ok) setValores(r);
      },
      () => undefined,
    );
    const salir = puente.alEvento((e) => {
      if (e.tipo === "bloqueada") olvidar();
    });
    return () => {
      sigue = false;
      salir();
    };
  }, [puente, abierta]);

  const guardar = (parcial: { activa?: boolean; prohibidas?: string[]; internet?: boolean }) => {
    if (!valores) return;
    setAviso(null);
    void puente.ajustarConsultas(parcial).then(
      async (r) => {
        const leido = await puente.consultas();
        if (leido.ok) setValores(leido);
        if (!r.ok) setAviso("falla");
        else if (parcial.prohibidas) {
          setLista(null);
          setAviso("guardada");
        }
      },
      () => setAviso("falla"),
    );
  };

  return (
    <>
      <Dato nombre="aj.privado.internet" que="aj.privado.internetQue">
        <div className="pn-sel">
          <Interruptor activo={valores?.internet ?? true} disabled={!valores} aria-label={t("aj.privado.internet")} alCambiar={(internet) => guardar({ internet })} />
        </div>
        {!valores ? <span className="pn-nota">{t("aj.privado.consultasCerrada")}</span> : null}
      </Dato>

      <Dato nombre="aj.privado.consultas" que="aj.privado.consultasQue">
        <div className="pn-sel">
          <Interruptor activo={valores?.activa === true} disabled={!valores?.disponible} aria-label={t("aj.privado.consultas")} alCambiar={(activa) => guardar({ activa })} />
        </div>
        {!valores ? <span className="pn-nota">{t("aj.privado.consultasCerrada")}</span> : null}
        {valores && !valores.disponible ? (
          <span className="pn-error">
            <CircleAlert size={14} strokeWidth={2} aria-hidden="true" /> {t("aj.privado.consultasNo")}
          </span>
        ) : null}
      </Dato>

      <Dato nombre="aj.privado.prohibidas" que="aj.privado.prohibidasQue">
        {!valores ? (
          <span className="pn-nota">{t("aj.privado.consultasCerrada")}</span>
        ) : lista === null ? (
          <div className="pn-car-col">
            <div>
              <Boton onClick={() => { setAviso(null); setLista(valores.prohibidas.join("\n")); }}>
                {t("aj.privado.prohibidasVer", { n: String(valores.prohibidas.length) })}
              </Boton>
            </div>
          </div>
        ) : (
          <div className="pn-car-col">
            <label className="pn-nota" htmlFor={id}>{t("aj.privado.prohibidasUna")}</label>
            <textarea id={id} className="pn-campo" rows={6} spellCheck={false} autoComplete="off" value={lista} onChange={(e) => setLista(e.target.value)} />
            <div className="pn-sel">
              <Boton primario onClick={() => guardar({ prohibidas: lista.split("\n") })}>{t("aj.privado.prohibidasGuardar")}</Boton>
              <Boton onClick={() => setLista(null)}>{t("aj.privado.prohibidasCerrar")}</Boton>
            </div>
          </div>
        )}
        {aviso === "guardada" ? (
          <div className="pn-car-estado" role="status">
            <Check size={14} strokeWidth={2.2} aria-hidden="true" /> {t("aj.privado.prohibidasOk")}
          </div>
        ) : aviso === "falla" ? (
          <div className="pn-error" role="alert">
            <CircleAlert size={14} strokeWidth={2} aria-hidden="true" /> {t("aj.privado.guardarFalla")}
          </div>
        ) : null}
      </Dato>
    </>
  );
}
