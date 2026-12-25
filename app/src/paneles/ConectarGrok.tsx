// Grok en Plan y cupos: instalarlo, conectarlo sin terminal (el programa oficial da un enlace y un código, electron/grok-login.ts), qué hace xAI
// con los chats y desconectarlo. El código se muestra y no se guarda. Desde el celular no se conecta, como el login de los demás proveedores.
import { useCallback, useEffect, useRef, useState } from "react";
import { Copy, ExternalLink, TriangleAlert } from "lucide-react";
import { copiarConAviso } from "../copiar";
import { DatosEntrenar } from "../barra/DatosEntrenar";
import { filasDatos, type Apagados } from "../barra/datos-entrenar";
import { fuente, type CuentaEstado } from "../datos/fuente";
import { loginEnCurso, type LoginGrok } from "../datos/grok";
import { t, textoMain } from "../i18n";
import { Boton } from "../ui/componentes";
import { ComoInstalar } from "./ComoInstalar";

export type UsoLoginGrok = { login: LoginGrok | null | undefined; conectar: () => void; cancelar: () => void };

/** El login en curso, que sigue aunque se cierre Ajustes. `alConectar`: se vuelven a mirar las cuentas y la fila cambia sola. */
export function useLoginGrok(alConectar: () => void): UsoLoginGrok {
  const [login, setLogin] = useState<LoginGrok | null | undefined>(undefined);
  const vivo = useRef(true);
  const poner = useCallback((l: LoginGrok | null) => {
    if (!vivo.current) return;
    setLogin(l);
  }, []);
  useEffect(() => {
    vivo.current = true;
    const leer = (avisado: boolean) =>
      void fuente.loginGrok().then((l) => {
        poner(l);
        if (avisado && !loginEnCurso(l)) alConectar();
      }, () => undefined);
    leer(false);
    const soltar = fuente.alCambiarGrok(() => leer(true));
    return () => {
      vivo.current = false;
      soltar();
    };
  }, [alConectar, poner]);
  return {
    login,
    conectar: () => void fuente.conectarGrok().then(poner, () => undefined),
    cancelar: () => void fuente.cancelarGrok().then(poner, () => undefined),
  };
}

const hora = (ms: number) => {
  const f = new Date(ms);
  return [f.getHours(), f.getMinutes()].map((n) => String(n).padStart(2, "0")).join(":");
};

/** El enlace y el código, con Abrir, Copiar y Cancelar. */
function Codigo({ l, cancelar }: { l: LoginGrok; cancelar: () => void }) {
  return (
    <div className="cg" role="group" aria-label={t("cu.grokCodigoGrupo")}>
      <p className="cg-que">{t(l.codigo ? "cu.grokCodigoQue" : "cu.grokEnlaceQue")}</p>
      {l.codigo ? (
        <div className="cg-fila">
          <output className="cg-codigo" aria-label={t("cu.grokCodigo")}>{l.codigo}</output>
          <Boton onClick={() => void copiarConAviso(l.codigo!)}>
            <Copy size={14} strokeWidth={2} aria-hidden="true" />
            {t("cu.grokCopiarCodigo")}
          </Boton>
        </div>
      ) : null}
      <div className="cg-fila">
        <a className="ui-btn" data-primario="" href={l.url!} target="_blank" rel="noopener noreferrer">
          <ExternalLink size={14} strokeWidth={2} aria-hidden="true" />
          {t("cu.grokAbrir")}
        </a>
        <Boton onClick={() => void copiarConAviso(l.url!)}>
          <Copy size={14} strokeWidth={2} aria-hidden="true" />
          {t("cu.grokCopiarEnlace")}
        </Boton>
        <Boton onClick={cancelar}>{t("cu.cancelar")}</Boton>
      </div>
      <p className="cg-url">{l.url}</p>
      <p className="cg-que" role="status">
        {t("cu.grokEsperando")} {l.vence ? t("cu.grokVence", { hora: hora(l.vence) }) : null}
      </p>
    </div>
  );
}

/** Grok sin conectar: qué falta y, si se puede desde acá, el botón. */
export function ConectarGrok({ c, grok, alMirar }: { c: CuentaEstado | undefined; grok: UsoLoginGrok; alMirar: () => void }) {
  const l = grok.login;
  const mirar = <Boton onClick={alMirar}>{t("cu.volverAMirar")}</Boton>;
  if (l?.fase === "codigo") return <Codigo l={l} cancelar={grok.cancelar} />;
  if (!c?.instalado)
    return (
      <div className="cg" role="status">
        <p className="cg-que">
          <ComoInstalar id="grok" />
        </p>
        <p className="cg-que">{t("cu.grokIncluye")}</p>
        {mirar}
      </div>
    );
  if (l && loginEnCurso(l))
    return (
      <div className="cu-como" role="status">
        <span>{t(l.fase === "comprobando" ? "cu.grokComprobando" : "cu.grokPidiendo")}</span>
        <Boton onClick={grok.cancelar}>{t("cu.cancelar")}</Boton>
      </div>
    );
  const termino = l?.fase === "vencido" ? t("cu.grokVencido") : l?.fase === "cancelado" ? t("cu.grokCancelado") : null;
  const fallo = l?.fase === "fallo" ? textoMain(l.error ?? "main.grokLoginFallo") : null;
  return (
    <div className="cg">
      {c.error ? (
        <p className="cg-falla" role="alert">
          <TriangleAlert size={14} strokeWidth={2} aria-hidden="true" />
          <span>{t("cu.grokFallaQue", { detalle: textoMain(c.error) })}</span>
        </p>
      ) : (
        <p className="cg-que">{t(l === null ? "cu.grokSoloPc" : "cu.grokSinSesion")}</p>
      )}
      {termino ? <p className="cg-que" role="status">{termino}</p> : null}
      {fallo ? (
        <p className="cg-falla" role="alert">
          <TriangleAlert size={14} strokeWidth={2} aria-hidden="true" />
          <span>{t("cu.grokFalloLogin", { detalle: fallo })}</span>
        </p>
      ) : null}
      <div className="cg-fila">
        {l === null ? null : (
          <Boton primario={!c.error} disabled={l === undefined} onClick={grok.conectar}>
            {t(termino || fallo ? "cu.grokOtraVez" : "cu.conectar")}
          </Boton>
        )}
        {mirar}
      </div>
    </div>
  );
}

/** Qué puede hacer xAI con los chats y cómo se apaga: la misma pieza de «¿Quién entrena con tus chats?». */
export function EntrenaGrok() {
  const [apagados, setApagados] = useState<Apagados | null>(null);
  useEffect(() => {
    let vivo = true;
    void fuente.datosApagado().then((x) => vivo && setApagados(x), () => vivo && setApagados({}));
    return () => void (vivo = false);
  }, []);
  if (!apagados) return null;
  const marcar = async (id: string, si: boolean) => {
    try {
      setApagados(await fuente.marcarDatosApagado(id, si));
      return true;
    } catch {
      return false;
    }
  };
  return (
    <div className="cg cg-datos">
      <p className="cg-que">{t("cu.grokEntrena")}</p>
      <DatosEntrenar filas={filasDatos([{ proveedor: "grok", nombre: t("cu.grok") }], apagados)} conVarias={new Set()} marcar={marcar} />
    </div>
  );
}

/** Cerrar la sesión de Grok en esta PC (`grok logout`), con una pregunta antes. */
export function DesconectarGrok({ puede, alMirar }: { puede: boolean; alMirar: () => void }) {
  const [pregunta, setPregunta] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!puede) return <p className="cg-que">{t("cu.grokSalirSoloPc")}</p>;
  const salir = async () => {
    setOcupado(true);
    setError(null);
    const r = await fuente.salirGrok();
    setOcupado(false);
    if (!r.ok) return setError(textoMain(r.error));
    setPregunta(false);
    alMirar();
  };
  return (
    <div className="cg">
      {pregunta ? <p className="cg-que">{t("cu.grokSalirPregunta")}</p> : null}
      <div className="cg-fila">
        <Boton disabled={ocupado} aria-busy={ocupado} onClick={() => (pregunta ? void salir() : setPregunta(true))}>
          {t("cu.grokSalir")}
        </Boton>
        {pregunta ? <Boton onClick={() => setPregunta(false)}>{t("cu.cancelar")}</Boton> : null}
      </div>
      {error ? <p className="cg-falla" role="alert"><TriangleAlert size={14} strokeWidth={2} aria-hidden="true" /><span>{error}</span></p> : null}
    </div>
  );
}
