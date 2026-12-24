// Actualizar en Windows, contado igual que en Linux (CabeceraAct.tsx), con lo que informa el actualizador de la carcasa: bajando (con su
// porcentaje de verdad) e instalando en la cabecera; lista, la pastilla «Actualizar» y su globito; si la bajada o la instalación fallan,
// el motivo y Reintentar. No hay pasos ni espera: electron-updater no interrumpe nada hasta que la persona toca.
import { memo, useCallback, useEffect, useRef, useState } from "react";
import { Download } from "lucide-react";
import pkg from "../../package.json" with { type: "json" };
import { carcasaActualiza } from "../carcasa";
import { fuente, INSTANTE_CAPTURA } from "../datos/fuente";
import { useFoco } from "../foco";
import { t } from "../i18n";
import { useIdioma } from "../i18n/react";
import { MODO } from "../modo";
import { soloCierra } from "../toque-afuera";
import { useAhora } from "../ui/Avance";
import { faltaMs } from "../ui/avance-logica";
import { Actualizando, Desplegar, Fallo } from "./CabeceraAct";
import { hilosWindows, palabraWindows } from "./tejido";
import { useTejido } from "./tejido-estado";
import "./marca-tejida.css";

/** Las notas del release, del repo que dice package.json (ni el dueño ni el repo van escritos en el código). */
const notasDe = (version: string) => {
  const repo = /github\.com[/:]([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/.exec(typeof pkg.repository === "string" ? pkg.repository : (pkg.repository as { url?: string }).url ?? "")?.[1];
  return repo && /^\d+\.\d+\.\d+$/.test(version) ? () => fuente.abrirNotasTrama(`https://github.com/${repo}/releases/tag/v${version}`) : undefined;
};

export const TejidoWindows = memo(function TejidoWindows() {
  useIdioma();
  const { windows: e, win } = useTejido();
  const [descartado, setDescartado] = useState("");
  const [abierto, setAbierto] = useState(MODO.captura === "normal" && MODO.variante === "carcasa-lista");
  const caja = useRef<HTMLDivElement>(null);
  const globo = useRef<HTMLDivElement>(null);
  const alCerrar = useCallback(() => setAbierto(false), []);
  const visible = abierto && e?.fase === "lista";
  useFoco(globo, { activo: visible, alCerrar });
  useEffect(() => {
    if (!visible) return;
    const afuera = (ev: PointerEvent) => {
      if (caja.current?.contains(ev.target as Node)) return;
      soloCierra(ev);
      setAbierto(false);
    };
    addEventListener("pointerdown", afuera, true);
    return () => removeEventListener("pointerdown", afuera, true);
  }, [visible]);
  const enCurso = e?.fase === "descargando" || e?.fase === "instalando";
  const reloj = useAhora(enCurso && INSTANTE_CAPTURA === undefined);

  if (!e || !carcasaActualiza) return null;
  const version = e.version ?? "";
  const clave = `${e.fase}:${version}`;
  if (descartado === clave) return null;
  const bloque = (hijos: React.ReactNode, fase: string) => (
    <div className="avc tj-trama" data-cual="trama" data-bloque="" data-fase={fase} data-vivo={fase === "actualizando" ? "" : undefined}>
      <Desplegar>{hijos}</Desplegar>
    </div>
  );

  if (enCurso) {
    const p = palabraWindows(e)!;
    const bajando = e.fase === "descargando";
    const previsto = bajando ? { bajando: win?.previsto.bajando, compilando: 0, motor: 0, ventana: 0 } : { ventana: win?.previsto.ventana };
    const hilos = hilosWindows(e)!;
    return bloque(
      <Actualizando
        hilos={hilos}
        texto={t(p.clave as "tj.falta", p.vars as never)}
        falta={faltaMs({ paso: bajando ? "bajando" : "ventana", desde: win?.desde, ahora: reloj, previsto })}
        parte={bajando && e.progreso !== undefined ? (e.progreso % 25) / 25 : null}
        alNotas={notasDe(version)}
      />,
      "actualizando",
    );
  }
  if (e.fase === "error" && win?.fallo)
    return bloque(<Fallo hilos={null} texto={e.mensaje ?? ""} crudo={e.mensaje} instalada="" alReintentar={() => void carcasaActualiza!.buscarActualizacion()} alDescartar={() => setDescartado(clave)} />, "error");
  if (e.fase !== "lista") return null;

  const alNotas = notasDe(version);
  return (
    <div className="avc tj-trama" data-cual="trama" ref={caja}>
      <div className="avc-fila">
        <button
          type="button"
          className="avc-b"
          aria-haspopup="dialog"
          aria-expanded={abierto}
          aria-label={`${t("riel.av.actualizar")}: ${t("trama.disponible", { v: version })}`}
          onClick={(ev) => {
            const riel = ev.currentTarget.closest(".riel")?.getBoundingClientRect();
            if (riel) caja.current?.setAttribute("data-lado", riel.left + riel.width / 2 > innerWidth / 2 ? "izq" : "der");
            setAbierto((x) => !x);
          }}
        >
          <Download className="tj-ic" aria-hidden="true" />
          <span className="avc-etq">{t("riel.av.actualizar")}</span>
        </button>
      </div>
      {abierto ? (
        <div ref={globo} className="avc-g" role="dialog" aria-label={t("trama.titulo")} tabIndex={-1}>
          <div className="avc-t">{t("trama.titulo")}</div>
          <div className="avc-v">
            <b>{version}</b>
          </div>
          <div className="avc-n">{t("carcasa.lista", { v: version })}</div>
          <div className="avc-a">
            <button type="button" className="avc-u" onClick={() => void carcasaActualiza!.reiniciarParaActualizar()}>
              {t("carcasa.reiniciar")}
            </button>
            {alNotas ? (
              <button type="button" className="avc-l" onClick={alNotas}>
                {t("tj.todasNotas")}
              </button>
            ) : null}
            <span className="esp" />
            <button type="button" className="avc-d" onClick={() => setDescartado(clave)}>
              {t("trama.descartar")}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
});
