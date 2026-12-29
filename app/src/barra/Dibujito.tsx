// El dibujito del logo de un chat mientras trabaja: el ícono del gesto (los mismos de la escena de adentro).
// Pensando y corriendo el logo mismo ya es cerebro o consola: ahí no lleva dibujito en la esquina.
import { ICONO_GESTO } from "./LogoChat";
import type { GestoChat } from "./gesto-logica";

export function Dibujito({ g }: { g: GestoChat }) {
  if (g.gesto === "quieto" || g.gesto === "piensa" || g.gesto === "corre") return null;
  const Icono = ICONO_GESTO[g.gesto];
  return <Icono size={11} strokeWidth={2.4} />;
}
