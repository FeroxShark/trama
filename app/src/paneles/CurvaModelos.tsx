// Ajustes > Modelos > «Qué modelo conviene»: inteligencia (Artificial Analysis) contra costo por tarea con la suscripción (Priors) de
// los modelos de todas las empresas, y la línea de los que convienen. El cálculo está en electron/curva-modelos.ts; la geometría y los
// rótulos, en curva-geometria.ts. SVG a mano. Se repinta con `reparto:tablaNueva` y con el plan elegido. Cada empresa lleva forma y color.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { fuentePaneles } from "../datos/paneles";
import { useSabido } from "../datos/sabido";
import { idioma, t } from "../i18n";
import { MODO } from "../modo";
import { contextoPlanes } from "../../electron/costo-planes-texto";
import { estadoDatos, fronteraDe, puntosDe, soloPermitidos, type Permitido, type PuntoCurva, type VistaCurva } from "../../electron/curva-modelos";
import type { TablaReparto } from "../../electron/reparto-tabla";
import { AtribucionAA } from "./AjustesWorkersAA";
import { AtribucionPriors } from "./AjustesWorkers";
import { permitidosDe } from "./efforts-dominados";
import type { Borrador } from "./modelos-borrador";
import { estadoDe, fechaCortaIdioma, filasUnicas } from "./modelos-workers";
import { PanelCargando } from "./PanelCargando";
import { seguirCurva } from "./curva-carga";
import { centavos, GraficoCurva, GRUPOS, Muestra, nombreDe, nombreGrupo, puntaje, type Medir } from "./GraficoCurva";
import "./curva.css";

/** El ancho del contenedor y cómo medir sus rótulos con la letra que tiene puesta. */
function Lienzo({ puntos, frontera }: { puntos: PuntoCurva[]; frontera: PuntoCurva[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const [medidas, setMedidas] = useState<{ ancho: number; letra: number; medir: Medir; firma: string } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const lienzo = document.createElement("canvas").getContext("2d");
    let vivo = true;
    const mirar = () => {
      const ancho = Math.floor(el.clientWidth);
      if (!vivo || !ancho) return;
      const css = getComputedStyle(el);
      const letra = parseFloat(css.fontSize) || 12;
      const medir: Medir = (s, fuerte) => {
        if (!lienzo) return s.length * letra * 0.6;
        lienzo.font = `${fuerte ? 600 : 400} ${letra}px ${css.fontFamily}`;
        return lienzo.measureText(s).width;
      };
      // La firma evita redibujar de más: sólo cambia con el ancho, la letra o la fuente.
      const firma = `${ancho}|${letra}|${css.fontFamily}|${medir("Mmmm 00", true).toFixed(1)}`;
      setMedidas((m) => (m?.firma === firma ? m : { ancho, letra, medir, firma }));
    };
    const ro = new ResizeObserver(mirar);
    ro.observe(el);
    mirar();
    // La fuente puede llegar después del primer dibujo: con otra letra los rótulos miden otra cosa.
    void document.fonts?.ready.then(mirar);
    return () => {
      vivo = false;
      ro.disconnect();
    };
  }, []);
  return (
    <div className="curva-lienzo" ref={ref}>
      {medidas ? <GraficoCurva puntos={puntos} frontera={frontera} ancho={medidas.ancho} letra={medidas.letra} medir={medidas.medir} abierto={MODO.variante === "mdl-curva-tip" ? "claude-sonnet-5-6-high" : null} /> : null}
    </div>
  );
}

function TablaCurva({ puntos, frontera }: { puntos: PuntoCurva[]; frontera: PuntoCurva[] }) {
  const enLinea = new Set(frontera.map((p) => p.id));
  return (
    <div className="curva-tabla" tabIndex={0} role="region" aria-label={t("curva.tablaAria")}>
      <table>
        <thead>
          <tr>
            <th scope="col">{t("curva.colModelo")}</th>
            <th scope="col">{t("curva.colEmpresa")}</th>
            <th scope="col" data-num="">{t("curva.colInteligencia")}</th>
            <th scope="col" data-num="">{t("curva.colCosto")}</th>
            <th scope="col">{t("curva.colPlan")}</th>
            <th scope="col">{t("curva.colConviene")}</th>
          </tr>
        </thead>
        <tbody>
          {puntos.map((p) => (
            <tr key={p.id} data-conviene={enLinea.has(p.id) || undefined}>
              <th scope="row">{nombreDe(p)}</th>
              <td>
                <span className="curva-emp">
                  <Muestra grupo={p.grupo} hueco={p.base === "api"} />
                  {p.empresa}
                </span>
              </td>
              <td data-num="">{puntaje(p.inteligencia)}</td>
              <td data-num="">{centavos(p.costo)}</td>
              <td>
                {p.plan ?? t("curva.precioApi")}
                {p.preliminar ? ` (${t("curva.estimado")})` : ""}
              </td>
              <td>{p.base === "api" ? t("curva.sinPlan") : enLinea.has(p.id) ? t("curva.si") : t("curva.no")}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Segmentos<T extends string>({ etiqueta, valor, opciones, alElegir }: { etiqueta: string; valor: T; opciones: [T, string][]; alElegir: (v: T) => void }) {
  return (
    <div className="curva-seg" role="group" aria-label={etiqueta}>
      {opciones.map(([id, texto]) => (
        <button key={id} type="button" className="capsula" data-v={id} aria-pressed={valor === id} onClick={() => alElegir(id)}>
          {texto}
        </button>
      ))}
    </div>
  );
}

export function CurvaModelos({ b }: { b: Borrador }) {
  const [vista, setVista] = useSabido<VistaCurva | null | "cargando">("curva", "cargando");
  const [cuales, setCuales] = useState<"todas" | "mios">("todas");
  const [forma, setForma] = useState<"grafico" | "tabla">(MODO.variante === "mdl-curva-tabla" ? "tabla" : "grafico");
  const [tabla, setTabla] = useSabido<TablaReparto | null | "cargando">("reparto-tabla", "cargando");
  useEffect(() => seguirCurva(fuentePaneles, setVista), []);
  // La lista de modelos permitidos sólo hace falta para «Mis modelos».
  useEffect(() => {
    if (cuales !== "mios") return;
    let vivo = true;
    const leer = () =>
      void fuentePaneles.repartoTabla().then(
        (r) => vivo && setTabla(r),
        () => vivo && setTabla(null),
      );
    leer();
    const soltar = fuentePaneles.alTablaNueva(leer);
    return () => {
      vivo = false;
      soltar();
    };
  }, [cuales]);

  const v = vista === "cargando" ? null : vista;
  const todos = useMemo(() => (v?.aa ? puntosDe(v.aa.modelos, v.planes.datos, contextoPlanes(v.planes, b.planes).planes) : []), [v, b.planes]);
  const puntos = useMemo(() => {
    if (cuales === "todas") return todos;
    if (!tabla || tabla === "cargando") return [];
    const permitidos: Permitido[] = filasUnicas(tabla.modelos)
      .filter((f) => estadoDe(f, b).permitido)
      .map((f) => ({ id: f.id, efforts: permitidosDe(f, b) }));
    return soloPermitidos(todos, permitidos, v?.planes.datos ?? null);
  }, [todos, cuales, tabla, b, v]);
  const frontera = useMemo(() => fronteraDe(puntos), [puntos]);

  const estado = v?.aa ? estadoDatos(v.aa, Date.now()) : null;
  const fecha = fechaCortaIdioma(v?.aa?.fecha?.slice(0, 10) ?? null, idioma()) ?? "";
  const esperando = cuales === "mios" && tabla === "cargando";

  return (
    <div className="curva" data-curva="" data-opc="curva.titulo">
      <div className="curva-cab">
        <h3 className="pn-sub-h">{t("curva.titulo")}</h3>
        <p className="curva-sub">{t("curva.sub")}</p>
      </div>
      {vista === "cargando" ? <PanelCargando enLinea /> : null}
      {vista !== "cargando" && !v?.aa ? (
        <p className="pn-nota" data-curva-vacio="">
          {t("curva.sinDatos")}
        </p>
      ) : null}
      {v?.aa ? (
        <>
          {estado === "viejos" ? (
            <p className="curva-aviso" role="status">
              {t("curva.viejos", { fecha })}
            </p>
          ) : null}
          <div className="curva-controles">
            <Segmentos etiqueta={t("curva.cuales")} valor={cuales} opciones={[["mios", t("curva.mios")], ["todas", t("curva.todas")]]} alElegir={setCuales} />
            <Segmentos etiqueta={t("curva.comoVer")} valor={forma} opciones={[["grafico", t("curva.grafico")], ["tabla", t("curva.tabla")]]} alElegir={setForma} />
          </div>
          {esperando ? <PanelCargando enLinea /> : null}
          {!esperando && puntos.length === 0 ? <p className="pn-nota">{t(cuales === "todas" ? "curva.sinDatos" : tabla === null ? "curva.miosSinLista" : "curva.miosNada")}</p> : null}
          {puntos.length > 0 ? (
            <>
              <ul className="curva-leyenda" aria-label={t("curva.leyenda")}>
                {GRUPOS.filter((g) => puntos.some((p) => p.grupo === g)).map((g) => (
                  <li key={g}>
                    <Muestra grupo={g} />
                    {nombreGrupo(g)}
                  </li>
                ))}
                {frontera.length > 0 ? (
                  <li>
                    <span className="curva-muestra-linea" aria-hidden="true" />
                    {t("curva.convienen")}
                  </li>
                ) : null}
                {puntos.some((p) => p.base === "api") ? (
                  <li>
                    <svg className="curva-muestra" viewBox="-8 -8 16 16" aria-hidden="true">
                      <circle className="curva-muestra-hueca" r={5} />
                    </svg>
                    {t("curva.hueco")}
                  </li>
                ) : null}
              </ul>
              {frontera.length === 0 ? <p className="pn-nota">{t("curva.sinLinea")}</p> : null}
              {forma === "grafico" ? <Lienzo puntos={puntos} frontera={frontera} /> : <TablaCurva puntos={puntos} frontera={frontera} />}
            </>
          ) : null}
          <p className="curva-pie">
            <span>{t(estado === "foto" ? "curva.fechaFoto" : "curva.fecha", { fecha })}</span>
            <AtribucionAA />
            {v.planes.datos ? <AtribucionPriors /> : null}
          </p>
        </>
      ) : null}
    </div>
  );
}
