// Repite una lectura cada tanto mientras la ventana está a la vista. Un solo bucle a la vez: ni un pedido en vuelo ni un reloj que venció
// con la ventana escondida abren otro o lo dejan muerto (src/hilo/useWorkerVivo.ts y Fondo.tsx).

/** Lee ya y después cada `cada` ms. Escondida no se lee nada; al volver, sigue en el acto. Devuelve cómo pararlo. */
export function repetirALaVista(leer: () => Promise<unknown>, cada: number): () => void {
  let sigue = true;
  let enCurso = false;
  let espera: ReturnType<typeof setTimeout> | undefined;
  const olvidar = () => {
    if (espera !== undefined) clearTimeout(espera);
    espera = undefined;
  };
  const paso = async () => {
    olvidar();
    if (!sigue || document.hidden || enCurso) return;
    enCurso = true;
    try {
      await leer();
    } finally {
      enCurso = false;
      if (sigue && !document.hidden) espera = setTimeout(paso, cada);
    }
  };
  const cambio = () => {
    if (document.hidden) olvidar();
    else if (espera === undefined) void paso();
  };
  document.addEventListener("visibilitychange", cambio);
  void paso();
  return () => {
    sigue = false;
    olvidar();
    document.removeEventListener("visibilitychange", cambio);
  };
}
