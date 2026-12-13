// Miniaturas locales (sólo RAM) y chips de archivos adjuntos en la caja y en los mensajes de Privado.
import { memo } from "react";
import { FileText, X } from "lucide-react";
import { t } from "../i18n/index.ts";
import { nombreDeRuta, type AdjuntoPendiente } from "./adjuntos.ts";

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
      <div key={a.id} role="listitem" className={a.vista ? "pv-adjunto pv-adjunto-img" : "pv-adjunto"} title={a.nombre}>
        {a.vista ? (
          <img src={a.vista} alt={a.nombre} className="pv-adjunto-mini" />
        ) : (
          <span className="pv-adjunto-chip">
            <FileText size={13} aria-hidden />
            <span>{a.nombre}</span>
          </span>
        )}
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
        <figure key={`${ruta}-${i}`} className="pv-adjunto pv-adjunto-img" title={nombre}>
          <img src={vista} alt={nombre} className="pv-adjunto-mini" />
        </figure>
      ) : (
        <span key={`${ruta}-${i}`} className="pv-adjunto pv-adjunto-chip" title={ruta}>
          <FileText size={13} aria-hidden />
          <span>{nombre}</span>
        </span>
      );
    })}
  </div>;
});
