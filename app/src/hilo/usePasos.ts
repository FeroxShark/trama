// Los pasos de un worker (la vista de worker): se piden al abrirlo, llegan por lotes (`pasos:cambio`) y se sueltan al cerrarlo.
// Lo último visto de cada uno se recuerda (acotado) y se pinta en el primer cuadro al volver, mientras se pide de nuevo.
// `undefined`: todavía leyendo; `null`: no se pudo leer (la vista de siempre); una vista con `hay: false`: sin transcript todavía.
import { useEffect, useState } from "react";
import { fuente } from "../datos/fuente";
import type { VistaPasos } from "../datos/pasos";
import { vistas } from "./adelanto";
import { seguirVista } from "../datos/seguir-vista";

type Estado = { id: string; vista: VistaPasos | null };

export function usePasos(id: string | null): VistaPasos | null | undefined {
  const [e, setE] = useState<Estado | null>(null);

  useEffect(() => {
    if (!id) return;
    return seguirVista(id, fuente, vistas, (vista) => setE({ id, vista }));
  }, [id]);

  if (!id) return null;
  // Nunca la de otro: o la de este id ya leída, o la recordada de este id.
  return e && e.id === id ? e.vista : vistas.ver(id);
}
