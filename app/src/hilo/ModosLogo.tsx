// El logo del botón del modelo muestra el modo prendido (modos-logo.ts) sin dejar de ser el logo: entero y derecho, con marcas
// chicas alrededor. Ultracode son dos logos chiquitos que lo rodean (su equipo), Fast dos rayas de velocidad a la izquierda y plan una
// lista tildada en la esquina. La palabra va adentro del botón, en un segundo renglón bajo el modelo (la del plan ya está en el renglón
// del permiso). La entrada se ve sólo cuando el modo se prende con el menú cerrado (en el celular la hoja tapa la caja); volver a un
// chat lo muestra ya puesto.
import { ListChecks } from "lucide-react";
import { useEffect, useLayoutEffect, useState, type ReactNode } from "react";
import { latir } from "../barra/latido";
import { t } from "../i18n";
import { prendidos, type ModoLogo } from "./modos-logo";
import "./modos-logo-estilos.css";

type Props = {
  chat: string;
  modelo: string;
  tapado: boolean;
  estado: Partial<Record<ModoLogo["id"], boolean>>;
  /** El logo. */
  children: ReactNode;
  /** El renglón del botón del modelo (nombre y esfuerzo): el logo va en su casa y las palabras debajo. Sin él, sólo el logo. */
  linea?: ReactNode;
};

export function ModosLogo({ chat, modelo, tapado, estado, children, linea }: Props) {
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
  // En plan todo está detenido. Con Fast, el equipo se corre a la derecha y no gira: cruzaría las rayas.
  const anda = (g: (typeof gestos)[number]) => gestos.includes(g) && !gestos.includes("plan");
  const late = anda("estela");
  const gira = anda("equipo") && !late;
  useLayoutEffect(() => latir(), [gira, late]);
  const logo = (
    <span className="ml" data-gestos={gestos.join(" ") || undefined} data-entra={visto.nuevos || undefined}>
      {gestos.includes("estela") ? <span className={late ? "ml-estela ml-estela-mueve" : "ml-estela"} aria-hidden="true" /> : null}
      {/* El logo no cambia nunca de padre: el que lo presta (LogoTrabaja) perdería la referencia. */}
      <span className="ml-centro">{children}</span>
      {gestos.includes("equipo") ? (
        <span className={gira ? "ml-rueda ml-orbita-mueve" : "ml-rueda"} aria-hidden="true">
          <span className="ml-socio">{children}</span>
          <span className="ml-socio">{children}</span>
        </span>
      ) : null}
      {gestos.includes("plan") ? (
        <span className="ml-plan" aria-hidden="true">
          <ListChecks strokeWidth={3} />
        </span>
      ) : null}
    </span>
  );
  const palabras = modos.some((m) => !m.palabraAfuera) ? (
    <span className="ml-palabras" aria-hidden="true">
      {modos.filter((m) => !m.palabraAfuera).map((m) => (
        <span key={m.id} className="ml-palabra" data-modo-logo={m.id} data-entra={visto.nuevos.split(" ").includes(m.id) || undefined}>
          <m.icono size={10} strokeWidth={2.4} />
          {t(m.palabra)}
        </span>
      ))}
    </span>
  ) : null;
  if (linea === undefined) return logo;
  return (
    <>
      <span className="cm-casa">
        <span className="cm-hueco" aria-hidden="true" />
        {logo}
      </span>
      <span className="ml-texto">
        <span className="ml-linea">{linea}</span>
        {palabras}
      </span>
    </>
  );
}
