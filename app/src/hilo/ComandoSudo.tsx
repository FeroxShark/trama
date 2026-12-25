// El comando de un pedido de sudo como se lee antes de aprobarlo, igual en la tarjeta del chat (TarjetaSudo.tsx) y en «Esperan sudo»
// (ColaSudo.tsx): entero, sin recorte ni scroll propio, con las líneas numeradas si son varias, lo que no se ve escapado y las letras que
// parecen latinas señaladas y los espacios del final de una línea a la vista. Y los guiones que corre (electron/sudo-archivos.ts), con lo que hay en cada uno.
import { memo, useCallback, useEffect, useMemo, useState } from "react";
import { FileCode2, Languages, ListOrdered, Space, TriangleAlert } from "lucide-react";
import { partesDeComando, porQueNoCorre, sinSudo, tieneFinales, tieneParecidas } from "../../electron/sudo-comando";
import { archivosQueCorre } from "../../electron/sudo-corre";
import { idioma, t } from "../i18n";
import { MODO } from "../modo";
import { Girando } from "../ui/Girando";
import { archivosDeMuestra, lineasDe, normalizarArchivos, type ArchivoSudo, type PuenteSudo } from "./sudo-logica";
import "./comando-sudo.css";

const Partes = memo(function Partes({ texto }: { texto: string }) {
  return partesDeComando(texto).map((p, i) =>
    p.parecida ? (
      <mark key={i} className="csudo-parecida">
        {p.texto}
      </mark>
    ) : p.final ? (
      <mark key={i} className="csudo-final">
        {p.texto}
      </mark>
    ) : (
      p.texto
    ),
  );
});

export function ComandoSudo({ comando }: { comando: string }) {
  const lineas = comando.split("\n");
  const varias = lineas.length > 1;
  const generado = useMemo(() => archivosQueCorre(sinSudo(comando) ?? comando).generado, [comando]);
  return (
    <>
      {varias ? (
        <p className="csudo-aviso" data-sudo-lineas={lineas.length}>
          <ListOrdered size={15} strokeWidth={2} aria-hidden="true" />
          <span>{t("sudo.lineas", { n: lineas.length })}</span>
        </p>
      ) : null}
      <pre className="csudo-cmd" aria-label={t("sudo.comando")} data-varias={varias || undefined}>
        <code>
          {varias
            ? lineas.map((l, i) => (
                <span key={i} className="csudo-linea">
                  <Partes texto={l} />
                  {"\n"}
                </span>
              ))
            : <Partes texto={comando} />}
        </code>
      </pre>
      {generado ? (
        <p className="csudo-aviso" data-sudo-generado="">
          <TriangleAlert size={15} strokeWidth={2.2} aria-hidden="true" />
          <span>{t("sudo.generado")}</span>
        </p>
      ) : null}
      {tieneFinales(comando) ? (
        <p className="csudo-aviso" data-sudo-finales="">
          <Space size={15} strokeWidth={2} aria-hidden="true" />
          <span>{t("sudo.finales")}</span>
        </p>
      ) : null}
      {tieneParecidas(comando) ? (
        <p className="csudo-aviso" data-sudo-parecidas="">
          <Languages size={15} strokeWidth={2} aria-hidden="true" />
          <span>{t("sudo.parecidas")}</span>
        </p>
      ) : null}
    </>
  );
}

export type EstadoArchivos = { estado: "mirando" } | { estado: "listo"; archivos: ArchivoSudo[] } | { estado: "no"; porque: "temporal" | "sin mirar" | "en pc" };
const NINGUNO: EstadoArchivos = { estado: "listo", archivos: [] };
const MIRANDO: EstadoArchivos = { estado: "mirando" };
const SIN_MIRAR: EstadoArchivos = { estado: "no", porque: "sin mirar" };

/** Los guiones que corre `comando` en `maquina`, leídos una vez; `releer` los vuelve a mirar. Con `activo` en `false` no pide nada. */
export function useArchivosSudo(puente: PuenteSudo | null, id: string, comando: string, maquina: string, activo: boolean): [EstadoArchivos, () => void] {
  const hay = useMemo(() => porQueNoCorre(comando) === null && archivosQueCorre(sinSudo(comando) ?? comando).archivos.length > 0, [comando]);
  const pedir = hay && activo && maquina !== "";
  const [vuelta, setVuelta] = useState(0);
  const llave = JSON.stringify([id, comando, maquina, vuelta]);
  const [visto, setVisto] = useState<{ llave: string; estado: EstadoArchivos } | null>(null);
  useEffect(() => {
    if (!pedir || MODO.captura) return;
    let vivo = true;
    const poner = (estado: EstadoArchivos) => vivo && setVisto({ llave, estado });
    if (!puente?.archivos) poner(SIN_MIRAR);
    else
      puente.archivos(id, comando, maquina).then(
        (x) => {
          const archivos = normalizarArchivos(x);
          const error = (x as { error?: unknown } | null)?.error;
          poner(archivos ? { estado: "listo", archivos } : error === "temporal" || error === "en pc" ? { estado: "no", porque: error } : SIN_MIRAR);
        },
        () => poner(SIN_MIRAR),
      );
    return () => void (vivo = false);
  }, [pedir, puente, id, comando, maquina, llave]);
  const releer = useCallback(() => setVuelta((n) => n + 1), []);
  if (!pedir) return [NINGUNO, releer];
  if (MODO.captura) return [{ estado: "listo", archivos: archivosDeMuestra(comando, idioma() === "en") }, releer];
  return [visto?.llave === llave ? visto.estado : MIRANDO, releer];
}

/** Con pocas líneas el archivo se muestra abierto. */
const CORTO = 16;

export function ArchivosSudo({ vista, maquina }: { vista: EstadoArchivos; maquina: string }) {
  if (vista.estado === "mirando")
    return (
      <p className="csudo-aviso" role="status">
        <Girando size={14} strokeWidth={2.2} />
        <span>{t("sudo.archivoMirando")}</span>
      </p>
    );
  if (vista.estado === "no")
    return vista.porque === "temporal" ? null : (
      <p className="csudo-aviso" data-mal="" role="alert">
        <TriangleAlert size={15} strokeWidth={2.2} aria-hidden="true" />
        <span>{vista.porque === "en pc" ? t("sudo.archivoEnPc") : t("sudo.sinMirar", { maquina })}</span>
      </p>
    );
  return vista.archivos.map((a) => {
    const n = a.texto === null ? 0 : lineasDe(a.texto);
    return (
      <div key={a.ruta} className="csudo-archivo" data-sudo-archivo={a.ruta}>
        <p className="csudo-aviso">
          <FileCode2 size={15} strokeWidth={2} aria-hidden="true" />
          <span>
            {t("sudo.archivo")} <code>{a.ruta === a.real ? a.ruta : `${a.ruta} → ${a.real}`}</code>
          </span>
        </p>
        {a.texto === null ? (
          <p className="csudo-nota">{t("sudo.archivoCerrado")}</p>
        ) : (
          <details className="csudo-salida" open={n <= CORTO}>
            <summary>{n === 1 ? t("sudo.archivoVer1") : t("sudo.archivoVer", { n })}</summary>
            <pre tabIndex={0} aria-label={a.ruta}>
              <Partes texto={a.texto} />
            </pre>
          </details>
        )}
        {a.cortado ? (
          <p className="csudo-aviso" data-mal="">
            <TriangleAlert size={15} strokeWidth={2.2} aria-hidden="true" />
            <span>{t("sudo.archivoCortado")}</span>
          </p>
        ) : null}
      </div>
    );
  });
}
