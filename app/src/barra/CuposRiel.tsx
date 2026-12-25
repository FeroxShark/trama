// Los cupos en el riel (tablero #2964): bajo «Uso», una columna por suscripción (suscripciones-tira.ts) con lo más usado de sus ventanas generales;
// en el riel angosto, un renglón por motor (logo y el % más apretado) y arriba el peor de todos si ya avisa. Salen TODAS las suscripciones conectadas (la cuenta de
// Claude en contexto, el límite propio de un modelo como Fable, cada grupo de Google, Codex…) y la que no tiene tope medido lo dice. La ventana
// que llegó al aviso lleva un triángulo además del color; el detalle, en su tooltip. Al tocar el bloque se abre el detalle, agrupado por suscripción y con UNA FILA POR VENTANA (5 h,
// semana, por modelo), cada una con su barra, su % usado y cuándo vuelve. Ámbar desde 80 %, rojo sólo sin cupo, y lo agotado lo dice en
// palabras: nunca sólo el color. La cuenta la elige la persona: Trama no cambia de cuenta sola. Un dato de hace más de 15 min se apaga
// (`data-viejo`). El botón de releer le pide a `claude` el uso como lo dice claude.ai (`get_usage`); si no puede, lo dice y deja lo viejo apagado.
import { useAngosto } from "../angosto";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { Ban, Cpu, RotateCw } from "lucide-react";
import { cuentaParaElegir, filasDeCupos, MARCA, type ListaCuentas, type ProveedorCuenta } from "../datos/cuentas";
import { t, textoMain } from "../i18n";
import { useIdioma } from "../i18n/react";
import { MODO } from "../modo";
import { Hilos } from "../paneles/Hilos";
import { abrirAjustes } from "../paneles/ajustes-nav";
import { suscribir, type Pintor } from "../reloj";
import { VIEJO_S, cuandoFuturo, pintorHace, pintorVisto } from "../tiempo";
import { IcAtencion } from "../ui/iconos";
import { LogoProveedor } from "../ui/logos";
import { soloCierra } from "../toque-afuera";
import { AMBAR_DESDE, bloquesMotores, cuentasClaude, disposicionMedidores, elegirContextoCupo, estadoAnillo, limitesRiel, lineasCuentas, lineasModelos, nivelCupo, type EntradaContextoCupo, type FilaVentana, type LineaRiel, type VentanaRiel } from "./cupos-riel-logica";
import { columnasUso, usoPorMotor, type ColumnaUso, type VentanaUso } from "./riel-lista-logica";
import { textoVuelve } from "./cuposNota";
import { adentroTira, cifraTira, dichoTira, sinPorcentaje, suscripcionesTira, type SuscripcionTira } from "./suscripciones-tira";
import { ElegirCuenta, useCuentasBarra } from "./ElegirCuenta";
import { PerfilRiel } from "./PerfilRiel";
import { Reloj } from "./piezas";
import { pintorActualizado, useUso } from "./useUso";
import { formatearFalta, type Unidades } from "./usoFila";


/** Las capturas `uso*` dejan el detalle abierto. */
const VER_ABIERTO = !!MODO.captura?.startsWith("uso");

/** Cuántos hilos tiene la barrita de un renglón: el panel es angosto. */
const HILOS_RENGLON = 14;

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

/** Lo que dice debajo de una ventana: cuándo vuelve, con la advertencia si queda poco o se acabó; "visto hace…" si el dato es viejo. */
const pintorNota = (v: VentanaRiel, ts: number): Pintor =>
  pintorVisto(
    ts,
    (a) => {
      if (v.pct === null) return { texto: t("riel.sinDato"), en: Infinity };
      if (!v.hasta) return { texto: v.pct >= 100 ? t("cupos.sinCupo") : v.pct >= AMBAR_DESDE ? t("cupos.pocoCupo") : v.pct > 0 ? t("cupos.sinHora") : "", en: Infinity };
      // Con 0 % usado no hay nada que esperar: la ventana no dice cuándo vuelve.
      if (v.pct <= 0) return { texto: "", en: Infinity };
      const f = textoVuelve(v.hasta, a, unidades(), formatearFalta);
      return { texto: v.pct >= 100 ? t("riel.sinCupoVuelve", { vuelve: f.texto }) : v.pct >= AMBAR_DESDE ? t("riel.quedaPoco", { vuelve: f.texto }) : f.texto, en: f.en };
    },
    true,
  );

/** El tooltip de un renglón: sus dos ventanas. */
const pintorColumnaTip =
  (c: ColumnaUso): Pintor =>
  (a) => {
    const de = [c.h5, c.sem].flatMap((v) => (v ? [pintorVentanaTip(v.nombre, v, v.ts, v.semanal)(a)] : []));
    const texto = de.length ? de.map((x) => x.attrs!["data-tip"]).join("\n") : t("riel.sinTopeTip", { motor: c.nombre });
    return { texto: "", en: Math.min(Infinity, ...de.map((x) => x.en)), attrs: { "data-tip": texto } };
  };

const IconoProveedor = ({ id }: { id: string }) => (id in MARCA ? <LogoProveedor id={id as ProveedorCuenta} /> : <Cpu strokeWidth={1.8} />);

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
          <IconoProveedor id={m.proveedor} />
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

/** Una ventana de Claude en grande: «5 % usado», los hilos y cuándo vuelve. */
function Ventana({ nombre, v, ts }: { nombre: string; v: VentanaRiel; ts: number }) {
  const numero = useMemo(() => pintorNumero(v.pct ?? 0, ts), [v.pct, ts]);
  const nota = useMemo(() => pintorNota(v, ts), [v, ts]);
  const nivel = nivelCupo(v.pct);
  return (
    <div className="v-ventana" data-nivel={nivel}>
      <div className="v-nom">{nombre}</div>
      <div className="v-num">
        {v.pct === null ? <span className="v-cifra">—</span> : <Reloj pintor={numero} className="v-cifra" />}
        {v.pct === null ? null : <small>{t("riel.pctUsado")}</small>}
      </div>
      <Hilos pct={v.pct} nivel={nivelHilos(nivel)} total={HILOS_RENGLON} />
      <Reloj pintor={nota} className="v-nota" />
    </div>
  );
}

/** Los hilos del panel de Ajustes hablan de «poco» y «sin»: el ámbar y el rojo de acá. */
const nivelHilos = (n: "ambar" | "rojo" | undefined) => (n === "rojo" ? "sin" : n === "ambar" ? "poco" : "ok");

/** Lo que dice debajo de una ventana: cuándo vuelve, con la advertencia si queda poco o se acabó; con 0 % usado no hay nada que esperar. */
function textoFila(pct: number | null, hasta: number): string | null {
  if (pct === null) return null;
  if (pct >= 100) return hasta ? t("riel.sinCupoVuelve", { vuelve: t("cu.w.vuelve", { cuando: cuandoFuturo(hasta) }) }) : t("cupos.sinCupo");
  if (pct <= 0) return null;
  if (!hasta) return pct >= AMBAR_DESDE ? t("cupos.pocoCupo") : null;
  const vuelve = t("cu.w.vuelve", { cuando: cuandoFuturo(hasta) });
  return pct >= AMBAR_DESDE ? t("riel.quedaPoco", { vuelve }) : vuelve;
}

/** Una ventana de un renglón (5 h, semana, por modelo…): nombre, hilos y cifra, y debajo cuándo vuelve; «sin dato» o «no aplica» en palabras, nunca vacía. */
function Mini({ f }: { f: FilaVentana }) {
  const nivel = nivelCupo(f.pct);
  const vuelve = textoFila(f.pct, f.hasta);
  return (
    <div className="v-mini" data-nivel={nivel} data-sin={f.pct === null ? "" : undefined}>
      <span>{f.nombre}</span>
      <Hilos pct={f.pct} nivel={nivelHilos(nivel)} total={HILOS_RENGLON} />
      <b>{f.noAplica ? t("cu.w.noAplicaCorto") : f.pct === null ? t("riel.sinDato") : `${Math.round(f.pct)} ${t("riel.pctUsado")}`}</b>
      {vuelve ? (
        <small className="v-sub" data-nivel={nivel}>
          {vuelve}
        </small>
      ) : null}
    </div>
  );
}

/**
 * Un renglón del detalle: nombre, hilos y número, y debajo cuándo vuelve (ninguna con 0 % usado). Lo agotado, en palabras y en rojo, sólo en su
 * renglón. `titulo`: la suscripción tiene un solo renglón y se llama igual que ella: el renglón hace de título. `control`: «En uso» / «Usar primero».
 */
function Linea({ l, cuentas, alCambiar, titulo }: { l: LineaRiel; cuentas: ListaCuentas | null; alCambiar: () => void; titulo?: boolean }) {
  const perfil = l.cuenta ? cuentaParaElegir(cuentas, l.cuenta.proveedor, l.cuenta.id) : null;
  const lleno = l.estado === "lleno" || l.estado === "marcado";
  // Con una sola ventana (Argon, un modelo de Claude, NVIDIA) el renglón es uno: «Fable · Semana», su barra y su cifra; con varias, el nombre y una fila por ventana.
  const uno = l.ventanas?.length === 1 ? l.ventanas[0] : null;
  const pct = uno ? uno.pct : l.pct;
  const nivel = lleno ? "rojo" : nivelCupo(pct);
  const palabra = !lleno && pct === null;
  const vuelve = uno
    ? textoFila(uno.pct, uno.hasta)
    : lleno
    ? l.vuelve
      ? t("riel.sinCupoVuelve", { vuelve: t("cu.w.vuelve", { cuando: cuandoFuturo(l.vuelve) }) })
      : t("cupos.sinCupo")
    : l.cuando
      ? nivel === "ambar"
        ? t("riel.quedaPoco", { vuelve: t("cu.w.vuelve", { cuando: cuandoFuturo(l.cuando) }) })
        : t("cu.w.vuelve", { cuando: cuandoFuturo(l.cuando) })
      : null;
  const dos = !uno && l.ventanas?.length ? l.ventanas : null;
  const tip = l.gratis ? [l.quien, t("riel.sinLimiteTip"), l.pedidos !== undefined ? t("riel.pedidos", { n: l.pedidos.toLocaleString() }) : ""].filter(Boolean).join(" · ") : l.quien;
  return (
    <>
      <div className="v-lin" data-nivel={dos ? undefined : nivel} data-lleno={lleno ? "" : undefined} data-palabra={palabra && !dos ? "" : undefined} data-dos={dos ? "" : undefined} data-titulo={titulo ? "" : undefined} data-tip={tip}>
        <span className="v-ln">{uno ? `${l.nombre} · ${uno.nombre}` : l.nombre}</span>
        {dos ? (
          <div className="v-dos">
            {dos.map((f) => (
              <Mini key={f.clave} f={f} />
            ))}
          </div>
        ) : palabra ? (
          <b>{uno?.noAplica ? t("cu.w.noAplicaCorto") : l.gratis ? `${t("riel.gratis")} · ${t("riel.sinLimiteConocido")}` : l.sinLimite ? t("riel.sinLimite") : l.pedidos !== undefined ? t("riel.pedidos", { n: l.pedidos.toLocaleString() }) : "—"}</b>
        ) : (
          <>
            <Hilos pct={lleno ? 100 : pct} nivel={nivelHilos(nivel)} total={HILOS_RENGLON} />
            <b>{l.estado === "marcado" ? "" : `${lleno ? 100 : pct} ${t("riel.pctUsado")}`}</b>
          </>
        )}
        {vuelve && !dos ? <small className="v-sub">{vuelve}</small> : null}
      </div>
      {perfil ? (
        <div className="g-acc">
          <ElegirCuenta perfil={perfil} alCambiar={alCambiar} />
        </div>
      ) : null}
    </>
  );
}

/** `soloEsta`: lo abierto corre en otra máquina y estos cupos son los de ésta: se dice. */
export function CuposRiel({ contexto, soloEsta }: { contexto?: EntradaContextoCupo; soloEsta?: boolean } = {}) {
  useIdioma();
  const angosto = useAngosto();
  const { uso, fallo, pausa, releer } = useUso();
  const [abierto, setAbierto] = useState(VER_ABIERTO);
  // Cuál medidor abrió el detalle: sólo ése marca `aria-expanded` (los demás no abrieron nada).
  const [abrio, setAbrio] = useState<string | null>(null);
  const caja = useRef<HTMLDivElement>(null);
  // El botón que abrió el detalle: a él vuelve el foco con Esc. Y el ancho útil del bloque, para repartir los medidores en una o dos filas.
  const boton = useRef<HTMLButtonElement | null>(null);
  const medidores = useRef<HTMLSpanElement>(null);
  const [ancho, setAncho] = useState<number | null>(null);
  const [cuentas, releerCuentas] = useCuentasBarra();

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
      setAbierto(false);
      boton.current?.focus();
    };
    document.addEventListener("pointerdown", afuera, true);
    document.addEventListener("keydown", tecla, true);
    return () => {
      document.removeEventListener("pointerdown", afuera, true);
      document.removeEventListener("keydown", tecla, true);
    };
  }, [abierto]);


  const error = uso && "error" in uso ? uso.error : null;
  const datos = uso && !("error" in uso) ? uso : null;
  const cupos = filasDeCupos(datos?.suscripciones, datos?.claudeNombre, t("cuentas.principal"));
  const todas = cuentasClaude(datos, cupos.filas, cupos.claudeCorto ?? datos?.claudeNombre ?? t("uso.claude"), cuentas);
  const enUso = todas[0];
  const varias = todas.length > 1;
  const otras = lineasCuentas(todas);
  const modelos = lineasModelos(enUso?.porModelo ? { por_modelo: enUso.porModelo } : null);
  const ahora = Math.floor(Date.now() / 1000);
  const columnas = columnasUso(limitesRiel(datos, todas, cupos.filas), cupos.filas, elegirContextoCupo(contexto ?? {}).cuenta, ahora);
  const motores = usoPorMotor(columnas);
  // En el teléfono entran dos o tres en el pie (celular-lista.css): primero los más comprometidos; sin dato, al final.
  const enFila = angosto ? [...motores].sort((a, b) => (b.peor?.pct ?? -1) - (a.peor?.pct ?? -1)) : motores;
  const preferidas = Object.fromEntries((cuentas?.cuentas ?? []).filter((c) => c.preferida).map((c) => [c.proveedor, c.id]));
  const filaMedidores = suscripcionesTira(columnas, cupos.filas, preferidas);
  const hay = columnas.length > 0;
  const { columnas: porFila } = disposicionMedidores(filaMedidores.length, ancho);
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
  const bloques = bloquesMotores(cupos.filas, Date.now() / 1000);
  // «Trama no cambia de cuenta sola» sólo dice algo cuando hay una cuenta para cambiar.
  const hayCuentas = varias || cupos.filas.some((f, i, todas) => todas.findIndex((x) => x.proveedor === f.proveedor) !== i);
  const actualizado = useMemo(() => pintorActualizado(datos?.ts ?? 0, fallo), [datos?.ts, fallo]);
  const dice = (c: ColumnaUso) =>
    c.sinTope
      ? t("riel.sinTopeTip", { motor: c.nombre })
      : [c.h5, c.sem].flatMap((v) => (v ? [v.pct === null ? t("riel.anilloSinDato", { ventana: v.nombre }) : t("riel.anilloTipSolo", { ventana: v.nombre, pct: Math.round(v.pct) })] : [])).join("; ");
  const lista = t("riel.cuposAria", { lista: columnas.map(dice).join("; ") });
  const aria = soloEsta ? `${t("riel.usoEsta")}. ${lista}` : lista;
  const verPlan = () => {
    setAbierto(false);
    abrirAjustes("cupos");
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
                    abierto={abierto && abrio === m.clave}
                    alTocar={(b) => {
                      boton.current = b;
                      setAbrio(m.clave);
                      setAbierto((x) => !x);
                    }}
                  />
                ))}
              </span>
              {filaMedidores.flatMap((m) => m.sinCupo).map((x) => (
                <span key={x.clave} className="uso-sin">
                  <Ban strokeWidth={2.2} aria-hidden="true" />
                  <span>{`${x.nombre}: ${x.hasta ? t("riel.sinCupoVuelve", { vuelve: t("cu.w.vuelve", { cuando: cuandoFuturo(x.hasta) }) }) : t("cupos.sinCupo")}`}</span>
                </span>
              ))}
            </span>
            <button type="button" className="uso-mini" aria-expanded={abierto} aria-haspopup="dialog" aria-label={aria} onClick={(e) => { boton.current = e.currentTarget; setAbierto((x) => !x); }}>
              {soloEsta ? <span className="uso-esta">{t("riel.usoEstaCorto")}</span> : null}
              {alerta?.peor ? (
                <span className="uso-peor" data-nivel={alerta.peor.nivel} data-tip={alerta.columnas.map((c) => `${c.nombre}: ${dice(c)}`).join("\n")}>
                  <IcAtencion strokeWidth={2.5} />
                  <span className="uso-ico">
                    <IconoProveedor id={alerta.proveedor} />
                  </span>
                  {Math.round(alerta.peor.pct ?? 0)}%
                </span>
              ) : null}
              {/* El motor que ya sale arriba en la pastilla (el más apretado) no se repite en la lista. */}
              {enFila.filter((m) => m !== alerta).map((m) => (
                <span key={m.proveedor} className="uso-fila" data-tip={m.columnas.map((c) => `${c.nombre}: ${dice(c)}`).join("\n")}>
                  <span className="uso-ico">
                    <IconoProveedor id={m.proveedor} />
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
          <button ref={(b) => { if (b) boton.current = b; }} type="button" className="uso-vacio" aria-expanded={abierto} aria-haspopup="dialog" aria-label={aria} onClick={(e) => { boton.current = e.currentTarget; setAbierto((x) => !x); }}>
            {error ? t("riel.noActualizo") : t("riel.sinDato")}
          </button>
        )}
      </div>
      {abierto ? (
        <section className="vuelo" role="dialog" aria-label={t("cupos.titulo")}>
          <header className="v-cab">
            <div className="v-tit">
              <h2>{t("cupos.titulo")}</h2>
              {soloEsta ? <span className="v-act">{t("riel.usoEsta")}</span> : null}
              <Reloj pintor={actualizado} className="v-act" data-fallo={fallo ? "" : undefined} role={fallo ? "alert" : undefined} />
            </div>
            <button type="button" className="releer" aria-label={t("uso.releer")} data-tip={t("uso.releer")} disabled={pausa || uso === undefined} onClick={releer}>
              <RotateCw size={13} strokeWidth={2} />
            </button>
          </header>
          <div className="v-bloque" data-claude="">
            <h3>
              {t("uso.claude")}
              {varias ? <span>{t("riel.cuentaEnUso", { n: enUso.nombre })}</span> : null}
            </h3>
            {error ? (
              <p className="v-pie uso-error">{textoMain(error)}</p>
            ) : (
              <div className="v-par">
                <Ventana nombre={t("riel.cinco")} v={enUso.h5} ts={enUso.ts} />
                <Ventana nombre={t("riel.semana")} v={enUso.sem} ts={enUso.ts} />
              </div>
            )}
            {modelos.length && !error ? (
              <>
                <h4>{t("riel.porModelo")}</h4>
                {modelos.map((l) => (
                  <Linea key={l.clave} l={l} cuentas={cuentas} alCambiar={releerCuentas} />
                ))}
              </>
            ) : null}
            {otras.length ? (
              <>
                <h4>{t("riel.otrasCuentas")}</h4>
                {otras.map((l) => (
                  <Linea key={l.clave} l={l} cuentas={cuentas} alCambiar={releerCuentas} />
                ))}
              </>
            ) : null}
          </div>
          {bloques.map((b) => {
            const solo = b.lineas.length === 1 && b.lineas[0].nombre === b.titulo;
            return (
              <div key={b.clave} className="v-bloque" data-proveedor={b.proveedor}>
                {solo ? null : <h3>{b.titulo}</h3>}
                {b.lineas.map((l) => (
                  <Linea key={l.clave} l={l} cuentas={cuentas} alCambiar={releerCuentas} titulo={solo} />
                ))}
              </div>
            );
          })}
          <footer className="v-pie-caja">
            {hayCuentas ? <p className="v-pie">{t("riel.noCambia")}</p> : null}
            <button type="button" className="v-ver" onClick={verPlan}>
              {t("riel.verPlan")}
            </button>
          </footer>
        </section>
      ) : null}
    </div>
  );
}
