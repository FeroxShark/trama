// «<Modelo> se paga aparte de tu plan»: la pregunta antes de usarlo desde el celular (src/datos/pago.ts). Es un <dialog> para quedar encima
// de las hojas y de los otros diálogos, con el dibujo de la confirmación de cambio de motor (DialogoCambio.tsx) y el foco en «Cancelar».
import { useEffect, useId, useRef, useState } from "react";
import { Coins } from "lucide-react";
import { main } from "../puente";
import type { RespuestaLideres } from "../datos/contrato";
import { fuente } from "../datos/fuente";
import { fuentePaneles } from "../datos/paneles";
import { modelosDelMotor, ponerDesdeElCelular, ponerPreguntaPago, responderPago, type DondePago } from "../datos/pago";
import { t } from "../i18n";
import { MODO } from "../modo";
import { modeloDe, nombreModelo } from "./opciones";

type Pregunta = { modelo: string; donde: DondePago; contestar: (si: boolean) => void };

export function PreguntaPago() {
  const [cola, setCola] = useState<Pregunta[]>(() => (MODO.captura === "lider" && MODO.variante === "pago" ? [{ modelo: "dsh:deepseek/deepseek-v4-flash", donde: "chat", contestar: () => {} }] : []));
  useEffect(() => {
    ponerPreguntaPago((modelo, donde) => new Promise((contestar) => setCola((c) => [...c, { modelo, donde, contestar }])));
    main?.pago?.alPreguntar(responderPago);
    fuentePaneles.modelos().then((m) => ponerDesdeElCelular(m.soloPc === true), () => {});
    // Un chat que cambia de modelo desde cualquier lado (también la computadora) pierde lo que se aceptó para él.
    const ver = (r: RespuestaLideres) => modelosDelMotor(r.lideres.map((l) => ({ id: l.id, modelo: modeloDe(l.modelo) ?? l.modelo ?? "" })));
    const soltar = fuente.alCambiarLideres(ver);
    fuente.lideres().then(ver, () => {});
    return () => {
      soltar();
      ponerPreguntaPago(null);
    };
  }, []);
  const p = cola[0];
  if (!p) return null;
  return (
    <Dialogo
      pregunta={p}
      alContestar={(si) => {
        p.contestar(si);
        setCola((c) => c.slice(1));
      }}
    />
  );
}

function Dialogo({ pregunta, alContestar }: { pregunta: Pregunta; alContestar: (si: boolean) => void }) {
  const id = useId();
  const caja = useRef<HTMLDialogElement>(null);
  const no = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const d = caja.current;
    if (d && !d.open) d.showModal();
    // Enter por costumbre no gasta.
    no.current?.focus();
    return () => d?.close();
  }, [pregunta]);
  return (
    <dialog
      ref={caja}
      className="pago"
      role="alertdialog"
      aria-labelledby={id}
      onCancel={(e) => {
        e.preventDefault();
        alContestar(false);
      }}
      onClick={(e) => e.target === e.currentTarget && alContestar(false)}
      onKeyDown={(e) => e.key === "Escape" && e.stopPropagation()}
    >
      <div className="cambio">
        <p id={id} className="cambio-t">
          <Coins size={18} strokeWidth={2} aria-hidden="true" />
          {t(pregunta.donde === "chat" ? "pago.chat" : "pago.vez", { modelo: nombreModelo(pregunta.modelo).split(" · ")[0]!.replace(/^.*\//, "") })}
        </p>
        <div className="cambio-b">
          <button ref={no} type="button" className="btn2" data-pago-no onClick={() => alContestar(false)}>
            {t("pago.no")}
          </button>
          <button type="button" className="btn2 cambio-si" data-pago-si onClick={() => alContestar(true)}>
            {t("pago.si")}
          </button>
        </div>
      </div>
    </dialog>
  );
}
