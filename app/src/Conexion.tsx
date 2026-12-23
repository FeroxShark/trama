import { useConexionPc } from "./conexion-pc";
import { t } from "./i18n";
import { useIdioma } from "./i18n/react";
import { MODO } from "./modo";

/**
 * Por la tailnet (el celular): se cayó la conexión con la PC y el puente la está reintentando
 * (electron/remoto-cliente.ts). Vuelve sola; al volver, la página se pone al día o se recarga.
 * En la ventana de la PC aparece sólo si es cliente del motor (electron/ventana-cliente.ts) y el motor se
 * fue (se reinicia, lo mataron): vuelve sola, igual. Con `"vieja"` (electron/llave.ts `VENTANA_VIEJA`) no vuelve: esta ventana
 * es de antes de actualizar y el motor no la acepta, así que dice que hay que cerrar y abrir Trama.
 * Con la lista del celular a la vista lo dice su píldora y este cartel no se dibuja (barra/pildora-celular.css).
 */
export function Conexion() {
  useIdioma();
  const { estado } = useConexionPc();
  const caida = estado !== "bien";
  return (
    <div className="cx" data-caida={caida || undefined} role="status" aria-hidden={!caida}>
      {t(estado === "vieja" ? "remoto.ventanaVieja" : MODO.cliente ? "remoto.reconectandoMotor" : "remoto.reconectando")}
    </div>
  );
}
