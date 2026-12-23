// La marca de Trama mientras se actualiza (tejido.ts): los mismos cuatro hilos de Marca.tsx, cada uno en su capa. Debajo, el hilo tenue;
// encima, el tejido, que se descubre de punta a punta cuando su paso termina. Se descubre con `clip-path` sobre la capa entera: el
// recuadro de una línea recta no tiene alto y no sirve para recortarla.
import "./marca-tejida.css";
import type { Hilo } from "./tejido";

/** Dos horizontales (trama) y dos verticales (urdimbre), en el orden de los pasos. Juntos son los de Marca.tsx y los de index.html. */
export const HILOS = ["M2.5 8.5h2.5M12 8.5h9.5", "M2.5 15.5h9.5M19 15.5h2.5", "M8.5 2.5v9.5M8.5 19v2.5", "M15.5 2.5v2.5M15.5 12v9.5"];

const Trazo = ({ d, clase }: { d: string; clase: string }) => (
  <svg className={clase} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
    <path d={d} />
  </svg>
);

export function MarcaTejida({ hilos, className }: { hilos: Hilo[]; className?: string }) {
  return (
    <span className={`tej ${className ?? ""}`} aria-hidden="true">
      {HILOS.map((d, i) => (
        <span key={d} className="tej-h" data-e={hilos[i]} data-eje={i < 2 ? "x" : "y"}>
          <Trazo d={d} clase="tej-b" />
          <Trazo d={d} clase="tej-f" />
        </span>
      ))}
    </span>
  );
}
