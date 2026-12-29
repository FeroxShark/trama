// Razonamiento plegable y actividad en vivo de un turno en Privado, al estilo del chat normal.
import { memo, useEffect, useState, type ReactNode } from "react";
import { ChevronRight, FilePenLine, FileText, Layers, Lightbulb, LoaderCircle, MessageSquare, Terminal, Wrench } from "lucide-react";
import type { Hace } from "../../electron/lider-arma.ts";
import { latir } from "../barra/latido.ts";
import { t } from "../i18n/index.ts";
import { reloj } from "./carga.ts";
import { actividadDe, primeraLineaPensada, ultimaLineaPensada } from "./herramientas.ts";

/** Bloque de razonamiento del modelo: nace plegado y se abre al tocarlo. */
export const PensamientoPrivado = memo(function PensamientoPrivado({
  texto,
  vivo = false,
  inicialAbierto = false,
}: {
  texto: string;
  vivo?: boolean;
  inicialAbierto?: boolean;
}) {
  const [abierto, setAbierto] = useState(inicialAbierto);
  const vista = vivo ? ultimaLineaPensada(texto) : primeraLineaPensada(texto);
  return <div className="pv-pensar" data-abierto={abierto ? "" : undefined} data-vivo={vivo ? "" : undefined}>
    <button type="button" className="pv-pensar-btn" aria-expanded={abierto} onClick={() => setAbierto((a) => !a)}>
      <ChevronRight className="pv-pensar-flecha" size={12} strokeWidth={2} aria-hidden />
      <Lightbulb size={13} className="pv-pensar-ic" aria-hidden />
      <span className="pv-pensar-etiqueta">{t(vivo ? "privado.razon.pensando" : "privado.razon.penso")}</span>
      {!abierto && vista && <span className="pv-pensar-previa">{vista}</span>}
    </button>
    {abierto && (
      <div className="pv-pensar-texto" tabIndex={0}>
        {texto}
      </div>
    )}
  </div>;
});

function IconoActividad({ clase }: { clase: ReturnType<typeof actividadDe>["clase"] }) {
  if (clase === "comando") return <Terminal size={14} aria-hidden />;
  if (clase === "leer") return <FileText size={14} aria-hidden />;
  if (clase === "escribir") return <FilePenLine size={14} aria-hidden />;
  if (clase === "texto") return <MessageSquare size={14} aria-hidden />;
  if (clase === "compactar") return <Layers size={14} aria-hidden />;
  if (clase === "pensar") return <Lightbulb size={14} aria-hidden />;
  return <Wrench size={14} aria-hidden />;
}

/** Indicador en vivo de qué está haciendo el modelo mientras corre un turno. */
export const ActividadEnVivo = memo(function ActividadEnVivo({ hace }: { hace: Hace | null }) {
  const vista = actividadDe(hace);
  const etiqueta = vista.clave === "privado.actividad.herramienta"
    ? t("privado.actividad.herramienta", { nombre: vista.nombre })
    : t(vista.clave);
  return <div className="pv-vivo" role="status" data-clase={vista.clase}>
    <span className="pv-vivo-marca" aria-hidden><IconoActividad clase={vista.clase} /></span>
    <span className="pv-vivo-etiqueta">{etiqueta}</span>
    {vista.detalle && <span className="pv-vivo-detalle">{vista.detalle}</span>}
  </div>;
});

/**
 * Mientras el modelo se carga (cerca de un minuto), en vez de «Pensando…» se dice qué pasa y hace cuánto. El primer
 * segundo muestra `antes`: antes de cada turno se revisa el modelo y, si ya estaba cargado, no tiene que parpadear.
 */
export function CargandoModelo({ desde, antes }: { desde: number; antes?: ReactNode }) {
  const [ahora, setAhora] = useState(() => Date.now());
  useEffect(() => {
    const cada = setInterval(() => setAhora(Date.now()), 500);
    return () => clearInterval(cada);
  }, []);
  const visible = ahora - desde >= 1000;
  useEffect(() => (visible ? latir() : undefined), [visible]);
  if (!visible) return antes ?? null;
  return <div className="pv-vivo" data-clase="cargando">
    <span className="pv-vivo-marca gira-arco" aria-hidden><LoaderCircle size={14} /></span>
    <span className="pv-vivo-etiqueta" role="status">{t("privado.actividad.cargando")}</span>
    <span className="pv-vivo-reloj" aria-hidden>{reloj(ahora - desde)}</span>
    <span className="pv-secundario">{t("privado.actividad.cargandoCuanto")}</span>
  </div>;
}
