// «Fijados»: los chats que la persona puso arriba de todo, un renglón fino por chat en una sola pieza (marca del proyecto, nombre y estado).
// Cada uno aparece sólo acá (`separarAnclados`), sin sus workers. El renglón es un chat como cualquier otro: `data-lider` es el de siempre,
// así el clic, el menú (clic derecho y toque largo), el renombre y la animación de abrir andan sin código aparte.
import { memo, useEffect, useMemo, type ReactNode } from "react";
import { CircleX, Pin, PinOff } from "lucide-react";
import { useCompactando } from "../hilo/compactando";
import { t as tr } from "../i18n";
import { useIdioma } from "../i18n/react";
import { nombreMaquina, useMaquinas } from "../maquinas";
import { pintorViejos } from "../tiempo";
import { IcCelular } from "../ui/iconos";
import { estadoFijado, type Anclado } from "./anclados-logica";
import { Estado } from "./Calientes";
import { pintorSigue, PALABRA_ESTADO } from "./Espera";
import { latir } from "./latido";
import { EtiquetaMaquina } from "./Maquina";
import { MarcaProyecto } from "./MarcaProyecto";
import { MarcaSinSalir } from "./MarcaSinSalir";
import { Reloj } from "./piezas";
import { estiloProyecto } from "./Riel";
import "./fijados-estilos.css";

type Props = {
  fijados: readonly Anclado[];
  /** La lista va por proyectos: el título se ve como el de «Calientes» de esa vista. */
  enGrupos: boolean;
  /** El historial, si éste es el único título de la lista. */
  controles?: ReactNode;
  nombreDe: (proyecto: string) => string;
  liderAbierto: string | null;
  resueltos: ReadonlySet<string>;
  alAbrir: (sid: string) => void;
  /** `teclado`: se soltó sin mouse, así que el foco tiene que seguir al chat. */
  alSoltar: (sid: string, teclado: boolean) => void;
};

export function Fijados({ fijados, enGrupos, controles, nombreDe, liderAbierto, resueltos, alAbrir, alSoltar }: Props) {
  useIdioma();
  if (!fijados.length) return null;
  return (
    <section className={enGrupos ? "fijados gl" : "fijados"} aria-label={tr("fijados.aria")}>
      <div className="tit-fila">
        <h3 className="cal-cab">
          {/* No es `cal-ico`: los estilos de ventana esconden ése, y la chinche se ve en todos. */}
          <Pin className="fj-ico" size={enGrupos ? 14 : 12} strokeWidth={2} aria-hidden="true" />
          <span className="cal-tit">{tr("fijados.titulo")}</span>
          <span className="cal-n">{fijados.length}</span>
        </h3>
        {controles}
      </div>
      <ul className="fj-caja">
        {fijados.map((f) => (
          <Renglon key={f.lider.id} f={f} nombre={nombreDe(f.proyecto)} elegido={liderAbierto === f.lider.id} resueltos={resueltos} alAbrir={alAbrir} alSoltar={alSoltar} />
        ))}
      </ul>
    </section>
  );
}

type PropsRenglon = Pick<Props, "resueltos" | "alAbrir" | "alSoltar"> & { f: Anclado; nombre: string; elegido: boolean };

const Renglon = memo(function Renglon({ f, nombre, elegido, resueltos, alAbrir, alSoltar }: PropsRenglon) {
  useIdioma();
  const l = f.lider;
  const titulo = l.nombre || tr("lider.sesionJefe");
  const estado = estadoFijado(f.rama, resueltos);
  const compacta = useCompactando(l.caido ? null : l.id) !== null;
  const maquinas = useMaquinas();
  const sigue = useMemo(() => pintorSigue(l.sigueSolo?.cuando), [l.sigueSolo?.cuando]);
  const hace = useMemo(() => pintorViejos(l.actividad), [l.actividad]);
  useEffect(() => {
    if (estado === "corre") latir();
  }, [estado]);
  const caido = l.caido ? tr(l.caido === "murio" ? "estado.fallo" : "lider.cerrado") : null;
  // El nombre entero, para cuando el renglón lo corta. Se arma al entrar, así el tiempo que dice es el de ahora.
  const ayuda = () =>
    [
      titulo,
      caido ?? (estado === "sigue" ? sigue(Date.now() / 1000).texto : estado ? tr(PALABRA_ESTADO[estado]) : hace(Date.now() / 1000).texto),
      tr("ficha.proyecto", { v: nombre }),
      l.maquina ? tr("maquina.de", { maquina: nombreMaquina(maquinas, l.maquina) }) : null,
    ]
      .filter(Boolean)
      .join("\n");
  const alEntrar = ({ currentTarget }: { currentTarget: HTMLElement }) => {
    currentTarget.dataset.tip = ayuda();
  };
  return (
    <li className="fj-fila" style={estiloProyecto(f.proyecto)}>
      <button type="button" className="fj-abrir" data-lider={l.id} aria-current={elegido ? "true" : undefined} data-tip={ayuda()} onPointerEnter={alEntrar} onFocus={alEntrar} onClick={() => alAbrir(l.id)}>
        <MarcaProyecto proyecto={f.proyecto} nombre={nombre} />
        <span className="fj-nom" data-titulo="">{titulo}</span>
        <span className="sr-only">{nombre}</span>
        {l.remota ? (
          <span className="celular" role="img" aria-label={tr("lider.celular")}>
            <IcCelular size={14} strokeWidth={1.8} aria-hidden />
          </span>
        ) : null}
        <EtiquetaMaquina maquina={l.maquina} size={13} soloOtra />
        <MarcaSinSalir id={l.id} />
        <span className="fj-estado">
          {caido ? (
            <span className="cal-est" data-estado={l.caido === "murio" ? "corto" : undefined}>
              {l.caido === "murio" ? <CircleX size={14} strokeWidth={2} aria-hidden="true" /> : null}
              <span className="cal-est-t">{caido}</span>
            </span>
          ) : estado || compacta ? (
            <Estado sid={l.id} estado={estado ?? "corre"} pintor={estado === "sigue" ? sigue : null} breve />
          ) : (
            <Reloj pintor={hace} className="fj-hace" />
          )}
        </span>
      </button>
      <button type="button" className="fj-soltar" aria-label={`${tr("menu.soltar")}: ${titulo}`} data-tip={tr("menu.soltar")} onClick={(e) => alSoltar(l.id, e.detail === 0)}>
        <PinOff size={14} strokeWidth={2} aria-hidden="true" />
      </button>
    </li>
  );
});
