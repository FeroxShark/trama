// «Archivados (N)»: los chats que el usuario archivó a mano, plegados al final de su carpeta. Buscando se abre sola y muestra los que
// coinciden. Tocar uno lo desarchiva: vuelve a la lista y se abre. Qué entra: `armarArchivados` (lista-logica.ts).
import { useState, type Ref } from "react";
import { ArchiveRestore, ChevronDown } from "lucide-react";
import { motion } from "motion/react";
import { modeloDe, nombreModelo } from "../hilo/opciones";
import { t as tr } from "../i18n";
import { cuando, cuandoLargo } from "../tiempo";
import { LOTE } from "./claude-code";
import { RESORTE } from "./Fila";
import type { Archivado } from "./lista-logica";
import "./resumen-workers.css";
import { Resalte } from "./Resalte";
import { cuentaCorta } from "./cuenta";

type Props = {
  ref?: Ref<HTMLDivElement>;
  chats: readonly Archivado[];
  abierta: boolean;
  alPlegar: () => void;
  /** Devuelve por qué no se pudo (ya en criollo) o `null` si salió bien. */
  alDesarchivar: (a: Archivado) => Promise<string | null>;
  /** Con una búsqueda, cada uno dice que está archivado. */
  buscando: boolean;
};

export function Archivados({ ref, chats, abierta, alPlegar, alDesarchivar, buscando }: Props) {
  const [lote, setLote] = useState(LOTE);
  const [abriendo, setAbriendo] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const abrir = (a: Archivado) => {
    if (abriendo) return;
    setAviso(null);
    setAbriendo(a.sid);
    void alDesarchivar(a)
      .then((e) => setAviso(e))
      .finally(() => setAbriendo(null));
  };
  return (
    <motion.div ref={ref} layout="position" transition={RESORTE} className="espera cc arch" data-archivados="" data-abierto={abierta ? "" : undefined}>
      <button type="button" className="mini-pliegue" aria-expanded={abierta} data-tip={tr("barra.archivadosTip")} onClick={alPlegar}>
        {tr("barra.archivados", { n: cuentaCorta(chats.length) })}
        <ChevronDown className="chevron" size={11} strokeWidth={2} />
      </button>
      {abierta ? (
        <div className="cc-cuerpo">
          <ul className="cc-lista">
            {chats.slice(0, lote).map((a) => {
              const modelo = a.modelo ? nombreModelo(modeloDe(a.modelo) ?? a.modelo) : null;
              const hace = cuando(a.cuando);
              return (
                <li key={a.sid}>
                  <button
                    type="button"
                    className="cc-fila"
                    data-archivado={a.sid}
                    aria-busy={abriendo === a.sid}
                    aria-label={tr("barra.desarchivarAria", { nombre: a.titulo })}
                    data-tip={[a.titulo, tr("historial.archivado", { hace: cuandoLargo(a.cuando) }), modelo, tr("barra.desarchivarTip")].filter(Boolean).join("\n")}
                    onClick={() => abrir(a)}
                  >
                    <span className="t">
                      <Resalte texto={a.titulo} />
                    </span>
                    <span className="m">
                      <span>{buscando ? tr("historial.archivado", { hace }) : hace}</span>
                    </span>
                    <ArchiveRestore className="arch-ico" size={12} strokeWidth={2} aria-hidden="true" />
                  </button>
                </li>
              );
            })}
          </ul>
          {chats.length > lote ? (
            <button type="button" className="mini-pliegue cc-mas" onClick={() => setLote((l) => l + LOTE)}>
              {tr("barra.claudeMas", { n: chats.length - lote })}
            </button>
          ) : null}
          {aviso ? (
            <div className="cc-aviso" role="alert">
              {aviso}
            </div>
          ) : null}
        </div>
      ) : null}
    </motion.div>
  );
}
