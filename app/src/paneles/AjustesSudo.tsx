// Ajustes > General > «Historial de sudo»: lo que los líderes pidieron correr con sudo, quién lo pidió y cómo terminó, y el aviso de las
// contraseñas que fallaron en las últimas 24 h (también las de actualizar desde el celular). Lo lee el núcleo de la auditoría en disco
// (electron/sudo-historial.ts); acá no se borra ni se prende nada. Con el panel de sudo apagado y sin nada anotado, la fila no existe.
import { useEffect, useState } from "react";
import { Check, Clock, TriangleAlert, X, type LucideIcon } from "lucide-react";
import { escaparInvisibles } from "../../electron/sudo-comando";
import type { EstadoSudo, HistorialSudo, RegistroSudoVista } from "../../electron/sudo-historial";
import { Reloj } from "../barra/piezas";
import { fuente } from "../datos/fuente";
import { useSabido } from "../datos/sabido";
import { DestrabarSudo, FallidasSudo } from "../hilo/TarjetaSudo";
import { t } from "../i18n";
import { useIdioma } from "../i18n/react";
import { MODO } from "../modo";
import { pintorHace } from "../tiempo";
import type { FilaDato } from "./AjustesEditar";
import "./novedades-ajustes.css";
import "./sudo-ajustes.css";

const ICONOS: Record<EstadoSudo, LucideIcon> = { ejecutado: Check, rechazado: X, vencido: Clock, clave_incorrecta: TriangleAlert, clave_rechazada: TriangleAlert, sin_respuesta: TriangleAlert };

function Fila({ r }: { r: RegistroSudoVista }) {
  const Icono = r.estado === "ejecutado" && r.codigo ? TriangleAlert : ICONOS[r.estado];
  // El «comando» de actualizar desde el celular (`COMANDO_CELULAR`) no es uno: se dice en palabras.
  const celular = r.comando === "trama:actualizar";
  // Lo del tablero (`tablero-<item>:<n>`, sudo-espera.ts) lo pudo escribir cualquiera, pero se sabe de qué item salió.
  const item = /^tablero-(\d+):/.exec(r.id)?.[1];
  const quien = item ? t("sudo.histTablero", { n: item }) : !r.origen || celular ? null : r.origen.comprobado ? r.origen.nombre || null : t("sudo.histDesconocido");
  return (
    <li className="sh-fila" data-estado={r.estado}>
      <div className="sh-cab">
        <span className="sh-estado">
          <Icono size={14} strokeWidth={2.2} aria-hidden="true" />
          {r.estado === "ejecutado" && r.codigo ? t("sudo.est.fallo", { codigo: r.codigo }) : t(`sudo.est.${r.estado}`)}
        </span>
        <span className="sh-meta">
          {quien ? <span data-desconocido={r.origen?.comprobado ? undefined : ""}>{quien}</span> : null}
          <span>{r.maquina}</span>
          {r.editado ? <span>{t("sudo.editado")}</span> : null}
          <Reloj pintor={pintorHace(r.ts / 1000)} />
        </span>
      </div>
      {celular ? <span className="sh-celular">{t("sudo.desdeCelular")}</span> : <code className="sh-cmd">{escaparInvisibles(r.comando)}</code>}
    </li>
  );
}

export function AjustesSudo({ Dato }: { Dato: FilaDato }) {
  useIdioma();
  const [h, setH] = useSabido<HistorialSudo | null>("sudo", null);
  useEffect(() => {
    let vivo = true;
    void fuente.historialSudo().then((x) => vivo && setH(x));
    return () => void (vivo = false);
  }, []);
  /** Lo que queda después de destrabar. */
  const [queda, setQueda] = useState<string | null>(null);
  const captura = MODO.captura === "ajustes-sudo";
  const cargado = h !== null;
  useEffect(() => {
    if (cargado && captura) document.querySelector('[data-opc="sudo.hist"]')?.scrollIntoView({ block: "start" });
  }, [cargado, captura]);
  if (!h || (!h.encendido && !h.trabado && h.registros.length === 0)) return null;
  return (
    <>
      <Dato nombre="sudo.hist" que="sudo.histQue">
        {h.registros.length === 0 ? <span className="pn-nota">{t("sudo.histVacio")}</span> : null}
      </Dato>
      {h.trabado || queda || h.fallidas > 0 || !h.encendido || h.registros.length > 0 ? (
        <div className="sh-pie">
          {h.trabado ? (
            <div className="tsudo-error" role="alert" data-sudo-trabado="">
              <TriangleAlert size={15} strokeWidth={2.2} aria-hidden="true" />
              <span className="tsudo-error-txt">{t("sudo.claveTrabadaAca")}</span>
              <DestrabarSudo
                alListo={(e) => {
                  if (e?.clave === "trabada") return;
                  setH({ ...h, trabado: false });
                  setQueda(e?.minutos ? t("sudo.destrabado", { min: e.minutos }) : null);
                }}
              />
            </div>
          ) : null}
          {queda ? (
            <p className="pn-nota" role="status">
              {queda}
            </p>
          ) : null}
          <FallidasSudo n={h.fallidas} />
          {h.encendido ? null : <div className="pn-nota">{t("sudo.histApagado")}</div>}
          {h.registros.length > 0 ? (
            <details className="nov-ver" open={captura || undefined}>
              <summary>{t("sudo.histUltimos", { n: h.registros.length })}</summary>
              <ul className="sh-lista">
                {h.registros.map((r, i) => (
                  <Fila key={`${r.id}-${r.ts}-${i}`} r={r} />
                ))}
              </ul>
            </details>
          ) : null}
        </div>
      ) : null}
    </>
  );
}
