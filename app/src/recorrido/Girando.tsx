// «Trabajando», con la palabra al lado siempre: el arco que gira lo mueve latido.ts (nada de animaciones CSS infinitas).
import { LoaderCircle } from "lucide-react";
import { useEffect } from "react";
import { latir } from "../barra/latido";

export function Girando({ tam = 14 }: { tam?: number }) {
  useEffect(latir, []);
  return <LoaderCircle className="gira" size={tam} strokeWidth={2.2} aria-hidden />;
}
