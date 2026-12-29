// Ajustes > Modelos > «Modelos para workers», arriba: la key de Artificial Analysis (de ahí sale la inteligencia medida), «Probar»,
// «Actualizar» y cómo está la caché. La key es de escritura (se guarda en claves.env y no vuelve: acá sólo se ve si hay) y sigue el camino
// de las demás (`claveDsh`). Atribución obligatoria: «Datos: Artificial Analysis» con el enlace, también al lado de los números (Fila).
import { useCallback, useEffect, useRef, useState, type MutableRefObject } from "react";
import { CircleCheck, TriangleAlert } from "lucide-react";
import { fuentePaneles, type EstadoAA, type ResultadoAA } from "../datos/paneles";
import { useSabido } from "../datos/sabido";
import { locale, t, textoMain } from "../i18n";
import { Fijo } from "../i18n/Fijo";
import { mensaje } from "../puente";
import { Boton } from "../ui/componentes";
import { Info, Pastilla } from "../ui/apoyo";
import { CampoClave, Estado } from "./AjustesDsh";
import { resolverClavePendiente, situacionAA, type ClavePendiente } from "./bienvenida-pasos";

export const URL_ARTIFICIAL_ANALYSIS = "https://artificialanalysis.ai";
/** Dónde se saca una key gratis (la página de la API de Artificial Analysis). */
export const URL_KEY_ARTIFICIAL_ANALYSIS = "https://artificialanalysis.ai/api-reference";

/** «Datos: Artificial Analysis» con el enlace: va donde se muestran los números. */
export function AtribucionAA() {
  return (
    <a className="wk-aa-enlace" href={URL_ARTIFICIAL_ANALYSIS} target="_blank" rel="noopener noreferrer" data-tip={t("ajustes.aaDatosTip")}>
      {t("ajustes.aaDatos")}
    </a>
  );
}

/** Cuánto falta para poder reintentar, en una palabra («3 h», «40 min»). */
export const tiempoCorto = (s: number): string => (s >= 5400 ? `${Math.round(s / 3600)} h` : `${Math.max(1, Math.round(s / 60))} min`);

/** Lo que pasó al bajar la lista → la frase (sin la key, que nunca llega hasta acá). */
export function fraseFalloAA(r: Extract<ResultadoAA, { ok: false }>): string {
  switch (r.tipo) {
    case "clave": return t("ajustes.aaFalloClave");
    case "limite": return r.reintentarS ? t("ajustes.aaFalloLimiteEn", { tiempo: tiempoCorto(r.reintentarS) }) : t("ajustes.aaFalloLimite");
    case "red": return t("ajustes.aaFalloRed");
    case "sin-clave": return t("ajustes.aaFalloSinClave");
    default: return t("ajustes.aaFalloForma");
  }
}

/**
 * `medida`: los números de la tabla ya salen de Artificial Analysis (con clave propia o de la foto que trae Trama).
 * `bienvenida`: la versión del primer arranque (paso «Modelos automáticos»): sin pastilla ni botones de probar; al guardar la key la
 * prueba sola y lo dice ahí mismo. Una key mala no frena nada: la guarda igual y se puede reemplazar, borrar o seguir.
 */
export function ClaveArtificialAnalysis({
  alActualizar,
  medida,
  bienvenida = false,
  guardarPendiente,
  soloPc = false,
}: {
  alActualizar: () => void;
  medida: boolean;
  bienvenida?: boolean;
  /** Bienvenida: el paso lo llama al tocar «Guardar y seguir» para guardar y probar lo que haya quedado escrito en el campo. */
  guardarPendiente?: MutableRefObject<(() => Promise<ClavePendiente>) | null>;
  soloPc?: boolean;
}) {
  const [e, setE] = useSabido<EstadoAA | null>("aa", null);
  const [ocupado, setOcupado] = useState(false);
  const [bajando, setBajando] = useState<"probar" | "actualizar" | null>(null);
  const [res, setRes] = useState<ResultadoAA | null>(null);
  // Un rechazo al pedir la lista (la PC no contestó, o el motor dijo que esto no se hace desde acá): se muestra tal cual.
  const [rechazo, setRechazo] = useState<string | null>(null);
  // Sin clave el campo está plegado detrás de «Poner clave».
  const [poniendo, setPoniendo] = useState(false);
  const caja = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (poniendo) caja.current?.querySelector("input")?.focus();
  }, [poniendo]);
  const vivo = useRef(true);
  useEffect(() => {
    vivo.current = true;
    return () => void (vivo.current = false);
  }, []);
  // Bienvenida: una key que ya estaba puesta y sin datos todavía se prueba sola al abrir el paso, para decir ahí mismo si sirve.
  const probadaAlAbrir = useRef(false);
  const mirar = useCallback(() => fuentePaneles.estadoAA().then((x) => vivo.current && setE(x), () => undefined), []);
  useEffect(() => void mirar(), [mirar]);
  useEffect(() => {
    if (!bienvenida || probadaAlAbrir.current || !e?.hayClave || e.fecha || e.soloPc) return;
    probadaAlAbrir.current = true;
    void bajar("probar");
  });

  // Lo que hay escrito en el campo sin guardar (sólo la bienvenida lo usa) y el contador que vacía el campo al guardar desde afuera.
  const escrito = useRef("");
  const [campoN, setCampoN] = useState(0);
  const guardar = async (valor: string | null, probarSola = true): Promise<boolean> => {
    setOcupado(true);
    setRes(null);
    try {
      await fuentePaneles.claveDsh("ARTIFICIAL_ANALYSIS_API_KEY", valor);
      await mirar();
      if (valor !== null) escrito.current = "";
      if (bienvenida && probarSola && valor !== null && !e?.soloPc) void bajar("probar");
      return true;
    } catch (x) {
      if (vivo.current) setRes({ ok: false, tipo: "red", detalle: mensaje(x) });
      return false;
    } finally {
      if (vivo.current) setOcupado(false);
    }
  };
  const bajar = async (cual: "probar" | "actualizar"): Promise<ResultadoAA | null> => {
    setBajando(cual);
    setRes(null);
    setRechazo(null);
    const r = await fuentePaneles.refrescarAA().catch((x) => {
      setRechazo(mensaje(x));
      return null;
    });
    if (!vivo.current) return null;
    setBajando(null);
    if (!r) return null;
    setRes(r.resultado);
    if (r.estado) setE(r.estado);
    if (r.resultado.ok) alActualizar();
    return r.resultado;
  };
  // Bienvenida: «Guardar y seguir» guarda también lo escrito en el campo (y lo prueba) antes de dejar pasar.
  useEffect(() => {
    if (!guardarPendiente) return;
    guardarPendiente.current = async () => {
      const r = await resolverClavePendiente(escrito.current, {
        guardar: (v) => guardar(v, false),
        probar: async () => ((await fuentePaneles.estadoAA().catch(() => null))?.soloPc ? null : bajar("probar")),
      });
      if (r !== "vacio" && vivo.current) setCampoN((n) => n + 1);
      return r;
    };
    return () => void (guardarPendiente.current = null);
  });

  const fecha = e?.fecha ? new Date(e.fecha).toLocaleDateString(locale(), { day: "2-digit", month: "2-digit" }) : null;
  // Lo que pasó con la key: el rechazo, el resultado de la prueba, o lo que ya hay bajado.
  const estado = (
    <span role="status" className="wk-aa-estado">
      {rechazo ? (
        <Estado ok={false} texto={rechazo} />
      ) : bienvenida && bajando ? (
        <span className="mdl-estado">{t("ajustes.aaProbando")}</span>
      ) : res ? (
        res.ok ? <Estado ok texto={t("ajustes.aaProbadaOk", { n: res.modelos })} /> : <Estado ok={false} texto={fraseFalloAA(res)} />
      ) : e?.fecha ? (
        <Estado ok texto={t("ajustes.aaAlDia", { n: e.modelos, fecha: fecha ?? "" })} />
      ) : (
        <span className="mdl-estado">{t("ajustes.aaSinDatos")}</span>
      )}
    </span>
  );
  if (bienvenida) {
    const sit = situacionAA(e, res, rechazo, bajando !== null);
    return (
      <div className="wk-aa bv-aa" data-aa ref={caja}>
        <h3 className="bv-aa-t">{t("bv.aaT")}</h3>
        <p className="bv-aa-d">{t("bv.aaD")}</p>
        <p className="bv-aa-d">
          <a className="wk-aa-enlace" href={URL_KEY_ARTIFICIAL_ANALYSIS} target="_blank" rel="noopener noreferrer">
            {t("bv.aaEnlace")}
          </a>
        </p>
        {e ? (
          <CampoClave
            key={campoN}
            nombre="ARTIFICIAL_ANALYSIS_API_KEY"
            que={t("ajustes.aaClave")}
            hay={e.hayClave}
            ocupado={ocupado}
            alGuardar={(v) => guardar(v)}
            alBorrar={() => void guardar(null)}
            alEscribir={(v) => void (escrito.current = v)}
            sinAvisoVacio
          />
        ) : null}
        {e?.hayClave ? (
          <div className="dsh-fila">
            {estado}
            {e.soloPc ? <span className="mdl-estado">{t("ajustes.aaSoloPc")}</span> : null}
          </div>
        ) : null}
        {sit === "key-mala" || sit === "no-se-pudo" ? <p className="bv-aa-d">{t("bv.aaSeguir")}</p> : null}
      </div>
    );
  }
  const cerradoPc = soloPc || e?.soloPc === true;
  return (
    <div className="wk-aa" data-aa ref={caja}>
      <div className="wk-aa-cab">
        <Pastilla icono={medida ? CircleCheck : TriangleAlert} tono={medida ? "ok" : "aviso"}>
          {t(medida ? "ajustes.aaMedida" : "ajustes.aaEstimada")}
        </Pastilla>
        <Info>
          {t("ajustes.aaQue")}
          {e && !e.hayClave ? ` ${t("ajustes.aaSinClave")}` : ""}
        </Info>
        {e && !e.hayClave && !poniendo ? (
          <>
            <Boton className="wk-aa-poner" disabled={cerradoPc} onClick={() => setPoniendo(true)}>
              <Fijo k="ajustes.aaPoner" />
            </Boton>
            {cerradoPc ? <span className="pn-solo-pc">{t("ajustes.aaSoloPc")}</span> : null}
          </>
        ) : null}
      </div>
      {e?.hayClave || poniendo ? (
        <fieldset disabled={cerradoPc} className={cerradoPc ? "pn-cerrado" : undefined}>
          <CampoClave
            nombre="ARTIFICIAL_ANALYSIS_API_KEY"
            que={t("ajustes.aaClave")}
            hay={e?.hayClave ?? false}
            ocupado={ocupado || cerradoPc}
            alGuardar={(v) => guardar(v)}
            alBorrar={() => void guardar(null)}
          />
        </fieldset>
      ) : null}
      {e?.hayClave ? (
        <div className="dsh-fila">
          <Boton aria-label={t("ajustes.aaProbar")} onClick={() => void bajar("probar")} disabled={bajando !== null || cerradoPc}>
            {bajando === "probar" ? t("ajustes.aaProbando") : <Fijo k="ajustes.aaProbar" />}
          </Boton>
          {e.fecha ? (
            <Boton onClick={() => void bajar("actualizar")} disabled={bajando !== null || cerradoPc}>
              {bajando === "actualizar" ? t("ajustes.aaActualizando") : <Fijo k="ajustes.aaActualizar" />}
            </Boton>
          ) : null}
          {cerradoPc ? <span className="pn-solo-pc">{t("ajustes.aaSoloPc")}</span> : null}
          {estado}
        </div>
      ) : null}
      {res && !res.ok && res.detalle && !e?.hayClave ? <div className="pn-error" role="alert">{textoMain(res.detalle)}</div> : null}
    </div>
  );
}
