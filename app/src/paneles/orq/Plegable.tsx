// Un renglón que se abre. El contenido siempre está dibujado (oculto si está cerrado) para que el buscador de Ajustes lo encuentre:
// un salto a una fila de adentro lo abre.
import { useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { pendienteDeMostrar, suscribir } from "../ajustes-nav";

export function Plegable({ titulo, resumen, abiertoInicial = false, children }: { titulo: string; resumen?: string; abiertoInicial?: boolean; children: ReactNode }) {
  const [abierto, setAbierto] = useState(abiertoInicial);
  const id = useId();
  const cuerpo = useRef<HTMLDivElement>(null);
  const salto = useSyncExternalStore(suscribir, pendienteDeMostrar, () => null);
  useLayoutEffect(() => {
    if (salto && [...(cuerpo.current?.querySelectorAll<HTMLElement>("[data-opc]") ?? [])].some((x) => x.dataset.opc === salto.opc)) setAbierto(true);
  }, [salto]);
  return (
    <section className="orq-plegable">
      <h2>
        <button type="button" aria-expanded={abierto} aria-controls={id} onClick={() => setAbierto(!abierto)}>
          <span className="orq-plegable-t">{titulo}</span>
          {resumen ? <span className="orq-plegable-r">{resumen}</span> : null}
          <ChevronDown size={18} aria-hidden />
        </button>
      </h2>
      <div id={id} ref={cuerpo} className="orq-plegable-c" hidden={!abierto}>
        {children}
      </div>
    </section>
  );
}
