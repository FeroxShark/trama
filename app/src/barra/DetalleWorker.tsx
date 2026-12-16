// En la lista y en Misión se lee la misma corrida. El reloj compartido sólo despierta para los que arrancaron.
import { useMemo } from "react";
import { CircleAlert, Hand, Hourglass } from "lucide-react";
import type { Estado, Hilo } from "../datos/contrato";
import { useCompactando } from "../hilo/compactando";
import { t } from "../i18n";
import { MODO } from "../modo";
import { duracion, pintorDura } from "../tiempo";
import { Girando } from "../ui/Girando";
import { MarcaModelo } from "../ui/MarcaModelo";
import { ficha } from "./ficha";
import { cierre, Reloj, tareaDe, textoEstado, tipoDe } from "./piezas";
import "./detalle-worker.css";

export function globoWorker(h: Hilo, estado: Estado, maquina = h.maquina ?? MODO.maquina) {
  return [
    h.titulo && h.titulo !== h.tarea ? h.titulo : null,
    tareaDe(h),
    textoEstado(h, estado) ?? cierre(estado),
    h.commits ? t(h.commits === 1 ? "mision.worker.commit" : "mision.worker.commits", { n: h.commits }) : null,
    ficha(h, maquina),
  ].filter(Boolean).join("\n");
}

export function DetalleWorker({ h, estado }: { h: Hilo; estado: Estado }) {
  const marca = tipoDe(h, estado);
  const tipo = marca?.tipo;
  const cola = tipo === "cola";
  const corre = tipo === "trab" || tipo === "trabado";
  const compacta = useCompactando(corre ? h.id : null);
  const reloj = useMemo(() => corre && h.inicio > 0 ? pintorDura(h.inicio) : null, [corre, h.inicio]);
  const Icono = cola ? Hourglass : tipo === "nec" || tipo === "falta" ? Hand : tipo === "fallo" || tipo === "trabado" ? CircleAlert : null;
  return (
    <span className="dw" data-tipo={tipo}>
      <span className="dw-nombre" data-titulo="">{h.titulo || tareaDe(h)}</span>
      <span className="dw-estado">
        {tipo === "trab" ? <Girando size={13} strokeWidth={2} /> : Icono ? <Icono size={13} strokeWidth={2} aria-hidden /> : null}
        {compacta !== null ? t("hace.compactando") : marca?.texto ?? cierre(estado)}
      </span>
      <MarcaModelo modelo={h.modelo} effort={h.effort} tam="compacto" tip={false} />
      {reloj ? <Reloj className="dw-tiempo" pintor={reloj} /> : !cola && h.duracion_s ? <span className="dw-tiempo">{duracion(h.duracion_s)}</span> : null}
      {cola && h.cola_motivo ? <span className="dw-motivo">{h.cola_motivo}</span> : null}
    </span>
  );
}
