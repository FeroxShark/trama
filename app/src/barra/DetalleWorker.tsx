// En la lista y en Misión se lee la misma corrida. El reloj compartido sólo despierta para los que arrancaron.
import { MarcaAbierto } from "./MarcaAbierto";
import { useMemo, type ReactNode } from "react";
import { Layers } from "lucide-react";
import { tituloTarea } from "../../electron/titulo-tarea";
import type { Estado, Hilo } from "../datos/contrato";
import { useCompactando } from "../hilo/compactando";
import { t } from "../i18n";
import { duracionFina, pintorDura } from "../tiempo";
import { Girando } from "../ui/Girando";
import { MarcaModelo } from "../ui/MarcaModelo";
import { marcaModelo } from "../ui/marca-modelo";
import { IconoMaquina } from "./Maquina";
import { Glifo, glifoDe } from "./Glifo";
import { cierre, Punto, Reloj, tareaDe, textoEstado, tipoDe } from "./piezas";
import "./detalle-worker.css";

const linea = (texto: string) => texto.replace(/\s+/g, " ").trim();
const tituloDe = (h: Hilo) => linea(h.titulo || tituloTarea(h.tarea) || tareaDe(h));

/** El brief puede venir con saltos o aplastado. El encargo completo se lee en la vista del worker. */
function extracto(tarea: string, titulo: string) {
  const objetivo = /(?:^|\s)(?:objetivo|goal)\s*:\s*/i.exec(tarea);
  const pedido = objetivo ? tarea.slice(objetivo.index + objetivo[0].length) : tarea.replace(/^\s*(?:t[ií]tulo|title)\s*:[^\n]*/i, "");
  let texto = linea(pedido.split(/\s(?:contexto|context|archivos|files|listo cuando|done when|c[oó]mo verificar|how to verify|no tocar|do not touch)\s*:/i, 1)[0]);
  const prefijo = titulo.replace(/…$/, "");
  if (prefijo && texto.toLowerCase().startsWith(prefijo.toLowerCase()) && /^(?:$|[\s:.,–—-])/.test(texto.slice(prefijo.length))) {
    texto = texto.slice(prefijo.length).replace(/^[\s:.,–—-]+/, "");
  }
  const letras = Array.from(texto);
  if (letras.length <= 140) return texto;
  const corte = letras.slice(0, 139).join("");
  const espacio = corte.lastIndexOf(" ");
  return (espacio > 105 ? corte.slice(0, espacio) : corte).trimEnd() + "…";
}

export function globoWorker(h: Hilo, estado: Estado, ahora = Date.now() / 1000) {
  const titulo = tituloDe(h);
  const tipo = tipoDe(h, estado)?.tipo;
  const tiempo = (tipo === "trab" || tipo === "trabado") && h.inicio > 0
    ? pintorDura(h.inicio)(ahora).texto
    : tipo !== "cola" && h.duracion_s != null ? duracionFina(h.duracion_s) : null;
  const marca = marcaModelo(h.modelo, h.effort);
  return [
    titulo,
    extracto(h.tarea, titulo),
    [linea(textoEstado(h, estado) ?? cierre(estado) ?? ""), tiempo].filter(Boolean).join(" · "),
    [marca?.nombre, marca?.esfuerzo].filter(Boolean).join(" · "),
  ].filter(Boolean).join("\n");
}

/** Al entrar, actualizá la duración sin repintar cada fila en cada tic. */
export function ayudaWorker(h: Hilo, estado: Estado) {
  const actualizar = ({ currentTarget }: { currentTarget: HTMLElement }) => {
    currentTarget.dataset.tip = globoWorker(h, estado);
  };
  return { "data-tip": globoWorker(h, estado), onPointerEnter: actualizar, onFocus: actualizar };
}

/** En Anteriores, `abierto` pone la pastilla junto al nombre. En Calientes, un worker sin líder
 * usa el segundo renglón para sus propios datos de proyecto, modelo y caché. */
export function DetalleWorker({ h, estado, abierto = false, datosSuelto }: { h: Hilo; estado: Estado; abierto?: boolean; datosSuelto?: ReactNode }) {
  const marca = tipoDe(h, estado);
  const tipo = marca?.tipo;
  const cola = tipo === "cola";
  const corre = tipo === "trab" || tipo === "trabado";
  const compacta = useCompactando(corre ? h.id : null);
  const inicio = compacta ?? h.inicio;
  const reloj = useMemo(() => corre && inicio > 0 ? pintorDura(inicio) : null, [corre, inicio]);
  const nombre = <span className="dw-nombre" data-titulo="">{tituloDe(h)}{abierto ? <MarcaAbierto /> : null}</span>;
  const aviso = (
    <span className={tipo === "trab" && compacta === null ? "sr-only" : datosSuelto ? "dw-estado cal-est" : "dw-estado"}>
      {compacta !== null && tipo === "trab" ? t("hace.compactando") : marca?.texto ?? cierre(estado)}
    </span>
  );
  return (
    <span className="dw" data-tipo={tipo}>
      <span className="dw-ico" aria-hidden="true">
        {tipo === "trabado" ? <Punto tipo={tipo} clave={h.id} /> : tipo !== "trab" ? <Glifo g={glifoDe(tipo)} /> :
          compacta !== null ? <Layers size={16} /> : <Girando size={16} strokeWidth={2.25} />}
      </span>
      {datosSuelto ? <span className="cal-r1">{nombre}{aviso}</span> : nombre}
      <span className="dw-datos">
        {h.maquina && h.jefe_maquina ? <IconoMaquina maquina={h.maquina} /> : null}
        {datosSuelto ?? <>{aviso}<MarcaModelo modelo={h.modelo} effort={h.effort} tam="compacto" tip={false} /></>}
      </span>
      {reloj ? <Reloj className="dw-tiempo" pintor={reloj} /> : !cola && h.duracion_s != null ? <span className="dw-tiempo">{duracionFina(h.duracion_s)}</span> : null}
      {cola && h.cola_motivo ? <span className="dw-motivo">{h.cola_motivo}</span> : null}
    </span>
  );
}
