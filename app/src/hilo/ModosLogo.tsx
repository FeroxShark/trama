// El logo del botón del modelo hace el modo prendido (modos-logo.ts), pensado para leerse a 18 px sin la palabra: Ultracode son
// tres logos que giran, Fast una cola de cometa y plan una lista tildada. La palabra queda arriba, sobre el borde de la caja, sin
// mover nada (la del plan ya está en el renglón del permiso). La entrada se ve sólo cuando el modo se prende con el menú cerrado (en el celular la hoja tapa la caja); volver a un
// chat lo muestra ya puesto.
import { ListChecks } from "lucide-react";
import { useEffect, useLayoutEffect, useState, type ReactNode } from "react";
import { latir } from "../barra/latido";
import { t } from "../i18n";
import { prendidos, type ModoLogo } from "./modos-logo";
import "./modos-logo-estilos.css";

type Props = { chat: string; modelo: string; tapado: boolean; estado: Partial<Record<ModoLogo["id"], boolean>>; children: ReactNode };

export function ModosLogo({ chat, modelo, tapado, estado, children }: Props) {
  const ahora = prendidos(estado, modelo).map((m) => m.id).join(" ");
  const [visto, setVisto] = useState({ chat, ids: ahora, nuevos: "" });
  useEffect(() => {
    setVisto((v) => {
      if (v.chat !== chat) return { chat, ids: ahora, nuevos: "" };
      if (tapado || v.ids === ahora) return v;
      const antes = v.ids.split(" ");
      return { chat, ids: ahora, nuevos: ahora.split(" ").filter((x) => !antes.includes(x)).join(" ") };
    });
  }, [chat, ahora, tapado]);
  const modos = prendidos(Object.fromEntries(visto.ids.split(" ").map((id) => [id, true])), modelo);
  const gestos = modos.map((m) => m.gesto);
  // Lo que se repite lo mueve el reloj común (latido-compositor.ts), que lo frena sin foco, sin vista y con movimiento reducido.
  // En plan todo está detenido.
  const anda = (g: (typeof gestos)[number]) => gestos.includes(g) && !gestos.includes("plan");
  const gira = anda("equipo");
  const late = anda("estela");
  useLayoutEffect(() => latir(), [gira, late]);
  return (
    <>
      <span className="ml" data-gestos={gestos.join(" ") || undefined} data-entra={visto.nuevos || undefined}>
        {gestos.includes("estela") ? <span className={late ? "ml-estela ml-estela-mueve" : "ml-estela"} aria-hidden="true" /> : null}
        {/* La rueda está siempre: si el logo cambiara de padre, el que lo presta (LogoTrabaja) perdería la referencia. */}
        <span className={gira ? "ml-rueda ml-orbita-mueve" : "ml-rueda"}>
          <span className="ml-centro">{children}</span>
          {gestos.includes("equipo") ? (
            <>
              <span className="ml-socio" aria-hidden="true">
                {children}
              </span>
              <span className="ml-socio" aria-hidden="true">
                {children}
              </span>
            </>
          ) : null}
        </span>
        {gestos.includes("plan") ? (
          <span className="ml-plan" aria-hidden="true">
            <ListChecks strokeWidth={2.75} />
          </span>
        ) : null}
      </span>
      {modos.some((m) => !m.palabraAfuera) ? (
        <span className="ml-palabras" aria-hidden="true">
          {modos.filter((m) => !m.palabraAfuera).map((m) => (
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
