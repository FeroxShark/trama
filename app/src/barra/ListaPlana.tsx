// La isla «Anteriores N», debajo de «Calientes» cuando la bandeja de proyectos dice «Todos»: los chats que no están en Calientes, planos
// (sin cabeceras de proyecto), en el orden de «Recientes / A-Z». Cada chat lleva su fila de siempre (`FilaLider` con sus workers, la que
// dibuja `dibujar`: así heredan el clic, el menú contextual, el renombrar y el teclado) y debajo el logo del proyecto con su nombre. Entre un
// chat y otro, aire: ni líneas ni cajas por fila; el elegido lleva `.isla-elegida`. Elegido un proyecto en la bandeja, esta isla no se dibuja:
// se ve sólo ese proyecto con su cabecera (`Carpeta`). La lógica: `lista-plana-logica.ts`.
import { memo, type CSSProperties, type ReactNode } from "react";
import { History } from "lucide-react";
import { t as tr } from "../i18n";
import { useIdioma } from "../i18n/react";
import { OTRAS } from "./claude-code";
import { LogoCab } from "./Logo";
import { totalPlanas, type EntradaPlana } from "./lista-plana-logica";
import { tonoRiel } from "./logo-logica";
import "./lista-plana.css";

type Props = {
  entradas: readonly EntradaPlana[];
  nombreDe: (proyecto: string) => string;
  /** ¿Es el chat que está abierto? */
  elegida: (e: EntradaPlana) => boolean;
  /** La fila del chat (su rama entera, con los workers); `proyecto` es la línea del logo y el nombre del proyecto, para ponerla bajo el título. */
  dibujar: (e: EntradaPlana, proyecto: ReactNode) => ReactNode;
};

export const ListaPlana = memo(function ListaPlana({ entradas, nombreDe, elegida, dibujar }: Props) {
  useIdioma();
  if (!entradas.length) return null;
  return (
    <section className="lista-plana isla" aria-label={tr("listaPlana.aria")}>
      <h3 className="lp-cab" data-tip={tr("listaPlana.tip")}>
        <History className="lp-ico" size={14} strokeWidth={2} aria-hidden="true" />
        <span className="lp-tit">{tr("listaPlana.titulo")}</span>
        <span className="lp-n">{totalPlanas(entradas)}</span>
      </h3>
      <ul className="lp-lista">
        {entradas.map((e) => {
          const nombre = nombreDe(e.proyecto);
          return (
            <li key={e.clave} className={elegida(e) ? "lp-fila isla-elegida" : "lp-fila"} data-proyecto={e.proyecto} style={{ "--h": tonoRiel(e.proyecto) } as CSSProperties}>
              {dibujar(
                e,
                <span className="lp-proy" data-tip={nombre}>
                  <LogoCab proyecto={e.proyecto} titulo={nombre} otras={e.proyecto === OTRAS} />
                  <span className="lp-proy-n">{nombre}</span>
                </span>,
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
});
