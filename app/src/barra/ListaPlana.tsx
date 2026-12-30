// El renglón de un chat frío en la lista por proyecto (`ListaGrupos.tsx`): el de un líder y el de un chat sin líder. Los botones conservan las
// señales de teclado, menú y edición de siempre (`data-lider`, `wbtn`, `data-titulo`).
import { memo, useMemo, type ReactNode } from "react";
import { ArrowUpFromLine, CircleQuestionMark, CircleX, GitMerge, Hand } from "lucide-react";
import { useAngosto } from "../angosto";
import type { Lider } from "../datos/contrato";
import { MarcaModelo } from "../ui/MarcaModelo";
import { t as tr } from "../i18n";
import { useIdioma } from "../i18n/react";
import { pintorViejos } from "../tiempo";
import { atencionItem, estadoLider, fin, type Item } from "./arbol";
import { IcCelular } from "../ui/iconos";
import { esfuerzoDe } from "./esfuerzo";
import { globoWorker } from "./DetalleWorker";
import { EtiquetaMaquina, useVariasMaquinas } from "./Maquina";
import { cierre as cierreDe, Reloj, tareaDe, textoEstado, tipoDe } from "./piezas";
import "./lista-plana.css";
import { adelanto } from "../hilo/adelanto";
import { useCompactando } from "../hilo/compactando";
import { useSinSalir } from "../hilo/salida-marca";
import { PrensaEnLugar } from "../hilo/cerebro/LogoPrensa";
import { empresaDe } from "../hilo/LogoTrabaja";

/**
 * El renglón de un chat viejo (dirección A, sin caja): arriba el título en peso normal y la fecha a la derecha («ayer», «hace 3 días»);
 * abajo, sólo si corresponde, máquina, modelo del abierto y «Para integrar» o el estado.
 */
function Renglon({ titulo, nuevo, estado, marca, cuando, maquina, detalle }: { titulo: string; nuevo?: boolean; estado: ReactNode; maquina: string | undefined; /** Un ícono al lado del nombre (se maneja desde el celular). */ marca?: ReactNode; cuando: ReturnType<typeof pintorViejos>; detalle?: ReactNode }) {
  const varias = useVariasMaquinas();
  const hayPie = varias || !!estado || !!detalle;
  return (
    <>
      <span className="lp-r1">
        <span className="lp-nom" data-titulo="" data-nuevo={nuevo ? "" : undefined}>{titulo}{marca ? <> {marca}</> : null}</span>
        <Reloj pintor={cuando} className="lp-cuando" />
      </span>
      {hayPie ? (
        <span className="lp-r2">
          <EtiquetaMaquina maquina={maquina} size={13} />
          {detalle}
          {estado}
        </span>
      ) : null}
    </>
  );
}

const paraIntegrar = () => <span className="lp-est" data-tipo="integrar"><GitMerge size={14} strokeWidth={2} aria-hidden="true" />{tr("riel.res.integrar")}</span>;

/** El de un líder. Sin proceso (`caido`), la palabra de por qué; con una pregunta ya vista y sin contestar, lo dice; quieto, nada. */
export const RenglonLider = memo(function RenglonLider({ l, integrar, nombre, elegido, alAbrir, acciones }: { l: Lider; integrar: boolean; nombre: string; elegido: boolean; alAbrir: (id: string) => void; acciones: ReactNode }) {
  useIdioma();
  const cuando = useMemo(() => pintorViejos(l.actividad), [l.actividad]);
  const titulo = l.nombre || tr("lider.sesionJefe");
  // En la computadora el chat abierto dice en su segundo renglón con qué modelo y esfuerzo habla; los demás, en el globo.
  const detalle = !useAngosto() && elegido && !!l.modelo?.trim() ? <MarcaModelo modelo={l.modelo} effort={l.effort} tam="compacto" tip={false} /> : null;
  const compacta = useCompactando(l.caido ? null : l.id) !== null;
  // Algo suyo sigue en la bandeja de salida (salida.ts): se dice también acá, al lado de su estado.
  const sinSalir = useSinSalir(`lider:${l.id}`);
  const palabra = l.caido ? tr(l.caido === "murio" ? "estado.fallo" : "lider.cerrado") : null;
  const esf = esfuerzoDe(l.modelo, l.effort);
  const tip = [titulo, tr("ficha.proyecto", { v: nombre }), l.modelo ? tr("ficha.modelo", { v: `${l.modelo}${esf ? ` · ${esf.nivel}` : ""}` }) : null, l.remota ? tr("lider.celular") : null].filter(Boolean).join("\n");
  return (
    <div className={elegido ? "lp-chat isla-elegida" : "lp-chat"}>
      <button type="button" className="lp-abrir" data-lider={l.id} data-caido={l.caido} data-tip={tip} aria-current={elegido ? "true" : undefined} onClick={() => alAbrir(l.id)}>
        <Renglon titulo={titulo} maquina={l.maquina} detalle={detalle} estado={<>{palabra ? <span className="lp-est" data-tipo={l.caido === "murio" ? "fallo" : undefined}>{l.caido === "murio" ? <CircleX size={14} strokeWidth={2} aria-hidden="true" /> : null}{palabra}</span> : estadoLider(l) === "espera" ? <span className="lp-est" data-tipo="decision"><Hand size={14} strokeWidth={2} aria-hidden="true" />{tr("calientes.pide")}</span> : <PrensaEnLugar compactando={compacta} sid={l.id} empresa={empresaDe(l.modelo)} envolver={(logo) => <span className="lp-est" data-compactando="">{logo}{tr("hace.compactando")}</span>} sino={integrar ? paraIntegrar() : null} />}{sinSalir ? <span className="lp-est" data-sin-salir=""><ArrowUpFromLine size={14} strokeWidth={2} aria-hidden="true" />{tr("salida.marca")}</span> : null}</>} marca={l.remota ? <span className="celular" role="img" aria-label={tr("lider.celular")}><IcCelular size={14} strokeWidth={1.8} aria-hidden /></span> : null} cuando={cuando} />
      </button>
      {acciones}
    </div>
  );
});

/** El de un chat sin líder: el botón de un worker (`wbtn`). Lo que pide algo, falló o espera lo dice con su palabra. */
export const RenglonSuelto = memo(function RenglonSuelto({ it, nombre, elegido, cursor, nuevo, resueltos, alAbrir, acciones }: { it: Item; nombre: string; elegido: boolean; cursor: boolean; nuevo: boolean; resueltos: ReadonlySet<string>; alAbrir: (id: string) => void; acciones: ReactNode }) {
  useIdioma();
  const h = it.h;
  const cuando = useMemo(() => pintorViejos(fin(h)), [h]);
  const t = tipoDe(h, it.estado);
  const at = atencionItem(it, resueltos);
  const palabra = at === "fallo" ? tr("fila.chipFallo") : at === "decision" ? tr("barra.chipDecidir") : t ? (t.tipo === "term" ? (h.commits > 0 ? tr("riel.res.integrar") : null) : t.tipo === "trab" ? null : textoEstado(h, it.estado)) : (cierreDe(it.estado) ?? null);
  const titulo = h.titulo || tareaDe(h);
  const tip = [globoWorker(h, it.estado), tr("ficha.proyecto", { v: nombre })].join("\n");
  const marca = at ?? (t && (t.tipo === "fallo" || t.tipo === "trabado" || t.tipo === "nec" || t.tipo === "falta") ? t.tipo : undefined);
  return (
    <div className="lp-chat">
      <button
        type="button"
        className="lp-abrir wbtn"
        {...adelanto(h.id)}
        data-cursor={cursor ? "" : undefined}
        data-activa={elegido ? "" : undefined}
        aria-current={elegido ? "true" : undefined}
        data-tip={tip}
        onClick={() => alAbrir(h.id)}
      >
        <Renglon titulo={titulo} maquina={h.maquina} nuevo={nuevo} estado={!palabra ? null : palabra === tr("riel.res.integrar") ? paraIntegrar() : <span className="lp-est" data-tipo={marca}>{marca === "fallo" ? <CircleX size={14} strokeWidth={2} aria-hidden="true" /> : marca ? <CircleQuestionMark size={14} strokeWidth={2} aria-hidden="true" /> : null}{palabra}</span>} cuando={cuando} />
      </button>
      {acciones}
    </div>
  );
});
