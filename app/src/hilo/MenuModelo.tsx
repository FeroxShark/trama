// El modelo en la barra de la caja: un solo botón (logo, nombre y esfuerzo en gris) que abre el menú con todo lo que decide cómo trabaja el
// chat: la perilla del esfuerzo, Ultracode y Fast, las combinaciones que más se usan, los permisos a la vista, la cuenta, el contexto y
// programar. El catálogo entero está un clic más adentro («Todos los modelos»: la lista de Selector.tsx). En la computadora flota sobre el
// botón; en el celular es una hoja (HojaCelular.tsx). La rueda sobre el botón sube o baja el esfuerzo sin abrir.
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Ban, CalendarClock, Check, ChevronRight, CircleUserRound, Clock, Columns2, FastForward, Hand, Layers, Plug, Undo2 } from "lucide-react";
import { acumularRueda, indiceDe, nivelEn, nivelPorPasos } from "../../electron/esfuerzo-extras";
import { useAngosto } from "../angosto";
import type { ResultadoExtras } from "../datos/fuente";
import { useFoco } from "../foco";
import { t } from "../i18n";
import { cuandoFuturo } from "../tiempo";
import { MarcaModelo } from "../ui/MarcaModelo";
import { Tooltip } from "../ui/apoyo";
import { claveDe, type Combinacion } from "./combinaciones";
import type { EstadoCupo } from "./cupo-modelos.ts";
import { DialogoCambio, type DatosCambio } from "./DialogoCambio";
import { HojaCelular } from "./HojaCelular";
import { ModosLogo } from "./ModosLogo";
import { MODOS_LOGO, proveedorDe } from "./modos-logo";
import { ASPECTO, MODOS, type Modo } from "./modos";
import { nombreModelo } from "./opciones";
import { conectarEmpresa } from "./conectar";
import { colocar, Selector, type Opcion } from "./Selector";

const OLVIDO_RUEDA_MS = 350;
export const corto = (id: string) => nombreModelo(id).split(" · ")[0]!;

/** El ícono de cada permiso; siempre va con su palabra. */
export function IconoModo({ modo, size = 15 }: { modo: Modo; size?: number }) {
  const I = { default: Hand, acceptEdits: Check, plan: Columns2, bypassPermissions: FastForward }[modo];
  return <I size={size} strokeWidth={2} aria-hidden="true" />;
}

type Props = {
  /** El chat: al cambiar, los modos se muestran ya puestos, sin entrada. */
  chat?: string;
  modelo: string;
  effort: string;
  niveles: Opcion[];
  alEffort: (e: string) => void;
  opciones: Opcion[];
  alModelo: (m: string) => void;
  alCombinacion: (c: Combinacion) => void;
  /** Se piden al abrir: la lista no se reordena mientras se mira. */
  combinaciones: () => Combinacion[];
  confirmar: (m: string) => DatosCambio | null;
  confirmando?: string;
  cupos?: ReadonlyMap<string, EstadoCupo>;
  cuposColumnas?: ReadonlyMap<string, EstadoCupo>;
  /** Cada vez que sube, abre en «Todos los modelos», en `pestana`. */
  senal: number;
  pestana: string | null;
  /** Lo elegido que el turno en curso todavía no usa. */
  pendiente?: string;
  /** Un chat nuevo sin modelo elegido: todavía no se sabe qué está conectado (`mirando`) o no hay nada conectado (`conectar`: el botón lleva a Ajustes). */
  inicio?: "mirando" | "conectar";
  ultracode: boolean;
  alUltracode?: (v: boolean) => Promise<ResultadoExtras>;
  fast: boolean;
  alFast?: (v: boolean) => Promise<ResultadoExtras>;
  avisoInicial?: string;
  modo: Modo;
  /** Por qué este motor no deja cambiarlos. */
  modoFijo: string | null;
  alModo: (m: Modo) => void;
  cuenta: ReactNode;
  /** `null`: un chat nuevo, todavía sin contexto. */
  contexto: { pct: number; detalle: string } | null;
  /** Sin esto el motor no compacta a pedido. `espera`: por qué ahora no. */
  compactar?: { hacer: () => void; espera: string | null };
  programar?: () => void;
  abierto?: false | "principal" | "todos";
};

export function MenuModelo(p: Props) {
  const { modelo, effort, niveles, cupos, modo, modoFijo } = p;
  const angosto = useAngosto();
  const [abierto, setAbierto] = useState(!!p.abierto);
  const [todos, setTodos] = useState(p.abierto === "todos");
  const [pestana, setPestana] = useState<string | null>(null);
  const [usadas, setUsadas] = useState<Combinacion[]>(() => (p.abierto ? p.combinaciones() : []));
  const [pend, setPend] = useState<{ c: Combinacion; datos: DatosCambio } | null>(null);
  const [aviso, setAviso] = useState<string | null>(p.avisoInicial ?? null);
  const [ocupado, setOcupado] = useState(false);
  /** El nivel bajo el dedo o el mouse: se elige al soltar. */
  const [arrastre, setArrastre] = useState<string | null>(null);
  const boton = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);

  const ids = niveles.map((n) => n.id);
  const nivel = ids.length ? nivelEn(ids, indiceDe(ids, effort)) : "";
  const visto = arrastre ?? nivel;
  const cupo = cupos?.get(modelo);
  const nombre = corto(modelo);

  const abrir = (enTodos = false, enPestana: string | null = null) => {
    setUsadas(p.combinaciones());
    setPestana(enPestana);
    setTodos(enTodos);
    setAbierto(true);
  };
  const cerrar = (conFoco = true) => {
    setAbierto(false);
    setTodos(false);
    setAviso(null);
    setPend(null);
    if (conFoco) requestAnimationFrame(() => boton.current?.focus({ preventScroll: true }));
  };
  useEffect(() => {
    if (p.senal) abrir(true, p.pestana);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.senal]);

  const flota = abierto && !angosto;
  // Al abrir, el foco va a la perilla aunque no sea lo primero: abrir y flechas cambia el esfuerzo. Antes de `useFoco`, que no lo mueve si ya
  // está adentro; sin niveles, enfoca lo primero.
  const enfocar = flota && !pend;
  useEffect(() => {
    if (enfocar) menu.current?.querySelector<HTMLElement>(".cm-perilla")?.focus({ preventScroll: true });
  }, [enfocar]);
  useFoco(menu, { activo: enfocar, alCerrar: () => (todos ? setTodos(false) : cerrar()), ignorar: '.menu:not(.cm-pop) *, [aria-modal="true"] *', devolver: () => boton.current });
  useLayoutEffect(() => {
    if (!flota) return;
    const poner = () => {
      const b = boton.current;
      const m = menu.current;
      if (!b || !m) return;
      const arriba = m.scrollTop;
      colocar(b, m);
      m.style.left = `${Math.max(8, Math.min(b.getBoundingClientRect().right, innerWidth - 8) - m.offsetWidth)}px`;
      m.scrollTop = arriba;
    };
    poner();
    const ro = new ResizeObserver(poner);
    if (boton.current) ro.observe(boton.current);
    addEventListener("resize", poner);
    return () => {
      ro.disconnect();
      removeEventListener("resize", poner);
    };
  }, [flota, todos, aviso, niveles.length, usadas]);

  // Un oyente nativo, no `onWheel`: React lo registra pasivo y no dejaría frenar el scroll.
  const ultimo = useRef({ ids, effort, alEffort: p.alEffort });
  ultimo.current = { ids, effort, alEffort: p.alEffort };
  useEffect(() => {
    const b = boton.current;
    if (!b) return;
    let acumulado = 0;
    let vistoMs = 0;
    const rueda = (e: WheelEvent) => {
      const u = ultimo.current;
      if (!u.ids.length) return;
      e.preventDefault();
      const ahora = performance.now();
      if (ahora - vistoMs > OLVIDO_RUEDA_MS) acumulado = 0;
      vistoMs = ahora;
      const r = acumularRueda(acumulado, e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY);
      acumulado = r.resto;
      const nuevo = nivelPorPasos(u.ids, u.effort, r.pasos);
      if (!nuevo) return;
      u.effort = nuevo;
      u.alEffort(nuevo);
    };
    b.addEventListener("wheel", rueda, { passive: false });
    return () => b.removeEventListener("wheel", rueda);
  }, []);

  const elegirCombinacion = (c: Combinacion) => {
    const datos = p.confirmar(c.modelo);
    if (datos) return setPend({ c, datos });
    p.alCombinacion(c);
    cerrar();
  };
  const extra = async (cual: "ultracode" | "fast") => {
    const f = cual === "ultracode" ? p.alUltracode : p.alFast;
    if (!f || ocupado) return;
    setOcupado(true);
    setAviso(null);
    const r = await f(!p[cual]).catch((e: unknown) => ({ ok: false, motivo: e instanceof Error ? e.message : "" }) as ResultadoExtras);
    setOcupado(false);
    if (r.ok) return;
    setAviso(r.motivo ? t(cual === "ultracode" ? "esfuerzo.ultracodeNoMotivo" : "esfuerzo.fastNoMotivo", { motivo: r.motivo }) : t(cual === "ultracode" ? "esfuerzo.ultracodeNo" : "esfuerzo.fastNo"));
  };

  // --- La perilla ---
  const i = Math.max(0, ids.indexOf(visto));
  const parte = (k: number) => (ids.length > 1 ? k / (ids.length - 1) : 1);
  const poner = (e: string | undefined) => e && e !== effort && p.alEffort(e);
  const teclaPerilla = (e: KeyboardEvent) => {
    const a = { ArrowRight: i + 1, ArrowUp: i + 1, ArrowLeft: i - 1, ArrowDown: i - 1, Home: 0, End: ids.length - 1 }[e.key];
    if (a === undefined) return;
    e.preventDefault();
    poner(ids[Math.max(0, Math.min(ids.length - 1, a))]);
  };
  const bajoDedo = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - r.left - r.height / 2) / Math.max(1, r.width - r.height);
    return ids[Math.round(Math.max(0, Math.min(1, x)) * (ids.length - 1))]!;
  };
  // --- Los permisos: un grupo de opciones, flechas para moverse ---
  const teclaModo = (e: KeyboardEvent) => {
    const paso = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!paso || modoFijo) return;
    e.preventDefault();
    const sig = ORDEN[(ORDEN.indexOf(modo) + paso + ORDEN.length) % ORDEN.length]!;
    p.alModo(sig);
    e.currentTarget.querySelector<HTMLElement>(`[data-permiso="${sig}"]`)?.focus();
  };

  const principal = (
    <div
      className="cm-cuerpo"
      onKeyDown={(e) => {
        const c = /^[1-4]$/.test(e.key) && !e.ctrlKey && !e.altKey && !e.metaKey ? usadas[Number(e.key) - 1] : undefined;
        if (!c) return;
        e.preventDefault();
        elegirCombinacion(c);
      }}
    >
      <div className="cm-tit">
        <MarcaModelo modelo={modelo} tam="normal" parte="logo" />
        <b>{nombre}</b>
        {visto ? <span className="cm-niv">{visto}</span> : <span>{t("effort.sinNiveles")}</span>}
        {p.pendiente ? (
          <Tooltip texto={p.pendiente}>
            <span className="cm-prox" tabIndex={0}>
              <Clock size={13} strokeWidth={2.2} aria-hidden="true" />
              {t("selector.proximo")}
            </span>
          </Tooltip>
        ) : null}
      </div>
      <div className="cm-sec" role="group" aria-labelledby="cm-usos">
        <h3 id="cm-usos">{t("cm.masUsados")}</h3>
        {usadas.map((c, k) => {
          const si = c.modelo === modelo && c.effort === effort;
          const no = p.opciones.find((o) => o.id === c.modelo)?.deshabilitada;
          const sin = cupos?.get(c.modelo)?.sin;
          return (
            <button key={claveDe(c)} type="button" className="cm-op" aria-pressed={si} disabled={no} data-combinacion={claveDe(c)} onClick={() => elegirCombinacion(c)}>
              <MarcaModelo modelo={c.modelo} tam="normal" parte="logo" />
              <span className="cm-op-n">
                {corto(c.modelo)} <em>{c.effort}</em>
              </span>
              {sin ? (
                <span className="cm-sin">
                  <Ban size={12} strokeWidth={2.2} aria-hidden="true" /> {t("selector.sinCupo")}
                </span>
              ) : null}
              {si ? <Check size={16} strokeWidth={2.2} aria-hidden="true" /> : <kbd>{k + 1}</kbd>}
            </button>
          );
        })}
        <button type="button" className="cm-op cm-todos" onClick={() => setTodos(true)}>
          <span className="cm-op-n">{t("cm.todos")}</span>
          <ChevronRight size={15} strokeWidth={2} aria-hidden="true" />
        </button>
      </div>
      {ids.length || p.alUltracode || p.alFast || aviso ? (
        <div className="cm-sec cm-esfuerzo">
          {ids.length ? (
            <h3>
              {t("comun.esfuerzo")}
              <span className="cm-que">{niveles[i]?.desc}</span>
            </h3>
          ) : null}
          {ids.length ? (
            <>
              <div
                className="cm-perilla"
                role="slider"
                tabIndex={0}
                aria-label={t("comun.esfuerzo")}
                aria-valuemin={0}
                aria-valuemax={ids.length - 1}
                aria-valuenow={i}
                aria-valuetext={visto}
                style={{ "--p": parte(i) } as React.CSSProperties}
                onKeyDown={teclaPerilla}
                onPointerDown={(e) => {
                  if (e.button !== 0) return;
                  e.currentTarget.setPointerCapture(e.pointerId);
                  setArrastre(bajoDedo(e));
                }}
                onPointerMove={(e) => arrastre !== null && setArrastre(bajoDedo(e))}
                onPointerUp={(e) => {
                  if (arrastre === null) return;
                  poner(bajoDedo(e));
                  setArrastre(null);
                }}
                onPointerCancel={() => setArrastre(null)}
              >
                <span className="cm-lleno" data-ultra={p.ultracode ? "" : undefined} />
                {ids.map((x, k) => (
                  <i key={x} style={{ "--k": parte(k) } as React.CSSProperties} />
                ))}
                <span className="cm-bola" />
              </div>
              <div className="cm-niveles" aria-hidden="true">
                {ids.map((x, k) => (
                  <button key={x} type="button" tabIndex={-1} data-nivel-esf={x} data-si={x === visto ? "" : undefined} style={{ "--k": parte(k) } as React.CSSProperties} onClick={() => poner(x)}>
                    {x}
                  </button>
                ))}
              </div>
            </>
          ) : null}
          {p.alUltracode || p.alFast ? (
            <div className="cm-dos">
              {MODOS_LOGO.filter((d) => d.interruptor && d.proveedor === proveedorDe(modelo)).map((d) => {
                const x = d.id as "ultracode" | "fast";
                const puede = !!(x === "ultracode" ? p.alUltracode : p.alFast);
                const no = puede ? null : t("modosLogo.noPermite", { modo: t(d.palabra) });
                const Icono = puede ? (p[x] ? Check : d.icono) : Ban;
                return (
                  <Tooltip key={x} texto={no ?? t(d.ayuda!)}>
                    <button type="button" className="cm-tog" data-tipo={x} aria-pressed={puede && p[x]} aria-disabled={puede ? undefined : true} aria-busy={ocupado || undefined} onClick={() => (no ? setAviso(no) : void extra(x))}>
                      <Icono size={16} strokeWidth={p[x] ? 2.2 : 1.9} aria-hidden="true" />
                      {t(d.palabra)}
                    </button>
                  </Tooltip>
                );
              })}
            </div>
          ) : null}
          {aviso ? (
            <p className="esf-aviso" role="status">
              {aviso}
            </p>
          ) : null}
        </div>
      ) : null}
      <div className="cm-sec">
        <h3 id="cm-permisos">
          {t("cm.permisos")}
          {modoFijo ? null : <span className="cm-atajo">Shift+Tab</span>}
        </h3>
        <div className="cm-permisos" role="radiogroup" aria-labelledby="cm-permisos" aria-describedby={modoFijo ? "cm-fijo" : undefined} onKeyDown={teclaModo}>
          {ORDEN.map((m) => (
            <button key={m} type="button" role="radio" aria-checked={m === modo} tabIndex={m === modo ? 0 : -1} data-permiso={m} disabled={!!modoFijo} onClick={() => p.alModo(m)}>
              {m === modo ? <Check size={15} strokeWidth={2.4} aria-hidden="true" /> : <IconoModo modo={m} />}
              {t(ASPECTO[m].clave)}
            </button>
          ))}
        </div>
        {modoFijo ? (
          <p className="cm-que" id="cm-fijo">
            {modoFijo}
          </p>
        ) : null}
      </div>
      <div className="cm-sec">
        {p.cuenta ? (
          <div className="cm-fila" data-cuenta="">
            <CircleUserRound size={16} strokeWidth={1.75} aria-hidden="true" />
            <span className="cm-fila-t">{t("cm.cuenta")}</span>
            {p.cuenta}
          </div>
        ) : null}
        {p.contexto ? (
          <div className="cm-fila" data-contexto="">
            <Layers size={16} strokeWidth={1.75} aria-hidden="true" />
            <span className="cm-fila-t">{t("contexto.titulo")}</span>
            <Tooltip texto={p.contexto.detalle}>
              <span className="cm-val" tabIndex={0}>
                {t("cm.usado", { pct: p.contexto.pct })}
              </span>
            </Tooltip>
            {p.compactar ? (
              <button
                type="button"
                className="cm-vinc"
                aria-disabled={p.compactar.espera ? true : undefined}
                data-tip={p.compactar.espera ?? undefined}
                onClick={() => {
                  if (p.compactar!.espera) return setAviso(p.compactar!.espera);
                  p.compactar!.hacer();
                  cerrar();
                }}
              >
                {t("cm.compactar")}
              </button>
            ) : null}
          </div>
        ) : null}
        {p.programar ? (
          <button
            type="button"
            className="cm-op cm-prog"
            onClick={() => {
              cerrar(false);
              p.programar!();
            }}
          >
            <CalendarClock size={16} strokeWidth={1.75} aria-hidden="true" />
            <span className="cm-op-n">{t("cm.programar")}</span>
            <ChevronRight size={15} strokeWidth={2} aria-hidden="true" />
          </button>
        ) : null}
      </div>
    </div>
  );
  const catalogo = (
    <div className="cm-cuerpo">
      <button type="button" className="cm-volver" onClick={() => setTodos(false)}>
        <Undo2 size={16} strokeWidth={2} aria-hidden="true" />
        {t("cm.volver")}
      </button>
      <Selector
        incrustado={{ alCerrar: () => setTodos(false) }}
        etiqueta={t("comun.modelo")}
        opciones={p.opciones}
        valor={modelo}
        alElegir={(m) => {
          p.alModelo(m);
          cerrar();
        }}
        confirmar={p.confirmar}
        confirmando={p.confirmando}
        cupos={cupos}
        cuposColumnas={p.cuposColumnas}
        pestana={pestana}
        columnas
      />
    </div>
  );
  const cuerpo = todos ? catalogo : principal;
  const titulo = t(todos ? "cm.todos" : "cm.titulo");
  if (p.inicio && !abierto)
    return (
      <div className="cm" data-guia="modelo-caja">
        <button
          ref={boton}
          type="button"
          className="cm-boton"
          aria-label={t(p.inicio === "conectar" ? "selector.conectar" : "cm.mirando")}
          data-tip={p.inicio === "conectar" ? t("cm.conectarTip") : undefined}
          aria-busy={p.inicio === "mirando" ? true : undefined}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => (p.inicio === "conectar" ? conectarEmpresa("anthropic") : abrir())}
        >
          {p.inicio === "conectar" ? <Plug size={16} strokeWidth={2} aria-hidden="true" /> : <Clock size={16} strokeWidth={2} aria-hidden="true" />}
          <span className="cm-n">{t(p.inicio === "conectar" ? "selector.conectar" : "cm.mirando")}</span>
        </button>
      </div>
    );
  return (
    <div className="cm" data-guia="modelo-caja">
      <button
        ref={boton}
        type="button"
        className="cm-boton"
        aria-haspopup="dialog"
        aria-expanded={abierto}
        aria-label={[
          `${t("comun.modelo")}: ${nombre}`,
          nivel ? `${t("comun.esfuerzo")}: ${nivel}` : "",
          p.ultracode ? t("esfuerzo.ultracode") : "",
          p.fast ? t("esfuerzo.fast") : "",
          cupo?.sin ? t("selector.sinCupo") : "",
          p.pendiente ? t("selector.pendienteEtiqueta") : "",
        ]
          .filter(Boolean)
          .join(", ")}
        data-tip={abierto ? undefined : [t("cm.tip"), cupo?.sin ? (cupo.vuelve !== null ? t("selector.sinCupoHasta", { cuando: cuandoFuturo(cupo.vuelve) }) : t("selector.sinCupo")) : null, p.pendiente].filter(Boolean).join(" · ")}
        data-agotada={cupo?.sin ? "" : undefined}
        data-pendiente={p.pendiente ? "" : undefined}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => (abierto ? cerrar(false) : abrir())}
      >
        <ModosLogo
          chat={p.chat ?? ""}
          modelo={modelo}
          tapado={abierto && angosto}
          estado={{ ultracode: p.ultracode, fast: p.fast, plan: modo === "plan" && !modoFijo }}
          linea={
            <>
              <span className="cm-n">{nombre}</span>
              {nivel ? <span className="cm-e">{nivel}</span> : null}
            </>
          }
        >
          <MarcaModelo modelo={modelo} tam="normal" parte="logo" />
        </ModosLogo>
        {cupo?.sin ? <Ban className="pbtn-cupo" size={13} strokeWidth={2.2} aria-hidden="true" /> : null}
        {p.pendiente ? <Clock className="cm-reloj" size={13} strokeWidth={2.2} aria-hidden="true" /> : null}
      </button>
      {pend ? (
        <DialogoCambio
          datos={pend.datos}
          alSi={() => {
            p.alCombinacion(pend.c);
            cerrar();
          }}
          alNo={() => setPend(null)}
        />
      ) : null}
      {angosto ? (
        <HojaCelular abierta={abierto} clave={todos ? "modelos" : "modelo"} nombre={titulo} alCerrar={() => cerrar()} seSuelta cabecera={<p className="hoja-cab-t">{titulo}</p>}>
          <div className="cm-hoja">{cuerpo}</div>
        </HojaCelular>
      ) : flota ? (
        createPortal(
          <>
            <button type="button" className="fondo" tabIndex={-1} aria-label={t("comun.cerrarMenu")} onClick={() => cerrar(false)} />
            <div ref={menu} className="menu cm-pop" role="dialog" aria-label={titulo} tabIndex={-1}>
              {cuerpo}
            </div>
          </>,
          document.body,
        )
      ) : null}
    </div>
  );
}

/** El habitual primero; el resto, en el orden de Shift+Tab. */
const ORDEN: readonly Modo[] = [...MODOS].sort((a, b) => Number(b === "bypassPermissions") - Number(a === "bypassPermissions"));
