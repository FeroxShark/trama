// "`pa` no está en tu PATH", al pie de la barra con las demás pastillas: la AppImage dejó los comandos en ~/.local/bin al arrancar
// (electron/comandos-instalar.ts) y esa carpeta no está en el PATH. Da la línea exacta para agregar, con botón de copiar. Sale una sola
// vez en la vida de la instalación (el main lo anota al leerlo) y queda hasta que se toca «Entendido».
import { memo, useCallback, useEffect, useRef, useState } from "react";
import { copiar } from "../copiar";
import { fuente, type AvisoPath as Aviso } from "../datos/fuente";
import { useFoco } from "../foco";
import { t } from "../i18n";
import { useIdioma } from "../i18n/react";

// Se gasta al leerlo: se guarda en memoria para que no se pierda si la barra se desmonta (`Acople` al angostar).
let pedido: Promise<Aviso | null> | null = null;
let descartado = false;

export const AvisoPath = memo(function AvisoPath() {
  useIdioma();
  const [aviso, setAviso] = useState<Aviso | null>(null);
  const [abierto, setAbierto] = useState(true);
  const [copiado, setCopiado] = useState(false);
  const globo = useRef<HTMLDivElement>(null);
  const boton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    let vivo = true;
    pedido ??= fuente.avisoPath().catch(() => null);
    void pedido.then((a) => vivo && !descartado && setAviso(a));
    return () => void (vivo = false);
  }, []);
  const alCerrar = useCallback(() => setAbierto(false), []);
  useFoco(globo, { activo: abierto && !!aviso, alCerrar, devolver: () => boton.current });
  if (!aviso) return null;

  return (
    <div className="avc avs">
      <button ref={boton} type="button" className="avc-b" aria-haspopup="dialog" aria-expanded={abierto} onClick={() => setAbierto((x) => !x)}>
        <span className="avc-p" aria-hidden="true" />
        {t("path.pastilla")}
      </button>
      {abierto ? (
        <div ref={globo} className="avc-g" role="dialog" aria-label={t("path.titulo")} tabIndex={-1}>
          <div className="avc-t">{t("path.titulo")}</div>
          <div className="avc-n">{aviso.archivo ? t("path.enArchivo", { archivo: aviso.archivo }) : t("path.enTerminal")}</div>
          <code className="avc-c">{aviso.linea}</code>
          <div className="avc-a">
            <button type="button" aria-live="polite" onClick={() => void copiar(aviso.linea).then(setCopiado)}>
              {copiado ? t("path.copiado") : t("path.copiar")}
            </button>
            <button
              type="button"
              className="avc-u"
              onClick={() => {
                descartado = true;
                setAviso(null);
              }}
            >
              {t("path.entendido")}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
});
