// Parar una cosa que corre (un worker, una tarea de fondo) desde el chat: la hoja del celular (EstadoCelular.tsx) y el techo de la caja (Techo.tsx).
import { useEffect, useState } from "react";
import { t, textoMain } from "../i18n";
import { mensaje } from "../puente";

/** Pide un segundo toque en el mismo lugar: un toque de paso no corta el trabajo de nadie. */
export function Parar({ parar, nombre, texto, clase, claseError }: { parar: () => Promise<unknown>; nombre: string; texto: string; clase: string; claseError: string }) {
  const [fase, setFase] = useState<"nada" | "seguro" | "parando">("nada");
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (fase !== "seguro") return;
    const reloj = setTimeout(() => setFase("nada"), 4000);
    return () => clearTimeout(reloj);
  }, [fase]);
  const tocar = () => {
    if (fase === "nada") return setFase("seguro");
    setFase("parando");
    setError(null);
    parar().catch((e) => {
      setFase("nada");
      setError(textoMain(mensaje(e)));
    });
  };
  const dice = fase === "seguro" ? t("hoja.pararSeguro") : fase === "parando" ? t("accion.parando") : texto;
  return (
    <>
      <button type="button" className={clase} data-fase={fase} aria-label={fase === "nada" ? nombre : `${nombre}. ${dice}`} disabled={fase === "parando"} onClick={tocar}>
        {dice}
      </button>
      {error ? (
        <p className={claseError} role="alert">
          {error}
        </p>
      ) : null}
    </>
  );
}
