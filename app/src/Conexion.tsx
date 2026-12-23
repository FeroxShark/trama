import { useEffect, useState } from "react";
import { t } from "./i18n";
import { useIdioma } from "./i18n/react";
import { MODO } from "./modo";
import { main } from "./puente";

/**
 * Por la tailnet (el celular): se cayó la conexión con la PC y el puente la está reintentando
 * (electron/remoto-cliente.ts). Vuelve sola; al volver, la página se pone al día o se recarga.
 * En la ventana de la PC aparece sólo si es cliente del motor (electron/ventana-cliente.ts) y el motor se
 * fue (se reinicia, lo mataron): vuelve sola, igual. Con `"vieja"` (electron/llave.ts `VENTANA_VIEJA`) no vuelve: esta ventana
 * es de antes de actualizar y el motor no la acepta, así que dice que hay que cerrar y abrir Trama.
 */
export function Conexion() {
  useIdioma();
  const [estado, setEstado] = useState<"bien" | "caida" | "vieja">(MODO.captura === "conexion" ? (MODO.variante === "vieja" ? "vieja" : "caida") : "bien");
  useEffect(() => main?.conexion?.alCambiar((ok) => setEstado(ok === false ? "caida" : ok === "vieja" ? "vieja" : "bien")), []);
  const caida = estado !== "bien";
  return (
    <div className="cx" data-caida={caida || undefined} role="status" aria-hidden={!caida}>
      {t(estado === "vieja" ? "remoto.ventanaVieja" : MODO.cliente ? "remoto.reconectandoMotor" : "remoto.reconectando")}
    </div>
  );
}
