// Actualizar, contado en la cabecera de la barra (en la computadora): al lado del logo que se teje va qué pasa y en qué paso, debajo los
// cuatro tramos y la línea con lo que falta. Ocupa lugar (la lista baja), no flota sobre nada y no abre globitos. Estos bloques no tienen
// estado: los arma AvisoClaude.tsx (Linux) y TejidoWindows.tsx, y la prueba tests/tejido.test.ts los llama directo. `Desplegar` anima
// la altura cuando cambia lo que se cuenta.
import { useLayoutEffect, useRef, type ReactNode } from "react";
import { Clock, TriangleAlert } from "lucide-react";
import type { PasoInstalacion } from "../datos/fuente";
import { t } from "../i18n";
import { MODO } from "../modo";
import { EsperaTrama } from "./EsperaTrama";
import { motivoError, numeroDePaso, textoFalta, tramosDe, type Hilo } from "./tejido";
import "./cabecera-act.css";

/** Lo que ocupa la fila del nombre: desde ahí crece el bloque al aparecer. */
const FILA = "2.25rem";
const quieto = () => MODO.datosFijos || matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * La altura sigue a lo de adentro, con transición: lo de abajo se corre suave en vez de saltar. Al aparecer crece desde la fila del
 * nombre; al irse (cancelar, descartar), lo que sigue a la cabecera sube animado.
 */
export function Desplegar({ children }: { children: ReactNode }) {
  const caja = useRef<HTMLDivElement>(null);
  const dentro = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const [c, d] = [caja.current, dentro.current];
    if (!c || !d) return;
    // Escondido (el menú de la barra plegada, cerrado) no mide nada: queda como está.
    const medir = () => void (d.offsetHeight && (c.style.height = `${d.offsetHeight}px`));
    if (!quieto() && d.offsetHeight) {
      c.style.height = FILA;
      void c.offsetHeight;
      c.dataset.vivo = "";
    }
    medir();
    const ojo = new ResizeObserver(() => {
      medir();
      if (!quieto()) c.dataset.vivo = "";
    });
    ojo.observe(d);
    const arriba = c.closest<HTMLElement>(".riel-arriba");
    return () => {
      ojo.disconnect();
      if (!arriba || quieto()) return;
      const antes = arriba.offsetHeight;
      queueMicrotask(() => {
        const sube = antes - arriba.offsetHeight;
        if (sube <= 0) return;
        for (let e = arriba.nextElementSibling; e; e = e.nextElementSibling) e.animate([{ translate: `0 ${sube}px` }, { translate: "0 0" }], { duration: 280, easing: "cubic-bezier(0.2, 0, 0, 1)" });
      });
    };
  }, []);
  return (
    <div className="cab-alto" ref={caja}>
      <div ref={dentro}>{children}</div>
    </div>
  );
}

type BloqueProps = {
  tipo: "actualizando" | "esperando" | "error" | "instalada";
  titulo: string;
  sub?: ReactNode;
  hilos?: readonly Hilo[] | null;
  /** Cuánto va del tramo que corre, si hay una medida. */
  parte?: number | null;
  children?: ReactNode;
};

function Bloque({ tipo, titulo, sub, hilos, parte = null, children }: BloqueProps) {
  const Icono = tipo === "error" ? TriangleAlert : tipo === "esperando" ? Clock : null;
  return (
    <div className="cab-act" data-tipo={tipo}>
      <div className="cab-tit">
        <div className="cab-t" role="status">
          {Icono ? <Icono aria-hidden="true" /> : null}
          <span>{titulo}</span>
        </div>
        {sub ? <div className="cab-s">{sub}</div> : null}
      </div>
      {hilos ? (
        <div className="cab-tramos" aria-hidden="true">
          {tramosDe(hilos, parte).map((x, i) => (
            <i key={i} data-e={x.estado} data-late={x.lleno === null ? "" : undefined} style={x.lleno === null ? undefined : { "--lleno": x.lleno } as React.CSSProperties} />
          ))}
        </div>
      ) : null}
      {children}
    </div>
  );
}

const Enlace = ({ texto, al }: { texto: string; al?: () => void }) =>
  al ? (
    <button type="button" className="cab-en" onClick={al}>
      {texto}
    </button>
  ) : null;

/**
 * Instalando. `falta`: ms estimados (`faltaMs`) o `null` y no se dice nada; `lento`: el registro calló hace rato. `texto` reemplaza
 * «Compilando, paso 2 de 4» (Windows no tiene esos pasos: dice «Bajando, 42 %»).
 */
export function Actualizando({ paso, hilos, falta, parte = null, lento = false, texto, alNotas, alRegistro }: { paso?: PasoInstalacion; hilos: readonly Hilo[]; falta: number | null; parte?: number | null; lento?: boolean; texto?: string; alNotas?: () => void; alRegistro?: () => void }) {
  const sub = texto ?? (paso ? t("tj.paso", { paso: t(`avance.${paso}`), n: numeroDePaso(paso) }) : t("tj.preparando"));
  const cuanto = falta === null ? null : textoFalta(falta);
  return (
    <Bloque tipo="actualizando" titulo={t("tj.actualizando")} sub={sub} hilos={hilos} parte={parte}>
      <div className="cab-pie">
        {lento ? (
          <span className="cab-lento" role="status">
            <TriangleAlert aria-hidden="true" />
            {t("avance.lento")}
          </span>
        ) : (
          <span>{cuanto ? t(cuanto.clave as "tj.falta", cuanto.vars as never) : ""}</span>
        )}
        {lento && alRegistro ? <Enlace texto={t("avance.verRegistro")} al={alRegistro} /> : <Enlace texto={t("tj.notas")} al={alNotas} />}
      </div>
    </Bloque>
  );
}

/** Esperando a que terminen: a quién, «Reiniciar igual» con lo que corta, y cancelar. */
export function Esperando({ hilos, espera, que, preparando, alCancelar, alIgual }: { hilos: readonly Hilo[] | null; espera: readonly string[]; que: string; preparando: boolean; alCancelar: () => void; alIgual: () => void }) {
  return (
    <Bloque tipo="esperando" titulo={t("tj.enEspera")} hilos={hilos}>
      <EsperaTrama espera={espera} que={que} preparando={preparando} alCancelar={alCancelar} alIgual={alIgual} />
    </Bloque>
  );
}

/** No se pudo: el motivo en llano (lo crudo queda en el tooltip y en el registro), en qué versión seguís y qué hacer. */
export function Fallo({ hilos, texto, crudo, instalada, alReintentar, alRegistro, alDescartar }: { hilos: readonly Hilo[] | null; texto: string; /** El error tal cual, ya traducido si era una clave. */ crudo?: string; instalada: string; alReintentar: () => void; alRegistro?: () => void; alDescartar: () => void }) {
  return (
    <Bloque tipo="error" titulo={t("tj.error")} hilos={hilos}>
      <div className="cab-s cab-motivo" role="alert" data-tip={crudo}>
        {t(motivoError(texto) as "tj.motivoRed")} {instalada ? t("tj.seguis", { v: instalada }) : null}
      </div>
      <div className="cab-bs">
        <button type="button" className="cab-b cab-pri" onClick={alReintentar}>
          {t("tj.reintentar")}
        </button>
        {alRegistro ? (
          <button type="button" className="cab-b" onClick={alRegistro}>
            {t("avance.verRegistro")}
          </button>
        ) : null}
        <Enlace texto={t("tj.descartar")} al={alDescartar} />
      </div>
    </Bloque>
  );
}

/** Ya instalada y falta que esta ventana la estrene. */
export function Instalada({ version, alReiniciar, alNotas }: { version: string; alReiniciar: () => void; alNotas?: () => void }) {
  return (
    <Bloque tipo="instalada" titulo={t("trama.instalada", { v: version })} sub={t("tj.faltaVentana")}>
      <div className="cab-bs">
        <button type="button" className="cab-b cab-pri" onClick={alReiniciar}>
          {t("trama.reiniciarVentana")}
        </button>
        <Enlace texto={t("tj.notas")} al={alNotas} />
      </div>
    </Bloque>
  );
}
