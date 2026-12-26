// Monta «Qué cambió» cuando control.ts la abre, y el aviso corto de después. Lo pesado llega por import() desde ahí.
import { useEffect, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { t } from "../i18n";
import { useIdioma } from "../i18n/react";
import { MODO } from "../modo";
import { estadoQueCambio, sacarAviso, salirQueCambio, suscribirQueCambio } from "./control";
import "./aviso-despues.css";

const AVISO_MS = 5000;
/** Más largo: al volver, «Actualizando Trama…» puede taparlo un momento. */
const ACTUALIZADA_MS = 8000;

export function PorteroQueCambio() {
  useIdioma();
  const { abierta, aviso } = useSyncExternalStore(suscribirQueCambio, estadoQueCambio, estadoQueCambio);
  useEffect(() => {
    if (!aviso) return;
    const id = setTimeout(sacarAviso, AVISO_MS);
    return () => clearTimeout(id);
  }, [aviso]);
  const [actualizada, setActualizada] = useState(MODO.actualizada);
  useEffect(() => {
    if (!actualizada || abierta) return;
    const id = setTimeout(() => setActualizada(false), ACTUALIZADA_MS);
    return () => clearTimeout(id);
  }, [actualizada, abierta]);
  if (abierta) return createPortal(<abierta.Pantalla escenas={abierta.tanda.escenas} mas={abierta.tanda.mas} alSalir={salirQueCambio} />, document.body);
  if (!aviso && !actualizada) return null;
  return createPortal(
    <p className="qc-aviso" role="status">
      {t(aviso ? "qc.aviso" : "qc.actualizada")}
    </p>,
    document.body,
  );
}
