// Enter con un adjunto a medio preparar (la PC): el mensaje espera y sale cuando termina, con todo junto. La espera es de la vista del chat:
// si se cambia de chat antes, no sale (saldría sin que nadie lo mire) y su caja lo dice. Nunca pasa a otro chat. Lo prueba tests/nada-callado.test.ts.
import { useCallback, useEffect, useRef, useState } from "react";
import { leerBorrador, llenarBorrador } from "./borradores";

export type Espera = { caja: string; fallas: number };

export function useEsperaAdjunto<Q extends Espera>(
  clave: string,
  texto: string,
  preparando: boolean,
  d: { fallas: () => { n: number; motivo: string }; fallo: (motivo: string) => void; salir: (q: Q) => void; aviso: () => string },
): [Q | null, (q: Q) => void] {
  const [espera, setEspera] = useState<Q | null>(null);
  /** Lo que todavía no salió, a mano para cuando la vista se va. */
  const pendiente = useRef<Q | null>(null);
  const poner = useCallback((q: Q | null) => {
    pendiente.current = q;
    setEspera(q);
  }, []);
  const aviso = useRef(d.aviso);
  aviso.current = d.aviso;
  useEffect(
    () => () => {
      const q = pendiente.current;
      pendiente.current = null;
      // Después de montar la vista que sigue: si es este mismo chat (cambió el armado), ya está escuchando su caja.
      if (q) queueMicrotask(() => leerBorrador(clave).texto === q.caja && llenarBorrador(clave, q.caja, aviso.current()));
    },
    [clave],
  );
  // Si falla, se dice y no sale. Si se sigue escribiendo, ese Enter no vale más.
  useEffect(() => {
    if (!espera) return;
    if (leerBorrador(clave).texto !== espera.caja) return poner(null);
    if (preparando) return;
    poner(null);
    const f = d.fallas();
    if (f.n !== espera.fallas) return d.fallo(f.motivo);
    d.salir(espera);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [espera, preparando, texto]);
  return [espera, poner];
}
