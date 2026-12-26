// Los paneles del pie de la barra (Ajustes, Ramas, Estadísticas, Tablero): ocupan
// el lado derecho, donde va la conversación. Esc o "Volver" los cierra.
import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState, type ComponentType } from "react";
import { useFoco } from "../foco";
import { alPedirCierre } from "./ajustes-nav";
import type { PropsRamas } from "./Ramas";
import type { PropsTablero } from "./Tablero";
import type { ChatsRegistro } from "./Registro";
import { AvisoLecciones } from "./Lecciones";
import { t, type ClaveSola } from "../i18n";
import { useIdioma } from "../i18n/react";
import { Fijo } from "../i18n/Fijo";
import { Lado } from "../hilo/Lado";
import type { PuentePrivado } from "../privado/tipos";
import { traer } from "../perezoso";
import "./paneles.css";
import "./lavado.css";
import "./ajustes-vidrio.css";
import "./paneles-vidrio.css";

// Ajustes, Ramas, Estadísticas, el Tablero y Privado se cargan al abrirse (chunk aparte): no pesan en el arranque.
const Ramas = lazy(() => traer("Ramas", () => import("./Ramas")).then((m) => ({ default: m.Ramas })));
const Tablero = lazy(() => traer("Tablero", () => import("./Tablero")).then((m) => ({ default: m.Tablero })));
const TableroNuevo = lazy(() => traer("TableroNuevo", () => import("./TableroNuevo")).then((m) => ({ default: m.TableroNuevo })));
const Estadisticas = lazy(() => traer("Estadisticas", () => import("./Estadisticas")).then((m) => ({ default: m.Estadisticas })));
const Registro = lazy(() => traer("Registro", () => import("./Registro")).then((m) => ({ default: m.Registro })));
const Privado = lazy(() => traer("Privado", () => import("../privado/Privado")).then((m) => ({ default: m.Privado })));

/** El módulo de Ajustes ya bajado: se dibuja en el mismo cuadro que el panel. Por `lazy` React muestra antes el hueco y lo deja 300 ms. */
let ajustesListo: ComponentType | null = null;
const traerAjustes = () => import("./Ajustes").then((m) => ({ default: (ajustesListo = m.Ajustes) }));
const AjustesPerezoso = lazy(() => traer("Ajustes", traerAjustes));
/** Baja Ajustes sin mostrarlo (en un rato libre, o al ir hacia su botón). */
export const precargarAjustes = () => void traerAjustes().catch(() => undefined);

function Ajustes() {
  // Se elige al montar: pasar del perezoso al directo a mitad de camino lo desmontaría.
  const [Directo] = useState(() => ajustesListo);
  return Directo ? (
    <Directo />
  ) : (
    <Suspense fallback={null}>
      <AjustesPerezoso />
    </Suspense>
  );
}

export type CualPanel = "ajustes" | "ramas" | "estadisticas" | "registro" | "tablero" | "privado";

export const PANELES: Record<CualPanel, ClaveSola> = {
  ajustes: "panel.ajustes",
  ramas: "panel.ramas",
  estadisticas: "panel.estadisticas",
  registro: "panel.registro",
  tablero: "panel.tablero",
  privado: "panel.privado",
};

type Props = {
  cual: CualPanel;
  puentePrivado: PuentePrivado | undefined;
  barraAbierta: boolean;
  alAlternarBarra: () => void;
  alVolver: () => void;
  ramas: PropsRamas;
  tablero: PropsTablero;
  chats: ChatsRegistro;
};

export function Panel({ cual, puentePrivado, barraAbierta, alAlternarBarra, alVolver, ramas, tablero, chats }: Props) {
  useIdioma();
  // El foco entra al panel al abrirlo (Tab sigue por su contenido) y, al cerrarlo, vuelve al botón del pie que lo abrió; Esc lo maneja la barra.
  const raiz = useRef<HTMLElement>(null);
  useFoco(raiz, { atrapar: false, enfocar: "raiz" });
  useEffect(() => alPedirCierre(alVolver), [alVolver]);
  // Los menús de Ajustes se dibujan en `body`: la marca les llega desde ahí sin un `:has` (#2440).
  useLayoutEffect(() => {
    if (cual !== "ajustes") return;
    document.body.dataset.ajustes = "";
    return () => void delete document.body.dataset.ajustes;
  }, [cual]);
  const lado = barraAbierta ? t("panel.ocultarBarra") : t("panel.mostrarBarra");
  return (
    <main ref={raiz} className="hilo pn-main" data-panel={cual} tabIndex={-1} aria-label={t(PANELES[cual])}>
      <header className="migas">
        <Lado etq={lado} alAlternar={alAlternarBarra} />
        <div className="ruta" data-desliza>
          <b>{t(PANELES[cual])}</b>
        </div>
        <button type="button" className="btn2 pn-volver" onClick={alVolver}>
          <Fijo k="panel.volver" /> <kbd>Esc</kbd>
        </button>
      </header>
      <div className="conv-zona">
        {/* La clave: al cambiar de panel el contenido entra de nuevo. */}
        <div key={cual} className={cual === "tablero" ? "pn pn-tablero" : cual === "ajustes" ? "pn pn-ajustes" : cual === "privado" ? "pn pn-privado" : cual === "registro" ? "pn pn-registro" : "pn"} data-desliza>
          {cual === "privado" ? (
            puentePrivado ? (
              <Suspense fallback={null}>
                <Privado puente={puentePrivado} />
              </Suspense>
            ) : null
          ) : cual === "ajustes" ? (
            <Ajustes />
          ) : cual === "ramas" ? (
            <Suspense fallback={null}>
              <Ramas {...ramas} />
            </Suspense>
          ) : cual === "estadisticas" ? (
            <Suspense fallback={null}>
              <Estadisticas />
            </Suspense>
          ) : cual === "registro" ? (
            <Suspense fallback={null}>
              <Registro chats={chats} />
            </Suspense>
          ) : (
            // El tablero nuevo (lo que le toca al usuario); el kanban de siempre es su pestaña "Todo".
            <>
              <AvisoLecciones />
              <Suspense fallback={null}>
                <TableroNuevo todo={<Tablero {...tablero} />} carpetas={tablero.carpetas} lideres={tablero.lideres} alRedactar={tablero.alRedactar} avisar={tablero.avisar} />
              </Suspense>
            </>
          )}
        </div>
      </div>
    </main>
  );
}
