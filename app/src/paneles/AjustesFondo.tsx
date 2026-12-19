// Ajustes > Apariencia, sólo en el navegador (el teléfono): qué se ve detrás de los paneles y cuánto (src/fondo.ts). La foto se
// prepara y se guarda en este dispositivo; nada de esto va a preferencias.json ni al motor.
import { useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { alCambiarFondo, elegirFondo, fondoElegido, fotoLista, ponerFoto, traerFoto } from "../fondo";
import { FONDO_FOTO, FONDOS, PASOS, type FondoId } from "../fondo-puro";
import { t, type ClaveSola } from "../i18n";
import { alCambiarApariencia, apariencia } from "../tipografia";
import { Boton } from "../ui/componentes";
import { IcApariencia, IcImagen, IcOk, ICONO } from "../ui/iconos";

type DatoProps = { nombre: ClaveSola; que: ClaveSola; icono?: ReactNode; children: ReactNode };

function Muestra({ id, nombre, puesto, alElegir, foto, children }: { id: FondoId | null; nombre: string; puesto: boolean; alElegir: () => void; foto?: string; children?: ReactNode }) {
  return (
    <button type="button" role="radio" className="fondo-op" aria-checked={puesto} data-fondo-id={id ?? "sin"} onClick={alElegir}>
      <span className="fondo-mini" data-fondo-muestra={id ?? "sin"} data-tarjeta={id && (id !== FONDO_FOTO || foto) ? "" : undefined} style={foto ? { backgroundImage: `url("${foto}")` } : undefined} aria-hidden="true">
        {children}
        {puesto ? (
          <span className="fondo-tilde">
            <IcOk size={13} strokeWidth={2.6} />
          </span>
        ) : null}
      </span>
      {nombre}
    </button>
  );
}

export function AjustesFondo({ Dato }: { Dato: (p: DatoProps) => ReactNode }) {
  const { id, paso } = useSyncExternalStore(alCambiarFondo, fondoElegido);
  const foto = useSyncExternalStore(alCambiarFondo, fotoLista);
  useSyncExternalStore(alCambiarApariencia, apariencia);
  const [estado, setEstado] = useState<"" | "preparando" | "error" | "sin-guardar">("");
  const campo = useRef<HTMLInputElement>(null);
  const etiqueta = useId();

  useEffect(() => void traerFoto(), []);

  const abrirGaleria = () => campo.current?.click();
  const usar = async (archivo: File) => {
    setEstado("preparando");
    try {
      const { guardarFoto, prepararFoto } = await import("../fondo-foto");
      const lista = await prepararFoto(archivo);
      ponerFoto(lista);
      elegirFondo({ id: FONDO_FOTO });
      setEstado(await guardarFoto(lista).then(() => "" as const, () => "sin-guardar" as const));
    } catch {
      setEstado("error");
    }
  };
  const claro = getComputedStyle(document.documentElement).colorScheme === "light";

  return (
    <Dato nombre="ajustes.fondo" que="ajustes.fondoQue" icono={<IcApariencia {...ICONO} />}>
      <div className="fondo-ops" data-luz={claro ? "claro" : "oscuro"} data-fondo-paso={paso} role="radiogroup" aria-label={t("ajustes.fondo")}>
        <Muestra id={null} nombre={t("ajustes.fondo.sin")} puesto={id === null} alElegir={() => elegirFondo({ id: null })} />
        {FONDOS.map((f) => (
          <Muestra key={f} id={f} nombre={t(`ajustes.fondo.${f}`)} puesto={id === f} alElegir={() => elegirFondo({ id: f })} />
        ))}
        <Muestra
          id={FONDO_FOTO}
          nombre={t(foto ? "ajustes.fondo.foto" : "ajustes.fondo.elegirFoto")}
          puesto={id === FONDO_FOTO}
          foto={foto?.[claro ? "claro" : "oscuro"]}
          alElegir={() => (foto ? elegirFondo({ id: FONDO_FOTO }) : abrirGaleria())}
        >
          {foto ? null : <IcImagen size={20} strokeWidth={1.75} />}
        </Muestra>
      </div>
      <input
        ref={campo}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          const archivo = e.target.files?.[0];
          e.target.value = "";
          if (archivo) void usar(archivo);
        }}
      />
      <div className="fondo-pie">
        {foto ? <Boton onClick={abrirGaleria}>{t("ajustes.fondo.otraFoto")}</Boton> : null}
        <p className="fondo-nota" role="status">
          {t(estado === "preparando" ? "ajustes.fondo.preparando" : "ajustes.fondo.privada")}
        </p>
        {estado === "error" || estado === "sin-guardar" ? (
          <p className="fondo-nota" role="alert">
            {t(estado === "error" ? "ajustes.fondo.error" : "ajustes.fondo.sinGuardar")}
          </p>
        ) : null}
      </div>
      {id ? (
        <div className="fondo-pie">
          <span id={etiqueta} className="fondo-nota">
            {t("ajustes.fondo.transparencia")}
          </span>
          <div className="pn-seg" role="group" aria-labelledby={etiqueta}>
            {PASOS.map((p) => (
              <button key={p} type="button" aria-pressed={p === paso} onClick={() => elegirFondo({ paso: p })}>
                {t(`ajustes.fondo.paso.${p}`)}
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </Dato>
  );
}
