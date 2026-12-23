// Trama en dos máquinas: dónde corre cada chat y qué pasa con la otra. Todo esto sale sólo si hay más de una máquina
// configurada (con una sola, nada cambia). El ícono dice qué equipo es y al lado va su nombre; qué ícono y qué nombre lo
// decide `maquinas-puras.ts`. El aviso de la barra sale sólo si la otra no está del todo bien: "sin conexión" (sus filas no
// están) u "otra versión · sólo lectura" (se ven, pero nada se le manda).
import { memo, type CSSProperties } from "react";
import { Computer, Laptop, Monitor, Server, Unplug, type LucideIcon } from "lucide-react";
import type { Opcion } from "../hilo/Selector";
import { t } from "../i18n";
import { useIdioma } from "../i18n/react";
import { conAviso, hayVarias, maquinaDe, opcionesMaquina, otraMaquina, useMaquinas } from "../maquinas";
import { tipoMaquina, type TipoMaquina, type VistaMaquina } from "../maquinas-puras";
import type { Maquinas } from "../datos/fuente";
import "./donde-corre.css";

const ICONOS: Record<TipoMaquina, LucideIcon> = { laptop: Laptop, pc: Monitor, servidor: Server, otra: Computer };

/** El equipo: notebook, monitor, servidor o, si no se sabe, uno genérico. Con color elegido, teñido (siempre va con su nombre). */
export function Icono({ maquina, size }: { maquina: { id: string; nombre: string; color?: string }; size: number }) {
  const I = ICONOS[tipoMaquina(maquina.id, maquina.nombre)];
  return <I className="maq-i" size={size} strokeWidth={2} aria-hidden style={maquina.color ? ({ "--maq": maquina.color } as CSSProperties) : undefined} />;
}

const dicho = (v: VistaMaquina) => [t("maquina.de", { maquina: v.nombre }), v.sinConexion ? t("maquina.estadoCaida") : null].filter(Boolean).join(". ");

/** Sólo el ícono, donde no hay lugar para el nombre (`maquina`: la de la fila; sin venir, la de esta trama). */
export const IconoMaquina = memo(function IconoMaquina({ maquina }: { maquina: string | undefined }) {
  useIdioma();
  const v = maquinaDe(useMaquinas(), maquina);
  if (!v) return null;
  const que = t("maquina.de", { maquina: v.nombre });
  return (
    <span className="maq" role="img" aria-label={que} data-tip={que} data-maquina={v.id}>
      <Icono maquina={v} size={11} />
    </span>
  );
});

/**
 * Dónde corre un chat, en su fila: el ícono y el nombre. Sin conexión, el enchufe suelto y la palabra. En una columna muy angosta el CSS
 * deja sólo el ícono; el nombre accesible es siempre el entero. `soloOtra`: de la máquina de esta trama no se dice nada.
 */
export const EtiquetaMaquina = memo(function EtiquetaMaquina({ maquina, size = 12, soloOtra = false }: { maquina: string | undefined; size?: number; soloOtra?: boolean }) {
  useIdioma();
  const m = useMaquinas();
  const v = soloOtra ? otraMaquina(m, maquina) : maquinaDe(m, maquina);
  if (!v) return null;
  const que = dicho(v);
  return (
    <span className="maq-e" role="img" aria-label={que} data-tip={que} data-maquina={v.id} data-caida={v.sinConexion ? "" : undefined}>
      {v.sinConexion ? <Unplug className="maq-i" size={size} strokeWidth={2} aria-hidden /> : <Icono maquina={v} size={size} />}
      <span className="maq-n">{v.nombre}</span>
      {v.sinConexion ? <span className="maq-c">{t("maquina.sinConexionCorta")}</span> : null}
    </span>
  );
});

/** Si las filas dicen su máquina: sólo entonces llevan el renglón donde va. */
export const useVariasMaquinas = () => hayVarias(useMaquinas());

/** Las opciones de «dónde corre», cada una con su ícono. */
export const opcionesConIcono = (m: Maquinas): Opcion[] => {
  const de = new Map([m.esta, ...m.otras].map((x) => [x.id, x]));
  return opcionesMaquina(m).map((o) => ({ ...o, marca: <Icono maquina={{ ...de.get(o.id), id: o.id, nombre: o.nombre }} size={14} /> }));
};

/** En la cabecera de lo abierto: el ícono con el nombre de su máquina. */
export const MaquinaMigas = memo(function MaquinaMigas({ maquina }: { maquina: string | undefined }) {
  useIdioma();
  const v = maquinaDe(useMaquinas(), maquina);
  if (!v) return null;
  return (
    <span data-tip={dicho(v)} className="maq-m" data-maquina={v.id}>
      <Icono maquina={v} size={12} />
      <span className="maq-m-t">{v.nombre}</span>
    </span>
  );
});

/** Debajo de la cabecera del riel: una línea corta por máquina que no está del todo bien; el detalle, en el tooltip. */
export const AvisoMaquinas = memo(function AvisoMaquinas() {
  useIdioma();
  const m = useMaquinas();
  const avisos = conAviso(m);
  if (avisos.length === 0) return null;
  return (
    <>
      {avisos.map((o) => {
        const lectura = o.estado === "soloLectura";
        return (
          <div
            key={o.id}
            className="maq-av"
            role="status"
            data-estado={lectura ? "lectura" : "caida"}
            data-maquina-aviso={o.id}
            data-tip={t(lectura ? "maquina.soloLecturaTip" : "maquina.sinConexionTip", { maquina: o.nombre })}
          >
            <Icono maquina={o} size={12} />
            <span className="maq-av-t">
              <span className="ra-corta">{t(lectura ? "maquina.cortaLectura" : "maquina.sinConexion", { maquina: o.nombre })}</span>
              <span className="ra-larga">{t(lectura ? "maquina.soloLectura" : "maquina.sinConexion", { maquina: o.nombre })}</span>
            </span>
          </div>
        );
      })}
    </>
  );
});
