// El aviso a la vista en la lista de chats del celular, debajo de «Trama»: «Actualizar a la X», y mientras dura, en qué está
// (palabraCelu, en celu-logica.ts). Toca y abre ActualizarCelu.tsx.
import { memo, useEffect, useState } from "react";
import { Clock, TriangleAlert } from "lucide-react";
import { fuente, type AvisoClaude } from "../datos/fuente";
import { t } from "../i18n";
import { useIdioma } from "../i18n/react";
import { abrirActualizarCelu } from "./celu-estado";
import { palabraCelu } from "./celu-logica";
import { useTejido } from "./tejido-estado";
import { faseEfectiva, yaEstrenada } from "./version-pagina";

/** El aviso de una Trama nueva, al abrir y cada vez que el celular vuelve a mostrarse. */
export function useAvisoTrama(): AvisoClaude | null | undefined {
  const [aviso, setAviso] = useState<AvisoClaude | null | undefined>(undefined);
  useEffect(() => {
    let vivo = true;
    const pedir = () => {
      if (document.visibilityState !== "visible") return;
      void fuente.avisoTrama().then(
        (a) => vivo && setAviso(a),
        () => {},
      );
    };
    void fuente.avisoTrama().then(
      (a) => vivo && setAviso(a),
      () => vivo && setAviso(null),
    );
    const soltar = fuente.alCambiarAvisoTrama(setAviso);
    window.addEventListener("online", pedir);
    document.addEventListener("visibilitychange", pedir);
    return () => {
      vivo = false;
      soltar();
      window.removeEventListener("online", pedir);
      document.removeEventListener("visibilitychange", pedir);
    };
  }, []);
  return aviso;
}

export const AvisoCelu = memo(function AvisoCelu() {
  useIdioma();
  const aviso = useAvisoTrama();
  const { act, ultimo } = useTejido();
  // La página ya es la que se instaló: el «hecho» del motor se cierra solo.
  const estrenada = act.fase === "hecho" && yaEstrenada(act.version);
  useEffect(() => {
    if (estrenada) fuente.limpiarTrama();
  }, [estrenada]);
  const fase = faseEfectiva(true, { tipo: "nada" }, act);
  if (fase.tipo === "nada" && !aviso) return null;
  const version = fase.tipo === "instalada" ? fase.version : (aviso?.ultima ?? (act.fase !== "error" && act.fase !== "nada" ? act.version : ""));
  const p = palabraCelu(fase.tipo, act, version, ultimo);
  const Icono = p.icono === "error" ? TriangleAlert : p.icono === "espera" ? Clock : null;
  // «Reiniciar la ventana» es de la computadora: en el teléfono la página ya se pone al día sola.
  const texto = fase.tipo === "instalada" ? t("ac.lista", { v: fase.version }) : t(p.clave as "ac.hay", p.vars as never);
  return (
    <button type="button" className="ac-aviso" data-fase={fase.tipo} data-aviso-celu="" onClick={abrirActualizarCelu}>
      {Icono ? <Icono size={13} strokeWidth={2.2} aria-hidden="true" /> : null}
      <span role="status">{texto}</span>
    </button>
  );
});
