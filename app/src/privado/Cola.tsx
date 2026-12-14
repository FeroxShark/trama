// Bandeja de mensajes en cola (sólo en memoria de la ventana): se mandan solos al terminar el turno.
import { Clock, Trash2, Zap } from "lucide-react";
import { t } from "../i18n/index.ts";
import { nombreDeRuta, separarAdjuntosTexto } from "./adjuntos.ts";
import type { ItemCola } from "./cola-logica.ts";
import { Tooltip } from "../ui/apoyo.tsx";

type Props = {
  items: readonly ItemCola[];
  pausada: boolean;
  parando: boolean;
  alMandarYa: (id: number) => void;
  alQuitar: (id: number) => void;
};

function resumenItem(texto: string): string {
  const { cuerpo, rutas } = separarAdjuntosTexto(texto);
  const linea = cuerpo.replace(/\s+/g, " ").trim();
  if (linea) return linea;
  if (rutas.length === 1) return nombreDeRuta(rutas[0]);
  if (rutas.length > 1) return t("privado.cola.archivos", { n: rutas.length });
  return texto.trim();
}

export function Cola({ items, pausada, parando, alMandarYa, alQuitar }: Props) {
  if (!items.length) return null;
  return <section className="pv-cola" aria-label={t("privado.cola.titulo")} data-pausada={pausada ? "" : undefined}>
    <div className="pv-cola-cab">
      <span className="pv-con-icono pv-cola-tit">
        <Clock size={14} aria-hidden />
        <strong>{t("privado.cola.cuenta", { n: items.length })}</strong>
      </span>
      <span className="pv-secundario pv-cola-nota">
        {t(pausada ? "privado.cola.pausada" : "privado.cola.nota")}
      </span>
    </div>
    <ol className="pv-cola-lista">
      {items.map((item) => (
        <li key={item.id} className="pv-cola-fila">
          <span className="pv-cola-texto">{resumenItem(item.texto)}</span>
          <div className="pv-cola-acc">
            <button
              type="button"
              className="pv-cola-ya"
              disabled={parando}
              onClick={() => alMandarYa(item.id)}
            >
              <Zap size={13} aria-hidden />
              <span>{t("privado.cola.mandarYa")}</span>
            </button>
            <Tooltip texto={t("privado.cola.quitar")} alPaso>
              <button
                type="button"
                className="pv-cola-quitar"
                aria-label={t("privado.cola.quitar")}
                onClick={() => alQuitar(item.id)}
              >
                <Trash2 size={14} aria-hidden />
              </button>
            </Tooltip>
          </div>
        </li>
      ))}
    </ol>
  </section>;
}
