// «No usar modelos que entrenan con tus datos» (OpenCode). Va en Ajustes > OpenCode y en la parte de OpenCode de «¿Quién entrena con tus chats?».
// Se guarda con `modelos:cambiar`, así que también anda desde el celular. El estado se dice con palabras.
import { useEffect, useState } from "react";
import { CLAVE_ENTRENAN, FECHA_ENTRENAN } from "../../electron/opencode-entrenan";
import { fuentePaneles, type EstadoOpencodeUi } from "../datos/paneles";
import { refrescarModelos } from "../datos/modelos-vivos";
import { t, textoMain } from "../i18n";
import { mensaje } from "../puente";
import { Boton } from "../ui/componentes";

export function NoEntrenar() {
  const [e, setE] = useState<EstadoOpencodeUi["entrenan"]>(undefined);
  const [ocupado, setOcupado] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const leer = () => fuentePaneles.estadoOpencode().then((r) => setE(r.entrenan), (x) => setErr(mensaje(x)));
  useEffect(() => void leer(), []);
  if (!e) return err ? <p className="pn-error" role="alert">{textoMain(err)}</p> : null;
  const cambiar = async () => {
    setOcupado(true);
    setErr(null);
    try {
      await fuentePaneles.cambiarModelos([{ campo: CLAVE_ENTRENAN, antes: e.prendido, valor: !e.prendido }]);
      void refrescarModelos();
    } catch (x) {
      setErr(mensaje(x));
    }
    await leer();
    setOcupado(false);
  };
  const usados = e.usados.join(", ");
  return (
    <div className="oc-notas" data-no-entrenar>
      <div className="dsh-fila">
        <span>{t("ajustes.ocNoEntrenan")}</span>
        <Boton aria-pressed={e.prendido} disabled={ocupado} onClick={() => void cambiar()}>
          {t(e.prendido ? "ajustes.ocNoEntrenanSi" : "ajustes.ocNoEntrenanNo")}
        </Boton>
      </div>
      {usados ? <p className="ol-nota">{t(e.prendido ? "ajustes.ocNoEntrenanSalta" : "ajustes.ocNoEntrenanUsas", { modelos: usados })}</p> : null}
      <p className="ol-nota">{t("ajustes.ocNoEntrenanPie", { fecha: FECHA_ENTRENAN })}</p>
      {err ? <p className="pn-error" role="alert">{textoMain(err)}</p> : null}
    </div>
  );
}
