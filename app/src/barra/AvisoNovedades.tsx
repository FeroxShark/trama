// «Novedades», la pastilla junto a «Trama» (AvisosRiel.tsx): tras arrancar con una versión nueva abre un globito con las viñetas de
// esa versión (y de las intermedias si saltó varias) del CHANGELOG.md del build. Cerrarlo de cualquier forma las da por vistas y la
// pastilla se va (guarda la versión en preferencias.json: ventana y celular comparten). Sin toasts ni sonidos y sin abrirse solo.
// Con escenas sin ver, la pastilla dice «Qué cambió» y abre esa pantalla (src/novedades), que si no estorba ya se abrió sola.
// En la primera instalación no aparece. La regla de qué mostrar es pura (`versionesAMostrar`, electron/novedades-cambios.ts); los
// textos del historial, en Ajustes.
import { memo, useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Sparkles } from "lucide-react";
import { fuente } from "../datos/fuente";
import { parsearCambios, versionesAMostrar, type Entrada } from "../../electron/novedades-cambios";
import { useFoco } from "../foco";
import { t } from "../i18n";
import { useIdioma } from "../i18n/react";
import { MODO } from "../modo";
import { abrirPendiente, estadoQueCambio, prepararQueCambio, suscribirQueCambio } from "../novedades/control";
import { Vinetas } from "../ui/Vinetas";
import { soloCierra } from "../toque-afuera";
import "./novedades.css";

export const AvisoNovedades = memo(function AvisoNovedades() {
  const id = useIdioma();
  const [estado, setEstado] = useState<{ version: string; entradas: Entrada[] } | null>(null);
  const [abierto, setAbierto] = useState(MODO.captura === "novedades");
  const caja = useRef<HTMLDivElement>(null);
  const globo = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let vivo = true;
    // Primero la pantalla: así la pastilla no dice una cosa y cambia a otra.
    void prepararQueCambio().then(() => fuente.novedades(id)).then((n) => {
      if (!vivo || !n.actual) return;
      const entradas = versionesAMostrar(parsearCambios(n.texto), n.vista, n.actual);
      if (entradas.length > 0) setEstado({ version: n.actual, entradas });
    });
    return () => {
      vivo = false;
    };
  }, [id]);

  // Verlas es haberlas visto: cerrar el globito (Listo, Esc, un clic afuera o la pastilla) las da por leídas.
  const version = estado?.version;
  const listo = useCallback(() => {
    if (version) fuente.cerrarNovedades(version);
    setAbierto(false);
    setEstado(null);
  }, [version]);
  useFoco(globo, { activo: abierto && !!estado, alCerrar: listo });
  useEffect(() => {
    if (!abierto || !version) return;
    const afuera = (e: PointerEvent) => {
      if (caja.current?.contains(e.target as Node)) return;
      soloCierra(e);
      listo();
    };
    addEventListener("pointerdown", afuera, true);
    return () => removeEventListener("pointerdown", afuera, true);
  }, [abierto, version, listo]);

  const qc = useSyncExternalStore(suscribirQueCambio, estadoQueCambio, estadoQueCambio);
  if (qc.pendiente)
    return (
      <div className="avc avn">
        <button type="button" className="avc-b" aria-haspopup="dialog" aria-label={t("qc.nombre")} onClick={abrirPendiente}>
          <Sparkles className="avn-i" size={11} strokeWidth={2.2} aria-hidden="true" />
          <span className="avc-p" aria-hidden="true" />
          <span className="ra-corta">{t("qc.nombre")}</span>
          <span className="ra-larga">{t("qc.nombre")}</span>
        </button>
      </div>
    );

  if (!estado || qc.vista) return null;
  const { entradas } = estado;
  const titulo = t("nov.disponible", { v: estado.version });

  return (
    <div className="avc avn" ref={caja}>
      <button
        type="button"
        className="avc-b"
        aria-haspopup="dialog"
        aria-expanded={abierto}
        aria-label={`${t("riel.av.novedades")}: ${titulo}`}
        data-tip={abierto ? undefined : titulo}
        onClick={(e) => {
          if (abierto) return listo();
          // La barra puede estar de cualquier lado: el globito sale hacia donde hay lugar, al costado.
          const riel = e.currentTarget.closest(".riel")?.getBoundingClientRect();
          if (riel) caja.current?.setAttribute("data-lado", riel.left + riel.width / 2 > innerWidth / 2 ? "izq" : "der");
          setAbierto(true);
        }}
      >
        <Sparkles className="avn-i" size={11} strokeWidth={2.2} aria-hidden="true" />
        <span className="avc-p" aria-hidden="true" />
        <span className="ra-corta">{t("riel.av.novedades")}</span>
        <span className="ra-larga">{titulo}</span>
      </button>
      {abierto ? (
        <div ref={globo} className="avc-g avn-g" role="dialog" aria-label={titulo} tabIndex={-1}>
          <div className="avc-t">{titulo}</div>
          <div className="avn-cuerpo">
            {entradas.map((e) => (
              <section key={e.version} className="avn-ver">
                {entradas.length > 1 ? <h3 className="avn-v">v{e.version}</h3> : null}
                <Vinetas items={e.items} />
              </section>
            ))}
          </div>
          <div className="avc-a">
            <button type="button" className="avc-u" onClick={listo}>
              {t("nov.listo")}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
});
