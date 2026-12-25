// Monta «Qué cambió» cuando control.ts la abre, y el aviso corto de después. Lo pesado llega por import() desde ahí.
import { useEffect, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { t } from "../i18n";
import { useIdioma } from "../i18n/react";
import { estadoQueCambio, sacarAviso, salirQueCambio, suscribirQueCambio } from "./control";

const AVISO_MS = 5000;

export function PorteroQueCambio() {
  useIdioma();
  const { abierta, aviso } = useSyncExternalStore(suscribirQueCambio, estadoQueCambio, estadoQueCambio);
  useEffect(() => {
    if (!aviso) return;
    const id = setTimeout(sacarAviso, AVISO_MS);
    return () => clearTimeout(id);
  }, [aviso]);
  if (abierta) return createPortal(<abierta.Pantalla escenas={abierta.tanda.escenas} mas={abierta.tanda.mas} alSalir={salirQueCambio} />, document.body);
  if (!aviso) return null;
  return createPortal(
    <p className="qc-aviso" role="status">
      {t("qc.aviso")}
    </p>,
    document.body,
  );
}
