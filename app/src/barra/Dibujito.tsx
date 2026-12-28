// El dibujito del logo de un chat mientras trabaja: el ícono del gesto (los mismos de la escena de adentro).
import { ICONO_GESTO } from "./LogoChat";
import type { GestoChat } from "./gesto-logica";

export function Dibujito({ g }: { g: GestoChat }) {
  if (g.gesto === "quieto") return null;
  const Icono = ICONO_GESTO[g.gesto];
  return <Icono size={11} strokeWidth={2.4} />;
}
