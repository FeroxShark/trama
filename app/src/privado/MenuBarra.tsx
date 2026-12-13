// Menú desplegable de comandos «/» para Privado: /compact, /clear, /plan y skills del init de claude.
import { useEffect, useRef } from "react";
import { t } from "../i18n/index.ts";
import type { SugerenciaPrivada } from "./comandos.ts";

type Props = {
  filas: readonly SugerenciaPrivada[];
  sel: number;
  alSeleccionar: (indice: number) => void;
  alElegir: (item: SugerenciaPrivada) => void;
};

export function MenuBarra({ filas, sel, alSeleccionar, alElegir }: Props) {
  const caja = useRef<HTMLDivElement>(null);
  const activo = Math.min(sel, Math.max(0, filas.length - 1));

  useEffect(() => {
    const nodo = caja.current?.children[activo] as HTMLElement | undefined;
    nodo?.scrollIntoView({ block: "nearest" });
  }, [activo]);

  if (!filas.length) return null;
  return <div className="pv-menu" ref={caja} role="listbox" aria-label={t("privado.comando.menu")}>
    {filas.map((item, k) => (
      <button
        key={item.nombre}
        type="button"
        role="option"
        aria-selected={k === activo}
        className="pv-menu-fila"
        onMouseDown={(e) => e.preventDefault()}
        onMouseEnter={() => alSeleccionar(k)}
        onClick={() => alElegir(item)}
      >
        <span className="pv-menu-nombre">
          /{item.nombre}
          {item.args && <i> {item.args}</i>}
        </span>
        <span className="pv-menu-desc">
          {item.clave ? t(item.clave) : (item.descripcion ?? "")}
        </span>
      </button>
    ))}
  </div>;
}
