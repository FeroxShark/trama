// Miniaturas locales (sólo RAM) y chips de archivos adjuntos en la caja y en los mensajes de Privado.
import { memo } from "react";
import { FileText, X } from "lucide-react";
import { t } from "../i18n/index.ts";
import { nombreDeRuta, type AdjuntoPendiente } from "./adjuntos.ts";
import { Tooltip } from "../ui/apoyo.tsx";

/** Tira de archivos e imágenes pendientes en la caja antes de mandar el mensaje. */
export const AdjuntosCaja = memo(function AdjuntosCaja({
  lista,
  alQuitar,
}: {
  lista: readonly AdjuntoPendiente[];
  alQuitar: (id: number) => void;
}) {
  if (!lista.length) return null;
  return <div className="pv-adjuntos" role="list" aria-label={t("privado.adjuntos.lista")}>
    {lista.map((a) => (
      <div key={a.id} role="listitem" className={a.vista ? "pv-adjunto pv-adjunto-img" : "pv-adjunto"}>
        <Tooltip texto={a.nombre}>
          {a.vista ? (
            <img tabIndex={0} src={a.vista} alt={a.nombre} className="pv-adjunto-mini" />
          ) : (
            <span tabIndex={0} className="pv-adjunto-chip">
              <FileText size={13} aria-hidden />
              <span>{a.nombre}</span>
            </span>
          )}
        </Tooltip>
        <button
          type="button"
          className="pv-adjunto-x"
          aria-label={t("privado.adjuntos.quitar", { nombre: a.nombre })}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => alQuitar(a.id)}
        >
          <X size={11} strokeWidth={2.4} aria-hidden />
        </button>
      </div>
    ))}
  </div>;
});

/** Adjuntos ya mandados en un globo propio: muestra miniatura local si está en memoria de esta sesión. */
export const AdjuntosMensaje = memo(function AdjuntosMensaje({
  rutas,
  vistas,
}: {
  rutas: readonly string[];
  vistas: ReadonlyMap<string, string>;
}) {
  if (!rutas.length) return null;
  return <div className="pv-adjuntos pv-adjuntos-msg">
    {rutas.map((ruta, i) => {
      const nombre = nombreDeRuta(ruta);
      const vista = vistas.get(ruta);
      return vista ? (
        <Tooltip key={`${ruta}-${i}`} texto={nombre}>
          <figure tabIndex={0} className="pv-adjunto pv-adjunto-img">
            <img src={vista} alt={nombre} className="pv-adjunto-mini" />
          </figure>
        </Tooltip>
      ) : (
        <Tooltip key={`${ruta}-${i}`} texto={ruta}>
          <span tabIndex={0} className="pv-adjunto pv-adjunto-chip">
            <FileText size={13} aria-hidden />
            <span>{nombre}</span>
          </span>
        </Tooltip>
      );
    })}
  </div>;
});
