// «Integrar solo está frenado», en el riel (AvisosRiel.tsx): la carpeta de un proyecto lleva más de 10 minutos con algo de git a medias o
// fuera de toda rama, y por eso ninguna rama de workers entra sola (electron/autointegrar.ts, `trabas`). Se va al arreglarse o con «Entendido»;
// por la misma espera no vuelve a salir.
import { memo, useEffect, useState } from "react";
import { fuentePaneles, type EstadoAuto } from "../datos/paneles";
import { t } from "../i18n";
import { useIdioma } from "../i18n/react";

type Traba = EstadoAuto["trabas"][number];

const CLAVE = "trama:trabas-vistas";
const clave = (x: Traba) => `${x.proyecto} ${x.desde}`;
/** Las ya vistas; se guardan para que recargar la ventana no las repita. */
const leerVistas = (): string[] => {
  try {
    const j: unknown = JSON.parse(localStorage.getItem(CLAVE) ?? "[]");
    return Array.isArray(j) ? j.map(String) : [];
  } catch {
    return [];
  }
};

export const AvisoTrabas = memo(function AvisoTrabas() {
  useIdioma();
  const [trabas, setTrabas] = useState<Traba[]>([]);
  const [vistas, setVistas] = useState(leerVistas);
  useEffect(() => {
    let vivo = true;
    // Una máquina con una Trama anterior no manda `trabas`.
    const poner = (e: EstadoAuto) => vivo && setTrabas(e.trabas ?? []);
    const soltar = fuentePaneles.auto.alCambiar(poner);
    void fuentePaneles.auto.leer().then(poner, () => {});
    return () => {
      vivo = false;
      soltar();
    };
  }, []);

  const entendido = (x: Traba) => {
    const van = [...vistas, clave(x)].slice(-20);
    setVistas(van);
    try {
      localStorage.setItem(CLAVE, JSON.stringify(van));
    } catch {
      /* sin almacenamiento: vale hasta recargar */
    }
  };
  return trabas
    .filter((x) => !vistas.includes(clave(x)))
    .map((x) => (
      <div key={clave(x)} className="avc avl" role="group" aria-label={t("traba.titulo")} data-aviso-traba={x.proyecto}>
        <p className="avc-n" role="status">{x.que ? t("traba.medias", { p: x.proyecto, que: x.que }) : t("traba.sinRama", { p: x.proyecto })}</p>
        <div className="avc-a">
          <button type="button" onClick={() => entendido(x)}>
            {t("traba.entendido")}
          </button>
        </div>
      </div>
    ));
});
