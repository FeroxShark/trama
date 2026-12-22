// «Trama va a comprimir…», arriba en el riel (AvisosRiel.tsx): la primera vez pregunta antes de comprimir conversaciones viejas y quitar worktrees
// una vez por semana (electron/limpieza-pa.ts). Hasta que se conteste no corre nada, y el aviso queda. También lo contesta elegir en Ajustes >
// Proyectos. Sólo en la PC: desde el celular no se puede guardar.
import { memo, useEffect, useState } from "react";
import { alCambiarLimpieza, fuenteLimpieza } from "../datos/limpieza";
import { t, textoMain } from "../i18n";
import { useIdioma } from "../i18n/react";
import { esVentana, mensaje } from "../puente";

export const AvisoLimpieza = memo(function AvisoLimpieza() {
  useIdioma();
  const [falta, setFalta] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!esVentana()) return;
    let vivo = true;
    fuenteLimpieza.config().then((c) => vivo && setFalta(!c.contestado), () => {});
    const soltar = alCambiarLimpieza((c) => setFalta(!c.contestado));
    return () => {
      vivo = false;
      soltar();
    };
  }, []);
  if (!falta) return null;

  const contestar = (si: boolean) => {
    setGuardando(true);
    setError(null);
    fuenteLimpieza.guardar({ auto: si, comprimir: si }).catch((e) => setError(mensaje(e))).finally(() => setGuardando(false));
  };
  return (
    <div className="avc avl" role="group" aria-label={t("lmp.avisoTitulo")} data-aviso-limpieza>
      <p className="avc-n">{t("lmp.aviso")}</p>
      {error ? <p className="avc-n" role="alert">{t("lmp.avisoError", { e: textoMain(error) })}</p> : null}
      <div className="avc-a">
        <button type="button" className="avc-u" disabled={guardando} onClick={() => contestar(true)}>
          {t("lmp.avisoSi")}
        </button>
        <button type="button" disabled={guardando} onClick={() => contestar(false)}>
          {t("lmp.avisoNo")}
        </button>
      </div>
    </div>
  );
});
