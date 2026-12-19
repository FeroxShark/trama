// La pastilla «Abierto»: dice cuál es el chat que está abierto en el chat (el que se dejó al abrir la lista en el celular). Va al lado del título,
// en Calientes, en Anteriores, en la vista de un proyecto y en los resultados de la búsqueda, junto al contorno de 2 px del acento y `aria-current`.
// Ícono, palabra y color juntos: nunca sólo el color.
import { Check } from "lucide-react";
import { t as tr } from "../i18n";
import { useIdioma } from "../i18n/react";
import "./marca-abierto.css";

export function MarcaAbierto() {
  useIdioma();
  return (
    <span className="marca-abierto">
      <Check size={12} strokeWidth={3} aria-hidden="true" />
      {tr("lista.abierto")}
    </span>
  );
}
