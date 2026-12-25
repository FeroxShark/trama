// Los avisos viven arriba del riel, junto a «Trama»; al pie de la lista de chats no queda ninguno. Con el riel ancho, las pastillas
// («Actualizar», «Novedades») van en la cabecera y lo demás en una línea cada uno, debajo. Con el riel angosto (y en el celular) no hay
// lugar: un punto sobre el logo, y tocarlo abre un menú con esas mismas líneas. Es un solo árbol en los dos modos (lo acomoda
// `avisos-riel.css`): cambiar de ancho no vuelve a montar ningún aviso ni le hace perder lo que estaba contando.
import { memo, useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { MODO } from "../modo";
import { soloCierra } from "../toque-afuera";
import { AvisoClaude } from "./AvisoClaude";
import { AvisoLimpieza } from "./AvisoLimpieza";
import { AvisoNovedades } from "./AvisoNovedades";
import { AvisoPath } from "./AvisoPath";
import { AvisoProgramados } from "./AvisoProgramados";
import { AvisoSetup } from "./AvisoSetup";
import { AvisoSudo } from "./AvisoSudo";
import { AvisoTrabas } from "./AvisoTrabas";
import { AvisoVuelta } from "./AvisoVuelta";
import { AvisoWorkers } from "./AvisoWorkers";
import { carcasaActualiza } from "../carcasa";
import { AvisoMaquinas } from "./Maquina";
import { Pc } from "./Pc";
import { Reinicio } from "./Reinicio";
import { TejidoWindows } from "./TejidoWindows";
import "./avisos-riel.css";

/** `trama`: falso en la carcasa de Windows, que actualiza el .exe con lo suyo (Ajustes > Trama para Windows). */
/** `celular`: la lista del teléfono, donde Actualizar es su propia pantalla (AvisoCelu.tsx, en la cabecera); en la computadora se cuenta en la cabecera de la barra (CabeceraAct.tsx). */
export const AvisosRiel = memo(function AvisosRiel({ trama, celular = false }: { trama: boolean; celular?: boolean }) {
  return (
    <>
      <div className="ra-pas">
        <Reinicio />
        {trama && !celular ? <AvisoClaude cual="trama" tejido /> : null}
        {carcasaActualiza && !celular ? <TejidoWindows /> : null}
        <AvisoNovedades />
      </div>
      <div className="ra-lin">
        <AvisoSudo />
        <AvisoMaquinas />
        <Pc />
        <AvisoClaude />
        <AvisoClaude cual="agy" />
        <AvisoClaude cual="codex" />
        <AvisoWorkers />
        <AvisoProgramados />
        <AvisoVuelta />
        <AvisoTrabas />
        <AvisoLimpieza />
        <AvisoPath />
        <AvisoSetup />
      </div>
    </>
  );
});

/**
 * El menú de avisos del riel angosto. `caja` envuelve la cabecera y los avisos. `hay`: queda algún aviso (lo mira el DOM: cada aviso
 * decide solo si se dibuja). Lo que se abre solo (volvió a la versión anterior, `pa` fuera del PATH, la nueva ya instalada) abre el
 * menú: no puede quedar escondido. Al cerrarlo se pliegan sus globitos, que si no seguirían atrapando el teclado sin verse.
 */
export function useMenuAvisos(caja: RefObject<HTMLDivElement | null>, angosto: boolean) {
  const [hay, setHay] = useState(false);
  const [pedido, setPedido] = useState(MODO.variante?.includes("avisos-menu") === true);
  const habia = useRef(false);
  useEffect(() => {
    const el = caja.current;
    if (!el) return;
    let conDialogo = false;
    const mirar = () => {
      const queda = el.querySelector(".ra-pas > *, .ra-lin > *") !== null;
      setHay(queda);
      if (habia.current && !queda) setPedido(false);
      habia.current = queda;
      const dialogo = el.querySelector('.riel-avisos [role="dialog"]') !== null;
      if (angosto && dialogo && !conDialogo) setPedido(true);
      conDialogo = dialogo;
    };
    mirar();
    const ojo = new MutationObserver(mirar);
    ojo.observe(el, { childList: true, subtree: true });
    return () => ojo.disconnect();
  }, [caja, angosto]);

  const abierto = pedido && angosto && hay;
  const cerrar = useCallback(() => {
    caja.current?.querySelectorAll<HTMLElement>('.riel-avisos [aria-expanded="true"]').forEach((b) => b.click());
    setPedido(false);
  }, [caja]);
  useEffect(() => {
    if (!abierto) return;
    const afuera = (e: PointerEvent) => {
      // Lo que va encima de todo (`data-encima`: «Qué cambió», salir) no es «afuera».
      if (caja.current?.contains(e.target as Node) || (e.target as Element).closest?.("[data-encima]")) return;
      soloCierra(e);
      cerrar();
    };
    const tecla = (e: KeyboardEvent) => {
      // Con un globito abierto, Esc es de él.
      if (e.key !== "Escape" || caja.current?.querySelector('[role="dialog"]') || document.querySelector("[data-encima]")) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      cerrar();
      caja.current?.querySelector<HTMLElement>(".riel-logo")?.focus();
    };
    addEventListener("pointerdown", afuera, true);
    addEventListener("keydown", tecla, true);
    return () => {
      removeEventListener("pointerdown", afuera, true);
      removeEventListener("keydown", tecla, true);
    };
  }, [abierto, caja, cerrar]);

  const alternar = useCallback(() => {
    if (abierto) return cerrar();
    setPedido(true);
    requestAnimationFrame(() => caja.current?.querySelector<HTMLElement>(".riel-avisos button")?.focus({ preventScroll: true }));
  }, [abierto, caja, cerrar]);

  return { hay, abierto, alternar, cerrar };
}
