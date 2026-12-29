// Los cupos en el riel (tablero #2964): bajo «Uso», una columna por suscripción (suscripciones-tira.ts) con lo más usado de sus ventanas generales;
// en el riel angosto, un renglón por motor (logo y el % más apretado) y arriba el peor de todos si ya avisa. Salen TODAS las suscripciones
// conectadas y la que no tiene tope medido lo dice. Al tocar una columna se abre «Tus suscripciones» (PanelSuscripciones.tsx) con ésa abierta.
// Ámbar desde 80 % o si no llega, rojo sólo sin cupo, siempre con su ícono: nunca sólo el color. La cuenta la elige la persona: Trama no cambia
// de cuenta sola. Un dato de hace más de 15 min se apaga (`data-viejo`). El botón de releer le pide a `claude` el uso como lo dice claude.ai
// (`get_usage`); si no puede, lo dice y deja lo viejo apagado.
import { useAngosto } from "../angosto";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { Ban } from "lucide-react";
import { filasDeCupos } from "../datos/cuentas";
import { fuentePaneles } from "../datos/paneles";
import { useSabido } from "../datos/sabido";
import { t, textoMain } from "../i18n";
import { useIdioma } from "../i18n/react";
import { MODO } from "../modo";
import { abrirAjustes } from "../paneles/ajustes-nav";
import { planDeCuenta } from "../paneles/plan-claude";
import { suscribir, type Pintor } from "../reloj";
import { VIEJO_S, cuandoFuturo, pintorHace } from "../tiempo";
import { IcAtencion } from "../ui/iconos";
import { soloCierra } from "../toque-afuera";
import { bloquesMotores, cuentasClaude, disposicionMedidores, elegirContextoCupo, estadoAnillo, limitesRiel, lineasCuentas, lineasModelos, type EntradaContextoCupo, type VentanaRiel } from "./cupos-riel-logica";
import { filasPanel } from "./panel-suscripciones";
import { PanelSuscripciones } from "./PanelSuscripciones";
import { LogoUso } from "./LogoUso";
import { CreditosMini, dichoCreditos, MedidorCreditos } from "./MedidorCreditos";
import { useCreditos } from "../datos/creditos";
import { columnasUso, usoPorMotor, type ColumnaUso, type VentanaUso } from "./riel-lista-logica";
import { adentroTira, cifraTira, dichoTira, sinPorcentaje, suscripcionesTira, type SuscripcionTira } from "./suscripciones-tira";
import { useCuentasBarra } from "./ElegirCuenta";
import { PerfilRiel } from "./PerfilRiel";
import { Reloj } from "./piezas";
import { pintorActualizado, useUso } from "./useUso";
import { formatearFalta, type Unidades } from "./usoFila";


/** Las capturas `uso*` dejan el detalle abierto. */
const VER_ABIERTO = !!MODO.captura?.startsWith("uso") || MODO.variante === "cupos-regalo"; // el teléfono lo abre sobre `lista-celular`

/** El número, apagado si el dato es viejo (`data-viejo`, lo pone el reloj). */
const pintorNumero =
  (pct: number, ts: number): Pintor =>
  (a) => {
    const d = a - ts;
    const viejo = !!ts && d >= VIEJO_S;
    return { texto: String(pct), en: ts && !viejo ? VIEJO_S - d : Infinity, attrs: { "data-viejo": viejo ? "" : null } };
  };

/** El tooltip de una ventana: «5 horas: 5 % usado, vuelve en 4 h 48 min». Sin uso (0 %) no hay nada que esperar; agotado dice «sin cupo». */
const pintorVentanaTip =
  (ventana: string, v: VentanaRiel, ts: number, semanal: boolean): Pintor =>
  (a) => {
    if (v.pct === null) return { texto: "", en: Infinity, attrs: { "data-tip": t("riel.anilloSinDato", { ventana }) } };
    const u = unidades();
    const estado = estadoAnillo(v, a, semanal);
    const pct = Math.round(v.pct);
    const estadoTxt =
      estado.nivel === "rojo"
        ? t("riel.anilloSinCupo")
        : estado.seAcabaEn !== null
          ? t("riel.anilloSeAcaba", { falta: formatearFalta(estado.seAcabaEn, u).texto })
          : estado.nivel === "ambar"
            ? t("riel.anilloPoco")
            : t("riel.anilloBien");
    const linea1 = `${t("riel.anilloTipSolo", { ventana, pct })} · ${estadoTxt}`;
    const falta = v.pct > 0 && v.hasta > a ? formatearFalta(v.hasta - a, u) : null;
    const vuelve = falta ? t("cupos.vuelveEn", { falta: falta.texto }) : "";
    const d = a - ts;
    const viejo = !!ts && d >= VIEJO_S;
    const hace = viejo ? t("uso.visto", { hace: pintorHace(ts)(a).texto }) : "";
    const linea2 = vuelve && hace ? `${vuelve} · ${hace}` : vuelve || hace;
    // La rayita del anillo semanal: el ritmo parejo (cuánto se habría usado a esta altura gastando igual todos los días).
    const ritmo = semanal && v.pct !== null && estado.esperado !== null ? t("riel.anilloMarca", { pct: Math.round(estado.esperado * 100) }) : "";
    const texto = [linea1, linea2, ritmo].filter(Boolean).join("\n");
    return { texto: "", en: Math.min(falta?.en ?? Infinity, ts && !viejo ? VIEJO_S - d : Infinity, viejo ? 60 : Infinity, semanal && estado.esperado !== null ? 600 : Infinity), attrs: { "data-tip": texto } };
  };

const unidades = (): Unidades => ({ d: t("tiempo.unidadD"), h: t("tiempo.unidadH"), min: t("tiempo.unidadMin"), s: t("tiempo.unidadS"), ya: t("tiempo.ya") });

/** El tooltip de un renglón: sus dos ventanas. */
const pintorColumnaTip =
  (c: ColumnaUso): Pintor =>
  (a) => {
    const de = [c.h5, c.sem].flatMap((v) => (v ? [pintorVentanaTip(v.nombre, v, v.ts, v.semanal)(a)] : []));
    const texto = de.length ? de.map((x) => x.attrs!["data-tip"]).join("\n") : t("riel.sinTopeTip", { motor: c.nombre });
    return { texto: "", en: Math.min(Infinity, ...de.map((x) => x.en)), attrs: { "data-tip": texto } };
  };

/** El ícono del aviso: triángulo si queda poco, círculo tachado si no hay cupo; el color nunca va solo. */
const IconoAviso = ({ aviso }: { aviso: "ambar" | "rojo" }) =>
  aviso === "rojo" ? <Ban className="uso-alerta" data-nivel="rojo" strokeWidth={2.5} /> : <IcAtencion className="uso-alerta" data-nivel="ambar" strokeWidth={2.5} />;

/** La cifra del riel angosto: el % más apretado del motor, con la raya si falta el dato. */
function CifraMini({ v }: { v: VentanaUso | null }) {
  const numero = useMemo(() => pintorNumero(Math.round(v?.pct ?? 0), v?.ts ?? 0), [v?.pct, v?.ts]);
  return !v || v.pct === null ? <b>–</b> : <Reloj pintor={numero} className="uso-n" data-nivel={v.nivel !== "ok" ? v.nivel : undefined} />;
}

/** El globo de una columna: sus ventanas generales y, debajo, los límites de adentro. Sin porcentaje, dice por qué. */
const pintorTira = (m: SuscripcionTira): Pintor => {
  const adentro = adentroTira(m);
  const general = m.manda ? pintorColumnaTip(m.col) : null;
  return (a) => {
    const g = general?.(a);
    return { texto: "", en: g?.en ?? Infinity, attrs: { "data-tip": [g ? g.attrs!["data-tip"] : sinPorcentaje(m), ...adentro].join("\n") } };
  };
};

/**
 * Una suscripción de la tira: logo (con su marca), un número, una barrita y el nombre. Es un botón que abre el detalle; con el mouse o el foco del
 * teclado muestra su globo (`data-tip`, que el reloj repinta con la hora de vuelta y que apaga el número si el dato es viejo).
 * El reloj reescribe el texto del nodo que anota: el pintor devuelve el que ya tiene para no pisar a los hijos.
 */
function MedidorUso({ m, abierto, alTocar }: { m: SuscripcionTira; abierto: boolean; alTocar: (b: HTMLButtonElement) => void }) {
  const ref = useRef<HTMLButtonElement>(null);
  const tip = useMemo(() => pintorTira(m), [m]);
  useLayoutEffect(() => suscribir(ref.current!, (a) => ({ ...tip(a), texto: ref.current?.textContent ?? "" })), [tip]);
  const ts = m.manda?.ts ?? 0;
  const numero = useMemo<Pintor>(() => (a) => ({ ...pintorNumero(0, ts)(a), texto: cifraTira(m) }), [m, ts]);
  return (
    <button
      ref={ref}
      type="button"
      className="med"
      data-aviso={m.marca ?? undefined}
      aria-expanded={abierto}
      aria-haspopup="dialog"
      aria-label={t("riel.cuposAria", { lista: dichoTira(m) })}
      onClick={(e) => alTocar(e.currentTarget)}
    >
      <span className="med-cab">
        <span className="uso-ico">
          <LogoUso id={m.proveedor} />
        </span>
        {m.marca ? <IconoAviso aviso={m.marca} /> : null}
      </span>
      <Reloj pintor={numero} className="med-n" data-nivel={m.aviso ?? undefined} />
      <span className="med-linea" data-nivel={m.aviso ?? undefined} data-sin={m.manda ? undefined : ""}>
        {m.manda ? <i style={{ "--p": `${Math.max(0, Math.min(100, m.manda.pct ?? 0))}%` } as CSSProperties} /> : null}
      </span>
      <span className="med-nombre">{m.nombre}</span>
    </button>
  );
}

/** `soloEsta`: lo abierto corre en otra máquina y estos cupos son los de ésta: se dice. */
export function CuposRiel({ contexto, soloEsta }: { contexto?: EntradaContextoCupo; soloEsta?: boolean } = {}) {
  useIdioma();
  const angosto = useAngosto();
  const { uso, fallo, pausa, releer } = useUso();
  const [abierto, setAbierto] = useState(VER_ABIERTO);
  // Qué suscripción está abierta adentro del panel: la de la columna que se tocó.
  const [sub, setSub] = useState<string | null>(VER_ABIERTO ? (MODO.variante === "cupos-regalo" ? "google" : "claude") : null);
  const [enDatos, setEnDatos] = useState(false);
  const caja = useRef<HTMLDivElement>(null);
  // El botón que abrió el detalle: a él vuelve el foco con Esc. Y el ancho útil del bloque, para repartir los medidores en una o dos filas.
  const boton = useRef<HTMLButtonElement | null>(null);
  const medidores = useRef<HTMLSpanElement>(null);
  const [ancho, setAncho] = useState<number | null>(null);
  const [cuentas, releerCuentas] = useCuentasBarra();
  // El saldo de los créditos de Claude, sólo conectados; se relee cuando llega otra lectura de uso.
  const [creditos] = useCreditos(uso && !("error" in uso) ? uso.ts : null);
  const saldo = creditos?.conectado ? creditos : null;

  // Se cierra con Esc (el foco vuelve a los anillos) o con un clic afuera.
  useEffect(() => {
    if (!abierto) return;
    const afuera = (e: PointerEvent) => {
      if (caja.current?.contains(e.target as Node)) return;
      soloCierra(e);
      setAbierto(false);
    };
    const tecla = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      // Desde el detalle de los datos, Esc vuelve a la lista; desde la lista, cierra.
      if (enDatos) return setEnDatos(false);
      setAbierto(false);
      boton.current?.focus();
    };
    document.addEventListener("pointerdown", afuera, true);
    document.addEventListener("keydown", tecla, true);
    return () => {
      document.removeEventListener("pointerdown", afuera, true);
      document.removeEventListener("keydown", tecla, true);
    };
  }, [abierto, enDatos]);

  const error = uso && "error" in uso ? uso.error : null;
  const datos = uso && !("error" in uso) ? uso : null;
  const cupos = filasDeCupos(datos?.suscripciones, datos?.claudeNombre, t("cuentas.principal"));
  const todas = cuentasClaude(datos, cupos.filas, cupos.claudeCorto ?? datos?.claudeNombre ?? t("uso.claude"), cuentas);
  const ahora = Math.floor(Date.now() / 1000);
  const columnas = columnasUso(limitesRiel(datos, todas, cupos.filas), cupos.filas, elegirContextoCupo(contexto ?? {}).cuenta, ahora);
  const motores = usoPorMotor(columnas);
  // En el teléfono entran dos o tres en el pie (celular-lista.css): primero los más comprometidos; sin dato, al final.
  const enFila = angosto ? [...motores].sort((a, b) => (b.peor?.pct ?? -1) - (a.peor?.pct ?? -1)) : motores;
  const preferidas = Object.fromEntries((cuentas?.cuentas ?? []).filter((c) => c.preferida).map((c) => [c.proveedor, c.id]));
  const filaMedidores = suscripcionesTira(columnas, cupos.filas, preferidas);
  const hay = columnas.length > 0;
  const { columnas: porFila } = disposicionMedidores(filaMedidores.length + (saldo ? 1 : 0), ancho);
  // El ancho de la fila de medidores decide cuántos van por fila; lo mide el navegador (con el ancho de fábrica entran todos en una).
  useLayoutEffect(() => {
    const el = medidores.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const medir = () => setAncho(el.clientWidth || null);
    medir();
    const o = new ResizeObserver(medir);
    o.observe(el);
    return () => o.disconnect();
  }, [hay]);
  // El motor más apretado de todos, sólo si ya avisa (ámbar o sin cupo): arriba, con su logo.
  const alerta = motores.reduce<(typeof motores)[number] | null>((m, x) => (x.peor && x.peor.nivel !== "ok" && (x.peor.pct ?? 0) > (m?.peor?.pct ?? -1) ? x : m), null);
  // El panel muestra la misma cuenta de Claude que la tira: la del chat abierto si se sabe, si no la que está en uso.
  const deContexto = elegirContextoCupo(contexto ?? {}).cuenta;
  const cuentaClaude = todas.find((c) => c.id === deContexto) ?? todas[0]!;
  const panel = abierto
    ? filasPanel(
        filaMedidores,
        bloquesMotores(cupos.filas, ahora),
        {
          cuenta: cuentaClaude.id,
          regalo: cuentaClaude.regalo,
          guardados: cuentaClaude.guardados,
          modelos: lineasModelos({ por_modelo: cuentaClaude.porModelo }),
          otras: lineasCuentas(todas.map((c) => ({ ...c, enUso: c === cuentaClaude }))),
        },
        ahora,
      )
    : [];
  // El plan de la cuenta de siempre lo sabe `pa --plan`: se pide una vez al abrir y se recuerda; una cuenta agregada trae el suyo.
  const [planSiempre, setPlanSiempre] = useSabido<string | null>("plan-claude", null);
  useEffect(() => {
    if (!abierto) return;
    let vivo = true;
    void fuentePaneles.ajustes().then((a) => vivo && setPlanSiempre(a.plan), () => undefined);
    return () => void (vivo = false);
  }, [abierto, setPlanSiempre]);
  const perfilClaude = cuentas?.cuentas.find((c) => c.proveedor === "claude" && c.id === cuentaClaude.id);
  const plan = perfilClaude ? planDeCuenta(perfilClaude, planSiempre).plan : planSiempre;
  const planDicho = plan ? plan.charAt(0).toUpperCase() + plan.slice(1) : null;
  const actualizado = useMemo(() => pintorActualizado(datos?.ts ?? 0, fallo), [datos?.ts, fallo]);
  const dice = (c: ColumnaUso) =>
    c.sinTope
      ? t("riel.sinTopeTip", { motor: c.nombre })
      : [c.h5, c.sem].flatMap((v) => (v ? [v.pct === null ? t("riel.anilloSinDato", { ventana: v.nombre }) : t("riel.anilloTipSolo", { ventana: v.nombre, pct: Math.round(v.pct) })] : [])).join("; ");
  const lista = t("riel.cuposAria", { lista: columnas.map(dice).join("; ") });
  const aria = soloEsta ? `${t("riel.usoEsta")}. ${lista}` : lista;
  const cerrar = () => {
    setAbierto(false);
    boton.current?.focus();
  };
  const verPlan = () => {
    setAbierto(false);
    abrirAjustes("cupos");
  };

  // Sin una columna tocada (riel angosto, celular) se abre la que más avisa.
  const abrir = (b: HTMLButtonElement, cual = alerta?.proveedor ?? "claude") => {
    boton.current = b;
    setAbierto((x) => !x || (b.classList.contains("med") && cual !== sub));
    setSub(cual);
    setEnDatos(false);
  };

  return (
    <div ref={caja} className="cupos-riel" data-fallo={fallo ? "" : undefined}>
      <div className="uso-cab">
        <span className="uso-titulo">{soloEsta ? `${t("riel.uso")} · ${t("riel.usoEstaCorto")}` : t("riel.uso")}</span>
        <span className="uso-leyenda">{t("riel.usoLeyenda")}</span>
        <PerfilRiel alAbrir={() => setAbierto(false)} />
      </div>
      <div className="uso-riel" data-guia="uso">
        {hay ? (
          <>
            <span className="uso-ancho">
              <span ref={medidores} className="med-fila" style={{ "--cols": porFila } as CSSProperties}>
                {filaMedidores.map((m) => (
                  <MedidorUso
                    key={m.clave}
                    m={m}
                    abierto={abierto && sub === m.proveedor}
                    alTocar={(b) => abrir(b, m.proveedor)}
                  />
                ))}
                {saldo ? <MedidorCreditos e={saldo} /> : null}
              </span>
              {filaMedidores.flatMap((m) => m.sinCupo).map((x) => (
                <span key={x.clave} className="uso-sin">
                  <Ban strokeWidth={2.2} aria-hidden="true" />
                  <span>{`${x.nombre}: ${x.hasta ? t("riel.sinCupoVuelve", { vuelve: t("cu.w.vuelve", { cuando: cuandoFuturo(x.hasta) }) }) : t("cupos.sinCupo")}`}</span>
                </span>
              ))}
            </span>
            <button type="button" className="uso-mini" aria-expanded={abierto} aria-haspopup="dialog" aria-label={angosto && saldo ? `${aria}. ${dichoCreditos(saldo)}` : aria} onClick={(e) => abrir(e.currentTarget)}>
              {soloEsta ? <span className="uso-esta">{t("riel.usoEstaCorto")}</span> : null}
              {alerta?.peor ? (
                <span className="uso-peor" data-nivel={alerta.peor.nivel} data-tip={alerta.columnas.map((c) => `${c.nombre}: ${dice(c)}`).join("\n")}>
                  <IcAtencion strokeWidth={2.5} />
                  <span className="uso-ico">
                    <LogoUso id={alerta.proveedor} />
                  </span>
                  {Math.round(alerta.peor.pct ?? 0)}%
                </span>
              ) : null}
              {/* En el teléfono no entran todos: el saldo va adelante, que el detalle de cupos no lo lleva. */}
              {angosto && saldo ? <CreditosMini e={saldo} /> : null}
              {/* El motor que ya sale arriba en la pastilla (el más apretado) no se repite en la lista. */}
              {enFila.filter((m) => m !== alerta).map((m) => (
                <span key={m.proveedor} className="uso-fila" data-tip={m.columnas.map((c) => `${c.nombre}: ${dice(c)}`).join("\n")}>
                  <span className="uso-ico">
                    <LogoUso id={m.proveedor} />
                  </span>
                  {m.sinTope ? (
                    <span className="uso-libre">{t("riel.sinTopeCorto")}</span>
                  ) : (
                    <>
                      {m.peor && m.peor.nivel !== "ok" ? <IcAtencion className="uso-marca" data-nivel={m.peor.nivel} strokeWidth={2.5} /> : null}
                      <CifraMini v={m.peor} />
                    </>
                  )}
                </span>
              ))}
            </button>
          </>
        ) : (
          <button ref={(b) => { if (b) boton.current = b; }} type="button" className="uso-vacio" aria-expanded={abierto} aria-haspopup="dialog" aria-label={aria} onClick={(e) => abrir(e.currentTarget)}>
            {error ? t("riel.noActualizo") : t("riel.sinDato")}
          </button>
        )}
      </div>
      {abierto ? (
        <PanelSuscripciones
          filas={panel}
          abierta={sub}
          alAbrir={setSub}
          soloEsta={soloEsta}
          actualizado={actualizado}
          fallo={fallo}
          releer={releer}
          quieto={pausa || uso === undefined}
          error={error ? textoMain(error) : null}
          planClaude={planDicho}
          cuentas={cuentas}
          alCambiarCuenta={releerCuentas}
          alCerrar={cerrar}
          enDatos={enDatos}
          verDatos={setEnDatos}
          verPlan={verPlan}
        />
      ) : null}
    </div>
  );
}
