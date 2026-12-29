// El logo del botón del modelo hace el modo prendido: equipo que orbita, estela o lista de plan (modos-logo.ts), y su palabra
// queda arriba, sobre el borde de la caja, sin mover nada. La entrada se ve sólo cuando el modo se prende con el menú cerrado
// (en el celular la hoja tapa la caja); volver a un chat lo muestra ya puesto.
import { useEffect, useState, type ReactNode } from "react";
import { t } from "../i18n";
import { prendidos, type ModoLogo } from "./modos-logo";
import "./modos-logo-estilos.css";

type Props = { chat: string; tapado: boolean; estado: Partial<Record<ModoLogo["id"], boolean>>; children: ReactNode };

export function ModosLogo({ chat, tapado, estado, children }: Props) {
  const ahora = prendidos(estado).map((m) => m.id).join(" ");
  const [visto, setVisto] = useState({ chat, ids: ahora, nuevos: "" });
  useEffect(() => {
    setVisto((v) => {
      if (v.chat !== chat) return { chat, ids: ahora, nuevos: "" };
      if (tapado || v.ids === ahora) return v;
      const antes = v.ids.split(" ");
      return { chat, ids: ahora, nuevos: ahora.split(" ").filter((x) => !antes.includes(x)).join(" ") };
    });
  }, [chat, ahora, tapado]);
  const modos = prendidos(Object.fromEntries(visto.ids.split(" ").map((id) => [id, true])));
  const gestos = modos.map((m) => m.gesto);
  return (
    <>
      <span className="ml" data-gestos={gestos.join(" ") || undefined} data-entra={visto.nuevos || undefined}>
        {gestos.includes("estela") ? (
          <span className="ml-estela" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
        ) : null}
        <span className="ml-centro">{children}</span>
        {gestos.includes("equipo") ? (
          <span className="ml-orbita" aria-hidden="true">
            <span>{children}</span>
            <span>{children}</span>
            <span>{children}</span>
          </span>
        ) : null}
        {gestos.includes("plan") ? (
          <span className="ml-plan" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
        ) : null}
      </span>
      {modos.length ? (
        <span className="ml-palabras" aria-hidden="true">
          {modos.map((m) => (
            <span key={m.id} className="ml-palabra" data-modo-logo={m.id} data-entra={visto.nuevos.split(" ").includes(m.id) || undefined}>
              <m.icono size={11} strokeWidth={2.4} />
              {t(m.palabra)}
            </span>
          ))}
        </span>
      ) : null}
    </>
  );
}
