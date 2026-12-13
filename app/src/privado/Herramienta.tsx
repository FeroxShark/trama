// Llamada a una herramienta en Privado: cabecera compacta con nombre, resumen, +N −M y estado;
// cuerpo desplegable con el comando (Bash), la ruta y el diff (Edit/Write) y la salida plegable.
import { memo, useState } from "react";
import { ChevronRight, FilePenLine, FileText, Search, Terminal, Wrench } from "lucide-react";
import { t } from "../i18n/index.ts";
import type { Renglon } from "./diferencia.ts";
import {
  claseHerramienta,
  contarCambios,
  cuerpoHerramienta,
  resumenHerramienta,
  rutaCorta,
  type ClaseHerramienta,
} from "./herramientas.ts";
import type { LineaHerramienta } from "./hilo.ts";

/** Tope de renglones de un Write largo antes de indicar cuántos quedan ocultos. */
const MAX_DIFF = 80;

function IconoHerramienta({ nombre, clase }: { nombre: string; clase: ClaseHerramienta }) {
  if (nombre === "Bash") return <Terminal className="pv-ll-ic" data-clase={clase} size={13} aria-hidden />;
  if (nombre === "Grep" || nombre === "Glob") return <Search className="pv-ll-ic" data-clase={clase} size={13} aria-hidden />;
  if (clase === "escribir") return <FilePenLine className="pv-ll-ic" data-clase={clase} size={13} aria-hidden />;
  if (clase === "leer") return <FileText className="pv-ll-ic" data-clase={clase} size={13} aria-hidden />;
  return <Wrench className="pv-ll-ic" data-clase={clase} size={13} aria-hidden />;
}

function DiffBloque({ tramos, cortado }: { tramos: Renglon[][]; cortado: boolean }) {
  return <div className="pv-ll-diff">
    {tramos.map((renglones, k) => {
      const visibles = renglones.length > MAX_DIFF + 10 ? renglones.slice(0, MAX_DIFF) : renglones;
      return <div key={k} className="pv-ll-tramo">
        {visibles.map((r, i) => (
          <div key={i} className="pv-ll-linea" data-signo={r.signo === "+" ? "mas" : r.signo === "−" ? "menos" : undefined}>
            <span className="pv-ll-signo">{r.signo}</span>
            <span className="pv-ll-texto">{r.texto || " "}</span>
          </div>
        ))}
        {visibles.length < renglones.length && (
          <div className="pv-ll-mas">{t("privado.herramienta.masLineas", { n: renglones.length - visibles.length })}</div>
        )}
      </div>;
    })}
    {cortado && <div className="pv-ll-mas">{t("privado.herramienta.cortado")}</div>}
  </div>;
}

export const Herramienta = memo(function Herramienta({ linea: l, inicialAbierta }: { linea: LineaHerramienta; inicialAbierta?: boolean }) {
  const cuerpo = cuerpoHerramienta(l.nombre, l.entrada, l.cortado);
  const resumen = resumenHerramienta(l.nombre, l.entrada);
  const cambios = contarCambios(cuerpo);
  const clase = claseHerramienta(l.nombre);
  const estado = l.resultado ? (l.resultado.error ? "fallo" : "lista") : "pendiente";
  const salidaTexto = l.resultado?.texto.trim() ?? "";
  const tieneDetalle = cuerpo.tipo !== "nada" || salidaTexto.length > 0;
  // Bash nace abierto para mostrar el comando enseguida, como en el chat normal.
  const [abierta, setAbierta] = useState(() => inicialAbierta ?? l.nombre === "Bash");
  const mostrarSalida = salidaTexto.length > 0 && (cuerpo.tipo !== "diff" || !!l.resultado?.error);
  const lineasSalida = mostrarSalida ? salidaTexto.split("\n").length : 0;

  return <div className="pv-ll" data-abierta={abierta ? "" : undefined} data-estado={estado}>
    <button
      type="button"
      className="pv-ll-cab"
      aria-expanded={tieneDetalle ? abierta : undefined}
      disabled={!tieneDetalle}
      onClick={() => tieneDetalle && setAbierta((a) => !a)}
    >
      {tieneDetalle
        ? <ChevronRight className="pv-ll-flecha" size={12} strokeWidth={2} aria-hidden />
        : <span className="pv-ll-flecha" aria-hidden />}
      <IconoHerramienta nombre={l.nombre} clase={clase} />
      <span className="pv-ll-nombre" data-error={estado === "fallo" ? "" : undefined}>
        {l.nombre.endsWith("consultar_claude") ? t("privado.consulta.titulo") : l.nombre}
      </span>
      {resumen && <span className="pv-ll-resumen">{resumen}</span>}
      {cambios && (
        <span className="pv-ll-cuenta">
          <span className="pv-ll-mas-n">+{cambios.mas}</span>{" "}
          <span className="pv-ll-menos-n">−{cambios.menos}</span>
        </span>
      )}
      <span className="pv-ll-estado" data-estado={estado}>{t(`privado.herramienta.${estado}`)}</span>
    </button>
    {abierta && tieneDetalle && (
      <div className="pv-ll-cuerpo">
        {cuerpo.tipo === "comando" && (
          <pre className="pv-ll-cmd" tabIndex={0}>
            {cuerpo.comando}
            {cuerpo.cortado && <span className="pv-ll-mas">{"\n" + t("privado.herramienta.cortado")}</span>}
          </pre>
        )}
        {cuerpo.tipo === "diff" && <>
          {cuerpo.archivo && <p className="pv-ll-ruta">{rutaCorta(cuerpo.archivo)}</p>}
          <DiffBloque tramos={cuerpo.tramos} cortado={cuerpo.cortado} />
        </>}
        {mostrarSalida && (
          <details className="pv-ll-salida" open={!!l.resultado?.error}>
            <summary>
              {t(l.resultado?.error ? "privado.herramienta.salidaError" : "privado.herramienta.salida")}
              {lineasSalida > 1 && <span> · {t("privado.herramienta.lineas", { n: lineasSalida })}</span>}
            </summary>
            <pre className="pv-ll-res" data-error={l.resultado?.error ? "" : undefined} tabIndex={0}>
              {salidaTexto}
            </pre>
          </details>
        )}
      </div>
    )}
  </div>;
});
