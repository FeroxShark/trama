// Ajustes > Plan y cupos > Créditos de Claude. Sin conectar, qué es y tres pasos que se van tildando (los dos primeros los marca la
// persona; el tercero, la clave guardada). Conectado, cuánto queda, cuándo se renuevan y cuándo usarlos. La clave se escribe en el
// campo, va al proceso principal y se olvida: nada de lo que vuelve la trae. Desde el celular se mira y sólo se puede bajar a «nunca».
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Ban, Check, ExternalLink, KeyRound, Lock, Monitor, MousePointer2, Plug, TriangleAlert } from "lucide-react";
import { CREDITOS_DEL_PLAN_USD, MODOS_CREDITOS, type EstadoCreditos, type ModoCreditos } from "../../electron/creditos-claude-tipos";
import { usdGastado, usdQuedan, useCreditos } from "../datos/creditos";
import { fuentePaneles } from "../datos/paneles";
import { t, type ClaveSola } from "../i18n";
import { useIdioma } from "../i18n/react";
import { MODO } from "../modo";
import { mensaje } from "../puente";
import { fechaLarga } from "../tiempo";
import { Boton } from "../ui/componentes";
import { LogoProveedor } from "../ui/logos";
import "./creditos.css";

const URL_VINCULAR = "https://claude.ai/settings/billing";
const URL_CLAVES = "https://platform.claude.com/settings/keys";

/** Los pasos 1 y 2 ya marcados (Trama no puede saber si se hicieron). */
const PASOS = "trama.creditos.pasos";
function pasosDe(): [boolean, boolean] {
  const captura = /(?:^|-)cr-p([123])/.exec(MODO.variante ?? "")?.[1];
  if (captura) return [captura > "1", captura > "2"];
  try {
    const v = JSON.parse(localStorage.getItem(PASOS) ?? "") as unknown[];
    return [v[0] === true, v[1] === true];
  } catch {
    return [false, false];
  }
}

const MODO_CLAVES: Record<ModoCreditos, { nombre: ClaveSola; que: ClaveSola }> = {
  nunca: { nombre: "cr.nunca", que: "cr.nuncaQue" },
  "cuando-no-alcance": { nombre: "cr.noAlcance", que: "cr.noAlcanceQue" },
  siempre: { nombre: "cr.siempre", que: "cr.siempreQue" },
};

function Pastilla({ e }: { e: EstadoCreditos }) {
  const [tono, Icono, clave] = !e.conectado
    ? (["aviso", Plug, "cr.estSin"] as const)
    : e.problema === "clave"
      ? (["critico", TriangleAlert, "cr.estClave"] as const)
      : e.problema === "agotado"
        ? (["aviso", Ban, "cr.estAgotado"] as const)
        : e.problema === "sin-cuenta"
          ? (["aviso", TriangleAlert, "cr.estCuenta"] as const)
          : (["ok", Check, "cr.estOk"] as const);
  return (
    <span className="cr-est" data-tono={tono}>
      <Icono size={13} strokeWidth={2.2} aria-hidden />
      {t(clave)}
    </span>
  );
}

/** Un dibujo del botón que hay que tocar en la otra página (un esquema, no una captura): lo dicen también las palabras de arriba. */
function Dibujo({ url, titulo, boton, lista }: { url: string; titulo: string; boton: string; lista?: boolean }) {
  return (
    <div className="cr-dibujo" aria-hidden="true">
      <div className="cr-dibujo-url">
        <Lock size={11} />
        {url.replace("https://", "")}
      </div>
      <div className="cr-dibujo-pag">
        <b>{titulo}</b>
        {lista ? <span className="cr-dibujo-lista">{t("cr.dibujoOrg")}</span> : null}
        <span className="cr-dibujo-fila">
          <span className="cr-dibujo-btn">{boton}</span>
          <span className="cr-dibujo-aca">
            <MousePointer2 size={13} />
            {t("cr.tocaAca")}
          </span>
        </span>
      </div>
    </div>
  );
}

const Ojo = ({ children }: { children: ReactNode }) => (
  <p className="cr-ojo">
    <TriangleAlert size={14} strokeWidth={2.2} aria-hidden />
    <span>{children}</span>
  </p>
);

/** El campo de la clave. Lo escrito vive sólo acá y se borra al guardarlo. */
function PegarClave({ alGuardar, enfocar }: { alGuardar: (e: EstadoCreditos) => void; enfocar?: boolean }) {
  const [clave, setClave] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const idError = useId();
  const campo = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (enfocar) campo.current?.focus();
  }, [enfocar]);
  const guardar = (ev: FormEvent) => {
    ev.preventDefault();
    if (ocupado || !clave.trim()) return;
    setOcupado(true);
    setError(null);
    fuentePaneles.guardarClaveCreditos(clave).then(
      (e) => {
        setClave("");
        setOcupado(false);
        alGuardar(e);
      },
      (x) => {
        setOcupado(false);
        setError(mensaje(x));
      },
    );
  };
  return (
    <form className="cr-pegar" onSubmit={guardar}>
      <label className="cr-campo">
        <KeyRound size={15} aria-hidden />
        <input ref={campo} type="password" value={clave} autoComplete="off" spellCheck={false} aria-label={t("cr.campo")} aria-describedby={error ? idError : undefined} placeholder={t("cr.campoEj")} onChange={(e) => setClave(e.target.value)} />
      </label>
      {error ? (
        <p id={idError} className="cr-error" role="alert">
          <TriangleAlert size={14} aria-hidden />
          {error}
        </p>
      ) : null}
      <Boton type="submit" primario disabled={ocupado || !clave.trim()}>
        {t(ocupado ? "cr.guardando" : "cr.conectar")}
      </Boton>
    </form>
  );
}

const Enlace = ({ url, children, primario }: { url: string; children: ReactNode; primario?: boolean }) => (
  <a className="ui-btn cr-enlace" data-primario={primario || undefined} href={url} target="_blank" rel="noopener noreferrer">
    {children}
    <ExternalLink size={14} aria-hidden />
  </a>
);

function Guia({ e, alGuardar }: { e: EstadoCreditos; alGuardar: (e: EstadoCreditos) => void }) {
  const [hechos, setHechos] = useState(pasosDe);
  // El paso que la persona abrió tocando su título; sin eso, el primero sin tildar.
  const [elegido, setElegido] = useState<number | null>(null);
  const actual = elegido ?? (!hechos[0] ? 0 : !hechos[1] ? 1 : 2);
  const titulos = useRef<(HTMLButtonElement | null)[]>([]);
  const marcar = (i: 0 | 1) => {
    const n: [boolean, boolean] = [hechos[0] || i === 0, hechos[1] || i === 1];
    setHechos(n);
    setElegido(null);
    try {
      localStorage.setItem(PASOS, JSON.stringify(n));
    } catch {
      /* sin almacenamiento se vuelve a marcar */
    }
    // El botón que se tocó desaparece: el foco sigue en el paso que se abre.
    requestAnimationFrame(() => titulos.current[i + 1]?.focus());
  };
  const pasos: { titulo: ClaveSola; cuerpo: ReactNode }[] = [
    {
      titulo: "cr.paso1",
      cuerpo: (
        <>
          <p>{t("cr.paso1Que")}</p>
          <Dibujo url={URL_VINCULAR} titulo="API credits" boton="Link organization" lista />
          <p className="cr-nota">{t("cr.paso1Org")}</p>
          <Ojo>{t("cr.paso1Ojo")}</Ojo>
          {e.soloPc ? null : (
            <div className="cr-acciones">
              <Enlace url={URL_VINCULAR} primario>{t("cr.abrirClaude")}</Enlace>
              <Boton onClick={() => marcar(0)}>{t("cr.yaToque")}</Boton>
            </div>
          )}
        </>
      ),
    },
    {
      titulo: "cr.paso2",
      cuerpo: (
        <>
          <p>{t("cr.paso2Que")}</p>
          <Dibujo url={URL_CLAVES} titulo="API keys" boton="+ Create Key" />
          <Ojo>{t("cr.paso2Ojo")}</Ojo>
          {e.soloPc ? null : (
            <div className="cr-acciones">
              <Enlace url={URL_CLAVES} primario>{t("cr.abrirClaves")}</Enlace>
              <Boton onClick={() => marcar(1)}>{t("cr.yaCopie")}</Boton>
            </div>
          )}
        </>
      ),
    },
    { titulo: "cr.paso3", cuerpo: e.soloPc ? null : (
        <>
          <p>{t("cr.paso3Que")}</p>
          <PegarClave alGuardar={alGuardar} enfocar={elegido === 2} />
        </>
      ) },
  ];
  return (
    <>
      <p className="cr-que">{t("cr.que")}</p>
      <ol className="cr-pasos">
        {pasos.map((p, i) => {
          const hecho = i < 2 && hechos[i as 0 | 1];
          return (
            <li key={p.titulo} className="cr-paso" data-estado={i === actual ? "actual" : hecho ? "hecho" : "falta"}>
              <button ref={(b) => void (titulos.current[i] = b)} type="button" className="cr-paso-t" aria-current={i === actual ? "step" : undefined} onClick={() => setElegido(i)}>
                <span className="cr-num">{hecho && i !== actual ? <Check size={14} strokeWidth={2.6} aria-hidden /> : i + 1}</span>
                <span className="cr-paso-n">{t(p.titulo)}</span>
                {hecho ? <span className="cr-hecho">{t("cr.listo")}</span> : null}
              </button>
              {i === actual && p.cuerpo ? <div className="cr-paso-c">{p.cuerpo}</div> : null}
            </li>
          );
        })}
      </ol>
      {e.soloPc ? (
        <div className="cr-enpc">
          <Monitor size={18} aria-hidden />
          <span>
            <b>{t("cr.segui")}</b>
            <span>{t("cr.seguiQue")}</span>
          </span>
        </div>
      ) : null}
    </>
  );
}

/** Qué pasa cuando no se pueden usar, en palabras. */
export function Problema({ e, alGuardar }: { e: EstadoCreditos; alGuardar: (e: EstadoCreditos) => void }) {
  const [pegando, setPegando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const empezarDeNuevo = () => {
    setError(null);
    fuentePaneles.reiniciarCreditos().then(alGuardar, (x) => setError(mensaje(x)));
  };
  if (!e.problema) return null;
  const clave = e.problema === "clave";
  const [titulo, que] = clave
    ? (["cr.claveT", "cr.claveQue"] as const)
    : e.problema === "agotado"
      ? (["cr.agotadoT", "cr.agotadoQue"] as const)
      : (["cr.cuentaT", "cr.cuentaQue"] as const);
  return (
    <>
      <div className="cr-caja" data-tono={clave ? "critico" : "aviso"} role="status">
        <b>{t(titulo)}</b>
        <p>{t(que)}</p>
        {e.problema === "agotado" && e.vuelve ? <p>{t("cr.agotadoVuelve", { fecha: fechaLarga(e.vuelve) })}</p> : null}
      </div>
      {e.problema !== "sin-cuenta" ? null : e.soloPc ? (
        <div className="cr-enpc">
          <Monitor size={18} aria-hidden />
          <span>
            <b>{t("cr.reiniciarCel")}</b>
          </span>
        </div>
      ) : (
        <>
          <p>{t("cr.reiniciarQue", { tope: e.tope })}</p>
          {error ? (
            <p className="cr-error" role="alert">
              <TriangleAlert size={14} aria-hidden />
              {error}
            </p>
          ) : null}
          <div className="cr-acciones">
            <Boton onClick={empezarDeNuevo}>{t("cr.reiniciar")}</Boton>
          </div>
        </>
      )}
      {!clave ? null : e.soloPc ? (
        <div className="cr-enpc">
          <Monitor size={18} aria-hidden />
          <span>
            <b>{t("cr.claveCel")}</b>
            <span>{t("cr.claveCelQue")}</span>
          </span>
        </div>
      ) : pegando ? (
        <PegarClave
          enfocar
          alGuardar={(n) => {
            setPegando(false);
            alGuardar(n);
          }}
        />
      ) : (
        <div className="cr-acciones">
          <Boton primario onClick={() => setPegando(true)}>{t("cr.claveNueva")}</Boton>
          <Enlace url={URL_CLAVES}>{t("cr.abrirClaves")}</Enlace>
        </div>
      )}
    </>
  );
}

function Conectado({ e, alCambiar }: { e: EstadoCreditos; alCambiar: (e: EstadoCreditos) => void }) {
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const idCuando = useId();
  const idDia = useId();
  const pedir = (p: Promise<EstadoCreditos>) => {
    setOcupado(true);
    setError(null);
    p.then(
      (n) => {
        setOcupado(false);
        alCambiar(n);
      },
      (x) => {
        setOcupado(false);
        setError(mensaje(x));
      },
    );
  };
  return (
    <>
      {e.quedan !== null && e.gastado !== null ? (
        <div className="cr-saldo" data-cero={e.quedan < 1 || undefined}>
          <p className="cr-cifra">
            <b>{usdQuedan(e.quedan)}</b>
            <span>{t("cr.quedan", { tope: e.tope })}</span>
          </p>
          <div className="cr-barra" role="meter" aria-label={t("cr.titulo")} aria-valuemin={0} aria-valuemax={e.tope} aria-valuenow={Math.floor(e.quedan)} aria-valuetext={`${usdQuedan(e.quedan)} ${t("cr.quedan", { tope: e.tope })}`}>
            <i style={{ width: `${Math.max(0, Math.min(100, (e.quedan / e.tope) * 100))}%` }} />
          </div>
          <p className="cr-nota">
            {t("cr.gastado", { v: usdGastado(e.gastado) })}
            {e.reservado ? ` ${t("cr.apartado", { v: usdGastado(e.reservado) })}` : ""}
          </p>
          <p className="cr-nota">{e.renueva ? t(e.problema === "agotado" ? "cr.renuevaSolo" : "cr.renueva", { fecha: fechaLarga(e.renueva) }) : t(e.soloPc ? "cr.sinDiaCel" : "cr.sinDia")}</p>
        </div>
      ) : null}
      <Problema e={e} alGuardar={alCambiar} />
      <div className="cr-bloque">
        <h4 id={idCuando}>{t("cr.cuando")}</h4>
        <div className="cr-modos" role="group" aria-labelledby={idCuando}>
          {MODOS_CREDITOS.map((m) => (
            <button key={m} type="button" aria-pressed={e.modo === m} disabled={ocupado || (e.soloPc && m !== "nunca")} onClick={() => (e.modo === m ? undefined : pedir(fuentePaneles.modoCreditos(m)))}>
              {e.modo === m ? <Check size={14} strokeWidth={2.6} aria-hidden /> : null}
              <span>{t(MODO_CLAVES[m].nombre)}</span>
            </button>
          ))}
        </div>
        <p className="cr-nota">{t(MODO_CLAVES[e.modo].que)}</p>
        {e.soloPc ? <p className="cr-nota">{t("cr.celuModo")}</p> : null}
        {error ? (
          <p className="cr-error" role="alert">
            <TriangleAlert size={14} aria-hidden />
            {error}
          </p>
        ) : null}
      </div>
      {e.soloPc ? null : (
        <div className="cr-dia">
          <label htmlFor={idDia}>
            <span>{t("cr.dia")}</span>
            <small>{t("cr.diaQue")}</small>
          </label>
          <select id={idDia} className="pn-campo" value={e.dia ?? ""} disabled={ocupado} onChange={(ev) => pedir(fuentePaneles.diaCreditos(ev.target.value ? Number(ev.target.value) : null))}>
            <option value="">{t("cr.diaSin")}</option>
            {Array.from({ length: 31 }, (_x, i) => (
              <option key={i + 1} value={i + 1}>
                {i + 1}
              </option>
            ))}
          </select>
        </div>
      )}
      <p className="cr-guardada">
        <Lock size={13} aria-hidden />
        <span>{t("cr.guardada")}</span>
      </p>
      <p className="cr-chica">
        {t("cr.margen", { plan: CREDITOS_DEL_PLAN_USD, tope: e.tope })} {t("cr.chica")}
      </p>
    </>
  );
}

export function AjustesCreditos() {
  useIdioma();
  const [e, cambiar] = useCreditos();
  if (!e) return null;
  return (
    <section className="cr" data-opc="cr.titulo" aria-label={t("cr.titulo")}>
      <header className="cr-cab">
        <span className="cr-logo">
          <LogoProveedor id="claude" />
        </span>
        <h3>{t("cr.titulo")}</h3>
        <Pastilla e={e} />
      </header>
      {e.conectado ? <Conectado e={e} alCambiar={cambiar} /> : <Guia e={e} alGuardar={cambiar} />}
    </section>
  );
}
