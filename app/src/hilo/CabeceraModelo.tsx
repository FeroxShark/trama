// El modelo del líder en la cabecera, sin texto largo: la marca de su familia (o el logo del motor) y el esfuerzo en rayitas; el nombre y el
// nivel, en el tooltip. Un modelo sin marca propia (local, OpenCode) se sigue leyendo por su nombre: un cuadrado no diría cuál es.
import { familiaDe, logoDeModelo } from "../barra/marca-familia";
import { MarcaFamilia } from "../barra/MarcaFamilia";
import { Tooltip } from "../ui/apoyo";
import { Esfuerzo } from "../ui/componentes";
import { Logo } from "./Logos";

export function CabeceraModelo({ modelo, titulo, effort, niveles }: { modelo: string | null; titulo: string; effort: string | null; niveles: readonly string[] }) {
  const logo = logoDeModelo(modelo);
  const familia = familiaDe(modelo);
  const nivel = effort && niveles.length ? effort : null;
  const dicho = [titulo, nivel].filter(Boolean).join(" · ");
  if (!dicho) return null;
  return (
    <Tooltip texto={dicho} lado="abajo">
      <span className="cab-modelo" tabIndex={0} role="img" aria-label={dicho}>
        {logo ? <Logo empresa={logo} /> : familia !== "otro" ? <MarcaFamilia familia={familia} /> : <span>{titulo}</span>}
        {nivel ? <Esfuerzo nivel={nivel} niveles={niveles} lleno={niveles.indexOf(nivel) + 1} /> : null}
      </span>
    </Tooltip>
  );
}
