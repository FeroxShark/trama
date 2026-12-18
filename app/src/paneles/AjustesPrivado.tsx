// Ajustes > Privado: la configuración de la bóveda del chat privado (electron/privado). El bloqueo, la pantalla y el modelo se
// guardan al tocarlos (`ajustar`), como el Celular; la frase se cambia aparte, con sus tres campos. Los valores de las frases viven
// sólo en el estado de este componente: nunca en localStorage, en un borrador, en la URL ni en un log. Lo puro (validar minutos y
// frase, opciones del modelo) está en ajustes-privado.ts. Donde no hay puente (Windows, celular) sólo se muestra por qué no anda.
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Check, CircleAlert, Lock, LockOpen } from "lucide-react";
import { Selector } from "../hilo/Selector";
import { t } from "../i18n";
import { useIdioma } from "../i18n/react";
import { MODO } from "../modo";
import { puentePrivadoDeCaptura } from "../privado/captura-privado";
import type { AjustesPrivado as Valores, EstadoPrivado, PuentePrivado } from "../privado/tipos.ts";
import { Boton, Chip, Interruptor } from "../ui/componentes";
import { AjustesConsultas } from "./AjustesConsultas";
import type { FilaDato } from "./AjustesEditar";
import { Cat } from "./AjustesNav";
import { errorFraseNueva, FRASE_MAX, FRASE_MIN, frasesDistintas, idDeLocal, localDe, MINUTOS_MAX, MINUTOS_MIN, minutosValidos, opcionesLocal, puedeCambiarFrase } from "./ajustes-privado";

type ResFrase = "ok" | "mal" | "abierta" | "falla";

/** El puente de Privado: `undefined` donde no existe (el celular, la ventana de Windows). */
const puente = (): PuentePrivado | undefined => window.trama?.privado as PuentePrivado | undefined;

export function AjustesPrivado({ Dato }: { Dato: FilaDato }) {
  useIdioma();
  const p = useMemo(() => (MODO.captura === "ajustes" && MODO.variante === "privado" ? puentePrivadoDeCaptura() : puente()), []);
  const vivo = useRef(true);
  const ids = useId();
  const [estado, setEstado] = useState<EstadoPrivado | null>(null);
  const [valores, setValores] = useState<Valores | null>(null);
  const [locales, setLocales] = useState<{ id: string; nombre: string }[]>([]);
  const [falla, setFalla] = useState<string | null>(null);
  const [faltaGuardar, setFaltaGuardar] = useState<string | null>(null);
  const [minTxt, setMinTxt] = useState("");
  const [errMin, setErrMin] = useState(false);
  const [vieja, setVieja] = useState("");
  const [nueva, setNueva] = useState("");
  const [repetida, setRepetida] = useState("");
  const [cambiando, setCambiando] = useState(false);
  const [resFrase, setResFrase] = useState<ResFrase | null>(null);

  useEffect(() => {
    vivo.current = true;
    return () => {
      vivo.current = false;
    };
  }, []);

  useEffect(() => {
    if (!p) return;
    const leerEstado = () => {
      void p.estado().then(
        (e) => {
          if (vivo.current) setEstado(e);
        },
        () => undefined,
      );
    };
    void Promise.all([p.estado(), p.ajustes()]).then(
      ([e, a]) => {
        if (!vivo.current) return;
        setEstado(e);
        setValores(a);
        setLocales(a.locales ?? []);
        setMinTxt(String(a.bloqueoMin));
      },
      () => {
        if (vivo.current) setFalla(t("aj.privado.noLeer"));
      },
    );
    // Si el bloqueo llega solo (inactividad, ventana oculta, recarga), el estado se vuelve a leer.
    return p.alEvento((ev) => {
      if (ev.tipo === "bloqueada") leerEstado();
    });
  }, [p]);

  // Sin puente, o con la función no disponible en esta máquina: una sola fila, con lo que falta.
  if (!p || (estado && !estado.disponible)) {
    return (
      <Cat id="privado">
        <Dato nombre="aj.privado.estado" que="aj.privado.soloLinuxQue">
          {estado && estado.falta.length > 0 ? <span className="pn-nota">{t("aj.privado.falta", { requisitos: estado.falta.join(", ") })}</span> : null}
        </Dato>
      </Cat>
    );
  }

  const existe = estado?.existe === true;
  const abierta = estado?.abierta === true;
  const bloqueados = !estado || !existe || abierta || cambiando;
  const palabra = abierta ? "aj.privado.abierto" : existe ? "aj.privado.bloqueado" : "aj.privado.sinCrear";
  const Icono = abierta ? LockOpen : Lock;

  /** Guarda un cambio al tocarlo; si el main lo rechaza, vuelve a lo que estaba y lo dice. */
  const guardar = (parcial: Partial<Valores>) => {
    if (!valores) return;
    const antes = valores;
    setValores({ ...valores, ...parcial });
    setFaltaGuardar(null);
    const fallo = () => {
      if (!vivo.current) return;
      setValores(antes);
      if ("bloqueoMin" in parcial) setMinTxt(String(antes.bloqueoMin));
      setFaltaGuardar(t("aj.privado.guardarFalla"));
    };
    void p.ajustar(parcial).then((r) => {
      if (!r.ok) fallo();
    }, fallo);
  };

  const aplicarMin = () => {
    if (!valores) return;
    const n = minutosValidos(minTxt);
    if (n === null) {
      setErrMin(true);
      return;
    }
    setErrMin(false);
    setMinTxt(String(n));
    if (n !== valores.bloqueoMin) guardar({ bloqueoMin: n });
  };

  const puede = !bloqueados && puedeCambiarFrase({ existe, abierta, vieja, nueva, repetida });
  const errNueva = errorFraseNueva(nueva);
  const formaMal = errNueva === "larga" || errNueva === "salto";
  const distintas = frasesDistintas(nueva, repetida);

  const cambiarFrase = () => {
    if (!puede) return;
    setCambiando(true);
    setResFrase(null);
    // Se vacían los tres campos pase lo que pase: la frase no queda en pantalla después de mandarla.
    const cerrar = (r: ResFrase) => {
      if (!vivo.current) return;
      setVieja("");
      setNueva("");
      setRepetida("");
      setCambiando(false);
      setResFrase(r);
      void p.estado().then(
        (e) => {
          if (vivo.current) setEstado(e);
        },
        () => undefined,
      );
    };
    void p.cambiarFrase(vieja, nueva).then(
      (r) => cerrar(r.ok ? "ok" : r.error === "frase" ? "mal" : r.error === "abierta" ? "abierta" : "falla"),
      () => cerrar("falla"),
    );
  };

  const opciones = opcionesLocal(locales, valores?.local ?? null, { primero: t("aj.privado.modeloPrimero"), noEsta: t("aj.privado.modeloNo") });
  const errMinId = `${ids}-min`;
  const errDifId = `${ids}-dif`;

  return (
    <Cat id="privado">
      {faltaGuardar ? (
        <div className="pn-error" role="alert">
          <CircleAlert size={14} strokeWidth={2} aria-hidden="true" /> {faltaGuardar}
        </div>
      ) : null}

      <Dato nombre="aj.privado.estado" que="aj.privado.estadoQue">
        {estado ? (
          <>
            <Chip tono={abierta ? "aviso" : undefined}>
              <Icono size={14} strokeWidth={2} aria-hidden="true" />
              {t(palabra)}
            </Chip>
            <span className="pn-nota">{t("aj.privado.estadoAyuda")}</span>
          </>
        ) : falla ? (
          <span className="pn-error" role="alert">
            <CircleAlert size={14} strokeWidth={2} aria-hidden="true" /> {falla}
          </span>
        ) : (
          <span className="pn-nota">{t("ajustes.leyendo")}</span>
        )}
      </Dato>

      <Dato nombre="aj.privado.bloqueo" que="aj.privado.bloqueoQue">
        <input
          className="pn-campo pn-campo-num"
          type="number"
          inputMode="numeric"
          min={MINUTOS_MIN}
          max={MINUTOS_MAX}
          step={1}
          autoComplete="off"
          value={minTxt}
          disabled={!valores}
          aria-label={t("aj.privado.minutos")}
          aria-invalid={errMin}
          aria-describedby={errMin ? errMinId : undefined}
          onChange={(e) => {
            setMinTxt(e.target.value);
            setErrMin(false);
          }}
          onBlur={aplicarMin}
          onKeyDown={(e) => {
            if (e.key === "Enter") aplicarMin();
          }}
        />
        <span className="pn-nota">{t("aj.privado.minutosUnidad")}</span>
        {errMin ? (
          <div id={errMinId} className="pn-error pn-campo-error">
            <CircleAlert size={14} strokeWidth={2} aria-hidden="true" /> {t("aj.privado.minutosErr", { min: String(MINUTOS_MIN), max: String(MINUTOS_MAX) })}
          </div>
        ) : null}
      </Dato>

      <Dato nombre="aj.privado.pantalla" que="aj.privado.pantallaQue">
        <div className="pn-sel">
          <Interruptor activo={valores?.pantallaNegra ?? true} disabled={!valores} aria-label={t("aj.privado.pantalla")} alCambiar={(v) => guardar({ pantallaNegra: v })} />
        </div>
      </Dato>

      <Dato nombre="aj.privado.modelo" que="aj.privado.modeloQue">
        <div className="pn-sel">
          <Selector etiqueta={t("aj.privado.modelo")} opciones={opciones} valor={idDeLocal(valores?.local ?? null)} alElegir={(id) => guardar({ local: localDe(id) })} disabled={!valores} reserva={[]} />
        </div>
        {locales.length === 0 ? <span className="pn-nota">{t("aj.privado.sinLocales")}</span> : null}
      </Dato>

      <AjustesConsultas Dato={Dato} puente={p} abierta={abierta} />

      <Dato nombre="aj.privado.frase" que="aj.privado.fraseQue">
        <div className="pn-car-col">
          {estado && !existe ? <span className="pn-nota">{t("aj.privado.fraseNoCreada")}</span> : null}
          {abierta ? <span className="pn-nota">{t("aj.privado.fraseAbierta")}</span> : null}
          <label className="pn-nota" htmlFor={`${ids}-vieja`}>
            {t("aj.privado.fraseActual")}
          </label>
          <input id={`${ids}-vieja`} className="pn-campo" type="password" autoComplete="off" spellCheck={false} value={vieja} disabled={bloqueados} onChange={(e) => setVieja(e.target.value)} />
          <label className="pn-nota" htmlFor={`${ids}-nueva`}>
            {t("aj.privado.fraseNueva")}
          </label>
          <input
            id={`${ids}-nueva`}
            className="pn-campo"
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={nueva}
            disabled={bloqueados}
            aria-invalid={formaMal}
            onChange={(e) => setNueva(e.target.value)}
          />
          <span className="pn-nota">{t("aj.privado.fraseMin", { min: String(FRASE_MIN) })}</span>
          {formaMal ? (
            <div className="pn-error" role="alert">
              <CircleAlert size={14} strokeWidth={2} aria-hidden="true" /> {t("aj.privado.fraseForma", { min: String(FRASE_MIN), max: String(FRASE_MAX) })}
            </div>
          ) : null}
          <label className="pn-nota" htmlFor={`${ids}-repetir`}>
            {t("aj.privado.fraseRepetir")}
          </label>
          <input
            id={`${ids}-repetir`}
            className="pn-campo"
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={repetida}
            disabled={bloqueados}
            aria-invalid={distintas}
            aria-describedby={distintas ? errDifId : undefined}
            onChange={(e) => setRepetida(e.target.value)}
          />
          {distintas ? (
            <div id={errDifId} className="pn-error" role="alert">
              <CircleAlert size={14} strokeWidth={2} aria-hidden="true" /> {t("aj.privado.fraseDistinta")}
            </div>
          ) : null}
          <div>
            <Boton primario disabled={!puede} onClick={cambiarFrase}>
              {cambiando ? t("aj.privado.fraseCambiando") : t("aj.privado.fraseCambiar")}
            </Boton>
          </div>
          {resFrase === "ok" ? (
            <div className="pn-car-estado" role="status">
              <Check size={14} strokeWidth={2.2} aria-hidden="true" /> {t("aj.privado.fraseOk")}
            </div>
          ) : resFrase ? (
            <div className="pn-error" role="alert">
              <CircleAlert size={14} strokeWidth={2} aria-hidden="true" />{" "}
              {t(resFrase === "mal" ? "aj.privado.fraseMal" : resFrase === "abierta" ? "aj.privado.fraseAbierta" : "aj.privado.fraseFalla")}
            </div>
          ) : null}
        </div>
      </Dato>

      <Dato nombre="aj.privado.rescate" que="aj.privado.rescateQue">
        <span className="pn-nota">{t("aj.privado.rescateAviso")}</span>
      </Dato>
    </Cat>
  );
}
