// «No usar modelos que entrenan con tus datos» (OpenCode). Va en Ajustes > OpenCode y en la parte de OpenCode de «¿Quién entrena con tus chats?».
// Se guarda con `modelos:cambiar`, así que también anda desde el celular. El estado se dice con palabras.
import { useEffect, useState } from "react";
import { CLAVE_ENTRENAN, FECHA_ENTRENAN } from "../../electron/opencode-entrenan";
import { fuentePaneles, type EstadoOpencodeUi } from "../datos/paneles";
import { refrescarModelos } from "../datos/modelos-vivos";
import { t, textoMain } from "../i18n";
import { main, mensaje } from "../puente";
import { Boton } from "../ui/componentes";

export function NoEntrenar() {
  const [e, setE] = useState<EstadoOpencodeUi["entrenan"]>(undefined);
  const [ocupado, setOcupado] = useState(false);
  /** Desde el celular sólo se prende; lo dice el motor. */
  const [celular, setCelular] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [sinConexion, setSinConexion] = useState(() => typeof navigator !== "undefined" && navigator.onLine === false);
  const leer = () => fuentePaneles.estadoOpencode().then((r) => setE(r.entrenan), (x) => setErr(mensaje(x)));
  useEffect(() => {
    void leer();
    void fuentePaneles.modelos().then((m) => setCelular(m.soloPc === true), () => {});
    const offMain = main?.conexion?.alCambiar((c) => setSinConexion(c === false || c === "vieja"));
    const alCaer = () => setSinConexion(true);
    const alVolver = () => setSinConexion(false);
    window.addEventListener("offline", alCaer);
    window.addEventListener("online", alVolver);
    return () => {
      offMain?.();
      window.removeEventListener("offline", alCaer);
      window.removeEventListener("online", alVolver);
    };
  }, []);
  if (!e) return err ? <p className="pn-error" role="alert">{textoMain(err)}</p> : null;
  const cambiar = async () => {
    if (sinConexion) return setErr(t("error.sinConexion"));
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
        <Boton aria-pressed={e.prendido} disabled={ocupado || sinConexion || (celular && e.prendido)} onClick={() => void cambiar()}>
          {t(e.prendido ? "ajustes.ocNoEntrenanSi" : "ajustes.ocNoEntrenanNo")}
        </Boton>
      </div>
      {celular && e.prendido ? <p className="ol-nota">{t("ajustes.ocNoEntrenanSoloPc")}</p> : null}
      {usados ? <p className="ol-nota">{t(e.prendido ? "ajustes.ocNoEntrenanSalta" : "ajustes.ocNoEntrenanUsas", { modelos: usados })}</p> : null}
      <p className="ol-nota">{t("ajustes.ocNoEntrenanPie", { fecha: FECHA_ENTRENAN })}</p>
      {sinConexion ? <p className="pn-error" role="alert">{t("error.sinConexion")}</p> : err ? <p className="pn-error" role="alert">{textoMain(err)}</p> : null}
    </div>
  );
}
