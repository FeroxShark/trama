// El detalle de «¿Quién entrena con tus chats?»: un renglón por proveedor conectado y, abierto, los pasos con «Abrir ajustes» (la página oficial) o
// el comando para copiar, y «Ya lo apagué», que se deshace. Trama no puede ver ni cambiar esos ajustes, y lo dice al pie.
import { useState } from "react";
import { Copy, ExternalLink, Eye, CircleQuestionMark, UserCheck } from "lucide-react";
import { copiarConAviso } from "../copiar";
import { entradaDe } from "../datos/proveedores";
import { t } from "../i18n";
import { NoEntrenar } from "../paneles/NoEntrenar";
import { Boton } from "../ui/componentes";
import { FilaSuscripcion } from "./PanelSuscripciones";
import type { EstadoDatos, FilaDatos } from "./datos-entrenar";

const ICONO: Record<EstadoDatos, typeof Eye> = { prendido: Eye, nosabe: CircleQuestionMark, modelos: Eye, vos: UserCheck };
export const IconoDatos = ({ estado }: { estado: EstadoDatos }) => {
  const I = ICONO[estado];
  return <I className="ps-ic" data-datos={estado} strokeWidth={2} aria-hidden="true" />;
};

function Pasos({ f, varias, marcar }: { f: FilaDatos; varias: boolean; marcar: (id: string, si: boolean) => Promise<boolean> }) {
  const [ocupado, setOcupado] = useState(false);
  const [fallo, setFallo] = useState(false);
  const d = entradaDe(f.id).datos;
  if (!d) return null;
  const vos = f.estado === "vos";
  const alMarcar = async () => {
    setOcupado(true);
    setFallo(!(await marcar(f.id, !vos)));
    setOcupado(false);
  };
  return (
    <>
      {d.pasos.length && !vos ? (
        <ol className="ps-pasos">
          {d.pasos.map((p) => (
            <li key={p.texto}>
              <span>
                {t(p.texto)}
                {p.cmd ? <> <kbd>{p.cmd}</kbd></> : null}
              </span>
            </li>
          ))}
        </ol>
      ) : null}
      {varias && d.pasos.length && !vos ? <p className="ps-chico">{t("susc.d.varias")}</p> : null}
      {d.nota && !vos ? <p className={d.pasos.length ? "ps-chico" : undefined}>{t(d.nota)}</p> : null}
      {f.id === "opencode" ? <NoEntrenar /> : null}
      {d.pasos.length ? (
        <div className="ps-acciones">
          {vos ? null : d.enlace ? (
            <a className="ui-btn" data-primario="" href={d.enlace} target="_blank" rel="noreferrer">
              <ExternalLink size={15} strokeWidth={2} aria-hidden="true" />
              {t("susc.d.boton")}
            </a>
          ) : d.comando ? (
            <Boton primario onClick={() => void copiarConAviso(d.comando!)}>
              <Copy size={15} strokeWidth={2} aria-hidden="true" />
              {t("susc.d.copiar", { cmd: d.comando })}
            </Boton>
          ) : null}
          <Boton key="marca" className="ps-marca" aria-disabled={ocupado} onClick={() => void (ocupado || alMarcar())}>
            {t(vos ? "susc.d.deshacer" : "susc.d.ya")}
          </Boton>
        </div>
      ) : null}
      {fallo ? <p className="ps-error" role="alert">{t("susc.d.fallo")}</p> : null}
      <a className="ps-fuente" href={d.fuente} target="_blank" rel="noreferrer">
        {t("susc.d.fuente")}
      </a>
    </>
  );
}

export function DatosEntrenar({ filas, conVarias, marcar }: { filas: readonly FilaDatos[]; conVarias: ReadonlySet<string>; marcar: (id: string, si: boolean) => Promise<boolean> }) {
  const [abierta, setAbierta] = useState<string | null>(() => (filas.find((f) => f.estado !== "vos" && f.estado !== "modelos") ?? filas[0])?.id ?? null);
  return (
    <>
      <div className="ps-lista">
        {filas.map((f) => (
          <FilaSuscripcion
            key={f.id}
            id={f.id}
            nombre={f.nombre}
            abierta={abierta === f.id}
            alTocar={() => setAbierta((x) => (x === f.id ? null : f.id))}
            sub={
              <>
                <IconoDatos estado={f.estado} />
                <span className="ps-datos-txt" data-datos={f.estado}>{f.texto}</span>
              </>
            }
          >
            <Pasos f={f} varias={conVarias.has(f.id)} marcar={marcar} />
          </FilaSuscripcion>
        ))}
      </div>
      <p className="ps-chico ps-honesto">{t("susc.d.honesto")}</p>
    </>
  );
}
