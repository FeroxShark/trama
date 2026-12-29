// En la lista y en Misión se lee la misma corrida. El reloj compartido sólo despierta para los que arrancaron.
import { useMemo, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { tituloTarea } from "../../electron/titulo-tarea";
import { useAngosto } from "../angosto";
import type { Estado, Hilo } from "../datos/contrato";
import { useCompactando } from "../hilo/compactando";
import { PrensaEnLugar } from "../hilo/cerebro/LogoPrensa";
import { empresaDe } from "../hilo/LogoTrabaja";
import { t } from "../i18n";
import { duracionFina, pintorDura, pintorHace } from "../tiempo";
import { Girando } from "../ui/Girando";
import { MarcaModelo } from "../ui/MarcaModelo";
import { marcaModelo } from "../ui/marca-modelo";
import { vistas } from "../hilo/adelanto";
import { fin } from "./arbol";
import { EtiquetaMaquina } from "./Maquina";
import { colaCorta, colaDetalle } from "./cola-motivo";
import { Glifo, glifoDe } from "./Glifo";
import { cierre, Punto, Reloj, tareaDe, textoEstado, tipoDe } from "./piezas";
import { fraseWorkerHace } from "./worker-hace";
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

/** Lo que el renglón no escribe (nombre entero, estado con su motivo, modelo, esfuerzo y máquina): va arriba del menú del clic derecho. */
export function datosWorker(h: Hilo, estado: Estado, maquina?: string | null) {
  const [titulo, ...resto] = globoWorker({ ...h, tarea: "", titulo: tituloDe(h) }, estado).split("\n");
  return [titulo, ...resto, maquina ? t("maquina.de", { maquina }) : null].filter((x): x is string => !!x);
}

/**
 * `arbol`: dentro de la tarjeta de su chat (dirección A, PC y celular): dos renglones colgados de la línea de árbol. Arriba, nombre, estado con
 * ícono y palabra más el tiempo; abajo, «en qué anda» (si la ventana ya tiene el dato) más modelo (logo y nombre) y esfuerzo.
 * `renglon`: un solo renglón (trabajos sueltos en la computadora). Sin ninguno (Misión), las dos líneas con ícono a la izquierda.
 */
export function DetalleWorker({ h, estado, datosSuelto, renglon, arbol, cache }: { h: Hilo; estado: Estado; datosSuelto?: ReactNode; renglon?: boolean; arbol?: boolean; cache?: ReactNode }) {
  const angosto = useAngosto();
  const marca = tipoDe(h, estado);
  const tipo = marca?.tipo;
  const cola = tipo === "cola";
  const corre = tipo === "trab" || tipo === "trabado";
  const compacta = useCompactando(corre ? h.id : null);
  const inicio = compacta ?? h.inicio;
  const reloj = useMemo(() => (corre && inicio > 0 ? pintorDura(inicio) : null), [corre, inicio]);
  const haceTiempo = useMemo(() => {
    if (!arbol || corre || tipo === "nec") return null;
    if (cola) return typeof h.espera_cupo !== "number" && h.inicio > 0 ? pintorHace(h.inicio) : null;
    const f = fin(h);
    return f > 0 ? pintorHace(f) : null;
  }, [arbol, corre, tipo, cola, h]);
  const nombre = <span className="dw-nombre" data-titulo="">{tituloDe(h)}</span>;
  const callado = (tipo === "trab" && compacta === null) || (renglon && tipo === "term");
  const aviso = (
    <span className={callado ? "sr-only" : datosSuelto ? "dw-estado cal-est" : "dw-estado"}>
      {compacta !== null && tipo === "trab" ? t("hace.compactando") : marca?.texto ?? cierre(estado)}
    </span>
  );
  const tamIco = arbol ? 14 : 16;
  const icono = (
    <span className="dw-ico" aria-hidden="true">
      {tipo === "trabado" ? <Punto tipo={tipo} clave={h.id} /> : tipo !== "trab" ? <Glifo g={marca?.glifo ?? glifoDe(tipo)} /> :
        <PrensaEnLugar compactando={compacta !== null} empresa={empresaDe(h.modelo)} sino={<Girando size={tamIco} strokeWidth={2.25} />} />}
    </span>
  );
  const tiempo = reloj ? <Reloj className="dw-tiempo" pintor={reloj} /> : !cola && h.duracion_s != null ? <span className="dw-tiempo">{duracionFina(h.duracion_s)}</span> : null;
  if (arbol) {
    const m = marcaModelo(h.modelo, h.effort);
    const remoto = !!(h.maquina && h.jefe_maquina);
    const hace = fraseWorkerHace(h, estado, vistas.ver(h.id));
    const palabraArbol = tipo === "trab" ? (compacta !== null ? t("hace.compactando") : t("calientes.corriendo")) : marca?.texto ?? cierre(estado);
    const tiempoArbol = reloj ? (
      <Reloj className="dw-tiempo" pintor={reloj} />
    ) : haceTiempo ? (
      <Reloj className="dw-tiempo" pintor={haceTiempo} />
    ) : !cola && tipo !== "nec" && h.duracion_s != null ? (
      <span className="dw-tiempo">{duracionFina(h.duracion_s)}</span>
    ) : null;
    return (
      <span className="dw dw-a" data-tipo={tipo}>
        <span className="dw-r1">
          {nombre}
          <span className="dw-est-g">
            {palabraArbol ? (
              <span className="dw-estado" data-tipo={tipo}>
                {icono}
                <span>{palabraArbol}</span>
              </span>
            ) : null}
            {tiempoArbol}
          </span>
        </span>
        {hace || m || remoto ? (
          <span className="dw-r2">
            {hace ? <span className="dw-hace" data-fijo={hace.fijo ? "" : undefined}>{hace.texto}</span> : null}
            {m || remoto ? (
              <span className="dw-meta">
                {remoto ? <EtiquetaMaquina maquina={h.maquina} size={12} /> : null}
                {m ? <MarcaModelo modelo={h.modelo} effort={h.effort} tam="compacto" tip={false} /> : null}
              </span>
            ) : null}
          </span>
        ) : null}
      </span>
    );
  }
  if (renglon) {
    const m = marcaModelo(h.modelo, h.effort);
    return (
      <span className="dw dw-r" data-tipo={tipo}>
        {icono}
        {nombre}
        {aviso}
        {h.maquina && h.jefe_maquina ? <EtiquetaMaquina maquina={h.maquina} /> : null}
        {m ? (
          <span className="dw-modelo">
            <MarcaModelo modelo={h.modelo} effort={h.effort} parte="logo" />
            <span className="sr-only">{[m.nombre, m.esfuerzo, cola ? h.cola_motivo : null].filter(Boolean).join(" · ")}</span>
          </span>
        ) : null}
        {cache}
        {/* Sin tiempo (en cola) queda su lugar: el ícono del modelo no se corre cuando arranca. */}
        {tiempo ?? <span className="dw-tiempo" />}
      </span>
    );
  }
  return (
    <span className="dw" data-tipo={tipo}>
      {icono}
      {datosSuelto ? <span className="cal-r1">{nombre}{aviso}</span> : nombre}
      <span className="dw-datos">
        {/* Un worker corre donde su chat; sólo si está en otra máquina lo dice él. */}
        {datosSuelto ?? <>{aviso}<MarcaModelo modelo={h.modelo} effort={h.effort} tam="compacto" tip={false} />{h.maquina && h.jefe_maquina ? <EtiquetaMaquina maquina={h.maquina} /> : null}</>}
      </span>
      {tiempo}
      {cola && h.cola_motivo && !angosto ? <span className="dw-motivo">{h.cola_motivo}</span> : null}
    </span>
  );
}

/**
 * En el celular, por qué espera un worker en cola: la frase corta a la derecha, donde los demás tienen el tiempo, y el detalle debajo al tocarla.
 * Es hermano del botón de la fila (que abre el worker), no va adentro.
 */
export function MotivoCola({ h, estado }: { h: Hilo; estado: Estado }) {
  const angosto = useAngosto();
  const [abierto, setAbierto] = useState(false);
  if (!angosto || !h.cola_motivo || tipoDe(h, estado)?.tipo !== "cola") return null;
  const corta = colaCorta(h.cola_motivo);
  return (
    <>
      <button type="button" className="dw-cola" aria-expanded={abierto} aria-label={t("cola.porque", { corta, nombre: tituloDe(h) })} onClick={() => setAbierto((v) => !v)}>
        {corta}
        <ChevronDown size={14} strokeWidth={2} aria-hidden="true" />
      </button>
      {abierto ? <p className="dw-porque">{colaDetalle(h.cola_motivo)}</p> : null}
    </>
  );
}
