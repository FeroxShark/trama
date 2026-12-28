// Con el teclado del celular abierto la escena del chat se pliega (LogoTrabaja.tsx) y el logo sigue trabajando, chico, arriba: en la cabecera,
// con su lugar propio antes del título, sin pisar nada. Sin teclado no se dibuja (y con teclado la ventana siempre es angosta).
import { useCallback, useSyncExternalStore } from "react";
import { Dibujito } from "../barra/Dibujito";
import { LogoChat, textoFrase, useGesto } from "../barra/LogoChat";
import type { Lider } from "../datos/contrato";
import { useIdioma } from "../i18n/react";
import { useTeclado } from "./LogoTrabaja";
import { enCurso, suscribir } from "./vivo";

const NINGUNO: never[] = [];

function Chico({ l }: { l: Lider }) {
  useIdioma();
  const g = useGesto({ lider: l, estado: "corre", workers: NINGUNO });
  return (
    <span className="lch-cabecera" role="img" aria-label={g.frase ? textoFrase(g.frase) : undefined}>
      <LogoChat sid={l.id} modelo={l.modelo} estado="corre" gesto={g.gesto} marca={g.gesto === "quieto" ? null : <Dibujito g={g} />} />
    </span>
  );
}

export function LogoCabecera({ l }: { l: Lider }) {
  const teclado = useTeclado();
  const vivo = useSyncExternalStore(
    useCallback((fn: () => void) => suscribir(l.id, fn), [l.id]),
    () => enCurso(l.id).ocupado,
  );
  const ocupado = l.origen === "app" && !l.caido && (vivo ?? l.ocupado);
  return teclado && ocupado ? <Chico l={{ ...l, ocupado: true }} /> : null;
}
