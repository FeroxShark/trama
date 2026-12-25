// «Tus suscripciones»: lo que se abre al tocar Uso (boceto A, «la lista»). Una fila por suscripción y una abierta: sus ventanas con cuándo vuelven,
// si alcanza a este ritmo, los límites de adentro y sus cuentas. En el celular es la misma pieza como hoja (celular-lista.css). Qué dice cada
// fila lo arma `panel-suscripciones.ts`; acá sólo se dibuja. Ningún estado va sólo con color: siempre lleva su ícono y su palabra.
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { ArrowLeft, Ban, Check, ChevronDown, ChevronRight, CircleQuestionMark, RotateCw, X } from "lucide-react";
import { cuentaParaElegir, type ListaCuentas } from "../datos/cuentas";
import { fuente } from "../datos/fuente";
import { t } from "../i18n";
import { useIdioma } from "../i18n/react";
import { MODO } from "../modo";
import type { Pintor } from "../reloj";
import { VIEJO_S } from "../tiempo";
import { IcAtencion } from "../ui/iconos";
import { avisoDatos, filasDatos, type Apagados } from "./datos-entrenar";
import { DatosEntrenar, IconoDatos } from "./DatosEntrenar";
import { ElegirCuenta } from "./ElegirCuenta";
import { LogoUso } from "./LogoUso";
import { Reloj } from "./piezas";
import { notaVentana, type FilaPanel, type MedidorPanel, type RenglonPanel, type TonoPanel } from "./panel-suscripciones";

const ICONO: Record<TonoPanel, typeof Check> = { bien: Check, libre: Check, justa: IcAtencion as typeof Check, agotada: Ban, sin: CircleQuestionMark };
const IconoTono = ({ tono }: { tono: TonoPanel }) => {
  const I = ICONO[tono];
  return <I className="ps-ic" data-tono={tono} strokeWidth={2} aria-hidden="true" />;
};

/** Una ventana en grande: el nombre, cuánto se usó, su barra y cuándo vuelve. Un dato de hace más de 15 min se apaga (`data-viejo`, lo pone el reloj). */
function Medidor({ v }: { v: MedidorPanel }) {
  const pct = v.pct === null ? null : Math.round(v.pct);
  const numero = useMemo<Pintor>(
    () => (a) => {
      const viejo = !!v.ts && a - v.ts >= VIEJO_S;
      return { texto: `${pct} %`, en: v.ts && !viejo ? VIEJO_S - (a - v.ts) : Infinity, attrs: { "data-viejo": viejo ? "" : null } };
    },
    [pct, v.ts],
  );
  return (
    <div className="ps-medidor" data-nivel={v.nivel}>
      <div className="ps-m-cab">
        <span>{v.nombre}</span>
        {pct === null ? <b className="ps-m-n">—</b> : (
          <span>
            <Reloj pintor={numero} className="ps-m-n" /> <small>{t("susc.usado")}</small>
          </span>
        )}
      </div>
      <span className="ps-barra" data-sin={pct === null ? "" : undefined}>
        {pct ? <i style={{ "--p": `${Math.min(100, pct)}%` } as CSSProperties} /> : null}
      </span>
      <small className="ps-m-nota">
        {v.nivel ? <IconoTono tono={v.nivel === "rojo" ? "agotada" : "justa"} /> : null}
        {notaVentana(v, Date.now() / 1000)}
      </small>
    </div>
  );
}

function Renglon({ r, control }: { r: RenglonPanel; control?: ReactNode }) {
  const marca = r.tono === "agotada" || r.tono === "justa";
  return (
    <li className="ps-renglon" data-tono={r.tono}>
      <span>{r.nombre}</span>
      <span className="ps-r-dato">
        {marca ? <IconoTono tono={r.tono} /> : null}
        {r.texto}
      </span>
      {control}
    </li>
  );
}

/** Lo de adentro de una fila abierta. */
function Detalle({ f, plan, error, cuentas, alCambiar }: { f: FilaPanel; plan: string | null; error: string | null; cuentas: ListaCuentas | null; alCambiar: () => void }) {
  const elegir = (c: { proveedor: string; id: string } | undefined) => {
    const perfil = c ? cuentaParaElegir(cuentas, c.proveedor, c.id) : null;
    return perfil ? (
      <span className="g-acc">
        <ElegirCuenta perfil={perfil} alCambiar={alCambiar} />
      </span>
    ) : null;
  };
  // El nombre de la cuenta sólo dice algo si hay más de una.
  const mia = f.otras.length ? cuentas?.cuentas.find((c) => c.proveedor === f.cuenta.proveedor && c.id === f.cuenta.id) : undefined;
  const control = f.otras.length ? elegir(f.cuenta) : null;
  return (
    <>
      {error ? <p className="ps-error">{error}</p> : (
        <>
          {f.principal ? <h4>{f.principal}</h4> : null}
          {f.medidores.length ? (
            <div className="ps-medidores" data-n={f.medidores.length}>
              {f.medidores.map((v) => (
                <Medidor key={v.clave} v={v} />
              ))}
            </div>
          ) : null}
          {f.largo ? (
            <p className="ps-ritmo">
              <IconoTono tono={f.largo.tono} />
              <span>{f.largo.texto}</span>
            </p>
          ) : null}
          {f.adentro.length ? (
            <div className="ps-grupo">
              <h4>{t("susc.adentro")}</h4>
              <ul>
                {f.adentro.map((r) => (
                  <Renglon key={r.clave} r={r} />
                ))}
              </ul>
            </div>
          ) : null}
          {f.regalos.length ? (
            <div className="ps-grupo">
              <ul>
                {f.regalos.map((r) => (
                  <Renglon key={r.clave} r={r} />
                ))}
              </ul>
              <p className="ps-chico">{t("susc.regaloQue")}</p>
            </div>
          ) : null}
          {f.guardados.map((g) => (
            <div key={g.renglon.clave} className="ps-grupo">
              <ul>
                <Renglon r={g.renglon} />
              </ul>
              {g.nota ? <p className="ps-chico">{g.nota}</p> : null}
            </div>
          ))}
        </>
      )}
      {plan || mia || control ? (
        <p className="ps-plan">
          {[plan ? t("susc.plan", { plan }) : null, mia ? t("susc.cuenta", { nombre: mia.nombre }) : null].filter(Boolean).join(", ")}
          {control}
        </p>
      ) : null}
      {f.otras.length ? (
        <div className="ps-grupo">
          <h4>{t("riel.otrasCuentas")}</h4>
          <ul>
            {f.otras.map((r) => (
              <Renglon key={r.clave} r={r} control={elegir(r.cuenta)} />
            ))}
          </ul>
          <p className="ps-chico">{t("riel.noCambia")}</p>
        </div>
      ) : null}
    </>
  );
}

/** Una fila que se abre: logo, nombre, su renglón y, adentro, lo que le pasen. La comparten la lista y el detalle de los datos. */
export function FilaSuscripcion({ id, nombre, sub, cifra, abierta, alTocar, children }: { id: string; nombre: string; sub: ReactNode; cifra?: string | null; abierta: boolean; alTocar: () => void; children: ReactNode }) {
  const Flecha = abierta ? ChevronDown : ChevronRight;
  return (
    <section className="ps-fila" data-proveedor={id} data-abierta={abierta ? "" : undefined}>
      <button type="button" className="ps-fila-cab" aria-expanded={abierta} aria-controls={`ps-${id}`} onClick={alTocar}>
        <span className="ps-logo">
          <LogoUso id={id} />
        </span>
        <span className="ps-nombre">
          <b>{nombre}</b>
          <small>{sub}</small>
        </span>
        {cifra && !abierta ? (
          <span className="ps-cifra">
            <b>{cifra}</b>
            <small>{t("susc.usado")}</small>
          </span>
        ) : null}
        <Flecha className="ps-flecha" strokeWidth={2} aria-hidden="true" />
      </button>
      <div id={`ps-${id}`} className="ps-cuerpo" hidden={!abierta}>
        {abierta ? children : null}
      </div>
    </section>
  );
}

export type PropsPanel = {
  filas: readonly FilaPanel[];
  /** La fila abierta (el proveedor); `null`: ninguna. */
  abierta: string | null;
  alAbrir: (proveedor: string | null) => void;
  soloEsta?: boolean;
  actualizado: Pintor;
  fallo: boolean;
  releer: () => void;
  quieto: boolean;
  /** La lectura de Claude falló: qué dijo. */
  error: string | null;
  planClaude: string | null;
  cuentas: ListaCuentas | null;
  alCambiarCuenta: () => void;
  alCerrar: () => void;
  /** Se está viendo «¿Quién entrena con tus chats?» en lugar de la lista. */
  enDatos: boolean;
  verDatos: (si: boolean) => void;
  verPlan: () => void;
};

export function PanelSuscripciones(p: PropsPanel) {
  useIdioma();
  const [apagados, setApagados] = useState<Apagados | null>(null);
  useEffect(() => {
    let vivo = true;
    void fuente.datosApagado().then((x) => vivo && setApagados(x), () => vivo && setApagados({}));
    return () => void (vivo = false);
  }, []);
  // El foco sigue a la vista: al entrar va a «Volver» y al salir, al aviso de donde se vino.
  const volver = useRef<HTMLButtonElement>(null);
  const aviso = useRef<HTMLButtonElement>(null);
  const antes = useRef(p.enDatos);
  useEffect(() => {
    if (antes.current === p.enDatos) return;
    antes.current = p.enDatos;
    (p.enDatos ? volver : aviso).current?.focus();
  }, [p.enDatos]);
  // La captura del regalo va hasta el final de la fila abierta: en el teléfono queda debajo del borde.
  useEffect(() => {
    if (MODO.variante === "cupos-regalo") document.querySelector(".ps-fila[data-abierta]")?.scrollIntoView({ block: "end" });
  }, [p.filas]);
  // Hasta saber qué marcó la persona no se avisa nada: un aviso que aparece y se va sería mentira.
  const datos = apagados ? filasDatos(p.filas, apagados) : [];
  const dice = avisoDatos(datos);
  const marcar = async (id: string, si: boolean) => {
    try {
      setApagados(await fuente.marcarDatosApagado(id, si));
      return true;
    } catch {
      return false;
    }
  };

  if (p.enDatos)
    return (
      <section className="vuelo ps" role="dialog" aria-labelledby="ps-titulo">
        <header className="ps-cab" data-volver="">
          <button ref={volver} type="button" className="ps-redondo" aria-label={t("susc.volver")} onClick={() => p.verDatos(false)}>
            <ArrowLeft strokeWidth={2} aria-hidden="true" />
          </button>
          <h2 id="ps-titulo">{t("susc.d.titulo")}</h2>
          <button type="button" className="ps-redondo" aria-label={t("susc.cerrar")} onClick={p.alCerrar}>
            <X strokeWidth={2} aria-hidden="true" />
          </button>
        </header>
        {apagados ? <DatosEntrenar filas={datos} conVarias={new Set(p.filas.filter((f) => f.otras.length).map((f) => f.proveedor))} marcar={marcar} /> : null}
      </section>
    );

  return (
    <section className="vuelo ps" role="dialog" aria-labelledby="ps-titulo">
      <header className="ps-cab">
        <h2 id="ps-titulo">{t("susc.titulo")}</h2>
        <Reloj pintor={p.actualizado} className="ps-act" data-fallo={p.fallo ? "" : undefined} role={p.fallo ? "alert" : undefined} />
        <button type="button" className="ps-redondo releer" aria-label={t("uso.releer")} data-tip={t("uso.releer")} disabled={p.quieto} onClick={p.releer}>
          <RotateCw strokeWidth={2} aria-hidden="true" />
        </button>
        <button type="button" className="ps-redondo" aria-label={t("susc.cerrar")} onClick={p.alCerrar}>
          <X strokeWidth={2} aria-hidden="true" />
        </button>
      </header>
      {p.soloEsta ? <p className="ps-chico ps-esta">{t("riel.usoEsta")}</p> : null}
      <div className="ps-lista">
        {p.filas.map((f) => (
          <FilaSuscripcion
            key={f.proveedor}
            id={f.proveedor}
            nombre={f.nombre}
            cifra={f.cifra}
            abierta={p.abierta === f.proveedor}
            alTocar={() => p.alAbrir(p.abierta === f.proveedor ? null : f.proveedor)}
            sub={
              <>
                {f.corto.tono === "bien" || f.corto.tono === "libre" ? null : <IconoTono tono={f.corto.tono} />}
                {f.corto.texto}
              </>
            }
          >
            <Detalle f={f} plan={f.proveedor === "claude" ? p.planClaude : null} error={f.proveedor === "claude" ? p.error : null} cuentas={p.cuentas} alCambiar={p.alCambiarCuenta} />
          </FilaSuscripcion>
        ))}
      </div>
      <footer className="ps-pie">
        <button type="button" className="ps-ver" onClick={p.verPlan}>
          {t("riel.verPlan")}
        </button>
        {dice ? (
          <button ref={aviso} type="button" className="ps-aviso" data-tono={dice.tono} onClick={() => p.verDatos(true)}>
            <IconoDatos estado={dice.tono === "pide" ? "prendido" : dice.tono === "nosabe" ? "nosabe" : datos.some((f) => f.estado === "vos") ? "vos" : "modelos"} />
            <span className="ps-aviso-txt">
              <span>{dice.texto}</span>
              {dice.detalle ? <small>{dice.detalle}</small> : null}
            </span>
            <span className="ps-aviso-ver">
              {t(dice.tono === "pide" ? "susc.a.apagarlo" : dice.tono === "nosabe" ? "susc.a.revisar" : "susc.a.ver")}
              <ChevronRight strokeWidth={2} aria-hidden="true" />
            </span>
          </button>
        ) : null}
      </footer>
    </section>
  );
}
